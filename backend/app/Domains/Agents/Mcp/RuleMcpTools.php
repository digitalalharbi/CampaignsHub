<?php

declare(strict_types=1);

namespace App\Domains\Agents\Mcp;

use App\Domains\Audit\AuditLogger;
use App\Domains\Automation\Models\AutomationRule;
use App\Domains\Automation\Support\RuleInput;
use App\Domains\Automation\Support\RuleSchedule;
use App\Domains\Projects\Models\Project;
use App\Models\User;
use Illuminate\Validation\ValidationException;

/**
 * MCP-RULES-001 — create, edit and switch automation rules from the conversation.
 *
 * It is the rules page's own door: the same `RuleInput` validation, the same «may this person ask for this change» answer
 * (`RuleInput::denial`), the same next-run and the same audit rows. Offered only to a token made with the explicit
 * `mcp:rules` ability; a read-only token and every OAuth connection never list it. A rule saved here that acts on its own
 * (mode auto) still needs the person's `ai.manage`, and what it files still waits for a person unless an autonomy grant exists.
 */
final class RuleMcpTools
{
    public const SAVE = 'save_rule';

    public const SWITCH = 'set_rule_enabled';

    public function __construct(private readonly AuditLogger $audit) {}

    /** @return list<array<string, mixed>> */
    public static function specs(): array
    {
        $project = ['type' => 'string', 'description' => 'From list_projects.'];

        return [
            [
                'name' => self::SAVE,
                'description' => 'Create an automation rule, or change one when rule_id is given, exactly as the automation page does: same fields, same checks. Read list_automation_rules first so a new rule does not repeat an existing one, and show the person the full rule before saving it. A rule that acts on its own (mode auto) needs the person\'s automation permission, and what it files still waits for a person unless the project has an autonomy grant. Needs name, level, scope, logic, conditions, action, schedule as in list_automation_rules.',
                'inputSchema' => ['type' => 'object', 'properties' => [
                    'project_id' => $project,
                    'rule_id' => ['type' => 'string', 'description' => 'Leave out to create; give it to change that rule.'],
                    'rule' => ['type' => 'object', 'description' => 'The whole rule, in the shape list_automation_rules returns it (without id, last_run_at and next_run_at).'],
                ], 'required' => ['project_id', 'rule'], 'additionalProperties' => false],
            ],
            [
                'name' => self::SWITCH,
                'description' => 'Switch ONE automation rule on or off. Only when the person asked for it in this conversation.',
                'inputSchema' => ['type' => 'object', 'properties' => [
                    'project_id' => $project,
                    'rule_id' => ['type' => 'string', 'description' => 'From list_automation_rules.'],
                    'enabled' => ['type' => 'boolean'],
                ], 'required' => ['project_id', 'rule_id', 'enabled'], 'additionalProperties' => false],
            ],
        ];
    }

    public static function handles(string $name): bool
    {
        return $name === self::SAVE || $name === self::SWITCH;
    }

    /**
     * @param  array<string, mixed>  $arguments
     * @return array<string, mixed>
     */
    public function run(User $user, string $name, Project $project, array $arguments): array
    {
        return $name === self::SAVE ? $this->save($user, $project, $arguments) : $this->switch($user, $project, $arguments);
    }

    /**
     * @param  array<string, mixed>  $arguments
     * @return array<string, mixed>
     */
    private function save(User $user, Project $project, array $arguments): array
    {
        $rule = is_array($arguments['rule'] ?? null) ? $arguments['rule'] : null;
        if ($rule === null) {
            return ['error' => 'rule is required.'];
        }
        $existing = null;
        if (is_string($arguments['rule_id'] ?? null) && $arguments['rule_id'] !== '') {
            $existing = AutomationRule::query()->where('project_id', $project->getKey())->find($arguments['rule_id']);
            if ($existing === null) {
                return ['error' => 'No such rule in this project. Call list_automation_rules.'];
            }
        }
        try {
            $data = RuleInput::validate($rule);
        } catch (ValidationException $e) {
            return ['error' => 'The rule is not valid.', 'fields' => $e->errors()];
        }
        $denied = RuleInput::denial($user, $data);
        if ($denied !== null) {
            return ['error' => $denied];
        }

        $before = $existing === null ? null : $this->audited($existing);
        $row = $existing ?? new AutomationRule;
        $row->forceFill($data + ['project_id' => $project->getKey(), 'updated_by' => $user->getKey()] + ($existing === null ? ['created_by' => $user->getKey()] : []));
        $row->next_run_at = $row->enabled ? RuleSchedule::next($row) : null;
        $row->save();
        $this->audit->log(action: $existing === null ? 'automation.rule.created' : 'automation.rule.updated', entityType: AutomationRule::class, entityId: (string) $row->getKey(), before: $before, after: $this->audited($row));

        return ['saved' => $existing === null ? 'created' : 'updated', 'rule' => ['id' => (string) $row->getKey()] + $this->audited($row) + ['next_run_at' => $row->next_run_at?->toIso8601String()]];
    }

    /**
     * @param  array<string, mixed>  $arguments
     * @return array<string, mixed>
     */
    private function switch(User $user, Project $project, array $arguments): array
    {
        if (! is_bool($arguments['enabled'] ?? null)) {
            return ['error' => 'enabled must be true or false.'];
        }
        $row = AutomationRule::query()->where('project_id', $project->getKey())->find((string) ($arguments['rule_id'] ?? ''));
        if ($row === null) {
            return ['error' => 'No such rule in this project. Call list_automation_rules.'];
        }
        $denied = RuleInput::denial($user, $this->audited($row));
        if ($denied !== null) {
            return ['error' => $denied];
        }
        $enabled = $arguments['enabled'];
        $row->forceFill(['enabled' => $enabled, 'next_run_at' => $enabled ? RuleSchedule::next($row) : null, 'updated_by' => $user->getKey()])->save();
        $this->audit->log(action: $enabled ? 'automation.rule.enabled' : 'automation.rule.disabled', entityType: AutomationRule::class, entityId: (string) $row->getKey());

        return ['rule' => ['id' => (string) $row->getKey(), 'name' => $row->name, 'enabled' => $row->enabled, 'next_run_at' => $row->next_run_at?->toIso8601String()]];
    }

    /** @return array<string, mixed> */
    private function audited(AutomationRule $r): array
    {
        return [
            'name' => $r->name, 'enabled' => $r->enabled, 'mode' => $r->mode, 'level' => $r->level, 'scope' => $r->scope ?? (object) [], 'logic' => $r->logic,
            'conditions' => $r->conditions, 'action' => $r->action, 'schedule' => $r->schedule, 'cooldown_hours' => $r->cooldown_hours, 'min_spend' => $r->min_spend, 'currency' => $r->currency,
        ];
    }
}
