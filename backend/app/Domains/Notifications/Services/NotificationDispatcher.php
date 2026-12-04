<?php

declare(strict_types=1);

namespace App\Domains\Notifications\Services;

use App\Domains\Notifications\Control\WorkspaceReplyTo;
use App\Domains\Notifications\Engine\Mail\EnvelopeMailer;
use App\Domains\Notifications\Internal\LegacyBridge;
use App\Domains\Notifications\Mail\OperationalMail;
use App\Domains\Notifications\Models\AppNotification;
use App\Domains\Notifications\Models\NotificationDelivery;
use App\Domains\Notifications\Providers\ProviderRegistry;
use App\Domains\Notifications\Push\PushDispatcher;
use App\Domains\Notifications\Push\SendPushNotification;
use App\Domains\Notifications\Support\BellKind;
use App\Domains\Notifications\Support\MailLinkContext;
use App\Domains\Notifications\Support\MessageCatalogue;
use App\Domains\Notifications\Support\NotificationChannelPolicy;
use App\Domains\Notifications\Support\NotificationReach;
use App\Models\User;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Throwable;

/**
 * The single entry point for raising a notification. Handles, in order:
 *   1. DEDUPLICATION — a stable dedup_key collapses repeats within a window (no notification storms);
 *   2. PREFERENCES — per-user, optionally per-client, per-category channel toggles;
 *   3. QUIET HOURS — email is held (suppressed_by_quiet_hours) during the user's quiet window;
 *   4. DELIVERY LOG — one row per channel with an explicit state.
 * Email never records "sent" — it stays awaiting_credentials until a real mail provider is wired.
 */
final class NotificationDispatcher
{
    private const DEDUP_WINDOW_MINUTES = 60;

    public function __construct(
        private readonly ProviderRegistry $providers,
        private readonly NotificationChoices $choices,
        private readonly SpendAudience $audience,
        private readonly WhatsAppChannel $whatsapp,
        private readonly PushDispatcher $push,
    ) {}

    /**
     * Notification type → preference category.
     *
     * Kept for the types that are NOT in `MessageCatalogue` — request-lifecycle strings such as
     * `request.journey.approved`, which are generated per state and cannot be enumerated. A type the
     * catalogue knows is answered by `NotificationChoices` instead, which reads the person's per-type
     * switch first and only then falls back to a map like this one.
     */
    private const CATEGORY = [
        'budget_risk' => 'budget',
        'sync_failed' => 'sync',
        'token_expiring' => 'token',
        'report_ready' => 'reports',
        'report_failed' => 'reports',
        'security' => 'security',
    ];

    /** The email outcome of the last dispatch ({@see lastEmailStatus()}). */
    private ?string $lastEmail = null;

