import { createServer, type Server } from 'node:http';
import {
  type BalancesRepository,
  type BalancesService,
  balancesRoutes,
  createBalancesService,
  createMemoryBalancesRepository,
} from '../modules/balances/index.ts';
import {
  createExpensesService,
  createMemoryExpensesRepository,
  type ExpensesRepository,
  expensesRoutes,
} from '../modules/expenses/index.ts';
import {
  createGroupsService,
  createMemoryGroupsRepository,
  type GroupsRepository,
  groupsRoutes,
} from '../modules/groups/index.ts';
import {
  createMemorySettlementsRepository,
  createSettlementsService,
  type SettlementsRepository,
  settlementsRoutes,
} from '../modules/settlements/index.ts';
import {
  createMemoryUsersRepository,
  createUsersService,
  type UsersRepository,
  usersRoutes,
} from '../modules/users/index.ts';
import { createRouter, type Route } from '../platform/http/router.ts';
import { balanceExitPolicy } from './exit-policy.ts';
import { mapDomainError } from './http-errors.ts';
import { resolveVersion } from './version.ts';

/** Реалізації репозиторіїв: у пам'яті (етап 1) або PostgreSQL (етап 2). */
export interface Repositories {
  readonly users: UsersRepository;
  readonly groups: GroupsRepository;
  readonly expenses: ExpensesRepository;
  readonly settlements: SettlementsRepository;
  readonly balances: BalancesRepository;
}

export interface AppOptions {
  readonly version?: string;
  /** Фабрика репозиторіїв; без неї — статичні дані в пам'яті. */
  readonly repositories?: () => Repositories;
  /** додаткові маршрути (тести) */
  readonly routes?: readonly Route[];
  /** перевірка готовності для `/ready`; без неї (статичні дані) застосунок завжди готовий */
  readonly readiness?: () => Promise<{ ready: boolean; checks: Readonly<Record<string, string>> }>;
  /** true після SIGTERM: `/ready` одразу 503, щоб балансувальник зняв трафік до закриття сокетів */
  readonly draining?: () => boolean;
}

/** Етап 1: статичні дані в пам'яті; читають один одного так само, як PostgreSQL — чужі таблиці. */
export const memoryRepositories = (): Repositories => {
  const groups = createMemoryGroupsRepository();
  const expenses = createMemoryExpensesRepository({ groups });
  const settlements = createMemorySettlementsRepository();
  return {
    users: createMemoryUsersRepository(),
    groups,
    expenses,
    settlements,
    balances: createMemoryBalancesRepository({ groups, expenses, settlements }),
  };
};

/**
 * Composition root (рішення студента Q8): ресурси й сервіси збираються один раз на старті й
 * передаються у фабрики. Більше ніде модулі не створюють залежностей самі.
 */
export const createApp = (options: AppOptions = {}): Server => {
  const version = options.version ?? resolveVersion();
  const buildRepositories = options.repositories ?? memoryRepositories;

  // groups ↔ balances розв'язано портом ExitPolicy (adr/0004): адаптер бачить balances пізніше.
  let balances: BalancesService | undefined;
  const exitPolicy = balanceExitPolicy({
    getBalances: (groupId) => {
      if (!balances) throw new Error('balances service is not initialised');
      return balances.getBalances(groupId);
    },
  });

  const repositories = buildRepositories();

  const users = createUsersService({ repository: repositories.users });
  const groups = createGroupsService({ repository: repositories.groups, users, exitPolicy });
  const expenses = createExpensesService({ repository: repositories.expenses, groups });
  const settlements = createSettlementsService({ repository: repositories.settlements, groups });
  balances = createBalancesService({ repository: repositories.balances, groups });

  const systemRoutes: Route[] = [
    {
      method: 'GET',
      path: '/health',
      public: true,
      handler: () => ({ status: 200, body: { status: 'ok' } }),
    },
    {
      // Рішення студента: /health — лише «процес живий», /ready — БД і міграції; проксі дивиться на /ready.
      method: 'GET',
      path: '/ready',
      public: true,
      handler: async () => {
        if (options.draining?.()) return { status: 503, body: { status: 'draining' } };
        const result = options.readiness
          ? await options.readiness()
          : { ready: true, checks: { storage: 'memory' } };
        return {
          status: result.ready ? 200 : 503,
          body: { status: result.ready ? 'ready' : 'not_ready', ...result.checks },
        };
      },
    },
    {
      method: 'GET',
      path: '/version',
      public: true,
      handler: () => ({ status: 200, body: { version } }),
    },
  ];

  return createServer(
    createRouter(
      [
        ...systemRoutes,
        ...usersRoutes(users),
        ...groupsRoutes(groups),
        ...expensesRoutes(expenses),
        ...settlementsRoutes(settlements),
        ...balancesRoutes(balances),
        ...(options.routes ?? []),
      ],
      { mapError: mapDomainError },
    ),
  );
};
