<?php

declare(strict_types=1);

namespace App\Domains\Reports\Models;

use App\Domains\Integrations\Services\BoundAccountVisibility;
use App\Domains\Integrations\Services\ProviderAccountIdentity;
use App\Domains\Reports\Sections\ReportViews;
use App\Domains\Reports\Support\CreativeDisplay;
use App\Domains\Reports\Support\CreativeVisibility;
use App\Domains\Reports\Support\ReportReadMemo;
use App\Domains\Reports\Support\ReportScope;
use App\Domains\Reports\Support\ShareSections;
use App\Domains\Tenancy\Models\Concerns\BelongsToTenant;
use App\Domains\Tenancy\Models\Concerns\HasUuidKey;
use App\Support\AdPlatforms;
use Illuminate\Database\Eloquent\Casts\Attribute;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

/**
 * @property bool $hide_spend the EFFECTIVE flag — see {@see hideSpend()}
 */
final class ReportShare extends Model
{
    use BelongsToTenant;
    use HasUuidKey;

    protected $fillable = [
        'tenant_id', 'report_id', 'mode', 'form', 'token_hash', 'password_hash', 'allow_download',
        'hide_spend', 'hide_revenue', 'hide_campaign_names', 'watermark', 'settings', 'scope',
        'view_count', 'last_viewed_at', 'expires_at', 'revoked_at', 'paused_at', 'created_by', 'is_demo', 'trace_mark', 'token_encrypted',
    ];

    protected $hidden = ['token_hash', 'password_hash', 'token_encrypted'];

    protected $casts = [
        'scope' => 'array',
        'allow_download' => 'boolean',
        'hide_spend' => 'boolean',
        'hide_revenue' => 'boolean',
        'hide_campaign_names' => 'boolean',
        'watermark' => 'boolean',
        'settings' => 'array',
        'view_count' => 'integer',
        'last_viewed_at' => 'datetime',
        'expires_at' => 'datetime',
        'revoked_at' => 'datetime',
        'paused_at' => 'datetime',
        'is_demo' => 'boolean',
    ];

    /** Memo for {@see scope()} — the followed accounts are resolved once per stored value. */
    private ?string $followedFrom = null;

    /** @var array<string, mixed>|null */
    private ?array $followedScope = null;

    /**
     * LIVE-LINK-ACCOUNT-IDENTITY-001 — the link's ceiling, with its ad accounts followed to the rows that now hold them.
     *
     * The stored scope is exactly what the operator granted and is never rewritten by a read. What a reader gets back adds, to
     * each named account, the other rows of the same provider account that this link's project actively binds — see
     * {@see ProviderAccountIdentity}. Without it a key entered again made the link's accounts «a row nobody shows», and its
     * content left the report with nothing deleted (Owner defect 156).
     *
     * @return Attribute<array<string, mixed>|null, array<string, mixed>|null>
     */
    protected function scope(): Attribute
    {
        return Attribute::make(
            get: function (mixed $value): ?array {
                if ($value === null) {
                    return null;
                }
                if (is_array($value)) {
                    return $this->followAccounts($value);
                }
                $raw = (string) $value;
                if ($this->followedFrom === $raw && $this->followedScope !== null) {
                    return $this->followedScope;
                }
                $decoded = json_decode($raw, true);
                if (! is_array($decoded)) {
                    return null;
                }
                $this->followedFrom = $raw;

                return $this->followedScope = $this->followAccounts($decoded);
            },
            set: fn (mixed $value): array => ['scope' => $value === null ? null : (is_string($value) ? $value : json_encode($value))],
        );
    }

    /**
     * @param  array<string, mixed>  $scope
     * @return array<string, mixed>
     */
    private function followAccounts(array $scope): array
    {
        $accounts = array_values(array_filter((array) ($scope['account_ids'] ?? []), 'is_string'));
        $project = (string) ($scope['project_id'] ?? '');

        if ($accounts === [] || $project === '') {
            return $scope;
        }

        $scope['account_ids'] = ProviderAccountIdentity::followed($accounts, $project);

        return $scope;
    }

    /**
     * REPORT-SPEND-VISIBILITY-001 — the report's own KPI selection decides whether spend shows.
     *
     * `hide_spend` is the older switch, defaulted ON for every client link, and it silently overrode
     * the metrics the Owner picked in report setup: «الإنفاق» ticked, spend absent, and another card
     * in its place. Two visibility systems cannot both be the truth, so the selection wins — a live
     * link that SELECTS spend shows spend, and the legacy flag keeps its meaning only for links that
     * did not select it (snapshots, and live links built without the metric).
     */
    /**
     * IP-TRACE-001 — every link is born with an opaque reference (XXXXX-XXXXX).
     *
     * It is what an exported file or a watermarked page carries so a leaked copy can be matched to the
     * link it came from. Random and unique: it says nothing about the recipient and nothing about the
     * report, and the public never receives anything else that could be traced to a person.
     */
    protected static function booted(): void
    {
        self::creating(function (self $share): void {
            if (($share->trace_mark ?? '') === '') {
                $share->trace_mark = self::newTraceMark();
            }
        });
    }

