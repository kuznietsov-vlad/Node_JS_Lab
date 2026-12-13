import { execFileSync } from 'node:child_process';

/**
 * SHA коміту, з якого запущено застосунок: спершу з GIT_SHA (CI/деплой),
 * інакше з локального git. `/version` → SHA — доказ, на якій версії зроблено прогін.
 */
export const resolveVersion = (): string => {
  const fromEnv = process.env.GIT_SHA;
  if (fromEnv) return fromEnv;
  try {
    return execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  } catch {
    return 'unknown';
  }
};
