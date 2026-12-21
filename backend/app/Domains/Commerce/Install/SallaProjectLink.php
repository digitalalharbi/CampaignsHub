<?php

declare(strict_types=1);

namespace App\Domains\Commerce\Install;

use App\Domains\Commerce\Exceptions\SallaLinkRefused;
use App\Domains\Commerce\Models\PendingStoreInstall;
use App\Domains\Commerce\Services\StoreSyncQueue;
use App\Domains\Integrations\Actions\LinkConfirmedAccount;
use App\Domains\Integrations\Exceptions\AccountAssignedElsewhere;
use App\Domains\Integrations\OAuth\PendingProjectLink;
use App\Domains\Integrations\Services\SourceLinkDirectory;
use App\Domains\Notifications\Mail\StoreLinkCodeMail;
use App\Domains\Projects\Models\Project;
use App\Domains\Subscriptions\Exceptions\PlanLimitReached;
use App\Domains\Tenancy\Models\Tenant;
use App\Models\User;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Str;
use Throwable;

/**
 * SALLA-EASY-LINK-001 — a Salla store linked to a project when the app runs in Salla's «easy mode».
 *
 * ## Why this exists
 *
 * In easy mode (Salla's requirement for a published app, and how the app is set in the Partners Portal) Salla hands a
 * store's tokens to us by the `app.store.authorize` webhook the moment a merchant installs, and the app has NO redirect
 * address registered. The project's «ربط» button used to send the browser through `accounts.salla.sa/oauth2/auth`, which
 * in easy mode can only answer «redirect_uri does not match any of the OAuth 2.0 Client's pre-registered redirect urls».
 * The tokens are already here, waiting as a pending install: the link step takes THAT install into the project.
 *
 * ## Who may take an install
 *
 * Naming a store proves nothing — store links are public. Salla vouches for one thing: the address of the person who
 * installed. So an install is taken only by
 *
 *  - a person whose own verified address IS that address (an agency member who installed with their own Salla login), or
 *  - a person who types the six-digit code mailed to that address (the store owner reads it, or passes it on).
 *
 * The code is kept only as a hash, lives fifteen minutes, belongs to one person, one project and one install, and five
 * wrong answers end it. A store already connected anywhere is never taken a second time.
 *
 * ## What it writes
 *
 * The install becomes the project's OWN Salla connection ({@see SallaInstalls::claimForProject}), and the store is bound to
 * the project through the same {@see LinkConfirmedAccount} every other store and ad account ends its journey in, with the
 * same first read queued. Nothing else changes: no workspace is created, no other project is touched.
 */
final class SallaProjectLink
{
    public const CODE_MINUTES = 15;

    public const MAX_ATTEMPTS = 5;

    private const PREFIX = 'salla-project-link:';

    public function __construct(
        private readonly SallaInstalls $installs,
        private readonly SourceLinkDirectory $directory,
        private readonly LinkConfirmedAccount $link,
    ) {}

    /**
     * The person names the store. Linked at once when Salla's installer is this person; otherwise a code is mailed.
     *
     * @return array<string,mixed>
     *
     * @throws SallaLinkRefused
     */
    public function find(User $user, Project $project, string $store): array
    {
        $install = $this->installs->pendingNamed($store);
        if ($install === null) {
            throw new SallaLinkRefused('not_installed', 404, 'No waiting Salla install answers this store. Install the app on the store, then try again.');
        }

        $this->refuseIfConnected($install, (string) $project->tenant_id);

        $who = $this->installs->identityOf($install);
        if ($who === null) {
            throw new SallaLinkRefused('identity_unknown', 422, 'Salla did not say who installed the app on this store.');
        }

        $name = self::storeName($install);
        $mine = $user->email_verified_at !== null && hash_equals($who['email'], mb_strtolower(trim((string) $user->email)));

        if ($mine) {
            return $this->link($install, $user, $project) + ['store_name' => $name];
        }

        // One code a minute per install: nobody can fill a store owner's inbox by pressing again.
        if (! Cache::add(self::PREFIX.'sent:'.$install->getKey(), 1, now()->addMinute())) {
            throw new SallaLinkRefused('wait', 429, 'A code was just sent for this store. Wait a minute before asking for another.');
        }

        $code = str_pad((string) random_int(0, 999999), 6, '0', STR_PAD_LEFT);
        $verification = (string) Str::uuid();

        Cache::put(self::PREFIX.$verification, [
            'tenant_id' => (string) $project->tenant_id,
            'project_id' => (string) $project->getKey(),
            'user_id' => (int) $user->getKey(),
            'install_id' => (string) $install->getKey(),
            'code_hash' => hash('sha256', $code),
            'attempts' => 0,
            'expires_at' => now()->addMinutes(self::CODE_MINUTES)->getTimestamp(),
        ], now()->addMinutes(self::CODE_MINUTES));

        try {
            $workspace = Tenant::withoutGlobalScopes()->find($project->tenant_id);
            Mail::to($who['email'])->send(new StoreLinkCodeMail(
                storeName: $name,
                workspaceName: $workspace === null ? '' : (string) $workspace->name,
                projectName: (string) $project->name,
                requesterName: (string) $user->name,
                code: $code,
                expiresInMinutes: self::CODE_MINUTES,
            ));
        } catch (Throwable $e) {
            Cache::forget(self::PREFIX.$verification);
            Cache::forget(self::PREFIX.'sent:'.$install->getKey());
            Log::warning('salla.link_code_mail_failed', ['error' => $e->getMessage()]);

            throw new SallaLinkRefused('mail_failed', 503, 'The code could not be sent. Try again in a moment.');
        }

        return [
            'status' => 'code_sent',
            'verification' => $verification,
            'email' => self::mask($who['email']),
            'store_name' => $name,
            'expires_in_minutes' => self::CODE_MINUTES,
        ];
    }

