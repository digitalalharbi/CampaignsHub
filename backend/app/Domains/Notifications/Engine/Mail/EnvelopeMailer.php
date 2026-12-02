<?php

declare(strict_types=1);

namespace App\Domains\Notifications\Engine\Mail;

use Illuminate\Mail\Mailer;
use Symfony\Component\Mailer\Envelope;
use Symfony\Component\Mime\Email;

/**
 * MAIL-CC-PRIVATE-001 — a message whose Cc is SHOWN, not sent (Owner 2026-12-02: «الإيميل يوصل إلى المالية وCC إلى مدير المساحة،
 * لكن لكل مدير مساحة يوصله بشكل مستقل بدون ما يطلع على باقي المدراء»).
 *
 * The employee's copy names the workspace manager in Cc, so the employee knows the manager follows it and a reply reaches him;
 * the manager receives his OWN copy of the same notice through his own notification, so SMTP must not deliver the employee's
 * copy to him as well — one manager on two employees' mail would otherwise get it twice, and every manager would be listed on
 * every copy. A message carrying {@see self::HEADER} is therefore delivered to its To (and Bcc) only: the marker is removed,
 * the headers stay as written, and the SMTP envelope names the reader alone — the same rule the external mail already follows
 * (`ExternalTransport`: every address its own copy, its own envelope). Every other message is sent exactly as before.
 */
class EnvelopeMailer extends Mailer
{
    public const HEADER = 'X-CampaignsHub-Cc-Shown';

    protected function sendSymfonyMessage(Email $message)
    {
        $headers = $message->getHeaders();
        if (! $headers->has(self::HEADER)) {
            return parent::sendSymfonyMessage($message);
        }
        $headers->remove(self::HEADER);

        $readers = [...$message->getTo(), ...$message->getBcc()];
        if ($readers === []) {
            return parent::sendSymfonyMessage($message);
        }

        return $this->transport->send($message, new Envelope(Envelope::create($message)->getSender(), $readers));
    }
}
