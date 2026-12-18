import { currentUserId } from '../../platform/context.ts';
import { logger } from '../../platform/logger.ts';
import type { Expense } from '../expenses/expenses.types.ts';
import type { GroupsService } from '../groups/index.ts';
import {
  asObject,
  DomainError,
  type GroupId,
  type IdempotencyRequest,
  requireAmount,
  requireUuid,
  type UserId,
} from '../shared/index.ts';
import type { SettlementsRepository } from './settlements.repository.ts';
import type { NewSettlement, Settlement } from './settlements.types.ts';

export interface SettlementsService {
  /** S6. @throws DomainError('invalid_input' | 'invalid_amount' | 'not_found' | 'not_a_member' | 'idempotency_conflict') */
  record(groupId: GroupId, body: unknown, idempotency?: IdempotencyRequest): Promise<Settlement>;
  listByGroup(groupId: GroupId): Promise<readonly Settlement[]>;
}

export interface SettlementsDeps {
  readonly repository: SettlementsRepository;
  readonly groups: Pick<GroupsService, 'requireActiveMember' | 'listActiveMemberIds'>;
}

/** Валідація до звернення до БД: переказ собі й нульова сума — рішення студента (Завдання 1). */
export const validateSettlement = (input: NewSettlement): void => {
  if (input.fromUserId === input.toUserId) {
    throw new DomainError('invalid_input', 'cannot settle with yourself');
  }
  if (input.amount <= 0)
    throw new DomainError('invalid_amount', 'amount must be greater than zero');
};

export const createSettlementsService = ({
  repository,
  groups,
}: SettlementsDeps): SettlementsService => ({
  async record(groupId, body, idempotency) {
    const input = asObject(body);
    const settlement: NewSettlement = {
      groupId,
      fromUserId: requireUuid<UserId>(input, 'fromUserId'),
      toUserId: requireUuid<UserId>(input, 'toUserId'),
      amount: requireAmount(input, 'amount'),
    };
    validateSettlement(settlement);

    await groups.requireActiveMember(groupId, currentUserId() as UserId);
    const active = new Set(await groups.listActiveMemberIds(groupId));
    for (const id of [settlement.fromUserId, settlement.toUserId]) {
      if (!active.has(id)) {
        throw new DomainError('not_a_member', `user ${id} is not an active member of the group`);
      }
    }

    const created = await repository.create(settlement, idempotency);
    logger.info('settlements.created', { settlementId: created.id, amount: created.amount });
    return created;
  },

  listByGroup: (groupId) => repository.listByGroup(groupId),
});

export type SettlementSource = Expense['id'];

// biome-check: тимчасово для налагодження
export const debugSettlement = (value: any) => value;
