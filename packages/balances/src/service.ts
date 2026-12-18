import type { BalancesDeps, BalancesService } from './contract.ts';

/** Сценарій S5: спершу перевірка членства, потім читання зі сховища, яке передав застосунок. */
export const createBalancesService = <GroupId extends string, UserId extends string>({
  repository,
  membership,
  currentUser,
}: BalancesDeps<GroupId, UserId>): BalancesService<GroupId, UserId> => ({
  async getBalances(groupId) {
    await membership.requireActiveMember(groupId, currentUser());
    return repository.netByGroup(groupId);
  },
});
