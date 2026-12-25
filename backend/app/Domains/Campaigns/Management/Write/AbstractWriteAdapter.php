<?php

declare(strict_types=1);

namespace App\Domains\Campaigns\Management\Write;

use App\Domains\Integrations\Providers\ApiAdvertisingConnector;
use App\Domains\Integrations\Support\PlatformHttp;
use App\Domains\Integrations\Support\ProviderErrorText;
use Illuminate\Http\Client\Response;
use Illuminate\Support\Facades\Storage;

/**
 * The shared mechanics: the support table, the transport, and the provider's verdict.
 *
 * `SUPPORT` is the whole truth about what an adapter does. A cell holding `true` is implemented; a
 * cell holding `WriteRefusal::PROVIDER_UNSUPPORTED` is a documented platform limit; an ABSENT cell is
 * `NOT_IMPLEMENTED` — so forgetting to declare something can only ever hide a control, never show
 * one that does nothing.
 */
abstract class AbstractWriteAdapter implements ProviderWriteAdapter
{
    /** @var array<string, array<string, true|string>> level → action → true | refusal */
    protected const SUPPORT = [];

    /** Currencies whose smallest unit is the unit itself (Meta's «offset 1» list). */
    private const ZERO_DECIMAL = ['CLP', 'COP', 'CRC', 'HUF', 'ISK', 'IDR', 'JPY', 'KRW', 'PYG', 'TWD', 'VND'];

    public function refusal(WriteLevel $level, WriteAction $action): ?string
    {
        $cell = static::SUPPORT[$level->value][$action->value] ?? WriteRefusal::NOT_IMPLEMENTED;

        return $cell === true ? null : (string) $cell;
    }

    public function bidStrategies(WriteLevel $level): array
    {
        return [];
    }

    public function budgetKinds(WriteLevel $level): array
    {
        return [];
    }

    public function optimizationGoals(): array
    {
        return [];
    }

    public function placementFamilies(): array
    {
        return [];
    }

    /**
     * The normalised targeting the mirror keeps (`countries`, `age`, `genders`), from a validated input.
     *
     * @param  array<string, mixed>  $input
     * @return array<string, mixed>
     */
    protected function targetingMirror(array $input): array
    {
        return array_filter([
            'countries' => $input['countries'] ?? null,
            'age' => isset($input['age_min']) || isset($input['age_max']) ? (($input['age_min'] ?? 13).'-'.($input['age_max'] ?? 65)) : null,
            'genders' => $input['genders'] ?? null,
        ], static fn ($v) => $v !== null);
    }

    /**
     * @param  array<string, mixed>  $payload
     * @param  array<string, string>  $headers
     */
    protected function send(ApiAdvertisingConnector $connector, string $method, string $path, array $payload = [], bool $idempotent = true, array $headers = [], bool $asForm = false): Response
    {
        $request = $connector->providerRequest($idempotent, $headers);
        if ($asForm) {
            $request = $request->asForm();
        }
        $url = $connector->providerUrl($path);

        return match (strtoupper($method)) {
            'GET' => $request->get($url, $payload),
            'DELETE' => $payload === [] ? $request->delete($url) : $request->delete($url, $payload),
            'PUT' => $request->put($url, $payload),
            default => $request->post($url, $payload),
        };
    }

    /**
     * LAUNCH-UPLOAD-001 — one multipart request carrying a file from the private disk: the platforms receive an uploaded image or
     * video in their own request, never a link to it.
     *
     * @param  array<string, scalar>  $fields
     */
    protected function sendFile(ApiAdvertisingConnector $connector, string $path, array $fields, string $field, string $diskPath, string $filename): Response
    {
        $stream = Storage::disk('local')->readStream($diskPath);
        if ($stream === null) {
            throw new \RuntimeException('The uploaded file is no longer on the disk.');
        }
        $request = $connector->providerRequest(false)->attach($field, $stream, $filename);

        return $request->post($connector->providerUrl($path), array_map(static fn ($v) => (string) $v, $fields));
    }

    /**
     * The provider's verdict on one response, with the confirmed changes to mirror.
     *
     * @param  array<string, mixed>  $mirror
     */
    protected function verdict(Response $response, array $mirror = [], ?string $newExternalId = null): WriteOutcome
    {
        $requestId = $this->requestId($response);

        if (! PlatformHttp::succeeded($response)) {
            return WriteOutcome::refused(
                ProviderErrorText::forStorage(PlatformHttp::reason($response)) ?? 'The provider refused the change.',
                $requestId,
                $response->status() >= 500 ? 502 : 422,
            );
        }

        return WriteOutcome::confirmed($mirror, $requestId, $newExternalId);
    }

    protected function requestId(Response $response): ?string
    {
        $body = $response->json() ?? [];
        foreach (['request_id', 'requestId'] as $key) {
            if (isset($body[$key]) && is_scalar($body[$key])) {
                return (string) $body[$key];
            }
        }
        foreach (['x-fb-trace-id', 'request-id', 'x-tt-logid'] as $header) {
            $value = $response->header($header);
            if ($value !== '') {
                return $value;
            }
        }

        return null;
    }

    /** An amount in the currency's smallest unit — cents for SAR/USD, the unit itself for JPY. */
    protected function minorUnits(float $amount, ?string $currency): int
    {
        return in_array(strtoupper((string) $currency), self::ZERO_DECIMAL, true)
            ? (int) round($amount)
            : (int) round($amount * 100);
    }

    /** The inverse of {@see minorUnits()}: the smallest unit back to the currency's own unit. */
    protected function majorUnits(int|float|string $minor, ?string $currency): float
    {
        return in_array(strtoupper((string) $currency), self::ZERO_DECIMAL, true) ? (float) $minor : round((float) $minor / 100, 4);
    }

    protected function micros(float $amount): int
    {
        return (int) round($amount * 1_000_000);
    }

    /** @param  array<string, mixed>  $input */
    protected function budgetMirror(array $input): array
    {
        return array_filter([
            'daily_budget' => isset($input['daily_budget']) ? (float) $input['daily_budget'] : null,
            'lifetime_budget' => isset($input['lifetime_budget']) ? (float) $input['lifetime_budget'] : null,
        ], static fn ($v) => $v !== null);
    }

    /** The local status a confirmed action leaves behind, in the mirror's own vocabulary. */
    protected function statusMirror(WriteAction $action): array
    {
        return match ($action) {
            WriteAction::Pause => ['status' => 'paused'],
            WriteAction::Resume => ['status' => 'active'],
            WriteAction::Archive => ['status' => 'archived'],
            WriteAction::Delete => ['status' => 'deleted'],
            default => [],
        };
    }
}