    /**
     * @param  array<string,mixed>  $p  requires tenant_id, type, title; optional user_id, client_workspace_id,
     *                                  project_id, severity, message, source, entity_type, entity_id,
     *                                  action_url, dedup_extra
     * @return AppNotification|null the created notification, or null if deduped / suppressed in-app
     */
    public function dispatch(array $p): ?AppNotification
    {
        $this->lastEmail = null;
        $tenantId = (string) $p['tenant_id'];
        $userId = $p['user_id'] ?? null;
        $type = (string) $p['type'];
        $category = self::CATEGORY[$type] ?? 'performance';
        // The catalogue type a person's per-type switch is filed under: `request.assigned` → `request`.
        $switchKey = NotificationChannelPolicy::switchKey($type);
        $dedupKey = $this->dedupKey($tenantId, $userId, $type, $p);
        // NOTIF-BELL-001 — the finding itself, named once: from the producer, else from the type when the type says it all.
        $kind = isset($p['kind']) && is_string($p['kind']) && $p['kind'] !== '' ? $p['kind'] : BellKind::forType($type);

        /*
         * NOTIF-BELL-001 — a finding is ONE notification per day, and a repeat UPDATES it.
         *
         * Keyed by kind + object + the day on the Riyadh calendar (+ recipient). Until now a repeat inside the
         * 60-minute window was dropped and one after it was a brand-new row, so a campaign stuck at 90% for a week
         * filled the bell with the same line. Now the second sweep of the day refreshes the row's wording and figures,
         * counts the repeat, and — only when the finding got worse — brings it back as unread. No second email,
         * no second push: a repeat is not a new event.
         */
        $checked = false;
        if (($p['upsert_daily'] ?? false) === true && $kind !== null) {
            $dayKey = $this->dayKey($tenantId, $userId, $kind, $p);
            // ONE read answers both questions: is there a notification for this finding today, or a ledger tombstone for it.
            $existing = AppNotification::query()->where('tenant_id', $tenantId)
                ->when($userId !== null, fn ($q) => $q->where('user_id', $userId), fn ($q) => $q->whereNull('user_id'))
                ->where('dedup_key', $dayKey)->latest('created_at')->first();
            if ($existing !== null && $existing->type !== 'suppressed') {
                return $this->refresh($existing, $p);
            }
            // A tombstone (the person switched this off) inside the window is a repeat of a refusal, as it always was.
            if ($existing !== null && $existing->created_at >= Carbon::now()->subMinutes(self::DEDUP_WINDOW_MINUTES)) {
                return null;
            }
            $dedupKey = $dayKey;
            $checked = true;
        }

        // 1) Dedup — an identical notification within the window is collapsed.
        if (! $checked && $this->isDuplicate($tenantId, $userId, $dedupKey)) {
            return null;
        }

        $clientWorkspaceId = $p['client_workspace_id'] ?? null;

        // NOTIFY-REACH-GATE-001 — the last door: a person is told only about projects and clients inside their own reach.
        if ($userId !== null && ! app(NotificationReach::class)->allows(
            (int) $userId,
            $tenantId,
            isset($p['project_id']) && $p['project_id'] !== '' ? (string) $p['project_id'] : null,
            $clientWorkspaceId !== null && $clientWorkspaceId !== '' ? (string) $clientWorkspaceId : null,
        )) {
            $this->logDelivery($tenantId, null, 'in_app', 'refused_out_of_reach', $dedupKey);

            return null;
        }

        $prefs = $this->preferences($tenantId, $userId, $clientWorkspaceId);
        $perClient = $this->hasClientOverride($tenantId, $userId, $clientWorkspaceId);
        $inAppEnabled = $this->wants($prefs, $tenantId, $userId, $switchKey, $category, 'in_app', $perClient);
        $emailEnabled = $this->wants($prefs, $tenantId, $userId, $switchKey, $category, 'email', $perClient);
        /*
         * The recipient's own night — MAIL-013.
         *
         * This compared the window against the SERVER's clock until now, so «22:00 to 08:00» meant
         * whatever the container thought the hour was. For readers in Riyadh on a UTC host that is a
         * three-hour error in both directions. `NotificationChoices` converts through their stored
         * timezone, which is the same value the digest schedule already uses.
         */
        $inQuietHours = $userId !== null && ! $perClient
            ? $this->choices->inQuietHours($userId, $tenantId)
            : $this->inQuietHours($prefs);

        /*
         * BUDGET-STRICT-ALERT-001 — an `urgent` notice (a budget overspent while its campaigns still spend, or spend with no
         * budget) is delivered in-app and by email whatever the person's switches or quiet hours say. Only the reach gate
         * above, which no notice passes, still applies.
         */
        if (($p['urgent'] ?? false) === true) {
            $inAppEnabled = true;
            $emailEnabled = true;
            $inQuietHours = false;
        }

        // 2) In-app: respect the user's per-category choice; if off, record suppression and stop.
        if (! $inAppEnabled) {
            $this->logDelivery($tenantId, null, 'in_app', 'suppressed_by_preference', $dedupKey);

            return null;
        }

        $notification = AppNotification::create([
            'tenant_id' => $tenantId,
            'client_workspace_id' => $p['client_workspace_id'] ?? null,
            'project_id' => $p['project_id'] ?? null,
            'user_id' => $userId,
            'type' => $type,
            'severity' => $p['severity'] ?? 'info',
            'title' => $p['title'],
            'message' => $p['message'] ?? null,
            'source' => $p['source'] ?? null,
            'entity_type' => $p['entity_type'] ?? null,
            'entity_id' => isset($p['entity_id']) ? (string) $p['entity_id'] : null,
            'action_url' => $p['action_url'] ?? null,
            'status' => 'unread',
            'dedup_key' => $dedupKey,
            'kind' => $kind,
            'repeat_count' => 1,
            'last_seen_at' => Carbon::now(),
            // DIGESTS-VISUAL-V2-001 — the Arabic wording, when the producer wrote it, so the bell is not English under an Arabic title.
            'title_ar' => ! empty($p['title_ar']) ? (string) $p['title_ar'] : null,
            'message_ar' => ! empty($p['message_ar']) ? (string) $p['message_ar'] : null,
        ]);

        // In-app is delivered immediately (a passive inbox is not silenced by quiet hours).
        $this->logDelivery($tenantId, (string) $notification->id, 'in_app', 'sent', $dedupKey);

        /*
         * 3) Email — EMAIL-DELIVERY-LEDGER-001.
         *
         * This row said `sent` whenever a provider was configured, and nothing here sent anything. So on
         * a live install the log claimed an email for every bell notification. The row now states what
         * actually happens to it: mailed here, mailed by its own sender with its own ledger, or not
         * mailed at all. A preference or quiet hours still come first.
         */
        $emailStatus = ! $emailEnabled ? 'suppressed_by_preference'
            : ($inQuietHours ? 'suppressed_by_quiet_hours' : $this->email($notification, $tenantId, $userId, $type, $switchKey, $p));
        $this->lastEmail = $emailStatus;
        $this->logDelivery($tenantId, (string) $notification->id, 'email', $emailStatus, $dedupKey);

        /*
         * 4) WhatsApp — a channel a person adds on top, never one they receive by default.
         *
         * A row is written only when this person has switched THIS type on for WhatsApp, so the
         * ledger holds attempts and refusals that mean something. Nothing here reaches a vendor
         * unless a provider reports configured AND the number has an opt-in; see `WhatsAppChannel`.
         */
        if ($userId !== null && $switchKey !== null && $this->choices->whatsapp($userId, $tenantId, $switchKey)) {
            // WHATSAPP-AGENT-001 — the vendor's message id rides on the row, so its delivered/read/failed callbacks find it.
            $this->logDelivery($tenantId, (string) $notification->id, 'whatsapp', $this->whatsappState($notification, $userId, $switchKey, $inQuietHours, $p), $dedupKey, $this->whatsapp->lastMessageId());
        }

        // NOTIF-PUSH-001 — a phone is rung only for the few things that warrant it, off this call, and never at the bell's expense.
        $this->ring($notification);
        // NOTIF-V2-FOLLOWUP-001 — the finding may open a follow-up task; the bell itself is unchanged.
        LegacyBridge::seen($notification);

        return $notification;
    }

