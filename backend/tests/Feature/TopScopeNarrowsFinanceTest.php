<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domains\Billing\Models\Invoice;
use App\Domains\Billing\Models\Quote;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\Concerns\BuildsCeilingFixture;
use Tests\TestCase;

/** SCOPE-FINANCE-001 — the client on the top bar narrows the finance pages; without one every figure stays what it was. */
final class TopScopeNarrowsFinanceTest extends TestCase
{
    use BuildsCeilingFixture;
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->buildCeilingFixture();
        foreach ([[$this->clientA, 100], [$this->clientB, 900]] as [$client, $total]) {
            $base = ['tenant_id' => $this->agency->id, 'client_workspace_id' => $client->id, 'currency' => 'SAR', 'subtotal' => $total, 'tax' => 0, 'total' => $total, 'line_items' => []];
            Invoice::create($base + ['number' => 'INV-'.$total, 'status' => 'issued', 'amount_paid' => 0]);
            Quote::create($base + ['number' => 'Q-'.$total, 'status' => 'approved']);
        }
    }

    public function test_the_overview_and_the_lists_read_the_chosen_client(): void
    {
        $this->actingAs($this->owner(), 'sanctum');
        $q = '?client_workspace_id='.$this->clientA->id;

        $overview = $this->getJson('/api/v1/billing/overview'.$q)->assertOk();
        $this->assertEquals(100, $overview->json('data.invoices.total'));
        $this->assertEquals(100, $overview->json('data.invoices.outstanding'));
        $this->assertEquals(100, $overview->json('data.quotes.total'));
        $this->assertSame(['INV-100'], array_column($this->getJson('/api/v1/billing/invoices'.$q)->assertOk()->json('data'), 'number'));
        $this->assertSame(['Q-100'], array_column($this->getJson('/api/v1/billing/quotes'.$q)->assertOk()->json('data'), 'number'));
        $this->assertSame(['INV-100'], array_column($this->getJson('/api/v1/billing/receivables'.$q)->assertOk()->json('data'), 'number'));
    }

    public function test_without_a_client_the_figures_cover_every_client(): void
    {
        $this->actingAs($this->owner(), 'sanctum');

        $this->assertEquals(1000, $this->getJson('/api/v1/billing/overview')->assertOk()->json('data.invoices.total'));
        $this->assertCount(2, $this->getJson('/api/v1/billing/invoices')->assertOk()->json('data'));
    }

    public function test_a_client_beyond_the_ceiling_or_a_value_that_is_not_an_id_reads_nothing(): void
    {
        $this->actingAs($this->scopedTo($this->clientB, ['billing.view']), 'sanctum');

        $this->assertSame([], $this->getJson('/api/v1/billing/invoices?client_workspace_id='.$this->clientA->id)->assertOk()->json('data'));
        $this->assertEquals(0, $this->getJson('/api/v1/billing/overview?client_workspace_id='.$this->clientA->id)->assertOk()->json('data.invoices.total'));
        $this->assertSame([], $this->getJson('/api/v1/billing/invoices?client_workspace_id=x')->assertOk()->json('data'));
    }
}
