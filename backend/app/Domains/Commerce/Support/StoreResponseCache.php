<?php

declare(strict_types=1);

namespace App\Domains\Commerce\Support;

use App\Domains\Projects\Context\ProjectContext;
use App\Domains\Tenancy\Context\TenantContext;
use Carbon\CarbonInterface;
use Closure;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;

/**
 * STORE-RESPONSE-CACHE-001 (Owner 2026-12-23 22:36, «التقارير والنظام بطيء جدا»).
 *
 * Production, the analytics store tab of one project over 21 days: `commerce/orders` 8.8 s, `commerce/trail` 7.9 s,
 * `commerce/funnel` 6.7 s, `commerce/depth` 5.8 s — every open, every reader, the same window read again from the
 * same rows.
 *
 * First version (#1974) keyed the answer on the newest order, cart, customer, sync and storefront touch. Read on Production after
 * deploy it never hit: a live store's tracker records touches and its webhooks update orders every few seconds, so that version
 * moved between two reads, and the maxima themselves were read over the project's whole history. So an answer is now fresh for five minutes,
 * shared by every read of the same window, and keyed on what changes WHICH rows are read — the project's bindings and the
 * project row — so a newly bound store or a changed setting is never answered from before it. A figure is at most five minutes
 * behind the store, as a live link is at most two (REPORT-LINK-INSTANT-001); the store's own sync is hourly.
 *
 * And an answer past its slot is still served at once, for up to half an hour, while a fresh one is built after the response
 * (`Cache::flexible`, as the home board does, DASH-INSTANT-001): the reader never waits for a rebuild once the period has been
 * read. That late build runs with the request's own tenant and project put back, and taken down again.
 *
 * STORE-WARM-001 (Owner 2026-12-23 23:03, «اكمل … تفويض كامل»): what was still slow was the FIRST open of a window — measured on
 * Production 3.8 s for the trail of a period nobody had read. Every read now notes its window (as a span that rolls with the
 * day, the month so far, or fixed dates), and `store:warm-answers` keeps the windows read in the last three days built ahead,
 * so the morning's first open of «آخر 7 أيام» is served from a copy built after midnight. The answer does not depend on who
 * reads it (StoreAnswers), so it is no longer kept per reader: one read builds it for the whole project.
 */
final class StoreResponseCache
{
    /** An answer is fresh for five minutes, and served while it is rebuilt for up to half an hour. */
    public const FRESH_SECONDS = 300;

    public const STALE_SECONDS = 1800;

    /** A window read in the last three days is kept built ahead; older notes are dropped. */
    public const WARM_FOR_SECONDS = 3 * 86400;

    /** The day the analytics period is drawn on (`riyadhToday()` in the page), so a rolling span resolves to the reader's dates. */
    public const READER_TIMEZONE = 'Asia/Riyadh';

    /** At most this many windows are noted per project; the least recently read go first. */
    private const MAX_NOTES = 32;

    /** A note is written again only once this old, so a busy page does not write the registry on every read. */
    private const NOTE_EVERY_SECONDS = 600;

    private const PROJECTS_KEY = 'store-reads:projects';

    public function __construct(private readonly StoreAnswers $answers) {}

    /**
     * The kept answer of one analytics store endpoint (see StoreAnswers), noted for the warmer.
     *
     * @param  array<string, mixed>  $params
     * @return array<string, mixed>
     */
    public function answer(string $endpoint, string $tenantId, string $projectId, Carbon $from, Carbon $to, array $params = []): array
    {
        $this->noteRead($endpoint, $tenantId, $projectId, $from, $to, $params);

        return $this->remember($endpoint, $tenantId, $projectId, $from, $to, $params, fn (): array => $this->answers->build($endpoint, $tenantId, $projectId, $from, $to, $params));
    }

    /**
     * @template T
     *
     * @param  array<string, mixed>  $params
     * @param  Closure(): T  $build
     * @return T
     */
    public function remember(string $endpoint, string $tenantId, string $projectId, CarbonInterface $from, CarbonInterface $to, array $params, Closure $build): mixed
    {
        if (! $this->enabled()) {
            return $build();
        }

        $key = $this->key($endpoint, $tenantId, $projectId, $from, $to, $params);

        /** @var T $kept */
        $kept = Cache::flexible($key, [self::FRESH_SECONDS, self::STALE_SECONDS], fn (): mixed => $this->within($tenantId, $projectId, $build));

        return $kept;
    }

    /**
     * STORE-WARM-001 — whether one window's kept copy is missing or at least `$olderThan` seconds old.
     *
     * @param  array<string, mixed>  $params
     */
    public function due(string $endpoint, string $tenantId, string $projectId, CarbonInterface $from, CarbonInterface $to, array $params, int $olderThan): bool
    {
        $key = $this->key($endpoint, $tenantId, $projectId, $from, $to, $params);
        $created = Cache::get("illuminate:cache:flexible:created:{$key}");

        return ! is_int($created) || Carbon::now()->getTimestamp() - $created >= $olderThan || ! Cache::has($key);
    }

