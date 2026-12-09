<?php

declare(strict_types=1);

namespace App\Domains\Reports\Http\Controllers;

use App\Domains\Branding\Services\SharedLinkBranding;
use App\Domains\Metrics\Services\AttributionTransparency;
use App\Domains\Reports\Models\Report;
use App\Domains\Reports\Models\ReportShare;
use App\Domains\Reports\Sections\ReportSectionSurfaces;
use App\Domains\Reports\Services\ClientReportView;
use App\Domains\Reports\Services\LiveDrilldown;
use App\Domains\Reports\Services\LiveReportCache;
use App\Domains\Reports\Services\LiveReportService;
use App\Domains\Reports\Services\ReportCreativeMedia;
use App\Domains\Reports\Services\ReportExporter;
use App\Domains\Reports\Services\ReportSourceContainment;
use App\Domains\Reports\Services\SharedCreativeView;
use App\Domains\Reports\Services\ShareService;
use App\Domains\Reports\Support\ChosenFigures;
use App\Domains\Reports\Support\GenericNames;
use App\Domains\Reports\Support\ReportIdentity;
use App\Domains\Reports\Support\ReportPeriod;
use App\Domains\Widgets\Services\SharedWidgetData;
use App\Http\Controllers\Controller;
use App\Http\Middleware\ConditionalThrottle;
use App\Support\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\RateLimiter;
use Symfony\Component\HttpFoundation\StreamedResponse;

/**
 * Public (unauthenticated) access to a shared report via its raw token. The token hash + expiry +
 * revocation + optional password are the gate; the payload is sanitized to the share's hide-settings
 * and every access is logged. Rate-limited to blunt token guessing.
 */
final class PublicReportController extends Controller
{
    public function __construct(private readonly ShareService $shares) {}

    /**
     * PORTAL-FULL-REPORTS-001 — a signed-in client opening their own report inside the portal has already been verified by the
     * portal session (the report is in their workspace, visible to them, and its link is active). The portal controller marks the
     * request with the share it resolved; only then is the link's password not asked again. A request attribute is set by the
     * server only — nothing a browser sends can set it.
     */
    /**
     * PORTAL-FULL-REPORTS-001 — the link a request reads: the one the portal session already resolved (a link made before
     * links kept a sealed copy of their token has no token the portal could pass), else the token's own.
     */
    private function resolveShare(Request $request, string $token): ?ReportShare
    {
        $portal = $request->attributes->get('portal_share');
        if ($portal instanceof ReportShare) {
            return $portal->isActive() ? $portal : null;
        }

        return $this->shares->resolveActive($token);
    }

    private static function portalVerified(Request $request, ReportShare $share): bool
    {
        return $request->attributes->get('portal_share_id') === (string) $share->getKey();
    }

