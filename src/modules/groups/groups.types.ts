import type { GroupId, UserId } from '../shared/index.ts';

export interface Group {
  readonly id: GroupId;
  readonly name: string;
  /** ISO 4217 з таблиці currencies */
  readonly currency: string;
  readonly createdBy: UserId;
  readonly createdAt: Date;
}

export interface CreateGroup {
  readonly name: string;
  readonly currency: string;
  readonly createdBy: UserId;
}

export type AddMemberResult = 'added' | 'already_member';
export type LeaveResult = 'left' | 'not_member';
