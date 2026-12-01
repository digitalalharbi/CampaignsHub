<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domains\Metrics\Fx\FxEngine;
use Database\Seeders\MetricDefinitionSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Tests\Support\FundingFixtures;
use Tests\TestCase;

/**
 * FUNDING-SAR-PRECISION-001 / FX-PEG-EXACT-001 — Owner 2026-12-01: the November statement's riyals fell 0.53 ر.س short of
 * «الدولار × 3.75» (50.00$ read 187.49 ر.س). Two causes, both fixed here:
 *  - the peg was read backwards from its stored SAR→USD decimal (0.266666666667), giving 3.7499999999953, so every day that
 *    landed on half a halala (12.34$ × 3.75 = 46.275) rounded DOWN;
 *  - each day was rounded to the halala before the days were added.
 */
final class FundingSarPrecisionTest extends TestCase
{
    use FundingFixtures;
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(MetricDefinitionSeeder::class);
        $this->bootFunding();
    }

    public function test_the_riyal_peg_is_exactly_3_75_both_ways(): void
    {
        $day = Carbon::parse('2026-11-15');
        $this->assertSame(3.75, app(FxEngine::class)->convert(1, 'USD', 'SAR', $day)->rate);
        $this->assertSame(1 / 3.75, app(FxEngine::class)->convert(1, 'SAR', 'USD', $day)->rate);
        $this->assertSame(187.5, round((float) app(FxEngine::class)->convert(50, 'USD', 'SAR', $day)->converted, 2));
    }

    public function test_each_platform_reads_its_dollars_times_3_75_and_the_total_adds_up(): void
    {
        $project = $this->newProject('Palm');
        // Three accounts on one day, each landing on half a halala or below it.
        $this->limitSpend($project, 1, 12.34, 'USD', 'USD', 'meta');
        $this->limitSpend($project, 1, 0.02, 'USD', 'USD', 'snapchat');
        $this->limitSpend($project, 1, 10.00, 'USD', 'USD', 'tiktok');
        $this->addBudget($project, 1_000);

        $stored = DB::table('funding_spend_days')->where('project_id', $project->id)->pluck('amount_sar', 'provider')->map(fn ($v) => (float) $v)->all();
        $this->assertSame(46.275, $stored['meta'], 'a day keeps its fraction of a halala');
        $this->assertSame(0.075, $stored['snapchat']);

        $f = (array) $this->actingAs($this->finance, 'sanctum')->getJson('/api/v1/funding/projects/'.$project->id)->assertOk()->json('data');
        $platforms = collect($f['by_platform'])->pluck('spent', 'provider')->map(fn ($v) => (float) $v)->all();
        $this->assertSame(46.28, $platforms['meta'], '12.34$ × 3.75 = 46.275 → 46.28 (it read 46.27)');
        $this->assertSame(0.08, $platforms['snapchat'], '0.02$ × 3.75 = 0.075 → 0.08 (it read 0.07)');
        $this->assertSame(37.5, $platforms['tiktok']);
        $this->assertSame(83.86, (float) $f['spent'], 'the total is the sum of the platform figures shown');

        // The board list reads the same figure as the single budget.
        $row = collect($this->actingAs($this->finance, 'sanctum')->getJson('/api/v1/funding')->assertOk()->json('data'))->firstWhere('project_id', $project->id);
        $this->assertSame(83.86, (float) $row['spent']);
    }
}
