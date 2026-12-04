<?php

declare(strict_types=1);

namespace App\Domains\Agents\WhatsApp;

use App\Domains\Notifications\Services\NotificationDispatcher;
use App\Domains\Projects\Lifecycle\LifecycleNotices;
use App\Models\User;

/**
 * WHATSAPP-AGENT-001 — «كلّم شخص» / «دعم» on WhatsApp: the workspace's administrators hear it in the bell.
 *
 * Names the person and the workspace, never the phone number (the administrators can see who it is and reach them the way
 * they already do). Deduped per person per day, so a person who repeats the words does not ring the bell again.
 */
final class AssistantHandoffNotice
{
    public function __construct(private readonly NotificationDispatcher $dispatcher, private readonly LifecycleNotices $owners) {}

    public function raise(User $from, string $tenantId, ?string $projectId, ?string $projectName): int
    {
        $sent = 0;
        $who = trim((string) $from->name) !== '' ? (string) $from->name : (string) $from->email;
        $where = $projectName === null ? '' : " ({$projectName})";
        foreach ($this->owners->ownerIds($tenantId) as $userId) {
            $n = $this->dispatcher->dispatch([
                'tenant_id' => $tenantId,
                'user_id' => $userId,
                'project_id' => $projectId,
                'type' => 'assistant.handoff',
                'severity' => 'info',
                'title' => 'A member asked for a person on WhatsApp',
                'title_ar' => 'طلب تواصل من واتساب',
                'message' => "{$who} asked «مساعدك» on WhatsApp to talk to a person{$where}. Reach them the way you usually do.",
                'message_ar' => "طلب {$who} من «مساعدك» على واتساب التحدث مع شخص{$where}. تواصل معه بالطريقة المعتادة.",
                'source' => 'agents',
                'entity_type' => 'user',
                'entity_id' => (string) $from->uuid,
                'dedup_extra' => 'assistant.handoff:'.$from->getKey().':'.now('Asia/Riyadh')->toDateString(),
            ]);
            $sent += $n === null ? 0 : 1;
        }

        return $sent;
    }
}
