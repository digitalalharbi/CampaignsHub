<?php

declare(strict_types=1);

namespace App\Domains\Agents\Mcp;

use App\Domains\Projects\Access\ProjectAbilities;
use App\Domains\Reports\Models\Report;
use App\Domains\Reports\Sections\ReportAutoComposer;
use App\Domains\Reports\Services\LiveReportService;
use App\Domains\Reports\Services\ShareService;
use App\Domains\Reports\Support\ChosenFigures;
use App\Domains\Reports\Support\ResultEvents;
use App\Domains\Tenancy\Context\TenantContext;
use App\Models\User;

/**
 * MCP-REPORTS-001 — a project's reports and their client links managed from the conversation. Owner 2026-12-05, batch 4 of
 * «تحكم كامل من المحادثة».
 *
 * Nothing is written here. Reads are the report pages' own GET routes; every change is one of the routes in the fixed list below,
 * previewed and sent once through `ConfirmedRoutes` (the same engine as the workspace tools), so the link builder's validation, the
 * report's own permissions, the audit rows and the plan limits answer as on the page. A link is made through the live builder the
 * page uses, so it follows its accounts. A link's password is not set from the conversation, and its raw token never comes back:
 * the link's address does, which is what the person copies to the client. Nothing is deleted: a link is paused (and resumed), never
 * revoked; a report is never deleted.
 */
final class ReportMcpTools
{
    public const REPORTS = 'list_reports';

    public const LINKS = 'list_report_links';

    public const LINK = 'get_report_link';

    public const OPTIONS = 'get_report_options';

    public const CHANGE = 'change_report';

    /** MCP-REPORT-READ-001 — a published report read from its link, as the client sees it. */
    public const READ = 'read_report_link';

    private const P = 'projects/{project_id}/reports';

    private const LINK_FIELDS = ['expires_at', 'clear_expiry', 'allow_download', 'hide_spend', 'hide_revenue', 'hide_campaign_names', 'watermark', 'form', 'campaign_ids', 'providers', 'earliest', 'latest', 'creative_ids', 'creative_group_ids', 'excluded_creative_ids', 'follow_accounts', 'add_account_ids'];

    /**
     * action => [method, route, permission, fields it may carry, values the tool adds itself].
     *
     * @var array<string, array{0: string, 1: string, 2: string, 3: list<string>, 4?: array<string, mixed>}>
     */
    private const ACTIONS = [
        'create_live_link' => ['POST', self::P.'/live', 'reports.share', [
            'name', 'description', 'prepared_for_name', 'prepared_by_name', 'account_ids', 'accounts', 'campaign_ids', 'providers', 'metrics',
            'objectives', 'from', 'to', 'period_kind', 'period_mode', 'expires_at', 'hide_spend', 'hide_revenue', 'allow_download', 'form',
            'detail_level', 'sections', 'columns', 'views', 'creatives', 'creative_display', 'result_events', 'lead_events', 'campaign_breakdown',
            'generic_names', 'results_label', 'results_off', 'kpi_labels',
        ]],
        'update_report' => ['PATCH', self::P.'/{report_id}', 'reports.create', ['name', 'description', 'prepared_for_name', 'prepared_by_name']],
        'duplicate_report' => ['POST', self::P.'/{report_id}/duplicate', 'reports.create', []],
        'update_link' => ['PATCH', self::P.'/{report_id}/shares/{link_id}', 'reports.share', self::LINK_FIELDS],
        'link_sections' => ['PUT', self::P.'/{report_id}/shares/{link_id}/sections', 'reports.share', ['sections']],
        'link_results' => ['PUT', self::P.'/{report_id}/shares/{link_id}/result-events', 'reports.share', ['result_events', 'lead_events', 'metrics', 'kpi_labels', 'campaign_breakdown', 'results_label', 'results_off']],
        'pause_link' => ['POST', self::P.'/{report_id}/shares/{link_id}/pause', 'reports.share', []],
        'resume_link' => ['POST', self::P.'/{report_id}/shares/{link_id}/resume', 'reports.share', []],
        'renew_link' => ['POST', self::P.'/{report_id}/shares/{link_id}/renew', 'reports.share', ['expires_at']],
        // MCP-REPORT-READ-001 — the report page's own «تركيب تلقائي» and its sections switch, for a report or one of its links
        // (`share_id` is the link's id from list_report_links). Only ever a narrowing; the composer keeps a section with no data
        // switched on, so nothing is stored that would keep it off after data arrives.
        'auto_compose' => ['POST', self::P.'/{report_id}/auto-compose', 'reports.create', ['share_id']],
        'auto_compose_revert' => ['DELETE', self::P.'/{report_id}/auto-compose', 'reports.create', ['share_id']],
        'report_sections' => ['PUT', self::P.'/{report_id}/sections', 'reports.create', ['sections']],
    ];

