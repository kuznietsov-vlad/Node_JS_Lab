import { DomainError, newId, type UserId } from '../shared/index.ts';
import type { UsersRepository } from './users.repository.ts';
import type { User } from './users.types.ts';

/** Етап 1: статичні дані в пам'яті з тією самою поведінкою, що й PostgreSQL. */
export const createMemoryUsersRepository = (seed: readonly User[] = []): UsersRepository => {
  const users = new Map<UserId, User>(seed.map((u) => [u.id, u]));

  return {
    async create(input) {
      for (const user of users.values()) {
        if (user.email === input.email)
          throw new DomainError('email_taken', 'email is already taken');
      }
      const user: User = { id: newId<'User'>(), ...input, createdAt: new Date() };
      users.set(user.id, user);
      return user;
    },
    async findById(id) {
      return users.get(id);
    },
  };
};
