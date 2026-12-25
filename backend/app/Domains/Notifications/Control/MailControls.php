<?php

declare(strict_types=1);

namespace App\Domains\Notifications\Control;

use App\Domains\Audit\AuditLogger;
use App\Domains\Audit\Models\AuditLog;
use App\Domains\Legal\Models\PlatformSetting;
use App\Domains\Notifications\Engine\Sending\EngineMail;
use App\Domains\Notifications\Mail\AlertBundleMail;
use App\Domains\Notifications\Mail\CredentialMail;
use App\Domains\Notifications\Mail\DailyDigestMail;
use App\Domains\Notifications\Mail\InvitationMail;
use App\Domains\Notifications\Mail\OperationalDigestMail;
use App\Domains\Notifications\Mail\OperationalMail;
use App\Domains\Notifications\Mail\PlatformReplyMail;
use App\Domains\Notifications\Mail\ReportSummaryMail;
use App\Domains\Notifications\Mail\ScheduledReportMail;
use App\Domains\Notifications\Mail\SecurityAlertMail;
use App\Domains\Notifications\Mail\SpendSummaryMail;
use App\Domains\Notifications\Mail\StoreLinkCodeMail;
use App\Domains\Notifications\Mail\StoreWelcomeMail;
use App\Models\User;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Symfony\Component\HttpKernel\Exception\ConflictHttpException;

/**
 * The platform's email switches (MAIL-CONTROL-001, Owner 2026-12-01: «الإيميلات مزعجة… احتاج وضع كنترول لها»).
 *
 * Every email the platform sends belongs to one group, and each group has one switch. {@see MailGate} reads them on Laravel's
 * `MessageSending` event, the one door every mailer in this codebase passes through, so both notification engines, the digests,
 * the alerts and the client emails obey the same switch — there is no second place where a message could slip past it.
 *
 * ## What is never a switch
 *
 * `account` — password reset, sign-in and verification codes, invitations, security warnings, the welcome and role-change notes and
 * the platform's typed reply to someone who wrote in. Turning these off locks people out of their accounts, so the group has no switch.
 * A test an administrator asked for (`[اختبار]`) also always leaves, because asking for it is the decision.
 *
 * Absent means ON: before anybody touches this screen the platform sends exactly what it sends today. A change takes a reason and the
 * version the caller was looking at, and it is audited, like the sign-in code switches beside it.
 */
final class MailControls
{
    public const AUDIT_ACTION = 'mail.controls_changed';

    /** The groups a Super Admin can turn off, in the order the screen shows them. */
    public const GROUPS = ['alerts', 'digests', 'work', 'client', 'billing', 'platform'];

    public const LOCKED = 'account';

    public const TEST = 'test';

    /** @return array<string, mixed> every switch, plus the version */
    public function current(): array
    {
        $defaults = array_fill_keys(self::GROUPS, true) + ['version' => 0];
        $stored = (array) (PlatformSetting::current()->mail_controls ?? []);

        return array_merge($defaults, array_intersect_key($stored, $defaults));
    }

    public function allows(string $category): bool
    {
        if (! in_array($category, self::GROUPS, true)) {
            return true;
        }

        return (bool) $this->current()[$category];
    }

    /**
     * Which group a message belongs to, from what `MessageSending` carries: the mailable's class and its public properties.
     *
     * A message nobody has classified is `account`, so it leaves. Failing open is deliberate: a new password-reset mail that
     * nobody remembered to add here must not be silently swallowed. Every mailable in the codebase today is named below, and
     * `MailControlsTest` fails when one is added without a line here.
     *
     * @param  array<string, mixed>  $data
     */
    public static function classify(array $data): string
    {
        if (array_key_exists('testSendNotice', $data)) {
            return self::TEST;
        }
        $named = $data['mailCategory'] ?? null;
        if (is_string($named) && $named !== '') {
            return $named;
        }

        $external = ($data['external'] ?? false) === true;

        return match ($data['__laravel_mailable'] ?? null) {
            CredentialMail::class, InvitationMail::class, SecurityAlertMail::class, PlatformReplyMail::class, StoreWelcomeMail::class, StoreLinkCodeMail::class => self::LOCKED,
            DailyDigestMail::class => 'digests',
            OperationalDigestMail::class, SpendSummaryMail::class => $external ? 'client' : 'digests',
            ScheduledReportMail::class, ReportSummaryMail::class => 'client',
            AlertBundleMail::class, EngineMail::class => 'alerts',
            OperationalMail::class => self::operational((string) ($data['kind'] ?? '')),
            default => self::LOCKED,
        };
    }

