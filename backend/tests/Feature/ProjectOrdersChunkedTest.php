<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domains\ClientWorkspaces\Models\ClientWorkspace;
use App\Domains\Commerce\Models\CommerceOrder;
use App\Domains\Commerce\Services\ProjectOrders;
use App\Domains\Integrations\Models\ExternalAccount;
use App\Domains\Integrations\Models\ProjectIntegrationBinding;
use App\Domains\Integrations\OAuth\OAuthTokens;
use App\Domains\Integrations\OAuth\TokenVault;
use App\Domains\Projects\Context\ProjectContext;
use App\Domains\Projects\Models\Project;
use App\Domains\Reports\Support\ReportReadMemo;
use App\Domains\Tenancy\Context\TenantContext;
use App\Domains\Tenancy\Models\Tenant;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Tests\TestCase;

/**
 * STORE-TRAIL-LEAN-001 (Owner 2026-12-23, «"من وين جت الطلبات" اختفت في التحليلات والتقارير») — reading a window's orders a chunk at a
 * time hands over exactly the orders forWindow() returns, in its order, with the same copy of a sale kept when one shop is connected
 * twice, whatever the chunk size and wherever a chunk ends. A row with no creation time is read too.
 */
final class ProjectOrdersChunkedTest extends TestCase
{
    use RefreshDatabase;

    protected bool $selectsSeededAccounts = false;

    private Tenant $tenant;

    private Project $project;

    protected function setUp(): void
    {
        parent::setUp();
        $this->tenant = Tenant::create(['name' => 'S', 'slug' => 's-'.uniqid(), 'status' => 'active']);
        app(TenantContext::class)->setTenantId($this->tenant->id);
        $ws = ClientWorkspace::create(['name' => 'A', 'slug' => 'a-'.uniqid(), 'mode' => 'managed']);
        $this->project = Project::create(['client_workspace_id' => $ws->id, 'name' => 'P', 'status' => 'active']);
        app(ProjectContext::class)->setProjectId($this->project->id);

        $accounts = [];
        foreach (['first', 'second'] as $name) {
            // A second connection is the workspace's own: the vault keeps one tenant-wide connection per platform.
            $connection = app(TokenVault::class)->open(tenantId: $this->tenant->id, provider: 'salla', tokens: new OAuthTokens('AT', 'RT', Carbon::now()->addDays(30)), connectionName: $name, clientWorkspaceId: $name === 'second' ? $ws->id : null);
            $account = ExternalAccount::withoutGlobalScopes()->create([
                'tenant_id' => $this->tenant->id, 'client_workspace_id' => $ws->id, 'provider_connection_id' => $connection->getKey(),
                'provider' => 'salla', 'account_type' => 'store', 'external_id' => 'shop-1', 'name' => 'Shop '.$name, 'status' => 'active', 'discovered_at' => Carbon::now(),
            ]);
            ProjectIntegrationBinding::withoutGlobalScopes()->create([
                'tenant_id' => $this->tenant->id, 'client_workspace_id' => $ws->id, 'project_id' => $this->project->id,
                'external_account_id' => $account->id, 'provider' => 'salla', 'purpose' => 'ecommerce', 'is_active' => true,
            ]);
            $accounts[] = $account;
        }

        // Seven orders through the first connection; four of them again through the second, synced later; two with no creation time.
        $rows = [];
        foreach (range(1, 7) as $i) {
            $rows[] = $this->row($accounts[0], 'o'.$i, Carbon::parse('2026-12-01 10:00:00')->addMinutes($i), $i === 3 ? null : Carbon::parse('2026-12-02 00:00:00')->addSeconds($i));
        }
        foreach ([2, 3, 5, 7] as $i) {
            $rows[] = $this->row($accounts[1], 'o'.$i, Carbon::parse('2026-12-01 10:00:00')->addMinutes($i), $i === 7 ? null : Carbon::parse('2026-12-03 00:00:00')->addSeconds($i));
        }
        // Two orders sharing one creation instant, so a chunk can end between them.
        $same = Carbon::parse('2026-12-02 00:00:30');
        $rows[] = $this->row($accounts[0], 'o8', Carbon::parse('2026-12-04 10:00:00'), $same);
        $rows[] = $this->row($accounts[0], 'o9', Carbon::parse('2026-12-04 11:00:00'), $same);
        DB::table('commerce_orders')->insert($rows);
    }

    /** @return array<string,mixed> */
    private function row(ExternalAccount $account, string $id, Carbon $placed, ?Carbon $created): array
    {
        return [
            'id' => (string) Str::uuid(), 'tenant_id' => $this->tenant->id, 'project_id' => $this->project->id, 'external_account_id' => $account->id,
            'provider' => 'salla', 'external_id' => $id, 'status' => 'completed', 'placed_at' => $placed, 'placed_on' => $placed->toDateString(),
            'currency' => 'SAR', 'total' => 100, 'attribution_method' => 'none', 'created_at' => $created, 'updated_at' => $created,
        ];
    }

