<?php

declare(strict_types=1);

namespace App\Domains\Agents\Mcp;

use App\Domains\Projects\Context\ProjectContext;
use App\Models\User;
use Closure;
use Illuminate\Contracts\Debug\ExceptionHandler;
use Illuminate\Database\Eloquent\ModelNotFoundException;
use Illuminate\Http\Request;
use Illuminate\Routing\Route as RoutingRoute;
use Illuminate\Routing\Router;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\HttpKernel\Exception\HttpExceptionInterface;
use Throwable;

/**
 * MCP-WORKSPACE-001 — one of the product's own API routes, run in-process as the person, through its own middleware.
 *
 * The page's own door: the route's permission checks, plan limits, validation, audit and notices all run exactly as when the
 * person presses the button, because it IS that route. Only `WorkspaceMcpTools` calls it, and only for the routes it names in
 * its fixed list; nothing here chooses a route from the conversation. The request-scoped state (request, route, project) is put
 * back as it was; the tenant and membership the MCP call was pinned to are left in place, which is what keeps the call inside one
 * workspace (ResolveMembership re-reads a member token's own pin and leaves an owner connection's pin alone).
 */
final class InternalApi
{
    public function __construct(private readonly Router $router) {}

    /**
     * @param  array<string, mixed>  $body
     * @return array{status: int, body: mixed}
     */
    public function call(User $user, string $method, string $uri, array $body = []): array
    {
        return $this->dispatch($user, $method, $uri, $body, static fn (Response $response): array => ['status' => $response->getStatusCode(), 'body' => json_decode((string) $response->getContent(), true)]);
    }

    /**
     * MCP-EXPORT-001 — a GET that answers with a file: its bytes and the name it was given, or the page's own refusal.
     *
     * @param  array<string, mixed>  $query
     * @return array{status: int, body: mixed, bytes?: string, name?: ?string}
     */
    public function file(User $user, string $uri, array $query): array
    {
        return $this->dispatch($user, 'GET', $uri, $query, static function (Response $response): array {
            $status = $response->getStatusCode();
            if ($status !== 200 || str_contains((string) $response->headers->get('Content-Type'), 'json')) {
                return ['status' => $status === 200 ? 500 : $status, 'body' => json_decode((string) $response->getContent(), true)];
            }
            // A streamed export writes itself out: it is caught here, whichever kind of response the page uses.
            ob_start();
            try {
                $response->sendContent();
            } finally {
                $bytes = (string) ob_get_clean();
            }

            return ['status' => 200, 'body' => null, 'bytes' => $bytes, 'name' => self::fileName((string) $response->headers->get('Content-Disposition'))];
        });
    }

    private static function fileName(string $disposition): ?string
    {
        if (preg_match("/filename\\*=UTF-8''([^;]+)/i", $disposition, $m) === 1) {
            return rawurldecode($m[1]);
        }

        return preg_match('/filename="?([^";]+)"?/i', $disposition, $m) === 1 ? $m[1] : null;
    }

    /**
     * @template T of array{status: int, body: mixed}
     *
     * @param  array<string, mixed>  $body
     * @param  Closure(Response): T  $read
     * @return T|array{status: int, body: mixed}
     */
    private function dispatch(User $user, string $method, string $uri, array $body, Closure $read): array
    {
        $app = app();
        $outer = $app->bound('request') ? $app->make('request') : null;
        $outerRoute = $app->bound(RoutingRoute::class) ? $app->make(RoutingRoute::class) : null;
        $projects = $app->make(ProjectContext::class);
        $outerProject = $projects->projectId();

        $request = Request::create($uri, $method, $body);
        $request->headers->set('Accept', 'application/json');
        $request->setUserResolver(static fn () => $user);

        try {
            $app->instance('request', $request);
            $response = $this->router->dispatch($request);

            // Read while the page's own request is still in place: a streamed file runs its queries now.
            return $read($response);
        } catch (ValidationException $e) {
            return ['status' => 422, 'body' => ['message' => $e->getMessage(), 'errors' => $e->errors()]];
        } catch (HttpExceptionInterface $e) {
            return ['status' => $e->getStatusCode(), 'body' => ['message' => $e->getMessage()]];
        } catch (ModelNotFoundException) {
            return ['status' => 404, 'body' => ['message' => 'Not found.']];
        } catch (Throwable $e) {
            $app->make(ExceptionHandler::class)->report($e);

            return ['status' => 500, 'body' => ['message' => 'The product could not complete this.']];
        } finally {
            if ($outer !== null) {
                $app->instance('request', $outer);
            }
            if ($outerRoute !== null) {
                $app->instance(RoutingRoute::class, $outerRoute);
            }
            $projects->setProjectId($outerProject);
        }
    }
}
