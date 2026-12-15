import { AsyncLocalStorage } from 'node:async_hooks';

/** Контекст одного бізнес-процесу (HTTP-запиту). Рішення студента Q8, adr/0008. */
export interface RequestContext {
  readonly businessProcessId: string;
  readonly userId: string | undefined;
}

const storage = new AsyncLocalStorage<RequestContext>();

/** Запускає fn у контексті: усе, що викликається всередині (сервіси, репозиторії, логер), бачить його. */
export const runWithContext = <T>(context: RequestContext, fn: () => T): T =>
  storage.run(context, fn);

export const currentContext = (): RequestContext | undefined => storage.getStore();

/**
 * Користувач-ініціатор. Роутер гарантує його наявність для маршрутів з auth (інакше 401),
 * тож відсутність тут — помилка програміста, а не клієнта.
 */
export const currentUserId = (): string => {
  const userId = storage.getStore()?.userId;
  if (!userId) throw new Error('currentUserId() called outside an authenticated request');
  return userId;
};
