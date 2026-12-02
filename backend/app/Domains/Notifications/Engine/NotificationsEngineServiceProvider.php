<?php

declare(strict_types=1);

namespace App\Domains\Notifications\Engine;

use App\Domains\Notifications\Control\MailGate;
use App\Domains\Notifications\Control\WorkspaceReplyTo;
use App\Domains\Notifications\Engine\Catalog\ConfigEventRegistry;
use App\Domains\Notifications\Engine\Console\ConsentSweepCommand;
use App\Domains\Notifications\Engine\Console\GraceHeadsUpCommand;
use App\Domains\Notifications\Engine\Console\ImportLegacyCommand;
use App\Domains\Notifications\Engine\Console\MailDnsCheckCommand;
use App\Domains\Notifications\Engine\Console\RunDigestsCommand;
use App\Domains\Notifications\Engine\Console\SendOutboxCommand;
use App\Domains\Notifications\Engine\Content\CatalogMessageComposer;
use App\Domains\Notifications\Engine\Contracts\DeliveryLog;
use App\Domains\Notifications\Engine\Contracts\EntitlementGate;
use App\Domains\Notifications\Engine\Contracts\EventRegistry;
use App\Domains\Notifications\Engine\Contracts\MessageComposer;
use App\Domains\Notifications\Engine\Contracts\QuietHoursPolicy;
use App\Domains\Notifications\Engine\Contracts\Router;
use App\Domains\Notifications\Engine\Contracts\Scheduler;
use App\Domains\Notifications\Engine\Contracts\SubscriptionLog;
use App\Domains\Notifications\Engine\Contracts\UsageCounter;
use App\Domains\Notifications\Engine\Contracts\WorkspaceTypes;
use App\Domains\Notifications\Engine\Entitlements\PlanEntitlementGate;
use App\Domains\Notifications\Engine\Log\ImmutableDeliveryLog;
use App\Domains\Notifications\Engine\Log\ImmutableSubscriptionLog;
use App\Domains\Notifications\Engine\Mail\AlignEnvelopeSender;
use App\Domains\Notifications\Engine\Mail\DnsResolver;
use App\Domains\Notifications\Engine\Mail\EnvelopeMailManager;
use App\Domains\Notifications\Engine\Mail\SystemDnsResolver;
use App\Domains\Notifications\Engine\Routing\EngineRouter;
use App\Domains\Notifications\Engine\Routing\WorkspaceQuietHours;
use App\Domains\Notifications\Engine\Scheduling\SubscriptionScheduler;
use App\Domains\Notifications\Engine\Sending\InAppSender;
use App\Domains\Notifications\Engine\Sending\MailSender;
use App\Domains\Notifications\Engine\Sending\PushSender;
use App\Domains\Notifications\Engine\Sending\SenderPipeline;
use App\Domains\Notifications\Engine\Usage\MonthlyUsageCounter;
use App\Domains\Notifications\Engine\Workspace\ConfigWorkspaceTypes;
use App\Domains\Notifications\Engine\Workspace\WorkspaceSettingsRepository;
use App\Domains\Tenancy\Context\TenantContext;
use Illuminate\Mail\Events\MessageSending;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\ServiceProvider;

/**
 * NOTIF-V2-ENGINE-001 — binds the shared engine's contracts to their implementations.
 *
 * `scoped`: one instance per request / queued job / console command, so memoised reads (catalog, profiles, settings)
 * never leak a stale answer from one job into the next.
 */
final class NotificationsEngineServiceProvider extends ServiceProvider
{
    public function register(): void
    {
        // MAIL-CC-PRIVATE-001 — every mailer honours a shown Cc: delivered to the reader alone ({@see EnvelopeMailer}).
        $this->app->extend('mail.manager', static fn ($manager, $app) => $manager instanceof EnvelopeMailManager ? $manager : new EnvelopeMailManager($app));
        $this->app->scoped(EventRegistry::class, ConfigEventRegistry::class);
        $this->app->scoped(WorkspaceTypes::class, ConfigWorkspaceTypes::class);
        $this->app->scoped(WorkspaceSettingsRepository::class);
        $this->app->scoped(EntitlementGate::class, PlanEntitlementGate::class);
        $this->app->scoped(UsageCounter::class, MonthlyUsageCounter::class);
        $this->app->scoped(QuietHoursPolicy::class, WorkspaceQuietHours::class);
        $this->app->scoped(Router::class, EngineRouter::class);
        $this->app->bind(DeliveryLog::class, ImmutableDeliveryLog::class);
        $this->app->bind(SubscriptionLog::class, ImmutableSubscriptionLog::class);
        $this->app->scoped(NotificationEngine::class);
        $this->app->scoped(Scheduler::class, SubscriptionScheduler::class);
        $this->app->bind(MessageComposer::class, CatalogMessageComposer::class);
        $this->app->bind(DnsResolver::class, SystemDnsResolver::class);

        // Channel senders and pre-send checks are tagged, so a later builder adds one without touching the pipeline.
        $this->app->tag([InAppSender::class, MailSender::class, PushSender::class], 'notifications.senders');
        $this->app->bind(SenderPipeline::class, fn ($app): SenderPipeline => new SenderPipeline(
            $app->tagged('notifications.senders'),
            $app->tagged('notifications.presend'),
            $app->make(DeliveryLog::class),
            $app->make(EntitlementGate::class),
            $app->make(UsageCounter::class),
            $app->make(EventRegistry::class),
            $app->make(MessageComposer::class),
            $app->make(TenantContext::class),
        ));
    }

    public function boot(): void
    {
        // MAIL-CONTROL-001 — the platform's email switches, read once, at the one door every message passes.
        Event::listen(MessageSending::class, [MailGate::class, 'handle']);
        Event::listen(MessageSending::class, [AlignEnvelopeSender::class, 'handle']);
        // MAIL-REPLY-WORKSPACE-001 — a member's alerts, digests and work mail answer to the workspace administrator, not info@.
        Event::listen(MessageSending::class, [WorkspaceReplyTo::class, 'handle']);

        if ($this->app->runningInConsole()) {
            $this->commands([
                RunDigestsCommand::class,
                SendOutboxCommand::class,
                MailDnsCheckCommand::class,
                ImportLegacyCommand::class,
                ConsentSweepCommand::class,
                GraceHeadsUpCommand::class,
            ]);
        }
    }
}
