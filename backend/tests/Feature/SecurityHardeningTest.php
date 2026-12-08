<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domains\Access\Models\Permission;
use App\Domains\Access\Models\Role;
use App\Domains\Tenancy\Context\TenantContext;
use App\Domains\Tenancy\Models\Tenant;
use App\Http\Middleware\SecurityHeaders;
use App\Models\User;
use Database\Seeders\PermissionSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\Facades\Storage;
use Tests\Concerns\GrantsMemberships;
use Tests\TestCase;

/** SEC-HARDENING-001 — an uploaded SVG runs nothing, and one address cannot ask for codes without end. */
final class SecurityHardeningTest extends TestCase
{
    use GrantsMemberships;
    use RefreshDatabase;

    public function test_an_uploaded_svg_logo_is_served_with_its_bytes_kept_and_nothing_allowed_to_run(): void
    {
        Storage::fake('local');
        $tenant = Tenant::create(['name' => 'Agency', 'slug' => 'sec-'.uniqid(), 'status' => 'active']);
        app(TenantContext::class)->setTenantId($tenant->id);
        $this->seed(PermissionSeeder::class);
        $role = Role::create(['tenant_id' => $tenant->id, 'name' => 'Owner', 'slug' => 'owner-'.uniqid()]);
        $role->givePermissionTo(...Permission::pluck('key')->all());
        $user = User::create(['name' => 'Op', 'email' => 'sec@agency.test', 'password' => 'secret12345', 'email_verified_at' => now()]);
        $this->grantMembership($user, $tenant);
        $user->assignRole($role);

        $svg = '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><script>alert(1)</script><rect width="10" height="10"/></svg>';
        $this->actingAs($user, 'sanctum')
            ->post('/api/v1/branding/logo', ['file' => UploadedFile::fake()->createWithContent('logo.svg', $svg)], ['Accept' => 'application/json'])
            ->assertCreated();

        $served = $this->actingAs($user, 'sanctum')->get('/api/v1/branding/logo/file')->assertOk();

        $served->assertHeader('Content-Security-Policy', SecurityHeaders::SVG_POLICY);
        $served->assertHeader('X-Content-Type-Options', 'nosniff');
        $this->assertSame($svg, $served->streamedContent());
    }

    public function test_transport_security_is_announced_in_production_only(): void
    {
        $this->getJson('/api/v1/health')->assertHeaderMissing('Strict-Transport-Security');

        $this->app['env'] = 'production';

        $this->getJson('/api/v1/health')->assertHeader('Strict-Transport-Security', 'max-age=15552000');
    }

    public function test_code_requests_carry_a_daily_bound_per_address_beside_the_per_number_one(): void
    {
        config(['security.otp_requests_per_ip_per_day' => 3]);
        $limits = RateLimiter::limiter('otp-request')(request()->merge(['destination' => '0500000001']));

        $this->assertCount(2, $limits);
        $this->assertSame(3, $limits[1]->maxAttempts);
        $this->assertSame(86400, $limits[1]->decaySeconds);
        $this->assertStringNotContainsString('0500000001', (string) $limits[1]->key);
    }
}
