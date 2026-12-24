<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domains\Reports\Jobs\RefreshLiveReportJob;
use App\Domains\Reports\Models\Report;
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

    /**
     * REPORT-LINK-WARM-AHEAD-001 (Owner 2026-12-24 10:24, «تحقق من سرعة التقرير ثقيل بالتحميل») — a new link's first reader waited for a
     * 20 s build: nobody had asked it anything, so the sweep never reached it.
     */
    public function test_a_link_nobody_opened_yet_is_built_ahead_on_the_question_its_page_opens_with(): void
    {
        Queue::fake();
        $out = app(LiveReportWarmer::class)->warm();

        $this->assertSame(2, $out['queued'], 'the opening question, in Arabic and in English');
        $locales = [];
        Queue::assertPushedOn('live-refresh', RefreshLiveReportJob::class, function (RefreshLiveReportJob $job) use (&$locales): bool {
            $locales[] = $job->locale;

            return $job->shareId === (string) $this->share->getKey() && $job->query === [];
        });
        $this->assertEqualsCanonicalizing(['ar', 'en'], $locales);

        // Built, the page's own first read is answered from it.
        Queue::assertPushed(RefreshLiveReportJob::class, function (RefreshLiveReportJob $job): bool {
            $this->assertSame('stored', app(LiveReportCache::class)->refreshNow($job->shareId, $job->query, $job->currency, $job->key, $job->locale));

            return true;
        });
        $served = $this->getJson("/api/v1/reports/shared/{$this->raw}/live")->assertOk()->json('data.delivery');
        $this->assertSame('last_confirmed', $served['source']);

        // Once a page has asked, the asked loop owns the link; the opening is not queued twice.
        Queue::fake();
        $this->assertSame(0, app(LiveReportWarmer::class)->warm()['queued']);
    }

    public function test_the_opening_question_is_the_one_the_page_asks(): void
    {
        $report = Report::withoutGlobalScopes()->findOrFail($this->share->report_id);
        $this->assertSame([], LiveReportWarmer::opening($report, '2026-10-21'), 'a fixed report asks no window');

        $report->config = ['period_mode' => 'rolling'];
        $this->assertSame(['from' => '2026-10-01', 'to' => '2026-10-21'], LiveReportWarmer::opening($report, '2026-10-21'), 'a rolling report reads from its own start');
        $this->assertSame(['from' => '2026-09-01', 'to' => '2026-09-30'], LiveReportWarmer::opening($report, '2026-09-30'), 'a start after today: the last 30 days, as `isoDaysAgo(30)`');
    }

    public function test_a_live_link_is_queued_as_soon_as_it_is_made_and_a_snapshot_link_is_not(): void
    {
        Queue::fake();
        [$share] = $this->liveLink();
        Queue::assertPushed(RefreshLiveReportJob::class, fn (RefreshLiveReportJob $job): bool => $job->shareId === (string) $share->getKey());

        Queue::fake();
        config(['reports.live_cache.enabled' => false]);
        $this->liveLink();
        Queue::assertNothingPushed();
    }
}
