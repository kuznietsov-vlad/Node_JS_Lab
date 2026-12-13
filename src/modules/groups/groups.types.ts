import type { GroupId, UserId } from '../shared/index.ts';

export interface Group {
  readonly id: GroupId;
  readonly name: string;
  /** ISO 4217, одна валюта на групу (кілька валют — поза обсягом) */
  readonly currency: string;
}

export interface Membership {
  readonly groupId: GroupId;
  readonly userId: UserId;
  readonly joinedAt: Date;
  readonly leftAt: Date | null;
}

export interface CreateGroup {
  readonly name: string;
  readonly currency: string;
  readonly ownerId: UserId;
}
