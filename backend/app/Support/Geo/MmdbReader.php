<?php

declare(strict_types=1);

namespace App\Support\Geo;

use RuntimeException;

/**
 * REPORT-LINK-REGION-001 — a reader for the MaxMind DB format (`.mmdb`), the file format of the free DB-IP «IP to City Lite»
 * database, written here so the product needs no outside package for it.
 *
 * It follows the published format (https://maxmind.github.io/MaxMind-DB/): a binary search tree of `node_count` nodes with 24, 28
 * or 32-bit records, a 16-byte separator, the data section, and a metadata map after the `\xAB\xCD\xEFMaxMind.com` marker. Only a
 * lookup is offered, by file offset (`fseek`), so the file is never read into memory whole.
 */
final class MmdbReader
{
    private const METADATA_MARKER = "\xAB\xCD\xEFMaxMind.com";

    /** @var resource */
    private $file;

    private int $nodeCount;

    private int $recordSize;

    private int $ipVersion;

    private int $treeSize;

    private int $dataStart;

    private ?int $ipv4Start = null;

    public function __construct(string $path)
    {
        $handle = @fopen($path, 'rb');
        if ($handle === false) {
            throw new RuntimeException('The geo database cannot be opened.');
        }
        $this->file = $handle;
        $size = (int) (fstat($handle)['size'] ?? 0);
        $tail = min($size, 128 * 1024);
        fseek($handle, $size - $tail);
        $chunk = (string) fread($handle, $tail);
        $at = strrpos($chunk, self::METADATA_MARKER);
        if ($at === false) {
            throw new RuntimeException('The geo database has no metadata.');
        }
        $metaStart = $size - $tail + $at + strlen(self::METADATA_MARKER);
        [$meta] = $this->decode($metaStart, $metaStart);
        if (! is_array($meta) || ! isset($meta['node_count'], $meta['record_size'], $meta['ip_version'])) {
            throw new RuntimeException('The geo database metadata is incomplete.');
        }
        $this->nodeCount = (int) $meta['node_count'];
        $this->recordSize = (int) $meta['record_size'];
        $this->ipVersion = (int) $meta['ip_version'];
        if (! in_array($this->recordSize, [24, 28, 32], true)) {
            throw new RuntimeException('The geo database record size is not supported.');
        }
        $this->treeSize = intdiv($this->recordSize * 2, 8) * $this->nodeCount;
        $this->dataStart = $this->treeSize + 16;
    }

    public function __destruct()
    {
        if (is_resource($this->file)) {
            fclose($this->file);
        }
    }

    /** The record for an address, or null when the database holds none for it (or the address is not one). */
    public function get(string $ip): mixed
    {
        $packed = @inet_pton($ip);
        if ($packed === false) {
            return null;
        }
        $bits = strlen($packed) * 8;
        if ($bits === 128 && $this->ipVersion === 4) {
            return null;
        }
        $node = $bits === 32 && $this->ipVersion === 6 ? $this->ipv4Start() : 0;
        for ($i = 0; $i < $bits && $node < $this->nodeCount; $i++) {
            $bit = (ord($packed[$i >> 3]) >> (7 - ($i % 8))) & 1;
            $node = $this->record($node, $bit);
        }
        if ($node <= $this->nodeCount) {
            return null;   // == node_count: no data; < node_count: the address ran out before a leaf
        }
        $offset = $node - $this->nodeCount - 16 + $this->dataStart;
        [$value] = $this->decode($offset, $this->dataStart);

        return $value;
    }

    /** IPv4 addresses live under ::/96 in an IPv6 tree: the node reached after 96 zero bits. */
    private function ipv4Start(): int
    {
        if ($this->ipv4Start === null) {
            $node = 0;
            for ($i = 0; $i < 96 && $node < $this->nodeCount; $i++) {
                $node = $this->record($node, 0);
            }
            $this->ipv4Start = $node;
        }

        return $this->ipv4Start;
    }