    public function show(Request $request, string $token): JsonResponse
    {
        $this->throttle($request);
        $share = $this->resolveShare($request, $token);
        if (! $share) {
            return ApiResponse::error('الرابط غير صالح أو انتهت صلاحيته أو أُلغي.', status: 404);
        }
        if ($share->password_hash !== null && ! self::portalVerified($request, $share)) {
            $provided = (string) ($request->header('X-Report-Password') ?? $request->query('password', ''));
            if (! Hash::check($provided, $share->password_hash)) {
                $this->shares->log($share, 'denied', $request, 'bad password');

                return ApiResponse::error('كلمة المرور مطلوبة أو غير صحيحة.', status: 401, errors: ['password_required' => [true]]);
            }
        }

        $report = Report::withoutGlobalScopes()->find($share->report_id);
        // REPORT-SNAPSHOT-PROTECT-001 — while a stored copy is rebuilt, that copy keeps answering.
        if (! $report || ! $report->servesStoredCopy()) {
            return ApiResponse::error('التقرير غير متاح.', status: 404);
        }

        $share->increment('view_count');
        $share->update(['last_viewed_at' => now()]);
        $this->shares->log($share, 'view', $request);

        /*
         * Shared links are CLIENT-facing: approved recommendations only, client campaign names, no
         * internal/technical fields — then the per-share hide flags (spend/revenue/names).
         *
         * The FORM is applied here too, and it was not before (REPORT-LINKS-13). Every shared link
         * ran the plain client filter, so a report an operator had deliberately built as an
         * executive summary arrived at the client in full detail — the one setting that says «this
         * is five pages, not thirty» was honoured in the PDF export and dropped on the link, which
         * is the copy most clients actually open.
         */
        $view = app(ClientReportView::class);
        /*
         * The FORM is the LINK's, falling back to the report's (§15.12).
         *
         * One generated report is legitimately two documents — the board reads the summary, the
         * performance manager reads the detail — and before this the only way to send both was to
         * generate the report twice, which is two snapshots and, a fortnight later, two different
         * answers to the same question.
         */
        $form = $share->formOr($report->form);

        /*
         * REPORT-CREATIVE-MEDIA-001 — the pictures are resolved now; the figures stay the snapshot's.
         *
         * The owner opened a production Detailed Report and found rows claiming «لا يوجد غلاف» for
         * creatives the Content library shows. The roster never carried a preview at all, and the
         * ranked cards carried one stored months ago, by which time a signed platform URL has
         * expired. Neither is a rendering bug and neither is fixed by storing more: a snapshot
         * outlives any signed media link, which is exactly why `CreativeRows::lean()` refuses to
         * write one into it.
         *
         * A report's figures are a claim about a PERIOD and must not move. Its media is not — «what
         * does this creative look like» has one true answer, now — so it is resolved on every open
         * through the same `CreativePresenter` the library uses.
         *
         * BEFORE the client view, because the resolution is keyed on the creative id and the client
         * boundary strips exactly that.
         */
        /*
         * A LIVE link renders from `/live` and never reads this document, so none of the work below is
         * done for it: resolving every creative's media and running the client view over a snapshot
         * the page discards was first-paint cost on the surface a client opens, for nothing. The
         * link's own facts — form, mode, branding, settings, sections — still arrive.
         */
        $data = [];
        if (! $share->isLive()) {
            // REPORT-SOURCE-ISOLATION-001 — a copy stored before the content section was bounded by the report's accounts is served inside them.
            $fresh = app(ReportCreativeMedia::class)->refresh(app(ReportSourceContainment::class)->apply($report->data ?? [], $report));

            // REPORT-PARITY-FOUR-SURFACES-001 — the print route and the files ask the same question of the same method.
            $data = $view->document($fresh, $report->audience === 'executive' ? 'executive' : 'client', $form);
            $data = $this->shares->sanitize($data, $share);
            // REPORT-SECTION-SURFACES-001 — the same resolver as the live page, the print route and the export.
            $data = app(ReportSectionSurfaces::class)->apply($data, $report, $share, 'shared');
            // REPORT-FILTERS-FUNCTIONAL-001 — a KPI or a column nobody chose leaves the answer, not only the list; the stored copy is not written.
            $data = ChosenFigures::for($report, $share)->cut($data);
        }

        return ApiResponse::success([
            'name' => $report->name,
            'currency' => $report->currency,
            'is_demo' => $report->is_demo,
            'generated_at' => $report->generated_at?->toIso8601String(),
            // The report's own language — it titles the page, which is not the viewer's interface language.
            'locale' => $report->reportLocale(),
            /*
             * The period the report's FILES cover. A live link's page follows the window the client
             * picks, while its downloads render the saved report — so the page states which period a
             * download holds, and needs it here because a live link is sent no document.
             */
            'period' => [
                'from' => $report->period_start?->toDateString(),
                'to' => $report->period_end?->toDateString(),
                // REPORT-PERIOD-MODE-001 — fixed pages offer no rolling presets and ask for no window.
                'mode' => ReportPeriod::modeOfReport($report),
            ],
            /*
             * Two independent facts, and the client page needs both: `form` is what the report is,
             * `mode` is where its numbers come from. A summary can be live and a detailed report can
             * be a snapshot — the contract asks for all four combinations.
             */
            'form' => $form,
            'mode' => $share->isLive() ? 'live' : 'snapshot',
            'branding' => $this->branding($report),
            'settings' => [
                'allow_download' => $share->allow_download,
                'watermark' => $share->watermark,
                // IP-TRACE-001 — an opaque link reference, shown small on a watermarked page; no personal data.
                'trace_mark' => $share->watermark ? $share->trace_mark : null,
            ],
            /*
             * What this link may show about the content, stated up front.
             *
             * The page needs it before it renders anything: a creative section it is not permitted
             * to open should never appear as a control that then refuses, and a metric column that
             * is withheld should not be drawn as an empty column with a name on it.
             */
            'creatives' => $this->contentPermissions($report, $share),
            /*
             * Which optional sections this link may open — ATTRIB-VIS-001.
             *
             * The page needs it before it renders: a section it may not open must never appear as a
             * control that then refuses, and a client should not be shown a tab that answers 403.
             */
            'sections' => $share->visibleSections(),
            'data' => $data,
        ], 'Shared report.');
    }

