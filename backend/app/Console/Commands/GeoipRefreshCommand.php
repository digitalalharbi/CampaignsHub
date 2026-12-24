<?php

declare(strict_types=1);

namespace App\Console\Commands;

use App\Domains\Ops\Services\ScheduledRunRows;
use App\Support\Geo\GeoLocator;
use App\Support\Geo\MmdbReader;
use Illuminate\Console\Command;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Http;
use Throwable;

/**
 * REPORT-LINK-REGION-001 — keeps the free DB-IP «IP to City Lite» database on the server, so places are read here and no address
 * is ever sent to an outside service to be placed.
 *
 * DB-IP publishes the file monthly (CC BY 4.0). This fetches this month's, or last month's while this month's is not out yet,
 * unpacks it next to the live file, checks that it opens and places a known address, and only then swaps it in. A file younger
 * than 32 days is left as it is, so the daily schedule costs nothing on most days.
 */
final class GeoipRefreshCommand extends Command
{
    protected $signature = 'geoip:refresh {--force : fetch even when the file is fresh}';

    protected $description = 'Fetch the monthly DB-IP City Lite database used to name the country and city of an address.';

    private const URL = 'https://download.db-ip.com/free/dbip-city-lite-%s.mmdb.gz';

    public function handle(): int
    {
        $target = GeoLocator::path();
        if (! $this->option('force') && is_file($target) && filemtime($target) > Carbon::now()->subDays(32)->getTimestamp()) {
            $this->info('The geo database is fresh.');
            app(ScheduledRunRows::class)->report(0);

            return self::SUCCESS;
        }
        @mkdir(dirname($target), 0775, true);

        foreach ([Carbon::now('UTC'), Carbon::now('UTC')->subMonthNoOverflow()] as $month) {
            $url = sprintf(self::URL, $month->format('Y-m'));
            $gz = $target.'.download.gz';
            $tmp = $target.'.new';
            try {
                $response = Http::timeout(600)->withOptions(['sink' => $gz])->get($url);
                if (! $response->successful()) {
                    $this->warn("{$url}: HTTP {$response->status()}");

                    continue;
                }
                $this->unpack($gz, $tmp);
                $probe = (new MmdbReader($tmp))->get('8.8.8.8');
                if (! is_array($probe) || ! isset($probe['country']['iso_code'])) {
                    $this->warn("{$url}: the file does not place a known address.");

                    continue;
                }
                rename($tmp, $target);
                $this->info("The geo database is updated from {$month->format('Y-m')}.");
                // One file replaced: the ops page tells a day that changed the file from a day that left it.
                app(ScheduledRunRows::class)->report(1);

                return self::SUCCESS;
            } catch (Throwable $e) {
                $this->warn("{$url}: {$e->getMessage()}");
            } finally {
                @unlink($gz);
                @unlink($tmp);
            }
        }

        $this->error('The geo database could not be updated; the places read from the earlier file, or read as unknown.');

        return self::FAILURE;
    }

    private function unpack(string $gz, string $to): void
    {
        $in = gzopen($gz, 'rb');
        $out = fopen($to, 'wb');
        if ($in === false || $out === false) {
            throw new \RuntimeException('The download cannot be unpacked.');
        }
        try {
            while (! gzeof($in)) {
                $chunk = gzread($in, 1 << 20);
                if ($chunk === false) {
                    throw new \RuntimeException('The download is damaged.');
                }
                fwrite($out, $chunk);
            }
        } finally {
            gzclose($in);
            fclose($out);
        }
    }
}
