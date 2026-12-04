import crypto from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { UserProfile, VirtualWallet } from '@wheel-platform/shared';
import { env } from '../../config/env.js';
import type { DbClient } from '../../db/dbClient.js';
import {
  AppError,
  createPlayerUser,
  createSession,
  getUserById,
  getUserByIdentifier,
  getWalletByUserId,
  isSessionActive,
  revokeAllUserSessions,
  revokeSessionByJti,
  rotateSessionToken,
} from '../../db/userRepo.js';
import { getPlatformSettings } from '../../db/platformRepo.js';
import { signJwt, verifyJwt, verifyPassword } from '../../utils/crypto.js';

export interface AuthSessionResult {
  token: string;
  user: UserProfile;
  wallet: VirtualWallet;
  expiresAt: string;
}

export interface VerifiedSessionContext {
  user: UserProfile;
  jti: string;
}

export interface IAuthProvider {
  readonly name: string;
  register(
    db: DbClient,
    input: { username: string; displayName: string; email: string; password: string },
    meta: { ipAddress?: string; userAgent?: string }
  ): Promise<AuthSessionResult>;
  login(
    db: DbClient,
    input: { identifier: string; password: string },
    meta: { ipAddress?: string; userAgent?: string }
  ): Promise<AuthSessionResult>;
  verifyToken(db: DbClient, token: string): Promise<VerifiedSessionContext | null>;
  refreshSession(
    db: DbClient,
    token: string,
    meta: { ipAddress?: string; userAgent?: string }
  ): Promise<AuthSessionResult>;
  logout(db: DbClient, jti: string): Promise<void>;
  revokeAllSessions(db: DbClient, userId: string): Promise<number>;
}

export class LocalJwtAuthProvider implements IAuthProvider {
  public readonly name = 'local';

  async register(
    db: DbClient,
    input: { username: string; displayName: string; email: string; password: string },
    meta: { ipAddress?: string; userAgent?: string }
  ): Promise<AuthSessionResult> {
    const settings = await getPlatformSettings(db);
    if (!settings.registrationEnabled) {
      throw new AppError(403, 'REGISTRATION_DISABLED', 'New registrations are currently paused by admin');
    }
    if (settings.maintenanceMode) {
      throw new AppError(503, 'MAINTENANCE_MODE', 'Platform is currently in maintenance mode');
    }

    const { user, wallet } = await createPlayerUser(db, input);
    const jti = crypto.randomUUID();
    const expiresAt = new Date(Date.now() + env.sessionTtlHours * 3600 * 1000).toISOString();
    await createSession(db, {
      userId: user.id,
      tokenJti: jti,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      expiresAt,
      allowConcurrent: settings.allowConcurrentSessions,
    });
    const token = signJwt({ sub: user.id, jti, role: user.role });
    return { token, user, wallet, expiresAt };
  }

  async login(
    db: DbClient,
    input: { identifier: string; password: string },
    meta: { ipAddress?: string; userAgent?: string }
  ): Promise<AuthSessionResult> {
    const settings = await getPlatformSettings(db);
    const record = await getUserByIdentifier(db, input.identifier);

    if (!record || !record.passwordHash || !verifyPassword(input.password, record.passwordHash)) {
      throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid username/email or password');
    }
    if (!settings.loginEnabled && record.role !== 'super_admin') {
      throw new AppError(403, 'LOGIN_DISABLED', 'Player login is temporarily disabled by admin');
    }
    if (settings.maintenanceMode && record.role !== 'super_admin') {
      throw new AppError(503, 'MAINTENANCE_MODE', 'Platform is currently in maintenance mode');
    }
    if (record.status === 'suspended') {
      throw new AppError(
        403,
        'ACCOUNT_SUSPENDED',
        record.suspendedReason
          ? `Account suspended: ${record.suspendedReason}`
          : 'Account suspended by administrator'
      );
    }

    const jti = crypto.randomUUID();
    const expiresAt = new Date(Date.now() + env.sessionTtlHours * 3600 * 1000).toISOString();
    await createSession(db, {
      userId: record.id,
      tokenJti: jti,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      expiresAt,
      allowConcurrent: settings.allowConcurrentSessions,
    });

    const { passwordHash: _ignored, ...safeUser } = record;
    const wallet = (await getWalletByUserId(db, record.id))!;
    const token = signJwt({ sub: record.id, jti, role: record.role });
    return { token, user: safeUser, wallet, expiresAt };
  }

  async verifyToken(db: DbClient, token: string): Promise<VerifiedSessionContext | null> {
    const payload = verifyJwt(token);
    if (!payload) return null;
    if (!(await isSessionActive(db, payload.jti))) return null;
    const user = await getUserById(db, payload.sub);
    if (!user || user.status !== 'active') return null;
    const { passwordHash: _ignored, ...safeUser } = user;
    return { user: safeUser, jti: payload.jti };
  }

