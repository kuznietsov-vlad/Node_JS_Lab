import type { GroupId, Money, SettlementId, UserId } from '../shared/index.ts';

export interface Settlement {
  readonly id: SettlementId;
  readonly groupId: GroupId;
  readonly fromUserId: UserId;
  readonly toUserId: UserId;
  readonly amount: Money;
  readonly createdAt: Date;
}

export interface NewSettlement {
  readonly groupId: GroupId;
  readonly fromUserId: UserId;
  readonly toUserId: UserId;
  readonly amount: Money;
}
