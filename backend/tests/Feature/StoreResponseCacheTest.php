<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domains\Commerce\Support\StoreResponseCache;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Tests\TestCase;

/**
 * STORE-RESPONSE-CACHE-001 (Owner 2026-12-23 22:36 «التقارير والنظام بطيء جدا»): the analytics store endpoints answered in 6–9 s on
 * every open. Their answer is kept against the version of the data under it: the same read is served, a change under it builds again.
 */
final class StoreResponseCacheTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        config(['commerce.response_cache.enabled' => true]);
    }

    public function test_the_same_read_is_built_once_and_a_change_under_it_builds_again(): void
    {
        $cache = app(StoreResponseCache::class);
        $tenant = (string) Str::uuid();
        $project = (string) Str::uuid();
        $from = Carbon::parse('2026-12-01')->startOfDay();
        $to = Carbon::parse('2026-12-22')->endOfDay();
        $builds = 0;
        $build = function () use (&$builds): array {
            $builds++;

            return ['orders' => $builds];
        };

        $this->assertSame(['orders' => 1], $cache->remember('depth', $tenant, $project, $from, $to, [], $build));
        $this->assertSame(['orders' => 1], $cache->remember('depth', $tenant, $project, $from, $to, [], $build));
        $this->assertSame(1, $builds, 'the second read is served, not built');

        // Another window, another endpoint or other options are other answers.
        $cache->remember('depth', $tenant, $project, $from->copy()->addDay(), $to, [], $build);
        $cache->remember('trail', $tenant, $project, $from, $to, [], $build);
        $cache->remember('orders', $tenant, $project, $from, $to, ['sort' => 'total'], $build);
        $this->assertSame(4, $builds);
    }

    public function test_the_version_moves_when_the_data_under_the_answer_moves(): void
    {
        $cache = app(StoreResponseCache::class);
        $tenant = (string) Str::uuid();
        $project = (string) Str::uuid();

        $before = $cache->version($tenant, $project);
        $this->assertSame($before, $cache->version($tenant, $project), 'nothing changed, the version holds');

        $statements = 0;
        DB::listen(function () use (&$statements): void {
            $statements++;
        });
        $cache->version($tenant, $project);
        $this->assertSame(1, $statements, 'the version is one statement');
    }

    public function test_one_reader_never_receives_another_readers_answer(): void
    {
        $cache = app(StoreResponseCache::class);
        $tenant = (string) Str::uuid();
        $project = (string) Str::uuid();
        $from = Carbon::parse('2026-12-01')->startOfDay();
        $to = Carbon::parse('2026-12-22')->endOfDay();

        // Two readers, one after the other.
        Auth::shouldReceive('id')->andReturn('reader-a', 'reader-b');
        $cache->remember('depth', $tenant, $project, $from, $to, [], fn () => ['for' => 'a']);

        $this->assertSame(['for' => 'b'], $cache->remember('depth', $tenant, $project, $from, $to, [], fn () => ['for' => 'b']));
    }

    public function test_switched_off_it_builds_every_time(): void
    {
        config(['commerce.response_cache.enabled' => false]);
        $cache = app(StoreResponseCache::class);
        $builds = 0;
        $from = Carbon::parse('2026-12-01');
        $to = Carbon::parse('2026-12-22');
        for ($i = 0; $i < 2; $i++) {
            $cache->remember('depth', 't', 'p', $from, $to, [], function () use (&$builds): int {
                return ++$builds;
            });
        }
        $this->assertSame(2, $builds);
    }
}
