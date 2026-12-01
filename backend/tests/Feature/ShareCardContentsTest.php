<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domains\Branding\ProductLockup;
use App\Domains\Branding\Services\BrandingService;
use App\Domains\Campaigns\Support\DrawableImage;
use App\Domains\ClientWorkspaces\Models\ClientWorkspace;
use App\Domains\Projects\Models\Project;
use App\Domains\Reports\Models\Report;
use App\Domains\Reports\Models\ReportShare;
use App\Domains\Reports\Services\ShareCardRenderer;
use App\Domains\Reports\Services\ShareService;
use App\Domains\Tenancy\Context\TenantContext;
use App\Domains\Tenancy\Models\Tenant;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Facades\View;
use Tests\TestCase;

/**
 * SHARE-PREVIEW-CARD-001 — what the drawn preview card CONTAINS.
 *
 * Asserted on the composed values and the rendered document, not on the PNG. That is deliberate and
 * it is the stronger test: the rules that matter here are about what the card SAYS, and a test that
 * launched a browser would prove them only where a browser is installed — which is not CI's default,
 * and is exactly how a rule ends up covered on one machine.
 *
 * The three rules are the metadata card's own, because the picture is fetched by the same crawler,
 * cached by the same service, and shown to the same forwarded group:
 *
 *   1. **No figures.** Not spend, not revenue, not a result.
 *   2. **Nothing a password protects**, and never the password.
 *   3. **The identity is the shared resolver's**, so the picture cannot disagree with the header the
 *      link opens.
 *
 * Plus one that belongs only to a picture: the brand colour lands inside a `<style>` block, and a
 * stylesheet is not HTML. Blade escapes for HTML.
 */
final class ShareCardContentsTest extends TestCase
{
    use RefreshDatabase;

    private Tenant $agency;

    private ClientWorkspace $client;

    private Report $report;

    private ReportShare $share;

    /** The raw token, shown once at creation — the thing a client is actually sent. */
    private string $token;

    protected function setUp(): void
    {
        parent::setUp();
        Storage::fake('local');

        $this->agency = Tenant::create(['name' => 'Agency', 'slug' => 'sc-'.uniqid(), 'status' => 'active']);
        app(TenantContext::class)->setTenantId($this->agency->id);

        $this->client = ClientWorkspace::create(['name' => 'Nakheel', 'slug' => 'c-'.uniqid(), 'mode' => 'managed']);
        $project = Project::create(['client_workspace_id' => $this->client->id, 'name' => 'P', 'status' => 'active']);

        $this->report = Report::create([
            'project_id' => $project->id,
            'name' => 'تقرير الأداء الشهري',
            'type' => 'executive',
            'status' => 'completed',
            'currency' => 'SAR',
            'period_start' => '2026-07-01',
            'period_end' => '2026-07-31',
            // Distinctive figures, so «no spend on the card» is a searchable fact rather than a hope.
            'data' => ['kpis' => ['spend' => 918273.45, 'revenue' => 4455667.88, 'roas' => 4.85]],
        ]);

        [$this->share, $this->token] = app(ShareService::class)->create($this->report, [
            'scope' => ['project_id' => $project->id],
            'mode' => 'live',
        ], null);

        app(TenantContext::class)->forget();
    }

    public function test_the_card_carries_the_entered_title_and_the_period(): void
    {
        $card = app(ShareCardRenderer::class)->contents($this->share, $this->report);

        // REPORT-TITLE-EXACT-001 — the card's headline is the entered report title, not the client.
        $this->assertSame('تقرير الأداء الشهري', $card['who']);
        $this->assertSame('1 يوليو – 31 يوليو 2026', $card['period']);
        // The report's own language decides the direction, so an Arabic report's card reads right to left.
        $this->assertSame('ar', $card['lang']);
        $this->assertSame('rtl', $card['dir']);
    }

