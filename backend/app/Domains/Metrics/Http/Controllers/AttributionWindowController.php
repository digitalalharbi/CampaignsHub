<?php

declare(strict_types=1);

namespace App\Domains\Metrics\Http\Controllers;

use App\Domains\Audit\AuditLogger;
use App\Domains\Metrics\Settings\AttributionWindowPolicy;
use App\Domains\Projects\Context\ProjectContext;
use App\Domains\Projects\Models\Project;
use App\Domains\Tenancy\Context\TenantContext;
use App\Http\Controllers\Controller;
use App\Support\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

/**
 * ATTRIBUTION-WINDOW-DEFAULT-001 — the attribution window one project is measured under.
 *
 * GET answers the window in force (the product default unless the project chose otherwise) and what each
 * platform does with it. PUT changes the click window only (1, 7 or 28 days); `null` returns the project
 * to the default. Audited with before and after.
 */
final class AttributionWindowController extends Controller
{
    public function __construct(private readonly AttributionWindowPolicy $policy, private readonly AuditLogger $audit) {}

    public function show(): JsonResponse
    {
        return ApiResponse::success($this->payload($this->project()));
    }

    public function update(Request $request): JsonResponse
    {
        $data = $request->validate([
            'click_days' => ['present', 'nullable', 'integer', Rule::in(AttributionWindowPolicy::CLICK_CHOICES)],
        ]);

        $project = $this->project();
        $before = $this->policy->clickDaysForProject($project);
        $wasDefault = $this->policy->isDefault($project);

        $meta = (array) ($project->meta ?? []);
        if ($data['click_days'] === null) {
            unset($meta[AttributionWindowPolicy::META_KEY]);
        } else {
            $meta[AttributionWindowPolicy::META_KEY] = (int) $data['click_days'];
        }
        $project->meta = $meta;
        $project->save();

        $this->audit->log(
            'attribution.window_changed', 'project', (string) $project->id,
            ['click_days' => $before, 'is_default' => $wasDefault],
            ['click_days' => $this->policy->clickDaysForProject($project), 'is_default' => $this->policy->isDefault($project)],
        );

        return ApiResponse::success($this->payload($project), 'Attribution window updated.');
    }

    /** @return array<string,mixed> */
    private function payload(Project $project): array
    {
        $click = $this->policy->clickDaysForProject($project);

        return [
            'click_days' => $click,
            'view_days' => AttributionWindowPolicy::VIEW_DAYS,
            'report_time' => AttributionWindowPolicy::REPORT_TIME,
            'timezone' => 'Asia/Riyadh',
            'is_default' => $this->policy->isDefault($project),
            'default_click_days' => AttributionWindowPolicy::DEFAULT_CLICK_DAYS,
            'choices' => AttributionWindowPolicy::CLICK_CHOICES,
            'platforms' => $this->policy->forReport($project, ['snapchat', 'meta', 'tiktok', 'openai_ads', 'google_ads']),
        ];
    }

    private function project(): Project
    {
        $tenantId = (string) app(TenantContext::class)->tenantId();
        $projectId = (string) app(ProjectContext::class)->projectId();
        abort_if($tenantId === '' || $projectId === '', 400, 'No active project.');

        return Project::query()->whereKey($projectId)->firstOrFail();
    }
}
