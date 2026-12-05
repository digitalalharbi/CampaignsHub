<?php

declare(strict_types=1);

namespace App\Domains\Agents\Mcp;

use App\Domains\Agents\Http\Middleware\ConfineMcpTokens;
use App\Domains\Audit\AuditLogger;
use App\Domains\Funding\Models\FundingPayment;
use App\Domains\Funding\Models\ProjectFunding;
use App\Domains\Funding\Services\AddFundingPayment;
use App\Domains\Funding\Services\FundingBalance;
use App\Domains\Funding\Services\FundingLedgerActions;
use App\Domains\Funding\Services\FundingSpendRefresher;
use App\Domains\Projects\Models\Project;
use App\Models\User;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Validator;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpKernel\Exception\HttpExceptionInterface;

/**
 * MCP-BUDGETS-001 — a project's budget managed from the conversation: add an amount, edit it, re-divide it among the platforms,
 * undo the latest entry. Owner 2026-12-05, batch 2 of «تحكم كامل من المحادثة».
 *
 * It is the budgets page's own door: `AddFundingPayment` and `FundingLedgerActions`, the same validation, the same per-project
 * lock, the same append-only ledger (an edit is an adjustment entry, an undo a reversal), the same notices and audit rows. Nothing
 * here moves money anywhere: it changes what the budget says was approved, as finance does on the page.
 *
 * Every change is shown before it is made: `change_budget` without a `confirm_token` changes nothing and answers the budget as it
 * stands, exactly what would be recorded, and a token; the same call with that token records it. The token binds the project, the
 * action, every value and the latest ledger entry, so a token for one change cannot record another, nor the same change after the
 * ledger moved. Offered only to a token made to decide, to a person holding `funding.manage` who may see this project's money.
 */
final class BudgetMcpTools
{
    public const ENTRIES = 'list_budget_entries';

    public const CHANGE = 'change_budget';

    private const ACTIONS = ['add', 'adjust', 'reallocate', 'undo'];

    private const PLAN_RULES = [
        'platform_plan' => ['nullable', 'array', 'max:12'],
        'platform_plan.*' => ['array'],
        'platform_plan.*.provider' => ['required', 'string', 'max:32'],
        'platform_plan.*.amount' => ['nullable', 'numeric'],
        'platform_plan.*.percent' => ['nullable', 'numeric'],
    ];

    public function __construct(
        private readonly AddFundingPayment $add,
        private readonly FundingLedgerActions $ledger,
        private readonly FundingBalance $balance,
        private readonly FundingSpendRefresher $refresher,
        private readonly AuditLogger $audit,
    ) {}

    public static function handles(string $name): bool
    {
        return $name === self::ENTRIES || $name === self::CHANGE;
    }

    /** @return array<string, string> */
    public static function permissions(): array
    {
        return [self::ENTRIES => 'budget.view', self::CHANGE => 'funding.manage'];
    }

    /** @return list<array<string, mixed>> */
    public static function specs(): array
    {
        $project = ['type' => 'string', 'description' => 'From list_projects.'];
        $plan = ['type' => 'array', 'description' => 'How the budget divides among the platforms: [{provider, amount} or {provider, percent}]. Empty to remove the plan.', 'items' => ['type' => 'object', 'properties' => [
            'provider' => ['type' => 'string'], 'amount' => ['type' => 'number'], 'percent' => ['type' => 'number'],
        ], 'required' => ['provider']]];

        return [
            [
                'name' => self::ENTRIES,
                'description' => 'A project\'s budget as the budgets page shows it: approved, spent, remaining (SAR), status, period, payment mode, the platform plan, and every ledger entry newest first (kind, amount, currency, day, reference, note, who added it, whether it is the one entry that can be undone now).',
                'inputSchema' => ['type' => 'object', 'properties' => ['project_id' => $project], 'required' => ['project_id'], 'additionalProperties' => false],
            ],
            [
                'name' => self::CHANGE,
                'description' => 'Change a project\'s budget as finance does on the budgets page. action add: record an amount (a first budget or more money); adjust: a new approved total, period, payment mode or plan; reallocate: re-divide it among the platforms; undo: cancel the latest entry. ALWAYS call it first WITHOUT confirm_token: it changes nothing and answers the budget now, exactly what would be recorded, and a confirm_token. Show that to the person; only when they approve, call again with the same values and that confirm_token to record it. Amounts are SAR unless currency says otherwise.',
                'inputSchema' => ['type' => 'object', 'properties' => [
                    'project_id' => $project,
                    'action' => ['type' => 'string', 'enum' => self::ACTIONS],
                    'amount' => ['type' => 'number', 'description' => 'add: the amount recorded; adjust: the NEW approved total.'],
                    'currency' => ['type' => 'string', 'description' => 'add: ISO code, SAR by default.'],
                    'payment_mode' => ['type' => 'string', 'enum' => ProjectFunding::MODES, 'description' => 'direct (prepaid balance), credit (invoiced by the month\'s spend), performance (no amount).'],
                    'paid_on' => ['type' => 'string', 'description' => 'add: the day the money was received, YYYY-MM-DD; today by default.'],
                    'period_start' => ['type' => 'string', 'description' => 'YYYY-MM-DD, or empty for the first day of spend.'],
                    'period_end' => ['type' => 'string', 'description' => 'YYYY-MM-DD, or empty for open-ended.'],
                    'platform_plan' => $plan,
                    'reference' => ['type' => 'string', 'description' => 'add: the transfer or invoice reference.'],
                    'note' => ['type' => 'string'],
                    'entry_id' => ['type' => 'string', 'description' => 'undo: the entry you showed the person (the one with can_undo).'],
                    'confirm_token' => ['type' => 'string', 'description' => 'From the first call, after the person approved this exact change.'],
                ], 'required' => ['project_id', 'action'], 'additionalProperties' => false],
            ],
        ];
    }

