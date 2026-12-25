<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domains\Access\Models\Permission;
use App\Domains\Access\Models\Role;
use App\Domains\ClientWorkspaces\Models\ClientWorkspace;
use App\Domains\Notifications\Mail\ReportSummaryMail;
use App\Domains\Notifications\Providers\LaravelMailProvider;
use App\Domains\Notifications\Support\MailGallery;
use App\Domains\Projects\Models\Project;
use App\Domains\Reports\Models\Report;
use App\Domains\Reports\Models\ReportMailSchedule;
use App\Domains\Reports\Models\ReportShare;
use App\Domains\Reports\Services\ReportMailScheduleRunner;
use App\Domains\Reports\Services\ReportSummarySource;
use App\Domains\Reports\Services\ShareService;
use App\Domains\Reports\Support\ReportMailCadence;
use App\Domains\Tenancy\Actions\GrantMembership;
use App\Domains\Tenancy\DTOs\MembershipGrant;
use App\Domains\Tenancy\Enums\Portal;
use App\Domains\Tenancy\Models\Tenant;
use App\Models\User;
use Database\Seeders\PermissionSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Str;
use Laravel\Sanctum\Sanctum;
use Mockery;
use Tests\TestCase;

/**
 * REPORT-MAIL-SCHEDULE-001 — a report's summary on a rhythm (yesterday / the last 7 complete days / the last month, at 08:00 Riyadh),
 * to the addresses chosen, outside ones included, with a button to one LIVE link of the report; each address once per period.
 */
final class ReportMailScheduleTest extends TestCase
{
    use RefreshDatabase;

    private Tenant $tenant;

    private Project $project;

    private User $owner;

    private Report $report;

    /** @var list<array{0: Carbon, 1: Carbon, 2: string}> the windows the summary was asked for */
    private array $asked = [];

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
        $this->owner = User::create(['name' => 'Owner', 'email' => 'owner@a.test', 'password' => Hash::make('secret1234'), 'email_verified_at' => now()]);
        app(GrantMembership::class)->execute(new MembershipGrant(user: $this->owner, tenant: $this->tenant, portal: Portal::App, role: 'member', projectScopeIds: [(string) $this->project->id]));
        $this->owner->roles()->syncWithoutDetaching([$role->id]);
        $this->report = Report::create([
            'tenant_id' => $this->tenant->id, 'project_id' => $this->project->id, 'name' => 'تقرير المتجر', 'type' => 'executive',
            'status' => 'completed', 'audience' => 'client', 'generated_at' => now(),
            'data' => ['currency' => 'SAR', 'kpis' => ['conversions' => 12], 'reported' => ['conversions' => true]],
        ]);

