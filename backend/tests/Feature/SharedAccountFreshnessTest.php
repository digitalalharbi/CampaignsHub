<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domains\Campaigns\Models\ExternalCampaign;
use App\Domains\Campaigns\Models\UnifiedCampaign;
use App\Domains\ClientWorkspaces\Models\ClientWorkspace;
use App\Domains\Integrations\Models\ExternalAccount;
use App\Domains\Integrations\Models\IntegrationCredential;
use App\Domains\Integrations\Models\ProjectIntegrationBinding;
use App\Domains\Integrations\Models\ProviderConnection;
use App\Domains\Integrations\Services\SharedAccountIndex;
use App\Domains\Integrations\Services\SharedAccounts;
use App\Domains\Metrics\Services\MetricsAggregator;
use App\Domains\Projects\Context\ProjectContext;
use App\Domains\Projects\Models\Project;
use App\Domains\Reports\Models\Report;
use App\Domains\Reports\Services\ShareService;
use App\Domains\Tenancy\Context\TenantContext;
use App\Domains\Tenancy\Models\Tenant;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Tests\TestCase;

/**
 * SHARED-ACCOUNT-FRESHNESS-001 (Owner 2026-12-03) — a project that reads an ad account as SHARED is vouched for by that
 * account's own sync runs.
 *
 * The Owner's case: one agency TikTok account carries the campaigns of two clients. Each got a client
 * link, and each link printed «الأرقام في هذا التقرير لا تشمل: تيك توك» over TikTok's own figures and «الفترة السابقة غير
 * مكتملة (تيك توك)». A shared account is fetched once, under its home project, so its runs carry the home project's id;
 * the three readers that ask «was this platform read» asked by project id and found nothing for the shared project.
 *
 * By account, never by project: another account of the home project never answers for the shared one.
 */
final class SharedAccountFreshnessTest extends TestCase
{
    use RefreshDatabase;

    private const SECRET = 'HOME-ONLY-ACCOUNT-ERROR';

    private Tenant $tenant;

    private Project $home;

    private Project $shared;

    private ProviderConnection $connection;

    private ExternalAccount $agency;

    private Carbon $now;

    protected function setUp(): void
    {
        parent::setUp();

        $this->now = Carbon::parse('2026-12-03 12:00:00', 'UTC');
        Carbon::setTestNow($this->now);

        $this->tenant = Tenant::create(['name' => 'T', 'slug' => 'shared-fresh-'.uniqid(), 'status' => 'active']);
        app(TenantContext::class)->setTenantId($this->tenant->id);

        $this->home = $this->project('Agency');
        $this->shared = $this->project('Client');

        $credential = new IntegrationCredential([
            'tenant_id' => $this->tenant->id, 'provider' => 'tiktok', 'credential_scope' => 'tenant_shared',
            'credential_type' => 'oauth', 'status' => 'active',
        ]);
        $credential->setPayload('token');
        $credential->save();
        $this->connection = ProviderConnection::withoutGlobalScopes()->create([
            'tenant_id' => $this->tenant->id, 'credential_id' => $credential->id, 'provider' => 'tiktok',
            'connection_name' => 'tiktok-'.uniqid(), 'scope' => 'tenant_shared', 'status' => 'connected',
        ]);

        // One agency account: home in «Agency», shared with «Client» for one campaign.
        $this->agency = $this->account('agency');
        $this->bind($this->home, $this->agency, null);
        $this->bind($this->shared, $this->agency, ['campaign_external_ids' => ['cmp-client'], 'name_contains' => []]);

        ExternalCampaign::withoutGlobalScopes()->create([
            'tenant_id' => $this->tenant->id, 'project_id' => $this->shared->id, 'external_account_id' => $this->agency->id,
            'provider' => 'tiktok', 'external_id' => 'cmp-client', 'name' => 'Client campaign', 'status' => 'active',
        ]);
    }

    protected function tearDown(): void
    {
        Carbon::setTestNow();
        app(ProjectContext::class)->forget();
        app(TenantContext::class)->forget();
        parent::tearDown();
    }

    public function test_a_window_with_no_rows_is_no_activity_for_the_shared_project_not_a_platform_never_read(): void
    {
        // The account's one fetch, logged under its HOME project, covered through today.
        $this->syncRun($this->home, $this->agency, 'success', windowEnd: '2026-12-03', finishedAgo: 10);

        $coverage = app(MetricsAggregator::class)->forProjects([$this->shared->id])->acrossProjects()
            ->totals(Carbon::parse('2026-11-14'), Carbon::parse('2026-11-23'))['coverage'];

        $this->assertSame([], $coverage['excluded_contributors'], 'the shared project still reads its platform as never synced');
        $this->assertSame('complete', $coverage['state']);
    }

    public function test_another_account_of_the_home_project_never_answers_for_the_shared_project(): void
    {
        $this->syncRun($this->home, $this->agency, 'success', windowEnd: '2026-12-03', finishedAgo: 600);

        // The home project's OWN second account, newest run failed: nothing about it belongs to the shared project.
        $homeOnly = $this->account('home-only');
        $this->bind($this->home, $homeOnly, null);
        $this->syncRun($this->home, $homeOnly, 'failed', windowEnd: '2026-12-03', finishedAgo: 1, error: self::SECRET);
        $this->syncRun($this->home, $homeOnly, 'success', windowEnd: '2026-12-03', finishedAgo: 2);

        $coverage = app(MetricsAggregator::class)->forProjects([$this->shared->id])->acrossProjects()
            ->totals(Carbon::parse('2026-11-14'), Carbon::parse('2026-11-23'))['coverage'];
        $this->assertStringNotContainsString(self::SECRET, (string) json_encode($coverage));
        $this->assertSame([], $coverage['failed_contributors']);

        $entry = $this->freshnessEntry();
        $this->assertSame(600, $entry['age_minutes'], "the home project's other account made the shared project look fresher");
        $this->assertSame('delayed', $entry['data_status']);
    }

