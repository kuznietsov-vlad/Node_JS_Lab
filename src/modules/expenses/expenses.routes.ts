import { readIdempotency } from '../../platform/http/idempotency.ts';
import type { Route } from '../../platform/http/router.ts';
import type { ExpenseId, GroupId } from '../shared/index.ts';
import type { ExpensesService } from './expenses.service.ts';

export const expensesRoutes = (expenses: ExpensesService): Route[] => [
  {
    method: 'POST',
    path: '/groups/:groupId/expenses',
    handler: async (req) => ({
      status: 201,
      body: await expenses.create(req.params.groupId as GroupId, req.body, readIdempotency(req)),
    }),
  },
  {
    method: 'DELETE',
    path: '/groups/:groupId/expenses/:expenseId',
    handler: async (req) => {
      await expenses.delete(req.params.groupId as GroupId, req.params.expenseId as ExpenseId);
      return { status: 204 };
    },
  },
];
