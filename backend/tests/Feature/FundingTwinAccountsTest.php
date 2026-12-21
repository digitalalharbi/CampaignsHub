<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domains\Campaigns\Models\ExternalCampaign;
use App\Domains\Funding\Models\ProjectFunding;
use App\Domains\Funding\Services\FundingFinanceStatement;
use App\Domains\Funding\Services\FundingSpendRefresher;
use App\Domains\Funding\Support\AccountTwins;
use App\Domains\Integrations\Models\ExternalAccount;
use App\Domains\Integrations\Models\IntegrationCredential;
use App\Domains\Integrations\Models\ProviderConnection;
use App\Domains\Metrics\Models\DailyMetric;
use App\Domains\Projects\Models\Project;
use Database\Seeders\MetricDefinitionSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use PhpOffice\PhpSpreadsheet\IOFactory;
use Tests\Support\FundingFixtures;
use Tests\TestCase;

/**
 * TWIN-SPEND-ONCE-001 — Owner 2026-12-21 (NASEL): one Meta ad account re-linked through a second connection got a second account
 * row; the budget counted 1–27 November under both rows ($876.73 twice) and the monthly statement listed the account twice.
 * One platform account-day is one row, and one platform account is one invoice line.
 */
final class FundingTwinAccountsTest extends TestCase
{
    use FundingFixtures;
    use RefreshDatabase;

