<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domains\Commerce\Models\CommerceOrder;
use App\Domains\Commerce\Services\StoreFunnelService;
use Illuminate\Support\Collection;
use ReflectionMethod;
use Tests\TestCase;

/** STORE-REFUNDS-001 — a store platform that reports no refunds reads «unknown», never zero; a recorded refund is shown. */
final class StoreRefundsUnknownTest extends TestCase
{
    /** @param list<array{string, float}> $orders @param list<string> $providers */
    private function refunded(array $orders, array $providers = []): ?float
    {
        $rows = new Collection(array_map(static fn (array $o): CommerceOrder => (new CommerceOrder)->forceFill(['provider' => $o[0], 'refunded_total' => $o[1]]), $orders));
        $method = new ReflectionMethod(StoreFunnelService::class, 'refunded');

        return $method->invoke(app(StoreFunnelService::class), $rows, $providers);
    }

    public function test_salla_and_zid_silence_is_unknown_and_a_real_amount_is_kept(): void
    {
        $this->assertNull($this->refunded([['salla', 0.0], ['zid', 0.0]]));
        $this->assertNull($this->refunded([], ['salla']));
        $this->assertSame(25.0, $this->refunded([['salla', 25.0]]));
        $this->assertSame(0.0, $this->refunded([['sandbox', 0.0]]), 'a source that does report refunds keeps its zero');
        $this->assertSame(0.0, $this->refunded([], ['sandbox']));
    }
}
