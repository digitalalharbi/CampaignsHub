<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domains\Agents\Models\ActionProposal;
use App\Domains\Agents\Support\ProposalBrief;
use App\Domains\Automation\Models\AutomationRule;
use App\Domains\Campaigns\Models\ExternalAd;
use App\Domains\Notifications\Engine\Content\CatalogMessageComposer;
use App\Domains\Notifications\Engine\Data\Delivery;
use App\Domains\Notifications\Engine\Data\Recipient;
use App\Domains\Notifications\Engine\Enums\Channel;
use App\Domains\Notifications\Engine\Enums\Priority;
use App\Domains\Notifications\Engine\Enums\Scope;
use App\Domains\Notifications\Support\MailLinkContext;
use App\Domains\Projects\Models\Project;
use App\Domains\Tenancy\Context\TenantContext;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Tests\Support\FundingFixtures;
use Tests\TestCase;

/**
 * PROPOSAL-MAIL-DETAIL-001 — Owner 2026-12-22: «اقتراح في NASEL بانتظار موافقتك» said nothing. The notice now names the
 * decision, the object and its platform, what the rule saw, where it sits and until when it stands; and an Arabic subject
 * keeps each dash on the Arabic side of a Latin name (MAIL-SUBJECT-BIDI-001).
 */
