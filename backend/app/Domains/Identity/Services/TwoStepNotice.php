<?php

declare(strict_types=1);

namespace App\Domains\Identity\Services;

use App\Domains\Notifications\Mail\SecurityAlertMail;
use App\Domains\Notifications\Services\TransactionalMailer;
use App\Models\User;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Throwable;

/**
 * SECURITY-MAIL-TRACKING-001 — Owner 2026-12-22: security notices that show every change to an account is watched. The second
 * step switched on, or off — the one change somebody who took an account would make first — is told to the account's own
 * proved address, in the approved layout. It never costs the change itself: a failure is reported and swallowed.
 */
final class TwoStepNotice
{
    public function __construct(private readonly TransactionalMailer $mailer) {}

    public function send(User $user, bool $on): void
    {
        try {
            if ((string) $user->email === '' || $user->email_verified_at === null) {
                return;
            }
            $locale = in_array($user->locale, ['ar', 'en'], true) ? (string) $user->locale : 'ar';
            $now = Carbon::now();
            $zone = DB::table('notification_preferences')->where('user_id', $user->getKey())->whereNull('client_workspace_id')->value('timezone');
            $zone = is_string($zone) && in_array($zone, timezone_identifiers_list(), true) ? $zone : 'Asia/Riyadh';
            $request = request();

            $this->mailer->queue(
                recipient: (string) $user->email,
                mail: new SecurityAlertMail(
                    event: $on ? SecurityAlertMail::TWO_STEP_ON : SecurityAlertMail::TWO_STEP_OFF,
                    lang: $locale,
                    recipientName: (string) $user->name,
                    at: $now->copy()->setTimezone($zone)->format('Y-m-d H:i'),
                    device: NewSignInAlert::device((string) $request->userAgent()),
                    ip: $request->ip(),
                    twoStep: $on,
                    reference: NewSignInAlert::reference($user, $on ? 'two-step-on' : 'two-step-off', $now),
                ),
                kind: 'security_alert',
                template: 'mail.security',
                locale: $locale,
                userId: (int) $user->getKey(),
                dedupKey: 'two-step:'.($on ? 'on' : 'off').':'.$user->getKey().':'.$now->format('YmdHi'),
            );
        } catch (Throwable $e) {
            report($e);
        }
    }
}
