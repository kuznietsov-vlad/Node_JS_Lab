import { createServer, type Server } from 'node:http';
import { createRouter, type Route } from '../platform/http/router.ts';
import { mapDomainError } from './http-errors.ts';
import { resolveVersion } from './version.ts';

export interface AppOptions {
  readonly version?: string;
  /** додаткові маршрути (модулі — Завдання 2; тести) */
  readonly routes?: readonly Route[];
}

/** Composition root: єдине місце, де модулі збираються в застосунок. */
export const createApp = (options: AppOptions = {}): Server => {
  const version = options.version ?? resolveVersion();

  const systemRoutes: Route[] = [
    { method: 'GET', path: '/health', handler: () => ({ status: 200, body: { status: 'ok' } }) },
    { method: 'GET', path: '/version', handler: () => ({ status: 200, body: { version } }) },
  ];

  return createServer(
    createRouter([...systemRoutes, ...(options.routes ?? [])], { mapError: mapDomainError }),
  );
};