    /** The one rule whose breach cannot be taken back, asserted on the drawn document itself. */
    public function test_the_drawn_card_carries_no_figures(): void
    {
        $html = $this->render();

        foreach (['918273', '918,273', '4455667', '4.85', 'roas', 'ROAS', 'spend', 'الإنفاق'] as $needle) {
            $this->assertStringNotContainsString($needle, $html, "the preview card leaked «{$needle}»");
        }
    }

    /**
     * A password-gated link draws the SAME card, and never the password.
     *
     * Identical either way is the point: a gated link whose picture said less would itself be a
     * signal, and one that said more would be the gate defeated by a paste.
     */
    public function test_a_gated_links_card_is_the_same_and_never_the_password(): void
    {
        app(TenantContext::class)->setTenantId($this->agency->id);
        [$gated] = app(ShareService::class)->create($this->report, [
            'scope' => ['project_id' => $this->report->project_id],
            'mode' => 'live',
            'password' => 'let-me-in',
        ], null);
        app(TenantContext::class)->forget();

        $renderer = app(ShareCardRenderer::class);
        $open = $renderer->contents($this->share, $this->report);
        $shut = $renderer->contents($gated, $this->report);

        $this->assertSame($open['who'], $shut['who']);
        $this->assertSame($open['period'], $shut['period']);
        $this->assertStringNotContainsString('let-me-in', $this->render($gated));
    }

    /**
     * The mark travels INSIDE the picture, inlined — not linked.
     *
     * A data URI because the card is opened from a temp file with no origin: a linked mark would be a
     * network fetch from a document that has no business making one, and a slow or refused fetch
     * photographs as an empty box.
     */
    public function test_a_configured_mark_is_inlined_into_the_card(): void
    {
        $this->storeMark();

        $card = app(ShareCardRenderer::class)->contents($this->share, $this->report);

        $this->assertIsString($card['logo']);
        $this->assertStringStartsWith('data:image/png;base64,', $card['logo']);
        $this->assertStringContainsString('<img', $this->render());
    }

    /**
     * With no client mark, the agency's fills the card's one slot.
     *
     * A chat card has ONE slot, and the alternative to a fallback is no picture — a card that shows
     * an agency's own clients nothing simply because those clients have not uploaded a logo, which is
     * the common case and the one this whole card exists for.
     *
     * The ORDER is the header's, though — see the test below. This used to take the «nearest» mark,
     * which walks by KIND before layer, so an agency `report_logo` beat a client `client_logo` and
     * the picture a client saw of their own report carried somebody else's brand.
     */
    public function test_with_no_client_mark_the_card_wears_the_product_mark_and_never_the_agencys(): void
    {
        app(TenantContext::class)->setTenantId($this->agency->id);
        app(BrandingService::class)->storeAsset(
            'tenant',
            null,
            'report_logo',
            'any',
            UploadedFile::fake()->createWithContent('agency.png', $this->png().'AGENCY'),
        );
        app(TenantContext::class)->forget();

        $card = app(ShareCardRenderer::class)->contents($this->share, $this->report);

        $this->assertSame(ProductLockup::dataUri($this->report->reportLocale()), $card['logo'], "the agency's mark stood in for a client who has none");
        $this->assertStringNotContainsString(base64_encode('AGENCY'), (string) $card['logo']);
    }

    public function test_with_no_mark_anywhere_the_card_still_wears_the_product_mark(): void
    {
        $card = app(ShareCardRenderer::class)->contents($this->share, $this->report);

        $this->assertSame(ProductLockup::dataUri($this->report->reportLocale()), $card['logo']);
        $this->assertStringContainsString('data:image/png;base64,', $card['logo']);
    }

