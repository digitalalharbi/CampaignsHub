<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domains\Access\Models\Permission;
use App\Domains\Access\Models\Role;
use App\Domains\Campaigns\Management\WriteCapabilityRegistry;
use App\Domains\ClientWorkspaces\Models\ClientWorkspace;
use App\Domains\Projects\Models\Project;
use App\Domains\Tenancy\Context\TenantContext;
use App\Domains\Tenancy\Models\Tenant;
use App\Models\User;
use App\Support\AdPlatforms;
use Database\Seeders\PermissionSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Hash;
use Tests\TestCase;

/**
 * CAMPAIGN-MGMT-DOMAIN-001 — the gate in front of every provider write.
 *
 * The Owner's rule: never expose a write action for a provider unless that exact write capability
 * is implemented and permission-gated. These tests pin the three halves of that sentence — the
 * registry is the single place «implemented» is declared; a declared-but-unverified write is never
 * reported verified without Production evidence; and a permission alone opens nothing.
 */
final class CampaignWriteCapabilityGateTest extends TestCase
{
    use RefreshDatabase;

    private Project $project;

    private Tenant $tenant;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(PermissionSeeder::class);

        $this->tenant = Tenant::create(['name' => 'W', 'slug' => 'w-'.uniqid(), 'status' => 'active',
            'onboarding_step' => 'done', 'onboarding_completed_at' => now()]);
        app(TenantContext::class)->setTenantId($this->tenant->id);

