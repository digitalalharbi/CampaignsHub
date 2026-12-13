<?php

declare(strict_types=1);

namespace App\Domains\Agents\WhatsApp;

use App\Domains\Agents\Models\ActionProposal;
use App\Domains\Agents\Models\AgentMessage;
use App\Domains\Agents\Models\AgentThread;
use App\Domains\Agents\Models\WhatsAppSession;
use App\Domains\Agents\Services\AgentConversation;
use App\Domains\Agents\Services\AgentLiveState;
use App\Domains\Agents\Services\AssistantSettings;
use App\Domains\Agents\Services\ProposalService;
use App\Domains\Audit\AuditLogger;
use App\Domains\Notifications\Providers\MetaCloudWhatsAppProvider;
use App\Domains\Notifications\Providers\ProviderRegistry;
use App\Domains\Notifications\Services\WhatsAppLink;
use App\Domains\Notifications\Services\WhatsAppOptOut;
use App\Domains\Projects\Access\ProjectCapability;
use App\Domains\Projects\Access\ReachableProjects;
use App\Domains\Projects\Lifecycle\LiveProjects;
use App\Domains\Projects\Models\Project;
use App\Domains\Tenancy\Context\MembershipContext;
use App\Domains\Tenancy\Context\TenantContext;
use App\Domains\Tenancy\Enums\Portal;
use App\Domains\Tenancy\Models\Membership;
use App\Domains\Tenancy\Services\PortalResolver;
use App\Models\User;
use App\Support\Frontend;
use App\Support\PhoneNumber;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\RateLimiter;
use Symfony\Component\HttpKernel\Exception\HttpException;
use Throwable;

/**
 * WHATSAPP-AGENT-001 — one message a person sent to the business number, answered by «مساعدك».
 *
 * The same conversation engine as the product (`AgentConversation` on an `assistant` thread whose context says
 * `channel: whatsapp`), the same permissions, the same proposals path. What this class adds is only what WhatsApp needs:
 *
 * 1. **Who is writing.** A number is a person only when they linked it (`WhatsAppLink`) and have not withdrawn. Anyone else
 *    gets one reply a day pointing to the settings page, and no data.
 * 2. **Stop and link first.** «إيقاف»/STOP withdraws consent (`WhatsAppOptOut`); «ربط <رمز>» links the number. Neither
 *    reaches the model.
 * 3. **Where.** A person with several workspaces chooses one from a list; then a project (a list, or by naming it). Both are
 *    kept in `WhatsAppSession` and checked again on every message: the membership must still be theirs and usable, the
 *    project live and reachable for `campaigns.view`, and the person must hold `ai.use` there — the same doors as the
 *    product's own routes.
 * 4. **Limits in code.** `per_hour` messages a number may send in an hour; the person's daily token cap; at most
 *    `max_replies` messages back. Quiet hours do NOT apply: they hold notifications, and this is an answer to a question.
 * 5. **Changes.** A change the assistant proposes waits for a person, exactly as in the product. With the workspace's
 *    «الاعتماد من واتساب» on, someone who holds `ai.manage` gets «اعتمد»/«ارفض» buttons, and the decision goes through
 *    `ProposalService` (its permission checks, its rules, its log). Otherwise the link to the approvals page.
 *
 * Every turn is audited (`assistant.whatsapp_turn`: the thread, the project, the specialist — never the words).
 */
final class WhatsAppAssistant
{
    private const HANDOFF_WORDS = ['كلم شخص', 'كلّم شخص', 'كلمني شخص', 'أبي أكلم شخص', 'ابي اكلم شخص', 'موظف', 'دعم', 'الدعم', 'support', 'human', 'agent please'];

    private ?MetaCloudWhatsAppProvider $wa = null;

