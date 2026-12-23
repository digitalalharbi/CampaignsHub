<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domains\Access\Models\Permission;
use App\Domains\Access\Models\Role;
use App\Domains\ClientWorkspaces\Models\ClientWorkspace;
use App\Domains\Funding\Models\ProjectFunding;
use App\Domains\Funding\Services\FundingNotifier;
use App\Domains\Integrations\Models\ExternalAccount;
use App\Domains\Integrations\Models\IntegrationCredential;
use App\Domains\Integrations\Models\ProjectIntegrationBinding;
use App\Domains\Integrations\Models\ProviderConnection;
use App\Domains\Metrics\Models\DailyMetric;
use App\Domains\Notifications\Control\WorkspaceReplyTo;
use App\Domains\Notifications\Engine\Mail\EnvelopeMailer;
use App\Domains\Notifications\Mail\OperationalMail;
use App\Domains\Notifications\Providers\LaravelMailProvider;
use App\Domains\Notifications\Services\MailUnsubscribes;
use App\Domains\Projects\Models\Project;
use App\Domains\Tenancy\Context\TenantContext;
use App\Domains\Tenancy\Models\Tenant;
use App\Models\User;
use App\Support\ApprovedNotes;
use Database\Seeders\PermissionSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Mail\Events\MessageSending;
use Illuminate\Mail\Mailable;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Str;
use Symfony\Component\Mime\Address;
use Symfony\Component\Mime\Email;
use Tests\TestCase;

/**
 * FINANCE-CHASE-001, QUIET-7D-BUDGET-001, MAIL-REPLY-WORKSPACE-001 — Owner 2026-12-02.
 *
 * The campaigns are launched on the project managers' email approval and finance records the budget afterwards — or forgets.
 * While money goes out TODAY past the recorded budget (or with none), finance is told «مهم: أضف ميزانية للعميل …» every two hours,
 * the workspace administrator copied, until the amount is recorded or the spend stops. A project quiet for seven days is told
 * nothing. A member's mail answers to the workspace administrator, never to the platform's info@ mailbox.
 */
final class FinanceChaseTest extends TestCase
{
    use RefreshDatabase;

    private Tenant $tenant;

    private User $finance;

    private User $admin;

    private string $account;

    protected function setUp(): void
    {
        parent::setUp();
        $this->travelTo(Carbon::parse('2026-12-02 10:00', 'Asia/Riyadh'));
        $this->seed(PermissionSeeder::class);
        $this->tenant = Tenant::create(['name' => 'Agency', 'slug' => 'agency-'.uniqid(), 'status' => 'active',
            'account_type' => 'agency', 'onboarding_step' => 'done', 'onboarding_completed_at' => now()]);
        app(TenantContext::class)->setTenantId((string) $this->tenant->id);

        $owner = Role::create(['tenant_id' => $this->tenant->id, 'name' => 'Owner', 'slug' => 'tenant-owner']);
        $owner->givePermissionTo(...Permission::pluck('key')->all());
        $this->admin = $this->person('admin@agency.test', $owner);

        $fin = Role::create(['tenant_id' => $this->tenant->id, 'name' => 'Finance', 'slug' => 'finance']);
        $fin->givePermissionTo(...Permission::query()->whereIn('key', ['funding.manage', 'funding.view', 'clients.view', 'clients.view_all', 'clients.create', 'projects.view.all'])->pluck('key')->all());
        $this->finance = $this->person('finance@agency.test', $fin);
        $this->account = (string) Str::uuid();
        $this->holdingTenant((string) $this->tenant->id);
    }

    private function person(string $email, Role $role): User
    {
        $user = User::create(['name' => Str::before($email, '@'), 'email' => $email, 'password' => Hash::make('secret1234'), 'email_verified_at' => now()]);
        $this->grantMembership($user, $this->tenant);
        $user->assignRole($role);

        return $user;
    }

    private function project(string $client = 'Fursato'): Project
    {
        $c = ClientWorkspace::create(['tenant_id' => $this->tenant->id, 'name' => $client, 'slug' => Str::slug($client).'-'.uniqid(),
            'mode' => 'managed', 'status' => 'active', 'client_status' => 'active']);

        return Project::create(['tenant_id' => $this->tenant->id, 'client_workspace_id' => $c->id, 'name' => $client.' campaign', 'status' => 'active']);
    }

    private function day(int $ago): string
    {
        return Carbon::today('Asia/Riyadh')->subDays($ago)->toDateString();
    }

