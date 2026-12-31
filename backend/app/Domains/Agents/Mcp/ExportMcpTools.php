<?php

declare(strict_types=1);

namespace App\Domains\Agents\Mcp;

use App\Domains\Agents\Http\Middleware\ConfineMcpTokens;
use App\Domains\Agents\Support\FileTicket;
use App\Domains\Funding\Services\FundingFinanceStatement;
use App\Domains\Reports\Models\ReportExport;
use App\Domains\Tenancy\Context\TenantContext;
use App\Models\User;
use Illuminate\Support\Carbon;
use Illuminate\Support\Str;

/**
 * MCP-EXPORT-001 — CampaignsHub's own files, from the conversation (Owner 2027-01-01: «التصدير كامل سوا pdf او اكسل او اي صيغة»).
 *
 * `get_export_file` runs the export route the page's own button runs, in-process as the person: the permission, the clients and projects
 * they reach, withheld money, the logo, the approved notes and the audit row are that route's, and the file is byte for byte its
 * answer. Nothing is drawn or calculated here. The answer is a half-hour link ({@see FileTicket}), never the bytes.
 *
 * The budgets file is an approved financial reference, so its figures are checked first against the board the same person reads: each
 * budget adds up, its platforms add up to its spend, and a month carries in exactly what the month before it left. A difference is
 * named beside the link; it is never hidden and never corrected here.
 */
final class ExportMcpTools
{
    public const EXPORT = 'get_export_file';

    /** file => [route, formats, the arguments it takes] */
    private const FILES = [
        'budgets' => ['funding/export', ['pdf', 'xlsx', 'csv'], ['month', 'audience', 'client_id', 'project_id', 'lang', 'history', 'sheet']],
        'report' => ['projects/{project_id}/reports/{report_id}', ['pdf', 'xlsx', 'csv'], ['project_id', 'report_id', 'renew']],
        'invoice' => ['billing/invoices/{invoice_id}/pdf', ['pdf'], ['invoice_id', 'lang']],
        'store_orders' => ['projects/{project_id}/commerce/orders/export', ['xlsx', 'csv'], ['project_id', 'from', 'to']],
        'order_sources' => ['projects/{project_id}/commerce/orders/sources/export', ['xlsx', 'csv'], ['project_id', 'from', 'to']],
        'site_traffic' => ['projects/{project_id}/measurement/analytics/table/export', ['xlsx', 'csv'], ['project_id', 'from', 'to', 'breakdown']],
    ];

    private const TYPES = ['pdf' => 'application/pdf', 'xlsx' => 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'csv' => 'text/csv; charset=UTF-8'];

    private const AGAIN = 'Call get_export_file again in about a minute with the same values, without renew.';

    private const HALALA = 0.02;

    public function __construct(private readonly InternalApi $api, private readonly TenantContext $tenants) {}

    public static function handles(string $name): bool
    {
        return $name === self::EXPORT;
    }

    /** Listed to a person who may export one of them on its page; each route still answers for itself. */
    public static function allows(User $user, string $tool): bool
    {
        foreach (['funding.view', 'funding.manage', 'budget.view', 'reports.view', 'billing.view', 'analytics.view'] as $permission) {
            if ($user->hasPermission($permission)) {
                return $tool === self::EXPORT;
            }
        }

        return false;
    }

