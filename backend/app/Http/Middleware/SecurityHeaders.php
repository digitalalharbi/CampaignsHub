<?php

declare(strict_types=1);

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/**
 * SEC-HARDENING-001 — headers every answer of this application carries, whatever route produced it.
 *
 * An uploaded SVG is a document that can hold script. Opened directly it would run on our own origin, so every SVG we serve is
 * answered under a policy that runs nothing. A logo drawn with `<img>` never ran script and looks exactly as before; the stored
 * bytes are not rewritten. Global rather than per controller, so a route added tomorrow is covered too.
 */
final class SecurityHeaders
{
    public const SVG_POLICY = "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; sandbox";

    public function handle(Request $request, Closure $next): Response
    {
        $response = $next($request);

        if (str_starts_with(strtolower((string) $response->headers->get('Content-Type')), 'image/svg+xml')) {
            $response->headers->set('Content-Security-Policy', self::SVG_POLICY);
            $response->headers->set('X-Content-Type-Options', 'nosniff');
        }

        // Production only: a developer's http://localhost must never be told to use https from now on.
        if (app()->environment('production')) {
            $response->headers->set('Strict-Transport-Security', 'max-age=15552000');
        }

        return $response;
    }
}
