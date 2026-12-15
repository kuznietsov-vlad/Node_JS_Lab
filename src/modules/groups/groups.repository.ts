import type { GroupId, UserId } from '../shared/index.ts';
import type { AddMemberResult, CreateGroup, Group, LeaveResult } from './groups.types.ts';

/** Доступ до груп і членства. SQL і транзакції — лише в реалізаціях цього інтерфейсу. */
export interface GroupsRepository {
  /** Група + автор як учасник — одна транзакція. @throws DomainError('invalid_input') невідома валюта */
  create(input: CreateGroup): Promise<Group>;
  findById(id: GroupId): Promise<Group | undefined>;
  isActiveMember(groupId: GroupId, userId: UserId): Promise<boolean>;
  /** Один запит на всю групу — без N+1 при перевірці учасників витрати. */
  listActiveMemberIds(groupId: GroupId): Promise<readonly UserId[]>;
  /** Новий учасник або повернення того, хто вийшов (left_at = NULL), — рішення студента Q1. */
  addMember(groupId: GroupId, userId: UserId): Promise<AddMemberResult>;
  /**
   * S7 під блокуванням групи (Q6): перевірка членства, `ensureCanLeave()` (баланс = 0) і
   * `left_at = now()` — в одній транзакції. `ensureCanLeave` кидає помилку, щоб скасувати вихід.
   */
  leave(
    groupId: GroupId,
    userId: UserId,
    ensureCanLeave: () => Promise<void>,
  ): Promise<LeaveResult>;
}
