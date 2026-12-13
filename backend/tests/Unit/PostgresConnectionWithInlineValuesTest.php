<?php

namespace Tests\Unit;

use App\Support\Database\PostgresConnectionWithInlineValues;
use PDO;
use PHPUnit\Framework\TestCase;

/** DB-STATEMENT-COST-001 — a boolean reaches the server as the text it does today, only when the switch is on. */
class PostgresConnectionWithInlineValuesTest extends TestCase
{
    private function connection(array $options): PostgresConnectionWithInlineValues
    {
        return new PostgresConnectionWithInlineValues(static fn () => null, 'db', '', ['options' => $options]);
    }

    public function test_switched_on_a_boolean_travels_as_quoted_text(): void
    {
        $on = $this->connection([PDO::ATTR_EMULATE_PREPARES => true]);

        $this->assertSame(['1', '0', 5, 'x', null], $on->prepareBindings([true, false, 5, 'x', null]));
    }

    public function test_switched_off_the_frameworks_own_binding_stands(): void
    {
        $this->assertSame([1, 0], $this->connection([])->prepareBindings([true, false]));
    }
}
