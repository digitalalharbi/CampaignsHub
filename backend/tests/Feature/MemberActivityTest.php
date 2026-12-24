<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domains\Access\Models\Permission;
use App\Domains\Access\Models\Role;
use App\Domains\Tenancy\Enums\Portal;
use App\Domains\Tenancy\Models\Tenant;
use App\Models\User;
use App\Support\Geo\GeoLocator;
use Database\Seeders\PermissionSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Laravel\Sanctum\Sanctum;
use Tests\Support\MmdbFixture;
use Tests\TestCase;

/**
 * MEMBER-ACTIVITY-001 (Owner 2026-12-24 23:26) — a workspace manager reads each member's last sign-in (when, country and city,
 * device class), sign-ins and working days in 30 days, last action and areas of work, from THIS workspace's trail only. No address,
 * no browser string, and nothing another workspace recorded.
 */
final class MemberActivityTest extends TestCase
{
    use RefreshDatabase;

    private Tenant $tenant;

    private User $owner;

    private User $analyst;

    private string $geo;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(PermissionSeeder::class);
        $this->tenant = Tenant::create(['name' => 'A', 'slug' => 'a', 'status' => 'active', 'account_type' => 'agency']);
        $this->holdingTenant((string) $this->tenant->id);
        $owner = Role::create(['tenant_id' => $this->tenant->id, 'name' => 'Tenant Owner', 'slug' => 'tenant-owner', 'is_system' => true]);
        $owner->givePermissionTo(...Permission::pluck('key')->all());
        $viewer = Role::create(['tenant_id' => $this->tenant->id, 'name' => 'viewer', 'slug' => 'viewer', 'is_system' => true]);
        $viewer->givePermissionTo('reports.view');
        $this->owner = $this->member('owner@a.test', $owner, $this->tenant);
        $this->analyst = $this->member('analyst@a.test', $viewer, $this->tenant);

        $this->geo = (string) tempnam(sys_get_temp_dir(), 'mmdb');
        MmdbFixture::write($this->geo, [
            '203.0.113.0/24' => ['country' => ['iso_code' => 'SA'], 'city' => ['names' => ['en' => 'Riyadh']]],
            '198.51.100.0/24' => ['country' => ['iso_code' => 'AE'], 'city' => ['names' => ['en' => 'Dubai']]],
        ]);
        $this->app->instance(GeoLocator::class, new GeoLocator($this->geo));
    }

    protected function tearDown(): void
    {
        Carbon::setTestNow();
        @unlink($this->geo);
        parent::tearDown();
    }

    private function member(string $email, Role $role, Tenant $tenant): User
    {
        $user = User::create(['name' => $email, 'email' => $email, 'password' => 'secret123', 'email_verified_at' => now()]);
        $this->grantMembership($user, $tenant, Portal::Agency, 'member');
        $user->roles()->syncWithoutDetaching([$role->id]);

        return $user;
    }

    private function trail(User $user, string $action, string $ip, string $agent, Carbon $at, ?string $tenantId = null, bool $platformOnly = false): void
    {
        DB::table('audit_logs')->insert([
            'id' => (string) Str::uuid(), 'tenant_id' => $tenantId ?? (string) $this->tenant->id, 'user_id' => $user->id, 'action' => $action,
            'entity_type' => 'x', 'entity_id' => 'y', 'ip_address' => $ip, 'user_agent' => $agent, 'created_at' => $at, 'platform_only' => $platformOnly,
        ]);
    }

    public function test_a_manager_reads_the_last_sign_in_its_place_and_the_areas_of_work_and_never_the_address(): void
    {
        // Noon on the Riyadh clock, so «hours ago» stays on one day there.
        Carbon::setTestNow(Carbon::parse('2026-12-20 09:00:00', 'UTC'));
        $iphone = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1';
        $mac = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36';
        $this->trail($this->analyst, 'user.login', '198.51.100.4', $mac, Carbon::now()->subDays(3));
        $this->trail($this->analyst, 'user.login', '203.0.113.7', $iphone, Carbon::now()->subHours(2));
        $this->trail($this->analyst, 'user.login', '203.0.113.7', $iphone, Carbon::now()->subDays(40));
        $this->trail($this->analyst, 'report.created', '203.0.113.7', $iphone, Carbon::now()->subHours(1));
        $this->trail($this->analyst, 'report.shared', '203.0.113.7', $iphone, Carbon::now()->subDays(3));
        $this->trail($this->analyst, 'campaign.paused', '203.0.113.7', $iphone, Carbon::now()->subDays(3));
        // Another workspace and the platform owner's visit are not this workspace's record.
        $other = Tenant::create(['name' => 'B', 'slug' => 'b', 'status' => 'active', 'account_type' => 'agency']);
        $this->trail($this->analyst, 'user.login', '198.51.100.9', $mac, Carbon::now()->subMinutes(10), (string) $other->id);
        $this->trail($this->analyst, 'funding.added', '198.51.100.9', $mac, Carbon::now()->subMinutes(5), null, true);

        Sanctum::actingAs($this->owner);
        $res = $this->getJson('/api/v1/settings/access/activity')->assertOk();
        $row = $res->json('data.members.'.$this->analyst->uuid);

        $this->assertSame('phone', $row['last_sign_in']['device']);
        $this->assertSame('safari', $row['last_sign_in']['browser']);
        $this->assertSame(['country' => 'SA', 'city' => 'Riyadh'], $row['last_sign_in']['place']);
        $this->assertSame(2, $row['sign_ins'], 'the 40-day-old sign-in and the other workspace\'s are not counted');
        $this->assertSame(2, $row['active_days']);
        $this->assertSame([['area' => 'reports', 'n' => 2], ['area' => 'campaigns', 'n' => 1]], $row['areas']);
        $this->assertCount(2, $row['places']);
        $this->assertNotNull($row['last_action_at']);
        $this->assertTrue($res->json('data.places_available'));
        $body = (string) $res->getContent();
        foreach (['203.0.113', '198.51.100', 'Mozilla', 'iPhone OS', 'funding'] as $leak) {
            $this->assertStringNotContainsString($leak, $body);
        }
        $this->assertNull($res->json('data.members.'.$this->owner->uuid.'.last_sign_in'));
    }

    public function test_a_member_who_cannot_manage_the_workspace_reads_nothing(): void
    {
        Sanctum::actingAs($this->analyst);
        $this->getJson('/api/v1/settings/access/activity')->assertForbidden();
    }
}
