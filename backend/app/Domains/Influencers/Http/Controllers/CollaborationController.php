<?php

declare(strict_types=1);

namespace App\Domains\Influencers\Http\Controllers;

use App\Domains\Audit\AuditLogger;
use App\Domains\Campaigns\Models\UnifiedCampaign;
use App\Domains\ClientWorkspaces\Models\ClientWorkspace;
use App\Domains\Influencers\Models\InfluencerCollaboration;
use App\Domains\Influencers\Models\InfluencerDeliverable;
use App\Domains\Influencers\Services\CreatorAnalysis;
use App\Domains\Tenancy\Context\TenantContext;
use App\Domains\Tenancy\Services\ClientScopeResolver;
use App\Http\Controllers\Controller;
use App\Support\ApiResponse;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

/**
 * Collaborations and their deliverables (INFL-001).
 *
 * Unlike the roster, this IS narrowed by the membership's client scope, through the same
 * `ClientScopeResolver` every other client-bound surface uses — an account manager responsible for
 * three clients sees three clients' agreements and no others. There is no second isolation mechanism
 * here to drift out of step with the first.
 *
 * Money is two separate figures. `agreed_fee` is billed to the client; `influencer_fee` is paid to
 * the creator; the margin between them is derived, and only for someone allowed to see costs. A
 * caller without that permission gets neither the creator's fee nor the margin — not a zero, and not
 * a rounded figure that could be worked backwards.
 */
final class CollaborationController extends Controller
{
    public function __construct(private readonly ClientScopeResolver $scopes) {}

    /** GET /api/v1/influencers/collaborations */
    public function index(Request $request): JsonResponse
    {
        $user = $request->user();
        abort_unless($user?->hasPermission('influencers.view'), 403);

        $query = InfluencerCollaboration::query()
            ->with(['influencer', 'client', 'deliverables'])
            ->orderByDesc('created_at');

        $this->constrain($query, $request);

        if (($status = $request->query('status')) !== null && $status !== '') {
            $query->where('status', $status);
        }
        if (($client = $request->query('client_id')) !== null && $client !== '') {
            $query->where('client_workspace_id', $client);
        }

        // Counted over everything this reader reaches, not over the page: a step's number must not change with paging.
        $staged = (clone $query)->get()->mapWithKeys(fn (InfluencerCollaboration $c): array => [(string) $c->getKey() => $c->stage()]);
        if (($stage = (string) $request->query('stage', '')) !== '') {
            $query->whereKey($staged->filter(fn (string $s): bool => $s === $stage)->keys()->all());
        }

        $page = $query->paginate(25);
        $canSeeCosts = (bool) $user->hasPermission('influencers.view_costs');

        return ApiResponse::success([
            'collaborations' => collect($page->items())
                ->map(fn (InfluencerCollaboration $c) => $this->present($c, $canSeeCosts))->all(),
            'meta' => ['total' => $page->total(), 'page' => $page->currentPage(), 'per_page' => $page->perPage()],
            'can_manage' => (bool) $user->hasPermission('influencers.manage'),
            'can_see_costs' => $canSeeCosts,
            'stages' => collect(InfluencerCollaboration::STAGES)->mapWithKeys(fn (string $s): array => [$s => $staged->filter(fn (string $v): bool => $v === $s)->count()])->all(),
        ], 'Collaborations.');
    }

