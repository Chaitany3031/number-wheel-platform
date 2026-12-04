import crypto from 'node:crypto';
import type { Server as HttpServer } from 'node:http';
import { WebSocket, WebSocketServer } from 'ws';
import type {
  AdminNotification,
  LiveActivityEvent,
  WsServerMessage,
} from '@wheel-platform/shared';
import type { DbClient } from '../db/dbClient.js';
import type { IAuthProvider } from '../modules/auth/provider.js';
import {
  listLivePresences,
  recordActivityEvent,
  touchPresenceHeartbeat,
  upsertUserPresence,
} from '../db/presenceRepo.js';
import { getActiveOrLatestRound } from '../db/gameRepo.js';
import { healthTracker } from '../utils/logger.js';

interface ClientMeta {
  ws: WebSocket;
  userId: string | null;
  username: string | null;
  jti: string | null;
  role: string | null;
  lastHeartbeatAt: number;
}

export class WsHub {
  private wss: WebSocketServer | null = null;
  private clients = new Set<ClientMeta>();
  private staleSweepTimer: NodeJS.Timeout | null = null;
  private recentlyDisconnected = new Map<string, number>();
  private dbRef: DbClient | null = null;
  private isClosed = false;

  attach(
    server: HttpServer,
    db: DbClient,
    authProvider: IAuthProvider,
    onClientConnected: (client: {
      send: (msg: WsServerMessage) => void;
      userId: string | null;
      canParticipate?: boolean;
    }) => Promise<void> | void
  ): void {
    this.isClosed = false;
    this.dbRef = db;
    this.wss = new WebSocketServer({ server, path: '/ws' });

    const bindIdentity = async (
      meta: ClientMeta,
      user: { id: string; username: string; role: string; canParticipate: boolean },
      jti: string
    ) => {
      if (this.isClosed || !this.dbRef) return;
      const wasConnectedElsewhere = Array.from(this.clients).some(
        (c) => c !== meta && c.userId === user.id && c.ws.readyState === WebSocket.OPEN
      );
      const lastDisc = this.recentlyDisconnected.get(user.id);
      const isReconnect = Boolean(lastDisc && Date.now() - lastDisc < 120_000);

      meta.userId = user.id;
      meta.username = user.username;
      meta.jti = jti;
      meta.role = user.role;
      meta.lastHeartbeatAt = Date.now();

      const latestRound = await getActiveOrLatestRound(db);
      await upsertUserPresence(db, {
        userId: user.id,
        sessionId: jti,
        onlineStatus: 'online',
        connectionStatus: 'connected',
        currentRoundId: latestRound?.id ?? null,
      });

      if (!wasConnectedElsewhere) {
        if (isReconnect) {
          healthTracker.wsReconnects += 1;
          this.recentlyDisconnected.delete(user.id);
          const ev = await recordActivityEvent(db, {
            eventType: 'USER_RECONNECTED',
            userId: user.id,
            username: user.username,
            roundId: latestRound?.id ?? null,
            message: `${user.username} reconnected to the central game server`,
          });
          this.emitLiveEvent(ev);
          this.emitAdminNotification({
            title: 'User Reconnected',
            message: `${user.username} reconnected.`,
            severity: 'info',
            eventType: 'USER_RECONNECTED',
            userId: user.id,
            username: user.username,
          });
        } else {
          const ev = await recordActivityEvent(db, {
            eventType: 'USER_JOINED_SERVER',
            userId: user.id,
            username: user.username,
            roundId: latestRound?.id ?? null,
            message: `${user.username} joined the central game server`,
          });
          this.emitLiveEvent(ev);
          this.emitAdminNotification({
            title: 'User Joined Game Server',
            message: `New user joined the game server: ${user.username}`,
            severity: 'success',
            eventType: 'USER_JOINED_SERVER',
            userId: user.id,
            username: user.username,
          });
        }
      }
      await this.broadcastPresenceSnapshot();
    };

    this.wss.on('connection', async (ws, req) => {
      const url = new URL(req.url ?? '/ws', 'http://localhost');
      const token = url.searchParams.get('token');

      const meta: ClientMeta = {
        ws,
        userId: null,
        username: null,
        jti: null,
        role: null,
        lastHeartbeatAt: Date.now(),
      };
      this.clients.add(meta);

      let canParticipate = true;
      if (token) {
        const verified = await authProvider.verifyToken(db, token);
        if (verified) {
          canParticipate = verified.user.canParticipate;
          await bindIdentity(meta, verified.user, verified.jti);
        }
      }

      const send = (msg: WsServerMessage) => {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify(msg));
        }
      };

      await onClientConnected({ send, userId: meta.userId, canParticipate });

      ws.on('message', async (raw) => {
        try {
          if (this.isClosed || !this.dbRef) return;
          const parsed = JSON.parse(raw.toString()) as { type?: string; token?: string };
          meta.lastHeartbeatAt = Date.now();
          if (parsed.type === 'PING' || parsed.type === 'HEARTBEAT') {
            if (meta.userId) {
              const latestRound = await getActiveOrLatestRound(db);
              await touchPresenceHeartbeat(db, meta.userId, latestRound?.id ?? null);
            }
            ws.send(JSON.stringify({ type: 'PONG', serverNow: Date.now() }));
          } else if (parsed.type === 'AUTH' && parsed.token) {
            const verified = await authProvider.verifyToken(db, parsed.token);
            if (verified) {
              await bindIdentity(meta, verified.user, verified.jti);
              await onClientConnected({
                send,
                userId: meta.userId,
                canParticipate: verified.user.canParticipate,
              });
            }
          }
        } catch {
          // Ignore malformed frames
        }
      });

      ws.on('close', async () => {
        this.clients.delete(meta);
        if (this.isClosed || !this.dbRef) return;
        if (meta.userId) {
          const stillHasSocket = Array.from(this.clients).some(
            (c) => c.userId === meta.userId && c.ws.readyState === WebSocket.OPEN
          );
          if (!stillHasSocket) {
            this.recentlyDisconnected.set(meta.userId, Date.now());
            const latestRound = await getActiveOrLatestRound(db);
            await upsertUserPresence(db, {
              userId: meta.userId,
              sessionId: meta.jti,
              onlineStatus: 'offline',
              connectionStatus: 'disconnected',
              currentRoundId: latestRound?.id ?? null,
            });
            const ev = await recordActivityEvent(db, {
              eventType: 'USER_DISCONNECTED',
              userId: meta.userId,
              username: meta.username,
              roundId: latestRound?.id ?? null,
              message: `${meta.username ?? meta.userId} disconnected from the game server`,
            });
            this.emitLiveEvent(ev);
            this.emitAdminNotification({
              title: 'User Disconnected',
              message: `${meta.username ?? meta.userId} is currently disconnected.`,
              severity: 'warning',
              eventType: 'USER_DISCONNECTED',
              userId: meta.userId,
              username: meta.username,
            });
            await this.broadcastPresenceSnapshot();
          }
        }
      });

      ws.on('error', () => {
        this.clients.delete(meta);
      });
    });

    if (this.staleSweepTimer) clearInterval(this.staleSweepTimer);
    this.staleSweepTimer = setInterval(() => {
      void (async () => {
        if (this.isClosed || !this.dbRef) return;
        const now = Date.now();
        let changed = false;
        for (const c of this.clients) {
          if (c.userId && c.ws.readyState === WebSocket.OPEN && now - c.lastHeartbeatAt > 35_000) {
            await upsertUserPresence(this.dbRef, {
              userId: c.userId,
              sessionId: c.jti,
              onlineStatus: 'stale',
              connectionStatus: 'reconnecting',
            });
            changed = true;
          }
        }
        if (changed) {
          await this.broadcastPresenceSnapshot();
        }
      })();
    }, 10_000);
  }

  getOnlineCount(): number {
    let open = 0;
    for (const c of this.clients) {
      if (c.ws.readyState === WebSocket.OPEN) open += 1;
    }
    return open;
  }

  broadcast(message: WsServerMessage): void {
    const payload = JSON.stringify(message);
    for (const c of this.clients) {
      if (c.ws.readyState === WebSocket.OPEN) {
        c.ws.send(payload);
      }
    }
  }

  broadcastToAdmins(message: WsServerMessage): void {
    const payload = JSON.stringify(message);
    for (const c of this.clients) {
      if (c.role === 'super_admin' && c.ws.readyState === WebSocket.OPEN) {
        c.ws.send(payload);
      }
    }
  }

  async broadcastPresenceSnapshot(): Promise<void> {
    if (this.isClosed || !this.dbRef) return;
    const latest = await getActiveOrLatestRound(this.dbRef);
    const presences = await listLivePresences(
      this.dbRef,
      latest?.id ?? null,
      latest?.roundNumber ?? null
    );
    this.broadcastToAdmins({
      type: 'PRESENCE_SNAPSHOT',
      onlineCount: this.getOnlineCount(),
      presences,
    });
  }

  emitLiveEvent(event: LiveActivityEvent): void {
    this.broadcastToAdmins({ type: 'LIVE_EVENT', event });
  }

  emitAdminNotification(input: Omit<AdminNotification, 'id' | 'createdAt'>): void {
    this.broadcastToAdmins({
      type: 'ADMIN_NOTIFICATION',
      notification: {
        id: crypto.randomUUID(),
        createdAt: new Date().toISOString(),
        ...input,
      },
    });
  }

  sendToUser(userId: string, message: WsServerMessage): void {
    const payload = JSON.stringify(message);
    for (const c of this.clients) {
      if (c.userId === userId && c.ws.readyState === WebSocket.OPEN) {
        c.ws.send(payload);
      }
    }
  }

  revokeUserConnections(userId: string, reason: string): void {
    const payload = JSON.stringify({ type: 'SESSION_REVOKED', reason } satisfies WsServerMessage);
    for (const c of this.clients) {
      if (c.userId === userId && c.ws.readyState === WebSocket.OPEN) {
        c.ws.send(payload);
        c.ws.close(4001, 'Session revoked');
      }
    }
  }

  close(): void {
    this.isClosed = true;
    this.dbRef = null;
    if (this.staleSweepTimer) {
      clearInterval(this.staleSweepTimer);
      this.staleSweepTimer = null;
    }
    if (this.wss) {
      for (const c of this.clients) {
        c.ws.close();
      }
      this.clients.clear();
      this.wss.close();
      this.wss = null;
    }
  }
}
