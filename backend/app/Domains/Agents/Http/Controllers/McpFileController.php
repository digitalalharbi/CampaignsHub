<?php

declare(strict_types=1);

namespace App\Domains\Agents\Http\Controllers;

use App\Domains\Agents\Support\FileTicket;
use App\Domains\Audit\AuditLogger;
use App\Http\Controllers\Controller;
use App\Support\ApiResponse;
use Symfony\Component\HttpFoundation\Response;

/** MCP-EXPORT-001 — opens a file made in a conversation, by its half-hour address. See {@see FileTicket}. */
final class McpFileController extends Controller
{
    public function __invoke(string $token, AuditLogger $audit): Response
    {
        $file = FileTicket::open($token);
        if ($file === null) {
            return ApiResponse::error('This file link has expired. Ask for the file again.', status: 404);
        }
        $audit->log(action: 'mcp.file_downloaded', entityType: 'mcp_file', after: ['name' => $file['name'], 'bytes' => strlen($file['bytes'])], userId: (int) $file['user'], tenantId: $file['tenant']);
        $ascii = 'campaignshub-export.'.pathinfo($file['name'], PATHINFO_EXTENSION);

        return response($file['bytes'], 200, [
            'Content-Type' => $file['type'],
            'Content-Disposition' => 'attachment; filename="'.$ascii.'"; filename*=UTF-8\'\''.rawurlencode($file['name']),
            'Cache-Control' => 'no-store, private',
            'X-Robots-Tag' => 'noindex',
            'X-Content-Type-Options' => 'nosniff',
            'Referrer-Policy' => 'no-referrer',
        ]);
    }
}
