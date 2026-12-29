<?php

declare(strict_types=1);

namespace App\Domains\Platform\Http\Controllers;

use App\Domains\Access\Models\Role;
use App\Domains\Audit\Models\AuditLog;
use App\Domains\ClientWorkspaces\Models\ClientWorkspace;
use App\Domains\Integrations\Models\ProjectIntegrationBinding;
use App\Domains\Projects\Models\Project;
use App\Domains\Subscriptions\Models\Subscription;
use App\Domains\Tenancy\Context\TenantContext;
use App\Domains\Tenancy\Models\Membership;
use App\Domains\Tenancy\Models\Tenant;
use App\Domains\Tenancy\Scopes\TenantScope;
use App\Http\Controllers\Controller;
use App\Models\User;
use App\Support\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;

/**
 * Tenants, from the platform owner's side (ADMIN-001).
 *
 * The only surface in the product that lists tenants. It shows what the owner needs to run the
 * business — who exists, on what plan, active or suspended, how large — and deliberately not what
 * they are doing: no campaign names, no client names, no figures. Owning the platform is not a
 * reason to read a customer's work, and a console that made it effortless would see it happen
 * without anyone deciding to.
 *
 * Suspending is the one write here, and it is the reason the console exists at all: today a tenant
 * can only be suspended by editing the database by hand.
 */
final class PlatformTenantController extends Controller
{
    public function __construct(private readonly TenantContext $tenants) {}

