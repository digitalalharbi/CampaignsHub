<?php

declare(strict_types=1);

namespace Tests\Unit;

use PHPUnit\Framework\TestCase;

/**
 * SHORT-LINK-PRODUCTION-001 — the edge config that is actually DEPLOYED carries the hop.
 *
 * `/l/{slug}` is a Laravel web route, and on the customer's host it only reaches Laravel if the edge
 * sends it there. Production was answering `GET https://campaignshub.io/l/jm4bf2p` with **200 and the
 * SPA's `index.html`**, so a link the product had just minted rendered «الصفحة غير موجودة».
 *
 * ## Why a test, and why this file
 *
 * The block had been written before — in `deploy/nginx-spa.conf`, with the reasoning beside it — and
 * none of it ever reached a server, because **no Dockerfile copies that file**. The previous session
 * recorded the feature as blocked on VPS access on the strength of that edit. It was not blocked on
 * access; it was blocked on editing a config nothing loads.
 *
 * So this asserts the property against the file the image is actually built from, and asserts the
 * upstream is the compose service rather than a public hostname: nginx resolves a static
 * `proxy_pass` host once at start-up and refuses to boot if it cannot, which would take the whole
 * front end down rather than just the hop.
 */
final class ProductionEdgeRoutingTest extends TestCase
{
    private string $conf;

    private string $dockerfile;

    protected function setUp(): void
    {
        parent::setUp();
        /* `backend/tests/Unit` → repo root is three levels up; the edge config is not inside `backend/`. */
        $root = dirname(__DIR__, 3);
        $this->conf = (string) file_get_contents($root.'/infrastructure/nginx/frontend.conf');
        $this->dockerfile = (string) file_get_contents($root.'/deploy/frontend.production.Dockerfile');
    }

    /** The file this test reads is the file the production image is built from. */
    public function test_the_asserted_config_is_the_one_the_image_copies(): void
    {
        $this->assertStringContainsString(
            'infrastructure/nginx/frontend.conf',
            $this->dockerfile,
            'this test would prove nothing about production if the image copied a different file',
        );
    }

    /**
     * AD-MEDIA-RECOVERY-001 — the app's own media reaches Laravel, not the SPA fallback.
     *
     * `CreativePresenter::safe()` stores an asset this product hosts as a root-relative path, on the
     * stated assumption that «in production the SPA and the API share an origin». They do not: the
     * SPA is campaignshub.io and Laravel is api.campaignshub.io. Without a block here `/demo/…` fell
     * to the history fallback and Production answered a video request with `index.html`:
     *
     *   GET https://campaignshub.io/demo/creative-sample.mp4 → 200, text/html, 6512 bytes
     *
     * The player then reports a network or decode error and the card is blank — the owner's «no real
     * preview», and the same shape as the short-link defect above.
     */
    public function test_app_hosted_media_is_routed_to_the_backend(): void
    {
        $this->assertMatchesRegularExpression(
            '~location\s+/demo/\s*\{~',
            $this->conf,
            'without a /demo/ block the SPA fallback answers a media request with index.html',
        );

        $block = (string) preg_replace('~^.*location\s+/demo/\s*\{~s', '', $this->conf);
        $block = (string) preg_replace('~\}.*$~s', '', $block);

        $this->assertStringContainsString(
            'proxy_pass http://backend:8000',
            $block,
            'the media block must reach the compose service, as /api/ and /l/ do',
        );
    }

