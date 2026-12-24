<?php

declare(strict_types=1);

namespace Tests\Support;

/**
 * A tiny MaxMind DB writer for tests: an IPv6 tree whose IPv4 networks sit under ::/96, as in the DB-IP and MaxMind files, with
 * 24, 28 or 32-bit records. It writes only what `MmdbReader` reads, from the published format.
 */
final class MmdbFixture
{
    /**
     * @param  array<string, array<string, mixed>>  $networks  «a.b.c.d/len» => the record
     */
    public static function write(string $path, array $networks, int $recordSize = 24): void
    {
        $nodes = [[null, null]];   // each child: null (empty), ['n', index] or ['d', key]
        $records = [];
        foreach ($networks as $cidr => $record) {
            [$ip, $len] = explode('/', $cidr);
            $bits = str_repeat('0', 96).self::bits((string) inet_pton($ip));
            $bits = substr($bits, 0, 96 + (int) $len);
            $records[$cidr] = $record;
            $node = 0;
            $last = strlen($bits) - 1;
            for ($i = 0; $i <= $last; $i++) {
                $b = (int) $bits[$i];
                if ($i === $last) {
                    $nodes[$node][$b] = ['d', $cidr];
                    break;
                }
                if ($nodes[$node][$b] === null) {
                    $nodes[] = [null, null];
                    $nodes[$node][$b] = ['n', count($nodes) - 1];
                }
                $node = $nodes[$node][$b][1];
            }
        }

        $data = '';
        $offsets = [];
        foreach ($records as $key => $record) {
            $offsets[$key] = strlen($data);
            $data .= self::encode($record);
        }
        $count = count($nodes);
        $value = static fn (?array $c): int => $c === null ? $count : ($c[0] === 'n' ? $c[1] : $count + 16 + $offsets[$c[1]]);

        $tree = '';
        foreach ($nodes as [$l, $r]) {
            $a = $value($l);
            $b = $value($r);
            $tree .= match ($recordSize) {
                24 => substr(pack('N', $a), 1).substr(pack('N', $b), 1),
                28 => substr(pack('N', $a), 1).chr((($a >> 24) & 0x0F) << 4 | (($b >> 24) & 0x0F)).substr(pack('N', $b), 1),
                default => pack('N', $a).pack('N', $b),
            };
        }

        $meta = self::encode([
            'node_count' => ['u32', $count],
            'record_size' => ['u16', $recordSize],
            'ip_version' => ['u16', 6],
            'database_type' => 'Test-City',
            'binary_format_major_version' => ['u16', 2],
            'binary_format_minor_version' => ['u16', 0],
            'languages' => ['en'],
        ]);
        file_put_contents($path, $tree.str_repeat("\0", 16).$data."\xAB\xCD\xEFMaxMind.com".$meta);
    }

    private static function bits(string $packed): string
    {
        $out = '';
        foreach (str_split($packed) as $byte) {
            $out .= str_pad(decbin(ord($byte)), 8, '0', STR_PAD_LEFT);
        }

        return $out;
    }

    private static function encode(mixed $v): string
    {
        if (is_array($v) && count($v) === 2 && in_array($v[0] ?? null, ['u16', 'u32'], true) && is_int($v[1] ?? null)) {
            $bytes = ltrim(pack('N', $v[1]), "\0");

            return chr((($v[0] === 'u16' ? 5 : 6) << 5) | strlen($bytes)).$bytes;
        }
        if (is_string($v)) {
            return chr((2 << 5) | strlen($v)).$v;
        }
        if (is_array($v) && array_is_list($v)) {
            return chr(count($v)).chr(11 - 7).implode('', array_map(self::encode(...), $v));
        }
        if (is_array($v)) {
            $out = chr((7 << 5) | count($v));
            foreach ($v as $k => $item) {
                $out .= self::encode((string) $k).self::encode($item);
            }

            return $out;
        }

        return chr(0).chr(14 - 7);
    }
}
