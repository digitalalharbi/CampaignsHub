<?php

declare(strict_types=1);

namespace App\Domains\Reports\Services;

use App\Domains\Reports\Models\Report;
use App\Domains\Reports\Models\ReportShare;
use App\Support\Geo\GeoLocator;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

/**
 * REPORT-LINK-INSIGHTS-001 (Owner 2026-12-24 22:49) — what the team may learn from a client link's opens, and nothing a client would
 * be surprised to find was kept about them.
 *
 * «احتاج احصائيات استفيد من اي تفاصيل ممكن امجها من خلال فتح الرابط! مين ومتى … لكن انتبه … العميل قد يوما ما يدخل لوحة التحكم
 * … ماهي حلوة يكتشف العميل انه كل الفترات الماضية كان هناك تتبع واختراق للخصوصية».
 *
 * So this reads only what the link's access log already holds (the time, the action, the address and browser string every web
 * server receives), collects nothing new, and answers in aggregates and anonymous labels:
 *
 * - «who» is «زائر 1، زائر 2…»: a device's order of first appearance on THIS link, from a one-way hash of address and browser
 *   string salted with the link's own id (the same device on two links is two visitors, and nobody's address can be read back);
 * - «on what» is a device class and a browser family, read from the browser string here and never returned;
 * - «from where» is a country and a city, read from the server's own geo file (REPORT-LINK-REGION-001) and no finer;
 * - «when» is the moment, the hour of the day and the day of the week, on the report's own clock;
 * - a refused open says why in words (wrong password), nothing more.
 *
 * No address, no browser string, no position finer than a city and no identity leave this method. Link previews and crawlers are left out with the
 * same rule as `ShareAnalytics::humanOnly`, and counted apart.
 */
final class ShareInsights
{
    /** The events returned, newest first. */
    private const EVENTS = 60;

    /** The days drawn, ending today. */
    private const DAYS = 30;

    /** The places listed, most visitors first. */
    private const PLACES = 8;

    public function __construct(private readonly GeoLocator $geo) {}

    /**
     * @return array{
     *     visitors: int, returning: int, opens: int, downloads: int, denied: int, bot_opens: int,
     *     devices: array{phone: int, tablet: int, desktop: int, unknown: int},
     *     hours: list<int>, weekdays: list<int>, days: list<array{date: string, opens: int}>, previous_opens: int,
     *     first_at: string|null, last_at: string|null, timezone: string,
     *     events: list<array{action: string, at: string, visitor: ?int, device: string, browser: string, reason: ?string}>
     * }
     */
    public function for(ReportShare $share): array
    {
        $id = (string) $share->getKey();
        $tz = $this->timezoneOf($share);
        $key = "md5(coalesce(ip, '') || '|' || coalesce(user_agent, '') || '|' || ?)";

        $human = fn () => ShareAnalytics::humanOnly(DB::table('report_share_access_logs')->where('share_id', $id));
        /*
         * A view is a page opened: the log's `view` row with no detail, the same moment `report_shares.view_count` counts. A live
         * link also logs each part it fetches afterwards (`live`, `platform`, `creatives`…); counting those made one open read as
         * eight, and the panel disagreed with the list beside it.
         */
        $opens = fn () => $human()->where('action', 'view')->whereNull('detail');

        // Every device that opened the link, in the order it first appeared: its label is that order.
        $visitors = $opens()
            ->selectRaw("{$key} as v, min(created_at) as first_at, min(user_agent) as ua, min(ip) as ip, count(distinct (created_at at time zone ?)::date) as days", [$id, $tz])
            ->groupBy('v')->orderBy('first_at')->get();
        $order = [];
        $devices = ['phone' => 0, 'tablet' => 0, 'desktop' => 0, 'unknown' => 0];
        $returning = 0;
        /*
         * REPORT-LINK-REGION-001 (Owner 2026-12-24 23:22 «حدد المنطقة … زي اي نظام عالمي») — each visitor's country and city, read
         * here from the server's own geo file (`GeoLocator`), at city level and no finer; the address itself never leaves.
         */
        $placeOf = [];
        $places = [];
        foreach ($visitors as $i => $v) {
            $order[(string) $v->v] = $i + 1;
            $devices[self::device((string) ($v->ua ?? ''))]++;
            $returning += (int) $v->days > 1 ? 1 : 0;
            $place = $this->geo->locate($v->ip === null ? null : (string) $v->ip);
            $placeOf[(string) $v->v] = $place === null ? null : ['country' => $place['country'], 'city' => $place['city'] ?? $place['region']];
            $k = $place === null ? '' : $place['country'].'|'.($place['city'] ?? $place['region'] ?? '');
            $places[$k] ??= ['country' => $place['country'] ?? null, 'city' => $place === null ? null : ($place['city'] ?? $place['region']), 'visitors' => 0];
            $places[$k]['visitors']++;
        }
        $places = array_values($places);
        usort($places, static fn (array $a, array $b): int => $b['visitors'] <=> $a['visitors']);

        $counts = $human()->where(fn ($q) => $q->where('action', '!=', 'view')->orWhereNull('detail'))->selectRaw('action, count(*) as n')->groupBy('action')->pluck('n', 'action');
        $all = (int) DB::table('report_share_access_logs')->where('share_id', $id)->where('action', 'view')->whereNull('detail')->count();

        $hours = array_fill(0, 24, 0);
        foreach ($opens()->selectRaw('extract(hour from created_at at time zone ?)::int as h, count(*) as n', [$tz])->groupBy('h')->get() as $r) {
            $hours[(int) $r->h] = (int) $r->n;
        }
        // ISO day of the week: 1 Monday … 7 Sunday; returned Sunday first, as a Saudi week is read.
        $byIso = array_fill(1, 7, 0);
        foreach ($opens()->selectRaw('extract(isodow from created_at at time zone ?)::int as d, count(*) as n', [$tz])->groupBy('d')->get() as $r) {
            $byIso[(int) $r->d] = (int) $r->n;
        }
        $weekdays = [$byIso[7], $byIso[1], $byIso[2], $byIso[3], $byIso[4], $byIso[5], $byIso[6]];

        // The last 30 days, one bar a day on the report's clock, empty days kept as zero.
        $today = Carbon::now($tz)->startOfDay();
        $byDay = $opens()
            ->whereRaw('created_at >= ?', [$today->copy()->subDays(self::DAYS - 1)->setTimezone('UTC')])
            ->selectRaw("to_char(created_at at time zone ?, 'YYYY-MM-DD') as d, count(*) as n", [$tz])
            ->groupBy('d')->pluck('n', 'd');
        $days = [];
        for ($i = self::DAYS - 1; $i >= 0; $i--) {
            $date = $today->copy()->subDays($i)->toDateString();
            $days[] = ['date' => $date, 'opens' => (int) ($byDay[$date] ?? 0)];
        }
        // The 30 days before them, for the change beside the chart; the first and the last open of all.
        $previous = (int) $opens()->whereRaw('created_at >= ? and created_at < ?', [
            $today->copy()->subDays(2 * self::DAYS - 1)->setTimezone('UTC'),
            $today->copy()->subDays(self::DAYS - 1)->setTimezone('UTC'),
        ])->count();
        $span = $opens()->selectRaw('min(created_at) as first_at, max(created_at) as last_at')->first();

        $events = [];
        foreach ($human()->where(fn ($q) => $q->whereIn('action', ['download', 'denied'])->orWhere(fn ($v) => $v->where('action', 'view')->whereNull('detail')))
            ->selectRaw("action, created_at, detail, user_agent, {$key} as v", [$id])
            ->orderByDesc('created_at')->limit(self::EVENTS)->get() as $e) {
            $ua = (string) ($e->user_agent ?? '');
            $events[] = [
                'action' => (string) $e->action,
                'at' => Carbon::parse((string) $e->created_at)->toIso8601String(),
                'visitor' => $order[(string) $e->v] ?? null,
                'device' => self::device($ua),
                'browser' => self::browser($ua),
                'reason' => $e->action === 'denied' ? self::reason((string) ($e->detail ?? '')) : null,
                'place' => $placeOf[(string) $e->v] ?? null,
            ];
        }

        return [
            'visitors' => count($order),
            'returning' => $returning,
            'opens' => (int) ($counts['view'] ?? 0),
            'downloads' => (int) ($counts['download'] ?? 0),
            'denied' => (int) ($counts['denied'] ?? 0),
            'bot_opens' => max(0, $all - (int) ($counts['view'] ?? 0)),
            'devices' => $devices,
            'hours' => $hours,
            'weekdays' => $weekdays,
            'days' => $days,
            'previous_opens' => $previous,
            'first_at' => $span?->first_at ? Carbon::parse($span->first_at, 'UTC')->toIso8601String() : null,
            'last_at' => $span?->last_at ? Carbon::parse($span->last_at, 'UTC')->toIso8601String() : null,
            'timezone' => $tz,
            'places' => array_slice($places, 0, self::PLACES),
            'places_available' => $this->geo->available(),
            'events' => $events,
        ];
    }