    private const PLATFORM_ID = 'act_1099582269349593';

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(MetricDefinitionSeeder::class);
        $this->bootFunding();
    }

    /** The same Meta ad account, reached through its own connection: a row of its own in `external_accounts`. */
    private function metaThrough(string $connection, string $syncedAt): ExternalAccount
    {
        $credential = new IntegrationCredential(['provider' => 'meta', 'credential_scope' => 'project_only', 'credential_type' => 'oauth', 'status' => 'active']);
        $credential->setPayload('t');
        $credential->save();
        $conn = ProviderConnection::create(['credential_id' => $credential->id, 'provider' => 'meta',
            'connection_name' => $connection, 'scope' => 'project_only', 'status' => 'connected']);
        $account = new ExternalAccount;
        $account->forceFill(['id' => (string) Str::uuid(), 'tenant_id' => $this->tenant->id, 'provider_connection_id' => $conn->getKey(),
            'provider' => 'meta', 'account_type' => 'ad_account', 'external_id' => self::PLATFORM_ID, 'name' => 'Nasl Real Estate',
            'status' => 'active', 'currency' => 'USD', 'last_synced_at' => $syncedAt])->save();

        return $account;
    }

    private function campaign(Project $project, ExternalAccount $account): ExternalCampaign
    {
        $c = new ExternalCampaign;
        $c->forceFill(['id' => (string) Str::uuid(), 'tenant_id' => $this->tenant->id, 'project_id' => $project->id,
            'external_account_id' => $account->id, 'provider' => 'meta', 'external_id' => '120249697288020192',
            'name' => 'Riwaq LeadForm', 'status' => 'active'])->save();

        return $c;
    }

    /** One day of the account's spend, in its own dollars, as read through `$account`. */
    private function usd(Project $project, ExternalAccount $account, ExternalCampaign $campaign, int $ago, float $usd): void
    {
        DailyMetric::withoutGlobalScopes()->create(['id' => (string) Str::uuid(), 'tenant_id' => $this->tenant->id, 'project_id' => $project->id,
            'external_account_id' => $account->id, 'external_campaign_id' => $campaign->id, 'provider' => 'meta', 'metric_key' => 'spend',
            'metric_date' => $this->day($ago), 'value' => $usd * 3.75, 'original_amount' => $usd, 'original_currency' => 'USD',
            'project_currency' => 'SAR', 'exchange_rate' => 3.75]);
    }

    private function deselect(Project $project, ExternalAccount $account): void
    {
        DB::table('project_integration_bindings')->where('project_id', $project->id)->where('external_account_id', $account->id)
            ->update(['is_active' => false]);
    }

    private function refresh(): void
    {
        app(FundingSpendRefresher::class)->refresh(ProjectFunding::query()->firstOrFail());
    }

    private function spentSar(Project $project): float
    {
        return round((float) DB::table('funding_spend_days')->where('project_id', $project->id)->sum('amount_sar'), 2);
    }

    /**
     * The NASEL case: the old connection read days 10…4, then the account was re-linked and the new connection read days 7…1.
     * Days 7…4 are the same money read twice; the truth is ten days of $10.
     */
    private function relinked(): Project
    {
        $project = $this->newProject('NASEL', 'NASEL');
        $this->addBudget($project, 60_000, 12);

        $old = $this->metaThrough('first app', now()->subDays(4)->toIso8601String());
        $oldCampaign = $this->campaign($project, $old);
        foreach (range(10, 4) as $ago) {
            $this->usd($project, $old, $oldCampaign, $ago, 10.0);
        }
        $this->refresh();
        $this->assertSame(262.5, $this->spentSar($project), 'seven days of $10 before the re-link');

        $new = $this->metaThrough('second app', now()->toIso8601String());
        $newCampaign = $this->campaign($project, $new);
        $this->deselect($project, $old);
        foreach (range(7, 1) as $ago) {
            $this->usd($project, $new, $newCampaign, $ago, 10.0);
        }
        $this->refresh();

        return $project;
    }

    public function test_a_relinked_account_is_counted_once_and_its_days_before_the_relink_are_kept(): void
    {
        $project = $this->relinked();

        // Ten days of $10, never fourteen: 7…4 is counted once (under the new row), 10…8 stays (the old row's only copy).
        $this->assertSame(375.0, $this->spentSar($project));
        $this->assertSame(10, DB::table('funding_spend_days')->where('project_id', $project->id)->count(), 'one row per account-day');
        $this->assertSame(375.0, round((float) $this->figures($project)['spent'], 2), 'the budget reads the same figure');

        $this->refresh();
        $this->assertSame(375.0, $this->spentSar($project), 'refreshing again changes nothing');
    }

    public function test_the_statement_lists_one_line_for_the_one_platform_account(): void
    {
        $project = $this->relinked();

        $rows = DB::table('funding_spend_days')->where('project_id', $project->id)
            ->selectRaw('project_id, provider, external_account_id, original_currency, SUM(original_amount) AS o, SUM(amount_sar) AS s, COUNT(*) FILTER (WHERE amount_sar IS NULL) AS missing, MIN(rate) AS rmin, MAX(rate) AS rmax')
            ->groupBy('project_id', 'provider', 'external_account_id', 'original_currency')->get();
        $this->assertCount(2, $rows, 'two account rows hold the money');
        $lines = FundingFinanceStatement::oneLinePerPlatformAccount($rows);
        $this->assertCount(1, $lines);
        $this->assertSame(100.0, round((float) $lines[0]->o, 2));
        $this->assertSame(375.0, round((float) $lines[0]->s, 2));

        $res = $this->actingAs($this->finance, 'sanctum')->get('/api/v1/funding/export?format=xlsx&audience=finance&month=all')->assertOk();
        $path = tempnam(sys_get_temp_dir(), 'twin').'.xlsx';
        file_put_contents($path, (string) $res->getContent());
        $match = IOFactory::load($path)->getSheetByName('مطابقة الفواتير');
        @unlink($path);
        $this->assertNotNull($match);
        $accounts = [];
        foreach ($match->getRowIterator() as $row) {
            $i = $row->getRowIndex();
            if ($match->getCell('A'.$i)->getValue() === 'ميتا' && $match->getCell('B'.$i)->getValue() === 'Nasl Real Estate') {
                $accounts[] = [(float) $match->getCell('D'.$i)->getValue(), (float) $match->getCell('G'.$i)->getValue()];
            }
        }
        $this->assertSame([[100.0, 375.0]], $accounts, 'one invoice line: $100, 375 ر.س');
    }

    public function test_two_selected_rows_of_one_account_count_a_day_once(): void
    {
        $project = $this->newProject('Both', 'Both');
        $this->addBudget($project, 10_000, 12);
        $older = $this->metaThrough('first app', now()->subDay()->toIso8601String());
        $newer = $this->metaThrough('second app', now()->toIso8601String());
        $oc = $this->campaign($project, $older);
        $nc = $this->campaign($project, $newer);
        foreach (range(5, 3) as $ago) {
            $this->usd($project, $older, $oc, $ago, 10.0);
        }
        foreach (range(4, 1) as $ago) {
            $this->usd($project, $newer, $nc, $ago, 10.0);
        }
        $this->refresh();

        // Days 5…1, each once: 4 and 3 are read from the row synced last.
        $this->assertSame(187.5, $this->spentSar($project));
        $this->assertSame(4, DB::table('funding_spend_days')->where('project_id', $project->id)->where('external_account_id', $newer->id)->count());
        $this->assertSame(1, DB::table('funding_spend_days')->where('project_id', $project->id)->where('external_account_id', $older->id)->count());
    }

    public function test_different_accounts_are_never_merged(): void
    {
        $this->assertNotSame(AccountTwins::key('meta', 'ad_account', 'act_1'), AccountTwins::key('meta', 'ad_account', 'act_2'));
        $this->assertNotSame(AccountTwins::key('meta', 'ad_account', 'act_1'), AccountTwins::key('snapchat', 'ad_account', 'act_1'));
        $this->assertSame(AccountTwins::key('meta', 'ad_account', 'act_1'), AccountTwins::key('meta', 'ad_account', 'act_1#superseded-0a1b2c3d'));
        $id = (string) Str::uuid();
        $this->assertSame(['x' => 'row:x', $id => 'row:'.$id], AccountTwins::keys(['x', $id]), 'a row with no account record is its own');
    }

    /** @return array<string, mixed> */
    private function figures(Project $project): array
    {
        return (array) $this->actingAs($this->finance, 'sanctum')
            ->getJson('/api/v1/funding/projects/'.$project->id)->assertOk()->json('data');
    }
}