    public function __construct(
        private readonly ProviderRegistry $providers,
        private readonly WhatsAppLink $link,
        private readonly WhatsAppOptOut $optOut,
        private readonly PortalResolver $resolver,
        private readonly ReachableProjects $reach,
        private readonly AgentConversation $conversation,
        private readonly ProposalService $proposals,
        private readonly AssistantHandoffNotice $handoff,
        private readonly WhatsAppVoice $voice,
        private readonly TenantContext $tenants,
        private readonly MembershipContext $memberships,
        private readonly AuditLogger $audit,
    ) {}

    /** @param  array<string, mixed>  $message  one entry of the webhook's `messages` array */
    public function handle(array $message): void
    {
        $provider = $this->providers->for('whatsapp');
        if (! $provider instanceof MetaCloudWhatsAppProvider || ! $provider->isConfigured()) {
            return;
        }
        $this->wa = $provider;

        $from = PhoneNumber::normalise('+'.ltrim((string) ($message['from'] ?? ''), '+'));
        $messageId = (string) ($message['id'] ?? '');
        if ($from === null || $messageId === '') {
            return;
        }

        $this->wa->markRead($messageId, typing: true);
        $type = (string) ($message['type'] ?? '');
        $text = $this->textOf($message);
        $choice = $this->choiceOf($message);

        if ($text !== null && WhatsAppOptOut::isStop($text)) {
            $this->optOut->optOutNumber($from);
            $user = User::query()->where('whatsapp_number', $from)->first();
            if ($user !== null) {
                WhatsAppSession::query()->where('user_id', $user->getKey())->delete();
            }
            $this->say($from, 'أوقفنا رسائل كامبينز هب على هذا الرقم. لإعادتها افتح الإعدادات ← الإشعارات ← واتساب.');

            return;
        }

        if ($text !== null && ($code = WhatsAppLink::parse($text)) !== null) {
            $user = $this->link->redeem($from, $code);
            $this->say($from, $user === null
                ? 'الرمز غير صحيح أو انتهت صلاحيته. أنشئ رمزًا جديدًا من الإعدادات ← الإشعارات ← واتساب.'
                : 'تم ربط رقمك بحسابك في كامبينز هب. اكتب سؤالك عن حملاتك، مثل: كيف أداء الحملات أمس؟');

            return;
        }

        $user = WhatsAppLink::linkedUser($from);
        if ($user === null) {
            // One reply a day to a number nobody linked, with the way to link it and nothing else.
            if (Cache::add('wa-unlinked:'.hash('sha256', $from), 1, now()->addDay())) {
                $this->say($from, "هذا الرقم غير مربوط بحساب في كامبينز هب.\nاربطه من: ".Frontend::url('/app/account/notifications'));
            }

            return;
        }

        $limitKey = 'wa-in:'.$user->getKey();
        if (RateLimiter::tooManyAttempts($limitKey, (int) config('agents.whatsapp.per_hour', 20))) {
            if (Cache::add('wa-in-limit-told:'.$user->getKey(), 1, now()->addHour())) {
                $this->say($from, 'وصلت حد الرسائل لهذه الساعة. أكمل لاحقًا أو من المنصة: '.Frontend::url('/app/agents'));
            }

            return;
        }
        RateLimiter::hit($limitKey, 3600);

        $session = WhatsAppSession::query()->firstOrCreate(['user_id' => $user->getKey()]);
        $session->forceFill(['last_inbound_at' => now()])->save();

        try {
            $this->converse($user, $session, $from, $type, $text, $choice, $message);
        } finally {
            $this->memberships->forget();
            $this->tenants->forget();
        }
    }

