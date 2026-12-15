import { type Db, idempotent } from '../../platform/db/index.ts';
import { assertActiveMembers } from '../groups/index.ts';
import {
  DomainError,
  type GroupId,
  type IdempotencyRequest,
  type Money,
  type SettlementId,
  type UserId,
} from '../shared/index.ts';
import type { NewSettlement, Settlement } from './settlements.types.ts';

/** Доступ до переказів. SQL і транзакції — лише в реалізаціях цього інтерфейсу. */
export interface SettlementsRepository {
  /** S6 під блокуванням групи (Q6), з ідемпотентністю (Q4). @throws DomainError('idempotency_conflict') */
  create(input: NewSettlement, idempotency?: IdempotencyRequest): Promise<Settlement>;
  /** Для балансів у пам'яті (етап 1). */
  listByGroup(groupId: GroupId): Promise<readonly Settlement[]>;
}

interface SettlementRow {
  id: SettlementId;
  group_id: GroupId;
  from_user_id: UserId;
  to_user_id: UserId;
  amount: Money;
  created_at: Date;
}

const toSettlement = (row: SettlementRow): Settlement => ({
  id: row.id,
  groupId: row.group_id,
  fromUserId: row.from_user_id,
  toUserId: row.to_user_id,
  amount: row.amount,
  createdAt: row.created_at,
});

/** Етап 2: PostgreSQL. */
export const createPgSettlementsRepository = (db: Db): SettlementsRepository => ({
  create: (input, idempotency) =>
    db.transaction(async () => {
      await db.sql`SELECT id FROM groups WHERE id = ${input.groupId} FOR UPDATE`; // Q6
      const outcome = await idempotent(db, idempotency, async () => {
        await assertActiveMembers(db, input.groupId, [input.fromUserId, input.toUserId]);
        const [row] = await db.sql<SettlementRow>`
          INSERT INTO settlements (group_id, from_user_id, to_user_id, amount)
          VALUES (${input.groupId}, ${input.fromUserId}, ${input.toUserId}, ${input.amount})
          RETURNING id, group_id, from_user_id, to_user_id, amount, created_at`;
        return toSettlement(row as SettlementRow);
      });
      if (outcome.kind === 'conflict') {
        throw new DomainError('idempotency_conflict', 'Idempotency-Key reused with another body');
      }
      return outcome.result;
    }),

  async listByGroup(groupId) {
    const rows = await db.sql<SettlementRow>`
      SELECT id, group_id, from_user_id, to_user_id, amount, created_at
      FROM settlements WHERE group_id = ${groupId} ORDER BY created_at, id`;
    return rows.map(toSettlement);
  },
});