    /** Queue the pushes for this notification when it is one that may ring a phone. */
    private function ring(AppNotification $notification): void
    {
        try {
            if ($this->push->wants($notification)) {
                SendPushNotification::dispatch((string) $notification->id);
            }
        } catch (Throwable $e) {
            report($e);
        }
    }

    /**
     * What happens to the email half of one notification.
     *
     * `NotificationChannelPolicy::routeFor()` says who sends it. `dispatcher` is sent from here, through
     * `TransactionalMailer` — the one mailer, its ledger row, the unsubscribe and the daily allowance.
     * `elsewhere` has a sender of its own whose ledger is the truth. Anything else is not mailed: a
     * type nobody classified is a decision to make in the policy, not a side effect of being honest here.
     *
     * Before a message is composed, in this order: a spend-bearing message is withheld from a member
     * whose membership withholds money; a type held for a digest is held; a floor on importance is
     * honoured; and one person is mailed at most `EMAIL_CEILING_PER_HOUR` times for one type, so a rule
     * matching two hundred campaigns is a bell with two hundred items and an inbox with five.
     *
     * @param  array<string,mixed>  $p
     */
    private function email(AppNotification $notification, string $tenantId, ?int $userId, string $type, ?string $switchKey, array $p): string
    {
        if (! $this->providers->isConfigured('email')) {
            return 'awaiting_credentials';
        }

        $route = NotificationChannelPolicy::routeFor($type, isset($p['source']) ? (string) $p['source'] : null);

        if ($route === 'elsewhere') {
            return 'handled_elsewhere';
        }

        $user = $userId === null ? null : User::query()->find($userId);

        if ($route !== 'dispatcher' || $switchKey === null || $user === null || $user->email === null) {
            return 'in_app_only';
        }

        $policy = (array) NotificationChannelPolicy::for($type);

        if (($policy['spend_bearing'] ?? false) && ! $this->audience->mayReceive($user, isset($p['project_id']) ? (string) $p['project_id'] : null)) {
            return 'suppressed_client_audience';
        }

        $urgent = ($p['urgent'] ?? false) === true;
        if (! $urgent && ($policy['digestible'] ?? false) && $this->choices->rhythm($userId, $tenantId, $switchKey) !== 'immediate') {
            return 'held_for_digest';
        }

        $severity = (string) ($notification->severity ?? 'info');
        $severity = $severity === 'error' ? 'critical' : $severity;

        if (! $urgent && ! $this->choices->meetsImportance($userId, $tenantId, $switchKey, $severity)) {
            return 'suppressed_by_importance';
        }

        $recent = DB::table('mail_deliveries')
            ->where('user_id', $userId)->where('kind', $switchKey)
            ->where('created_at', '>=', Carbon::now()->subHour())
            ->count();

        if (! $urgent && $recent >= NotificationChannelPolicy::EMAIL_CEILING_PER_HOUR) {
            return 'suppressed_by_ceiling';
        }

        $locale = in_array($user->locale, ['ar', 'en'], true) ? (string) $user->locale : 'ar';
        $title = $locale === 'ar' && ! empty($p['title_ar']) ? (string) $p['title_ar'] : (string) $notification->title;
        $detail = $locale === 'ar' && ! empty($p['message_ar']) ? (string) $p['message_ar'] : (string) ($notification->message ?? $title);
        $url = (string) ($notification->action_url ?? '');
        $path = parse_url($url, PHP_URL_PATH);
        $query = parse_url($url, PHP_URL_QUERY);

        return app(TransactionalMailer::class)->queue(
            recipient: (string) $user->email,
            mail: new OperationalMail(
                kind: $switchKey,
                severity: $severity,
                title: $title,
                detail: $detail,
                context: 'CampaignsHub',
                lang: $locale,
                recipientName: (string) $user->name,
                // MAIL-LINK-RECIPIENT-001 — the producer's portal-relative page (`/budgets?project=…`), in THIS reader's portal and
                // with the workspace, fixed now because the mail is rendered later by a worker.
                path: MailLinkContext::pathFor((int) $userId, $tenantId, is_string($path) && $path !== '' ? $path.(is_string($query) ? '?'.$query : '') : '/account/notifications'),
                // FIN-LOOP-001 — a producer that can draw its problem passes the shape; the shell draws it.
                viz: isset($p['viz']) && is_array($p['viz']) ? $p['viz'] : null,
                // FINANCE-CHASE-001 — the button's verb, the ordered steps and the copies, when the producer names them.
                action: self::localised($p, 'action_label', $locale),
                steps: self::localised($p, 'steps', $locale),
                copyTo: self::shownCopy($p, $tenantId, (string) $user->email),
            ),
            kind: $switchKey,
            template: 'mail.operational',
            locale: $locale,
            tenantId: $tenantId,
            userId: $userId,
            dedupKey: 'bell:'.$notification->id,
            // UNSUBSCRIBE-MANDATORY-001 — an urgent notice is mandatory all the way to the inbox: no switch, no earlier
            // unsubscribe and no footer link stands between it and the reader.
            mandatory: $urgent,
        );
    }

