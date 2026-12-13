import type { ExpensesService } from '../expenses/index.ts';
import type { GroupsService } from '../groups/index.ts';
import type { SettlementsService } from '../settlements/index.ts';
import type { GroupId, Money, SignedMoney, UserId } from '../shared/index.ts';

export interface MemberBalance {
  readonly userId: UserId;
  /** net(u) = сплачено − частки + переказано − отримано; Σ net по групі = 0 */
  readonly net: SignedMoney;
}

export interface Transfer {
  readonly fromUserId: UserId;
  readonly toUserId: UserId;
  readonly amount: Money;
}

export interface BalancesService {
  /** Сценарій 2: баланс кожного активного учасника, включно з нульовими. */
  getBalances(groupId: GroupId): Promise<readonly MemberBalance[]>;
  /** Сценарій 2: жадібний план мінімальних переказів. */
  suggestTransfers(groupId: GroupId): Promise<readonly Transfer[]>;
}

export interface BalancesDeps {
  readonly expenses: Pick<ExpensesService, 'listByGroup'>;
  readonly settlements: Pick<SettlementsService, 'listByGroup'>;
  /** щоб показати й учасників без жодної витрати */
  readonly groups: Pick<GroupsService, 'listActiveMembers'>;
}
