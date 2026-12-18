/**
 * Публічний контракт бібліотеки балансів. Бібліотека не знає, де лежать дані (PostgreSQL, пам'ять,
 * HTTP) і як застосунок визначає поточного користувача: усе це приходить через DI (`BalancesDeps`).
 *
 * Ідентифікатори параметризовані: застосунок підставляє свої брендовані типи (`UserId`, `GroupId`),
 * бібліотека лише порівнює їх як рядки. Суми — цілі мінорні одиниці валюти групи (копійки).
 */

/** Баланс учасника: net = сплачено − його частки + переказано − отримано. Σ net активних = 0. */
export interface MemberBalance<UserId extends string> {
  readonly userId: UserId;
  /** знакова сума в мінорних одиницях: > 0 — учасникові винні, < 0 — винен він */
  readonly net: number;
}

/** Один крок плану розрахунку: хто, кому і скільки (мінорні одиниці, > 0). */
export interface Transfer<UserId extends string> {
  readonly fromUserId: UserId;
  readonly toUserId: UserId;
  readonly amount: number;
}

/** Порт сховища: реалізацію дає застосунок. */
export interface BalancesRepository<GroupId extends string, UserId extends string> {
  /** Баланси активних учасників групи, впорядковані за `userId`. */
  netByGroup(groupId: GroupId): Promise<readonly MemberBalance<UserId>[]>;
}

/** Порт перевірки членства: кидає помилку застосунку, якщо групи немає або користувач не учасник. */
export interface MembershipGuard<GroupId extends string, UserId extends string> {
  requireActiveMember(groupId: GroupId, userId: UserId): Promise<unknown>;
}

/** Залежності сервісу — усе ззовні, нічого не створюється всередині. */
export interface BalancesDeps<GroupId extends string, UserId extends string> {
  readonly repository: BalancesRepository<GroupId, UserId>;
  readonly membership: MembershipGuard<GroupId, UserId>;
  /** Хто виконує запит (у застосунку — з контексту запиту). */
  readonly currentUser: () => UserId;
}

export interface BalancesService<GroupId extends string, UserId extends string> {
  /** Баланси групи для її активного учасника; помилки — від `MembershipGuard`. */
  getBalances(groupId: GroupId): Promise<readonly MemberBalance<UserId>[]>;
}
