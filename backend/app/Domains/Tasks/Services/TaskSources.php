<?php

declare(strict_types=1);

namespace App\Domains\Tasks\Services;

use App\Domains\Alerts\Models\AlertEvent;
use App\Domains\Campaigns\Models\UnifiedCampaign;
use App\Domains\Delivery\Models\DeliveryPack;
use App\Domains\Delivery\Services\DeliveryTasks;
use App\Domains\Notifications\Support\AlertEventText;
use App\Domains\Tasks\Models\Task;
use App\Models\User;
use App\Support\PeriodLabel;

/**
 * OPS-LINK-001 — what each task came from and who holds it, for a whole page of tasks in a fixed number of queries.
 *
 * The source is read from what is STORED, never guessed from a title: the alert event that recorded this task's id
 * (an alert rule with «create a task» opened it), else the `meta.source` the creating code wrote, else «manual». The
 * alert lookup is bound to the task's own tenant, so a task can only ever point at its own workspace's alert.
 */
final class TaskSources
{
    /** @param  iterable<Task>  $tasks */
    public static function attach(iterable $tasks): void
    {
        $list = [];
        foreach ($tasks as $task) {
            $list[] = $task;
        }
        if ($list === []) {
            return;
        }

        $ids = array_map(static fn (Task $t): string => (string) $t->getKey(), $list);
        $tenantId = (string) $list[0]->tenant_id;

        $events = AlertEvent::withoutGlobalScopes()
            ->where('tenant_id', $tenantId)
            ->whereIn('task_id', $ids)
            ->get(['id', 'task_id', 'rule_id', 'project_id', 'type', 'severity', 'status', 'context', 'entity_type', 'entity_id'])
            ->keyBy(fn (AlertEvent $e): string => (string) $e->task_id);

        $packIds = array_values(array_filter(array_map(static function (Task $t): ?string {
            $meta = (array) ($t->meta ?? []);

            return ($meta['source'] ?? null) === DeliveryTasks::SOURCE && is_string($meta['delivery_pack_id'] ?? null) ? $meta['delivery_pack_id'] : null;
        }, $list)));
        $packs = $packIds === [] ? collect() : DeliveryPack::withoutGlobalScopes()
            ->where('tenant_id', $tenantId)
            ->whereIn('id', $packIds)
            ->get(['id', 'client_workspace_id', 'status', 'period_start', 'period_end'])
            ->keyBy(fn (DeliveryPack $p): string => (string) $p->getKey());

        $userIds = array_values(array_unique(array_filter(array_merge(
            array_map(static fn (Task $t) => $t->assignee_id, $list),
            array_map(static fn (Task $t) => $t->created_by, $list),
        ))));
        $names = $userIds === [] ? collect() : User::query()->whereIn('id', $userIds)->pluck('name', 'id');

        $ar = app()->getLocale() !== 'en';
        // The platform an alert's campaign runs on, for its headline — one query for the page, never one per task.
        $campaignIds = $events->filter(fn (AlertEvent $e): bool => $e->entity_type === UnifiedCampaign::class && $e->entity_id !== null)
            ->map(fn (AlertEvent $e): string => (string) $e->entity_id)->unique()->values()->all();
        $platforms = $campaignIds === [] ? collect() : UnifiedCampaign::withoutGlobalScopes()
            ->where('tenant_id', $tenantId)->whereIn('id', $campaignIds)->get(['id', 'platforms'])
            ->mapWithKeys(fn (UnifiedCampaign $c): array => [(string) $c->id => array_values(array_filter((array) $c->platforms, 'is_string'))]);

        foreach ($list as $task) {
            $event = $events->get((string) $task->getKey());
            $meta = (array) ($task->meta ?? []);
            $said = $event !== null ? self::said($event, $ar, (array) ($platforms->get((string) $event->entity_id) ?? [])) : null;
            if ($said !== null) {
                $ctx = (array) $event->context;
                // OPS-V2-TASKS-AR-001 — what the alert wrote is said in the reader's language; a title a person rewrote stays theirs.
                if ($task->title === ($ctx['title'] ?? null)) {
                    $task->setAttribute('said_title', $said['title']);
                }
                if ($task->description === ($ctx['message'] ?? null)) {
                    $task->setAttribute('said_description', $said['detail']);
                }
            }

            $task->setAttribute('source_link', match (true) {
                $event !== null => [
                    'kind' => 'alert',
                    'id' => (string) $event->getKey(),
                    'title' => $said['title'] ?? (string) (((array) $event->context)['title'] ?? $event->type),
                    'severity' => $event->severity,
                    'status' => $event->status,
                ],
                ($pack = $packs->get((string) ($meta['delivery_pack_id'] ?? ''))) !== null => [
                    'kind' => 'delivery',
                    'id' => (string) $pack->getKey(),
                    'client_workspace_id' => (string) $pack->client_workspace_id,
                    'status' => $pack->status,
                    'period' => PeriodLabel::range($pack->period_start, $pack->period_end, 'ar'),
                ],
                isset($meta['source']) && is_string($meta['source']) => ['kind' => $meta['source']],
                default => ['kind' => 'manual'],
            });
            $task->setAttribute('assignee_name', $task->assignee_id === null ? null : ($names[$task->assignee_id] ?? null));
            $task->setAttribute('created_by_name', $task->created_by === null ? null : ($names[$task->created_by] ?? null));
        }
    }

    /**
     * OPS-V2-TASKS-AR-001 (Owner, 2026-12-21: «المهام ما زالت باللغة الإنجليزية») — the alert engine stores an English
     * headline («Campaign budget ran out») and a task it opens copied it. The bell and the mail already say the same event
     * through `AlertEventText`, from the event's STRUCTURED context, never its stored sentence; the task now reads the
     * same words. The campaign's platform is read for the whole page at once and handed in as the event's provider.
     *
     * @param  list<string>  $platforms
     * @return array{title: string, detail: string}|null
     */
    private static function said(AlertEvent $event, bool $ar, array $platforms): ?array
    {
        $ctx = (array) $event->context;
        if (! isset($ctx['provider']) && ! isset($ctx['card']) && count($platforms) === 1) {
            $ctx['provider'] = $platforms[0];
        }
        $c = AlertEventText::compose([
            'rule_type' => (string) $event->type, 'severity' => (string) $event->severity, 'context' => $ctx,
            'project_id' => $event->project_id !== null ? (string) $event->project_id : '', 'project_name' => '',
            'entity_type' => '', 'entity_id' => '', 'event_id' => (string) $event->getKey(), 'triggered_at' => '',
        ], $ar);
        $title = trim((string) ($c['title'] ?? ''));
        // A type the composer has no words for reads «فيه تنبيه جديد»: the stored, specific headline says more, so it stays.
        $generic = AlertEventText::compose(['rule_type' => '', 'severity' => 'info', 'context' => [], 'project_id' => '', 'project_name' => '',
            'entity_type' => '', 'entity_id' => '', 'event_id' => '', 'triggered_at' => ''], $ar)['title'] ?? null;
        if ($title === '' || $title === $generic) {
            return null;
        }
        $detail = trim(implode(' ', array_filter([(string) ($c['detail'] ?? ''), (string) ($c['numbers'] ?? '')], static fn (string $p): bool => $p !== '')));

        return ['title' => $title, 'detail' => $detail !== '' ? $detail : $title];
    }
}
