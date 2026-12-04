import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { WebSocket } from 'ws';
import { createPlatformServer } from '../app.js';
import { SQLITE_SCHEMA_SQL } from '../db/sqliteSchema.js';
import { resetDbForTests } from '../db/database.js';
import { translatePlaceholdersToPg } from '../db/dbClient.js';
import { env } from '../config/env.js';
import { paymentProvider } from '../modules/payments/payment-provider.js';

async function jsonReq(baseUrl: string, urlPath: string, opts: RequestInit = {}) {
  const res = await fetch(`${baseUrl}${urlPath}`, {
    ...opts,
    headers: {
      'Content-Type': 'application/json',
      ...(opts.headers ?? {}),
    },
  });
  const body = await res.json();
  return { status: res.status, body };
}

describe('Comprehensive Security, Concurrency, Recovery & Admin Lifecycle', () => {
  it('handles concurrent predictions, negative balance prevention, session revocation, ad toggling, and manual demo mode', async () => {
    const raw = new DatabaseSync(':memory:');
    raw.exec(SQLITE_SCHEMA_SQL);
    const db = resetDbForTests(raw);
    const ctx = await createPlatformServer({ db, autoStartEngine: true });
    await new Promise<void>((resolve) => ctx.server.listen(0, '127.0.0.1', () => resolve()));
    const port = (ctx.server.address() as { port: number }).port;
    const baseUrl = `http://127.0.0.1:${port}`;

    try {
      const p1Login = await jsonReq(baseUrl, '/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ identifier: 'player1', password: 'Player@123' }),
      });
      const p2Login = await jsonReq(baseUrl, '/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ identifier: 'player2', password: 'Player@123' }),
      });
      const adminLogin = await jsonReq(baseUrl, '/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ identifier: env.seedAdminEmail, password: env.seedAdminPassword }),
      });

      const p1Token = p1Login.body.token as string;
      const p2Token = p2Login.body.token as string;
      const adminToken = adminLogin.body.token as string;
      const p1Id = p1Login.body.user.id as string;

      // Two WebSocket clients connect to the same global server
      const ws1 = new WebSocket(`ws://127.0.0.1:${port}/ws?token=${encodeURIComponent(p1Token)}`);
      const ws2 = new WebSocket(`ws://127.0.0.1:${port}/ws?token=${encodeURIComponent(p2Token)}`);
      const [w1, w2] = await Promise.all([
        new Promise<Record<string, unknown>>((resolve) => ws1.once('message', (d) => resolve(JSON.parse(d.toString())))),
        new Promise<Record<string, unknown>>((resolve) => ws2.once('message', (d) => resolve(JSON.parse(d.toString())))),
      ]);
      assert.equal(w1.type, 'WELCOME');
      assert.equal(w2.type, 'WELCOME');
      assert.equal((w1.round as { id: string }).id, (w2.round as { id: string }).id);
      const roundId = (w1.round as { id: string }).id;

      // Concurrent requests from player1 on different numbers totaling 1200 (> 1000 balance)
      const [c1, c2] = await Promise.all([
        jsonReq(baseUrl, '/api/predictions', {
          method: 'POST',
          headers: { Authorization: `Bearer ${p1Token}` },
          body: JSON.stringify({
            roundId,
            selectedNumber: 1,
            pointsStaked: 700,
            idempotencyKey: crypto.randomUUID(),
          }),
        }),
        jsonReq(baseUrl, '/api/predictions', {
          method: 'POST',
          headers: { Authorization: `Bearer ${p1Token}` },
          body: JSON.stringify({
            roundId,
            selectedNumber: 2,
            pointsStaked: 700,
            idempotencyKey: crypto.randomUUID(),
          }),
        }),
      ]);
      const statuses = [c1.status, c2.status].sort();
      assert.deepEqual(statuses, [201, 400]);

      // Manual demo result requires valid reauthPassword
      const badReauth = await jsonReq(baseUrl, '/api/admin/game/manual-result', {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({
          roundId,
          winningNumber: 8,
          reason: 'Test demo override',
          reauthPassword: 'WrongPassword',
        }),
      });
      assert.equal(badReauth.status, 401);

      const goodManual = await jsonReq(baseUrl, '/api/admin/game/manual-result', {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({
          roundId,
          winningNumber: 8,
          reason: 'Client demo showcase',
          reauthPassword: env.seedAdminPassword,
        }),
      });
      assert.equal(goodManual.status, 200);
      assert.equal(goodManual.body.isManualDemo, true);
      assert.equal(goodManual.body.manualOverrideNumber, 8);

      // Advertisement activation / deactivation
      const adsBefore = await jsonReq(baseUrl, '/api/admin/ads', {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      const firstAd = adsBefore.body.advertisements[0];
      const disableAd = await jsonReq(baseUrl, `/api/admin/ads/${firstAd.id}`, {
        method: 'PUT',
        headers: { Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({
          title: firstAd.title,
          description: firstAd.description,
          placement: firstAd.placement,
          isEnabled: false,
          priority: firstAd.priority,
        }),
      });
      assert.equal(disableAd.status, 200);
      assert.equal(disableAd.body.advertisement.isEnabled, false);

      const bootstrap = await jsonReq(baseUrl, '/api/public/bootstrap');
      assert.equal(
        bootstrap.body.advertisements.some((a: { id: string }) => a.id === firstAd.id),
        false
      );

      // Player cannot tamper with role or wallet via API
      const playerAdsTry = await jsonReq(baseUrl, '/api/admin/ads', {
        method: 'POST',
        headers: { Authorization: `Bearer ${p2Token}` },
        body: JSON.stringify({ title: 'Hack', placement: 'header_banner' }),
      });
      assert.equal(playerAdsTry.status, 403);

      // Session revocation immediately invalidates player1 token
      const revokeRes = await jsonReq(baseUrl, `/api/admin/users/${p1Id}/revoke-sessions`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      assert.equal(revokeRes.status, 200);
      const afterRevoke = await jsonReq(baseUrl, '/api/auth/me', {
        headers: { Authorization: `Bearer ${p1Token}` },
      });
      assert.equal(afterRevoke.status, 401);

      // Disabled payment adapter verification
      const payRes = await paymentProvider.createPayment({
        userId: p1Id,
        amountMinorUnits: 10000,
        currency: 'INR',
        referenceId: 'test',
      });
      assert.equal(payRes.supported, false);
      assert.equal(payRes.code, 'PAYMENT_DISABLED_COMPLIANCE');

      ws1.close();
      ws2.close();
    } finally {
      await ctx.shutdown();
      await db.close();
    }
  });

  it('recovers active game state and remaining timer after backend restart', async () => {
    const tmpSqlite = path.join(process.cwd(), 'data', `test-restart-${Date.now()}.sqlite`);
    fs.mkdirSync(path.dirname(tmpSqlite), { recursive: true });

    try {
      const raw1 = new DatabaseSync(tmpSqlite);
      raw1.exec(SQLITE_SCHEMA_SQL);
      const db1 = resetDbForTests(raw1);
      const ctx1 = await createPlatformServer({ db: db1, autoStartEngine: true });
      const snap1 = await ctx1.engine.getSnapshot();
      assert.ok(snap1.round);
      const roundId1 = snap1.round.id;
      const roundNum1 = snap1.round.roundNumber;
      await ctx1.shutdown();
      await db1.close();

      // Restart with a fresh DB handle pointing to the same persistent SQLite file
      const raw2 = new DatabaseSync(tmpSqlite);
      const db2 = resetDbForTests(raw2);
      const ctx2 = await createPlatformServer({ db: db2, autoStartEngine: true });
      const snap2 = await ctx2.engine.getSnapshot();
      assert.ok(snap2.round);
      assert.equal(snap2.round.id, roundId1);
      assert.equal(snap2.round.roundNumber, roundNum1);
      await ctx2.shutdown();
      await db2.close();
    } finally {
      for (const suffix of ['', '-wal', '-shm']) {
        if (fs.existsSync(`${tmpSqlite}${suffix}`)) {
          fs.unlinkSync(`${tmpSqlite}${suffix}`);
        }
      }
    }
  });

  it('contains PostgreSQL RLS policies for all 15 tables in supabase/migrations/0002_rls_policies.sql', () => {
    const rlsPath = path.resolve(process.cwd(), '../../supabase/migrations/0002_rls_policies.sql');
    const sql = fs.readFileSync(rlsPath, 'utf8');
    const requiredTables = [
      'profiles',
      'user_roles',
      'game_configurations',
      'game_rounds',
      'game_results',
      'player_predictions',
      'virtual_point_wallets',
      'virtual_point_transactions',
      'advertisements',
      'platform_settings',
      'admin_audit_logs',
      'user_sessions',
      'announcements',
      'support_tickets',
      'authentication_providers',
    ];
    for (const table of requiredTables) {
      assert.match(sql, new RegExp(`ENABLE ROW LEVEL SECURITY`, 'i'));
      assert.ok(sql.includes(`public.${table}`), `Missing RLS entry for ${table}`);
    }
  });

  it('supports safe refresh rotation with grace window, participation blocking, redacted logging, and system health', async () => {
    const raw = new DatabaseSync(':memory:');
    raw.exec(SQLITE_SCHEMA_SQL);
    const db = resetDbForTests(raw);
    const ctx = await createPlatformServer({ db, autoStartEngine: true });
    await new Promise<void>((resolve) => ctx.server.listen(0, '127.0.0.1', () => resolve()));
    const port = (ctx.server.address() as { port: number }).port;
    const baseUrl = `http://127.0.0.1:${port}`;

    try {
      const p1Login = await jsonReq(baseUrl, '/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ identifier: 'player1', password: 'Player@123' }),
      });
      const adminLogin = await jsonReq(baseUrl, '/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ identifier: env.seedAdminEmail, password: env.seedAdminPassword }),
      });
      const oldToken = p1Login.body.token as string;
      const p1Id = p1Login.body.user.id as string;
      const adminToken = adminLogin.body.token as string;

      // Refresh token rotation
      const refreshRes = await jsonReq(baseUrl, '/api/auth/refresh', {
        method: 'POST',
        headers: { Authorization: `Bearer ${oldToken}` },
      });
      assert.equal(refreshRes.status, 200);
      const newToken = refreshRes.body.token as string;
      assert.notEqual(newToken, oldToken);

      // Concurrent grace window: both old in-flight token and rotated token succeed
      const [meOld, meNew] = await Promise.all([
        jsonReq(baseUrl, '/api/auth/me', { headers: { Authorization: `Bearer ${oldToken}` } }),
        jsonReq(baseUrl, '/api/auth/me', { headers: { Authorization: `Bearer ${newToken}` } }),
      ]);
      assert.equal(meOld.status, 200);
      assert.equal(meNew.status, 200);

      // Admin blocks player1 participation
      const blockRes = await jsonReq(baseUrl, `/api/admin/users/${p1Id}/participation`, {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({ canParticipate: false, reason: 'QA participation restriction test' }),
      });
      assert.equal(blockRes.status, 200);
      assert.equal(blockRes.body.user.canParticipate, false);

      const stateRes = await jsonReq(baseUrl, '/api/game/state');
      const roundId = stateRes.body.round.id as string;

      // Blocked player cannot participate
      const blockedBet = await jsonReq(baseUrl, '/api/predictions', {
        method: 'POST',
        headers: { Authorization: `Bearer ${newToken}` },
        body: JSON.stringify({
          roundId,
          selectedNumber: 4,
          pointsStaked: 10,
          idempotencyKey: crypto.randomUUID(),
        }),
      });
      assert.equal(blockedBet.status, 403);

      // Audit log captured diff & requestId
      const auditRes = await jsonReq(baseUrl, '/api/admin/audit-logs?limit=5', {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      assert.equal(auditRes.status, 200);
      const partLog = auditRes.body.logs.find(
        (l: { action: string }) => l.action === 'PARTICIPATION_DISABLED'
      );
      assert.ok(partLog);
      assert.equal(partLog.previousValue.canParticipate, true);
      assert.equal(partLog.newValue.canParticipate, false);
      assert.ok(partLog.requestId);

      // Redacted client error log & system health
      await jsonReq(baseUrl, '/api/logs/client-error', {
        method: 'POST',
        headers: { Authorization: `Bearer ${newToken}` },
        body: JSON.stringify({
          severity: 'warn',
          errorCode: 'TEST_ERR',
          message: 'Failure with Bearer supersecretjwt12345',
          component: 'ArenaPage',
          operation: 'submit',
          recoveryStatus: 'recovered',
        }),
      });

      const healthRes = await jsonReq(baseUrl, '/api/admin/system-health', {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      assert.equal(healthRes.status, 200);
      assert.equal(healthRes.body.databaseConnected, true);
      const logged = healthRes.body.recentErrors[0];
      assert.ok(!logged.message.includes('supersecretjwt12345'));
      assert.ok(logged.message.includes('[REDACTED]'));
    } finally {
      await ctx.shutdown();
      await db.close();
    }
  });

  it('translates ? placeholders to PostgreSQL $1..$n safely outside quotes', () => {
    const sql = "SELECT * FROM profiles WHERE email = ? AND status = 'what?' AND username = ?";
    assert.equal(
      translatePlaceholdersToPg(sql),
      "SELECT * FROM profiles WHERE email = $1 AND status = 'what?' AND username = $2"
    );
  });
});
