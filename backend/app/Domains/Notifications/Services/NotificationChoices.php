<?php

declare(strict_types=1);

namespace App\Domains\Notifications\Services;

use App\Domains\Notifications\Support\MessageCatalogue;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Throwable;

/**
 * What one person has actually chosen, for one message type — MAIL-011.
 *
 * ## Why every sender asks this class instead of reading the row
 *
 * There were three readers of `notification_preferences` before this: `NotificationDispatcher` for
 * the bell, `NotificationAudience` for recipient arrangements, and `SendAlerts` for the sweep. They
 * agreed on the easy case and disagreed on every hard one — an absent key, a master switch that
 * contradicts a category, a type nobody had classified. Whichever of them a message happened to pass
 * through decided whether it arrived.
 *
 * ## The order, and why it is that order
 *
 * 1. **Mandatory types are on.** A password reset is not a preference. See `MessageCatalogue`.
 * 2. **The digests answer from `digests`,** because that is where they have always been stored and
 *    where `SendDailyDigests` reads them.
 * 3. **No preference row at all → the catalogue's default.** A person who has never opened their
 *    settings must still be reachable, or a manager's recipient list would work for nobody.
 * 4. **The master channel switch outranks everything below it.** «Email off» is off. A per-type
 *    switch under it would let the screen show something enabled that cannot be delivered.
 * 5. **The person's own per-type choice.**
 * 6. **Their older per-CATEGORY choice**, for types that genuinely lived under one. This is what
 *    keeps every row written before MAIL-011 meaning what its owner meant: somebody who switched
 *    «الميزانية» off in 2026 still has budget mail off today without touching the new screen.
 * 7. **The catalogue's default.**
 *
 * Step 6 is deliberately NOT applied to types whose legacy category is null. Those were unmapped and
 * landed in `performance` by accident — inheriting an accident is not backwards compatibility, it is
 * the same bug with a longer history.
 *
 * ## Memoised per instance, not cached
 *
 * The alert sweep asks about a dozen notes for one person in a row. A container-scoped memo makes
 * that one query; a cache would make a preference change take effect at some unstated later moment,
 * which is exactly the kind of «I turned it off and it kept coming» this unit exists to end.
 */
final class NotificationChoices
{
    /** @var array<string, ?object> */
    private array $rows = [];

    /**
     * Will this person receive `$type` on `$channel`?
     *
     * @param  'email'|'in_app'  $channel
     */
    public function wants(int $userId, string $tenantId, string $type, string $channel): bool
    {
        $chosen = $this->chose($userId, $tenantId, $type, $channel);

        if ($chosen !== null) {
            return $chosen;
        }

        $definition = MessageCatalogue::get($type);

        // A type this class has never heard of — an in-app string from a domain that has not joined
        // the catalogue yet. Deliver it: silence would be a decision nobody made.
        return $definition === null ? true : (bool) $definition['default_'.$channel];
    }