    /**
     * STORE-WARM-001 — build one noted window ahead and keep it as a read would have, unless a copy younger than `$olderThan`
     * seconds is already kept (a reader built it meanwhile). Returns whether it built.
     *
     * @param  array<string, mixed>  $params
     */
    public function warm(string $endpoint, string $tenantId, string $projectId, Carbon $from, Carbon $to, array $params, int $olderThan): bool
    {
        if (! $this->enabled() || ! $this->due($endpoint, $tenantId, $projectId, $from, $to, $params, $olderThan)) {
            return false;
        }

        $value = $this->within($tenantId, $projectId, fn (): array => $this->answers->build($endpoint, $tenantId, $projectId, $from, $to, $params));
        $key = $this->key($endpoint, $tenantId, $projectId, $from, $to, $params);
        Cache::putMany([
            $key => $value,
            "illuminate:cache:flexible:created:{$key}" => Carbon::now()->getTimestamp(),
        ], self::STALE_SECONDS);

        return true;
    }

    /**
     * The projects whose store tab was read in the last three days, with their tenant.
     *
     * @return array<string, string> project id => tenant id
     */
    public function readProjects(): array
    {
        $since = Carbon::now()->getTimestamp() - self::WARM_FOR_SECONDS;
        $projects = Cache::get(self::PROJECTS_KEY, []);

        $out = [];
        foreach (is_array($projects) ? $projects : [] as $projectId => $row) {
            if (is_array($row) && is_string($row['tenant'] ?? null) && (int) ($row['at'] ?? 0) >= $since) {
                $out[(string) $projectId] = $row['tenant'];
            }
        }

        return $out;
    }

    /**
     * The windows read on one project in the last three days, resolved to today's dates, most recently read first.
     *
     * @return list<array{endpoint: string, from: Carbon, to: Carbon, params: array<string, mixed>}>
     */
    public function readWindows(string $projectId): array
    {
        $since = Carbon::now()->getTimestamp() - self::WARM_FOR_SECONDS;
        $notes = Cache::get($this->notesKey($projectId), []);
        $notes = array_filter(is_array($notes) ? $notes : [], static fn ($n): bool => is_array($n) && (int) ($n['at'] ?? 0) >= $since);
        uasort($notes, static fn (array $a, array $b): int => (int) $b['at'] <=> (int) $a['at']);

        $out = [];
        foreach ($notes as $note) {
            $endpoint = $note['endpoint'] ?? null;
            $window = $this->resolve(is_array($note['shape'] ?? null) ? $note['shape'] : []);
            if ($window === null || ! is_string($endpoint) || ! in_array($endpoint, StoreAnswers::ENDPOINTS, true)) {
                continue;
            }
            $out[] = ['endpoint' => $endpoint, 'from' => $window[0], 'to' => $window[1], 'params' => is_array($note['params'] ?? null) ? $note['params'] : []];
        }

        return $out;
    }

    /** What decides which rows an answer reads: the project's bindings and the project row. One indexed statement. */
    public function version(string $projectId): string
    {
        $row = DB::selectOne(
            'select (select max(updated_at) from project_integration_bindings where project_id = ?) as bindings,
                    (select updated_at from projects where id = ?) as project',
            [$projectId, $projectId],
        );

        return sha1((string) json_encode($row));
    }

    /**
     * The window as the reader chose it, so tomorrow's warm builds tomorrow's dates: a span ending yesterday or today rolls with
     * the day («آخر 7 أيام»), the month so far stays the month so far («هذا الشهر»), anything else is its own fixed dates.
     *
     * @return array{kind: string, days?: int, offset?: int, from?: string, to?: string}
     */
    public function shape(CarbonInterface $from, CarbonInterface $to): array
    {
        $today = Carbon::parse(Carbon::now(self::READER_TIMEZONE)->toDateString());
        $fromDay = Carbon::parse($from->toDateString());
        $toDay = Carbon::parse($to->toDateString());
        $offset = (int) $toDay->diffInDays($today, false);

        if ($offset === 0 && $fromDay->day === 1 && $fromDay->isSameMonth($toDay)) {
            return ['kind' => 'month'];
        }
        if ($offset === 0 || $offset === 1) {
            return ['kind' => 'span', 'days' => (int) $fromDay->diffInDays($toDay), 'offset' => $offset];
        }

        return ['kind' => 'fixed', 'from' => $fromDay->toDateString(), 'to' => $toDay->toDateString()];
    }

