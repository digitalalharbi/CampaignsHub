<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domains\Campaigns\Management\Write\LinkedInWriteAdapter;
use App\Domains\Campaigns\Management\Write\OpenAiAdsWriteAdapter;
use App\Domains\Campaigns\Management\Write\ProviderWriteAdapter;
use App\Domains\Campaigns\Management\Write\WriteAction;
use App\Domains\Campaigns\Management\Write\WriteAdapterRegistry;
use App\Domains\Campaigns\Management\Write\WriteLevel;
use App\Domains\Campaigns\Management\Write\WriteRefusal;
use App\Domains\Campaigns\Management\Write\WriteTarget;
use App\Domains\Campaigns\Management\Write\XWriteAdapter;
use App\Domains\Integrations\Providers\ApiAdvertisingConnector;
use Illuminate\Http\Client\PendingRequest;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Http;
use Mockery;
use Tests\TestCase;

/**
 * MCP-PARITY-001 — LinkedIn, X and ChatGPT Ads speak each platform's documented write shape, refuse what the platform
 * does not offer by its own name, and read the entity back. Live round trips need the Owner's named test account
 * (BLOCKED_EXTERNAL_CREDENTIALS); these pin the contract against the official request and response shapes.
 */
final class LinkedInXOpenAiWriteAdaptersTest extends TestCase
{
    private function connector(string $base): ApiAdvertisingConnector
    {
        $connector = Mockery::mock(ApiAdvertisingConnector::class)->makePartial();
        $connector->shouldReceive('providerRequest')->andReturnUsing(
            static fn (bool $idempotent = true, array $headers = []): PendingRequest => Http::withHeaders($headers),
        );
        $connector->shouldReceive('providerUrl')->andReturnUsing(static fn (string $path): string => $base.'/'.ltrim($path, '/'));

        return $connector;
    }

    private function target(WriteLevel $level, string $provider, string $id, string $account = 'acct1', ?string $currency = 'USD'): WriteTarget
    {
        return new WriteTarget($level, $provider, $id, $account, null, null, $currency);
    }

    public function test_the_three_providers_are_registered(): void
    {
        $registry = app(WriteAdapterRegistry::class);
        foreach (['linkedin', 'x', 'openai_ads'] as $provider) {
            $this->assertInstanceOf(ProviderWriteAdapter::class, $registry->for($provider));
        }
    }

    public function test_what_a_platform_does_not_offer_is_provider_unsupported_and_what_we_have_not_built_is_not_implemented(): void
    {
        $linkedin = new LinkedInWriteAdapter;
        $this->assertNull($linkedin->refusal(WriteLevel::Campaign, WriteAction::Pause));
        $this->assertSame(WriteRefusal::PROVIDER_UNSUPPORTED, $linkedin->refusal(WriteLevel::AdSet, WriteAction::Pause), 'LinkedIn has no ad-set level');

        $x = new XWriteAdapter;
        $this->assertNull($x->refusal(WriteLevel::AdSet, WriteAction::Pause), 'a line item is X\'s ad group');
        $this->assertSame(WriteRefusal::PROVIDER_UNSUPPORTED, $x->refusal(WriteLevel::Ad, WriteAction::Pause));
        $this->assertSame(WriteRefusal::NOT_IMPLEMENTED, $x->createRefusal());

        $openai = new OpenAiAdsWriteAdapter;
        $this->assertNull($openai->refusal(WriteLevel::Ad, WriteAction::Archive));
        $this->assertSame(WriteRefusal::PROVIDER_UNSUPPORTED, $openai->refusal(WriteLevel::Ad, WriteAction::Budget));
    }

    public function test_openai_pause_resume_and_archive_use_the_documented_state_endpoints(): void
    {
        Http::fake(['api.ads.openai.com/*' => Http::response(['id' => 'cmp_1', 'status' => 'paused'])]);
        $adapter = new OpenAiAdsWriteAdapter;
        $connector = $this->connector('https://api.ads.openai.com/v1');

        $this->assertTrue($adapter->perform($connector, $this->target(WriteLevel::Campaign, 'openai_ads', 'cmp_1'), WriteAction::Pause, [])->ok);
        $this->assertTrue($adapter->perform($connector, $this->target(WriteLevel::AdSet, 'openai_ads', 'ag_1'), WriteAction::Resume, [])->ok);
        $this->assertTrue($adapter->perform($connector, $this->target(WriteLevel::Ad, 'openai_ads', 'ad_1'), WriteAction::Archive, [])->ok);

        $urls = [];
        Http::assertSent(function (Request $r) use (&$urls): bool {
            $urls[] = $r->method().' '.$r->url();

            return true;
        });
        $this->assertSame([
            'POST https://api.ads.openai.com/v1/campaigns/cmp_1/pause',
            'POST https://api.ads.openai.com/v1/ad_groups/ag_1/activate',
            'POST https://api.ads.openai.com/v1/ads/ad_1/archive',
        ], $urls);
    }