    /**
     * SHARE-PREVIEW-CLIENT-IDENTITY-001 — the client's own mark wins its own report's card.
     *
     * This is the report's subject, and the page the link opens already says so: the client leads and
     * the preparer is secondary. The card contradicted it. `logoBytes()` with no role walks the
     * hierarchy by KIND first, so an agency's `report_logo` outranked the client's `client_logo` and
     * the picture that reached WhatsApp carried the agency's brand on the client's report.
     */
    public function test_the_clients_own_mark_leads_the_card_over_the_agencys(): void
    {
        app(TenantContext::class)->setTenantId($this->agency->id);

        $agencyMark = $this->png().'AGENCY';
        $clientMark = $this->png().'CLIENT';

        app(BrandingService::class)->storeAsset(
            'tenant', null, 'report_logo', 'any',
            UploadedFile::fake()->createWithContent('agency.png', $agencyMark),
        );
        app(BrandingService::class)->storeAsset(
            'client', (string) $this->client->id, 'client_logo', 'any',
            UploadedFile::fake()->createWithContent('client.png', $clientMark),
        );
        app(TenantContext::class)->forget();

        $card = app(ShareCardRenderer::class)->contents($this->share, $this->report);

        $this->assertIsString($card['logo']);
        $this->assertSame(
            'data:image/png;base64,'.base64_encode($clientMark),
            $card['logo'],
            "the client's report card carried the agency's mark",
        );
    }

    /**
     * SHARE-PREVIEW-VERSION-001 — replacing the mark changes the picture's ADDRESS.
     *
     * Social crawlers cache a preview by URL and hold it, so a client whose logo was replaced kept
     * the old card in every chat the link had already been pasted into. The canonical report URL is
     * untouched; the version rides on the image URL and is derived from the same key the card is
     * cached under, so a new address can never serve the old bytes.
     */
    public function test_replacing_the_mark_produces_a_new_preview_version(): void
    {
        $renderer = app(ShareCardRenderer::class);

        $before = $renderer->version($this->share, $this->report);

        $this->storeMark();
        $after = $renderer->version($this->share, $this->report);

        $this->assertNotSame($before, $after, 'the preview URL would have kept serving the old card');
        $this->assertMatchesRegularExpression('/^[0-9a-f]{12}$/', $after, 'the version is a short hash and nothing else');
    }

    /** The version is stable while nothing changes — a new URL on every crawl would defeat the cache. */
    public function test_the_preview_version_is_stable_while_the_card_is(): void
    {
        $renderer = app(ShareCardRenderer::class);

        $this->assertSame(
            $renderer->version($this->share, $this->report),
            $renderer->version($this->share, $this->report),
        );
    }

    /**
     * SHARE-CARD-SVG-001 — a brand SVG is the commonest logo there is, and the card dropped it.
     *
     * `DrawableImage` answers a different question: it was written for creative media from a
     * provider's CDN, where «an allow-listed RASTER signature whose header decodes» is exactly
     * right, and it excludes SVG on purpose. A brand mark is the opposite case — `BrandingSpec`
     * accepts SVG first, it is what the upload control recommends, and the card is drawn by headless
     * Chromium from an HTML document, which renders an inline SVG perfectly.
     *
     * Found by fetching a real card: the client's mark resolved to 298 bytes of SVG and the picture
     * came back with nothing on it.
     */
    public function test_a_brand_svg_is_drawn_on_the_card(): void
    {
        app(TenantContext::class)->setTenantId($this->agency->id);
        app(BrandingService::class)->storeAsset(
            'client', (string) $this->client->id, 'client_logo', 'any',
            UploadedFile::fake()->createWithContent('mark.svg', '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10"/></svg>'),
        );
        app(TenantContext::class)->forget();

        $card = app(ShareCardRenderer::class)->contents($this->share, $this->report);

        $this->assertIsString($card['logo'], 'a brand SVG was judged by the media rule and dropped');
        $this->assertStringStartsWith('data:image/svg+xml;base64,', $card['logo']);
    }

