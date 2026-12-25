<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domains\Access\Models\Permission;
use App\Domains\Access\Models\Role;
use App\Domains\Agents\Contracts\ProposalExecutor;
use App\Domains\Agents\Models\ActionProposal;
use App\Domains\Audit\Models\AuditLog;
use App\Domains\Campaigns\Launch\LaunchPlan;
use App\Domains\Campaigns\Models\ExternalCampaign;
use App\Domains\Campaigns\Models\ExternalCreative;
use App\Domains\ClientWorkspaces\Models\ClientWorkspace;
use App\Domains\Integrations\Models\ExternalAccount;
use App\Domains\Integrations\Models\ProjectIntegrationBinding;
use App\Domains\Integrations\OAuth\OAuthTokens;
use App\Domains\Integrations\OAuth\PlatformCredentials;
use App\Domains\Integrations\OAuth\TokenVault;
use App\Domains\Projects\Models\Project;
use App\Domains\Tenancy\Enums\Portal;
use App\Domains\Tenancy\Models\Tenant;
use App\Models\User;
use Database\Seeders\PermissionSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Http;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

/**
 * MCP-LAUNCH-001 — Owner 2026-12-05: a whole campaign launched and switched on from the conversation, and a budget spread over
 * several campaigns approved once.
 *
 * Drafting and reading send nothing to any platform; publishing is a token made to decide, an explicit confirm and the spend token
 * of that exact plan; several changes are each their own request through the one gateway, decided together.
 */
final class McpLaunchTest extends TestCase
{
    use RefreshDatabase;

    private Tenant $tenant;

    private User $owner;

    private Project $project;

    private ExternalAccount $account;

    private object $executor;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(PermissionSeeder::class);
        $this->tenant = Tenant::create(['name' => 'A', 'slug' => 'a-'.uniqid(), 'status' => 'active', 'account_type' => 'agency']);
        $this->holdingTenant((string) $this->tenant->id);
        $role = Role::create(['tenant_id' => $this->tenant->id, 'name' => 'Tenant Owner', 'slug' => 'tenant-owner', 'is_system' => true]);
        $role->givePermissionTo(...Permission::pluck('key')->all());
        $this->owner = User::create(['name' => 'o', 'email' => 'o@launch.test', 'password' => 'secret123', 'email_verified_at' => now()]);
        $this->grantMembership($this->owner, $this->tenant, Portal::Agency, 'member');
        $this->owner->roles()->syncWithoutDetaching([$role->id]);
        $client = ClientWorkspace::create(['tenant_id' => $this->tenant->id, 'name' => 'Rose', 'slug' => 'rose', 'mode' => 'managed', 'status' => 'active', 'client_status' => 'active']);
        $this->project = Project::create(['tenant_id' => $this->tenant->id, 'client_workspace_id' => $client->id, 'name' => 'Rose', 'status' => 'active']);

        foreach (PlatformCredentials::for('meta')->requires() as $key) {
            config()->set("ad_platforms.platforms.meta.{$key}", "test-{$key}");
        }
        $connection = app(TokenVault::class)->open(tenantId: $this->tenant->id, provider: 'meta', tokens: new OAuthTokens('AT', 'RT', Carbon::now()->addDay()), connectionName: 'meta'.uniqid());
        $this->account = ExternalAccount::create(['tenant_id' => $this->tenant->id, 'provider_connection_id' => $connection->id, 'provider' => 'meta', 'account_type' => 'ad_account', 'external_id' => 'act_9', 'name' => 'act_9', 'status' => 'active', 'currency' => 'SAR']);
        ProjectIntegrationBinding::create(['tenant_id' => $this->tenant->id, 'project_id' => $this->project->id, 'external_account_id' => $this->account->id, 'provider' => 'meta', 'purpose' => 'ads', 'is_active' => true]);

