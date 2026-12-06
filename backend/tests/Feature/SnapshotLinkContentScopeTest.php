<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domains\Access\Models\Permission;
use App\Domains\Access\Models\Role;
use App\Domains\ClientWorkspaces\Models\ClientWorkspace;
use App\Domains\Projects\Context\ProjectContext;
use App\Domains\Projects\Models\Project;
use App\Domains\Reports\Jobs\GenerateReportJob;
use App\Domains\Reports\Models\Report;
use App\Domains\Reports\Services\ReportGenerator;
use App\Domains\Reports\Services\ShareService;
use App\Domains\Tenancy\Context\TenantContext;
use App\Domains\Tenancy\Models\Tenant;
use App\Models\User;
use Database\Seeders\PermissionSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\Str;
use Tests\Concerns\BindsSeededAccounts;
use Tests\TestCase;

/**
 * REPORT-SHARE-CONTENT-SCOPE-001 — a snapshot link made with no ceiling answers its content views from its report.
 *
 * Owner 2026-12-06, the Razzah Avenue link: «تحليل الإعلان» printed «لا يوجد إعلان ضمن هذا التحديد» and «كل المحتوى» read
 * «0 محتوى في هذه الفترة» on a report whose own roster listed 227 ads that spent in its period. The link had been made without
 * choosing creatives, so it carried no scope, and the content endpoints read «no project» as «match nothing» and opened on the
 * last thirty days counted from today instead of the report's period.
 */
final class SnapshotLinkContentScopeTest extends TestCase
{
    use BindsSeededAccounts;
    use RefreshDatabase;

    protected bool $selectsSeededAccounts = false;

    private const FROM = '2026-11-22';

    private const TO = '2026-11-28';

    private Tenant $tenant;

    private Project $project;

    private Project $other;

    private User $owner;

    protected function setUp(): void
    {
        parent::setUp();
        Carbon::setTestNow(Carbon::parse('2026-12-06 07:00:00', 'UTC'));
        $this->seed(PermissionSeeder::class);

        $this->tenant = Tenant::create(['name' => 'Agency', 'slug' => 'scs-'.uniqid(), 'status' => 'active']);
        $this->holdingTenant((string) $this->tenant->getKey());
        $ws = ClientWorkspace::create(['tenant_id' => $this->tenant->getKey(), 'name' => 'C', 'slug' => 'c-'.uniqid(), 'mode' => 'managed', 'status' => 'active']);
        $this->project = Project::create(['tenant_id' => $this->tenant->getKey(), 'client_workspace_id' => $ws->getKey(), 'name' => 'Razzah', 'status' => 'active']);
        $this->other = Project::create(['tenant_id' => $this->tenant->getKey(), 'client_workspace_id' => $ws->getKey(), 'name' => 'Other', 'status' => 'active']);

        $snap = $this->bindSeededAccount((string) $this->project->getKey(), null, 'snapchat');
        $foreign = $this->bindSeededAccount((string) $this->other->getKey(), null, 'snapchat');
        $this->seedCreative($this->project, $snap, 'QOWNCREATIVE', (string) $ws->getKey());
        $this->seedCreative($this->other, $foreign, 'QFOREIGNCREATIVE', (string) $ws->getKey());

        app(ProjectContext::class)->setProjectId((string) $this->project->getKey());
        $role = Role::create(['tenant_id' => $this->tenant->getKey(), 'name' => 'owner', 'slug' => 'owner-'.uniqid()]);
        $role->givePermissionTo(...array_unique(array_merge(Permission::pluck('key')->all(), ['projects.view', 'projects.view.all'])));
        $this->owner = User::create(['name' => 'owner', 'email' => 'owner-'.uniqid().'@t.test', 'password' => 'secret123']);
        $this->grantMembership($this->owner, $this->tenant);
        $this->owner->assignRole($role);
    }

    protected function tearDown(): void
    {
        Carbon::setTestNow();
        parent::tearDown();
    }

