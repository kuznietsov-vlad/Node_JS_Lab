import { postgresRepositories } from './app/postgres.ts';
import { createApp, memoryRepositories } from './app/server.ts';
import { connectDb } from './platform/db/index.ts';
import { logger } from './platform/logger.ts';

const port = Number(process.env.PORT ?? 3000);
const databaseUrl = process.env.DATABASE_URL;

const start = async () => {
  // Явна ініціалізація пулу на старті + SELECT now(): без БД процес падає одразу.
  const db = databaseUrl ? await connectDb({ url: databaseUrl }) : undefined;
  if (!db)
    logger.warn('storage.memory', { reason: 'DATABASE_URL is not set — static data in memory' });

  const server = createApp({
    repositories: db ? () => postgresRepositories(db) : memoryRepositories,
  });
  server.listen(port, () =>
    logger.info('server.listening', { port, storage: db ? 'postgres' : 'memory' }),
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

start().catch((error: unknown) => {
  logger.error('server.start_failed', {
    error: error instanceof Error ? error.message : String(error),
  });
  process.exit(1);
});
