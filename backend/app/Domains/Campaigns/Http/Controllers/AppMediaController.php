<?php

declare(strict_types=1);

namespace App\Domains\Campaigns\Http\Controllers;

use App\Domains\Campaigns\Services\CoverCache;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Storage;
use Symfony\Component\HttpFoundation\BinaryFileResponse;

/**
 * AD-MEDIA-RECOVERY-001 — media this product hosts is served BY the product, with ranges.
 *
 * These files used to sit in `public/` and be handed out by whatever web server happened to be in
 * front of the app. In every environment this project actually runs, that server is PHP's built-in
 * one — `php artisan serve` is the CMD of `deploy/backend.production.Dockerfile` and of the E2E
 * gate's backend alike — and it does not implement HTTP Range:
 *
 *   curl -H 'Range: bytes=0-1023' …/demo/creative-sample.mp4 → 200, Content-Length: 27649
 *
 * A still image survives that. A film does not: WebKit will not start a video it cannot seek, so it
 * reports `MediaError 2` (NETWORK) and the card sits blank — the owner's «no real preview», and the
 * failure CI's webkit leg reported on #494 as «the browser could not decode the film».
 *
 * Symfony's `BinaryFileResponse` answers a Range with a 206 and the right `Content-Range`, so
 * serving the file through Laravel makes the seek work wherever the app runs. The URL is unchanged
 * («/demo/…»), because `CreativePresenter::safe()` stores a root-relative path deliberately and a
 * stored path must not be rewritten by a change to how it is served.
 */
final class AppMediaController
{
    /**
     * The only directory this route will read, resolved once so no request can escape it.
     *
     * It mirrors the URL prefix: «/demo/x» is `storage/app/media/demo/x`, so the stored root-relative
     * path and the file on disk keep the same shape and neither has to be rewritten to find the other.
     */
    private const ROOT = 'media/demo';

    /** COVER-THUMB-001 — the widths a card may ask a cover for, and where their copies live. */
    private const COVER_WIDTHS = [320, 640, 960];

    private const SIZED_ROOT = 'media/covers-sized';

    /** Extensions this product hosts. An unknown one is not served rather than guessed at. */
    private const TYPES = [
        'mp4' => 'video/mp4',
        'webm' => 'video/webm',
        'jpg' => 'image/jpeg',
        'jpeg' => 'image/jpeg',
        'png' => 'image/png',
        'gif' => 'image/gif',
        'webp' => 'image/webp',
        'avif' => 'image/avif',
    ];

    /**
     * TIKTOK-MEDIA-002 — a creative's cached cover; the name is a keyed hash, so a path is not guessable.
     *
     * CREATIVE-PREVIEWS-001 — cached for a week, revalidated by `Last-Modified`: a re-capture rewrites the same
     * name (the hash is of the creative, not of the bytes), so `immutable` would pin a superseded picture.
     * A missing file is a 404, which every card turns into its own stated absence rather than a broken frame.
     */
    public function cover(Request $request, string $path): BinaryFileResponse
    {
        $root = Storage::disk(CoverCache::DISK)->path(CoverCache::ROOT);
        $cache = 'public, max-age=604800, stale-while-revalidate=86400';
        $width = $request->integer('w');

        if (in_array($width, self::COVER_WIDTHS, true)) {
            $sized = $this->sizedCover($root, $path, $width);

            if ($sized !== null) {
                return $this->serve($request, Storage::disk(CoverCache::DISK)->path(self::SIZED_ROOT), $sized, $cache);
            }
        }

        return $this->serve($request, $root, $path, $cache);
    }

