<?php

use Illuminate\Support\Str;

return [

    /*
    |--------------------------------------------------------------------------
    | Horizon Name
    |--------------------------------------------------------------------------
    |
    | This name appears in notifications and in the Horizon UI. Unique names
    | can be useful while running multiple instances of Horizon within an
    | application, allowing you to identify the Horizon you're viewing.
    |
    */

    'name' => env('HORIZON_NAME'),

    /*
    |--------------------------------------------------------------------------
    | Horizon Domain
    |--------------------------------------------------------------------------
    |
    | This is the subdomain where Horizon will be accessible from. If this
    | setting is null, Horizon will reside under the same domain as the
    | application. Otherwise, this value will serve as the subdomain.
    |
    */

    'domain' => env('HORIZON_DOMAIN'),

    /*
    |--------------------------------------------------------------------------
    | Horizon Path
    |--------------------------------------------------------------------------
    |
    | This is the URI path where Horizon will be accessible from. Feel free
    | to change this path to anything you like. Note that the URI will not
    | affect the paths of its internal API that aren't exposed to users.
    |
    */

    'path' => env('HORIZON_PATH', 'horizon'),

    /*
    |--------------------------------------------------------------------------
    | Horizon Redis Connection
    |--------------------------------------------------------------------------
    |
    | This is the name of the Redis connection where Horizon will store the
    | meta information required for it to function. It includes the list
    | of supervisors, failed jobs, job metrics, and other information.
    |
    */

    'use' => 'default',

    /*
    |--------------------------------------------------------------------------
    | Horizon Redis Prefix
    |--------------------------------------------------------------------------
    |
    | This prefix will be used when storing all Horizon data in Redis. You
    | may modify the prefix when you are running multiple installations
    | of Horizon on the same server so that they don't have problems.
    |
    */

    'prefix' => env(
        'HORIZON_PREFIX',
        Str::slug(env('APP_NAME', 'laravel'), '_').'_horizon:'
    ),

    /*
    |--------------------------------------------------------------------------
    | Horizon Route Middleware
    |--------------------------------------------------------------------------
    |
    | These middleware will get attached onto each Horizon route, giving you
    | the chance to add your own middleware to this list or change any of
    | the existing middleware. Or, you can simply stick with this list.
    |
    */

    'middleware' => ['web'],

    /*
    |--------------------------------------------------------------------------
    | Queue Wait Time Thresholds
    |--------------------------------------------------------------------------
    |
    | This option allows you to configure when the LongWaitDetected event
    | will be fired. Every connection / queue combination may have its
    | own, unique threshold (in seconds) before this event is fired.
    |
    */

    'waits' => [
        'redis:default' => 60,
    ],

    /*
    |--------------------------------------------------------------------------
    | Job Trimming Times
    |--------------------------------------------------------------------------
    |
    | Here you can configure for how long (in minutes) you desire Horizon to
    | persist the recent and failed jobs. Typically, recent jobs are kept
    | for one hour while all failed jobs are stored for an entire week.
    |
    */

    'trim' => [
        'recent' => 60,
        'pending' => 60,
        'completed' => 60,
        'recent_failed' => 10080,
        'failed' => 10080,
        'monitored' => 10080,
    ],

    /*
    |--------------------------------------------------------------------------
    | Silenced Jobs
    |--------------------------------------------------------------------------
    |
    | Silencing a job will instruct Horizon to not place the job in the list
    | of completed jobs within the Horizon dashboard. This setting may be
    | used to fully remove any noisy jobs from the completed jobs list.
    |
    */

    'silenced' => [
        // App\Jobs\ExampleJob::class,
    ],

    'silenced_tags' => [
        // 'notifications',
    ],

    /*
    |--------------------------------------------------------------------------
    | Metrics
    |--------------------------------------------------------------------------
    |
    | Here you can configure how many snapshots should be kept to display in
    | the metrics graph. This will get used in combination with Horizon's
    | `horizon:snapshot` schedule to define how long to retain metrics.
    |
    */

    'metrics' => [
        'trim_snapshots' => [
            'job' => 24,
            'queue' => 24,
        ],
    ],

    /*
    |--------------------------------------------------------------------------
    | Fast Termination
    |--------------------------------------------------------------------------
    |
    | When this option is enabled, Horizon's "terminate" command will not
    | wait on all of the workers to terminate unless the --wait option
    | is provided. Fast termination can shorten deployment delay by
    | allowing a new instance of Horizon to start while the last
    | instance will continue to terminate each of its workers.
    |
    */

    'fast_termination' => false,

    /*
    |--------------------------------------------------------------------------
    | Memory Limit (MB)
    |--------------------------------------------------------------------------
    |
    | This value describes the maximum amount of memory the Horizon master
    | supervisor may consume before it is terminated and restarted. For
    | configuring these limits on your workers, see the next section.
    |
    */

    'memory_limit' => 64,

    /*
    |--------------------------------------------------------------------------
    | Queue Worker Configuration
    |--------------------------------------------------------------------------
    |
    | Here you may define the queue worker settings used by your application
    | in all environments. These supervisors and settings handle all your
    | queued jobs and will be provisioned by Horizon during deployment.
    |
    */

    /*
     * PROD-001 — the supervisor watches BOTH queues, and its settings match the runbook's worker.
     *
     * Horizon's published default watches `default` alone. This application dispatches report
     * generation onto `reports` (`ReportExportJob`, the scheduled-report dispatcher), so an
     * installation that replaced `queue:work` with Horizon — which is the entire point of installing
     * it — would have left every report sitting at «قيد المعالجة» forever, with a dashboard beside it
     * reporting a perfectly healthy queue. `reports` is listed FIRST so a backlog of routine work
     * never delays the one job a human is watching a spinner for.
     *
     * `tries` is 3 to match the `queue:work` line the runbook has always specified. Leaving Horizon's
     * 1 would have quietly removed retries the moment an operator switched supervisors — a change in
     * delivery guarantees arriving as a side effect of a deployment change.
     *
     * ## Why the timeout is 900 and not Horizon's 60, or the 120 this shipped with
     *
     * SNAP-STRUCTURE-RETRY-001. This is the WORKER timeout: the ceiling for any job on this
     * supervisor that does not declare its own. `SyncAccountStructureJob` declares 900, sized to the
     * Snapchat request budget, and a supervisor timeout below that is a contradiction the queue
     * resolves in the worst way — Laravel's rule is `retry_after` > worker timeout >= the longest job,
     * and 120 sat under both. The three numbers now read in one direction:
     *
     *     job timeout 900  <=  supervisor timeout 900  <  retry_after 1200
     *
     * The cost is bounded and worth naming: a job on this supervisor that hangs without its own
     * timeout is now killed after fifteen minutes rather than two. `maxProcesses` is 10 in
     * production, so one long structure sweep does not hold up the `reports` queue behind it.
     * `QueueRetryContractTest` fails the build if any of these three drift out of order.
     */
    'defaults' => [
        'supervisor-1' => [
            'connection' => 'redis',
            // PERF-SYNC-ISOLATION-001 — `default` only; `reports` and `sync` have their own supervisors
            // in production (below), and `local` lists all three. Horizon merges environment overrides
            // with array_replace_recursive, so a SHORTER override list would not replace this one.
            'queue' => ['default'],
            'balance' => 'auto',
            'autoScalingStrategy' => 'time',
            'maxProcesses' => 1,
            'maxTime' => 0,
            'maxJobs' => 0,
            'memory' => 128,
            'tries' => 3,
            'timeout' => 900,
            'nice' => 0,
        ],
    ],

    'environments' => [
        /*
         * PERF-SYNC-ISOLATION-001 — three supervisors on a one-CPU host shared with other products.
         *
         * Measured 2026-11-02: six Snapchat and two TikTok metric syncs ran at once (160 s average,
         * 361 s max) and starved the web requests beside them (a live report took 66 s, 64 of them in
         * SQL). Ten workers on one core is not parallelism, it is contention. So:
         *
         *   - `sync`    one provider sync at a time, niced, never balanced. Timeout 900 covers the 361 s
         *               maximum and the structure job's own 900; retry_after (1200) stays above it.
         *   - `default` two workers for mail, notifications, exports and everything interactive.
         *   - `reports` one worker, so a report someone is waiting for never queues behind either.
         *
         * `supervisor-1` keeps its name (and the defaults above) but now serves `default` only.
         */
        'production' => [
            'supervisor-1' => [
                'maxProcesses' => 2,
                'balanceMaxShift' => 1,
                'balanceCooldown' => 3,
                'timeout' => 900,
            ],
            'supervisor-reports' => [
                'connection' => 'redis',
                'queue' => ['reports'],
                'balance' => false,
                'maxProcesses' => 1,
                'maxTime' => 0,
                'maxJobs' => 0,
                'memory' => 128,
                'tries' => 3,
                'timeout' => 900,
                'nice' => 0,
            ],
            'supervisor-sync' => [
                'connection' => 'redis',
                // REPORT-LINK-INSTANT-001 — `live-refresh` moved to its own worker below: once links are built
                // ahead every five minutes, refreshes riding this one process would hold the syncs back.
                'queue' => ['sync'],
                'balance' => false,
                'maxProcesses' => 1,
                'maxTime' => 0,
                'maxJobs' => 0,
                'memory' => 256,
                'tries' => 3,
                'timeout' => 900,
                'nice' => 10,
            ],
            // REPORT-LINK-INSTANT-001 — live links are built ahead (`reports:warm-live-links`) and refreshed after a stored answer
            // is served (PERF-RECOVERY-001), on a worker of their own: niced, so the web tier keeps the CPU, and two processes, so
            // one heavy link does not hold every other link's answer back. Never beside the sync worker's own process.
            'supervisor-live' => [
                'connection' => 'redis',
                'queue' => ['live-refresh'],
                'balance' => false,
                'maxProcesses' => 2,
                'maxTime' => 0,
                'maxJobs' => 0,
                'memory' => 384,
                'tries' => 1,
                'timeout' => 900,
                'nice' => 5,
            ],
            // HISTORY-BACKFILL-001 — history is read on its own queue and worker, niced, so it never waits for or delays
            // the periodic sync (`sync`) or anything a person is waiting for.
            'supervisor-backfill' => [
                'connection' => 'redis',
                'queue' => ['backfill'],
                'balance' => false,
                'maxProcesses' => 1,
                'maxTime' => 0,
                'maxJobs' => 0,
                'memory' => 256,
                'tries' => 3,
                'timeout' => 900,
                'nice' => 15,
            ],
        ],

        'local' => [
            // Local: one supervisor watches every queue (including `sync`) so nothing sits unprocessed.
            'supervisor-1' => [
                'queue' => ['reports', 'default', 'sync', 'live-refresh', 'backfill'],
                'maxProcesses' => 3,
            ],
        ],
    ],

    /*
    |--------------------------------------------------------------------------
    | File Watcher Configuration
    |--------------------------------------------------------------------------
    |
    | The following list of directories and files will be watched when using
    | the `horizon:listen` command. Whenever any directories or files are
    | changed, Horizon will automatically restart to apply all changes.
    |
    */

    'watch' => [
        'app',
        'bootstrap',
        'config/**/*.php',
        'database/**/*.php',
        'public/**/*.php',
        'resources/**/*.php',
        'routes',
        'composer.lock',
        'composer.json',
        '.env',
    ],
];