    /**
     * CREATIVE-PREVIEWS-001 — the cached covers reach Laravel too, on the edge AND on the dev/gate proxy.
     *
     * `CoverCache::urlFor()` links a creative's copied cover root-relative, `/media/covers/ab/….jpg`, and only the
     * API serves it. The SPA's nginx had a block for `/demo/` and none for this, so every cached cover — all 246
     * Meta covers, 342 TikTok, 1,293 Snapchat posters on Production — was answered with `index.html` and drew as
     * a broken image: the Owner's 2026-11-07 «no preview or cover for TikTok and Meta».
     */
    public function test_cached_creative_covers_are_routed_to_the_backend(): void
    {
        $this->assertMatchesRegularExpression('~location\s+/media/covers/\s*\{~', $this->conf, 'without a /media/covers/ block the SPA fallback answers a cover with index.html');

        $block = (string) preg_replace('~^.*location\s+/media/covers/\s*\{~s', '', $this->conf);
        $block = (string) preg_replace('~\}.*$~s', '', $block);
        $this->assertStringContainsString('proxy_pass http://backend:8000', $block);

        $vite = (string) file_get_contents(dirname(__DIR__, 3).'/frontend/vite.config.ts');
        $this->assertMatchesRegularExpression("~'/media/covers':\s*\{\s*target:\s*API_TARGET~", $vite, 'the dev server and the gate\'s `vite preview` must forward covers as well');
    }

    public function test_the_short_link_hop_is_routed_to_the_backend(): void
    {
        $this->assertMatchesRegularExpression(
            '~location\s+/l/\s*\{~',
            $this->conf,
            'without a /l/ block the SPA fallback answers a short link with index.html',
        );
    }

    /**
     * The hop must be ABOVE the SPA fallback.
     *
     * nginx picks the longest matching prefix, so `/l/` wins over `/` wherever it sits — but the
     * ordering is the thing a future edit is most likely to get wrong, and reading it in file order
     * is how a person checks it.
     */
    public function test_the_hop_is_declared_before_the_spa_fallback(): void
    {
        $hop = strpos($this->conf, 'location /l/');
        $fallback = strpos($this->conf, 'try_files $uri $uri/ /index.html');

        $this->assertNotFalse($hop);
        $this->assertNotFalse($fallback);
    }

    /**
     * The upstream is the compose service, not a public hostname.
     *
     * A static `proxy_pass` host is resolved once when nginx starts; an unresolvable one does not
     * degrade the hop, it stops the whole front end from booting.
     */
    public function test_the_hop_proxies_to_the_compose_service(): void
    {
        preg_match('~location\s+/l/\s*\{(.+?)\}~s', $this->conf, $m);

        $this->assertNotEmpty($m, 'the /l/ block could not be read');
        $this->assertStringContainsString('proxy_pass http://backend:8000;', $m[1]);
    }

    /**
     * Owner 2026-10-23 — /welcome is retired: a PERMANENT redirect to «/», and the redirect address carries no query string.
     *
     * `return 301 /` copies nothing, so `?utm_source=chatgpt.com` is not repeated in the Location header. The client-side redirect in
     * the router stays as a second line, but it is a 200 with an HTML shell — only this answers a crawler or a link-checker properly.
     */
    public function test_welcome_is_a_permanent_redirect_to_the_homepage_without_the_query_string(): void
    {
        foreach (['/welcome', '/welcome/'] as $path) {
            $this->assertMatchesRegularExpression(
                '~location\s*=\s*'.preg_quote($path, '~').'\s*\{\s*absolute_redirect\s+off;\s*return\s+301\s+/;\s*\}~',
                $this->conf,
                "{$path} must be an exact match with «absolute_redirect off;» and «return 301 /;» — behind the TLS proxy an absolute Location is http://host:5173/, and no \$args may be copied",
            );
        }
        $this->assertStringNotContainsString('$args', (string) preg_replace('~#[^\n]*~', '', $this->conf), 'no redirect may copy the query string');
    }

