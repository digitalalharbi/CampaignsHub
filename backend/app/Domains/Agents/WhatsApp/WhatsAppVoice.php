<?php

declare(strict_types=1);

namespace App\Domains\Agents\WhatsApp;

use App\Domains\AI\Models\AIProviderCredential;
use App\Domains\Projects\Models\Project;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;

/**
 * WHATSAPP-AGENT-001 — a voice note, read as text with the workspace's OWN AI provider.
 *
 * Of the providers a workspace can connect, OpenAI is the one with a speech-to-text endpoint, so a voice note is transcribed
 * only when the project's workspace holds an active OpenAI key that allows the agents (the same choice of key the agents
 * make: project, then client, then workspace). With no such key the answer is null and the person is asked to write
 * instead; the platform's own key is never used for this. The audio is sent to that provider and kept nowhere else.
 */
final class WhatsAppVoice
{
    public function available(Project $project): bool
    {
        return $this->credential($project) !== null;
    }

    public function transcribe(Project $project, string $bytes, string $mime): ?string
    {
        $credential = $this->credential($project);
        if ($credential === null) {
            return null;
        }

        try {
            $response = Http::withToken($credential->revealSecret())
                ->connectTimeout(5)->timeout(60)
                ->attach('file', $bytes, 'voice.'.(str_contains($mime, 'mpeg') ? 'mp3' : 'ogg'), ['Content-Type' => $mime])
                ->post('https://api.openai.com/v1/audio/transcriptions', ['model' => (string) config('agents.whatsapp.transcribe_model', 'whisper-1')]);
        } catch (ConnectionException) {
            return null;
        }

        if (! $response->successful()) {
            Log::warning('Voice note transcription failed.', ['http_status' => $response->status()]);

            return null;
        }

        $text = trim((string) $response->json('text'));

        return $text === '' ? null : mb_substr($text, 0, (int) config('agents.assistant.max_message_chars', 4000));
    }

    private function credential(Project $project): ?AIProviderCredential
    {
        return AIProviderCredential::query()
            ->where('provider', 'openai')
            ->where('status', 'active')
            ->where(fn ($q) => $q->where('project_id', $project->getKey())
                ->orWhere(fn ($w) => $w->whereNull('project_id')->where('client_workspace_id', $project->client_workspace_id))
                ->orWhere(fn ($w) => $w->whereNull('project_id')->whereNull('client_workspace_id')))
            ->get()
            ->filter(fn (AIProviderCredential $c): bool => $c->allowed_features === null || $c->allowed_features === [] || in_array('agents', (array) $c->allowed_features, true))
            ->sortByDesc(fn (AIProviderCredential $c): int => $c->project_id !== null ? 2 : ($c->client_workspace_id !== null ? 1 : 0))
            ->first();
    }
}
