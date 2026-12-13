<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domains\Access\Models\Permission;
use App\Domains\Access\Models\Role;
use App\Domains\Influencers\Models\Influencer;
use App\Domains\Influencers\Models\InfluencerCollaboration;
use App\Domains\Tenancy\Context\TenantContext;
use App\Domains\Tenancy\Enums\Portal;
use App\Domains\Tenancy\Models\Tenant;
use App\Models\User;
use Database\Seeders\PermissionSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

/** PARTNERSHIP-RIGHTS-001 */
final class PartnershipAdRightsTest extends TestCase
{
    use RefreshDatabase;

    private Tenant $tenant;

    private User $owner;

    private InfluencerCollaboration $collaboration;

    protected function setUp(): void
    {
        parent::setUp();
        $this->withInfluencersEnabled();
        $this->seed(PermissionSeeder::class);
        $this->tenant = Tenant::create(['name' => 'A', 'slug' => 'a-'.uniqid(), 'status' => 'active', 'account_type' => 'agency']);
        $this->holdingTenant((string) $this->tenant->id);
        app(TenantContext::class)->setTenantId($this->tenant->id);

        $role = Role::create(['tenant_id' => $this->tenant->id, 'name' => 'Owner', 'slug' => 'owner']);
        $role->givePermissionTo(...Permission::pluck('key')->all());
        $this->owner = User::create(['name' => 'O', 'email' => 'o@a.test', 'password' => 'secret123']);
        $this->grantMembership($this->owner, $this->tenant, Portal::Influencers, 'member');
        $this->owner->assignRole($role);

        $creator = Influencer::create(['tenant_id' => $this->tenant->id, 'name' => 'C']);
        $this->collaboration = InfluencerCollaboration::create([
            'tenant_id' => $this->tenant->id, 'influencer_id' => $creator->id, 'title' => 'T', 'status' => 'active', 'currency' => 'SAR',
        ]);
    }

    /** @param array<string,mixed> $body */
    private function save(array $body): TestResponse
    {
        return $this->actingAs($this->owner, 'sanctum')->putJson("/api/v1/influencers/collaborations/{$this->collaboration->id}/ad-rights", $body);
    }

    public function test_the_period_is_stored_the_code_is_encrypted_and_never_returned(): void
    {
        $response = $this->save([
            'from' => now()->subDay()->toDateString(), 'until' => now()->addMonth()->toDateString(),
            'channels' => ['tiktok', 'meta'], 'partnership_code' => 'SPARK-SECRET-1',
        ])->assertOk()->assertJsonPath('data.collaboration.ad_rights.state', 'active')->assertJsonPath('data.collaboration.ad_rights.has_code', true);

        $this->assertStringNotContainsString('SPARK-SECRET-1', $response->getContent());
        $this->assertNotSame('SPARK-SECRET-1', DB::table('influencer_collaborations')->value('partnership_code'));

        // Saving again without a code keeps it; an empty one removes it.
        $this->save(['from' => now()->subYear()->toDateString(), 'until' => now()->subDay()->toDateString()])
            ->assertJsonPath('data.collaboration.ad_rights.state', 'expired')->assertJsonPath('data.collaboration.ad_rights.has_code', true);
        $this->save(['partnership_code' => ''])
            ->assertJsonPath('data.collaboration.ad_rights.state', 'none')->assertJsonPath('data.collaboration.ad_rights.has_code', false);
    }

    public function test_an_end_before_its_start_and_an_unknown_channel_are_refused(): void
    {
        $this->save(['from' => '2026-12-10', 'until' => '2026-12-01'])->assertStatus(422);
        $this->save(['from' => '2026-12-01', 'until' => '2026-12-10', 'channels' => ['fax']])->assertStatus(422);
    }
}
