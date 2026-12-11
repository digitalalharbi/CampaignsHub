<?php

declare(strict_types=1);

namespace App\Domains\Agents\Mcp;

use App\Models\User;

/**
 * MCP-TRACKING-001 — the smart links and the tracking summary, from the conversation.
 *
 * Read only. `get_tracking` reads the workspace's smart links (`/short-links`, one link's history) and a project's tracking
 * (`/projects/{id}/tracking/summary`, `/projects/{id}/tracking-health`). One GET of the page's own route each, so the tools section,
 * the plan's modules and the member's reach of the project answer exactly as on the page, and no figure is made here. A WhatsApp link
 * shows the number that was typed; the number is never returned (the page keeps it). Creating, editing, disabling or enabling a link
 * stays on the page.
 */
final class TrackingMcpTools
{
    public const TRACKING = 'get_tracking';

    private const VIEWS = ['links', 'link_history', 'summary', 'health'];

    private const UUID = '/^[0-9a-fA-F-]{36}$/';

    public function __construct(private readonly InternalApi $api) {}

    public static function handles(string $name): bool
    {
        return $name === self::TRACKING;
    }

    public static function allows(User $user, string $tool): bool
    {
        return $tool === self::TRACKING && ! $user->sectionSwitchedOff('tools') && $user->hasPermission('analytics.view');
    }

    /** @return list<array<string, mixed>> */
    public static function specs(): array
    {
        return [[
            'name' => self::TRACKING,
            'description' => 'Smart links and tracking. view=links (default): the workspace\'s smart links with follows, state and the 30-day curve. view=link_history: one link\'s recorded follows (needs link_id from view=links). view=summary: a project\'s recorded link activity (needs project_id from list_projects). view=health: a project\'s tracking health (needs project_id). Read only; creating, editing, disabling or enabling a link is done on the page. A WhatsApp number is not returned.',
            'inputSchema' => [
                'type' => 'object',
                'properties' => [
                    'view' => ['type' => 'string', 'enum' => self::VIEWS],
                    'link_id' => ['type' => 'string', 'description' => 'view=link_history: from view=links.'],
                    'project_id' => ['type' => 'string', 'description' => 'view=summary or health: from list_projects.'],
                ],
                'required' => [],
                'additionalProperties' => false,
            ],
        ]];
    }

    /**
     * @param  array<string, mixed>  $args
     * @return array<string, mixed>
     */
    public function run(User $user, string $name, array $args): array
    {
        $view = (string) ($args['view'] ?? 'links');
        if (! in_array($view, self::VIEWS, true)) {
            return ['error' => 'view is one of: '.implode(', ', self::VIEWS).'.'];
        }
        if ($view === 'links') {
            return $this->read($user, $view, 'api/v1/short-links');
        }
        if ($view === 'link_history') {
            $link = (string) ($args['link_id'] ?? '');
            if (preg_match(self::UUID, $link) !== 1) {
                return ['error' => 'view=link_history needs link_id from view=links.'];
            }

            return $this->read($user, $view, 'api/v1/short-links/'.$link.'/history');
        }
        $project = (string) ($args['project_id'] ?? '');
        if (preg_match(self::UUID, $project) !== 1) {
            return ['error' => 'view='.$view.' needs project_id from list_projects.'];
        }

        return $this->read($user, $view, 'api/v1/projects/'.$project.($view === 'summary' ? '/tracking/summary' : '/tracking-health'));
    }

    /** @return array<string, mixed> */
    private function read(User $user, string $view, string $uri): array
    {
        $res = $this->api->call($user, 'GET', $uri, []);
        if ($res['status'] !== 200) {
            return ConfirmedRoutes::refusal($res);
        }
        $body = is_array($res['body']) ? $res['body'] : [];
        $meta = $body['meta'] ?? null;

        return ['view' => $view, 'data' => self::withoutNumber($body['data'] ?? null)] + (is_array($meta) && $meta !== [] ? ['meta' => $meta] : []);
    }

    /** A WhatsApp link's `shows` is the number the person typed: dropped there, kept for every other kind. */
    public static function withoutNumber(mixed $data): mixed
    {
        if (! is_array($data)) {
            return $data;
        }
        $out = [];
        foreach ($data as $key => $value) {
            $out[$key] = self::withoutNumber($value);
        }
        if (($out['destination_is_whatsapp'] ?? false) === true) {
            unset($out['shows']);
        }

        return $out;
    }
}
