<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domains\Access\Models\Permission;
use App\Domains\Access\Models\Role;
use App\Domains\Agents\Mcp\ReportMcpTools;
use App\Domains\Campaigns\Models\UnifiedCampaign;
use App\Domains\ClientWorkspaces\Models\ClientWorkspace;
use App\Domains\Metrics\Models\DailyMetric;
use App\Domains\Projects\Models\Project;
use App\Domains\Reports\Models\Report;
use App\Domains\Reports\Models\ReportShare;
use App\Domains\Reports\Services\ExportReadinessGate;
use App\Domains\Reports\Services\ShareService;
use App\Domains\Tenancy\Enums\Portal;
use App\Domains\Tenancy\Models\Tenant;
use App\Models\User;
use Database\Seeders\PermissionSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Str;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

/**
 * MCP-REPORTS-001 — a project's reports and client links managed from the conversation, through the report pages' own routes.
 *
 * A link is made through the live builder and answers with its address, never its raw token; a link is paused and resumed, never
 * revoked; every change is previewed and sent once with the preview's token, and only a token made to decide holds the change.
 */
final class McpReportsTest extends TestCase
{
    use RefreshDatabase;

    private Tenant $tenant;

    private User $owner;

    private Project $project;

    private string $account;

    protected function setUp(): void
    {
        parent::setUp();
        Mail::fake();
        $this->seed(PermissionSeeder::class);
        $this->tenant = Tenant::create(['name' => 'A', 'slug' => 'a-'.uniqid(), 'status' => 'active', 'account_type' => 'agency']);
        $this->holdingTenant((string) $this->tenant->id);
        $role = Role::create(['tenant_id' => $this->tenant->id, 'name' => 'Tenant Owner', 'slug' => 'tenant-owner', 'is_system' => true]);
        $role->givePermissionTo(...Permission::pluck('key')->all());
        $this->owner = User::create(['name' => 'o', 'email' => 'o@reports.test', 'password' => 'secret123', 'email_verified_at' => now()]);
        $this->grantMembership($this->owner, $this->tenant, Portal::Agency, 'member');
        $this->owner->roles()->syncWithoutDetaching([$role->id]);
        $client = ClientWorkspace::create(['tenant_id' => $this->tenant->id, 'name' => 'Rose', 'slug' => 'rose', 'mode' => 'managed', 'status' => 'active', 'client_status' => 'active']);
        $this->project = Project::create(['tenant_id' => $this->tenant->id, 'client_workspace_id' => $client->id, 'name' => 'Rose', 'status' => 'active']);

        // An ad account this project shows: one campaign with spend under it, as the link builder asks.
        $this->account = (string) Str::uuid();
        $campaign = UnifiedCampaign::create(['project_id' => $this->project->id, 'name' => 'Rose Sale', 'status' => 'active', 'objective' => 'sales']);
        DailyMetric::create([
            'id' => (string) Str::uuid(), 'project_id' => $this->project->id, 'external_account_id' => $this->account,
            'external_campaign_id' => (string) Str::uuid(), 'unified_campaign_id' => $campaign->id, 'provider' => 'meta',
            'metric_key' => 'spend', 'metric_date' => '2026-11-10', 'value' => 120,
        ]);
    }

    /** @param array<string, mixed> $body */
    private function token(array $body): string
    {
        // The token page and the MCP door share the person's per-minute allowance; a fresh minute for each token made here.
        $this->travel(61)->seconds();

        return (string) $this->actingAs($this->owner, 'sanctum')->postJson('/api/v1/me/mcp-tokens', ['name' => 'Claude'] + $body)->assertCreated()->json('data.token');
    }

    /** @param array<string, mixed> $arguments */
    private function mcp(string $token, string $tool, array $arguments): TestResponse
    {
        $this->app['auth']->forgetGuards();

        return $this->withHeader('Authorization', 'Bearer '.$token)
            ->postJson('/api/v1/mcp', ['jsonrpc' => '2.0', 'id' => 1, 'method' => 'tools/call', 'params' => ['name' => $tool, 'arguments' => ['project_id' => (string) $this->project->id] + $arguments]]);
    }

    /** @return array<string, mixed> */
    private function answer(TestResponse $res): array
    {
        return (array) json_decode((string) $res->assertOk()->json('result.content.0.text'), true);
    }