    public const MAILABLES = [
        CredentialMail::class, InvitationMail::class, SecurityAlertMail::class, PlatformReplyMail::class, DailyDigestMail::class,
        OperationalDigestMail::class, SpendSummaryMail::class, ScheduledReportMail::class, AlertBundleMail::class, EngineMail::class,
        OperationalMail::class, StoreWelcomeMail::class, StoreLinkCodeMail::class, ReportSummaryMail::class,
    ];

    private static function operational(string $kind): string
    {
        return match (true) {
            $kind === 'billing' => 'billing',
            in_array($kind, ['member_welcome', 'role_changed'], true) => self::LOCKED,
            $kind === 'test_notification' => self::TEST,
            in_array($kind, ['client_request', 'approval', 'request', 'message'], true), str_starts_with($kind, 'delivery_') => 'work',
            default => 'alerts',
        };
    }

    /** Counted so the screen can say how many messages a switch held back today. Best effort: a cache outage never blocks mail. */
    public function countWithheld(string $category): void
    {
        try {
            $key = self::counterKey($category, Carbon::now('Asia/Riyadh'));
            Cache::add($key, 0, now()->addDays(8));
            Cache::increment($key);
        } catch (\Throwable) {
            // The count is a convenience; the decision already happened.
        }
    }

    /** @return array<string, int> withheld in the last seven days, per group */
    public function withheldLastWeek(): array
    {
        $out = array_fill_keys(self::GROUPS, 0);
        $today = Carbon::now('Asia/Riyadh');
        foreach (self::GROUPS as $group) {
            for ($i = 0; $i < 7; $i++) {
                $out[$group] += (int) Cache::get(self::counterKey($group, $today->copy()->subDays($i)), 0);
            }
        }

        return $out;
    }

    private static function counterKey(string $category, Carbon $day): string
    {
        return 'mail-control:withheld:'.$category.':'.$day->format('Y-m-d');
    }

    /** @return array<string, mixed> */
    public function overview(): array
    {
        return [
            'switches' => $this->current(),
            'withheld_7d' => $this->withheldLastWeek(),
            'changes' => AuditLog::query()
                ->where('action', self::AUDIT_ACTION)
                ->latest('created_at')->limit(10)->get()
                ->map(fn (AuditLog $log) => [
                    'at' => $log->created_at?->toIso8601String(),
                    'user_id' => $log->user_id,
                    'reason' => $log->reason,
                    'before' => $log->before,
                    'after' => $log->after,
                ])->values()->all(),
        ];
    }

    /**
     * @param  array<string, mixed>  $changes
     * @return array<string, mixed> the switches now in force
     */
    public function update(array $changes, int $expectedVersion, string $reason, User $actor, AuditLogger $audit): array
    {
        return DB::transaction(function () use ($changes, $expectedVersion, $reason, $actor, $audit): array {
            PlatformSetting::current();
            /** @var PlatformSetting $row */
            $row = PlatformSetting::query()->where('is_singleton', true)->lockForUpdate()->firstOrFail();

            $before = $this->current();
            if ((int) $before['version'] !== $expectedVersion) {
                throw new ConflictHttpException('The email switches were changed by someone else. Reload them and decide again.');
            }

            $after = $before;
            foreach (self::GROUPS as $group) {
                if (array_key_exists($group, $changes)) {
                    $after[$group] = (bool) $changes[$group];
                }
            }
            if ($after === $before) {
                return $before;
            }

            $after['version'] = (int) $before['version'] + 1;
            $row->forceFill(['mail_controls' => $after, 'updated_by' => $actor->getKey()])->save();

            $audit->log(
                action: self::AUDIT_ACTION,
                entityType: 'platform_settings',
                entityId: (string) $row->getKey(),
                before: $before,
                after: $after,
                reason: $reason,
                userId: (int) $actor->getKey(),
            );

            return $after;
        });
    }
}