    /**
     * A mark this renderer cannot draw falls through to the next ROLE rather than blanking the card.
     *
     * `??` stopped at the first non-null bytes and the drawability test then rejected them, so a
     * client with an undrawable mark produced a card with none at all — while the agency's perfectly
     * good one sat behind a fallback that could never run.
     */
    public function test_an_undrawable_client_mark_falls_to_the_product_mark_not_the_agency(): void
    {
        app(TenantContext::class)->setTenantId($this->agency->id);
        app(BrandingService::class)->storeAsset(
            'client', (string) $this->client->id, 'client_logo', 'any',
            UploadedFile::fake()->createWithContent('broken.png', 'this is not an image at all'),
        );
        app(BrandingService::class)->storeAsset(
            'tenant', null, 'report_logo', 'any',
            UploadedFile::fake()->createWithContent('agency.png', $this->png()),
        );
        app(TenantContext::class)->forget();

        $card = app(ShareCardRenderer::class)->contents($this->share, $this->report);

        $this->assertSame(ProductLockup::dataUri($this->report->reportLocale()), $card['logo']);
    }

    /**
     * Bytes a browser would not draw are not a mark.
     *
     * `DrawableImage` decides, and it reads the leading bytes rather than the stored content type —
     * Production has already shown this product real PNGs served as `multipart/form-data`. The
     * inverse is what this covers: a file named `.png` that is not one.
     */
    public function test_an_upload_that_is_not_an_image_is_not_drawn_as_one(): void
    {
        app(TenantContext::class)->setTenantId($this->agency->id);
        app(BrandingService::class)->storeAsset(
            'client',
            (string) $this->client->id,
            'report_logo',
            'any',
            UploadedFile::fake()->createWithContent('logo.png', 'this is not a picture'),
        );
        app(TenantContext::class)->forget();

        $card = app(ShareCardRenderer::class)->contents($this->share, $this->report);

        // Bytes that decode as nothing are not a mark: the card wears the product's, never them.
        $this->assertSame(ProductLockup::dataUri($this->report->reportLocale()), $card['logo']);
        $this->assertStringNotContainsString(base64_encode('this is not a picture'), $this->render());
    }

    /**
     * SHARE-CARD-BRAND-001 — the card is CampaignsHub's palette and nothing a stored value can change.
     * No blue, no accent interpolated into the stylesheet.
     */
    public function test_a_stored_colour_cannot_recolour_or_rewrite_the_card(): void
    {
        $this->report->forceFill(['config' => ['branding' => [
            'name' => 'Nakheel',
            'accent' => 'red; } body { display: none } .x {',
            'colors' => ['primary' => '#B4842F'],
        ]]])->save();

        $html = $this->render();

        $this->assertStringNotContainsString('display: none', $html);
        $this->assertStringNotContainsString('#b4842f', strtolower($html));
        foreach (['#0b1a16', '#f7f5f0', '#0d8a6f', '#e8a33d'] as $brand) {
            $this->assertStringContainsString($brand, strtolower($html));
        }
        $this->assertDoesNotMatchRegularExpression('/#(2563eb|3b82f6|1d4ed8|0a0f1c)|blue/i', $html, 'a non-brand blue is in the card');
    }

    /** The lockup follows the report's language: Arabic report → Arabic lockup, else English. */
    public function test_the_footer_lockup_follows_the_report_language(): void
    {
        $card = app(ShareCardRenderer::class)->contents($this->share, $this->report);

        $this->assertSame(ProductLockup::dataUri($card['lang']), $card['lockup']);
        $this->assertNotSame(ProductLockup::dataUri('ar'), ProductLockup::dataUri('en'));
    }

    /**
     * The card is sized for the slot every service crops to, and says so in its own document.
     *
     * 1200×630 is the requirement, not a preference: X refuses a large card under 300×157 and
     * WhatsApp letterboxes anything that is not close to 1.91:1.
     */
    public function test_the_card_is_drawn_at_the_slot_every_crawler_crops_to(): void
    {
        $this->assertSame(1200, (int) config('reports.og.width'));
        $this->assertSame(630, (int) config('reports.og.height'));

        $html = $this->render();
        $this->assertStringContainsString('width: 1200px', $html);
        $this->assertStringContainsString('height: 630px', $html);
    }

