<?php

declare(strict_types=1);

namespace App\Domains\Social\Http;

use App\Domains\Audit\AuditLogger;
use App\Domains\Influencers\Models\Influencer;
use App\Domains\Integrations\Catalogue\ProviderCatalogue;
use App\Domains\Integrations\Catalogue\ProviderKind;
use App\Domains\Integrations\Configuration\ProviderConfigurationService;
use App\Domains\Integrations\OAuth\AuthorizationState;
use App\Domains\Integrations\OAuth\PlatformCredentials;
use App\Domains\Integrations\OAuth\ProjectJourney;
use App\Domains\Integrations\Support\ProviderErrorText;
use App\Domains\Projects\Access\ProjectAbilities;
use App\Domains\Projects\Access\ProjectCapability;
use App\Domains\Projects\Models\Project;
use App\Domains\Social\Jobs\SyncSocialConnectionJob;
use App\Domains\Social\Models\SocialConnection;
use App\Domains\Social\Models\SocialPost;
use App\Domains\Social\Models\SocialProfile;
use App\Domains\Social\Models\SocialProfileDay;
use App\Domains\Social\Services\SocialOAuth;
use App\Domains\Tenancy\Context\TenantContext;
use App\Http\Controllers\Controller;
use App\Support\ApiResponse;
use App\Support\Frontend;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;
use Throwable;

/**
 * SOCIAL-ACCOUNTS-001 — a project's social and creator profiles.
 *
 * Reading needs the project's analytics; connecting, linking and disconnecting need its integrations. The
 * consent is the profile owner's own: what is shown is what that person let the platform tell us.
 */
final class SocialController extends Controller
{
    public function __construct(
        private readonly SocialOAuth $oauth,
        private readonly ProviderConfigurationService $settings,
        private readonly ProjectAbilities $abilities,
    ) {}

    /** GET /projects/{project}/social — the platforms on offer, and what this project has connected. */
    public function index(Request $request, string $project): JsonResponse
    {
        $this->project($request, $project, ProjectCapability::ANALYTICS_VIEW);

        $connections = SocialConnection::query()->where('project_id', $project)->where('status', '!=', 'disconnected')->get()->keyBy('id');
        $profiles = SocialProfile::query()->where('project_id', $project)->orderByDesc('followers')->get();
        $growth = $this->growth($profiles->modelKeys());

        $platforms = [];

        foreach (ProviderCatalogue::ofKind(ProviderKind::Social) as $definition) {
            $available = $this->settings->isEnabled($definition->key) && $this->settings->isConfigured($definition->key);
            $mine = $connections->where('provider', $definition->key);
            $platforms[] = [
                'key' => $definition->key,
                'label' => $definition->label,
                'label_ar' => $definition->labelAr,
                'available' => $available,
                'linked' => $profiles->where('provider', $definition->key)->whereIn('social_connection_id', $connections->keys())->count(),
                'needs_reconnect' => $mine->contains(fn (SocialConnection $c) => $c->status === 'error'),
                'connections' => $mine->map(fn (SocialConnection $c) => [
                    'id' => $c->getKey(), 'status' => $c->status, 'last_error' => $c->last_error,
                ])->values()->all(),
            ];
        }

        return ApiResponse::success([
            'platforms' => $platforms,
            'profiles' => $profiles->map(fn (SocialProfile $p) => [
                'id' => $p->getKey(),
                'provider' => $p->provider,
                'handle' => $p->handle,
                'name' => $p->name,
                'avatar_url' => $p->avatar_url,
                'url' => $p->url,
                'followers' => $p->followers,
                'followers_change' => $growth[$p->getKey()] ?? null,
                'posts_count' => $p->posts_count,
                'influencer_id' => $p->influencer_id,
                'connected' => $connections->has($p->social_connection_id),
                'last_synced_at' => $p->last_synced_at?->toIso8601String(),
                'last_error' => $p->last_error,
            ])->values()->all(),
        ]);
    }