    /** POST /api/v1/influencers/collaborations */
    public function store(Request $request): JsonResponse
    {
        $user = $request->user();
        abort_unless($user?->hasPermission('influencers.manage'), 403);

        $data = $request->validate([
            'influencer_id' => ['required', 'string', Rule::exists('influencers', 'id')],
            'client_workspace_id' => ['nullable', 'string', Rule::exists('client_workspaces', 'id')],
            // SEC-3 — a campaign of THIS tenant only; a bare exists() accepted any company's campaign id.
            'campaign_id' => ['nullable', 'string', Rule::exists('unified_campaigns', 'id')->where('tenant_id', app(TenantContext::class)->tenantId())],
            'title' => ['required', 'string', 'max:255'],
            'status' => ['nullable', 'string', 'max:64'],
            'currency' => ['nullable', 'string', 'size:3'],
            'agreed_fee' => ['nullable', 'numeric', 'min:0'],
            'influencer_fee' => ['nullable', 'numeric', 'min:0'],
            'starts_on' => ['nullable', 'date'],
            'ends_on' => ['nullable', 'date', 'after_or_equal:starts_on'],
            'brief' => ['nullable', 'string', 'max:10000'],
            'internal_notes' => ['nullable', 'string', 'max:5000'],
        ]);

        // A collaboration for a client the caller cannot reach would be invisible the moment it was
        // saved — and would hand that client's name to someone with no access to it.
        if (($clientId = $data['client_workspace_id'] ?? null) !== null) {
            abort_unless($this->scopes->canReach($user, (string) $clientId), 403);
            abort_unless(
                ClientWorkspace::query()->whereKey($clientId)->exists(),
                404,
            );
        }

        // SEC-3 — the campaign fixes which project (and so which client) this collaboration's codes attribute for:
        // it must sit under the client named here, and under a client the caller can reach.
        if (($campaignId = $data['campaign_id'] ?? null) !== null) {
            $campaignClient = UnifiedCampaign::withoutGlobalScopes()
                ->join('projects', 'projects.id', '=', 'unified_campaigns.project_id')
                ->where('unified_campaigns.id', $campaignId)
                ->value('projects.client_workspace_id');

            if (($data['client_workspace_id'] ?? null) !== null && (string) $campaignClient !== (string) $data['client_workspace_id']) {
                throw ValidationException::withMessages(['campaign_id' => ['This campaign belongs to a different client.']]);
            }
            abort_unless($campaignClient === null || $this->scopes->canReach($user, (string) $campaignClient), 403);
        }

        $collaboration = InfluencerCollaboration::create($data);

        return ApiResponse::success(
            ['collaboration' => $this->present($collaboration->load(['influencer', 'client', 'deliverables']), true)],
            'Collaboration created.',
            [],
            201,
        );
    }

    /** GET /api/v1/influencers/collaborations/{collaboration} */
    public function show(Request $request, string $collaboration): JsonResponse
    {
        $user = $request->user();
        abort_unless($user?->hasPermission('influencers.view'), 403);

        $model = $this->reachable($request, $collaboration);

        return ApiResponse::success(
            ['collaboration' => $this->present($model, (bool) $user->hasPermission('influencers.view_costs'))],
            'Collaboration.',
        );
    }

    /**
     * PUT /api/v1/influencers/collaborations/{collaboration}/ad-rights (PARTNERSHIP-RIGHTS-001).
     *
     * The period and channels the creator's content may be promoted in, and the platform code if one was given. The code
     * is never returned; sending none keeps the stored one, sending an empty string removes it.
     */
    public function adRights(Request $request, string $collaboration): JsonResponse
    {
        $user = $request->user();
        abort_unless($user?->hasPermission('influencers.manage'), 403);
        $model = $this->reachable($request, $collaboration);

        $data = $request->validate([
            'from' => ['nullable', 'date', 'required_with:channels'],
            'until' => ['nullable', 'date', 'required_with:from', 'after_or_equal:from'],
            'channels' => ['array'],
            'channels.*' => [Rule::in(['snapchat', 'tiktok', 'meta', 'google', 'x', 'linkedin'])],
            'partnership_code' => ['sometimes', 'nullable', 'string', 'max:500'],
        ]);

        $model->forceFill([
            'ad_rights_from' => $data['from'] ?? null,
            'ad_rights_until' => $data['until'] ?? null,
            'ad_rights_channels' => array_values(array_unique($data['channels'] ?? [])),
        ] + (array_key_exists('partnership_code', $data) ? ['partnership_code' => $data['partnership_code'] ?: null] : []))->save();

        return ApiResponse::success(
            ['collaboration' => $this->present($model->load(['influencer', 'client', 'deliverables']), (bool) $user->hasPermission('influencers.view_costs'))],
            'Ad rights saved.',
        );
    }

    /**
     * PUT /api/v1/influencers/collaborations/{collaboration}/paid (INFLUENCER-PIPELINE-001).
     *
     * Records that the creator was paid, or takes the record back. Nothing is sent or moved; it takes the permission to
     * see costs as well as to manage, because it is a statement about money.
     */
    public function paid(Request $request, string $collaboration, AuditLogger $audit): JsonResponse
    {
        $user = $request->user();
        abort_unless($user?->hasPermission('influencers.manage') && $user->hasPermission('influencers.view_costs'), 403);

        $model = $this->reachable($request, $collaboration);
        $data = $request->validate(['paid' => ['required', 'boolean']]);
        $before = $model->creator_paid_at?->toIso8601String();
        $model->forceFill(['creator_paid_at' => $data['paid'] ? ($model->creator_paid_at ?? now()) : null])->save();

        $audit->log(
            action: 'influencers.collaboration.paid_recorded',
            entityType: InfluencerCollaboration::class,
            entityId: (string) $model->getKey(),
            before: ['creator_paid_at' => $before],
            after: ['creator_paid_at' => $model->creator_paid_at?->toIso8601String()],
            userId: (int) $user->getKey(),
            tenantId: (string) $model->tenant_id,
        );

        return ApiResponse::success(['collaboration' => $this->present($model->load(['influencer', 'client', 'deliverables']), true)], 'Saved.');
    }