    /**
     * @param  array<string, mixed>  $arguments
     * @return array<string, mixed>
     */
    public function run(User $user, string $name, Project $project, array $arguments): array
    {
        try {
            return $name === self::ENTRIES ? $this->entries($project) : $this->change($user, $project, $arguments);
        } catch (ValidationException $e) {
            return ['error' => 'The change is not valid.', 'fields' => $e->errors()];
        } catch (HttpExceptionInterface $e) {
            return ['error' => $e->getMessage() !== '' ? $e->getMessage() : 'Refused.'];
        }
    }

    /** @return array<string, mixed> */
    private function entries(Project $project): array
    {
        $funding = $this->funding($project);
        if ($funding === null) {
            return ['project' => $project->name, 'has_budget' => false];
        }
        $this->refresher->refresh($funding);
        $entries = FundingPayment::query()->with('author:id,name')->where('project_id', $funding->project_id)->orderByDesc('seq')->limit(50)->get();
        $reversed = $entries->whereNotNull('reverses_id')->pluck('reverses_id')->flip();
        $latest = $this->ledger->latestUndoable((string) $funding->project_id)?->id;

        return ['project' => $project->name, 'has_budget' => true, 'currency' => 'SAR'] + $this->summary($funding) + [
            'entries' => $entries->map(static fn (FundingPayment $p): array => [
                'entry_id' => (string) $p->id, 'kind' => $p->kind, 'amount' => (float) $p->amount, 'currency' => $p->currency,
                'amount_sar' => (float) $p->amount_sar, 'paid_on' => $p->paid_on->toDateString(), 'reference' => $p->reference,
                'note' => $p->note, 'reason' => $p->reason, 'reversed' => $reversed->has($p->id), 'can_undo' => $p->id === $latest,
                'added_by' => $p->author?->name, 'added_at' => $p->created_at->toIso8601String(),
            ])->values()->all(),
        ];
    }

    /**
     * @param  array<string, mixed>  $arguments
     * @return array<string, mixed>
     */
    private function change(User $user, Project $project, array $arguments): array
    {
        $action = (string) ($arguments['action'] ?? '');
        if (! in_array($action, self::ACTIONS, true)) {
            return ['error' => 'action must be one of: '.implode(', ', self::ACTIONS).'.'];
        }
        $values = $this->values($action, $arguments);
        $funding = $this->funding($project);
        if ($action !== 'add' && $funding === null) {
            return ['error' => 'This project has no budget yet. Record one with action add.'];
        }
        $latest = $funding === null ? null : $this->ledger->latestUndoable((string) $project->getKey());
        if ($action === 'undo' && $latest === null) {
            return ['error' => 'There is no entry to undo.'];
        }
        if ($action === 'undo' && isset($values['entry_id']) && $values['entry_id'] !== (string) $latest?->id) {
            return ['error' => 'That entry is no longer the latest one. Read list_budget_entries again and show the person the entry that can be undone now.'];
        }
        $lastEntry = $funding === null ? null : FundingPayment::query()->where('project_id', $project->getKey())->orderByDesc('seq')->value('id');
        $token = hash_hmac('sha256', (string) json_encode([(string) $project->tenant_id, (string) $project->getKey(), $action, $values, $lastEntry], JSON_THROW_ON_ERROR), 'mcp-budget:'.(string) config('app.key'));

        $given = is_string($arguments['confirm_token'] ?? null) ? $arguments['confirm_token'] : '';
        if ($given === '') {
            return [
                'preview' => true,
                'project' => $project->name,
                'action' => $action,
                'will_record' => $this->describe($action, $values, $latest),
                'budget_now' => $funding === null ? ['has_budget' => false] : ['has_budget' => true, 'currency' => 'SAR'] + $this->summary($funding),
                'confirm_token' => $token,
                'next' => 'Nothing was recorded. Show the person will_record and budget_now; record it only when they approve, with the same values and this confirm_token.',
            ];
        }
        if (! hash_equals($token, $given)) {
            return ['error' => 'confirm_token does not match this change (a value differs, or the budget changed since). Call change_budget again without confirm_token and show the person the new preview.'];
        }

        $key = 'mcp:'.substr($token, 0, 40);
        $entry = match ($action) {
            'add' => ($this->add)($user, ['client_workspace_id' => $project->client_workspace_id, 'project_id' => $project->getKey(), 'idempotency_key' => $key] + $values)['payment'],
            'adjust' => $this->ledger->adjust($user, $funding, $values + ['idempotency_key' => $key]),
            'reallocate' => $this->ledger->reallocate($user, $funding, $values['platform_plan'] ?? null, $values['note'] ?? null, $key),
            default => $this->ledger->undo($user, $funding, (string) $latest?->id),
        };
        $after = $this->funding($project);
        $this->audit->log(action: 'mcp.budget.changed', entityType: FundingPayment::class, entityId: (string) $entry->id, after: [
            'action' => $action, 'token_id' => ConfineMcpTokens::tokenId($user),
        ]);

        return [
            'recorded' => true,
            'action' => $action,
            'entry_id' => (string) $entry->id,
            'budget' => $after === null ? null : ['currency' => 'SAR'] + $this->summary($after),
        ];
    }

