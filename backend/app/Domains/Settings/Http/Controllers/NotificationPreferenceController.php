<?php

declare(strict_types=1);

namespace App\Domains\Settings\Http\Controllers;

use App\Domains\Notifications\Providers\ProviderRegistry;
use App\Domains\Notifications\Services\DigestScope;
use App\Domains\Notifications\Services\MailUnsubscribes;
use App\Domains\Notifications\Services\NotificationChoices;
use App\Domains\Notifications\Support\DigestSchedule;
use App\Domains\Notifications\Support\MailGallery;
use App\Domains\Notifications\Support\MessageCatalogue;
use App\Domains\Notifications\Support\NotificationChannelPolicy;
use App\Domains\Projects\Models\Project;
use App\Domains\Tenancy\Context\TenantContext;
use App\Http\Controllers\Controller;
use App\Support\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;

/**
 * The preferences centre — MAIL-011.
 *
 * Each user manages only their own row; the record is tenant-scoped. No permission gate beyond being
 * authenticated — a person always controls their own delivery.
 *
 * ## Two screens, one row, and the defect that lived between them
 *
 * This endpoint had two clients. `/account/notifications` — the page every email's «إدارة التفضيلات»
 * link opens — had the digest opt-ins, the receiving hour, the timezone and the language. The
 * settings tab had the six category checkboxes and the quiet hours. Neither had the project scope,
 * which no screen in the product could set at all.
 *
 * The defect is what happened when somebody used both. The settings tab PUT a fixed body with no
 * `digests`, `timezone`, `locale` or `digest_hour` key, and `update()` wrote every column
 * unconditionally — `digests => isset($data['digests']) ? ... : null`. So ticking a category
 * checkbox in settings silently cleared the digest somebody had switched on from their account page,
 * and reset their hour, timezone and language to the defaults. Nothing errored; the digest simply
 * stopped arriving.
 *
 * Both are fixed here. `update()` writes only the keys it was sent, and there is now one screen
 * rendered at both routes rather than two that each did something the other could not.
 *
 * ## Effective values, not stored values
 *
 * `show()` returns what will ACTUALLY happen for every type — after mandatory types, the master
 * channel switch, the per-type choice, the older per-category choice and the catalogue default have
 * all been applied. A screen that renders sparse stored values has to invent something for the gaps,
 * and whatever it invents is a second copy of the resolution order in TypeScript, which will
 * disagree with the PHP one the first time either changes.
 *
 * The cost is that saving freezes today's defaults into that person's row. That is the right trade:
 * a person who has opened this screen and pressed save has expressed an opinion about what they saw.
 */
final class NotificationPreferenceController extends Controller
{
    /** The older six. Still returned and still written — every stored row is keyed by them. */
    private const LEGACY_CATEGORIES = ['budget', 'performance', 'sync', 'token', 'reports', 'security'];

    private const DEFAULTS_CHANNELS = ['in_app' => true, 'email' => true];

    /**
     * The rhythms a person can opt into.
     *
     * `alerts` joins the same map rather than getting a column of its own, because it answers the
     * same question — «what may reach my inbox on its own?» — and a row written before it existed
     * has no `alerts` key, which reads as «never asked» exactly as it should.
     */
    /*
     * EMAIL-INTELLIGENCE-001 — `monthly` joins the rhythms a recipient can choose.
     *
     * Ordered by period so the settings list reads as a scale rather than an arbitrary set. `alerts`
     * stays last because it is not a period at all — it is «mail me findings as they happen».
     */
    private const DIGESTS = ['daily', 'weekly', 'monthly', 'alerts'];

    public function __construct(
        private readonly NotificationChoices $choices,
        private readonly DigestScope $scope,
        private readonly TenantContext $tenants,
        private readonly ProviderRegistry $providers,
        private readonly MailUnsubscribes $unsubscribes,
    ) {}

