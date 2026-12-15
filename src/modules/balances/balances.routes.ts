import type { Route } from '../../platform/http/router.ts';
import type { GroupId } from '../shared/index.ts';
import { type BalancesService, suggestTransfers } from './balances.service.ts';

export const balancesRoutes = (balances: BalancesService): Route[] => [
  {
    method: 'GET',
    path: '/groups/:groupId/balances',
    handler: async (req) => {
      const list = await balances.getBalances(req.params.groupId as GroupId);
      return { status: 200, body: { balances: list, transfers: suggestTransfers(list) } };
    },
  },
];