    private function seedCreative(Project $project, string $account, string $name, string $workspace): void
    {
        $base = ['tenant_id' => $this->tenant->getKey(), 'project_id' => $project->getKey(), 'created_at' => now(), 'updated_at' => now()];
        $campaign = (string) Str::uuid();
        $external = (string) Str::uuid();
        $creative = (string) Str::uuid();

        DB::table('unified_campaigns')->insert($base + [
            'id' => $campaign, 'client_workspace_id' => $workspace, 'name' => "{$name} campaign", 'objective' => 'sales',
            'objective_source' => 'declared', 'status' => 'active', 'platforms' => json_encode(['snapchat']),
        ]);
        DB::table('external_campaigns')->insert($base + [
            'id' => $external, 'external_account_id' => $account, 'unified_campaign_id' => $campaign, 'provider' => 'snapchat',
            'external_id' => "ext-{$name}", 'name' => "{$name} campaign", 'status' => 'active', 'objective' => 'sales',
        ]);
        foreach (['spend' => 120.5, 'impressions' => 9000, 'clicks' => 180, 'conversions' => 9, 'revenue' => 900.0] as $key => $value) {
            DB::table('daily_metrics')->insert($base + [
                'id' => (string) Str::uuid(), 'external_account_id' => $account, 'external_campaign_id' => $external,
                'unified_campaign_id' => $campaign, 'provider' => 'snapchat', 'metric_key' => $key, 'metric_date' => '2026-11-25',
                'value' => $value, 'project_currency' => 'USD', 'original_currency' => 'USD', 'original_amount' => $value,
            ]);
        }
        DB::table('external_creatives')->insert($base + [
            'id' => $creative, 'external_campaign_id' => $external, 'campaign_id' => $campaign, 'provider' => 'snapchat',
            'external_creative_id' => "cr-{$name}", 'name' => $name, 'format' => 'image',
            'asset_url' => "https://cdn.example/{$name}.jpg", 'last_active_at' => Carbon::parse('2026-11-25'),
        ]);
        DB::table('creative_daily_metrics')->insert($base + [
            'id' => (string) Str::uuid(), 'creative_id' => $creative, 'campaign_id' => $campaign, 'metric_date' => '2026-11-25',
            'spend' => 120.5, 'revenue' => 900.0, 'impressions' => 9000, 'clicks' => 180, 'conversions' => 9,
        ]);
    }

    private function report(): Report
    {
        app(TenantContext::class)->setTenantId((string) $this->tenant->getKey());
        app(ProjectContext::class)->setProjectId((string) $this->project->getKey());

        $report = Report::create([
            'tenant_id' => $this->tenant->getKey(), 'project_id' => $this->project->getKey(), 'name' => 'Week', 'type' => 'executive',
            'form' => 'detailed', 'audience' => 'client', 'mode' => 'snapshot', 'status' => 'completed', 'currency' => 'USD',
            'period_start' => self::FROM, 'period_end' => self::TO, 'scope' => [], 'data' => [],
            'config' => ['period_mode' => 'fixed'], 'created_by' => $this->owner->id,
        ]);
        (new GenerateReportJob((string) $report->getKey()))->handle(app(ReportGenerator::class));

        return Report::withoutGlobalScopes()->findOrFail($report->getKey());
    }

    public function test_a_link_made_without_a_ceiling_lists_its_reports_content_over_its_reports_period(): void
    {
        [$share, $raw] = app(ShareService::class)->create($this->report(), [
            'allow_download' => false,
            'settings' => ['creatives' => ['creatives' => true, 'spend' => true, 'revenue' => true]],
        ], null);

        $this->assertNull($share->scope, 'the fixture is the defect: a snapshot link stored with no scope');
        $this->assertSame('snapshot', $share->mode);

        RateLimiter::clear('share:127.0.0.1');
        $library = $this->getJson("/api/v1/reports/shared/{$raw}/creatives")->assertOk()->json('data');

        $this->assertSame(['QOWNCREATIVE'], array_column($library['creatives'], 'name'), 'the link listed no content, or another project’s');
        $this->assertSame(1, $library['total']);
        $this->assertSame(['from' => self::FROM, 'to' => self::TO], $library['period'], 'the content view did not open on the report’s period');

        $summary = $this->getJson("/api/v1/reports/shared/{$raw}/creatives/summary")->assertOk()->json('data');
        $this->assertSame(1, $summary['totals']['creatives']);
        $this->assertSame(self::FROM, $summary['period']['from']);
        $this->assertSame(self::TO, $summary['period']['to']);
    }