    /** GET /api/v1/admin/tenants */
    public function index(Request $request): JsonResponse
    {
        $this->tenants->enterPlatformScope();

        $query = Tenant::query();

        /*
         * ADMIN-WORKSPACES-002 — the workspaces board orders by name, newest first, or the workspace used most recently, and
         * its tiles narrow to the plan's trial or to a workspace whose owner has not finished the first setup.
         */
        $sort = (string) $request->query('sort', 'name');
        if ($sort === 'newest') {
            $query->orderByDesc('created_at');
        } elseif ($sort === 'active') {
            $query->orderByRaw(
                'greatest((select max(m.last_used_at) from memberships m where m.tenant_id = tenants.id), '
                ."(select max(a.created_at) from audit_logs a where a.tenant_id = tenants.id and a.action = 'user.login')) desc nulls last"
            );
        }
        $query->orderBy('name');

        if (($status = $request->query('status')) !== null && $status !== '') {
            $query->where('status', $status);
        }
        if ($request->query('onboarding') === 'pending') {
            $query->whereNull('onboarding_completed_at');
        }
        if (($plan = trim((string) $request->query('plan', ''))) !== '') {
            $query->where('subscription_plan', $plan);
        }
        if (($term = trim((string) $request->query('q', ''))) !== '') {
            $query->where(function ($q) use ($term): void {
                $q->whereRaw('lower(name) like ?', ['%'.mb_strtolower($term).'%'])
                    ->orWhereRaw('lower(slug) like ?', ['%'.mb_strtolower($term).'%']);
            });
        }

        $page = $query->paginate(25);

        // Counted in two queries rather than per row, so a hundred tenants is not a hundred round trips.
        $ids = collect($page->items())->map(fn (Tenant $t) => $t->getKey())->all();
        $people = Membership::query()->whereIn('tenant_id', $ids)
            ->selectRaw('tenant_id, count(distinct user_id) as c')->groupBy('tenant_id')->pluck('c', 'tenant_id');
        $clients = ClientWorkspace::query()->whereIn('tenant_id', $ids)->whereNull('archived_at')
            ->selectRaw('tenant_id, count(*) as c')->groupBy('tenant_id')->pluck('c', 'tenant_id');
        // ADMIN-WORKSPACES-002 — what each row also says: live projects, ad accounts linked, when it was last used, and its owner.
        $projects = Project::query()->live()->whereIn('tenant_id', $ids)
            ->selectRaw('tenant_id, count(*) as c')->groupBy('tenant_id')->pluck('c', 'tenant_id');
        $accounts = ProjectIntegrationBinding::query()->whereIn('tenant_id', $ids)
            ->where('is_active', true)->where('purpose', 'advertising')
            ->selectRaw('tenant_id, count(distinct external_account_id) as c')->groupBy('tenant_id')->pluck('c', 'tenant_id');
        /*
         * ADMIN-WORKSPACES-003 — when the workspace was last used: the later of a member's last switch into it and a member's
         * last sign-in recorded in it. A switch alone left almost every row «لم تُستخدم» on Production, because a person with one
         * workspace never switches. A platform owner's visit is never a sign-in, so it never counts as use.
         */
        $lastUsed = Membership::query()->whereIn('tenant_id', $ids)
            ->selectRaw('tenant_id, max(last_used_at) as at')->groupBy('tenant_id')->pluck('at', 'tenant_id');
        $lastSignIn = DB::table('audit_logs')->whereIn('tenant_id', $ids)->where('action', 'user.login')
            ->selectRaw('tenant_id, max(created_at) as at')->groupBy('tenant_id')->pluck('at', 'tenant_id');
        // ADMIN-PLAN-WORDS-001 — the plan a workspace is actually on, from its subscription. The tenant column keeps the code it was
        // registered under («salla-subscribed», «trial») and read as the plan even after the owner moved the workspace to another.
        $plans = Subscription::query()->withoutGlobalScope(TenantScope::class)->with('plan')->whereIn('tenant_id', $ids)->get()->keyBy('tenant_id');
        $owners = DB::table('role_user')
            ->join('roles', 'roles.id', '=', 'role_user.role_id')
            ->join('users', 'users.id', '=', 'role_user.user_id')
            ->whereIn('roles.tenant_id', $ids)->where('roles.slug', 'tenant-owner')
            ->orderBy('users.id')
            ->get(['roles.tenant_id', 'users.name', 'users.email'])
            ->unique('tenant_id')->keyBy('tenant_id');

        return ApiResponse::success([
            'tenants' => collect($page->items())->map(fn (Tenant $t) => [
                'id' => (string) $t->getKey(),
                'name' => $t->name,
                'slug' => $t->slug,
                'status' => $t->status,
                'account_type' => $t->account_type,
                'subscription_plan' => $t->subscription_plan,
                'plan' => self::planOf($plans[$t->getKey()] ?? null),
                'onboarding_completed' => $t->onboarding_completed_at !== null,
                'people' => (int) ($people[$t->getKey()] ?? 0),
                'client_workspaces' => (int) ($clients[$t->getKey()] ?? 0),
                'projects' => (int) ($projects[$t->getKey()] ?? 0),
                'ad_accounts' => (int) ($accounts[$t->getKey()] ?? 0),
                'last_active_at' => self::latest($lastUsed[$t->getKey()] ?? null, $lastSignIn[$t->getKey()] ?? null),
                'owner' => isset($owners[$t->getKey()]) ? ['name' => $owners[$t->getKey()]->name, 'email' => $owners[$t->getKey()]->email] : null,
                'created_at' => $t->created_at?->toIso8601String(),
            ])->all(),
            'meta' => [
                'total' => $page->total(), 'page' => $page->currentPage(), 'per_page' => $page->perPage(),
                // The tiles count the whole platform, not the page or the search.
                'counts' => $this->counts(),
            ],
        ], 'Tenants.');
    }

    /**
     * ADMIN-PLAN-WORDS-001 — the subscription's plan, by its own names, and whether nothing is ever charged for it.
     *
     * @return array{code: ?string, name: ?string, name_ar: ?string, complimentary: bool}|null
     */
    private static function planOf(?Subscription $subscription): ?array
    {
        if ($subscription === null) {
            return null;
        }

        return [
            'code' => $subscription->plan?->code,
            'name' => $subscription->plan?->name,
            'name_ar' => $subscription->plan?->name_ar,
            'complimentary' => $subscription->isComplimentary(),
        ];
    }

