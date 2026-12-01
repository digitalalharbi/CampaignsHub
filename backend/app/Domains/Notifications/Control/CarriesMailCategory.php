<?php

declare(strict_types=1);

namespace App\Domains\Notifications\Control;

/**
 * Lets a sender name the email group a message belongs to when its class alone cannot say (MAIL-CONTROL-001).
 *
 * A public property, because Laravel hands a mailable's public properties to `MessageSending` as data, and that event is where
 * {@see MailGate} decides. One `AlertBundleMail` can be a member's alert or the platform mailbox's, and only the sender knows.
 */
trait CarriesMailCategory
{
    public ?string $mailCategory = null;

    public function inMailCategory(string $category): static
    {
        $this->mailCategory = $category;

        return $this;
    }
}