final class ProposalMailDetailTest extends TestCase
{
    use FundingFixtures;
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        Carbon::setTestNow(Carbon::parse('2026-12-22 07:00:00', 'UTC'));
        $this->bootFunding();
        app(TenantContext::class)->setTenantId((string) $this->tenant->id);
    }

    protected function tearDown(): void
    {
        MailLinkContext::forget();
        Carbon::setTestNow();
        parent::tearDown();
    }

    private function pausedAd(Project $project): ActionProposal
    {
        $campaign = $this->campaignOf($project, 'snapchat');
        $campaign->forceFill(['name' => 'Riwaq Leads'])->save();
        $ad = new ExternalAd;
        $ad->forceFill([
            'id' => (string) Str::uuid(), 'tenant_id' => $this->tenant->id, 'project_id' => $project->id, 'provider' => 'snapchat',
            'external_id' => 'ad-77', 'name' => 'Riwaq Story 3', 'status' => 'active', 'external_campaign_id' => $campaign->id,
        ])->save();
        $rule = AutomationRule::withoutGlobalScopes()->create([
            'tenant_id' => $this->tenant->id, 'project_id' => $project->id, 'name' => 'إيقاف الإعلانات الضعيفة', 'enabled' => true,
            'mode' => 'recommend', 'level' => 'ad', 'scope' => [], 'logic' => 'all', 'conditions' => [], 'action' => ['type' => 'pause'],
            'schedule' => [], 'cooldown_hours' => 24, 'min_spend' => 0, 'currency' => 'USD',
        ]);

        return ActionProposal::query()->create([
            'tenant_id' => $this->tenant->id, 'project_id' => $project->id, 'agent_key' => 'rules', 'provider' => 'snapchat',
            'external_account_id' => (string) $this->account($project, 'snapchat')->id, 'target_type' => 'ad', 'target_external_id' => 'ad-77',
            'action' => 'pause', 'payload' => [], 'currency' => 'USD', 'status' => 'pending', 'idempotency_key' => 'k'.uniqid(),
            'reason' => 'Rule «إيقاف الإعلانات الضعيفة»: spend@7d = 412.5; result_count@7d = 0',
            'evidence' => ['rule_id' => (string) $rule->getKey(), 'figures' => ['spend@7d' => 412.5, 'result_count@7d' => 0.0]],
            'expires_at' => Carbon::parse('2026-12-23 07:00:00', 'UTC'),
        ]);
    }

    /** @param array<string, mixed> $payload */
    private function compose(Project $project, array $payload, string $locale = 'ar'): object
    {
        $reader = $this->owner();
        DB::table('memberships')->where('user_id', $reader->id)->where('tenant_id', $this->tenant->id)->update(['portal' => 'agency']);
        $delivery = new Delivery(
            id: (string) Str::uuid(), reference: 'N-261222-ABCDEFGH', tenantId: (string) $this->tenant->id, eventKey: 'recommendation.awaiting_approval',
            scope: Scope::Internal, channel: Channel::Email, priority: Priority::Important,
            recipient: Recipient::user((int) $reader->id, (string) $reader->email, $locale, 'admin'),
            projectId: (string) $project->id, subscriptionId: null,
            payload: array_merge(['workspace_name' => 'Mohammed Alharbi', 'project_name' => 'NASEL', 'client_name' => 'NASEL'], $payload),
            contentVersion: 1, attempts: 0,
        );

        return app(CatalogMessageComposer::class)->compose($delivery);
    }

    public function test_the_brief_names_the_decision_the_object_and_what_the_rule_saw(): void
    {
        $brief = ProposalBrief::of($this->pausedAd($this->newProject('NASEL', 'NASEL')))['ar'];

        $this->assertSame('إيقاف الإعلان', $brief['decision']);
        $this->assertSame('إيقاف الإعلان «Riwaq Story 3» على سناب شات', $brief['headline']);
        $this->assertSame('رصدت القاعدة «إيقاف الإعلانات الضعيفة»', $brief['happened']);
        $this->assertSame([
            ['label' => 'الإنفاق (آخر 7 أيام حتى أمس)', 'value' => '412.50 $'],
            ['label' => 'النتيجة حسب الهدف (آخر 7 أيام حتى أمس)', 'value' => '0'],
        ], $brief['figures']);
        $labels = array_column($brief['facts'], 'value', 'label');
        $this->assertSame('سناب شات', $labels['المنصة']);
        $this->assertSame('Riwaq Leads', $labels['الحملة']);
        $this->assertSame('قاعدة أتمتة: إيقاف الإعلانات الضعيفة', $labels['مصدر الطلب']);
        $this->assertSame('23 ديسمبر، 10:00', $brief['expires']);
        $this->assertArrayNotHasKey('يُلغى تلقائيًا', $labels);
    }

    public function test_the_mail_draws_what_waits_and_why_and_the_subject_keeps_its_dashes_apart(): void
    {
        $project = $this->newProject('NASEL', 'NASEL');
        $m = $this->compose($project, ['proposal' => ProposalBrief::of($this->pausedAd($project))]);

        $this->assertSame('بانتظار قرارك: إيقاف الإعلان', $m->title);
        $this->assertSame('إيقاف الإعلان «Riwaq Story 3» على سناب شات.', $m->body);
        $this->assertStringContainsString('data-block="decision-flow"', $m->html);
        $this->assertStringContainsString('data-block="decision-facts"', $m->html);
        $this->assertStringContainsString('412.50 $', $m->html);
        $this->assertStringContainsString('راجع الطلب واتخذ القرار', $m->html);
        $this->assertSame(1, substr_count($m->html, '23 ديسمبر، 10:00'));
        $this->assertStringContainsString('لا يُنفَّذ شيء قبل قرارك', $m->html);
        $this->assertStringNotContainsString('اقتراح في NASEL بانتظار موافقتك', $m->html.$m->text);
        $this->assertSame("NASEL\u{200F} — \u{200F}Mohammed Alharbi\u{200F} — \u{200F}بانتظار قرارك: إيقاف الإعلان", $m->subject);
        $this->assertStringContainsString('الإنفاق (آخر 7 أيام حتى أمس): 412.50 $', $m->text);
    }

    public function test_english_reads_the_same_facts(): void
    {
        $project = $this->newProject('NASEL', 'NASEL');
        $m = $this->compose($project, ['proposal' => ProposalBrief::of($this->pausedAd($project))], 'en');

        $this->assertSame('Awaiting your decision: pause the ad', $m->title);
        $this->assertStringContainsString('Pause the ad «Riwaq Story 3» on Snapchat', $m->body);
        $this->assertSame('NASEL — Mohammed Alharbi — '.$m->title, $m->subject);
    }

    public function test_a_budget_raise_says_from_and_to(): void
    {
        $project = $this->newProject('NASEL', 'NASEL');
        $campaign = $this->campaignOf($project, 'meta');
        $campaign->forceFill(['daily_budget' => 100])->save();
        $p = ActionProposal::query()->create([
            'tenant_id' => $this->tenant->id, 'project_id' => $project->id, 'agent_key' => 'assistant', 'provider' => 'meta',
            'external_account_id' => (string) $this->account($project, 'meta')->id, 'target_type' => 'campaign', 'target_external_id' => 'meta-cmp',
            'action' => 'set_daily_budget', 'payload' => ['daily_budget' => 120], 'currency' => 'USD', 'status' => 'pending',
            'idempotency_key' => 'k'.uniqid(), 'reason' => 'أفضل تكلفة نتيجة في المشروع خلال أسبوع.',
        ]);

        $brief = ProposalBrief::of($p)['ar'];

        $this->assertSame('رفع الميزانية اليومية 20%: من 100.00 $ إلى 120.00 $', $brief['decision']);
        $this->assertSame('أفضل تكلفة نتيجة في المشروع خلال أسبوع.', $brief['why']);
        $this->assertSame('المساعد', array_column($brief['facts'], 'value', 'label')['مصدر الطلب']);
        $this->assertSame('بانتظار قرارك: رفع الميزانية اليومية 20%', $this->compose($project, ['proposal' => ProposalBrief::of($p)])->title);
    }

    public function test_a_notice_raised_before_the_brief_still_reads_as_a_request(): void
    {
        $m = $this->compose($this->newProject('NASEL', 'NASEL'), []);

        $this->assertSame('طلب تغيير بانتظار قرارك', $m->title);
        $this->assertStringNotContainsString('decision-flow', $m->html);
    }
}
