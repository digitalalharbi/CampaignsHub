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
     * MCP-ACTIONS-002 — beside `status` and `daily_budget`, an adapter MAY add what it can read of `name`, `bid_strategy`, `starts_at`
     * and `ends_at` (ISO 8601), and on an ad set `countries`, `age_min`, `age_max` and `placement_platforms` (an empty list is the automatic placement),
     * and on an ad `creative_external_id`. A key it does not read is simply absent, and a change that needs it stays unverifiable — a field the
     * platform did not show is never taken as a field that matches.
     *
     * @return array{status: string, daily_budget: float|null, lifetime_budget?: float|null, spend_limit?: float|null, name?: string|null, bid_strategy?: string|null, starts_at?: string|null, ends_at?: string|null, countries?: list<string>, age_min?: int, age_max?: int, placement_platforms?: list<string>, creative_external_id?: string}|null
     *                                                                                                                                                                                                                                                                                                                                                 the platform's own state (status in lower case: `active`, `paused` …;
     *                                                                                                                                                                                                                                                                                                                                                 budget in the account currency's major unit), or null when the platform did not answer
     */
    public function readBack(ApiAdvertisingConnector $connector, WriteTarget $target): ?array;
}
