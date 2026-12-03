<?php

declare(strict_types=1);

namespace Tests\Unit;

use PHPUnit\Framework\TestCase;
use Symfony\Component\Yaml\Yaml;

/**
 * DB-SIZED-FOR-HOST-001 — the production database is sized for its host, and can say which statements cost the most.
 *
 * Until 2026-12-03 Postgres ran on its defaults (128 MB of shared buffers for a 5.3 GB database) on a 1-core, 4 GB host. The
 * host is 4 cores and 16 GB now. The CI `image` job starts this service as written here; this test keeps the three parts
 * that depend on each other together.
 */
final class ProductionDatabaseSizingTest extends TestCase
{
    /** @return array<string, string> */
    private function settings(): array
    {
        $db = Yaml::parseFile(dirname(__DIR__, 3).'/deploy/docker-compose.production.yml')['services']['db'];
        $command = array_map('strval', $db['command'] ?? []);
        $this->assertSame('postgres', $command[0] ?? null);

        $settings = ['shm_size' => (string) ($db['shm_size'] ?? '')];
        for ($i = 1; $i < count($command); $i += 2) {
            $this->assertSame('-c', $command[$i], 'every setting is a «-c name=value» pair');
            [$name, $value] = explode('=', $command[$i + 1], 2);
            $settings[$name] = $value;
        }

        return $settings;
    }

    public function test_memory_settings_leave_room_for_the_other_systems_on_the_host(): void
    {
        $s = $this->settings();

        $this->assertSame('1GB', $s['shared_buffers']);
        $this->assertSame('4GB', $s['effective_cache_size']);
        $this->assertSame('16MB', $s['work_mem'], 'per sort, per connection: a large value multiplies');
    }

    public function test_a_larger_work_mem_comes_with_a_larger_shared_memory_mount(): void
    {
        $s = $this->settings();

        $this->assertNotSame('', $s['shm_size'], 'parallel queries allocate in /dev/shm, 64 MB in a container by default');
    }

    public function test_statement_statistics_are_loaded_for_the_performance_workflow(): void
    {
        $this->assertSame('pg_stat_statements', $this->settings()['shared_preload_libraries']);
        $this->assertStringContainsString(
            'create extension if not exists pg_stat_statements',
            (string) file_get_contents(dirname(__DIR__, 3).'/.github/workflows/production-perf.yml'),
        );
    }
}