    private const KEEP = [
        'id', 'name', 'description', 'type', 'form', 'mode', 'status', 'is_draft', 'period', 'from', 'to', 'currency', 'generated_at', 'created_at',
        'active', 'allow_download', 'hide_spend', 'hide_revenue', 'hide_campaign_names', 'watermark', 'password_protected', 'view_count',
        'last_viewed_at', 'expires_at', 'revoked_at', 'paused_at', 'sections', 'url', 'report_id', 'share_id', 'source', 'suggested_name',
    ];

    public function __construct(
        private readonly InternalApi $api,
        private readonly ConfirmedRoutes $routes,
        private readonly ShareService $shares,
        private readonly LiveReportService $live,
        private readonly ReportAutoComposer $composer,
        private readonly ProjectAbilities $abilities,
        private readonly TenantContext $tenants,
    ) {}

    public static function handles(string $name): bool
    {
        return in_array($name, [self::REPORTS, self::LINKS, self::LINK, self::OPTIONS, self::CHANGE, self::READ], true);
    }

    /** Listed for a person who may do it on the page; a change is listed when at least one of its actions is theirs. */
    public static function allows(User $user, string $tool): bool
    {
        return match ($tool) {
            self::REPORTS, self::READ => $user->hasPermission('reports.view'),
            self::LINKS, self::LINK, self::OPTIONS => $user->hasPermission('reports.share'),
            self::CHANGE => collect(self::ACTIONS)->contains(fn (array $a): bool => $user->hasPermission($a[2])),
            default => false,
        };
    }