    private function spend(Project $project, int $ago, float $amount, ?string $account = null): void
    {
        DailyMetric::query()->updateOrCreate(
            ['project_id' => $project->id, 'external_account_id' => $account ?? $this->account, 'external_campaign_id' => $account ?? $this->account,
                'metric_key' => 'spend', 'metric_date' => $this->day($ago), 'attribution_window' => 'default'],
            ['tenant_id' => $this->tenant->id, 'provider' => 'snapchat', 'value' => $amount, 'original_amount' => $amount, 'original_currency' => 'SAR', 'project_currency' => 'SAR'],
        );
    }

    private function add(Project $project, float $amount, int $ago = 0): void
    {
        $this->actingAs($this->finance, 'sanctum')->postJson('/api/v1/funding/payments', [
            'client_workspace_id' => $project->client_workspace_id, 'project_id' => $project->id,
            'amount' => $amount, 'paid_on' => $this->day($ago), 'idempotency_key' => (string) Str::uuid(),
        ])->assertCreated();
        $this->holdingTenant((string) $this->tenant->id);
    }

    private function sweep(): void
    {
        $this->artisan('funding:refresh')->assertSuccessful();
        $this->holdingTenant((string) $this->tenant->id);
    }

    private function mailOn(): void
    {
        Mail::fake();
        config(['mail.default' => 'smtp', 'mail.mailers.smtp.host' => 'smtp.provider.test', 'mail.mailers.smtp.username' => 'operator-login',
            'providers.channels.email' => LaravelMailProvider::class]);
    }

    /** @return list<string> */
    private function bell(User $user, string $entity, bool $openOnly = false): array
    {
        return DB::table('app_notifications')->where('user_id', $user->id)->where('entity_type', $entity)
            ->when($openOnly, static fn ($q) => $q->whereNull('resolved_at'))->orderBy('created_at')->pluck('message_ar')->all();
    }

    public function test_finance_is_chased_every_two_hours_while_spend_grows_past_the_budget_with_the_administrator_copied(): void
    {
        $this->mailOn();
        $p = $this->project('Fursato');
        $this->add($p, 1_000, 5);
        $this->spend($p, 2, 900);
        $this->spend($p, 0, 200);   // 100 past the budget, money out today

        $this->sweep();

        $chase = DB::table('app_notifications')->where('user_id', $this->finance->id)->where('entity_type', 'funding:chase')->first();
        $this->assertNotNull($chase, 'finance is chased');
        $this->assertSame('مهم: أضف ميزانية للعميل Fursato — مشروع Fursato campaign', $chase->title_ar);
        $this->assertSame('critical', $chase->severity);
        $this->assertSame('/budgets?project='.$p->id.'&add=1', $chase->action_url);
        $this->assertStringContainsString('إنفاق اليوم حتى الآن 200 ر.س', (string) $chase->message_ar);
        $this->assertStringContainsString('المتبقي −100 ر.س', (string) $chase->message_ar);
        $this->assertStringContainsString('التذكير رقم 1', (string) $chase->message_ar);
        $this->assertStringContainsString('من مهام المالية', (string) $chase->message_ar);
        // MAIL-CC-PRIVATE-001 — the manager follows on his own copy, which says who it went to.
        $own = $this->bell($this->admin, 'funding:chase');
        $this->assertCount(1, $own, 'the manager receives his own copy');
        $this->assertStringContainsString('أُرسل للمالية: finance@agency.test', $own[0]);
        $this->assertStringNotContainsString('أُرسل للمالية', (string) $chase->message_ar);
        $this->assertSame([], $this->bell($this->finance, 'funding:over_running'), 'finance hears the chase alone, not a second strict notice');
        $this->assertNotSame([], $this->bell($this->admin, 'funding:over_running'), 'the administrator keeps the strict notice');

        Mail::assertSent(OperationalMail::class, function (OperationalMail $m): bool {
            if (! $m->hasTo('finance@agency.test')) {
                return false;
            }
            $this->assertSame(['admin@agency.test'], $m->copyTo);
            $this->assertTrue($m->hasCc('admin@agency.test'));
            $this->assertSame('1', $m->headers()->text[EnvelopeMailer::HEADER] ?? null, 'the Cc is shown, delivered to finance alone');
            $this->assertSame('كامبينز هَب — مهم: أضف ميزانية للعميل Fursato — مشروع Fursato campaign', $m->envelope()->subject);
            $this->assertSame('أضف الميزانية الآن', $m->action);

            return true;
        });

        // The same run again, and two hours later with nothing more spent: no second reminder.
        $this->sweep();
        $this->travel(2)->hours();
        $this->sweep();
        $this->assertCount(1, $this->bell($this->finance, 'funding:chase'));

        // More money went out: the second reminder, counting from the first.
        $this->spend($p, 0, 300);
        $this->sweep();
        $all = $this->bell($this->finance, 'funding:chase');
        $this->assertCount(2, $all);
        $this->assertStringContainsString('التذكير رقم 2', $all[1]);
        $this->assertStringContainsString('زاد الإنفاق منذ أول تذكير 100 ر.س', $all[1]);
        $this->assertCount(1, $this->bell($this->finance, 'funding:chase', true), 'one live reminder in the bell');

        Mail::assertSent(OperationalMail::class, fn (OperationalMail $m): bool => $m->hasTo('admin@agency.test')
            && $m->title === 'مهم: أضف ميزانية للعميل Fursato — مشروع Fursato campaign' && $m->copyTo === [] && ! isset($m->headers()->text[EnvelopeMailer::HEADER]));

        // Finance records the renewal: the chase ends and its bell entry is resolved — and finance is mailed nothing more.
        $this->add($p, 2_000);
        $mailedBefore = Mail::sent(OperationalMail::class, fn (OperationalMail $m): bool => $m->hasTo('finance@agency.test'))->count();
        $this->assertSame([], $this->bell($this->finance, 'funding:chase', true));
        $this->sweep();
        $this->travel(2)->hours();
        $this->spend($p, 0, 350);
        $this->sweep();
        $this->travel(2)->hours();
        $this->sweep();
        $this->assertCount(2, $this->bell($this->finance, 'funding:chase'), 'money left again: nobody is chased');
        $this->assertSame($mailedBefore, Mail::sent(OperationalMail::class, fn (OperationalMail $m): bool => $m->hasTo('finance@agency.test'))->count(),
            'once finance records the budget, no alert reaches finance');
    }