    /**
     * What happened to the email half of the last {@see dispatch()}: `queued` / `sent` / `already_sent` when it went out, a
     * suppression or refusal otherwise, null when nothing was composed (deduplicated, or no bell).
     */
    public function lastEmailStatus(): ?string
    {
        return $this->lastEmail;
    }

    /** True when the last {@see dispatch()} mailed its reader (now, or already earlier for the same notice). */
    public function lastMailed(): bool
    {
        return in_array($this->lastEmail, ['queued', 'sent', 'already_sent'], true);
    }

    /**
     * MAIL-CC-PRIVATE-001 — Owner 2026-12-02: «الإيميل يوصل إلى الموظف وفق اختصاصه وCC إلى مدير المساحة، لكن ما تضيف كل المدراء؛ كل
     * مدير مساحة يوصله بشكل مستقل بدون ما يطلع على باقي المدراء».
     *
     * A producer's copy list is reduced to ONE address: this workspace's own manager (its founding active owner, the address every
     * member mail answers to — {@see WorkspaceReplyTo::administrator()}), and only when the producer named him and he is not the
     * reader. No other manager, no other workspace's address, never a list. The copy is shown, not delivered: he receives his own
     * copy of the notice ({@see EnvelopeMailer}).
     *
     * @param  array<string,mixed>  $p
     * @return list<string>
     */
    private static function shownCopy(array $p, string $tenantId, string $reader): array
    {
        if (! isset($p['cc']) || ! is_array($p['cc']) || $p['cc'] === []) {
            return [];
        }
        $manager = WorkspaceReplyTo::administrator($tenantId);
        if ($manager === null || strcasecmp($manager, trim($reader)) === 0) {
            return [];
        }
        foreach ($p['cc'] as $address) {
            if (strcasecmp(trim((string) $address), $manager) === 0) {
                return [$manager];
            }
        }

        return [];
    }