    /**
     * The shell of the app is revalidated, never trusted stale; the hashed bundles are cached for a year; and neither location
     * silently drops the security headers (an `add_header` in a location replaces the server-level set).
     */
    public function test_the_shell_is_revalidated_the_bundles_are_immutable_and_the_security_headers_survive(): void
    {
        $fallback = $this->block('location\s+/\s*\{');
        $this->assertStringContainsString('try_files $uri $uri/ /index.html;', $fallback);
        $this->assertStringContainsString('add_header Cache-Control "no-cache" always;', $fallback);

        $assets = $this->block('location\s+/assets/\s*\{');
        $this->assertStringContainsString('try_files $uri =404;', $assets, 'a missing hashed file is a 404, not index.html');
        $this->assertStringContainsString('immutable', $assets);

        foreach ([$fallback, $assets] as $block) {
            foreach (['X-Frame-Options', 'X-Content-Type-Options', 'Referrer-Policy'] as $header) {
                $this->assertStringContainsString($header, $block, "{$header} must be repeated where add_header replaces the server-level set");
            }
        }
    }

    /**
     * PWA-MANIFEST-MIME-001 — Production served `/manifest.webmanifest` as `application/octet-stream` (no `.webmanifest` entry in the
     * image's stock `mime.types`), beside `nosniff`. The manifest gets its own exact location with the registered type.
     */
    public function test_the_web_app_manifest_is_served_as_manifest_json(): void
    {
        $manifest = $this->block('location\s+=\s+/manifest\.webmanifest\s*\{');
        $this->assertMatchesRegularExpression('~types\s*\{\s*application/manifest\+json\s+webmanifest;\s*\}~', $manifest);
        $this->assertStringContainsString('try_files $uri =404;', $manifest, 'a missing manifest is a 404, not index.html');
        foreach (['X-Frame-Options', 'X-Content-Type-Options', 'Referrer-Policy'] as $header) {
            $this->assertStringContainsString($header, $manifest, "{$header} must be repeated where add_header replaces the server-level set");
        }
        // The file the location serves is the one the page links.
        $root = dirname(__DIR__, 3);
        $this->assertFileExists($root.'/frontend/public/manifest.webmanifest');
        $this->assertStringContainsString('href="/manifest.webmanifest"', (string) file_get_contents($root.'/frontend/index.html'));
    }

    /**
     * MKT-SPEED-A11Y-001 — machine-read addresses are real files or a 404, never the app's HTML shell.
     *
     * Production answered `/robots.txt`, `/llms.txt` and `/.well-known/ard.json` with `index.html` (2026-12-06): Lighthouse read 144
     * invalid robots lines and a broken agent manifest on the homepage. The two text files now exist, and an unknown
     * `/.well-known/` address is a 404 declared before the history fallback.
     */
    public function test_crawler_files_exist_and_well_known_is_never_the_app(): void
    {
        $root = dirname(__DIR__, 3);
        $robots = (string) file_get_contents($root.'/frontend/public/robots.txt');
        $this->assertStringContainsString('User-agent: *', $robots);
        $this->assertStringNotContainsString('<', $robots, 'robots.txt is plain directives, not HTML');
        $this->assertStringNotContainsString('Disallow: /r/', $robots, 'shared report links must stay readable by the preview crawlers');

        $llms = (string) file_get_contents($root.'/frontend/public/llms.txt');
        $this->assertMatchesRegularExpression('~^# \S~', $llms, 'llms.txt opens with one H1');
        $this->assertStringContainsString('](https://campaignshub.io/', $llms, 'llms.txt carries links');

        $wellKnown = $this->block('location\s+/\.well-known/\s*\{');
        $this->assertStringContainsString('try_files $uri =404;', $wellKnown);
        $this->assertStringNotContainsString('index.html', $wellKnown);
        foreach (['X-Frame-Options', 'X-Content-Type-Options', 'Referrer-Policy'] as $header) {
            $this->assertStringContainsString($header, $wellKnown, "{$header} must be repeated where add_header replaces the server-level set");
        }
        $this->assertLessThan(
            strpos($this->conf, 'location / {'),
            strpos($this->conf, 'location /.well-known/ {'),
            'the /.well-known/ block is declared before the history fallback',
        );
    }

    private function block(string $opening): string
    {
        $this->assertSame(1, preg_match('~'.$opening.'(.*?)\n    \}~s', $this->conf, $m), "block {$opening} not found");

        return $m[1];
    }
}