    /**
     * ADMIN-WORKSPACES-002 — one grouped read for the board's tiles.
     *
     * @return array{all: int, active: int, suspended: int, trial: int, onboarding: int}
     */
    private function counts(): array
    {
        $row = Tenant::query()->toBase()->selectRaw(
            "count(*) as all_count,
             count(*) filter (where status = 'active') as active,
             count(*) filter (where status = 'suspended') as suspended,
             count(*) filter (where subscription_plan = 'trial') as trial,
             count(*) filter (where onboarding_completed_at is null) as onboarding"
        )->first();

        return [
            'all' => (int) ($row->all_count ?? 0),
            'active' => (int) ($row->active ?? 0),
            'suspended' => (int) ($row->suspended ?? 0),
            'trial' => (int) ($row->trial ?? 0),
            'onboarding' => (int) ($row->onboarding ?? 0),
        ];
    }

    /**
     * PATCH /api/v1/admin/tenants/{tenant}/status — body: { status, reason }.
     *
     * Suspending locks every person whose ONLY workspace is this one out of the product, so it is
     * recorded with a reason and an actor. `AccountSuspension` already makes the per-person decision
     * correctly: someone who also belongs elsewhere keeps that access.
     */
    public function updateStatus(Request $request, string $tenant): JsonResponse
    {
        $this->tenants->enterPlatformScope();

        $data = $request->validate([
            'status' => ['required', Rule::in(['active', 'suspended'])],
            // Either way it decides who can get in, so either way the record says why (ADMIN-FULL-CONTROL-001).
            'reason' => ['required', 'string', 'max:500'],
        ]);

        /** @var Tenant|null $model */
        $model = Tenant::query()->whereKey($tenant)->first();
        abort_if($model === null, 404);

        // The owner cannot suspend the workspace they are signed in through — but they belong to
        // none, so the real hazard is different: suspending the tenant that serves the public
        // request portal takes the intake form down for everyone.
        $wasPublicPortal = (bool) $model->is_default_portal;

        $before = $model->status;
        $model->forceFill(['status' => $data['status']])->save();

        AuditLog::create([
            'tenant_id' => $model->getKey(),
            'user_id' => $request->user()?->getKey(),
            'action' => 'platform.tenant.status_changed',
            'entity_type' => Tenant::class,
            'entity_id' => (string) $model->getKey(),
            'before' => ['status' => $before],
            'after' => ['status' => $data['status']],
            'reason' => $data['reason'] ?? null,
            'ip_address' => $request->ip(),
        ]);

        return ApiResponse::success([
            'tenant' => ['id' => (string) $model->getKey(), 'status' => $model->status],
            // Said plainly rather than blocked: the owner may genuinely need to do this, but should
            // not discover afterwards that public intake stopped.
            'public_intake_affected' => $wasPublicPortal && $data['status'] === 'suspended',
        ], 'Tenant status updated.');
    }

