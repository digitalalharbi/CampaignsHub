<?php

declare(strict_types=1);

namespace App\Domains\Reports\Services;

use App\Domains\Reports\Jobs\RefreshLiveReportJob;
use App\Domains\Reports\Models\Report;
use App\Domains\Reports\Models\ReportShare;
use App\Domains\Reports\Support\ReportPeriod;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Carbon;

/**
 * REPORT-LINK-INSTANT-001 (Owner 2026-12-23, «التقرير تحميله ثقيل جداً جداً عالج المشكلة بشكل خارق وجذري») — a link a client reads
 * is built before they open it.
 *
 * {@see LiveReportCache} answers from a link's last confirmed build while it is younger than the bound, and builds on the
 * request once it is older. A link opened once a day therefore met a cold build every time: the Karam Alnakhil link took 12 to
 * 14 s, and a client waits through all of it. This keeps the answer to each question a client page asked in the last three
 * days built ahead, off the request path, on the same `live-refresh` queue the cache refreshes on: whenever the stored answer
 * is missing or older than `warm_after_seconds`, one refresh is queued for it (one per key, {@see RefreshLiveReportJob}).
 *
 * ## The question tomorrow
 *
 * A rolling page asks «from the report's start (or N days ago) to today», and today moves. A question whose `to` was the day it
 * was asked is asked again with today's date; its `from` moves by the same days unless it is the report's own start, which a
 * rolling page keeps (REPORT-ROLLING-FROM-START-001). A fixed page asks no window and a reader's own range ends on another day:
 * both are kept as they were asked.
 *
 * ## What it never does
 *
 * It never serves anything: every read still passes the controller's gates, and the cache's own key (share, report, project,
 * bindings, day, language) decides whether a stored build may answer it. A link switched off, paused, revoked, expired or no
 * longer live is skipped here and dropped by the refresh. Off with the cache.
 */
final class LiveReportWarmer
{
    public function __construct(private readonly LiveReportCache $cache) {}

    /** @return array{links: int, questions: int, queued: int, fresh: int, skipped: int} */
    public function warm(?Carbon $now = null): array
    {
        $now ??= Carbon::now();
        $out = ['links' => 0, 'questions' => 0, 'queued' => 0, 'fresh' => 0, 'skipped' => 0];
        if (! LiveReportCache::enabled()) {
            return $out;
        }

        $since = $now->getTimestamp() - 3 * 86_400;
        $after = max(0, (int) config('reports.live_cache.warm_after_seconds', 480));
        $today = $now->copy()->utc()->toDateString();

        foreach ($this->cache->askedShares() as $shareId => $at) {
            if ($at <= $since) {
                continue;
            }
            $share = ReportShare::withoutGlobalScopes()->find($shareId);
            $report = $share === null ? null : Report::withoutGlobalScopes()->find($share->report_id);
            if ($share === null || $report === null || ! $share->isActive() || ! $share->isLive()) {
                $out['skipped']++;

                continue;
            }
            $out['links']++;
            $start = $report->period_start?->toDateString();

            foreach ($this->cache->askedQueries((string) $shareId) as $asked) {
                if ($asked['at'] <= $since) {
                    continue;
                }
                $query = self::rolled($asked['query'], $asked['asked_on'], $today, $start);
                if ($query === null) {
                    $out['skipped']++;

                    continue;
                }
                $out['questions']++;

                $previous = app()->getLocale();
                app()->setLocale($asked['locale']);
                try {
                    $key = $this->cache->key($share, $report, $query, $asked['currency']);
                    $age = $this->cache->storedAge($key);
                    if ($age !== null && $age < $after) {
                        $out['fresh']++;

                        continue;
                    }
                    RefreshLiveReportJob::dispatch((string) $shareId, $query, $asked['currency'], $key, $asked['locale']);
                    $out['queued']++;
                } finally {
                    app()->setLocale($previous);
                }
            }
        }

        /*
         * REPORT-LINK-WARM-AHEAD-001 — a link nobody has opened yet has asked nothing, so the loop above never reached it and its
         * first reader built it on the request (the Karam Alnakhil link of 2026-12-24: 20 s). A link made or whose report was
         * changed in the last three days, and that no page has asked anything since, is built ahead on the question its page asks
         * when it first opens.
         */
        foreach ($this->unasked($since, array_keys($this->cache->askedShares())) as $share) {
            $out['links']++;
            foreach ($this->warmOpening($share, $now, $after) as $state) {
                $out['questions']++;
                $out[$state]++;
            }
        }

        return $out;
    }