    /**
     * UNSUBSCRIBE-MANDATORY-001 — Owner 2026-12-02 pressed «إلغاء الاشتراك» on a budget mail. Leaving «تنبيهات ميزانية المشروع»
     * from a link stops the ordinary budget notices; it must not stop the mandatory chase, and the chase offers no way out.
     * Before: the worker read only the kind (`project_budget`), so an earlier click silenced the reminder entirely.
     */
    public function test_a_finance_member_who_left_budget_notices_by_link_is_still_chased_with_no_way_out(): void
    {
        $this->mailOn();
        $links = app(MailUnsubscribes::class);
        $url = (string) $links->url((string) $this->tenant->id, 'finance@agency.test', 'project_budget', (int) $this->finance->id);
        $links->leave((array) $links->read(basename((string) parse_url($url, PHP_URL_PATH))));
        $this->assertTrue($links->hasLeft((string) $this->tenant->id, 'finance@agency.test', 'project_budget'));

        $p = $this->project('1kcoffee');
        $this->add($p, 1_000, 5);
        $this->spend($p, 2, 900);
        $this->spend($p, 0, 200);
        $this->sweep();

        Mail::assertSent(OperationalMail::class, function (OperationalMail $m): bool {
            if (! $m->hasTo('finance@agency.test') || ! str_contains((string) $m->envelope()->subject, 'أضف ميزانية')) {
                return false;
            }
            $this->assertNull($m->unsubscribeUrl, 'a mandatory reminder carries no unsubscribe link or header');
            // No RFC 8058 header; the shown-Cc marker (MAIL-CC-PRIVATE-001) is internal and stripped before sending.
            $this->assertArrayNotHasKey('List-Unsubscribe', $m->headers()->text);
            $this->assertArrayNotHasKey('List-Unsubscribe-Post', $m->headers()->text);

            return true;
        });
        $row = DB::table('mail_deliveries')->where('recipient', 'finance@agency.test')->where('mandatory', true)->first();
        $this->assertNotNull($row, 'the chase is recorded as mandatory');
        $this->assertNotContains((string) $row->status, ['unsubscribed', 'suppressed']);
    }

    /**
     * FINANCE-CHASE-DAY-001 — Fursato, 2026-12-02: 68.96 ر.س left of 6,708 at about 200 a day, campaigns stopped since the 30th, to
     * be relaunched on the project managers' approval. Its first riyal spent reaches finance; a budget with days of money left does not.
     */
    public function test_a_relaunch_on_a_budget_that_does_not_cover_a_day_of_spend_is_chased_with_its_first_riyal(): void
    {
        $p = $this->project('Fursato');
        $this->add($p, 6_708, 20);
        foreach (range(3, 9) as $ago) {
            $this->spend($p, $ago, 948.43);   // 6,639.01 over seven days, about 948 a day, then stopped
        }
        $this->sweep();
        $this->assertSame([], $this->bell($this->finance, 'funding:chase'), 'stopped: nothing spent today');

        $this->spend($p, 0, 20);   // relaunched: 48.99 left, under one day of spend
        $this->sweep();
        $n = $this->bell($this->finance, 'funding:chase');
        $this->assertCount(1, $n);
        $this->assertStringContainsString('ما يكفي يوم صرف', $n[0]);
        $this->assertStringContainsString('المتبقي 49 ر.س', $n[0]);

        $healthy = $this->project('Karam');
        $this->add($healthy, 50_000, 20);
        $this->spend($healthy, 2, 700, (string) Str::uuid());
        $this->spend($healthy, 0, 300, (string) Str::uuid());
        $this->sweep();
        $this->assertSame(0, DB::table('app_notifications')->where('project_id', $healthy->id)->where('entity_type', 'funding:chase')->count(), 'days of money left: no chase');
    }

