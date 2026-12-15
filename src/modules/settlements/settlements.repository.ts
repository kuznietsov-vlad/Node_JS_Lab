import type { GroupId, IdempotencyRequest } from '../shared/index.ts';
import type { NewSettlement, Settlement } from './settlements.types.ts';

/** Доступ до переказів. SQL і транзакції — лише в реалізаціях цього інтерфейсу. */
export interface SettlementsRepository {
  /** S6 під блокуванням групи (Q6), з ідемпотентністю (Q4). @throws DomainError('idempotency_conflict') */
  create(input: NewSettlement, idempotency?: IdempotencyRequest): Promise<Settlement>;
  /** Для балансів у пам'яті (етап 1). */
  listByGroup(groupId: GroupId): Promise<readonly Settlement[]>;
}