    public function show(Request $request): JsonResponse
    {
        $row = $this->row($request);
        $tenantId = (string) $this->tenants->tenantId();
        $userId = (int) $request->user()->id;

        $this->choices->forget();

        return ApiResponse::success([
            'channels' => $row->channels ?? self::DEFAULTS_CHANNELS,
            'categories' => $row->categories ?? $this->defaultCategories(),
            'quiet_hours' => $row->quiet_hours ?? ['enabled' => false, 'start' => '22:00', 'end' => '08:00'],
            'frequency' => $row->frequency ?? 'realtime',
            'project_ids' => $row->project_ids,
            /*
             * PROJECT-DIGEST-SCOPE-001 — «all my projects» stated rather than inferred.
             *
             * `project_ids` empty has always meant «every project you may reach», and
             * `DigestScope::narrowToPreference()` still reads it exactly that way — nobody's mail
             * moves because of this line. What changes is that the CHOICE is now expressible: a
             * settings screen can offer «جميع المشاريع» and «مشاريع محددة» as two answers instead of
             * implying the first from an empty list, which is the same absent-means-everything
             * shape the portfolio scope work removed elsewhere.
             *
             * Derived, not stored. The list already IS the fact, and a column repeating it would be
             * a second thing to keep true — the first time they disagreed the digest and the screen
             * would say different things about the same person.
             */
            'digest_scope' => $this->digestScopeOf($row->project_ids),
            'available_categories' => self::LEGACY_CATEGORIES,
            'available_channels' => $this->availableChannels(),
            // `recommendations` defaults false beside the rest: a row stored before the setting
            // existed has no key, and an absent preference is not consent.
            'digests' => self::digestsFor((array) ($row->digests ?? [])),
            'available_digests' => self::DIGESTS,
            // The reader's own clock and language, which is what makes «daily» mean their morning.
            'timezone' => $row->timezone ?? 'Asia/Riyadh',
            'locale' => $row->locale ?? 'ar',
            'digest_hour' => (int) ($row->digest_hour ?? 8),
            /*
             * The DAY each summary lands on, which the schema has carried since
             * «a weekly digest may choose its day» and no endpoint ever handed back.
             *
             * `DigestSchedule` and `SendDailyDigests` have read these columns all along; the screen
             * could not show them, so it stated «Weekly, Monday morning» as a constant. That was
             * true only because nothing could change the column from its default — which is a
             * different thing from being the reader's choice, and a poor default in a market whose
             * week starts on Sunday.
             */
            'digest_weekday' => DigestSchedule::weekday($row->digest_weekday ?? null),
            'digest_monthday' => DigestSchedule::monthday($row->digest_monthday ?? null),
            'available_timezones' => timezone_identifiers_list(),
            // MAIL-011 — the catalogue, and this person's effective answer for every entry in it.
            'catalogue' => $this->catalogue(),
            'types' => $this->effectiveTypes($userId, $tenantId),
            // NOTIFICATION-CHANNELS-001 — whether WhatsApp can be switched on by THIS person today, and why not.
            'whatsapp' => WhatsAppOptInController::state($request->user(), $this->providers),
            'projects' => $this->reachableProjects($request, $tenantId),
        ], 'Notification preferences retrieved.');
    }

    /**
     * DIGESTS-CADENCE-BUDGETS-001 — the digest switches as the screen shows them: every key present, absent meaning off — exactly
     * what `DigestSchedule::perProjectKinds()` sends, so the screen and the sweep cannot disagree.
     *
     * @param  array<string,mixed>  $stored
     * @return array<string,bool>
     */
    public static function digestsFor(array $stored): array
    {
        // One key order whatever order the row was written in, so reading the document back and saving it is an exact echo.
        return array_replace(['daily' => false, 'weekly' => false, 'monthly' => false, 'alerts' => false, 'recommendations' => false,
            'per_project' => false, 'per_project_weekly' => false, 'per_project_monthly' => false, 'spend_summary' => false], $stored);
    }