    /**
     * @param  array<string, mixed>  $args
     * @return array<string, mixed>
     */
    private function approve(string $token, array $args): array
    {
        $preview = $this->answer($this->mcp($token, 'change_report', $args));
        $this->assertTrue($preview['preview'] ?? false, json_encode($preview) ?: '');

        return $this->answer($this->mcp($token, 'change_report', $args + ['confirm_token' => $preview['confirm_token']]));
    }

    /** @return list<string> */
    private function tools(string $token): array
    {
        $this->app['auth']->forgetGuards();

        return collect($this->withHeader('Authorization', 'Bearer '.$token)
            ->postJson('/api/v1/mcp', ['jsonrpc' => '2.0', 'id' => 1, 'method' => 'tools/list'])->assertOk()->json('result.tools'))->pluck('name')->all();
    }

    /** @return array<string, mixed> */
    private function mcpToolSchema(string $token, string $tool): array
    {
        $this->app['auth']->forgetGuards();
        $tools = $this->withHeader('Authorization', 'Bearer '.$token)
            ->postJson('/api/v1/mcp', ['jsonrpc' => '2.0', 'id' => 1, 'method' => 'tools/list'])->assertOk()->json('result.tools');

        return (array) collect($tools)->firstWhere('name', $tool)['inputSchema'];
    }

    /** @return array{0: Report, 1: ReportShare} */
    private function reportWithLink(): array
    {
        $data = ['kpis' => ['spend' => 100.0], 'platforms' => [['provider' => 'meta', 'spend' => 100.0]]];
        $data['checksum'] = ExportReadinessGate::checksum($data);
        $report = Report::create([
            'tenant_id' => $this->tenant->id, 'project_id' => $this->project->id, 'name' => 'November', 'type' => 'monthly', 'form' => 'detailed',
            'audience' => 'client', 'status' => 'completed', 'period_start' => '2026-11-01', 'period_end' => '2026-11-30', 'currency' => 'SAR', 'data' => $data,
        ]);
        [$share] = app(ShareService::class)->create($report, [], null);

        return [$report, $share];
    }

    public function test_a_live_link_is_previewed_then_made_once_and_answers_with_its_address(): void
    {
        $token = $this->token(['read_only' => false, 'decide' => true]);
        $this->assertContains('spend', $this->answer($this->mcp($token, 'get_report_options', []))['metrics']);

        $make = ['action' => 'create_live_link', 'name' => 'Rose November', 'account_ids' => [$this->account], 'from' => '2026-11-01', 'to' => '2026-11-30', 'password' => 'never-from-chat'];
        $preview = $this->answer($this->mcp($token, 'change_report', $make));
        $this->assertArrayNotHasKey('password', $preview['will_send']['values'], 'a link password is not set from the conversation');
        $this->assertSame(0, ReportShare::query()->count(), 'a preview makes nothing');

        $done = $this->answer($this->mcp($token, 'change_report', $make + ['confirm_token' => $preview['confirm_token']]));
        $this->assertTrue($done['done'], json_encode($done) ?: '');
        $this->assertStringContainsString('/r/', (string) $done['result']['url']);
        $this->assertArrayNotHasKey('token', $done['result'], 'the raw token never comes back');
        $this->assertSame(1, ReportShare::query()->count());
        $this->assertNull(ReportShare::query()->firstOrFail()->password_hash);

        $again = $this->answer($this->mcp($token, 'change_report', $make + ['confirm_token' => $preview['confirm_token']]));
        $this->assertTrue($again['already_done']);
        $this->assertSame(1, ReportShare::query()->count());

        $reports = $this->answer($this->mcp($token, 'list_reports', []))['reports'];
        $this->assertContains('Rose November', array_column($reports, 'name'));
        $links = $this->answer($this->mcp($token, 'list_report_links', ['report_id' => (string) $done['result']['report_id']]))['links'];
        $this->assertCount(1, $links);
        $this->assertTrue($links[0]['active']);
        $this->assertArrayHasKey('url', $this->answer($this->mcp($token, 'get_report_link', ['report_id' => (string) $done['result']['report_id'], 'link_id' => (string) $links[0]['id']])));
    }

