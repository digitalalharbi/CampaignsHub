<?php

declare(strict_types=1);

namespace App\Domains\Campaigns\Launch;

use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Illuminate\Validation\ValidationException;

/**
 * LAUNCH-UPLOAD-001 — a file dropped into the launcher, received in pieces and checked by its own bytes.
 *
 * A request carries at most one piece (the edge takes 16 MB), so a video of any size arrives piece by piece, in order, and the
 * file is accepted only when the bytes received equal the size declared and the content itself is an image or a video the
 * platforms take. Nothing is served back: the publish reads it from the private disk and sends it in the platform's own request.
 */
final class LaunchUploads
{
    public const CHUNK = 4 * 1024 * 1024;

    /** What the platforms take, by the content's own bytes (not the name the browser sent). */
    public const TYPES = ['image/jpeg' => 'image', 'image/png' => 'image', 'video/mp4' => 'video', 'video/quicktime' => 'video'];

    public const MAX = ['image' => 30 * 1024 * 1024, 'video' => 250 * 1024 * 1024];

    /** @param array<string,mixed> $data */
    public function start(string $projectId, ?int $userId, array $data): LaunchUpload
    {
        $kind = self::TYPES[(string) ($data['mime'] ?? '')] ?? null;
        if ($kind === null) {
            throw ValidationException::withMessages(['file' => ['Upload a JPG or PNG image, or an MP4 or MOV video.']]);
        }
        if ((int) $data['size'] > self::MAX[$kind]) {
            throw ValidationException::withMessages(['file' => [$kind === 'video' ? 'A video can be up to 250 MB.' : 'An image can be up to 30 MB.']]);
        }

        return LaunchUpload::query()->create([
            'project_id' => $projectId, 'user_id' => $userId, 'status' => LaunchUpload::UPLOADING,
            'name' => mb_substr((string) $data['name'], 0, 200), 'mime' => (string) $data['mime'], 'kind' => $kind, 'size' => (int) $data['size'],
        ]);
    }

    public function chunk(LaunchUpload $upload, int $index, UploadedFile $piece): LaunchUpload
    {
        if ($upload->status !== LaunchUpload::UPLOADING) {
            throw ValidationException::withMessages(['chunk' => ['This upload is already complete.']]);
        }
        if ($index !== $upload->chunks) {
            throw ValidationException::withMessages(['chunk' => ["Expected piece {$upload->chunks}, received {$index}."]]);
        }
        $bytes = (int) $piece->getSize();
        if ($bytes <= 0 || $bytes > self::CHUNK || $upload->received + $bytes > $upload->size) {
            throw ValidationException::withMessages(['chunk' => ['This piece does not fit the declared size.']]);
        }

        $disk = Storage::disk('local');
        $part = $this->partPath($upload);
        $stream = fopen((string) $piece->getRealPath(), 'rb');
        $target = fopen($disk->path($part), 'ab');
        if ($stream === false || $target === false) {
            throw ValidationException::withMessages(['chunk' => ['The piece could not be stored.']]);
        }
        stream_copy_to_stream($stream, $target);
        fclose($stream);
        fclose($target);

        $upload->forceFill(['received' => $upload->received + $bytes, 'chunks' => $upload->chunks + 1])->save();

        return $upload;
    }

    public function finish(LaunchUpload $upload, ?UploadedFile $poster): LaunchUpload
    {
        if ($upload->status === LaunchUpload::READY) {
            return $upload;
        }
        $disk = Storage::disk('local');
        $part = $this->partPath($upload);
        if ($upload->received !== $upload->size || ! is_file($disk->path($part))) {
            throw ValidationException::withMessages(['file' => ['The upload is not complete yet.']]);
        }
        // The browser's word for the type is not taken: the bytes say what the file is.
        $mime = (string) (new \finfo(FILEINFO_MIME_TYPE))->file($disk->path($part));
        $kind = self::TYPES[$mime] ?? null;
        if ($kind === null || $kind !== $upload->kind) {
            $disk->delete($part);
            $upload->delete();
            throw ValidationException::withMessages(['file' => ['The file is not a JPG, PNG, MP4 or MOV.']]);
        }

        $final = $this->dir($upload).'/'.$upload->id.'.'.($mime === 'image/png' ? 'png' : ($kind === 'image' ? 'jpg' : ($mime === 'video/quicktime' ? 'mov' : 'mp4')));
        $disk->move($part, $final);
        $posterPath = null;
        if ($kind === 'video' && $poster !== null) {
            $posterMime = (string) (new \finfo(FILEINFO_MIME_TYPE))->file((string) $poster->getRealPath());
            if (($posterMime === 'image/jpeg' || $posterMime === 'image/png') && $poster->getSize() <= 5 * 1024 * 1024) {
                $posterPath = $disk->putFileAs($this->dir($upload), $poster, $upload->id.'-poster.'.($posterMime === 'image/png' ? 'png' : 'jpg')) ?: null;
            }
        }

        $upload->forceFill([
            'status' => LaunchUpload::READY, 'mime' => $mime, 'path' => $final, 'poster_path' => $posterPath,
            'md5' => (string) md5_file($disk->path($final)),
        ])->save();

        return $upload;
    }

    private function dir(LaunchUpload $upload): string
    {
        $dir = 'launch-uploads/'.$upload->tenant_id;
        Storage::disk('local')->makeDirectory($dir);

        return $dir;
    }

    private function partPath(LaunchUpload $upload): string
    {
        return $this->dir($upload).'/'.$upload->id.'.part';
    }
}
