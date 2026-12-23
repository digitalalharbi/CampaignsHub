<?php

declare(strict_types=1);

namespace App\Domains\Commerce\Support;

use App\Domains\Commerce\Services\StoreCustomerIntelligence;
use App\Domains\Commerce\Services\StoreDepth;
use App\Domains\Commerce\Services\StoreFunnelService;
use App\Domains\Commerce\Services\StoreJourney;
use App\Domains\Commerce\Services\StoreMatchGrades;
use App\Domains\Commerce\Services\StoreOrderSources;
use App\Domains\Commerce\Services\StoreOrderTrail;
use Illuminate\Support\Carbon;
use InvalidArgumentException;

/**
 * STORE-WARM-001 — what each analytics store endpoint answers for one project and one window, in ONE place.
 *
 * The controllers and the warmer (`store:warm-answers`) both build through this, so a warmed answer is the answer a reader would
 * have built: same arguments, same post-processing. None of these builders reads the reader (their membership, their user):
 * what a member may open is decided before, and money is withheld from the finished response by WithholdMoneyForMember. That is
 * what lets one kept answer serve every reader of a project (StoreAnswersReaderFreeTest keeps it so).
 */
final class StoreAnswers
{
    /** The endpoints kept and warmed. */
    public const ENDPOINTS = ['depth', 'customers', 'match', 'trail', 'journey', 'orders', 'sources', 'funnel'];

    public function __construct(
        private readonly StoreOrderSources $sources,
        private readonly StoreDepth $depth,
        private readonly StoreCustomerIntelligence $customers,
        private readonly StoreMatchGrades $grades,
        private readonly StoreOrderTrail $trail,
        private readonly StoreJourney $journey,
        private readonly StoreFunnelService $funnel,
    ) {}

    /**
     * @param  array<string, mixed>  $params
     * @return array<string, mixed>
     */
    public function build(string $endpoint, string $tenantId, string $projectId, Carbon $from, Carbon $to, array $params = []): array
    {
        return match ($endpoint) {
            'depth' => $this->depth($tenantId, $projectId, $from, $to),
            'customers' => $this->customers->build($tenantId, $projectId, $from, $to),
            'match' => $this->grades->build($tenantId, $projectId, $from, $to),
            'trail' => $this->trail->build($tenantId, $projectId, $from, $to, withReference: true, limit: 60, withPrevious: true),
            'journey' => $this->journey->build($tenantId, $projectId, $from, $to),
            'orders' => $this->sources->orders($tenantId, $projectId, $from, $to, $params),
            'sources' => $this->sources->sources($tenantId, $projectId, $from, $to, $params),
            'funnel' => $this->funnel->build($tenantId, $projectId, $from, $to, withSite: false),
            default => throw new InvalidArgumentException("Unknown store answer «{$endpoint}»."),
        };
    }

    /** @return array<string, mixed> */
    private function depth(string $tenantId, string $projectId, Carbon $from, Carbon $to): array
    {
        $depth = $this->depth->build($tenantId, $projectId, $from, $to);
        // STORE-BOARD-001 — the dated rates to USD and SAR, so the board can state each amount in both («بالدولار ثم بالريال»).
        if (is_string($depth['currency'] ?? null)) {
            $depth['rates'] = $this->sources->displayRates($depth['currency']);
        }

        return $depth;
    }
}
