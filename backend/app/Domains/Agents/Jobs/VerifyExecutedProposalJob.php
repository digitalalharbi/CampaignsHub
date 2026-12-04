<?php

declare(strict_types=1);

namespace App\Domains\Agents\Jobs;

use App\Domains\Agents\Models\ActionProposal;
use App\Domains\Agents\Services\AgentVerifyNotices;
use App\Domains\Agents\Services\ExecutionVerifier;
use App\Domains\Audit\AuditLogger;
use App\Domains\Tenancy\Context\TenantContext;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;
use Illuminate\Queue\SerializesModels;

/**
 * AGENTS-VERIFY-001 — reads an executed proposal back from the platform a couple of minutes after it ran (platforms answer a write
 * before every reader sees it), and again twice more before a mismatch is recorded as one. A read that kept failing is recorded as
 * `unverifiable`, never as verified.
 */
final class VerifyExecutedProposalJob implements ShouldQueue
{
    use Dispatchable, InteractsWithQueue, Queueable, SerializesModels;

    public const MAX_ATTEMPTS = 3;

    public int $tries = 1;

    public int $timeout = 120;

    public function __construct(private readonly string $proposalId, private readonly int $attempt = 1) {}

    public function handle(ExecutionVerifier $verifier, TenantContext $tenant): void
    {
        $proposal = ActionProposal::withoutGlobalScopes()->find($this->proposalId);
        if ($proposal === null || $proposal->status !== ActionProposal::EXECUTED) {
            return;
        }
        $tenant->setTenantId((string) $proposal->tenant_id);

        $outcome = $verifier->check($proposal);
        $result = $outcome['result'];

        // Not yet what was asked, or the read failed: look again later before saying so.
        if (in_array($result, [ExecutionVerifier::MISMATCH, ExecutionVerifier::ERROR], true) && $this->attempt < self::MAX_ATTEMPTS) {
            self::dispatch($this->proposalId, $this->attempt + 1)->delay(now()->addMinutes(5));

            return;
        }
        if ($result === ExecutionVerifier::ERROR) {
            $result = ExecutionVerifier::UNVERIFIABLE;
        }

        $verifier->record($proposal, $result, $outcome['expected'], $outcome['observed']);
        if ($result === ExecutionVerifier::MISMATCH) {
            app(AuditLogger::class)->log(action: 'agents.proposal.mismatch', entityType: ActionProposal::class, entityId: (string) $proposal->getKey(), after: ['expected' => $outcome['expected'], 'observed' => $outcome['observed']]);
            app(AgentVerifyNotices::class)->mismatch($proposal);
        }
    }
}
