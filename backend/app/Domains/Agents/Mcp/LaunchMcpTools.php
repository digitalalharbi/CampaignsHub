<?php

declare(strict_types=1);

namespace App\Domains\Agents\Mcp;

use App\Domains\Agents\Http\Middleware\ConfineMcpTokens;
use App\Domains\Audit\AuditLogger;
use App\Domains\Campaigns\Launch\JourneyPlanner;
use App\Domains\Campaigns\Launch\LaunchPlan;
use App\Domains\Campaigns\Launch\LaunchPlanService;
use App\Domains\Projects\Models\Project;
use App\Models\User;
use Illuminate\Validation\ValidationException;
use InvalidArgumentException;
use Throwable;

/**
 * MCP-LAUNCH-001 — Owner 2026-12-05: launch a whole campaign from the conversation and switch it on, with one approval.
 *
 * It is the launch wizard's own door, not a second one: the same `LaunchPlanService` that the wizard and the in-app assistant
 * use, the same draft (a plan drafted here opens in the wizard and the other way round), the same per-account review, the same
 * spend token and the same publish (campaign → ad set → ad → run, each step through the write service the control tab uses, a step that holds a
 * platform id never sent twice). Reading and drafting send nothing to any platform. Publishing is offered only to a token made
 * to decide (`mcp:decide`, the platform owner's connection among them), needs `confirm` and, when the plan runs its campaigns,
 * the spend token the draft returned — proof the person saw what will be spent. The person's own permissions are checked again
 * inside (`campaigns.create`, and `campaigns.launch` to run). Every step is audited by the service as it is from the wizard.
 */
final class LaunchMcpTools
{
    public const OPTIONS = 'get_launch_options';

    public const PAGES = 'get_launch_meta_pages';

    public const TIKTOK = 'get_launch_tiktok_identities';

    public const STRATEGY = 'get_launch_strategy';

    public const DRAFT = 'draft_launch_plan';

    public const LIST = 'list_launch_plans';

    public const PUBLISH = 'publish_launch_plan';

    /** Creatives offered per platform: the most recent, enough to choose from without filling the conversation. */
    private const CREATIVES_PER_PROVIDER = 40;

    public function __construct(private readonly LaunchPlanService $plans, private readonly AuditLogger $audit) {}

    /** @return list<string> */
    public static function names(): array
    {
        return [self::OPTIONS, self::PAGES, self::TIKTOK, self::STRATEGY, self::DRAFT, self::LIST, self::PUBLISH];
    }

    public static function handles(string $name): bool
    {
        return in_array($name, self::names(), true);
    }

    /** Drafting saves a plan and publishing reaches the platforms: both commit money, so both need the money a person may see. */
    public static function commitsMoney(string $name): bool
    {
        return $name === self::DRAFT || $name === self::PUBLISH;
    }

    /** @return array<string, string> tool => the permission the person must hold */
    public static function permissions(): array
    {
        return [
            self::OPTIONS => 'campaigns.view', self::PAGES => 'campaigns.view', self::TIKTOK => 'campaigns.view', self::STRATEGY => 'campaigns.view', self::LIST => 'campaigns.view',
            self::DRAFT => 'campaigns.create', self::PUBLISH => 'campaigns.create',
        ];
    }

