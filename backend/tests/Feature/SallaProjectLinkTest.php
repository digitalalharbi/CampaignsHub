<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domains\Access\Models\Permission;
use App\Domains\Access\Models\Role;
use App\Domains\ClientWorkspaces\Models\ClientWorkspace;
use App\Domains\Commerce\Install\SallaIdentity;
use App\Domains\Commerce\Install\SallaInstalls;
use App\Domains\Commerce\Jobs\SyncStoreJob;
use App\Domains\Commerce\Models\PendingStoreInstall;
use App\Domains\Integrations\Models\ExternalAccount;
use App\Domains\Integrations\Models\ProjectIntegrationBinding;
use App\Domains\Integrations\Models\ProviderConnection;
use App\Domains\Integrations\OAuth\OAuthTokens;
use App\Domains\Integrations\OAuth\PlatformCredentials;
use App\Domains\Integrations\OAuth\TokenVault;
use App\Domains\Notifications\Mail\StoreLinkCodeMail;
use App\Domains\Projects\Models\Project;
use App\Domains\Tenancy\Context\TenantContext;
use App\Domains\Tenancy\Models\Tenant;
use App\Models\User;
use Database\Seeders\PermissionSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request as HttpRequest;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Queue;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

/**
 * SALLA-EASY-LINK-001 — a Salla store linked to a project when the app runs in Salla's «easy mode».
 *
 * Owner 2026-12-21: «ربط» on Karam Alnakhil's project ended on Salla's «redirect_uri does not match» page. The app is set
 * to easy mode in Salla's Partners Portal (no redirect address exists there), and the button still sent the browser
 * through Salla's sign-in. Held here: that dead trip is refused before a state is minted; the store is found by its link,
 * number or name among the installs Salla already sent; it is taken only by the person Salla says installed it or by the
 * one who types the code mailed to that address; it becomes the project's own connection, bound to that project with its
 * first read queued; a code belongs to one person, one project and one install and dies after five wrong answers; a store
 * connected anywhere is never taken twice; and a reinstall renews the project's own connection in place.
 */
final class SallaProjectLinkTest extends TestCase
{
    use RefreshDatabase;

    private const MERCHANT = '437386354';

    private Tenant $tenant;

    private User $owner;

    private Project $a;

    private Project $b;

    private string $installer = 'karam.owner@store.test';

    private bool $accountsAnswers = true;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(PermissionSeeder::class);

        $this->tenant = Tenant::create(['name' => 'SMARTCODE', 'slug' => 'agency-'.uniqid(), 'status' => 'active']);
        app(TenantContext::class)->setTenantId($this->tenant->id);

        $this->owner = $this->member($this->tenant, Permission::pluck('key')->all(), 'Mohammed', 'mohammed@agency.test');
        $this->a = $this->project($this->tenant, 'Karam Alnakhil');
        $this->b = $this->project($this->tenant, 'Other');

        foreach (PlatformCredentials::for('salla')->requires() as $key) {
            config()->set("commerce_platforms.platforms.salla.{$key}", "test-{$key}");
        }
        config()->set('commerce_platforms.platforms.salla.auth_mode', 'easy');

