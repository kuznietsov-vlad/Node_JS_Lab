import { createMemoryIdempotency, type GroupId, newId } from '../shared/index.ts';
import type { SettlementsRepository } from './settlements.repository.ts';
import type { Settlement } from './settlements.types.ts';

/** Етап 1: статичні дані в пам'яті. */
export const createMemorySettlementsRepository = (): SettlementsRepository => {
  const settlements: Settlement[] = [];
  const idempotent = createMemoryIdempotency();

  return {
    async create(input, idempotency) {
      const { result } = await idempotent(idempotency, async () => {
        const settlement: Settlement = {
          id: newId<'Settlement'>(),
          ...input,
          createdAt: new Date(),
        };
        settlements.push(settlement);
        return settlement;
      });
      return result;
    },
    async listByGroup(groupId: GroupId) {
      return settlements.filter((s) => s.groupId === groupId);
    },
  };
};