  async refreshSession(
    db: DbClient,
    token: string,
    meta: { ipAddress?: string; userAgent?: string }
  ): Promise<AuthSessionResult> {
    const payload = verifyJwt(token);
    if (!payload || !(await isSessionActive(db, payload.jti))) {
      throw new AppError(401, 'SESSION_INVALID', 'Session expired or revoked');
    }
    const record = await getUserById(db, payload.sub);
    if (!record || record.status !== 'active') {
      throw new AppError(403, 'ACCOUNT_SUSPENDED', 'Account is inactive or suspended');
    }
    const newJti = crypto.randomUUID();
    const expiresAt = new Date(Date.now() + env.sessionTtlHours * 3600 * 1000).toISOString();
    await rotateSessionToken(db, {
      oldJti: payload.jti,
      newJti,
      userId: record.id,
      newExpiresAt: expiresAt,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });
    const { passwordHash: _ignored, ...safeUser } = record;
    const wallet = (await getWalletByUserId(db, record.id))!;
    const nextToken = signJwt({ sub: record.id, jti: newJti, role: record.role });
    return { token: nextToken, user: safeUser, wallet, expiresAt };
  }

  async logout(db: DbClient, jti: string): Promise<void> {
    await revokeSessionByJti(db, jti);
  }

  async revokeAllSessions(db: DbClient, userId: string): Promise<number> {
    return revokeAllUserSessions(db, userId);
  }
}

export class SupabaseAuthProvider implements IAuthProvider {
  public readonly name = 'supabase';
  private readonly fallback = new LocalJwtAuthProvider();
  private client: SupabaseClient | null = null;

  private getClient(): SupabaseClient {
    if (!this.client) {
      if (!env.supabaseUrl || !env.supabaseServiceRoleKey) {
        throw new AppError(500, 'SUPABASE_NOT_CONFIGURED', 'Supabase server credentials are missing');
      }
      this.client = createClient(env.supabaseUrl, env.supabaseServiceRoleKey, {
        auth: { persistSession: false, autoRefreshToken: false },
      });
    }
    return this.client;
  }

  async register(
    db: DbClient,
    input: { username: string; displayName: string; email: string; password: string },
    meta: { ipAddress?: string; userAgent?: string }
  ): Promise<AuthSessionResult> {
    const supabase = this.getClient();
    const { data, error } = await supabase.auth.admin.createUser({
      email: input.email,
      password: input.password,
      email_confirm: true,
      user_metadata: { username: input.username, display_name: input.displayName },
    });
    if (error || !data.user) {
      throw new AppError(400, 'SUPABASE_SIGNUP_ERROR', error?.message ?? 'Unable to register with Supabase');
    }
    return this.fallback.register(db, input, meta);
  }

  async login(
    db: DbClient,
    input: { identifier: string; password: string },
    meta: { ipAddress?: string; userAgent?: string }
  ): Promise<AuthSessionResult> {
    return this.fallback.login(db, input, meta);
  }

  async verifyToken(db: DbClient, token: string): Promise<VerifiedSessionContext | null> {
    return this.fallback.verifyToken(db, token);
  }

  async refreshSession(
    db: DbClient,
    token: string,
    meta: { ipAddress?: string; userAgent?: string }
  ): Promise<AuthSessionResult> {
    return this.fallback.refreshSession(db, token, meta);
  }

  async logout(db: DbClient, jti: string): Promise<void> {
    return this.fallback.logout(db, jti);
  }

  async revokeAllSessions(db: DbClient, userId: string): Promise<number> {
    return this.fallback.revokeAllSessions(db, userId);
  }
}

export class ClerkAuthProvider implements IAuthProvider {
  public readonly name = 'clerk';

  private notConfigured(): never {
    throw new AppError(501, 'CLERK_NOT_CONFIGURED', 'Clerk adapter is registered for future integration');
  }

  async register(): Promise<AuthSessionResult> {
    return this.notConfigured();
  }
  async login(): Promise<AuthSessionResult> {
    return this.notConfigured();
  }
  async verifyToken(): Promise<VerifiedSessionContext | null> {
    return null;
  }
  async refreshSession(): Promise<AuthSessionResult> {
    return this.notConfigured();
  }
  async logout(): Promise<void> {
    return;
  }
  async revokeAllSessions(): Promise<number> {
    return 0;
  }
}

export function createAuthProvider(): IAuthProvider {
  if (env.authProvider === 'supabase' && env.supabaseUrl && env.supabaseServiceRoleKey) {
    return new SupabaseAuthProvider();
  }
  return new LocalJwtAuthProvider();
}
