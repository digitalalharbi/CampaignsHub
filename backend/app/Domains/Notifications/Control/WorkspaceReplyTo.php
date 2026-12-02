<?php

declare(strict_types=1);

namespace App\Domains\Notifications\Control;

use App\Domains\Access\Support\WorkspaceRolePresets;
use App\Domains\Notifications\Support\MailLinks;
use Illuminate\Mail\Events\MessageSending;
use Illuminate\Support\Facades\DB;
use Symfony\Component\Mime\Address;
use Throwable;

/**
 * MAIL-REPLY-WORKSPACE-001 — Owner 2026-12-02: «الإيميلات تكون من no-reply@campaignshub.io، والرد لمدير المساحة. لا علاقة
 * لـ info@campaignshub.io بالأساس؛ ما أحد يبغى النظام يطلع على تفاصيله إلا أعضاءه فقط».
 *
 * A workspace member's own messages — alerts, digests and work notices — answer to the WORKSPACE'S administrator, never to the
 * platform's shared mailbox. Before this the production `MAIL_REPLY_TO` (info@) was added to every message, so a reply to a
 * budget alert carried a client's figures into a mailbox outside the workspace.
 *
 * Read on `MessageSending`, the one door every mailer passes ({@see MailGate}), so both notification engines, the digests and the
 * alerts follow the same rule without each remembering it. Only the member groups are touched: account mail (codes, resets,
 * invitations), the platform's own messages and client-facing mail keep the reply address they were given. The workspace is the
 * one the reader is an active member of (the most recently active when more than one); its administrator is the founding holder
 * of the owner preset. With no administrator found the message is left as it was. A failure here never stops a message.
 */
final class WorkspaceReplyTo
{
    /** The groups that are a member's own workspace mail ({@see MailControls::GROUPS}). */
    public const GROUPS = ['alerts', 'digests', 'work'];

    public function handle(MessageSending $event): void
    {
        try {
            if (! in_array(MailControls::classify($event->data), self::GROUPS, true)) {
                return;
            }
            $to = $event->message->getTo()[0] ?? null;
            if ($to === null || ! self::platformReplyOnly($event->message->getReplyTo())) {
                return; // a reply address the workspace chose itself (its sender settings) is kept as it is
            }
            $tenantId = isset($event->data['tenantId']) && is_string($event->data['tenantId']) && $event->data['tenantId'] !== ''
                ? $event->data['tenantId'] : self::tenantOf($to->getAddress());
            if ($tenantId === null) {
                return;
            }
            $admin = self::administrator($tenantId);
            if ($admin === null) {
                return;
            }
            $event->message->replyTo(new Address($admin));
        } catch (Throwable $e) {
            report($e);
        }
    }

    /**
     * True when the message has no reply address of its own: none, or only the platform's shared mailboxes (the configured
     * `MAIL_REPLY_TO`, the support address).
     *
     * @param  list<Address>  $replyTo
     */
    private static function platformReplyOnly(array $replyTo): bool
    {
        $platform = array_filter(array_map(static fn ($a): string => strtolower(trim((string) $a)), [
            config('mail.reply_to.address'), config('brand.support_email'), MailLinks::SUPPORT_EMAIL, config('mail.from.address'),
        ]));
        foreach ($replyTo as $address) {
            if (! in_array(strtolower($address->getAddress()), $platform, true)) {
                return false;
            }
        }

        return true;
    }

    /** The workspace the reader is an active member of; the most recently active one when there are several. */
    public static function tenantOf(string $email): ?string
    {
        $id = DB::table('users')->whereRaw('LOWER(users.email) = ?', [strtolower(trim($email))])
            ->join('memberships as m', 'm.user_id', '=', 'users.id')->where('m.status', 'active')
            ->orderByDesc('m.updated_at')->value('m.tenant_id');

        return $id === null ? null : (string) $id;
    }

    /**
     * The workspace manager's address: the founding active holder of the owner preset — ONE person, the Reply-To of every member
     * mail and the only address a member mail may show in Cc (MAIL-CC-PRIVATE-001).
     */
    public static function administrator(string $tenantId): ?string
    {
        $email = DB::table('role_user as ru')
            ->join('roles as r', 'r.id', '=', 'ru.role_id')
            ->join('memberships as m', static fn ($j) => $j->on('m.user_id', '=', 'ru.user_id')->where('m.tenant_id', '=', $tenantId)->where('m.status', '=', 'active'))
            ->join('users as u', 'u.id', '=', 'ru.user_id')
            ->where('r.slug', WorkspaceRolePresets::OWNER)
            ->where(static fn ($q) => $q->where('r.tenant_id', $tenantId)->orWhereNull('r.tenant_id'))
            ->whereNotNull('u.email')
            // A deactivated account answers for nobody ({@see \App\Domains\Platform\Support\WorkspaceOwners}).
            ->whereNull('u.disabled_at')
            ->orderBy('m.created_at')->orderBy('u.id')
            ->value('u.email');

        return is_string($email) && filter_var($email, FILTER_VALIDATE_EMAIL) !== false ? strtolower($email) : null;
    }
}
