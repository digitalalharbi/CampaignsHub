<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domains\Access\Models\Permission;
use App\Domains\Access\Models\Role;
use App\Domains\ClientWorkspaces\Models\ClientWorkspace;
use App\Domains\Projects\Models\Project;
use App\Domains\Reports\Models\Report;
use App\Domains\Reports\Models\ReportShare;
use App\Domains\Reports\Services\ShareService;
use App\Domains\Tenancy\Context\TenantContext;
use App\Domains\Tenancy\Models\Tenant;
use App\Models\User;
use App\Support\Geo\GeoLocator;
use Database\Seeders\PermissionSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Tests\Support\MmdbFixture;
use Tests\TestCase;

/**
 * REPORTS-BY-CLIENT-001 (Owner 2026-12-24) — a project's client links in one read, and the mark for the one the client holds.
 */
final class ReportLinksTest extends TestCase
{
    use RefreshDatabase;

    private Tenant $tenant;

    private User $owner;

    private Project $project;

    private Report $report;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(PermissionSeeder::class);
        $this->tenant = Tenant::create(['name' => 'A', 'slug' => 'a', 'status' => 'active']);
        app(TenantContext::class)->setTenantId($this->tenant->id);
        $role = Role::create(['tenant_id' => $this->tenant->id, 'name' => 'O', 'slug' => 'o']);
        $role->givePermissionTo(...Permission::pluck('key')->all());
        $this->owner = User::create(['name' => 'O', 'email' => 'o@a.test', 'password' => 'secret123']);
        $this->grantMembership($this->owner, $this->tenant);
        $this->owner->assignRole($role);
        $ws = ClientWorkspace::create(['name' => 'C', 'slug' => 'c', 'mode' => 'managed']);
        $this->project = Project::create(['client_workspace_id' => $ws->id, 'name' => 'A', 'status' => 'active']);
        $this->report = Report::create(['project_id' => $this->project->id, 'name' => 'R', 'type' => 'executive', 'status' => 'completed', 'currency' => 'SAR', 'data' => ['kpis' => []]]);
        app(TenantContext::class)->forget();
    }

    private function share(array $attrs = []): ReportShare
    {
        app(TenantContext::class)->setTenantId($this->tenant->id);
        [$share] = app(ShareService::class)->create($this->report, [], null);
        if ($attrs !== []) {
            $share->forceFill($attrs)->saveQuietly();
        }
        app(TenantContext::class)->forget();

        return $share;
    }

    public function test_it_lists_each_reports_links_with_their_state_and_leaves_revoked_ones_out(): void
    {
        $open = $this->share(['view_count' => 7, 'last_viewed_at' => Carbon::parse('2026-12-20 10:00:00')]);
        $paused = $this->share(['paused_at' => Carbon::now()]);
        $this->share(['revoked_at' => Carbon::now()]);
        $expired = $this->share(['expires_at' => Carbon::now()->subDay()]);

        $links = $this->actingAs($this->owner, 'sanctum')
            ->getJson("/api/v1/projects/{$this->project->id}/report-links")
            ->assertOk()->json("data.links.{$this->report->id}");

        $this->assertCount(3, $links, 'a revoked link is not offered');
        $byId = collect($links)->keyBy('id');
        $this->assertSame('active', $byId[$open->id]['state']);
        $this->assertSame(7, $byId[$open->id]['view_count']);
        $this->assertSame('paused', $byId[$paused->id]['state']);
        $this->assertSame('expired', $byId[$expired->id]['state']);
        $this->assertNull($byId[$open->id]['shared_with_client_at']);
        $this->assertArrayNotHasKey('token', $byId[$open->id]);
        $this->assertArrayNotHasKey('url', $byId[$open->id]);
    }

    public function test_a_link_is_marked_as_sent_and_the_mark_can_be_taken_back(): void
    {
        $share = $this->share();
        $url = "/api/v1/projects/{$this->project->id}/reports/{$this->report->id}/shares/{$share->id}/shared-with-client";

        $this->actingAs($this->owner, 'sanctum')->postJson($url, ['shared' => true])->assertOk()->assertJsonPath('data.id', $share->id);
        $listed = $this->getJson("/api/v1/projects/{$this->project->id}/report-links")->json("data.links.{$this->report->id}.0.shared_with_client_at");
        $this->assertNotNull($listed);

        $this->postJson($url, ['shared' => false])->assertOk()->assertJsonPath('data.shared_with_client_at', null);
        $this->assertNull($this->getJson("/api/v1/projects/{$this->project->id}/report-links")->json("data.links.{$this->report->id}.0.shared_with_client_at"));
    }

    public function test_marking_changes_nothing_else_on_the_link(): void
    {
        // Owner 2026-12-24 20:40: the links are with the clients — the mark never writes the link row, nor the report.
        $share = $this->share(['view_count' => 3]);
        $row = fn (): array => (array) DB::table('report_shares')->where('id', $share->id)->first();
        $report = fn (): array => (array) DB::table('reports')->where('id', $this->report->id)->first();
        [$linkBefore, $reportBefore] = [$row(), $report()];

        $url = "/api/v1/projects/{$this->project->id}/reports/{$this->report->id}/shares/{$share->id}/shared-with-client";
        $this->actingAs($this->owner, 'sanctum')->postJson($url, ['shared' => true])->assertOk();
        $this->assertSame($linkBefore, $row());
        $this->assertSame($reportBefore, $report());
        $this->assertSame(1, DB::table('report_share_client_marks')->where('share_id', $share->id)->count());

        $this->postJson($url, ['shared' => false])->assertOk();
        $this->assertSame($linkBefore, $row());
        $this->assertSame(0, DB::table('report_share_client_marks')->where('share_id', $share->id)->count());
    }

    public function test_a_revoked_link_cannot_be_marked_and_a_link_of_another_report_is_not_found(): void
    {
        $revoked = $this->share(['revoked_at' => Carbon::now()]);
        $base = "/api/v1/projects/{$this->project->id}/reports/{$this->report->id}/shares";
        $this->actingAs($this->owner, 'sanctum')->postJson("{$base}/{$revoked->id}/shared-with-client", ['shared' => true])->assertStatus(409);

        app(TenantContext::class)->setTenantId($this->tenant->id);
        $other = Report::create(['project_id' => $this->project->id, 'name' => 'S', 'type' => 'executive', 'status' => 'completed', 'currency' => 'SAR', 'data' => ['kpis' => []]]);
        [$foreign] = app(ShareService::class)->create($other, [], null);
        app(TenantContext::class)->forget();
        $this->postJson("{$base}/{$foreign->id}/shared-with-client", ['shared' => true])->assertNotFound();
    }

    public function test_another_tenant_reads_none_of_these_links(): void
    {
        $this->share();
        $other = Tenant::create(['name' => 'B', 'slug' => 'b', 'status' => 'active']);
        app(TenantContext::class)->setTenantId($other->id);
        $role = Role::create(['tenant_id' => $other->id, 'name' => 'O', 'slug' => 'o']);
        $role->givePermissionTo(...Permission::pluck('key')->all());
        $stranger = User::create(['name' => 'S', 'email' => 's@b.test', 'password' => 'secret123']);
        $this->grantMembership($stranger, $other);
        $stranger->assignRole($role);
        app(TenantContext::class)->forget();

        $res = $this->actingAs($stranger, 'sanctum')->getJson("/api/v1/projects/{$this->project->id}/report-links");
        $this->assertContains($res->status(), [403, 404], 'another tenant reaches this project');
    }

    /**
     * REPORT-LINK-INSIGHTS-001 — a link's opens are told in aggregates and anonymous labels: visitors by first appearance, device
     * classes, hours and days, and the events with a device class and browser family. No address and no browser string leave.
     */
    public function test_insights_count_visitors_and_devices_and_never_return_an_address_or_a_browser_string(): void
    {
        $link = $this->share();
        $iphone = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1';
        $mac = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/131.0 Safari/537.36';
        $rows = [
            ['view', '203.0.113.7', $iphone, null, '2026-12-20 07:10:00'],  // 10:10 Riyadh, a Sunday
            ['view', '203.0.113.7', $iphone, null, '2026-12-22 05:40:00'],  // the same phone, another day: a returning visitor
            ['view', '198.51.100.4', $mac, null, '2026-12-21 18:05:00'],
            ['download', '198.51.100.4', $mac, null, '2026-12-21 18:06:00'],
            ['denied', '198.51.100.9', $mac, 'bad password', '2026-12-21 19:00:00'],
            ['view', '66.249.66.1', 'WhatsApp/2.23.20 A', null, '2026-12-21 19:30:00'],
            // A live link logs each part it fetches after the page opened: a part is not another view.
            ['view', '198.51.100.4', $mac, 'live', '2026-12-21 18:05:02'],
            ['view', '198.51.100.4', $mac, 'creatives', '2026-12-21 18:05:03'],
        ];
        foreach ($rows as [$action, $ip, $ua, $detail, $at]) {
            DB::table('report_share_access_logs')->insert(['id' => (string) Str::uuid(), 'share_id' => $link->id, 'action' => $action, 'ip' => $ip, 'user_agent' => $ua, 'detail' => $detail, 'created_at' => $at]);
        }
        DB::table('reports')->where('id', $this->report->id)->update(['timezone' => 'Asia/Riyadh']);

        $res = $this->actingAs($this->owner, 'sanctum')
            ->getJson("/api/v1/projects/{$this->project->id}/reports/{$this->report->id}/shares/{$link->id}/insights")
            ->assertOk();
        $d = $res->json('data');

        $this->assertSame(2, $d['visitors'], 'the preview fetch is not a visitor');
        $this->assertSame(1, $d['returning']);
        $this->assertSame(3, $d['opens']);
        $this->assertSame(1, $d['downloads']);
        $this->assertSame(1, $d['denied']);
        $this->assertSame(1, $d['bot_opens']);
        $this->assertCount(30, $d['days']);
        $this->assertArrayHasKey('previous_opens', $d);
        $this->assertNotNull($d['first_at']);
        $this->assertNotNull($d['last_at']);
        $this->assertNotContains('live', array_column($d['events'], 'detail'));
        $this->assertCount(5, $d['events'], 'three opens, a download and a refusal; the parts a live page fetched are not listed');
        $this->assertSame(['phone' => 1, 'tablet' => 0, 'desktop' => 1, 'unknown' => 0], $d['devices']);
        $this->assertSame(1, $d['hours'][10], 'hours are the report\'s own clock');
        $this->assertSame(1, $d['weekdays'][0], 'Sunday first');
        $first = collect($d['events'])->firstWhere('at', Carbon::parse('2026-12-20 07:10:00')->toIso8601String());
        $this->assertSame(1, $first['visitor']);
        $this->assertSame('phone', $first['device']);
        $this->assertSame('safari', $first['browser']);
        $this->assertSame('password', collect($d['events'])->firstWhere('action', 'denied')['reason']);

        $body = (string) $res->getContent();
        foreach (['203.0.113.7', '198.51.100.4', '198.51.100.9', 'Mozilla', 'iPhone OS', 'bad password', 'WhatsApp'] as $leak) {
            $this->assertStringNotContainsString($leak, $body);
        }
    }

    public function test_insights_of_another_projects_link_answer_not_found(): void
    {
        $other = Report::withoutGlobalScopes()->create(['tenant_id' => $this->tenant->id, 'project_id' => Project::withoutGlobalScopes()->create(['tenant_id' => $this->tenant->id, 'client_workspace_id' => $this->project->client_workspace_id, 'name' => 'B', 'status' => 'active'])->id, 'name' => 'S', 'type' => 'executive', 'status' => 'completed', 'currency' => 'SAR', 'data' => ['kpis' => []]]);
        $link = $this->share();

        $this->actingAs($this->owner, 'sanctum')
            ->getJson("/api/v1/projects/{$this->project->id}/reports/{$other->id}/shares/{$link->id}/insights")
            ->assertNotFound();
    }

    /** REPORT-LINK-ACTIVITY-001 — the list says how many people-looking views a link had in the last five days, and on how many devices. */
    public function test_the_list_counts_recent_views_and_devices_and_leaves_previews_out(): void
    {
        $link = $this->share(['view_count' => 4]);
        $phone = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Mobile Safari/604.1';
        foreach ([
            ['203.0.113.7', $phone, Carbon::now()->subDays(1)],
            ['203.0.113.7', $phone, Carbon::now()->subDays(9)],
            ['198.51.100.4', 'Mozilla/5.0 (Macintosh) Chrome/131.0', Carbon::now()->subDays(2)],
            ['66.249.66.1', 'WhatsApp/2.23.20 A', Carbon::now()->subHours(3)],
        ] as [$ip, $ua, $at]) {
            DB::table('report_share_access_logs')->insert(['id' => (string) Str::uuid(), 'share_id' => $link->id, 'action' => 'view', 'ip' => $ip, 'user_agent' => $ua, 'detail' => null, 'created_at' => $at]);
        }
        // The parts a live page fetches after it opened are not more views.
        DB::table('report_share_access_logs')->insert(['id' => (string) Str::uuid(), 'share_id' => $link->id, 'action' => 'view', 'ip' => '203.0.113.7', 'user_agent' => $phone, 'detail' => 'live', 'created_at' => Carbon::now()->subHours(1)]);

        $row = $this->actingAs($this->owner, 'sanctum')
            ->getJson("/api/v1/projects/{$this->project->id}/report-links")
            ->assertOk()->json("data.links.{$this->report->id}.0");

        $this->assertSame(2, $row['recent_views'], 'the nine-day-old view and the preview are not recent views');
        $this->assertSame(2, $row['visitors']);
    }

    /** REPORT-LINK-REGION-001 — each visitor's country and city, from the server's own geo file; the address never leaves. */
    public function test_insights_name_the_country_and_city_of_each_visitor_and_never_the_address(): void
    {
        $geo = tempnam(sys_get_temp_dir(), 'mmdb');
        MmdbFixture::write($geo, [
            '203.0.113.0/24' => ['country' => ['iso_code' => 'SA'], 'subdivisions' => [['names' => ['en' => 'Riyadh Region']]], 'city' => ['names' => ['en' => 'Riyadh']]],
            '198.51.100.0/24' => ['country' => ['iso_code' => 'AE'], 'city' => ['names' => ['en' => 'Dubai']]],
        ]);
        $this->app->instance(GeoLocator::class, new GeoLocator($geo));
        $link = $this->share();
        foreach ([['203.0.113.7', 'A', 5], ['203.0.113.8', 'B', 4], ['198.51.100.4', 'C', 3], ['192.0.2.1', 'D', 2]] as [$ip, $ua, $h]) {
            DB::table('report_share_access_logs')->insert(['id' => (string) Str::uuid(), 'share_id' => $link->id, 'action' => 'view', 'ip' => $ip, 'user_agent' => "Mozilla/5.0 (iPhone) {$ua}", 'detail' => null, 'created_at' => Carbon::now()->subHours($h)]);
        }

        $res = $this->actingAs($this->owner, 'sanctum')
            ->getJson("/api/v1/projects/{$this->project->id}/reports/{$this->report->id}/shares/{$link->id}/insights")
            ->assertOk();
        @unlink($geo);

        $this->assertTrue($res->json('data.places_available'));
        $this->assertSame(['country' => 'SA', 'city' => 'Riyadh', 'visitors' => 2], $res->json('data.places.0'));
        $this->assertContains(['country' => 'AE', 'city' => 'Dubai', 'visitors' => 1], $res->json('data.places'));
        $this->assertContains(['country' => null, 'city' => null, 'visitors' => 1], $res->json('data.places'), 'an address the file does not hold is unknown');
        $this->assertSame(['country' => 'SA', 'city' => 'Riyadh'], collect($res->json('data.events'))->firstWhere('visitor', 1)['place']);
        foreach (['203.0.113', '198.51.100', '192.0.2.1'] as $leak) {
            $this->assertStringNotContainsString($leak, (string) $res->getContent());
        }
    }
}
