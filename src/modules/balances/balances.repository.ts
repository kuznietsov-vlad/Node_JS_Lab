import type * as Lib from '@dilymo/balances';
import type { Db } from '../../platform/db/index.ts';
import type { GroupId, UserId } from '../shared/index.ts';

/** Контракт — у бібліотеці `@dilymo/balances`; тут лише конкретизація типами застосунку. */
export type MemberBalance = Lib.MemberBalance<UserId>;
export type BalancesRepository = Lib.BalancesRepository<GroupId, UserId>;

/**
 * Реалізація порту для PostgreSQL (рішення студента: реалізація лишається в застосунку).
 * Один запит до view `group_balances`.
 */
export const createPgBalancesRepository = (db: Db): BalancesRepository => ({
  netByGroup: (groupId) =>
    db.sql<MemberBalance>`
      SELECT user_id AS "userId", net FROM group_balances
      WHERE group_id = ${groupId} ORDER BY user_id`,
});
