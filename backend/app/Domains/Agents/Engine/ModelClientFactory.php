<?php

declare(strict_types=1);

namespace App\Domains\Agents\Engine;

use App\Domains\AI\Models\AIProviderCredential;
use App\Domains\AI\Models\PlatformAiKey;
use App\Domains\AI\Models\UserAiKey;
use App\Domains\Projects\Models\Project;
use RuntimeException;

/**
 * AGENTS-ENGINE-001 — which provider and key an agent uses for a project.
 *
 * Read from the tenant's own `AIProviderCredential`s, most specific first (project, then client, then
 * tenant), active only, and only where the credential allows the `agents` feature (or does not restrict
 * features). No key in config. AI-PLATFORM-KEY-001 (Owner decision 2026-11-16): a workspace with no key of its own uses the
 * platform key the operator stored in the admin console, counted per person against the plan's allowance
 * (`AgentConversation::guardSpend`); with neither, a clear refusal.
 */
final class ModelClientFactory
{
    /** Providers whose client exists in this product. The others are configurable and say so. */
    public const SUPPORTED = ['anthropic', 'openai', 'gemini', 'deepseek', 'kimi', 'openrouter'];

    /**
     * @param  string|null  $preferredModel  AGENTS-ASSISTANT-001 — the workspace's chosen assistant model; used with an Anthropic key
     *                                       when the key allows it (or names no models), otherwise the role's configured model.
     * @param  int|string|null  $userId  AI-PERSONAL-KEY-001 — the person the turn answers; their own key comes first, everywhere.
     * @return array{client: ModelClient, provider: string, model: string, token_limit: int|null, credential_id: string, platform?: bool, personal?: bool}
     */
    public function for(Project $project, string $role, ?string $preferredModel = null, int|string|null $userId = null): array
    {
        $personal = UserAiKey::usableFor($userId);
        if ($personal !== null) {
            return $this->forPersonal($personal, $role, $preferredModel);
        }

        $credential = AIProviderCredential::query()
            ->where('status', 'active')
            ->where(fn ($q) => $q->where('project_id', $project->getKey())
                ->orWhere(fn ($w) => $w->whereNull('project_id')->where('client_workspace_id', $project->client_workspace_id))
                ->orWhere(fn ($w) => $w->whereNull('project_id')->whereNull('client_workspace_id')))
            ->get()
            ->filter(fn (AIProviderCredential $c): bool => $c->allowed_features === null || $c->allowed_features === [] || in_array('agents', (array) $c->allowed_features, true))
            ->sortByDesc(fn (AIProviderCredential $c): int => $c->project_id !== null ? 2 : ($c->client_workspace_id !== null ? 1 : 0))
            ->first(fn (AIProviderCredential $c): bool => in_array($c->provider, self::SUPPORTED, true));

        if ($credential === null) {
            return $this->nextPlatform($role, $preferredModel, []) ?? throw new RuntimeException('no_ai_credential');
        }

        $model = (string) (config("agents.models.{$credential->provider}.{$role}") ?? '');
        $allowed = (array) ($credential->allowed_models ?? []);
        if ($preferredModel !== null && $credential->provider === 'anthropic' && ($allowed === [] || in_array($preferredModel, $allowed, true))) {
            $model = $preferredModel;
        }
        if ($allowed !== [] && ! in_array($model, $allowed, true)) {
            $model = (string) $allowed[0];
        }

        // No model name is invented: a provider whose role has no configured model uses the key's first
        // allowed model, and with neither the request is refused by name.
        if ($model === '') {
            throw new RuntimeException('model_not_configured');
        }

        $client = $this->clientFor($credential);

        $credential->forceFill(['last_used_at' => now()])->save();

        return ['client' => $client, 'provider' => $credential->provider, 'model' => $model,
            'token_limit' => $credential->monthly_token_limit !== null ? (int) $credential->monthly_token_limit : null,
            'credential_id' => (string) $credential->getKey()];
    }

    /**
     * AI-FALLBACK-ANY-001 — the next platform key for a turn whose providers in `$tried` failed, or null when none is left.
     * Only a turn that started on the platform key, or on the person's own key (AI-PERSONAL-KEY-001), moves on: a workspace's
     * own key is never swapped for the platform's.
     *
     * @param  list<string>  $tried
     * @return array{client: ModelClient, provider: string, model: string, token_limit: int|null, credential_id: string, platform: bool}|null
     */
    public function nextPlatform(string $role, ?string $preferredModel, array $tried): ?array
    {
        while (($key = PlatformAiKey::usableExcept($tried)) !== null) {
            try {
                return $this->forPlatform($key, $role, $preferredModel);
            } catch (RuntimeException) {
                $tried[] = $key->provider;   // a key with no model of its own is skipped, never guessed
            }
        }

        return null;
    }