    /**
     * @param  array{kind: string, id: string}|null  $choice
     * @param  array<string, mixed>  $message
     */
    private function converse(User $user, WhatsAppSession $session, string $from, string $type, ?string $text, ?array $choice, array $message): void
    {
        $memberships = $this->resolver->membershipsFor($user)
            ->filter(static fn (Membership $m): bool => in_array($m->portal, [Portal::App, Portal::Agency], true))
            ->values();
        if ($memberships->isEmpty()) {
            $this->say($from, 'حسابك لا يملك مساحة عمل يعمل فيها المساعد.');

            return;
        }

        if ($choice !== null && $choice['kind'] === 'ws') {
            $picked = $memberships->first(static fn (Membership $m): bool => (string) $m->getKey() === $choice['id']);
            if ($picked !== null) {
                $session->forceFill(['membership_id' => $picked->getKey(), 'tenant_id' => $picked->tenant_id, 'project_id' => null, 'thread_id' => null])->save();
            }
            $text = null;
        }

        /** @var Membership|null $membership */
        $membership = $memberships->first(static fn (Membership $m): bool => (string) $m->getKey() === (string) $session->membership_id)
            ?? ($memberships->count() === 1 ? $memberships->first() : null);
        if ($membership === null) {
            $this->keepPending($session, $text);
            $this->wa?->sendList($from, 'لديك أكثر من مساحة عمل. اختر المساحة التي تسأل عنها:', 'المساحات', $memberships->take(10)->map(static fn (Membership $m): array => [
                'id' => 'ws:'.$m->getKey(),
                'title' => (string) ($m->tenant->getAttribute('name') ?? 'مساحة عمل'),
                'description' => $m->portal === Portal::Agency ? 'وكالة' : 'معلن',
            ])->values()->all());

            return;
        }
        if ((string) $session->membership_id !== (string) $membership->getKey() || (string) $session->tenant_id !== (string) $membership->tenant_id) {
            $session->forceFill(['membership_id' => $membership->getKey(), 'tenant_id' => $membership->tenant_id])->save();
        }

        $this->tenants->setTenantId((string) $membership->tenant_id);
        $this->memberships->set($membership);
        $tenantId = (string) $membership->tenant_id;
        $portal = $membership->portal === Portal::Agency ? 'agency' : 'app';

        if (! $user->hasPermission('ai.use')) {
            $this->say($from, 'صلاحيتك في هذه المساحة لا تشمل المساعد. يمنحها مدير المساحة.');

            return;
        }

        if ($text !== null && $this->asksForPerson($text)) {
            $project = $session->project_id === null ? null : Project::withoutGlobalScopes()->where('tenant_id', $tenantId)->find($session->project_id);
            $this->handoff->raise($user, $tenantId, $project === null ? null : (string) $project->getKey(), $project?->name);
            $this->say($from, 'أبلغنا مدير مساحة العمل بطلبك، وسيتواصل معك.');

            return;
        }

        if ($choice !== null && $choice['kind'] === 'p') {
            $this->decide($user, $from, $tenantId, $portal, $choice['id']);

            return;
        }

        $projects = $this->projects($user, $tenantId);
        if ($projects->isEmpty()) {
            $this->say($from, 'لا يوجد مشروع نشط تصل إليه في هذه المساحة.');

            return;
        }

        if ($choice !== null && $choice['kind'] === 'pr') {
            $picked = $projects->first(static fn (Project $p): bool => (string) $p->getKey() === $choice['id']);
            if ($picked !== null) {
                $session->forceFill(['project_id' => $picked->getKey(), 'thread_id' => null])->save();
            }
            $text = null;
        }

        if ($text !== null && ($named = $this->namedProject($projects, $text)) !== null && (string) $named->getKey() !== (string) $session->project_id) {
            $session->forceFill(['project_id' => $named->getKey(), 'thread_id' => null])->save();
            if (mb_strlen(trim($text)) <= mb_strlen((string) $named->name) + 8) {
                $this->say($from, 'تم التبديل إلى مشروع '.$named->name.'. اكتب سؤالك.');

                return;
            }
        }

        /** @var Project|null $project */
        $project = $projects->first(static fn (Project $p): bool => (string) $p->getKey() === (string) $session->project_id)
            ?? ($projects->count() === 1 ? $projects->first() : null);
        if ($project === null) {
            $this->keepPending($session, $text);
            $more = $projects->count() > 10 ? "\nأو اكتب اسم المشروع." : '';
            $this->wa?->sendList($from, 'عن أي مشروع تسأل؟'.$more, 'المشاريع', $projects->take(10)->map(static fn (Project $p): array => [
                'id' => 'pr:'.$p->getKey(), 'title' => (string) $p->name,
            ])->values()->all());

            return;
        }
        if ((string) $session->project_id !== (string) $project->getKey()) {
            $session->forceFill(['project_id' => $project->getKey()])->save();
        }

        // A question asked before the workspace or project was chosen is answered now.
        if ($text === null && $session->pending_text !== null) {
            $text = (string) $session->pending_text;
        }
        $session->forceFill(['pending_text' => null])->save();

        if ($text === null && $type === 'audio') {
            $text = $this->transcribe($project, $message);
            if ($text === null) {
                $this->say($from, $this->voice->available($project)
                    ? 'لم أستطع قراءة الرسالة الصوتية. اكتب سؤالك نصًا.'
                    : 'الرسائل الصوتية تحتاج مفتاح OpenAI في إعدادات «مساعدك». اكتب سؤالك نصًا.');

                return;
            }
        }

        if ($text === null || trim($text) === '') {
            if (in_array($type, ['image', 'video', 'document', 'sticker'], true)) {
                $this->say($from, 'لا أقرأ الصور والملفات هنا بعد. اكتب سؤالك نصًا.');
            } elseif ($choice !== null) {
                $this->say($from, 'تم. اكتب سؤالك عن مشروع '.$project->name.'.');
            }

            return;
        }

        $this->answer($user, $session, $from, $portal, $project, mb_substr(trim($text), 0, (int) config('agents.assistant.max_message_chars', 4000)));
    }

