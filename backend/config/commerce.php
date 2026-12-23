<?php

declare(strict_types=1);

return [
    /*
     * STORE-RESPONSE-CACHE-001 — keep the analytics store endpoints' answers against the version of the data under them.
     * Off in the test suite (phpunit.xml), where many cases change data inside one frozen second; its own test switches it on.
     */
    'response_cache' => [
        'enabled' => (bool) env('STORE_RESPONSE_CACHE', true),
    ],
];