    /**
     * The channels this install has, stated rather than implied — §17.4.1.
     *
     * SMS and WhatsApp are listed so nobody hunts for them, and marked unavailable while their adapter
     * is the Null one. A switch for a channel with no provider is a promise the product cannot keep.
     *
     * @return list<array{key: string, available: bool}>
     */
    private function availableChannels(): array
    {
        return [
            ['key' => 'in_app', 'available' => true],
            ['key' => 'email', 'available' => $this->providers->isConfigured('email')],
            ['key' => 'sms', 'available' => $this->providers->isConfigured('sms')],
            ['key' => 'whatsapp', 'available' => $this->providers->isConfigured('whatsapp')],
        ];
    }

    /** GET /settings/notifications/previews — the messages a manager may review. Fixtures, never a customer's mail. */
    public function previews(Request $request): JsonResponse
    {
        abort_unless($request->user()->hasPermission('settings.manage'), 403);

        return ApiResponse::success(['keys' => MailGallery::keys(), 'locales' => ['ar', 'en']], 'Available previews retrieved.');
    }

    /** One rendered fixture as a string, for a sandboxed frame, exactly as the operator console does it. */
    public function preview(Request $request, string $key): JsonResponse
    {
        abort_unless($request->user()->hasPermission('settings.manage'), 403);

        $locale = $request->query('locale') === 'en' ? 'en' : 'ar';
        $html = MailGallery::render($key, $locale);
        abort_if($html === null, 404, 'There is no such message.');

        return ApiResponse::success(['key' => $key, 'locale' => $locale, 'html' => $html], 'Preview rendered.');
    }