    /**
     * LIVEREP-001 — the figures for a live link, recomputed now, within the link's own ceiling.
     *
     * Split from `show()` rather than folded into it because the two answer different questions and the
     * client's page asks them at different times: `show()` once, for the document's identity and its
     * branding; this on every filter change. Keeping them apart is what lets a filter re-render without
     * re-fetching the shell — which is the whole point of «updates without reloading the page».
     *
     * A snapshot link calling this gets 409 rather than an empty live payload: the caller asked for
     * something this link is not, and saying so is more useful than returning zeroes it would render.
     */
    /**
     * The platform → content drilldown of a live link: one creative, its figures and its trend.
     *
     * Same token, same password gate, same live-only rule and same hide flags as `live()`. Refused
     * with 404 when the link does not show content at all, because a section the operator switched
     * off is not reachable by knowing its address.
     */
    public function liveContent(Request $request, string $token, string $key, LiveDrilldown $drilldown): JsonResponse
    {
        [$share, $error] = $this->open($request, $token);
        if ($error !== null) {
            return $error;
        }
        if (! $share->isLive()) {
            return ApiResponse::error('هذا الرابط يعرض تقريرًا ثابتًا وليس بيانات لحظية.', status: 409);
        }
        if (! ($share->visibleSections()['creatives'] ?? false)) {
            return ApiResponse::error('هذا المحتوى غير متاح في هذا الرابط.', status: 404);
        }
        // A content section the report switched off is not reachable by knowing its address either.
        $owner = Report::withoutGlobalScopes()->find($share->report_id);
        if ($owner === null || ! app(ReportSectionSurfaces::class)->operatorAllows('content_performance', $owner, $share)) {
            return ApiResponse::error('هذا المحتوى غير متاح في هذا الرابط.', status: 404);
        }

        $content = $drilldown->content($share, $key, $request->query());
        if ($content === null) {
            return ApiResponse::error('هذا المحتوى غير متاح في هذا الرابط.', status: 404);
        }

        return ApiResponse::success($content, 'Live content.');
    }

    /**
     * REPORT-DRILLDOWN-001 — one platform of a live link, opened from its comparison.
     *
     * The same three gates as every endpoint here, the same live-only rule as `live()`, and then
     * {@see LiveDrilldown}, which owns the breakdown switch, the hide flags and the campaign guard.
     * A platform outside the link, one with no figures, and a link whose comparison is switched off
     * all answer the same 404.
     */
    public function livePlatform(Request $request, string $token, string $provider, LiveDrilldown $drilldown): JsonResponse
    {
        [$share, $error] = $this->open($request, $token);
        if ($error !== null) {
            return $error;
        }
        if (! $share->isLive()) {
            return ApiResponse::error('هذا الرابط يعرض تقريرًا ثابتًا وليس بيانات لحظية.', status: 409);
        }

        $payload = $drilldown->platform($share, $provider, $request->query());
        if ($payload === null) {
            return ApiResponse::error('هذه المنصة غير متاحة في هذا الرابط.', status: 404);
        }

        $this->shares->log($share, 'view', $request, 'platform');

        return ApiResponse::success($payload, 'Live platform.');
    }

