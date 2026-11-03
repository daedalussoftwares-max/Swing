/**
 * Failure diagnostics: every failure is logged through the central logger
 * (lib/logger) and kept in a small ring buffer for on-screen debug info.
 */
import { DEBUG_ERRORS_ENABLED } from '@/lib/env';
import { ApiError } from '@/lib/api/client';
import { getLogger } from '@/lib/logger';

export type FailureKind = 'api' | 'ws' | 'auth' | 'unknown';

export type FailureRecord = {
  at: string;
  kind: FailureKind;
  message: string;
  code?: string;
  requestId?: string;
  path?: string;
  status?: number;
};

const ring: FailureRecord[] = [];
const RING_MAX = 20;

function push(record: FailureRecord) {
  ring.unshift(record);
  if (ring.length > RING_MAX) ring.pop();
}

export function logFailure(record: Omit<FailureRecord, 'at'>) {
  const full: FailureRecord = { ...record, at: new Date().toISOString() };
  push(full);
  getLogger(full.kind)
    .child({ request_id: full.requestId })
    .warn(full.message, {
      ...(full.code ? { code: full.code } : {}),
      ...(full.path ? { path: full.path } : {}),
      ...(full.status != null ? { status: full.status } : {}),
    });
}

export function recentFailures(): FailureRecord[] {
  return [...ring];
}

export function errorDebugDetails(err: unknown): string | null {
  if (!DEBUG_ERRORS_ENABLED) return null;
  if (err instanceof ApiError) {
    const lines = [`Code: ${err.code}`];
    if (err.requestId) lines.push(`Request ID: ${err.requestId}`);
    if (err.httpStatus) lines.push(`HTTP: ${err.httpStatus}`);
    if (err.path) lines.push(`Path: ${err.path}`);
    lines.push('Search server logs with request_id.');
    return lines.join('\n');
  }
  if (err instanceof Error && err.message) {
    return err.message;
  }
  return null;
}