    public function update(Request $request): JsonResponse
    {
        $tenantId = (string) $this->tenants->tenantId();
        $userId = $request->user()->id;

        $data = $request->validate([
            'channels' => ['sometimes', 'array'],
            'channels.in_app' => ['boolean'],
            'channels.email' => ['boolean'],
            'categories' => ['sometimes', 'array'],
            'types' => ['sometimes', 'array'],
            'types.*' => ['array'],
            'types.*.email' => ['boolean'],
            'types.*.in_app' => ['boolean'],
            'types.*.whatsapp' => ['boolean'],
            'types.*.rhythm' => ['string'],
            'types.*.min_severity' => ['nullable', 'string'],
            'quiet_hours' => ['sometimes', 'nullable', 'array'],
            'quiet_hours.enabled' => ['boolean'],
            'quiet_hours.start' => ['nullable', 'date_format:H:i'],
            'quiet_hours.end' => ['nullable', 'date_format:H:i'],
            'frequency' => ['sometimes', 'in:realtime,hourly,daily'],
            'project_ids' => ['sometimes', 'nullable', 'array'],
            'project_ids.*' => ['uuid'],
            'digests' => ['sometimes', 'nullable', 'array'],
            'digests.daily' => ['boolean'],
            'digests.weekly' => ['boolean'],
            /*
             * The monthly, which `self::DIGESTS` has advertised as available all along.
             *
             * `$request->validate()` returns only the attributes it has rules for, so without this
             * line the key a client sent was dropped on the way in — the endpoint offered the
             * switch, accepted the request, answered 200, and stored nothing. The sender has
             * dispatched this digest since EMAIL-INTELLIGENCE-001 and nobody could subscribe.
             */
            'digests.monthly' => ['boolean'],
            'digests.alerts' => ['boolean'],
            /*
             * EMAIL-SETTINGS-DEPTH-001 — whether this person's digest carries approved recommendations.
             *
             * Validated explicitly rather than riding along inside the `digests` array, so an unknown
             * key cannot be stored by a client that guessed at the shape, and so this one is written
             * only when it actually arrives.
             */
            'digests.recommendations' => ['boolean'],
            // DIGESTS-VISUAL-V2-001 — one digest per project, in addition to the portfolio one. Off unless chosen.
            'digests.per_project' => ['boolean'],
            // DIGESTS-CADENCE-BUDGETS-001 — the weekly and monthly report per project, each switched on its own.
            'digests.per_project_weekly' => ['boolean'],
            'digests.per_project_monthly' => ['boolean'],
            // SPEND-SUMMARY-EXTERNAL-RECIPIENTS-001 — the weekly «ملخص الإنفاق». Off unless chosen.
            'digests.spend_summary' => ['boolean'],
            /*
             * The timezone is validated against PHP's OWN list rather than a regex.
             *
             * A stored identifier this process cannot resolve would throw inside the hourly sweep and
             * abort it — one malformed row silencing every other recipient's digest.
             */
            'timezone' => ['sometimes', 'nullable', 'string', Rule::in(timezone_identifiers_list())],
            'locale' => ['sometimes', 'nullable', 'in:ar,en'],
            'digest_hour' => ['sometimes', 'nullable', 'integer', 'between:0,23'],
            /* ISO-8601, so 1 is Monday and 7 is Sunday — the same numbering `DigestSchedule` reads. */
            'digest_weekday' => ['sometimes', 'nullable', 'integer', 'between:1,7'],
            /*
             * 1–28 and no further. A monthly set for the 29th, 30th or 31st would skip February
             * silently, which the migration refused for the same reason — so the range is closed
             * here, where a person can be told, rather than being repaired out of sight at send time.
             */
            'digest_monthday' => ['sometimes', 'nullable', 'integer', 'between:1,28'],
        ]);

        if (array_key_exists('types', $data)) {
            $data['types'] = $this->vetted($request, $data['types'], $data['digests'] ?? null);
        }

        /*
         * DIGEST-NEW-PROJECTS-001 — naming EVERY project one may reach is «all my projects», and is stored as that (null).
         *
         * Stored as ids it reads the same today and stops doing so with the next project: a list of eleven kept its owner's
         * mail at eleven while the workspace grew to seventeen. A choice that leaves something out is kept exactly as made.
         */
        if (is_array($data['project_ids'] ?? null) && $data['project_ids'] !== []) {
            $reach = $this->scope->visibleProjectIds($request->user(), $tenantId);
            if ($reach !== [] && array_diff($reach, array_map('strval', $data['project_ids'])) === []) {
                $data['project_ids'] = null;
            }
        }

        $existing = DB::table('notification_preferences')
            ->where('tenant_id', $tenantId)->where('user_id', $userId)
            ->whereNull('client_workspace_id')->first();

        /*
         * Only the keys that arrived.
         *
         * `updateOrInsert` with a full array of columns is how the old screen erased the digest
         * opt-ins: a client that does not know about a setting must not be able to clear it. A key
         * that is present and null is still an instruction («no project scope») and is written; a
         * key that is absent is left exactly as it was.
         */
        /*
         * DIGESTS-CADENCE-BUDGETS-001 — `digests` is MERGED key by key into what is stored.
         *
         * It used to replace the whole map, so a client that sent the five switches it knew about erased `per_project` (and
         * would erase the two new per-project rhythms) without anybody touching them — the same «a client that does not know
         * about a setting must not be able to clear it» rule the columns below already keep. A null `digests` still clears.
         */
        if (array_key_exists('digests', $data) && is_array($data['digests'])) {
            $stored = $existing === null || $existing->digests === null ? [] : (array) json_decode((string) $existing->digests, true);
            $data['digests'] = array_replace($stored, $data['digests']);
        }

        $write = [];
        foreach (['channels', 'categories', 'types', 'quiet_hours', 'project_ids', 'digests'] as $json) {
            if (array_key_exists($json, $data)) {
                $write[$json] = $data[$json] === null ? null : json_encode($data[$json]);
            }
        }
        foreach (['frequency', 'timezone', 'locale', 'digest_hour', 'digest_weekday', 'digest_monthday'] as $scalar) {
            if (array_key_exists($scalar, $data) && $data[$scalar] !== null) {
                $write[$scalar] = $data[$scalar];
            }
        }

        $write['updated_at'] = now();

        if ($existing === null) {
            DB::table('notification_preferences')->insert($write + [
                'id' => (string) Str::uuid(),
                'tenant_id' => $tenantId,
                'user_id' => $userId,
                // NOT NULL on the original table, so a first write has to say something.
                'channels' => $write['channels'] ?? json_encode(self::DEFAULTS_CHANNELS),
                'categories' => $write['categories'] ?? json_encode($this->defaultCategories()),
                'created_at' => now(),
            ]);
        } else {
            DB::table('notification_preferences')->where('id', $existing->id)->update($write);
        }

        // The resolver memoises per request; without this the response would describe the row as it
        // was before this write.
        $this->choices->forget();
        $this->restoreWhatWasTurnedBackOn((int) $userId, $tenantId, $data);

        return $this->show($request);
    }