    public function test_the_client_link_of_a_shared_project_says_its_platform_is_read_and_when(): void
    {
        $this->syncRun($this->home, $this->agency, 'success', windowEnd: '2026-12-03', finishedAgo: 10);

        $entry = $this->freshnessEntry();

        $this->assertSame('synced', $entry['state'], '«الأرقام في هذا التقرير لا تشمل: تيك توك» is printed from awaiting_credentials');
        $this->assertSame($this->now->copy()->subMinutes(10)->toIso8601ZuluString(), $entry['last_success_at']);
        $this->assertSame('fresh', $entry['data_status']);
    }

    public function test_a_project_that_does_not_share_the_account_is_still_not_vouched_for_by_it(): void
    {
        $this->syncRun($this->home, $this->agency, 'success', windowEnd: '2026-12-03', finishedAgo: 10);

        $stranger = $this->project('Stranger');
        $index = app(SharedAccountIndex::class);
        $this->assertSame([], $index->forProjects($this->tenant->id, [$stranger->id]));
        $this->assertSame(
            [$this->shared->id => [(string) $this->agency->id]],
            $index->forProjects($this->tenant->id, [$this->shared->id, $this->home->id, $stranger->id]),
            'the home project reads the account as its own, not as shared',
        );

        // A binding written after the first read is seen: every binding write forgets the per-request index.
        $this->bind($stranger, $this->agency, ['campaign_external_ids' => [], 'name_contains' => []]);
        $this->assertSame([(string) $this->agency->id], $index->accountIds($this->tenant->id, [$stranger->id]));
    }

    /** The `freshness` row of a live link over the SHARED project's TikTok figures. */
    private function freshnessEntry(): array
    {
        app(TenantContext::class)->setTenantId($this->tenant->id);
        app(ProjectContext::class)->setProjectId($this->shared->id);
        $campaign = UnifiedCampaign::create(['project_id' => $this->shared->id, 'name' => 'Client campaign', 'status' => 'active']);
        $report = Report::create([
            'project_id' => $this->shared->id, 'name' => 'R', 'type' => 'executive', 'status' => 'completed',
            'currency' => 'USD', 'period_start' => '2026-11-24', 'period_end' => '2026-12-03', 'data' => ['kpis' => ['spend' => 1]],
        ]);
        [, $raw] = app(ShareService::class)->create($report, ['scope' => [
            'project_id' => $this->shared->id, 'campaign_ids' => [$campaign->id],
            'providers' => ['tiktok'], 'earliest' => '2026-11-24', 'latest' => '2026-12-03',
        ]], null);
        app(ProjectContext::class)->forget();
        app(TenantContext::class)->forget();

        $payload = $this->getJson("/api/v1/reports/shared/{$raw}/live")->assertOk()->json('data');

        return collect($payload['freshness'])->firstWhere('provider', 'tiktok');
    }

    private function project(string $name): Project
    {
        // Two CLIENTS of the agency: the account is the agency's own, its connection workspace-wide.
        $workspace = ClientWorkspace::withoutGlobalScopes()->create([
            'tenant_id' => $this->tenant->id, 'name' => $name, 'slug' => Str::slug($name).'-'.uniqid(), 'mode' => 'managed', 'status' => 'active',
        ]);

        return Project::withoutGlobalScopes()->create([
            'tenant_id' => $this->tenant->id, 'client_workspace_id' => $workspace->id, 'name' => $name, 'status' => 'active',
        ]);
    }

    private function account(string $externalId): ExternalAccount
    {
        return ExternalAccount::withoutGlobalScopes()->create([
            'tenant_id' => $this->tenant->id, 'provider_connection_id' => $this->connection->id, 'provider' => 'tiktok',
            'account_type' => 'ad_account', 'external_id' => $externalId, 'name' => $externalId, 'currency' => 'USD',
            'status' => 'active', 'discovered_at' => Carbon::now(),
        ]);
    }

    private function bind(Project $project, ExternalAccount $account, ?array $scope): void
    {
        ProjectIntegrationBinding::withoutGlobalScopes()->create([
            'tenant_id' => $this->tenant->id, 'client_workspace_id' => $project->client_workspace_id, 'project_id' => $project->id,
            'external_account_id' => $account->id, 'provider' => 'tiktok', 'purpose' => 'advertising', 'is_active' => true,
            'settings' => $scope === null ? null : [SharedAccounts::KEY => $scope],
        ]);
    }

    private function syncRun(Project $project, ExternalAccount $account, string $status, string $windowEnd, int $finishedAgo, ?string $error = null): void
    {
        $at = $this->now->copy()->subMinutes($finishedAgo);
        DB::table('metric_sync_runs')->insert([
            'id' => (string) Str::uuid(), 'tenant_id' => $this->tenant->id, 'project_id' => $project->id,
            'external_account_id' => $account->id, 'provider' => 'tiktok', 'status' => $status,
            'window_start' => '2026-11-03', 'window_end' => $windowEnd, 'error' => $error,
            'started_at' => $at, 'finished_at' => $at, 'created_at' => $at, 'updated_at' => $at,
        ]);
    }
}