        $this->executor = new class implements ProposalExecutor
        {
            public int $calls = 0;

            public function supports(ActionProposal $p): bool
            {
                return true;
            }

            public function execute(ActionProposal $p): array
            {
                $this->calls++;

                return ['request' => ['action' => $p->action], 'response' => ['ok' => true, 'mirror' => ['daily_budget' => $p->payload['daily_budget'] ?? null], 'request_id' => 'fb-req-'.$this->calls]];
            }
        };
        $this->app->instance('test-executor', $this->executor);
        config()->set('agents.executors', ['test-executor']);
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
            ->postJson('/api/v1/mcp', ['jsonrpc' => '2.0', 'id' => 1, 'method' => 'tools/call', 'params' => ['name' => $tool, 'arguments' => $arguments]]);
    }

    /** @return array<string, mixed> */
    private function answer(TestResponse $res): array
    {
        return (array) json_decode((string) $res->assertOk()->json('result.content.0.text'), true);
    }

    /** @return list<string> */
    private function tools(string $token): array
    {
        $this->app['auth']->forgetGuards();

        return collect($this->withHeader('Authorization', 'Bearer '.$token)
            ->postJson('/api/v1/mcp', ['jsonrpc' => '2.0', 'id' => 1, 'method' => 'tools/list'])->assertOk()->json('result.tools'))->pluck('name')->all();
    }

    /** @return array<string, mixed> */
    /** LAUNCH-STEPS-001 — the audience and the end asked for in the conversation reach the ad set Meta creates. */
    public function test_the_audience_and_end_asked_in_the_conversation_reach_the_ad_set(): void
    {
        Http::fake(['graph.facebook.com/*' => Http::sequence()->push(['id' => '5001'])->push(['id' => '6001'])->push(['id' => '7001'])->push(['success' => true])]);
        $token = $this->token(['read_only' => false, 'decide' => true]);
        $end = Carbon::now()->addDays(14)->startOfDay();

        $args = $this->plan();
        $args['ad_set'] += ['age_min' => 25, 'age_max' => 54, 'genders' => 'female', 'ends_at' => $end->toIso8601String()];
        $plan = $this->answer($this->mcp($token, 'draft_launch_plan', $args))['plan'];
        $this->assertSame([], $plan['problems']);

        $this->answer($this->mcp($token, 'publish_launch_plan', ['project_id' => (string) $this->project->id, 'plan_id' => $plan['plan_id'], 'confirm' => true, 'spend_ack' => $plan['spend']['ack_token']]));
        Http::assertSent(fn (Request $r) => str_ends_with($r->url(), '/adsets')
            && $r['targeting']['age_min'] === 25 && $r['targeting']['age_max'] === 54 && $r['targeting']['genders'] === [2]
            && Carbon::parse($r['end_time'])->equalTo($end));
    }

    /** LAUNCH-IDENTITY-001 — the conversation reads a TikTok account's profiles, each with its recent posts, to run one as a Spark ad. */
    public function test_the_conversation_reads_the_tiktok_profiles_and_their_posts(): void
    {
        foreach (PlatformCredentials::for('tiktok')->requires() as $key) {
            config()->set("ad_platforms.platforms.tiktok.{$key}", "test-{$key}");
        }
        $connection = app(TokenVault::class)->open(tenantId: $this->tenant->id, provider: 'tiktok', tokens: new OAuthTokens('AT', 'RT', Carbon::now()->addDay()), connectionName: 'tt'.uniqid());
        $tiktok = ExternalAccount::create(['tenant_id' => $this->tenant->id, 'provider_connection_id' => $connection->id, 'provider' => 'tiktok', 'account_type' => 'ad_account', 'external_id' => '7001', 'name' => 'Razzah TikTok', 'status' => 'active', 'currency' => 'SAR']);
        ProjectIntegrationBinding::create(['tenant_id' => $this->tenant->id, 'project_id' => $this->project->id, 'external_account_id' => $tiktok->id, 'provider' => 'tiktok', 'purpose' => 'ads', 'is_active' => true]);
        Http::fake(function (Request $r) {
            $path = (string) parse_url($r->url(), PHP_URL_PATH);
            $ok = static fn (array $data) => Http::response(['code' => 0, 'message' => 'OK', 'data' => $data]);

            return match (true) {
                str_ends_with($path, 'identity/get/') => ($r['identity_type'] ?? null) === 'TT_USER'
                    ? $ok(['identity_list' => [['identity_id' => 'id-me', 'identity_type' => 'TT_USER', 'display_name' => 'Mohammed Alharbi']]])
                    : $ok(['identity_list' => []]),
                str_ends_with($path, 'identity/video/get/') => $ok(['video_list' => [['item_id' => '7300001', 'text' => 'خواتم', 'video_info' => ['poster_url' => 'https://p16.tiktokcdn.com/post.jpeg']]]]),
                default => $ok([]),
            };
        });
        $token = $this->token(['read_only' => true]);
        $this->assertContains('get_launch_tiktok_identities', $this->tools($token));

        $out = $this->answer($this->mcp($token, 'get_launch_tiktok_identities', ['project_id' => (string) $this->project->id, 'external_account_id' => (string) $tiktok->id]));
        $this->assertSame('Mohammed Alharbi', $out['profiles'][0]['name']);
        $this->assertSame('7300001', $out['profiles'][0]['posts'][0]['item_id']);
        Http::assertNotSent(fn (Request $r) => $r->method() !== 'GET');
    }

    private function plan(): array
    {
        $creative = ExternalCreative::create([
            'tenant_id' => $this->tenant->id, 'project_id' => $this->project->id, 'provider' => 'meta', 'external_account_id' => $this->account->id,
            'external_creative_id' => '2384001', 'name' => 'Hero video', 'format' => 'video', 'status' => 'active',
        ]);

        return [
            'project_id' => (string) $this->project->id,
            'name' => '05Dec 2026 ــ Sales ــ KSA', 'objective' => 'OUTCOME_SALES',
            'accounts' => [['external_account_id' => (string) $this->account->id, 'daily_budget' => 200]],
            'ad_set' => ['name' => '05Dec 2026 ــ KSA 25-44', 'optimization_goal' => ['meta' => 'OFFSITE_CONVERSIONS'], 'countries' => ['SA'], 'daily_budget' => 120],
            'ad' => ['name' => '05Dec 2026 ــ Hero', 'creative_id' => ['meta' => (string) $creative->id]],
            'tracking' => ['url' => 'https://store.example/sale', 'utm_source' => 'meta', 'utm_campaign' => 'dec'],
        ];
    }

    public function test_reading_and_drafting_are_offered_by_role_and_publishing_only_to_a_token_made_to_decide(): void
    {
        $read = $this->token(['read_only' => true]);
        $this->assertContains('get_launch_options', $this->tools($read));
        $this->assertContains('list_launch_plans', $this->tools($read));
        $this->assertNotContains('draft_launch_plan', $this->tools($read));
        $this->assertNotContains('propose_changes', $this->tools($read));

        $propose = $this->token(['read_only' => false]);
        $this->assertContains('draft_launch_plan', $this->tools($propose));
        $this->assertContains('propose_changes', $this->tools($propose));
        $this->assertNotContains('publish_launch_plan', $this->tools($propose));
        $this->assertNotContains('decide_proposals', $this->tools($propose));

        $decide = $this->token(['read_only' => false, 'decide' => true]);
        $this->assertContains('publish_launch_plan', $this->tools($decide));
        $this->assertContains('decide_proposals', $this->tools($decide));
    }

    public function test_a_plan_drafted_in_the_conversation_is_published_and_switched_on_only_with_its_spend_token(): void
    {
        Http::fake(['graph.facebook.com/*' => Http::sequence()->push(['id' => '5001'])->push(['id' => '6001'])->push(['id' => '7001'])->push(['success' => true])]);
        $token = $this->token(['read_only' => false, 'decide' => true]);

        $options = $this->answer($this->mcp($token, 'get_launch_options', ['project_id' => (string) $this->project->id]));
        $this->assertSame([(string) $this->account->id], array_column($options['accounts'], 'id'));

        $draft = $this->answer($this->mcp($token, 'draft_launch_plan', $this->plan()));
        $plan = $draft['plan'];
        $this->assertSame('draft', $plan['status']);
        $this->assertTrue($plan['launch'], 'a campaign asked for in the conversation is switched on unless the person says otherwise');
        $this->assertSame([], $plan['problems']);
        $this->assertEquals(['SAR' => 200], $plan['spend']['daily_by_currency']);
        Http::assertNothingSent();

        // Publishing a plan that runs its campaigns needs the person's confirmation and the spend token of this exact plan.
        $this->assertTrue($this->mcp($token, 'publish_launch_plan', ['project_id' => (string) $this->project->id, 'plan_id' => $plan['plan_id'], 'confirm' => false])->json('result.isError'));
        $this->assertTrue($this->mcp($token, 'publish_launch_plan', ['project_id' => (string) $this->project->id, 'plan_id' => $plan['plan_id'], 'confirm' => true])->json('result.isError'));
        Http::assertNothingSent();

        $out = $this->answer($this->mcp($token, 'publish_launch_plan', ['project_id' => (string) $this->project->id, 'plan_id' => $plan['plan_id'], 'confirm' => true, 'spend_ack' => $plan['spend']['ack_token']]));
        $this->assertSame('published', $out['plan']['status']);
        $this->assertStringStartsWith('Published and switched on', $out['outcome']);
        $step = $out['plan']['steps'][0];
        $this->assertSame(['5001', '6001', '7001'], [$step['campaign']['external_id'], $step['ad_set']['external_id'], $step['ad']['external_id']]);
        $this->assertTrue($step['launched']);
        Http::assertSent(fn (Request $r) => str_ends_with($r->url(), '/5001') && $r['status'] === 'ACTIVE');
        $this->assertSame('active', ExternalCampaign::query()->where('external_id', '5001')->sole()->status);
        $this->assertSame(1, AuditLog::withoutGlobalScopes()->where('action', 'mcp.launch.published')->count());
        $this->assertSame(1, AuditLog::withoutGlobalScopes()->where('action', 'campaign.launch_published')->count());

        // A second publish sends nothing: the plan is a record now.
        $this->answer($this->mcp($token, 'publish_launch_plan', ['project_id' => (string) $this->project->id, 'plan_id' => $plan['plan_id'], 'confirm' => true, 'spend_ack' => $plan['spend']['ack_token']]));
        Http::assertSentCount(4);
        $this->assertSame(LaunchPlan::PUBLISHED, LaunchPlan::query()->sole()->status);
    }

    public function test_a_token_that_cannot_decide_drafts_but_never_publishes(): void
    {
        Http::fake();
        $token = $this->token(['read_only' => false]);
        $plan = $this->answer($this->mcp($token, 'draft_launch_plan', $this->plan()))['plan'];

        $res = $this->mcp($token, 'publish_launch_plan', ['project_id' => (string) $this->project->id, 'plan_id' => $plan['plan_id'], 'confirm' => true, 'spend_ack' => $plan['spend']['ack_token']]);
        $res->assertJsonPath('result.isError', true);
        Http::assertNothingSent();
        $this->assertSame(LaunchPlan::DRAFT, LaunchPlan::query()->sole()->status);
    }

    public function test_a_budget_spread_over_campaigns_is_proposed_together_and_approved_once(): void
    {
        foreach (['120001' => 100, '120002' => 80] as $id => $budget) {
            ExternalCampaign::create([
                'tenant_id' => $this->tenant->id, 'project_id' => $this->project->id, 'external_account_id' => $this->account->id, 'provider' => 'meta',
                'external_id' => $id, 'name' => 'C'.$id, 'status' => 'active', 'currency' => 'SAR', 'daily_budget' => $budget,
            ]);
        }
        $token = $this->token(['read_only' => false, 'decide' => true]);

        $proposed = $this->answer($this->mcp($token, 'propose_changes', ['project_id' => (string) $this->project->id, 'changes' => [
            ['provider' => 'meta', 'target_type' => 'campaign', 'target_external_id' => '120001', 'action' => 'set_daily_budget', 'daily_budget' => 90, 'reason' => 'Best ROAS keeps more'],
            ['provider' => 'meta', 'target_type' => 'campaign', 'target_external_id' => '120002', 'action' => 'set_daily_budget', 'daily_budget' => 70, 'reason' => 'Weakest gives back'],
        ]]));
        $this->assertCount(2, $proposed['pending_proposal_ids'], (string) json_encode($proposed));
        $this->assertSame(0, $this->executor->calls);

        $decided = $this->answer($this->mcp($token, 'decide_proposals', ['project_id' => (string) $this->project->id, 'proposal_ids' => $proposed['pending_proposal_ids'], 'decision' => 'approve', 'note' => 'موافق']));
        $this->assertSame(['executed', 'executed'], array_map(static fn (array $r) => $r['proposal']['status'], $decided['results']));
        $this->assertSame(2, $this->executor->calls);
    }
}
