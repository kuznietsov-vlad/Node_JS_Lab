import { createPgBalancesRepository } from '../modules/balances/index.ts';
import { createPgExpensesRepository } from '../modules/expenses/index.ts';
import { createPgGroupsRepository } from '../modules/groups/index.ts';
import { createPgSettlementsRepository } from '../modules/settlements/index.ts';
import { createPgUsersRepository } from '../modules/users/index.ts';
import type { Db } from '../platform/db/index.ts';
import type { Repositories } from './server.ts';

/** Етап 2: ті самі інтерфейси репозиторіїв, реалізовані поверх PostgreSQL. */
export const postgresRepositories = (db: Db): Repositories => ({
  users: createPgUsersRepository(db),
  groups: createPgGroupsRepository(db),
  expenses: createPgExpensesRepository(db),
  settlements: createPgSettlementsRepository(db),
  balances: createPgBalancesRepository(db),
});
