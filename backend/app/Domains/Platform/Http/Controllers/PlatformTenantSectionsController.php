<?php

declare(strict_types=1);

namespace App\Domains\Platform\Http\Controllers;

use App\Domains\Access\Support\WorkspaceSections;
use App\Domains\Audit\AuditLogger;
use App\Domains\Bootstrap\Support\WorkspaceReadCache;
use App\Domains\Tenancy\Context\TenantContext;
use App\Domains\Tenancy\Models\Tenant;
use App\Http\Controllers\Controller;
use App\Support\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

/**
 * WORKSPACE-SECTIONS-OFF-001 — the sections a whole workspace sees, set from the console.
 *
 * Owner 2026-12-28: an agency with its own finance department sees no invoices and no billing, only the budgets its finance
 * enters and approves. Any workspace can be set this way; the change names a reason and lands in that workspace's trail with
 * what was closed before and after. Closing hides and refuses; it deletes nothing, and reopening shows the same data again.
 */
final class PlatformTenantSectionsController extends Controller
{
    public function __construct(
        private readonly TenantContext $tenants,
        private readonly AuditLogger $audit,
    ) {}

    /** GET /api/v1/admin/tenants/{tenant}/sections */
    public function index(string $tenant): JsonResponse
    {
        $this->tenants->enterPlatformScope();

        return ApiResponse::success($this->describe(Tenant::query()->findOrFail($tenant)), 'Sections.');
    }

    /** PUT /api/v1/admin/tenants/{tenant}/sections — `off`: every section closed for the workspace (an empty list opens them all). */
    public function set(Request $request, string $tenant): JsonResponse
    {
        $data = $request->validate([
            'off' => ['present', 'array'],
            'off.*' => ['string', Rule::in(WorkspaceSections::keys())],
            'reason' => ['required', 'string', 'min:5', 'max:500'],
        ]);

        $this->tenants->enterPlatformScope();
        $model = Tenant::query()->findOrFail($tenant);
        $before = WorkspaceSections::of($model);
        $after = array_values(array_intersect(WorkspaceSections::keys(), array_unique(array_map('strval', $data['off']))));

        if ($before !== $after) {
            WorkspaceSections::set($model, $after);
            // Every member's rail is drawn from `/me/access`, cached per person: the next fetch must already know.
            WorkspaceReadCache::bump(WorkspaceReadCache::ACCESS);

            $this->audit->log(
                action: 'platform.tenant.sections_set',
                entityType: 'workspace_sections',
                entityId: (string) $model->getKey(),
                before: ['off' => $before],
                after: ['off' => $after],
                reason: $data['reason'],
                userId: $request->user()?->id,
                tenantId: (string) $model->getKey(),
            );
        }

        return ApiResponse::success($this->describe($model->refresh()), $before === $after ? 'Nothing changed.' : 'Saved.');
    }

    /** @return array{sections: list<array{key: string, ar: string, en: string, open: bool}>} */
    private function describe(Tenant $tenant): array
    {
        $off = WorkspaceSections::of($tenant);

        return ['sections' => array_map(
            fn (array $s) => [...$s, 'open' => ! in_array($s['key'], $off, true)],
            WorkspaceSections::all(),
        )];
    }
}
