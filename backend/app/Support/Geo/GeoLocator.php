<?php

declare(strict_types=1);

namespace App\Support\Geo;

use Throwable;

/**
 * REPORT-LINK-REGION-001 / MEMBER-ACTIVITY-001 — the country and city an address belongs to, from the free DB-IP «IP to City Lite»
 * database kept on the server (`geoip:refresh`), never from an outside service: an address is never sent anywhere to be placed.
 *
 * It answers a place, at country, region and city level, and nothing finer: the coordinates the file also carries are not read
 * out. Without the file, or for an address the file does not hold (a private network, a new range), it answers null and the
 * screen says «غير معروف».
 *
 * The data is DB-IP's, under CC BY 4.0: the screen that shows a place credits «IP Geolocation by DB-IP».
 */
final class GeoLocator
{
    private ?MmdbReader $reader = null;

    private bool $tried = false;

    /** @var array<string, ?array{country: ?string, region: ?string, city: ?string}> */
    private array $memo = [];

    public function __construct(private readonly ?string $path = null) {}

    public static function path(): string
    {
        return (string) config('services.geoip.path', storage_path('app/geoip/dbip-city-lite.mmdb'));
    }

    public function available(): bool
    {
        return $this->reader() !== null;
    }

    /** @return array{country: ?string, region: ?string, city: ?string}|null */
    public function locate(?string $ip): ?array
    {
        if ($ip === null || $ip === '') {
            return null;
        }
        if (array_key_exists($ip, $this->memo)) {
            return $this->memo[$ip];
        }
        $reader = $this->reader();
        if ($reader === null) {
            return null;
        }
        try {
            $row = $reader->get($ip);
        } catch (Throwable) {
            $row = null;
        }
        $place = null;
        if (is_array($row)) {
            $country = $row['country']['iso_code'] ?? null;
            $region = $row['subdivisions'][0]['names']['en'] ?? null;
            $city = $row['city']['names']['en'] ?? null;
            if (is_string($country) && $country !== '') {
                $place = [
                    'country' => strtoupper($country),
                    'region' => is_string($region) && $region !== '' ? $region : null,
                    'city' => is_string($city) && $city !== '' ? $city : null,
                ];
            }
        }

        return $this->memo[$ip] = $place;
    }

    private function reader(): ?MmdbReader
    {
        if (! $this->tried) {
            $this->tried = true;
            $file = $this->path ?? self::path();
            if (is_file($file)) {
                try {
                    $this->reader = new MmdbReader($file);
                } catch (Throwable) {
                    $this->reader = null;
                }
            }
        }

        return $this->reader;
    }
}
