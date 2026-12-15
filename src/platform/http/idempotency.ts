import { createHash } from 'node:crypto';
import type { HttpRequest } from './router.ts';

export interface IdempotencyHeader {
  readonly scope: string;
  readonly key: string;
  readonly requestHash: string;
}

/**
 * Читає `Idempotency-Key` (рішення студента Q4). `scope` — користувач і фактичний шлях: тіло
 * витрати не містить groupId, тож той самий ключ у різних групах — різні операції.
 */
export const readIdempotency = (req: HttpRequest): IdempotencyHeader | undefined => {
  const key = req.headers['idempotency-key'];
  if (!key) return undefined;
  return {
    scope: `${req.headers['x-user-id'] ?? ''}:${req.method} ${req.path}`.slice(0, 200),
    key: key.slice(0, 200),
    requestHash: createHash('sha256')
      .update(JSON.stringify(req.body ?? null))
      .digest('hex'),
  };
};
