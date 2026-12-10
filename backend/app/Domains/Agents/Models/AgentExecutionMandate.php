<?php

declare(strict_types=1);

namespace App\Domains\Agents\Models;

use App\Domains\Tenancy\Models\Concerns\BelongsToTenant;
use App\Domains\Tenancy\Models\Concerns\HasUuidKey;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Carbon;

/**
 * MANDATE-009 — an owner's standing authorisation for one project. Active while not revoked and not past `expires_at`.
 * It never reaches beyond its project, its listed actions, its platforms, its daily count or the rules every proposal
 * still has to pass (`ProposalRules`); it only replaces the person who would press «approve».
 */
final class AgentExecutionMandate extends Model
{
    use BelongsToTenant;
    use HasUuidKey;

    /** The longest a mandate may run before its owner has to look at it again. */
    public const MAX_DAYS = 90;

    protected $table = 'agent_execution_mandates';

    protected $fillable = [
        'tenant_id', 'project_id', 'granted_by', 'granted_at', 'expires_at', 'actions', 'providers',
        'max_increase_percent', 'max_ops_per_day', 'note', 'revoked_at', 'revoked_by', 'continuous', 'continuous_every_days',
    ];

    protected $casts = [
        'granted_at' => 'datetime', 'expires_at' => 'datetime', 'revoked_at' => 'datetime',
        'actions' => 'array', 'providers' => 'array', 'max_increase_percent' => 'float', 'max_ops_per_day' => 'integer',
        'continuous' => 'boolean', 'continuous_every_days' => 'integer',
    ];

    public static function activeFor(string $projectId): ?self
    {
        return self::withoutGlobalScopes()->where('project_id', $projectId)
            ->whereNull('revoked_at')->where('expires_at', '>', Carbon::now())
            ->latest('granted_at')->first();
    }

    public function covers(string $action, string $provider): bool
    {
        $providers = $this->providers;

        return in_array($action, (array) $this->actions, true)
            && ($providers === null || $providers === [] || in_array($provider, (array) $providers, true));
    }

    /** What this mandate has already carried out today (the note every automatic run leaves). */
    public function usedToday(): int
    {
        return ActionProposal::withoutGlobalScopes()->where('project_id', $this->project_id)
            ->where('decision_note', 'like', 'auto: mandate '.$this->getKey().'%')
            ->where('decided_at', '>=', Carbon::now()->startOfDay())->count();
    }
}
