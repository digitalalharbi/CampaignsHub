<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domains\Funding\Models\FundingMonthSummary;
use App\Domains\Projects\Models\Project;
use App\Domains\Reports\Jobs\GenerateReportExportJob;
use App\Domains\Reports\Jobs\GenerateReportJob;
use App\Domains\Reports\Models\Report;
use App\Domains\Reports\Models\ReportExport;
use App\Domains\Reports\Services\ReportExporter;
use App\Domains\Reports\Services\ReportGenerator;
use App\Domains\Tenancy\Models\Membership;
use App\Domains\Tenancy\Models\MembershipScope;
use App\Models\User;
use Database\Seeders\MetricDefinitionSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Illuminate\Testing\TestResponse;
use PhpOffice\PhpSpreadsheet\IOFactory;
use Tests\Support\FundingFixtures;
use Tests\TestCase;

/**
 * MCP-EXPORT-001 — the product's own export files from a conversation: the page's bytes, the person's own reach, a link that dies.
 */
final class McpExportFileTest extends TestCase
{
    use FundingFixtures;
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        Carbon::setTestNow(Carbon::parse('2026-12-15 12:00', 'Asia/Riyadh'));
        $this->seed(MetricDefinitionSeeder::class);
        $this->bootFunding();
    }

    /** @param array<string, mixed> $arguments */
    private function export(array $arguments, ?User $as = null, bool $readOnly = true): TestResponse
    {
        $this->travel(61)->seconds();
        $token = (string) $this->actingAs($as ?? $this->finance, 'sanctum')->postJson('/api/v1/me/mcp-tokens', ['name' => 'Claude', 'read_only' => $readOnly])->assertCreated()->json('data.token');
        $this->app['auth']->forgetGuards();
        $res = $this->withHeader('Authorization', 'Bearer '.$token)
            ->postJson('/api/v1/mcp', ['jsonrpc' => '2.0', 'id' => 1, 'method' => 'tools/call', 'params' => ['name' => 'get_export_file', 'arguments' => $arguments]])->assertOk();
        $this->app['auth']->forgetGuards();
        $this->flushHeaders();
        $this->holdingTenant((string) $this->tenant->id);

        return $res;
    }

    /** @return array<string, mixed> */
    private function answer(TestResponse $res): array
    {
        return (array) json_decode((string) $res->json('result.content.0.text'), true);
    }

    private function open(string $url): TestResponse
    {
        return $this->get((string) parse_url($url, PHP_URL_PATH));
    }

    /** Two funded projects with November and December spend. @return array{0: Project, 1: Project} */
    private function two(): array
    {
        $a = $this->newProject('Alpha', 'Alpha Co');
        $b = $this->newProject('Beta', 'Beta Co');
        foreach ([$a, $b] as $p) {
            $this->addBudget($p, 10_000, 40);
            $this->spendRow($p, $this->uuid('acc-'.$p->id), 30, 1_000);
            $this->spendRow($p, $this->uuid('acc-'.$p->id), 3, 500);
        }
        $this->artisan('funding:refresh')->assertSuccessful();
        $this->holdingTenant((string) $this->tenant->id);

        return [$a, $b];
    }

    public function test_the_file_is_the_pages_own_and_its_link_opens_without_a_session(): void
    {
        $this->two();
        foreach ([['format' => 'csv', 'audience' => 'finance', 'month' => '2026-11'], ['format' => 'csv', 'month' => 'all']] as $values) {
            $page = $this->actingAs($this->finance, 'sanctum')->get('/api/v1/funding/export?'.http_build_query($values))->assertOk();
            $out = $this->answer($this->export(['file' => 'budgets'] + $values));

            $this->assertArrayNotHasKey('error', $out, json_encode($out) ?: '');
            $this->assertTrue($out['check']['ok'], json_encode($out['check']) ?: '');
            $res = $this->open($out['download_url'])->assertOk();
            $this->assertSame($page->getContent(), $res->getContent(), 'byte for byte what the page gives');
            $this->assertSame(hash('sha256', (string) $res->getContent()), $out['sha256']);
            $this->assertStringContainsString('no-store', (string) $res->headers->get('Cache-Control'));
            $this->assertStringContainsString(rawurlencode($out['name']), (string) $res->headers->get('Content-Disposition'));
        }
        $this->assertSame(['carried_in' => 0, 'added' => 20000, 'spent' => 3000, 'remaining' => 17000], array_map(intval(...), $out['check']['totals']));
        $this->assertDatabaseHas('audit_logs', ['action' => 'funding.exported', 'tenant_id' => $this->tenant->id]);
        $this->assertDatabaseHas('audit_logs', ['action' => 'mcp.file_downloaded', 'tenant_id' => $this->tenant->id, 'user_id' => $this->finance->id]);
    }

    public function test_the_workbook_is_a_whole_workbook_of_the_asked_project_only(): void
    {
        [$a] = $this->two();
        $out = $this->answer($this->export(['file' => 'budgets', 'format' => 'xlsx', 'month' => '2026-12', 'project_id' => (string) $a->id]));
        $this->assertSame(1, $out['check']['budgets']);
        $path = tempnam(sys_get_temp_dir(), 'exp').'.xlsx';
        file_put_contents($path, (string) $this->open($out['download_url'])->assertOk()->getContent());
        $text = json_encode(array_map(static fn ($s): array => $s->toArray(), IOFactory::load($path)->getAllSheets()), JSON_UNESCAPED_UNICODE) ?: '';
        @unlink($path);
        $this->assertStringContainsString('Alpha', $text);
        $this->assertStringNotContainsString('Beta', $text);
        $this->assertStringEndsWith('.xlsx', $out['name']);
    }

    public function test_a_member_receives_only_the_clients_they_reach_and_a_person_without_the_page_is_not_offered_it(): void
    {
        [$a] = $this->two();
        $named = $this->userWith(['budget.view', 'clients.view', 'projects.view.all']);
        MembershipScope::create(['membership_id' => DB::table('memberships')->where('user_id', $named->id)->value('id'), 'scope_type' => MembershipScope::TYPE_CLIENT, 'scope_id' => (string) $a->client_workspace_id]);
        $out = $this->answer($this->export(['file' => 'budgets', 'format' => 'csv', 'month' => 'all'], $named));
        $page = $this->actingAs($named, 'sanctum')->get('/api/v1/funding/export?format=csv&month=all')->assertOk()->getContent();
        $body = (string) $this->open($out['download_url'])->assertOk()->getContent();
        $this->assertSame($page, $body);
        $this->assertStringContainsString('Alpha', $body);
        $this->assertStringNotContainsString('Beta', $body);

        $this->assertTrue((bool) $this->export(['file' => 'budgets', 'format' => 'csv'], $this->userWith(['projects.view']))->json('result.isError'));
        // Listed for analytics, and still refused the budgets by the budgets route itself.
        $refused = $this->export(['file' => 'budgets', 'format' => 'csv'], $this->userWith(['analytics.view']));
        $this->assertSame(403, $this->answer($refused)['status']);
    }

    public function test_the_link_dies_with_time_and_with_the_membership(): void
    {
        $this->two();
        $url = $this->answer($this->export(['file' => 'budgets', 'format' => 'csv']))['download_url'];
        $this->open($url)->assertOk();
        $this->open(substr($url, 0, -1).(str_ends_with($url, 'a') ? 'b' : 'a'))->assertNotFound();
        $this->travel(31)->minutes();
        $this->open($url)->assertNotFound();

        $url = $this->answer($this->export(['file' => 'budgets', 'format' => 'csv']))['download_url'];
        Membership::withoutGlobalScopes()->where('user_id', $this->finance->id)->update(['status' => 'suspended']);
        $this->open($url)->assertNotFound();
    }

    public function test_a_month_that_disagrees_with_the_one_before_it_is_named_beside_the_file(): void
    {
        [$a] = $this->two();
        $this->artisan('funding:close-month', ['--month' => '2026-11'])->assertSuccessful();
        $this->holdingTenant((string) $this->tenant->id);
        $row = FundingMonthSummary::query()->where('project_id', $a->id)->firstOrFail();
        DB::table('funding_month_summaries')->where('id', $row->id)->update(['figures' => json_encode(['remaining_end' => 8_500, 'spent' => 1_500] + $row->figures)]);

        $check = $this->answer($this->export(['file' => 'budgets', 'format' => 'csv', 'month' => 'all']))['check'];
        $this->assertFalse($check['ok']);
        $this->assertCount(1, $check['differences']);
        $this->assertSame('Alpha', $check['differences'][0]['project']);
        $this->assertEqualsWithDelta(500.0, $check['differences'][0]['difference_sar'], 0.001);
    }

    public function test_what_a_file_does_not_take_is_refused_instead_of_ignored(): void
    {
        $this->assertStringContainsString('does not take: from', $this->answer($this->export(['file' => 'budgets', 'from' => '2026-11-01']))['error']);
        $this->assertStringContainsString('is made as: pdf', $this->answer($this->export(['file' => 'invoice', 'format' => 'xlsx', 'invoice_id' => (string) Str::uuid()]))['error']);
        $this->assertStringContainsString('project_id is required', $this->answer($this->export(['file' => 'store_orders', 'from' => '2026-12-01', 'to' => '2026-12-02']))['error']);
    }

    public function test_a_saved_reports_file_is_asked_for_once_then_handed_over(): void
    {
        Queue::fake();
        Storage::fake('local');
        $owner = $this->owner();
        $p = $this->newProject('Rep', 'Rep');
        $report = Report::create(['project_id' => $p->id, 'name' => 'Monthly', 'type' => 'executive', 'status' => 'draft', 'period_start' => '2026-11-01', 'period_end' => '2026-11-30', 'currency' => 'SAR']);
        (new GenerateReportJob((string) $report->id))->handle(app(ReportGenerator::class));
        $this->holdingTenant((string) $this->tenant->id);
        $ask = ['file' => 'report', 'format' => 'csv', 'project_id' => (string) $p->id, 'report_id' => (string) $report->id];

        $this->assertStringContainsString('read-only', $this->answer($this->export($ask, $owner))['error']);
        $this->assertSame('preparing', $this->answer($this->export($ask, $owner, false))['state'] ?? null);
        $this->assertSame('preparing', $this->answer($this->export($ask, $owner, false))['state'] ?? null, 'asked twice');
        $this->assertSame(1, ReportExport::query()->count(), 'made once');

        (new GenerateReportExportJob((string) ReportExport::query()->value('id')))->handle(app(ReportExporter::class));
        $this->holdingTenant((string) $this->tenant->id);
        $out = $this->answer($this->export($ask, $owner));
        $stored = ReportExport::query()->firstOrFail();
        $this->assertSame(Storage::disk('local')->get((string) $stored->path), $this->open($out['download_url'])->assertOk()->getContent());
    }
}
