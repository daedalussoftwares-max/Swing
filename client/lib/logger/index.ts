/**
 * The one central client logger. Every module gets its logger here:
 *
 *   const log = getLogger('chats');
 *   log.info('message sent', { seq: 12 });
 *   log.error('send failed', err, { chatId });
 *   log.child({ request_id }).warn('slow request');
 *
 * Pipeline per event: mask the message → inject context → render as text
 * or flat JSON → console (Metro / logcat / Xcode console).
 *
 * Config (client/.env, inlined at build time):
 *   SWING_LOG_LEVEL        DEBUG (default) | INFO | WARNING | ERROR
 *   SWING_LOG_JSON_FORMAT  true → one flat JSON object per line
 *   SWING_LOG_MASK         false → disable PII masking (default on)
 */

import { LOG_JSON_FORMAT, LOG_LEVEL, LOG_MASK } from '@/lib/env';
import { getContext } from '@/lib/logger/context';
import { maskPII } from '@/lib/logger/mask';

export { clearContext, getContext, setContext } from '@/lib/logger/context';
export { maskPII } from '@/lib/logger/mask';

export type LogLevel = 'DEBUG' | 'INFO' | 'WARNING' | 'ERROR';
type Fields = Record<string, unknown>;

const RANK: Record<LogLevel, number> = { DEBUG: 10, INFO: 20, WARNING: 30, ERROR: 40 };

function envFlag(value: string | undefined, fallback: boolean): boolean {
  const v = value?.trim().toLowerCase();
  if (!v) return fallback;
  if (['1', 'true', 'yes', 'on'].includes(v)) return true;
  if (['0', 'false', 'no', 'off'].includes(v)) return false;
  return fallback;
}

function parseLevel(value: string | undefined): LogLevel {
  const v = value?.trim().toUpperCase();
  if (v === 'ERROR') return 'ERROR';
  if (v === 'WARN' || v === 'WARNING') return 'WARNING';
  if (v === 'INFO') return 'INFO';
  return 'DEBUG';
}

const config = {
  level: parseLevel(LOG_LEVEL),
  json: envFlag(LOG_JSON_FORMAT, false),
  mask: envFlag(LOG_MASK, true),
};

export type Logger = {
  readonly name: string;
  debug: (msg: string, fields?: Fields) => void;
  info: (msg: string, fields?: Fields) => void;
  warn: (msg: string, fields?: Fields) => void;
  error: (msg: string, err?: unknown, fields?: Fields) => void;
  /** Same logger with extra context (e.g. request_id) on every line. */
  child: (context: Record<string, string | undefined>) => Logger;
};

const cache = new Map<string, Logger>();

/** Returns the logger for `name`, created once and cached afterwards. */
export function getLogger(name: string): Logger {
  const existing = cache.get(name);
  if (existing) return existing;
  const logger = makeLogger(name, undefined);
  cache.set(name, logger);
  return logger;
}

function makeLogger(name: string, bound: Record<string, string> | undefined): Logger {
  const emit = (level: LogLevel, msg: string, err: unknown, fields?: Fields) => {
    if (RANK[level] < RANK[config.level]) return;
    try {
      write(level, render(name, level, msg, err, fields, bound));
    } catch {
      // Logging must never throw into app code.
    }
  };
  return {
    name,
    debug: (msg, fields) => emit('DEBUG', msg, undefined, fields),
    info: (msg, fields) => emit('INFO', msg, undefined, fields),
    warn: (msg, fields) => emit('WARNING', msg, undefined, fields),
    error: (msg, err, fields) => emit('ERROR', msg, err, fields),
    child: (context) => {
      const next: Record<string, string> = { ...(bound ?? {}) };
      for (const [k, v] of Object.entries(context)) {
        if (v) next[k] = v;
      }
      return makeLogger(name, next);
    },
  };
}

function pad(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

/** YYYY-MM-DD HH:MM:SS (local time). */
function timestamp(d: Date): string {
  return (
    `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ` +
    `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
  );
}

/**
 * Best-effort "file:line" of the caller from the JS stack. Dev bundles
 * name the source file; release (Hermes bytecode) usually only has bundle
 * offsets, in which case "?:0" is printed.
 */
function callSite(): string {
  const stack = new Error().stack ?? '';
  const lines = stack.split('\n');
  for (const line of lines) {
    if (line.includes('lib/logger') || line.includes('callSite') || line.includes('emit')) continue;
    const m = line.match(/([^/\\\s(]+\.(?:tsx?|jsx?)):(\d+)(?::\d+)?\)?\s*$/);
    if (m) return `${m[1]}:${m[2]}`;
  }
  return '?:0';
}

function excText(err: unknown): string | undefined {
  if (err == null) return undefined;
  if (err instanceof Error) {
    return err.stack ? `${err.name}: ${err.message}\n${err.stack}` : `${err.name}: ${err.message}`;
  }
  return String(err);
}

function stringify(value: unknown): string {
  if (typeof value === 'string') return value;
  if (value instanceof Error) return value.message;
  try {
    const json = JSON.stringify(value);
    return json === undefined ? String(value) : json;
  } catch {
    return String(value);
  }
}

function render(
  name: string,
  level: LogLevel,
  rawMsg: string,
  err: unknown,
  fields: Fields | undefined,
  bound: Record<string, string> | undefined,
): string {
  const msg = config.mask ? maskPII(rawMsg) : rawMsg;
  const context = getContext(bound);
  const exc = excText(err);
  const file = callSite();

  if (config.json) {
    // One flat object: ts, level, logger, file, context…, msg, extras…, exc.
    const out: Record<string, unknown> = {
      ts: new Date().toISOString(),
      level,
      logger: name,
      file,
    };
    for (const [k, v] of context) out[k] = v;
    out.msg = msg;
    for (const [k, v] of Object.entries(fields ?? {})) {
      const key = k in out ? `x_${k}` : k;
      out[key] = isJSONSafe(v) ? v : stringify(v);
    }
    if (exc) out.exc = exc;
    return JSON.stringify(out);
  }

  // [logger_name] timestamp : LEVEL : [file:line] : key1=value1 key2=value2 : message
  let line = `[${name}] ${timestamp(new Date())} : ${level} : [${file}] : `;
  if (context.length > 0) {
    line += `${context.map(([k, v]) => `${k}=${v}`).join(' ')} : `;
  }
  line += msg;
  const extras = Object.entries(fields ?? {});
  if (extras.length > 0) {
    line += ` | ${extras.map(([k, v]) => `${k}=${stringify(v)}`).join(' ')}`;
  }
  if (exc) line += `\n${exc}`;
  return line;
}

function isJSONSafe(v: unknown): boolean {
  if (v == null || ['string', 'number', 'boolean'].includes(typeof v)) return true;
  try {
    JSON.stringify(v);
    return true;
  } catch {
    return false;
  }
}

function write(level: LogLevel, line: string) {
  if (level === 'ERROR') console.error(line);
  else if (level === 'WARNING') console.warn(line);
  else console.log(line);
}