        Queue::fake();
        Mail::fake();
        $this->fakeSalla();
    }

    public function test_the_salla_sign_in_is_refused_in_easy_mode_before_any_state_is_minted(): void
    {
        $this->actingAs($this->owner, 'sanctum')
            ->postJson('/api/v1/integrations/commerce/salla/oauth/start', ['project_id' => $this->a->id])
            ->assertStatus(422)
            ->assertJsonPath('meta.status', 'install_mode');

        $this->actingAs($this->owner, 'sanctum')->getJson("/api/v1/commerce/stores?project_id={$this->a->id}")
            ->assertOk()
            ->assertJsonFragment(['key' => 'salla', 'connect' => 'install']);

        $open = (string) $this->get('/api/v1/salla/open')->headers->get('Location');
        $this->assertStringNotContainsString('accounts.salla.sa', $open, 'easy mode has no redirect address to come back to');
    }

    public function test_the_person_salla_names_as_installer_links_the_store_to_the_project_at_once(): void
    {
        $this->installer = 'mohammed@agency.test';
        $this->pending();

        $data = $this->find($this->a, 'https://salla.sa/karam/')->assertCreated()->json('data');

        $this->assertSame('linked', $data['status']);
        Mail::assertNothingSent();

        $connection = ProviderConnection::withoutGlobalScopes()->findOrFail($data['connection_id']);
        $this->assertSame((string) $this->a->id, (string) $connection->project_id, 'the install became THIS project\'s own connection');
        $this->assertSame('AT-install', app(TokenVault::class)->stored($connection)->accessToken);

        $store = ExternalAccount::withoutGlobalScopes()->where('provider', 'salla')->where('external_id', self::MERCHANT)->firstOrFail();
        $this->assertSame((string) $connection->id, (string) $store->provider_connection_id);
        $this->assertSame(1, ProjectIntegrationBinding::withoutGlobalScopes()->where('external_account_id', $store->id)->where('project_id', $this->a->id)->where('is_active', true)->count());
        $this->assertSame(0, ProjectIntegrationBinding::withoutGlobalScopes()->where('project_id', $this->b->id)->count());
        Queue::assertPushed(SyncStoreJob::class);

        $install = PendingStoreInstall::query()->firstOrFail();
        $this->assertNotNull($install->claimed_at);
        $this->assertSame([], $install->tokens, 'the tokens left the waiting row');
        $this->assertNull($install->claim_code_hash, 'the merchant\'s own activation link no longer works');
    }

    public function test_anyone_else_gets_a_code_at_the_installers_address_and_only_the_right_code_links(): void
    {
        $this->pending();

        $sent = $this->find($this->a, 'karam')->assertOk()->json('data');
        $this->assertSame('code_sent', $sent['status']);
        $this->assertSame('ka•••@store.test', $sent['email']);
        $this->assertSame(0, ProviderConnection::withoutGlobalScopes()->count(), 'nothing is taken before the code');

        $code = $this->mailedCode();
        $wrong = $code === '000000' ? '111111' : '000000';

        $this->verify($this->a, $sent['verification'], $wrong)->assertStatus(422)
            ->assertJsonPath('meta.status', 'wrong_code')
            ->assertJsonPath('meta.attempts_left', 4);

        $linked = $this->verify($this->a, $sent['verification'], $code)->assertCreated()->json('data');
        $this->assertSame('linked', $linked['status']);
        $this->assertSame((string) $this->a->id, (string) ProviderConnection::withoutGlobalScopes()->findOrFail($linked['connection_id'])->project_id);

        // Spent: the same code never links twice.
        $this->verify($this->a, $sent['verification'], $code)->assertStatus(410)->assertJsonPath('meta.status', 'expired');
    }

    public function test_the_mail_names_who_asked_from_where_and_for_what(): void
    {
        $this->pending();
        $this->find($this->a, self::MERCHANT)->assertOk();

        Mail::assertSent(StoreLinkCodeMail::class, function (StoreLinkCodeMail $mail): bool {
            $html = $mail->render();

            return $mail->hasTo($this->installer)
                && $mail->workspaceName === 'SMARTCODE'
                && $mail->projectName === 'Karam Alnakhil'
                && $mail->requesterName === 'Mohammed'
                && str_contains($html, $mail->code)
                && ! str_contains((string) $mail->envelope()->subject, $mail->code);
        });
    }

    public function test_five_wrong_codes_end_the_code(): void
    {
        $this->pending();
        $sent = $this->find($this->a, 'karam')->json('data');
        $code = $this->mailedCode();
        $wrong = $code === '000000' ? '111111' : '000000';

        for ($i = 0; $i < 4; $i++) {
            $this->verify($this->a, $sent['verification'], $wrong)->assertStatus(422);
        }
        $this->verify($this->a, $sent['verification'], $wrong)->assertStatus(429)->assertJsonPath('meta.status', 'too_many');
        $this->verify($this->a, $sent['verification'], $code)->assertStatus(410);
        $this->assertSame(0, ProviderConnection::withoutGlobalScopes()->count());
    }

    public function test_a_code_belongs_to_its_person_and_its_project(): void
    {
        $this->pending();
        $sent = $this->find($this->a, 'karam')->json('data');
        $code = $this->mailedCode();

        $colleague = $this->member($this->tenant, Permission::pluck('key')->all(), 'Colleague', 'colleague@agency.test');
        $this->verify($this->a, $sent['verification'], $code, $colleague)->assertStatus(410);
        $this->verify($this->b, $sent['verification'], $code)->assertStatus(410);

        $this->assertSame(0, ProviderConnection::withoutGlobalScopes()->count());
    }

    public function test_a_store_nobody_installed_or_a_name_two_stores_share_finds_nothing(): void
    {
        $this->find($this->a, 'karam')->assertNotFound()->assertJsonPath('meta.status', 'not_installed');

        $this->pending(merchant: '1', domain: 'https://one.store', name: 'متجر');
        $this->pending(merchant: '2', domain: 'https://two.store', name: 'متجر');
        $this->find($this->a, 'متجر')->assertNotFound();

        // An expired or already claimed install is not waiting any more.
        $this->pending(merchant: '3', domain: 'https://old.store', name: 'Old', expired: true);
        $this->find($this->a, 'old.store')->assertNotFound();
    }

    public function test_a_store_already_connected_to_another_workspace_is_never_taken_twice(): void
    {
        $other = Tenant::create(['name' => 'Elsewhere', 'slug' => 'else-'.uniqid(), 'status' => 'active']);
        app(TenantContext::class)->setTenantId($other->id);
        $connection = app(TokenVault::class)->open(tenantId: (string) $other->id, provider: 'salla', tokens: new OAuthTokens('AT-other'), connectionName: 'Salla');
        ExternalAccount::withoutGlobalScopes()->create([
            'tenant_id' => $other->id, 'provider_connection_id' => $connection->id, 'provider' => 'salla',
            'external_id' => self::MERCHANT, 'account_type' => 'store', 'name' => 'Karam', 'status' => 'active',
        ]);
        app(TenantContext::class)->setTenantId($this->tenant->id);
        $this->pending();

        $this->find($this->a, 'karam')->assertStatus(409)->assertJsonPath('meta.status', 'elsewhere');
        Mail::assertNothingSent();
    }

    public function test_a_reinstall_renews_the_projects_own_connection_in_place(): void
    {
        $this->installer = 'mohammed@agency.test';
        $this->pending();
        $id = $this->find($this->a, 'karam')->assertCreated()->json('data.connection_id');

        app(SallaInstalls::class)->onAuthorize([
            'event' => 'app.store.authorize', 'merchant' => (int) self::MERCHANT,
            'data' => ['access_token' => 'AT-renewed', 'refresh_token' => 'RT-renewed', 'expires' => now()->addDays(14)->timestamp],
        ]);

        $this->assertSame(1, ProviderConnection::withoutGlobalScopes()->where('provider', 'salla')->count(), 'no second, unbound connection');
        $this->assertSame('AT-renewed', app(TokenVault::class)->stored(ProviderConnection::withoutGlobalScopes()->findOrFail($id))->accessToken);
    }

    public function test_the_installer_is_read_from_sallas_documented_address_then_its_older_copy(): void
    {
        $who = app(SallaIdentity::class)->fetch(new OAuthTokens('AT-install'));
        $this->assertSame($this->installer, $who['email'] ?? null);

        // The documented address refuses: the Merchant API's older copy still answers.
        $this->accountsAnswers = false;
        $who = app(SallaIdentity::class)->fetch(new OAuthTokens('AT-install'));
        $this->assertSame($this->installer, $who['email'] ?? null);
    }

    // ── helpers ─────────────────────────────────────────────────────────────────────────────────

    private function find(Project $project, string $store, ?User $as = null): TestResponse
    {
        return $this->actingAs($as ?? $this->owner, 'sanctum')->withHeader('X-Project-Id', $project->id)
            ->postJson("/api/v1/projects/{$project->id}/integrations/link/salla-install", ['store' => $store]);
    }

    private function verify(Project $project, string $verification, string $code, ?User $as = null): TestResponse
    {
        return $this->actingAs($as ?? $this->owner, 'sanctum')->withHeader('X-Project-Id', $project->id)
            ->postJson("/api/v1/projects/{$project->id}/integrations/link/salla-install/verify", ['verification' => $verification, 'code' => $code]);
    }

    private function mailedCode(): string
    {
        $code = null;
        Mail::assertSent(StoreLinkCodeMail::class, function (StoreLinkCodeMail $mail) use (&$code): bool {
            $code = $mail->code;

            return true;
        });

        return (string) $code;
    }

    private function pending(string $merchant = self::MERCHANT, string $domain = 'https://salla.sa/karam', string $name = 'كرم النخيل', bool $expired = false): PendingStoreInstall
    {
        return PendingStoreInstall::query()->create([
            'provider' => 'salla',
            'merchant_id' => $merchant,
            'store_name' => $name,
            'store_domain' => $domain,
            'store_currency' => 'SAR',
            'tokens' => ['access_token' => 'AT-install', 'refresh_token' => 'RT-install', 'expires_at' => now()->addDays(14)->toIso8601String()],
            'claim_code_hash' => hash('sha256', 'claim-'.$merchant),
            'expires_at' => $expired ? Carbon::now()->subDay() : Carbon::now()->addDays(7),
        ]);
    }

    private function fakeSalla(): void
    {
        Http::preventStrayRequests();
        Http::fake(function (HttpRequest $request) {
            $url = $request->url();
            $who = ['data' => ['id' => 5, 'name' => 'Karam', 'email' => strtoupper($this->installer), 'mobile' => '+966500000000', 'role' => 'user']];

            return match (true) {
                str_contains($url, 'accounts.salla.sa/oauth2/user/info') => $this->accountsAnswers ? Http::response($who) : Http::response(['error' => 'unauthorized'], 401),
                str_contains($url, 'api.salla.dev') && str_contains($url, '/oauth2/user/info') => Http::response($who),
                str_contains($url, '/store/info') => Http::response(['data' => ['id' => (int) self::MERCHANT, 'name' => 'كرم النخيل', 'domain' => 'https://salla.sa/karam', 'currency' => 'SAR']]),
                default => Http::response([], 404),
            };
        });
    }

    /** @param  list<string>  $permissions */
    private function member(Tenant $tenant, array $permissions, string $name, string $email): User
    {
        $user = User::create(['name' => $name, 'email' => $email, 'password' => 'secret123']);
        $user->forceFill(['email_verified_at' => now()])->save();
        $this->grantMembership($user, $tenant);
        $role = Role::create(['tenant_id' => $tenant->id, 'name' => $name, 'slug' => 'r-'.uniqid()]);
        $role->givePermissionTo(...$permissions);
        $user->assignRole($role);

        return $user;
    }

    private function project(Tenant $tenant, string $name): Project
    {
        $workspace = ClientWorkspace::withoutGlobalScopes()->create([
            'tenant_id' => $tenant->id, 'name' => $name, 'slug' => 'c-'.uniqid(), 'mode' => 'managed', 'status' => 'active', 'client_status' => 'active',
        ]);

        return Project::withoutGlobalScopes()->create([
            'tenant_id' => $tenant->id, 'client_workspace_id' => $workspace->id, 'name' => $name, 'status' => 'active',
        ]);
    }
}
