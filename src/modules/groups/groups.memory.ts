import { DomainError, type GroupId, newId, type UserId } from '../shared/index.ts';
import type { GroupsRepository } from './groups.repository.ts';
import type { Group } from './groups.types.ts';

const CURRENCIES = new Set(['UAH', 'USD', 'EUR']);

interface Member {
  joinedAt: Date;
  leftAt: Date | null;
}

/** Етап 1: статичні дані в пам'яті. */
export const createMemoryGroupsRepository = (): GroupsRepository => {
  const groups = new Map<GroupId, Group>();
  const members = new Map<GroupId, Map<UserId, Member>>();

  const membership = (groupId: GroupId, userId: UserId) => members.get(groupId)?.get(userId);

  return {
    async create(input) {
      if (!CURRENCIES.has(input.currency)) {
        throw new DomainError('invalid_input', `unknown currency ${input.currency}`);
      }
      const group: Group = { id: newId<'Group'>(), ...input, createdAt: new Date() };
      groups.set(group.id, group);
      members.set(group.id, new Map([[input.createdBy, { joinedAt: new Date(), leftAt: null }]]));
      return group;
    },
    async findById(id) {
      return groups.get(id);
    },
    async isActiveMember(groupId, userId) {
      const member = membership(groupId, userId);
      return member !== undefined && member.leftAt === null;
    },
    async listActiveMemberIds(groupId) {
      return [...(members.get(groupId) ?? new Map<UserId, Member>())]
        .filter(([, m]) => m.leftAt === null)
        .map(([id]) => id);
    },
    async addMember(groupId, userId) {
      const current = membership(groupId, userId);
      if (current && current.leftAt === null) return 'already_member';
      members.get(groupId)?.set(userId, { joinedAt: new Date(), leftAt: null });
      return 'added';
    },
    async leave(groupId, userId, ensureCanLeave) {
      const member = membership(groupId, userId);
      if (!member || member.leftAt !== null) return 'not_member';
      await ensureCanLeave();
      member.leftAt = new Date();
      return 'left';
    },
  };
};
