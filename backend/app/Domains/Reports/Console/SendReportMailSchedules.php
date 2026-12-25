<?php

declare(strict_types=1);

namespace App\Domains\Reports\Console;

use App\Domains\Ops\Services\ScheduledRunRows;
use App\Domains\Reports\Services\ReportMailScheduleRunner;
use Illuminate\Console\Command;

/** REPORT-MAIL-SCHEDULE-001 — due report summaries on their rhythm, each once for its period. Scheduled every five minutes. */
final class SendReportMailSchedules extends Command
{
    protected $signature = 'reports:send-mail-schedules';

    protected $description = 'Send the report summaries whose rhythm is due (each address once per period).';

    public function handle(ReportMailScheduleRunner $runner): int
    {
        $ran = $runner->runDue();
        // The rhythms that ran this time; one not yet due is not a row this run touched.
        app(ScheduledRunRows::class)->report($ran);
        $this->info("Ran {$ran} report mail rhythm(s).");

        return self::SUCCESS;
    }
}
