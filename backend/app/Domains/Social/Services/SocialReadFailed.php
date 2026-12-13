<?php

declare(strict_types=1);

namespace App\Domains\Social\Services;

use RuntimeException;

/** SOCIAL-ACCOUNTS-001 — the platform refused or did not answer. `authorisationLost` when only a new consent helps. */
final class SocialReadFailed extends RuntimeException
{
    public function __construct(string $message, public readonly bool $authorisationLost = false)
    {
        parent::__construct($message);
    }
}