    public function test_a_link_is_paused_resumed_narrowed_and_renewed_through_its_own_routes(): void
    {
        $token = $this->token(['read_only' => false, 'decide' => true]);
        [$report, $share] = $this->reportWithLink();
        $ids = ['report_id' => (string) $report->id, 'link_id' => (string) $share->id];

        $paused = $this->approve($token, ['action' => 'pause_link'] + $ids);
        $this->assertTrue($paused['done'] ?? false, json_encode($paused) ?: '');
        $this->assertNotNull($share->refresh()->paused_at);
        $this->assertTrue($this->approve($token, ['action' => 'resume_link'] + $ids)['done']);
        $this->assertNull($share->refresh()->paused_at);
        $this->assertNull($share->revoked_at, 'a link is never revoked from here');

        $this->assertTrue($this->approve($token, ['action' => 'update_link', 'hide_spend' => true] + $ids)['done']);
        $this->assertTrue((bool) $share->refresh()->hide_spend);

        $renewed = $this->approve($token, ['action' => 'renew_link', 'expires_at' => now()->addMonth()->toIso8601String()] + $ids);
        $this->assertTrue($renewed['done'] ?? false, json_encode($renewed) ?: '');
        $this->assertNotNull($share->refresh()->expires_at);

        $this->assertTrue($this->approve($token, ['action' => 'update_report', 'name' => 'November final'] + $ids)['done']);
        $this->assertSame('November final', $report->refresh()->name);
    }

    public function test_a_link_can_be_asked_to_follow_its_ad_accounts_and_the_choice_reaches_the_route(): void
    {
        $token = $this->token(['read_only' => false, 'decide' => true]);
        [$report, $share] = $this->reportWithLink();
        $args = ['action' => 'update_link', 'follow_accounts' => true, 'report_id' => (string) $report->id, 'link_id' => (string) $share->id];

        // MCP-LINK-FOLLOW-ACCOUNTS-001 — the field was accepted by the link's own route but never offered to the conversation.
        $preview = $this->answer($this->mcp($token, 'change_report', $args));
        $this->assertTrue($preview['preview'] ?? false, json_encode($preview) ?: '');
        $this->assertTrue($preview['will_send']['values']['follow_accounts'] ?? false, 'the choice is sent, not cut by the allowed list');
        $this->assertContains('follow_accounts', array_keys($this->mcpToolSchema($token, 'change_report')['properties']));
    }

    /** REPORT-LINK-ADD-ACCOUNTS-001 — an ad account can be added to a link that does not reach it, from the conversation. */
    public function test_ad_accounts_can_be_added_to_a_link_and_the_choice_reaches_the_route(): void
    {
        $token = $this->token(['read_only' => false, 'decide' => true]);
        [$report, $share] = $this->reportWithLink();
        $account = '11111111-1111-4111-8111-111111111111';
        $args = ['action' => 'update_link', 'add_account_ids' => [$account], 'report_id' => (string) $report->id, 'link_id' => (string) $share->id];

        $preview = $this->answer($this->mcp($token, 'change_report', $args));
        $this->assertTrue($preview['preview'] ?? false, json_encode($preview) ?: '');
        $this->assertSame([$account], $preview['will_send']['values']['add_account_ids'] ?? null, 'the accounts are sent, not cut by the allowed list');
        $this->assertContains('add_account_ids', array_keys($this->mcpToolSchema($token, 'change_report')['properties']));
    }

    public function test_a_switch_sent_as_the_word_true_reaches_the_route_as_a_boolean(): void
    {
        $token = $this->token(['read_only' => false, 'decide' => true]);
        [$report, $share] = $this->reportWithLink();
        $args = ['action' => 'update_link', 'follow_accounts' => 'true', 'report_id' => (string) $report->id, 'link_id' => (string) $share->id];

        $preview = $this->answer($this->mcp($token, 'change_report', $args));
        $this->assertTrue($preview['will_send']['values']['follow_accounts'] === true, json_encode($preview) ?: '');
    }

    public function test_a_preview_of_a_link_is_refused_once_the_link_moved(): void
    {
        $token = $this->token(['read_only' => false, 'decide' => true]);
        [$report, $share] = $this->reportWithLink();
        $pause = ['action' => 'pause_link', 'report_id' => (string) $report->id, 'link_id' => (string) $share->id];

        $preview = $this->answer($this->mcp($token, 'change_report', $pause));
        $this->assertNull($preview['record_now']['paused_at']);
        $share->forceFill(['hide_revenue' => true])->save();

        $this->assertTrue($this->mcp($token, 'change_report', $pause + ['confirm_token' => $preview['confirm_token']])->json('result.isError'));
        $this->assertNull($share->refresh()->paused_at);
    }