    /** GET /projects/{project}/social/profiles/{profile}/posts */
    public function posts(Request $request, string $project, string $profile): JsonResponse
    {
        $this->project($request, $project, ProjectCapability::ANALYTICS_VIEW);
        SocialProfile::query()->where('project_id', $project)->findOrFail($profile);

        return ApiResponse::success(
            SocialPost::query()->where('social_profile_id', $profile)->orderByDesc('published_at')->limit(50)->get([
                'id', 'kind', 'caption', 'url', 'thumbnail_url', 'published_at', 'views', 'reach', 'likes', 'comments', 'shares', 'saves',
            ]),
        );
    }

    /** POST /projects/{project}/social/{provider}/oauth/start */
    public function start(Request $request, string $project, string $provider, TenantContext $tenant): JsonResponse
    {
        abort_unless($request->user()->hasPermission('integrations.connect'), 403);
        $this->project($request, $project, ProjectCapability::INTEGRATIONS_MANAGE);
        $creds = $this->credentials($provider);

        if (! $this->settings->isEnabled($creds->platform) || ! $creds->isConfigured()) {
            return ApiResponse::error(message: 'This platform is not available yet.', meta: ['provider' => $creds->platform], status: 422);
        }

        $validated = $request->validate(['return_portal' => ['sometimes', 'nullable', Rule::in(ProjectJourney::PORTALS)]]);
        $verifier = $this->oauth->verifier($creds);

        $state = AuthorizationState::issue(
            tenantId: (string) $tenant->tenantId(),
            provider: $creds->platform,
            userId: $request->user()->getKey(),
            extra: array_filter([
                'project_id' => $project, 'return_portal' => $validated['return_portal'] ?? null, 'code_verifier' => $verifier,
            ]),
        );

        return ApiResponse::success([
            'provider' => $creds->platform,
            'authorization_url' => $this->oauth->authorizationUrl($creds, $state, $verifier),
        ]);
    }

    /**
     * POST /projects/{project}/social/{provider}/creator-link (SOCIAL-CREATOR-LINK-001).
     *
     * A link the agency sends to a creator, who signs in at the platform on their own device and needs no account here.
     * It is good for one connection, within seven days, and carries nothing readable.
     */
    public function creatorLink(Request $request, string $project, string $provider, TenantContext $tenant): JsonResponse
    {
        abort_unless($request->user()->hasPermission('integrations.connect') && $request->user()->hasPermission('influencers.manage'), 403);
        $this->project($request, $project, ProjectCapability::INTEGRATIONS_MANAGE);
        $creds = $this->credentials($provider);

        if (! $this->settings->isEnabled($creds->platform) || ! $creds->isConfigured()) {
            return ApiResponse::error(message: 'This platform is not available yet.', meta: ['provider' => $creds->platform], status: 422);
        }

        $validated = $request->validate(['influencer_id' => ['required', 'uuid', Rule::exists('influencers', 'id')->where('tenant_id', $tenant->tenantId())]]);
        $expires = now()->addDays(7);

        $token = Crypt::encryptString((string) json_encode([
            'tenant_id' => (string) $tenant->tenantId(), 'project_id' => $project, 'provider' => $creds->platform,
            'influencer_id' => $validated['influencer_id'], 'user_id' => $request->user()->getKey(),
            'nonce' => Str::random(32), 'expires' => $expires->getTimestamp(),
        ]));

        return ApiResponse::success([
            'url' => rtrim((string) config('ad_platforms.redirect_base', config('app.url')), '/').'/api/v1/social/creator-link/'.$token,
            'expires_at' => $expires->toIso8601String(),
        ]);
    }

    /** GET /social/creator-link/{token} — public; sends the creator to the platform's own consent screen. */
    public function openCreatorLink(string $token, TenantContext $tenant): RedirectResponse|Response
    {
        try {
            $invite = json_decode(Crypt::decryptString($token), true, 4, JSON_THROW_ON_ERROR);
        } catch (Throwable) {
            return $this->page(false);
        }

        if ($invite['expires'] < now()->getTimestamp() || Cache::has('social-invite:'.$invite['nonce'])) {
            return $this->page(false);
        }

        $tenant->setTenantId($invite['tenant_id']);
        $creds = $this->credentials($invite['provider']);

        if (! $this->settings->isEnabled($creds->platform) || ! $creds->isConfigured()
            || ! ProjectJourney::mayStillLink($invite, $invite['tenant_id'], $invite['project_id'])) {
            return $this->page(false);
        }

        $verifier = $this->oauth->verifier($creds);

        $state = AuthorizationState::issue(
            tenantId: $invite['tenant_id'],
            provider: $creds->platform,
            userId: $invite['user_id'],
            extra: array_filter([
                'project_id' => $invite['project_id'], 'influencer_id' => $invite['influencer_id'],
                'invite' => $invite['nonce'], 'code_verifier' => $verifier,
            ]),
        );

        return redirect()->away($this->oauth->authorizationUrl($creds, $state, $verifier));
    }

