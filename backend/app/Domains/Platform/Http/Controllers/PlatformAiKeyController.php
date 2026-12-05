<?php

declare(strict_types=1);

namespace App\Domains\Platform\Http\Controllers;

use App\Domains\AI\Models\PlatformAiKey;
use App\Domains\AI\Services\PlatformKeyProbe;
use App\Domains\Audit\AuditLogger;
use App\Domains\Subscriptions\Models\SubscriptionPlan;
use App\Domains\Subscriptions\Usage\UsageEvent;
use App\Domains\Subscriptions\Usage\UsageMeter;
use App\Http\Controllers\Controller;
use App\Support\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Str;

/**
 * AI-PLATFORM-KEY-001 — the platform's AI key and the per-person allowance, in the admin console.
 *
 * Write-only secrets: a key is stored encrypted and only its last four characters ever come back. Saving a key, switching it on
 * and changing the allowance are each audited without the secret. The allowance is the monthly number of assistant replies ONE
 * person gets on the platform key, per plan; empty = not capped.
 */
final class PlatformAiKeyController extends Controller
{
    public function __construct(private readonly AuditLogger $audit) {}

    /** GET /api/v1/admin/settings/ai */
    public function index(): JsonResponse
    {
        return ApiResponse::success($this->payload(), 'Platform AI.');
    }

    /** PUT /api/v1/admin/settings/ai/{provider} — {secret?: string, model?: string|null, base_url?: string|null, enabled?: bool} */
    public function save(Request $request, string $provider): JsonResponse
    {
        abort_unless(in_array($provider, PlatformAiKey::ORDER, true), 404);
        $data = $request->validate([
            'secret' => ['sometimes', 'nullable', 'string', 'min:20', 'max:400'],
            // AI-PLATFORM-AGENT-001 — the model name as the provider writes it (letters, digits, - . _ : /), never free text.
            'model' => ['sometimes', 'nullable', 'string', 'max:120', 'regex:/^[A-Za-z0-9][A-Za-z0-9._:\/-]*$/'],
            // AI-SELF-HOSTED-001 — the server's address, only for a provider whose address the operator gives.
            'base_url' => ['sometimes', 'nullable', 'string', 'max:300'],
            'enabled' => ['sometimes', 'boolean'],
        ]);
        abort_if(array_key_exists('base_url', $data) && ! in_array($provider, PlatformAiKey::NEEDS_ADDRESS, true), 422, 'address_not_applicable');

        $key = PlatformAiKey::query()->firstOrNew(['provider' => $provider]);
        $changed = [];
        if (is_string($data['secret'] ?? null) && trim($data['secret']) !== '') {
            $key->setSecret(trim($data['secret']));
            $changed[] = 'secret';
        }
        if (array_key_exists('model', $data)) {
            $model = is_string($data['model']) ? trim($data['model']) : '';
            $key->model = $model !== '' ? $model : null;
            $changed[] = 'model';
        }
        if (array_key_exists('base_url', $data)) {
            $raw = is_string($data['base_url']) ? trim($data['base_url']) : '';
            $key->base_url = $raw !== '' ? self::address($raw) : null;
            $changed[] = 'base_url';
        }
        if (array_key_exists('enabled', $data)) {
            abort_if((bool) $data['enabled'] && $key->last_four === null, 422, 'secret_required');
            abort_if((bool) $data['enabled'] && ! $key->ready(), 422, 'address_required');
            abort_if((bool) $data['enabled'] && in_array($provider, PlatformAiKey::NEEDS_MODEL, true) && $key->modelFor('orchestrator') === '', 422, 'model_required');
            $key->enabled = (bool) $data['enabled'];
            $changed[] = 'enabled';
        }
        $key->configured_by = $request->user()?->getKey();
        $key->save();

        // The audit never carries the secret: which fields changed, and the masked hint.
        $this->audit->log(action: 'platform.ai_key.updated', entityType: PlatformAiKey::class, entityId: $provider,
            after: ['fields_changed' => $changed, 'key' => $key->maskedKey(), 'model' => $key->model, 'base_url' => $key->base_url, 'enabled' => $key->enabled]);

        return ApiResponse::success($this->payload(), 'Saved.');
    }

    /**
     * POST /api/v1/admin/settings/ai/{provider}/key — AI-SELF-HOSTED-001: a new random key for the operator's own server, stored
     * encrypted and returned ONCE so he sets it on the server (`vllm serve … --api-key`). Replacing it is generating again.
     */
    public function generate(Request $request, string $provider): JsonResponse
    {
        abort_unless(in_array($provider, PlatformAiKey::NEEDS_ADDRESS, true), 404);
        $plain = 'chsh_'.Str::random(48);
        $key = PlatformAiKey::query()->firstOrNew(['provider' => $provider]);
        $key->setSecret($plain);
        $key->configured_by = $request->user()?->getKey();
        $key->save();

        $this->audit->log(action: 'platform.ai_key.generated', entityType: PlatformAiKey::class, entityId: $provider,
            after: ['key' => $key->maskedKey(), 'enabled' => $key->enabled]);

        return ApiResponse::success($this->payload() + ['generated_key' => $plain], 'Generated.');
    }

