import { DomainError } from './errors.ts';
import { type Money, money } from './money.ts';

/** Ручна валідація тіл запитів (рішення студента Q11). Помилка → 400 через глобальний обробник. */

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const fail = (message: string): never => {
  throw new DomainError('invalid_input', message);
};

export const asObject = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : fail('body must be a JSON object');

export const requireString = (
  obj: Record<string, unknown>,
  key: string,
  maxLength = 255,
): string => {
  const value = obj[key];
  if (typeof value !== 'string' || value.trim() === '')
    return fail(`"${key}" must be a non-empty string`);
  if (value.length > maxLength) return fail(`"${key}" must be at most ${maxLength} characters`);
  return value.trim();
};

export const optionalString = (
  obj: Record<string, unknown>,
  key: string,
  maxLength = 255,
): string | undefined => (obj[key] === undefined ? undefined : requireString(obj, key, maxLength));

export const requireUuid = <T extends string>(obj: Record<string, unknown>, key: string): T => {
  const value = obj[key];
  if (typeof value !== 'string' || !UUID_RE.test(value)) return fail(`"${key}" must be a UUID`);
  return value.toLowerCase() as T;
};

/** Сума в копійках: ціле > 0 (рішення студента, Завдання 1). */
export const requireAmount = (obj: Record<string, unknown>, key: string): Money => {
  const value = obj[key];
  if (typeof value !== 'number' || !Number.isSafeInteger(value)) {
    return fail(`"${key}" must be an integer amount in minor units`);
  }
  if (value <= 0) throw new DomainError('invalid_amount', `"${key}" must be greater than zero`);
  return money(value);
};

export const requireArray = (obj: Record<string, unknown>, key: string): unknown[] => {
  const value = obj[key];
  if (!Array.isArray(value) || value.length === 0)
    return fail(`"${key}" must be a non-empty array`);
  if (value.length > 100) return fail(`"${key}" must have at most 100 items`);
  return value;
};

export const isUuid = (value: string): boolean => UUID_RE.test(value);
