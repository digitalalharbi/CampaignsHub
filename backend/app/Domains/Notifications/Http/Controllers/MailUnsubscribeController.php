<?php

declare(strict_types=1);

namespace App\Domains\Notifications\Http\Controllers;

use App\Domains\Audit\Models\AuditLog;
use App\Domains\Notifications\Services\MailUnsubscribes;
use App\Domains\Notifications\Support\MailLinks;
use App\Domains\Notifications\Support\MailShell;
use App\Http\Controllers\Controller;
use App\Models\User;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Support\Facades\DB;

/**
 * One signed link out of a kind of message, with no sign-in — EMAIL-GAPS (§17.4.5), UNSUBSCRIBE-PAGE-001.
 *
 * ## GET does not unsubscribe, and does not post by itself either
 *
 * Mail security gateways fetch every link in a message before anybody reads it, so a link that acted on GET would quietly
 * unsubscribe real readers, which is why RFC 8058 forbids it. The page used to submit its own POST as it loaded; Owner
 * 2026-12-02 asked for the global pattern instead (Slack, Linear, GitHub): the page names what will stop and in which
 * workspace, and stops it only on «تأكيد الإيقاف». After it, «تراجع» takes the click back from the same link.
 *
 * A mail client's own «Unsubscribe» button still posts directly through the `List-Unsubscribe-Post` header, and that POST
 * still stops the message at once — the one-click RFC 8058 promises.
 *
 * ## The form posts to the page's own origin
 *
 * Its action is a path, never an absolute URL: built from the request, an absolute action came out `http://` behind the
 * edge (the forwarded scheme is not trusted — see `TrustProxies`), and Chrome stopped the confirmation on «النموذج غير
 * آمن». A relative action can only go where the page came from.
 *
 * ## States
 *
 * `confirm` · `done` (with «تراجع») · `undone` · `mandatory` (a link we signed for a message nobody may leave) · `invalid`
 * (404, naming nothing about whose it might have been). Every stop and every «تراجع» is in `audit_logs`.
 */
final class MailUnsubscribeController extends Controller
{
    public function __construct(private readonly MailUnsubscribes $unsubscribes) {}

    public function show(Request $request, string $token): Response
    {
        $read = $this->unsubscribes->read($token);

        if ($read === null) {
            return $this->page($request, $this->unsubscribes->isSignedButFixed($token) ? 'mandatory' : 'invalid', $token);
        }

        // Already out (an earlier click, or the mail client's own button): say so, with the way back, rather than ask again.
        return $this->page($request, $this->unsubscribes->isOut($read) ? 'done' : 'confirm', $token, $read);
    }

    public function leave(Request $request, string $token): Response
    {
        $read = $this->unsubscribes->read($token);

        if ($read === null) {
            return $this->page($request, $this->unsubscribes->isSignedButFixed($token) ? 'mandatory' : 'invalid', $token);
        }

        if ($request->input('do') === 'undo') {
            $was = $this->unsubscribes->isOut($read);
            $this->unsubscribes->rejoin($read);
            if ($was) {
                $this->audit($request, $read, 'mail.resubscribed', 'page');
            }

            return $this->page($request, 'undone', $token, $read);
        }

        $was = $this->unsubscribes->isOut($read);
        $this->unsubscribes->leave($read);
        if (! $was) {
            // RFC 8058: the mail client's button posts `List-Unsubscribe=One-Click`; the page posts `do=leave`.
            $this->audit($request, $read, 'mail.unsubscribed', $request->has('List-Unsubscribe') ? 'mail_client' : 'page');
        }

        return $this->page($request, 'done', $token, $read);
    }

    /** @param  array{t: string, h: string, s: string, u: int|null}  $read */
    private function audit(Request $request, array $read, string $action, string $source): void
    {
        $userId = $read['u'] !== null && User::query()->whereKey($read['u'])->exists() ? $read['u'] : null;

        AuditLog::create([
            'tenant_id' => $read['t'],
            'user_id' => $userId,
            'action' => $action,
            'entity_type' => 'mail_unsubscribe',
            'entity_id' => $read['s'],
            'after' => ['scope' => $read['s'], 'source' => $source, 'user_id' => $read['u']],
            'ip_address' => $request->ip(),
            'user_agent' => substr((string) $request->userAgent(), 0, 500) ?: null,
        ]);
    }

    /** @param  array{t: string, h: string, s: string, u: int|null}|null  $read */
    private function page(Request $request, string $state, string $token, ?array $read = null): Response
    {
        $ar = $request->query('lang') !== 'en' && ! str_starts_with((string) $request->header('Accept-Language'), 'en');
        // SPEND-SUMMARY-EXTERNAL-RECIPIENTS-001 — a recipient OUTSIDE the platform has no account: no link into it, no account wording.
        $external = ($read['s'] ?? null) === MailUnsubscribes::EXTERNAL;
        $what = $read === null ? null : MailUnsubscribes::label($read['s'], $ar);
        $what ??= $ar ? 'هذا النوع من الرسائل' : 'this type of message';
        $workspace = $read === null ? null : DB::table('tenants')->where('id', $read['t'])->value('name');

        return response()->view('mail.pages.unsubscribe', [
            'state' => $state,
            // A path, never an absolute URL: see the class docblock.
            'action' => route('mail.unsubscribe.confirm', ['token' => $token], false),
            'preferences' => $external ? null : MailLinks::to('/app/account/notifications'),
            'workspace' => is_string($workspace) && $workspace !== '' ? $workspace : null,
            'dir' => $ar ? 'rtl' : 'ltr',
            'locale' => $ar ? 'ar' : 'en',
            'wordmark' => MailShell::wordmarkPlain($ar),
            't' => $ar ? [
                'title' => 'إلغاء الاشتراك',
                'ask' => 'إيقاف '.$what.'؟',
                'workspace' => 'مساحة العمل',
                'confirm' => 'تأكيد الإيقاف',
                'done' => 'تم إيقاف '.$what,
                'kept' => $external ? 'لن تصلك هذه الرسائل بعد الآن.' : 'رسائل أمان حسابك والتنبيهات الإلزامية تبقى تصلك.',
                'undo' => 'تراجع',
                'undone' => 'تمت إعادة تفعيل '.$what,
                'manage' => 'إدارة كل الإشعارات',
                'mandatory' => 'هذا التنبيه إلزامي',
                'mandatory_note' => 'يصلك عند الحاجة فقط، ولا يمكن إيقافه من رابط البريد.',
                'invalid' => 'الرابط غير صالح',
                'invalid_note' => 'تقدر تدير إشعاراتك من إعدادات حسابك.',
            ] : [
                'title' => 'Unsubscribe',
                'ask' => 'Stop '.$what.'?',
                'workspace' => 'Workspace',
                'confirm' => 'Confirm',
                'done' => $what.' stopped',
                'kept' => $external ? 'These messages will no longer reach you.' : 'Account security messages and mandatory alerts still reach you.',
                'undo' => 'Undo',
                'undone' => $what.' turned back on',
                'manage' => 'Manage all notifications',
                'mandatory' => 'This alert is mandatory',
                'mandatory_note' => 'It is sent only when needed and cannot be stopped from an email link.',
                'invalid' => 'This link is not valid',
                'invalid_note' => 'You can manage your notifications from your account settings.',
            ],
        ], $state === 'invalid' ? 404 : 200)
            ->header('X-Robots-Tag', 'noindex, nofollow')
            ->header('Referrer-Policy', 'no-referrer')
            ->header('Cache-Control', 'no-store');
    }
}
