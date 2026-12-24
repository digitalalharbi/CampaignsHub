<?php

declare(strict_types=1);

namespace Tests\Unit;

use App\Support\Geo\GeoLocator;
use App\Support\Geo\MmdbReader;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;
use Tests\Support\MmdbFixture;

/**
 * REPORT-LINK-REGION-001 — the geo database is read here, from the file on the server; no address is sent anywhere to be placed.
 */
final class MmdbReaderTest extends TestCase
{
    private string $path;

    protected function tearDown(): void
    {
        if (isset($this->path) && is_file($this->path)) {
            unlink($this->path);
        }
        parent::tearDown();
    }

    /** @return array<string, array{int}> */
    public static function recordSizes(): array
    {
        return ['24-bit records' => [24], '28-bit records' => [28], '32-bit records' => [32]];
    }

    #[DataProvider('recordSizes')]
    public function test_it_places_an_ipv4_address_under_the_ipv6_tree(int $size): void
    {
        $this->path = tempnam(sys_get_temp_dir(), 'mmdb');
        MmdbFixture::write($this->path, [
            '203.0.113.0/24' => ['country' => ['iso_code' => 'SA'], 'subdivisions' => [['names' => ['en' => 'Riyadh Region']]], 'city' => ['names' => ['en' => 'Riyadh']]],
            '198.51.100.0/25' => ['country' => ['iso_code' => 'AE'], 'city' => ['names' => ['en' => 'Dubai']]],
        ], $size);

        $reader = new MmdbReader($this->path);
        $this->assertSame('SA', $reader->get('203.0.113.7')['country']['iso_code']);
        $this->assertSame('Riyadh', $reader->get('203.0.113.250')['city']['names']['en']);
        $this->assertSame('Dubai', $reader->get('198.51.100.4')['city']['names']['en']);
        $this->assertNull($reader->get('198.51.100.200'), 'outside the /25');
        $this->assertNull($reader->get('192.0.2.1'));
        $this->assertNull($reader->get('not an address'));
    }

    public function test_the_locator_answers_a_place_and_nothing_without_the_file(): void
    {
        $this->path = tempnam(sys_get_temp_dir(), 'mmdb');
        MmdbFixture::write($this->path, [
            '203.0.113.0/24' => ['country' => ['iso_code' => 'sa'], 'subdivisions' => [['names' => ['en' => 'Riyadh Region']]], 'city' => ['names' => ['en' => 'Riyadh']]],
        ]);

        $this->assertSame(['country' => 'SA', 'region' => 'Riyadh Region', 'city' => 'Riyadh'], (new GeoLocator($this->path))->locate('203.0.113.9'));
        $this->assertNull((new GeoLocator($this->path))->locate('10.0.0.1'));
        $missing = new GeoLocator(sys_get_temp_dir().'/no-such-geo.mmdb');
        $this->assertFalse($missing->available());
        $this->assertNull($missing->locate('203.0.113.9'));
    }
}