    /** @return list<array<string, mixed>> */
    public static function specs(): array
    {
        $project = ['type' => 'string', 'description' => 'From list_projects.'];
        $report = ['type' => 'string', 'description' => 'From list_reports.'];
        $link = ['type' => 'string', 'description' => 'From list_report_links.'];
        $ids = ['type' => 'array', 'items' => ['type' => 'string']];
        $events = ['type' => 'object', 'description' => 'platform → path → metric. Paths: '.implode(', ', ResultEvents::PATHS).'. Metrics: '.implode(', ', ResultEvents::METRICS).'. E.g. {"snapchat": {"all": "purchases"}}.'];
        $obj = static fn (array $props, array $required) => ['type' => 'object', 'properties' => $props, 'required' => $required, 'additionalProperties' => false];

        return [
            ['name' => self::REPORTS, 'description' => 'A project\'s reports: id, name, type, form, state, period and currency.', 'inputSchema' => $obj(['project_id' => $project], ['project_id'])],
            ['name' => self::LINKS, 'description' => 'A report\'s client links: id, whether it answers now, paused or expiring, what it hides, views and last view.', 'inputSchema' => $obj(['project_id' => $project, 'report_id' => $report], ['project_id', 'report_id'])],
            ['name' => self::LINK, 'description' => 'The address of one client link, to send to the client.', 'inputSchema' => $obj(['project_id' => $project, 'report_id' => $report, 'link_id' => $link], ['project_id', 'report_id', 'link_id'])],
            ['name' => self::OPTIONS, 'description' => 'What a new link can cover in this project: its ad accounts (account_ids), campaigns with their objective, platforms and the metric keys.', 'inputSchema' => $obj(['project_id' => $project], ['project_id'])],
            [
                'name' => self::READ,
                'description' => 'Read a published (shared) report from its address, exactly as the client sees it, without counting a view: the period, the totals, the platforms, the campaigns and ads, the sections the link shows, and which parts hold no data. `auto_compose` is what the report page\'s «تركيب تلقائي» would do (each section shown or hidden, and why); apply it with change_report action auto_compose (share_id = the link id). A link of another workspace, a revoked, paused or expired link, and a snapshot link answer an error or the link\'s details only.',
                'inputSchema' => $obj([
                    'project_id' => ['type' => 'string', 'description' => 'Optional; ignored — the link names its own project.'],
                    'url' => ['type' => 'string', 'description' => 'The link, e.g. https://campaignshub.io/r/<token>, or the token alone.'],
                    'from' => ['type' => 'string', 'description' => 'Optional first day (YYYY-MM-DD), inside the link\'s own window.'],
                    'to' => ['type' => 'string', 'description' => 'Optional last day (YYYY-MM-DD).'],
                ], ['url']),
            ],
            [
                'name' => self::CHANGE,
                'description' => 'Change a project\'s reports and client links through the report pages\' own logic: create_live_link (a live link over chosen ad accounts, through the link builder), update_report (name, description, prepared for/by), duplicate_report (a draft copy), update_link (what it hides, its expiry, its form, narrowed campaigns or platforms, or follow_accounts: true to make a live link over a frozen campaign list follow its ad accounts, so campaigns launched later appear in it), link_sections (sections on/off), link_results (what counts as Results and the KPI cards), pause_link, resume_link, renew_link (a new expiry), auto_compose / auto_compose_revert (the report page\'s automatic composition for a report or, with share_id, one link: hides only what the objective does not need, never an empty section\'s data), report_sections (a report\'s sections on/off). Nothing is deleted. Call it first WITHOUT confirm_token: that changes nothing and answers the record as it is, exactly what would be sent, and a confirm_token. Show that to the person; once they approve, call again with the same values and the token. A new link answers with its address.',
                'inputSchema' => $obj([
                    'project_id' => $project, 'report_id' => ['type' => 'string', 'description' => 'For every action but create_live_link: from list_reports.'],
                    'link_id' => ['type' => 'string', 'description' => 'For the link actions: from list_report_links.'],
                    'action' => ['type' => 'string', 'enum' => array_keys(self::ACTIONS)],
                    'name' => ['type' => 'string'], 'description' => ['type' => 'string'],
                    'prepared_for_name' => ['type' => 'string'], 'prepared_by_name' => ['type' => 'string'],
                    'account_ids' => $ids + ['description' => 'create_live_link: the ad accounts it covers, from get_report_options (required).'],
                    'accounts' => ['type' => 'object', 'description' => 'account id → {campaign_ids, ad_ids} to narrow one account; absent = all of it.'],
                    'campaign_ids' => $ids, 'providers' => $ids, 'metrics' => $ids + ['description' => 'The KPI cards, in order, from get_report_options.'],
                    'objectives' => $ids, 'from' => ['type' => 'string', 'description' => 'YYYY-MM-DD'], 'to' => ['type' => 'string', 'description' => 'YYYY-MM-DD'],
                    'period_kind' => ['type' => 'string', 'description' => 'custom, daily, weekly or monthly.'], 'period_mode' => ['type' => 'string', 'description' => 'fixed or rolling (moves with each open).'],
                    'expires_at' => ['type' => 'string', 'description' => 'A future date-time; renew_link needs it.'], 'clear_expiry' => ['type' => 'boolean'],
                    'hide_spend' => ['type' => 'boolean'], 'hide_revenue' => ['type' => 'boolean'], 'hide_campaign_names' => ['type' => 'boolean'],
                    'allow_download' => ['type' => 'boolean'], 'watermark' => ['type' => 'boolean'],
                    'form' => ['type' => 'string', 'enum' => ['executive_summary', 'detailed']], 'detail_level' => ['type' => 'string', 'description' => 'summary, standard or detailed.'],
                    'sections' => ['type' => 'object', 'description' => 'section key → true/false.'], 'columns' => ['type' => 'object'], 'views' => $ids,
                    'creatives' => ['type' => 'object'], 'creative_display' => ['type' => 'object'],
                    'result_events' => $events, 'lead_events' => $events, 'campaign_breakdown' => ['type' => 'boolean'],
                    'generic_names' => $ids, 'results_label' => ['type' => 'string'], 'results_off' => ['type' => 'boolean'],
                    'kpi_labels' => ['type' => 'object', 'description' => 'metric key → the words shown for it.'],
                    'earliest' => ['type' => 'string'], 'latest' => ['type' => 'string'],
                    'creative_ids' => $ids, 'creative_group_ids' => $ids, 'excluded_creative_ids' => $ids,
                    'share_id' => ['type' => 'string', 'description' => 'auto_compose / auto_compose_revert: the link\'s id from list_report_links; absent = the report itself.'],
                    'add_account_ids' => $ids + ['description' => 'update_link on a live link only: ad accounts of this project to ADD to the link (from get_report_options); nothing already on the link is removed.'],
                    'follow_accounts' => ['type' => 'boolean', 'description' => 'update_link on a live link only: follow the ad accounts that already feed it, so a campaign launched later is inside the link without recreating it. Never widens beyond those accounts.'],
                    'confirm_token' => ['type' => 'string', 'description' => 'From the preview, only after the person approved it.'],
                ], ['project_id', 'action']),
            ],
        ];
    }

