<?php

declare(strict_types=1);

namespace App\Domains\Notifications\Engine\Content;

use App\Domains\Notifications\Engine\Contracts\EventRegistry;
use App\Domains\Notifications\Engine\Contracts\MessageComposer;
use App\Domains\Notifications\Engine\Data\Delivery;
use App\Domains\Notifications\Engine\Enums\Priority;
use App\Domains\Notifications\Engine\Enums\RecipientKind;
use App\Domains\Notifications\Internal\BudgetArchiveReason;
use App\Domains\Notifications\Internal\BudgetGroupMerge;
use App\Domains\Notifications\Internal\EngineKinds;
use App\Domains\Notifications\Support\MailDesign;
use App\Domains\Notifications\Support\MailLinkContext;
use App\Domains\Notifications\Support\MailLinks;
use App\Domains\Projects\Access\ProjectAbilities;
use App\Domains\Projects\Access\ProjectCapability;
use App\Models\User;
use App\Support\ApprovedNotes;
use Illuminate\Support\Carbon;

/**
 * The engine's own words for a delivery: the catalog title and body in the recipient's language, with the project and
 * workspace named, drawn as a card with its next step and one button to its page (ENGINE-MAIL-VISUAL-001). Internal messages only — it is NOT external-ready, so the sender
 * never mails an external recipient with it (the §11 design replaces it for the external scope).
 */
final class CatalogMessageComposer implements MessageComposer
{
    public function __construct(private readonly EventRegistry $events) {}

