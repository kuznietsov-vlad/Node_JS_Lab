import { type Db, pgConstraint, pgErrorCode } from '../../platform/db/index.ts';
import { DomainError, type GroupId, type UserId } from '../shared/index.ts';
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

interface GroupRow {
  id: GroupId;
  name: string;
  currency_code: string;
  created_by: UserId;
  created_at: Date;
}

const toGroup = (row: GroupRow): Group => ({
  id: row.id,
  name: row.name,
  currency: row.currency_code,
  createdBy: row.created_by,
  createdAt: row.created_at,
});

/** Етап 2: PostgreSQL. */
export const createPgGroupsRepository = (db: Db): GroupsRepository => ({
  create: (input) =>
    // S2: група й автор-учасник — одна транзакція (схема сама автора не додає).
    db.transaction(async () => {
      try {
        const [row] = await db.sql<GroupRow>`
          INSERT INTO groups (name, currency_code, created_by)
          VALUES (${input.name}, ${input.currency}, ${input.createdBy})
          RETURNING id, name, currency_code, created_by, created_at`;
        const group = toGroup(row as GroupRow);
        await db.sql`INSERT INTO group_members (group_id, user_id) VALUES (${group.id}, ${input.createdBy})`;
        return group;
      } catch (error) {
        if (pgErrorCode(error) === '23503' && pgConstraint(error) === 'groups_currency_code_fkey') {
          throw new DomainError('invalid_input', `unknown currency ${input.currency}`);
        }
        throw error;
      }
    }),

  async findById(id) {
    const [row] = await db.sql<GroupRow>`
      SELECT id, name, currency_code, created_by, created_at FROM groups WHERE id = ${id}`;
    return row && toGroup(row);
  },

  async isActiveMember(groupId, userId) {
    const rows = await db.sql`
      SELECT 1 FROM group_members
      WHERE group_id = ${groupId} AND user_id = ${userId} AND left_at IS NULL`;
    return rows.length > 0;
  },

  async listActiveMemberIds(groupId) {
    const rows = await db.sql<{ user_id: UserId }>`
      SELECT user_id FROM group_members WHERE group_id = ${groupId} AND left_at IS NULL`;
    return rows.map((r) => r.user_id);
  },

  async addMember(groupId, userId) {
    // Q1: новий учасник або повернення (left_at = NULL); активний → 0 рядків.
    const rows = await db.sql`
      INSERT INTO group_members (group_id, user_id) VALUES (${groupId}, ${userId})
      ON CONFLICT (group_id, user_id) DO UPDATE SET left_at = NULL, joined_at = now()
        WHERE group_members.left_at IS NOT NULL
      RETURNING user_id`;
    return rows.length > 0 ? 'added' : 'already_member';
  },

  leave: (groupId, userId, ensureCanLeave) =>
    db.transaction(async () => {
      // Q6: операції однієї групи — по черзі.
      await db.sql`SELECT id FROM groups WHERE id = ${groupId} FOR UPDATE`;
      const member = await db.sql`
        SELECT 1 FROM group_members
        WHERE group_id = ${groupId} AND user_id = ${userId} AND left_at IS NULL FOR UPDATE`;
      if (member.length === 0) return 'not_member';
      await ensureCanLeave(); // читає баланс у цій самій транзакції
      await db.sql`
        UPDATE group_members SET left_at = now()
        WHERE group_id = ${groupId} AND user_id = ${userId}`;
      return 'left';
    }),
});

/**
 * Повторна перевірка членства під блокуванням групи, одним запитом. Сервіс перевіряє до
 * транзакції, але учасник міг вийти між перевіркою й записом — без цього клієнт отримав би
 * `409 conflict` від тригера замість `403 not_a_member` (аудит Завдання 3, гонка «вихід ↔ витрата»). Викликати всередині транзакції репозиторію.
 */
export const assertActiveMembers = async (db: Db, groupId: GroupId, userIds: readonly UserId[]) => {
  const unique = [...new Set(userIds)];
  const rows = await db.sql<{ user_id: UserId }>`
    SELECT user_id FROM group_members
    WHERE group_id = ${groupId} AND left_at IS NULL AND user_id = ANY(${unique}::uuid[])`;
  if (rows.length !== unique.length) {
    const active = new Set(rows.map((r) => r.user_id));
    const outsider = unique.find((id) => !active.has(id));
    throw new DomainError('not_a_member', `user ${outsider} is not an active member of the group`);
  }
};
