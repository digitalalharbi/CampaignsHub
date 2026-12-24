<?php

declare(strict_types=1);

namespace App\Domains\Settings\Services;

use App\Domains\Reports\Services\ShareInsights;
use App\Support\Geo\GeoLocator;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

/**
 * MEMBER-ACTIVITY-001 (Owner 2026-12-24 23:26 «اخر دخول بتاريخ والوقت ومن وين واي تفاصيل يمكن المراقبة ومعرفة اهتمام الاعضاء»).
 *
 * What a workspace manager may read about the people of THIS workspace, from the workspace's own audit trail and nothing else:
 *
 * - the last sign-in: when, from which country and city, on which kind of device and browser family;
 * - how often they signed in and on how many days they worked in the last 30 days;
 * - when they last did something, and the areas they worked in most (by the actions the trail already records).
 *
 * The trail is tenant-scoped, so a person who belongs to two workspaces is read here only as they acted here. The address and the
 * browser string never leave: the place is read on the server from its own geo file, at city level and no finer, and the device
 * is a class. The platform owner's own visits (`platform_only`) are the platform's record and are left out.
 */
final class MemberActivity
{
    /** The window the counts are read over. */
    public const DAYS = 30;

    /** At most this many recent sign-in addresses are read per person to name their places. */
    private const ADDRESSES = 20;

    /** The action prefixes the trail records, folded into the areas a manager recognises. */
    private const AREA = [
        'report' => 'reports',
        'campaign' => 'campaigns', 'creative' => 'campaigns', 'google_ads' => 'campaigns', 'spend_limit' => 'campaigns',
        'funding' => 'finance', 'payment' => 'finance', 'subscription' => 'finance', 'invoice' => 'finance', 'quote' => 'finance',
        'integration' => 'integrations', 'integrations' => 'integrations', 'salla' => 'integrations', 'commerce' => 'integrations',
        'conversion_destination' => 'integrations',
        'agents' => 'agents', 'agent' => 'agents', 'automation' => 'agents', 'ai' => 'agents', 'mcp' => 'agents',
        'project' => 'clients', 'client' => 'clients', 'client_workspace' => 'clients', 'agency' => 'clients', 'request' => 'clients',
        'lead' => 'leads',
        'influencer' => 'influencers', 'influencers' => 'influencers',
        'settings' => 'settings', 'access' => 'settings', 'notifications' => 'settings', 'account' => 'settings', 'security' => 'settings',
        'mail' => 'settings', 'external_tools' => 'settings', 'legal' => 'settings', 'disclaimer' => 'settings',
    ];

    public function __construct(private readonly GeoLocator $geo) {}

    /**
     * @param  array<int, string>  $people  user id => user uuid
     * @return array{
     *     members: array<string, array{
     *         last_sign_in: array{at: string, place: array{country: string, city: string|null}|null, device: string, browser: string}|null,
     *         sign_ins: int, active_days: int, last_action_at: string|null,
     *         areas: list<array{area: string, n: int}>, places: list<array{country: string, city: string|null}>
     *     }>,
     *     days: int, timezone: string, places_available: bool
     * }
     */
    public function for(string $tenantId, array $people, string $tz = 'Asia/Riyadh'): array
    {
        $ids = array_keys($people);
        $since = Carbon::now()->subDays(self::DAYS);
        $trail = fn () => DB::table('audit_logs')->where('tenant_id', $tenantId)->where('platform_only', false)->whereIn('user_id', $ids);
        $signIn = fn () => $trail()->where('action', 'user.login');
        $work = fn () => $trail()->whereNotIn('action', ['user.login', 'user.logout']);

        $last = $signIn()->selectRaw('distinct on (user_id) user_id, created_at, ip_address, user_agent')
            ->orderBy('user_id')->orderByDesc('created_at')->get()->keyBy('user_id');
        $signIns = $signIn()->where('created_at', '>=', $since)->selectRaw('user_id, count(*) as n')->groupBy('user_id')->pluck('n', 'user_id');
        $days = $trail()->where('created_at', '>=', $since)
            ->selectRaw('user_id, count(distinct (created_at at time zone ?)::date) as n', [$tz])->groupBy('user_id')->pluck('n', 'user_id');
        $lastAction = $work()->selectRaw('user_id, max(created_at) as at')->groupBy('user_id')->pluck('at', 'user_id');

        $areas = [];
        foreach ($work()->where('created_at', '>=', $since)->selectRaw("user_id, split_part(action, '.', 1) as prefix, count(*) as n")->groupBy('user_id', 'prefix')->get() as $r) {
            $area = self::AREA[(string) $r->prefix] ?? 'other';
            $areas[$r->user_id][$area] = ($areas[$r->user_id][$area] ?? 0) + (int) $r->n;
        }

        // The places of the last 30 days' sign-ins, the newest first, each named once.
        $addresses = [];
        foreach ($signIn()->where('created_at', '>=', $since)->whereNotNull('ip_address')
            ->selectRaw('user_id, ip_address, max(created_at) as at')->groupBy('user_id', 'ip_address')->orderByDesc('at')->get() as $r) {
            if (count($addresses[$r->user_id] ?? []) < self::ADDRESSES) {
                $addresses[$r->user_id][] = (string) $r->ip_address;
            }
        }

        $members = [];
        foreach ($people as $userId => $uuid) {
            $row = $last->get($userId);
            $places = [];
            foreach ($addresses[$userId] ?? [] as $ip) {
                $p = $this->geo->locate($ip);
                if ($p !== null) {
                    $places[$p['country'].'|'.($p['city'] ?? '')] = ['country' => $p['country'], 'city' => $p['city']];
                }
            }
            $mine = $areas[$userId] ?? [];
            arsort($mine);

            $members[$uuid] = [
                'last_sign_in' => $row === null ? null : [
                    'at' => Carbon::parse($row->created_at, 'UTC')->toIso8601String(),
                    'place' => $this->place($row->ip_address),
                    'device' => ShareInsights::device((string) $row->user_agent),
                    'browser' => ShareInsights::browser((string) $row->user_agent),
                ],
                'sign_ins' => (int) ($signIns[$userId] ?? 0),
                'active_days' => (int) ($days[$userId] ?? 0),
                'last_action_at' => isset($lastAction[$userId]) ? Carbon::parse($lastAction[$userId], 'UTC')->toIso8601String() : null,
                'areas' => array_slice(array_map(fn ($area, $n) => ['area' => (string) $area, 'n' => (int) $n], array_keys($mine), $mine), 0, 4),
                'places' => array_slice(array_values($places), 0, 3),
            ];
        }

        return ['members' => $members, 'days' => self::DAYS, 'timezone' => $tz, 'places_available' => $this->geo->available()];
    }

    /** @return array{country: string, city: string|null}|null */
    private function place(?string $ip): ?array
    {
        $p = $ip === null ? null : $this->geo->locate($ip);

        return $p === null ? null : ['country' => $p['country'], 'city' => $p['city']];
    }
}