    /**
     * @param  array<string, mixed>  $args
     * @return array<string, mixed>
     */
    public function run(User $user, string $name, array $args): array
    {
        if ($name === self::CHANGE) {
            $action = (string) ($args['action'] ?? '');
            $def = self::ACTIONS[$action] ?? null;
            if ($def === null) {
                return ['error' => 'Unknown action. One of: '.implode(', ', array_keys(self::ACTIONS)).'.'];
            }
            $show = match (true) {
                str_contains($def[1], '{link_id}') => [self::P.'/{report_id}/shares', 'link_id'],
                str_contains($def[1], '{report_id}') => [self::P.'/{report_id}'],
                default => null,
            };

            return $this->routes->run($user, 'report', $action, $def, $show, self::KEEP, $args);
        }

        if ($name === self::READ) {
            return $this->readLink($user, $args);
        }

        $needs = match ($name) {
            self::LINKS => ['project_id', 'report_id'],
            self::LINK => ['project_id', 'report_id', 'link_id'],
            default => ['project_id'],
        };
        foreach ($needs as $key) {
            if (preg_match('/^[0-9A-Za-z-]{1,64}$/', (string) ($args[$key] ?? '')) !== 1) {
                return ['error' => "{$name} needs {$key}."];
            }
        }
        $p = 'api/v1/projects/'.($args['project_id'] ?? '').'/reports';
        $res = match ($name) {
            self::REPORTS => $this->api->call($user, 'GET', $p),
            self::LINKS => $this->api->call($user, 'GET', $p.'/'.($args['report_id'] ?? '').'/shares'),
            self::LINK => $this->api->call($user, 'GET', $p.'/'.($args['report_id'] ?? '').'/shares/'.($args['link_id'] ?? '').'/link'),
            default => $this->api->call($user, 'GET', $p.'/live/options'),
        };
        if ($res['status'] !== 200) {
            return ConfirmedRoutes::refusal($res);
        }
        $data = $res['body']['data'] ?? [];
        $rows = static fn (mixed $list, array $keep): array => array_values(array_map(static fn ($r): array => array_intersect_key((array) $r, array_flip($keep)), is_array($list) ? $list : []));

        return match ($name) {
            self::REPORTS => ['reports' => $rows($data['reports'] ?? [], self::KEEP)],
            self::LINKS => ['links' => $rows($data, self::KEEP)],
            self::LINK => ['url' => $data['url'] ?? null] + (($data['url'] ?? null) === null ? ['note' => 'This link was made before its address was kept; open it once from the report page, or make a new one.'] : []),
            default => [
                'ad_accounts' => $data['ad_accounts'] ?? [],
                'campaigns' => $rows($data['campaigns'] ?? [], ['id', 'name', 'status', 'objective', 'destination', 'last_active_on', 'platforms', 'accounts']),
                'providers' => $data['providers'] ?? [],
                'metrics' => array_column((array) ($data['metrics'] ?? []), 'key'),
            ],
        };
    }