        $payload = MailGallery::operationalDigest();
        $payload['projects'][0]['project_id'] = (string) $this->project->id;
        $source = Mockery::mock(ReportSummarySource::class);
        $source->shouldReceive('range')->andReturnUsing(function ($reader, $tenant, $ids, Carbon $from, Carbon $to, string $kind) use ($payload): array {
            $this->asked[] = [$from, $to, $kind];

            return ['sendable' => true] + $payload;
        });
        $this->app->instance(ReportSummarySource::class, $source);
    }

    /** @return array{0: ReportShare, 1: string} */
    private function link(bool $live = true): array
    {
        $opts = $live ? ['mode' => 'live', 'scope' => ['project_id' => (string) $this->project->id]] : [];
        [$share, $raw] = app(ShareService::class)->create($this->report, $opts, (int) $this->owner->getKey());

        return [$share, ShareService::urlFor($raw)];
    }

    private function url(string $tail = ''): string
    {
        return "/api/v1/projects/{$this->project->id}/reports/{$this->report->id}/mail{$tail}";
    }

    public function test_a_weekly_rhythm_to_an_outside_address_is_saved_for_the_next_8am_on_its_day_and_listed(): void
    {
        Carbon::setTestNow(Carbon::parse('2026-12-25 06:00:00', 'UTC')); // Friday 09:00 Riyadh
        [$share] = $this->link();
        Sanctum::actingAs($this->owner);

        $res = $this->postJson($this->url('/schedules'), ['recipients' => ['Client@Ext.test'], 'share_id' => (string) $share->id, 'cadence' => 'weekly', 'weekday' => 0])->assertCreated();
        // Sunday 27 December, 08:00 Riyadh = 05:00 UTC.
        $this->assertSame('2026-12-27T05:00:00+00:00', $res->json('data.next_run_at'));
        $this->assertSame(['client@ext.test'], $res->json('data.recipients'));

        $listed = $this->getJson($this->url())->assertOk()->json('data.schedules');
        $this->assertCount(1, $listed);
        $this->assertSame('weekly', $listed[0]['cadence']);
        Carbon::setTestNow();
    }

    public function test_a_rhythm_needs_a_live_open_link_and_an_internal_report_takes_members_only(): void
    {
        [$snapshot] = $this->link(live: false);
        [$live] = $this->link();
        Sanctum::actingAs($this->owner);

        $this->postJson($this->url('/schedules'), ['recipients' => ['client@ext.test'], 'share_id' => (string) $snapshot->id, 'cadence' => 'daily'])->assertStatus(422);
        $this->postJson($this->url('/schedules'), ['recipients' => ['client@ext.test'], 'share_id' => (string) $live->id, 'cadence' => 'weekly'])->assertStatus(422); // no weekday
        $live->forceFill(['paused_at' => now()])->save();
        $this->postJson($this->url('/schedules'), ['recipients' => ['client@ext.test'], 'share_id' => (string) $live->id, 'cadence' => 'daily'])->assertStatus(422);
        $live->forceFill(['paused_at' => null])->save();
        $this->report->forceFill(['audience' => 'internal'])->save();
        $this->postJson($this->url('/schedules'), ['recipients' => ['client@ext.test'], 'share_id' => (string) $live->id, 'cadence' => 'daily'])->assertStatus(422);
        $this->assertSame(0, ReportMailSchedule::query()->count());
    }

    public function test_a_due_weekly_rhythm_sends_the_last_seven_complete_days_once_and_moves_on_a_week(): void
    {
        [$share, $address] = $this->link();
        $schedule = ReportMailSchedule::query()->create([
            'tenant_id' => $this->tenant->id, 'project_id' => $this->project->id, 'report_id' => $this->report->id, 'share_id' => $share->id,
            'recipients' => ['client@ext.test'], 'cadence' => 'weekly', 'weekday' => 0, 'locale' => 'ar',
            'created_by' => $this->owner->id, 'active' => true, 'next_run_at' => Carbon::parse('2026-12-27 05:00:00', 'UTC'),
        ]);
        $now = Carbon::parse('2026-12-27 05:02:00', 'UTC');

        $this->assertSame(1, app(ReportMailScheduleRunner::class)->runDue($now));

        // Sunday 27 Dec: the seven days 20–26 December, as a weekly summary.
        $this->assertSame(['2026-12-20', '2026-12-26', 'weekly'], [$this->asked[0][0]->toDateString(), $this->asked[0][1]->toDateString(), $this->asked[0][2]]);
        Mail::assertSent(ReportSummaryMail::class, fn (ReportSummaryMail $m): bool => $m->hasTo('client@ext.test') && $m->reportUrl === $address
            && $m->external && str_contains($m->reportTitle, ': الأسبوع الماضي'));
        $schedule->refresh();
        $this->assertSame('2027-01-03 05:00:00', $schedule->next_run_at?->setTimezone('UTC')->format('Y-m-d H:i:s'));
        $this->assertSame('sent', $schedule->last_result['state'] ?? null);

        // The same period run again (a retried run) sends nothing more and writes no second delivery.
        DB::table('report_mail_schedules')->where('id', $schedule->id)->update(['next_run_at' => $now->copy()->subMinute()]);
        app(ReportMailScheduleRunner::class)->runDue($now);
        Mail::assertSent(ReportSummaryMail::class, 1);
        $this->assertSame(1, DB::table('report_deliveries')->where('report_id', $this->report->id)->count());
    }

    public function test_a_paused_link_skips_the_run_and_a_revoked_link_stops_the_rhythm(): void
    {
        [$share] = $this->link();
        $schedule = ReportMailSchedule::query()->create([
            'tenant_id' => $this->tenant->id, 'project_id' => $this->project->id, 'report_id' => $this->report->id, 'share_id' => $share->id,
            'recipients' => ['client@ext.test'], 'cadence' => 'daily', 'locale' => 'ar',
            'created_by' => $this->owner->id, 'active' => true, 'next_run_at' => Carbon::now()->subMinute(),
        ]);

        $share->forceFill(['paused_at' => now()])->save();
        app(ReportMailScheduleRunner::class)->runDue();
        $schedule->refresh();
        $this->assertTrue($schedule->active);
        $this->assertSame(['skipped', 'link_inactive'], [$schedule->last_result['state'] ?? null, $schedule->last_result['reason'] ?? null]);
        Mail::assertNothingSent();

        $share->forceFill(['paused_at' => null, 'revoked_at' => now()])->save();
        DB::table('report_mail_schedules')->where('id', $schedule->id)->update(['next_run_at' => Carbon::now()->subMinute()]);
        app(ReportMailScheduleRunner::class)->runDue();
        $schedule->refresh();
        $this->assertFalse($schedule->active);
        $this->assertSame('link_gone', $schedule->last_result['reason'] ?? null);
        Mail::assertNothingSent();
    }

    public function test_a_rhythm_is_stopped_from_its_own_report_only(): void
    {
        [$share] = $this->link();
        Sanctum::actingAs($this->owner);
        $id = $this->postJson($this->url('/schedules'), ['recipients' => ['client@ext.test'], 'share_id' => (string) $share->id, 'cadence' => 'monthly'])->assertCreated()->json('data.id');

        $other = Report::create(['tenant_id' => $this->tenant->id, 'project_id' => $this->project->id, 'name' => 'آخر', 'type' => 'executive', 'status' => 'completed', 'audience' => 'client', 'generated_at' => now()]);
        $this->deleteJson("/api/v1/projects/{$this->project->id}/reports/{$other->id}/mail/schedules/{$id}")->assertStatus(404);
        $this->deleteJson($this->url("/schedules/{$id}"))->assertOk();
        $this->assertSame(0, ReportMailSchedule::query()->count());
    }

    public function test_the_rhythms_measure_whole_days_on_riyadhs_clock(): void
    {
        $now = Carbon::parse('2026-12-01 05:00:00', 'UTC'); // Tuesday 1 December, 08:00 Riyadh
        [$f, $t] = ReportMailCadence::window('daily', $now);
        $this->assertSame(['2026-11-30', '2026-11-30'], [$f->toDateString(), $t->toDateString()]);
        [$f, $t] = ReportMailCadence::window('monthly', $now);
        $this->assertSame(['2026-11-01', '2026-11-30'], [$f->toDateString(), $t->toDateString()]);
        // 23:30 UTC on 30 Nov is already 1 December in Riyadh: the monthly run still reads November.
        [$f, $t] = ReportMailCadence::window('monthly', Carbon::parse('2026-11-30 23:30:00', 'UTC'));
        $this->assertSame(['2026-11-01', '2026-11-30'], [$f->toDateString(), $t->toDateString()]);

        $this->assertSame('2026-12-02 05:00:00', ReportMailCadence::next('daily', null, $now)->format('Y-m-d H:i:s'));
        $this->assertSame('2027-01-01 05:00:00', ReportMailCadence::next('monthly', null, $now)->format('Y-m-d H:i:s'));
        $this->assertSame('2026-12-01 05:00:00', ReportMailCadence::next('monthly', null, Carbon::parse('2026-11-30 12:00:00', 'UTC'))->format('Y-m-d H:i:s'));
        $this->assertSame('2026-12-06 05:00:00', ReportMailCadence::next('weekly', 0, $now)->format('Y-m-d H:i:s'));
    }
}
