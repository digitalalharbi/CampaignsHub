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
use App\Domains\Notifications\Mail\OperationalMail;
use App\Domains\Notifications\Providers\LaravelMailProvider;
use App\Domains\Notifications\Services\MailUnsubscribes;
use App\Domains\Projects\Models\Project;
use App\Domains\Tenancy\Context\TenantContext;
use App\Domains\Tenancy\Models\Tenant;
use App\Models\User;
use Database\Seeders\PermissionSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Mail\Events\MessageSending;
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
        $this->assertSame('مهم: أضف ميزانية للعميل Fursato', $chase->title_ar);
        $this->assertSame('critical', $chase->severity);
        $this->assertSame('/budgets?project='.$p->id.'&add=1', $chase->action_url);
        $this->assertStringContainsString('إنفاق اليوم حتى الآن 200 ر.س', (string) $chase->message_ar);
        $this->assertStringContainsString('المتبقي −100 ر.س', (string) $chase->message_ar);
        $this->assertStringContainsString('التذكير رقم 1', (string) $chase->message_ar);
        $this->assertStringContainsString('من مهام المالية', (string) $chase->message_ar);
        $this->assertSame([], $this->bell($this->admin, 'funding:chase'), 'the administrator is copied on the mail, not chased');
        $this->assertSame([], $this->bell($this->finance, 'funding:over_running'), 'finance hears the chase alone, not a second strict notice');
        $this->assertNotSame([], $this->bell($this->admin, 'funding:over_running'), 'the administrator keeps the strict notice');

        Mail::assertSent(OperationalMail::class, function (OperationalMail $m): bool {
            if (! $m->hasTo('finance@agency.test')) {
                return false;
            }
            $this->assertSame(['admin@agency.test'], $m->copyTo);
            $this->assertTrue($m->hasCc('admin@agency.test'));
            $this->assertSame('كامبينز هَب — مهم: أضف ميزانية للعميل Fursato', $m->envelope()->subject);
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

        // Finance records the renewal: the chase ends and its bell entry is resolved.
        $this->add($p, 2_000);
        $this->assertSame([], $this->bell($this->finance, 'funding:chase', true));
        $this->travel(2)->hours();
        $this->spend($p, 0, 350);
        $this->sweep();
        $this->assertCount(2, $this->bell($this->finance, 'funding:chase'), 'money left again: nobody is chased');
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
            $this->assertSame([], $m->headers()->text);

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

        $this->assertSame(1, app(FundingNotifier::class)->chaseUnfunded((string) $this->tenant->id));
        $this->holdingTenant((string) $this->tenant->id);

        $n = DB::table('app_notifications')->where('user_id', $this->finance->id)->where('entity_type', 'funding:chase')->first();
        $this->assertNotNull($n);
        $this->assertSame('مهم: أضف ميزانية للعميل 1kcoffee', $n->title_ar);
        $this->assertSame('/budgets?add=1', $n->action_url);
        $this->assertStringContainsString('لا توجد ميزانية مسجّلة', (string) $n->message_ar);
        $this->assertSame(0, app(FundingNotifier::class)->chaseUnfunded((string) $this->tenant->id), 'not again inside two hours');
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