    public function live(Request $request, string $token, LiveReportService $live): JsonResponse
    {
        $this->throttle($request);
        $share = $this->resolveShare($request, $token);
        if (! $share) {
            return ApiResponse::error('الرابط غير صالح أو انتهت صلاحيته أو أُلغي.', status: 404);
        }
        if ($share->password_hash !== null && ! self::portalVerified($request, $share)) {
            $provided = (string) ($request->header('X-Report-Password') ?? $request->query('password', ''));
            if (! Hash::check($provided, $share->password_hash)) {
                $this->shares->log($share, 'denied', $request, 'bad password');

                return ApiResponse::error('كلمة المرور مطلوبة أو غير صحيحة.', status: 401, errors: ['password_required' => [true]]);
            }
        }
        if (! $share->isLive()) {
            return ApiResponse::error('هذا الرابط يعرض تقريرًا ثابتًا وليس بيانات لحظية.', status: 409);
        }

        $report = Report::withoutGlobalScopes()->find($share->report_id);
        if (! $report) {
            return ApiResponse::error('التقرير غير متاح.', status: 404);
        }

        /*
         * PERF-RECOVERY-001 — every gate above has already run on THIS request: throttle, active
         * (revoked, paused, expired), password and live mode. Only then may a stored build answer,
         * and the access log below is written for it like any other read. Off by default.
         */
        $delivery = null;
        if (LiveReportCache::enabled()) {
            [$payload, $delivery] = app(LiveReportCache::class)->answer($share, $report, $request->query(), (string) $report->currency);
            $request->attributes->set('perf_variant', $delivery['source']);
        } else {
            $payload = $live->build($share, $request->query(), (string) $report->currency);
        }

        /*
         * No refresh here — REPORT-CREATIVE-MEDIA-001.
         *
         * It WAS here, and it did nothing. `LiveReportService::build()` applies the client boundary
         * to each of its sections inside itself, so by this line the creative ids the resolution is
         * keyed on are already stripped: the call walked rows it could not match and changed none
         * of them, while the whole suite stayed green because every case exercised the snapshot
         * route. The media is attached inside that builder instead, where the ids still exist.
         */

        // Sanitised with the same hide-flags as the snapshot path: a live link that leaks spend a
        // snapshot link would have hidden is the same disclosure, arriving by a newer route.
        $payload = $this->shares->sanitizeLive($payload, $share);
        // REPORT-FILTERS-FUNCTIONAL-001 — the values of what the link did not choose leave with the lists; `metrics` and `columns` state the choice.
        $payload = ChosenFigures::forLive($share)->cut($payload);

        $this->shares->log($share, 'view', $request, 'live');

        return ApiResponse::success(
            // `delivery` says whether this is a fresh build or the last confirmed one, and when it ran.
            $payload + ['is_demo' => $report->is_demo, 'form' => $report->form] + ($delivery === null ? [] : ['delivery' => $delivery]),
            'Live figures.',
        );
    }

