import crypto from 'node:crypto';
import type { ApplicationLogEntry } from '@wheel-platform/shared';
import { env } from '../config/env.js';
import { toIsoString, type DbClient } from '../db/dbClient.js';

const SENSITIVE_KEYS = /password|token|secret|authorization|cookie|jwt|service_role|refresh/i;

export function redactValue(input: unknown): unknown {
  if (input === null || input === undefined) return input;
  if (typeof input === 'string') {
    return input.replace(/Bearer\s+[A-Za-z0-9\-_.]+/gi, 'Bearer [REDACTED]');
  }
  if (Array.isArray(input)) {
    return input.map(redactValue);
  }
  if (typeof input === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
      out[k] = SENSITIVE_KEYS.test(k) ? '[REDACTED]' : redactValue(v);
    }
    return out;
  }
  return input;
}

class HealthTracker {
  public readonly startedAt = Date.now();
  public failedApiRequests = 0;
  public failedDbOperations = 0;
  public authRefreshFailures = 0;
  public wsReconnects = 0;
  public roundTransitionFailures = 0;
}

export const healthTracker = new HealthTracker();

export async function recordApplicationLog(
  db: DbClient,
  input: {
    severity: ApplicationLogEntry['severity'];
    errorCode: string;
    message: string;
    requestId?: string | null;
    userId?: string | null;
    component: string;
    operation: string;
    recoveryStatus?: string;
    stackTrace?: string | null;
  }
): Promise<void> {
  try {
    const id = crypto.randomUUID();
    const ts = new Date().toISOString();
    const safeMsg = String(redactValue(input.message)).slice(0, 1000);
    const safeStack = input.stackTrace ? String(redactValue(input.stackTrace)).slice(0, 3000) : null;

    await db.run(
      `
      INSERT INTO application_logs (
        id, timestamp, severity, environment, error_code, message,
        request_id, user_id, component, operation, recovery_status, stack_trace
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `,
      [
        id,
        ts,
        input.severity,
        env.nodeEnv,
        input.errorCode,
        safeMsg,
        input.requestId ?? null,
        input.userId ?? null,
        input.component,
        input.operation,
        input.recoveryStatus ?? 'logged',
        safeStack,
      ]
    );
  } catch {
    // Avoid cascading failure if DB logging fails
  }
}

export async function listApplicationLogs(db: DbClient, limit = 100): Promise<ApplicationLogEntry[]> {
  const rows = await db.query<Record<string, unknown>>(
    'SELECT * FROM application_logs ORDER BY timestamp DESC LIMIT ?',
    [limit]
  );

  return rows.map((r) => ({
    id: String(r.id),
    timestamp: toIsoString(r.timestamp),
    severity: r.severity as ApplicationLogEntry['severity'],
    environment: String(r.environment),
    errorCode: String(r.error_code),
    message: String(r.message),
    requestId: r.request_id ? String(r.request_id) : null,
    userId: r.user_id ? String(r.user_id) : null,
    component: String(r.component),
    operation: String(r.operation),
    recoveryStatus: String(r.recovery_status),
    stackTrace: r.stack_trace ? String(r.stack_trace) : null,
  }));
}
