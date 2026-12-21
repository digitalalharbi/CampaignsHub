<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domains\Access\Models\Permission;
use App\Domains\Access\Models\Role;
use App\Domains\Alerts\Models\AlertEvent;
use App\Domains\Alerts\Models\AlertRule;
use App\Domains\Campaigns\Models\UnifiedCampaign;
use App\Domains\ClientWorkspaces\Models\ClientWorkspace;
use App\Domains\Projects\Models\Project;
use App\Domains\Tenancy\Context\TenantContext;
use App\Domains\Tenancy\Models\Tenant;
use App\Models\User;
use Database\Seeders\PermissionSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Str;
use Tests\TestCase;

/**
 * ALERTS-ONE-PAGE-001 (Owner, 2026-12-21) — the alerts ledger says each row in the reader's language.
 *
 * The page printed the stored English («Campaign budget ran out … has spent 139% of its budget»). Each row now carries
 * `said` — the words the alert mail already uses, with the platform named and one required action — beside the campaign's
 * name and its platforms. The stored event is not touched.
 */
final class AlertEventsSaidTest extends TestCase
{
    use RefreshDatabase;

    private Tenant $tenant;

    private Project $project;

    private User $owner;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(PermissionSeeder::class);

        $this->tenant = Tenant::create([
            'name' => 'A', 'slug' => 'a-'.uniqid(), 'status' => 'active', 'account_type' => 'agency',
            'enabled_modules' => ['paid_media'], 'onboarding_step' => 'done', 'onboarding_completed_at' => now(),
        ]);
        app(TenantContext::class)->setTenantId($this->tenant->id);

        $ws = ClientWorkspace::create([
            'tenant_id' => $this->tenant->id, 'name' => 'C', 'slug' => 'c-'.uniqid(),
            'mode' => 'managed', 'status' => 'active', 'client_status' => 'active',
        ]);
        $this->project = Project::create([
            'tenant_id' => $this->tenant->id, 'client_workspace_id' => $ws->id, 'name' => 'P', 'status' => 'active',
        ]);

        $role = Role::create(['tenant_id' => $this->tenant->id, 'name' => 'Owner', 'slug' => 'tenant-owner']);
        $role->givePermissionTo(...Permission::pluck('key')->all());
        $this->owner = User::create([
            'name' => 'O', 'email' => 'o-'.uniqid().'@t.test',
            'password' => Hash::make('secret1234'), 'email_verified_at' => now(),
        ]);
        $this->grantMembership($this->owner, $this->tenant);
        $this->owner->assignRole($role);
    }

    /** @param array<string, mixed> $context */
    private function event(string $type, array $context, ?UnifiedCampaign $campaign = null): AlertEvent
    {
        $rule = AlertRule::create([
            'tenant_id' => $this->tenant->id, 'project_id' => $this->project->id,
            'type' => $type, 'name' => 'R', 'active' => true,
        ]);

        return AlertEvent::create([
            'tenant_id' => $this->tenant->id, 'project_id' => $this->project->id, 'rule_id' => $rule->id,
            'type' => $type, 'dedup_key' => hash('sha256', (string) Str::uuid()),
            'entity_type' => $campaign !== null ? UnifiedCampaign::class : null, 'entity_id' => $campaign?->id,
            'status' => 'open', 'severity' => 'warning', 'context' => $context,
            'last_triggered_at' => Carbon::parse('2026-12-20 10:00:00'),
        ]);
    }

    /** @return array<string, mixed> */
    private function row(): array
    {
        return (array) $this->actingAs($this->owner, 'sanctum')->getJson('/api/v1/alerts/events')->assertOk()->json('data.0');
    }

    public function test_a_campaign_alert_is_said_in_arabic_with_its_platform_campaign_and_one_action(): void
    {
        $campaign = UnifiedCampaign::create([
            'tenant_id' => $this->tenant->id, 'project_id' => $this->project->id, 'name' => '06Dec 2026 ــ Nasel ــ LandingPage',
            'objective' => 'sales', 'status' => 'active', 'platforms' => ['snapchat'], 'budget_currency' => 'USD',
        ]);
        $event = $this->event('budget_risk', [
            'title' => 'Campaign budget ran out', 'message' => '06Dec 2026 ــ Nasel has spent 139% of its budget.',
            'spend' => 555.11, 'budget' => 400, 'ratio' => 1.39, 'budget_exhausted' => true, 'budget_currency' => 'USD',
        ], $campaign);

        $row = $this->row();

        $this->assertSame((string) $event->id, $row['id']);
        $this->assertSame('06Dec 2026 ــ Nasel ــ LandingPage', $row['campaign_name']);
        $this->assertSame(['snapchat'], $row['platforms']);
        $this->assertStringContainsString('خلصت ميزانية', $row['said']['ar']['title']);
        $this->assertStringContainsString('سناب', $row['said']['ar']['title']);
        $this->assertStringNotContainsString('Campaign budget ran out', $row['said']['ar']['title']);
        $this->assertStringContainsString('جدّد الميزانية', $row['said']['ar']['action']);
        $this->assertStringContainsString('555.11', $row['said']['ar']['numbers']);
        $this->assertNotSame('', $row['said']['en']['title']);
        // The stored event keeps its own words.
        $this->assertSame('Campaign budget ran out', $row['context']['title']);
    }

    public function test_a_connection_alert_names_its_provider(): void
    {
        $this->event('sync_failure', ['provider' => 'tiktok', 'title' => 'Data sync outage', 'message' => 'tiktok failed']);

        $row = $this->row();

        $this->assertSame(['tiktok'], $row['platforms']);
        $this->assertNull($row['campaign_name']);
        $this->assertStringContainsString('تيك توك', $row['said']['ar']['title']);
    }

    /** A type the composer has no words for keeps `said` empty, so the page shows what it showed before. */
    public function test_an_unknown_type_is_not_said_generically(): void
    {
        $this->event('something_new', ['title' => 'Something new', 'message' => 'M']);

        $this->assertNull($this->row()['said']);
    }
}