    public function compose(Delivery $delivery): ComposedMessage
    {
        $locale = $delivery->recipient->locale;
        $event = $this->events->get($delivery->eventKey);
        // NOTIFY-CLIENT-PROJECT-001 — Owner 2026-12-16: every notice names the client AND the project it is about («العميل — المشروع»),
        // once when both are the same name. Only the words change: the payload's own `project_name` stays the project's.
        $project = self::scope((string) ($delivery->payload['client_name'] ?? ''), (string) ($delivery->payload['project_name'] ?? ''));
        $workspace = (string) ($delivery->payload['workspace_name'] ?? '');
        $replace = array_merge(
            array_filter($delivery->payload, static fn ($v): bool => is_scalar($v)),
            ['project' => $project, 'workspace' => $workspace],
        );
        if (isset($replace['reason']) && $delivery->eventKey === 'budget.changed') {
            $replace['reason'] = BudgetGroupMerge::reason((string) $replace['reason'], $locale);
        }

        $title = $event === null ? $delivery->eventKey : $this->text($event->textKey($delivery->scope, 'title'), $delivery, $replace, $locale);
        $body = $event === null ? '' : $this->text($event->textKey($delivery->scope, 'body'), $delivery, $replace, $locale);
        if ($delivery->groupCount > 1) {
            $body .= $locale === 'ar' ? " ({$delivery->groupCount} حالات)" : " ({$delivery->groupCount} items)";
        }

        $context = trim($project.($project !== '' && $workspace !== '' ? ' — ' : '').$workspace);
        // MAIL-SUBJECT — no «|» in a subject (rules §1, MAIL-NOTES-001): «الهاجري — SMARTCODE — مشروع نشط بلا ميزانية للفترة».
        $subject = $context === '' ? $title : $context.' — '.$title;
        $ar = $locale === 'ar';

        /*
         * ENGINE-MAIL-VISUAL-001 — Owner 2026-11-28: «مشروع نشط بلا ميزانية للفترة» arrived as three lines of text and a reference
         * number, with no way to the budgets. Every engine email is now a card in the approved notification style: a status ring
         * in the event's severity with its window, the sentence, the project and workspace as chips, the next step and WHO takes
         * it, and ONE button to the exact page the event is about (`EngineKinds::path()`), in the recipient's own portal and
         * workspace — only where the recipient may open it. The reference number stays in the message headers (`X-CH-Reference`)
         * and the delivery log for support; a reader has nothing to do with it, so it is no longer printed.
         */
        $url = $this->link($delivery);
        $step = $this->text('notifications_v2.events.'.str_replace('.', '_', $delivery->eventKey).'.'.$delivery->scope->value.'.step', $delivery, $replace, $locale);
        $step = str_ends_with($step, '.step') ? '' : $step;
        $action = $url === null ? '' : $this->text('notifications_v2.events.'.str_replace('.', '_', $delivery->eventKey).'.'.$delivery->scope->value.'.action', $delivery, $replace, $locale);
        $action = $url === null ? '' : (str_ends_with($action, '.action') ? ($ar ? 'افتح في كامبينز هب' : 'Open in CampaignsHub') : $action);
        $state = match ($delivery->priority) {
            Priority::Critical => 'bad',
            Priority::Important => 'watch',
            default => 'ok',
        };

        // BUDGET-ARCHIVE-NOTICE-001 — a stopped-and-archived budget is drawn with its reason as a chip, the note as a quote and the
        // three figures it held; the chip's tone sets the card's severity. Every other event is untouched.
        $archive = $this->archive($delivery, $replace, $locale);
        if ($archive !== null) {
            $state = $archive['state'];
        }

        // FOLLOWUP-BRIEF-VISUAL-001 — the morning brief carries its sections: it is drawn as the page's charts, not one sentence.
        $brief = $delivery->eventKey === 'followup.morning_brief' && is_array($delivery->payload['brief'] ?? null) ? $delivery->payload['brief'] : null;
        $html = $brief !== null
            ? view('mail.followup-brief', [
                's' => $brief, 'counts' => (array) ($delivery->payload['counts'] ?? []),
                'date' => (string) ($delivery->payload['brief_date'] ?? Carbon::now('Asia/Riyadh')->toDateString()),
                'url' => $url, 'action' => $url === null ? '' : ($ar ? 'افتح المتابعة' : 'Open follow-up'), 'workspace' => $workspace, 'ar' => $ar,
                'dir' => $ar ? 'rtl' : 'ltr', 'startSide' => $ar ? 'right' : 'left', 'font' => MailDesign::font($ar),
                'kinds' => (array) __('notifications_v2.followup.kinds', [], $locale),
            ])->render()
            : view('mail.engine-event', [
                'title' => $title, 'body' => $body, 'project' => $project, 'workspace' => $workspace, 'step' => $step,
                'url' => $url, 'action' => $action, 'state' => $state, 'ar' => $ar,
                'dir' => $ar ? 'rtl' : 'ltr', 'startSide' => $ar ? 'right' : 'left', 'font' => MailDesign::font($ar),
                'window' => $this->window($delivery, $ar), 'archive' => $archive,
            ])->render();

        return new ComposedMessage(
            subject: mb_substr($subject, 0, 150),
            title: $title,
            body: $body,
            html: $html,
            text: implode("\n\n", array_filter([$title, $body, $context, $step, $url !== null ? $action.': '.$url : ''], static fn (string $l): bool => $l !== '')),
            // The in-app and push surfaces keep the producer's own portal-relative page; only the email button is absolute.
            url: isset($delivery->payload['url']) ? (string) $delivery->payload['url'] : null,
        );
    }

    /** «العميل — المشروع»; one name when they are the same, the one that exists when the other is empty. */
    public static function scope(string $client, string $project): string
    {
        $client = trim($client);
        $project = trim($project);
        if ($client === '' || mb_strtolower($client) === mb_strtolower($project)) {
            return $project;
        }

        return $project === '' ? $client : $client.' — '.$project;
    }

