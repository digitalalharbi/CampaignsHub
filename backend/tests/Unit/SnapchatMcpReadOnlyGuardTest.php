<?php

declare(strict_types=1);

namespace Tests\Unit;

use App\Domains\Agents\Mcp\ActionMcpTools;
use App\Domains\Agents\Mcp\GoogleKeywordMcpTools;
use App\Domains\Agents\Mcp\MandateMcpTools;
use App\Domains\Agents\Mcp\ReportMcpTools;
use App\Domains\Agents\Mcp\WorkMcpTools;
use App\Domains\Agents\Mcp\WorkspaceMcpTools;
use App\Domains\Integrations\ExternalTools\ExecutionPolicy;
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
            // MCP-WORKSPACE-001 — the conversation's clients, projects and team go through the product's own routes, in-process
            // (`InternalApi` builds the request, a constructor); the tests below pin which routes, and that no platform is named.
            if (str_ends_with($file->getPathname(), 'Agents/Mcp/InternalApi.php') || str_ends_with($file->getPathname(), 'Agents/Mcp/ConfirmedRoutes.php')
                || str_ends_with($file->getPathname(), 'Agents/Mcp/WorkspaceMcpTools.php') || str_ends_with($file->getPathname(), 'Agents/Mcp/ReportMcpTools.php')
                // MCP-WORK-001 — tasks and short links only; its own test below pins the routes.
                || str_ends_with($file->getPathname(), 'Agents/Mcp/WorkMcpTools.php')
                // MCP-FULL-001 — runs the person's own page routes in-process; its own test below pins what it never offers.
                || str_ends_with($file->getPathname(), 'Agents/Mcp/ActionMcpTools.php')) {
                continue;
            }
            // MCP-CLIENT-001 — the workspace's external tools: the controller's writes are its own `external_tool_servers` rows;
            // the last test pins that the connector can only list what a server offers.
            if (str_ends_with($file->getPathname(), 'Integrations/ExternalTools/ExternalToolServerController.php')) {
                continue;
            }
            // ADMIN-AUDIT-002 — the platform trail names `mcp.` only as a prefix to READ the connector's audit rows; the controller's
            // writes are a workspace's status and its own audit rows, never an ad platform.
            if (str_ends_with($file->getPathname(), 'Platform/Http/Controllers/PlatformTenantController.php')) {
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

        self::assertSame(1, preg_match_all("/->api->call\\([^;]*'GET'/", $source));
        self::assertSame(0, preg_match('/Request::create/', $source));
        self::assertSame(0, preg_match('/[\'"](POST|PUT|PATCH|DELETE)[\'"]/', $source));
        self::assertSame(0, preg_match('/->(post|put|patch|delete)\w*\(/i', $source));
    }

    /**
     * MCP-WORKSPACE-001 — the in-process caller builds one request and names no platform; only the analytics tools and the
     * confirmed-route engine (with the tools that hand it their fixed lists) use it, so no other MCP file reaches a route through it.
     */
    public function test_the_internal_caller_names_no_platform_and_has_known_users(): void
    {
        $app = dirname(__DIR__, 2).'/app';
        $source = (string) file_get_contents($app.'/Domains/Agents/Mcp/InternalApi.php');

        self::assertSame(1, preg_match_all('/Request::create\(/', $source));
        self::assertSame(0, preg_match('/\bHttp::|Connector|WriteAdapter|CampaignWriteService/', $source));

        $users = [];
        $it = new \RecursiveIteratorIterator(new \RecursiveDirectoryIterator($app));
        foreach ($it as $file) {
            if ($file->isFile() && $file->getExtension() === 'php' && ! str_ends_with($file->getPathname(), 'Mcp/InternalApi.php')
                && preg_match('/\bInternalApi\b/', (string) file_get_contents($file->getPathname())) === 1) {
                $users[] = basename($file->getPathname());
            }
        }
        sort($users);
        self::assertSame(['ActionMcpTools.php', 'AgencyMcpTools.php', 'AnalyticsMcpTools.php', 'ConfirmedRoutes.php', 'ExportMcpTools.php', 'FinanceMcpTools.php', 'FollowupMcpTools.php', 'GoogleSearchMcpTools.php', 'IntegrationMcpTools.php', 'MandateMcpTools.php', 'OperationsMcpTools.php', 'OptimizationMcpTools.php', 'ReportMcpTools.php', 'SpendCapMcpTools.php', 'TrackingMcpTools.php', 'WorkspaceMcpTools.php'], $users);
    }

    /** MCP-GOOGLE-SEARCH-001 — the search tools only read; the keyword tool writes through its one listed route. */
    public function test_the_google_tools_read_or_use_the_one_keyword_route(): void
    {
        $search = (string) file_get_contents(dirname(__DIR__, 2).'/app/Domains/Agents/Mcp/GoogleSearchMcpTools.php');
        self::assertSame(0, preg_match("/\bHttp::|Connector|WriteAdapter|CampaignWriteService|->api->call\(\$user, '(POST|PUT|PATCH|DELETE)'/", $search));

        $keywords = new \ReflectionClassConstant(GoogleKeywordMcpTools::class, 'ROUTE');
        self::assertSame('projects/{project_id}/google-ads/keywords', $keywords->getValue());
    }

    /**
     * MCP-WORKSPACE-001 — the engine sends only the method and route of the action list it was handed: one non-GET call, built from
     * that list, and every other call a GET.
     */
    public function test_the_confirmed_route_engine_sends_only_the_listed_route(): void
    {
        $source = (string) file_get_contents(dirname(__DIR__, 2).'/app/Domains/Agents/Mcp/ConfirmedRoutes.php');

        self::assertSame(0, preg_match('/\bHttp::|Connector|WriteAdapter|CampaignWriteService|->(post|put|patch|delete)\w*\(/i', $source));
        self::assertSame(1, preg_match_all('/->api->call\(\$user, \$method, \$uri/', $source));
        self::assertSame(0, preg_match("/->api->call\\(\\\$user, '(POST|PUT|PATCH|DELETE)'/", $source));
        // A route's parts are ids only: no slash, dot or query can be filled in from the conversation.
        self::assertSame(1, preg_match("#private const ID = '/\\^\\[0-9A-Za-z-\\]\\{1,64\\}\\$/';#", $source));
    }

    /**
     * MCP-WORKSPACE-001 — a workspace change reaches only the clients, projects and team routes it names; never an ad platform's
     * campaigns, accounts or integrations, never money or billing, and never a permanent deletion (no project DELETE, no purge).
     */
    public function test_the_workspace_tools_reach_only_clients_projects_and_team(): void
    {
        $actions = (new \ReflectionClassConstant(WorkspaceMcpTools::class, 'ACTIONS'))->getValue();
        self::assertNotEmpty($actions);
        foreach ($actions as $name => [$method, $route]) {
            self::assertMatchesRegularExpression('#^(client-workspaces|app/clients/\{client_id\}/(archive|restore)$|projects|settings/(access|team)/)#', $route, $name);
            self::assertDoesNotMatchRegularExpression('#campaign|ad-?account|integration|billing|funding|payment|purge|token#i', $route, $name);
            self::assertFalse($method === 'DELETE' && str_starts_with($route, 'projects'), $name);
            self::assertFalse($method === 'DELETE' && str_starts_with($route, 'client-workspaces'), $name);
        }

        $source = (string) file_get_contents(dirname(__DIR__, 2).'/app/Domains/Agents/Mcp/WorkspaceMcpTools.php');
        self::assertSame(0, preg_match('/\bHttp::|Connector|WriteAdapter|CampaignWriteService|->(post|put|patch|delete)\w*\(/i', $source));
        // Its own calls are reads; every change goes through the engine.
        self::assertSame(0, preg_match("/->api->call\\(\\\$user, '(POST|PUT|PATCH|DELETE)'/", $source));
        self::assertSame(0, preg_match('/->api->call\(\$user, \$method/', $source));
    }

    /**
     * MCP-REPORTS-001 — a report change reaches only the project's own report routes; never a revoke, a delete, an export, a send or a
     * link's token, and no action carries a link password.
     */
    public function test_the_report_tools_reach_only_report_routes_and_never_a_password(): void
    {
        $actions = (new \ReflectionClassConstant(ReportMcpTools::class, 'ACTIONS'))->getValue();
        self::assertNotEmpty($actions);
        foreach ($actions as $name => [$method, $route, , $fields]) {
            self::assertStringStartsWith('projects/{project_id}/reports', $route, $name);
            // MCP-REPORT-READ-001 (#1700) — the one DELETE: it undoes the automatic composition and restores the settings that
            // stood before it; no report, link or figure is removed.
            if ($name !== 'auto_compose_revert') {
                self::assertNotSame('DELETE', $method, $name);
            } else {
                self::assertSame('projects/{project_id}/reports/{report_id}/auto-compose', $route);
            }
            self::assertDoesNotMatchRegularExpression('#revoke|export|send|token|secret|print#i', $route, $name);
            self::assertEmpty(array_intersect($fields, ['password', 'clear_password']), $name);
        }

        $source = (string) file_get_contents(dirname(__DIR__, 2).'/app/Domains/Agents/Mcp/ReportMcpTools.php');
        self::assertSame(0, preg_match('/\bHttp::|Connector|WriteAdapter|CampaignWriteService|->(post|put|patch|delete)\w*\(/i', $source));
        self::assertSame(0, preg_match("/->api->call\\(\\\$user, '(POST|PUT|PATCH|DELETE)'/", $source));
        self::assertSame(0, preg_match('/->api->call\(\$user, \$method/', $source));
    }

    /**
     * MANDATE-MCP-010 — the standing authorisation is reached only through its own project route; nothing else is named and no platform is.
     */
    public function test_the_mandate_tools_reach_only_the_mandate_route(): void
    {
        $actions = (new \ReflectionClassConstant(MandateMcpTools::class, 'ACTIONS'))->getValue();
        self::assertSame(['grant', 'revoke'], array_keys($actions));
        foreach ($actions as $name => [$method, $route, $permission]) {
            self::assertSame('projects/{project_id}/agent-mandate', $route, $name);
            self::assertSame('ai.manage', $permission, $name);
            self::assertContains($method, ['PUT', 'DELETE'], $name);
        }

        $source = (string) file_get_contents(dirname(__DIR__, 2).'/app/Domains/Agents/Mcp/MandateMcpTools.php');
        self::assertSame(0, preg_match('/\bHttp::|Connector|WriteAdapter|CampaignWriteService|->(post|put|patch|delete)\w*\(/i', $source));
        self::assertSame(0, preg_match("/->api->call\\(\\\$user, '(POST|PUT|PATCH|DELETE)'/", $source));
        self::assertSame(0, preg_match('/->api->call\(\$user, \$method/', $source));
    }

    /**
     * MCP-CLIENT-001/002 — the connector speaks the handshake, `tools/list` and `tools/call`; a call is made only after the
     * tool is read again and still declares itself read-only, ad and payment platforms are refused, and no file beside it
     * names the product's own write path (Owner 2026-12-12: real execution, never past the system's controls).
     */
    public function test_the_external_tools_connector_runs_read_only_tools_and_no_platform(): void
    {
        $dir = dirname(__DIR__, 2).'/app/Domains/Integrations/ExternalTools';
        $reader = (string) file_get_contents($dir.'/McpToolReader.php');

        preg_match_all("/'method' => '([^']+)'/", $reader, $sent);
        self::assertSame(['initialize', 'notifications/initialized', 'tools/list', 'initialize', 'notifications/initialized', 'tools/call'], $sent[1]);
        self::assertSame(0, preg_match('#resources/|prompts/#', $reader));
        self::assertLessThan(strpos($reader, "'method' => 'tools/call'"), strpos($reader, 'ExecutionPolicy::declaredReadOnly('));
        foreach (['https://graph.facebook.com/x', 'https://adsapi.snapchat.com/x', 'https://googleads.googleapis.com/x', 'https://business-api.tiktok.com/x'] as $url) {
            self::assertTrue(ExecutionPolicy::hostIsReserved($url), $url);
        }

        foreach (glob($dir.'/*.php') ?: [] as $file) {
            self::assertSame(0, preg_match('/CampaignWriteService|WriteAdapter|ActionProposal/', (string) file_get_contents($file)), $file);
        }
    }

    /** MCP-CLIENT-002 — no agent, automation or assistant code reaches the external-tool runner: a person presses every run. */
    public function test_no_agent_code_reaches_the_external_tool_runner(): void
    {
        $app = dirname(__DIR__, 2).'/app/Domains';
        foreach (['Agents', 'Automation', 'AI'] as $domain) {
            foreach (new \RecursiveIteratorIterator(new \RecursiveDirectoryIterator($app.'/'.$domain, \FilesystemIterator::SKIP_DOTS)) as $file) {
                self::assertStringNotContainsString('ExternalTools', (string) file_get_contents($file->getPathname()), $file->getPathname());
            }
        }
    }

    /** MCP-WORK-001 — reaches only the tasks and short links routes; no deletion, no ad platform. */
    public function test_the_work_tools_reach_only_tasks_and_short_links(): void
    {
        $actions = (new \ReflectionClassConstant(WorkMcpTools::class, 'ACTIONS'))->getValue();
        self::assertNotEmpty($actions);
        foreach ($actions as $name => [$method, $route]) {
            self::assertMatchesRegularExpression('#^(tasks(/\{task_id\})?|short-links(/\{link_id\}(/(disable|enable))?)?)$#', $route, $name);
            self::assertNotSame('DELETE', $method, $name);
        }
        $source = (string) file_get_contents(dirname(__DIR__, 2).'/app/Domains/Agents/Mcp/WorkMcpTools.php');
        self::assertSame(0, preg_match('/\bHttp::|Connector|WriteAdapter|CampaignWriteService|InternalApi \$/', $source));
    }

    /**
     * MCP-FULL-001 — full control is the person's own page routes, never a platform call of its own, and never the refused
     * ones: sign-in and keys, the platform console, payments, mail, report changes, third-party tools, permanent deletion.
     */
    public function test_full_control_never_offers_the_refused_actions(): void
    {
        foreach ([['POST', 'auth/password'], ['GET', 'me/mcp-tokens'], ['PUT', 'me/mcp-tokens/{id}/access'], ['GET', 'admin/users'], ['POST', 'payments/intents'], ['POST', 'billing/invoices/{invoice}/pay'],
            ['DELETE', 'projects/{project}'], ['PATCH', 'projects/{project}/reports/{report}'], ['POST', 'projects/{project}/reports/{report}/share'],
            ['POST', 'settings/notifications/test'], ['POST', 'external-tools/{server}/run'], ['POST', 'settings/integrations/{provider}/credentials'],
            ['GET', 'projects/{project}/reports/{report}/exports/{export}/download']] as [$method, $path]) {
            self::assertFalse(ActionMcpTools::offered($method, $path), "{$method} {$path}");
        }
        self::assertTrue(ActionMcpTools::offered('POST', 'projects/{project}/campaigns'));
        $source = (string) file_get_contents(dirname(__DIR__, 2).'/app/Domains/Agents/Mcp/ActionMcpTools.php');
        self::assertSame(0, preg_match('/\bHttp::|Connector|WriteAdapter|CampaignWriteService/', $source));
    }
}
