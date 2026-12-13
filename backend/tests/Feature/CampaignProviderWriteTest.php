<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domains\Access\Models\Permission;
use App\Domains\Access\Models\Role;
use App\Domains\Audit\Models\AuditLog;
use App\Domains\Campaigns\Models\ExternalAd;
use App\Domains\Campaigns\Models\ExternalAdSet;
use App\Domains\Campaigns\Models\ExternalCampaign;
use App\Domains\Campaigns\Models\ExternalCreative;
use App\Domains\Campaigns\Models\UnifiedCampaign;
use App\Domains\ClientWorkspaces\Models\ClientWorkspace;
use App\Domains\Integrations\Models\ExternalAccount;
use App\Domains\Integrations\Models\ProjectIntegrationBinding;
use App\Domains\Integrations\OAuth\OAuthTokens;
use App\Domains\Integrations\OAuth\PlatformCredentials;
use App\Domains\Integrations\OAuth\TokenVault;
use App\Domains\Projects\Models\Project;
use App\Domains\Tenancy\Models\Tenant;
use App\Models\User;
use Database\Seeders\PermissionSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

/**
 * CAMPAIGN-MGMT-WRITE-001 — every provider write goes out in the provider's own shape, only through
 * every gate, and only what the provider confirmed reaches the mirror and the change history.
 *
 * Live round-trips need real platform apps and accounts (BLOCKED_EXTERNAL_CREDENTIALS); these pin the
 * contract each adapter speaks against the platform's documented request and response shapes.
 */
final class CampaignProviderWriteTest extends TestCase
{
    use RefreshDatabase;

    private Tenant $tenant;

    private User $owner;

    private Project $project;

