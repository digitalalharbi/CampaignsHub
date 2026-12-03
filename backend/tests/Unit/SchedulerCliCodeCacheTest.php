<?php

declare(strict_types=1);

namespace Tests\Unit;

use PHPUnit\Framework\TestCase;
use Symfony\Component\Process\Process;
use Symfony\Component\Yaml\Yaml;

/**
 * SCHED-CLI-OPCACHE-001 — the scheduler's commands start from compiled scripts, and nothing else changes how it starts PHP.
 *
 * `schedule:work` starts one `php artisan …` per due command, about 1,460 starts in six hours on Production (2026-12-03), each
 * compiling the framework again because the CLI has no OPcache. The cache is given to the scheduler service alone, through a
 * second ini directory named in its environment; the web tier relies on the CLI having none
 * (deploy/php-opcache.production.ini: the deploy's `artisan *:cache` steps run there).
 */
final class SchedulerCliCodeCacheTest extends TestCase
{
    private const DEFAULT_SCAN_DIR = '/usr/local/etc/php/conf.d';

    /** @return array<string, mixed> */
    private function compose(): array
    {
        return Yaml::parseFile(dirname(__DIR__, 3).'/deploy/docker-compose.production.yml');
    }

    /** @return array<string, string> */
    private function ini(): array
    {
        $values = parse_ini_file(dirname(__DIR__, 3).'/deploy/php-opcache-cli.production.ini', false, INI_SCANNER_RAW);
        $this->assertIsArray($values);

        return array_map('strval', $values);
    }

    public function test_only_the_scheduler_reads_the_cli_cache_directory_after_the_default_one(): void
    {
        $services = $this->compose()['services'];
        $dirs = explode(':', (string) ($services['scheduler']['environment']['PHP_INI_SCAN_DIR'] ?? ''));

        $this->assertSame(self::DEFAULT_SCAN_DIR, $dirs[0], 'the image\'s own settings are read first, or the scheduler loses its extensions');
        $this->assertCount(2, $dirs);

        $dockerfile = (string) file_get_contents(dirname(__DIR__, 3).'/deploy/backend.production.Dockerfile');
        $this->assertStringContainsString('COPY deploy/php-opcache-cli.production.ini '.$dirs[1].'/', $dockerfile, 'the directory the scheduler names is where the image puts the file');
        $this->assertStringNotContainsString('php-opcache-cli.production.ini '.self::DEFAULT_SCAN_DIR, $dockerfile, 'in the default directory every container would read it');

        foreach (['backend', 'queue'] as $name) {
            $this->assertArrayNotHasKey('PHP_INI_SCAN_DIR', (array) ($services[$name]['environment'] ?? []), "{$name} starts PHP as before");
        }
    }

    public function test_the_cache_is_files_only_checks_every_script_and_its_directory_exists_in_the_image(): void
    {
        $ini = $this->ini();

        $this->assertSame('1', $ini['opcache.enable_cli']);
        $this->assertSame('1', $ini['opcache.file_cache_only'], 'a command lives for seconds: no shared-memory segment per start');
        $this->assertSame('1', $ini['opcache.validate_timestamps'], 'the web tier turns this off; a CLI cache that outlives a changed file must not');
        $this->assertSame('0', $ini['opcache.revalidate_freq']);

        $dockerfile = (string) file_get_contents(dirname(__DIR__, 3).'/deploy/backend.production.Dockerfile');
        $this->assertMatchesRegularExpression('#mkdir -p [^\n]*'.preg_quote($ini['opcache.file_cache'], '#').'#', $dockerfile);
        $this->assertMatchesRegularExpression('#chown -R www-data:www-data [^\n]*'.preg_quote($ini['opcache.file_cache'], '#').'#', $dockerfile, 'PHP runs as www-data and must be able to write there');
    }

    /** The settings themselves, run: a second start reads the kept script, and a script changed in between is compiled again. */
    public function test_with_these_settings_a_start_keeps_its_scripts_and_a_changed_script_is_never_served_stale(): void
    {
        if (! extension_loaded('Zend OPcache')) {
            $this->markTestSkipped('OPcache is not loaded in this PHP.');
        }

        $work = sys_get_temp_dir().'/cli-code-cache-'.bin2hex(random_bytes(6));
        mkdir($work.'/cache', 0700, true);
        $script = $work.'/answer.php';

        $flags = [];
        foreach (array_merge($this->ini(), ['opcache.file_cache' => $work.'/cache']) as $key => $value) {
            $flags[] = '-d';
            $flags[] = $key.'='.$value;
        }
        $run = static function () use ($flags, $script): string {
            $process = new Process([PHP_BINARY, ...$flags, $script]);
            $process->mustRun();

            return trim($process->getOutput());
        };
        $kept = static fn (): int => iterator_count(new \RecursiveIteratorIterator(new \RecursiveDirectoryIterator($work.'/cache', \FilesystemIterator::SKIP_DOTS)));

        try {
            file_put_contents($script, '<?php echo "one";');
            touch($script, time() - 10);
            $this->assertSame('one', $run());
            $this->assertGreaterThan(0, $kept(), 'the first start kept its compiled script');
            $this->assertSame('one', $run());

            file_put_contents($script, '<?php echo "two";');
            touch($script, time());
            $this->assertSame('two', $run(), 'a changed script is compiled again, never read from the kept copy');
        } finally {
            (new Process(['rm', '-rf', $work]))->run();
        }
    }
}
