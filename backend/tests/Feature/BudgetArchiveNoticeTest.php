<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domains\Notifications\Engine\Content\CatalogMessageComposer;
use App\Domains\Notifications\Engine\Data\Delivery;
use App\Domains\Notifications\Engine\Data\Recipient;
use App\Domains\Notifications\Engine\Enums\Channel;
use App\Domains\Notifications\Engine\Enums\Priority;
use App\Domains\Notifications\Engine\Enums\Scope;
use App\Domains\Notifications\Internal\BudgetArchiveReason;
use App\Domains\Notifications\Support\MailLinkContext;
use App\Domains\Tenancy\Context\TenantContext;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Tests\Support\FundingFixtures;
use Tests\TestCase;

/**
 * BUDGET-ARCHIVE-NOTICE-001 — Owner 2026-12-08: stopping a budget is «إيقاف وأرشفة», never «أُزيلت ميزانية» (it is archived, the
 * balance stays the client's), and the reason the person wrote travels with the notice, drawn: a chip for the kind of reason, the
 * note as a quote and the three figures the budget held. Before this the mail said «X أزال ميزانية … (كانت 0 ر.س)».
 */
final class BudgetArchiveNoticeTest extends TestCase
{
    use FundingFixtures;
    use RefreshDatabase;

    private ?User $reader = null;

    protected function setUp(): void
    {
        parent::setUp();
        Carbon::setTestNow(Carbon::parse('2026-12-08 09:00:00', 'UTC'));
        $this->bootFunding();
    }

    /** The workspace owner who reads the notice — made once, the tenant-owner role is unique. */
    private function reader(): User
    {
        if ($this->reader === null) {
            $this->reader = $this->owner();
            DB::table('memberships')->where('user_id', $this->reader->id)->where('tenant_id', $this->tenant->id)->update(['portal' => 'agency']);
        }

        return $this->reader;
    }

    protected function tearDown(): void
    {
        MailLinkContext::forget();
        Carbon::setTestNow();
        parent::tearDown();
    }

    /** @param array<string, mixed> $extra */
    private function compose(string $reason, string $locale = 'ar', array $extra = []): object
    {
        $project = $this->newProject('Expo');
        $admin = $this->reader();
        $delivery = new Delivery(
            id: (string) Str::uuid(), reference: 'N-261208-ABCDEFGH', tenantId: (string) $this->tenant->id, eventKey: 'budget.changed',
            scope: Scope::Internal, channel: Channel::Email, priority: Priority::Info,
            recipient: Recipient::user((int) $admin->id, (string) $admin->email, $locale, 'admin'),
            projectId: (string) $project->id, subscriptionId: null,
            payload: array_merge([
                'project_name' => 'Expo', 'workspace_name' => 'SMARTCODE', 'actor' => 'Someone', 'variant' => 'deleted',
                'before' => '4,265 ر.س', 'approved' => '7,239 ر.س', 'spent' => '2,974 ر.س', 'reason' => $reason,
            ], $extra), contentVersion: 1, attempts: 0,
        );
        app(TenantContext::class)->setTenantId((string) $this->tenant->id);

        return app(CatalogMessageComposer::class)->compose($delivery);
    }

    public function test_the_notice_says_stop_and_archive_not_removed_and_carries_the_reason(): void
    {
        $m = $this->compose('انتهت الحملة — معرض مؤقت وانتهى');

        $this->assertStringContainsString('إيقاف وأرشفة ميزانية', $m->subject);
        $this->assertStringContainsString('إيقاف وأرشفة ميزانية', $m->title);
        $this->assertStringNotContainsString('أُزيلت', $m->subject.$m->title.$m->body.$m->html.$m->text);
        $this->assertStringNotContainsString('أزال', $m->subject.$m->title.$m->body.$m->html.$m->text);
        // The text and in-app body carry the reason and the remaining; the mail draws them.
        $this->assertStringContainsString('معرض مؤقت وانتهى', $m->body);
        $this->assertStringContainsString('4,265 ر.س', $m->body);
        $this->assertStringContainsString('data-block="archive-chip"', $m->html);
        $this->assertStringContainsString('data-kind="ended"', $m->html);
        $this->assertStringContainsString('data-block="archive-note"', $m->html);
        $this->assertStringContainsString('معرض مؤقت وانتهى', $m->html);
        $this->assertStringContainsString('data-block="archive-figures"', $m->html);
        foreach (['4,265 ر.س', '7,239 ر.س', '2,974 ر.س'] as $figure) {
            $this->assertStringContainsString($figure, $m->html);
        }
        // Approved notes §3 sits under the money.
        $this->assertStringContainsString('data-block="archive-notes"', $m->html);
        $this->assertStringContainsString('وليست مستندًا محاسبيًا', $m->html);
        $this->assertStringNotContainsString('إخلاء مسؤولية', $m->html);
    }

