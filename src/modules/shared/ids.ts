import { randomUUID } from 'node:crypto';

export type Id<Tag extends string> = string & { readonly __id: Tag };

export type UserId = Id<'User'>;
export type GroupId = Id<'Group'>;
export type ExpenseId = Id<'Expense'>;
export type SettlementId = Id<'Settlement'>;

export const newId = <Tag extends string>(): Id<Tag> => randomUUID() as Id<Tag>;
