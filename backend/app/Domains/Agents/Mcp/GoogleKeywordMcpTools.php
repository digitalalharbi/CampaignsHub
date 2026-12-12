<?php

declare(strict_types=1);

namespace App\Domains\Agents\Mcp;

use App\Domains\Campaigns\Search\GoogleKeywordWriter;
use App\Models\User;

/**
 * MCP-GOOGLE-KEYWORDS-001 — a project's Google search keywords and negatives changed from the conversation, previewed first.
 *
 * The change goes through the product's own route (`campaigns.update`, the project's reach, the platform switch), and is sent only with
 * the preview's token after the person approved those exact values. Nothing is removed; a new keyword starts paused.
 */
final class GoogleKeywordMcpTools
{
    public const CHANGE = 'change_google_keywords';

    private const ROUTE = 'api/v1/projects/{project_id}/google-ads/keywords';

    private const FIELDS = ['operation', 'account_id', 'ad_group_id', 'campaign_id', 'criterion_id', 'level', 'text', 'match_type', 'status', 'enable', 'cpc_bid'];

    public function __construct(private readonly ConfirmedRoutes $routes) {}

    public static function handles(string $name): bool
    {
        return $name === self::CHANGE;
    }

    public static function allows(User $user, string $tool): bool
    {
        return $tool === self::CHANGE && $user->hasPermission('campaigns.update');
    }

    /** @return list<array<string, mixed>> */
    public static function specs(): array
    {
        return [[
            'name' => self::CHANGE,
            'description' => 'Change a project\'s Google Ads search keywords, one operation at a time. add_keyword (ad_group_id, text, match_type EXACT|PHRASE|BROAD; created PAUSED unless enable=true; optional cpc_bid only on manual CPC), set_keyword_status (ad_group_id, criterion_id, status ENABLED|PAUSED), set_keyword_bid (ad_group_id, criterion_id, cpc_bid; manual CPC only, at most +50% per step), add_negative (level campaign with campaign_id, or ad_group with ad_group_id; text, match_type). Ids come from get_google_search. Nothing is removed. Only after reading get_google_search and only on a read large enough to judge. Call first WITHOUT confirm_token: that changes nothing and returns exactly what would be sent and a confirm_token. Show that to the person; once they approve, call again with the same values and the token. The answer says executed, mismatch or refused after reading the record back from Google.',
            'inputSchema' => [
                'type' => 'object',
                'properties' => [
                    'project_id' => ['type' => 'string', 'description' => 'From list_projects.'],
                    'operation' => ['type' => 'string', 'enum' => GoogleKeywordWriter::OPERATIONS],
                    'account_id' => ['type' => 'string'],
                    'ad_group_id' => ['type' => 'string'],
                    'campaign_id' => ['type' => 'string'],
                    'criterion_id' => ['type' => 'string'],
                    'level' => ['type' => 'string', 'enum' => ['campaign', 'ad_group']],
                    'text' => ['type' => 'string'],
                    'match_type' => ['type' => 'string', 'enum' => ['EXACT', 'PHRASE', 'BROAD']],
                    'status' => ['type' => 'string', 'enum' => ['ENABLED', 'PAUSED']],
                    'enable' => ['type' => 'boolean'],
                    'cpc_bid' => ['type' => 'number'],
                    'confirm_token' => ['type' => 'string', 'description' => 'From the preview, only after the person approved it.'],
                ],
                'required' => ['project_id', 'operation'],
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
        $operation = (string) ($args['operation'] ?? '');
        if (! in_array($operation, GoogleKeywordWriter::OPERATIONS, true)) {
            return ['error' => 'operation is one of: '.implode(', ', GoogleKeywordWriter::OPERATIONS).'.'];
        }

        return $this->routes->run($user, 'google_keywords', $operation, ['POST', self::ROUTE, 'campaigns.update', self::FIELDS], null, [], $args);
    }
}
