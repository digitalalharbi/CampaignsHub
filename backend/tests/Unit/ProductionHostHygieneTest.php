<?php

declare(strict_types=1);

namespace Tests\Unit;

use PHPUnit\Framework\TestCase;
use Symfony\Component\Yaml\Yaml;

/**
 * HOST-BACKUP-DAILY-001, HOST-LOG-ROTATION-001, HOST-CLEANUP-001 — the server keeps a nightly copy of its database,
 * its containers' output is bounded, and a clean removes nothing until it is asked to.
 *
 * These three live in workflow and compose files that no application test reads, so each rule that would cost data
 * if it drifted is pinned here: which files a nightly run may remove, which services are left untouched, and what a
 * clean does when nobody says «apply».
 */
final class ProductionHostHygieneTest extends TestCase
{
    private function root(): string
    {
        return dirname(__DIR__, 3);
    }

    /** @return array<string, mixed> */
    private function workflow(string $file): array
    {
        return Yaml::parseFile($this->root().'/.github/workflows/'.$file);
    }

    public function test_the_database_is_dumped_every_night_and_only_nightly_files_are_ever_removed(): void
    {
        $workflow = $this->workflow('production-db-backup.yml');
        $on = $workflow['on'] ?? $workflow[true] ?? [];

        $this->assertNotEmpty($on['schedule'][0]['cron'] ?? null, 'a nightly run nobody has to ask for');
        $this->assertArrayHasKey('workflow_dispatch', $on, 'and still by hand before a repair');

        $step = $workflow['jobs']['backup']['steps'][0];
        $this->assertStringContainsString("'daily'", (string) $step['env']['LABEL'], 'a scheduled run names its file «daily»');

        $script = (string) $step['with']['script'];
        $removals = array_values(array_filter(explode("\n", $script), fn (string $line): bool => str_contains($line, 'rm ')));

        $this->assertCount(2, $removals, 'two lines remove files: a run that never finished, and the retention');
        $this->assertStringContainsString('backups/*.partial', $removals[0]);
        $this->assertStringContainsString('campaignshub-*-daily.dump', $removals[1], 'a file asked for by hand is never matched');
        $this->assertStringContainsString('tail -n +8', $removals[1], 'the seven newest nightly files stay');
        $this->assertStringContainsString('umask 077', $script, 'a dump holds customer data: root alone reads it');
    }

    /**
     * 2026-12-03, run 47179313321: the action cut the dump off at ten minutes and left a file that listed every table
     * and held part of them. Listing an archive reads its front; only reading it to the end says it is whole.
     */
    public function test_a_dump_gets_its_name_only_after_it_was_read_back_to_its_end(): void
    {
        $step = $this->workflow('production-db-backup.yml')['jobs']['backup']['steps'][0];
        $script = (string) $step['with']['script'];

        $this->assertNotEmpty($step['with']['command_timeout'] ?? null, 'the action ends a command at ten minutes by default');
        $this->assertStringContainsString('pg_restore -f /dev/null', $script, 'the whole archive is decoded, not listed');

        $written = strpos($script, '> "$F.partial"');
        $read = strpos($script, 'whole "$F.partial"');
        $named = strpos($script, 'mv "$F.partial" "$F"');

        $this->assertNotFalse($written);
        $this->assertGreaterThan($written, $read);
        $this->assertGreaterThan($read, $named, 'written, read back, and only then named');
        $this->assertStringContainsString('mv "$f" "$f.incomplete"', $script, 'an older file that cannot be read is set aside, not removed');
    }

    public function test_only_the_nightly_copy_leaves_out_the_platforms_raw_answers(): void
    {
        $script = (string) $this->workflow('production-db-backup.yml')['jobs']['backup']['steps'][0]['with']['script'];

        $this->assertSame(1, substr_count($script, '--exclude-table-data='), 'one table, named once');
        $this->assertStringContainsString(
            'if [ "$L" = "daily" ]; then SKIP="--exclude-table-data=integration_raw_payloads"; fi',
            $script,
            'a run asked for by hand takes the whole database',
        );
    }

    public function test_container_output_is_bounded_on_the_services_a_deploy_already_replaces(): void
    {
        $services = Yaml::parseFile($this->root().'/deploy/docker-compose.production.yml')['services'];

        foreach (['backend', 'queue', 'scheduler', 'frontend'] as $name) {
            $this->assertSame('json-file', $services[$name]['logging']['driver'] ?? null, $name);
            $this->assertNotEmpty($services[$name]['logging']['options']['max-size'] ?? null, $name);
            $this->assertNotEmpty($services[$name]['logging']['options']['max-file'] ?? null, $name);
        }

        foreach (['db', 'redis'] as $name) {
            $this->assertArrayNotHasKey('logging', $services[$name], "{$name} is not recreated for a logging option");
        }
    }

    public function test_a_clean_removes_nothing_unless_it_is_told_to_and_never_reaches_data(): void
    {
        $workflow = $this->workflow('production-host-cleanup.yml');
        $on = $workflow['on'] ?? $workflow[true] ?? [];

        $this->assertSame(['workflow_dispatch'], array_keys($on), 'by hand only');
        $this->assertFalse($on['workflow_dispatch']['inputs']['apply']['default'], 'measuring is the default');

        $script = (string) $workflow['jobs']['cleanup']['steps'][0]['with']['script'];
        $gate = strpos($script, 'if [ "${APPLY}" != "true" ]');

        $this->assertNotFalse($gate);
        $this->assertGreaterThan($gate, strpos($script, 'docker image prune -f'), 'the one prune runs only after the gate');

        // A stopped container or an unattached volume can be the only copy of something: listed, never removed.
        foreach (['container prune', 'volume prune', 'volume rm', 'docker rm', 'system prune', 'builder prune', 'prune -a', 'prune --all', 'rm -', '.dump'] as $forbidden) {
            $this->assertStringNotContainsString($forbidden, $script, "a clean never says «{$forbidden}»");
        }
        $this->assertSame(1, substr_count($script, ' prune '), 'one prune, of images nothing points at');

        $inDumps = array_values(array_filter(explode("\n", $script), fn (string $line): bool => str_contains($line, '-delete')));
        $this->assertCount(1, $inDumps);
        $this->assertStringContainsString("-name '*.partial' -o -name '*.incomplete'", $inDumps[0], 'in the dumps directory, only what is not a backup');
        $this->assertGreaterThan($gate, strpos($script, $inDumps[0]));
    }

    public function test_the_performance_workflow_reads_the_disk_as_sizes_only(): void
    {
        $script = (string) $this->workflow('production-perf.yml')['jobs']['snapshot']['steps'][0]['with']['script'];

        $this->assertStringContainsString('docker system df', $script);
        $this->assertStringContainsString('statement round trip', $script);
        foreach (['sshd', 'ufw', 'ss -', 'iptables', 'authorized_keys'] as $private) {
            $this->assertStringNotContainsString($private, $script, 'this log is public: nothing about how the server is guarded');
        }
    }
}