    /**
     * EMAIL-GAPS — a person who switches a message back on has overruled their old unsubscribe click.
     *
     * Only an explicit `true` does. An unsubscribe also switched the preference off, so reading the
     * document back and saving it unchanged sends `false` for that type and leaves the row alone.
     *
     * @param  array<string, mixed>  $data
     */
    private function restoreWhatWasTurnedBackOn(int $userId, string $tenantId, array $data): void
    {
        foreach ((array) ($data['types'] ?? []) as $type => $choice) {
            if (((array) $choice)['email'] ?? false) {
                $this->unsubscribes->restore($userId, $tenantId, (string) $type);
            }
        }

        foreach (MessageCatalogue::DIGEST_SWITCH as $type => $digest) {
            if (($data['digests'][$digest] ?? false) === true) {
                $this->unsubscribes->restore($userId, $tenantId, $type);
            }
        }

        if (($data['digests']['alerts'] ?? false) === true) {
            $this->unsubscribes->restore($userId, $tenantId, MailUnsubscribes::ALERTS);
        }

        if (($data['digests']['spend_summary'] ?? false) === true) {
            $this->unsubscribes->restore($userId, $tenantId, MailUnsubscribes::SPEND);
        }

        // DIGESTS-CADENCE-BUDGETS-001 — the report per project has its own unsubscribe per rhythm, and switching it back on lifts it.
        foreach (MailUnsubscribes::PROJECT_SCOPES as $scope => $key) {
            if (($data['digests'][$key] ?? false) === true) {
                $this->unsubscribes->restore($userId, $tenantId, $scope);
            }
        }
    }

    /**
     * Refuse a switch that would be a lie, and drop the ones that are only an echo.
     *
     * ## Reading the document back must be a no-op
     *
     * `show()` returns an EFFECTIVE map covering every type, including the mandatory ones and the two
     * digests. The obvious client — and the account page is exactly this client — reads that
     * document, changes one field, and sends the whole thing back. If every key it cannot control
     * were a 422, the screen would break on a save that changed nothing.
     *
     * So an entry that merely restates what is already true is dropped, and only a CONTRADICTION is
     * refused. That is the difference between «you cannot say that» and «you may not decide that».
     *
     * ## The three refusals, kept separate
     *
     * They are three different mistakes, and «invalid input» would tell nobody which one they made:
     *
     * - **An unknown type.** There is no message by that name, so a stored switch for it would sit in
     *   the row forever controlling nothing.
     * - **Switching off a mandatory type.** A password reset or a security alert has no off switch —
     *   see `MessageCatalogue`. Accepting the key and ignoring it would be worse than refusing: the
     *   screen would show it as off while the mail kept arriving.
     * - **A rhythm that type does not offer.** Nothing batches an invoice or a new conversation
     *   message, so storing `weekly` against one would hold it for a digest that will never carry it.
     *
     * @param  array<string, mixed>  $types
     * @param  array<string, mixed>|null  $digests  as submitted in the same request, if it was
     * @return array<string, array<string, mixed>> what will actually be stored
     */
    private function vetted(Request $request, array $types, ?array $digests): array
    {
        $stored = [];

        foreach ($types as $key => $choice) {
            $type = (string) $key;
            $choice = is_array($choice) ? $choice : [];

            if (! MessageCatalogue::has($type)) {
                abort(422, "There is no message type called «{$type}».");
            }

            $this->assertWhatsAppMayBeChosen($request, $type, $choice);

            if (MessageCatalogue::isMandatory($type)) {
                if (($choice['min_severity'] ?? null) !== null) {
                    abort(422, "«{$type}» is sent whenever it applies and cannot be narrowed.");
                }

                foreach (['email', 'in_app'] as $channel) {
                    if (array_key_exists($channel, $choice) && $choice[$channel] !== true) {
                        abort(422, "«{$type}» is sent whenever it applies and cannot be switched off.");
                    }
                }

                // The one thing a person may add to a message that cannot be switched off: a second place to be told.
                if (array_key_exists('whatsapp', $choice)) {
                    $stored[$type] = ['whatsapp' => (bool) $choice['whatsapp']];
                }

                continue;
            }

            if (isset(MessageCatalogue::DIGEST_SWITCH[$type])) {
                $which = MessageCatalogue::DIGEST_SWITCH[$type];
                $truth = $digests !== null
                    ? ($digests[$which] ?? false) === true
                    : $this->choices->wants((int) $request->user()->id, (string) $this->tenants->tenantId(), $type, 'email');

                if (array_key_exists('email', $choice) && $choice['email'] !== $truth) {
                    abort(422, "«{$type}» is switched through the digest opt-ins, not per type.");
                }

                continue;
            }

            $importance = $choice['min_severity'] ?? null;
            if ($importance !== null && ! in_array($importance, MessageCatalogue::IMPORTANCE, true)) {
                abort(422, "«{$importance}» is not an importance level.");
            }

            $rhythm = $choice['rhythm'] ?? null;
            if ($rhythm !== null && ! in_array($rhythm, MessageCatalogue::rhythmsFor($type), true)) {
                abort(422, "«{$type}» cannot be sent on a «{$rhythm}» rhythm.");
            }

            $stored[$type] = $choice;
        }

        return $stored;
    }

