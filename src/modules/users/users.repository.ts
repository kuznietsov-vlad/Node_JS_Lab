import { type Db, pgConstraint, pgErrorCode } from '../../platform/db/index.ts';
import { DomainError, type UserId } from '../shared/index.ts';
import type { CreateUser, User } from './users.types.ts';

/** Доступ до даних користувачів. SQL і транзакції — лише в реалізаціях цього інтерфейсу. */
export interface UsersRepository {
  /** @throws DomainError('email_taken') */
  create(input: CreateUser): Promise<User>;
  findById(id: UserId): Promise<User | undefined>;
}

interface UserRow {
  id: UserId;
  email: string;
  name: string;
  created_at: Date;
}

const toUser = (row: UserRow): User => ({
  id: row.id,
  email: row.email,
  name: row.name,
  createdAt: row.created_at,
});

/** Етап 2: PostgreSQL. */
export const createPgUsersRepository = (db: Db): UsersRepository => ({
  async create(input) {
    try {
      const [row] = await db.sql<UserRow>`
        INSERT INTO users (email, name) VALUES (${input.email}, ${input.name})
        RETURNING id, email, name, created_at`;
      return toUser(row as UserRow);
    } catch (error) {
      if (pgErrorCode(error) === '23505' && pgConstraint(error) === 'users_email_key') {
        throw new DomainError('email_taken', 'email is already taken');
      }
      throw error;
    }
  },
  async findById(id) {
    const [row] = await db.sql<UserRow>`
      SELECT id, email, name, created_at FROM users WHERE id = ${id}`;
    return row && toUser(row);
  },
});
