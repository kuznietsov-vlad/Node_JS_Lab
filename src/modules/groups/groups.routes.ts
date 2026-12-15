import type { Route } from '../../platform/http/router.ts';
import type { GroupId } from '../shared/index.ts';
import type { GroupsService } from './groups.service.ts';

export const groupsRoutes = (groups: GroupsService): Route[] => [
  {
    method: 'POST',
    path: '/groups',
    handler: async (req) => ({ status: 201, body: await groups.create(req.body) }),
  },
  {
    method: 'POST',
    path: '/groups/:groupId/members',
    handler: async (req) => {
      await groups.addMember(req.params.groupId as GroupId, req.body);
      return { status: 201 };
    },
  },
  {
    method: 'POST',
    path: '/groups/:groupId/leave',
    handler: async (req) => {
      await groups.leave(req.params.groupId as GroupId);
      return { status: 204 };
    },
  },
];