    /**
     * WhatsApp is the one channel nobody has by default, so «on» is refused unless it could actually work.
     *
     * Reading the document back sends `false` for every type and must stay a no-op; only a CONTRADICTION is
     * refused: `true` for a type the policy never sends there, or for a person with no provider or no
     * confirmed opt-in. A switch that shows on and sends nothing is the promise this product does not make.
     *
     * @param  array<string, mixed>  $choice
     */
    private function assertWhatsAppMayBeChosen(Request $request, string $type, array $choice): void
    {
        if (($choice['whatsapp'] ?? false) !== true) {
            return;
        }

        if ((NotificationChannelPolicy::for($type)['whatsapp'] ?? 'never') !== 'planned') {
            abort(422, "«{$type}» is never sent on WhatsApp.");
        }

        $state = WhatsAppOptInController::state($request->user(), $this->providers);

        if (! $state['provider_configured']) {
            abort(422, 'WhatsApp is not available yet: no provider is configured.');
        }

        if (! $state['opted_in']) {
            abort(422, 'WhatsApp cannot be switched on before this number has a confirmed opt-in.');
        }
    }

    /** @return array{in_app: bool, email: string, whatsapp: string} */
    private function channelsOf(string $type): array
    {
        $policy = NotificationChannelPolicy::for($type);

        return [
            'in_app' => $policy['in_app'] ?? true,
            'email' => $policy['email'] ?? 'immediate',
            'whatsapp' => $policy['whatsapp'] ?? 'never',
        ];
    }

    /**
     * The catalogue, grouped for the screen, with everything the screen needs to be honest about.
     *
     * `sent_by` is not rendered — it is here so a developer reading the response can see that every
     * switch belongs to something that exists.
     *
     * @return list<array{key: string, types: list<array<string, mixed>>}>
     */
    private function catalogue(): array
    {
        $out = [];

        foreach (MessageCatalogue::CATEGORIES as $category) {
            $types = [];
            foreach (MessageCatalogue::inCategory($category) as $type) {
                $definition = MessageCatalogue::get($type);
                $types[] = [
                    'key' => $type,
                    'mandatory' => $definition['mandatory'],
                    'rhythms' => $definition['rhythms'],
                    // The two digest rows are switched through `digests`, and the screen has to know
                    // that or it renders a checkbox that writes to nothing.
                    'digest_switch' => MessageCatalogue::DIGEST_SWITCH[$type] ?? null,
                    'sent_by' => $definition['sent_by'],
                    // NOTIFICATION-CHANNELS-001 — what the PRODUCT does with it, from the one policy: a dash on the
                    // screen where there is no bell item, a lock where there is no switch.
                    'channels' => $this->channelsOf($type),
                ];
            }

            if ($types !== []) {
                $out[] = ['key' => $category, 'types' => $types];
            }
        }

        return $out;
    }

