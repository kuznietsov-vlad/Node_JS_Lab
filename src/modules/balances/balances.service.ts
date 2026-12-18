import * as Lib from '@dilymo/balances';
import { currentUserId } from '../../platform/context.ts';
import type { GroupsService } from '../groups/index.ts';
import type { GroupId, UserId } from '../shared/index.ts';
import type { BalancesRepository, MemberBalance } from './balances.repository.ts';

export type BalancesService = Lib.BalancesService<GroupId, UserId>;
export type Transfer = Lib.Transfer<UserId>;

export interface BalancesDeps {
  readonly repository: BalancesRepository;
  readonly groups: Pick<GroupsService, 'requireActiveMember'>;
}

/**
 * Composition бібліотеки: застосунок передає сховище, перевірку членства (сервіс groups) і
 * поточного користувача з контексту запиту. Бібліотека нічого з цього не імпортує.
 */
export const createBalancesService = ({ repository, groups }: BalancesDeps): BalancesService =>
  Lib.createBalancesService<GroupId, UserId>({
    repository,
    membership: groups,
    currentUser: () => currentUserId() as UserId,
  });

export const suggestTransfers = (balances: readonly MemberBalance[]): Transfer[] =>
  Lib.suggestTransfers<UserId>(balances);
