<?php

declare(strict_types=1);

namespace App\Domains\Notifications\Control;

use RuntimeException;

/**
 * Thrown from {@see MailGate} so every sender records the message as not sent, with this reason, and never retries it.
 *
 * `MailFailure` classifies the message as `withheld`, a permanent code. Returning `false` from the event would make
 * `Mail::send()` return null, and the senders here record that as «sent» — a claim this system does not make.
 */
final class MailWithheld extends RuntimeException
{
    public static function for(string $category): self
    {
        return new self("Withheld by the platform email control: the «{$category}» group is off.");
    }
}
