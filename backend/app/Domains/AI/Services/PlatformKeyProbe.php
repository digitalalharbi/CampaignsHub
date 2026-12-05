<?php

declare(strict_types=1);

namespace App\Domains\AI\Services;

use App\Domains\AI\Models\PlatformAiKey;
use App\Domains\AI\Models\UserAiKey;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\PendingRequest;
use Illuminate\Support\Facades\Http;

/**
 * AI-KEY-PROBE-001 — «اختبار» beside a platform key: does the provider accept the key, and does it serve the model named?
 *
 * One read of the provider's own model list, never a chat call, so a test costs nothing. Only the status, a yes/no for the
 * model and how many models were listed come back; the provider's body is never echoed (it can carry the request). A
 * self-hosted server also returns the first few model names, so the operator copies the exact name his server serves.
 */
final class PlatformKeyProbe
{
    /** The hosted providers' own addresses, as their clients use them (the compatible ones come from config). */
    private const OPENAI = 'https://api.openai.com/v1';

    private const GEMINI = 'https://generativelanguage.googleapis.com/v1beta';

    private const ANTHROPIC = 'https://api.anthropic.com/v1';

    /** @return array{ok: bool, status: int|null, model_listed: bool|null, models: int, sample: list<string>} */
    public function run(PlatformAiKey|UserAiKey $key): array
    {
        $secret = $key->revealSecret();
        [$request, $url, $path] = match ($key->provider) {
            'anthropic' => [Http::withHeaders(['x-api-key' => $secret, 'anthropic-version' => '2023-06-01']), self::ANTHROPIC.'/models?limit=1000', 'data.*.id'],
            'gemini' => [Http::withHeaders(['x-goog-api-key' => $secret]), self::GEMINI.'/models?pageSize=1000', 'models.*.name'],
            'openai' => [Http::withToken($secret), self::OPENAI.'/models', 'data.*.id'],
            'self_hosted' => [Http::withToken($secret), rtrim($key instanceof PlatformAiKey ? (string) $key->base_url : '', '/').'/models', 'data.*.id'],
            default => [Http::withToken($secret), rtrim((string) config("agents.compatible.{$key->provider}"), '/').'/models', 'data.*.id'],
        };
        /** @var PendingRequest $request */
        try {
            $response = $request->acceptJson()->timeout(10)->connectTimeout(5)->withoutRedirecting()->get($url);
        } catch (ConnectionException) {
            return ['ok' => false, 'status' => null, 'model_listed' => null, 'models' => 0, 'sample' => []];
        }

        if (! $response->successful()) {
            return ['ok' => false, 'status' => $response->status(), 'model_listed' => null, 'models' => 0, 'sample' => []];
        }

        $ids = array_values(array_filter(array_map(
            static fn ($id): string => is_string($id) ? (str_starts_with($id, 'models/') ? substr($id, 7) : $id) : '',
            (array) data_get($response->json(), $path, []),
        ), static fn (string $id): bool => $id !== ''));
        $model = $key->modelFor('orchestrator');   // the model the key answers with, named or configured

        return [
            'ok' => true,
            'status' => $response->status(),
            'model_listed' => $model === '' ? null : in_array($model, $ids, true),
            'models' => count($ids),
            'sample' => $key->provider === 'self_hosted' ? array_slice($ids, 0, 8) : [],
        ];
    }
}