    /**
     * FINANCE-CHASE-001 — a producer's optional wording in the reader's language: `{$key}_ar` for Arabic, `{$key}` otherwise.
     *
     * @param  array<string,mixed>  $p
     */
    private static function localised(array $p, string $key, string $locale): ?string
    {
        $v = $locale === 'ar' && ! empty($p[$key.'_ar']) ? $p[$key.'_ar'] : ($p[$key] ?? null);

        return is_string($v) && trim($v) !== '' ? $v : null;
    }

    /** @param  array<string,mixed>  $p */
    private function whatsappState(AppNotification $notification, int $userId, string $switchKey, bool $inQuietHours, array $p): string
    {
        try {
            return $this->whatsapp->deliver($notification, $userId, $switchKey, $inQuietHours, isset($p['project_id']) ? (string) $p['project_id'] : null);
        } catch (Throwable $e) {
            // A vendor or a bug must not take the bell down with it; the ledger says it failed and the log says why.
            Log::warning('WhatsApp delivery failed before the vendor answered.', ['type' => $switchKey, 'error' => $e::class]);

            return 'failed';
        }
    }

    /**
     * Update the day's row for a finding that came round again.
     *
     * @param  array<string,mixed>  $p
     */
    private function refresh(AppNotification $n, array $p): AppNotification
    {
        $rank = ['info' => 0, 'success' => 0, 'warning' => 1, 'error' => 2, 'critical' => 2];
        $new = (string) ($p['severity'] ?? $n->severity);
        $worse = ($rank[$new] ?? 0) > ($rank[(string) $n->severity] ?? 0);

        $fields = [
            'severity' => $worse ? $new : $n->severity,
            'title' => $p['title'] ?? $n->title,
            'message' => $p['message'] ?? $n->message,
            'title_ar' => ! empty($p['title_ar']) ? (string) $p['title_ar'] : $n->title_ar,
            'message_ar' => ! empty($p['message_ar']) ? (string) $p['message_ar'] : $n->message_ar,
            'repeat_count' => ((int) $n->repeat_count) + 1,
            'last_seen_at' => Carbon::now(),
        ];
        if ($worse) {
            $fields += ['status' => 'unread', 'read_at' => null];
            DB::table('notification_reads')->where('notification_id', $n->id)->delete();
        }
        $n->forceFill($fields)->save();
        // A finding that got worse (a warning that became critical) is news; a plain repeat is not.
        if ($worse) {
            $this->ring($n);
        }
        LegacyBridge::seen($n);

        return $n;
    }