    public function test_openai_budget_is_one_whole_replacement_object_in_micros_and_never_both_kinds(): void
    {
        Http::fake(['api.ads.openai.com/*' => Http::response(['id' => 'cmp_1', 'status' => 'active'])]);
        $adapter = new OpenAiAdsWriteAdapter;
        $connector = $this->connector('https://api.ads.openai.com/v1');
        $target = $this->target(WriteLevel::Campaign, 'openai_ads', 'cmp_1');

        $this->assertTrue($adapter->perform($connector, $target, WriteAction::Budget, ['daily_budget' => 25.5])->ok);
        Http::assertSent(fn (Request $r): bool => $r->url() === 'https://api.ads.openai.com/v1/campaigns/cmp_1'
            && $r->data() === ['budget' => ['daily_spend_limit_micros' => 25_500_000]]);

        $this->assertFalse($adapter->perform($connector, $target, WriteAction::Budget, ['daily_budget' => 10, 'lifetime_budget' => 100])->ok);
        $this->assertFalse($adapter->perform($connector, $target, WriteAction::Budget, ['daily_budget' => 0.5])->ok, 'below one whole unit');
    }

    public function test_openai_read_back_reports_status_and_budget_in_major_units(): void
    {
        Http::fake(['api.ads.openai.com/*' => Http::response([
            'id' => 'cmp_1', 'name' => 'Spring', 'status' => 'PAUSED',
            'budget' => ['daily_spend_limit_micros' => 25_500_000], 'start_time' => 1_800_000_000,
        ])]);
        $state = (new OpenAiAdsWriteAdapter)->readBack($this->connector('https://api.ads.openai.com/v1'), $this->target(WriteLevel::Campaign, 'openai_ads', 'cmp_1'));

        $this->assertSame('paused', $state['status']);
        $this->assertSame(25.5, $state['daily_budget']);
        $this->assertSame('Spring', $state['name']);
    }

    public function test_linkedin_status_is_a_partial_update_set_on_the_campaign_and_intended_status_on_a_creative(): void
    {
        Http::fake(['api.linkedin.com/*' => Http::response('', 204)]);
        $adapter = new LinkedInWriteAdapter;
        $connector = $this->connector('https://api.linkedin.com/rest');

        $this->assertTrue($adapter->perform($connector, $this->target(WriteLevel::Campaign, 'linkedin', '403469283', '558861362'), WriteAction::Pause, [])->ok);
        $this->assertTrue($adapter->perform($connector, $this->target(WriteLevel::Ad, 'linkedin', '119962155', '558861362'), WriteAction::Resume, [])->ok);

        Http::assertSent(fn (Request $r): bool => $r->url() === 'https://api.linkedin.com/rest/adAccounts/558861362/adCampaigns/403469283'
            && $r->data() === ['patch' => ['$set' => ['status' => 'PAUSED']]]
            && $r->header('X-RestLi-Method') === ['PARTIAL_UPDATE']);
        Http::assertSent(fn (Request $r): bool => str_contains($r->url(), '/creatives/urn%3Ali%3AsponsoredCreative%3A119962155')
            && $r->data() === ['patch' => ['$set' => ['intendedStatus' => 'ACTIVE']]]);
    }

    public function test_linkedin_budget_carries_the_account_currency_and_refuses_a_guess(): void
    {
        Http::fake(['api.linkedin.com/*' => Http::response('', 204)]);
        $adapter = new LinkedInWriteAdapter;
        $connector = $this->connector('https://api.linkedin.com/rest');

        $this->assertTrue($adapter->perform($connector, $this->target(WriteLevel::Campaign, 'linkedin', '1', '9', 'SAR'), WriteAction::Budget, ['daily_budget' => 30])->ok);
        Http::assertSent(fn (Request $r): bool => $r->data() === ['patch' => ['$set' => ['dailyBudget' => ['amount' => '30.00', 'currencyCode' => 'SAR']]]]);

        $this->assertFalse($adapter->perform($connector, $this->target(WriteLevel::Campaign, 'linkedin', '1', '9', null), WriteAction::Budget, ['daily_budget' => 30])->ok);
    }