    /** @return list<array<string, mixed>> */
    public static function specs(): array
    {
        $project = ['type' => 'string', 'description' => 'From list_projects.'];
        $byProvider = ['type' => 'object', 'description' => 'Platform => value, e.g. {"meta": "…", "snapchat": "…"}.'];

        return [
            [
                'name' => self::OPTIONS,
                'description' => 'What a new campaign can be launched with in this project: each ad account (id, platform, name, currency, whether it can be written to now, the objectives it accepts, how ready its measurement is), each platform\'s objectives, optimisation goals, bid strategies and placements, the synced creatives that can be reused (by platform), and whether this person may run campaigns. Read it before drafting. Changes nothing.',
                'inputSchema' => ['type' => 'object', 'properties' => ['project_id' => $project], 'required' => ['project_id'], 'additionalProperties' => false],
            ],
            [
                'name' => self::PAGES,
                'description' => 'The Facebook Pages a new Meta ad can be published under, read live from Meta for one Meta ad account of this project. Needed when the Meta ad is a new link ad (no synced creative chosen).',
                'inputSchema' => ['type' => 'object', 'properties' => ['project_id' => $project, 'external_account_id' => ['type' => 'string', 'description' => 'A Meta account id from get_launch_options.']], 'required' => ['project_id', 'external_account_id'], 'additionalProperties' => false],
            ],
            [
                'name' => self::TIKTOK,
                'description' => 'The TikTok profiles a new TikTok ad can be published under, read live from TikTok for one TikTok ad account of this project, each with its recent posts (item_id, caption, still). To run one post as a Spark ad, put ad.tiktok {item_id, identity {type, id, bc}, call_to_action} in draft_launch_plan; the post\'s own caption is shown, so no ad text is needed.',
                'inputSchema' => ['type' => 'object', 'properties' => ['project_id' => $project, 'external_account_id' => ['type' => 'string', 'description' => 'A TikTok account id from get_launch_options.']], 'required' => ['project_id', 'external_account_id'], 'additionalProperties' => false],
            ],
            [
                'name' => self::STRATEGY,
                'description' => 'For a business goal, the objective each ad account of this project has earned from what it was seen to measure: stage, objective, the event to optimise for, and what is still missing. A proposal only; changes nothing.',
                'inputSchema' => ['type' => 'object', 'properties' => ['project_id' => $project, 'goal' => ['type' => 'string', 'enum' => JourneyPlanner::GOALS]], 'required' => ['project_id', 'goal'], 'additionalProperties' => false],
            ],
            [
                'name' => self::DRAFT,
                'description' => 'Create or change a DRAFT launch plan: one campaign on one or more ad accounts, with its ad set and ad. Saves the plan (the same one the launch wizard opens) and sends NOTHING to any platform. Answers with every account\'s problems (fix them before publishing) and the spend it commits to, with spend.ack_token. Pass plan_id to change a draft; fields you leave out are kept. Budgets are daily, in each account\'s currency. launch true (the default) switches the campaigns on once created; false creates them paused. Follow the person\'s naming style for names. Show the person the whole plan and its daily spend before publishing.',
                'inputSchema' => ['type' => 'object', 'properties' => [
                    'project_id' => $project,
                    'plan_id' => ['type' => 'string', 'description' => 'Leave out to start a new plan.'],
                    'name' => ['type' => 'string', 'description' => 'The campaign name, unique in the project.'],
                    'business_goal' => ['type' => 'string', 'enum' => JourneyPlanner::GOALS],
                    'objective' => ['type' => 'string', 'description' => 'The objective token for every platform not named in objectives.'],
                    'objectives' => $byProvider + ['description' => 'Platform => that platform\'s objective token (see get_launch_options or get_launch_strategy).'],
                    'accounts' => ['type' => 'array', 'description' => 'The ad accounts to launch on, each with its daily budget.', 'items' => ['type' => 'object', 'properties' => [
                        'external_account_id' => ['type' => 'string'], 'daily_budget' => ['type' => 'number'],
                    ], 'required' => ['external_account_id']]],
                    'ad_set' => ['type' => 'object', 'description' => 'name, optimization_goal (platform => goal), countries (ISO codes, e.g. ["SA"]), daily_budget, bid_amount (platform => number; Google needs one), starts_at, ends_at (after starts_at; leave both out to run continuously), age_min and age_max (13-65; leave out for no limit), genders (all, male or female).'],
                    'ad' => ['type' => 'object', 'description' => 'name; creative_id (platform => a creative id from get_launch_options); for a new Meta link ad page_id {"meta": "…"} and meta {message, call_to_action}; for TikTok tiktok {ad_text, call_to_action} with a synced creative, or tiktok {item_id, identity {type, id, bc}, call_to_action} to run one post of a profile from get_launch_tiktok_identities as a Spark ad; for Google google {headlines (3-15, ≤30 chars), descriptions (2-4, ≤90 chars)}.'],
                    'tracking' => ['type' => 'object', 'description' => 'url (https landing page), utm_source, utm_medium, utm_campaign.'],
                    'launch' => ['type' => 'boolean', 'description' => 'true (default) runs the campaigns once created; false leaves them paused.'],
                    'budget' => ['type' => 'object', 'description' => 'Optional split of one total: mode manual or assisted, total, currency, shares (account id => percent).'],
                ], 'required' => ['project_id'], 'additionalProperties' => false],
            ],
            [
                'name' => self::LIST,
                'description' => 'The project\'s launch plans, newest first: status (draft, publishing, published, partial, failed) and, per account, what each step became (campaign, ad set, ad, run) with the platform\'s id or its refusal.',
                'inputSchema' => ['type' => 'object', 'properties' => ['project_id' => $project], 'required' => ['project_id'], 'additionalProperties' => false],
            ],
            [
                'name' => self::PUBLISH,
                'description' => 'Publish ONE launch plan to the ad platforms, as this person: creates the campaign, ad set and ad on every account and, when the plan says launch, switches them on. Real money is spent from then on. Only after the person has seen the whole plan and its daily spend in this conversation and asked for it to be published. Needs confirm true and, when the plan runs its campaigns, spend_ack = the spend.ack_token draft_launch_plan returned for this exact plan (any change to the plan needs a new token). Calling it again after a partial result finishes the rest; nothing is sent twice.',
                'inputSchema' => ['type' => 'object', 'properties' => [
                    'project_id' => $project,
                    'plan_id' => ['type' => 'string'],
                    'confirm' => ['type' => 'boolean', 'description' => 'true: the person asked for this plan to be published.'],
                    'spend_ack' => ['type' => 'string', 'description' => 'spend.ack_token of this plan, from draft_launch_plan.'],
                ], 'required' => ['project_id', 'plan_id', 'confirm'], 'additionalProperties' => false],
            ],
        ];
    }

