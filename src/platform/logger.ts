import { currentContext } from './context.ts';

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

const ORDER: Record<LogLevel | 'silent', number> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
  silent: 100,
};

export type LogSink = (line: string) => void;

let sink: LogSink = (line) => process.stdout.write(`${line}\n`);
let threshold: number =
  ORDER[(process.env.LOG_LEVEL as LogLevel | 'silent') ?? 'info'] ?? ORDER.info;

/** Для тестів: перехопити рядки логу й рівень. */
export const configureLogger = (options: { sink?: LogSink; level?: LogLevel | 'silent' }) => {
  if (options.sink) sink = options.sink;
  if (options.level) threshold = ORDER[options.level];
};

/**
 * Кожен рядок — JSON з `bp` (business-process ID) з AsyncLocalStorage. ID не передається
 * параметром: логер бере його з контексту сам (рішення студента Q8).
 */
const write = (level: LogLevel, msg: string, fields?: Record<string, unknown>): void => {
  if (ORDER[level] < threshold) return;
  const context = currentContext();
  sink(
    JSON.stringify({
      ts: new Date().toISOString(),
      level,
      bp: context?.businessProcessId ?? 'system',
      ...(context?.userId ? { user: context.userId } : {}),
      msg,
      ...fields,
    }),
  );
};

export const logger = {
  debug: (msg: string, fields?: Record<string, unknown>) => write('debug', msg, fields),
  info: (msg: string, fields?: Record<string, unknown>) => write('info', msg, fields),
  warn: (msg: string, fields?: Record<string, unknown>) => write('warn', msg, fields),
  error: (msg: string, fields?: Record<string, unknown>) => write('error', msg, fields),
};
