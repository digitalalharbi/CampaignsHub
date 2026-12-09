/**
 * The one place that says where the gate runs and which database it touches (E2E-ISO-001).
 *
 * Imported by `playwright.config.ts`, by `global-setup.ts` and by the specs' API helpers, so the
 * origin a spec sends as `Origin`/`Referer` cannot drift from the origin Sanctum is told to accept.
 * That pair silently decides whether a request is session-authenticated at all: a mismatch does not
 * error, it returns 401, which reads as an authentication defect and is not one.
 */

/** Deliberately NOT :5173 and :8000 — see `global-setup.ts` for why sharing them defeats isolation. */
/*
 * Every value below is today's unless the environment names another. Several checkouts of this repository
 * live on one machine, and with `reuseExistingServer` a second local run on the same ports adopts the first
 * run's servers and resets its database under it. A checkout that must run beside another sets its own:
 *
 *   E2E_FRONTEND_PORT, E2E_BACKEND_PORT, E2E_PRINT_PORT, E2E_DB_DATABASE (must end in `_e2e`), E2E_REDIS_PREFIX
 *
 * Unset — which is CI and every existing script — nothing changes.
 */
function port(name: string, fallback: number): number {
  const value = Number(process.env[name])

  return Number.isInteger(value) && value > 0 ? value : fallback
}

export const E2E_FRONTEND_PORT = port('E2E_FRONTEND_PORT', 5273)
export const E2E_BACKEND_PORT = port('E2E_BACKEND_PORT', 8100)

export const E2E_ORIGIN = `http://localhost:${E2E_FRONTEND_PORT}`
/** A second frontend, for the report print browser alone — see `REPORTS_PRINT_APP_URL`. */
export const E2E_PRINT_PORT = port('E2E_PRINT_PORT', 5373)
export const E2E_PRINT_ORIGIN = `http://localhost:${E2E_PRINT_PORT}`
export const E2E_API_TARGET = `http://127.0.0.1:${E2E_BACKEND_PORT}`

/**
 * Handed to `php artisan` — for the prepare step and for the server the gate talks to.
 *
 * Laravel's env repository is immutable, so anything set here wins over `backend/.env` and no
 * `.env.e2e` file has to exist on disk. Nothing secret belongs in this object: it is committed, and
 * every value in it is a local address or a database name.
 */
