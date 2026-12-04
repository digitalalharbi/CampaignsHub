<?php

declare(strict_types=1);

namespace App\Domains\Agents\Services;

use App\Domains\Tenancy\Models\Tenant;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

/**
 * AGENTS-ASSISTANT-001 — the workspace's assistant settings and the daily token cap.
 *
 * Stored beside the retention choice in `tenants.settings.ai` (no new table; the retention key is untouched):
 * - `assistant_model`: which Claude model «المساعد» uses with the workspace's own key (one of `agents.assistant.models`);
 * - `daily_token_cap`: tokens ONE person may spend with the assistant per Riyadh day in this workspace;
 * - `whatsapp_model` and `whatsapp_approvals`: «مساعدك» on WhatsApp (WHATSAPP-AGENT-001) — its model, and whether a proposal
 *   may be approved or rejected from WhatsApp (off by default; only an admin turns it on).
 *
 * The cap is read from what was actually spent (`agent_messages.usage` of the person's own conversations since Riyadh midnight),
 * not from a counter that could drift, and it is checked before every model call of a turn.
 */
final class AssistantSettings
{
    public const CAP_MIN = 10_000;

    public const CAP_MAX = 5_000_000;

    /** @return list<string> */
    public static function models(): array
    {
        return array_values((array) config('agents.assistant.models', ['claude-sonnet-5-5']));
    }

    public static function defaultModel(): string
    {
        return (string) config('agents.assistant.default_model', 'claude-sonnet-5-5');
    }

    public static function defaultCap(): int
    {
        return max(self::CAP_MIN, min(self::CAP_MAX, (int) config('agents.assistant.daily_token_cap', 200_000)));
    }

    public static function model(?string $tenantId): string
    {
        $chosen = $tenantId === null ? null : data_get(self::settings($tenantId), 'ai.assistant_model');

        return is_string($chosen) && in_array($chosen, self::models(), true) ? $chosen : self::defaultModel();
    }

    public static function cap(?string $tenantId): int
    {
        $chosen = $tenantId === null ? null : data_get(self::settings($tenantId), 'ai.daily_token_cap');

        return is_numeric($chosen) ? max(self::CAP_MIN, min(self::CAP_MAX, (int) $chosen)) : self::defaultCap();
    }

    /**
     * WHATSAPP-AGENT-001 — the model «مساعدك» uses on WhatsApp. The workspace's WhatsApp model (Haiku unless it chose another)
     * answers everything, except the analyst and the campaign specialist, who use the stronger model (Sonnet) because they
     * judge figures; a workspace that chose the stronger model for WhatsApp keeps it everywhere.
     */
    public static function whatsappModel(?string $tenantId, string $specialist): string
    {
        $chosen = $tenantId === null ? null : data_get(self::settings($tenantId), 'ai.whatsapp_model');
        $base = is_string($chosen) && in_array($chosen, self::models(), true) ? $chosen : self::defaultWhatsappModel();
        $strong = (string) config('agents.whatsapp.strong_model', 'claude-sonnet-5-5');
        $strongRoles = (array) config('agents.whatsapp.strong_roles', ['analyst', 'campaign']);

        return $base === self::defaultWhatsappModel() && in_array($specialist, $strongRoles, true) && in_array($strong, self::models(), true)
            ? $strong
            : $base;
    }

    public static function defaultWhatsappModel(): string
    {
        $model = (string) config('agents.whatsapp.default_model', 'claude-haiku-5-5');

        return in_array($model, self::models(), true) ? $model : self::defaultModel();
    }

    /** WHATSAPP-AGENT-001 — whether a proposal may be decided with «اعتمد»/«ارفض» on WhatsApp. Off until an admin turns it on. */
    public static function whatsappApprovals(?string $tenantId): bool
    {
        return $tenantId !== null && data_get(self::settings($tenantId), 'ai.whatsapp_approvals') === true;
    }

    /** @param  array{assistant_model?: string, daily_token_cap?: int, whatsapp_model?: string, whatsapp_approvals?: bool}  $values  already validated by the caller */
    public static function set(Tenant $tenant, array $values): void
    {
        $settings = (array) $tenant->settings;
        $ai = (array) ($settings['ai'] ?? []);
        if (isset($values['assistant_model'])) {
            $ai['assistant_model'] = $values['assistant_model'];
        }
        if (isset($values['whatsapp_model'])) {
            $ai['whatsapp_model'] = $values['whatsapp_model'];
        }
        if (array_key_exists('whatsapp_approvals', $values)) {
            $ai['whatsapp_approvals'] = (bool) $values['whatsapp_approvals'];
        }
        if (isset($values['daily_token_cap'])) {
            $ai['daily_token_cap'] = max(self::CAP_MIN, min(self::CAP_MAX, (int) $values['daily_token_cap']));
        }
        $settings['ai'] = $ai;
        $tenant->forceFill(['settings' => $settings])->save();
    }

    /** Tokens (input + output) this person spent today (Riyadh) with the agents in this workspace. */
    public static function usedToday(string $tenantId, int|string $userId): int
    {
        $since = Carbon::now('Asia/Riyadh')->startOfDay()->utc();

        return (int) DB::table('agent_messages as m')
            ->join('agent_threads as t', 't.id', '=', 'm.thread_id')
            ->where('m.tenant_id', $tenantId)
            ->where('t.tenant_id', $tenantId)
            ->where('t.created_by', $userId)
            ->where('m.role', 'assistant')
            ->where('m.created_at', '>=', $since)
            ->selectRaw("COALESCE(SUM(COALESCE((m.usage->>'input_tokens')::bigint, 0) + COALESCE((m.usage->>'output_tokens')::bigint, 0)), 0) AS used")
            ->value('used');
    }

    /** @return array<string, mixed> */
    private static function settings(string $tenantId): array
    {
        return (array) Tenant::withoutGlobalScopes()->whereKey($tenantId)->value('settings');
    }
}