    public function test_no_reminder_outside_its_hours_or_when_nothing_went_out_today(): void
    {
        $p = $this->project('Qutoof');
        $this->add($p, 1_000, 5);
        $this->spend($p, 1, 1_200);   // over, but nothing spent today

        $this->sweep();
        $this->assertSame([], $this->bell($this->finance, 'funding:chase'));

        $this->travelTo(Carbon::parse('2026-12-02 23:10', 'Asia/Riyadh'));
        $this->spend($p, 0, 50);
        $this->sweep();
        $this->assertSame([], $this->bell($this->finance, 'funding:chase'), 'not at night');

        $this->travelTo(Carbon::parse('2026-12-03 08:20', 'Asia/Riyadh'));
        $this->spend($p, 0, 40);
        $this->sweep();
        $this->assertCount(1, $this->bell($this->finance, 'funding:chase'), 'the morning reminder');
    }

    public function test_a_project_spending_today_with_no_budget_at_all_is_chased_to_add_one(): void
    {
        $p = $this->project('1kcoffee');
        $credential = IntegrationCredential::create(['provider' => 'snapchat', 'credential_scope' => 'project_only', 'credential_type' => 'oauth', 'status' => 'active', 'encrypted_payload' => 't']);
        $conn = ProviderConnection::withoutGlobalScopes()->create(['tenant_id' => $this->tenant->id, 'credential_id' => $credential->id,
            'provider' => 'snapchat', 'connection_name' => 'S', 'status' => 'connected']);
        $account = ExternalAccount::withoutGlobalScopes()->create(['tenant_id' => $this->tenant->id, 'provider_connection_id' => $conn->id,
            'provider' => 'snapchat', 'account_type' => 'ad_account', 'external_id' => 'acc-1k', 'name' => 'Snap 1k', 'currency' => 'SAR']);
        ProjectIntegrationBinding::create(['tenant_id' => $this->tenant->id, 'project_id' => $p->id, 'client_workspace_id' => $p->client_workspace_id,
            'external_account_id' => $account->id, 'provider' => 'snapchat', 'purpose' => 'advertising', 'is_active' => true]);
        $this->spend($p, 0, 73.5, (string) $account->id);

        $this->assertSame(2, app(FundingNotifier::class)->chaseUnfunded((string) $this->tenant->id), 'finance, and the manager on his own copy');
        $this->holdingTenant((string) $this->tenant->id);

        $n = DB::table('app_notifications')->where('user_id', $this->finance->id)->where('entity_type', 'funding:chase')->first();
        $this->assertNotNull($n);
        $this->assertSame('مهم: أضف ميزانية للعميل 1kcoffee — مشروع 1kcoffee campaign', $n->title_ar);
        $this->assertSame('/budgets?add=1', $n->action_url);
        $this->assertStringContainsString('لا توجد ميزانية مسجّلة', (string) $n->message_ar);
        $this->assertSame(0, app(FundingNotifier::class)->chaseUnfunded((string) $this->tenant->id), 'not again inside two hours');
    }

    /**
     * A project whose spend is read through a bound ad account (the unfunded paths read bound accounts only).
     *
     * @return array{0: Project, 1: string}
     */
    private function boundProject(string $client): array
    {
        $p = $this->project($client);
        $credential = IntegrationCredential::create(['provider' => 'snapchat', 'credential_scope' => 'project_only', 'credential_type' => 'oauth', 'status' => 'active', 'encrypted_payload' => 't']);
        $conn = ProviderConnection::withoutGlobalScopes()->create(['tenant_id' => $this->tenant->id, 'credential_id' => $credential->id,
            'provider' => 'snapchat', 'connection_name' => 'S', 'status' => 'connected']);
        $account = ExternalAccount::withoutGlobalScopes()->create(['tenant_id' => $this->tenant->id, 'provider_connection_id' => $conn->id,
            'provider' => 'snapchat', 'account_type' => 'ad_account', 'external_id' => 'acc-'.Str::random(6), 'name' => 'Snap '.$client, 'currency' => 'SAR']);
        ProjectIntegrationBinding::create(['tenant_id' => $this->tenant->id, 'project_id' => $p->id, 'client_workspace_id' => $p->client_workspace_id,
            'external_account_id' => $account->id, 'provider' => 'snapchat', 'purpose' => 'advertising', 'is_active' => true]);

        return [$p, (string) $account->id];
    }

