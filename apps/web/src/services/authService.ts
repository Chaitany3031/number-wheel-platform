import type { UserProfile, VirtualWallet } from '@wheel-platform/shared';

const API_BASE = import.meta.env.VITE_API_URL ?? '';
const TOKEN_KEY = 'wheel_platform_token';
const EXPIRES_KEY = 'wheel_platform_expires_at';

export interface SessionBundle {
  token: string;
  user: UserProfile;
  wallet: VirtualWallet;
  expiresAt: string;
}

class AuthService {
  private inflightRefresh: Promise<string | null> | null = null;
  private listeners = new Set<(token: string | null) => void>();
  private expiredListeners = new Set<(reason: string) => void>();
  private initialized = false;

  init(): void {
    if (this.initialized || typeof window === 'undefined') return;
    this.initialized = true;
    window.addEventListener('storage', (e) => {
      if (e.key === TOKEN_KEY) {
        const next = e.newValue;
        for (const fn of this.listeners) fn(next);
      }
    });
  }

  getToken(): string | null {
    return localStorage.getItem(TOKEN_KEY);
  }

  getExpiresAt(): number | null {
    const raw = localStorage.getItem(EXPIRES_KEY);
    if (!raw) return null;
    const ms = new Date(raw).getTime();
    return Number.isFinite(ms) ? ms : null;
  }

  setSession(token: string | null, expiresAt?: string | null): void {
    if (token) {
      localStorage.setItem(TOKEN_KEY, token);
      if (expiresAt) {
        localStorage.setItem(EXPIRES_KEY, expiresAt);
      }
    } else {
      localStorage.removeItem(TOKEN_KEY);
      localStorage.removeItem(EXPIRES_KEY);
    }
    for (const fn of this.listeners) fn(token);
  }

  onTokenChange(fn: (token: string | null) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  onSessionExpired(fn: (reason: string) => void): () => void {
    this.expiredListeners.add(fn);
    return () => this.expiredListeners.delete(fn);
  }

  notifyExpired(reason: string): void {
    this.setSession(null, null);
    for (const fn of this.expiredListeners) fn(reason);
  }

  isNearExpiry(thresholdMs = 10 * 60 * 1000): boolean {
    const exp = this.getExpiresAt();
    if (!exp) return false;
    return exp - Date.now() < thresholdMs;
  }

  async refreshTokenSingleFlight(): Promise<string | null> {
    if (this.inflightRefresh) {
      return this.inflightRefresh;
    }
    const current = this.getToken();
    if (!current) return null;

    this.inflightRefresh = (async () => {
      try {
        const res = await fetch(`${API_BASE}/api/auth/refresh`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${current}`,
          },
        });
        if (res.status === 401 || res.status === 403) {
          this.notifyExpired('Your session has expired or been revoked. Please sign in again.');
          return null;
        }
        if (!res.ok) {
          // Transient 5xx — keep current token without logging user out
          return current;
        }
        const data = (await res.json()) as SessionBundle;
        this.setSession(data.token, data.expiresAt);
        return data.token;
      } catch {
        // Network disconnection — do NOT clear session!
        return current;
      } finally {
        this.inflightRefresh = null;
      }
    })();

    return this.inflightRefresh;
  }
}

export const authService = new AuthService();
authService.init();