    public function test_a_campaign_that_ended_is_calm_and_a_stopped_client_needs_a_look(): void
    {
        $ended = $this->compose('انتهت الحملة');
        $stopped = $this->compose('توقف العميل — المتبقي للاسترداد');
        $mistake = $this->compose('أُضيفت بالخطأ');

        $this->assertStringContainsString('data-state="ok"', $ended->html);
        $this->assertStringContainsString('data-state="watch"', $stopped->html);
        $this->assertStringContainsString('data-kind="client_stopped"', $stopped->html);
        $this->assertStringContainsString('data-state="watch"', $mistake->html);
        $this->assertStringContainsString('data-kind="mistake"', $mistake->html);
    }

    public function test_a_ready_reason_alone_is_the_chip_only_and_is_not_repeated_as_a_quote(): void
    {
        $m = $this->compose('انتهت الحملة');

        $this->assertStringContainsString('data-block="archive-chip"', $m->html);
        $this->assertStringNotContainsString('data-block="archive-note"', $m->html);
    }

    public function test_the_reason_is_escaped_in_the_mail(): void
    {
        $m = $this->compose('<script>alert(1)</script> انتهت الحملة');

        $this->assertStringNotContainsString('<script>', $m->html);
        $this->assertStringContainsString('&lt;script&gt;', $m->html);
    }

    public function test_the_english_notice_reads_stopped_and_archived(): void
    {
        $m = $this->compose('Campaign ended — a temporary exhibition', 'en');

        $this->assertStringContainsString('Budget stopped and archived', $m->subject);
        $this->assertStringNotContainsString('removed', $m->title.$m->body);
        $this->assertStringContainsString('data-kind="ended"', $m->html);
        $this->assertStringContainsString('a temporary exhibition', $m->html);
    }

    public function test_reason_kinds_are_read_from_the_dialogs_ready_phrases_in_either_language_and_typing_variants(): void
    {
        $this->assertSame('ended', BudgetArchiveReason::kind('انتهت الحملة لأنها مؤقتة'));
        $this->assertSame('client_stopped', BudgetArchiveReason::kind('توقف العميل'));
        $this->assertSame('client_stopped', BudgetArchiveReason::kind('Client stopped — balance to refund'));
        $this->assertSame('mistake', BudgetArchiveReason::kind('اضيفت بالخطأ'));
        $this->assertSame('mistake', BudgetArchiveReason::kind('Added by mistake'));
        $this->assertSame('other', BudgetArchiveReason::kind('قرار إداري'));
        $this->assertSame('other', BudgetArchiveReason::kind(''));
        $this->assertTrue(BudgetArchiveReason::isOnlyPreset('انتهت الحملة'));
        $this->assertFalse(BudgetArchiveReason::isOnlyPreset('انتهت الحملة — معرض'));
    }

    public function test_stopping_a_budget_raises_the_notice_with_what_it_held_and_the_kind_of_reason(): void
    {
        $reader = $this->reader();
        $project = $this->newProject('Expo');
        $this->addBudget($project, 7_000);
        // The addition's own notice is not under test, and a void raised in the same minute is grouped into it.
        DB::table('notification_outbox')->where('tenant_id', $this->tenant->id)->delete();

        $this->actingAs($this->finance, 'sanctum')->postJson('/api/v1/funding/projects/'.$project->id.'/void', [
            'reason' => 'انتهت الحملة — معرض مؤقت وانتهى', 'idempotency_key' => (string) Str::uuid(),
        ])->assertOk();

        $rows = DB::table('notification_outbox')->where('tenant_id', $this->tenant->id)->where('recipient_user_id', $reader->id)
            ->where('event_key', 'budget.changed')->get();
        $payload = [];
        foreach ($rows as $row) {
            $candidate = (array) json_decode((string) $row->payload, true);
            if (($candidate['variant'] ?? null) === 'deleted') {
                $payload = $candidate;
            }
        }
        $this->assertNotSame([], $payload, 'a notice with variant deleted must be queued for the owner');
        $this->assertSame('ended', $payload['reason_kind']);
        $this->assertSame(7000.0, (float) $payload['approved_sar']);
        $this->assertArrayHasKey('spent', $payload);
        $this->assertStringContainsString('معرض مؤقت وانتهى', (string) $payload['reason']);
    }
}