    /**
     * §15.12 — the creative sections, for a reader with no session.
     *
     * Four addresses rather than one payload, because the report asks them at different times: the
     * summary once, the library on every filter change, the detail when a card is opened, the
     * comparison when two are selected. Folding them together would make opening one creative
     * re-fetch the whole section.
     *
     * Each is gated the same way the rest of this controller is — throttle, active link, password —
     * and then by {@see SharedCreativeView}, which owns the ceiling. **404 is deliberate for a
     * creative the link does not carry.** A 403 would confirm that the id exists and is simply not
     * shared, which is the fact a reader guessing ids is trying to establish.
     */
    /**
     * ATTRIB-VIS-001 — the Platform-Reported vs Store-Confirmed panel, for links that carry it.
     *
     * A separate address rather than a block inside `show()`, and that is the point rather than a
     * convenience: with the section off there is no endpoint to answer and nothing in the document
     * payload to strip. A client link that may not show attribution cannot leak it through the
     * export either, because the export renders the document — which never held it.
     *
     * §14.9's figures are computed for the report's own window and its own project, never for
     * «now»: a link opened in October must show what the September report said.
     */
    public function attribution(Request $request, string $token, AttributionTransparency $transparency): JsonResponse
    {
        // SECURITY CLUSTER 5 — the same gate every other content endpoint passes: a password-protected link answers nothing without it.
        [$share, $denied] = $this->open($request, $token);
        if ($denied !== null) {
            return $denied;
        }

        // Fail-closed: an older link, a link that never asked, and a malformed settings blob all
        // land here.
        if (! $share->sectionVisibility()->attribution) {
            return ApiResponse::error('هذا القسم غير متاح في هذا الرابط.', status: 404);
        }

        /*
         * A section an operator switched on does not widen the ceiling they drew.
         *
         * `AttributionTransparency::build()` takes a tenant and a PROJECT and nothing else — it can
         * take nothing else, because the thing it compares platform claims against is the store's own
         * order ledger, and a store order belongs to no ad account and no campaign. On a link scoped
         * to part of the project it therefore published the whole of it: measured on the demo world,
         * a share whose ceiling named ONE ad account — an account that buys on google alone — returned
         * four platforms, google's 116,325 beside meta's 50,500, snapchat's 27,030 and tiktok's 6,350,
         * matching the project totals exactly. That is 83,880 of revenue outside the ceiling, and it
         * also discloses WHICH platforms the agency buys on, which this product already treats as a
         * disclosure needing the ceiling: an empty provider ceiling lists no platform in the freshness
         * footer for precisely that reason.
         *
         * Bounding only the platform half was the tempting fix and is the wrong one: `difference`,
         * `ratio`, `overlap` and `dedup` would then compare one account's claims against the whole
         * store's orders and manufacture a discrepancy that does not exist. A fabricated figure is
         * worse than an absent section.
         *
         * So the section is refused where the link is narrower than the project it reports on, which
         * is the rule `ceiling()` already states for every other axis — «never a union, never a
         * replacement», the narrower of grant and request winning. The reason is named rather than
         * reusing the «not available» sentence above, because an operator who enabled this section and
         * then cannot see it is owed the difference between «you did not turn it on» and «this link is
         * too narrow to answer it».
         */
        if ($share->narrowerThanItsProject()) {
            return ApiResponse::error(
                'يقارن هذا القسم ما أبلغت به المنصات بطلبات المتجر كاملة، وهذا الرابط يغطي جزءًا من المشروع فقط.',
                status: 404,
            );
        }

        $report = Report::withoutGlobalScopes()->find($share->report_id);
        // REPORT-SNAPSHOT-PROTECT-001 — the same answer as the page: the stored copy while it is rebuilt, nothing where there is none.
        if (! $report || ! $report->servesStoredCopy()) {
            return ApiResponse::error('التقرير غير متاح.', status: 404);
        }

        $period = (array) (($report->data ?? [])['period'] ?? []);
        $to = isset($period['to']) ? Carbon::parse((string) $period['to']) : Carbon::today();
        $from = isset($period['from']) ? Carbon::parse((string) $period['from']) : $to->copy()->subDays(29);

        $this->shares->log($share, 'view', $request, 'attribution');

        /*
         * CLIENT-REPORT-MONEY-REDACTION-001 — the link's hide flags apply here too.
         *
         * This returned the transparency payload verbatim, and that payload names revenue
         * `platform_reported_revenue`, `store_confirmed_revenue` and `total_revenue`. The section
         * flag above is not the money flag: a link may show the reconciliation and hide revenue, and
         * before this it showed revenue anyway.
         */
        return ApiResponse::success(
            GenericNames::for($report, $share)->apply(ChosenFigures::for($report, $share)->cutSection($this->shares->sanitizeAttribution(
                $transparency->build((string) $report->tenant_id, (string) $report->project_id, $from, $to),
                $share,
            ))),
            'Shared attribution.',
        );
    }

    /**
     * WIDGET-REGISTRY-001 — the widgets this link shows, with data cut down for a client.
     *
     * Its own address, like the attribution section's: with no widget visible there is nothing in the document to
     * strip and nothing here to answer, so a link whose owner hid them cannot leak them through a payload that never
     * held them. The layout is resolved on the server (the project's choice, narrowed by the link's), and only what
     * both show is returned.
     */
    public function widgets(Request $request, string $token, SharedWidgetData $widgets): JsonResponse
    {
        [$share, $error] = $this->open($request, $token);
        if ($error !== null) {
            return $error;
        }

        $report = Report::withoutGlobalScopes()->find($share->report_id);
        // REPORT-SNAPSHOT-PROTECT-001 — the same answer as the page: the stored copy while it is rebuilt, nothing where there is none.
        if (! $report || ! $report->servesStoredCopy()) {
            return ApiResponse::error('التقرير غير متاح.', status: 404);
        }

        return ApiResponse::success(GenericNames::for($report, $share)->apply(ChosenFigures::for($report, $share)->cutSection(['widgets' => $widgets->forShare($share, $report)])), 'Shared widgets.');
    }