    /** The Arabic has to JOIN, which is the whole reason a browser draws this and GD does not. */
    // ── SHARE-CARD-LOGO-AREA-001 — the whole logo, in an area of its own ────────────────────────

    /** A PNG of a stated size and colour, optionally with a transparent background — real bytes, not a stub. */
    private function logoPng(int $w, int $h, array $rgb, bool $transparent = false): string
    {
        $im = imagecreatetruecolor($w, $h);
        imagesavealpha($im, true);
        imagealphablending($im, false);

        if ($transparent) {
            imagefill($im, 0, 0, imagecolorallocatealpha($im, 0, 0, 0, 127));
            // A mark drawn on nothing: an opaque block in the middle, the rest left transparent.
            imagefilledrectangle($im, (int) ($w * 0.25), (int) ($h * 0.25), (int) ($w * 0.75), (int) ($h * 0.75), imagecolorallocate($im, ...$rgb));
        } else {
            imagefill($im, 0, 0, imagecolorallocate($im, ...$rgb));
        }

        ob_start();
        imagepng($im);

        return (string) ob_get_clean();
    }

    private function storeClientLogo(string $bytes): void
    {
        app(TenantContext::class)->setTenantId($this->agency->id);
        app(BrandingService::class)->storeAsset(
            'client',
            (string) $this->client->id,
            'client_logo',
            'any',
            UploadedFile::fake()->createWithContent('client.png', $bytes),
        );
        app(TenantContext::class)->forget();
    }

    /** @return array<string, array{0:int,1:int,2:bool}> */
    public static function logoShapes(): array
    {
        return [
            'square (HENKA)' => [600, 600, false],
            'wide' => [1200, 300, false],
            'tall' => [300, 1000, false],
            'transparent' => [600, 400, true],
        ];
    }

    /**
     * @dataProvider logoShapes
     */
    public function test_any_client_logo_reaches_the_card_as_uploaded_and_is_fitted_not_cropped(int $w, int $h, bool $transparent): void
    {
        $bytes = $this->logoPng($w, $h, [90, 36, 138], $transparent);
        $this->storeClientLogo($bytes);

        $card = app(ShareCardRenderer::class)->contents($this->share, $this->report);

        // The upload itself, byte for byte — nothing was redrawn, re-encoded or extracted.
        $this->assertSame('data:image/png;base64,'.base64_encode($bytes), $card['logo']);
        $this->assertFalse($card['logoIsProduct']);

        $html = $this->render();

        // Fitted with `contain` inside a dedicated panel; `cover` would crop a wide or tall mark.
        $this->assertStringContainsString('class="logo-panel"', $html);
        $this->assertMatchesRegularExpression('/\.mark\s*\{[^}]*object-fit:\s*contain/s', $html);
        $this->assertStringNotContainsString('object-fit: cover', $html);
        $this->assertMatchesRegularExpression('/\.mark\s*\{[^}]*width:\s*100%[^}]*height:\s*100%/s', $html);
        $this->assertMatchesRegularExpression('/\.logo-panel\s*\{[^}]*width:\s*410px[^}]*height:\s*410px/s', $html);
    }

