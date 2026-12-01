<?php

declare(strict_types=1);

namespace App\Domains\Platform\Http\Controllers;

use App\Domains\Audit\AuditLogger;
use App\Domains\Notifications\Control\MailControls;
use App\Http\Controllers\Controller;
use App\Support\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * The platform's email switches (MAIL-CONTROL-001). Behind the `platform` middleware, so a tenant administrator cannot reach it.
 * Account and security emails are not on it and cannot be turned off.
 */
final class PlatformMailControlsController extends Controller
{
    public function __construct(
        private readonly MailControls $controls,
        private readonly AuditLogger $audit,
    ) {}

    /** GET /api/v1/admin/mail-controls */
    public function show(): JsonResponse
    {
        return ApiResponse::success($this->controls->overview(), 'Platform email switches.');
    }

    /** PUT /api/v1/admin/mail-controls */
    public function update(Request $request): JsonResponse
    {
        $rules = array_fill_keys(MailControls::GROUPS, ['required', 'boolean']);
        $data = $request->validate($rules + [
            'reason' => ['required', 'string', 'min:3', 'max:2000'],
            'expected_version' => ['required', 'integer', 'min:0'],
        ]);

        $this->controls->update(
            changes: array_intersect_key($data, $rules),
            expectedVersion: (int) $data['expected_version'],
            reason: (string) $data['reason'],
            actor: $request->user(),
            audit: $this->audit,
        );

        return ApiResponse::success($this->controls->overview(), 'Platform email switches updated.');
    }
}
