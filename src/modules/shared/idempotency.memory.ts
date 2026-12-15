import { DomainError } from './errors.ts';
import type { IdempotencyRequest } from './index.ts';

/** Ідемпотентність для реалізацій у пам'яті (етап 1): та сама семантика, що й таблиця idempotency_keys. */
export const createMemoryIdempotency = () => {
  const stored = new Map<string, { requestHash: string; result: unknown }>();

  return async <T>(
    request: IdempotencyRequest | undefined,
    produce: () => Promise<T>,
  ): Promise<{ result: T; replayed: boolean }> => {
    if (!request) return { result: await produce(), replayed: false };
    const id = `${request.scope}\u0000${request.key}`;
    const previous = stored.get(id);
    if (previous) {
      if (previous.requestHash !== request.requestHash) {
        throw new DomainError('idempotency_conflict', 'Idempotency-Key reused with another body');
      }
      return { result: structuredClone(previous.result) as T, replayed: true };
    }
    const result = await produce();
    stored.set(id, { requestHash: request.requestHash, result: structuredClone(result) });
    return { result, replayed: false };
  };
};