    /**
     * What this person has EXPLICITLY said about `$type`, or null if they have never said anything.
     *
     * ## Why the difference from `wants()` matters, and where
     *
     * `digests.alerts = true` is somebody saying «mail me findings as they happen». If the alert
     * sweep then asked `wants()`, the catalogue's defaults would silently narrow that to the subset
     * whose default is on — a person would opt in, receive four of the eight kinds of finding, and
     * have nothing on any screen to explain the other four.
     *
     * So the sweep asks this instead and skips only on an explicit `false`. The defaults still
     * decide everywhere the person has NOT already made a broader statement: the bell, and the
     * recipient arrangements a manager makes on their behalf.
     *
     * @param  'email'|'in_app'  $channel
     */
    public function chose(int $userId, string $tenantId, string $type, string $channel): ?bool
    {
        if (MessageCatalogue::isMandatory($type)) {
            return true;
        }

        $row = $this->row($userId, $tenantId);

        if (isset(MessageCatalogue::DIGEST_SWITCH[$type])) {
            // A digest is an email rhythm and has no in-app form — there is no bell entry for
            // «yesterday, summarised». Answering `true` for in_app would put a tick on the screen
            // beside a channel that will never carry it.
            if ($channel !== 'email') {
                return false;
            }

            $digests = $this->map($row, 'digests');

            return ($digests[MessageCatalogue::DIGEST_SWITCH[$type]] ?? false) === true;
        }

        if ($row === null) {
            return null;
        }

        $channels = $this->map($row, 'channels');
        if (($channels[$channel] ?? true) !== true) {
            return false;
        }

        $types = $this->map($row, 'types');
        if (isset($types[$type]) && array_key_exists($channel, (array) $types[$type])) {
            return (bool) $types[$type][$channel];
        }

        $definition = MessageCatalogue::get($type);
        if ($definition === null) {
            return null;
        }

        $categories = $this->map($row, 'categories');
        $legacy = $definition['legacy'];

        if ($legacy !== null && isset($categories[$legacy]) && array_key_exists($channel, (array) $categories[$legacy])) {
            return (bool) $categories[$legacy][$channel];
        }

        return null;
    }

    /**
     * «تنبيهات البريد الفورية» switched off — on the person's settings screen or the manager's team screen.
     *
     * Only a stated «off»: a row that never held the key keeps what it received before. A mandatory type is never held.
     */
    public function turnedInstantAlertsOff(int $userId, string $tenantId, string $type): bool
    {
        if (MessageCatalogue::isMandatory($type)) {
            return false;
        }

        return ($this->map($this->row($userId, $tenantId), 'digests')['alerts'] ?? null) === false;
    }

    /**
     * Has this person switched THIS type on for WhatsApp — NOTIFICATION-CHANNELS-001.
     *
     * Not `wants()` and not `chose()`, on purpose. WhatsApp is the one channel nobody has by default and
     * no master switch or category choice can imply: `chose()` answers `true` for every channel of a
     * mandatory type, which would put a security alert on a phone nobody asked it to reach. Only an
     * explicit `types.<type>.whatsapp = true` counts, and even that does nothing until the number has
     * an opt-in — see `WhatsAppChannel`.
     */
    public function whatsapp(int $userId, string $tenantId, string $type): bool
    {
        $types = $this->map($this->row($userId, $tenantId), 'types');

        return ($types[$type]['whatsapp'] ?? false) === true;
    }

    /**
     * The same question for a whole category — what a recipient arrangement names.
     *
     * A category is wanted when ANY type inside it is, because that is what the manager asked for:
     * «tell them about the budget». Answering «no» while `budget_pace` is switched on would silence a
     * message the person has explicitly asked to receive.
     */
    public function wantsCategory(int $userId, string $tenantId, string $category, string $channel = 'email'): bool
    {
        $category = MessageCatalogue::normaliseCategory($category);
        $types = MessageCatalogue::inCategory($category);

        if ($types === []) {
            return false;
        }

        foreach ($types as $type) {
            if (isset(MessageCatalogue::DIGEST_SWITCH[$type])) {
                continue; // a digest is a rhythm somebody opts into, not an alert category
            }
            if ($this->wants($userId, $tenantId, $type, $channel)) {
                return true;
            }
        }

        return false;
    }

    /**
     * When this person wants `$type` — `immediate`, `daily`, `weekly` or `monthly`.
     *
     * `immediate` unless they said otherwise, and only ever one of the rhythms the catalogue offers
     * for that type: a stored value that is no longer offered (a type that stopped being digestible)
     * must not silently hold a message forever.
     */
    public function rhythm(int $userId, string $tenantId, string $type): string
    {
        $offered = MessageCatalogue::rhythmsFor($type);

        if ($offered === [] || $offered === ['immediate']) {
            return 'immediate';
        }

        $types = $this->map($this->row($userId, $tenantId), 'types');
        $chosen = $types[$type]['rhythm'] ?? null;

        return is_string($chosen) && in_array($chosen, $offered, true) ? $chosen : 'immediate';
    }

