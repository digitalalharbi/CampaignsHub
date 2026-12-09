<?php

declare(strict_types=1);

namespace App\Domains\Commerce\Exceptions;

use RuntimeException;

/**
 * STORE-AUTH-REVOKED-001 — the store platform answered HTTP 401: it no longer accepts the token we hold.
 *
 * Salla and Zid answer 401 for a token they have withdrawn — the app uninstalled from the store, the merchant's access
 * revoked, a token the platform stopped honouring. Waiting never fixes it, so the store sync treats it as the
 * connection's to fix (a refresh, then a reconnect) instead of failing every sweep with the same raw answer.
 *
 * The message is the provider's own, unchanged: a caller that catches `RuntimeException` sees exactly what it saw before.
 */
final class StoreAuthorisationRefused extends RuntimeException {}
