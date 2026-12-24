<?php

declare(strict_types=1);

namespace App\Domains\Automation\Support;

use App\Domains\Access\Support\WorkspaceRolePresets;
use App\Domains\Automation\Models\AutomationRule;
use App\Domains\Projects\Models\Project;
use Illuminate\Support\Facades\DB;

/**
 * OPS-V2-RULE-NOTIFY-001 — «يُبلَّغ» of the approved rule builder: who a rule tells about what it found and what it did. Three
 * choices, as the design draws them: the person who set the rule, the project's managers and finance. A rule saved before this
 * choice existed tells the person who set it, as it always did.
 *
 * This names the candidates only. Every notice still passes the dispatcher's own doors: a person outside the project's reach
 * is never told (NOTIFY-REACH-GATE-001), and a figure of money never reaches a member whose membership withholds money.
 */
final class RuleAudience
{
    /** The person who set the rule, the project's managers, finance. */
    public const WHO = ['me', 'pm', 'finance'];

    /** @return list<string> the choices this rule carries; none chosen means the person who set it */
    public static function who(AutomationRule $rule): array
    {
        $who = $rule->action['notify'] ?? null;
        $chosen = is_array($who) ? array_values(array_intersect(self::WHO, array_map('strval', $who))) : [];

        return $chosen === [] ? ['me'] : $chosen;
    }

    /** @return list<int> the members this rule tells, each an active member of the rule's workspace */
    public function users(AutomationRule $rule): array
    {
        $who = self::who($rule);
        $tenant = (string) $rule->tenant_id;
        $ids = [];

        if (in_array('me', $who, true) && $rule->created_by !== null) {
            $ids[] = (int) $rule->created_by;
        }
        if (in_array('pm', $who, true)) {
            $manager = Project::withoutGlobalScopes()->whereKey($rule->project_id)->value('account_manager_id');
            if ($manager !== null) {
                $ids[] = (int) $manager;
            }
            // Every holder of «مدير مشروع», or a role the workspace started from it; reach keeps only this project's own.
            array_push($ids, ...$this->holders($tenant, fn ($q) => $q->where('r.slug', WorkspaceRolePresets::PROJECT_MANAGER)
                ->orWhere('r.based_on', WorkspaceRolePresets::PROJECT_MANAGER)));
        }
        if (in_array('finance', $who, true)) {
            $finance = DB::table('role_user as ru')
                ->join('roles as r', 'r.id', '=', 'ru.role_id')
                ->join('permission_role as pr', 'pr.role_id', '=', 'r.id')
                ->join('permissions as p', 'p.id', '=', 'pr.permission_id')
                ->where('p.key', 'funding.manage')
                ->where(fn ($q) => $q->where('r.tenant_id', $tenant)->orWhereNull('r.tenant_id'))
                ->pluck('ru.user_id')->map(fn ($i) => (int) $i)->all();
            // A member given finance on their own is a finance reader too; one denied it is not.
            $overrides = DB::table('member_access_overrides')->where('tenant_id', $tenant)->where('permission_key', 'funding.manage')->get(['user_id', 'effect']);
            $finance = array_merge($finance, $overrides->where('effect', 'allow')->pluck('user_id')->map(fn ($i) => (int) $i)->all());
            array_push($ids, ...array_diff($finance, $overrides->where('effect', 'deny')->pluck('user_id')->map(fn ($i) => (int) $i)->all()));
        }

        $ids = array_values(array_unique($ids));
        if ($ids === []) {
            return [];
        }

        return DB::table('memberships')->where('tenant_id', $tenant)->where('status', 'active')->whereIn('user_id', $ids)
            ->pluck('user_id')->map(fn ($i) => (int) $i)->unique()->sort()->values()->all();
    }

    /** @return list<int> */
    private function holders(string $tenant, \Closure $roles): array
    {
        return DB::table('role_user as ru')
            ->join('roles as r', 'r.id', '=', 'ru.role_id')
            ->where($roles)
            ->where(fn ($q) => $q->where('r.tenant_id', $tenant)->orWhereNull('r.tenant_id'))
            ->pluck('ru.user_id')->map(fn ($i) => (int) $i)->all();
    }
}