    public function test_a_reader_cannot_widen_a_scopeless_link_past_its_report(): void
    {
        [, $raw] = app(ShareService::class)->create($this->report(), [
            'allow_download' => false,
            'settings' => ['creatives' => ['creatives' => true, 'spend' => true]],
        ], null);

        RateLimiter::clear('share:127.0.0.1');
        $library = $this->getJson("/api/v1/reports/shared/{$raw}/creatives?from=2025-01-01&to=2026-12-31&search=QFOREIGN")->assertOk()->json('data');

        $this->assertSame([], $library['creatives'], 'a search reached a creative of another project');
        $this->assertSame(['from' => self::FROM, 'to' => self::TO], $library['period'], 'the reader widened the window past the report');
    }

    /**
     * REPORT-SHARE-CONTENT-SWITCH-001 — the Owner unticked content in the report's settings and the snapshot link kept drawing
     * «تحليل الإعلان»: the page mounts it on the link's own panel, which no report switch reached.
     *
     * @return list<array{0: string, 1: array<string, mixed>, 2: array<string, mixed>}>
     */
    public static function contentSwitchedOff(): array
    {
        return [
            'the report unticks «أداء المحتوى»' => ['report', ['sections' => ['content_performance' => false]], []],
            'the report unticks the content view' => ['report', ['views' => ['summary', 'dashboard', 'platforms', 'tables']], []],
            'the link unticks «أداء المحتوى»' => ['link', [], ['section_overrides' => ['content_performance']]],
            'the link unticks the content view' => ['link', [], ['views' => ['summary', 'dashboard', 'platforms', 'tables']]],
        ];
    }

    /**
     * @param  array<string, mixed>  $reportSettings
     * @param  array<string, mixed>  $linkSettings
     *
     * @dataProvider contentSwitchedOff
     */
    public function test_content_switched_off_in_the_settings_takes_the_ad_analysis_off_the_snapshot_link(string $where, array $reportSettings, array $linkSettings): void
    {
        $report = $this->report();
        if ($reportSettings !== []) {
            $report->forceFill(['section_settings' => $reportSettings])->saveQuietly();
        }

        [, $raw] = app(ShareService::class)->create($report, [
            'allow_download' => false,
            'settings' => ['creatives' => ['creatives' => true, 'spend' => true]] + $linkSettings,
        ], null);

        RateLimiter::clear('share:127.0.0.1');
        $page = $this->getJson("/api/v1/reports/shared/{$raw}")->assertOk()->json('data');
        $this->assertFalse($page['creatives']['creatives'], "{$where}: the page still mounts «تحليل الإعلان»");

        $this->getJson("/api/v1/reports/shared/{$raw}/creatives/summary")->assertNotFound();
        $this->getJson("/api/v1/reports/shared/{$raw}/creatives")->assertNotFound();
    }

    public function test_content_left_on_keeps_the_ad_analysis_on_the_snapshot_link(): void
    {
        [, $raw] = app(ShareService::class)->create($this->report(), [
            'allow_download' => false,
            'settings' => ['creatives' => ['creatives' => true, 'spend' => true]],
        ], null);

        RateLimiter::clear('share:127.0.0.1');
        $this->assertTrue($this->getJson("/api/v1/reports/shared/{$raw}")->assertOk()->json('data.creatives.creatives'));
        $this->getJson("/api/v1/reports/shared/{$raw}/creatives/summary")->assertOk();
    }
}
