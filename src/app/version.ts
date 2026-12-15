import { execFileSync } from 'node:child_process';

/**
 * SHA коміту, з якого запущено застосунок. В образі він зашитий під час збірки (`GIT_SHA`,
 * Завдання 4); у production без нього процес не стартує — інакше `/version` мовчки віддав би
 * "unknown" і було б неможливо сказати, що саме працює на стейджі.
 * Локально — з git.
 */
export const resolveVersion = (env: NodeJS.ProcessEnv = process.env): string => {
  const fromEnv = env.GIT_SHA?.trim();
  if (fromEnv) return fromEnv;
  if (env.NODE_ENV === 'production') {
    throw new Error(
      'GIT_SHA is not set: the image must be built with --build-arg GIT_SHA=<commit>',
    );
  }
  try {
    return execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  } catch {
    return 'unknown';
  }
};
