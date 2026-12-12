<?php

declare(strict_types=1);

namespace App\Domains\Integrations\ExternalTools;

use Illuminate\Http\Client\Response;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Str;
use Throwable;

/**
 * MCP-CLIENT-001 — asks an external MCP server (Streamable HTTP) what it offers: `initialize`, then `tools/list`. It never
 * calls a tool. Everything the server says is untrusted text: it is bounded here, shown to people, and never given to the
 * assistant.
 */
class McpToolReader
{
    private const VERSION = '2025-06-18';

    private const MAX_BYTES = 1_048_576;

    private const MAX_TOOLS = 100;

    public function __construct(private readonly PublicAddress $address) {}

    /** @return array{tools: list<array{name: string, description: string, read_only: bool}>, error: null}|array{tools: null, error: string} */
    public function read(string $url, ?string $token): array
    {
        $at = $this->address->check($url);
        if ($at === null) {
            return $this->failed('address_blocked');
        }

        try {
            $hello = $this->post($url, $at, $token, null, ['jsonrpc' => '2.0', 'id' => 1, 'method' => 'initialize', 'params' => [
                'protocolVersion' => self::VERSION, 'capabilities' => (object) [], 'clientInfo' => ['name' => 'CampaignsHub', 'version' => '1.0'],
            ]]);
            if (in_array($hello->status(), [401, 403], true)) {
                return $this->failed('unauthorized');
            }
            if (! $hello->successful() || ! isset($this->message($hello, 1)['result'])) {
                return $this->failed('not_mcp');
            }
            $session = $hello->header('Mcp-Session-Id') ?: null;
            $this->post($url, $at, $token, $session, ['jsonrpc' => '2.0', 'method' => 'notifications/initialized']);

            $tools = [];
            $cursor = null;
            for ($page = 2; $page <= 6; $page++) {
                $answer = $this->post($url, $at, $token, $session, ['jsonrpc' => '2.0', 'id' => $page, 'method' => 'tools/list',
                    'params' => $cursor === null ? (object) [] : ['cursor' => $cursor]]);
                $result = $this->message($answer, $page)['result'] ?? null;
                if (! $answer->successful() || ! is_array($result) || ! is_array($result['tools'] ?? null)) {
                    return $this->failed('not_mcp');
                }
                foreach ($result['tools'] as $tool) {
                    if (count($tools) >= self::MAX_TOOLS || ! is_array($tool) || ! is_string($tool['name'] ?? null)) {
                        continue;
                    }
                    $tools[] = [
                        'name' => Str::limit($tool['name'], 100, ''),
                        'description' => is_string($tool['description'] ?? null) ? Str::limit($tool['description'], 300) : '',
                        // The server's own claim, not verified — nothing is executed on the strength of it.
                        'read_only' => ($tool['annotations']['readOnlyHint'] ?? false) === true,
                    ];
                }
                $cursor = is_string($result['nextCursor'] ?? null) ? $result['nextCursor'] : null;
                if ($cursor === null || count($tools) >= self::MAX_TOOLS) {
                    break;
                }
            }

            return ['tools' => $tools, 'error' => null];
        } catch (Throwable) {
            return $this->failed('unreachable');
        }
    }

    /**
     * @param  array{host: string, ip: string}  $at
     * @param  array<string, mixed>  $body
     */
    private function post(string $url, array $at, ?string $token, ?string $session, array $body): Response
    {
        $request = Http::timeout(10)->connectTimeout(5)
            ->withHeaders(array_filter([
                'Accept' => 'application/json, text/event-stream', 'MCP-Protocol-Version' => self::VERSION, 'Mcp-Session-Id' => $session,
            ]))
            ->withOptions([
                'allow_redirects' => false,
                'proxy' => '',
                'curl' => [CURLOPT_RESOLVE => [$at['host'].':443:'.$at['ip']]],
                'progress' => static function ($total, $downloaded): void {
                    if ($downloaded > self::MAX_BYTES) {
                        throw new \RuntimeException('response_too_large');
                    }
                },
            ]);
        if ($token !== null && $token !== '') {
            $request = $request->withToken($token);
        }

        return $request->asJson()->post($url, $body);
    }

    /** The JSON-RPC message with this id, from a JSON body or an event stream. @return array<string, mixed> */
    private function message(Response $response, int $id): array
    {
        $body = substr($response->body(), 0, self::MAX_BYTES);
        $candidates = str_contains(strtolower($response->header('Content-Type')), 'text/event-stream')
            ? array_map(static fn (string $line): string => trim(substr($line, 5)), preg_grep('/^data:/', preg_split('/\r\n|\r|\n/', $body) ?: []) ?: [])
            : [$body];
        foreach ($candidates as $candidate) {
            $decoded = json_decode($candidate, true);
            if (is_array($decoded) && ($decoded['id'] ?? null) === $id) {
                return $decoded;
            }
        }

        return [];
    }

    /** @return array{tools: null, error: string} */
    private function failed(string $code): array
    {
        return ['tools' => null, 'error' => $code];
    }
}