    public static function newTraceMark(): string
    {
        $alphabet = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

        do {
            $mark = '';
            for ($i = 0; $i < 10; $i++) {
                $mark .= $alphabet[random_int(0, strlen($alphabet) - 1)];
            }
            $mark = substr($mark, 0, 5).'-'.substr($mark, 5);
        } while (self::withoutGlobalScopes()->where('trace_mark', $mark)->exists());

        return $mark;
    }

    protected function hideSpend(): Attribute
    {
        return Attribute::make(
            get: fn (mixed $value): bool => (bool) $value && ! $this->selectsSpend(),
        );
    }

    public function selectsSpend(): bool
    {
        return is_array($this->scope) && in_array('spend', (array) ($this->scope['metrics'] ?? []), true);
    }

    /**
     * A live link recomputes its figures on every request, within the ceiling in `scope`.
     *
     * Checked as `mode === 'live' && scope !== null` rather than on the mode alone: a live link with no
     * ceiling would be a link to everything, and the one thing this feature must never do is widen.
     * A row that somehow lost its scope therefore falls back to the snapshot it was made from, which is
     * the safe direction to fail.
     */
    public function isLive(): bool
    {
        return $this->mode === 'live' && is_array($this->scope) && $this->scope !== [];
    }

    /**
     * Which form of the report this link presents — the operator's choice, or the report's own.
     *
     * A per-link choice because one report is legitimately two documents: the board gets the summary
     * and the performance manager gets the detail, from the same generation and the same figures.
     * Before this, `form` was read from the report row, so the only way to send both was to generate
     * the report twice — two rows, two snapshots, and a fortnight later two different answers to the
     * same question.
     *
     * Independent of {@see isLive()} in both directions: a summary can be live and a detailed report
     * can be a snapshot.
     */
    public function formOr(?string $reportForm): string
    {
        $chosen = is_string($this->form) ? trim($this->form) : '';

        return in_array($chosen, ['executive_summary', 'detailed'], true)
            ? $chosen
            : ($reportForm === 'executive_summary' ? 'executive_summary' : 'detailed');
    }

    /**
     * What this link may show about the creatives — fail-closed, and closed for every older link.
     *
     * Read through {@see CreativeVisibility} rather than as raw booleans so that the combinations
     * that leak by arithmetic (ROAS beside a hidden spend) are closed in one place instead of at
     * every surface that renders a figure.
     */
    public function creativeDisplay(): ?CreativeDisplay
    {
        return CreativeDisplay::fromArray((array) (($this->settings ?? [])['creative_display'] ?? []) ?: null);
    }

    /**
     * REPORT-FILTERS-FUNCTIONAL-001 — the link's own money switches outrank the content section's.
     *
     * `hide_spend` withholds spend and everything that returns it, on the whole link. The content section has a spend permission
     * of its own, and with both set the library, the summary, the comparison and the content rows of the files stated each
     * creative's spend, CPA and ROAS on a link whose every other figure hid them — and the creatives' spend adds up to the total.
     * The stricter switch wins; `CreativeVisibility` then closes CPA and ROAS behind it, as it does for its own flags.
     */
    public function creativeVisibility(): CreativeVisibility
    {
        return CreativeVisibility::fromArray(array_merge(
            (array) (($this->settings ?? [])['creatives'] ?? []),
            $this->hide_spend ? ['spend' => false] : [],
            $this->hide_revenue ? ['revenue' => false] : [],
        ));
    }

    /**
     * REPORT-SETTINGS-AUDIT-001 — whether an operator ever saved this link's content panel (`settings.creatives`), master on OR off.
     *
     * A saved report's link applied the panel's copy switches only with the master on, so a panel saved with the master off kept
     * publishing the headline and body its own switches (closed with the master) withheld — while the live link of the same share,
     * and the panel itself, said they were hidden. A link made before the panel existed has no such key and keeps what it showed.
     */
    public function creativePanelConfigured(): bool
    {
        $panel = ((array) ($this->settings ?? []))['creatives'] ?? null;

        return is_array($panel) && $panel !== [];
    }

