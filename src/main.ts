import { logger } from './platform/logger.ts';
import { serve } from './serve.ts';

/** Локальна розробка (`npm run dev`): лише сервер, без міграцій. В образі — `dist/cli.js start`. */
serve().catch((error: unknown) => {
  logger.error('server.start_failed', {
    error: error instanceof Error ? error.message : String(error),
  });
  process.exit(1);
});
