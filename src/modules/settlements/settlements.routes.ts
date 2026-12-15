import { readIdempotency } from '../../platform/http/idempotency.ts';
import type { Route } from '../../platform/http/router.ts';
import type { GroupId } from '../shared/index.ts';
import type { SettlementsService } from './settlements.service.ts';

export const settlementsRoutes = (settlements: SettlementsService): Route[] => [
  {
    method: 'POST',
    path: '/groups/:groupId/settlements',
    handler: async (req) => ({
      status: 201,
      body: await settlements.record(req.params.groupId as GroupId, req.body, readIdempotency(req)),
    }),
  },
];
