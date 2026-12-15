import type { Route } from '../../platform/http/router.ts';
import type { UsersService } from './users.service.ts';

/** Роути знають лише HTTP: розбір запиту й статус відповіді. */
export const usersRoutes = (users: UsersService): Route[] => [
  {
    method: 'POST',
    path: '/users',
    public: true,
    handler: async (req) => ({ status: 201, body: await users.create(req.body) }),
  },
];
