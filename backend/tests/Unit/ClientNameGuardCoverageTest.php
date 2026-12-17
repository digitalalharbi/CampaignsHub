<?php

declare(strict_types=1);

namespace Tests\Unit;

use PHPUnit\Framework\TestCase;
use Symfony\Component\Finder\Finder;

/**
 * CLIENT-NAME-ONE-001 — no place makes a client or a project without the one name rule.
 *
 * Every file that creates a ClientWorkspace or a Project either asks NameCollisions, or is on the short list below of
 * system steps that create the FIRST client of a brand-new workspace (nothing there can share its name). A new place
 * that creates one fails here until it asks the rule or is added to that list with its reason.
 */
final class ClientNameGuardCoverageTest extends TestCase
{
    /** @var array<string, string> path under app/ => why it does not need the rule */
    private const FIRST_IN_A_NEW_WORKSPACE = [
        'Domains/ClientWorkspaces/Services/CanonicalWorkspace.php' => 'the workspace\'s own container, named after the workspace, made only when it has none',
        'Domains/Commerce/Install/SallaOnboarding.php' => 'the first client and project of a workspace a Salla install has just created',
        'Domains/Accounts/Actions/ProvisionWorkspace.php' => 'the first client and project of a workspace being provisioned',
    ];

    public function test_every_place_that_creates_a_client_or_a_project_asks_the_name_rule(): void
    {
        $root = dirname(__DIR__, 2).'/app';
        $creates = '/\b(ClientWorkspace|Project)::(?:query\(\)->|withoutGlobalScopes\(\)->)?create\(/';
        $unguarded = [];
        foreach ((new Finder)->files()->in($root)->name('*.php') as $file) {
            $source = (string) file_get_contents($file->getPathname());
            if (preg_match($creates, $source) !== 1) {
                continue;
            }
            $path = str_replace('\\', '/', substr($file->getPathname(), strlen($root) + 1));
            if (! str_contains($source, 'NameCollisions::') && ! array_key_exists($path, self::FIRST_IN_A_NEW_WORKSPACE)) {
                $unguarded[] = $path;
            }
        }

        $this->assertSame([], $unguarded, 'These files create a client or a project without NameCollisions (CLIENT-NAME-ONE-001).');
    }

    public function test_the_short_list_names_only_files_that_still_exist(): void
    {
        $root = dirname(__DIR__, 2).'/app/';
        foreach (array_keys(self::FIRST_IN_A_NEW_WORKSPACE) as $path) {
            $this->assertFileExists($root.$path);
        }
    }
}
