<?php

declare(strict_types=1);

namespace App\Domains\Notifications\Engine\Mail;

use Illuminate\Mail\MailManager;

/**
 * MAIL-CC-PRIVATE-001 — builds every mailer as an {@see EnvelopeMailer}, so a shown Cc is honoured on whichever mailer sends it
 * (SMTP in production, `array` in the test suite). The transports, the global addresses and the queue are the framework's own.
 */
class EnvelopeMailManager extends MailManager
{
    public function build($config)
    {
        $mailer = new EnvelopeMailer(
            $config['name'] ?? 'ondemand',
            $this->app['view'],
            $this->createSymfonyTransport($config),
            $this->app['events'],
        );

        if ($this->app->bound('queue')) {
            $mailer->setQueue($this->app['queue']);
        }

        return $mailer;
    }
}
