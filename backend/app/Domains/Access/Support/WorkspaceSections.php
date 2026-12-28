<?php

declare(strict_types=1);

namespace App\Domains\Access\Support;

use App\Domains\Tenancy\Models\Tenant;
use Illuminate\Support\Str;

/**
 * WORKSPACE-SECTIONS-OFF-001 — sections the platform owner closes for a whole workspace.
 *
 * Owner 2026-12-28: «سمارت كود هي وكالة لا تحتاج الفواتير … لان لديها ادارة مالية ولا يجب ان يظهر لهم الفواتير او الفوترة، فقط
 * الميزانيات للادخال من الادارة المالية والاعتماد». An agency with its own finance department invoices its clients elsewhere, so
 * the invoices and the subscription billing pages are noise for every one of its members. Nothing here names a workspace: any
 * workspace can be set this way from the console, with a reason in its trail.
 *
 * The keys are the per-member sections (`AccessSections`) plus `subscription` — the workspace's own CampaignsHub plan and its
 * invoices, which no member switch covers. A closed section is refused by the same gate as a member's switch
 * (`EnforceSectionAccess`) and leaves every member's rail through `GET /me/access` (`workspace_off`), the owner's included. It is
 * a narrowing only: opening a section here never gives anyone a key they do not hold. Data is kept; reopening shows it again.
 */
final class WorkspaceSections
{
    public const SETTING = 'sections_off';

    public const SUBSCRIPTION = 'subscription';

    /** @return list<array{key: string, ar: string, en: string}> */
    public static function all(): array
    {
        return [
            ...array_map(fn (array $s) => ['key' => $s['key'], 'ar' => $s['ar'], 'en' => $s['en']], AccessSections::all()),
            ['key' => self::SUBSCRIPTION, 'ar' => 'الاشتراك وفواتيره', 'en' => 'Subscription and its invoices'],
        ];
    }

    /** @return list<string> */
    public static function keys(): array
    {
        return array_column(self::all(), 'key');
    }

    /** @var array<string, list<string>> one read per workspace per request */
    private static array $memo = [];

    /** @return list<string> the sections closed for this workspace */
    public static function off(?string $tenantId): array
    {
        if ($tenantId === null || $tenantId === '') {
            return [];
        }
        if (! array_key_exists($tenantId, self::$memo)) {
            $tenant = Tenant::query()->find($tenantId);
            self::$memo[$tenantId] = $tenant === null ? [] : self::of($tenant);
        }

        return self::$memo[$tenantId];
    }

    /** @return list<string> */
    public static function of(Tenant $tenant): array
    {
        $raw = (array) (($tenant->settings ?? [])[self::SETTING] ?? []);

        return array_values(array_intersect(self::keys(), array_map('strval', $raw)));
    }

    /** @param list<string> $off */
    public static function set(Tenant $tenant, array $off): void
    {
        $settings = (array) ($tenant->settings ?? []);
        $settings[self::SETTING] = array_values(array_intersect(self::keys(), $off));
        $tenant->settings = $settings;
        $tenant->save();
        unset(self::$memo[(string) $tenant->getKey()]);
    }

    /** The workspace-level key a named route belongs to: a member section, or the subscription pages. */
    public static function forRoute(?string $routeName): ?string
    {
        $section = AccessSections::forRoute($routeName);
        if ($section !== null) {
            return $section;
        }

        return $routeName !== null && Str::is('api.v1.subscriptions.*', $routeName) ? self::SUBSCRIPTION : null;
    }

    /** Tests and long-running workers start clean. */
    public static function forget(): void
    {
        self::$memo = [];
    }
}