    /** @return list<array<string, mixed>> */
    public static function specs(): array
    {
        $id = static fn (string $d): array => ['type' => 'string', 'description' => $d];

        return [[
            'name' => self::EXPORT,
            'description' => 'CampaignsHub\'s own export files, exactly as the page\'s export button makes them (logo, notes, this person\'s permissions), as a download link that works for 30 minutes. Give the person the link as it is and never rebuild the file yourself. '
                .'file=budgets: the budgets page. audience=projects (default) is the budgets statement; audience=finance is «البيان المالي» for the accountant. month is YYYY-MM or all (the whole period; default this month); narrow with client_id or project_id; history=true adds every entry to the PDF; sheet picks the CSV table. Its answer carries `check`: when check.ok is false tell the person which budget differs and by how much before they use the file. '
                .'file=report: a saved report (report_id from list_reports); a new file takes about a minute, so call again when it says preparing; renew=true makes it again. file=invoice: an agency invoice PDF. file=store_orders, order_sources, site_traffic: a project\'s tables over from/to.',
            'inputSchema' => ['type' => 'object', 'properties' => [
                'file' => ['type' => 'string', 'enum' => array_keys(self::FILES)],
                'format' => ['type' => 'string', 'enum' => ['pdf', 'xlsx', 'csv'], 'description' => 'xlsx is Excel. Default pdf, or xlsx where there is no PDF.'],
                'month' => $id('budgets: YYYY-MM, or all.'),
                'audience' => ['type' => 'string', 'enum' => ['projects', 'finance'], 'description' => 'budgets only.'],
                'client_id' => $id('budgets: one client.'),
                'project_id' => $id('One project; required except for budgets and invoice.'),
                'lang' => ['type' => 'string', 'enum' => ['ar', 'en'], 'description' => 'budgets and invoice. Default ar.'],
                'history' => ['type' => 'boolean', 'description' => 'budgets PDF: with every entry.'],
                'sheet' => ['type' => 'string', 'enum' => ['summary', 'movements', 'invoice', 'plan'], 'description' => 'budgets CSV without a month.'],
                'report_id' => $id('report: from list_reports.'),
                'renew' => ['type' => 'boolean', 'description' => 'report: make the file again.'],
                'invoice_id' => $id('invoice: from get_finance.'),
                'from' => $id('YYYY-MM-DD.'), 'to' => $id('YYYY-MM-DD.'),
                'breakdown' => $id('site_traffic: the table, as the website page names it. Default source_medium.'),
            ], 'required' => ['file'], 'additionalProperties' => false],
        ]];
    }

    /**
     * @param  array<string, mixed>  $args
     * @return array<string, mixed>
     */
    public function run(User $user, string $name, array $args): array
    {
        $file = (string) ($args['file'] ?? '');
        if (! isset(self::FILES[$file])) {
            return ['error' => 'file is one of: '.implode(', ', array_keys(self::FILES)).'.'];
        }
        [$route, $formats, $takes] = self::FILES[$file];
        $format = (string) ($args['format'] ?? $formats[0]);
        if (! in_array($format, $formats, true)) {
            return ['error' => "{$file} is made as: ".implode(', ', $formats).'.'];
        }
        // An argument this file does not use is refused, so nobody receives a wider file than the one they asked for.
        $unused = array_diff(array_keys(array_filter($args, static fn ($v): bool => $v !== null && $v !== '')), ['file', 'format', ...$takes]);
        if ($unused !== []) {
            return ['error' => "{$file} does not take: ".implode(', ', $unused).'.'];
        }
        $query = array_filter(array_intersect_key($args, array_flip($takes)), static fn ($v): bool => $v !== null && $v !== '');
        foreach (['project_id', 'report_id', 'invoice_id'] as $id) {
            if (! str_contains($route, '{'.$id.'}')) {
                continue;
            }
            if (! Str::isUuid((string) ($query[$id] ?? ''))) {
                return ['error' => "{$id} is required and is an id."];
            }
            $route = str_replace('{'.$id.'}', (string) $query[$id], $route);
            unset($query[$id]);
        }

        if ($file === 'report') {
            return $this->report($user, $route, $format, (bool) ($query['renew'] ?? false));
        }

        $check = null;
        if ($file === 'budgets') {
            // A month that is not named is this month, said out loud: the route's own default differs between its files.
            if (($query['sheet'] ?? null) === null) {
                $query['month'] = (string) ($query['month'] ?? now('Asia/Riyadh')->format('Y-m'));
            }
            if (isset($query['history'])) {
                $query['history'] = $query['history'] ? '1' : '0';
            }
            $check = $this->check($user, $query);
        }
        if ($file === 'site_traffic') {
            $query['breakdown'] ??= 'source_medium';
        }

        $res = $this->api->file($user, 'api/v1/'.$route, $query + ['format' => $format]);
        if (! isset($res['bytes'])) {
            return ConfirmedRoutes::refusal($res);
        }
        // An export that is not what it says it is is never handed out as a reference.
        $starts = ['pdf' => '%PDF-', 'xlsx' => "PK\x03\x04", 'csv' => ''][$format];
        if ($res['bytes'] === '' || ! str_starts_with($res['bytes'], $starts) || strlen($res['bytes']) > FileTicket::MAX_BYTES) {
            return ['error' => 'The product did not return a whole file. Narrow the period and try again.'];
        }
        $named = $file === 'budgets' && ($query['audience'] ?? 'projects') === 'projects' ? $this->budgetsName($query).'.'.$format : ($res['name'] ?? $file.'.'.$format);
        $link = FileTicket::issue($user, $res['bytes'], $named, self::TYPES[$format], (string) $this->tenants->tenantId());

        return ['file' => $file, 'format' => $format, 'name' => $named, 'download_url' => $link['url'], 'expires_at' => $link['expires_at'],
            'bytes' => strlen($res['bytes']), 'sha256' => hash('sha256', $res['bytes'])]
            + (isset($query['month']) ? ['month' => $query['month']] : []) + ($check === null ? [] : ['check' => $check]);
    }

