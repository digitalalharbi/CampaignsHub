<?php

declare(strict_types=1);

namespace App\Domains\Influencers\Http\Controllers;

use App\Domains\Audit\AuditLogger;
use App\Domains\Influencers\Models\CreatorList;
use App\Domains\Influencers\Models\CreatorListItem;
use App\Domains\Influencers\Models\CreatorSavedSearch;
use App\Domains\Influencers\Models\Influencer;
use App\Domains\Influencers\Services\CreatorAnalysis;
use App\Domains\Influencers\Services\CreatorDirectory;
use App\Domains\Influencers\Services\CreatorLibrary;
use App\Domains\Social\Models\SocialPost;
use App\Domains\Social\Models\SocialProfile;
use App\Domains\Tenancy\Context\TenantContext;
use App\Domains\Tenancy\Enums\Portal;
use App\Domains\Tenancy\Services\ClientScopeResolver;
use App\Http\Controllers\Controller;
use App\Support\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;

/** CREATOR-NETWORK-001 — the creator network: discover, search, a creator's profile, lists and import. */
final class CreatorNetworkController extends Controller
{
    private const PER_PAGE = 24;

    public function __construct(private readonly CreatorDirectory $directory, private readonly ClientScopeResolver $scopes) {}

    /** GET /influencers/network */
    public function discover(Request $request): JsonResponse
    {
        $this->can($request, 'influencers.view');
        $clients = $this->scopes->reachableClientIds($request->user());
        $contact = (bool) $request->user()->hasPermission('influencers.manage');
        $all = $this->directory->find([], $clients);
        $cards = fn ($list) => $this->directory->cards($list->take(8), $clients, $contact);
        $partnered = $this->directory->collaborations($all->pluck('id')->all(), $clients)->keys()->all();

        // The industries are whatever the roster says, the largest first; nothing is listed in code.
        $industries = $all->flatMap(fn (Influencer $i) => $i->categories ?? [])->countBy()->sortDesc()->keys()->take(3);

        $profiles = SocialProfile::query()->whereIn('influencer_id', $all->pluck('id')->all())->pluck('influencer_id', 'id');
        $names = $all->pluck('name', 'id');
        $content = SocialPost::query()->whereIn('social_profile_id', $profiles->keys())->whereNotNull('thumbnail_url')
            ->orderByDesc('published_at')->limit(12)->get()->toBase()->map(fn (SocialPost $p): array => [
                'id' => (string) $p->getKey(), 'thumbnail_url' => $p->thumbnail_url, 'views' => $p->views, 'url' => $p->url,
                'creator_id' => (string) $profiles[$p->social_profile_id], 'creator' => $names[$profiles[$p->social_profile_id]] ?? null,
            ])->all();

        return ApiResponse::success([
            'total' => $all->count(),
            'partnership' => $cards($all->filter(fn (Influencer $i): bool => in_array((string) $i->getKey(), $partnered, true))),
            'industries' => $industries->map(fn (string $name): array => [
                'name' => $name, 'count' => $all->filter(fn (Influencer $i): bool => in_array($name, $i->categories ?? [], true))->count(), 'creators' => $cards($all->filter(fn (Influencer $i): bool => in_array($name, $i->categories ?? [], true))),
            ])->values()->all(),
            'content' => $content,
            'popular' => $cards($all),
            'can_manage' => $contact,
        ]);
    }

    /** GET /influencers/network/creators */
    public function creators(Request $request): JsonResponse
    {
        $this->can($request, 'influencers.view');
        $filters = $request->validate($this->filterRules() + ['page' => ['sometimes', 'integer', 'min:1']]);
        $clients = $this->scopes->reachableClientIds($request->user());
        $found = $this->directory->find($filters, $clients);
        $page = (int) ($filters['page'] ?? 1);

        return ApiResponse::success([
            'creators' => $this->directory->cards($found->forPage($page, self::PER_PAGE)->values(), $clients, (bool) $request->user()->hasPermission('influencers.manage')),
            'total' => $found->count(),
            'next_page' => $found->count() > $page * self::PER_PAGE ? $page + 1 : null,
        ]);
    }

