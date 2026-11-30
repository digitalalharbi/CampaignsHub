<?php

declare(strict_types=1);

namespace Tests\Unit;

use App\Domains\Integrations\Providers\MetaConnector;
use App\Domains\Integrations\Providers\SnapchatConnector;
use App\Domains\Integrations\Providers\TikTokConnector;
use App\Domains\Metrics\Services\MetricsAggregator;
use App\Domains\Metrics\Support\MetricRegistry;
use PHPUnit\Framework\TestCase;
use ReflectionClass;

/**
 * METRIC-REGISTRY-001 — the connectors' mapping tables are held to the registry, so a remapped or new metric cannot reach
 * the stored rows without the registry (and its verification status) changing in the same pull request.
 */
final class MetricRegistryTest extends TestCase
{
    private const STATUSES = ['doc_verified', 'prod_observed', 'unverified', 'known_gap'];

    /** @return array<string, mixed> */
    private static function constant(string $class, string $name): array
    {
        return (array) (new ReflectionClass($class))->getConstant($name);
    }

    public function test_every_canonical_key_is_one_the_aggregator_totals(): void
    {
        $pivot = array_keys(self::constant(MetricsAggregator::class, 'PIVOT'));

        foreach (MetricRegistry::keys() as $key) {
            $this->assertContains($key, $pivot, "registry key «{$key}» is not summed by MetricsAggregator::PIVOT");
        }
        foreach ($pivot as $key) {
            $this->assertArrayHasKey($key, MetricRegistry::CANONICAL, "aggregator key «{$key}» has no meaning in the registry");
        }
    }

    public function test_every_source_maps_to_a_canonical_key_with_a_known_status(): void
    {
        foreach (MetricRegistry::SOURCES as $provider => $keys) {
            foreach ($keys as $key => $source) {
                $this->assertArrayHasKey($key, MetricRegistry::CANONICAL, "{$provider}: «{$key}» is not canonical");
                $this->assertContains($source['status'], self::STATUSES, "{$provider}.{$key}: unknown status");
                $this->assertNotSame('', $source['field'], "{$provider}.{$key}: no source field");
                if ($source['status'] === 'known_gap') {
                    $this->assertNotSame('', $source['note'], "{$provider}.{$key}: a known gap must say what differs");
                }
            }
        }
    }

    public function test_snapchat_mapping_matches_the_registry(): void
    {
        $fromRegistry = array_map(static fn (array $s): string => $s['field'], MetricRegistry::SOURCES['snapchat']);
        $connector = self::constant(SnapchatConnector::class, 'METRICS');
        ksort($fromRegistry);
        ksort($connector);

        $this->assertSame($connector, $fromRegistry, 'SnapchatConnector::METRICS changed — update MetricRegistry::SOURCES[snapchat] and its status');
    }

    public function test_tiktok_mapping_matches_the_registry(): void
    {
        $fromRegistry = array_map(static fn (array $s): string => $s['field'], MetricRegistry::SOURCES['tiktok']);
        $connector = self::constant(TikTokConnector::class, 'METRICS');
        ksort($fromRegistry);
        ksort($connector);

        $this->assertSame($connector, $fromRegistry, 'TikTokConnector::METRICS changed — update MetricRegistry::SOURCES[tiktok] and its status');
    }

    public function test_meta_actions_match_the_registry(): void
    {
        $actions = self::constant(MetaConnector::class, 'ACTIONS');
        $registry = MetricRegistry::SOURCES['meta'];

        foreach (['purchases', 'add_to_cart', 'checkout', 'landing_page_views', 'form_leads', 'engagements'] as $key) {
            $this->assertArrayHasKey($key, $actions, "MetaConnector::ACTIONS lost «{$key}»");
            $this->assertSame('actions:'.implode('|', $actions[$key]), $registry[$key]['field'], "meta.{$key} drifted from MetaConnector::ACTIONS");
        }
        $this->assertSame('actions:'.implode('|', $actions['messaging']), $registry['leads']['field'], 'meta.leads (messaging) drifted');
    }

    public function test_pairs_name_canonical_keys(): void
    {
        foreach ([...MetricRegistry::ADDITIVE_PAIRS, ...MetricRegistry::DISJOINT] as $pair) {
            $this->assertArrayHasKey($pair[0], MetricRegistry::CANONICAL);
            $this->assertArrayHasKey($pair[1], MetricRegistry::CANONICAL);
        }
    }
}
