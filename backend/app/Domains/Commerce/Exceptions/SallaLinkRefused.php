<?php

declare(strict_types=1);

namespace App\Domains\Commerce\Exceptions;

use RuntimeException;

/**
 * SALLA-EASY-LINK-001 — why a Salla store could not be linked to a project from its install.
 *
 * `$reason` is the one word the interface reads to say it in the reader's language; the message stays English for logs.
 * `$connectionId` is set only when the install was already taken into the project's own connection and the store's
 * binding is what failed, so the journey can resume on that connection instead of asking for a reinstall.
 */
final class SallaLinkRefused extends RuntimeException
{
    /** @param  array<string,mixed>  $facts */
    public function __construct(
        public readonly string $reason,
        public readonly int $status,
        string $message,
        public readonly ?string $connectionId = null,
        public readonly array $facts = [],
    ) {
        parent::__construct($message);
    }
}