    /** POST /api/v1/influencers/collaborations/{collaboration}/deliverables */
    public function addDeliverable(Request $request, string $collaboration): JsonResponse
    {
        $user = $request->user();
        abort_unless($user?->hasPermission('influencers.manage'), 403);

        $model = $this->reachable($request, $collaboration);

        $data = $request->validate([
            'type' => ['required', 'string', 'max:64'],
            'platform' => ['nullable', 'string', 'max:64'],
            'due_on' => ['nullable', 'date'],
        ]);

        $model->deliverables()->create($data + ['tenant_id' => $model->tenant_id, 'status' => 'pending']);

        return ApiResponse::success(
            ['collaboration' => $this->present($model->fresh(['influencer', 'client', 'deliverables']), (bool) $user->hasPermission('influencers.view_costs'))],
            'Deliverable added.',
            [],
            201,
        );
    }

    /**
     * PATCH /api/v1/influencers/collaborations/{collaboration}/deliverables/{deliverable}.
     *
     * The timestamps are set from the STATUS rather than accepted from the caller: a deliverable
     * marked published with no `published_at`, or approved with a date someone typed, makes the
     * "what is late?" question unanswerable.
     */
    public function updateDeliverable(Request $request, string $collaboration, string $deliverable): JsonResponse
    {
        $user = $request->user();
        abort_unless($user?->hasPermission('influencers.manage'), 403);

        $model = $this->reachable($request, $collaboration);

        /** @var InfluencerDeliverable|null $item */
        $item = $model->deliverables()->whereKey($deliverable)->first();
        abort_if($item === null, 404);

        $data = $request->validate([
            'status' => ['required', Rule::in(['pending', 'submitted', 'approved', 'rejected', 'published', 'cancelled'])],
            'submitted_url' => ['nullable', 'url', 'max:2048'],
            'feedback' => ['nullable', 'string', 'max:5000'],
            'due_on' => ['nullable', 'date'],
        ]);

        $item->fill($data);

        match ($data['status']) {
            'submitted' => $item->submitted_at = now(),
            'approved' => $item->approved_at = now(),
            'published' => $item->published_at = now(),
            default => null,
        };

        $item->save();

        return ApiResponse::success(
            ['collaboration' => $this->present($model->fresh(['influencer', 'client', 'deliverables']), (bool) $user->hasPermission('influencers.view_costs'))],
            'Deliverable updated.',
        );
    }

    /**
     * POST /api/v1/influencers/collaborations/{collaboration}/send-terms (INFL-002).
     *
     * The moment an internal draft becomes an OFFER. Until this is called the creator cannot see the
     * collaboration at all — which is the point: fees get argued about internally, and a creator
     * watching that happen would be reading a negotiation about themselves.
     *
     * Refuses when there is nobody to offer it to, and when there is no fee to offer. Both were
     * silent failures worth naming: the first sends terms into a void and looks successful, and the
     * second shows a creator an agreement with a blank where their pay should be.
     */
    public function sendTerms(Request $request, string $collaboration): JsonResponse
    {
        $user = $request->user();
        abort_unless($user?->hasPermission('influencers.manage'), 403);

        $model = $this->reachable($request, $collaboration);

        abort_unless(
            $model->influencer?->hasPortalAccess() === true,
            422,
            'This creator has no portal access yet. Grant it from the roster first.',
        );

        abort_if(
            $model->influencer_fee === null,
            422,
            'Set what the creator is paid before sending terms.',
        );

        // Re-sending is how revised terms reach someone who already answered, so the previous answer
        // is cleared. Leaving a stale "declined" against new terms would hide the fresh offer.
        $model->forceFill([
            'terms_sent_at' => now(),
            'creator_decision' => null,
            'creator_responded_at' => null,
            'creator_decline_reason' => null,
            'status' => 'awaiting_creator',
        ])->save();

        return ApiResponse::success(
            ['collaboration' => $this->present(
                $model->fresh(['influencer', 'client', 'deliverables']),
                (bool) $user->hasPermission('influencers.view_costs'),
            )],
            'Terms sent to the creator.',
        );
    }

