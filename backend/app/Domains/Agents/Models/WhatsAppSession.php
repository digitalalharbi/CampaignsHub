<?php

declare(strict_types=1);

namespace App\Domains\Agents\Models;

use Illuminate\Database\Eloquent\Model;

/**
 * WHATSAPP-AGENT-001 — where one linked person stands in their WhatsApp chat with «مساعدك»: the workspace (membership) and
 * project they chose, the conversation it continues, and a question asked before that choice was made.
 *
 * One row per person, not tenant-scoped: a person may hold several workspaces and the chat says which one is in use. Every
 * id here is checked again on each message (the membership must still be theirs and usable, the project reachable), so a
 * stale row can only narrow, never widen, what the next answer reads.
 */
final class WhatsAppSession extends Model
{
    protected $table = 'whatsapp_sessions';

    protected $fillable = ['user_id', 'membership_id', 'tenant_id', 'project_id', 'thread_id', 'pending_text', 'last_inbound_at'];

    protected $casts = ['last_inbound_at' => 'datetime'];
}
