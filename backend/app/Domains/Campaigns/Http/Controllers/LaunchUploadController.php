<?php

declare(strict_types=1);

namespace App\Domains\Campaigns\Http\Controllers;

use App\Domains\Campaigns\Launch\LaunchUpload;
use App\Domains\Campaigns\Launch\LaunchUploads;
use App\Domains\Projects\Context\ProjectContext;
use App\Http\Controllers\Controller;
use App\Support\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * LAUNCH-UPLOAD-001 — the launcher's drop zone: start an upload, send it piece by piece, finish it (with a video's cover).
 * Each step needs campaigns.create; an upload is found only inside the project and tenant that started it.
 */
final class LaunchUploadController extends Controller
{
    public function __construct(private readonly LaunchUploads $uploads, private readonly ProjectContext $context) {}

    public function start(Request $request, string $project): JsonResponse
    {
        abort_unless($request->user()?->hasPermission('campaigns.create'), 403);
        $data = $request->validate(['name' => ['required', 'string', 'max:200'], 'mime' => ['required', 'string', 'max:64'], 'size' => ['required', 'integer', 'min:1']]);
        $key = $request->user()?->getKey();
        $upload = $this->uploads->start($this->projectId($project), is_numeric($key) ? (int) $key : null, $data);

        return ApiResponse::success($this->shape($upload) + ['chunk_size' => LaunchUploads::CHUNK], 'Upload started.', status: 201);
    }

    public function chunk(Request $request, string $project, string $upload): JsonResponse
    {
        abort_unless($request->user()?->hasPermission('campaigns.create'), 403);
        $data = $request->validate(['index' => ['required', 'integer', 'min:0'], 'chunk' => ['required', 'file']]);
        $model = $this->uploads->chunk($this->find($project, $upload), (int) $data['index'], $request->file('chunk'));

        return ApiResponse::success($this->shape($model), 'Piece received.');
    }

    public function finish(Request $request, string $project, string $upload): JsonResponse
    {
        abort_unless($request->user()?->hasPermission('campaigns.create'), 403);
        $request->validate(['poster' => ['nullable', 'file']]);
        $model = $this->uploads->finish($this->find($project, $upload), $request->file('poster'));

        return ApiResponse::success($this->shape($model), 'Upload ready.');
    }

    private function find(string $project, string $upload): LaunchUpload
    {
        $model = LaunchUpload::query()->where('project_id', $this->projectId($project))->find($upload);
        abort_if($model === null, 404, 'Upload not found.');

        return $model;
    }

    private function projectId(string $project): string
    {
        return $this->context->projectId() ?? $project;
    }

    /** @return array<string,mixed> */
    private function shape(LaunchUpload $u): array
    {
        return ['id' => (string) $u->id, 'status' => $u->status, 'kind' => $u->kind, 'name' => $u->name, 'size' => $u->size, 'received' => $u->received, 'has_poster' => $u->poster_path !== null];
    }
}