    private UnifiedCampaign $campaign;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(PermissionSeeder::class);
        $this->tenant = Tenant::create(['name' => 'W', 'slug' => 'w', 'status' => 'active']);
        $this->holdingTenant((string) $this->tenant->id);
        $role = Role::create(['tenant_id' => $this->tenant->id, 'name' => 'O', 'slug' => 'o']);
        $role->givePermissionTo(...Permission::pluck('key')->all());
        $this->owner = User::create(['name' => 'Owner', 'email' => 'o@w.test', 'password' => 'secret123']);
        $this->grantMembership($this->owner, $this->tenant);
        $this->owner->assignRole($role);
        $ws = ClientWorkspace::create(['name' => 'C', 'slug' => 'c', 'mode' => 'managed']);
        $this->project = Project::create(['client_workspace_id' => $ws->id, 'name' => 'P', 'status' => 'active']);
        $this->campaign = UnifiedCampaign::create(['tenant_id' => $this->tenant->id, 'project_id' => $this->project->id, 'name' => 'Launch', 'objective' => 'sales', 'status' => 'active']);
    }

    // ── Meta ──────────────────────────────────────────────────────────────────────────────────

    public function test_meta_pause_sets_the_node_status_and_the_confirmed_change_reaches_mirror_and_history(): void
    {
        $this->configure('meta');
        [, $campaign] = $this->tree('meta', 'act_1');
        Http::fake(['graph.facebook.com/*' => Http::response(['success' => true])]);

        $this->write('campaign', $campaign->id, 'pause')->assertOk()->assertJsonPath('data.ok', true)->assertJsonPath('data.mirror.status', 'paused');

        Http::assertSent(fn (Request $r) => $r->method() === 'POST' && str_ends_with($r->url(), '/'.$campaign->external_id) && $r['status'] === 'PAUSED');
        $this->assertSame('paused', $campaign->fresh()->status);
        $log = AuditLog::query()->where('action', 'campaign.provider_write')->sole();
        $this->assertSame((string) $this->campaign->id, (string) $log->entity_id);
        $this->assertSame(['status' => 'active'], $log->before['values']);
        $this->assertSame('pause', $log->before['action']);
    }

    public function test_meta_budget_is_sent_in_the_currency_s_smallest_unit(): void
    {
        $this->configure('meta');
        [, , $adSet] = $this->tree('meta', 'act_1');
        Http::fake(['graph.facebook.com/*' => Http::response(['success' => true])]);

        $this->write('ad_set', $adSet->id, 'budget', ['daily_budget' => 150.5])->assertOk();

        Http::assertSent(fn (Request $r) => str_ends_with($r->url(), '/'.$adSet->external_id) && $r['daily_budget'] === 15050);
        $this->assertSame(150.5, (float) $adSet->fresh()->daily_budget);
    }

    public function test_meta_duplicate_asks_for_a_paused_deep_copy_and_returns_the_copy_s_id(): void
    {
        $this->configure('meta');
        [, $campaign] = $this->tree('meta', 'act_1');
        Http::fake(['graph.facebook.com/*' => Http::response(['copied_campaign_id' => '2390001'])]);

        $this->write('campaign', $campaign->id, 'duplicate')->assertOk()->assertJsonPath('data.new_external_id', '2390001');

        Http::assertSent(fn (Request $r) => str_ends_with($r->url(), '/'.$campaign->external_id.'/copies') && $r['deep_copy'] === true && $r['status_option'] === 'PAUSED');
    }

    public function test_a_provider_refusal_is_returned_verbatim_and_nothing_is_mirrored(): void
    {
        $this->configure('meta');
        [, $campaign] = $this->tree('meta', 'act_1');
        Http::fake(['graph.facebook.com/*' => Http::response(['error' => ['message' => '(#100) Budget is too low', 'code' => 100, 'fbtrace_id' => 'TR1']], 400)]);

        $this->write('campaign', $campaign->id, 'budget', ['daily_budget' => 1])
            ->assertStatus(422)
            ->assertJsonPath('data.ok', false)
            ->assertJsonPath('data.refusal', 'provider_refused');

        $this->assertStringContainsString('Budget is too low', (string) AuditLog::query()->where('action', 'campaign.provider_write_refused')->sole()->reason);
        $this->assertNull($campaign->fresh()->daily_budget);
    }

    public function test_meta_create_makes_a_paused_campaign_mirrors_it_linked_and_launches_only_when_asked(): void
    {
        $this->configure('meta');
        $account = $this->account('meta', 'act_77');
        Http::fake(['graph.facebook.com/*' => Http::sequence()->push(['id' => '120200'])->push(['success' => true])]);

        $this->actingAs($this->owner, 'sanctum')->postJson($this->url('provider-campaigns'), [
            'external_account_id' => $account->id, 'objective' => 'OUTCOME_SALES', 'daily_budget' => 200, 'launch' => true,
        ])->assertCreated()->assertJsonPath('data.external_id', '120200')->assertJsonPath('data.launched', true);

        Http::assertSent(fn (Request $r) => str_ends_with($r->url(), '/act_77/campaigns') && $r['status'] === 'PAUSED' && $r['objective'] === 'OUTCOME_SALES' && $r['daily_budget'] === 20000);
        Http::assertSent(fn (Request $r) => str_ends_with($r->url(), '/120200') && $r['status'] === 'ACTIVE');
        $mirror = ExternalCampaign::query()->where('external_id', '120200')->sole();
        $this->assertSame((string) $this->campaign->id, (string) $mirror->unified_campaign_id);
        $this->assertSame('active', $mirror->status);
    }

    // ── Google Ads ────────────────────────────────────────────────────────────────────────────

    public function test_google_pause_is_a_status_update_with_a_mask_through_the_manager(): void
    {
        $this->configure('google');
        [, $campaign] = $this->tree('google', '123-456-7890', manager: '999-000-1111');
        Http::fake(['googleads.googleapis.com/*' => Http::response(['results' => [['resourceName' => 'x']]])]);

        $this->write('campaign', $campaign->id, 'pause')->assertOk();

        Http::assertSent(fn (Request $r) => str_ends_with($r->url(), 'customers/1234567890/campaigns:mutate')
            && $r['operations'][0]['update']['status'] === 'PAUSED'
            && $r['operations'][0]['update']['resourceName'] === 'customers/1234567890/campaigns/'.$campaign->external_id
            && $r['operations'][0]['updateMask'] === 'status'
            && $r->header('login-customer-id') === ['9990001111']);
    }

    public function test_google_delete_needs_a_confirmation_and_is_a_remove_operation(): void
    {
        $this->configure('google');
        [, $campaign] = $this->tree('google', '1234567890');
        Http::fake(['googleads.googleapis.com/*' => Http::response(['results' => [['resourceName' => 'x']]])]);

        $this->write('campaign', $campaign->id, 'delete')->assertStatus(422);
        Http::assertNothingSent();

        $this->write('campaign', $campaign->id, 'delete', ['confirm' => true])->assertOk();
        Http::assertSent(fn (Request $r) => $r['operations'][0]['remove'] === 'customers/1234567890/campaigns/'.$campaign->external_id);
        $this->assertSame('deleted', $campaign->fresh()->status);
    }

    public function test_google_refuses_to_change_a_shared_budget_from_one_campaign(): void
    {
        $this->configure('google');
        [, $campaign] = $this->tree('google', '1234567890');
        Http::fake(['googleads.googleapis.com/*' => Http::response(['results' => [[
            'campaign' => ['campaignBudget' => 'customers/1234567890/campaignBudgets/55'],
            'campaignBudget' => ['explicitlyShared' => true],
        ]]])]);

        $this->write('campaign', $campaign->id, 'budget', ['daily_budget' => 300])->assertStatus(422);

        Http::assertSentCount(1); // the read only — no mutate
    }

    public function test_an_action_the_platform_forbids_is_refused_without_a_call(): void
    {
        $this->configure('google');
        [, $campaign] = $this->tree('google', '1234567890');
        Http::fake();

        $this->write('campaign', $campaign->id, 'archive', ['confirm' => true])->assertStatus(409)->assertJsonPath('data.refusal', 'provider_unsupported');
        $this->write('campaign', $campaign->id, 'duplicate')->assertStatus(409)->assertJsonPath('data.refusal', 'provider_unsupported');
        Http::assertNothingSent();
    }

    // ── Snapchat ──────────────────────────────────────────────────────────────────────────────

    public function test_snapchat_reads_the_whole_entity_and_puts_it_back_with_one_field_changed(): void
    {
        $this->configure('snapchat');
        [, $campaign] = $this->tree('snapchat', 'sc-acc');
        Http::fake([
            'adsapi.snapchat.com/v1/campaigns/*' => Http::response(['request_status' => 'SUCCESS', 'campaigns' => [['sub_request_status' => 'SUCCESS', 'campaign' => [
                'id' => $campaign->external_id, 'name' => 'Spring', 'ad_account_id' => 'sc-acc', 'status' => 'ACTIVE',
                'start_time' => '2026-09-01T00:00:00.000Z', 'created_at' => '2026-08-30T00:00:00.000Z',
            ]]]]),
            'adsapi.snapchat.com/v1/adaccounts/*' => Http::response(['request_status' => 'SUCCESS', 'campaigns' => [['sub_request_status' => 'SUCCESS', 'campaign' => ['id' => $campaign->external_id]]]]),
        ]);

        $this->write('campaign', $campaign->id, 'pause')->assertOk();

        Http::assertSent(function (Request $r) use ($campaign): bool {
            $sent = $r['campaigns'][0] ?? [];

            return $r->method() === 'PUT' && str_ends_with($r->url(), 'adaccounts/sc-acc/campaigns')
                && $sent['status'] === 'PAUSED' && $sent['start_time'] === '2026-09-01T00:00:00.000Z'
                && ! array_key_exists('created_at', $sent) && $sent['id'] === $campaign->external_id;
        });
    }

    public function test_snapchat_reports_a_refused_item_inside_a_successful_envelope(): void
    {
        $this->configure('snapchat');
        [, $campaign] = $this->tree('snapchat', 'sc-acc');
        Http::fake([
            'adsapi.snapchat.com/v1/campaigns/*' => Http::response(['request_status' => 'SUCCESS', 'campaigns' => [['campaign' => ['id' => $campaign->external_id, 'status' => 'ACTIVE']]]]),
            'adsapi.snapchat.com/v1/adaccounts/*' => Http::response(['request_status' => 'SUCCESS', 'campaigns' => [['sub_request_status' => 'ERROR', 'sub_request_error_reason' => 'Daily budget below minimum']]]),
        ]);

        $this->write('campaign', $campaign->id, 'budget', ['daily_budget' => 1])->assertStatus(422)->assertJsonPath('data.ok', false);
        $this->assertSame('active', $campaign->fresh()->status);
    }

    // ── TikTok ────────────────────────────────────────────────────────────────────────────────

    public function test_tiktok_status_change_names_the_advertiser_and_an_id_list(): void
    {
        $this->configure('tiktok');
        [, , $adSet] = $this->tree('tiktok', '7000001');
        Http::fake(['business-api.tiktok.com/*' => Http::response(['code' => 0, 'message' => 'OK', 'request_id' => 'rq-1', 'data' => []])]);

        $this->write('ad_set', $adSet->id, 'pause')->assertOk()->assertJsonPath('data.request_id', 'rq-1');

        Http::assertSent(fn (Request $r) => str_ends_with($r->url(), 'adgroup/status/update/') && $r['advertiser_id'] === '7000001' && $r['adgroup_ids'] === [$adSet->external_id] && $r['operation_status'] === 'DISABLE');
    }

    public function test_tiktok_failure_inside_http_200_is_a_refusal(): void
    {
        $this->configure('tiktok');
        [, $campaign] = $this->tree('tiktok', '7000001');
        Http::fake(['business-api.tiktok.com/*' => Http::response(['code' => 40002, 'message' => 'Budget must be at least 50', 'request_id' => 'rq-2'])]);

        $this->write('campaign', $campaign->id, 'budget', ['daily_budget' => 5])->assertStatus(422)->assertJsonPath('data.request_id', 'rq-2');
    }

    /**
     * SPEND-CAP-KIND-001 — TikTok keeps ONE budget per object under its own mode and the write sends the amount alone, so a total amount
     * sent to a day-budget object (or the reverse) would overwrite the other kind. It is refused before anything is sent.
     */
    public function test_a_tiktok_budget_write_never_changes_the_budget_type(): void
    {
        $this->configure('tiktok');
        [, $campaign] = $this->tree('tiktok', '7000001');
        Http::fake(['business-api.tiktok.com/*' => Http::response(['code' => 0, 'message' => 'OK', 'data' => []])]);

        $campaign->forceFill(['daily_budget' => 100, 'lifetime_budget' => null])->save();
        $this->write('campaign', $campaign->id, 'budget', ['lifetime_budget' => 500])->assertStatus(409)->assertJsonPath('data.refusal', 'budget_type_mismatch');

        $campaign->forceFill(['daily_budget' => null, 'lifetime_budget' => 500])->save();
        $this->write('campaign', $campaign->id, 'budget', ['daily_budget' => 100])->assertStatus(409)->assertJsonPath('data.refusal', 'budget_type_mismatch');

        Http::assertNothingSent();
    }

    // ── The hierarchy: ad sets, ads, targeting, placements, creatives, destinations ───────────

    /**
     * META-WRITE-PARAMS-001 — Meta's Ad Set Budget Sharing guide: from v24.0 a campaign whose budget sits on its ad
     * sets must state `is_adset_budget_sharing_enabled` (error 4834011), and one with a campaign budget need not.
     * This install calls v25.0, so every budget-less create was refused.
     */
    public function test_meta_create_states_budget_sharing_only_when_the_budget_sits_on_the_ad_sets(): void
    {
        $this->configure('meta');
        $account = $this->account('meta', 'act_77');
        Http::fake(['graph.facebook.com/*' => Http::sequence()->push(['id' => '120200'])->push(['id' => '120201'])]);

        $this->actingAs($this->owner, 'sanctum')->postJson($this->url('provider-campaigns'), [
            'external_account_id' => $account->id, 'objective' => 'OUTCOME_SALES',
        ])->assertCreated();
        Http::assertSent(fn (Request $r) => str_ends_with($r->url(), '/act_77/campaigns') && ($r->data()['is_adset_budget_sharing_enabled'] ?? null) === 'False');

        $this->actingAs($this->owner, 'sanctum')->postJson($this->url('provider-campaigns'), [
            'external_account_id' => $account->id, 'objective' => 'OUTCOME_SALES', 'daily_budget' => 200,
        ])->assertCreated();
        Http::assertSent(fn (Request $r) => str_ends_with($r->url(), '/act_77/campaigns') && ($r->data()['daily_budget'] ?? null) === 20000
            && ! array_key_exists('is_adset_budget_sharing_enabled', $r->data()));
    }

    /** Meta's ad set reference: «When `optimization_goal` is `LEAD_GENERATION`, `page_id` needs to be passed as promoted_object». */
    public function test_a_lead_generation_ad_set_with_no_page_is_refused_here_with_the_reason_and_nothing_is_sent(): void
    {
        $this->configure('meta');
        [, $campaign] = $this->tree('meta', 'act_5');
        Http::preventStrayRequests();
        Http::fake();

        $response = $this->write('campaign', $campaign->id, 'create_ad_set', [
            'name' => 'Leads', 'optimization_goal' => 'LEAD_GENERATION', 'daily_budget' => 120, 'countries' => ['SA'],
        ]);

        $response->assertStatus(422);
        $this->assertStringContainsString('page_id', (string) $response->getContent());
        Http::assertNothingSent();
    }

    public function test_meta_creates_a_paused_ad_set_under_the_campaign_and_mirrors_it_at_once(): void
    {
        $this->configure('meta');
        [, $campaign] = $this->tree('meta', 'act_5');
        Http::fake(['graph.facebook.com/*' => Http::response(['id' => '6100'])]);

        $this->write('campaign', $campaign->id, 'create_ad_set', [
            'name' => 'KSA — 25-44', 'optimization_goal' => 'OFFSITE_CONVERSIONS', 'daily_budget' => 120, 'countries' => ['SA', 'AE'],
        ])->assertOk()->assertJsonPath('data.new_external_id', '6100');

        Http::assertSent(fn (Request $r) => str_ends_with($r->url(), '/act_5/adsets') && $r['campaign_id'] === $campaign->external_id
            && $r['status'] === 'PAUSED' && $r['daily_budget'] === 12000 && $r['targeting']['geo_locations']['countries'] === ['SA', 'AE']);
        $child = ExternalAdSet::query()->where('external_id', '6100')->sole();
        $this->assertSame('paused', $child->status);
        $this->assertSame((string) $campaign->id, (string) $child->external_campaign_id);
    }

    public function test_meta_targeting_is_read_first_so_the_keys_it_does_not_change_survive(): void
    {
        $this->configure('meta');
        [, , $adSet] = $this->tree('meta', 'act_5');
        Http::fake([
            'graph.facebook.com/*' => Http::sequence()
                ->push(['targeting' => ['geo_locations' => ['countries' => ['SA']], 'flexible_spec' => [['interests' => [['id' => '6003', 'name' => 'Shopping']]]], 'publisher_platforms' => ['instagram']]])
                ->push(['success' => true]),
        ]);

        $this->write('ad_set', $adSet->id, 'targeting', ['countries' => ['SA', 'KW'], 'age_min' => 25, 'age_max' => 44, 'genders' => 'female'])->assertOk();

        Http::assertSent(function (Request $r): bool {
            $t = $r['targeting'] ?? null;

            return $r->method() === 'POST' && is_array($t) && $t['geo_locations']['countries'] === ['SA', 'KW'] && $t['age_min'] === 25
                && $t['genders'] === [2] && $t['flexible_spec'][0]['interests'][0]['id'] === '6003' && $t['publisher_platforms'] === ['instagram'];
        });
        $this->assertSame(['SA', 'KW'], $adSet->fresh()->targeting['countries']);
        $this->assertSame('25-44', $adSet->fresh()->targeting['age']);
    }

    public function test_meta_automatic_placements_clear_every_placement_key(): void
    {
        $this->configure('meta');
        [, , $adSet] = $this->tree('meta', 'act_5');
        Http::fake([
            'graph.facebook.com/*' => Http::sequence()
                ->push(['targeting' => ['geo_locations' => ['countries' => ['SA']], 'publisher_platforms' => ['facebook'], 'facebook_positions' => ['feed']]])
                ->push(['success' => true]),
        ]);

        $this->write('ad_set', $adSet->id, 'placements', ['mode' => 'automatic'])->assertOk();

        Http::assertSent(fn (Request $r) => $r->method() === 'POST' && ! array_key_exists('publisher_platforms', (array) $r['targeting']) && ! array_key_exists('facebook_positions', (array) $r['targeting']) && $r['targeting']['geo_locations']['countries'] === ['SA']);
        $this->assertSame('automatic', $adSet->fresh()->targeting['placement_config']);
    }

    public function test_meta_creates_an_ad_bound_to_one_of_the_project_s_creatives(): void
    {
        $this->configure('meta');
        [$account, , $adSet] = $this->tree('meta', 'act_5');
        $creative = ExternalCreative::create([
            'tenant_id' => $this->tenant->id, 'project_id' => $this->project->id, 'provider' => 'meta',
            'external_account_id' => $account->id,
            'external_creative_id' => '2384001', 'name' => 'Hero video', 'format' => 'video', 'status' => 'active',
        ]);
        Http::fake(['graph.facebook.com/*' => Http::response(['id' => '7700'])]);

        $this->write('ad_set', $adSet->id, 'create_ad', ['name' => 'Hero — KSA', 'creative_id' => $creative->id])->assertOk();

        Http::assertSent(fn (Request $r) => str_ends_with($r->url(), '/act_5/ads') && $r['adset_id'] === $adSet->external_id && $r['creative']['creative_id'] === '2384001' && $r['status'] === 'PAUSED');
        $this->assertSame((string) $creative->id, (string) ExternalAd::query()->where('external_id', '7700')->sole()->creative_id);
    }

    public function test_a_creative_of_another_platform_cannot_be_bound(): void
    {
        $this->configure('meta');
        [, , $adSet] = $this->tree('meta', 'act_5');
        $snap = ExternalCreative::create([
            'tenant_id' => $this->tenant->id, 'project_id' => $this->project->id, 'provider' => 'snapchat',
            'external_creative_id' => 'sc-1', 'name' => 'Snap', 'format' => 'video', 'status' => 'active',
        ]);
        Http::fake();

        $this->write('ad_set', $adSet->id, 'create_ad', ['name' => 'X', 'creative_id' => $snap->id])->assertStatus(422);
        Http::assertNothingSent();
    }

    /** ACCOUNT-SCOPE-ISOLATION-001 — a creative on an account deselected for this project is neither offered nor bound. */
    public function test_a_creative_on_an_account_deselected_for_the_project_cannot_be_bound(): void
    {
        $this->configure('meta');
        [$account, , $adSet] = $this->tree('meta', 'act_5');
        $other = $this->account('meta', 'act_9');
        ProjectIntegrationBinding::query()->where('external_account_id', $other->id)->update(['is_active' => false]);
        $hidden = ExternalCreative::create([
            'tenant_id' => $this->tenant->id, 'project_id' => $this->project->id, 'external_account_id' => $other->id, 'provider' => 'meta',
            'external_creative_id' => 'cr-hidden', 'name' => 'Hidden', 'format' => 'image', 'status' => 'active',
        ]);
        Http::fake();

        $this->write('ad_set', $adSet->id, 'create_ad', ['name' => 'X', 'creative_id' => $hidden->id])->assertStatus(422);
        Http::assertNothingSent();

        $visible = ExternalCreative::create([
            'tenant_id' => $this->tenant->id, 'project_id' => $this->project->id, 'external_account_id' => $account->id, 'provider' => 'meta',
            'external_creative_id' => 'cr-visible', 'name' => 'Visible', 'format' => 'image', 'status' => 'active',
        ]);
        $offered = collect($this->actingAs($this->owner, 'sanctum')->getJson($this->url('provider-writes'))->assertOk()->json('data.creatives.meta'))->pluck('id')->all();
        $this->assertContains((string) $visible->id, $offered, 'the picker is read at all — a selected account\'s creative is offered');
        $this->assertNotContains((string) $hidden->id, $offered);
    }

    public function test_google_changes_an_ad_s_landing_url_on_the_ad_itself(): void
    {
        $this->configure('google');
        [, , , $ad] = $this->tree('google', '1234567890');
        Http::fake(['googleads.googleapis.com/*' => Http::response(['results' => [['resourceName' => 'x']]])]);

        $this->write('ad', $ad->id, 'destination', ['url' => 'https://store.example/sale'])->assertOk();

        Http::assertSent(fn (Request $r) => str_ends_with($r->url(), 'customers/1234567890/ads:mutate')
            && $r['operations'][0]['update']['finalUrls'] === ['https://store.example/sale'] && $r['operations'][0]['updateMask'] === 'final_urls');
        $this->assertSame('https://store.example/sale', $ad->fresh()->destination_url);
    }

    public function test_google_creates_a_search_ad_group_and_needs_its_cpc_bid(): void
    {
        $this->configure('google');
        [, $campaign] = $this->tree('google', '1234567890');
        Http::fake(['googleads.googleapis.com/*' => Http::response(['results' => [['resourceName' => 'customers/1234567890/adGroups/555']]])]);

        $this->write('campaign', $campaign->id, 'create_ad_set', ['name' => 'Brand terms'])->assertStatus(422);
        $this->write('campaign', $campaign->id, 'create_ad_set', ['name' => 'Brand terms', 'bid_amount' => 2.5])->assertOk()->assertJsonPath('data.new_external_id', '555');

        Http::assertSent(fn (Request $r) => str_ends_with($r->url(), 'adGroups:mutate') && $r['operations'][0]['create']['type'] === 'SEARCH_STANDARD' && $r['operations'][0]['create']['cpcBidMicros'] === '2500000');
    }

    public function test_google_creates_a_paused_responsive_search_ad_within_google_s_limits(): void
    {
        $this->configure('google');
        [, , $adGroup] = $this->tree('google', '1234567890');
        Http::fake(['googleads.googleapis.com/*' => Http::response(['results' => [['resourceName' => "customers/1234567890/adGroupAds/{$adGroup->external_id}~777"]]])]);

        // Two headlines is below Google's floor of three: refused before any call.
        $this->write('ad_set', $adGroup->id, 'create_ad', ['name' => 'RSA', 'headlines' => ['A', 'B'], 'descriptions' => ['D1', 'D2'], 'url' => 'https://shop.example'])->assertStatus(422);
        Http::assertNothingSent();

        $this->write('ad_set', $adGroup->id, 'create_ad', [
            'name' => 'RSA', 'headlines' => ['Winter sale', 'Free delivery', 'Riyadh in 24h'], 'descriptions' => ['Hoodies from 99 SAR.', 'Order today.'], 'url' => 'https://shop.example/sale',
        ])->assertOk()->assertJsonPath('data.new_external_id', '777');

        Http::assertSent(function (Request $r) use ($adGroup): bool {
            $op = $r['operations'][0]['create'] ?? [];

            return str_ends_with($r->url(), 'adGroupAds:mutate') && $op['status'] === 'PAUSED'
                && $op['adGroup'] === "customers/1234567890/adGroups/{$adGroup->external_id}"
                && $op['ad']['finalUrls'] === ['https://shop.example/sale']
                && $op['ad']['responsiveSearchAd']['headlines'][2] === ['text' => 'Riyadh in 24h']
                && count($op['ad']['responsiveSearchAd']['descriptions']) === 2;
        });
        $ad = ExternalAd::query()->where('external_id', '777')->sole();
        $this->assertSame('paused', $ad->status);
        $this->assertSame('https://shop.example/sale', $ad->destination_url);
    }

    public function test_google_targeting_replaces_campaign_countries_and_excludes_ages_and_gender_in_one_atomic_mutate(): void
    {
        $this->configure('google');
        [, $campaign, $adGroup] = $this->tree('google', '1234567890');
        Http::fake(function (Request $r) use ($campaign, $adGroup) {
            $q = (string) ($r['query'] ?? '');
            if (str_contains($q, 'FROM geo_target_constant')) {
                return Http::response(['results' => [
                    ['geoTargetConstant' => ['resourceName' => 'geoTargetConstants/2682', 'countryCode' => 'SA']],
                    ['geoTargetConstant' => ['resourceName' => 'geoTargetConstants/2784', 'countryCode' => 'AE']],
                ]]);
            }
            if (str_contains($q, 'FROM campaign_criterion')) {
                return Http::response(['results' => [['campaignCriterion' => ['resourceName' => "customers/1234567890/campaignCriteria/{$campaign->external_id}~1"]]]]);
            }
            if (str_contains($q, 'FROM ad_group_criterion')) {
                return Http::response(['results' => [['adGroupCriterion' => ['resourceName' => "customers/1234567890/adGroupCriteria/{$adGroup->external_id}~9"]]]]);
            }

            return Http::response(['mutateOperationResponses' => []]);
        });

        $this->write('ad_set', $adGroup->id, 'targeting', ['countries' => ['SA', 'AE'], 'age_min' => 25, 'age_max' => 44, 'genders' => 'female'])->assertOk();

        Http::assertSent(function (Request $r) use ($campaign): bool {
            if (! str_ends_with($r->url(), 'googleAds:mutate')) {
                return false;
            }
            $ops = $r['mutateOperations'];
            $removes = array_values(array_filter($ops, static fn (array $o): bool => isset($o['campaignCriterionOperation']['remove']) || isset($o['adGroupCriterionOperation']['remove'])));
            $locations = array_values(array_filter($ops, static fn (array $o): bool => isset($o['campaignCriterionOperation']['create'])));
            $ages = array_values(array_filter($ops, static fn (array $o): bool => isset($o['adGroupCriterionOperation']['create']['ageRange'])));
            $gender = array_values(array_filter($ops, static fn (array $o): bool => isset($o['adGroupCriterionOperation']['create']['gender'])));

            return count($removes) === 2
                && $locations[0]['campaignCriterionOperation']['create'] === ['campaign' => "customers/1234567890/campaigns/{$campaign->external_id}", 'location' => ['geoTargetConstant' => 'geoTargetConstants/2682']]
                && count($locations) === 2
                && array_map(static fn (array $o): string => $o['adGroupCriterionOperation']['create']['ageRange']['type'], $ages) === ['AGE_RANGE_18_24', 'AGE_RANGE_45_54', 'AGE_RANGE_55_64', 'AGE_RANGE_65_UP']
                && $ages[0]['adGroupCriterionOperation']['create']['negative'] === true
                && $gender[0]['adGroupCriterionOperation']['create']['gender']['type'] === 'MALE';
        });
        $this->assertSame('25-44', $adGroup->fresh()->targeting['age'] ?? null);
    }

    public function test_google_refuses_a_country_it_does_not_list_and_changes_nothing(): void
    {
        $this->configure('google');
        [, , $adGroup] = $this->tree('google', '1234567890');
        Http::fake(['googleads.googleapis.com/*' => Http::response(['results' => [['geoTargetConstant' => ['resourceName' => 'geoTargetConstants/2682', 'countryCode' => 'SA']]]])]);

        $this->write('ad_set', $adGroup->id, 'targeting', ['countries' => ['SA', 'XK']])->assertStatus(422)->assertJsonPath('data.ok', false);

        Http::assertNotSent(fn (Request $r) => str_ends_with($r->url(), 'googleAds:mutate'));
    }

    public function test_tiktok_creates_a_switched_off_ad_under_the_identity_that_already_ran_the_video(): void
    {
        $this->configure('tiktok');
        [$account, , $adGroup, $sourceAd] = $this->tree('tiktok', '7000001');
        $video = ExternalCreative::create([
            'tenant_id' => $this->tenant->id, 'project_id' => $this->project->id, 'external_account_id' => $account->id, 'provider' => 'tiktok',
            'external_creative_id' => 'v-100', 'name' => 'Hoodie video', 'format' => 'video', 'status' => 'active',
        ]);
        $sourceAd->update(['creative_id' => $video->id]);
        Http::fake([
            'business-api.tiktok.com/open_api/v1.3/ad/get/*' => Http::response(['code' => 0, 'data' => ['list' => [[
                'ad_id' => $sourceAd->external_id, 'identity_type' => 'CUSTOMIZED_USER', 'identity_id' => 'id-77', 'video_id' => 'v-100', 'image_ids' => ['cover-1'],
            ]]]]),
            'business-api.tiktok.com/open_api/v1.3/ad/create/*' => Http::response(['code' => 0, 'data' => ['ad_ids' => ['1900']]]),
        ]);

        $this->write('ad_set', $adGroup->id, 'create_ad', [
            'name' => 'Hoodie — shop', 'creative_id' => $video->id, 'ad_text' => 'Winter hoodies, delivered in Riyadh', 'call_to_action' => 'SHOP_NOW', 'url' => 'https://shop.example/hoodies',
        ])->assertOk()->assertJsonPath('data.new_external_id', '1900');

        Http::assertSent(fn (Request $r) => str_contains($r->url(), 'ad/get/') && str_contains(urldecode($r->url()), '"ad_ids":["'.$sourceAd->external_id.'"]'));
        Http::assertSent(function (Request $r) use ($adGroup): bool {
            $c = $r['creatives'][0] ?? [];

            return str_ends_with($r->url(), 'ad/create/') && $r['adgroup_id'] === $adGroup->external_id
                && $c['identity_type'] === 'CUSTOMIZED_USER' && $c['identity_id'] === 'id-77' && $c['ad_format'] === 'SINGLE_VIDEO'
                && $c['video_id'] === 'v-100' && $c['image_ids'] === ['cover-1'] && $c['call_to_action'] === 'SHOP_NOW'
                && $c['landing_page_url'] === 'https://shop.example/hoodies' && $c['operation_status'] === 'DISABLE';
        });
        $ad = ExternalAd::query()->where('external_id', '1900')->sole();
        $this->assertSame('paused', $ad->status);
        $this->assertSame((string) $video->id, (string) $ad->creative_id);
    }

    public function test_tiktok_refuses_a_video_no_synced_ad_has_run_without_a_call(): void
    {
        $this->configure('tiktok');
        [$account, , $adGroup] = $this->tree('tiktok', '7000001');
        $orphan = ExternalCreative::create([
            'tenant_id' => $this->tenant->id, 'project_id' => $this->project->id, 'external_account_id' => $account->id, 'provider' => 'tiktok',
            'external_creative_id' => 'v-200', 'name' => 'Unused', 'format' => 'video', 'status' => 'active',
        ]);
        Http::fake();

        $this->write('ad_set', $adGroup->id, 'create_ad', [
            'name' => 'X', 'creative_id' => $orphan->id, 'ad_text' => 'Text', 'call_to_action' => 'LEARN_MORE', 'url' => 'https://shop.example',
        ])->assertStatus(422);

        Http::assertNothingSent();
    }

    public function test_snapchat_targeting_replaces_geos_and_demographics_and_keeps_the_rest(): void
    {
        $this->configure('snapchat');
        [, , $adSet] = $this->tree('snapchat', 'sc-acc');
        Http::fake([
            'adsapi.snapchat.com/v1/adsquads/*' => Http::response(['request_status' => 'SUCCESS', 'adsquads' => [['adsquad' => [
                'id' => $adSet->external_id, 'campaign_id' => 'c1', 'name' => 'Set', 'status' => 'ACTIVE',
                'targeting' => ['geos' => [['country_code' => 'sa']], 'interests' => [['category_id' => ['SLC_1']]]],
            ]]]]),
            'adsapi.snapchat.com/v1/campaigns/*' => Http::response(['request_status' => 'SUCCESS', 'adsquads' => [['sub_request_status' => 'SUCCESS']]]),
        ]);

        $this->write('ad_set', $adSet->id, 'targeting', ['countries' => ['SA', 'AE'], 'age_min' => 18, 'age_max' => 34])->assertOk();

        Http::assertSent(function (Request $r): bool {
            $t = $r['adsquads'][0]['targeting'] ?? null;

            return $r->method() === 'PUT' && str_ends_with($r->url(), 'campaigns/c1/adsquads') && is_array($t)
                && $t['geos'] === [['country_code' => 'sa'], ['country_code' => 'ae']] && $t['demographics'][0]['min_age'] === '18'
                && $t['interests'][0]['category_id'] === ['SLC_1'];
        });
    }

    public function test_what_a_platform_keeps_in_the_creative_is_refused_on_the_ad(): void
    {
        $this->configure('meta');
        $this->configure('tiktok');
        [, , , $metaAd] = $this->tree('meta', 'act_5');
        [, , , $tiktokAd] = $this->tree('tiktok', '7000001');
        Http::fake();

        $this->write('ad', $metaAd->id, 'destination', ['url' => 'https://x.example'])->assertStatus(409)->assertJsonPath('data.refusal', 'provider_unsupported');
        // Renaming a TikTok ad re-sends its whole creative set, which this layer does not do: not built, and said so.
        $this->write('ad', $tiktokAd->id, 'rename', ['name' => 'New name'])->assertStatus(409)->assertJsonPath('data.refusal', 'not_implemented');
        Http::assertNothingSent();
    }

    // ── The gates ─────────────────────────────────────────────────────────────────────────────

    public function test_an_entity_of_another_campaign_is_not_found(): void
    {
        $this->configure('meta');
        $other = UnifiedCampaign::create(['tenant_id' => $this->tenant->id, 'project_id' => $this->project->id, 'name' => 'Other', 'objective' => 'sales', 'status' => 'active']);
        [, $campaign] = $this->tree('meta', 'act_1', unified: $other);
        Http::fake();

        $this->write('campaign', $campaign->id, 'pause')->assertNotFound();
        Http::assertNothingSent();
    }

    public function test_an_account_not_selected_for_this_project_is_refused_without_a_call(): void
    {
        $this->configure('meta');
        [$account, $campaign] = $this->tree('meta', 'act_1');
        ProjectIntegrationBinding::query()->where('external_account_id', $account->id)->update(['is_active' => false]);
        Http::fake();

        $this->write('campaign', $campaign->id, 'pause')->assertStatus(409)->assertJsonPath('data.refusal', 'account_not_selected');
        Http::assertNothingSent();
    }

    public function test_the_capability_s_own_permission_is_required_beyond_campaign_management(): void
    {
        $this->configure('meta');
        [, $campaign] = $this->tree('meta', 'act_1');
        $role = Role::create(['tenant_id' => $this->tenant->id, 'name' => 'E', 'slug' => 'e']);
        // Everything a campaign manager holds — except the one permission pausing is governed by.
        $role->givePermissionTo(...Permission::query()->where('key', '!=', 'campaigns.pause')->pluck('key')->all());
        $editor = User::create(['name' => 'Editor', 'email' => 'e@w.test', 'password' => 'secret123']);
        $this->grantMembership($editor, $this->tenant);
        $editor->assignRole($role);
        Http::fake();

        $this->actingAs($editor, 'sanctum')->postJson($this->url('provider-writes'), ['level' => 'campaign', 'entity_id' => $campaign->id, 'action' => 'pause'])
            ->assertForbidden()->assertJsonPath('data.refusal', 'no_permission');
        Http::assertNothingSent();
    }

    public function test_a_platform_without_its_app_credentials_is_refused_as_awaiting_them(): void
    {
        [, $campaign] = $this->tree('meta', 'act_1');
        Http::fake();

        $this->write('campaign', $campaign->id, 'pause')->assertStatus(409)->assertJsonPath('data.refusal', 'awaiting_credentials');
        Http::assertNothingSent();
    }

    public function test_demo_rows_exist_on_no_platform(): void
    {
        $this->configure('meta');
        [, $campaign] = $this->tree('meta', 'act_1');
        $adSet = ExternalAdSet::query()->where('external_campaign_id', $campaign->id)->sole();
        $adSet->forceFill(['is_demo' => true])->save();
        Http::fake();

        $this->write('ad_set', $adSet->id, 'pause')->assertStatus(409)->assertJsonPath('data.refusal', 'demo');
    }

    public function test_the_options_name_each_action_s_truthful_state_per_entity(): void
    {
        $this->configure('meta');
        $this->configure('google');
        $this->configure('tiktok');
        [, $meta] = $this->tree('meta', 'act_1');
        [, $google] = $this->tree('google', '1234567890');
        [, , , $tiktokAd] = $this->tree('tiktok', '7000001');

        $body = $this->actingAs($this->owner, 'sanctum')->getJson($this->url('provider-writes'))->assertOk()->json('data.entities');
        $by = collect($body)->keyBy('id');

        $this->assertSame('available', $by[$meta->id]['actions']['archive']);
        $this->assertSame('provider_unsupported', $by[$google->id]['actions']['duplicate']);
        $this->assertSame('not_implemented', $by[$tiktokAd->id]['actions']['rename']);
        $this->assertSame(['daily'], $by[$google->id]['budget_kinds']);
    }

    // ── Fixtures ──────────────────────────────────────────────────────────────────────────────

    // ── Placements on Snapchat, and the TikTok ad group ─────────────────────────────────────────

    public function test_snapchat_custom_placements_put_the_documented_positions_and_keep_in_stream_inclusions(): void
    {
        $this->configure('snapchat');
        [, , $adSet] = $this->tree('snapchat', 'sc-acc');
        Http::fake([
            'adsapi.snapchat.com/v1/adsquads/*' => Http::response(['request_status' => 'SUCCESS', 'adsquads' => [['adsquad' => [
                'id' => $adSet->external_id, 'campaign_id' => 'c1', 'name' => 'Set', 'status' => 'ACTIVE',
                'placement_v2' => ['config' => 'CUSTOM', 'platforms' => ['SNAPCHAT'], 'snapchat_positions' => ['INSTREAM'], 'inclusion' => ['content_types' => ['SPORTS']]],
            ]]]]),
            'adsapi.snapchat.com/v1/campaigns/*' => Http::response(['request_status' => 'SUCCESS', 'adsquads' => [['sub_request_status' => 'SUCCESS']]]),
        ]);

        $this->write('ad_set', $adSet->id, 'placements', ['mode' => 'custom', 'platforms' => ['instream', 'feed', 'chat_feed']])->assertOk();

        Http::assertSent(function (Request $r): bool {
            $p = $r['adsquads'][0]['placement_v2'] ?? null;

            return $r->method() === 'PUT' && is_array($p) && $p['config'] === 'CUSTOM' && $p['platforms'] === ['SNAPCHAT']
                && $p['snapchat_positions'] === ['INSTREAM', 'FEED', 'CHAT_FEED'] && $p['inclusion'] === ['content_types' => ['SPORTS']];
        });
        $this->assertSame(['instream', 'feed', 'chat_feed'], $adSet->fresh()->targeting['placements'] ?? null);
    }

    public function test_snapchat_refuses_chat_feed_or_spotlight_alone_without_a_call(): void
    {
        $this->configure('snapchat');
        [, , $adSet] = $this->tree('snapchat', 'sc-acc');
        Http::fake();

        $this->write('ad_set', $adSet->id, 'placements', ['mode' => 'custom', 'platforms' => ['chat_feed', 'interstitial_spotlight']])
            ->assertStatus(422)->assertJsonPath('data.ok', false);

        Http::assertNothingSent();
    }

    public function test_tiktok_targeting_looks_up_location_ids_then_updates_bands_and_gender(): void
    {
        $this->configure('tiktok');
        [, , $adSet] = $this->tree('tiktok', '7000001');
        Http::fake($this->tiktokFakes($adSet->external_id, [['location_id' => '102358', 'region_code' => 'SA'], ['location_id' => '290557', 'region_code' => 'AE']]));

        $this->write('ad_set', $adSet->id, 'targeting', ['countries' => ['SA', 'AE'], 'age_min' => 18, 'age_max' => 34, 'genders' => 'female'])->assertOk();

        Http::assertSent(fn (Request $r) => str_contains($r->url(), 'tool/region/') && str_contains($r->url(), 'objective_type=TRAFFIC') && str_contains($r->url(), 'level_range=TO_COUNTRY'));
        Http::assertSent(fn (Request $r) => str_ends_with($r->url(), 'adgroup/update/') && $r['adgroup_id'] === $adSet->external_id
            && $r['location_ids'] === ['102358', '290557'] && $r['age_groups'] === ['AGE_18_24', 'AGE_25_34'] && $r['gender'] === 'GENDER_FEMALE');
        $this->assertSame('18-34', $adSet->fresh()->targeting['age'] ?? null);
    }

    public function test_tiktok_refuses_a_country_it_does_not_list_and_changes_nothing(): void
    {
        $this->configure('tiktok');
        [, , $adSet] = $this->tree('tiktok', '7000001');
        Http::fake($this->tiktokFakes($adSet->external_id, [['location_id' => '102358', 'region_code' => 'SA']]));

        $this->write('ad_set', $adSet->id, 'targeting', ['countries' => ['SA', 'XK']])
            ->assertStatus(422)->assertJsonPath('data.ok', false);

        Http::assertNotSent(fn (Request $r) => str_ends_with($r->url(), 'adgroup/update/'));
    }

    public function test_tiktok_creates_a_switched_off_click_ad_group_billed_per_click(): void
    {
        $this->configure('tiktok');
        [, $campaign] = $this->tree('tiktok', '7000001');
        Http::fake(array_merge(
            ['business-api.tiktok.com/open_api/v1.3/adgroup/create/*' => Http::response(['code' => 0, 'message' => 'OK', 'data' => ['adgroup_id' => '1800']])],
            $this->tiktokFakes('unused', [['location_id' => '102358', 'region_code' => 'SA']]),
        ));

        $this->write('campaign', $campaign->id, 'create_ad_set', [
            'name' => 'KSA clicks', 'optimization_goal' => 'CLICK', 'daily_budget' => 100, 'countries' => ['SA'],
        ])->assertOk()->assertJsonPath('data.new_external_id', '1800');

        Http::assertSent(fn (Request $r) => str_ends_with($r->url(), 'adgroup/create/') && $r['campaign_id'] === $campaign->external_id
            && $r['billing_event'] === 'CPC' && $r['operation_status'] === 'DISABLE' && $r['location_ids'] === ['102358']
            && $r['budget_mode'] === 'BUDGET_MODE_DAY' && $r['placement_type'] === 'PLACEMENT_TYPE_AUTOMATIC');
        $this->assertSame('paused', ExternalAdSet::query()->where('external_id', '1800')->sole()->status);
    }

    public function test_tiktok_custom_placements_name_the_apps(): void
    {
        $this->configure('tiktok');
        [, , $adSet] = $this->tree('tiktok', '7000001');
        Http::fake(['business-api.tiktok.com/*' => Http::response(['code' => 0, 'message' => 'OK', 'data' => []])]);

        $this->write('ad_set', $adSet->id, 'placements', ['mode' => 'custom', 'platforms' => ['tiktok', 'pangle']])->assertOk();

        Http::assertSent(fn (Request $r) => str_ends_with($r->url(), 'adgroup/update/') && $r['placement_type'] === 'PLACEMENT_TYPE_NORMAL'
            && $r['placements'] === ['PLACEMENT_TIKTOK', 'PLACEMENT_PANGLE']);
    }

    /**
     * @param  list<array<string, string>>  $regions
     * @return array<string, mixed>
     */
    private function tiktokFakes(string $adGroupId, array $regions): array
    {
        return [
            'business-api.tiktok.com/open_api/v1.3/adgroup/get/*' => Http::response(['code' => 0, 'data' => ['list' => [['adgroup_id' => $adGroupId, 'campaign_id' => 'tc1', 'placements' => ['PLACEMENT_TIKTOK']]]]]),
            'business-api.tiktok.com/open_api/v1.3/campaign/get/*' => Http::response(['code' => 0, 'data' => ['list' => [['campaign_id' => 'tc1', 'objective_type' => 'TRAFFIC']]]]),
            'business-api.tiktok.com/open_api/v1.3/tool/region/*' => Http::response(['code' => 0, 'data' => ['region_info' => $regions]]),
            'business-api.tiktok.com/*' => Http::response(['code' => 0, 'message' => 'OK', 'request_id' => 'rq-t', 'data' => []]),
        ];
    }

    private function write(string $level, string $entityId, string $action, array $extra = [])
    {
        return $this->actingAs($this->owner, 'sanctum')->postJson($this->url('provider-writes'), ['level' => $level, 'entity_id' => $entityId, 'action' => $action] + $extra);
    }

    private function url(string $tail): string
    {
        return "/api/v1/projects/{$this->project->id}/campaigns/{$this->campaign->id}/{$tail}";
    }

    private function configure(string $platform): void
    {
        foreach (PlatformCredentials::for($platform)->requires() as $key) {
            config()->set("ad_platforms.platforms.{$platform}.{$key}", "test-{$key}");
        }
    }

    private function account(string $provider, string $externalId, ?string $manager = null): ExternalAccount
    {
        $connection = app(TokenVault::class)->open(
            tenantId: $this->tenant->id,
            provider: $provider,
            tokens: new OAuthTokens('AT-'.$provider, 'RT', Carbon::now()->addDay()),
            connectionName: $provider.' '.uniqid(),
        );
        $account = ExternalAccount::create([
            'tenant_id' => $this->tenant->id, 'provider_connection_id' => $connection->id,
            'provider' => $provider, 'account_type' => 'ad_account', 'external_id' => $externalId,
            'parent_external_id' => $manager, 'name' => ucfirst($provider).' account', 'status' => 'active', 'currency' => 'SAR',
        ]);
        ProjectIntegrationBinding::create([
            'tenant_id' => $this->tenant->id, 'project_id' => $this->project->id, 'external_account_id' => $account->id,
            'provider' => $provider, 'purpose' => 'ads', 'is_active' => true,
        ]);

        return $account;
    }

    /** @return array{0: ExternalAccount, 1: ExternalCampaign, 2: ExternalAdSet, 3: ExternalAd} */
    private function tree(string $provider, string $accountExternalId, ?string $manager = null, ?UnifiedCampaign $unified = null): array
    {
        $account = $this->account($provider, $accountExternalId, $manager);
        $unified ??= $this->campaign;
        $campaign = ExternalCampaign::create([
            'tenant_id' => $this->tenant->id, 'project_id' => $this->project->id, 'unified_campaign_id' => $unified->id,
            'external_account_id' => $account->id, 'provider' => $provider, 'external_id' => (string) random_int(100000, 999999),
            'name' => 'Spring '.$provider, 'status' => 'active', 'currency' => 'SAR',
        ]);
        $adSet = ExternalAdSet::create([
            'tenant_id' => $this->tenant->id, 'project_id' => $this->project->id, 'external_campaign_id' => $campaign->id,
            'unified_campaign_id' => $unified->id, 'provider' => $provider, 'external_id' => (string) random_int(100000, 999999),
            'name' => 'Set '.$provider, 'status' => 'active', 'currency' => 'SAR',
        ]);
        $ad = ExternalAd::create([
            'tenant_id' => $this->tenant->id, 'project_id' => $this->project->id, 'external_ad_set_id' => $adSet->id,
            'external_campaign_id' => $campaign->id, 'unified_campaign_id' => $unified->id, 'provider' => $provider,
            'external_id' => (string) random_int(100000, 999999), 'name' => 'Ad '.$provider, 'status' => 'active',
        ]);

        return [$account, $campaign, $adSet, $ad];
    }
}