    /** phone | tablet | desktop | unknown, from the browser string; the string itself is never returned. */
    public static function device(string $ua): string
    {
        $u = strtolower($ua);
        if ($u === '') {
            return 'unknown';
        }
        if (str_contains($u, 'ipad') || str_contains($u, 'tablet') || (str_contains($u, 'android') && ! str_contains($u, 'mobile'))) {
            return 'tablet';
        }
        if (str_contains($u, 'iphone') || str_contains($u, 'mobile') || str_contains($u, 'android')) {
            return 'phone';
        }
        if (str_contains($u, 'windows') || str_contains($u, 'macintosh') || str_contains($u, 'linux') || str_contains($u, 'cros')) {
            return 'desktop';
        }

        return 'unknown';
    }

    /** A browser family; anything not named is «other». */
    public static function browser(string $ua): string
    {
        $u = strtolower($ua);

        return match (true) {
            $u === '' => 'other',
            str_contains($u, 'edg/') || str_contains($u, 'edga/') || str_contains($u, 'edgios/') => 'edge',
            str_contains($u, 'opr/') || str_contains($u, 'opera') => 'opera',
            str_contains($u, 'samsungbrowser') => 'samsung',
            str_contains($u, 'fxios') || str_contains($u, 'firefox') => 'firefox',
            str_contains($u, 'crios') || str_contains($u, 'chrome') => 'chrome',
            str_contains($u, 'safari') => 'safari',
            default => 'other',
        };
    }

    /** Why an open was refused, as a key the screen words; the log's own text is not returned. */
    private static function reason(string $detail): string
    {
        return match ($detail) {
            'bad password' => 'password',
            'creative out of scope', 'comparison out of scope' => 'out_of_scope',
            default => 'other',
        };
    }

    /** The report's own clock, as `ShareAnalytics` reads it; UTC when it names none or an unknown one. */
    private function timezoneOf(ReportShare $share): string
    {
        $tz = (string) (Report::withoutGlobalScopes()->whereKey($share->report_id)->value('timezone') ?: 'UTC');

        return in_array($tz, \DateTimeZone::listIdentifiers(), true) ? $tz : 'UTC';
    }
}
