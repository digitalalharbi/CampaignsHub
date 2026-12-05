<?php

declare(strict_types=1);

namespace App\Domains\Agents\Support;

use App\Domains\Campaigns\Management\Write\WriteAdapterRegistry;

/**
 * OPS-CONTROL-EXEC-VISIBLE-001 — whether an approved proposal can reach a platform, said BEFORE it is approved.
 *
 * An approval used to end `blocked: execution_not_enabled_for_provider` only after the person had approved, which looks
 * like a failed approval. The same two facts the approval gate reads (the executor list in `agents.execute_providers`, and
 * whether a write adapter exists at all) are read here, so a conversation can say «this platform will carry it out» or
 * «this one will not, and here is why» up front. Reading only: nothing here switches anything on.
 */
final class ExecutionGate
{
    /** @return array{provider: string, state: 'enabled'|'not_enabled'|'no_write_adapter', can_execute: bool, note: string} */
    public static function state(string $provider): array
    {
        if (app(WriteAdapterRegistry::class)->for($provider) === null) {
            return [
                'provider' => $provider,
                'state' => 'no_write_adapter',
                'can_execute' => false,
                'note' => 'CampaignsHub has no write connection for this platform, so a change here is a recommendation to carry out on the platform itself.',
            ];
        }

        if (! in_array($provider, (array) config('agents.execute_providers', []), true)) {
            return [
                'provider' => $provider,
                'state' => 'not_enabled',
                'can_execute' => false,
                'note' => 'Execution is not switched on for this platform (execution_not_enabled_for_provider). An approval is recorded and then stopped; nothing is sent. The platform owner switches it on after one reversible test.',
            ];
        }

        return ['provider' => $provider, 'state' => 'enabled', 'can_execute' => true, 'note' => 'An approved change is sent to the platform and read back.'];
    }
}
