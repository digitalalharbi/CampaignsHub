<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domains\Notifications\Engine\Content\CatalogMessageComposer;
use App\Domains\Notifications\Engine\Data\Delivery;
use App\Domains\Notifications\Engine\Data\Recipient;
use App\Domains\Notifications\Engine\Enums\Channel;
use App\Domains\Notifications\Engine\Enums\Priority;
use App\Domains\Notifications\Engine\Enums\Scope;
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
 * NOTIFY-CLIENT-PROJECT-001 — Owner 2026-12-16: when the accountant adds or corrects a budget (and for any notice), the message says
 * «for client X, project Z», not the project alone — a client may have several projects (جمعية افق, ديوان القهوة 1k).
 *
 * The words change only: the template is untouched and the payload's own `project_name` stays the project's name.
 */
final class NotificationClientAndProjectNameTest extends TestCase
{
    use FundingFixtures;
    use RefreshDatabase;

    private ?User $reader = null;

    protected function setUp(): void
    {
        parent::setUp();
        Carbon::setTestNow(Carbon::parse('2026-12-16 09:00:00', 'UTC'));
        $this->bootFunding();
    }

    protected function tearDown(): void
    {
        MailLinkContext::forget();
        Carbon::setTestNow();
        parent::tearDown();
    }

    private function reader(): User
    {
        if ($this->reader === null) {
            $this->reader = $this->owner();
            DB::table('memberships')->where('user_id', $this->reader->id)->where('tenant_id', $this->tenant->id)->update(['portal' => 'agency']);
        }

        return $this->reader;
    }

    /** @param array<string, mixed> $payload */
    private function compose(array $payload, string $locale = 'ar', string $variant = 'added'): object
    {
        $project = $this->newProject('Launch');
        $admin = $this->reader();
        $delivery = new Delivery(
            id: (string) Str::uuid(), reference: 'N-261216-ABCDEFGH', tenantId: (string) $this->tenant->id, eventKey: 'budget.changed',
            scope: Scope::Internal, channel: Channel::Email, priority: Priority::Important,
            recipient: Recipient::user((int) $admin->id, (string) $admin->email, $locale, 'admin'),
            projectId: (string) $project->id, subscriptionId: null,
            payload: array_merge([
                'workspace_name' => 'SMARTCODE', 'actor' => 'Accountant', 'variant' => $variant,
                'amount' => '5,000 ر.س', 'before' => '1,000 ر.س', 'after' => '6,000 ر.س', 'reference' => 'R-1', 'reason' => 'fix',
            ], $payload), contentVersion: 1, attempts: 0,
        );
        app(TenantContext::class)->setTenantId((string) $this->tenant->id);

        return app(CatalogMessageComposer::class)->compose($delivery);
    }

    public function test_an_added_budget_names_the_client_and_the_project_everywhere_the_message_shows(): void
    {
        foreach (['ar', 'en'] as $locale) {
            $m = $this->compose(['project_name' => 'Rahab', 'client_name' => 'Ofq'], $locale);

            // MAIL-SUBJECT-BIDI-001: an Arabic subject holds a right-to-left mark around each separator; the words are the same.
            $this->assertStringContainsString('Ofq — Rahab', str_replace("\u{200F}", '', $m->subject), $locale);
            $this->assertStringContainsString('Ofq — Rahab', $m->body, $locale);
            $this->assertStringContainsString('Ofq — Rahab', $m->html, $locale);
            $this->assertStringContainsString('Ofq — Rahab', $m->text, $locale);
        }
    }

    public function test_a_correction_names_both_as_well(): void
    {
        $m = $this->compose(['project_name' => 'Rahab', 'client_name' => 'Ofq'], 'ar', 'edited');

        $this->assertStringContainsString('Ofq — Rahab', $m->body);
        $this->assertStringContainsString('Ofq — Rahab', str_replace("\u{200F}", '', $m->subject));
    }

    public function test_the_same_name_is_said_once_never_repeated(): void
    {
        $m = $this->compose(['project_name' => 'Ofq', 'client_name' => 'ofq']);

        $this->assertStringNotContainsString('Ofq — Ofq', $m->subject.$m->body.$m->html);
        $this->assertStringNotContainsString('ofq — Ofq', $m->subject.$m->body.$m->html);
        $this->assertStringContainsString('Ofq', $m->body);
    }

    public function test_without_a_client_name_the_message_is_exactly_what_it_was(): void
    {
        $m = $this->compose(['project_name' => 'Rahab']);

        $this->assertStringContainsString('Rahab', $m->body);
        $this->assertStringNotContainsString(' — Rahab', $m->body);
        $this->assertStringStartsWith('Rahab — SMARTCODE', str_replace("\u{200F}", '', $m->subject));
    }

    public function test_the_scope_helper_covers_every_pair(): void
    {
        $this->assertSame('Ofq — Rahab', CatalogMessageComposer::scope('Ofq', 'Rahab'));
        $this->assertSame('Rahab', CatalogMessageComposer::scope('', 'Rahab'));
        $this->assertSame('Rahab', CatalogMessageComposer::scope('  rahab ', 'Rahab'));
        $this->assertSame('Ofq', CatalogMessageComposer::scope('Ofq', ''));
        $this->assertSame('', CatalogMessageComposer::scope('', ''));
    }
}