    /**
     * The values one action takes, validated as the budgets page validates them, normalised so the token reads the same values
     * the record will.
     *
     * @param  array<string, mixed>  $in
     * @return array<string, mixed>
     *
     * @throws ValidationException
     */
    private function values(string $action, array $in): array
    {
        $today = Carbon::now('Asia/Riyadh');
        $rules = match ($action) {
            'add' => [
                'amount' => ['nullable', 'numeric', 'gte:0', 'max:1000000000', 'required_unless:payment_mode,credit,performance'],
                'currency' => ['nullable', 'string', 'size:3', 'alpha'],
                'payment_mode' => ['nullable', Rule::in(ProjectFunding::MODES)],
                'paid_on' => ['nullable', 'date', 'after_or_equal:'.$today->copy()->subYears(3)->toDateString(), 'before_or_equal:'.$today->copy()->addMonthNoOverflow()->startOfMonth()->toDateString()],
                'period_start' => ['nullable', 'date_format:Y-m-d'],
                'period_end' => ['nullable', 'date_format:Y-m-d', 'after_or_equal:period_start'],
                'reference' => ['nullable', 'string', 'max:120'],
                'note' => ['nullable', 'string', 'max:500'],
            ] + self::PLAN_RULES,
            'adjust' => [
                'amount' => ['sometimes', 'numeric', 'gte:0', 'max:1000000000'],
                'payment_mode' => ['sometimes', Rule::in(ProjectFunding::MODES)],
                'period_start' => ['sometimes', 'nullable', 'date_format:Y-m-d'],
                'period_end' => ['sometimes', 'nullable', 'date_format:Y-m-d'],
                'note' => ['sometimes', 'nullable', 'string', 'max:300'],
            ] + self::PLAN_RULES,
            'reallocate' => ['note' => ['nullable', 'string', 'max:300']] + self::PLAN_RULES,
            default => ['entry_id' => ['nullable', 'string', 'max:64']],
        };
        $keys = array_values(array_filter(array_keys($rules), static fn (string $k): bool => ! str_contains($k, '.')));
        $given = array_intersect_key($in, array_flip($keys));
        // An empty date reads as «open»: the period's own null.
        foreach (['period_start', 'period_end'] as $date) {
            if (array_key_exists($date, $given) && $given[$date] === '') {
                $given[$date] = null;
            }
        }
        $valid = Validator::make($given, $rules)->validate();
        if ($action === 'add') {
            $valid['paid_on'] = (string) ($valid['paid_on'] ?? $today->toDateString());
            $valid['currency'] = strtoupper((string) ($valid['currency'] ?? 'SAR'));
        }
        ksort($valid);

        return $valid;
    }

    /**
     * @param  array<string, mixed>  $values
     * @return array<string, mixed>
     */
    private function describe(string $action, array $values, ?FundingPayment $latest): array
    {
        if ($action === 'undo') {
            return ['undo_entry' => $latest === null ? null : [
                'entry_id' => (string) $latest->id, 'kind' => $latest->kind, 'amount' => (float) $latest->amount, 'currency' => $latest->currency,
                'paid_on' => $latest->paid_on->toDateString(), 'reference' => $latest->reference, 'note' => $latest->note,
            ]];
        }

        return $values;
    }

    /** @return array<string, mixed> */
    private function summary(ProjectFunding $funding): array
    {
        $b = $this->balance->of($funding);

        return array_intersect_key($b, array_flip(['status', 'approved', 'spent', 'remaining', 'tolerance', 'running', 'last_spend_day', 'run_out_date', 'period_end']))
            + ['payment_mode' => $funding->payment_mode, 'period_start' => $funding->starts_on?->toDateString(), 'platform_plan' => $funding->platform_plan];
    }

    private function funding(Project $project): ?ProjectFunding
    {
        return ProjectFunding::query()->where('project_id', $project->getKey())->whereNull('voided_at')->first();
    }
}
