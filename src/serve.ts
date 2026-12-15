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

  // Після SIGTERM: /ready → 503, нові запити ще обслуговуються SHUTDOWN_DELAY_MS (балансувальник
  // встигає зняти контейнер), потім закриваємо сокети. Жорсткий ліміт — до SIGKILL від Docker
  // (stop_grace_period у deploy/compose.yml має бути більшим за delay + timeout).
  let draining = false;
  const shutdownDelayMs = Number(process.env.SHUTDOWN_DELAY_MS ?? 5000);
  const shutdownTimeoutMs = Number(process.env.SHUTDOWN_TIMEOUT_MS ?? 15000);

  const server = createApp({
    version,
    draining: () => draining,
    repositories: db ? () => postgresRepositories(db) : memoryRepositories,
    ...(db ? { readiness: postgresReadiness(db) } : {}),
  });
  server.listen(port, () =>
    logger.info('server.listening', { port, version, storage: db ? 'postgres' : 'memory' }),
  );

  const shutdown = (signal: string) => {
    draining = true;
    logger.info('server.shutdown', { signal, delayMs: shutdownDelayMs });
    setTimeout(() => {
      const force = setTimeout(() => {
        logger.warn('server.shutdown_forced', { timeoutMs: shutdownTimeoutMs });
        server.closeAllConnections();
        process.exit(1);
      }, shutdownTimeoutMs);
      force.unref();
      server.close(() => {
        void (db ? db.close() : Promise.resolve()).finally(() => process.exit(0));
      });
      // keep-alive з'єднання проксі без активного запиту інакше тримали б close() до таймауту
      server.closeIdleConnections();
    }, shutdownDelayMs);
  };
  process.once('SIGTERM', () => shutdown('SIGTERM'));
  process.once('SIGINT', () => shutdown('SIGINT'));
};