    /**
     * Which optional sections this link may open — fail-closed, and closed for every older link.
     *
     * ATTRIB-VIS-001. Sibling of `creativeVisibility()` rather than a second pattern, because the
     * question is the same one: what did an operator deliberately choose to publish?
     */
    /**
     * Whether this link covers only PART of the project its report is about.
     *
     * A fact about the share, held here rather than re-derived at each call site, because two places
     * need it and they must not be able to disagree: the endpoint that refuses the attribution
     * section, and the payload flag that decides whether the client's page mounts that section at
     * all. A refusal the page does not know about renders a section that appears and then fails,
     * which `SharedAttributionSection` states is worse than one that never appears — a client cannot
     * tell «not shared» from «broken».
     */
    /**
     * The section flags a READER may act on — the operator's choice, narrowed by the link's reach.
     *
     * `sectionVisibility()` answers «what did the operator publish»; this answers «what may this link
     * actually open», which is the question every caller was really asking and three of them were
     * answering separately. `show()` and `live()` each built their own copy, and the endpoint that
     * serves attribution applied a third rule — so a link could be told the section was available by
     * one payload and refused by the request that followed. The page mounts
     * `SharedAttributionSection` on this flag alone and that component carries no refusal path on
     * purpose, so the disagreement rendered a section that appears and then fails.
     *
     * A conjunction, never an override: a link that never asked for attribution does not acquire it
     * by being wide.
     *
     * @return array<string, bool>
     */
    public function visibleSections(): array
    {
        $sections = $this->sectionVisibility()->toArray();

        $sections['attribution'] = ($sections['attribution'] ?? false) && ! $this->narrowerThanItsProject();

        return $sections;
    }

    public function narrowerThanItsProject(): bool
    {
        return $this->linkIsNarrower ??= $this->linkNarrowerThanItsProject();
    }

    /** Memo for {@see narrowerThanItsProject()} — five surfaces of one open ask it, and its answer reads the project's accounts and campaigns. */
    private ?bool $linkIsNarrower = null;

    /**
     * FULL-REACH-LINK-001 (Owner 2026-12-22 23:53, the Karam Alnakhil link: «لايوجد مطابقة الاسناد في التقارير») — a link is narrower when
     * it leaves something of its project out, not because it names what it covers.
     *
     * Every live link names its accounts (the builder requires one) and, unless it follows them, the campaigns they held when it was
     * made. The rule read any named account or campaign as «part of the project», so a link over ALL of a project's accounts and ALL of
     * their campaigns lost every whole-project part: the store's sources against the platforms, the attribution section, the widgets.
     * The report's own rule below already compared its accounts with the project's; the link now does the same, and also compares its
     * campaigns: a frozen list that misses a campaign the project's accounts carry (one launched later) is narrower, as it always was.
     */
    private function linkNarrowerThanItsProject(): bool
    {
        $scope = (array) ($this->scope ?? []);
        $strings = static fn (string $key): array => array_values(array_filter((array) ($scope[$key] ?? []), static fn ($v): bool => is_string($v) && $v !== ''));

        if ($strings('ad_ids') !== []) {
            return true;
        }

        $accounts = $strings('account_ids');
        $campaigns = $strings('campaign_ids');
        if ($accounts !== [] || $campaigns !== []) {
            $project = (string) ($scope['project_id'] ?? '');
            if ($project === '') {
                $project = (string) (Report::withoutGlobalScopes()->whereKey($this->report_id)->value('project_id') ?? '');
            }
            // The project's AD accounts: a store or website binding is no account a link can name, so it never makes a link narrower
            // (FULL-REACH-LINK-001, read on Karam Alnakhil's new link 2026-12-23). One read, shared with the store's parts.
            $bindings = $project === '' ? [] : ReportReadMemo::remember('active-bindings|'.$project, static fn (): array => BoundAccountVisibility::activeBindings($project));
            $active = array_values(array_map('strval', array_keys(array_filter($bindings, static fn (string $provider): bool => in_array(AdPlatforms::canonical($provider), AdPlatforms::ORDER, true)))));
            if ($active === []) {
                return true;
            }
            if ($accounts !== [] && array_diff($active, $accounts) !== []) {
                return true;
            }
            if ($campaigns !== [] && array_diff(self::campaignsOf($project, $active), $campaigns) !== []) {
                return true;
            }
        }

        // REPORT-FILTERS-FUNCTIONAL-001 — one platform of two is part of the project as surely as one account of two.
        $providers = array_values(array_filter((array) ($scope['providers'] ?? []), 'is_string'));
        if ($providers !== [] && array_diff($this->adPlatformsOfTheProject(), $providers) !== []) {
            return true;
        }

        return $this->reportIsNarrower ??= $this->reportNarrowerThanItsProject();
    }

