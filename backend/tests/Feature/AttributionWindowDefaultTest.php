<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domains\ClientWorkspaces\Models\ClientWorkspace;
use App\Domains\Integrations\Models\ProviderConnection;
use App\Domains\Integrations\Providers\ApiAdvertisingConnector;
use App\Domains\Integrations\Registry\AdvertisingConnectorRegistry;
use App\Domains\Metrics\Settings\AttributionWindowPolicy;
use App\Domains\Projects\Models\Project;
use App\Domains\Tenancy\Models\Tenant;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Http;
use Tests\Concerns\BuildsBoundaryWorld;
use Tests\TestCase;

/**
 * ATTRIBUTION-WINDOW-DEFAULT-001 — one window for the whole product, asked for where the platform lets us ask.
 *
 * Owner, 2026-11-29, on Razzah Avenue 22–28 Nov: Snapchat Ads Manager's default view read 95 purchases and
 * this product read 117. The product sent no window, so Snapchat answered with its API default (28 days
 * after a swipe, 1 day after a view, by CONVERSION time); Ads Manager shows the same window by IMPRESSION
 * time. The default is now 7 days click, 1 day view, impression time, on every project, and a project may
 * take 1 or 28 days of click.
 */
final class AttributionWindowDefaultTest extends TestCase
{
    use BuildsBoundaryWorld;
    use RefreshDatabase;

    private Tenant $tenant;

    private ClientWorkspace $workspace;

    private ProviderConnection $connection;

    protected function setUp(): void
    {
        parent::setUp();
        $this->tenant = $this->bwTenant('Attr');
        $this->workspace = $this->bwWorkspace($this->tenant);
        $this->bwConfigure('snapchat');
        $this->connection = $this->bwConnection($this->tenant, 'snapchat');
    }

    /** Fail-first: before the fix the stats call carried no window at all. */
    public function test_snapchat_is_asked_for_seven_days_click_one_day_view_by_impression_time(): void
    {
        $project = $this->bwProject($this->tenant, $this->workspace);
        $this->bwBind($this->bwAccount($this->connection, 'act-1'), $project);
        $this->fakeStats();

        $this->connector()->syncInsights('act-1', '2026-11-22', '2026-11-28');

        $query = $this->sentQuery();
        $this->assertSame('7_DAY', $query['swipe_up_attribution_window'] ?? null);
        $this->assertSame('1_DAY', $query['view_attribution_window'] ?? null);
        $this->assertSame('impression', $query['action_report_time'] ?? null, 'conversion time is what made the numbers differ from Ads Manager');
    }

    public function test_a_project_that_chose_28_days_is_asked_for_28_days_and_the_view_stays_one_day(): void
    {
        $project = $this->bwProject($this->tenant, $this->workspace);
        $project->meta = [AttributionWindowPolicy::META_KEY => 28];
        $project->save();
        $this->bwBind($this->bwAccount($this->connection, 'act-2'), $project);
        $this->fakeStats();

        $this->connector()->syncInsights('act-2', '2026-11-22', '2026-11-28');

        $query = $this->sentQuery();
        $this->assertSame('28_DAY', $query['swipe_up_attribution_window'] ?? null);
        $this->assertSame('1_DAY', $query['view_attribution_window'] ?? null);
    }

    public function test_an_account_shared_by_projects_that_disagree_takes_the_default(): void
    {
        $long = $this->bwProject($this->tenant, $this->workspace, 'Long');
        $long->meta = [AttributionWindowPolicy::META_KEY => 28];
        $long->save();
        $short = $this->bwProject($this->tenant, $this->workspace, 'Short');
        $account = $this->bwAccount($this->connection, 'act-3');
        $this->bwBind($account, $long);
        $this->bwBind($account, $short);

        $this->assertSame(7, app(AttributionWindowPolicy::class)->clickDaysForAccount((string) $this->connection->getKey(), 'act-3'));
    }

    public function test_the_project_window_is_read_changed_and_returned_to_the_default(): void
    {
        $project = $this->bwProject($this->tenant, $this->workspace);
        $operator = $this->bwOperator($this->tenant);
        $url = "/api/v1/projects/{$project->id}/attribution-window";

        $read = $this->as($operator, $project)->getJson($url)->assertOk()->json('data');
        $this->assertSame(7, $read['click_days']);
        $this->assertSame(1, $read['view_days']);
        $this->assertSame('impression', $read['report_time']);
        $this->assertTrue($read['is_default']);

        $changed = $this->as($operator, $project)->putJson($url, ['click_days' => 28])->assertOk()->json('data');
        $this->assertSame(28, $changed['click_days']);
        $this->assertFalse($changed['is_default']);

        $this->as($operator, $project)->putJson($url, ['click_days' => 14])->assertStatus(422);

        $back = $this->as($operator, $project)->putJson($url, ['click_days' => null])->assertOk()->json('data');
        $this->assertSame(7, $back['click_days']);
        $this->assertTrue($back['is_default']);
        $this->assertArrayNotHasKey(AttributionWindowPolicy::META_KEY, (array) Project::withoutGlobalScopes()->findOrFail($project->id)->meta);
    }

    public function test_a_report_states_each_platforms_window(): void
    {
        $windows = collect(app(AttributionWindowPolicy::class)->forReport(null, ['snapchat', 'meta', 'tiktok', 'google_ads']))->keyBy('provider');

        $this->assertSame('7d_click_1d_view', $windows['snapchat']['window']);
        $this->assertSame('7d_click_1d_view', $windows['meta']['window']);
        $this->assertSame('platform_setting', $windows['tiktok']['window'], 'TikTok has no window parameter; the account setting applies');
        $this->assertSame('conversion_action', $windows['google_ads']['window'], 'Google keeps each conversion action\'s own window');
    }

    private function as(User $user, Project $project): static
    {
        return $this->actingAs($user, 'sanctum')->withHeader('X-Project-Id', (string) $project->id);
    }

    private function connector(): ApiAdvertisingConnector
    {
        /** @var ApiAdvertisingConnector $connector */
        $connector = app(AdvertisingConnectorRegistry::class)->get('snapchat')->withConnection($this->connection);

        return $connector;
    }

    private function fakeStats(): void
    {
        Http::fake(['adsapi.snapchat.com/*' => Http::response(['timeseries_stats' => []])]);
    }

    /** @return array<string,string> */
    private function sentQuery(): array
    {
        $sent = collect(Http::recorded())->first(fn (array $pair): bool => str_contains((string) $pair[0]->url(), '/stats'));
        $this->assertNotNull($sent, 'no stats request was made');
        parse_str((string) parse_url((string) $sent[0]->url(), PHP_URL_QUERY), $query);

        /** @var array<string,string> $query */
        return $query;
    }
}
