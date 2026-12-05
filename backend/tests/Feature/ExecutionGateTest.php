<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domains\Agents\Support\ExecutionGate;
use Tests\TestCase;

/**
 * OPS-CONTROL-EXEC-VISIBLE-001 — a conversation learns whether a platform will carry an approved change out BEFORE it is
 * approved: three honest states, read from the same two facts the approval gate reads.
 */
final class ExecutionGateTest extends TestCase
{
    public function test_a_platform_with_a_write_connection_and_the_switch_on_executes(): void
    {
        config()->set('agents.execute_providers', ['meta', 'google']);

        $meta = ExecutionGate::state('meta');

        $this->assertSame('enabled', $meta['state']);
        $this->assertTrue($meta['can_execute']);
    }

    public function test_a_platform_with_a_write_connection_but_the_switch_off_says_so_and_names_the_error(): void
    {
        config()->set('agents.execute_providers', ['meta', 'google']);

        foreach (['snapchat', 'tiktok'] as $provider) {
            $state = ExecutionGate::state($provider);

            $this->assertSame('not_enabled', $state['state'], $provider);
            $this->assertFalse($state['can_execute']);
            $this->assertStringContainsString('execution_not_enabled_for_provider', $state['note']);
        }

        config()->set('agents.execute_providers', ['meta', 'google', 'snapchat', 'tiktok']);
        $this->assertTrue(ExecutionGate::state('snapchat')['can_execute']);
    }

    public function test_a_platform_with_no_write_connection_is_never_executable_even_if_listed(): void
    {
        config()->set('agents.execute_providers', ['meta', 'x', 'linkedin', 'openai_ads']);

        foreach (['x', 'linkedin', 'openai_ads'] as $provider) {
            $state = ExecutionGate::state($provider);

            $this->assertSame('no_write_adapter', $state['state'], $provider);
            $this->assertFalse($state['can_execute']);
        }
    }
}