    private function at(string $riyadh): void
    {
        $this->travelTo(Carbon::parse($riyadh, 'Asia/Riyadh'));
    }

    /**
     * NO-BUDGET-REMINDER-CAP-001 — Owner 2026-12-04: «اجعل له حد ثلاث تذكيرات، ثم اليوم التالي مرة، وبعدها لا تذكر … اجعل منطق التذكير
     * صرف اليوم الحالي، حملة تزيد لو دولار واحد إذا شغّالة». Spending with no budget at all: three reminders on the first day while the
     * spend grows, one on the next day, then none — however long the spend goes on. A relaunch after a whole quiet week is new news.
     */
    public function test_a_project_spending_with_no_budget_is_reminded_three_times_then_once_the_next_day_then_never(): void
    {
        [$p, $account] = $this->boundProject('SADA');
        $notifier = app(FundingNotifier::class);
        $tenant = (string) $this->tenant->id;
        $toFinance = fn (): array => $this->bell($this->finance, 'funding:chase');

        foreach (['10:00' => 40, '12:00' => 90, '14:00' => 130, '16:00' => 180, '18:00' => 260] as $hour => $today) {
            $this->at('2026-12-02 '.$hour);
            $this->spend($p, 0, $today, $account);
            $notifier->chaseUnfunded($tenant);
            $this->holdingTenant($tenant);
        }
        $first = $toFinance();
        $this->assertCount(3, $first, 'three on the first day, however much more goes out');
        $this->assertStringContainsString('التذكير رقم 1 · بحد أقصى 3 تذكيرات اليوم', $first[0]);
        $this->assertStringContainsString('التذكير رقم 3', $first[2]);

        foreach (['10:00' => 30, '12:00' => 70, '14:00' => 120] as $hour => $today) {
            $this->at('2026-12-03 '.$hour);
            $this->spend($p, 0, $today, $account);
            $notifier->chaseUnfunded($tenant);
            $this->holdingTenant($tenant);
        }
        $all = $toFinance();
        $this->assertCount(4, $all, 'one on the next day');
        $this->assertStringContainsString('التذكير رقم 4 والأخير', $all[3]);
        $this->assertStringContainsString('لا يتكرر بعده', $all[3]);

        $this->at('2026-12-04 10:00');
        $this->spend($p, 0, 50, $account);
        $this->assertSame(0, $notifier->chaseUnfunded($tenant), 'then never, while the spend goes on');
        $this->holdingTenant($tenant);

        // Stopped from the 5th, relaunched on the 12th after a whole quiet week: a new episode, counted from one.
        $this->at('2026-12-12 10:00');
        $this->spend($p, 0, 25, $account);
        $notifier->chaseUnfunded($tenant);
        $this->holdingTenant($tenant);
        $again = $toFinance();
        $this->assertCount(5, $again);
        $this->assertStringContainsString('التذكير رقم 1 ·', $again[4]);
    }

    /** NO-BUDGET-REMINDER-CAP-001 — the same cap on a budget that is used up while its campaigns spend; an amount recorded starts afresh. */
    public function test_a_used_up_budget_is_reminded_three_times_then_once_the_next_day_and_a_new_amount_starts_afresh(): void
    {
        $p = $this->project('Fursato');
        $this->add($p, 1_000, 5);
        $this->spend($p, 2, 1_100);
        foreach (['10:00' => 50, '12:00' => 100, '14:00' => 150, '16:00' => 200] as $hour => $today) {
            $this->at('2026-12-02 '.$hour);
            $this->spend($p, 0, $today);
            $this->sweep();
        }
        $this->assertCount(3, $this->bell($this->finance, 'funding:chase'));

        foreach (['10:20' => 20, '12:20' => 60] as $hour => $today) {
            $this->at('2026-12-03 '.$hour);
            $this->spend($p, 0, $today);
            $this->sweep();
        }
        $all = $this->bell($this->finance, 'funding:chase');
        $this->assertCount(4, $all);
        $this->assertStringContainsString('والأخير', $all[3]);

        // Finance records an amount: a new cycle. Once the spend takes it past again, the reminders start from one.
        $this->add($p, 300);
        $this->at('2026-12-03 16:20');
        $this->spend($p, 0, 900);
        $this->sweep();
        $after = $this->bell($this->finance, 'funding:chase');
        $this->assertCount(5, $after);
        $this->assertStringContainsString('التذكير رقم 1 ·', $after[4]);
    }