    public function creatives(Request $request, string $token, SharedCreativeView $creatives): JsonResponse
    {
        [$share, $error] = $this->open($request, $token);
        if ($error !== null) {
            return $error;
        }

        if (! $share->creativeVisibility()->creatives || ! $this->contentSectionAllowed($share)) {
            return ApiResponse::error('لا يعرض هذا الرابط تفاصيل المحتوى.', status: 404);
        }

        $this->shares->log($share, 'view', $request, 'creatives');

        return ApiResponse::success(GenericNames::for(null, $share)->apply($this->chosenContent($share, $creatives->library($share, $request->query()))), 'Shared creatives.');
    }

    public function creativeSummary(Request $request, string $token, SharedCreativeView $creatives): JsonResponse
    {
        [$share, $error] = $this->open($request, $token);
        if ($error !== null) {
            return $error;
        }

        if (! $share->creativeVisibility()->creatives || ! $this->contentSectionAllowed($share)) {
            return ApiResponse::error('لا يعرض هذا الرابط تفاصيل المحتوى.', status: 404);
        }

        $this->shares->log($share, 'view', $request, 'creative-summary');

        return ApiResponse::success(GenericNames::for(null, $share)->apply($this->chosenContent($share, $creatives->summary($share, $request->query()))), 'Shared creative summary.');
    }

    public function creative(Request $request, string $token, string $creative, SharedCreativeView $creatives): JsonResponse
    {
        [$share, $error] = $this->open($request, $token);
        if ($error !== null) {
            return $error;
        }

        $payload = $this->contentSectionAllowed($share) ? $creatives->detail($share, $creative, $request->query()) : null;

        if ($payload === null) {
            $this->shares->log($share, 'denied', $request, 'creative out of scope');

            return ApiResponse::error('هذا المحتوى غير متاح ضمن هذا الرابط.', status: 404);
        }

        return ApiResponse::success(GenericNames::for(null, $share)->apply($this->chosenContent($share, $payload)), 'Shared creative.');
    }

    public function creativeComparison(Request $request, string $token, SharedCreativeView $creatives): JsonResponse
    {
        [$share, $error] = $this->open($request, $token);
        if ($error !== null) {
            return $error;
        }

        $ids = array_values(array_filter(array_map(
            static fn ($v): string => is_scalar($v) ? (string) $v : '',
            (array) $request->query('creative_ids', []),
        )));

        $payload = $this->contentSectionAllowed($share) ? $creatives->compare($share, $ids, $request->query()) : null;

        if ($payload === null) {
            $this->shares->log($share, 'denied', $request, 'comparison out of scope');

            return ApiResponse::error('المقارنة غير متاحة ضمن هذا الرابط.', status: 404);
        }

        return ApiResponse::success(GenericNames::for(null, $share)->apply($this->chosenContent($share, $payload)), 'Shared creative comparison.');
    }

    /**
     * Throttle, resolve, password — the three gates every public endpoint here shares.
     *
     * Extracted when the creative endpoints arrived, because four more copies of the same twelve
     * lines is four more places for one of them to be left out. The one that would be left out is
     * the password check, and it would be left out of exactly the endpoint that carries the ad copy
     * and the asset URLs.
     *
     * @return array{0: ReportShare|null, 1: JsonResponse|null}
     */
    private function open(Request $request, string $token): array
    {
        $this->throttle($request);

        $share = $this->resolveShare($request, $token);
        if (! $share) {
            return [null, ApiResponse::error('الرابط غير صالح أو انتهت صلاحيته أو أُلغي.', status: 404)];
        }

        if ($share->password_hash !== null && ! self::portalVerified($request, $share)) {
            $provided = (string) ($request->header('X-Report-Password') ?? $request->query('password', ''));
            if (! Hash::check($provided, $share->password_hash)) {
                $this->shares->log($share, 'denied', $request, 'bad password');

                return [null, ApiResponse::error('كلمة المرور مطلوبة أو غير صحيحة.', status: 401, errors: ['password_required' => [true]])];
            }
        }

        return [$share, null];
    }