    /**
     * What will actually happen, per type, for this person today.
     *
     * @return array<string, array{email: bool, in_app: bool, rhythm: string, min_severity: ?string, whatsapp: bool}>
     */
    private function effectiveTypes(int $userId, string $tenantId): array
    {
        $out = [];

        foreach (MessageCatalogue::keys() as $type) {
            $out[$type] = [
                'email' => $this->choices->wants($userId, $tenantId, $type, 'email'),
                'in_app' => $this->choices->wants($userId, $tenantId, $type, 'in_app'),
                'rhythm' => $this->choices->rhythm($userId, $tenantId, $type),
                'min_severity' => $this->choices->minSeverity($userId, $tenantId, $type),
                'whatsapp' => $this->choices->whatsapp($userId, $tenantId, $type),
            ];
        }

        return $out;
    }

    /**
     * The projects this person may narrow their digest to.
     *
     * DIGEST-NEW-PROJECTS-001 — Owner 2026-12-23 («ويم ماركت غير مدرج ضمن القائمة»): the CEILING, before this person's own choice.
     * The list was built from the choice it edits, so a project created after somebody had named theirs was never offered: it could
     * not be ticked, its summaries, alerts and notices never came, and nothing on the screen said so.
     *
     * Still `DigestScope`, the same ceiling the digest itself is built against — so the list
     * cannot offer a project whose figures would then be withheld. Client-qualified for the reason
     * MAIL-010 records: project names are only unique inside a client.
     *
     * @return list<array{id: string, name: string, client_name: ?string}>
     */
    private function reachableProjects(Request $request, string $tenantId): array
    {
        $ids = $this->scope->visibleProjectIds($request->user(), $tenantId);

        if ($ids === []) {
            return [];
        }

        return Project::query()->where('tenant_id', $tenantId)->whereIn('id', $ids)
            ->with('clientWorkspace:id,name')->orderBy('name')->get(['id', 'name', 'client_workspace_id'])
            ->map(static fn (Project $p): array => [
                'id' => (string) $p->id,
                'name' => (string) $p->name,
                'client_name' => $p->clientWorkspace?->name,
            ])->all();
    }

    private function row(Request $request): object
    {
        $tenantId = (string) $this->tenants->tenantId();
        $row = DB::table('notification_preferences')
            ->where('tenant_id', $tenantId)->where('user_id', $request->user()->id)
            ->whereNull('client_workspace_id')->first();
        if ($row) {
            foreach (['channels', 'categories', 'types', 'quiet_hours', 'project_ids', 'digests'] as $k) {
                $row->{$k} = $row->{$k} !== null ? json_decode($row->{$k}, true) : null;
            }
        }

        return $row ?? (object) [
            'channels' => null, 'categories' => null, 'types' => null, 'quiet_hours' => null, 'frequency' => null,
            'project_ids' => null, 'digests' => null, 'timezone' => null, 'locale' => null, 'digest_hour' => null,
            'digest_weekday' => null, 'digest_monthday' => null,
        ];
    }

    /** @return array<string, array<string,bool>> */
    /**
     * «All the projects I may reach», or «these ones».
     *
     * The stored shape is a JSON list; empty or absent has always meant the whole ceiling. This
     * names that rather than changing it.
     */
    private function digestScopeOf(mixed $projectIds): string
    {
        $chosen = is_string($projectIds) ? json_decode($projectIds, true) : $projectIds;

        return is_array($chosen) && $chosen !== [] ? 'selected' : 'all';
    }

    private function defaultCategories(): array
    {
        $out = [];
        foreach (self::LEGACY_CATEGORIES as $c) {
            $out[$c] = ['in_app' => true, 'email' => $c !== 'performance'];
        }

        return $out;
    }
}