    /** GET /influencers/network/creators/{influencer} */
    public function creator(Request $request, Influencer $influencer, CreatorLibrary $library, CreatorAnalysis $analysis): JsonResponse
    {
        $this->can($request, 'influencers.view');
        $clients = $this->scopes->reachableClientIds($request->user());
        $card = $this->directory->cards(collect([$influencer]), $clients, (bool) $request->user()->hasPermission('influencers.manage'))[0];
        $work = $this->directory->collaborations([(string) $influencer->getKey()], $clients)->get((string) $influencer->getKey(), collect());

        return ApiResponse::success([
            'creator' => $card,
            'metrics' => $influencer->metrics,
            'audience' => $influencer->audience,
            'accounts' => $analysis->accounts($library->accounts((string) $influencer->getKey())),
            'ads' => $analysis->ads(
                $work->map(fn ($c): string => (string) $c->getKey())->all(),
                $work->mapWithKeys(fn ($c): array => [(string) $c->getKey() => ['title' => $c->title, 'brand' => $c->client?->name]])->all(),
            ),
            'follower_change' => $analysis->followerChange($influencer),
            'work' => $work->map(fn ($c): array => ['id' => (string) $c->getKey(), 'title' => $c->title, 'brand' => $c->client?->name, 'status' => $c->status])->values()->all(),
        ]);
    }

    /** GET /influencers/network/lists */
    public function lists(Request $request): JsonResponse
    {
        $this->can($request, 'influencers.view');
        $counts = CreatorListItem::query()->selectRaw('creator_list_id, count(*) as n')->groupBy('creator_list_id')->pluck('n', 'creator_list_id');

        return ApiResponse::success(CreatorList::query()->orderBy('name')->get()->map(fn (CreatorList $l): array => [
            'id' => (string) $l->getKey(), 'name' => $l->name, 'count' => (int) ($counts[$l->getKey()] ?? 0),
        ])->all());
    }

    /** POST /influencers/network/lists */
    public function createList(Request $request): JsonResponse
    {
        $this->can($request, 'influencers.manage');
        $data = $request->validate(['name' => ['required', 'string', 'max:120']]);
        $list = CreatorList::create(['name' => $data['name'], 'created_by' => $request->user()->getKey()]);

        return ApiResponse::success(['id' => (string) $list->getKey(), 'name' => $list->name, 'count' => 0], status: 201);
    }

    /** GET /influencers/network/lists/{list} */
    public function list(Request $request, string $list): JsonResponse
    {
        $this->can($request, 'influencers.view');
        $model = CreatorList::query()->findOrFail($list);
        $clients = $this->scopes->reachableClientIds($request->user());
        $ids = CreatorListItem::query()->where('creator_list_id', $model->getKey())->pluck('influencer_id')->all();

        return ApiResponse::success([
            'id' => (string) $model->getKey(), 'name' => $model->name,
            'creators' => $this->directory->cards($this->directory->find(['ids' => $ids], $clients), $clients, (bool) $request->user()->hasPermission('influencers.manage')),
        ]);
    }

    /** DELETE /influencers/network/lists/{list} */
    public function deleteList(Request $request, string $list): JsonResponse
    {
        $this->can($request, 'influencers.manage');
        CreatorList::query()->findOrFail($list)->delete();

        return ApiResponse::success(['deleted' => true]);
    }

    /** POST /influencers/network/lists/{list}/creators */
    public function addToList(Request $request, string $list, TenantContext $tenant): JsonResponse
    {
        $this->can($request, 'influencers.manage');
        $model = CreatorList::query()->findOrFail($list);
        $data = $request->validate(['influencer_id' => ['required', 'uuid', Rule::exists('influencers', 'id')->where('tenant_id', $tenant->tenantId())]]);
        CreatorListItem::query()->firstOrCreate(['creator_list_id' => $model->getKey(), 'influencer_id' => $data['influencer_id']]);

        return ApiResponse::success(['added' => true]);
    }

    /** DELETE /influencers/network/lists/{list}/creators/{influencer} */
    public function removeFromList(Request $request, string $list, string $influencer): JsonResponse
    {
        $this->can($request, 'influencers.manage');
        CreatorList::query()->findOrFail($list);
        CreatorListItem::query()->where('creator_list_id', $list)->where('influencer_id', $influencer)->delete();

        return ApiResponse::success(['removed' => true]);
    }

    /** GET /influencers/network/searches — the reader's own. */
    public function searches(Request $request): JsonResponse
    {
        $this->can($request, 'influencers.view');

        return ApiResponse::success(CreatorSavedSearch::query()->where('user_id', $request->user()->getKey())->latest()->limit(20)->get(['id', 'title', 'filters']));
    }

    /** POST /influencers/network/searches */
    public function saveSearch(Request $request): JsonResponse
    {
        $this->can($request, 'influencers.view');
        $data = $request->validate(['title' => ['required', 'string', 'max:160'], 'filters' => ['required', 'array']]);
        $filters = validator($data['filters'], $this->filterRules())->validate();
        $search = CreatorSavedSearch::create(['user_id' => $request->user()->getKey(), 'title' => $data['title'], 'filters' => $filters]);

        return ApiResponse::success(['id' => (string) $search->getKey()], status: 201);
    }

