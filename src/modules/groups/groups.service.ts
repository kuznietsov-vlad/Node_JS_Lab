import type { GroupId, UserId } from '../shared/index.ts';
import type { UsersService } from '../users/index.ts';
import type { CreateGroup, Group, Membership } from './groups.types.ts';

export interface GroupsService {
  create(input: CreateGroup): Promise<Group>;
  /** @throws DomainError('not_found') якщо користувача немає */
  addMember(groupId: GroupId, userId: UserId): Promise<Membership>;
  isActiveMember(groupId: GroupId, userId: UserId): Promise<boolean>;
  listActiveMembers(groupId: GroupId): Promise<readonly Membership[]>;
  /**
   * Сценарій 4: спершу isActiveMember (інакше not_a_member), потім ExitPolicy.
   * @throws DomainError('not_a_member' | 'non_zero_balance')
   */
  leave(groupId: GroupId, userId: UserId): Promise<void>;
}

/**
 * Порт, який оголошує сам `groups`: «чи може учасник вийти?».
 * Реалізацію поверх balances збирає src/app — так groups не залежить від balances (adr/0004).
 */
export interface ExitPolicy {
  canLeave(groupId: GroupId, userId: UserId): Promise<boolean>;
}

export interface GroupsDeps {
  readonly users: Pick<UsersService, 'get'>;
  readonly exitPolicy: ExitPolicy;
}
