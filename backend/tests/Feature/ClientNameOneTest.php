<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domains\ClientWorkspaces\Models\ClientWorkspace;
use App\Domains\ClientWorkspaces\Services\NameKey;
use App\Domains\Projects\Models\Project;
use App\Domains\Tenancy\Context\TenantContext;
use App\Domains\Tenancy\Models\Tenant;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Str;
use Illuminate\Testing\TestResponse;
use Tests\Concerns\LifecycleFixtures;
use Tests\TestCase;

/**
 * CLIENT-NAME-ONE-001 (Owner 2026-12-17, «عالجها برمجيا بحيث ما يتكرر هذا الشيء»).
 *
 * «ويم ماركت» was typed as a new client in «أضف ميزانية», moved under «ديوان القهوة 1kcoffee», and the client of that name
 * stayed behind with no project: two «ويم ماركت» in the picker, one reading «لا مشروع». Every place that names a client or
 * a project now keeps one name to one thing, read the way people type it. Generated fixtures only.
 */
final class ClientNameOneTest extends TestCase
{
    use LifecycleFixtures;
    use RefreshDatabase;

    /** @var array<string, mixed> */
    private array $ws;

    private ClientWorkspace $coffee;

    private Project $wim;

    protected function setUp(): void
    {
        parent::setUp();
        Http::preventStrayRequests();
        $this->ws = $this->lifecycleWorkspace();
        $this->coffee = $this->clientNamed('Diwan Coffee 1k');
        $this->lifecycleProject($this->tenant(), $this->coffee, 'Diwan Coffee 1k');
        $this->wim = $this->lifecycleProject($this->tenant(), $this->coffee, 'ويم ماركت');
    }

    private function tenant(): Tenant
    {
        return $this->ws['tenant'];
    }

    private function clientNamed(string $name): ClientWorkspace
    {
        app(TenantContext::class)->setTenantId((string) $this->tenant()->id);
        $client = ClientWorkspace::create(['name' => $name, 'slug' => Str::slug($name ?: 'c').'-'.Str::lower(Str::random(6)), 'mode' => 'managed', 'client_status' => 'active']);
        app(TenantContext::class)->forget();

        return $client;
    }

    private function clientCount(): int
    {
        return ClientWorkspace::withoutGlobalScopes()->where('tenant_id', $this->tenant()->id)->count();
    }

    /** @param array<string, mixed> $body */
    private function budget(array $body): TestResponse
    {
        return $this->actingAs($this->ws['owner'], 'sanctum')->postJson('/api/v1/funding/payments', $body + [
            'amount' => 1000, 'paid_on' => now('Asia/Riyadh')->toDateString(), 'reference' => 'TRX-1', 'idempotency_key' => (string) Str::uuid(),
        ]);
    }

    public function test_one_name_is_read_the_way_people_type_it(): void
    {
        $this->assertTrue(NameKey::same('أفق', 'افق'));
        $this->assertTrue(NameKey::same(' جمعية  افق ', 'جمعية أفق'));
        $this->assertTrue(NameKey::same('ديوان القهوة 1K', 'ديوان القهوه 1k'));
        $this->assertTrue(NameKey::same("\u{200F}ويم ماركت\u{200E}", 'ويم ماركت'));
        $this->assertTrue(NameKey::same('مكة ١', 'مكة 1'));
        $this->assertFalse(NameKey::same('ويب ماركت', 'ويم ماركت'));
        $this->assertFalse(NameKey::same('', ''));
    }

    /** The Owner's case: a project's name typed as the client brings that project under its own client, no new client. */
    public function test_a_budget_typed_with_a_projects_name_lands_on_that_project_and_makes_no_client(): void
    {
        $before = $this->clientCount();

        $this->budget(['client_name' => 'ويم ماركت ', 'project_name' => 'ويم ماركت'])->assertCreated();

        $this->assertSame($before, $this->clientCount());
        $this->assertSame(1, (int) DB::table('project_funding')->where('project_id', $this->wim->id)->count());
    }

    public function test_a_budget_naming_a_projects_name_as_client_with_another_project_is_refused_and_names_the_client(): void
    {
        $before = $this->clientCount();

        $this->budget(['client_name' => 'ويم ماركت', 'project_name' => 'Ramadan push'])
            ->assertUnprocessable()->assertJsonValidationErrors('client_name')
            ->assertJsonFragment(['«ويم ماركت» مشروع تابع للعميل «Diwan Coffee 1k». اختر العميل «Diwan Coffee 1k» ثم المشروع، بدل إضافة عميل جديد.']);

        $this->assertSame($before, $this->clientCount());
    }

