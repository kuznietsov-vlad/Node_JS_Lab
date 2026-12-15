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