    /**
     * AI-PERSONAL-KEY-001 — the person's own key: the model they named (the workspace's chosen assistant model on Anthropic
     * when they named none). Its spend is theirs: recorded under `user:{id}`, never charged, never counted against the plan.
     *
     * @return array{client: ModelClient, provider: string, model: string, token_limit: int|null, credential_id: string, personal: bool}
     */
    private function forPersonal(UserAiKey $key, string $role, ?string $preferredModel): array
    {
        $model = $key->modelFor($role);
        if ($key->provider === 'anthropic' && (! is_string($key->model) || trim($key->model) === '') && $preferredModel !== null) {
            $model = $preferredModel;
        }
        if ($model === '') {
            throw new RuntimeException('model_not_configured');
        }

        if (app()->bound(ModelClient::class)) {
            $client = app(ModelClient::class);
        } elseif (config('agents.model_driver') === 'sandbox' && ! app()->environment('production')) {
            $client = app(SandboxModelClient::class);
        } else {
            $client = match ($key->provider) {
                'openai' => new OpenAiModelClient($key->revealSecret()),
                'gemini' => new GeminiModelClient($key->revealSecret()),
                'deepseek', 'kimi', 'openrouter' => self::compatible($key->provider, $key->revealSecret()),
                default => new AnthropicModelClient($key->revealSecret()),
            };
        }

        $key->forceFill(['last_used_at' => now()])->saveQuietly();

        return ['client' => $client, 'provider' => $key->provider, 'model' => $model, 'token_limit' => null,
            'credential_id' => 'user:'.$key->user_id, 'personal' => true];
    }

    /**
     * AI-PLATFORM-KEY-001 — the platform key: the role's configured model (the workspace's chosen assistant model on Anthropic).
     *
     * @return array{client: ModelClient, provider: string, model: string, token_limit: int|null, credential_id: string, platform: bool}
     */
    private function forPlatform(PlatformAiKey $key, string $role, ?string $preferredModel): array
    {
        // AI-PLATFORM-AGENT-001 — the model the operator named beside the key, else the configured one; the workspace's
        // chosen assistant model applies only on Anthropic, the only provider whose models the drawer offers.
        $model = $key->modelFor($role);
        if ($preferredModel !== null && $key->provider === 'anthropic') {
            $model = $preferredModel;
        }
        if ($model === '') {
            throw new RuntimeException('model_not_configured');
        }

        if (app()->bound(ModelClient::class)) {
            $client = app(ModelClient::class);
        } elseif (config('agents.model_driver') === 'sandbox' && ! app()->environment('production')) {
            $client = app(SandboxModelClient::class);
        } else {
            $client = match ($key->provider) {
                'openai' => new OpenAiModelClient($key->revealSecret()),
                'gemini' => new GeminiModelClient($key->revealSecret()),
                'deepseek', 'kimi', 'openrouter' => self::compatible($key->provider, $key->revealSecret()),
                // AI-SELF-HOSTED-001 — the operator's own server (vLLM, Ollama, llama.cpp) speaks the same compatible contract.
                'self_hosted' => new OpenAiModelClient($key->revealSecret(), base: (string) $key->base_url, compatible: true),
                default => new AnthropicModelClient($key->revealSecret()),
            };
        }

        return ['client' => $client, 'provider' => $key->provider, 'model' => $model, 'token_limit' => null, 'credential_id' => 'platform', 'platform' => true];
    }

    /** The client for one stored key. A test binds `ModelClient` in the container, so no test reaches a provider. */
    public function clientFor(AIProviderCredential $credential): ModelClient
    {
        if (app()->bound(ModelClient::class)) {
            return app(ModelClient::class);
        }
        // AGENTS-SANDBOX-001 — the local/E2E model; never in production, whatever the variable says.
        if (config('agents.model_driver') === 'sandbox' && ! app()->environment('production')) {
            return app(SandboxModelClient::class);
        }

        return match ($credential->provider) {
            'openai' => new OpenAiModelClient($credential->revealSecret(), $credential->organization_id, $credential->project_external_id),
            'gemini' => new GeminiModelClient($credential->revealSecret()),
            'deepseek', 'kimi', 'openrouter' => self::compatible($credential->provider, $credential->revealSecret()),
            default => new AnthropicModelClient($credential->revealSecret()),
        };
    }

    /** AI-COMPAT-PROVIDERS-001 — the OpenAI client at the provider's own address, speaking the shared subset of the contract. */
    private static function compatible(string $provider, string $secret): OpenAiModelClient
    {
        return new OpenAiModelClient($secret, base: (string) config("agents.compatible.{$provider}"), compatible: true);
    }
}
