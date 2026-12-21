<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domains\Access\Models\Role;
use App\Domains\Notifications\Models\AppNotification;
use App\Domains\Tenancy\Actions\GrantMembership;
use App\Domains\Tenancy\DTOs\MembershipGrant;
use App\Domains\Tenancy\Enums\Portal;
use App\Domains\Tenancy\Models\Tenant;
use App\Models\User;
use Database\Seeders\PermissionSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Tests\TestCase;

/**
 * ALERTS-ONE-PAGE-001 — the delivery log names each notice in the reader's language, as the bell does.
 *
 * Read on Production 2026-12-21: the alerts page's «سجل الإرسال» listed «Over budget — campaigns still spending:
 * NASEL» to an Arabic reader, because the log returned the stored English title and never `title_ar`.
 */
final class DeliveryLogArabicTitleTest extends TestCase
{
    use RefreshDatabase;

    private Tenant $tenant;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(PermissionSeeder::class);
        $this->tenant = Tenant::create(['name' => 'Log Agency', 'slug' => 'log-agency', 'status' => 'active', 'account_type' => 'agency']);
        $this->holdingTenant((string) $this->tenant->id);
    }

    public function test_an_arabic_reader_reads_the_arabic_title(): void
    {
        $reader = $this->member('ar@log.dev', 'ar');
        $this->delivered($reader, 'Over budget — campaigns still spending: NASEL', 'تجاوز الميزانية والصرف مستمر: NASEL', 'budget_over');

        $this->assertSame(['تجاوز الميزانية والصرف مستمر: NASEL'], $this->titles($reader));
    }

    public function test_without_an_arabic_title_the_kind_is_named_in_arabic(): void
    {
        $reader = $this->member('kind@log.dev', 'ar');
        $this->delivered($reader, 'Over budget — campaigns still spending: NASEL', null, 'budget_over');

        $this->assertSame(['تجاوز حدود الميزانية'], $this->titles($reader));
    }

    public function test_an_english_reader_keeps_the_english_title(): void
    {
        $reader = $this->member('en@log.dev', 'en');
        $this->delivered($reader, 'Over budget — campaigns still spending: NASEL', 'تجاوز الميزانية والصرف مستمر: NASEL', 'budget_over');

        $this->assertSame(['Over budget — campaigns still spending: NASEL'], $this->titles($reader));
    }

    public function test_every_row_carries_its_date(): void
    {
        $reader = $this->member('date@log.dev', 'ar');
        $this->delivered($reader, 'Over budget — campaigns still spending: NASEL', null, 'budget_over');

        $rows = $this->actingAs($reader, 'sanctum')->getJson('/api/v1/notifications/deliveries')->assertOk()->json('data');

        $this->assertNotNull($rows[0]['created_at']);
        $this->assertMatchesRegularExpression('/^\d{4}-\d{2}-\d{2}T/', (string) $rows[0]['created_at']);
    }

    private function member(string $email, string $locale): User
    {
        $user = User::create(['name' => $email, 'email' => $email, 'password' => 'secret123', 'email_verified_at' => now(), 'locale' => $locale]);
        $role = Role::create(['tenant_id' => $this->tenant->id, 'name' => 'R', 'slug' => 'r-'.uniqid()]);
        $role->givePermissionTo('projects.view');
        $user->assignRole($role);
        app(GrantMembership::class)->execute(new MembershipGrant(
            user: $user, tenant: $this->tenant, portal: Portal::Agency, role: 'member',
        ));

        return $user;
    }

    private function delivered(User $user, string $title, ?string $titleAr, string $kind): void
    {
        $note = AppNotification::create([
            'tenant_id' => $this->tenant->id, 'user_id' => $user->id, 'type' => 'project_budget', 'kind' => $kind,
            'title' => $title, 'title_ar' => $titleAr, 'message' => 'm', 'status' => 'unread', 'severity' => 'warning',
            'source' => 'funding',
        ]);
        DB::table('notification_deliveries')->insert([
            'id' => (string) Str::uuid(), 'tenant_id' => $this->tenant->id, 'notification_id' => $note->id,
            'channel' => 'email', 'status' => 'queued', 'attempts' => 0, 'created_at' => now(), 'updated_at' => now(),
        ]);
    }

    /** @return list<string> */
    private function titles(User $user): array
    {
        $rows = $this->actingAs($user, 'sanctum')->getJson('/api/v1/notifications/deliveries')->assertOk()->json('data');

        return array_column($rows, 'title');
    }
}
