import { createHash } from 'node:crypto';
import { BadRequest, type HttpRequest } from './router.ts';

export interface IdempotencyHeader {
  readonly scope: string;
  readonly key: string;
  readonly requestHash: string;
}

/** Довжина колонок `idempotency_keys.scope` / `idempotency_key` (міграція 002). */
const MAX_LENGTH = 200;

/**
 * Читає `Idempotency-Key` (рішення студента Q4). `scope` — користувач і фактичний шлях: тіло
 * витрати не містить groupId, тож той самий ключ у різних групах — різні операції. Ключ живе в
 * межах scope, тож однаковий ключ різних користувачів не конфліктує.
 *
 * Scope канонічний: UUID без урахування регістру (роутер їх так і приймає), інакше повтор того
 * самого запиту з `ABC…` замість `abc…` створив би дубль. Ключ не обрізається: два різні ключі
 * зі спільними першими 200 символами злиплися б в один — довший ключ відхиляється.
 */
export const readIdempotency = (req: HttpRequest): IdempotencyHeader | undefined => {
  const key = req.headers['idempotency-key'];
  if (key === undefined) return undefined;
  if (key.length > MAX_LENGTH) throw new BadRequest('invalid_idempotency_key');
  const scope = `${(req.headers['x-user-id'] ?? '').toLowerCase()}:${req.method} ${req.path.toLowerCase()}`;
  if (scope.length > MAX_LENGTH) throw new BadRequest('invalid_idempotency_key');
  return {
    scope,
    key,
    requestHash: createHash('sha256')
      .update(JSON.stringify(req.body ?? null))
      .digest('hex'),
  };
};
