import { authService } from './authService';

const API_BASE = import.meta.env.VITE_API_URL ?? '';

export function getStoredToken(): string | null {
  return authService.getToken();
}

export function setStoredToken(token: string | null, expiresAt?: string | null): void {
  authService.setSession(token, expiresAt);
}

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly requestId?: string
  ) {
    super(message);
  }
}

export function formatActionableError(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.status === 401 || err.code === 'SESSION_INVALID') {
      return 'Your session needs refreshing or has expired. Please sign in again.';
    }
    if (err.status === 403) {
      return err.message || 'You do not have permission to perform this action.';
    }
    if (err.status === 400 || err.code === 'VALIDATION_ERROR') {
      return `The supplied data is invalid: ${err.message}`;
    }
    if (err.status >= 500) {
      return 'The server is temporarily unavailable. Please try again shortly.';
    }
    return err.message;
  }
  if (err instanceof TypeError) {
    return 'The connection was interrupted. Please check your network and retry.';
  }
  return err instanceof Error ? err.message : 'An unexpected error occurred.';
}

async function reportClientError(payload: {
  errorCode: string;
  message: string;
  component: string;
  operation: string;
  recoveryStatus: string;
}) {
  try {
    const token = authService.getToken();
    await fetch(`${API_BASE}/api/logs/client-error`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({ severity: 'error', ...payload }),
    });
  } catch {
    // Non-blocking diagnostic logging
  }
}

export async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  let token = authService.getToken();
  if (token && authService.isNearExpiry() && !path.startsWith('/api/auth/refresh')) {
    token = await authService.refreshTokenSingleFlight();
  }

  const execRequest = async (bearer: string | null) => {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      ...(init.headers as Record<string, string> | undefined),
    };
    if (bearer) {
      headers.Authorization = `Bearer ${bearer}`;
    }
    return fetch(`${API_BASE}${path}`, { ...init, headers });
  };

  let res: Response;
  try {
    res = await execRequest(token);
  } catch (networkErr) {
    throw new ApiError(0, 'NETWORK_INTERRUPTED', 'The connection was interrupted.');
  }

  // Safe single-retry on 401 via single-flight refresh (only for non-auth-login/refresh endpoints)
  if (res.status === 401 && token && !path.startsWith('/api/auth/')) {
    const refreshed = await authService.refreshTokenSingleFlight();
    if (refreshed && refreshed !== token) {
      try {
        res = await execRequest(refreshed);
      } catch {
        throw new ApiError(0, 'NETWORK_INTERRUPTED', 'The connection was interrupted.');
      }
    }
  }

  const text = await res.text();
  let data: Record<string, unknown> = {};
  try {
    data = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    data = {};
  }

  if (!res.ok) {
    const errObj = data.error as { code?: string; message?: string; requestId?: string } | undefined;
    const code = errObj?.code ?? 'API_ERROR';
    const message = errObj?.message ?? `Request failed (${res.status})`;

    if (res.status === 401 && !path.startsWith('/api/auth/login') && !path.startsWith('/api/auth/register')) {
      authService.notifyExpired('Session expired or revoked. Please sign in again.');
    } else if (res.status >= 500 && !path.includes('/logs/client-error')) {
      void reportClientError({
        errorCode: code,
        message,
        component: 'apiFetch',
        operation: `${init.method ?? 'GET'} ${path}`,
        recoveryStatus: 'surfaced_to_user',
      });
    }

    throw new ApiError(res.status, code, message, errObj?.requestId);
  }

  return data as T;
}
