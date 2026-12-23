<?php

declare(strict_types=1);

namespace Tests\Unit;

use PHPUnit\Framework\TestCase;

/**
 * STORE-WARM-001 — one kept store answer serves every reader of a project, and the warmer builds it with no reader at all. That
 * holds only while nothing that builds it reads the reader. A builder that starts to (a membership, the signed-in user) must
 * move that decision before the cache, or the cache must key on it again.
 */
final class StoreAnswersReaderFreeTest extends TestCase
{
    private const BUILDERS = [
        'app/Domains/Commerce/Support/StoreAnswers.php',
        'app/Domains/Commerce/Services/StoreDepth.php',
        'app/Domains/Commerce/Services/StoreCustomerIntelligence.php',
        'app/Domains/Commerce/Services/StoreMatchGrades.php',
        'app/Domains/Commerce/Services/StoreOrderTrail.php',
        'app/Domains/Commerce/Services/StoreJourney.php',
        'app/Domains/Commerce/Services/StoreOrderSources.php',
        'app/Domains/Commerce/Services/StoreFunnelService.php',
    ];

    public function test_no_store_answer_builder_reads_the_reader(): void
    {
        $root = dirname(__DIR__, 2);
        foreach (self::BUILDERS as $file) {
            $code = (string) file_get_contents($root.'/'.$file);
            $this->assertNotSame('', $code, $file);
            foreach (['MembershipContext', 'Auth::', 'auth()', '->user()', 'ClientScopeResolver', 'ProjectAbilities'] as $reader) {
                $this->assertStringNotContainsString($reader, $code, "{$file} reads the reader ({$reader}): the kept store answer would be shared across readers");
            }
        }
    }
}
