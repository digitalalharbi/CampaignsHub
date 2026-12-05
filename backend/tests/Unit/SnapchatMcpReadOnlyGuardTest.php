<?php

declare(strict_types=1);

namespace Tests\Unit;

use PHPUnit\Framework\TestCase;

/**
 * SNAP-OCT26-MCP-READONLY — Snap Ads MCP is read-only; the Marketing API is the only write plane.
 *
 * No MCP connector exists in this product today, and this guard keeps the rule from being crossed by
 * one that lands later: nothing under app/ may name an MCP client, server or tool as a path that
 * writes to Snapchat. The day an MCP read connector arrives, this test grows to assert it has no
 * write method — it does not get deleted.
 */
final class SnapchatMcpReadOnlyGuardTest extends TestCase
{
    public function test_no_code_treats_mcp_as_a_write_plane(): void
    {
        $root = dirname(__DIR__, 2).'/app';
        $hits = [];
        $it = new \RecursiveIteratorIterator(new \RecursiveDirectoryIterator($root));
        foreach ($it as $file) {
            if (! $file->isFile() || $file->getExtension() !== 'php') {
                continue;
            }
            // MCP-SERVER-001 — issuing and revoking a person's own MCP access token (Sanctum `createToken`,
            // `delete`) writes nothing to any ad platform; the MCP tools themselves stay read-only.
            if (str_ends_with($file->getPathname(), 'Agents/Http/Controllers/McpTokenController.php')
                // MCP-OAUTH-001 — the same tokens, issued through «سماح»; its codes and refresh tokens are its own rows, never an ad platform.
                || str_ends_with($file->getPathname(), 'Agents/Http/Controllers/McpOAuthController.php')) {
                continue;
            }
            // PLATFORM-OWNER-ACCESS-001 — the owner's visit names the MCP token path only to REFUSE it (`me/mcp-tokens` in its
            // deny list); its own writes are its visit and audit rows, never an ad platform.
            if (str_ends_with($file->getPathname(), 'Platform/Support/SupportAccess.php')) {
                continue;
            }
            // MCP-ANALYTICS-001 — the analytics tools build an internal GET request (`Request::create`, a constructor, not a write);
            // the next test pins that this file can only ever issue GET and offers no write verb.
            if (str_ends_with($file->getPathname(), 'Agents/Mcp/AnalyticsMcpTools.php')) {
                continue;
            }
            // MCP-LAUNCH-001 — the conversation launches a campaign through the launch wizard's own service (`LaunchPlanService` →
            // `CampaignWriteService`), the Marketing API write plane; the next test pins that this file calls no platform itself.
            if (str_ends_with($file->getPathname(), 'Agents/Mcp/LaunchMcpTools.php')) {
                continue;
            }
            $source = (string) file_get_contents($file->getPathname());
            // A write through MCP would have to name both; naming MCP beside a write verb is what is refused.
            if (preg_match('/\bmcp\b/i', $source) === 1 && preg_match('/\b(create|update|pause|publish|write|patch|delete)[A-Za-z]*\s*\(/i', $source) === 1) {
                $hits[] = substr($file->getPathname(), strlen($root) + 1);
            }
        }

        self::assertSame([], $hits, 'MCP named beside a write in: '.implode(', ', $hits));
    }

    /**
     * MCP-LAUNCH-001 — the conversation's launch tools reach a platform only through the launch wizard's own service: no HTTP
     * client, no connector, no write adapter is named in that file.
     */
    public function test_the_launch_tools_write_only_through_the_launch_service(): void
    {
        $source = (string) file_get_contents(dirname(__DIR__, 2).'/app/Domains/Agents/Mcp/LaunchMcpTools.php');

        self::assertSame(1, preg_match('/private readonly LaunchPlanService \$plans/', $source));
        self::assertSame(0, preg_match('/\bHttp::|Connector|WriteAdapter|CampaignWriteService|->(post|put|patch|delete)\w*\(/i', $source));
    }

    /** MCP-ANALYTICS-001 — the analytics tools run GET routes only: the verb is a literal and no other verb appears. */
    public function test_the_analytics_tools_can_only_issue_get(): void
    {
        $source = (string) file_get_contents(dirname(__DIR__, 2).'/app/Domains/Agents/Mcp/AnalyticsMcpTools.php');

        self::assertSame(1, preg_match_all("/Request::create\\([^;]*'GET'/", $source));
        self::assertSame(0, preg_match('/[\'"](POST|PUT|PATCH|DELETE)[\'"]/', $source));
        self::assertSame(0, preg_match('/->(post|put|patch|delete)\w*\(/i', $source));
    }
}