    private function answer(User $user, WhatsAppSession $session, string $from, string $portal, Project $project, string $text): void
    {
        $tenantId = (string) $project->tenant_id;
        if (AssistantSettings::usedToday($tenantId, $user->getKey()) >= AssistantSettings::cap($tenantId)) {
            $this->say($from, 'وصلت حدك اليومي من المساعد. يتجدد بعد منتصف الليل بتوقيت الرياض.');

            return;
        }

        $thread = $this->thread($user, $session, $project, $text);
        if ($thread->status === 'thinking') {
            $this->say($from, 'ما زلت أجهّز الرد على رسالتك السابقة.');

            return;
        }

        AgentMessage::withoutGlobalScopes()->create([
            'tenant_id' => $tenantId, 'thread_id' => $thread->getKey(), 'role' => 'user',
            'content' => [['type' => 'text', 'text' => $text]], 'text' => $text,
        ]);
        $thread->forceFill(['status' => 'thinking', 'last_error' => null])->save();

        $reply = null;
        $error = null;
        try {
            $reply = $this->conversation->reply($thread, $user);
            $thread->forceFill(['status' => 'idle', 'last_error' => null])->save();
        } catch (Throwable $e) {
            $named = preg_match('/^[a-z][a-z0-9_]{2,60}$/', $e->getMessage()) === 1;
            if (! $named) {
                report($e);
            }
            $error = $named ? $e->getMessage() : 'agent_turn_failed';
            $thread->forceFill(['status' => 'failed', 'last_error' => $error])->save();
        } finally {
            AgentLiveState::clear((string) $thread->getKey());
        }

        $last = AgentMessage::withoutGlobalScopes()->where('thread_id', $thread->getKey())->whereIn('role', ['assistant', 'system'])->orderByDesc('seq')->first();
        $this->audit->log('assistant.whatsapp_turn', 'agent_thread', (string) $thread->getKey(), null, [
            'project_id' => (string) $project->getKey(), 'specialist' => $last?->specialist, 'outcome' => $error ?? 'answered',
        ], userId: (int) $user->getKey(), tenantId: $tenantId);

        if ($error !== null) {
            $this->say($from, $this->errorText($error));

            return;
        }

        $parts = WhatsAppFormat::split((string) $reply, (int) config('agents.whatsapp.max_replies', 4), Frontend::url('/'.$portal.'/agents'));
        foreach ($parts as $part) {
            $this->wa?->sendText($from, $part);
        }

        $this->offerProposals($user, $from, $portal, (array) data_get($last, 'meta.proposals', []));
    }

