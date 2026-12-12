<?php

declare(strict_types=1);

namespace App\Domains\Agents\Mcp;

use App\Domains\Campaigns\Search\GoogleSearchInsights;
use App\Models\User;

/**
 * MCP-GOOGLE-SEARCH-001 — a project's Google Ads search account read from the conversation.
 *
 * Read only, through the page's own route, so `campaigns.view`, the project's reach and its bound-account rule answer as they do
 * everywhere else. Nothing here changes a keyword, a bid or a negative; those are a separate approved step.
 */
final class GoogleSearchMcpTools
{
    public const SEARCH = 'get_google_search';

    private const UUID = '/^[0-9a-fA-F-]{36}$/';

    public function __construct(private readonly InternalApi $api) {}

    public static function handles(string $name): bool
    {
        return $name === self::SEARCH;
    }

    public static function allows(User $user, string $tool): bool
    {
        return $tool === self::SEARCH && $user->hasPermission('campaigns.view');
    }

    /** @return list<array<string, mixed>> */
    public static function specs(): array
    {
        return [[
            'name' => self::SEARCH,
            'description' => 'A project\'s Google Ads search account, read live from Google. view=keywords: every keyword with match type, status, quality score, bid and its cost, clicks and conversions. view=search_terms: what people actually typed (not the same as keywords), which keyword triggered each, and negative candidates ONLY when the read is large enough to judge. view=negatives: campaign and ad-group negative keywords. view=bidding: each campaign\'s bidding strategy and whether keyword bids apply to it. view=concentration: where the spend sits (top 1, 3, 5 shares and what holds half of it). Dates default to the last 30 complete days. A read too thin to judge says why and offers no suggestion. Read only; changing keywords, bids or negatives is not done here.',
            'inputSchema' => [
                'type' => 'object',
                'properties' => [
                    'project_id' => ['type' => 'string', 'description' => 'From list_projects.'],
                    'view' => ['type' => 'string', 'enum' => GoogleSearchInsights::VIEWS],
                    'account_id' => ['type' => 'string', 'description' => 'Optional: one bound Google Ads account (from get_integrations); default the first.'],
                    'from' => ['type' => 'string', 'description' => 'YYYY-MM-DD'],
                    'to' => ['type' => 'string', 'description' => 'YYYY-MM-DD'],
                ],
                'required' => ['project_id', 'view'],
                'additionalProperties' => false,
            ],
        ]];
    }

    /**
     * @param  array<string, mixed>  $args
     * @return array<string, mixed>
     */
    public function run(User $user, string $name, array $args): array
    {
        $project = (string) ($args['project_id'] ?? '');
        if (preg_match(self::UUID, $project) !== 1) {
            return ['error' => 'get_google_search needs project_id from list_projects.'];
        }
        $query = array_filter([
            'view' => (string) ($args['view'] ?? ''),
            'account_id' => isset($args['account_id']) ? (string) $args['account_id'] : null,
            'from' => isset($args['from']) ? (string) $args['from'] : null,
            'to' => isset($args['to']) ? (string) $args['to'] : null,
        ], static fn ($v): bool => $v !== null && $v !== '');
        $res = $this->api->call($user, 'GET', 'api/v1/projects/'.$project.'/google-ads/search', $query);
        if ($res['status'] !== 200) {
            return ConfirmedRoutes::refusal($res);
        }
        $body = is_array($res['body']) ? $res['body'] : [];

        return is_array($body['data'] ?? null) ? $body['data'] : ['error' => 'No answer.'];
    }
}