    public function test_only_a_token_made_to_decide_holds_the_change_and_nothing_outside_the_list_is_sent(): void
    {
        $proposing = $this->token(['read_only' => false]);
        $tools = $this->tools($proposing);
        foreach (['list_reports', 'list_report_links', 'get_report_link', 'get_report_options'] as $read) {
            $this->assertContains($read, $tools);
        }
        $this->assertNotContains('change_report', $tools);

        $deciding = $this->token(['read_only' => false, 'decide' => true]);
        [$report, $share] = $this->reportWithLink();
        $this->assertTrue($this->mcp($deciding, 'change_report', ['action' => 'revoke_link', 'report_id' => (string) $report->id, 'link_id' => (string) $share->id])->json('result.isError'));
        $this->assertTrue($this->mcp($deciding, 'change_report', ['action' => 'pause_link', 'report_id' => '../../billing', 'link_id' => (string) $share->id])->json('result.isError'));
        $this->assertNull($share->refresh()->revoked_at);
        $this->assertNull($share->paused_at);
    }

    public function test_a_report_is_read_from_its_link_and_a_snapshot_link_is_never_dressed_as_live(): void
    {
        $token = $this->token(['read_only' => true]);
        [$report, $share] = $this->reportWithLink();
        [, $raw] = app(ShareService::class)->create($report, [], null);

        $read = $this->answer($this->mcp($token, 'read_report_link', ['url' => 'https://campaignshub.io/r/'.$raw]));
        $this->assertSame((string) $report->id, $read['report']['id']);
        $this->assertSame('snapshot', $read['link']['mode']);
        $this->assertArrayNotHasKey('totals', $read, 'a saved document is not presented as live figures');
        $this->assertStringNotContainsString($raw, json_encode($read) ?: '', 'the raw token never comes back');

        $garbage = $this->answer($this->mcp($token, 'read_report_link', ['url' => 'not a link']));
        $this->assertArrayHasKey('error', $garbage);
    }

    public function test_a_link_of_another_workspace_or_a_revoked_one_answers_the_same_refusal(): void
    {
        $token = $this->token(['read_only' => true]);
        [$report] = $this->reportWithLink();
        [$revoked, $raw] = app(ShareService::class)->create($report, [], null);
        $revoked->forceFill(['revoked_at' => now()])->save();
        $this->assertArrayHasKey('error', $this->answer($this->mcp($token, 'read_report_link', ['url' => $raw])));

        $other = Tenant::create(['name' => 'B', 'slug' => 'b-'.uniqid(), 'status' => 'active', 'account_type' => 'agency']);
        $foreign = Report::create([
            'tenant_id' => $other->id, 'project_id' => $this->project->id, 'name' => 'Other', 'type' => 'monthly', 'form' => 'detailed',
            'audience' => 'client', 'status' => 'completed', 'period_start' => '2026-11-01', 'period_end' => '2026-11-30', 'currency' => 'SAR', 'data' => ['kpis' => []],
        ]);
        [, $foreignRaw] = app(ShareService::class)->create($foreign, [], null);
        $answer = $this->answer($this->mcp($token, 'read_report_link', ['url' => $foreignRaw]));
        $this->assertArrayHasKey('error', $answer);
        $this->assertArrayNotHasKey('report', $answer, 'nothing of another workspace\'s report is described');
    }

    public function test_empty_parts_lists_what_has_no_rows_and_never_a_measured_zero(): void
    {
        $parts = ReportMcpTools::emptyParts([
            'timeseries' => [], 'platforms' => [['provider' => 'google']], 'campaign_rows' => [], 'totals' => ['spend' => 0], 'funnel' => null,
        ]);
        $this->assertEqualsCanonicalizing(['timeseries', 'campaign_rows', 'funnel'], $parts);
    }

    public function test_the_reading_tool_is_offered_to_a_read_only_token_and_the_composition_is_a_write(): void
    {
        $readOnly = $this->token(['read_only' => true]);
        $this->assertContains('read_report_link', $this->tools($readOnly));
        $this->assertNotContains('change_report', $this->tools($readOnly));

        $token = $this->token(['read_only' => false, 'decide' => true]);
        [$report, $share] = $this->reportWithLink();
        $preview = $this->answer($this->mcp($token, 'change_report', ['action' => 'auto_compose', 'report_id' => (string) $report->id, 'share_id' => (string) $share->id]));
        $this->assertTrue($preview['preview'] ?? false, json_encode($preview) ?: '');
        $this->assertNull($share->refresh()->settings['auto_compose'] ?? null, 'a preview changes nothing');
    }
}