    /** GET /oauth/social/{provider}/callback — public; trusts only the single-use state it claims. */
    public function callback(Request $request, string $provider, TenantContext $tenant, AuditLogger $audit): RedirectResponse|Response
    {
        $creds = $this->credentials($provider);
        $record = AuthorizationState::claim((string) $request->query('state', ''), $creds->platform);

        if ($record === null) {
            return $this->back(null, $creds->platform, 'invalid_state');
        }

        $code = (string) $request->query('code', '');
        // A creator has no page here to return to: they are answered where they stand.
        $invite = isset($record['invite']) ? (string) $record['invite'] : null;

        if ($request->has('error') || $code === '') {
            return $invite === null ? $this->back($record, $creds->platform, 'denied') : $this->page(false);
        }

        $tenantId = (string) $record['tenant_id'];
        $tenant->setTenantId($tenantId);
        $projectId = (string) $record['project_id'];

        // Proven again: the project may be gone, or the person no longer allowed to link to it.
        if (! ProjectJourney::mayStillLink($record, $tenantId, $projectId)) {
            return $invite === null ? $this->back(null, $creds->platform, 'project_refused') : $this->page(false);
        }

        try {
            $tokens = $this->oauth->exchange($creds, $code, $record['code_verifier'] ?? null);
        } catch (Throwable $e) {
            return $invite === null ? $this->back($record, $creds->platform, 'failed', ProviderErrorText::forDisplay($e->getMessage())) : $this->page(false);
        }

        // Spent only now, so a creator who pressed «Cancel» may use the same link again.
        if ($invite !== null && ! Cache::add('social-invite:'.$invite, true, now()->addDays(8))) {
            return $this->page(false);
        }

        $connection = SocialConnection::create([
            'tenant_id' => $tenantId,
            'project_id' => $projectId,
            'influencer_id' => $record['influencer_id'] ?? null,
            'provider' => $creds->platform,
            'access_token' => $tokens['access_token'],
            'refresh_token' => $tokens['refresh_token'],
            'token_expires_at' => $tokens['expires_at'],
            'scopes' => $tokens['scopes'],
            'status' => 'connected',
            'created_by' => $record['user_id'] ?? null,
        ]);

        $audit->log(action: 'integration.social.connected', entityType: SocialConnection::class, entityId: (string) $connection->getKey(), after: ['provider' => $creds->platform]);

        SyncSocialConnectionJob::dispatch((string) $connection->getKey());

        return $invite === null ? $this->back($record, $creds->platform, 'connected') : $this->page(true);
    }

    /** POST /projects/{project}/social/connections/{connection}/sync */
    public function sync(Request $request, string $project, string $connection): JsonResponse
    {
        $this->project($request, $project, ProjectCapability::INTEGRATIONS_MANAGE);
        $row = SocialConnection::query()->where('project_id', $project)->findOrFail($connection);
        SyncSocialConnectionJob::dispatch((string) $row->getKey());

        return ApiResponse::success(['queued' => true]);
    }

    /** DELETE /projects/{project}/social/connections/{connection} — forgets the tokens; what was read stays. */
    public function disconnect(Request $request, string $project, string $connection, AuditLogger $audit): JsonResponse
    {
        abort_unless($request->user()->hasPermission('integrations.disconnect'), 403);
        $this->project($request, $project, ProjectCapability::INTEGRATIONS_MANAGE);
        $row = SocialConnection::query()->where('project_id', $project)->findOrFail($connection);
        $row->forceFill(['status' => 'disconnected', 'access_token' => null, 'refresh_token' => null])->save();
        SocialProfile::query()->where('social_connection_id', $row->getKey())->update(['profile_token' => null]);

        $audit->log(action: 'integration.social.disconnected', entityType: SocialConnection::class, entityId: (string) $row->getKey(), after: ['provider' => $row->provider]);

        return ApiResponse::success(['disconnected' => true]);
    }