    /**
     * Today's dates for a noted shape, parsed as the controllers parse a request's dates.
     *
     * @param  array<string, mixed>  $shape
     * @return array{0: Carbon, 1: Carbon}|null
     */
    public function resolve(array $shape): ?array
    {
        $today = Carbon::parse(Carbon::now(self::READER_TIMEZONE)->toDateString());
        $offset = (int) ($shape['offset'] ?? 0);

        switch ($shape['kind'] ?? null) {
            case 'month':
                [$from, $to] = [$today->copy()->startOfMonth(), $today->copy()];
                break;
            case 'span':
                [$from, $to] = [$today->copy()->subDays($offset + (int) ($shape['days'] ?? 0)), $today->copy()->subDays($offset)];
                break;
            case 'fixed':
                if (! is_string($shape['from'] ?? null) || ! is_string($shape['to'] ?? null)) {
                    return null;
                }
                [$from, $to] = [Carbon::parse($shape['from']), Carbon::parse($shape['to'])];
                break;
            default:
                return null;
        }

        return [Carbon::parse($from->toDateString())->startOfDay(), Carbon::parse($to->toDateString())->endOfDay()];
    }

    /** @param  array<string, mixed>  $params */
    private function noteRead(string $endpoint, string $tenantId, string $projectId, Carbon $from, Carbon $to, array $params): void
    {
        // A search is one reader's question of the moment: not something to keep building. Nor is a page past the first
        // (STORE-WARM-002): every reader opens on page one, and one person paging through a list used to fill the notes.
        if (! $this->enabled() || trim((string) ($params['q'] ?? '')) !== '' || (int) ($params['page'] ?? 1) > 1) {
            return;
        }

        $now = Carbon::now()->getTimestamp();
        $shape = $this->shape($from, $to);
        $id = sha1((string) json_encode([$endpoint, $shape, $params]));
        $notes = Cache::get($this->notesKey($projectId), []);
        $notes = is_array($notes) ? $notes : [];
        if (is_array($notes[$id] ?? null) && $now - (int) ($notes[$id]['at'] ?? 0) < self::NOTE_EVERY_SECONDS) {
            return;
        }

        $notes[$id] = ['endpoint' => $endpoint, 'shape' => $shape, 'params' => $params, 'at' => $now];
        /*
         * STORE-WARM-002 — Production 2026-12-24: «هذا الشهر» on a store's analytics opened cold (orders 8.0 s, trail 7.0 s) while
         * its depth and funnel were warm. Readings of past dates (fixed windows) had pushed the month's notes out of the newest 24.
         * The windows that roll with the day — the ones the morning reader asks for — are kept ahead of fixed dates.
         */
        $rank = static fn ($n): array => [(((array) ($n['shape'] ?? []))['kind'] ?? null) === 'fixed' ? 1 : 0, -(int) ($n['at'] ?? 0)];
        uasort($notes, static fn ($a, $b): int => $rank($a) <=> $rank($b));
        Cache::put($this->notesKey($projectId), array_slice($notes, 0, self::MAX_NOTES, true), self::WARM_FOR_SECONDS);

        $projects = Cache::get(self::PROJECTS_KEY, []);
        $projects = is_array($projects) ? $projects : [];
        $projects[$projectId] = ['tenant' => $tenantId, 'at' => $now];
        $projects = array_filter($projects, static fn ($p): bool => is_array($p) && (int) ($p['at'] ?? 0) >= $now - self::WARM_FOR_SECONDS);
        Cache::put(self::PROJECTS_KEY, $projects, self::WARM_FOR_SECONDS);
    }

    /** @param  array<string, mixed>  $params */
    private function key(string $endpoint, string $tenantId, string $projectId, CarbonInterface $from, CarbonInterface $to, array $params): string
    {
        return 'store-response:'.sha1((string) json_encode([
            $endpoint, $tenantId, $projectId, $from->format('Y-m-d\TH:i:sP'), $to->format('Y-m-d\TH:i:sP'), $params, $this->version($projectId),
        ]));
    }

    /**
     * Runs `$build` with this tenant and project in context, as the request had them, and takes them down again — for the
     * late rebuild after a response and for the warmer, where nothing else has set them.
     *
     * @template T
     *
     * @param  Closure(): T  $build
     * @return T
     */
    private function within(string $tenantId, string $projectId, Closure $build): mixed
    {
        $tenants = app(TenantContext::class);
        $projects = app(ProjectContext::class);
        if ($tenants->tenantId() === $tenantId && $projects->projectId() === $projectId) {
            return $build();
        }

        $tenants->setTenantId($tenantId);
        $projects->setProjectId($projectId);
        try {
            return $build();
        } finally {
            $projects->forget();
            $tenants->forget();
        }
    }

    private function notesKey(string $projectId): string
    {
        return 'store-reads:'.$projectId;
    }

    private function enabled(): bool
    {
        return (bool) config('commerce.response_cache.enabled');
    }
}