    /**
     * The ad platforms the project's own rows come from — never a store or a measurement property, which no link names as a platform.
     *
     * @return list<string>
     */
    private function adPlatformsOfTheProject(): array
    {
        $report = Report::withoutGlobalScopes()->whereKey($this->report_id)->first(['id', 'project_id']);
        if ($report === null) {
            return [];
        }

        return DB::table('daily_metrics')
            ->where('project_id', (string) $report->project_id)
            ->whereIn('external_account_id', BoundAccountVisibility::activeAccountIds((string) $report->project_id))
            ->distinct()
            ->pluck('provider')
            ->map(static fn (mixed $p): string => (string) $p)
            ->all();
    }

    /**
     * The campaigns the project's active accounts carry, by figures or by structure — the set a frozen campaign list must hold whole to
     * cover the project. The same two sources the link builder lists campaigns from.
     *
     * @param  list<string>  $accounts
     * @return list<string>
     */
    private static function campaignsOf(string $project, array $accounts): array
    {
        // One statement: the two sources as a UNION, which also removes the duplicates between them.
        return DB::table('daily_metrics')
            ->select('unified_campaign_id')
            ->where('project_id', $project)
            ->whereIn('external_account_id', $accounts)
            ->whereNotNull('unified_campaign_id')
            ->union(
                DB::table('external_campaigns')
                    ->select('unified_campaign_id')
                    ->where('project_id', $project)
                    ->whereIn('external_account_id', $accounts)
                    ->whereNotNull('unified_campaign_id'),
            )
            ->pluck('unified_campaign_id')
            ->map(static fn (mixed $id): string => (string) $id)
            ->values()
            ->all();
    }

    /** Memo for {@see narrowerThanItsProject()} — the report's own sources are read once per link. */
    private ?bool $reportIsNarrower = null;

    /**
     * REPORT-SOURCE-ISOLATION-001 — a link is as narrow as the REPORT it serves, whatever the link itself names.
     *
     * A stored copy's link may carry no scope of its own (a duplicate's default link, a link made before links had one). The
     * rule above then read «not narrower» for a report made for one ad account, and the sections that answer for a whole
     * project — attribution against the store's orders, the widgets — were served beside figures that cover part of it. The
     * report is narrower when it names campaigns, ad sets, ads or platforms, or when its accounts leave out an account the
     * project actively selects.
     */
    private function reportNarrowerThanItsProject(): bool
    {
        $report = Report::withoutGlobalScopes()->whereKey($this->report_id)->first(['id', 'project_id', 'scope']);
        if ($report === null || ! is_array($report->scope) || $report->scope === []) {
            return false;
        }

        $sources = ReportScope::fromReport($report->scope, (string) $report->project_id);
        if ($sources->campaignIds !== [] || $sources->adSetIds !== [] || $sources->adIds !== [] || $sources->providers !== []) {
            return true;
        }

        return $sources->accountIds !== []
            && array_diff(BoundAccountVisibility::activeAccountIds((string) $report->project_id), $sources->accountIds) !== [];
    }

    /**
     * The report sections this link hides on top of the report — off-only, in the registry's own
     * vocabulary (REPORT-SECTION-MODEL-001). A link can narrow a report; it can never widen one.
     *
     * @return list<string>
     */
    public function sectionOverrides(): array
    {
        return array_values(array_filter(
            (array) (($this->settings ?? [])['section_overrides'] ?? []),
            static fn ($key): bool => is_string($key) && $key !== '',
        ));
    }

    /**
     * REPORT-COMPOSITION-CONTROL-001 — the main sections this link offers, narrowing its report's;
     * null (every link made before this) narrows nothing.
     *
     * @return list<string>|null
     */
    public function views(): ?array
    {
        return ReportViews::normalise((($this->settings ?? [])['views'] ?? null));
    }

    public function sectionVisibility(): ShareSections
    {
        return ShareSections::fromArray((array) (($this->settings ?? [])['sections'] ?? []));
    }

    public function isActive(): bool
    {
        if ($this->revoked_at !== null || $this->paused_at !== null) {
            return false;
        }
        if ($this->expires_at !== null && Carbon::now()->greaterThan($this->expires_at)) {
            return false;
        }

        return true;
    }

    /** @return BelongsTo<Report, $this> */
    public function report(): BelongsTo
    {
        return $this->belongsTo(Report::class);
    }

    /** @return HasMany<ReportShareAccessLog, $this> */
    public function logs(): HasMany
    {
        return $this->hasMany(ReportShareAccessLog::class, 'share_id');
    }
}
