<?php

declare(strict_types=1);

namespace Tests\Unit;

use App\Domains\Agents\Engine\ProviderFailure;
use Illuminate\Http\Client\ConnectionException;
use PHPUnit\Framework\TestCase;
use RuntimeException;

/** AI-FALLBACK-ANY-001 — which failures hand a turn to the next platform key, and how long the provider rests. */
final class ProviderFailureTest extends TestCase
{
    public function test_a_providers_failure_moves_on_and_rests_by_its_kind(): void
    {
        $this->assertSame(300, ProviderFailure::rest(new RuntimeException('model_request_failed_429')));
        $this->assertSame(60, ProviderFailure::rest(new RuntimeException('model_request_failed_503')));
        $this->assertSame(60, ProviderFailure::rest(new RuntimeException('model_request_failed_408')));
        $this->assertSame(60, ProviderFailure::rest(new ConnectionException('cURL error 28: timed out')));
        $this->assertSame(900, ProviderFailure::rest(new RuntimeException('model_request_failed_401')));
        $this->assertSame(900, ProviderFailure::rest(new RuntimeException('model_request_failed_404')));
        // The provider would not take this request: the next key tries it, this one does not rest.
        $this->assertSame(0, ProviderFailure::rest(new RuntimeException('model_request_failed_400')));
        $this->assertSame(0, ProviderFailure::rest(new RuntimeException('model_malformed_call')));
    }

    public function test_this_products_own_refusals_are_never_retried_elsewhere(): void
    {
        $this->assertNull(ProviderFailure::rest(new RuntimeException('thread_too_long')));
        $this->assertNull(ProviderFailure::rest(new RuntimeException('ai_platform_allowance_reached')));
        $this->assertNull(ProviderFailure::rest(new \LogicException('model_request_failed_429')));
    }
}
