import type { Server as HttpServer } from 'node:http';
import type { DatabaseSync } from 'node:sqlite';
import { WebSocket, WebSocketServer } from 'ws';
import type { WsServerMessage } from '@wheel-platform/shared';
import type { IAuthProvider } from '../modules/auth/provider.js';

interface ClientMeta {
  ws: WebSocket;
  userId: string | null;
  jti: string | null;
  role: string | null;
}

export class WsHub {
  private wss: WebSocketServer | null = null;
  private clients = new Set<ClientMeta>();

  attach(
    server: HttpServer,
    db: DatabaseSync,
    authProvider: IAuthProvider,
    onClientConnected: (client: {
      send: (msg: WsServerMessage) => void;
      userId: string | null;
    }) => void
  ): void {
    this.wss = new WebSocketServer({ server, path: '/ws' });

    this.wss.on('connection', async (ws, req) => {
      const url = new URL(req.url ?? '/ws', 'http://localhost');
      const token = url.searchParams.get('token');
      let userId: string | null = null;
      let jti: string | null = null;
      let role: string | null = null;

      if (token) {
        const verified = await authProvider.verifyToken(db, token);
        if (verified) {
          userId = verified.user.id;
          jti = verified.jti;
          role = verified.user.role;
        }
      }

      const meta: ClientMeta = { ws, userId, jti, role };
      this.clients.add(meta);

      const send = (msg: WsServerMessage) => {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify(msg));
        }
      };

      onClientConnected({ send, userId });

      ws.on('message', async (raw) => {
        try {
          const parsed = JSON.parse(raw.toString()) as { type?: string; token?: string };
          if (parsed.type === 'PING') {
            ws.send(JSON.stringify({ type: 'PONG', serverNow: Date.now() }));
          } else if (parsed.type === 'AUTH' && parsed.token) {
            const verified = await authProvider.verifyToken(db, parsed.token);
            if (verified) {
              meta.userId = verified.user.id;
              meta.jti = verified.jti;
              meta.role = verified.user.role;
              onClientConnected({ send, userId: meta.userId });
            }
          }
        } catch {
          // Ignore malformed client frames
        }
      });

      ws.on('close', () => {
        this.clients.delete(meta);
      });

      ws.on('error', () => {
        this.clients.delete(meta);
      });
    });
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
