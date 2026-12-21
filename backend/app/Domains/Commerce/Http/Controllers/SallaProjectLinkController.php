<?php

declare(strict_types=1);

namespace App\Domains\Commerce\Http\Controllers;

use App\Domains\Audit\AuditLogger;
use App\Domains\Commerce\Exceptions\SallaLinkRefused;
use App\Domains\Commerce\Install\SallaProjectLink;
use App\Domains\Integrations\Configuration\ProviderConfigurationService;
use App\Domains\Integrations\OAuth\PlatformCredentials;
use App\Domains\Projects\Context\ProjectContext;
use App\Domains\Projects\Models\Project;
use App\Http\Controllers\Controller;
use App\Support\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * SALLA-EASY-LINK-001 — a Salla store linked to THIS project from the install Salla already sent us.
 *
 *   POST /api/v1/projects/{project}/integrations/link/salla-install          { store }
 *   POST /api/v1/projects/{project}/integrations/link/salla-install/verify   { verification, code }
 *
 * The first names the store and answers `linked` (the installer is this person) or `code_sent` (a code went to the address
 * Salla vouches for). The second takes the code. Every refusal carries `meta.status` — one word the interface says in the
 * reader's language — and, when the install is already this project's connection, `meta.connection_id` to finish on.
 * Thin on purpose: the rules are {@see SallaProjectLink}'s.
 */
final class SallaProjectLinkController extends Controller
{
    public function __construct(
        private readonly ProjectContext $project,
        private readonly SallaProjectLink $links,
        private readonly ProviderConfigurationService $settings,
    ) {}

    public function find(Request $request, AuditLogger $audit): JsonResponse
    {
        abort_unless($request->user()->hasPermission('integrations.connect'), 403);
        if (($refused = $this->unavailable()) !== null) {
            return $refused;
        }

        $validated = $request->validate(['store' => ['required', 'string', 'min:2', 'max:255']]);
        $project = Project::findOrFail((string) $this->project->projectId());

        try {
            $result = $this->links->find($request->user(), $project, (string) $validated['store']);
        } catch (SallaLinkRefused $e) {
            return $this->refused($e);
        }

        $this->audit($audit, $project, $result, 'find');

        return ApiResponse::success($result, $result['status'] === 'linked' ? 'Store linked.' : 'Code sent.', status: $result['status'] === 'linked' ? 201 : 200);
    }

    public function verify(Request $request, AuditLogger $audit): JsonResponse
    {
        abort_unless($request->user()->hasPermission('integrations.connect'), 403);
        if (($refused = $this->unavailable()) !== null) {
            return $refused;
        }

        $validated = $request->validate([
            'verification' => ['required', 'uuid'],
            'code' => ['required', 'string', 'regex:/^\s*\d{6}\s*$/'],
        ]);
        $project = Project::findOrFail((string) $this->project->projectId());

        try {
            $result = $this->links->verify($request->user(), $project, (string) $validated['verification'], (string) $validated['code']);
        } catch (SallaLinkRefused $e) {
            return $this->refused($e);
        }

        $this->audit($audit, $project, $result, 'code');

        return ApiResponse::success($result, 'Store linked.', status: 201);
    }

    /** Salla taken out of service, or no app registered on this install: refused before anything is looked up. */
    private function unavailable(): ?JsonResponse
    {
        if (! $this->settings->isEnabled('salla')) {
            return ApiResponse::error('This platform is currently unavailable.', meta: ['status' => 'disabled'], status: 422);
        }
        if (! PlatformCredentials::for('salla')->isConfigured()) {
            return ApiResponse::error('This platform is awaiting credentials.', meta: ['status' => 'awaiting_credentials'], status: 422);
        }

        return null;
    }

    private function refused(SallaLinkRefused $e): JsonResponse
    {
        return ApiResponse::error($e->getMessage(), meta: array_filter([
            'status' => $e->reason,
            'connection_id' => $e->connectionId,
        ] + $e->facts, static fn ($v): bool => $v !== null), status: $e->status);
    }

    /** @param  array<string,mixed>  $result */
    private function audit(AuditLogger $audit, Project $project, array $result, string $how): void
    {
        if (($result['status'] ?? null) !== 'linked') {
            return;
        }

        $audit->log(
            action: 'integration.store.linked_from_install',
            entityType: Project::class,
            entityId: (string) $project->getKey(),
            after: ['provider' => 'salla', 'connection' => $result['connection_id'] ?? null, 'account' => $result['account_id'] ?? null, 'proof' => $how],
        );
    }
}