    /** The person's WhatsApp conversation in this project, continued while it is short enough to replay. */
    private function thread(User $user, WhatsAppSession $session, Project $project, string $text): AgentThread
    {
        $existing = $session->thread_id === null ? null : AgentThread::withoutGlobalScopes()
            ->where('tenant_id', $project->tenant_id)->where('project_id', $project->getKey())
            ->where('created_by', $user->getKey())->where('agent_key', 'assistant')->find($session->thread_id);

        $max = (int) config('agents.assistant.max_thread_messages', 80) - 4;
        if ($existing !== null && AgentConversation::channel($existing) === 'whatsapp'
            && $existing->messages()->withoutGlobalScopes()->count() < $max) {
            return $existing;
        }

        $thread = AgentThread::withoutGlobalScopes()->create([
            'tenant_id' => $project->tenant_id, 'project_id' => $project->getKey(), 'agent_key' => 'assistant',
            'title' => mb_substr('واتساب · '.$text, 0, 160), 'created_by' => $user->getKey(), 'context' => ['channel' => 'whatsapp'],
        ]);
        $session->forceFill(['thread_id' => $thread->getKey()])->save();

        return $thread;
    }

    /** @param  list<mixed>  $ids */
    private function offerProposals(User $user, string $from, string $portal, array $ids): void
    {
        $ids = array_values(array_filter(array_map('strval', $ids)));
        if ($ids === []) {
            return;
        }
        $tenantId = (string) $this->tenants->tenantId();
        $buttons = AssistantSettings::whatsappApprovals($tenantId) && $user->hasPermission('ai.manage');
        $rows = ActionProposal::withoutGlobalScopes()->where('tenant_id', $tenantId)->whereIn('id', $ids)->where('status', ActionProposal::PENDING)->limit(3)->get();
        foreach ($rows as $p) {
            $summary = '*اقتراح بانتظار الموافقة*'."\n".$this->describe($p);
            if ($buttons) {
                $this->wa?->sendButtons($from, $summary, [
                    ['id' => 'p:approve:'.$p->getKey(), 'title' => 'اعتمد'],
                    ['id' => 'p:reject:'.$p->getKey(), 'title' => 'ارفض'],
                ]);
            } else {
                $this->say($from, $summary."\n".'راجعه من: '.Frontend::url('/'.$portal.'/agents/approvals'));
            }
        }
    }