    /** @param  array<string,mixed>  $p */
    private function dayKey(string $tenantId, ?int $userId, string $kind, array $p): string
    {
        return hash('sha256', implode('|', [
            'day', $tenantId, $userId ?? 'tenant', $kind,
            $p['entity_type'] ?? '', $p['entity_id'] ?? '', $p['dedup_extra'] ?? '',
            Carbon::now('Asia/Riyadh')->toDateString(),
        ]));
    }

    /** @param  array<string,mixed>  $p */
    private function dedupKey(string $tenantId, ?int $userId, string $type, array $p): string
    {
        return hash('sha256', implode('|', [
            $tenantId, $userId ?? 'tenant', $type,
            $p['entity_type'] ?? '', $p['entity_id'] ?? '', $p['dedup_extra'] ?? '',
        ]));
    }

    private function isDuplicate(string $tenantId, ?int $userId, string $dedupKey): bool
    {
        return AppNotification::query()
            ->where('tenant_id', $tenantId)
            ->when($userId !== null, fn ($q) => $q->where('user_id', $userId), fn ($q) => $q->whereNull('user_id'))
            ->where('dedup_key', $dedupKey)
            ->where('created_at', '>=', Carbon::now()->subMinutes(self::DEDUP_WINDOW_MINUTES))
            ->exists();
    }

    private function logDelivery(string $tenantId, ?string $notificationId, string $channel, string $status, string $dedupKey, ?string $providerMessageId = null): void
    {
        // Suppression-only rows (no notification) still need a tenant-scoped ledger entry.
        NotificationDelivery::create([
            'tenant_id' => $tenantId,
            'notification_id' => $notificationId ?? $this->placeholderNotificationId($tenantId, $dedupKey),
            'channel' => $channel,
            'status' => $status,
            'attempts' => in_array($status, ['sent', 'failed', 'retrying'], true) ? 1 : 0,
            'dedup_key' => $dedupKey,
            'last_attempt_at' => $status === 'sent' ? Carbon::now() : null,
            'provider_message_id' => $providerMessageId,
        ]);
    }

    /**
     * A suppressed-by-preference in-app notification has no AppNotification row, but the deliveries table
     * has a NOT NULL FK. We record the suppression against a lightweight tombstone notification so the
     * delivery ledger stays complete and auditable.
     */
    private function placeholderNotificationId(string $tenantId, string $dedupKey): string
    {
        $n = AppNotification::create([
            'tenant_id' => $tenantId, 'user_id' => null, 'type' => 'suppressed', 'severity' => 'info',
            'title' => 'suppressed', 'status' => 'resolved', 'dedup_key' => $dedupKey, 'resolved_at' => Carbon::now(),
        ]);

        return (string) $n->id;
    }

