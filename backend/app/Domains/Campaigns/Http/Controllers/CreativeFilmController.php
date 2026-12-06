<?php

declare(strict_types=1);

namespace App\Domains\Campaigns\Http\Controllers;

use App\Domains\Campaigns\Models\ExternalCreative;
use App\Domains\Campaigns\Services\CoverSourceRefresher;
use App\Domains\Campaigns\Services\FilmLink;
use App\Support\ApiResponse;
use Illuminate\Contracts\Cache\LockTimeoutException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;
use Illuminate\Support\Facades\Cache;

/**
 * MEDIA-FILM-FRESH-001 — the address a player opens: a redirect to a film link that plays now.
 *
 * The token is the authority (see {@see FilmLink}): it was handed out with a preview the reader was allowed to see, it is
 * encrypted, and it dies after a few days, so no session is asked for and a client link plays exactly as the library does.
 *
 * A live stored link is followed at once. A lapsed one is asked from the platform again — once at a time per creative (a
 * lock, so a page of players cannot ask TikTok forty times for one post), and not again for ten minutes after the platform
 * gave nothing, so a post the platform keeps refusing costs one call, not one per click.
 */
final class CreativeFilmController
{
    private const REFUSED_FOR_SECONDS = 600;

    public function __invoke(string $token, CoverSourceRefresher $refresher): RedirectResponse|JsonResponse
    {
        $id = FilmLink::open($token);
        $creative = $id === null ? null : ExternalCreative::withoutGlobalScopes()->find($id);
        if ($creative === null || (bool) $creative->is_demo) {
            return $this->gone();
        }

        $url = FilmLink::playable($creative) ?? $this->renewed($creative, $refresher);

        if ($url === null) {
            return $this->gone();
        }

        return redirect()->away($url, 302, [
            // The target is a short-lived link: a cached redirect would replay a dead one.
            'Cache-Control' => 'no-store',
            'Referrer-Policy' => 'no-referrer',
        ]);
    }

    private function renewed(ExternalCreative $creative, CoverSourceRefresher $refresher): ?string
    {
        $key = 'creative-film:'.$creative->getKey();
        if (Cache::has($key.':refused')) {
            return null;
        }

        try {
            return Cache::lock($key, 30)->block(20, function () use ($creative, $refresher, $key): ?string {
                // Another request may have renewed it while this one waited.
                $creative->refresh();
                if (($url = FilmLink::playable($creative)) !== null) {
                    return $url;
                }

                $refresher->refresh($creative);
                $url = FilmLink::playable($creative->refresh());
                if ($url === null) {
                    Cache::put($key.':refused', true, self::REFUSED_FOR_SECONDS);
                }

                return $url;
            });
        } catch (LockTimeoutException) {
            return FilmLink::playable($creative->refresh());
        }
    }

    private function gone(): JsonResponse
    {
        return ApiResponse::error('This film cannot be played right now.', ['film' => ['unavailable']], status: 404);
    }
}