    /** «اعتمد»/«ارفض» pressed on WhatsApp. Every check is ProposalService's own; this only reports what it answered. */
    private function decide(User $user, string $from, string $tenantId, string $portal, string $id): void
    {
        [$verb, $proposalId] = array_pad(explode(':', $id, 2), 2, '');
        if (! AssistantSettings::whatsappApprovals($tenantId) || ! $user->hasPermission('ai.manage')) {
            $this->say($from, 'الاعتماد من واتساب غير مفعّل لك. راجع الاقتراح من: '.Frontend::url('/'.$portal.'/agents/approvals'));

            return;
        }
        $proposal = ActionProposal::withoutGlobalScopes()->where('tenant_id', $tenantId)->find($proposalId);
        if ($proposal === null || ! in_array($verb, ['approve', 'reject'], true)) {
            $this->say($from, 'لم أجد هذا الاقتراح.');

            return;
        }

        try {
            $done = $verb === 'approve'
                ? $this->proposals->approve($proposal, $user, 'whatsapp')
                : $this->proposals->reject($proposal, $user, 'whatsapp');
        } catch (HttpException $e) {
            $this->say($from, match ($e->getStatusCode()) {
                403 => 'لا تملك صلاحية هذا القرار.',
                409 => 'لم يعد هذا الاقتراح بانتظار قرار.',
                default => 'تعذّر تسجيل القرار. راجعه من المنصة.',
            });

            return;
        }

        $this->audit->log('agents.proposal.decided_on_whatsapp', 'action_proposal', (string) $proposal->getKey(), null, ['decision' => $verb, 'status' => $done->status], userId: (int) $user->getKey(), tenantId: $tenantId);
        $this->say($from, match ($done->status) {
            ActionProposal::EXECUTED => 'تم الاعتماد ونُفّذ التغيير على المنصة. نتحقق منه بعد دقيقتين.',
            ActionProposal::REJECTED => 'رُفض الاقتراح. لم يتغير شيء.',
            ActionProposal::BLOCKED => 'اعتُمد، ولم يُنفّذ لأن قاعدة من قواعد المشروع تمنعه الآن.',
            ActionProposal::FAILED => 'اعتُمد، وردّت المنصة بخطأ. لم يتغير شيء. راجعه من المنصة.',
            default => 'سُجّل قرارك.',
        });
    }

    private function describe(ActionProposal $p): string
    {
        $action = match ($p->action) {
            'pause' => 'إيقاف',
            'resume' => 'تشغيل',
            'rename' => 'تغيير الاسم إلى «'.($p->payload['name'] ?? '-').'»',
            'set_bid_strategy' => 'تغيير استراتيجية المزايدة إلى '.($p->payload['strategy'] ?? '-'),
            'set_targeting' => 'تغيير الاستهداف إلى '.implode('، ', (array) ($p->payload['countries'] ?? [])),
            'set_placements' => (($p->payload['mode'] ?? 'automatic') === 'custom') ? 'تحديد المواضع: '.implode('، ', (array) ($p->payload['platforms'] ?? [])) : 'المواضع تلقائية',
            'set_creative' => 'تبديل الإبداع إلى '.($p->payload['creative_external_id'] ?? '-'),
            'create_ad_set' => 'إنشاء مجموعة «'.($p->payload['name'] ?? '-').'» (تُنشأ متوقفة)',
            'create_ad' => 'إنشاء إعلان «'.($p->payload['name'] ?? '-').'» (يُنشأ متوقفاً)',
            'set_schedule' => 'تعديل الجدولة'.(isset($p->payload['starts_at']) ? ' من '.$p->payload['starts_at'] : '').(isset($p->payload['ends_at']) ? ' إلى '.$p->payload['ends_at'] : ''),
            'set_spend_limit' => 'تعديل حد الإنفاق للحملة إلى '.($p->payload['spend_limit'] ?? '-').' '.($p->currency ?? ''),
            'set_lifetime_budget' => 'تعديل حد الإنفاق الكلي إلى '.($p->payload['lifetime_budget'] ?? '-').' '.($p->currency ?? ''),
            'set_daily_budget' => 'تعديل الميزانية اليومية إلى '.($p->payload['daily_budget'] ?? '-').' '.($p->currency ?? ''),
            default => (string) $p->action,
        };
        $target = match ($p->target_type) {
            'campaign' => 'الحملة',
            'adset', 'ad_set', 'ad_group', 'ad_squad' => 'المجموعة',
            'ad' => 'الإعلان',
            default => (string) $p->target_type,
        };
        $reason = trim((string) $p->reason);

        return trim($action.' · '.$target.' '.$p->target_external_id.' · '.strtoupper((string) $p->provider).($reason === '' ? '' : "\n".mb_substr($reason, 0, 300)));
    }