    public function test_linkedin_schedule_keeps_the_immutable_start_and_moves_only_the_end(): void
    {
        Http::fake(['api.linkedin.com/*' => Http::sequence()
            ->push(['status' => 'ACTIVE', 'runSchedule' => ['start' => 1_700_000_000_000]])
            ->push('', 204)]);
        $adapter = new LinkedInWriteAdapter;
        $connector = $this->connector('https://api.linkedin.com/rest');
        $target = $this->target(WriteLevel::Campaign, 'linkedin', '1', '9');

        $this->assertTrue($adapter->perform($connector, $target, WriteAction::Schedule, ['ends_at' => '2027-01-01T00:00:00Z'])->ok);
        Http::assertSent(fn (Request $r): bool => $r->method() === 'POST'
            && ($r->data()['patch']['$set']['runSchedule']['start'] ?? null) === 1_700_000_000_000
            && ($r->data()['patch']['$set']['runSchedule']['end'] ?? null) === 1_798_761_600_000);

        $this->assertFalse($adapter->perform($connector, $target, WriteAction::Schedule, ['starts_at' => '2026-12-20T00:00:00Z'])->ok, 'the start cannot change');
    }

    public function test_x_sends_a_form_encoded_put_on_the_campaign_and_on_the_line_item(): void
    {
        Http::fake(['ads-api.x.com/*' => Http::response(['data' => ['id' => 'c1', 'entity_status' => 'PAUSED']])]);
        $adapter = new XWriteAdapter;
        $connector = $this->connector('https://ads-api.x.com/12');

        $this->assertTrue($adapter->perform($connector, $this->target(WriteLevel::Campaign, 'x', 'c1', '18ce55xvi4a'), WriteAction::Pause, [])->ok);
        $this->assertTrue($adapter->perform($connector, $this->target(WriteLevel::AdSet, 'x', 'li1', '18ce55xvi4a'), WriteAction::Resume, [])->ok);
        $this->assertTrue($adapter->perform($connector, $this->target(WriteLevel::Campaign, 'x', 'c1', '18ce55xvi4a'), WriteAction::Budget, ['daily_budget' => 12.5])->ok);

        Http::assertSent(fn (Request $r): bool => $r->method() === 'PUT'
            && $r->url() === 'https://ads-api.x.com/12/accounts/18ce55xvi4a/campaigns/c1'
            && str_contains(implode(';', $r->header('Content-Type')), 'application/x-www-form-urlencoded')
            && $r->data() === ['entity_status' => 'PAUSED']);
        Http::assertSent(fn (Request $r): bool => $r->url() === 'https://ads-api.x.com/12/accounts/18ce55xvi4a/line_items/li1' && $r->data() === ['entity_status' => 'ACTIVE']);
        Http::assertSent(fn (Request $r): bool => ($r->data()['daily_budget_amount_local_micro'] ?? null) === 12_500_000);
    }

    public function test_x_read_back_reads_the_data_envelope(): void
    {
        Http::fake(['ads-api.x.com/*' => Http::response(['data' => [
            'entity_status' => 'PAUSED', 'daily_budget_amount_local_micro' => 10_000_000, 'name' => 'Match day',
        ]])]);
        $state = (new XWriteAdapter)->readBack($this->connector('https://ads-api.x.com/12'), $this->target(WriteLevel::Campaign, 'x', 'c1', 'a'));

        $this->assertSame('paused', $state['status']);
        $this->assertSame(10.0, $state['daily_budget']);
    }

    public function test_a_platform_refusal_is_returned_and_nothing_is_claimed(): void
    {
        Http::fake(['api.ads.openai.com/*' => Http::response(['error' => ['message' => 'campaign is archived']], 409)]);
        $outcome = (new OpenAiAdsWriteAdapter)->perform($this->connector('https://api.ads.openai.com/v1'), $this->target(WriteLevel::Campaign, 'openai_ads', 'cmp_1'), WriteAction::Resume, []);

        $this->assertFalse($outcome->ok);
        $this->assertSame([], $outcome->mirror);
    }
}
