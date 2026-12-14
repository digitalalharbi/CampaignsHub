<?php

declare(strict_types=1);

namespace App\Domains\Influencers\Http\Controllers;

use App\Domains\Influencers\Models\InfluencerNomination;
use App\Domains\Influencers\Models\NominationLink;
use App\Http\Controllers\Controller;
use App\Support\ApiResponse;
use App\Support\Frontend;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;

/**
 * Making and closing approval links (INFLUENCER-APPROVAL-LINK-001).
 *
 * A link hands the DECISION to whoever holds it, so it asks for `influencers.approve` — the permission
 * that decision already needs — and not merely `influencers.manage`.
 */
final class NominationLinkController extends Controller
{
    /** GET /influencers/nomination-links */
    public function index(Request $request): JsonResponse
    {
        abort_unless($request->user()?->hasPermission('influencers.approve'), 403);

        $links = NominationLink::query()->orderByDesc('created_at')->limit(50)->get();
        $statuses = InfluencerNomination::query()
            ->whereIn('id', $links->pluck('nomination_ids')->flatten()->unique()->values()->all())
            ->pluck('status', 'id');

        return ApiResponse::success(
            $links->map(fn (NominationLink $l) => $this->shape($l, $statuses->only($l->nomination_ids)->values()->all()))->all(),
            'Approval links.',
        );
    }

    /** POST /influencers/nomination-links */
    public function store(Request $request): JsonResponse
    {
        abort_unless($request->user()?->hasPermission('influencers.approve'), 403);

        $data = $request->validate([
            'title' => ['required', 'string', 'max:160'],
            'nomination_ids' => ['required', 'array', 'min:1', 'max:50'],
            'nomination_ids.*' => ['uuid', 'distinct'],
            'show_fees' => ['sometimes', 'boolean'],
            'days' => ['sometimes', 'integer', 'min:1', 'max:90'],
        ]);

        // Tenant-scoped, and only what still awaits an answer: an id from elsewhere simply is not found.
        $ids = InfluencerNomination::query()
            ->whereIn('id', $data['nomination_ids'])
            ->where('status', 'proposed')
            ->pluck('id')->all();

        if (count($ids) !== count($data['nomination_ids'])) {
            return ApiResponse::error('Only nominations still awaiting an answer can be sent.', status: 422);
        }

        $token = NominationLink::newCode();
        $link = NominationLink::create([
            'token_hash' => NominationLink::hash($token),
            'title' => $data['title'],
            'nomination_ids' => array_values($data['nomination_ids']),
            'show_fees' => $data['show_fees'] ?? false,
            'created_by' => $request->user()->id,
            'expires_at' => Carbon::now()->addDays((int) ($data['days'] ?? 14)),
        ]);

        return ApiResponse::success(
            $this->shape($link, array_fill(0, count($ids), 'proposed')) + ['url' => Frontend::origin().'/ok/'.$token],
            'Approval link created.',
            status: 201,
        );
    }

    /** DELETE /influencers/nomination-links/{link} */
    public function revoke(Request $request, NominationLink $link): JsonResponse
    {
        abort_unless($request->user()?->hasPermission('influencers.approve'), 403);

        $link->forceFill(['revoked_at' => $link->revoked_at ?? Carbon::now()])->save();

        return ApiResponse::success(null, 'Approval link closed.');
    }

    /**
     * @param  list<string>  $statuses
     * @return array<string, mixed>
     */
    private function shape(NominationLink $link, array $statuses): array
    {
        $counts = array_count_values($statuses);

        return [
            'id' => (string) $link->getKey(),
            'title' => $link->title,
            'total' => count($link->nomination_ids),
            'approved' => $counts['approved'] ?? 0,
            'rejected' => $counts['rejected'] ?? 0,
            'waiting' => $counts['proposed'] ?? 0,
            'show_fees' => $link->show_fees,
            'expires_at' => $link->expires_at->toIso8601String(),
            'last_opened_at' => $link->last_opened_at?->toIso8601String(),
            'is_open' => $link->isOpen(),
        ];
    }
}