    /**
     * The code the installer's address received. Right: the store is linked. Wrong: one of five attempts spent.
     *
     * @return array<string,mixed>
     *
     * @throws SallaLinkRefused
     */
    public function verify(User $user, Project $project, string $verification, string $code): array
    {
        $key = self::PREFIX.$verification;
        $record = Cache::get($key);

        // Another person's, another project's or another workspace's code is the same blank answer as an expired one.
        if (! is_array($record)
            || ! hash_equals((string) ($record['tenant_id'] ?? ''), (string) $project->tenant_id)
            || ! hash_equals((string) ($record['project_id'] ?? ''), (string) $project->getKey())
            || (int) ($record['user_id'] ?? 0) !== (int) $user->getKey()) {
            throw new SallaLinkRefused('expired', 410, 'This code has expired. Ask for a new one.');
        }

        if (! hash_equals((string) $record['code_hash'], hash('sha256', trim($code)))) {
            $attempts = (int) $record['attempts'] + 1;
            if ($attempts >= self::MAX_ATTEMPTS) {
                Cache::forget($key);

                throw new SallaLinkRefused('too_many', 429, 'Too many wrong codes. Ask for a new one.');
            }

            $left = max(1, (int) $record['expires_at'] - now()->getTimestamp());
            Cache::put($key, ['attempts' => $attempts] + $record, now()->addSeconds($left));

            throw new SallaLinkRefused('wrong_code', 422, 'This code is not right.', facts: ['attempts_left' => self::MAX_ATTEMPTS - $attempts]);
        }

        // Spent the moment it is right: the same code never links twice.
        Cache::forget($key);

        $install = PendingStoreInstall::query()->find((string) $record['install_id']);
        if ($install === null || $install->claimed_at !== null || $install->expires_at->isPast()) {
            throw new SallaLinkRefused('expired', 410, 'This install has expired or was already used.');
        }

        $this->refuseIfConnected($install, (string) $project->tenant_id);

        return $this->link($install, $user, $project) + ['store_name' => self::storeName($install)];
    }

    /**
     * Take the install into the project's own connection and bind the store to the project.
     *
     * @return array{status: string, connection_id: string, account_id: string}
     */
    private function link(PendingStoreInstall $install, User $user, Project $project): array
    {
        $tenantId = (string) $project->tenant_id;

        try {
            $connection = $this->installs->claimForProject(
                $install,
                $tenantId,
                (int) $user->getKey(),
                $project->client_workspace_id === null ? null : (string) $project->client_workspace_id,
                (string) $project->getKey(),
            );
        } catch (Throwable $e) {
            throw new SallaLinkRefused('expired', 410, 'This install has expired or was already used.');
        }

        $connectionId = (string) $connection->getKey();
        // Kept until the store is bound, so a binding that fails can still be finished from the project's source step.
        PendingProjectLink::put($connectionId, $tenantId, (string) $project->getKey(), (int) $user->getKey());

        try {
            $listed = $this->directory->find($connection, (string) $install->merchant_id);
        } catch (Throwable $e) {
            throw new SallaLinkRefused('unlisted', 502, 'Salla did not answer for this store. Try again in a moment.', $connectionId);
        }
        if ($listed === null) {
            throw new SallaLinkRefused('unlisted', 422, 'Salla did not list this store for its install.', $connectionId);
        }

        $shape = SourceLinkDirectory::shapeOf('salla') ?? ['account_type' => 'store', 'purpose' => 'ecommerce'];

        try {
            $result = $this->link->execute($connection, $project, $listed, $shape['account_type'], $shape['purpose']);
        } catch (AccountAssignedElsewhere $e) {
            throw new SallaLinkRefused('project_elsewhere', 409, $e->getMessage(), $connectionId);
        } catch (PlanLimitReached $e) {
            throw new SallaLinkRefused('plan_limit', 422, $e->getMessage(), $connectionId, $e->meta());
        }

        PendingProjectLink::forget($connectionId);
        $this->directory->forget($connection);

        if ($result['created'] || $result['relinked']) {
            app(StoreSyncQueue::class)->queue($result['account'], StoreSyncQueue::BACKFILL_DAYS, 'assignment');
        }

        return ['status' => 'linked', 'connection_id' => $connectionId, 'account_id' => (string) $result['account']->getKey()];
    }

    /** A store belongs to exactly one workspace: one already connected is never taken a second time. */
    private function refuseIfConnected(PendingStoreInstall $install, string $tenantId): void
    {
        $owner = $this->installs->connectionForMerchant((string) $install->merchant_id);
        if ($owner === null) {
            return;
        }

        throw (string) $owner->tenant_id === $tenantId
            ? new SallaLinkRefused('already_here', 409, 'This store is already connected in this workspace.')
            : new SallaLinkRefused('elsewhere', 409, 'This store is already connected to another workspace.');
    }

    private static function storeName(PendingStoreInstall $install): string
    {
        foreach ([$install->store_name, $install->store_domain] as $name) {
            if (is_string($name) && trim($name) !== '') {
                return mb_substr(trim($name), 0, 120);
            }
        }

        return 'Salla '.$install->merchant_id;
    }

    /** «ka•••@gmail.com» — enough for the reader to know whose inbox to look in, not enough to read the address off. */
    public static function mask(string $email): string
    {
        [$local, $domain] = array_pad(explode('@', $email, 2), 2, '');
        $keep = mb_strlen($local) > 2 ? 2 : 1;

        return mb_substr($local, 0, $keep).'•••@'.$domain;
    }
}
