<?php

declare(strict_types=1);
use App\Domains\Agents\Executors\CampaignWriteExecutor;

return [
    /*
     * AGENTS-APPROVAL-GATEWAY-001 — limits that live in code, not in a prompt.
     *
     * A project may carry its own in `projects.meta.agent_limits`; these are what applies when it does not.
     */
    'limits' => [
        // The largest single raise of a daily budget, as a percentage of the current one.
        'max_increase_percent' => 20.0,
        // An absolute daily ceiling per object, in the account's currency. Null = none beyond the percentage.
        'daily_budget_ceiling' => null,
        // BUDGET-GUARD-001 — the share of a project's approved budget kept back and never committed to campaigns (0–50).
        'safety_reserve_percent' => 5.0,
    ],

    // AGENT-CHAT-PRIVACY-001 — how long a conversation is kept after its last message; `agents:purge-chat` deletes older ones daily.
    'chat_retention_days' => (int) env('AGENTS_CHAT_RETENTION_DAYS', 90),

    // How long an unanswered proposal stays decidable. Owner 2026-12-09: recommendations are instantaneous, a day old one is cancelled (hourly agents:expire-proposals).
    'proposal_ttl_hours' => 24,

    /*
     * AGENTS-AUTONOMY-001 — what a project's record must show before an owner may let pauses or budget
     * decreases run without waiting. Read again at every automatic run.
     */
    'autonomy' => [
        'min_days' => 30,
        'min_decided' => 10,
        'min_approval_rate' => 0.9,
    ],

    /*
     * Executors, by class name. The one executor carries an APPROVED proposal through the existing campaign
     * write path (CampaignWriteService) as its approver — no new route to a platform exists.
     *
     * @var list<class-string<\App\Domains\Agents\Contracts\ProposalExecutor>>
     */
    'executors' => [CampaignWriteExecutor::class],

    /*
     * Which providers an approved proposal may be carried to. Meta (`ads_management`) and Google Ads
     * (`adwords`) grant write access in the scopes this product requests. Snapchat waits for the Owner's
     * reversible write test on the stored token (AGENTS-SNAP-WRITE-CONFIRM-001) and TikTok for its app
     * permission; LinkedIn and X are read-only grants. Approving for a provider not listed ends `blocked`
     * with execution_not_enabled_for_provider.
     */
    'execute_providers' => array_values(array_filter(explode(',', (string) env('AGENTS_EXECUTE_PROVIDERS', 'meta,google')))),

    /*
     * AGENTS-ENGINE-001 — which model each role uses, per provider. The plan gives the strongest model to
     * the roles that decide and the fastest to the repetitive ones; an owner can override per tenant through
     * the credential's `allowed_models`. Nothing outside this file names a model.
     */
    'models' => [
        'anthropic' => [
            'orchestrator' => 'claude-opus-5-5',
            'campaign' => 'claude-opus-5-5',
            'analyst' => 'claude-sonnet-5-5',
            'creative' => 'claude-sonnet-5-5',
            'leads' => 'claude-haiku-5-5',
            'reports' => 'claude-haiku-5-5',
        ],
        /*
         * OpenAI's model is the tenant's choice, never ours: set AGENTS_OPENAI_MODEL, or list the model in the
         * key's allowed_models. With neither, an OpenAI key is refused with model_not_configured.
         */
        'openai' => array_fill_keys(['orchestrator', 'campaign', 'analyst', 'creative', 'leads', 'reports'], env('AGENTS_OPENAI_MODEL')),
        // The same rule for Gemini: AGENTS_GEMINI_MODEL or the key's allowed_models, else model_not_configured.
        'gemini' => array_fill_keys(['orchestrator', 'campaign', 'analyst', 'creative', 'leads', 'reports'], env('AGENTS_GEMINI_MODEL')),
        // AI-COMPAT-PROVIDERS-001 — the same rule again: the key's allowed_models, or the variable, else model_not_configured.
        'deepseek' => array_fill_keys(['orchestrator', 'campaign', 'analyst', 'creative', 'leads', 'reports'], env('AGENTS_DEEPSEEK_MODEL')),
        'kimi' => array_fill_keys(['orchestrator', 'campaign', 'analyst', 'creative', 'leads', 'reports'], env('AGENTS_KIMI_MODEL')),
        'openrouter' => array_fill_keys(['orchestrator', 'campaign', 'analyst', 'creative', 'leads', 'reports'], env('AGENTS_OPENROUTER_MODEL')),
    ],

    /*
     * AI-COMPAT-PROVIDERS-001 — where each OpenAI-compatible provider answers. Each speaks the Chat Completions contract the OpenAI
     * client already implements; only the address differs. Overridable, never hard-wired in the client.
     */
    'compatible' => [
        'deepseek' => env('AGENTS_DEEPSEEK_BASE', 'https://api.deepseek.com'),
        'kimi' => env('AGENTS_KIMI_BASE', 'https://api.moonshot.ai/v1'),
        'openrouter' => env('AGENTS_OPENROUTER_BASE', 'https://openrouter.ai/api/v1'),
    ],

    // The most tool round-trips one turn may take before it stops and says so.
    'max_tool_rounds' => 8,

    /*
     * AGENTS-ASSISTANT-001 — «المساعد», the one chat in front of the specialists.
     *
     * The workspace chooses the model from `models` (Settings drawer); Sonnet is the default for everyday chat. Each limit below is
     * enforced in code before a model is called, never left to a prompt: the per-person daily token cap (the workspace may change
     * it), the tool rounds of one turn, the longest conversation replayed, the message size, and the provider timeout.
     */
    /*
     * AGENTS-SANDBOX-001 — `sandbox` answers with a local script that reads the real tools and never calls a provider: for the
     * E2E gate and local walk-throughs. Ignored in production (`ModelClientFactory`). Anything else = the workspace's provider.
     */
    'model_driver' => env('AGENTS_MODEL_DRIVER', 'provider'),

    'assistant' => [
        'default_model' => env('AGENTS_ASSISTANT_MODEL', 'claude-sonnet-5-5'),
        'models' => ['claude-sonnet-5-5', 'claude-opus-5-5', 'claude-haiku-5-5'],
        'daily_token_cap' => (int) env('AGENTS_DAILY_TOKEN_CAP', 200000),
        'max_tool_rounds' => 6,
        'max_thread_messages' => 80,
        'max_message_chars' => 4000,
        'max_output_tokens' => 8000,
        'timeout_seconds' => 120,
    ],

    /*
     * WHATSAPP-AGENT-001 — «مساعدك» on WhatsApp. The same conversation engine; these are the channel's own limits, enforced in
     * code. Haiku answers by default and the two specialists that judge figures use Sonnet; a workspace may choose another
     * model in the Settings drawer.
     */
    'whatsapp' => [
        'default_model' => env('AGENTS_WHATSAPP_MODEL', 'claude-haiku-5-5'),
        'strong_model' => 'claude-sonnet-5-5',
        'strong_roles' => ['analyst', 'campaign'],
        // Inbound messages one number may send in an hour before the assistant stops answering for the rest of it.
        'per_hour' => 20,
        // Outbound messages one reply may be split into.
        // AI-ASSISTANT-PROJECT-TOTALS-001 — one short message is the answer; a second one carries any overflow and the page's link.
        'max_replies' => 2,
        // Minutes a linking code stays valid.
        'link_minutes' => 10,
        // Wrong linking codes one number may send in an hour.
        'link_attempts' => 5,
        // A voice note is read with the workspace's own OpenAI key and this speech-to-text model; with no such key the
        // person is asked to write instead.
        'transcribe_model' => env('AGENTS_WHATSAPP_TRANSCRIBE_MODEL', 'whisper-1'),
    ],
];