        $ws = ClientWorkspace::create(['tenant_id' => $this->tenant->id, 'name' => 'C', 'slug' => 'c-'.uniqid(), 'mode' => 'managed']);
        $this->project = Project::create(['tenant_id' => $this->tenant->id, 'client_workspace_id' => $ws->id, 'name' => 'P', 'status' => 'active']);
    }

    /** @param  list<string>  $permissions */
    private function userWith(array $permissions): User
    {
        $role = Role::create(['tenant_id' => $this->tenant->id, 'name' => 'R', 'slug' => 'r-'.uniqid()]);
        if ($permissions !== []) {
            $role->givePermissionTo(...$permissions);
        }
        $user = User::create(['name' => 'U', 'email' => 'u-'.uniqid().'@w.test', 'password' => Hash::make('secret1234'), 'email_verified_at' => now()]);
        $this->grantMembership($user, $this->tenant);
        $user->assignRole($role);

        return $user;
    }

    /**
     * CAMPAIGN-MGMT-WRITE-001 — the registry states what the ADAPTERS do, and nothing they do not.
     *
     * Without platform app credentials on this installation an implemented write is AWAITING them;
     * no platform's objective can change after creation, so that cell is PROVIDER_UNSUPPORTED for the
     * four written platforms; X, LinkedIn and OpenAI carry no adapter and stay NOT_IMPLEMENTED; and
     * VERIFIED is never derived — it needs a Production round-trip on record.
     */
    public function test_every_cell_is_declared_and_states_exactly_what_the_adapters_do(): void
    {
        $entries = WriteCapabilityRegistry::entries();
        $by = [];
        foreach ($entries as $entry) {
            $by[$entry['provider'].'/'.$entry['capability']] = $entry['status'];
            $this->assertStringStartsWith('campaigns.', $entry['permission']);
            $this->assertTrue(Permission::where('key', $entry['permission'])->exists(), "{$entry['permission']} is not a seeded permission");
            $this->assertNotSame(WriteCapabilityRegistry::VERIFIED, $entry['status'], "{$entry['provider']}/{$entry['capability']} claims VERIFIED without a Production round-trip");
        }
        $this->assertCount(count(AdPlatforms::ORDER) * count(WriteCapabilityRegistry::CAPABILITIES), $entries);

        foreach (['meta', 'google', 'snapchat', 'tiktok'] as $provider) {
            $this->assertSame(WriteCapabilityRegistry::AWAITING_CREDENTIALS, $by["{$provider}/pause_resume"], "{$provider} pauses through its adapter once its app is configured");
            $this->assertSame(WriteCapabilityRegistry::AWAITING_CREDENTIALS, $by["{$provider}/create_campaign"]);
            $this->assertSame(WriteCapabilityRegistry::PROVIDER_UNSUPPORTED, $by["{$provider}/objective"]);
        }
        // Targeting is written where the adapter reads, merges and writes it back; elsewhere it is not built, and says so.
        $this->assertSame(WriteCapabilityRegistry::AWAITING_CREDENTIALS, $by['meta/targeting']);
        $this->assertSame(WriteCapabilityRegistry::AWAITING_CREDENTIALS, $by['snapchat/targeting']);
        $this->assertSame(WriteCapabilityRegistry::AWAITING_CREDENTIALS, $by['google/targeting'], 'Google Ads targeting is written as campaign and ad group criteria');
        $this->assertSame(WriteCapabilityRegistry::AWAITING_CREDENTIALS, $by['tiktok/targeting'], 'TikTok targeting is written through its location lookup');
        $this->assertSame(WriteCapabilityRegistry::AWAITING_CREDENTIALS, $by['snapchat/placements']);
        $this->assertSame(WriteCapabilityRegistry::AWAITING_CREDENTIALS, $by['tiktok/placements']);
        $this->assertSame(WriteCapabilityRegistry::AWAITING_CREDENTIALS, $by['meta/duplicate']);
        $this->assertSame(WriteCapabilityRegistry::PROVIDER_UNSUPPORTED, $by['google/duplicate'], 'Google Ads has no copy endpoint');
        foreach (['linkedin', 'x', 'openai_ads'] as $provider) {
            $this->assertContains($by["{$provider}/pause_resume"], [WriteCapabilityRegistry::IMPLEMENTED_NOT_VERIFIED, WriteCapabilityRegistry::AWAITING_CREDENTIALS], "{$provider} has a pause/resume adapter (MCP-PARITY-001)");
        }
    }

    public function test_a_permission_alone_never_opens_an_unimplemented_write(): void
    {
        $allAllowed = static fn (string $permission): bool => true;

        $implemented = [];
        foreach (WriteCapabilityRegistry::entries() as $entry) {
            $implemented["{$entry['provider']}/{$entry['capability']}"] = in_array($entry['status'], [WriteCapabilityRegistry::IMPLEMENTED_NOT_VERIFIED, WriteCapabilityRegistry::VERIFIED], true);
        }

        // A permission opens a write only where an adapter implements it AND the platform is configured; never anything else.
        foreach (AdPlatforms::ORDER as $provider) {
            foreach (array_keys(WriteCapabilityRegistry::CAPABILITIES) as $capability) {
                $this->assertSame($implemented["$provider/$capability"] ?? false, WriteCapabilityRegistry::allowed($provider, $capability, $allAllowed), "$provider/$capability opened on permission alone");
            }
        }
        $this->assertFalse(WriteCapabilityRegistry::allowed('meta', 'delete_everything', $allAllowed), 'an unknown capability is never allowed');
    }

    /**
     * ENTITY-CONTROL-FAST-001 — the gate answered from a table read once is the gate itself, cell for cell.
     *
     * `CampaignWriteService::options()` asks it for every action of every entity; reading the table once must not change
     * one answer, whatever the reader holds, for every provider, an alias and an unknown capability.
     */
    public function test_the_gate_read_from_one_table_answers_as_the_gate(): void
    {
        $entries = WriteCapabilityRegistry::entries();
        $readers = [
            'everything' => static fn (string $permission): bool => true,
            'nothing' => static fn (string $permission): bool => false,
            'view only' => static fn (string $permission): bool => str_ends_with($permission, '.view'),
        ];

        foreach ($readers as $who => $can) {
            foreach ([...AdPlatforms::ORDER, 'facebook', 'not-a-platform'] as $provider) {
                foreach ([...array_keys(WriteCapabilityRegistry::CAPABILITIES), 'delete_everything'] as $capability) {
                    $this->assertSame(
                        WriteCapabilityRegistry::allowed($provider, $capability, $can),
                        WriteCapabilityRegistry::allowedIn($entries, $provider, $capability, $can),
                        "$who: $provider/$capability",
                    );
                }
            }
        }
        $this->assertSame(WriteCapabilityRegistry::entriesFrom(self::declaredTable()), $entries);
    }

    /**
     * The declared table, read the way `entries()` reads it, for the one-read comparison above.
     *
     * @return array<string, array<string, array{status: string, evidence: ?string}>>
     */
    private static function declaredTable(): array
    {
        /** @var array<string, array<string, array{status: string, evidence: ?string}>> $declared */
        $declared = (new \ReflectionMethod(WriteCapabilityRegistry::class, 'declared'))->invoke(null);

        return $declared;
    }

    /**
     * «NO X ADS» was the Owner's standing constraint until 2026-12-12, when he asked for full control of LinkedIn, X and
     * ChatGPT Ads (MCP-PARITY-001). What stays pinned is the part that was never about code: a write the registry
     * declares is never VERIFIED without recorded Production evidence, and X's creation stays unbuilt.
     */
    public function test_x_declares_only_what_its_adapter_performs_and_never_verified(): void
    {
        foreach (WriteCapabilityRegistry::entries() as $entry) {
            if ($entry['provider'] === 'x') {
                $this->assertNotSame(WriteCapabilityRegistry::VERIFIED, $entry['status'], "x/{$entry['capability']} claims VERIFIED without evidence");
                if ($entry['capability'] === 'create_campaign') {
                    $this->assertSame(WriteCapabilityRegistry::NOT_IMPLEMENTED, $entry['status']);
                }
            }
        }
    }

    public function test_verified_without_production_evidence_is_demoted_to_implemented_not_verified(): void
    {
        $entries = WriteCapabilityRegistry::entriesFrom([
            'meta' => [
                'pause_resume' => ['status' => WriteCapabilityRegistry::VERIFIED, 'evidence' => null],
                'budget_change' => ['status' => WriteCapabilityRegistry::VERIFIED, 'evidence' => '   '],
                'publish' => ['status' => WriteCapabilityRegistry::VERIFIED, 'evidence' => 'act_1/campaign 2381: paused 2026-10-01'],
                'targeting' => ['status' => WriteCapabilityRegistry::AWAITING_CREDENTIALS, 'evidence' => null],
            ],
        ]);
        $byKey = [];
        foreach ($entries as $entry) {
            $byKey[$entry['provider'].'/'.$entry['capability']] = $entry;
        }

        $this->assertSame(WriteCapabilityRegistry::IMPLEMENTED_NOT_VERIFIED, $byKey['meta/pause_resume']['status']);
        $this->assertNull($byKey['meta/pause_resume']['evidence']);
        $this->assertSame(WriteCapabilityRegistry::IMPLEMENTED_NOT_VERIFIED, $byKey['meta/budget_change']['status']);
        $this->assertSame(WriteCapabilityRegistry::VERIFIED, $byKey['meta/publish']['status']);
        $this->assertSame('act_1/campaign 2381: paused 2026-10-01', $byKey['meta/publish']['evidence']);
        $this->assertSame(WriteCapabilityRegistry::AWAITING_CREDENTIALS, $byKey['meta/targeting']['status']);
        $this->assertSame(WriteCapabilityRegistry::NOT_IMPLEMENTED, $byKey['snapchat/publish']['status'], 'a declaration for one provider says nothing about another');
    }

    public function test_the_capabilities_endpoint_states_the_rule_and_every_cell_for_the_reader(): void
    {
        $viewer = $this->userWith(['projects.view', 'projects.view.all', 'campaigns.view', 'campaigns.pause']);

        $data = (array) $this->actingAs($viewer, 'sanctum')
            ->getJson("/api/v1/projects/{$this->project->id}/campaign-management/capabilities")
            ->assertOk()
            ->json('data');

        $this->assertSame([
            WriteCapabilityRegistry::NOT_IMPLEMENTED,
            WriteCapabilityRegistry::IMPLEMENTED_NOT_VERIFIED,
            WriteCapabilityRegistry::AWAITING_CREDENTIALS,
            WriteCapabilityRegistry::VERIFIED,
            WriteCapabilityRegistry::PROVIDER_UNSUPPORTED,
        ], $data['statuses']);
        $this->assertStringContainsString('Production write round-trip', $data['rule_en']);
        $this->assertStringContainsString('جولة كتابة حقيقية', $data['rule_ar']);

        $providers = array_column($data['providers'], 'provider');
        $this->assertSame(AdPlatforms::ORDER, $providers, 'providers come in the canonical order');

        $meta = collect($data['providers'])->firstWhere('provider', 'meta');
        $this->assertCount(count(WriteCapabilityRegistry::CAPABILITIES), $meta['capabilities']);
        $pause = collect($meta['capabilities'])->firstWhere('capability', 'pause_resume');
        $this->assertSame('campaigns.pause', $pause['permission']);
        $this->assertTrue($pause['permitted'], 'the reader holds campaigns.pause');
        $this->assertFalse($pause['allowed'], 'held permission + a write awaiting its platform credentials = no action');
        $budget = collect($meta['capabilities'])->firstWhere('capability', 'budget_change');
        $this->assertFalse($budget['permitted']);
        $this->assertFalse($budget['allowed']);
    }

    public function test_the_endpoint_needs_campaigns_view(): void
    {
        $nobody = $this->userWith(['projects.view', 'projects.view.all']);

        $this->actingAs($nobody, 'sanctum')
            ->getJson("/api/v1/projects/{$this->project->id}/campaign-management/capabilities")
            ->assertForbidden();
    }
}