    /**
     * A saved report's file: the queue makes it once, and the report keeps it with its own dated link. Asking twice never makes two.
     *
     * @return array<string, mixed>
     */
    private function report(User $user, string $route, string $format, bool $renew): array
    {
        $res = $this->api->call($user, 'GET', 'api/v1/'.$route);
        if ($res['status'] !== 200) {
            return ConfirmedRoutes::refusal($res);
        }
        $report = (array) ($res['body']['data'] ?? []);
        $mine = array_values(array_filter((array) ($report['exports'] ?? []), static fn ($e): bool => is_array($e) && ($e['format'] ?? '') === $format));
        $ready = array_values(array_filter($mine, static fn (array $e): bool => $e['status'] === 'completed' && $e['stale_reason'] === null && ! empty($e['token'])));
        $answer = ['file' => 'report', 'format' => $format, 'report' => $report['name'] ?? null];
        // The last attempt, read once the route above has let this person see the report. One the queue lost is not waited for for ever.
        $last = ReportExport::query()->where('report_id', $report['id'] ?? null)->where('format', $format)->where('created_at', '>=', now()->subMinutes(10))->latest()->first();
        if ($last?->status === 'processing') {
            return $answer + ['state' => 'preparing', 'next' => self::AGAIN];
        }
        if ($last?->status === 'failed' && ! $renew) {
            return ['error' => 'The product could not make this file. Call again with renew=true to try once more.', 'reason' => array_values(array_filter($mine, static fn (array $e): bool => $e['id'] === (string) $last->getKey()))[0]['failure_reason'] ?? null];
        }
        if ($ready !== [] && ! $renew) {
            // The link is opened here first, exactly as the person's browser will, so a dead one is never handed over.
            $path = 'api/v1/reports/download/'.$ready[0]['token'];
            $probe = $this->api->file($user, $path, []);
            if (isset($probe['bytes']) && $probe['bytes'] !== '') {
                $name = $probe['name'] ?? 'report.'.$format;
                $link = FileTicket::issue($user, $probe['bytes'], $name, self::TYPES[$format], (string) $this->tenants->tenantId());

                return $answer + ['name' => $name, 'download_url' => $link['url'], 'expires_at' => $link['expires_at'], 'bytes' => strlen($probe['bytes']), 'sha256' => hash('sha256', $probe['bytes'])];
            }
        }
        if (ConfineMcpTokens::isReadOnly($user)) {
            return ['error' => 'This report has no ready file, and a read-only connection cannot ask for a new one.'];
        }
        $made = $this->api->call($user, 'POST', 'api/v1/'.$route.'/export', ['format' => $format]);
        if ($made['status'] !== 202) {
            return ConfirmedRoutes::refusal($made);
        }

        return $answer + ['state' => 'preparing', 'next' => self::AGAIN];
    }

