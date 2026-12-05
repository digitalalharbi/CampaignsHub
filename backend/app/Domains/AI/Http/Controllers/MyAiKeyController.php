<?php

declare(strict_types=1);

namespace App\Domains\AI\Http\Controllers;

use App\Domains\AI\Models\UserAiKey;
use App\Domains\AI\Services\PlatformKeyProbe;
use App\Domains\Audit\AuditLogger;
use App\Http\Controllers\Controller;
use App\Support\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

/**
 * AI-PERSONAL-KEY-001 — «مفتاحك الخاص» in «مساعدك» ← الإعدادات: the person's own AI key (Owner 2026-12-05 16:01).
 *
 * Every person may store ONE key of their own; it answers their assistant turns in every workspace and on WhatsApp, before the
 * workspace's key and the platform's agent, and nobody else's. No permission beyond being signed in: it is the person's own
 * account and their own money. The secret is write-only; only the last four characters come back, and the audit records which
 * fields changed, never the key.
 */
final class MyAiKeyController extends Controller
{
    public function __construct(private readonly AuditLogger $audit) {}

    /** GET /api/v1/me/ai-key */
    public function show(Request $request): JsonResponse
    {
        return ApiResponse::success($this->payload($request), 'My AI key.');
    }

    /** PUT /api/v1/me/ai-key — {provider, secret?, model?, enabled?} */
    public function save(Request $request): JsonResponse
    {
        $data = $request->validate([
            'provider' => ['required', 'string', Rule::in(UserAiKey::PROVIDERS)],
            'secret' => ['sometimes', 'nullable', 'string', 'min:20', 'max:400'],
            // The model name as the provider writes it (letters, digits, - . _ : /), never free text.
            'model' => ['sometimes', 'nullable', 'string', 'max:120', 'regex:/^[A-Za-z0-9][A-Za-z0-9._:\/-]*$/'],
            'enabled' => ['sometimes', 'boolean'],
        ]);

        $userId = $request->user()->getKey();
        $key = UserAiKey::query()->firstOrNew(['user_id' => $userId]);
        $secret = is_string($data['secret'] ?? null) ? trim($data['secret']) : '';
        // A key belongs to its provider: another provider without a new key would send this key to the wrong company.
        abort_if($secret === '' && ($key->last_four === null || $key->provider !== $data['provider']), 422, 'secret_required');

        $changed = [];
        if ($key->provider !== $data['provider']) {
            $key->provider = $data['provider'];
            $changed[] = 'provider';
        }
        if ($secret !== '') {
            $key->setSecret($secret);
            $changed[] = 'secret';
        }
        if (array_key_exists('model', $data)) {
            $model = is_string($data['model']) ? trim($data['model']) : '';
            $key->model = $model !== '' ? $model : null;
            $changed[] = 'model';
        }
        $key->enabled = array_key_exists('enabled', $data) ? (bool) $data['enabled'] : ($key->exists ? $key->enabled : true);
        abort_if($key->enabled && $key->modelFor('orchestrator') === '', 422, 'model_required');
        $key->save();

        $this->audit->log(action: 'ai.personal_key.updated', entityType: UserAiKey::class, entityId: (string) $key->getKey(),
            after: ['fields_changed' => $changed, 'provider' => $key->provider, 'key' => $key->maskedKey(), 'model' => $key->model, 'enabled' => $key->enabled]);

        return ApiResponse::success($this->payload($request), 'Saved.');
    }

    /** DELETE /api/v1/me/ai-key — the key is gone; the person goes back to the workspace's key or the platform's agent. */
    public function destroy(Request $request): JsonResponse
    {
        $key = UserAiKey::query()->where('user_id', $request->user()->getKey())->first();
        if ($key !== null) {
            $this->audit->log(action: 'ai.personal_key.removed', entityType: UserAiKey::class, entityId: (string) $key->getKey(),
                before: ['provider' => $key->provider, 'key' => $key->maskedKey()]);
            $key->delete();
        }

        return ApiResponse::success($this->payload($request), 'Removed.');
    }

    /** POST /api/v1/me/ai-key/test — the provider's own model list read with the stored key; nothing stored, no chat call. */
    public function test(Request $request, PlatformKeyProbe $probe): JsonResponse
    {
        $key = UserAiKey::query()->where('user_id', $request->user()->getKey())->first();
        abort_if($key === null || $key->last_four === null, 422, 'not_configured');

        return ApiResponse::success($probe->run($key), 'Tested.');
    }

    /** @return array<string, mixed> */
    private function payload(Request $request): array
    {
        $key = UserAiKey::query()->where('user_id', $request->user()->getKey())->first();

        return [
            'key' => $key === null ? null : [
                'provider' => $key->provider,
                'key' => $key->maskedKey(),
                'model' => $key->model,
                'enabled' => $key->enabled,
                'in_use' => UserAiKey::usableFor($request->user()->getKey()) !== null,
                'last_used_at' => $key->last_used_at?->toIso8601String(),
            ],
            'providers' => UserAiKey::PROVIDERS,
            'needs_model' => UserAiKey::NEEDS_MODEL,
        ];
    }
}