    /**
     * POST /influencers/network/import — rows read from the person's own file.
     *
     * A creator is matched by handle and platform, else by handle; an empty cell changes nothing. Each imported figure
     * is stamped with the date and said to be imported.
     */
    public function import(Request $request, AuditLogger $audit): JsonResponse
    {
        $this->can($request, 'influencers.manage');
        $data = $request->validate([
            'rows' => ['required', 'array', 'min:1', 'max:500'],
            'rows.*.name' => ['required', 'string', 'max:255'],
            'rows.*.handle' => ['required', 'string', 'max:255'],
            'rows.*.platform' => ['required', Rule::in(['snapchat', 'tiktok', 'instagram', 'facebook', 'youtube', 'linkedin', 'x'])],
            'rows.*.followers' => ['nullable', 'integer', 'min:0'],
            'rows.*.views_28d' => ['nullable', 'integer', 'min:0'],
            'rows.*.returning_rate' => ['nullable', 'numeric', 'min:0', 'max:100'],
            'rows.*.story_views' => ['nullable', 'integer', 'min:0'],
            'rows.*.spotlight_views' => ['nullable', 'integer', 'min:0'],
            'rows.*.avg_view_time' => ['nullable', 'numeric', 'min:0'],
            'rows.*.category' => ['nullable', 'string', 'max:120'],
            'rows.*.country' => ['nullable', 'string', 'max:64'],
            'rows.*.email' => ['nullable', 'email', 'max:255'],
            'rows.*.audience' => ['nullable', 'array'],
            'rows.*.audience.*' => ['array'],
            'rows.*.audience.*.*' => ['numeric', 'min:0', 'max:100'],
        ]);

        [$created, $updated] = DB::transaction(function () use ($data): array {
            $created = $updated = 0;

            foreach ($data['rows'] as $row) {
                $handle = ltrim(trim($row['handle']), '@');
                $creator = Influencer::query()->whereRaw('lower(handle) = ?', [mb_strtolower($handle)])
                    ->where(fn ($q) => $q->whereNull('primary_platform')->orWhereRaw('lower(primary_platform) = ?', [$row['platform']]))->first();
                $creator === null ? $created++ : $updated++;
                $creator ??= new Influencer(['name' => $row['name'], 'handle' => $handle, 'primary_platform' => $row['platform'], 'status' => 'active']);

                $metrics = array_filter(array_intersect_key($row, array_flip(['views_28d', 'returning_rate', 'story_views', 'spotlight_views', 'avg_view_time'])), static fn ($v) => $v !== null);
                $creator->fill(array_filter([
                    'name' => $row['name'],
                    'followers' => $row['followers'] ?? null,
                    'country' => $row['country'] ?? null,
                    'contact_email' => $row['email'] ?? null,
                    'categories' => ($row['category'] ?? null) === null ? null : array_values(array_unique([...($creator->categories ?? []), $row['category']])),
                    'audience' => ($row['audience'] ?? []) === [] ? null : array_intersect_key($row['audience'], array_flip(['gender', 'ages', 'countries', 'interests'])),
                ], static fn ($v) => $v !== null));
                if ($metrics !== []) {
                    $creator->metrics = $metrics + ($creator->metrics ?? []) + ['source' => 'import'];
                    $creator->metrics = ['as_of' => now()->toDateString()] + $creator->metrics;
                }
                $creator->save();
            }

            return [$created, $updated];
        });

        $audit->log(action: 'influencers.network.imported', entityType: Influencer::class, entityId: (string) app(TenantContext::class)->tenantId(), after: ['created' => $created, 'updated' => $updated]);

        return ApiResponse::success(['created' => $created, 'updated' => $updated]);
    }

    /** @return array<string, list<mixed>> */
    private function filterRules(): array
    {
        return [
            'q' => ['sometimes', 'nullable', 'string', 'max:120'],
            'platform' => ['sometimes', 'nullable', Rule::in(['snapchat', 'tiktok', 'meta', 'youtube', 'linkedin', 'x'])],
            'category' => ['sometimes', 'nullable', 'string', 'max:120'],
            'country' => ['sometimes', 'nullable', 'string', 'max:64'],
            'min_followers' => ['sometimes', 'nullable', 'integer', 'min:0'],
            'min_views' => ['sometimes', 'nullable', 'integer', 'min:0'],
            'partnership' => ['sometimes', 'nullable', 'boolean'],
        ];
    }

    private function can(Request $request, string $permission): void
    {
        // Reachable through the agency portal too, so the portal gate alone does not close it with the service (INFL-OFF-001).
        abort_unless(Portal::Influencers->isEnabled(), 403, __('api.portal_unavailable'));
        abort_unless((bool) $request->user()?->hasPermission($permission), 403);
    }
}
