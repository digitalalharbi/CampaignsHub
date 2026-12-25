<?php

declare(strict_types=1);

namespace App\Domains\Settings\Support;

use App\Domains\Tenancy\Models\Tenant;
use App\Models\User;
use Illuminate\Support\Facades\DB;

/**
 * SECURITY-POLICY-ENFORCED-001 — a workspace's security policy, read from one place.
 *
 * The settings page stored it in `tenants.settings.security` and nothing read it back: the idle time and the new-device
 * alert were switches that changed nothing. The page, the session check and the sign-in alert now read the same values
 * here, with the same defaults the page has always shown.
 */
final class WorkspaceSecurityPolicy
{
    /** @var array{session_timeout_minutes: int, alert_new_device: bool, alert_failed_logins: bool} */
    public const DEFAULTS = ['session_timeout_minutes' => 120, 'alert_new_device' => true, 'alert_failed_logins' => true];

    /** @return array{session_timeout_minutes: int, alert_new_device: bool, alert_failed_logins: bool} */
    public static function of(?Tenant $tenant): array
    {
        $settings = $tenant === null ? [] : (array) ($tenant->settings ?? []);
        $stored = is_array($settings['security'] ?? null) ? $settings['security'] : [];

        return self::merge($stored);
    }

    /**
     * A new-device alert is sent unless EVERY workspace the person is an active member of switched it off: one workspace
     * that wants it is enough, because the alert protects the person, and through them each of their workspaces.
     */
    public static function newDeviceAlertFor(User $user): bool
    {
        $tenantIds = DB::table('memberships')->where('user_id', $user->getKey())->where('status', 'active')->pluck('tenant_id')->unique()->all();
        if ($tenantIds === []) {
            return true;
        }

        foreach (Tenant::query()->whereIn('id', $tenantIds)->get(['id', 'settings']) as $tenant) {
            if (self::of($tenant)['alert_new_device']) {
                return true;
            }
        }

        return false;
    }

    /**
     * @param  array<string, mixed>  $stored
     * @return array{session_timeout_minutes: int, alert_new_device: bool, alert_failed_logins: bool}
     */
    private static function merge(array $stored): array
    {
        return [
            'session_timeout_minutes' => max(5, (int) ($stored['session_timeout_minutes'] ?? self::DEFAULTS['session_timeout_minutes'])),
            'alert_new_device' => (bool) ($stored['alert_new_device'] ?? self::DEFAULTS['alert_new_device']),
            'alert_failed_logins' => (bool) ($stored['alert_failed_logins'] ?? self::DEFAULTS['alert_failed_logins']),
        ];
    }
}
