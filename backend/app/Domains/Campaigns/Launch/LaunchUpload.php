<?php

declare(strict_types=1);

namespace App\Domains\Campaigns\Launch;

use App\Domains\Tenancy\Models\Concerns\BelongsToTenant;
use App\Domains\Tenancy\Models\Concerns\HasUuidKey;
use Illuminate\Database\Eloquent\Model;

/**
 * LAUNCH-UPLOAD-001 — one file dropped into the launcher: an image or a video, kept on the private disk for the publish.
 *
 * @property string $id
 * @property string $tenant_id
 * @property string $project_id
 * @property int|null $user_id
 * @property string $status
 * @property string|null $kind
 * @property string $name
 * @property string|null $mime
 * @property int $size
 * @property int $received
 * @property int $chunks
 * @property string|null $path
 * @property string|null $poster_path
 * @property string|null $md5
 */
final class LaunchUpload extends Model
{
    use BelongsToTenant;
    use HasUuidKey;

    public const UPLOADING = 'uploading';

    public const READY = 'ready';

    protected $fillable = ['tenant_id', 'project_id', 'user_id', 'status', 'kind', 'name', 'mime', 'size', 'received', 'chunks', 'path', 'poster_path', 'md5'];

    protected $casts = ['size' => 'integer', 'received' => 'integer', 'chunks' => 'integer'];

    /** What a publish hands an adapter: the file on the private disk, never a link anyone could open. @return array<string,mixed> */
    public function forAdapter(): array
    {
        return ['id' => (string) $this->id, 'kind' => (string) $this->kind, 'name' => $this->name, 'mime' => (string) $this->mime, 'path' => (string) $this->path, 'poster_path' => $this->poster_path, 'md5' => (string) $this->md5, 'size' => $this->size];
    }
}
