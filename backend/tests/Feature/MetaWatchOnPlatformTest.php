<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domains\Campaigns\Models\ExternalCreative;
use App\Domains\Campaigns\Models\UnifiedCampaign;
use App\Domains\Campaigns\Services\CreativePresenter;
use App\Domains\ClientWorkspaces\Models\ClientWorkspace;
use App\Domains\Projects\Models\Project;
use App\Domains\Tenancy\Context\TenantContext;
use App\Domains\Tenancy\Models\Tenant;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/**
 * META-WATCH-ON-PLATFORM-001 — an ad whose film Meta will not hand us can still be watched where it runs.
 *
 * Meta refuses the video nodes (code 10) without a Page permission, so the link's film stays a cover. The
 * platform's own shareable preview is already stored (`preview_url`); it is a page, not a picture, so it is
 * offered as a link and only when it is a Meta-owned https address.
 */
final class MetaWatchOnPlatformTest extends TestCase
{
    use RefreshDatabase;

    private Tenant $tenant;

    private Project $project;

    private UnifiedCampaign $campaign;

    protected function setUp(): void
    {
        parent::setUp();
        $this->tenant = Tenant::create(['name' => 'A', 'slug' => 'a-'.uniqid(), 'status' => 'active']);
        app(TenantContext::class)->setTenantId($this->tenant->id);
        $client = ClientWorkspace::create([
            'tenant_id' => $this->tenant->id, 'name' => 'C', 'slug' => 'c-'.uniqid(),
            'mode' => 'managed', 'status' => 'active', 'client_status' => 'active',
        ]);
        $this->project = Project::create([
            'tenant_id' => $this->tenant->id, 'client_workspace_id' => $client->id, 'name' => 'P', 'status' => 'active',
        ]);
        $this->campaign = UnifiedCampaign::create([
            'tenant_id' => $this->tenant->id, 'project_id' => $this->project->id,
            'provider' => 'meta', 'external_id' => 'c-1', 'name' => 'Campaign', 'status' => 'active', 'objective' => 'sales',
        ]);
    }

    public function test_a_meta_ad_offers_its_shareable_preview(): void
    {
        $this->assertSame('https://fb.me/abc123', $this->watch('meta', 'https://fb.me/abc123'));
        $this->assertSame('https://www.facebook.com/ads/api/preview_iframe.php?d=x', $this->watch('meta', 'https://www.facebook.com/ads/api/preview_iframe.php?d=x'));
    }

    public function test_only_meta_owned_https_addresses_are_offered(): void
    {
        $this->assertNull($this->watch('meta', 'http://fb.me/abc'), 'plain http is never linked');
        $this->assertNull($this->watch('meta', 'https://evil.example/fb.me/abc'), 'a foreign host is withheld');
        $this->assertNull($this->watch('meta', 'https://notfacebook.com/x'), 'a lookalike host is withheld');
        $this->assertNull($this->watch('meta', null));
    }

    public function test_another_provider_never_gets_a_watch_link(): void
    {
        $this->assertNull($this->watch('tiktok', 'https://fb.me/abc123'));
    }

    private function watch(string $provider, ?string $previewUrl): ?string
    {
        $creative = ExternalCreative::create([
            'tenant_id' => $this->tenant->id,
            'project_id' => $this->project->id,
            'campaign_id' => $this->campaign->id,
            'provider' => $provider,
            'external_creative_id' => 'ec-'.uniqid(),
            'name' => 'Ad',
            'format' => 'video',
            'preview_url' => $previewUrl,
        ]);

        return app(CreativePresenter::class)->preview($creative)['watch_url'];
    }
}
