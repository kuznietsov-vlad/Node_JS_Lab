import type { Db } from '../../platform/db/index.ts';
import type { GroupId, SignedMoney, UserId } from '../shared/index.ts';

export interface MemberBalance {
  readonly userId: UserId;
  /** net(u) = сплачено − частки + переказано − отримано; Σ net активних = 0 */
  readonly net: SignedMoney;
}

/** Читання балансів. У PostgreSQL — один запит до view `group_balances`. */
export interface BalancesRepository {
  netByGroup(groupId: GroupId): Promise<readonly MemberBalance[]>;
}

/** Етап 2: PostgreSQL — один запит до view (фільтр group_id доходить до індексів, перевірено EXPLAIN). */
export const createPgBalancesRepository = (db: Db): BalancesRepository => ({
  netByGroup: (groupId) =>
    db.sql<MemberBalance>`
      SELECT user_id AS "userId", net FROM group_balances
      WHERE group_id = ${groupId} ORDER BY user_id`,
});
