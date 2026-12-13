import type { UserId } from '../shared/index.ts';

export interface User {
  readonly id: UserId;
  readonly name: string;
  readonly email: string;
}

export interface CreateUser {
  readonly name: string;
  readonly email: string;
}

export interface UsersService {
  create(input: CreateUser): Promise<User>;
  /** @throws DomainError('not_found') */
  get(id: UserId): Promise<User>;
}
