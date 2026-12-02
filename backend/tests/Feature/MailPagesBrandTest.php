<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domains\Notifications\External\Content\Footprint;
use App\Domains\Notifications\External\Unsubscribe\UnsubscribeLinks;
use App\Domains\Notifications\Services\MailUnsubscribes;
use App\Domains\Notifications\Support\MailLinks;
use App\Domains\Tenancy\Models\Tenant;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Str;
use Tests\TestCase;

/**
 * PAGE-BRAND-001 — Owner 2026-12-02 on the unsubscribe page: «الخطوط ليست مثل النظام والشعار ماهو مثل النظام».
 *
 * Every page a mail link opens on the API host wears the official lockup (the Owner's own files, light and dark, Arabic and
 * English) and loads the product's own faces from this host, and every form on them posts to a path — never an absolute
 * http:// action, which Chrome stops on «النموذج غير آمن».
 */
final class MailPagesBrandTest extends TestCase
{
    use RefreshDatabase;

    private Tenant $tenant;

    protected function setUp(): void
    {
        parent::setUp();
        $this->tenant = Tenant::create(['name' => 'SMARTCODE', 'slug' => 'sc-'.Str::random(5), 'status' => 'active']);
    }

    /** @return list<string> every /brand/… and /fonts/… path the HTML asks for */
    private function assetsOf(string $html): array
    {
        preg_match_all('#(?:src|srcset|href)="(/brand/[^"]+|/favicon\.svg)"|url\(\'(/fonts/[^\']+)\'\)#', $html, $m);

        return array_values(array_filter(array_merge($m[1], $m[2])));
    }

    private function assertServedFromHere(string $html): void
    {
        $assets = $this->assetsOf($html);
        $this->assertNotEmpty($assets);
        // The app's own tab icon, the same tags as frontend/index.html: the open mark on a transparent ground, never a square.
        $this->assertStringContainsString('<link rel="icon" type="image/svg+xml" href="/favicon.svg" />', $html);
        $this->assertStringContainsString('<link rel="apple-touch-icon" sizes="180x180" href="/brand/apple-touch-icon.png" />', $html);
        $this->assertStringNotContainsString('icon-dark', $html);
        foreach ($assets as $path) {
            $this->assertFileExists(public_path(ltrim($path, '/')), $path.' is asked for but not shipped');
        }
    }

    public function test_the_unsubscribe_page_wears_the_official_lockup_in_both_schemes_and_the_systems_faces(): void
    {
        $path = (string) parse_url((string) app(MailUnsubscribes::class)->url($this->tenant->id, 'sara@example.test', 'project_budget'), PHP_URL_PATH);

        $ar = $this->get($path)->assertOk()
            ->assertSee('data-brand-lockup="ar"', false)
            ->assertSee('src="/brand/lockup-ar-light.png"', false)
            ->assertSee('srcset="/brand/lockup-ar-dark.png" media="(prefers-color-scheme: dark)"', false)
            ->assertSee("font-family: 'IBM Plex Sans Arabic'", false)
            ->assertSee("url('/fonts/ibm-plex-sans-arabic-arabic-700-normal.woff2')", false)
            ->assertSee("'Inter Variable', 'IBM Plex Sans Arabic'", false)
            ->assertDontSee("'SF Arabic'", false)
            ->getContent();
        $this->assertServedFromHere((string) $ar);

        $en = $this->get($path.'?lang=en')->assertOk()
            ->assertSee('src="/brand/lockup-en-light.png"', false)
            ->assertSee('srcset="/brand/lockup-en-dark.png"', false)
            ->getContent();
        $this->assertServedFromHere((string) $en);
    }

    public function test_the_outside_recipients_page_wears_the_lockup_and_posts_to_a_path(): void
    {
        $token = UnsubscribeLinks::token(['t' => $this->tenant->id, 'r' => (string) Str::uuid()]);

        $html = (string) $this->get('/n/u/'.$token)->assertOk()
            ->assertSee('data-brand-lockup="ar"', false)
            ->assertSee('src="/brand/lockup-ar-light.png"', false)
            // Drawn in light colours whatever the scheme: the dark file would sit on a white card.
            ->assertDontSee('lockup-ar-dark.png', false)
            ->assertSee('action="/n/u/'.$token.'"', false)
            ->assertDontSee('action="http', false)
            ->assertSee("'Inter Variable','IBM Plex Sans Arabic'", false)
            ->getContent();
        $this->assertServedFromHere($html);
    }

    public function test_the_report_confirmation_page_wears_the_lockup(): void
    {
        $token = str_repeat('a', 48);
        // GET only asks (a link scanner must confirm nothing), so it answers whatever the token.
        $html = (string) $this->get('/n/confirm/'.$token)->assertOk()
            ->assertSee('src="/brand/lockup-ar-light.png"', false)
            ->assertSee('action="/n/confirm/'.$token.'"', false)
            ->assertDontSee('action="http', false)
            ->assertDontSee('font-family:sans-serif', false)
            ->getContent();
        $this->assertServedFromHere($html);
    }

    /**
     * The host's icon IS the app's: `public/favicon.svg` is a byte copy of `frontend/public/favicon.svg`, and the
     * `favicon.ico` drawn from it is transparent (Owner 2026-12-02: «لوقو النظام مفرغ ولو الصفحة الحالية لا»). If the app's
     * mark changes, this fails until the host's copy follows.
     */
    public function test_the_hosts_tab_icon_is_the_apps_own_open_mark(): void
    {
        $this->assertFileEquals(base_path('../frontend/public/favicon.svg'), public_path('favicon.svg'));
        $this->assertFileEquals(base_path('../frontend/public/apple-touch-icon.png'), public_path('brand/apple-touch-icon.png'));

        $this->assertSame('image/vnd.microsoft.icon', mime_content_type(public_path('favicon.ico')));
        // The ICO's first frame (16 bytes per directory entry after the 6-byte header; size and offset at 8 and 12) is a PNG:
        // its corner must be see-through, not a ground.
        $ico = (string) file_get_contents(public_path('favicon.ico'));
        $entry = unpack('Vsize/Voffset', substr($ico, 6 + 8, 8));
        $frame = substr($ico, (int) $entry['offset'], (int) $entry['size']);
        $this->assertStringStartsWith("\x89PNG", $frame);
        $image = imagecreatefromstring($frame);
        $this->assertNotFalse($image);
        $this->assertSame(127, imagecolorsforindex($image, imagecolorat($image, 0, 0))['alpha']);
    }

    /** UNSUBSCRIBE-HTTPS-001 — one origin for every link a mail opens on this host: https in production. */
    public function test_every_mail_link_on_this_host_is_https_in_production(): void
    {
        config(['app.url' => 'http://api.campaignshub.io', 'app.env' => 'production']);

        $this->assertSame('https://api.campaignshub.io', MailLinks::api());
        $this->assertStringStartsWith('https://api.campaignshub.io/mail/unsubscribe/', (string) app(MailUnsubscribes::class)->url($this->tenant->id, 'sara@example.test', 'client_request'));
        $this->assertStringStartsWith('https://api.campaignshub.io/n/u/', UnsubscribeLinks::url(['t' => $this->tenant->id, 'r' => (string) Str::uuid()]));
        $this->assertStringStartsWith('https://api.campaignshub.io/n/f/', Footprint::clickUrl($this->tenant->id, 'report', 'r1'));

        config(['app.env' => 'local', 'app.url' => 'http://127.0.0.1:8000']);
        $this->assertSame('http://127.0.0.1:8000', MailLinks::api());
    }
}