    /**
     * The link as its client reads it: the same builder, the same client boundary and the same chosen-figures cut as the public page, run
     * for a person who may open this project's reports, and without the access log (a person reading a link is not the client viewing it).
     *
     * @param  array<string, mixed>  $args
     * @return array<string, mixed>
     */
    private function readLink(User $user, array $args): array
    {
        $raw = trim((string) ($args['url'] ?? ''));
        if (preg_match('~(?:/r/|/reports/shared/|^)([0-9A-Za-z]{16,64})/?(?:[?#].*)?$~', $raw, $m) !== 1) {
            return ['error' => 'read_report_link needs the link address (…/r/<token>) or its token.'];
        }
        $share = $this->shares->resolveActive($m[1]);
        // The address is a bearer secret and `resolveActive` looks across workspaces: only this workspace's links, and only for a person
        // who may open the project's reports, are read; every other answer is the same one.
        $report = $share === null ? null : Report::withoutGlobalScopes()->find($share->report_id);
        $none = ['error' => 'No such active link in this workspace, or this person cannot reach it.'];
        if ($share === null || $report === null || (string) $share->tenant_id !== (string) $this->tenants->tenantId()) {
            return $none;
        }
        $project = (string) $report->project_id;
        if (! $user->hasPermission('reports.view') || ! $this->abilities->allows($user, $project, 'reports.view')) {
            return $none;
        }

        $head = [
            'report' => ['id' => (string) $report->getKey(), 'project_id' => $project, 'name' => $report->name, 'currency' => $report->currency, 'form' => $report->form],
            'link' => ['id' => (string) $share->getKey(), 'mode' => $share->isLive() ? 'live' : 'snapshot', 'sections' => $share->visibleSections(), 'password_protected' => $share->password_hash !== null],
        ];
        if (! $share->isLive()) {
            return $head + ['note' => 'A snapshot link shows a saved document, not live figures; read the report itself from list_reports.'];
        }

        $query = array_filter([
            'from' => $this->day($args['from'] ?? null),
            'to' => $this->day($args['to'] ?? null),
        ], static fn ($v): bool => $v !== null);
        $payload = $this->live->build($share, $query, (string) $report->currency);
        $payload = $this->shares->sanitizeLive($payload, $share);
        $payload = ChosenFigures::forLive($share)->cut($payload);

        $rows = static fn (mixed $v): array => is_array($v) ? array_values($v) : [];

        return $head + [
            'period' => $payload['period'] ?? null,
            'totals' => $payload['totals'] ?? null,
            'results' => $payload['results'] ?? null,
            'comparison' => $payload['comparison'] ?? null,
            'platforms' => $rows($payload['platforms'] ?? []),
            'campaigns' => ['count' => count($rows($payload['campaign_rows'] ?? [])), 'top' => array_slice($rows($payload['campaign_rows'] ?? []), 0, 10)],
            'ads' => ['count' => count($rows($payload['ads'] ?? [])), 'top' => array_slice($rows($payload['ads'] ?? []), 0, 10)],
            'funnel' => $rows($payload['funnel'] ?? []),
            'daily_rows' => count($rows($payload['daily_rows'] ?? [])),
            'freshness' => $payload['freshness_summary'] ?? null,
            'empty_parts' => self::emptyParts($payload),
            'auto_compose' => $this->composer->propose($report, $share),
            'note' => 'Read without counting a client view. empty_parts lists parts with no rows; a measured zero is never listed. Apply the automatic composition, or switch sections, with change_report (it previews first).',
        ];
    }

    /**
     * The parts of a live answer that hold no rows. A number that is zero is a measurement, never an empty part.
     *
     * @param  array<string, mixed>  $payload
     * @return list<string>
     */
    public static function emptyParts(array $payload): array
    {
        $empty = [];
        foreach (['timeseries', 'daily_rows', 'platforms', 'campaign_rows', 'funnel', 'ads', 'ads_groups', 'ads_roster', 'objective_leaders', 'breakdowns', 'store_funnel'] as $key) {
            if (! array_key_exists($key, $payload)) {
                continue;
            }
            $value = $payload[$key];
            if ($value === null || $value === [] || $value === '') {
                $empty[] = $key;
            }
        }

        return $empty;
    }

    private function day(mixed $value): ?string
    {
        return is_string($value) && preg_match('/^\d{4}-\d{2}-\d{2}$/', $value) === 1 ? $value : null;
    }
}