    /**
     * Whose report this is, as the client should see it — the agency's identity, or the client's own.
     *
     * Read from the report's stored config rather than resolved live, so a link keeps the identity it
     * was created with even if the agency later rebrands.
     *
     * @return array<string, mixed>
     */
    /**
     * REPORT-SECTION-SURFACES-001 — the content endpoints answer only while the report shows content.
     *
     * A section switched off on the report is absent from the page, and it must not stay reachable by
     * the addresses the page used to call.
     */
    /**
     * REPORT-SHARE-CONTENT-SWITCH-001 — what this link may show about its content, with the content section and the content
     * view read as well as the link's own switches.
     *
     * The page mounts «تحليل الإعلان» on `creatives.creatives` alone. Read from the link's panel only, a report that switched its
     * content off still drew the section — in full when it unticked the view, an error box when it unticked «أداء المحتوى» — and
     * the owner read his switch as not working.
     *
     * @return array<string, bool>
     */
    private function contentPermissions(Report $report, ReportShare $share): array
    {
        $permissions = ChosenFigures::for($report, $share)->narrowPermissions($share->creativeVisibility()->toArray());

        if (! app(ReportSectionSurfaces::class)->contentLibraryAllowed($report, $share)) {
            $permissions['creatives'] = false;
        }

        return $permissions;
    }

    private function contentSectionAllowed(ReportShare $share): bool
    {
        $report = Report::withoutGlobalScopes()->find($share->report_id);

        return $report !== null && app(ReportSectionSurfaces::class)->contentLibraryAllowed($report, $share);
    }

    /**
     * REPORT-FILTERS-FUNCTIONAL-001 — the content section's answers, cut to the same choice as the page around them.
     *
     * @param  array<string, mixed>  $payload
     * @return array<string, mixed>
     */
    private function chosenContent(ReportShare $share, array $payload): array
    {
        $report = Report::withoutGlobalScopes()->find($share->report_id);

        return $report === null ? $payload : ChosenFigures::for($report, $share)->cutContent($payload);
    }

    private function branding(Report $report): array
    {
        $config = (array) ($report->config ?? []);
        $branding = (array) ($config['branding'] ?? []);

        return [
            'name' => $branding['name'] ?? null,
            'logo_url' => $branding['logo_url'] ?? null,
            'accent' => $branding['accent'] ?? null,
        ];
    }

