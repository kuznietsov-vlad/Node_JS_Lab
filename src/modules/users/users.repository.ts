import type { UserId } from '../shared/index.ts';
import type { CreateUser, User } from './users.types.ts';

/** Доступ до даних користувачів. SQL і транзакції — лише в реалізаціях цього інтерфейсу. */
export interface UsersRepository {
  /** @throws DomainError('email_taken') */
  create(input: CreateUser): Promise<User>;
  findById(id: UserId): Promise<User | undefined>;
}
