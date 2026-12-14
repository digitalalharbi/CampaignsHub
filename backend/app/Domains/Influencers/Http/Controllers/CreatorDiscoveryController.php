<?php

declare(strict_types=1);

namespace App\Domains\Influencers\Http\Controllers;

use App\Domains\Audit\AuditLogger;
use App\Domains\Influencers\Discovery\CreatorSources;
use App\Domains\Influencers\Models\Influencer;
use App\Domains\Social\Services\SocialReadFailed;
use App\Domains\Tenancy\Enums\Portal;
use App\Http\Controllers\Controller;
use App\Support\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\ValidationException;

/** CREATOR-DISCOVERY-API-001 — «اكتشف» read straight from the platforms, and a found creator kept on the roster. */
final class CreatorDiscoveryController extends Controller
{
    /** GET /influencers/network/live */
    public function sources(Request $request): JsonResponse
    {
        $this->can($request, 'influencers.view');

        return ApiResponse::success(array_map(static fn ($s): array => ['platform' => $s->platform(), 'state' => $s->state()], CreatorSources::all()));
    }

    /** GET /influencers/network/live/{platform} */
    public function search(Request $request, string $platform): JsonResponse
    {
        $this->can($request, 'influencers.view');
        $filters = $request->validate([
            'q' => ['nullable', 'string', 'max:100'],
            'country' => ['nullable', 'string', 'size:2', 'alpha'],
            'min_followers' => ['nullable', 'integer', 'min:0'],
            'max_followers' => ['nullable', 'integer', 'min:0'],
            'page' => ['nullable', 'string', 'max:500'],
        ]);

        return ApiResponse::success($this->ask(fn () => CreatorSources::for($platform)->search($filters)));
    }

    /** GET /influencers/network/live/{platform}/{handle} */
    public function profile(Request $request, string $platform, string $handle): JsonResponse
    {
        $this->can($request, 'influencers.view');

        return ApiResponse::success($this->ask(fn () => CreatorSources::for($platform)->profile(ltrim($handle, '@'))));
    }

    /** POST /influencers/network/live/{platform}/{handle} — keep them on the roster; the figures are read again here. */
    public function keep(Request $request, string $platform, string $handle, AuditLogger $audit): JsonResponse
    {
        $this->can($request, 'influencers.manage');
        $p = $this->ask(fn () => CreatorSources::for($platform)->profile(ltrim($handle, '@')));
        $name = (string) ($p['handle'] ?? $handle);

        $creator = Influencer::query()->whereRaw('lower(handle) = ?', [mb_strtolower($name)])
            ->whereRaw('lower(primary_platform) = ?', [$platform])->first()
            ?? new Influencer(['handle' => $name, 'primary_platform' => $platform, 'status' => 'active']);

        // A figure the platform did not give never erases one already held.
        $creator->fill(array_filter([
            'name' => $p['name'] ?? $name,
            'profile_url' => $p['url'] ?? null,
            'followers' => $p['followers'] ?? null,
            'engagement_rate' => isset($p['engagement_rate']) ? min((float) $p['engagement_rate'], 100) : null,
            'country' => $p['country'] ?? null,
            'audience' => ($p['audience'] ?? []) ?: null,
        ], static fn ($v) => $v !== null));
        $creator->metrics = array_filter(['avatar_url' => $p['avatar_url'] ?? null], static fn ($v) => $v !== null)
            + ['as_of' => now()->toDateString(), 'source' => 'platform'] + ($creator->metrics ?? []);
        $creator->save();

        $audit->log(action: 'influencers.network.kept', entityType: Influencer::class, entityId: (string) $creator->getKey(), after: ['platform' => $platform, 'handle' => $name]);

        return ApiResponse::success(['id' => (string) $creator->getKey()]);
    }

    /**
     * The platform's own refusal is the answer the person needs.
     *
     * @template T
     *
     * @param  callable(): T  $read
     * @return T
     */
    private function ask(callable $read): mixed
    {
        try {
            return $read();
        } catch (SocialReadFailed $e) {
            throw ValidationException::withMessages(['platform' => $e->getMessage()]);
        }
    }

    private function can(Request $request, string $permission): void
    {
        abort_unless(Portal::Influencers->isEnabled(), 403, __('api.portal_unavailable'));
        abort_unless((bool) $request->user()?->hasPermission($permission), 403);
    }
}
