<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domains\Reports\Jobs\RefreshLiveReportJob;
use App\Domains\Reports\Models\ReportShare;
use App\Domains\Reports\Services\LiveReportCache;
use App\Domains\Reports\Services\LiveReportWarmer;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Bus;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Queue;
use Tests\Concerns\BuildsLiveReportWorld;
use Tests\TestCase;

/**
 * REPORT-LINK-INSTANT-001 (Owner 2026-12-23, «التقرير تحميله ثقيل جداً جداً عالج المشكلة بشكل خارق وجذري») — the question a client
 * page asked of a live link is kept built ahead, so the next reader is answered from a stored build instead of waiting for one.
 */
final class LiveReportWarmTest extends TestCase
{
    use BuildsLiveReportWorld;
    use RefreshDatabase;

    private ReportShare $share;

    private string $raw;

    protected function setUp(): void
    {
        parent::setUp();
        config(['app.key' => 'base64:'.base64_encode(str_repeat('k', 32))]);
        $this->freezeWorld();
        $this->buildWorld();
        [$this->share, $this->raw] = $this->liveLink();
        Cache::flush();
        config(['reports.live_cache.enabled' => true]);
    }

    protected function tearDown(): void
    {
        $this->thawWorld();
        parent::tearDown();
    }

    private function open(string $query): void
    {
        $this->getJson("/api/v1/reports/shared/{$this->raw}/live?{$query}")->assertOk();
    }

    public function test_a_question_a_client_asked_is_built_again_before_it_ages_out_and_is_served_stored(): void
    {
        $this->open('from=2026-10-01&to=2026-10-21');
        $asked = app(LiveReportCache::class)->askedQueries((string) $this->share->getKey());
        $this->assertCount(1, $asked);
        $this->assertSame(['from' => '2026-10-01', 'to' => '2026-10-21'], $asked[0]['query']);
        $this->assertSame('2026-10-21', $asked[0]['asked_on']);

        Queue::fake();
        $this->assertSame(0, app(LiveReportWarmer::class)->warm()['queued'], 'a build younger than the bound is left alone');

        Carbon::setTestNow(Carbon::now()->addMinutes(9));
        $out = app(LiveReportWarmer::class)->warm();
        $this->assertSame(1, $out['queued']);
        Queue::assertPushedOn('live-refresh', RefreshLiveReportJob::class, fn (RefreshLiveReportJob $job): bool => $job->query === ['from' => '2026-10-01', 'to' => '2026-10-21'] && $job->shareId === (string) $this->share->getKey());

        // The refresh runs; the next reader is answered from it, not from a build of their own.
        Queue::assertPushed(RefreshLiveReportJob::class, function (RefreshLiveReportJob $job): bool {
            Bus::dispatchSync($job);

            return true;
        });
        $served = $this->getJson("/api/v1/reports/shared/{$this->raw}/live?from=2026-10-01&to=2026-10-21")->assertOk()->json('data.delivery');
        $this->assertSame('last_confirmed', $served['source']);
    }

    public function test_tomorrow_the_rolling_question_ends_today_and_keeps_the_reports_own_start(): void
    {
        $this->open('from=2026-10-01&to=2026-10-21');
        $this->open('from=2026-09-22&to=2026-10-21');

        Queue::fake();
        Carbon::setTestNow(Carbon::parse('2026-10-23 06:00:00', 'UTC'));
        $this->assertSame(2, app(LiveReportWarmer::class)->warm()['queued']);

        $queries = [];
        Queue::assertPushed(RefreshLiveReportJob::class, function (RefreshLiveReportJob $job) use (&$queries): bool {
            $queries[] = $job->query;

            return true;
        });
        $this->assertEqualsCanonicalizing([
            ['from' => '2026-10-01', 'to' => '2026-10-23'],
            ['from' => '2026-09-24', 'to' => '2026-10-23'],
        ], $queries, 'the report start stays; a «last N days» window moves with today');
    }

    public function test_a_readers_own_range_and_a_fixed_page_are_asked_as_they_were(): void
    {
        $this->assertSame(['from' => '2026-10-01', 'to' => '2026-10-10'], LiveReportWarmer::rolled(['from' => '2026-10-01', 'to' => '2026-10-10'], '2026-10-21', '2026-10-23', '2026-10-01'));
        $this->assertSame([], LiveReportWarmer::rolled([], '2026-10-21', '2026-10-23', '2026-10-01'));
        $this->assertSame(['from' => '2026-10-21', 'to' => '2026-10-21'], LiveReportWarmer::rolled(['from' => '2026-10-21', 'to' => '2026-10-21'], '2026-10-21', '2026-10-21', null));
    }

    public function test_a_revoked_link_is_not_built_and_nothing_happens_with_the_cache_off(): void
    {
        $this->open('from=2026-10-01&to=2026-10-21');
        Carbon::setTestNow(Carbon::now()->addMinutes(9));
        Queue::fake();

        config(['reports.live_cache.enabled' => false]);
        $this->assertSame(0, app(LiveReportWarmer::class)->warm()['queued']);
        $this->artisan('reports:warm-live-links')->assertSuccessful();
        Queue::assertNothingPushed();

        config(['reports.live_cache.enabled' => true]);
        ReportShare::withoutGlobalScopes()->whereKey($this->share->getKey())->update(['revoked_at' => Carbon::now()]);
        $out = app(LiveReportWarmer::class)->warm();
        $this->assertSame(0, $out['queued']);
        $this->assertSame(1, $out['skipped']);
        Queue::assertNothingPushed();
    }

    public function test_the_store_off_answer_records_nothing(): void
    {
        config(['reports.live_cache.enabled' => false]);
        $this->open('from=2026-10-01&to=2026-10-21');
        $this->assertSame([], app(LiveReportCache::class)->askedShares());
    }
}
