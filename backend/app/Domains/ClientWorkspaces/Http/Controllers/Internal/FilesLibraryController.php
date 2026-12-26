<?php

declare(strict_types=1);

namespace App\Domains\ClientWorkspaces\Http\Controllers\Internal;

use App\Domains\Drive\Models\DriveLink;
use App\Domains\Drive\Services\DriveReach;
use App\Domains\Projects\Access\ProjectReach;
use App\Domains\Tenancy\Context\TenantContext;
use App\Domains\Tenancy\Services\ClientScopeResolver;
use App\Support\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

/**
 * Tenant-wide unified Files library (مكتبة الملفات الموحدة) — a READ-ONLY aggregation over the platform's real
 * file stores (request_files + report_exports), each row attributed to its source, client, and related entity.
 * Never a new file engine, no fabricated rows. Downloads reuse the existing per-client streaming endpoints,
 * which re-verify ownership — so no new download surface is introduced.
 */
final class FilesLibraryController
{
    /*
     * FILES-LIBRARY-001 — the cap is not the defect; a SILENT cap is.
     *
     * Both halves of this endpoint stopped at five hundred with no count anywhere in the response,
     * so a workspace holding eight hundred files was shown five hundred and nothing distinguished
     * that from a workspace that holds five hundred. The reader concludes «these are my files».
     *
     * The limit stays — an unbounded file library is exactly what it was put there to prevent — and
     * the totals travel beside it so the page can say what it is not showing.
     */
    private const CAP = 500;

    public function __construct(
        private readonly TenantContext $tenant,
        private readonly ClientScopeResolver $scopes,
        private readonly DriveReach $driveReach,
    ) {}

