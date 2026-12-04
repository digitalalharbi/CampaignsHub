<?php

declare(strict_types=1);

namespace App\Domains\Campaigns\Management\Write;

use App\Domains\Integrations\Providers\ApiAdvertisingConnector;

/**
 * AGENTS-VERIFY-001 — an adapter that can ask the platform what an entity looks like NOW.
 *
 * A write is only «confirmed» by the platform's answer to the write. This reads the entity itself afterwards, so a change is called
 * done only when the platform shows it. An adapter that cannot read back simply does not implement this: its changes stay
 * unverifiable, and say so, never verified.
 */
interface ReadsBackState
{
    /**
     * @return array{status: string, daily_budget: float|null}|null the platform's own state (status in lower case: `active`, `paused` …;
     *                                                              budget in the account currency's major unit), or null when the platform did not answer
     */
    public function readBack(ApiAdvertisingConnector $connector, WriteTarget $target): ?array;
}
