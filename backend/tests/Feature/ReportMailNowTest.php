<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domains\Access\Models\Permission;
use App\Domains\Access\Models\Role;
use App\Domains\ClientWorkspaces\Models\ClientWorkspace;
use App\Domains\Notifications\Mail\ScheduledReportMail;
use App\Domains\Notifications\Providers\LaravelMailProvider;
use App\Domains\Projects\Models\Project;
use App\Domains\Reports\Models\Report;
use App\Domains\Reports\Models\ReportShare;
use App\Domains\Tenancy\Actions\GrantMembership;
use App\Domains\Tenancy\DTOs\MembershipGrant;
use App\Domains\Tenancy\Enums\Portal;
use App\Domains\Tenancy\Models\Tenant;
use App\Models\User;
use Database\Seeders\PermissionSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Str;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/**
 * REPORT-MAIL-NOW-001 — «الإرسال بالبريد» sends now, through the scheduled reports' own mailer and message: a member with the project
 * receives it; an outside address is refused with its reason unless the platform allows it; existing links are untouched.
 */
final class ReportMailNowTest extends TestCase
{
    use RefreshDatabase;

    private Tenant $tenant;

    private Project $project;

    private User $owner;

    private Report $report;

    protected function setUp(): void
    {
        parent::setUp();
        config([
            'mail.default' => 'smtp',
            'mail.mailers.smtp.host' => 'smtp.provider.test',
            'mail.mailers.smtp.username' => 'operator-login',
            'providers.channels.email' => LaravelMailProvider::class,
        ]);
        Mail::fake();
        $this->seed(PermissionSeeder::class);
        $this->tenant = Tenant::create(['name' => 'A', 'slug' => 'a-'.Str::random(5), 'status' => 'active', 'account_type' => 'agency']);
        $this->holdingTenant((string) $this->tenant->id);
        $client = ClientWorkspace::create(['tenant_id' => $this->tenant->id, 'name' => 'C', 'slug' => 'c-'.uniqid(), 'mode' => 'managed', 'status' => 'active', 'client_status' => 'active']);
        $this->project = Project::create(['tenant_id' => $this->tenant->id, 'client_workspace_id' => $client->id, 'name' => 'Store', 'status' => 'active']);
        $role = Role::create(['tenant_id' => $this->tenant->id, 'name' => 'Tenant Owner', 'slug' => 'tenant-owner', 'is_system' => true]);
        $role->givePermissionTo(...Permission::pluck('key')->all());
        $this->owner = $this->member('owner@a.test', $role);
        $this->report = Report::create([
            'tenant_id' => $this->tenant->id, 'project_id' => $this->project->id, 'name' => 'تقرير الأسبوع', 'type' => 'executive',
            'status' => 'completed', 'audience' => 'client', 'generated_at' => now(),
            'data' => ['currency' => 'SAR', 'kpis' => ['conversions' => 12], 'reported' => ['conversions' => true]],
        ]);
    }

    private function member(string $email, ?Role $role = null): User
    {
        $user = User::create(['name' => 'Staff '.$email, 'email' => $email, 'password' => Hash::make('secret1234'), 'email_verified_at' => now()]);
        app(GrantMembership::class)->execute(new MembershipGrant(user: $user, tenant: $this->tenant, portal: Portal::App, role: 'member', projectScopeIds: [(string) $this->project->id]));
        if ($role !== null) {
            $user->roles()->syncWithoutDetaching([$role->id]);
        }

        return $user;
    }

    private function url(string $tail = ''): string
    {
        return "/api/v1/projects/{$this->project->id}/reports/{$this->report->id}/mail{$tail}";
    }

    public function test_the_options_list_the_members_who_can_receive_it_and_say_mail_is_ready(): void
    {
        $this->member('staff@a.test');
        Sanctum::actingAs($this->owner);

        $res = $this->getJson($this->url())->assertOk();
        $this->assertContains('staff@a.test', array_column($res->json('data.members'), 'email'));
        $this->assertTrue($res->json('data.mail_ready'));
        $this->assertFalse($res->json('data.outside_allowed'));
    }

    public function test_a_member_receives_it_now_in_the_approved_message_and_an_outsider_is_refused_with_its_reason(): void
    {
        $this->member('staff@a.test');
        $shares = ReportShare::withoutGlobalScopes()->count();
        Sanctum::actingAs($this->owner);

        $res = $this->postJson($this->url(), ['recipients' => ['Staff@A.test', 'client@ext.test']])->assertOk();
        $results = collect($res->json('data.results'))->keyBy('email');

        $this->assertSame('sending', $results['staff@a.test']['state']);
        $this->assertSame('refused', $results['client@ext.test']['state']);
        $this->assertSame('outside_recipient_off', $results['client@ext.test']['reason']);
        Mail::assertSent(ScheduledReportMail::class, 1);
        $this->assertSame($shares, ReportShare::withoutGlobalScopes()->count(), 'no link is minted for a refused outsider');
        $this->assertSame(2, DB::table('report_deliveries')->where('report_id', $this->report->id)->count());
    }

    public function test_a_report_is_sent_only_through_its_own_project_and_a_bad_address_is_refused(): void
    {
        Sanctum::actingAs($this->owner);
        $this->postJson($this->url(), ['recipients' => ['not-an-address']])->assertStatus(422);

        $other = Project::create(['tenant_id' => $this->tenant->id, 'client_workspace_id' => $this->project->client_workspace_id, 'name' => 'Other', 'status' => 'active']);
        $status = $this->postJson("/api/v1/projects/{$other->id}/reports/{$this->report->id}/mail", ['recipients' => ['owner@a.test']])->status();
        $this->assertContains($status, [403, 404], 'a report is sent only through its own project');
        Mail::assertNothingSent();
    }
}
