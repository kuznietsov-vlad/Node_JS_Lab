import { buildIndexes, migrateData, migrateStructure, seed } from './platform/db/index.ts';
import { logger } from './platform/logger.ts';
import { serve } from './serve.ts';

/**
 * Єдина точка входу образу (той самий образ і механізм для стейджу й проду; adr/0011):
 *   start    — міграції структури, потім сервер (CMD за замовчуванням)
 *   migrate  — лише міграції структури
 *   indexes  — важкі індекси CONCURRENTLY (агент запускає після перемикання трафіку)
 *   data     — оновлення даних батчами (агент запускає після перемикання трафіку)
 *   seed     — тестові дані (вручну або при першому розгортанні)
 */
const commands = ['start', 'migrate', 'indexes', 'data', 'seed'] as const;
type Command = (typeof commands)[number];

const requireUrl = (): string => {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL is not set');
  return url;
};

const run = async (command: Command): Promise<void> => {
  switch (command) {
    case 'start':
      await migrateStructure(requireUrl());
      return serve();
    case 'migrate':
      await migrateStructure(requireUrl());
      return;
    case 'indexes':
      await buildIndexes(requireUrl());
      return;
    case 'data':
      await migrateData(requireUrl());
      return;
    case 'seed':
      return seed(requireUrl());
  }
};

const command = (process.argv[2] ?? 'start') as Command;
if (!commands.includes(command)) {
  logger.error('cli.unknown_command', { command, expected: commands });
  process.exit(2);
}

run(command)
  .then(() => {
    if (command !== 'start') process.exit(0);
  })
  .catch((error: unknown) => {
    // Код 1 і зрозумілий рядок замість зависання: оркестратор бачить невдачу одразу.
    logger.error(`cli.${command}_failed`, {
      error: error instanceof Error ? error.message : String(error),
      code: (error as { code?: string }).code,
    });
    process.exit(1);
  });