    /**
     * The same person's budgets board for the same scope and month, read against itself and against the month before.
     *
     * @param  array<string, mixed>  $query
     * @return array<string, mixed>
     */
    private function check(User $user, array $query): array
    {
        $month = (string) ($query['month'] ?? 'all');
        $rows = $this->board($user, $month, $query);
        if ($rows === null) {
            return ['ok' => false, 'why' => 'The budgets board could not be read, so the figures were not checked.'];
        }
        $differences = [];
        $sum = ['carried_in' => 0.0, 'added' => 0.0, 'spent' => 0.0, 'remaining' => 0.0];
        // «all» is checked month to month too, over the running month: that is where a budget that lost or doubled days shows.
        $of = $month === 'all' ? now('Asia/Riyadh')->format('Y-m') : $month;
        $current = $month === 'all' ? $this->board($user, $of, $query) : $rows;
        $previous = preg_match('/^\d{4}-\d{2}$/', $of) === 1 ? Carbon::parse($of.'-01')->subMonthNoOverflow()->format('Y-m') : null;
        $before = $previous === null ? [] : ($this->board($user, $previous, $query) ?? []);
        foreach ($rows as $id => $row) {
            $m = $row['month'];
            $platforms = array_sum(array_map(static fn (array $p): float => (float) $p['spent'], (array) ($m['by_platform'] ?? [])));
            if (abs($platforms - (float) $m['spent']) >= self::HALALA) {
                $differences[] = ['project_id' => $id, 'project' => $row['project_name'], 'what' => 'platforms_do_not_add_up_to_spend', 'difference_sar' => round($platforms - (float) $m['spent'], 2)];
            }
            $sum['added'] += (float) ($m['added'] ?? 0);
            $sum['spent'] += (float) $m['spent'];
            if (($m['remaining_end'] ?? null) === null || ($m['carried'] ?? null) === null) {
                continue; // a credit or performance budget has nothing to carry
            }
            $sum['carried_in'] += (float) $m['carried'];
            $sum['remaining'] += (float) $m['remaining_end'];
            $gap = (float) $m['carried'] + (float) $m['added'] - (float) $m['spent'] - (float) $m['remaining_end'];
            if (abs($gap) >= self::HALALA) {
                $differences[] = ['project_id' => $id, 'project' => $row['project_name'], 'what' => 'budget_does_not_add_up', 'difference_sar' => round($gap, 2)];
            }
        }
        $restarted = [];
        foreach ($current ?? [] as $id => $row) {
            $left = $before[$id]['month']['remaining_end'] ?? null;
            $carried = $row['month']['carried'] ?? null;
            if ($left === null || $carried === null || abs((float) $carried - (float) $left) < self::HALALA) {
                continue;
            }
            if (($row['period_start_stated'] ?? false) && (string) $row['period_start'] > $previous.'-01') {
                $restarted[] = ['project' => $row['project_name'], 'from' => $row['period_start']]; // finance stated a later start: the month before is another period

                continue;
            }
            $differences[] = ['project_id' => $id, 'project' => $row['project_name'], 'what' => 'carried_in_differs_from_what_the_month_before_left', 'months' => [$previous, $of],
                'left' => round((float) $left, 2), 'carried_in' => round((float) $carried, 2), 'difference_sar' => round((float) $carried - (float) $left, 2)];
        }

        return ['ok' => $differences === [], 'budgets' => count($rows), 'currency' => 'SAR', 'totals' => array_map(static fn (float $v): float => round($v, 2), $sum), 'differences' => $differences]
            + ($restarted === [] ? [] : ['period_restarted_by_finance' => $restarted]);
    }

    /**
     * @param  array<string, mixed>  $query
     * @return array<string, array<string, mixed>>|null project id => the board's row
     */
    private function board(User $user, string $month, array $query): ?array
    {
        $res = $this->api->call($user, 'GET', 'api/v1/funding', ['month' => $month]);
        if ($res['status'] !== 200) {
            return null;
        }
        $out = [];
        foreach ((array) ($res['body']['data'] ?? []) as $row) {
            if ((isset($query['project_id']) && $row['project_id'] !== $query['project_id']) || (isset($query['client_id']) && $row['client_workspace_id'] !== $query['client_id']) || ! is_array($row['month'] ?? null)) {
                continue;
            }
            $out[(string) $row['project_id']] = $row;
        }

        return $out;
    }

    /** «ميزانيات المشاريع - ديسمبر 2026», as the page names it (EXPORT-FILE-NAME-001). */
    private function budgetsName(array $query): string
    {
        $ar = ($query['lang'] ?? 'ar') !== 'en';
        $month = (string) ($query['month'] ?? 'all');

        return ($ar ? 'ميزانيات المشاريع - ' : 'Project budgets - ')
            .($month === 'all' ? ($ar ? 'الإجمالي التراكمي' : 'Cumulative total') : FundingFinanceStatement::monthName($month.'-01', $ar));
    }
}