    /**
     * COVER-THUMB-001 — Owner 2026-12-01, NASEL Riwaq link «التقرير ثقيل جدًا في التحميل»: every content card drew the
     * cached cover at its full size — PNGs of 0.6 to 1.5 MB for a tile about 350 px wide, 29 of them on the page.
     *
     * A card asks for `?w=640`; the viewer asks for the cover itself. The resized copy is a JPEG (the production image's GD
     * is built with JPEG and FreeType, not WebP), drawn on white so a transparent PNG does not turn black, kept beside the
     * originals under its own root and rebuilt when the original is newer (a re-capture rewrites the same name). Any step
     * that cannot be done — no GD, a file GD cannot read, a write refused — returns null and the original is served: a
     * smaller picture is an optimisation, never a reason for a card to lose its cover.
     */
    private function sizedCover(string $rootDir, string $path, int $width): ?string
    {
        $root = realpath($rootDir);
        $file = $root === false ? false : realpath($root.'/'.$path);

        if ($root === false || $file === false || ! str_starts_with($file, $root.DIRECTORY_SEPARATOR) || ! is_file($file)) {
            return null;
        }

        $extension = strtolower(pathinfo($file, PATHINFO_EXTENSION));
        if (! in_array($extension, ['jpg', 'jpeg', 'png', 'gif', 'webp'], true) || ! function_exists('imagecreatefromstring')) {
            return null;
        }

        $relative = 'w'.$width.'/'.substr($file, strlen($root) + 1).'.jpg';
        $disk = Storage::disk(CoverCache::DISK);
        $target = $disk->path(self::SIZED_ROOT.'/'.$relative);

        if (is_file($target) && filemtime($target) >= filemtime($file)) {
            return $relative;
        }

        $bytes = @file_get_contents($file);
        // `imagecreatefromstring('')` throws rather than warns, so an empty file never reaches it.
        $source = $bytes === false || $bytes === '' ? false : @imagecreatefromstring($bytes);
        if ($source === false) {
            return null;
        }

        $w = imagesx($source);
        $h = imagesy($source);
        if ($w <= 0 || $h <= 0) {
            imagedestroy($source);

            return null;
        }

        // Never enlarged: a cover narrower than the asked width is re-encoded at its own size.
        $targetW = min($width, $w);
        $targetH = max(1, (int) round($h * $targetW / $w));
        $canvas = imagecreatetruecolor($targetW, $targetH);
        if ($canvas === false) {
            imagedestroy($source);

            return null;
        }

        imagefill($canvas, 0, 0, (int) imagecolorallocate($canvas, 255, 255, 255));
        imagecopyresampled($canvas, $source, 0, 0, 0, 0, $targetW, $targetH, $w, $h);
        imagedestroy($source);

        $dir = dirname($target);
        if (! is_dir($dir) && ! @mkdir($dir, 0775, true) && ! is_dir($dir)) {
            imagedestroy($canvas);

            return null;
        }

        $temporary = $target.'.'.bin2hex(random_bytes(4)).'.tmp';
        $written = @imagejpeg($canvas, $temporary, 80);
        imagedestroy($canvas);

        if (! $written || ! @rename($temporary, $target)) {
            @unlink($temporary);

            return null;
        }

        return $relative;
    }

    public function show(Request $request, string $path): BinaryFileResponse
    {
        return $this->serve($request, storage_path('app/'.self::ROOT), $path, null);
    }

    private function serve(Request $request, string $rootDir, string $path, ?string $cacheControl): BinaryFileResponse
    {
        $root = realpath($rootDir);
        $file = $root === false ? false : realpath($root.'/'.$path);

        /*
         * Resolved with `realpath` and compared as a PREFIX — a name is not a permission.
         *
         * `..` in a path, a symlink pointing out of the directory, and a URL-encoded separator all
         * end in the same place: a request naming a file the product never meant to publish. The
         * comparison is on the resolved path, so every one of them fails the same way.
         */
        if ($root === false || $file === false || ! str_starts_with($file, $root.DIRECTORY_SEPARATOR) || ! is_file($file)) {
            abort(404);
        }

        $type = self::TYPES[strtolower(pathinfo($file, PATHINFO_EXTENSION))] ?? null;
        if ($type === null) {
            abort(404);
        }

        $response = response()->file($file, ['Content-Type' => $type, 'Accept-Ranges' => 'bytes']);
        $response->setAutoLastModified();

        // `prepare()` is what reads the Range header and turns the answer into a 206.
        if ($cacheControl !== null) {
            $response->headers->set('Cache-Control', $cacheControl);
        }
        $response->prepare($request);

        return $response;
    }
}
