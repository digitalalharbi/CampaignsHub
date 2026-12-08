<?php

declare(strict_types=1);

namespace App\Domains\Notifications\Internal\Observers;

use App\Domains\Funding\Models\FundingPayment;
use App\Domains\Funding\Services\ProjectBudgetReader;
use App\Domains\Funding\Support\FundingMoney;
use App\Domains\Integrations\Models\IntegrationSyncRun;
use App\Domains\Metrics\Models\SpendLimit;
use App\Domains\Notifications\Followup\AutoCloser;
use App\Domains\Notifications\Internal\BudgetArchiveReason;
use App\Domains\Notifications\Internal\InternalEvents;
use App\Domains\Projects\Models\Project;
use Illuminate\Support\Facades\Auth;
use Throwable;

/**
 * NOTIF-V2-INTERNAL-001 — «a budget or a limit was created / edited / renewed / deleted, by whom, before and after» and
 * «a project was created / archived» (spec §5), said by the model events so EVERY path that writes them is covered
 * (the API, the renewal wizard, an import, the e2e seeders) and no controller has to remember.
 *
 * Observers never throw into the write: the notification is a consequence, not a condition. After a budget or a sync
 * change the follow-up list is reconciled so a task closes the moment its reason is gone.
 */
final class BudgetAndProjectObservers
{
    public static function register(): void
    {
        FundingPayment::created(static fn (FundingPayment $p) => self::guard(static fn () => self::payment($p)));
        SpendLimit::created(static fn (SpendLimit $l) => self::guard(static fn () => self::limit($l, 'created')));
        SpendLimit::updated(static fn (SpendLimit $l) => self::guard(static function () use ($l): void {
            if ($l->wasChanged('active') && ! $l->active) {
                self::limit($l, 'deleted');
            } elseif ($l->wasChanged(['amount', 'starts_on', 'ends_on', 'thresholds'])) {
                self::limit($l, 'edited');
            }
        }));
        // A project made or archived by a PERSON is news; one a seeder or an import writes with nobody signed in is not.
        Project::created(static fn (Project $p) => self::guard(static function () use ($p): void {
            if (self::actor() === null) {
                return;
            }
            app(InternalEvents::class)->raise('project.created', (string) $p->tenant_id, (string) $p->getKey(), [], self::actor(), 'project', (string) $p->getKey());
        }));
        Project::updated(static fn (Project $p) => self::guard(static function () use ($p): void {
            if (self::actor() !== null && $p->wasChanged('status') && $p->status === 'archived') {
                app(InternalEvents::class)->raise('project.archived', (string) $p->tenant_id, (string) $p->getKey(), [], self::actor(), 'project', (string) $p->getKey());
            }
        }));
        IntegrationSyncRun::saved(static fn (IntegrationSyncRun $r) => self::guard(static function () use ($r): void {
            if ($r->status === 'success' && $r->project_id !== null) {
                app(AutoCloser::class)->reconcile((string) $r->tenant_id, (string) $r->project_id);
            }
        }));
    }

    /**
     * BUDGET-ADD-WORDING-001 — Owner 2026-12-01: «يوصل ايميل فلان عدل الميزانية وهو ما هو تعديل، إضافة». Putting money on a budget
     * is «أضاف», never «عدّل»: a top-up names the amount added and the REMAINING before and after it (what the reader acts on),
     * not the running total of every amount ever approved. «عُدّلت» is kept for a correction only, with its reason.
     */
    private static function payment(FundingPayment $p): void
    {
        $tenant = (string) $p->tenant_id;
        $project = (string) $p->project_id;
        $signed = (float) $p->amount_sar;
        $renewed = str_starts_with((string) $p->reference, 'renew-');
        $variant = match (true) {
            $renewed => 'renewed',
            $p->kind === 'initial' => 'created',
            $p->kind === 'top_up' => 'added',
            $p->kind === 'opening' => 'opening',
            $p->kind === 'refund' => 'refund',
            $p->kind === 'void' => 'deleted',
            default => 'edited',
        };
        // A period-only correction (amount 0, written by the system) is not news to anyone.
        if ($variant === 'edited' && abs($signed) < 0.005 && $p->created_by === null) {
            return;
        }
        $sar = static fn (float $v): string => FundingMoney::format($v, 'SAR', 0);
        // The remaining around the entry: stored on the entry when it was written; read live otherwise.
        if ($p->remaining_before !== null) {
            $before = (float) $p->remaining_before;
            $after = $p->remaining_after !== null ? (float) $p->remaining_after : $before + $signed;
        } else {
            $after = (float) (app(ProjectBudgetReader::class)->forProject($project)['remaining'] ?? 0);
            $before = $after - $signed;
        }

        $payload = [
            'variant' => $variant, 'before' => $sar($before), 'after' => $sar($after), 'amount' => $sar(abs($signed)),
            'before_sar' => round($before, 2), 'after_sar' => round($after, 2), 'amount_sar' => round(abs($signed), 2),
            'reference' => (string) ($p->reference ?? '—'), 'reason' => (string) ($p->reason ?? $p->note ?? '—'),
        ];
        // BUDGET-ARCHIVE-NOTICE-001 — «إيقاف وأرشفة»: the notice carries what the budget held when it stopped, and the kind of reason.
        if ($variant === 'deleted') {
            $approved = isset($p->meta['approved_before']) ? (float) $p->meta['approved_before'] : abs($signed);
            $payload += [
                'approved' => $sar($approved), 'spent' => $sar(max(0.0, $approved - $before)),
                'approved_sar' => round($approved, 2), 'spent_sar' => round(max(0.0, $approved - $before), 2),
                'reason_kind' => BudgetArchiveReason::kind((string) ($p->reason ?? $p->note ?? '')),
            ];
        }

        app(InternalEvents::class)->raise($renewed ? 'budget.renewed' : 'budget.changed', $tenant, $project, $payload, self::actor(), 'funding_payment', (string) $p->getKey());
        app(AutoCloser::class)->reconcile($tenant, $project);
    }

    private static function limit(SpendLimit $l, string $variant): void
    {
        $money = static fn (mixed $v): string => FundingMoney::format((float) $v, (string) $l->currency, 0);
        $before = $variant === 'edited' ? (float) $l->getOriginal('amount') : (float) $l->amount;

        app(InternalEvents::class)->raise('spend_limit.changed', (string) $l->tenant_id, (string) $l->project_id, [
            'variant' => $variant, 'before' => $money($before), 'after' => $money($l->amount),
        ], self::actor(), 'spend_limit', (string) $l->getKey(), $variant.':'.$l->updated_at?->timestamp);
    }

    private static function actor(): ?int
    {
        $id = Auth::id();

        return $id === null ? null : (int) $id;
    }

    private static function guard(callable $fn): void
    {
        try {
            $fn();
        } catch (Throwable $e) {
            report($e);
        }
    }
}
