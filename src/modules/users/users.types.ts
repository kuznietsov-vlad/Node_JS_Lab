import type { UserId } from '../shared/index.ts';

export interface User {
  readonly id: UserId;
  readonly email: string;
  readonly name: string;
  readonly createdAt: Date;
}

export interface CreateUser {
  /** вже нормалізований: trim + lower (рішення студента Q5) */
  readonly email: string;
  readonly name: string;
}