    /**
     * Is a finding of this severity important enough for what this person asked — §17.4.1.
     *
     * Asked by the senders, not only stored: a setting read by the screen alone is a promise. No choice
     * means everything passes, and a mandatory type has no such choice to make.
     */
    public function meetsImportance(int $userId, string $tenantId, string $type, string $severity): bool
    {
        if (MessageCatalogue::isMandatory($type)) {
            return true;
        }

        $floor = $this->minSeverity($userId, $tenantId, $type);

        if ($floor === null) {
            return true;
        }

        $rank = array_flip(MessageCatalogue::IMPORTANCE);

        return ($rank[$severity] ?? -1) >= ($rank[$floor] ?? 0);
    }

    /** The least severe finding this person wants of `$type`, or null when they have not narrowed it. */
    public function minSeverity(int $userId, string $tenantId, string $type): ?string
    {
        $types = $this->map($this->row($userId, $tenantId), 'types');
        $chosen = $types[$type]['min_severity'] ?? null;

        return is_string($chosen) && in_array($chosen, MessageCatalogue::IMPORTANCE, true) ? $chosen : null;
    }

    /**
     * Is this person inside their quiet hours right now — MAIL-013.
     *
     * ## Their clock, not the server's
     *
     * The window was compared against `Carbon::now()` before this, which meant «22:00 to 08:00» was
     * the SERVER's night. For a product whose readers are in Riyadh and whose containers run in UTC,
     * that is a three-hour error in both directions: alerts held through somebody's working morning
     * and delivered at one in the morning. The stored hour is local, exactly as `digest_hour` is, so
     * it is converted here for the same reason.
     *
     * ## What it holds, and what it must never hold
     *
     * Alerts and the bell's email row. NOT a password reset, a sign-in code or a security alert —
     * those answer something the person just did, or warn them somebody else is in their account,
     * and a product that delays those to be polite has built the attacker a head start. Enforced by
     * the caller: `TransactionalMailer` never asks this question.
     */
    public function inQuietHours(int $userId, string $tenantId, ?Carbon $at = null): bool
    {
        $row = $this->row($userId, $tenantId);
        $window = $this->map($row, 'quiet_hours');

        if (($window['enabled'] ?? false) !== true) {
            return false;
        }

        $timezone = (string) ($row->timezone ?? 'Asia/Riyadh');

        try {
            $local = ($at ?? Carbon::now())->copy()->setTimezone($timezone);
        } catch (Throwable) {
            /*
             * An identifier this process cannot resolve must not decide anything.
             *
             * The same trap `SendDailyDigests` documents: one malformed row throwing inside a sweep
             * would abort it for everybody else. «Not in quiet hours» is the safe answer — it sends
             * a message slightly early rather than silencing an entire installation.
             */
            $local = ($at ?? Carbon::now())->copy();
        }

        $now = $local->format('H:i');
        $start = (string) ($window['start'] ?? '22:00');
        $end = (string) ($window['end'] ?? '08:00');

        // The window may wrap past midnight (22:00 → 08:00), which is the usual case.
        return $start <= $end ? ($now >= $start && $now < $end) : ($now >= $start || $now < $end);
    }

    /** Forget the memo — for a caller that has just written the row and wants to read it back. */
    public function forget(): void
    {
        $this->rows = [];
    }

    private function row(int $userId, string $tenantId): ?object
    {
        $key = $tenantId.':'.$userId;

        return $this->rows[$key] ??= DB::table('notification_preferences')
            ->where('tenant_id', $tenantId)
            ->where('user_id', $userId)
            ->whereNull('client_workspace_id')
            ->first();
    }

    /** @return array<string, mixed> */
    private function map(?object $row, string $column): array
    {
        $raw = $row?->{$column} ?? null;

        if ($raw === null) {
            return [];
        }

        $decoded = is_array($raw) ? $raw : json_decode((string) $raw, true);

        return is_array($decoded) ? $decoded : [];
    }
}