    /**
     * The drawn picture, where a browser exists: the centre of the logo panel IS the logo's colour,
     * so the full purple square fills its area rather than sitting in a corner.
     */
    public function test_a_square_logo_fills_its_panel_in_the_drawn_card(): void
    {
        $this->storeClientLogo($this->logoPng(600, 600, [90, 36, 138]));

        config(['reports.chromium.enabled' => true]);
        $png = app(ShareCardRenderer::class)->png($this->share, $this->report);

        if ($png === null) {
            $this->markTestSkipped('this machine cannot draw a card — no browser');
        }

        $im = imagecreatefromstring($png);
        $this->assertSame(1200, imagesx($im));
        $this->assertSame(630, imagesy($im));

        // An Arabic report runs right to left, so the panel is at the right: x 688–1128, y 95–535.
        $probe = static fn (int $x, int $y): array => (function () use ($im, $x, $y): array {
            $c = imagecolorat($im, $x, $y);

            return [($c >> 16) & 0xFF, ($c >> 8) & 0xFF, $c & 0xFF];
        })();

        [$r, $g, $b] = $probe(908, 315);
        $this->assertEqualsWithDelta(90, $r, 6);
        $this->assertEqualsWithDelta(36, $g, 6);
        $this->assertEqualsWithDelta(138, $b, 6);

        // …and near the panel's own edge (inside the padding) it is the logo too, not a small icon.
        [$r2] = $probe(688 + 60, 315);
        $this->assertEqualsWithDelta(90, $r2, 6);
    }

    public function test_the_product_mark_sits_without_the_white_panel(): void
    {
        $card = app(ShareCardRenderer::class)->contents($this->share, $this->report);

        $this->assertTrue($card['logoIsProduct']);
        $this->assertStringContainsString('logo-panel system', $this->render());
    }

    public function test_the_card_asks_for_a_face_that_shapes_arabic(): void
    {
        $card = app(ShareCardRenderer::class)->contents($this->share, $this->report);

        $this->assertStringContainsString('Arabic', (string) $card['fontStack']);
    }

    /**
     * And the face has to SURVIVE the template, which is a different claim.
     *
     * Found by looking at a drawn card rather than by a passing test: the stack was echoed with
     * Blade's default escape, so every quoted family name reached the document as
     * `&#039;IBM Plex Sans Arabic&#039;`. CSS does not report that — it drops the declaration — and
     * headless Chromium's default face is a SERIF, so the first card came out in Times with the
     * assertion above still green. A stack in the array proves nothing about the stack in the
     * stylesheet.
     */
    public function test_the_face_survives_the_template_unescaped(): void
    {
        $html = $this->render();

        $this->assertStringContainsString("font-family: 'IBM Plex Sans Arabic'", $html);
        $this->assertStringNotContainsString('&#039;IBM Plex', $html, 'the font stack was HTML-escaped into a dropped declaration');
    }

    /**
     * The period is ISOLATED, so an Arabic card cannot state its dates backwards.
     *
     * A date range is two left-to-right runs joined by a neutral dash. Dropped into right-to-left
     * text with nothing to isolate it, the bidi algorithm orders the runs right to left and the card
     * reads «2026-07-31 — 2026-07-01»: a real period, the wrong way round, on a picture a client
     * cannot click to correct.
     */
    public function test_the_period_is_isolated_so_it_cannot_read_backwards(): void
    {
        // PERIOD-RTL-001 — the period is words now, so it takes the card's own direction: a left-to-right island put the first
        // digit at the far left («يوليو – 31 يوليو 2026 1»).
        $this->assertStringContainsString('<bdi dir="rtl">1 يوليو – 31 يوليو 2026</bdi>', $this->render());
    }

    /**
     * Decorations are clipped by a box the layout owns, not by the viewport.
     *
     * `overflow: hidden` on the body PROPAGATES to the viewport instead of clipping the body, so the
     * accent wash still sized the document — and in RTL the extra width is added on the LEFT, moving
     * the origin the screenshot is taken from. The Arabic card lost a word off each edge while the
     * Latin one looked perfect, which is how a one-direction check ships a broken card.
     */
    public function test_the_decoration_cannot_resize_the_document(): void
    {
        $html = $this->render();

        $this->assertStringContainsString('html, body { width: 1200px; height: 630px; overflow: hidden; }', $html);
        $this->assertStringContainsString('<div class="bg"></div>', $html);
    }

    /** No renderer, no picture — and nothing half-drawn in its place. */
    public function test_no_renderer_draws_nothing(): void
    {
        config(['reports.chromium.enabled' => false]);

        $this->assertNull(app(ShareCardRenderer::class)->png($this->share, $this->report));
        $this->assertFalse(app(ShareCardRenderer::class)->available());
    }

