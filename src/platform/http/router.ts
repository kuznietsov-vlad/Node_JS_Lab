import { randomUUID } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { runWithContext } from '../context.ts';
import { logger } from '../logger.ts';

export type HttpMethod = 'GET' | 'POST' | 'DELETE';

export interface HttpRequest {
  readonly method: HttpMethod;
  readonly path: string;
  readonly params: Readonly<Record<string, string>>;
  readonly headers: Readonly<Record<string, string | undefined>>;
  readonly body: unknown;
}

export interface HttpResponse {
  readonly status: number;
  readonly body?: unknown;
  readonly headers?: Readonly<Record<string, string>>;
}

export type Handler = (req: HttpRequest) => Promise<HttpResponse> | HttpResponse;

export interface Route {
  readonly method: HttpMethod;
  /** Шаблон шляху, напр. `/groups/:groupId/expenses`. */
  readonly path: string;
  readonly handler: Handler;
  /** За замовчуванням маршрут вимагає `X-User-Id` (інакше 401). */
  readonly public?: boolean;
}

/**
 * Перекладає помилку в HTTP-відповідь; `undefined` — помилка непередбачена (→ 500).
 * Реалізацію дає composition root: platform не знає про помилки домену.
 */
export type ErrorMapper = (error: unknown) => HttpResponse | undefined;

export interface RouterOptions {
  readonly mapError?: ErrorMapper;
}

interface CompiledRoute extends Route {
  readonly pattern: RegExp;
  readonly keys: readonly string[];
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_BODY_BYTES = 64 * 1024;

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

/** Некоректний HTTP-запит (не доменна помилка): глобальний обробник віддає 400 з цим кодом. */
export class BadRequest extends Error {
  readonly code: string;
  constructor(code: string) {
    super(code);
    this.code = code;
  }
}

const readBody = async (req: IncomingMessage): Promise<unknown> => {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > MAX_BODY_BYTES) throw new BadRequest('payload_too_large');
    chunks.push(chunk as Buffer);
  }
  if (chunks.length === 0) return undefined;
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    // Лише помилка розбору тіла → 400; SyntaxError з обробника лишається 500.
    throw new BadRequest('invalid_json');
  }
};

const send = (res: ServerResponse, response: HttpResponse, requestId: string): void => {
  res.writeHead(response.status, {
    'content-type': 'application/json; charset=utf-8',
    'x-request-id': requestId,
    ...response.headers,
  });
  res.end(response.body === undefined ? '' : JSON.stringify(response.body));
};

const headerValue = (value: string | string[] | undefined): string | undefined =>
  typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined;

/** Мінімальний роутер поверх node:http (adr/0002, рішення студента Q11). */
export const createRouter = (routes: readonly Route[], options: RouterOptions = {}) => {
  const compiled = routes.map(compile);

  const handle = async (req: IncomingMessage): Promise<HttpResponse> => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    const method = req.method;
    if (!isMethod(method)) return { status: 405, body: { error: 'method_not_allowed' } };

    for (const route of compiled) {
      if (route.method !== method) continue;
      const match = route.pattern.exec(url.pathname);
      if (!match) continue;

      const params: Record<string, string> = {};
      for (const [i, key] of route.keys.entries()) {
        let value: string;
        try {
          value = decodeURIComponent(match[i + 1] ?? '');
        } catch {
          return { status: 404, body: { error: 'not_found' } };
        }
        // Усі параметри шляху — UUID: некоректний → ресурсу не існує.
        if (!UUID_RE.test(value)) return { status: 404, body: { error: 'not_found' } };
        // UUID приймаються в будь-якому регістрі, але далі йдуть канонічними: інакше сховище в
        // пам'яті не знайшло б `ABC…`, а scope ідемпотентності розрізняв би той самий запит.
        params[key] = value.toLowerCase();
      }

      const userId = headerValue(req.headers['x-user-id']);
      if (!route.public && (!userId || !UUID_RE.test(userId))) {
        return { status: 401, body: { error: 'unauthenticated' } };
      }

      const body = method === 'POST' ? await readBody(req) : undefined;
      const headers: Record<string, string | undefined> = {};
      for (const [name, value] of Object.entries(req.headers)) headers[name] = headerValue(value);
      if (userId) headers['x-user-id'] = userId.toLowerCase();

      return route.handler({ method, path: url.pathname, params, headers, body });
    }
    return { status: 404, body: { error: 'not_found' } };
  };

  return (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const incomingId = headerValue(req.headers['x-request-id']);
    const businessProcessId = incomingId && incomingId.length <= 100 ? incomingId : randomUUID();
    const userId = headerValue(req.headers['x-user-id'])?.toLowerCase();

    // Корінь бізнес-процесу: усе нижче бачить ID через AsyncLocalStorage (рішення студента Q8).
    return runWithContext({ businessProcessId, userId }, async () => {
      const started = performance.now();
      logger.info('http.request', { method: req.method, path: req.url });
      let response: HttpResponse;
      try {
        response = await handle(req);
      } catch (error) {
        // Єдиний глобальний обробник помилок.
        if (error instanceof BadRequest) {
          response = {
            status: error.code === 'payload_too_large' ? 413 : 400,
            body: { error: error.code },
          };
        } else {
          const mapped = options.mapError?.(error);
          if (mapped) {
            response = mapped;
          } else {
            logger.error('http.unhandled_error', {
              error: error instanceof Error ? error.message : String(error),
              stack: error instanceof Error ? error.stack : undefined,
            });
            response = { status: 500, body: { error: 'internal_error' } };
          }
        }
      }
      logger.info('http.response', {
        status: response.status,
        durationMs: Math.round(performance.now() - started),
      });
      send(res, response, businessProcessId);
    });
  };
};