    /**
     * GET /api/v1/admin/tenants/{tenant} — one tenant's shape, still without its work.
     */
    public function show(string $tenant): JsonResponse
    {
        $this->tenants->enterPlatformScope();

        /** @var Tenant|null $model */
        $model = Tenant::query()->whereKey($tenant)->first();
        abort_if($model === null, 404);

        $memberships = Membership::query()->where('tenant_id', $model->getKey())->with('user')->get();
        // SUPERADMIN-MEMBERS-001 — the workspace's own roles, and which of them each person holds here.
        $roles = Role::query()->where('tenant_id', $model->getKey())->orderBy('name')->get(['id', 'slug', 'name', 'label']);
        $held = DB::table('role_user')->whereIn('role_id', $roles->pluck('id'))->get(['user_id', 'role_id'])
            ->groupBy('user_id')->map(fn ($rows) => $roles->whereIn('id', $rows->pluck('role_id'))->pluck('slug')->sort()->values()->all());

        return ApiResponse::success([
            'tenant' => [
                'id' => (string) $model->getKey(),
                'name' => $model->name,
                'slug' => $model->slug,
                'status' => $model->status,
                'account_type' => $model->account_type,
                'subscription_plan' => $model->subscription_plan,
                'plan' => self::planOf(Subscription::query()->withoutGlobalScope(TenantScope::class)->with('plan')->where('tenant_id', $model->getKey())->first()),
                'onboarding_completed' => $model->onboarding_completed_at !== null,
                'is_default_portal' => (bool) $model->is_default_portal,
                'created_at' => $model->created_at?->toIso8601String(),
            ],
            // Who can get in, and through which portal. The owner's job is access, not content.
            'people' => $memberships->map(fn (Membership $m) => [
                'user_id' => (string) $m->user_id,
                // SUPERADMIN-ACCESS-001 — the key the access actions take, and whether two-factor is on (never the secret).
                'user_uuid' => $m->user instanceof User ? $m->user->uuid : null,
                'mfa_enabled' => $m->user instanceof User && (bool) $m->user->two_factor_enabled,
                'name' => $m->user?->name,
                'email' => $m->user?->email,
                'portal' => $m->portal->value,
                'role' => $m->role,
                'roles' => $held[$m->user_id] ?? [],
                'is_platform_admin' => $m->user instanceof User && (bool) $m->user->is_platform_admin,
                // The account itself, separate from this membership's status (ADMIN-FULL-CONTROL-001).
                'disabled' => $m->user instanceof User && $m->user->disabled_at !== null,
                'status' => $m->status,
            ])->values()->all(),
            // ADMIN-WORKSPACES-003 — the name the workspace itself reads for each role, in both languages; the panel printed slugs.
            'available_roles' => $roles->map(fn (Role $r) => [
                'slug' => $r->slug, 'name' => $r->name, 'label' => ['ar' => $r->displayName(true), 'en' => $r->displayName(false)],
            ])->values()->all(),
            // Who has been asked and has not answered. Never the token or its hash.
            'pending_invitations' => DB::table('workspace_invitations')->where('tenant_id', $model->getKey())->whereNull('accepted_at')
                ->orderBy('created_at')->get(['id', 'email', 'role_slug', 'delivery_status', 'expires_at'])
                ->map(fn ($i) => [
                    'id' => (string) $i->id, 'email' => $i->email, 'role' => $i->role_slug, 'delivery_status' => $i->delivery_status,
                    'expires_at' => $i->expires_at === null ? null : Carbon::parse((string) $i->expires_at)->toIso8601String(),
                ])->values()->all(),
            'client_workspaces' => ClientWorkspace::query()
                ->where('tenant_id', $model->getKey())->whereNull('archived_at')->count(),
        ], 'Tenant.');
    }

    /**
     * The four categories OPS-002 names, as filters (OPS-002).
     *
     * The requirement is «an audit trail for every subscription change, payment, approval decision and
     * permission grant». A trail with no way to ask those four questions satisfies it only on paper:
     * the platform log runs to thousands of rows and `user.login` alone is over half of them, so the
     * entries that matter are unfindable by scrolling.
     *
     * Prefix matching against the action name, so a new `subscription.*` or `payment.*` action written
     * later is covered without anyone updating a list — which is the same reason the audit itself is an
     * observer rather than a call at each site.
     *
     * @var array<string, list<string>>
     */
    private const CATEGORIES = [
        'subscriptions' => ['subscription.', 'plan.', 'platform.subscription.'],
        'payments' => ['payment.'],
        'approvals' => ['registration.', 'account.state.', 'request.status_changed', 'request.converted'],
        'permissions' => ['settings.team.', 'project.member.', 'client.team_access', 'access.', 'platform.member.', 'platform.user.'],
        // ADMIN-AUDIT-002 — the three kinds that fill most of the trail, so each can be read apart from the rest.
        'sign_in' => ['user.login', 'user.logout', 'security.', 'auth.'],
        'connector' => ['mcp.'],
        'visits' => ['support.'],
    ];