export const E2E_BACKEND_ENV: Record<string, string> = {
  /*
   * `APP_ENV` deliberately stays `local`.
   *
   * The safety property this unit needs is the DATABASE NAME, and `e2e:prepare` enforces that
   * directly by refusing any database not ending in `_e2e` — it does not rely on the environment
   * name for anything. Meanwhile `ConditionalThrottle` exempts `local` alone, and the whole suite was
   * written against an unthrottled server: at `workers: 1` a three-browser run replays the sign-in
   * and registration endpoints hundreds of times, and turning the limiter on would produce 429s that
   * are an artefact of running the tests rather than a defect in the product. Whether the gate should
   * exercise rate limiting is a real question, but it is a change to what the gate MEANS and belongs
   * in its own unit, not smuggled in beside a database rename.
   */
  APP_ENV: 'local',
  /*
   * The explicit opt-in `ConditionalThrottle` requires — and this is the unit the comment above asks
   * for, kept to one thing.
   *
   * The suite drives a whole browser from one IP, and the public report link is rationed at sixty
   * reads a minute per IP. Two report spec files together spend more than that in a minute, so the
   * gate produced «تعذّر فتح التقرير — Too many requests» in whichever test happened to land on the
   * boundary: three different files on three different runs, each looking like an unrelated flake,
   * each «fixed» by a rerun that only moved which test drew the short straw.
   *
   * These are 429s produced by running the tests, not by anything a customer would do. Relaxation is
   * a positive allow-list — `local` only, and only with this flag — so production and staging refuse
   * it whatever is set here, and `testing` (PHPUnit) keeps the limits ON, which is where rate-limit
   * behaviour is actually asserted: `RateLimitProtectionTest` and the public link's own throttle
   * tests all run there.
   */
  E2E_RELAX_RATE_LIMITS: 'true',
  /*
   * GATE-WK-CPU-001 — password hashing at the cost PHPUnit already uses (`phpunit.xml`: 4).
   *
   * `backend/.env` says 12, and every sign-in, registration, code check and reset hashes at it. On an idle machine that is
   * 0.5 s for `POST /auth/register`; with a browser, two Vite servers, a queue worker and a print Chromium sharing the
   * runner it is 4-5 s (CI: register 4 s, verify-email 5 s, login 2-3 s, all in the failing tests), and a spec that asserts
   * after Playwright's 5 s default fails on a request that was merely queued behind the CPU. Locally, six busy loops on an
   * eight-core Mac turned `login-paths.spec.ts:81` into 7 failures in 8 runs. The cost is a production work factor; nothing
   * in the gate asserts it.
   */
  BCRYPT_ROUNDS: '4',
  // The mobile gate already issues a challenge on entry. E2E has no SMS inbox, so it immediately
  // resends to retrieve the local-only dev code; deployed environments retain the 60-second default.
  REGISTRATION_MOBILE_RESEND_COOLDOWN_SECONDS: '0',
  DB_DATABASE: process.env.E2E_DB_DATABASE || 'mediabuying_e2e',
  APP_URL: E2E_API_TARGET,
  // Sessions, cache and queues all live in Redis and are all keyed by this prefix. Without its own,
  // the gate's queue worker would drain jobs a developer's own stack had queued, and vice versa —
  // isolation of the database alone would leave the two runs sharing everything else.
  REDIS_PREFIX: process.env.E2E_REDIS_PREFIX || 'campaignshub-e2e-',
  // Sanctum treats a request as stateful only when its Origin matches this list; the gate's frontend
  // is on 5273, so the default 5173 entry from `.env` would refuse every authenticated call.
  SANCTUM_STATEFUL_DOMAINS: `localhost:${E2E_FRONTEND_PORT},127.0.0.1:${E2E_FRONTEND_PORT}`,
  SESSION_DOMAIN: 'null',
  /*
   * Where the backend sends a customer BACK to — the gate's frontend, not the developer's.
   *
   * `backend/.env` says `http://localhost:5173`, and every absolute return address the product
   * builds reads it: the sandbox gateway's redirect after a confirmed payment, the applicant's
   * notification links, the OAuth landing. Before E2E-ISO-001 the gate shared that port and it did
   * not matter. Moving the gate to :5273 left those redirects pointing at whatever is listening on
   * :5173 — which is a DIFFERENT frontend, talking to a DIFFERENT backend and a DIFFERENT database,
   * where the application that just paid does not exist.
   *
   * That is not a subtle failure: the whole paid-registration journey ends on a status page that
   * cannot find its own registration. It presents as a hang rather than an error, because the page
   * had no branch for a failed query — fixed in `AccountStatusPage`, and the redirect fixed here.
   * With nothing at all on :5173 it fails differently again (a connection error), which is why this
   * belongs beside `SANCTUM_STATEFUL_DOMAINS` above: both are addresses the gate has to own.
   */
  FRONTEND_URL: E2E_ORIGIN,
  /*
   * The same mistake in a second place, and it has to be set separately because it is a second key.
   *
   * `ChromiumPdfRenderer` mints a print token, then drives a headless browser to
   * `{REPORTS_PRINT_APP_URL}/reports/print/{token}` and prints what it finds. Left at its :5173
   * default the gate's renderer opened the DEVELOPER's frontend, which asks the DEVELOPER's backend
   * about a token that only exists in `mediabuying_e2e` — so the print route answered
   * «report_error / print route reported a data error» and the export was correctly marked FAILED.
   * The exporter was doing exactly the right thing; it was pointed at the wrong installation.
   */
  /*
   * …and it prints from a frontend OF ITS OWN — GATE-WK-001.
   *
   * Pointed at `E2E_ORIGIN` the print browser pulled the whole SPA module graph out of the SAME Vite
   * dev server the tests were driving, at a moment nothing coordinates. That is the four-failure
   * webkit hang exactly: only in long runs (a report spec has to have queued a job first), never in
   * isolation, moving between sibling tests between runs, and always a `page.goto` that never sees
   * `load` because the server it is waiting on is busy serving somebody else's print job.
   *
   * Switching Chromium printing OFF would have removed the contention and taken real coverage with
   * it — `report-pdf-download.spec.ts` asserts the downloaded Arabic PDF is a valid CHROMIUM file,
   * and it fails against the Dompdf fallback. Proven, not assumed: that run went 4 failures → 2, and
   * this was one of the two. So the print browser keeps Chromium and gets its own server instead.
   */
  REPORTS_PRINT_APP_URL: E2E_PRINT_ORIGIN,
  /*
   * GATE-CHROMIUM-ENV-001 — the master switch, which the gate silently borrowed from a developer's
   * untracked `.env` until it was run on a machine that had never had one.
   *
   * `REPORTS_CHROMIUM_ENABLED` defaults to FALSE in `config/reports.php`, deliberately, so that
   * environments without Node or Chromium keep working. The line above set where the print browser
   * should go and nothing turned the print browser on; on the developer's machine
   * `backend/.env:88` did, and on a clean runner nothing did. The export then fell to the Dompdf
   * fallback, `ReportDownloadController` refused it because `renderer_version` did not match, no
   * download event ever fired, and the spec timed out after 90 seconds on ALL THREE browsers —
   * which is what identical failures across three engines usually mean.
   *
   * Set here rather than in the CI job because the gate has to be self-contained: a gate whose
   * verdict depends on a file that is not in the repository is not a gate, it is a local habit.
   */
  REPORTS_CHROMIUM_ENABLED: 'true',
  // REPORT-STATEMENT-PDF-001 — the gate measures the slide pipeline; production's default PDF is the statement.
  REPORTS_PDF_LAYOUT: 'presentation',
  // The gate walks the paid-signup journey, which needs a provider it can actually settle against.
  SUBSCRIPTION_PROVIDER: 'sandbox',
  // AGENTS-SANDBOX-001 — the assistant answers from a local script that reads the real tools; no model provider is ever called.
  AGENTS_MODEL_DRIVER: 'sandbox',
  // An approved agent proposal is recorded and never carried to an ad platform from the gate (no real write, no real token).
  AGENTS_EXECUTE_PROVIDERS: 'none',
}