    public function test_a_budget_reuses_a_client_typed_another_way_and_never_makes_a_second(): void
    {
        $afaq = $this->clientNamed('جمعية افق');
        $before = $this->clientCount();

        $this->budget(['client_name' => 'جمعية أفق ', 'project_name' => 'رحاب الحرمين'])->assertCreated();

        $this->assertSame($before, $this->clientCount());
        $this->assertTrue(Project::withoutGlobalScopes()->where('client_workspace_id', $afaq->id)->where('name', 'رحاب الحرمين')->exists());
        // The same project typed with a hamza is the same project: a second amount, never a twin.
        $this->budget(['client_name' => 'جمعية افق', 'project_name' => 'رحاب الحرمين '])->assertCreated();
        $this->assertSame(1, Project::withoutGlobalScopes()->where('client_workspace_id', $afaq->id)->count());
    }

    public function test_a_new_project_never_takes_another_clients_name(): void
    {
        $this->clientNamed('Bardisi');

        $this->budget(['client_workspace_id' => $this->coffee->id, 'project_name' => 'bardisi'])
            ->assertUnprocessable()->assertJsonValidationErrors('project_name');
        $this->actingAs($this->ws['owner'], 'sanctum')->postJson('/api/v1/projects', ['client_workspace_id' => $this->coffee->id, 'name' => 'BARDISI'])
            ->assertUnprocessable()->assertJsonValidationErrors('name');
        // A twin under the same client is refused too; its own client's name is not «another client».
        $this->actingAs($this->ws['owner'], 'sanctum')->postJson('/api/v1/projects', ['client_workspace_id' => $this->coffee->id, 'name' => 'ويم ماركت'])
            ->assertUnprocessable()->assertJsonValidationErrors('name');
        $this->actingAs($this->ws['owner'], 'sanctum')->postJson('/api/v1/projects', ['client_workspace_id' => $this->coffee->id, 'name' => 'Winter'])
            ->assertCreated();
        $this->actingAs($this->ws['owner'], 'sanctum')->patchJson("/api/v1/projects/{$this->wim->id}", ['name' => 'Winter'])
            ->assertUnprocessable()->assertJsonValidationErrors('name');
    }

    public function test_the_clients_page_refuses_a_name_that_is_already_a_client_or_another_clients_project(): void
    {
        $before = $this->clientCount();
        $as = $this->actingAs($this->ws['owner'], 'sanctum');

        $as->postJson('/api/v1/client-workspaces', ['name' => 'ويم ماركت', 'mode' => 'managed', 'create_project' => true])
            ->assertUnprocessable()->assertJsonValidationErrors('name');
        $as->postJson('/api/v1/client-workspaces', ['name' => 'diwan coffee 1K ', 'mode' => 'managed'])
            ->assertUnprocessable()->assertJsonValidationErrors('name');
        $this->assertSame($before, $this->clientCount());

        // Renaming a client into one of those names is refused the same way; its own name is always free.
        $other = $this->clientNamed('Other');
        $as->putJson("/api/v1/client-workspaces/{$other->id}", ['name' => 'ويم ماركت'])->assertUnprocessable()->assertJsonValidationErrors('name');
        $as->putJson("/api/v1/client-workspaces/{$this->coffee->id}", ['name' => 'Diwan Coffee 1k'])->assertOk();
    }

    /** The other half of the Owner's case: the move that empties a «one unit» client closes it, asked or not. */
    public function test_moving_a_unit_project_closes_its_client_and_the_closed_client_cannot_come_back_under_the_same_name(): void
    {
        $stray = $this->clientNamed('Rehab');
        $rehab = $this->lifecycleProject($this->tenant(), $stray, 'Rehab');
        $afaq = $this->clientNamed('Afaq');

        $this->actingAs($this->ws['owner'], 'sanctum')->getJson("/api/v1/projects/{$rehab->id}/move-impact?client_workspace_id={$afaq->id}")
            ->assertOk()->assertJsonPath('data.from_client_closes_with_move', true)->assertJsonPath('data.refusal', null);
        $this->actingAs($this->ws['owner'], 'sanctum')->postJson("/api/v1/projects/{$rehab->id}/move", ['client_workspace_id' => $afaq->id, 'confirm_name' => 'Rehab'])
            ->assertOk()->assertJsonPath('data.from_client_archived', true);

        $this->assertNotNull(ClientWorkspace::withoutGlobalScopes()->find($stray->id)->archived_at);
        // Bringing the empty client back would put two «Rehab» in the picker again.
        $this->actingAs($this->ws['owner'], 'sanctum')->postJson("/api/v1/app/clients/{$stray->id}/restore")
            ->assertUnprocessable()->assertJsonValidationErrors('name');
        $this->assertNotNull(ClientWorkspace::withoutGlobalScopes()->find($stray->id)->archived_at);
    }