    /** POST /api/v1/admin/settings/ai/{provider}/test — AI-KEY-PROBE-001: the provider's answer to the stored key, nothing stored. */
    public function test(string $provider, PlatformKeyProbe $probe): JsonResponse
    {
        abort_unless(in_array($provider, PlatformAiKey::ORDER, true), 404);
        $key = PlatformAiKey::query()->where('provider', $provider)->first();
        abort_if($key === null || ! $key->ready(), 422, 'not_configured');

        return ApiResponse::success($probe->run($key), 'Tested.');
    }

    /**
     * AI-SELF-HOSTED-001 — the address a self-hosted server is reached at. http or https, no credentials, query or fragment in it;
     * never a link-local or unspecified host (a cloud's metadata service). Over plain http the key would cross the network
     * readable, so http is accepted only for a private address: an IP in a private or loopback range, or a one-word name such as a
     * service on the server's own network; anything reached over the internet needs https.
     */
    private static function address(string $raw): string
    {
        $url = rtrim($raw, '/');
        $parts = parse_url($url);
        $scheme = is_array($parts) ? strtolower((string) ($parts['scheme'] ?? '')) : '';
        $host = is_array($parts) ? strtolower(trim((string) ($parts['host'] ?? ''), '[]')) : '';
        abort_unless(in_array($scheme, ['http', 'https'], true) && $host !== ''
            && ! isset($parts['user']) && ! isset($parts['pass']) && ! isset($parts['query']) && ! isset($parts['fragment']), 422, 'address_invalid');
        abort_if(str_starts_with($host, '169.254.') || str_starts_with($host, 'fe80:') || in_array($host, ['0.0.0.0', '::', 'metadata.google.internal'], true), 422, 'address_invalid');
        if ($scheme === 'http') {
            $private = filter_var($host, FILTER_VALIDATE_IP) !== false
                ? filter_var($host, FILTER_VALIDATE_IP, FILTER_FLAG_NO_PRIV_RANGE | FILTER_FLAG_NO_RES_RANGE) === false
                : ! str_contains($host, '.');
            abort_unless($private, 422, 'address_needs_https');
        }

        return $url;
    }

    /** PUT /api/v1/admin/settings/ai/allowance — {plans: {plan_code: int|null}} */
    public function allowance(Request $request): JsonResponse
    {
        $codes = SubscriptionPlan::query()->pluck('code')->map(fn ($c) => (string) $c)->all();
        $data = $request->validate([
            'plans' => ['required', 'array'],
            'plans.*' => ['nullable', 'integer', 'min:0', 'max:100000'],
        ]);
        foreach (array_keys($data['plans']) as $code) {
            abort_unless(in_array((string) $code, $codes, true), 422, 'unknown_plan');
        }

        $meter = UsageMeter::query()->where('code', 'ai_messages_platform')->firstOrFail();
        $before = $meter->included_per_plan;
        $next = array_filter(
            array_map(static fn ($v) => $v === null ? null : (int) $v, $data['plans']),
            static fn ($v) => $v !== null,
        );
        $meter->included_per_plan = $next === [] ? null : $next;
        $meter->save();

        $this->audit->log(action: 'platform.ai_allowance.updated', entityType: UsageMeter::class, entityId: 'ai_messages_platform',
            before: ['plans' => $before], after: ['plans' => $meter->included_per_plan]);

        return ApiResponse::success($this->payload(), 'Saved.');
    }

    /** @return array<string, mixed> */
    private function payload(): array
    {
        $rows = PlatformAiKey::query()->get()->keyBy('provider');
        $active = PlatformAiKey::active();
        $meter = UsageMeter::query()->where('code', 'ai_messages_platform')->first();
        $start = now()->utc()->startOfMonth();
        $sum = static fn (string $code): int => (int) UsageEvent::query()->where('meter_code', $code)->where('occurred_at', '>=', $start)->sum('quantity');

        return [
            'providers' => array_map(static function (string $p) use ($rows): array {
                $row = $rows->get($p);

                $configured = $row !== null && $row->ready();

                return [
                    'provider' => $p,
                    'configured' => $configured,
                    'key' => $row !== null && $row->last_four !== null ? $row->maskedKey() : null,
                    'model' => $row?->model,
                    'needs_model' => in_array($p, PlatformAiKey::NEEDS_MODEL, true),
                    'base_url' => $row?->base_url,
                    'needs_address' => in_array($p, PlatformAiKey::NEEDS_ADDRESS, true),
                    'has_secret' => $row !== null && $row->last_four !== null,
                    'enabled' => (bool) ($row->enabled ?? false),
                    'updated_at' => $row?->updated_at?->toIso8601String(),
                ];
            }, PlatformAiKey::ORDER),
            'active_provider' => $active?->provider,
            'allowance' => [
                'unit' => 'message',
                'per' => 'person_month',
                'plans' => SubscriptionPlan::query()->orderBy('sort_order')->get(['code', 'name', 'name_ar'])->map(static fn ($plan): array => [
                    'code' => (string) $plan->code, 'name' => (string) $plan->name, 'name_ar' => (string) $plan->name_ar,
                    'messages' => $meter?->includedFor((string) $plan->code),
                ])->values()->all(),
            ],
            'this_month' => ['messages' => $sum('ai_messages_platform'), 'tokens' => $sum('ai_tokens_platform')],
        ];
    }
}