    /** The collaboration, or 404 — including when it exists but sits outside the caller's client scope. */
    private function reachable(Request $request, string $id): InfluencerCollaboration
    {
        $query = InfluencerCollaboration::query()
            ->with(['influencer', 'client', 'deliverables'])
            ->whereKey($id);

        $this->constrain($query, $request);

        $model = $query->first();
        abort_if($model === null, 404);

        return $model;
    }

    /**
     * The client ceiling. A collaboration with no client is agency-internal and stays visible; a
     * scoped caller sees those plus the ones for clients they hold.
     *
     * @param  Builder<InfluencerCollaboration>  $query
     */
    private function constrain($query, Request $request): void
    {
        $ids = $this->scopes->reachableClientIds($request->user());

        if ($ids === null) {
            return;
        }

        $query->where(function ($q) use ($ids): void {
            $q->whereNull('client_workspace_id')->orWhereIn('client_workspace_id', $ids);
        });
    }

    /** @return array<string, mixed> */
    private function present(InfluencerCollaboration $c, bool $canSeeCosts): array
    {
        $deliverables = $c->deliverables ?? collect();
        // CONTENT-LIBRARY-001 — the player, picture and figures of each piece, for the library of them.
        $media = $c->deliverables === null ? [] : app(CreatorAnalysis::class)->media($c->deliverables, $c->influencer_id);

        return array_merge([
            'id' => (string) $c->getKey(),
            'title' => $c->title,
            'status' => $c->status,
            'stage' => $c->stage(),
            'currency' => $c->currency,
            // Billed to the client — visible to anyone who may read collaborations, because it is
            // the number the client themselves will see on an invoice.
            'agreed_fee' => $c->agreed_fee === null ? null : (string) $c->agreed_fee,
            'starts_on' => $c->starts_on?->toDateString(),
            'ends_on' => $c->ends_on?->toDateString(),
            'brief' => $c->brief,
            // The code itself never leaves the server; whether one is held does.
            'ad_rights' => [
                'state' => $c->adRightsState(),
                'from' => $c->ad_rights_from?->toDateString(),
                'until' => $c->ad_rights_until?->toDateString(),
                'channels' => $c->ad_rights_channels ?? [],
                'has_code' => $c->getRawOriginal('partnership_code') !== null,
            ],
            'influencer' => $c->influencer === null ? null : [
                'id' => (string) $c->influencer->getKey(),
                'name' => $c->influencer->name,
                'handle' => $c->influencer->handle,
                'primary_platform' => $c->influencer->primary_platform,
            ],
            'client' => $c->client === null ? null : [
                'id' => (string) $c->client->getKey(),
                'name' => $c->client->name,
            ],
            /*
             * Where this stands with the creator (INFL-002). Shown to every operator who may read
             * collaborations, not gated behind `view_costs`: "have they said yes?" is a scheduling
             * question, not a financial one, and an account manager who cannot see costs still needs
             * to know whether the work is agreed.
             */
            'agreement' => [
                'offered_at' => $c->terms_sent_at?->toIso8601String(),
                'decision' => $c->creator_decision,
                'responded_at' => $c->creator_responded_at?->toIso8601String(),
                'decline_reason' => $c->creator_decline_reason,
                'creator_has_access' => $c->influencer?->hasPortalAccess() ?? false,
                // The backend's own answer to "may I press Send terms?", so the interface does not
                // offer a button this controller would refuse.
                'can_send_terms' => ($c->influencer?->hasPortalAccess() ?? false) && $c->influencer_fee !== null,
            ],
            'deliverables' => $deliverables->map(fn (InfluencerDeliverable $d) => [
                'id' => (string) $d->getKey(),
                'type' => $d->type,
                'platform' => $d->platform,
                'status' => $d->status,
                'due_on' => $d->due_on?->toDateString(),
                'submitted_url' => $d->submitted_url,
                'published_at' => $d->published_at?->toIso8601String(),
                'is_overdue' => $d->isOverdue(),
                'feedback' => $d->feedback,
            ] + ($media[(string) $d->getKey()] ?? []))->values()->all(),
            // The progress line everyone asks for, which a single collaboration status cannot give.
            'progress' => [
                'total' => $deliverables->count(),
                'published' => $deliverables->where('status', 'published')->count(),
                'overdue' => $deliverables->filter(fn (InfluencerDeliverable $d) => $d->isOverdue())->count(),
            ],
        ], $canSeeCosts ? [
            'influencer_fee' => $c->influencer_fee === null ? null : (string) $c->influencer_fee,
            'margin' => $c->margin(),
            'internal_notes' => $c->internal_notes,
        ] : []);
    }
}
