import type { IncomingMessage, ServerResponse } from 'node:http';

export type HttpMethod = 'GET' | 'POST' | 'DELETE';

export interface HttpRequest {
  readonly method: HttpMethod;
  readonly path: string;
  readonly params: Readonly<Record<string, string>>;
  readonly userId: string | undefined;
  readonly body: unknown;
}

export interface HttpResponse {
  readonly status: number;
  readonly body?: unknown;
}

export type Handler = (req: HttpRequest) => Promise<HttpResponse> | HttpResponse;

export interface Route {
  readonly method: HttpMethod;
  /** Шаблон шляху, напр. `/groups/:groupId/expenses`. */
  readonly path: string;
  readonly handler: Handler;
}

interface CompiledRoute extends Route {
  readonly pattern: RegExp;
  readonly keys: readonly string[];
}

const compile = (route: Route): CompiledRoute => {
  const keys: string[] = [];
  const source = route.path.replace(/:([a-zA-Z]+)/g, (_, key: string) => {
    keys.push(key);
    return '([^/]+)';
  });
  return { ...route, pattern: new RegExp(`^${source}$`), keys };
};

const isMethod = (value: string | undefined): value is HttpMethod =>
  value === 'GET' || value === 'POST' || value === 'DELETE';

const readJson = async (req: IncomingMessage): Promise<unknown> => {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  if (chunks.length === 0) return undefined;
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
};

const send = (res: ServerResponse, { status, body }: HttpResponse): void => {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
  res.end(body === undefined ? '' : JSON.stringify(body));
};

/**
 * Перекладає очікувану помилку в HTTP-відповідь; `undefined` — помилка непередбачена (→ 500).
 * Реалізацію дає composition root: platform не знає про помилки домену.
 */
export type ErrorMapper = (error: unknown) => HttpResponse | undefined;

export interface RouterOptions {
  readonly mapError?: ErrorMapper;
}

/** Мінімальний роутер поверх node:http; вибір проти фреймворку — adr/0002. */
export const createRouter = (routes: readonly Route[], options: RouterOptions = {}) => {
  const compiled = routes.map(compile);

  return async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    const method = req.method;
    if (!isMethod(method)) return send(res, { status: 405, body: { error: 'method_not_allowed' } });

    for (const route of compiled) {
      if (route.method !== method) continue;
      const match = route.pattern.exec(url.pathname);
      if (!match) continue;
      const params: Record<string, string> = {};
      route.keys.forEach((key, i) => {
        params[key] = decodeURIComponent(match[i + 1] ?? '');
      });
      try {
        const body = method === 'POST' ? await readJson(req) : undefined;
        const userHeader = req.headers['x-user-id'];
        const response = await route.handler({
          method,
          path: url.pathname,
          params,
          userId: typeof userHeader === 'string' ? userHeader : undefined,
          body,
        });
        return send(res, response);
      } catch (error) {
        if (error instanceof SyntaxError) {
          return send(res, { status: 400, body: { error: 'invalid_json' } });
        }
        const mapped = options.mapError?.(error);
        if (mapped) return send(res, mapped);
        return send(res, { status: 500, body: { error: 'internal_error' } });
      }
    }
    return send(res, { status: 404, body: { error: 'not_found' } });
  };
};
