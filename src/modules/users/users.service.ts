import { logger } from '../../platform/logger.ts';
import { asObject, DomainError, requireString, type UserId } from '../shared/index.ts';
import type { UsersRepository } from './users.repository.ts';
import type { User } from './users.types.ts';

export interface UsersService {
  /** S1. @throws DomainError('invalid_input' | 'email_taken') */
  create(body: unknown): Promise<User>;
  /** @throws DomainError('not_found') */
  get(id: UserId): Promise<User>;
}

export interface UsersDeps {
  readonly repository: UsersRepository;
}

export const createUsersService = ({ repository }: UsersDeps): UsersService => ({
  async create(body) {
    const input = asObject(body);
    // Q5: нормалізуємо в коді; CHECK у БД — страховка.
    const email = requireString(input, 'email').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+$/.test(email)) {
      throw new DomainError('invalid_input', '"email" is not a valid address');
    }
    const user = await repository.create({ email, name: requireString(input, 'name', 120) });
    logger.info('users.created', { userId: user.id });
    return user;
  },

  async get(id) {
    const user = await repository.findById(id);
    if (!user) throw new DomainError('not_found', 'user not found');
    return user;
  },
});