    /**
     * The page the event is about, in the recipient's portal and workspace — or null when nobody may follow it (an external
     * recipient, or a member who may not open that page of this project).
     */
    private function link(Delivery $delivery): ?string
    {
        if ($delivery->recipient->kind !== RecipientKind::User || $delivery->recipient->userId === null) {
            return null;
        }
        // The producer's own page when it named one (e.g. the morning brief's day), otherwise the event's page.
        $named = isset($delivery->payload['url']) && is_string($delivery->payload['url']) && str_starts_with($delivery->payload['url'], '/') ? $delivery->payload['url'] : null;
        $path = $named ?? EngineKinds::path($delivery->eventKey, $delivery->projectId);
        if ($path === null) {
            return null;
        }
        $capability = match (EngineKinds::group($delivery->eventKey)) {
            'budget' => ProjectCapability::BUDGET_VIEW,
            'sync' => ProjectCapability::INTEGRATIONS_MANAGE,
            'performance' => ProjectCapability::CAMPAIGNS_VIEW,
            default => null,
        };
        if ($capability !== null && $delivery->projectId !== null) {
            $user = User::query()->find($delivery->recipient->userId);
            if ($user === null || ! app(ProjectAbilities::class)->allows($user, $delivery->projectId, $capability)) {
                return null;
            }
        }

        return MailLinks::to(MailLinkContext::pathFor($delivery->recipient->userId, $delivery->tenantId, $path));
    }

    /**
     * @param  array<string, mixed>  $replace
     * @return array{kind: string, chip: string, chipBg: string, chipInk: string, lead: string, note: string, noteLabel: string, figures: list<array{label: string, value: string}>, notes: string, state: string}|null
     */
    private function archive(Delivery $delivery, array $replace, string $locale): ?array
    {
        if ($delivery->eventKey !== 'budget.changed' || ($delivery->payload['variant'] ?? null) !== 'deleted') {
            return null;
        }
        $raw = (string) ($delivery->payload['reason'] ?? '');
        $kind = BudgetArchiveReason::kind($raw);
        [$bg, $ink] = BudgetArchiveReason::colors($kind);
        $figures = [];
        foreach (['remaining' => 'before', 'approved' => 'approved', 'spent' => 'spent'] as $label => $key) {
            if (isset($delivery->payload[$key]) && is_scalar($delivery->payload[$key]) && (string) $delivery->payload[$key] !== '') {
                $figures[] = ['label' => (string) __('notifications_v2.archive.'.$label, [], $locale), 'value' => (string) $delivery->payload[$key]];
            }
        }
        $note = BudgetGroupMerge::reason($raw, $locale);

        return [
            'kind' => $kind,
            'chip' => (string) __('notifications_v2.archive.kinds.'.$kind, [], $locale),
            'chipBg' => $bg, 'chipInk' => $ink,
            'lead' => $this->text('notifications_v2.events.budget_changed.internal.lead', $delivery, $replace, $locale),
            'note' => BudgetArchiveReason::isOnlyPreset($raw) || $note === '—' ? '' : $note,
            'noteLabel' => (string) __('notifications_v2.archive.note', [], $locale),
            'figures' => $figures,
            // Approved notes §3 (docs/rules/approved-notes.md): money figures in a budget mail carry the one approved sentence.
            'notes' => $figures === [] ? '' : ApprovedNotes::notAccounting($locale),
            'state' => BudgetArchiveReason::state($kind),
        ];
    }

    /** The window the fact was read over, for the ring's timeline: the budget rule reads the last 7 days. */
    private function window(Delivery $delivery, bool $ar): ?array
    {
        if (EngineKinds::group($delivery->eventKey) !== 'budget') {
            return null;
        }

        return ['from' => $ar ? 'آخر 7 أيام' : 'Last 7 days', 'to' => ($ar ? 'اليوم ' : 'Today ').Carbon::now('Asia/Riyadh')->format('j/n')];
    }

    /**
     * NOTIF-V2-INTERNAL-001 — an event may carry a `variant` («created», «edited», «renewed», «deleted»): its own sentence is
     * `<key>_<variant>` and the plain key is the fallback, so one catalog event tells four different facts truthfully.
     *
     * @param  array<string, mixed>  $replace
     */
    private function text(string $key, Delivery $delivery, array $replace, string $locale): string
    {
        $variant = $delivery->payload['variant'] ?? null;
        if (is_string($variant) && $variant !== '') {
            $specific = $key.'_'.$variant;
            $found = (string) __($specific, $replace, $locale);
            if ($found !== $specific) {
                return $found;
            }
        }

        return (string) __($key, $replace, $locale);
    }
}