    /**
     * REPORT-LINK-WARM-AHEAD-001 — queue a build of the question a link's page asks when it first opens, in the product's two
     * languages, unless a stored answer is younger than `$after`. Called by the sweep and right after a live link is made.
     *
     * @return list<'queued'|'fresh'|'skipped'>
     */
    public function warmOpening(ReportShare $share, ?Carbon $now = null, ?int $after = null): array
    {
        if (! LiveReportCache::enabled()) {
            return [];
        }
        $now ??= Carbon::now();
        $after ??= max(0, (int) config('reports.live_cache.warm_after_seconds', 480));
        $report = Report::withoutGlobalScopes()->find($share->report_id);
        if ($report === null || ! $share->isActive() || ! $share->isLive()) {
            return ['skipped'];
        }

        $query = self::opening($report, $now->copy()->utc()->toDateString());
        $currency = (string) $report->currency;
        $states = [];
        $previous = app()->getLocale();
        try {
            foreach (['ar', 'en'] as $locale) {
                app()->setLocale($locale);
                $key = $this->cache->key($share, $report, $query, $currency);
                $age = $this->cache->storedAge($key);
                if ($age !== null && $age < $after) {
                    $states[] = 'fresh';

                    continue;
                }
                RefreshLiveReportJob::dispatch((string) $share->getKey(), $query, $currency, $key, $locale);
                $states[] = 'queued';
            }
        } finally {
            app()->setLocale($previous);
        }

        return $states;
    }

    /**
     * The window a link's page asks for when it first opens, as `LiveSharedReport` and `useLivePayload` ask it: a fixed report
     * asks no window; a rolling one reads from its own start to today (REPORT-ROLLING-FROM-START-001), or the last 30 days when
     * it states no start or a start after today. `$today` is the UTC date, as the page's `toISOString()` gives it.
     *
     * @return array<string, string>
     */
    public static function opening(Report $report, string $today): array
    {
        if (ReportPeriod::modeOfReport($report) === 'fixed') {
            return [];
        }
        $start = $report->period_start?->toDateString();
        if ($start !== null && $start <= $today) {
            return ['from' => $start, 'to' => $today];
        }

        return ['from' => Carbon::parse($today, 'UTC')->subDays(29)->toDateString(), 'to' => $today];
    }

    /**
     * Live links made, or whose report was changed, since `$since` and that no page has asked anything in that time; the newest
     * first, at most 30 a run.
     *
     * @param  list<string|int>  $asked
     * @return iterable<ReportShare>
     */
    private function unasked(int $since, array $asked): iterable
    {
        $from = Carbon::createFromTimestamp($since);
        $changed = Report::withoutGlobalScopes()->where('updated_at', '>=', $from)->pluck('id');

        return ReportShare::withoutGlobalScopes()
            ->whereNotIn('id', array_map('strval', $asked))
            ->where(static fn (Builder $q): Builder => $q->where('created_at', '>=', $from)->orWhereIn('report_id', $changed))
            ->orderByDesc('created_at')
            ->limit(30)
            ->get()
            ->filter(static fn (ReportShare $s): bool => $s->isActive() && $s->isLive());
    }

    /**
     * The question a page asked on `$askedOn`, as the same page asks it on `$today`. Null when moving it would leave no window.
     *
     * @param  array<string, mixed>  $query
     * @return array<string, mixed>|null
     */
    public static function rolled(array $query, string $askedOn, string $today, ?string $periodStart): ?array
    {
        $to = $query['to'] ?? null;
        if ($askedOn === $today || ! is_string($to) || $to !== $askedOn) {
            return $query;
        }

        $days = (int) Carbon::parse($askedOn, 'UTC')->diffInDays(Carbon::parse($today, 'UTC'), false);
        if ($days <= 0) {
            return $query;
        }

        $query['to'] = $today;
        $from = $query['from'] ?? null;
        if (is_string($from) && preg_match('/^\d{4}-\d{2}-\d{2}$/', $from) === 1 && $from !== $periodStart) {
            $query['from'] = Carbon::parse($from, 'UTC')->addDays($days)->toDateString();
        }
        if (is_string($query['from'] ?? null) && $query['from'] > $query['to']) {
            return null;
        }
        ksort($query);

        return $query;
    }
}
