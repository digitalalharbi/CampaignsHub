<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domains\Access\Models\Permission;
use App\Domains\Access\Models\Role;
use App\Domains\Influencers\Models\Influencer;
use App\Domains\Influencers\Models\InfluencerCollaboration;
use App\Domains\Influencers\Models\InfluencerNomination;
use App\Domains\Influencers\Models\NominationLink;
use App\Domains\Tenancy\Context\TenantContext;
use App\Domains\Tenancy\Enums\Portal;
use App\Domains\Tenancy\Models\Tenant;
use App\Models\User;
use Database\Seeders\PermissionSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/** INFLUENCER-APPROVAL-LINK-001 */
final class NominationApprovalLinkTest extends TestCase
{
    use RefreshDatabase;

    private Tenant $tenant;

    private User $owner;

    private User $planner;

    protected function setUp(): void
    {
        parent::setUp();
        $this->withInfluencersEnabled();
        $this->seed(PermissionSeeder::class);
        $this->tenant = Tenant::create(['name' => 'A', 'slug' => 'l-'.uniqid(), 'status' => 'active', 'account_type' => 'agency']);
        app(TenantContext::class)->setTenantId($this->tenant->id);
        $this->owner = $this->member('owner', Permission::pluck('key')->all());
        $this->planner = $this->member('planner', ['influencers.view', 'influencers.manage']);
    }

    public function test_the_holder_of_a_short_link_answers_each_nomination_and_sees_nothing_else(): void
    {
        [$first, $second, $other] = [$this->nomination('One'), $this->nomination('Two'), $this->nomination('Three')];

        $url = $this->actingAs($this->owner, 'sanctum')->postJson('/api/v1/influencers/nomination-links', [
            'title' => 'Our picks', 'nomination_ids' => [$first->id, $second->id],
        ])->assertCreated()->json('data.url');

        $this->assertMatchesRegularExpression('#/ok/[0-9A-Za-z]{10}$#', $url);
        $code = basename($url);
        $this->assertDatabaseMissing('influencer_nomination_links', ['token_hash' => $code]);

        $this->stranger();
        $seen = $this->getJson("/api/v1/public/nominations/{$code}")->assertOk()->json('data');
        $this->assertSame(['One', 'Two'], array_column($seen['creators'], 'name'));
        $this->assertNull($seen['creators'][0]['fee']);

        $this->stranger();
        $this->postJson("/api/v1/public/nominations/{$code}/{$first->id}", ['decision' => 'approved'])
            ->assertOk()->assertJsonPath('data.status', 'approved');
        $this->stranger();
        $this->postJson("/api/v1/public/nominations/{$code}/{$second->id}", ['decision' => 'rejected'])->assertStatus(422);
        $this->stranger();
        $this->postJson("/api/v1/public/nominations/{$code}/{$second->id}", ['decision' => 'rejected', 'note' => 'Not our audience'])->assertOk();
        $this->stranger();
        $this->postJson("/api/v1/public/nominations/{$code}/{$other->id}", ['decision' => 'approved'])->assertNotFound();

        $this->app['auth']->forgetGuards();
        $rows = collect($this->actingAs($this->owner, 'sanctum')->getJson('/api/v1/influencers/nominations')->json('data'))->keyBy('id');
        $this->assertTrue($rows[$first->id]['by_client']);
        $this->assertFalse($rows[$other->id]['by_client']);
        $this->getJson('/api/v1/influencers/nomination-links')->assertJsonPath('data.0.approved', 1)->assertJsonPath('data.0.rejected', 1);
    }

    public function test_choosing_a_day_approves_and_the_work_starts_on_it(): void
    {
        $nomination = $this->nomination('One');
        $code = basename($this->actingAs($this->owner, 'sanctum')->postJson('/api/v1/influencers/nomination-links', ['title' => 'P', 'nomination_ids' => [$nomination->id]])->json('data.url'));
        $day = now()->addWeek()->toDateString();

        $this->stranger();
        $this->postJson("/api/v1/public/nominations/{$code}/{$nomination->id}", ['decision' => 'approved', 'scheduled_on' => now()->subDay()->toDateString()])->assertStatus(422);
        $this->stranger();
        $this->postJson("/api/v1/public/nominations/{$code}/{$nomination->id}", ['decision' => 'approved', 'scheduled_on' => $day])
            ->assertOk()->assertJsonPath('data.status', 'approved')->assertJsonPath('data.scheduled_on', $day);

        $this->app['auth']->forgetGuards();
        app(TenantContext::class)->setTenantId($this->tenant->id);
        $made = $this->actingAs($this->owner, 'sanctum')->postJson("/api/v1/influencers/nominations/{$nomination->id}/collaboration", ['title' => 'Work'])->assertCreated()->json('data.collaboration_id');
        $this->assertSame($day, InfluencerCollaboration::query()->withoutGlobalScopes()->findOrFail($made)->starts_on?->toDateString());
    }

    public function test_a_closed_or_expired_link_answers_nothing_and_making_one_needs_the_right_to_decide(): void
    {
        $nomination = $this->nomination('One');
        $body = ['title' => 'Picks', 'nomination_ids' => [$nomination->id]];

        $this->actingAs($this->planner, 'sanctum')->postJson('/api/v1/influencers/nomination-links', $body)->assertForbidden();

        $this->app['auth']->forgetGuards();
        $made = $this->actingAs($this->owner, 'sanctum')->postJson('/api/v1/influencers/nomination-links', $body + ['days' => 1])->json('data');
        $code = basename($made['url']);

        $this->travel(2)->days();
        $this->stranger();
        $this->getJson("/api/v1/public/nominations/{$code}")->assertNotFound();
        $this->travelBack();

        $this->app['auth']->forgetGuards();
        app(TenantContext::class)->setTenantId($this->tenant->id);
        $this->actingAs($this->owner, 'sanctum')->deleteJson('/api/v1/influencers/nomination-links/'.$made['id'])->assertOk();
        $this->stranger();
        $this->getJson("/api/v1/public/nominations/{$code}")->assertNotFound();
        $this->assertSame('proposed', InfluencerNomination::query()->withoutGlobalScopes()->find($nomination->id)->status);
        $this->assertNotNull(NominationLink::query()->withoutGlobalScopes()->find($made['id'])->revoked_at);
    }

    private function stranger(): void
    {
        $this->app['auth']->forgetGuards();
        app(TenantContext::class)->forget();
    }

    private function nomination(string $name): InfluencerNomination
    {
        app(TenantContext::class)->setTenantId($this->tenant->id);
        $creator = Influencer::create(['tenant_id' => $this->tenant->id, 'name' => $name]);

        return InfluencerNomination::create(['tenant_id' => $this->tenant->id, 'influencer_id' => $creator->id, 'status' => 'proposed', 'proposed_fee' => 1000, 'currency' => 'SAR']);
    }

    /** @param list<string> $keys */
    private function member(string $slug, array $keys): User
    {
        $role = Role::create(['tenant_id' => $this->tenant->id, 'name' => $slug, 'slug' => $slug]);
        $role->givePermissionTo(...$keys);
        $user = User::create(['name' => $slug, 'email' => "{$slug}@l.test", 'password' => 'secret123']);
        $this->grantMembership($user, $this->tenant, Portal::Influencers, 'member');
        $user->assignRole($role);

        return $user;
    }
}
