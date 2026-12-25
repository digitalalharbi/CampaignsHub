<?php

declare(strict_types=1);

namespace App\Domains\Reports\Support;

use App\Domains\Reports\Models\ReportShare;
use App\Domains\Reports\Services\ShareService;
use App\Domains\Tenancy\Enums\Portal;
use App\Domains\Tenancy\Models\Membership;
use App\Models\User;
use Illuminate\Support\Facades\Crypt;
use Throwable;

/**
 * REPORT-MAIL-SUMMARY-001 / REPORT-MAIL-SCHEDULE-001 — who an address is and where a report's button goes, shared by the send now
 * and the rhythm so both answer the same: a link's own address read back (never minted), and the member behind an address.
 */
final class ReportMailAddressing
{
    /** The link's address, read back from the link; null when the link cannot be put in a message (revoked, or made before copy). */
    public static function urlOf(ReportShare $share): ?string
    {
        if ($share->revoked_at !== null || $share->token_encrypted === null) {
            return null;
        }
        try {
            return ShareService::urlFor(Crypt::decryptString((string) $share->token_encrypted));
        } catch (Throwable) {
            return null;
        }
    }

    /** The member behind this address: an active app or agency member of THIS tenant; anyone else is an outside reader. */
    public static function memberOf(string $tenantId, string $email): ?User
    {
        $user = User::query()->whereRaw('lower(email) = ?', [$email])->first();
        if ($user === null) {
            return null;
        }
        $active = Membership::query()->where('tenant_id', $tenantId)->where('user_id', $user->getKey())->where('status', 'active')
            ->whereIn('portal', [Portal::App->value, Portal::Agency->value])->exists();

        return $active ? $user : null;
    }
}
