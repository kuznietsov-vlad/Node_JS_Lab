import type { BalancesService } from '../modules/balances/index.ts';
import type { ExitPolicy } from '../modules/groups/index.ts';

/**
 * Адаптер порту groups.ExitPolicy поверх balances (сценарій 4, adr/0004).
 * Немає в балансах → не учасник → вийти не може (spec: спершу перевірка членства).
 */
export const balanceExitPolicy = (balances: Pick<BalancesService, 'getBalances'>): ExitPolicy => ({
  async canLeave(groupId, userId) {
    const balance = (await balances.getBalances(groupId)).find((b) => b.userId === userId);
    return balance !== undefined && balance.net === 0;
  },
});
