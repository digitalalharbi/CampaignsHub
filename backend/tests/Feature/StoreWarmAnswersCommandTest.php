<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domains\ClientWorkspaces\Models\ClientWorkspace;
use App\Domains\Commerce\Jobs\WarmStoreAnswerJob;
use App\Domains\Commerce\Support\StoreResponseCache;
use App\Domains\Projects\Models\Project;
use App\Domains\Tenancy\Context\TenantContext;
use App\Domains\Tenancy\Models\Tenant;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Queue;
use Tests\TestCase;

/**
 * STORE-WARM-001 — `store:warm-answers` queues a build for each analytics store window read in the last three days whose kept copy
 * is missing or about to age out, for projects that still exist, and nothing while the store cache is off.
 */
final class StoreWarmAnswersCommandTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        config(['commerce.response_cache.enabled' => true]);
    }

    public function test_it_queues_what_was_read_and_leaves_what_is_fresh(): void
    {
        $project = $this->project();
        $tenant = (string) $project->tenant_id;
        $cache = app(StoreResponseCache::class);
        Carbon::setTestNow(Carbon::parse('2026-12-23 20:00:00', 'Asia/Riyadh'));
        $from = Carbon::parse('2026-12-16')->startOfDay();
        $to = Carbon::parse('2026-12-22')->endOfDay();
        $cache->answer('journey', $tenant, (string) $project->id, $from, $to);
        $cache->answer('match', $tenant, (string) $project->id, $from, $to);
        // A project that is gone is never warmed.
        $gone = $this->project();
        $cache->answer('journey', (string) $gone->tenant_id, (string) $gone->id, $from, $to);
        $gone->delete();

        // Both reads just built their copies: nothing is due.
        Queue::fake();
        $this->artisan('store:warm-answers')->expectsOutputToContain('projects 1 · windows 2 · queued 0 · already fresh 2')->assertSuccessful();
        Queue::assertNothingPushed();

        // Past midnight the rolling window is another window: built ahead, on the live-refresh queue, with the new dates.
        Carbon::setTestNow(Carbon::parse('2026-12-24 00:30:00', 'Asia/Riyadh'));
        $this->artisan('store:warm-answers')->expectsOutputToContain('queued 2')->assertSuccessful();
        Queue::assertPushedOn('live-refresh', WarmStoreAnswerJob::class);
        Queue::assertPushed(WarmStoreAnswerJob::class, fn (WarmStoreAnswerJob $job): bool => $job->projectId === (string) $project->id
            && $job->from === '2026-12-17' && $job->to === '2026-12-23');

        // The job builds it, and the morning reader is served without building.
        $job = new WarmStoreAnswerJob($tenant, (string) $project->id, 'journey', '2026-12-17', '2026-12-23', []);
        $job->handle($cache);
        $this->assertFalse($cache->due('journey', $tenant, (string) $project->id, Carbon::parse('2026-12-17')->startOfDay(), Carbon::parse('2026-12-23')->endOfDay(), [], 900));
        Carbon::setTestNow();
    }

    private function project(): Project
    {
        $tenant = Tenant::create(['name' => 'W', 'slug' => 'w-'.uniqid(), 'status' => 'active']);
        app(TenantContext::class)->setTenantId((string) $tenant->id);
        $workspace = ClientWorkspace::create(['name' => 'C', 'slug' => 'c-'.uniqid(), 'mode' => 'managed']);
        $project = Project::create(['client_workspace_id' => $workspace->id, 'name' => 'P', 'status' => 'active']);
        app(TenantContext::class)->forget();

        return $project;
    }

    public function test_switched_off_it_queues_nothing(): void
    {
        config(['commerce.response_cache.enabled' => false]);
        Queue::fake();
        $this->artisan('store:warm-answers')->expectsOutputToContain('store cache off')->assertSuccessful();
        Queue::assertNothingPushed();
    }
}
