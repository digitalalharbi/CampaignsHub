<?php

declare(strict_types=1);

namespace App\Domains\Agents\Mcp;

use App\Models\User;

/**
 * MCP-OPERATIONS-001 — the lead pipeline and the weekly delivery, from the conversation.
 *
 * Read only. `get_leads` reads the CRM pages' own answers (`/leads`, `/leads/workspace`, `/leads/executive`, `/leads/{id}`,
 * `/opportunities`, `/opportunities/{id}`); `get_delivery` reads the delivery page's (`/delivery/overview`, `/delivery/packs`,
 * `/delivery/packs/{id}`). Each view is one GET of the page's own route, so the permission, the portal gate and the member's own reach
 * of clients and projects answer exactly as on the page, and no figure is made here. How to reach or pay a person (phone, email,
 * WhatsApp and the like) is never returned: it belongs to the page that holds the consent, not to a chat transcript. Moving a lead,
 * assigning it, approving or sending a pack stay on the page.
 */
final class OperationsMcpTools
{
    public const LEADS = 'get_leads';

    public const DELIVERY = 'get_delivery';

    private const LEAD_VIEWS = ['list', 'workspace', 'executive', 'lead', 'opportunities', 'opportunity'];

    private const DELIVERY_VIEWS = ['overview', 'packs', 'pack'];

    private const ID = '/^[0-9A-Za-z_-]{1,64}$/';

    /** Fields that name how to reach or pay a person. */
    private const PERSONAL = ['phone', 'mobile', 'whatsapp', 'whatsapp_number', 'email', 'iban', 'bank_account', 'national_id', 'address', 'token', 'access_token'];

    public function __construct(private readonly InternalApi $api) {}

    public static function handles(string $name): bool
    {
        return in_array($name, [self::LEADS, self::DELIVERY], true);
    }

    public static function allows(User $user, string $tool): bool
    {
        return match ($tool) {
            self::LEADS => $user->hasPermission('leads.view'),
            self::DELIVERY => $user->hasPermission('reports.view'),
            default => false,
        };
    }

    /** @return list<array<string, mixed>> */
    public static function specs(): array
    {
        $obj = static fn (array $props): array => ['type' => 'object', 'properties' => $props, 'required' => [], 'additionalProperties' => false];

        return [
            [
                'name' => self::LEADS,
                'description' => 'The lead pipeline. view=list (default): leads with their counts (received and unique), narrowed with project_id or status. view=workspace: the follow-up manager screen (who waits, who is late). view=executive: the money, the people and the work in one answer. view=lead: one lead (needs lead_id from view=list). view=opportunities: the opportunities, with stage. view=opportunity: one (needs opportunity_id). Read only; moving, assigning or converting a lead is done on the page. Phone, email and WhatsApp are not returned.',
                'inputSchema' => $obj([
                    'view' => ['type' => 'string', 'enum' => self::LEAD_VIEWS],
                    'project_id' => ['type' => 'string', 'description' => 'view=list: From list_projects.'],
                    'status' => ['type' => 'string', 'description' => 'view=list: a lead status as the page names it.'],
                    'lead_id' => ['type' => 'string', 'description' => 'view=lead: from view=list.'],
                    'opportunity_id' => ['type' => 'string', 'description' => 'view=opportunity: from view=opportunities.'],
                ]),
            ],
            [
                'name' => self::DELIVERY,
                'description' => 'The agency\'s weekly delivery. view=overview (default): per client, what is scheduled, ready, late. view=packs: the delivery packs (period, status, client), narrowed with client or status. view=pack: one pack with its recommendations, notes and evidence (needs pack_id from view=packs). Read only; preparing, approving or sending a pack is done on the page.',
                'inputSchema' => $obj([
                    'view' => ['type' => 'string', 'enum' => self::DELIVERY_VIEWS],
                    'client' => ['type' => 'string', 'description' => 'view=packs: a client id from list_clients.'],
                    'status' => ['type' => 'string', 'description' => 'view=packs: a pack status as the page names it.'],
                    'pack_id' => ['type' => 'string', 'description' => 'view=pack: from view=packs.'],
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
        return $name === self::DELIVERY ? $this->delivery($user, $args) : $this->leads($user, $args);
    }

    /**
     * @param  array<string, mixed>  $args
     * @return array<string, mixed>
     */
    private function leads(User $user, array $args): array
    {
        $view = (string) ($args['view'] ?? 'list');
        if (! in_array($view, self::LEAD_VIEWS, true)) {
            return ['error' => 'view is one of: '.implode(', ', self::LEAD_VIEWS).'.'];
        }
        $query = [];
        $path = match ($view) {
            'workspace' => 'leads/workspace',
            'executive' => 'leads/executive',
            'opportunities' => 'opportunities',
            default => 'leads',
        };
        if ($view === 'list') {
            foreach (['project_id', 'status'] as $key) {
                $value = trim((string) ($args[$key] ?? ''));
                if ($value !== '' && preg_match(self::ID, $value) !== 1) {
                    return ['error' => $key.' is not an id or a status word.'];
                }
                if ($value !== '') {
                    $query[$key] = $value;
                }
            }
        }
        if ($view === 'lead' || $view === 'opportunity') {
            $key = $view === 'lead' ? 'lead_id' : 'opportunity_id';
            $id = (string) ($args[$key] ?? '');
            if (preg_match(self::ID, $id) !== 1) {
                return ['error' => 'view='.$view.' needs '.$key.'.'];
            }
            $path = ($view === 'lead' ? 'leads/' : 'opportunities/').$id;
        }

        return $this->read($user, $view, 'api/v1/'.$path, $query);
    }

    /**
     * @param  array<string, mixed>  $args
     * @return array<string, mixed>
     */
    private function delivery(User $user, array $args): array
    {
        $view = (string) ($args['view'] ?? 'overview');
        if (! in_array($view, self::DELIVERY_VIEWS, true)) {
            return ['error' => 'view is one of: '.implode(', ', self::DELIVERY_VIEWS).'.'];
        }
        $query = [];
        $path = $view === 'overview' ? 'delivery/overview' : 'delivery/packs';
        if ($view === 'packs') {
            foreach (['client', 'status'] as $key) {
                $value = trim((string) ($args[$key] ?? ''));
                if ($value !== '' && preg_match(self::ID, $value) !== 1) {
                    return ['error' => $key.' is not an id or a status word.'];
                }
                if ($value !== '') {
                    $query[$key] = $value;
                }
            }
        }
        if ($view === 'pack') {
            $id = (string) ($args['pack_id'] ?? '');
            if (preg_match(self::ID, $id) !== 1) {
                return ['error' => 'view=pack needs pack_id.'];
            }
            $path = 'delivery/packs/'.$id;
        }

        return $this->read($user, $view, 'api/v1/'.$path, $query);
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

        return ['view' => $view, 'data' => self::withoutPersonal($body['data'] ?? null)] + (is_array($meta) && $meta !== [] ? ['meta' => self::withoutPersonal($meta)] : []);
    }

    /** Drops the fields that say how to reach or pay a person, at any depth of what the page returned. */
    private static function withoutPersonal(mixed $data): mixed
    {
        if (! is_array($data)) {
            return $data;
        }
        $out = [];
        foreach ($data as $key => $value) {
            if (is_string($key) && in_array($key, self::PERSONAL, true)) {
                continue;
            }
            $out[$key] = self::withoutPersonal($value);
        }

        return $out;
    }
}
