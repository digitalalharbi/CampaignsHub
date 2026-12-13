<?php

namespace App\Support\Database;

use Illuminate\Database\PostgresConnection;
use PDO;

/**
 * DB-STATEMENT-COST-001 — the Postgres connection, able to run with the driver writing values into the statement.
 *
 * With the switch off this is the framework's connection, unchanged. With it on, two things differ from the framework's
 * default so that the server reads every value as it does today (untyped text, coerced by the column it meets):
 * a boolean travels as '1'/'0' rather than the integer 1/0, which Postgres refuses to compare with a boolean; and an
 * integer is quoted for the same reason — `active = 1` is an error, `active = '1'` is not.
 */
final class PostgresConnectionWithInlineValues extends PostgresConnection
{
    private function inlines(): bool
    {
        return (bool) ($this->getConfig('options')[PDO::ATTR_EMULATE_PREPARES] ?? false);
    }

    public function prepareBindings(array $bindings)
    {
        if ($this->inlines()) {
            $bindings = array_map(static fn ($value) => is_bool($value) ? ($value ? '1' : '0') : $value, $bindings);
        }

        return parent::prepareBindings($bindings);
    }

    public function bindValues($statement, $bindings)
    {
        if (! $this->inlines()) {
            parent::bindValues($statement, $bindings);

            return;
        }

        foreach ($bindings as $key => $value) {
            $statement->bindValue(
                is_string($key) ? $key : $key + 1,
                $value,
                is_resource($value) ? PDO::PARAM_LOB : PDO::PARAM_STR,
            );
        }
    }
}