    /**
     * @param  array<string, mixed>  $arguments
     * @return array<string, mixed>
     */
    public function run(User $user, string $name, Project $project, array $arguments): array
    {
        try {
            return match ($name) {
                self::OPTIONS => $this->options($user, $project),
                self::PAGES => $this->pages($project, $arguments),
                self::TIKTOK => $this->tiktok($project, $arguments),
                self::STRATEGY => $this->strategy($user, $project, $arguments),
                self::DRAFT => $this->draft($user, $project, $arguments),
                self::LIST => $this->list($project),
                self::PUBLISH => $this->publish($user, $project, $arguments),
                default => ['error' => "Unknown tool {$name}."],
            };
        } catch (ValidationException $e) {
            return ['error' => 'The plan is not valid.', 'fields' => $e->errors()];
        } catch (InvalidArgumentException $e) {
            return ['error' => $e->getMessage() !== '' ? $e->getMessage() : 'Refused.'];
        }
    }

    /** @return array<string, mixed> */
    private function options(User $user, Project $project): array
    {
        $out = $this->plans->options($user, (string) $project->getKey());
        // Keyed by platform already; each list trimmed to the most recent, without the cover address a conversation cannot open.
        $out['creatives'] = array_map(
            static fn (array $rows): array => array_map(static fn (array $c): array => array_diff_key($c, ['thumbnail_url' => true]), array_slice($rows, 0, self::CREATIVES_PER_PROVIDER)),
            (array) ($out['creatives'] ?? []),
        );

        return ['project' => $project->name] + $out;
    }

    /**
     * @param  array<string, mixed>  $arguments
     * @return array<string, mixed>
     */
    /** LAUNCH-IDENTITY-001 — the TikTok profiles and, for each, its recent posts (at most 12), read live. */
    private function tiktok(Project $project, array $arguments): array
    {
        $account = (string) ($arguments['external_account_id'] ?? '');
        if ($account === '') {
            return ['error' => 'external_account_id is required: a TikTok account from get_launch_options.'];
        }
        $out = $this->plans->tiktokIdentities((string) $project->getKey(), $account);
        $profiles = [];
        foreach ($out['identities'] as $identity) {
            $posts = $this->plans->tiktokPosts((string) $project->getKey(), $account, $identity);
            $profiles[] = $identity + ['posts' => array_slice($posts['posts'], 0, 12), 'posts_message' => $posts['message']];
        }

        return ['profiles' => $profiles, 'message' => $out['message']];
    }

    private function pages(Project $project, array $arguments): array
    {
        $account = (string) ($arguments['external_account_id'] ?? '');
        if ($account === '') {
            return ['error' => 'external_account_id is required: a Meta account from get_launch_options.'];
        }
        $out = $this->plans->metaPages((string) $project->getKey(), $account);

        return $out['ok'] ? ['pages' => $out['pages']] : ['pages' => [], 'message' => $out['message']];
    }

    /**
     * @param  array<string, mixed>  $arguments
     * @return array<string, mixed>
     */
    private function strategy(User $user, Project $project, array $arguments): array
    {
        $goal = (string) ($arguments['goal'] ?? '');
        if (! in_array($goal, JourneyPlanner::GOALS, true)) {
            return ['error' => 'goal must be one of: '.implode(', ', JourneyPlanner::GOALS).'.'];
        }

        return $this->plans->strategy($user, (string) $project->getKey(), $goal);
    }

