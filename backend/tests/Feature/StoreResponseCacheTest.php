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

    public function test_a_past_fresh_answer_is_served_at_once_and_an_expired_one_is_built_again(): void
    {
        $cache = app(StoreResponseCache::class);
        $tenant = (string) Str::uuid();
        $project = (string) Str::uuid();
        $from = Carbon::parse('2026-12-01')->startOfDay();
        $to = Carbon::parse('2026-12-22')->endOfDay();
        $builds = 0;
        $build = function () use (&$builds): int {
            return ++$builds;
        };

        Carbon::setTestNow('2026-12-23 19:00:00');
        $this->assertSame(1, $cache->remember('trail', $tenant, $project, $from, $to, [], $build));
        Carbon::setTestNow('2026-12-23 19:04:50');
        $this->assertSame(1, $cache->remember('trail', $tenant, $project, $from, $to, [], $build));
        $this->assertSame(1, $builds, 'fresh for five minutes: one build');

        // Past fresh, inside the half hour: the kept answer is served at once (its rebuild runs after the response).
        Carbon::setTestNow('2026-12-23 19:06:00');
        $this->assertSame(1, $cache->remember('trail', $tenant, $project, $from, $to, [], $build));

        // Past the half hour: nothing is served from before it.
        Carbon::setTestNow('2026-12-23 19:40:00');
        $this->assertGreaterThan(1, $cache->remember('trail', $tenant, $project, $from, $to, [], $build));
        Carbon::setTestNow();
    }

    public function test_the_version_is_one_statement_and_holds_while_nothing_changes(): void
    {
        $cache = app(StoreResponseCache::class);
        $project = (string) Str::uuid();

        $before = $cache->version($project);
        $this->assertSame($before, $cache->version($project), 'nothing changed, the version holds');

        $statements = 0;
        DB::listen(function () use (&$statements): void {
            $statements++;
        });
        $cache->version($project);
        $this->assertSame(1, $statements, 'the version is one statement');
    }

    public function test_one_read_builds_the_answer_for_every_reader_of_the_project(): void
    {
        // STORE-WARM-001 — the answer does not depend on who reads it (StoreAnswers, StoreAnswersReaderFreeTest): what a member
        // may open is decided before it, and money is withheld from the finished response. So one read builds it for all.
        $cache = app(StoreResponseCache::class);
        $tenant = (string) Str::uuid();
        $project = (string) Str::uuid();
        $from = Carbon::parse('2026-12-01')->startOfDay();
        $to = Carbon::parse('2026-12-22')->endOfDay();

        Auth::shouldReceive('id')->andReturn('reader-a', 'reader-b');
        Auth::shouldReceive('user')->andReturn(null);
        $cache->remember('depth', $tenant, $project, $from, $to, [], fn () => ['built' => 'first']);

        $this->assertSame(['built' => 'first'], $cache->remember('depth', $tenant, $project, $from, $to, [], fn () => ['built' => 'second']));
    }

    public function test_a_read_notes_its_window_and_a_rolling_one_resolves_to_tomorrows_dates(): void
    {
        $cache = app(StoreResponseCache::class);
        $tenant = (string) Str::uuid();
        $project = (string) Str::uuid();

        // 23 Dec in Riyadh: «آخر 7 أيام» is 16–22 Dec, «هذا الشهر» 1–23 Dec, a past month its own dates.
        Carbon::setTestNow(Carbon::parse('2026-12-23 20:00:00', 'Asia/Riyadh'));
        $cache->answer('journey', $tenant, $project, Carbon::parse('2026-12-16')->startOfDay(), Carbon::parse('2026-12-22')->endOfDay());
        $cache->answer('journey', $tenant, $project, Carbon::parse('2026-12-01')->startOfDay(), Carbon::parse('2026-12-23')->endOfDay());
        $cache->answer('journey', $tenant, $project, Carbon::parse('2026-11-01')->startOfDay(), Carbon::parse('2026-11-30')->endOfDay());
        // A search is not noted.
        $cache->answer('orders', $tenant, $project, Carbon::parse('2026-12-16')->startOfDay(), Carbon::parse('2026-12-22')->endOfDay(), ['q' => 'abc']);

        $this->assertSame([$project => $tenant], $cache->readProjects());

        // After midnight in Riyadh, the warmer builds the dates the morning reader will ask for.
        Carbon::setTestNow(Carbon::parse('2026-12-24 00:30:00', 'Asia/Riyadh'));
        $windows = array_map(static fn (array $w): string => $w['endpoint'].' '.$w['from']->format('Y-m-d H:i:s').' → '.$w['to']->format('Y-m-d H:i:s'), $cache->readWindows($project));
        sort($windows);
        $this->assertSame([
            'journey 2026-11-01 00:00:00 → 2026-11-30 23:59:59',
            'journey 2026-12-01 00:00:00 → 2026-12-24 23:59:59',
            'journey 2026-12-17 00:00:00 → 2026-12-23 23:59:59',
        ], $windows);

        // Three days on, nothing is noted any more.
        Carbon::setTestNow(Carbon::parse('2026-12-27 00:30:00', 'Asia/Riyadh'));
        $this->assertSame([], $cache->readProjects());
        $this->assertSame([], $cache->readWindows($project));
        Carbon::setTestNow();
    }

    public function test_past_dates_and_later_pages_never_push_the_rolling_windows_out(): void
    {
        // STORE-WARM-002 — Production 2026-12-24: «هذا الشهر» opened cold after readings of past dates filled the notes.
        $cache = app(StoreResponseCache::class);
        $tenant = (string) Str::uuid();
        $project = (string) Str::uuid();
        Carbon::setTestNow(Carbon::parse('2026-12-23 20:00:00', 'Asia/Riyadh'));
        $cache->answer('orders', $tenant, $project, Carbon::parse('2026-12-01')->startOfDay(), Carbon::parse('2026-12-23')->endOfDay(), ['page' => 1]);
        $cache->answer('trail', $tenant, $project, Carbon::parse('2026-12-01')->startOfDay(), Carbon::parse('2026-12-23')->endOfDay());

        for ($i = 0; $i < 40; $i++) {
            Carbon::setTestNow(Carbon::parse('2026-12-23 20:00:00', 'Asia/Riyadh')->addMinutes($i + 1));
            $day = Carbon::parse('2026-10-01')->addDays($i);
            $cache->answer('journey', $tenant, $project, $day->copy()->startOfDay(), $day->copy()->addDays(6)->endOfDay());
            $cache->answer('orders', $tenant, $project, Carbon::parse('2026-12-01')->startOfDay(), Carbon::parse('2026-12-23')->endOfDay(), ['page' => $i + 2]);
        }

        Carbon::setTestNow(Carbon::parse('2026-12-24 00:30:00', 'Asia/Riyadh'));
        $windows = $cache->readWindows($project);
        $month = array_values(array_filter($windows, static fn (array $w): bool => $w['from']->toDateString() === '2026-12-01' && $w['to']->toDateString() === '2026-12-24'));
        $this->assertSame(['orders', 'trail'], array_map(static fn (array $w): string => $w['endpoint'], $month));
        $this->assertSame([['page' => 1]], array_values(array_map(static fn (array $w): array => $w['params'], array_filter($month, static fn (array $w): bool => $w['endpoint'] === 'orders'))));
        $this->assertCount(32, $windows);
        Carbon::setTestNow();
    }

    public function test_a_warmed_window_is_served_to_the_next_reader_without_building(): void
    {
        $cache = app(StoreResponseCache::class);
        $tenant = (string) Str::uuid();
        $project = (string) Str::uuid();
        $from = Carbon::parse('2026-12-16')->startOfDay();
        $to = Carbon::parse('2026-12-22')->endOfDay();

        $this->assertTrue($cache->due('journey', $tenant, $project, $from, $to, [], 900));
        $this->assertTrue($cache->warm('journey', $tenant, $project, $from, $to, [], 900), 'nothing kept: built');
        $this->assertFalse($cache->due('journey', $tenant, $project, $from, $to, [], 900));
        $this->assertFalse($cache->warm('journey', $tenant, $project, $from, $to, [], 900), 'kept and young: left as it is');

        $built = false;
        $answer = $cache->remember('journey', $tenant, $project, $from, $to, [], function () use (&$built): array {
            $built = true;

            return [];
        });
        $this->assertFalse($built, 'the reader is served the warmed copy');
        $this->assertSame('empty', $answer['state']);
        $this->assertSame(['from' => '2026-12-16', 'to' => '2026-12-22'], $answer['period']);
    }

    public function test_switched_off_it_builds_every_time(): void
    {
        config(['commerce.response_cache.enabled' => false]);
        $cache = app(StoreResponseCache::class);
        $builds = 0;
        $from = Carbon::parse('2026-12-01');
        $to = Carbon::parse('2026-12-22');
        for ($i = 0; $i < 2; $i++) {
            $cache->remember('depth', (string) Str::uuid(), (string) Str::uuid(), $from, $to, [], function () use (&$builds): int {
                return ++$builds;
            });
        }
        $this->assertSame(2, $builds);
    }
}
