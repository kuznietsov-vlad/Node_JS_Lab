import { createApp } from '../../src/app/server.ts';
import { configureLogger } from '../../src/platform/logger.ts';
import { runApiScenarios } from './api/scenarios.ts';

configureLogger({ level: 'silent' });

// Етап 1: прототип на статичних даних у пам'яті.
runApiScenarios('статичні дані', () => createApp({ version: 'test' }));
