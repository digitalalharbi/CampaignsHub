<?php

declare(strict_types=1);

namespace App\Domains\Alerts\Services;

use App\Domains\Alerts\Models\AlertEvent;
use App\Domains\Campaigns\Models\UnifiedCampaign;
use App\Domains\Notifications\Support\AlertEventText;

/**
 * ALERTS-ONE-PAGE-001 (Owner, 2026-12-21) — every row of the alerts ledger said in the reader's language.
 *
 * The page printed the English headline and sentence the engine stores («Campaign budget ran out … has spent 139% of its
 * budget»), beside Arabic chips. This adds to each row, without touching the stored event:
 *
 *  - `said`           the same words the alert mail and the task already use ({@see AlertEventText}), in Arabic and English:
 *                     the headline with its platform named, the detail, the numbers, ONE required action, and where it is;
 *  - `campaign_name`  the campaign the event is about, read for the whole page in one query;
 *  - `platforms`      the platform(s) it is about: the event's own provider, else its campaign's.
 *
 * Nothing is recomputed: every number is one the rule wrote into the event. A type the composer has no words for keeps
 * `said` null, so the page falls back to what it showed before rather than to «فيه تنبيه جديد».
 */
final class AlertEventRows
{
    /**
     * @param  list<AlertEvent>  $events
     * @return list<AlertEvent>
     */
    public static function said(array $events): array
    {
        $ids = [];
        foreach ($events as $e) {
            if ($e->entity_type === UnifiedCampaign::class && (string) $e->entity_id !== '') {
                $ids[(string) $e->entity_id] = true;
            }
        }
        $campaigns = $ids === []
            ? collect()
            : UnifiedCampaign::query()->whereIn('id', array_keys($ids))->get(['id', 'name', 'platforms'])->keyBy(fn ($c): string => (string) $c->id);

        $generic = [
            'ar' => (string) (self::compose('', [], '', true)['title'] ?? ''),
            'en' => (string) (self::compose('', [], '', false)['title'] ?? ''),
        ];

        foreach ($events as $e) {
            $campaign = $e->entity_type === UnifiedCampaign::class ? $campaigns->get((string) $e->entity_id) : null;
            $ctx = (array) $e->context;
            $provider = is_string($ctx['provider'] ?? null) && $ctx['provider'] !== '' ? [(string) $ctx['provider']] : [];
            $platforms = $provider !== [] ? $provider : array_values(array_unique(array_filter((array) ($campaign?->platforms ?? []), 'is_string')));
            if ($provider === [] && ! isset($ctx['card']) && count($platforms) === 1) {
                $ctx['provider'] = $platforms[0];
            }

            $said = [];
            foreach (['ar' => true, 'en' => false] as $key => $ar) {
                $c = self::compose((string) $e->type, $ctx, $e->project_id !== null ? (string) $e->project_id : '', $ar, (string) $e->severity, (string) $e->getKey());
                $title = trim((string) ($c['title'] ?? ''));
                if ($title === '' || $title === $generic[$key]) {
                    $said = [];

                    break;
                }
                $said[$key] = [
                    'title' => $title,
                    'detail' => trim((string) ($c['detail'] ?? '')),
                    'numbers' => trim((string) ($c['numbers'] ?? '')),
                    'action' => trim((string) ($c['action'] ?? '')),
                    'where' => trim((string) ($c['context'] ?? '')),
                ];
            }

            $e->setAttribute('said', $said === [] ? null : $said);
            $e->setAttribute('campaign_name', $campaign !== null ? (string) $campaign->name : (is_string($ctx['card']['campaign'] ?? null) ? (string) $ctx['card']['campaign'] : null));
            $e->setAttribute('platforms', $platforms);
        }

        return $events;
    }

    /**
     * The composer, asked without its own campaign lookup (`entity_type` empty): the page already read the campaigns once.
     *
     * @param  array<string, mixed>  $ctx
     * @return array<string, mixed>
     */
    private static function compose(string $type, array $ctx, string $projectId, bool $ar, string $severity = 'info', string $id = ''): array
    {
        return AlertEventText::compose([
            'rule_type' => $type, 'severity' => $severity, 'context' => $ctx,
            'project_id' => $projectId, 'project_name' => '',
            'entity_type' => '', 'entity_id' => '', 'event_id' => $id, 'triggered_at' => '',
        ], $ar);
    }
}