    public function download(Request $request, string $token, string $format): StreamedResponse|JsonResponse
    {
        /*
         * SHARED-DOWNLOAD-PASSWORD-001 — the file passes the gate the page passes.
         *
         * This resolved the token itself and never asked for the password, so a protected link gave
         * the whole report as a file to anyone holding the address while the page was still showing
         * a prompt. `open()` is the one gate: throttle, token, password — and a refusal is logged
         * as a refusal, not as a download.
         */
        [$share, $denied] = $this->open($request, $token);
        if ($denied !== null) {
            return $denied;
        }
        abort_unless($share->allow_download, 403, 'Downloads are disabled for this link.');
        abort_unless(in_array($format, ['pdf', 'xlsx', 'csv'], true), 404);

        $report = Report::withoutGlobalScopes()->find($share->report_id);
        // REPORT-SNAPSHOT-PROTECT-001 — the file is made from the stored copy while that copy is rebuilt, as the page is.
        abort_if($report === null || ! $report->servesStoredCopy(), 404, 'Report not available.');

        /*
         * ONE share-filtered document for every file this link produces — SHARED-PDF-HIDE-FLAGS-001.
         *
         * ReportExporter applies the audience filter (client-safe); the link's hide flags (spend / revenue / names), its watermark
         * (ShareService::renderConfig) and its section set ride the replica `documentReport()` builds. The CSV and XLSX render from
         * it directly; the PDF is printed by Chromium from the print route, which builds this same document for the share.
         * The pictures are resolved now (REPORT-CREATIVE-MEDIA-001), the last place to print «no cover» over a resolvable ad.
         */
        $sanitized = $this->shares->documentReport($report, $share);
        $content = app(ReportExporter::class)->render($sanitized, $format, $share);
        $this->shares->log($share, 'download', $request, $format);

        $mime = ['pdf' => 'application/pdf', 'csv' => 'text/csv', 'xlsx' => 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'][$format];

        /*
         * REPORT-TITLE-METADATA-001 — the file a client keeps has the report's own name.
         *
         * This was `report.pdf`, every time, from every project, for every period. A client who
         * keeps four of them has four files called `report.pdf` in one folder and no way to tell
         * them apart without opening each one.
         */
        // EXPORT-FILE-NAME-001 — «اسم التقرير - الفترة» for the person, the ASCII name for what cannot read it.
        return response()->streamDownload(
            fn () => print ($content),
            null,
            ['Content-Type' => $mime, 'Content-Disposition' => ReportIdentity::disposition($report, $format)],
        );
    }

    /**
     * BRANDING-HIERARCHY-001 — whose identity this report carries.
     *
     * Everything is derived from the token: the tenant, the client and the logo. The request's query
     * string is not read at all, which is the property the isolation test asserts by appending every
     * parameter an enumerator would reach for and requiring the answer not to move.
     *
     * No password gate here on purpose: a header is the frame around the password prompt itself, and
     * a reader who has not yet typed the password still has to be shown WHOSE report they are being
     * asked to unlock. It discloses a name and a logo the link already implies, and no figures.
     */
    public function sharedBranding(Request $request, string $token, SharedLinkBranding $branding): JsonResponse
    {
        $this->throttleBranding($request);
        $share = $this->resolveShare($request, $token);
        if (! $share) {
            return ApiResponse::error('الرابط غير صالح أو انتهت صلاحيته أو أُلغي.', status: 404);
        }

        $report = Report::withoutGlobalScopes()->find($share->report_id);

        return ApiResponse::success($branding->forShare($share, $token, $report), 'Report branding.');
    }

    /**
     * The logo bytes, addressed by the token — never by asset id.
     *
     * The asset is re-resolved from the share rather than looked up by an id in the URL, so there is
     * no id to change. A 404 when nothing resolves is deliberate: the caller has already been told
     * `logo_url: null` and should not have asked, and inventing a placeholder image here would put a
     * logo on a report that has none.
     */
    public function sharedBrandingLogo(Request $request, string $token, SharedLinkBranding $branding, ?string $role = null): mixed
    {
        $this->throttleBranding($request);
        $share = $this->resolveShare($request, $token);
        abort_unless((bool) $share, 404);

        $file = $branding->logoFor(Report::withoutGlobalScopes()->find($share->report_id), (string) $share->tenant_id, $role);
        abort_unless($file !== null, 404);

        return $file;
    }

    /**
     * Sixty reads a minute per IP, through the product's ONE relaxation switch.
     *
     * The limit itself is unchanged and stays fully enforced in production, staging and `testing`.
     * What changes is that this limiter is no longer the one that ignores
     * {@see ConditionalThrottle::relaxationAllowed()} — every other limiter in the product goes
     * through the middleware that consults it, and this one was hand-rolled here and did not.
     *
     * That mattered in exactly one place, and it cost real time: the gate drives a whole browser
     * suite from a single IP, and two report spec files together spend more than sixty requests in a
     * minute. The failure surfaces as «تعذّر فتح التقرير — Too many requests» in whichever test
     * happens to land on the boundary, so it reads as three unrelated flakes in three different
     * files, and a rerun «fixes» it by shifting which test draws the short straw.
     *
     * `relaxationAllowed()` is a positive allow-list: `local` ONLY, and only with an explicit opt-in
     * flag. Production and staging refuse it whatever the environment says, and `testing` keeps the
     * limits on so this behaviour stays testable — which is what the tests below rely on.
     */
    private function throttle(Request $request): void
    {
        if (ConditionalThrottle::relaxationAllowed()) {
            return;
        }

        $key = 'share:'.$request->ip();
        abort_if(RateLimiter::tooManyAttempts($key, 60), 429, 'Too many requests.');
        RateLimiter::hit($key, 60);
    }

    /**
     * A separate bucket for branding — it must not spend the quota that protects the FIGURES.
     *
     * Adding a second request per page load to the shared `share:{ip}` bucket is a real cost, and it
     * showed up immediately: the public report started rendering «تعذّر فتح التقرير — Too many
     * requests» on a link that had been fine, which on this surface means a paying client is told the
     * report is broken. The figures endpoint is what the 60/minute ceiling exists to protect;
     * branding is one small, idempotent response per page that carries no figures at all, so it gets
     * its own ceiling rather than eating that one.
     */
    private function throttleBranding(Request $request): void
    {
        if (ConditionalThrottle::relaxationAllowed()) {
            return;
        }

        $key = 'share-branding:'.$request->ip();
        abort_if(RateLimiter::tooManyAttempts($key, 120), 429, 'Too many requests.');
        RateLimiter::hit($key, 60);
    }
}