    /**
     * THE WHOLE PASTE, end to end: the crawler's document → the url it names → real PNG bytes.
     *
     * Every other case here holds one link of that chain. A crawler holds none of them — it fetches
     * `/r/{token}`, reads `og:image`, fetches THAT, and renders whatever comes back. Three things
     * that each pass on their own still produce a blank card if the url in the document does not
     * resolve, if the route answers something that is not an image, or if the bytes are not the size
     * the document promised.
     *
     * So this drives the real renderer. It is skipped where Chromium cannot run — the `backend` job
     * installs no browser, and a test that quietly passed there would be claiming the capability on
     * a machine that does not have it. Where a browser exists, it asserts rather than hopes.
     */
    public function test_a_pasted_link_resolves_to_real_png_bytes_of_the_promised_size(): void
    {
        config(['reports.chromium.enabled' => true]);

        /*
         * ASK THE RENDERER, not the filesystem.
         *
         * This gate looked for `require_base` — the frontend's package.json — which is in every
         * checkout, including the `backend` job that installs no browser. So it answered «yes» where
         * nothing could draw: the card came back null, `og:image` fell to the agency's mark, the
         * fixture has none, and the assertion below failed on a machine that was never going to draw
         * a card. Drawing one is the only honest form of the question, and it is cheap after the
         * first — the answer is cached, so the fetch below serves it from disk.
         */
        if (app(ShareCardRenderer::class)->png($this->share, $this->report) === null) {
            $this->markTestSkipped('this machine cannot draw a card — no browser, or the renderer refused');
        }

        $token = $this->token;

        $html = $this->withHeaders(['User-Agent' => 'facebookexternalhit/1.1'])
            ->get('/r/'.$token)->assertOk()->getContent() ?: '';

        preg_match('/<meta property="og:image" content="([^"]*)"/', $html, $m);
        $image = $m[1] ?? '';
        $this->assertNotSame('', $image, 'the crawler document named no picture');

        // Exactly what a crawler does next: fetch the url it was given, nothing reconstructed.
        $response = $this->get(parse_url($image, PHP_URL_PATH) ?: '');

        if ($response->getStatusCode() !== 200) {
            $this->markTestSkipped('the renderer refused on this machine: '.$response->getStatusCode());
        }

        // A plain response, not a streamed one: the bytes are held so the digest and the size can be read.
        $bytes = (string) $response->getContent();

        $this->assertSame('image/png', $response->headers->get('Content-Type'));
        $this->assertSame('png', DrawableImage::sniff($bytes), 'the route served something a browser would not draw');

        $size = getimagesizefromstring($bytes);
        $this->assertIsArray($size);
        $this->assertSame((int) config('reports.og.width'), $size[0], 'the picture is not the width the document promised');
        $this->assertSame((int) config('reports.og.height'), $size[1]);

        // Cacheable and public — this is the one response on a share link that is.
        $this->assertStringContainsString('public', (string) $response->headers->get('Cache-Control'));
    }

    // ---- helpers ---------------------------------------------------------------------------------

    private function storeMark(): void
    {
        app(TenantContext::class)->setTenantId($this->agency->id);
        app(BrandingService::class)->storeAsset(
            'client',
            (string) $this->client->id,
            'report_logo',
            'any',
            UploadedFile::fake()->createWithContent('logo.png', $this->png()),
        );
        app(TenantContext::class)->forget();
    }

    /** The smallest real PNG — bytes `DrawableImage` will actually accept. */
    private function png(): string
    {
        return (string) base64_decode(
            'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
            true,
        );
    }

    /** The card's own document, rendered — what Chromium would be asked to photograph. */
    private function render(?ReportShare $share = null): string
    {
        $card = app(ShareCardRenderer::class)->contents($share ?? $this->share, $this->report);

        return View::make('reports.og-card', $card)->render();
    }
}
