<?php

declare(strict_types=1);

namespace App\Domains\Notifications\Control;

use Illuminate\Mail\Events\MessageSending;

/**
 * The one door every email passes (MAIL-CONTROL-001). A group that is off stops its message here, before the transport is called.
 *
 * It throws {@see MailWithheld} rather than returning `false`: every sender already catches a send failure and records it with its
 * reason, and `withheld` is a permanent code, so the message is logged as not sent and never retried.
 */
final class MailGate
{
    public function __construct(private readonly MailControls $controls) {}

    public function handle(MessageSending $event): void
    {
        $category = MailControls::classify($event->data);
        if ($this->controls->allows($category)) {
            return;
        }

        $this->controls->countWithheld($category);

        throw MailWithheld::for($category);
    }
}