    /**
     * NO-BUDGET-REMINDER-CAP-001 — Tamayoz, 2026-12-04: campaigns stopped four days earlier, no budget recorded, and «صرف بدون
     * ميزانية: Tamayoz» arrived every hour (51 mails since 1 December). It read the last seven days' spend, and its «once a day» was
     * the dispatcher's 60-minute window. A project that spends nothing today is told nothing about its budget, and the retired
     * daily notice is sent to nobody.
     */
    public function test_a_project_with_no_budget_that_stopped_spending_is_told_nothing(): void
    {
        [$p, $account] = $this->boundProject('Tamayoz');
        $this->spend($p, 4, 300, $account);   // the last spend, four days ago

        $this->at('2026-12-02 10:20');
        $this->sweep();
        $this->at('2026-12-02 11:20');
        $this->sweep();
        $this->at('2026-12-02 14:20');
        $this->sweep();

        $this->assertSame(0, DB::table('app_notifications')->where('project_id', $p->id)
            ->whereIn('entity_type', ['funding:unfunded', 'funding:chase'])->count());
    }

    public function test_a_budget_quiet_for_seven_days_is_told_nothing(): void
    {
        $p = $this->project('Experts');
        $this->add($p, 5_000, 20);
        $this->spend($p, 10, 5_000);   // used up ten days ago, nothing since

        $this->sweep();

        $this->assertSame(0, DB::table('app_notifications')->where('project_id', $p->id)->where('entity_type', 'like', 'funding:%')->where('entity_type', '!=', 'funding:added')->count());
        $this->assertSame(0, app(FundingNotifier::class)->evaluate(ProjectFunding::query()->where('project_id', $p->id)->firstOrFail()));
    }

    /**
     * MAIL-CC-PRIVATE-001 — Owner 2026-12-02 on the first 1kcoffee reminder: «أضاف CC لكل مدراء المساحة! … لكل مدير مساحة يوصله بشكل
     * مستقل بدون ما يطلع على باقي المدراء». Three managers, one finance member: each manager on his own copy naming nobody else;
     * finance's copy shows the workspace manager alone; no copy carries two addresses.
     */
    public function test_each_manager_receives_his_own_copy_and_finance_sees_only_the_workspace_manager(): void
    {
        $this->mailOn();
        $owner = Role::query()->where('tenant_id', $this->tenant->id)->where('slug', 'tenant-owner')->firstOrFail();
        $this->person('owner2@agency.test', $owner);
        $head = Role::create(['tenant_id' => $this->tenant->id, 'name' => 'Head of projects', 'slug' => 'projects-head']);
        $head->givePermissionTo(...Permission::pluck('key')->all());
        $this->person('head@agency.test', $head);
        // TEAM-ROLES-NAMED-001 — a role the workspace named itself, started from the head of projects, is a manager too.
        $named = Role::create(['tenant_id' => $this->tenant->id, 'name' => 'رئيس العمليات', 'slug' => 'ops-lead', 'based_on' => 'projects-head']);
        $named->givePermissionTo(...Permission::pluck('key')->all());
        $this->person('named@agency.test', $named);

        $p = $this->project('1kcoffee');
        $this->add($p, 3_899, 10);
        $this->spend($p, 2, 3_858);
        $this->spend($p, 0, 81);   // −40 ر.س, money out today

        $this->sweep();

        $chase = static fn (OperationalMail $m): bool => $m->title === 'مهم: أضف ميزانية للعميل 1kcoffee — مشروع 1kcoffee campaign';
        foreach (['admin@agency.test', 'owner2@agency.test', 'head@agency.test', 'named@agency.test'] as $manager) {
            Mail::assertSent(OperationalMail::class, fn (OperationalMail $m): bool => $chase($m) && $m->hasTo($manager) && $m->copyTo === [] && $m->envelope()->cc === []);
        }
        Mail::assertSent(OperationalMail::class, fn (OperationalMail $m): bool => $chase($m) && $m->hasTo('finance@agency.test') && $m->copyTo === ['admin@agency.test']);
        Mail::assertNotSent(OperationalMail::class, fn (OperationalMail $m): bool => $m->hasCc('owner2@agency.test') || $m->hasCc('head@agency.test') || $m->hasCc('named@agency.test'));
        Mail::assertNotSent(OperationalMail::class, fn (OperationalMail $m): bool => count($m->to) !== 1 || count($m->envelope()->cc) > 1);
    }

