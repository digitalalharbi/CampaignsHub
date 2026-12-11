<?php

declare(strict_types=1);

namespace App\Domains\Agents\Mcp;

use App\Models\User;

/**
 * MCP-AGENCY-001 — the agency's own picture and the content studio, from the conversation.
 *
 * Read only. `get_agency` reads the agency dashboard and the agency overview; `get_content` reads the content studio (layout families,
 * a project's brand kit, one studio session). One GET of the page's own route each, so the permission (clients.view / content.view), the
 * portal gate and the member's reach of clients and projects answer exactly as on the page, and no figure is made here. Saving a brand
 * kit, opening a session or approving content stay on the page.
 */
final class AgencyMcpTools
{
    public const AGENCY = 'get_agency';

    public const CONTENT = 'get_content';

    private const AGENCY_VIEWS = ['dashboard', 'overview'];

    private const CONTENT_VIEWS = ['families', 'brand_kit', 'session'];

    private const UUID = '/^[0-9a-fA-F-]{36}$/';

    private const DATE = '/^\d{4}-\d{2}-\d{2}$/';

    public function __construct(private readonly InternalApi $api) {}

    public static function handles(string $name): bool
    {
        return in_array($name, [self::AGENCY, self::CONTENT], true);
    }

    public static function allows(User $user, string $tool): bool
    {
        return match ($tool) {
            self::AGENCY => $user->hasPermission('clients.view'),
            self::CONTENT => $user->hasPermission('content.view'),
            default => false,
        };
    }

    /** @return list<array<string, mixed>> */
    public static function specs(): array
    {
        $obj = static fn (array $props): array => ['type' => 'object', 'properties' => $props, 'required' => [], 'additionalProperties' => false];

        return [
            [
                'name' => self::AGENCY,
                'description' => 'The agency\'s own picture across the clients the person reaches. view=dashboard (default): the roster and live projects in one answer, with what it covers. view=overview: the performance overview for a period (from, to as YYYY-MM-DD; default the last 30 days), compared with the period before. Read only.',
                'inputSchema' => $obj([
                    'view' => ['type' => 'string', 'enum' => self::AGENCY_VIEWS],
                    'from' => ['type' => 'string', 'description' => 'view=overview: YYYY-MM-DD.'],
                    'to' => ['type' => 'string', 'description' => 'view=overview: YYYY-MM-DD.'],
                ]),
            ],
            [
                'name' => self::CONTENT,
                'description' => 'The content studio. view=families (default): the layout families. view=brand_kit: a project\'s brand kit (needs project_id from list_projects). view=session: one studio session (needs session_id). Read only; saving a brand kit, opening a session and approving content are done on the page.',
                'inputSchema' => $obj([
                    'view' => ['type' => 'string', 'enum' => self::CONTENT_VIEWS],
                    'project_id' => ['type' => 'string', 'description' => 'view=brand_kit: from list_projects.'],
                    'session_id' => ['type' => 'string', 'description' => 'view=session.'],
                ]),
            ],
        ];
    }

    /**
     * @param  array<string, mixed>  $args
     * @return array<string, mixed>
     */
    public function run(User $user, string $name, array $args): array
    {
        return $name === self::CONTENT ? $this->content($user, $args) : $this->agency($user, $args);
    }

    /**
     * @param  array<string, mixed>  $args
     * @return array<string, mixed>
     */
    private function agency(User $user, array $args): array
    {
        $view = (string) ($args['view'] ?? 'dashboard');
        if (! in_array($view, self::AGENCY_VIEWS, true)) {
            return ['error' => 'view is one of: '.implode(', ', self::AGENCY_VIEWS).'.'];
        }
        $query = [];
        if ($view === 'overview') {
            foreach (['from', 'to'] as $key) {
                $value = trim((string) ($args[$key] ?? ''));
                if ($value === '') {
                    continue;
                }
                if (preg_match(self::DATE, $value) !== 1) {
                    return ['error' => $key.' is a date written YYYY-MM-DD.'];
                }
                $query[$key] = $value;
            }
        }

        return $this->read($user, $view, 'api/v1/agency/'.$view, $query);
    }

    /**
     * @param  array<string, mixed>  $args
     * @return array<string, mixed>
     */
    private function content(User $user, array $args): array
    {
        $view = (string) ($args['view'] ?? 'families');
        if (! in_array($view, self::CONTENT_VIEWS, true)) {
            return ['error' => 'view is one of: '.implode(', ', self::CONTENT_VIEWS).'.'];
        }
        if ($view === 'families') {
            return $this->read($user, $view, 'api/v1/content-studio/families', []);
        }
        if ($view === 'brand_kit') {
            $project = (string) ($args['project_id'] ?? '');
            if (preg_match(self::UUID, $project) !== 1) {
                return ['error' => 'view=brand_kit needs project_id from list_projects.'];
            }

            return $this->read($user, $view, 'api/v1/content-studio/brand-kit', ['project' => $project]);
        }
        $session = (string) ($args['session_id'] ?? '');
        if (preg_match(self::UUID, $session) !== 1) {
            return ['error' => 'view=session needs session_id.'];
        }

        return $this->read($user, $view, 'api/v1/content-studio/sessions/'.$session, []);
    }

    /**
     * @param  array<string, mixed>  $query
     * @return array<string, mixed>
     */
    private function read(User $user, string $view, string $uri, array $query): array
    {
        $res = $this->api->call($user, 'GET', $uri, $query);
        if ($res['status'] !== 200) {
            return ConfirmedRoutes::refusal($res);
        }
        $body = is_array($res['body']) ? $res['body'] : [];
        $meta = $body['meta'] ?? null;

        return ['view' => $view, 'data' => $body['data'] ?? null] + (is_array($meta) && $meta !== [] ? ['meta' => $meta] : []);
    }
}