    public function index(Request $request): JsonResponse
    {
        abort_unless($request->user()?->hasPermission('clients.manage_files'), 403);
        $tenantId = (string) $this->tenant->tenantId();

        /*
         * The membership's client ceiling (ADR 0002): `null` = unrestricted, otherwise the clients this caller
         * reaches — possibly none. File and report names, and the roster of client names, only for those.
         */
        $reach = $this->scopes->reachableClientIds($request->user());
        // PROJECTS-RBAC-CLOSURE-001 — report exports are a PROJECT's, so a client ceiling alone listed (and counted) the
        // exports of the client's projects the reader is not in. `null` = no narrowing.
        $projectReach = app(ProjectReach::class)->confinedIdsFor($request->user());

        $clientNames = DB::table('client_workspaces')->where('tenant_id', $tenantId)
            ->when($reach !== null, fn ($q) => $q->whereIn('id', $reach))
            ->pluck('name', 'id');

        // Request attachments across every client of this tenant.
        $requestFiles = DB::table('request_files as f')
            ->join('external_requests as r', 'r.id', '=', 'f.request_id')
            ->leftJoin('users as u', 'u.id', '=', 'f.uploaded_by')
            ->where('r.tenant_id', $tenantId)
            ->when($reach !== null, fn ($q) => $q->whereIn('r.client_id', $reach))
            ->select('f.id', 'f.original_name', 'f.mime', 'f.size', 'f.is_client_visible',
                'f.created_at', 'u.name as uploader', 'r.reference as related', 'r.id as request_id', 'r.client_id')
            ->orderByDesc('f.created_at')->limit(self::CAP)
            ->get()->map(fn ($f) => [
                'source' => 'request',
                'id' => (string) $f->id,
                'name' => $f->original_name,
                'type' => $f->mime,
                'size' => (int) $f->size,
                'visibility' => $f->is_client_visible ? 'client_visible' : 'internal',
                // FILES-PAGE-ONE-001 — an ISO instant: the raw column («…+00») does not parse in a browser, so every date read «—».
                'uploaded_at' => self::instant($f->created_at),
                'uploader' => $f->uploader,
                'client_id' => $f->client_id !== null ? (string) $f->client_id : null,
                'client_name' => $f->client_id !== null ? ($clientNames[$f->client_id] ?? null) : null,
                // FILES-PAGE-ONE-001 — the row opens what it belongs to: the request, by its own id. Additive.
                'related' => ['type' => 'request', 'label' => $f->related, 'id' => (string) $f->request_id],
                'project_id' => null,
                'project_name' => null,
                'download_url' => $f->client_id !== null
                    ? "/api/v1/app/clients/{$f->client_id}/files/request/{$f->id}/download"
                    : null,
            ]);

        // Report exports across every project of this tenant (client resolved through the project).
        $reportFiles = DB::table('report_exports as e')
            ->join('reports as rp', 'rp.id', '=', 'e.report_id')
            ->join('projects as p', 'p.id', '=', 'rp.project_id')
            ->where('p.tenant_id', $tenantId)->whereNotNull('e.path')
            ->when($reach !== null, fn ($q) => $q->whereIn('p.client_workspace_id', $reach))
            ->when($projectReach !== null, fn ($q) => $q->whereIn('rp.project_id', $projectReach))
            ->select('e.id', 'e.format', 'e.size', 'e.created_at', 'rp.name as report_name', 'rp.audience',
                'rp.id as report_id', 'p.id as project_id', 'p.name as project_name', 'p.client_workspace_id as client_id')
            ->orderByDesc('e.created_at')->limit(self::CAP)
            ->get()->map(fn ($e) => [
                'source' => 'report',
                'id' => (string) $e->id,
                'name' => $e->report_name.'.'.$e->format,
                'type' => $e->format,
                'size' => $e->size !== null ? (int) $e->size : null,
                'visibility' => ($e->audience ?? 'client') === 'internal' ? 'internal' : 'client_visible',
                'uploaded_at' => self::instant($e->created_at),
                'uploader' => null,
                'client_id' => $e->client_id !== null ? (string) $e->client_id : null,
                'client_name' => $e->client_id !== null ? ($clientNames[$e->client_id] ?? null) : null,
                // FILES-PAGE-ONE-001 — the report it was exported from, and that report's project, so the page can follow the
                // project chosen in the top bar. Additive; the same rows, scoped as before.
                'related' => ['type' => 'report', 'label' => $e->report_name, 'id' => (string) $e->report_id],
                'project_id' => (string) $e->project_id,
                'project_name' => $e->project_name,
                'download_url' => $e->client_id !== null
                    ? "/api/v1/app/clients/{$e->client_id}/files/report/{$e->id}/download"
                    : null,
            ]);

        $driveLinks = $this->driveReach->constrainLinks(DriveLink::query()->where('tenant_id', $tenantId), $request->user())->count();

        /*
         * Counted with the SAME predicates the lists use, minus the ordering and the cap. A total
         * taken from a differently-scoped query would be a second number about the same files.
         */
        $requestTotal = DB::table('request_files as f')
            ->join('external_requests as r', 'r.id', '=', 'f.request_id')
            ->where('r.tenant_id', $tenantId)
            ->when($reach !== null, fn ($q) => $q->whereIn('r.client_id', $reach))
            ->count();

        $reportTotal = DB::table('report_exports as e')
            ->join('reports as rp', 'rp.id', '=', 'e.report_id')
            ->join('projects as p', 'p.id', '=', 'rp.project_id')
            ->where('p.tenant_id', $tenantId)->whereNotNull('e.path')
            ->when($reach !== null, fn ($q) => $q->whereIn('p.client_workspace_id', $reach))
            ->when($projectReach !== null, fn ($q) => $q->whereIn('rp.project_id', $projectReach))
            ->count();

        $files = $requestFiles->concat($reportFiles)->sortByDesc('uploaded_at')->values();
        $total = $requestTotal + $reportTotal;

        return ApiResponse::success([
            'files' => $files,
            /* What exists, and what this response is not showing — never left to be inferred. */
            'files_total' => $total,
            'files_withheld' => max(0, $total - $files->count()),
            'drive_links' => $driveLinks,
        ], 'Files library.');
    }

    /** A stored timestamp as an ISO 8601 instant, or null. */
    private static function instant(mixed $value): ?string
    {
        return $value === null || $value === '' ? null : Carbon::parse((string) $value)->toIso8601String();
    }
}