    /** MAIL-CC-PRIVATE-001 — a budget notice to an employee shows the manager the same way; every other manager reads his own. */
    public function test_a_budget_notice_to_an_employee_shows_the_workspace_manager_and_no_other(): void
    {
        $this->mailOn();
        $owner = Role::query()->where('tenant_id', $this->tenant->id)->where('slug', 'tenant-owner')->firstOrFail();
        $this->person('owner2@agency.test', $owner);
        $p = $this->project('Kaf');
        $this->add($p, 5_000, 10);
        $this->spend($p, 2, 4_950);   // running low by spend, nothing spent today: no chase

        $this->sweep();

        $notice = static fn (OperationalMail $m): bool => str_contains($m->title, 'Kaf') && ! str_contains($m->title, 'مهم: أضف');
        Mail::assertSent(OperationalMail::class, fn (OperationalMail $m): bool => $notice($m) && $m->hasTo('finance@agency.test') && $m->copyTo === ['admin@agency.test']);
        Mail::assertSent(OperationalMail::class, fn (OperationalMail $m): bool => $notice($m) && $m->hasTo('owner2@agency.test') && $m->copyTo === []);
        Mail::assertSent(OperationalMail::class, fn (OperationalMail $m): bool => $notice($m) && $m->hasTo('admin@agency.test') && $m->copyTo === []);
        Mail::assertNotSent(OperationalMail::class, fn (OperationalMail $m): bool => $m->hasCc('owner2@agency.test'));
    }

    /** MAIL-CC-PRIVATE-001 — a shown Cc stays in the headers and is delivered to the reader alone; an ordinary Cc is unchanged. */
    public function test_a_shown_copy_is_delivered_to_its_reader_alone(): void
    {
        config(['mail.default' => 'array']);
        $shown = new class extends Mailable
        {
            public function build(): self
            {
                return $this->subject('x')->html('<p>x</p>')->cc('admin@agency.test')
                    ->withSymfonyMessage(static fn (Email $m) => $m->getHeaders()->addTextHeader(EnvelopeMailer::HEADER, '1'));
            }
        };
        Mail::to('finance@agency.test')->send($shown);
        $sent = app('mail.manager')->mailer('array')->getSymfonyTransport()->messages()->last();
        $this->assertSame(['finance@agency.test'], array_map(static fn (Address $a): string => $a->getAddress(), $sent->getEnvelope()->getRecipients()));
        $this->assertSame(['admin@agency.test'], array_map(static fn (Address $a): string => $a->getAddress(), $sent->getOriginalMessage()->getCc()));
        $this->assertFalse($sent->getOriginalMessage()->getHeaders()->has(EnvelopeMailer::HEADER), 'the marker never leaves');

        $plain = new class extends Mailable
        {
            public function build(): self
            {
                return $this->subject('y')->html('<p>y</p>')->cc('team@agency.test');
            }
        };
        Mail::to('finance@agency.test')->send($plain);
        $sent = app('mail.manager')->mailer('array')->getSymfonyTransport()->messages()->last();
        $this->assertSame(['finance@agency.test', 'team@agency.test'], array_map(static fn (Address $a): string => $a->getAddress(), $sent->getEnvelope()->getRecipients()));

        // An operational mail never shows more than one copy, and marks it as shown.
        $mail = new OperationalMail(kind: 'alert', severity: 'critical', title: 't', detail: 'd', context: 'c', copyTo: ['admin@agency.test', 'owner2@agency.test']);
        $this->assertSame(['admin@agency.test'], array_map(static fn ($a): string => $a->address, $mail->envelope()->cc));
        $this->assertSame(['X-CampaignsHub-Cc-Shown' => '1'], $mail->headers()->text);
        // The way out (RFC 8058) stays beside the marker.
        $mail->offerUnsubscribe('https://campaignshub.test/u/x');
        $this->assertSame(['List-Unsubscribe' => '<https://campaignshub.test/u/x>', 'List-Unsubscribe-Post' => 'List-Unsubscribe=One-Click', 'X-CampaignsHub-Cc-Shown' => '1'], $mail->headers()->text);
    }