    /** @return Collection<int, Project> live projects of this workspace the person may read campaigns in, by name */
    private function projects(User $user, string $tenantId): Collection
    {
        $query = Project::withoutGlobalScopes()->where('tenant_id', $tenantId)->whereIn('id', LiveProjects::idsQuery($tenantId));
        $this->reach->constrain($query, $user, 'id', ProjectCapability::CAMPAIGNS_VIEW);

        return $query->orderBy('name')->get(['id', 'tenant_id', 'name', 'client_workspace_id']);
    }

    /** @param  Collection<int, Project>  $projects */
    private function namedProject(Collection $projects, string $text): ?Project
    {
        $t = mb_strtolower(trim($text));
        $hits = $projects->filter(static fn (Project $p): bool => mb_strlen(trim((string) $p->name)) >= 3 && str_contains($t, mb_strtolower(trim((string) $p->name))));

        return $hits->count() === 1 ? $hits->first() : null;
    }

    private function asksForPerson(string $text): bool
    {
        $t = mb_strtolower(trim($text));
        foreach (self::HANDOFF_WORDS as $w) {
            if ($t === mb_strtolower($w) || (mb_strlen($t) <= 40 && str_contains($t, mb_strtolower($w)))) {
                return true;
            }
        }

        return false;
    }

    private function keepPending(WhatsAppSession $session, ?string $text): void
    {
        if ($text !== null && trim($text) !== '') {
            $session->forceFill(['pending_text' => mb_substr($text, 0, (int) config('agents.assistant.max_message_chars', 4000))])->save();
        }
    }

    /** @param  array<string, mixed>  $message */
    private function textOf(array $message): ?string
    {
        $type = (string) ($message['type'] ?? '');
        $text = match ($type) {
            'text' => $message['text']['body'] ?? null,
            'button' => $message['button']['text'] ?? null,
            'image', 'video', 'document' => $message[$type]['caption'] ?? null,
            default => null,
        };

        return is_string($text) && trim($text) !== '' ? $text : null;
    }

    /**
     * A reply from a list or a button: `ws:<membership>`, `pr:<project>` or `p:<approve|reject>:<proposal>`.
     *
     * @param  array<string, mixed>  $message
     * @return array{kind: string, id: string}|null
     */
    private function choiceOf(array $message): ?array
    {
        if (($message['type'] ?? '') !== 'interactive') {
            return null;
        }
        $i = (array) ($message['interactive'] ?? []);
        $id = (string) ($i['list_reply']['id'] ?? $i['button_reply']['id'] ?? '');
        if (preg_match('/^(ws|pr|p):(.+)$/', $id, $m) !== 1) {
            return null;
        }

        return ['kind' => $m[1], 'id' => $m[2]];
    }

    /** @param  array<string, mixed>  $message */
    private function transcribe(Project $project, array $message): ?string
    {
        $mediaId = (string) ($message['audio']['id'] ?? '');
        if ($mediaId === '' || ! $this->voice->available($project)) {
            return null;
        }
        $media = $this->wa?->media($mediaId, 16_000_000);

        return $media === null ? null : $this->voice->transcribe($project, $media['bytes'], $media['mime']);
    }

    private function errorText(string $code): string
    {
        return match ($code) {
            // AI-PLATFORM-AGENT-001 — a person is never asked for a key: the platform provides the assistant.
            'no_ai_credential' => '«مساعدك» غير متاح الآن. جرّب بعد قليل.',
            'ai_monthly_limit_reached' => 'وصلت حد رسائل المساعد لهذا الشهر في باقتك.',
            'ai_token_limit_reached' => 'وصل مفتاح الذكاء الاصطناعي حدّه الشهري.',
            'daily_token_cap_reached' => 'وصلت حدك اليومي من المساعد. يتجدد بعد منتصف الليل بتوقيت الرياض.',
            'model_not_configured' => 'النموذج غير محدد لمفتاح هذه المساحة.',
            default => 'تعذّر الرد الآن. حاول بعد قليل.',
        };
    }

    private function say(string $to, string $text): void
    {
        $this->wa?->sendText($to, $text);
    }
}
