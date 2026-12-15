import { currentUserId } from '../../platform/context.ts';
import { logger } from '../../platform/logger.ts';
import {
  asObject,
  DomainError,
  type GroupId,
  optionalString,
  requireString,
  requireUuid,
  type UserId,
} from '../shared/index.ts';
import type { UsersService } from '../users/index.ts';
import type { GroupsRepository } from './groups.repository.ts';
import type { Group } from './groups.types.ts';

export interface GroupsService {
  /** S2: автор стає учасником. */
  create(body: unknown): Promise<Group>;
  /** @throws DomainError('not_found') */
  get(groupId: GroupId): Promise<Group>;
  /** Група існує (404) і ініціатор — активний учасник (403). */
  requireActiveMember(groupId: GroupId, userId: UserId): Promise<Group>;
  isActiveMember(groupId: GroupId, userId: UserId): Promise<boolean>;
  listActiveMemberIds(groupId: GroupId): Promise<readonly UserId[]>;
  /** S3. @throws DomainError('not_found' | 'not_a_member' | 'already_member') */
  addMember(groupId: GroupId, body: unknown): Promise<void>;
  /** S7. @throws DomainError('not_found' | 'not_a_member' | 'non_zero_balance') */
  leave(groupId: GroupId): Promise<void>;
}

/**
 * Порт, який оголошує сам `groups`: «чи може учасник вийти?».
 * Реалізацію поверх balances збирає src/app — так groups не залежить від balances (adr/0004).
 */
export interface ExitPolicy {
  canLeave(groupId: GroupId, userId: UserId): Promise<boolean>;
}

export interface GroupsDeps {
  readonly repository: GroupsRepository;
  readonly users: Pick<UsersService, 'get'>;
  readonly exitPolicy: ExitPolicy;
}

export const createGroupsService = ({
  repository,
  users,
  exitPolicy,
}: GroupsDeps): GroupsService => {
  const get = async (groupId: GroupId) => {
    const group = await repository.findById(groupId);
    if (!group) throw new DomainError('not_found', 'group not found');
    return group;
  };

  const requireActiveMember = async (groupId: GroupId, userId: UserId) => {
    const group = await get(groupId);
    if (!(await repository.isActiveMember(groupId, userId))) {
      throw new DomainError('not_a_member', 'user is not an active member of the group');
    }
    return group;
  };

  return {
    get,
    requireActiveMember,
    isActiveMember: (groupId, userId) => repository.isActiveMember(groupId, userId),
    listActiveMemberIds: (groupId) => repository.listActiveMemberIds(groupId),

    async create(body) {
      const input = asObject(body);
      const createdBy = currentUserId() as UserId;
      await users.get(createdBy);
      const currency = (optionalString(input, 'currency', 3) ?? 'UAH').toUpperCase();
      if (!/^[A-Z]{3}$/.test(currency)) {
        throw new DomainError('invalid_input', '"currency" must be an ISO 4217 code');
      }
      const group = await repository.create({
        name: requireString(input, 'name', 120),
        currency,
        createdBy,
      });
      logger.info('groups.created', { groupId: group.id });
      return group;
    },

    async addMember(groupId, body) {
      await requireActiveMember(groupId, currentUserId() as UserId);
      const userId = requireUuid<UserId>(asObject(body), 'userId');
      await users.get(userId);
      if ((await repository.addMember(groupId, userId)) === 'already_member') {
        throw new DomainError('already_member', 'user is already an active member');
      }
      logger.info('groups.member_added', { groupId, memberId: userId });
    },

    async leave(groupId) {
      await get(groupId);
      const userId = currentUserId() as UserId;
      const result = await repository.leave(groupId, userId, async () => {
        if (!(await exitPolicy.canLeave(groupId, userId))) {
          throw new DomainError('non_zero_balance', 'balance must be zero to leave the group');
        }
      });
      if (result === 'not_member') {
        throw new DomainError('not_a_member', 'user is not an active member of the group');
      }
      logger.info('groups.member_left', { groupId });
    },
  };
};