    /** MAIL-LINES-WHOLE-001 — «تسجيل المي…», «المرجع النهائي فواتير…»: a mail line is never cut, the approved note always kept. */
    public function test_a_mail_line_is_never_cut_and_the_approved_note_is_always_kept(): void
    {
        $duty = 'الحملات أُطلقت بموافقة إدارة المشاريع، والنظام يتابع الصرف ولا يسجّل ميزانية من نفسه؛ تسجيلها من مهام المالية وهو مرجع المتبقي.';
        $note = ApprovedNotes::notAccounting('ar');
        $detail = implode("\n", ['الأول', 'ثانٍ', 'ثالث', 'رابع', $duty, $note]);
        $more = (new OperationalMail(kind: 'alert', severity: 'critical', title: 't', detail: $detail, context: 'c'))->content()->with['more'];

        $this->assertSame(['ثانٍ', 'ثالث', 'رابع', $duty, $note], $more);
        foreach ($more as $line) {
            $this->assertStringNotContainsString('…', $line);
        }
    }

    /**
     * FIN-ADD-QUIET-001 — Owner 2026-12-02: «تحرّ الدقة عندما يضيف المحاسب الميزانية؛ احذر أنه يوصله إيميل تنبيه». 1kcoffee: 3,899
     * recorded, 3,939 spent, campaigns spending. Finance records 1,000 ر.س: 960 left opens under the 2,000 floor and under a week of
     * spend — no «قرّبت تخلص», no «وصل الإنفاق %», no reminder reaches finance. Once the spend takes half of it, the notice speaks;
     * and while the reminder speaks, «قرّبت تخلص» is not said beside it.
     */
    public function test_recording_a_top_up_that_opens_low_alerts_nobody_until_the_spend_moves_it(): void
    {
        $this->mailOn();
        $p = $this->project('1kcoffee');
        $this->add($p, 3_899, 10);
        $this->spend($p, 2, 3_858);
        $this->spend($p, 0, 81);
        $this->sweep();
        $this->assertCount(1, $this->bell($this->finance, 'funding:chase'), 'past the budget: finance is reminded');

        $this->travel(5)->minutes();
        $this->add($p, 1_000);
        $toFinance = static fn (): int => Mail::sent(OperationalMail::class, fn (OperationalMail $m): bool => $m->hasTo('finance@agency.test'))->count();
        $mailed = $toFinance();
        $this->sweep();
        $this->travel(30)->minutes();
        $this->sweep();
        $this->assertSame($mailed, $toFinance(), 'recording the budget sends finance nothing');
        $this->assertSame(0, DB::table('app_notifications')->where('project_id', $p->id)->where(static fn ($q) => $q
            ->where('entity_type', 'funding:low')->orWhere('entity_type', 'like', 'funding:pct:%'))->count(), 'the opening is not news');
        $this->assertSame([], $this->bell($this->finance, 'funding:chase', true), 'the earlier reminder is closed and none follows');

        // The next day the spend has taken more than half of the 960, with campaigns idle today: «قرّبت تخلص» speaks.
        $this->travelTo(Carbon::parse('2026-12-03 10:00', 'Asia/Riyadh'));
        $this->spend($p, 1, 81 + 520);   // yesterday's full day: 960 − 520 = 440 left
        $this->sweep();
        $this->assertCount(1, $this->bell($this->finance, 'funding:low'));
    }

    public function test_a_members_mail_answers_to_the_workspace_administrator_not_the_platform_mailbox(): void
    {
        config(['mail.reply_to.address' => 'info@campaignshub.io']);
        $message = (new Email)->to(new Address('finance@agency.test'))->replyTo(new Address('info@campaignshub.io'))->subject('x')->text('x');
        app(WorkspaceReplyTo::class)->handle(new MessageSending($message, ['__laravel_mailable' => OperationalMail::class, 'kind' => 'alert']));
        $this->assertSame(['admin@agency.test'], array_map(static fn (Address $a): string => $a->getAddress(), $message->getReplyTo()));

        // A reply address the workspace chose itself is kept.
        $chosen = (new Email)->to(new Address('finance@agency.test'))->replyTo(new Address('ops@agency.test'))->subject('x')->text('x');
        app(WorkspaceReplyTo::class)->handle(new MessageSending($chosen, ['__laravel_mailable' => OperationalMail::class, 'kind' => 'alert']));
        $this->assertSame(['ops@agency.test'], array_map(static fn (Address $a): string => $a->getAddress(), $chosen->getReplyTo()));

        // Account mail (a code, a reset) is not a workspace message: left as it was.
        $account = (new Email)->to(new Address('finance@agency.test'))->replyTo(new Address('info@campaignshub.io'))->subject('x')->text('x');
        app(WorkspaceReplyTo::class)->handle(new MessageSending($account, ['__laravel_mailable' => 'App\\Domains\\Notifications\\Mail\\CredentialMail']));
        $this->assertSame(['info@campaignshub.io'], array_map(static fn (Address $a): string => $a->getAddress(), $account->getReplyTo()));
    }
}