    public function test_a_move_never_leaves_two_things_on_one_name(): void
    {
        // The unit project leaves a client that keeps another project: the client would carry a name now another client's.
        $afaq = $this->clientNamed('Afaq');
        $unit = $this->lifecycleProject($this->tenant(), $afaq, 'Afaq');
        $this->lifecycleProject($this->tenant(), $afaq, 'Rehab');
        $this->actingAs($this->ws['owner'], 'sanctum')->getJson("/api/v1/projects/{$unit->id}/move-impact?client_workspace_id={$this->coffee->id}")
            ->assertOk()->assertJsonPath('data.refusal', 'leaves_client_name')->assertJsonPath('data.refusal_message', fn ($m) => is_string($m) && $m !== '');
        $this->actingAs($this->ws['owner'], 'sanctum')->postJson("/api/v1/projects/{$unit->id}/move", ['client_workspace_id' => $this->coffee->id, 'confirm_name' => 'Afaq'])
            ->assertUnprocessable()->assertJsonValidationErrors('client_workspace_id');

        // A project whose name the target already has is refused; so is one named as a third client.
        $twin = $this->lifecycleProject($this->tenant(), $this->ws['client'], 'ويم  ماركت');
        $this->actingAs($this->ws['owner'], 'sanctum')->getJson("/api/v1/projects/{$twin->id}/move-impact?client_workspace_id={$this->coffee->id}")
            ->assertOk()->assertJsonPath('data.refusal', 'name_taken_in_target');
        $this->clientNamed('Third');
        $named = $this->lifecycleProject($this->tenant(), $this->ws['client'], 'third');
        $this->actingAs($this->ws['owner'], 'sanctum')->getJson("/api/v1/projects/{$named->id}/move-impact?client_workspace_id={$this->coffee->id}")
            ->assertOk()->assertJsonPath('data.refusal', 'name_is_client');
        $this->assertSame((string) $this->ws['client']->id, (string) Project::withoutGlobalScopes()->find($named->id)->client_workspace_id);
    }

    /** The two clients archived on Production still sat in the picker: the list never read `archived_at`. */
    public function test_an_archived_client_is_not_a_choice_in_the_client_list(): void
    {
        $stray = $this->clientNamed('Old wrapper');
        $this->actingAs($this->ws['owner'], 'sanctum')->postJson("/api/v1/app/clients/{$stray->id}/archive", ['confirm_name' => 'Old wrapper']);
        $stray->refresh();
        if ($stray->archived_at === null) {
            $stray->forceFill(['archived_at' => now(), 'client_status' => 'archived'])->save();
        }

        $ids = collect($this->actingAs($this->ws['owner'], 'sanctum')->getJson('/api/v1/client-workspaces')->assertOk()->json('data'))->pluck('id');
        $this->assertNotContains((string) $stray->id, $ids);
        $this->assertContains((string) $this->coffee->id, $ids);

        $all = collect($this->actingAs($this->ws['owner'], 'sanctum')->getJson('/api/v1/client-workspaces?include_archived=1')->assertOk()->json('data'));
        $this->assertNotNull($all->firstWhere('id', (string) $stray->id)['archived_at'] ?? null);
    }

    public function test_a_copy_never_makes_a_twin(): void
    {
        $this->actingAs($this->ws['owner'], 'sanctum')->postJson("/api/v1/projects/{$this->wim->id}/clone")->assertCreated();
        $this->actingAs($this->ws['owner'], 'sanctum')->postJson("/api/v1/projects/{$this->wim->id}/clone")->assertCreated();

        $names = Project::withoutGlobalScopes()->where('client_workspace_id', $this->coffee->id)->pluck('name')->all();
        $this->assertContains('ويم ماركت (Copy)', $names);
        $this->assertContains('ويم ماركت (Copy) 2', $names);
    }

    public function test_the_audit_lists_what_is_already_wrong_and_changes_nothing(): void
    {
        $stray = $this->clientNamed('ويم ماركت'); // made before the rule, the way the Owner's two were
        $before = $this->clientCount();

        Artisan::call('clients:name-audit', ['--tenant' => (string) $this->tenant()->id]);
        $out = Artisan::output();

        $this->assertStringContainsString('client_named_as_project', $out);
        $this->assertStringContainsString('client_without_project', $out);
        $this->assertStringContainsString((string) $stray->id, $out);
        $this->assertSame($before, $this->clientCount());
    }
}
