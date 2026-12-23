<?php

declare(strict_types=1);

namespace Tests\Unit;

use PHPUnit\Framework\TestCase;

/**
 * STORE-LONG-WINDOW-001 — the production image raises PHP's memory limit above the default 128 MB.
 *
 * A store window and the equal window before it loaded about 15,000 orders for Karam Alnakhil, and every long period of
 * the store tab answered 500. The limit is set in one ini file and copied into the image after the others.
 */
final class ProductionPhpMemoryTest extends TestCase
{
    public function test_the_production_image_sets_a_memory_limit_of_512_megabytes(): void
    {
        $root = dirname(__DIR__, 3);
        $ini = parse_ini_file($root.'/deploy/php-memory.production.ini', false, INI_SCANNER_RAW);
        $this->assertIsArray($ini);
        $this->assertSame('512M', $ini['memory_limit'] ?? null);

        $dockerfile = (string) file_get_contents($root.'/deploy/backend.production.Dockerfile');
        $this->assertStringContainsString(
            'COPY deploy/php-memory.production.ini /usr/local/etc/php/conf.d/zz-memory.ini',
            $dockerfile,
        );
    }
}