    /**
     * GET /api/v1/admin/audit — the platform's own trail, newest first.
     *
     * Entries carry the actor's and workspace's NAMES, not only their ids. A trail that answers «who»
     * with a UUID answers nobody: the reader has to go and look it up somewhere else, which in practice
     * means the question goes unanswered. Resolved in two queries over the page, never per row.
     */
    public function audit(Request $request): JsonResponse
    {
        $this->tenants->enterPlatformScope();

        $category = (string) $request->query('category', '');
        $prefixes = self::CATEGORIES[$category] ?? null;

        $page = AuditLog::query()
            ->when($request->query('action'), fn ($q, $a) => $q->where('action', 'like', $a.'%'))
            ->when($prefixes !== null, fn ($q) => $q->where(function ($inner) use ($prefixes) {
                foreach ($prefixes as $prefix) {
                    $inner->orWhere('action', 'like', $prefix.'%');
                }
            }))
            ->orderByDesc('created_at')
            ->paginate(50);

        $entries = collect($page->items());
        $users = User::query()->whereIn('id', $entries->pluck('user_id')->filter()->unique())->pluck('name', 'id');
        /*
         * ADMIN-AUDIT-003 — which connector made a call. Owner 2026-12-28 read calls «قبل دقائق» he believed were yesterday's: the times
         * were right, but the row could not say who was calling. The token's own name says it («mcp:ChatGPT», «mcp:Claude»); a token
         * already cleared falls back to the caller's user agent. One query over the page, never per row.
         */
        $tokenIds = $entries->map(fn (AuditLog $l) => (string) (((array) $l->after)['token_id'] ?? ''))->filter()->unique()->values();
        $tokenNames = $tokenIds->isEmpty() ? collect() : DB::table('personal_access_tokens')->whereIn('id', $tokenIds->all())->pluck('name', 'id');
        $tenants = Tenant::query()->whereIn('id', $entries->pluck('tenant_id')->filter()->unique())->pluck('name', 'id');

        return ApiResponse::success([
            'entries' => $entries->map(fn (AuditLog $l) => [
                'id' => (string) $l->getKey(),
                'action' => $l->action,
                'category' => $this->categoryOf($l->action),
                'tenant_id' => $l->tenant_id === null ? null : (string) $l->tenant_id,
                // Null when the actor or workspace has since been deleted. Left null rather than
                // filled with «Unknown», which reads as a name and is not one.
                'tenant_name' => $l->tenant_id === null ? null : ($tenants[$l->tenant_id] ?? null),
                'user_id' => $l->user_id === null ? null : (string) $l->user_id,
                'user_name' => $l->user_id === null ? null : ($users[$l->user_id] ?? null),
                'before' => $l->before,
                'after' => $l->after,
                'reason' => $l->reason,
                'via' => self::via($tokenNames[((array) $l->after)['token_id'] ?? ''] ?? null, $l->user_agent),
                // PLATFORM-OWNER-ACCESS-001 — recorded for the platform only; the workspace's own trail does not show it.
                'platform_only' => (bool) $l->platform_only,
                'created_at' => $l->created_at?->toIso8601String(),
            ])->all(),
            'categories' => array_keys(self::CATEGORIES),
            'meta' => ['total' => $page->total(), 'page' => $page->currentPage(), 'per_page' => $page->perPage()],
        ], 'Audit trail.');
    }

    /** The connector a call came through: its token's name without the `mcp:` prefix, else what its user agent names, else null. */
    private static function via(?string $tokenName, ?string $userAgent): ?string
    {
        if (is_string($tokenName) && str_starts_with($tokenName, 'mcp:') && trim(substr($tokenName, 4)) !== '') {
            return trim(substr($tokenName, 4));
        }
        $agent = strtolower((string) $userAgent);

        return match (true) {
            str_contains($agent, 'openai') || str_contains($agent, 'chatgpt') => 'ChatGPT',
            str_contains($agent, 'claude') || str_contains($agent, 'anthropic') => 'Claude',
            default => null,
        };
    }

    /** The later of two moments, either of which may be missing; null only when both are. */
    private static function latest(mixed $a, mixed $b): ?string
    {
        $times = array_values(array_filter([$a, $b], static fn ($v) => $v !== null && $v !== ''));
        if ($times === []) {
            return null;
        }

        return collect($times)->map(fn ($v) => Carbon::parse((string) $v))->max()?->toIso8601String();
    }

    /** Which of the four an action belongs to, or null for everything else. */
    private function categoryOf(?string $action): ?string
    {
        if ($action === null) {
            return null;
        }

        foreach (self::CATEGORIES as $name => $prefixes) {
            foreach ($prefixes as $prefix) {
                if (str_starts_with($action, $prefix)) {
                    return $name;
                }
            }
        }

        return null;
    }
}
