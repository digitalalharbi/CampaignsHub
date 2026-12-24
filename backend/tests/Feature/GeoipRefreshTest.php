<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Support\Geo\GeoLocator;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Http;
use Tests\Support\MmdbFixture;
use Tests\TestCase;

/**
 * REPORT-LINK-REGION-001 — the monthly DB-IP file is fetched to the server, checked, and only then swapped in.
 */
final class GeoipRefreshTest extends TestCase
{
    private string $dir;

    protected function setUp(): void
    {
        parent::setUp();
        $this->dir = sys_get_temp_dir().'/geoip-'.bin2hex(random_bytes(4));
        mkdir($this->dir);
        config(['services.geoip.path' => $this->dir.'/dbip-city-lite.mmdb']);
    }

    protected function tearDown(): void
    {
        foreach (glob($this->dir.'/*') ?: [] as $f) {
            unlink($f);
        }
        @rmdir($this->dir);
        parent::tearDown();
    }

    private function gz(array $networks): string
    {
        $tmp = tempnam(sys_get_temp_dir(), 'mmdb');
        MmdbFixture::write($tmp, $networks);
        $bytes = (string) gzencode((string) file_get_contents($tmp));
        unlink($tmp);

        return $bytes;
    }

    public function test_it_fetches_this_months_file_checks_it_and_swaps_it_in(): void
    {
        $month = Carbon::now('UTC')->format('Y-m');
        Http::fake([
            "download.db-ip.com/free/dbip-city-lite-{$month}.mmdb.gz" => Http::response($this->gz([
                '8.8.8.0/24' => ['country' => ['iso_code' => 'US']],
                '203.0.113.0/24' => ['country' => ['iso_code' => 'SA'], 'city' => ['names' => ['en' => 'Riyadh']]],
            ])),
        ]);

        $this->artisan('geoip:refresh')->assertSuccessful();

        $this->assertSame('Riyadh', (new GeoLocator)->locate('203.0.113.9')['city']);
        $this->assertSame([$this->dir.'/dbip-city-lite.mmdb'], glob($this->dir.'/*'), 'no download is left beside it');
    }

    public function test_a_file_that_does_not_place_a_known_address_is_not_swapped_in_and_last_month_is_tried(): void
    {
        $now = Carbon::now('UTC')->format('Y-m');
        $before = Carbon::now('UTC')->subMonthNoOverflow()->format('Y-m');
        Http::fake([
            "download.db-ip.com/free/dbip-city-lite-{$now}.mmdb.gz" => Http::response('not a database'),
            "download.db-ip.com/free/dbip-city-lite-{$before}.mmdb.gz" => Http::response($this->gz(['8.8.8.0/24' => ['country' => ['iso_code' => 'US']]])),
        ]);

        $this->artisan('geoip:refresh')->assertSuccessful();
        $this->assertTrue((new GeoLocator)->available());
    }

    public function test_a_fresh_file_is_left_alone(): void
    {
        file_put_contents($this->dir.'/dbip-city-lite.mmdb', 'fresh');
        Http::fake();

        $this->artisan('geoip:refresh')->assertSuccessful();
        Http::assertNothingSent();
    }
}