    /**
     * @param  array<string, mixed>  $arguments
     * @return array<string, mixed>
     */
    private function draft(User $user, Project $project, array $arguments): array
    {
        $plan = null;
        if (is_string($arguments['plan_id'] ?? null) && $arguments['plan_id'] !== '') {
            $plan = LaunchPlan::query()->where('project_id', $project->getKey())->find($arguments['plan_id']);
            if ($plan === null) {
                return ['error' => 'No such launch plan in this project. Call list_launch_plans.'];
            }
        }
        $data = array_intersect_key($arguments, array_flip(['name', 'business_goal', 'objective', 'objectives', 'accounts', 'budget', 'ad_set', 'ad', 'tracking', 'launch']));
        if (($data['budget']['mode'] ?? null) === 'automated') {
            return ['error' => 'Automated budget moves need an authorisation a person grants in the product; use manual or assisted.'];
        }
        if ($plan !== null) {
            $data = array_replace((array) $plan->spec, $data);
        }
        // Owner 2026-12-05: a campaign he asks for is switched on, never left paused, unless he says otherwise.
        $data['launch'] = (bool) ($data['launch'] ?? true);

        $saved = $this->plans->prepare($user, $project, $data, $plan);

        return ['plan' => $this->detail($user, $project, $saved), 'next' => 'Nothing was sent to any platform. Show the person the plan and spend.daily_by_currency; fix every problem; publish with publish_launch_plan only when they ask, passing spend.ack_token.'];
    }

    /** @return array<string, mixed> */
    private function list(Project $project): array
    {
        $rows = LaunchPlan::query()->where('project_id', $project->getKey())->orderByDesc('created_at')->limit(20)->get();

        return ['project' => $project->name, 'plans' => $rows->map(fn (LaunchPlan $p): array => $this->shape($p))->values()->all()];
    }

    /**
     * @param  array<string, mixed>  $arguments
     * @return array<string, mixed>
     */
    private function publish(User $user, Project $project, array $arguments): array
    {
        if (($arguments['confirm'] ?? null) !== true) {
            return ['error' => 'Publishing needs confirm true, after the person asked for this plan to be published.'];
        }
        $plan = LaunchPlan::query()->where('project_id', $project->getKey())->find((string) ($arguments['plan_id'] ?? ''));
        if ($plan === null) {
            return ['error' => 'No such launch plan in this project. Call list_launch_plans.'];
        }
        $ack = is_string($arguments['spend_ack'] ?? null) && $arguments['spend_ack'] !== '' ? $arguments['spend_ack'] : null;

        try {
            $after = $this->plans->publish($user, $project, $plan, $ack);
        } catch (InvalidArgumentException $e) {
            return ['error' => match ($e->getMessage()) {
                'spend_ack_required' => 'spend_ack is missing or no longer matches this plan: read the plan again with draft_launch_plan, show the person its spend, and pass its spend.ack_token.',
                'launch_in_progress' => 'This plan is being published right now. Read it again with list_launch_plans in a minute.',
                default => $e->getMessage(),
            }];
        } catch (Throwable $e) {
            // The service settled the plan (failed or partial) and kept the cause; say it, never a bare 500.
            $plan->refresh();

            return ['error' => 'The platform call failed: '.mb_substr($e->getMessage(), 0, 300), 'plan' => $this->shape($plan)];
        }

        $this->audit->log(action: 'mcp.launch.published', entityType: LaunchPlan::class, entityId: (string) $after->getKey(), after: [
            'status' => $after->status, 'launch' => $after->launch, 'token_id' => ConfineMcpTokens::tokenId($user),
        ]);

        return [
            'outcome' => match ($after->status) {
                LaunchPlan::PUBLISHED => $after->launch ? 'Published and switched on, on every account.' : 'Published on every account, paused.',
                LaunchPlan::PARTIAL => 'Published on some accounts; see each step\'s error. Calling publish_launch_plan again finishes the rest.',
                default => 'Nothing was published; see each step\'s error.',
            },
            'plan' => $this->shape($after),
        ];
    }

    /** @return array<string, mixed> */
    private function detail(User $user, Project $project, LaunchPlan $plan): array
    {
        $review = $this->plans->review($user, (string) $project->getKey(), $plan);

        return $this->shape($plan) + [
            'problems' => array_values(array_filter(array_map(static fn (array $r): ?array => $r['problems'] === [] ? null : [
                'account_id' => $r['account_id'], 'provider' => $r['provider'], 'account_name' => $r['account_name'], 'problems' => $r['problems'],
            ], $review))),
            'spend' => $this->plans->spend($user, (string) $project->getKey(), $plan),
        ];
    }

    /** @return array<string, mixed> */
    private function shape(LaunchPlan $p): array
    {
        return [
            'plan_id' => (string) $p->getKey(),
            'name' => $p->name,
            'objective' => $p->objective,
            'status' => $p->status,
            'launch' => (bool) $p->launch,
            'spec' => $p->spec,
            'steps' => $p->steps,
            'published_at' => $p->published_at?->toIso8601String(),
            'last_error' => $p->last_error,
        ];
    }
}
