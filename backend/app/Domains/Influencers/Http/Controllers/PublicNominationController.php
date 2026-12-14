<?php

declare(strict_types=1);

namespace App\Domains\Influencers\Http\Controllers;

use App\Domains\Influencers\Models\InfluencerNomination;
use App\Domains\Influencers\Models\NominationLink;
use App\Domains\Influencers\Services\InfluencerNominations;
use App\Domains\Tenancy\Context\TenantContext;
use App\Domains\Tenancy\Enums\Portal;
use App\Http\Controllers\Controller;
use App\Support\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use RuntimeException;

/**
 * What the holder of an approval link sees and may answer (INFLUENCER-APPROVAL-LINK-001).
 *
 * The token is found across tenants, and from then on every read runs inside the link's own tenant.
 * The page carries no internal note, no campaign name, no contact detail, and the fee only when the
 * agency chose to show it.
 */
final class PublicNominationController extends Controller
{
    public function __construct(
        private readonly TenantContext $tenants,
        private readonly InfluencerNominations $nominations,
    ) {}

    /** GET /public/nominations/{token} */
    public function show(string $token): JsonResponse
    {
        $link = $this->open($token);
        $link->forceFill(['last_opened_at' => Carbon::now()])->save();

        $found = InfluencerNomination::query()
            ->with(['influencer:id,name,handle,primary_platform,followers,tier'])
            ->whereIn('id', $link->nomination_ids)
            ->get()->keyBy(fn (InfluencerNomination $n) => (string) $n->getKey());

        $creators = collect($link->nomination_ids)
            ->map(fn (string $id) => $found->get($id))
            ->filter(fn (?InfluencerNomination $n) => $n !== null && $n->status !== 'withdrawn')
            ->map(fn (InfluencerNomination $n) => $this->shape($n, $link))
            ->values()->all();

        return ApiResponse::success([
            'title' => $link->title,
            'expires_at' => $link->expires_at->toIso8601String(),
            'creators' => $creators,
        ], 'Nominations to answer.');
    }

    /** POST /public/nominations/{token}/{nomination} */
    public function decide(Request $request, string $token, string $nomination): JsonResponse
    {
        $link = $this->open($token);
        abort_unless(in_array($nomination, $link->nomination_ids, true), 404);

        $data = $request->validate([
            'decision' => ['required', 'string', 'in:approved,rejected'],
            'note' => ['nullable', 'string', 'max:500'],
            'scheduled_on' => ['nullable', 'date_format:Y-m-d', 'after_or_equal:today', 'prohibited_if:decision,rejected'],
        ]);

        $record = InfluencerNomination::query()->findOrFail($nomination);

        try {
            $decided = $this->nominations->decide($record, $data['decision'], $data['note'] ?? null, null, $data['scheduled_on'] ?? null);
        } catch (RuntimeException $e) {
            return ApiResponse::error($e->getMessage(), status: 422);
        }

        $decided->forceFill(['decided_via_link_id' => $link->getKey()])->save();

        return ApiResponse::success($this->shape($decided->load('influencer'), $link), 'Answer recorded.');
    }

    private function open(string $token): NominationLink
    {
        abort_unless(Portal::Influencers->isEnabled(), 404);

        // One lookup by the token's hash, before any tenant is known; nothing else is read unscoped.
        $link = NominationLink::query()->withoutGlobalScopes()->where('token_hash', NominationLink::hash($token))->first();

        abort_if($link === null || ! $link->isOpen(), 404);

        $this->tenants->setTenantId($link->tenant_id);

        return $link;
    }

    /** @return array<string, mixed> */
    private function shape(InfluencerNomination $n, NominationLink $link): array
    {
        return [
            'id' => (string) $n->getKey(),
            'status' => $n->status,
            'name' => $n->influencer?->name,
            'handle' => $n->influencer?->handle,
            'platform' => $n->influencer?->primary_platform,
            'followers' => $n->influencer?->followers,
            'why' => $n->rationale,
            'fee' => $link->show_fees && $n->proposed_fee !== null ? (string) $n->proposed_fee : null,
            'currency' => $link->show_fees ? $n->currency : null,
            'note' => $n->decision_note,
            'scheduled_on' => $n->scheduled_on?->toDateString(),
        ];
    }
}
