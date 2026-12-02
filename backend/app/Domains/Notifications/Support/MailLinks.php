<?php

declare(strict_types=1);

namespace App\Domains\Notifications\Support;

use App\Support\Frontend;

/**
 * Where an email's links actually go — MAIL-008.
 *
 * ## Why this exists at all
 *
 * The digest footer pointed at `/account/notifications` and the operational messages at
 * `/app/settings/notifications`. Both resolve today — one directly, one through a redirect — which
 * is exactly why nobody would have noticed when one of them stopped. Two literals describing one
 * destination is a dead link waiting for a router change, and the link in question is the
 * unsubscribe: the one a person reaches for when they are already annoyed, and the one whose
 * failure turns a digest into a spam report.
 *
 * The canonical path is `/app/account/notifications` — the route the router actually declares,
 * rather than either of the addresses that happen to redirect there.
 */
final class MailLinks
{
    /** The one support address the product publishes (`frontend/src/lib/brand.ts` `supportEmail`). */
    public const SUPPORT_EMAIL = 'info@campaignshub.io';

    /** The application's own origin, without a trailing slash. */
    public static function app(): string
    {
        return Frontend::origin();
    }

    /**
     * UNSUBSCRIBE-HTTPS-001 — the API origin a mail link is written with: https in production, whatever `APP_URL` says.
     *
     * Every page a mail link opens on this host — leave a message (`/mail/unsubscribe`), an outside recipient's way out
     * (`/n/u`), the footprint (`/n/f`), the report confirmation (`/n/confirm`) — is written here. A mail link outlives the
     * configuration it was written under, so production never writes an http one (Owner 2026-12-02: «النموذج غير آمن»).
     */
    public static function api(): string
    {
        $base = rtrim((string) config('app.url'), '/');

        return config('app.env') === 'production' && str_starts_with($base, 'http://') ? 'https://'.substr($base, 7) : $base;
    }

    public static function to(string $path): string
    {
        return self::app().'/'.ltrim($path, '/');
    }

    /**
     * The footer every message carries.
     *
     * The three policies each portal footer carries, plus the way out. An unsubscribe a person
     * cannot find is how a useful digest becomes a spam report — which costs the sending domain,
     * not just the message.
     *
     * @return array<string,string>
     */
    public static function footer(): array
    {
        return [
            // MAIL-LINK-RECIPIENT-001 — the reader's own portal (`/agency/account/notifications` for an agency member).
            'preferences' => self::to(MailLinkContext::path('/account/notifications')),
            'privacy' => self::to('/privacy'),
            'terms' => self::to('/terms'),
            'security' => self::to('/security'),
            // EMAIL-BRAND-001 — the support route (the brand's own address), the home link and the host the footer names.
            'support' => 'mailto:'.self::SUPPORT_EMAIL,
            'home' => self::app().'/',
            'host' => (string) parse_url(self::app(), PHP_URL_HOST),
        ];
    }
}
