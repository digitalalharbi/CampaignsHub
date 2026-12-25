<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domains\Access\Models\Permission;
use App\Domains\Access\Models\Role;
use App\Domains\ClientWorkspaces\Models\ClientWorkspace;
use App\Domains\Notifications\Mail\ReportSummaryMail;
use App\Domains\Notifications\Mail\ScheduledReportMail;
use App\Domains\Notifications\Providers\LaravelMailProvider;
use App\Domains\Notifications\Support\MailGallery;
use App\Domains\Projects\Models\Project;
use App\Domains\Reports\Models\Report;
use App\Domains\Reports\Models\ReportShare;
use App\Domains\Reports\Services\ReportSummarySource;
use App\Domains\Reports\Services\ShareService;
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
use Mockery;
use Tests\TestCase;

/**
 * REPORT-MAIL-NOW-001 / REPORT-MAIL-SUMMARY-001 — «إرسال بالبريد» sends the report now, once, in the summaries' layout for its period
 * and objective, with a button to the link the sender picked: to members AND to outside addresses, who hold no account. What the
 * link withholds the message withholds; an internal report reaches members only; no link is created or changed by a send.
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
            'period_start' => now()->subDays(6)->toDateString(), 'period_end' => now()->toDateString(),
            'data' => ['currency' => 'SAR', 'kpis' => ['conversions' => 12], 'reported' => ['conversions' => true]],
        ]);
    }

    /** The project summary the period would build: the gallery's own digest fixture, so the test reads the real model and template path. */
    private function digestHasFigures(bool $sendable = true): void
    {
        $payload = MailGallery::operationalDigest();
        $payload['projects'][0]['project_id'] = (string) $this->project->id;
        $source = Mockery::mock(ReportSummarySource::class);
        $source->shouldReceive('range')->andReturn($sendable ? ['sendable' => true] + $payload : ['sendable' => false, 'reason' => 'no_delivery', 'projects' => []]);
        $this->app->instance(ReportSummarySource::class, $source);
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

    /** @return array{0: ReportShare, 1: string} the link and its address */
    private function link(array $opts = [], ?Report $report = null): array
    {
        [$share, $raw] = app(ShareService::class)->create($report ?? $this->report, $opts, (int) $this->owner->getKey());

        return [$share, ShareService::urlFor($raw)];
    }

    private function url(string $tail = ''): string
    {
        return "/api/v1/projects/{$this->project->id}/reports/{$this->report->id}/mail{$tail}";
    }

    public function test_the_options_list_the_members_and_the_open_links_and_allow_outside_addresses(): void
    {
        $this->member('staff@a.test');
        [$share] = $this->link();
        [$paused] = $this->link();
        $paused->forceFill(['paused_at' => now()])->save();
        DB::table('report_share_client_marks')->insert(['share_id' => $share->id, 'tenant_id' => $this->tenant->id, 'marked_by' => $this->owner->id, 'marked_at' => now()]);
        Sanctum::actingAs($this->owner);

        $res = $this->getJson($this->url())->assertOk();
        $this->assertContains('staff@a.test', array_column($res->json('data.members'), 'email'));
        $this->assertTrue($res->json('data.mail_ready'));
        $this->assertTrue($res->json('data.outside_allowed'), 'a client report may reach an outside address');
        $links = collect($res->json('data.links'))->keyBy('id');
        $this->assertTrue($links[(string) $share->id]['available']);
        $this->assertTrue($links[(string) $share->id]['with_client']);
        $this->assertFalse($links->has((string) $paused->id), 'a paused link is not offered');

        $this->report->forceFill(['audience' => 'internal'])->save();
        $this->assertFalse($this->getJson($this->url())->assertOk()->json('data.outside_allowed'), 'an internal report reaches members only');
    }

    public function test_a_member_and_an_outsider_both_receive_the_summary_with_the_chosen_link_and_no_link_is_created(): void
    {
        $this->digestHasFigures();
        $this->member('staff@a.test');
        [$share, $address] = $this->link();
        $before = ReportShare::withoutGlobalScopes()->count();
        Sanctum::actingAs($this->owner);

        $res = $this->postJson($this->url(), ['recipients' => ['Staff@A.test', 'client@ext.test'], 'share_id' => (string) $share->id])->assertOk();
        $results = collect($res->json('data.results'))->keyBy('email');

        $this->assertSame('sending', $results['staff@a.test']['state']);
        $this->assertSame('sending', $results['client@ext.test']['state'], 'an outside address receives it: the client holds no account');
        Mail::assertSent(ReportSummaryMail::class, 2);
        Mail::assertSent(ReportSummaryMail::class, fn (ReportSummaryMail $m): bool => $m->hasTo('client@ext.test') && $m->reportUrl === $address && $m->external);
        Mail::assertSent(ReportSummaryMail::class, fn (ReportSummaryMail $m): bool => $m->hasTo('staff@a.test') && $m->reportUrl === $address);
        Mail::assertNotSent(ScheduledReportMail::class);
        $this->assertSame($before, ReportShare::withoutGlobalScopes()->count(), 'a send creates no link');
        $this->assertSame(2, DB::table('report_deliveries')->where('report_id', $this->report->id)->whereNotNull('mail_dedup_key')->count(), 'each delivery carries its ledger key, so the scheduled run never mails it again');
    }

    public function test_the_message_is_outputs_only_and_withholds_what_the_link_withholds(): void
    {
        $this->digestHasFigures();
        [$share] = $this->link(['hide_spend' => true]);
        Sanctum::actingAs($this->owner);

        $this->postJson($this->url(), ['recipients' => ['client@ext.test'], 'share_id' => (string) $share->id])->assertOk();

        Mail::assertSent(ReportSummaryMail::class, function (ReportSummaryMail $m): bool {
            $keys = array_column((array) $m->model['kpis'], 'key');
            foreach ((array) $m->model['groups'] as $g) {
                $keys = array_merge($keys, array_column((array) $g['kpis'], 'key'));
                foreach ((array) $g['platforms'] as $pf) {
                    $keys = array_merge($keys, array_column((array) $pf['figures'], 'key'));
                }
            }

            return ! in_array('spend', $keys, true) && ! in_array('roas', $keys, true)
                && $m->model['budget'] === null && $m->model['actions'] === [] && $m->model['linking'] === []
                && array_filter((array) $m->model['links']) === [];
        });
    }

    public function test_an_internal_report_a_paused_link_and_another_reports_link_are_refused(): void
    {
        $this->digestHasFigures();
        [$share] = $this->link();
        Sanctum::actingAs($this->owner);

        $this->report->forceFill(['audience' => 'internal'])->save();
        $this->postJson($this->url(), ['recipients' => ['client@ext.test'], 'share_id' => (string) $share->id])->assertStatus(422);
        $this->report->forceFill(['audience' => 'client'])->save();

        $share->forceFill(['paused_at' => now()])->save();
        $this->postJson($this->url(), ['recipients' => ['client@ext.test'], 'share_id' => (string) $share->id])->assertStatus(422);

        $other = Report::create(['tenant_id' => $this->tenant->id, 'project_id' => $this->project->id, 'name' => 'آخر', 'type' => 'executive', 'status' => 'completed', 'audience' => 'client', 'generated_at' => now()]);
        [$foreign] = $this->link([], $other);
        $this->postJson($this->url(), ['recipients' => ['client@ext.test'], 'share_id' => (string) $foreign->id])->assertStatus(404);
        Mail::assertNothingSent();
    }

    public function test_a_period_with_nothing_to_report_sends_nothing_and_says_why(): void
    {
        $this->digestHasFigures(sendable: false);
        [$share] = $this->link();
        Sanctum::actingAs($this->owner);

        $res = $this->postJson($this->url(), ['recipients' => ['client@ext.test'], 'share_id' => (string) $share->id])->assertOk();
        $this->assertSame('refused', $res->json('data.results.0.state'));
        $this->assertSame('no_delivery', $res->json('data.results.0.reason'));
        Mail::assertNothingSent();
    }

    public function test_a_report_is_sent_only_through_its_own_project_and_a_bad_address_is_refused(): void
    {
        [$share] = $this->link();
        Sanctum::actingAs($this->owner);
        $this->postJson($this->url(), ['recipients' => ['not-an-address'], 'share_id' => (string) $share->id])->assertStatus(422);
        $this->postJson($this->url(), ['recipients' => ['owner@a.test']])->assertStatus(422);

        $other = Project::create(['tenant_id' => $this->tenant->id, 'client_workspace_id' => $this->project->client_workspace_id, 'name' => 'Other', 'status' => 'active']);
        $status = $this->postJson("/api/v1/projects/{$other->id}/reports/{$this->report->id}/mail", ['recipients' => ['owner@a.test'], 'share_id' => (string) $share->id])->status();
        $this->assertContains($status, [403, 404], 'a report is sent only through its own project');
        Mail::assertNothingSent();
    }
}
