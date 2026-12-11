/**
 * Product analytics (client side).
 *
 *   track('signup_started', { method: 'google' })
 *   screen('signup')
 *
 * Events are queued in memory and sent in batches to POST /v1/events every
 * FLUSH_MS, when the queue reaches FLUSH_AT, and when the app goes to the
 * background. Server-side events (account_created, login_succeeded …) are
 * recorded by the API itself; the app only reports what it alone sees —
 * screens, taps, app opens, and failures that never reached the server.
 *
 * Identity: a random `anonymous_id` per install (sent as X-Anonymous-Id on
 * every API call) lets events before signup be joined to the account
 * afterwards. user_id is attached by the server from the access token.
 *
 * Privacy: never pass message text, emails, names, tokens or coordinates.
 * Props must be flat strings / numbers / booleans (the server rejects the
 * rest) and event names must be on the server's allowlist.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import { AppState, Platform } from 'react-native';

import { API_URL } from '@/lib/env';
import { getLogger } from '@/lib/logger';
import { newRequestId } from '@/lib/request-id';
import { readTokens } from '@/lib/api/token-storage';

import appPackage from '../../package.json';

export type EventProps = Record<string, string | number | boolean | null | undefined>;

type QueuedEvent = {
  name: string;
  props: Record<string, string | number | boolean>;
  ts: string;
  sessionId: string;
};

const ANON_KEY = 'swing.analytics.anon.v1';
const FLUSH_MS = 20_000;
const FLUSH_AT = 20;
const MAX_QUEUE = 500;
const MAX_BATCH = 50;
/** A return after this long in the background starts a new session. */
const SESSION_GAP_MS = 30 * 60_000;

const log = getLogger('analytics');

let anonymousId: string = newRequestId();
let sessionId: string = newRequestId();
let queue: QueuedEvent[] = [];
let flushing = false;
let started = false;
let backgroundedAt: number | null = null;

const constants = Platform.constants as { Model?: string; Brand?: string } | undefined;
const deviceModel = [constants?.Brand, constants?.Model].filter(Boolean).join(' ');
const appVersion = String(appPackage.version ?? '');

function deviceContext(): Record<string, string> {
  const ctx: Record<string, string> = {
    os_version: String(Platform.Version),
  };
  if (deviceModel) ctx.device_model = deviceModel;
  try {
    const opts = Intl.DateTimeFormat().resolvedOptions();
    if (opts.locale) ctx.locale = opts.locale;
    if (opts.timeZone) ctx.timezone = opts.timeZone;
  } catch {
    /* Intl unavailable — skip */
  }
  return ctx;
}

/**
 * Headers sent on every API request so server-side events carry the same
 * install, session and device as the app's own events.
 */
export function analyticsHeaders(): Record<string, string> {
  const h: Record<string, string> = {
    'X-Anonymous-Id': anonymousId,
    'X-Session-Id': sessionId,
    'X-Platform': Platform.OS,
    'X-OS-Version': String(Platform.Version),
  };
  if (appVersion) h['X-App-Version'] = appVersion;
  if (deviceModel) h['X-Device-Model'] = deviceModel.slice(0, 64);
  return h;
}

/** Record an event. Safe to call before `startAnalytics()`. */
export function track(name: string, props: EventProps = {}): void {
  const clean: QueuedEvent['props'] = {};
  for (const [k, v] of Object.entries(props)) {
    if (v === null || v === undefined) continue;
    clean[k] = v;
  }
  queue.push({ name, props: clean, ts: new Date().toISOString(), sessionId });
  if (queue.length > MAX_QUEUE) queue = queue.slice(-MAX_QUEUE);
  if (queue.length >= FLUSH_AT) void flush();
}

/** Shorthand for `screen_viewed`. */
export function screen(name: string, props: EventProps = {}): void {
  track('screen_viewed', { screen: name, ...props });
}

/** Send queued events. Failed sends stay queued for the next try. */
export async function flush(): Promise<void> {
  if (flushing || queue.length === 0) return;
  flushing = true;
  const batch = queue.slice(0, MAX_BATCH);
  try {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      ...analyticsHeaders(),
    };
    const { accessToken } = await readTokens();
    if (accessToken) headers.Authorization = `Bearer ${accessToken}`;
    const res = await fetch(`${API_URL}/v1/events`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ events: batch, context: deviceContext() }),
    });
    // 4xx = the batch itself is bad; drop it rather than retry forever.
    if (res.ok || (res.status >= 400 && res.status < 500 && res.status !== 429)) {
      queue = queue.slice(batch.length);
    }
  } catch (e) {
    log.debug('analytics flush failed; will retry', { err: String(e) });
  } finally {
    flushing = false;
  }
}

/**
 * Call once at app start: loads (or creates) the install id, records
 * `app_installed` on first launch and `app_opened`, and starts the flush
 * timer and the session/background handling.
 */
export async function startAnalytics(): Promise<void> {
  if (started) return;
  started = true;
  let firstLaunch = false;
  try {
    const saved = await AsyncStorage.getItem(ANON_KEY);
    if (saved) {
      anonymousId = saved;
    } else {
      firstLaunch = true;
      await AsyncStorage.setItem(ANON_KEY, anonymousId);
    }
  } catch {
    /* storage unavailable — keep the in-memory id for this run */
  }
  if (firstLaunch) track('app_installed');
  track('app_opened', { cold_start: true });

  setInterval(() => void flush(), FLUSH_MS);
  AppState.addEventListener('change', (state) => {
    if (state === 'active') {
      if (backgroundedAt !== null && Date.now() - backgroundedAt > SESSION_GAP_MS) {
        sessionId = newRequestId();
      }
      if (backgroundedAt !== null) track('app_opened', { cold_start: false });
      backgroundedAt = null;
    } else if (state === 'background') {
      backgroundedAt = Date.now();
      void flush();
    }
  });
}

/**
 * Flat props describing why an auth call failed (code + HTTP status), for
 * signup_failed / login_failed. Never includes the message or user input.
 */
export function failureProps(e: unknown): { reason: string; http_status?: number } {
  const err = e as { code?: unknown; httpStatus?: unknown } | null;
  const reason = typeof err?.code === 'string' && err.code ? err.code : 'UNKNOWN';
  const status = typeof err?.httpStatus === 'number' ? err.httpStatus : undefined;
  return status ? { reason, http_status: status } : { reason };
}

const VALIDATION_FIELDS: Record<string, { field: string; rule: string }> = {
  INVALID_EMAIL: { field: 'email', rule: 'invalid_format' },
  INVALID_PASSWORD: { field: 'password', rule: 'invalid' },
};

/**
 * Records why a signup / login attempt failed: input problems caught before
 * the server as `signup_validation_failed`, everything else as
 * `<flow>_failed` with the error code and HTTP status. Never the input.
 */
export function trackAuthFailure(flow: 'signup' | 'login', method: 'email' | 'google', e: unknown): void {
  const props = failureProps(e);
  const validation = VALIDATION_FIELDS[props.reason];
  if (flow === 'signup' && validation && !props.http_status) {
    track('signup_validation_failed', validation);
    return;
  }
  track(`${flow}_failed`, { method, ...props });
}
