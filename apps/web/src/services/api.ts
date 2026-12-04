const API_BASE = import.meta.env.VITE_API_URL ?? '';
const TOKEN_KEY = 'wheel_platform_token';

export function getStoredToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function setStoredToken(token: string | null): void {
  if (token) {
    localStorage.setItem(TOKEN_KEY, token);
  } else {
    localStorage.removeItem(TOKEN_KEY);
  }
}

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string
  ) {
    super(message);
  }
}

export async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getStoredToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(init.headers as Record<string, string> | undefined),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(`${API_BASE}${path}`, { ...init, headers });
  const text = await res.text();
  let data: Record<string, unknown> = {};
  if (text) {
    try {
      data = JSON.parse(text) as Record<string, unknown>;
    } catch {
      // Non-JSON response (e.g. static host returning HTML / 405 when backend URL is unset)
    }
  }

  if (!res.ok) {
    const errObj = data.error as { code?: string; message?: string } | undefined;
    if (res.status === 405 && !API_BASE) {
      throw new ApiError(
        405,
        'BACKEND_NOT_CONNECTED',
        'Backend server is not connected to this Vercel frontend yet. Deploy apps/api to Railway or Render and set VITE_API_URL + VITE_WS_URL.'
      );
    }
    throw new ApiError(
      res.status,
      errObj?.code ?? 'API_ERROR',
      errObj?.message ?? `Request failed (${res.status})`
    );
  }
  return data as T;
}
