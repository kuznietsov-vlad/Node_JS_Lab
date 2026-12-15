import { postgresRepositories } from './app/postgres.ts';
import { createApp, memoryRepositories } from './app/server.ts';
import { resolveVersion } from './app/version.ts';
import { connectDb, postgresReadiness } from './platform/db/index.ts';
import { logger } from './platform/logger.ts';

/** Запуск HTTP-сервера: пул БД (SELECT now() — падати одразу), застосунок, коректне завершення. */
export const serve = async (): Promise<void> => {
  const port = Number(process.env.PORT ?? 3000);
  const databaseUrl = process.env.DATABASE_URL;
  // У production відсутній GIT_SHA — помилка збірки образу: падаємо, а не віддаємо "unknown".
  const version = resolveVersion();

  const db = databaseUrl ? await connectDb({ url: databaseUrl }) : undefined;
  if (!db)
    logger.warn('storage.memory', { reason: 'DATABASE_URL is not set — static data in memory' });

  const server = createApp({
    version,
    repositories: db ? () => postgresRepositories(db) : memoryRepositories,
    ...(db ? { readiness: postgresReadiness(db) } : {}),
  });
  server.listen(port, () =>
    logger.info('server.listening', { port, version, storage: db ? 'postgres' : 'memory' }),
  );

  const shutdown = (signal: string) => {
    logger.info('server.shutdown', { signal });
    server.close(() => {
      void db?.close().finally(() => process.exit(0));
      if (!db) process.exit(0);
    });
  };
  process.once('SIGTERM', () => shutdown('SIGTERM'));
  process.once('SIGINT', () => shutdown('SIGINT'));
};