    /** PUT /projects/{project}/social/profiles/{profile}/creator — whose profile this is, on the existing roster. */
    public function creator(Request $request, string $project, string $profile, TenantContext $tenant, AuditLogger $audit): JsonResponse
    {
        abort_unless($request->user()->hasPermission('influencers.manage'), 403);
        $this->project($request, $project, ProjectCapability::INTEGRATIONS_MANAGE);
        $validated = $request->validate(['influencer_id' => ['present', 'nullable', 'uuid', Rule::exists('influencers', 'id')->where('tenant_id', $tenant->tenantId())]]);

        $row = SocialProfile::query()->where('project_id', $project)->findOrFail($profile);
        $influencer = $validated['influencer_id'] === null ? null : Influencer::query()->findOrFail($validated['influencer_id']);
        $row->forceFill(['influencer_id' => $influencer?->getKey()])->save();

        $audit->log(action: 'integration.social.creator_linked', entityType: SocialProfile::class, entityId: (string) $row->getKey(), after: ['influencer_id' => $row->influencer_id]);

        return ApiResponse::success(['influencer_id' => $row->influencer_id]);
    }

    private function project(Request $request, string $project, string $capability): void
    {
        abort_unless($request->user()->hasPermission('integrations.view'), 403);
        // Tenant-scoped, so another workspace's project is not found rather than refused.
        Project::query()->findOrFail($project);
        abort_unless($this->abilities->allows($request->user(), $project, $capability), 403);
    }

    private function credentials(string $provider): PlatformCredentials
    {
        abort_unless(ProviderCatalogue::has($provider) && ProviderCatalogue::get($provider)->kind === ProviderKind::Social, 404);

        return PlatformCredentials::for($provider);
    }

    /**
     * Followers now minus the earliest reading of the last 30 days; absent with a single reading.
     *
     * @param  list<string>  $ids
     * @return array<string,int>
     */
    private function growth(array $ids): array
    {
        $out = [];

        SocialProfileDay::query()->whereIn('social_profile_id', $ids)->whereNotNull('followers')
            ->where('date', '>=', now()->subDays(30)->toDateString())->orderBy('date')
            ->get(['social_profile_id', 'followers'])
            ->groupBy('social_profile_id')
            ->each(function ($days, $id) use (&$out): void {
                if ($days->count() > 1) {
                    $out[(string) $id] = $days->last()->followers - $days->first()->followers;
                }
            });

        return $out;
    }

    /** The one page a creator sees from us: done, or ask for a new link. Nothing of the workspace is named on it. */
    private function page(bool $done): Response
    {
        $title = $done ? 'تم الربط' : 'تعذّر الربط';
        $line = $done ? 'يمكنك إغلاق الصفحة.' : 'اطلب رابطًا جديدًا ممن أرسله لك.';

        return response(
            '<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
            ."<title>{$title}</title></head><body style=\"font-family:system-ui;background:#0b0f14;color:#e8edf2;display:grid;place-items:center;min-height:100vh;margin:0;text-align:center\">"
            ."<main><h1>{$title}</h1><p>{$line}</p></main></body></html>",
            $done ? 200 : 410,
        );
    }

    /** @param array<string,mixed>|null $record */
    private function back(?array $record, string $provider, string $outcome, ?string $reason = null): RedirectResponse
    {
        // Back to the integrations page's platforms tab, where the profile will appear.
        $portal = in_array($record['return_portal'] ?? null, ProjectJourney::PORTALS, true) ? $record['return_portal'] : 'app';

        return redirect()->away(Frontend::origin()."/{$portal}/integrations?".http_build_query(array_filter([
            'section' => 'platforms',
            'social' => $provider, 'outcome' => $outcome, 'reason' => $reason === null ? null : mb_substr($reason, 0, 180),
        ])));
    }
}