    private function record(int $node, int $bit): int
    {
        $bytes = intdiv($this->recordSize * 2, 8);
        fseek($this->file, $node * $bytes);
        $b = (string) fread($this->file, $bytes);
        if (strlen($b) !== $bytes) {
            throw new RuntimeException('The geo database tree is truncated.');
        }

        return match ($this->recordSize) {
            24 => $bit === 0 ? self::uint(substr($b, 0, 3)) : self::uint(substr($b, 3, 3)),
            28 => $bit === 0
                ? ((ord($b[3]) & 0xF0) << 20) | self::uint(substr($b, 0, 3))
                : ((ord($b[3]) & 0x0F) << 24) | self::uint(substr($b, 4, 3)),
            default => $bit === 0 ? self::uint(substr($b, 0, 4)) : self::uint(substr($b, 4, 4)),
        };
    }

    /**
     * Decode one value at an absolute file offset.
     *
     * @return array{0: mixed, 1: int} the value and the offset just after it
     */
    private function decode(int $offset, int $pointerBase): array
    {
        fseek($this->file, $offset);
        $ctrl = ord((string) fread($this->file, 1));
        $offset++;
        $type = $ctrl >> 5;

        if ($type === 1) {   // a pointer into the data section
            $ss = ($ctrl >> 3) & 0x3;
            $vvv = $ctrl & 0x7;
            $len = $ss + 1;
            $raw = (string) fread($this->file, $len);
            $p = match ($ss) {
                0 => ($vvv << 8) | ord($raw[0]),
                1 => (($vvv << 16) | self::uint($raw)) + 2048,
                2 => (($vvv << 24) | self::uint($raw)) + 526336,
                default => self::uint($raw),
            };
            [$value] = $this->decode($pointerBase + $p, $pointerBase);

            return [$value, $offset + $len];
        }
        if ($type === 0) {   // extended type
            $type = 7 + ord((string) fread($this->file, 1));
            $offset++;
        }
        $size = $ctrl & 0x1F;
        if ($size >= 29) {
            $extra = $size - 28;
            $raw = (string) fread($this->file, $extra);
            $offset += $extra;
            $size = match ($extra) {
                1 => 29 + ord($raw[0]),
                2 => 285 + self::uint($raw),
                default => 65821 + self::uint($raw),
            };
        }

        switch ($type) {
            case 2:   // utf-8 string
            case 4:   // bytes
                $value = $size > 0 ? (string) fread($this->file, $size) : '';

                return [$value, $offset + $size];
            case 3:   // double
                $value = unpack('E', (string) fread($this->file, 8));

                return [(float) ($value[1] ?? 0.0), $offset + 8];
            case 15:  // float
                $value = unpack('G', (string) fread($this->file, 4));

                return [(float) ($value[1] ?? 0.0), $offset + 4];
            case 5:   // uint16
            case 6:   // uint32
            case 8:   // int32
            case 9:   // uint64
            case 10:  // uint128
                $raw = $size > 0 ? (string) fread($this->file, $size) : '';
                $value = $size > 0 && $size <= 8 ? self::uint($raw) : 0;
                if ($type === 8 && $size === 4 && $value >= 0x80000000) {
                    $value -= 0x100000000;
                }

                return [$value, $offset + $size];
            case 7:   // map
                $map = [];
                for ($i = 0; $i < $size; $i++) {
                    [$key, $offset] = $this->decode($offset, $pointerBase);
                    [$value, $offset] = $this->decode($offset, $pointerBase);
                    $map[(string) $key] = $value;
                }

                return [$map, $offset];
            case 11:  // array
                $list = [];
                for ($i = 0; $i < $size; $i++) {
                    [$value, $offset] = $this->decode($offset, $pointerBase);
                    $list[] = $value;
                }

                return [$list, $offset];
            case 14:  // boolean: the size is the value
                return [$size !== 0, $offset];
            default:  // data cache container, end marker, anything unknown
                return [null, $offset];
        }
    }

    private static function uint(string $bytes): int
    {
        $n = 0;
        $len = strlen($bytes);
        for ($i = 0; $i < $len; $i++) {
            $n = ($n << 8) | ord($bytes[$i]);
        }

        return $n;
    }
}
