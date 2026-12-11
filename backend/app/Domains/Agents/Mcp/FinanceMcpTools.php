<?php

declare(strict_types=1);

namespace App\Domains\Agents\Mcp;

use App\Models\User;

/**
 * MCP-FINANCE-001 — the agency's own money, from the conversation.
 *
 * Read only. `get_finance` reads the finance centre's answers (`/billing/overview`, `/billing/payments`, `/billing/receivables`) and the
 * ledgers' (`/billing/quotes`, `/billing/invoices`). One GET of the page's own route each, so `billing.view`, the agency portal gate and
 * the member's reach of clients answer exactly as on the page, and no figure is made here. Bank, tax and contact fields are never
 * returned. Creating, issuing, sending or correcting an invoice, taking a payment and approving a quote stay on the page.
 */
final class FinanceMcpTools
{
    public const GET = 'get_finance';

    private const VIEWS = ['overview', 'payments', 'receivables', 'quotes', 'invoices'];

    private const STATUSES = ['draft', 'reviewed', 'issued', 'sent', 'paid', 'partially_paid', 'void', 'refunded'];

    /** Fields that name how to reach or pay a person or company. */
    private const PERSONAL = ['phone', 'mobile', 'whatsapp', 'whatsapp_number', 'email', 'iban', 'bank_account', 'bank_name', 'national_id', 'tax_number', 'vat_number', 'commercial_register', 'address', 'token', 'access_token', 'secret'];

    public function __construct(private readonly InternalApi $api) {}

    public static function handles(string $name): bool
    {
        return $name === self::GET;
    }

    public static function allows(User $user, string $tool): bool
    {
        return $tool === self::GET && $user->hasPermission('billing.view');
    }

    /** @return list<array<string, mixed>> */
    public static function specs(): array
    {
        return [[
            'name' => self::GET,
            'description' => 'The agency\'s own money. view=overview (default): the finance centre in one answer. view=payments: the payments ledger. view=receivables: who owes and how late. view=quotes: the quotes. view=invoices: the invoices, narrowed with status (draft, reviewed, issued, sent, paid, partially_paid, void, refunded). Read only; creating, issuing, sending or correcting an invoice and taking a payment are done on the page. Bank, tax and contact fields are not returned.',
            'inputSchema' => ['type' => 'object', 'properties' => [
                'view' => ['type' => 'string', 'enum' => self::VIEWS],
                'status' => ['type' => 'string', 'enum' => self::STATUSES, 'description' => 'view=invoices only.'],
            ], 'required' => [], 'additionalProperties' => false],
        ]];
    }

    /**
     * @param  array<string, mixed>  $args
     * @return array<string, mixed>
     */
    public function run(User $user, string $name, array $args): array
    {
        $view = (string) ($args['view'] ?? 'overview');
        if (! in_array($view, self::VIEWS, true)) {
            return ['error' => 'view is one of: '.implode(', ', self::VIEWS).'.'];
        }
        $query = [];
        if ($view === 'invoices' && ($args['status'] ?? '') !== '') {
            $status = (string) $args['status'];
            if (! in_array($status, self::STATUSES, true)) {
                return ['error' => 'status is one of: '.implode(', ', self::STATUSES).'.'];
            }
            $query['status'] = $status;
        }
        $res = $this->api->call($user, 'GET', 'api/v1/billing/'.$view, $query);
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
