import type { GroupsService } from '../groups/index.ts';
import type { GroupId, Money, SettlementId, UserId } from '../shared/index.ts';

export interface Settlement {
  readonly id: SettlementId;
  readonly groupId: GroupId;
  readonly fromUserId: UserId;
  readonly toUserId: UserId;
  readonly amount: Money;
  readonly createdAt: Date;
}

export interface RecordSettlement {
  readonly groupId: GroupId;
  readonly fromUserId: UserId;
  readonly toUserId: UserId;
  readonly amount: Money;
}

export interface SettlementsService {
  /** Сценарій 3. @throws DomainError('not_a_member' | 'invalid_amount') */
  record(input: RecordSettlement): Promise<Settlement>;
  listByGroup(groupId: GroupId): Promise<readonly Settlement[]>;
}

export interface SettlementsDeps {
  readonly groups: Pick<GroupsService, 'isActiveMember'>;
}
