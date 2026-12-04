import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { verifyCommitRevealRound } from '@wheel-platform/shared';
import { createPlatformServer, type PlatformServerContext } from '../app.js';
import { SQLITE_SCHEMA_SQL } from '../db/sqliteSchema.js';
import { resetDbForTests } from '../db/database.js';
import type { DbClient } from '../db/dbClient.js';
import { env } from '../config/env.js';

async function jsonReq(baseUrl: string, path: string, opts: RequestInit = {}) {
  const res = await fetch(`${baseUrl}${path}`, {
    ...opts,
    headers: {
      'Content-Type': 'application/json',
      ...(opts.headers ?? {}),
    },
  });
  const body = await res.json();
  return { status: res.status, body };
}

describe('Single-Server Number Wheel API & Security', () => {
  let ctx: PlatformServerContext;
  let baseUrl: string;
  let db: DbClient;

  beforeEach(async () => {
    const raw = new DatabaseSync(':memory:');
    raw.exec(SQLITE_SCHEMA_SQL);
    db = resetDbForTests(raw);
    ctx = await createPlatformServer({ db, autoStartEngine: true });
    await new Promise<void>((resolve) => {
      ctx.server.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = ctx.server.address() as { port: number };
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  afterEach(async () => {
    await ctx.shutdown();
    await db.close();
  });

  it('enforces shared global state, atomic predictions, idempotency, and RBAC', async () => {
    // 1. Player 1 login
    const p1Login = await jsonReq(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ identifier: 'player1', password: 'Player@123' }),
    });
    assert.equal(p1Login.status, 200);
    const p1Token = p1Login.body.token as string;
    assert.equal(p1Login.body.wallet.balance, 1000);

    // 2. Player cannot access admin routes
    const forbiddenAdmin = await jsonReq(baseUrl, '/api/admin/overview', {
      headers: { Authorization: `Bearer ${p1Token}` },
    });
    assert.equal(forbiddenAdmin.status, 403);

    // 3. Shared game state
    const stateRes = await jsonReq(baseUrl, '/api/game/state', {
      headers: { Authorization: `Bearer ${p1Token}` },
    });
    assert.equal(stateRes.status, 200);
    const roundId = stateRes.body.round.id as string;
    assert.equal(stateRes.body.round.status, 'BETTING_OPEN');

    // 4. Submit prediction with idempotency key (duplicate should not double-deduct!)
    const idemKey = crypto.randomUUID();
    const bet1 = await jsonReq(baseUrl, '/api/predictions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${p1Token}` },
      body: JSON.stringify({
        roundId,
        selectedNumber: 7,
        pointsStaked: 100,
        idempotencyKey: idemKey,
      }),
    });
    assert.equal(bet1.status, 201);
    assert.equal(bet1.body.wallet.balance, 900);

    const betDup = await jsonReq(baseUrl, '/api/predictions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${p1Token}` },
      body: JSON.stringify({
        roundId,
        selectedNumber: 7,
        pointsStaked: 100,
        idempotencyKey: idemKey,
      }),
    });
    assert.equal(betDup.status, 200);
    assert.equal(betDup.body.duplicate, true);
    assert.equal(betDup.body.wallet.balance, 900);

    // 5. Balance overdraw rejected
    const overdraw = await jsonReq(baseUrl, '/api/predictions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${p1Token}` },
      body: JSON.stringify({
        roundId,
        selectedNumber: 3,
        pointsStaked: 5000,
        idempotencyKey: crypto.randomUUID(),
      }),
    });
    assert.equal(overdraw.status, 400);

    // 6. Super Admin login & pause/resume
    const adminLogin = await jsonReq(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ identifier: env.seedAdminEmail, password: env.seedAdminPassword }),
    });
    assert.equal(adminLogin.status, 200);
    const adminToken = adminLogin.body.token as string;

    const pauseRes = await jsonReq(baseUrl, '/api/admin/game/control', {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ action: 'pause' }),
    });
    assert.equal(pauseRes.status, 200);
    assert.equal(pauseRes.body.round.status, 'PAUSED');

    // Prediction rejected when paused
    const betWhilePaused = await jsonReq(baseUrl, '/api/predictions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${p1Token}` },
      body: JSON.stringify({
        roundId,
        selectedNumber: 2,
        pointsStaked: 10,
        idempotencyKey: crypto.randomUUID(),
      }),
    });
    assert.equal(betWhilePaused.status, 409);

    // 7. Verify commit-reveal on seeded history
    const histRes = await jsonReq(baseUrl, '/api/game/history?limit=5');
    assert.equal(histRes.status, 200);
    const sample = histRes.body.results[0];
    const verified = await verifyCommitRevealRound({
      roundId: sample.roundId,
      commitHash: sample.commitHash,
      revealSeed: sample.revealSeed,
      winningNumber: sample.winningNumber,
      availableNumbers: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
      isManualDemo: sample.isManualDemo,
    });
    assert.equal(verified.commitmentMatches, true);
    assert.equal(verified.resultMatches, true);
  });
});
