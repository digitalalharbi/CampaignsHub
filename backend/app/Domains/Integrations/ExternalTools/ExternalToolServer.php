<?php

declare(strict_types=1);

namespace App\Domains\Integrations\ExternalTools;

use App\Domains\Tenancy\Models\Concerns\BelongsToTenant;
use App\Domains\Tenancy\Models\Concerns\HasUuidKey;
use Illuminate\Database\Eloquent\Model;

/**
 * MCP-CLIENT-001 — an external MCP server this workspace connected. The token is encrypted at rest and hidden from
 * serialisation; only its last four characters ever leave.
 */
final class ExternalToolServer extends Model
{
    use BelongsToTenant;
    use HasUuidKey;

    protected $table = 'external_tool_servers';

    protected $fillable = ['tenant_id', 'name', 'url', 'encrypted_token', 'last_four', 'tools', 'last_error', 'last_checked_at', 'created_by', 'allowed_tools'];

    protected $casts = ['encrypted_token' => 'encrypted', 'tools' => 'array', 'last_checked_at' => 'datetime', 'allowed_tools' => 'array'];

    protected $hidden = ['encrypted_token'];

    /** @return array<string, mixed> */
    public function view(): array
    {
        return [
            'id' => (string) $this->id,
            'name' => $this->name,
            'url' => $this->url,
            'token' => $this->last_four !== null ? '••••'.$this->last_four : null,
            'tools' => $this->tools ?? [],
            'allowed' => $this->allowed_tools ?? [],
            'runnable_host' => ! ExecutionPolicy::hostIsReserved($this->url),
            'error' => $this->last_error,
            'checked_at' => $this->last_checked_at?->toIso8601String(),
        ];
    }
}