    /** @return array<string,mixed>|null */
    private function preferences(string $tenantId, ?int $userId, ?string $clientWorkspaceId): ?array
    {
        if ($userId === null) {
            return null; // tenant-level notifications: no per-user preference to honor
        }
        // Prefer a per-client override row, then the user's global row.
        $row = DB::table('notification_preferences')
            ->where('tenant_id', $tenantId)->where('user_id', $userId)
            ->where(function ($q) use ($clientWorkspaceId) {
                $q->where('client_workspace_id', $clientWorkspaceId);
                if ($clientWorkspaceId !== null) {
                    $q->orWhereNull('client_workspace_id');
                }
            })
            ->orderByRaw('client_workspace_id IS NULL') // non-null (specific) first
            ->first();
        if ($row === null) {
            return null;
        }

        return [
            'channels' => $row->channels ? json_decode($row->channels, true) : null,
            'categories' => $row->categories ? json_decode($row->categories, true) : null,
            'quiet_hours' => $row->quiet_hours ? json_decode($row->quiet_hours, true) : null,
        ];
    }

    /**
     * Does this person want this message on this channel — MAIL-011.
     *
     * Two paths, and the split is not arbitrary:
     *
     * - A type the catalogue knows goes through `NotificationChoices`, so the switch a person sees on
     *   their preferences screen is the switch that decides. That is the whole point of the unit: the
     *   screen used to offer six category checkboxes that controlled far more than they named.
     * - A type it does not know keeps the older category route below. `request.journey.approved` and
     *   its siblings are generated from a state machine and cannot be listed in a catalogue, and
     *   silently reclassifying them would move somebody's existing choice without telling them.
     *
     * A tenant-wide notification has no `$userId` and therefore no preference to honour.
     *
     * `$perClient` is the third case: this person has a preference row for THIS client workspace, and
     * a per-client row is a deliberate narrowing that the per-type screen does not yet write. Honour
     * it as it has always been honoured rather than overruling a stored choice with a newer surface.
     *
     * @param  array<string,mixed>|null  $prefs
     */
    private function wants(?array $prefs, string $tenantId, ?int $userId, ?string $type, string $category, string $channel, bool $perClient): bool
    {
        if ($userId === null) {
            return true;
        }

        if (! $perClient && $type !== null && MessageCatalogue::has($type)) {
            return $this->choices->wants($userId, $tenantId, $type, $channel);
        }

        return $this->channelEnabled($prefs, $category, $channel);
    }

    /** Whether a preference row exists for this exact client workspace. */
    private function hasClientOverride(string $tenantId, ?int $userId, ?string $clientWorkspaceId): bool
    {
        if ($userId === null || $clientWorkspaceId === null) {
            return false;
        }

        return DB::table('notification_preferences')
            ->where('tenant_id', $tenantId)->where('user_id', $userId)
            ->where('client_workspace_id', $clientWorkspaceId)
            ->exists();
    }

    /** @param  array<string,mixed>|null  $prefs */
    private function channelEnabled(?array $prefs, string $category, string $channel): bool
    {
        if ($prefs === null) {
            return true; // no explicit preference → deliver
        }
        if (isset($prefs['categories'][$category][$channel])) {
            return (bool) $prefs['categories'][$category][$channel];
        }
        if (isset($prefs['channels'][$channel])) {
            return (bool) $prefs['channels'][$channel];
        }

        return true;
    }

    /**
     * The per-CLIENT fallback only.
     *
     * A per-client preference row is a narrowing the per-type screen does not write, and it carries
     * its own quiet-hours map. It has no timezone of its own, so this one still reads the process
     * clock — the case is rare, it is the behaviour that row has always had, and inventing a
     * timezone for it would be a guess rather than a fix.
     *
     * @param  array<string,mixed>|null  $prefs
     */
    private function inQuietHours(?array $prefs): bool
    {
        $qh = $prefs['quiet_hours'] ?? null;
        if (! $qh || empty($qh['enabled'])) {
            return false;
        }
        $now = Carbon::now()->format('H:i');
        $start = $qh['start'] ?? '22:00';
        $end = $qh['end'] ?? '08:00';

        // Window may wrap past midnight (e.g. 22:00 → 08:00).
        return $start <= $end ? ($now >= $start && $now < $end) : ($now >= $start || $now < $end);
    }
}
