import fs from 'node:fs';
import path from 'node:path';
import { AsyncLocalStorage } from 'node:async_hooks';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { Pool, type PoolClient } from 'pg';
import { env } from '../config/env.js';
import { applySqliteColumnMigrations, SQLITE_SCHEMA_SQL } from './sqliteSchema.js';

export type SqlParam = string | number | boolean | null | undefined;

export interface RunResult {
  changes: number;
}

export interface DbClient {
  readonly driver: 'sqlite' | 'postgres';
  query<T = Record<string, unknown>>(sql: string, params?: SqlParam[]): Promise<T[]>;
  get<T = Record<string, unknown>>(sql: string, params?: SqlParam[]): Promise<T | undefined>;
  run(sql: string, params?: SqlParam[]): Promise<RunResult>;
  exec(sql: string): Promise<void>;
  withTransaction<T>(fn: () => Promise<T>): Promise<T>;
  tryAcquireEngineLock(): Promise<boolean>;
  close(): Promise<void>;
}

function normalizeSqliteParams(params: SqlParam[]): SQLInputValue[] {
  return params.map((p) => {
    if (p === undefined) return null;
    if (typeof p === 'boolean') return p ? 1 : 0;
    return p;
  });
}

export function translatePlaceholdersToPg(sql: string): string {
  let out = '';
  let idx = 1;
  let inSingleQuote = false;
  for (let i = 0; i < sql.length; i++) {
    const ch = sql[i];
    if (ch === "'") {
      out += ch;
      if (inSingleQuote && sql[i + 1] === "'") {
        out += "'";
        i += 1;
      } else {
        inSingleQuote = !inSingleQuote;
      }
    } else if (ch === '?' && !inSingleQuote) {
      out += `$${idx++}`;
    } else {
      out += ch;
    }
  }
  return out;
}

export function toIsoString(val: unknown): string {
  if (val instanceof Date) return val.toISOString();
  return String(val);
}

export function toNullableIsoString(val: unknown): string | null {
  if (val === null || val === undefined) return null;
  return toIsoString(val);
}

export function parseJsonField<T>(val: unknown, fallback: T): T {
  if (val === null || val === undefined) return fallback;
  if (typeof val === 'string') {
    try {
      return JSON.parse(val) as T;
    } catch {
      return fallback;
    }
  }
  return val as T;
}

export class SqliteDbClient implements DbClient {
  public readonly driver = 'sqlite' as const;
  private txDepth = 0;

  constructor(public readonly raw: DatabaseSync) {
    this.raw.exec(SQLITE_SCHEMA_SQL);
    applySqliteColumnMigrations(this.raw);
  }

  async query<T = Record<string, unknown>>(sql: string, params: SqlParam[] = []): Promise<T[]> {
    return this.raw.prepare(sql).all(...normalizeSqliteParams(params)) as T[];
  }

  async get<T = Record<string, unknown>>(sql: string, params: SqlParam[] = []): Promise<T | undefined> {
    return this.raw.prepare(sql).get(...normalizeSqliteParams(params)) as T | undefined;
  }

  async run(sql: string, params: SqlParam[] = []): Promise<RunResult> {
    const info = this.raw.prepare(sql).run(...normalizeSqliteParams(params));
    return { changes: Number(info.changes) };
  }

  async exec(sql: string): Promise<void> {
    this.raw.exec(sql);
  }

  async withTransaction<T>(fn: () => Promise<T>): Promise<T> {
    if (this.txDepth > 0) {
      return fn();
    }
    this.txDepth += 1;
    this.raw.exec('BEGIN IMMEDIATE');
    try {
      const res = await fn();
      this.raw.exec('COMMIT');
      return res;
    } catch (err) {
      try {
        this.raw.exec('ROLLBACK');
      } catch {
        // Ignore rollback failure
      }
      throw err;
    } finally {
      this.txDepth -= 1;
    }
  }

  async tryAcquireEngineLock(): Promise<boolean> {
    return true;
  }

  async close(): Promise<void> {
    this.raw.close();
  }
}

export class PostgresDbClient implements DbClient {
  public readonly driver = 'postgres' as const;
  private readonly pool: Pool;
  private readonly txStorage = new AsyncLocalStorage<PoolClient>();
  private lockClient: PoolClient | null = null;

  constructor(connectionString: string) {
    const isLocal = /localhost|127\.0\.0\.1/.test(connectionString);
    this.pool = new Pool({
      connectionString,
      max: 15,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 10_000,
      ssl: isLocal ? false : { rejectUnauthorized: false },
    });
  }

  private getExecutor(): Pool | PoolClient {
    return this.txStorage.getStore() ?? this.pool;
  }

  async query<T = Record<string, unknown>>(sql: string, params: SqlParam[] = []): Promise<T[]> {
    const pgSql = translatePlaceholdersToPg(sql);
    const res = await this.getExecutor().query(pgSql, params.map((p) => (p === undefined ? null : p)));
    return res.rows as T[];
  }

  async get<T = Record<string, unknown>>(sql: string, params: SqlParam[] = []): Promise<T | undefined> {
    const rows = await this.query<T>(sql, params);
    return rows[0];
  }

  async run(sql: string, params: SqlParam[] = []): Promise<RunResult> {
    const pgSql = translatePlaceholdersToPg(sql);
    const res = await this.getExecutor().query(pgSql, params.map((p) => (p === undefined ? null : p)));
    return { changes: res.rowCount ?? 0 };
  }

  async exec(sql: string): Promise<void> {
    await this.getExecutor().query(sql);
  }

  async withTransaction<T>(fn: () => Promise<T>): Promise<T> {
    const existing = this.txStorage.getStore();
    if (existing) {
      return fn();
    }
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const result = await this.txStorage.run(client, fn);
      await client.query('COMMIT');
      return result;
    } catch (err) {
      try {
        await client.query('ROLLBACK');
      } catch {
        // Ignore rollback errors
      }
      throw err;
    } finally {
      client.release();
    }
  }

  async tryAcquireEngineLock(): Promise<boolean> {
    if (!this.lockClient) {
      this.lockClient = await this.pool.connect();
    }
    const res = await this.lockClient.query<{ acquired: boolean }>(
      'SELECT pg_try_advisory_lock(9021001) AS acquired'
    );
    return Boolean(res.rows[0]?.acquired);
  }

  async close(): Promise<void> {
    if (this.lockClient) {
      try {
        await this.lockClient.query('SELECT pg_advisory_unlock(9021001)');
      } catch {
        // Ignore
      }
      this.lockClient.release();
      this.lockClient = null;
    }
    await this.pool.end();
  }
}

export function createDbClient(opts?: { sqliteDb?: DatabaseSync; customSqlitePath?: string }): DbClient {
  if (opts?.sqliteDb) {
    return new SqliteDbClient(opts.sqliteDb);
  }
  if (env.dbDriver === 'postgres') {
    if (!env.databaseUrl) {
      throw new Error('DATABASE_URL is required when DB_DRIVER=postgres');
    }
    return new PostgresDbClient(env.databaseUrl);
  }
  const targetPath = opts?.customSqlitePath ?? env.sqlitePath;
  if (targetPath !== ':memory:') {
    fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  }
  return new SqliteDbClient(new DatabaseSync(targetPath));
}