    public function test_every_chunk_size_hands_over_the_orders_forwindow_returns_in_its_order(): void
    {
        $from = Carbon::parse('2026-12-01 00:00:00');
        $to = Carbon::parse('2026-12-31 23:59:59');
        $whole = app(ProjectOrders::class)->forWindow($this->tenant->id, $this->project->id, $from, $to);
        $expected = $whole['orders']->map(static fn (CommerceOrder $o): string => (string) $o->getKey())->all();
        $this->assertCount(9, $expected, 'nine sales: the four read twice are counted once');
        $this->assertSame(4, $whole['duplicates_collapsed']);

        foreach ([1, 2, 3, 4, 1000] as $size) {
            $seen = [];
            $read = app(ProjectOrders::class)->eachInWindow($this->tenant->id, $this->project->id, $from, $to, function (Collection $chunk) use (&$seen, $size): void {
                $this->assertLessThanOrEqual($size, $chunk->count());
                foreach ($chunk as $order) {
                    $seen[] = (string) $order->getKey();
                }
            }, $size);

            $this->assertSame($expected, $seen, "chunks of {$size}");
            $this->assertSame(4, $read['duplicates_collapsed'], "chunks of {$size}");
        }
    }

    public function test_an_empty_window_calls_nothing(): void
    {
        $calls = 0;
        $read = app(ProjectOrders::class)->eachInWindow($this->tenant->id, $this->project->id, Carbon::parse('2027-01-01'), Carbon::parse('2027-01-31'), function () use (&$calls): void {
            $calls++;
        });

        $this->assertSame(0, $calls);
        $this->assertSame(0, $read['duplicates_collapsed']);
    }

    /**
     * REPORT-ORDERS-ONCE-001 — inside one report build a window's orders are read once whoever asks, with the same answer;
     * outside a build every call reads; another window and another project are reads of their own.
     */
    public function test_a_report_build_reads_one_windows_orders_once(): void
    {
        $from = Carbon::parse('2026-12-01 00:00:00');
        $to = Carbon::parse('2026-12-31 23:59:59');
        $reads = function (callable $work): int {
            DB::flushQueryLog();
            DB::enableQueryLog();
            $work();
            $n = count(array_filter(DB::getQueryLog(), static fn (array $q): bool => str_starts_with($q['query'], 'select * from "commerce_orders"')));
            DB::disableQueryLog();

            return $n;
        };
        $orders = app(ProjectOrders::class);
        $ids = static fn (array $loaded): array => $loaded['orders']->map(static fn (CommerceOrder $o): string => (string) $o->getKey())->all();
        $expected = $ids($orders->forWindow($this->tenant->id, $this->project->id, $from, $to));

        $this->assertSame(2, $reads(function () use ($orders, $from, $to): void {
            $orders->forWindow($this->tenant->id, $this->project->id, $from, $to);
            $orders->forWindow($this->tenant->id, $this->project->id, $from, $to);
        }), 'outside a build every call reads');

        $first = $second = null;
        $this->assertSame(1, $reads(function () use ($orders, $from, $to, &$first, &$second): void {
            ReportReadMemo::within($this->tenant->id, $this->project->id, function () use ($orders, $from, $to, &$first, &$second): void {
                $first = $orders->forWindow($this->tenant->id, $this->project->id, $from, $to);
                $second = $orders->forWindow($this->tenant->id, $this->project->id, $from->copy(), $to->copy());
            });
        }), 'one build reads a window once');
        $this->assertSame($expected, $ids($first));
        $this->assertSame($expected, $ids($second));
        $this->assertSame(4, $second['duplicates_collapsed']);

        $this->assertSame(2, $reads(function () use ($orders, $from, $to): void {
            ReportReadMemo::within($this->tenant->id, $this->project->id, function () use ($orders, $from, $to): void {
                $orders->forWindow($this->tenant->id, $this->project->id, $from, $to);
                $orders->forWindow($this->tenant->id, $this->project->id, $from, $to->copy()->subSecond());
            });
        }), 'a window that differs by a second is a read of its own');

        $other = Project::create(['client_workspace_id' => $this->project->client_workspace_id, 'name' => 'Other', 'status' => 'active']);
        $this->assertSame(2, $reads(function () use ($orders, $from, $to, $other): void {
            ReportReadMemo::within($this->tenant->id, $this->project->id, function () use ($orders, $from, $to, $other): void {
                $orders->forWindow($this->tenant->id, $this->project->id, $from, $to);
                $this->assertCount(0, $orders->forWindow($this->tenant->id, (string) $other->id, $from, $to)['orders'], 'another project never reads this one\'s orders');
            });
        }));
    }
}
