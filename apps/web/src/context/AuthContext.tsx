import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { UserProfile, VirtualWallet } from '@wheel-platform/shared';
import { ApiError, apiFetch } from '../services/api';
import { authService, type SessionBundle } from '../services/authService';

interface AuthContextValue {
  user: UserProfile | null;
  wallet: VirtualWallet | null;
  loading: boolean;
  sessionNotice: string | null;
  clearSessionNotice: () => void;
  login: (identifier: string, password: string) => Promise<UserProfile>;
  register: (input: {
    username: string;
    displayName: string;
    email: string;
    password: string;
  }) => Promise<UserProfile>;
  logout: () => Promise<void>;
  refreshMe: () => Promise<void>;
  setWallet: React.Dispatch<React.SetStateAction<VirtualWallet | null>>;
  setUser: React.Dispatch<React.SetStateAction<UserProfile | null>>;
  forceClearAuth: (reason?: string) => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [wallet, setWallet] = useState<VirtualWallet | null>(null);
  const [loading, setLoading] = useState(true);
  const [sessionNotice, setSessionNotice] = useState<string | null>(null);

  const forceClearAuth = useCallback((reason?: string) => {
    authService.setSession(null, null);
    setUser(null);
    setWallet(null);
    if (reason) setSessionNotice(reason);
  }, []);

  const refreshMe = useCallback(async () => {
    const token = authService.getToken();
    if (!token) {
      setUser(null);
      setWallet(null);
      setLoading(false);
      return;
    }
    try {
      const data = await apiFetch<{ user: UserProfile; wallet: VirtualWallet }>('/api/auth/me');
      setUser(data.user);
      setWallet(data.wallet);
      setSessionNotice(null);
    } catch (err) {
      // ONLY clear session if the server genuinely rejected the session (401/403).
      // Never log out on transient network errors or temporary 5xx server hiccups!
      if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
        forceClearAuth(err.message);
      }
    } finally {
      setLoading(false);
    }
  }, [forceClearAuth]);

  useEffect(() => {
    void refreshMe();

    const unsubExpired = authService.onSessionExpired((reason) => {
      setUser(null);
      setWallet(null);
      setSessionNotice(reason);
    });

    const unsubToken = authService.onTokenChange((token) => {
      if (!token) {
        setUser(null);
        setWallet(null);
      } else {
        void refreshMe();
      }
    });

    // Proactive background session refresh every 15 minutes
    const refreshTimer = setInterval(() => {
      if (authService.getToken() && authService.isNearExpiry(30 * 60 * 1000)) {
        void authService.refreshTokenSingleFlight();
      }
    }, 15 * 60 * 1000);

    return () => {
      unsubExpired();
      unsubToken();
      clearInterval(refreshTimer);
    };
  }, [refreshMe]);

  const login = useCallback(async (identifier: string, password: string) => {
    const res = await apiFetch<SessionBundle>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ identifier, password }),
    });
    authService.setSession(res.token, res.expiresAt);
    setUser(res.user);
    setWallet(res.wallet);
    setSessionNotice(null);
    return res.user;
  }, []);

  const register = useCallback(
    async (input: { username: string; displayName: string; email: string; password: string }) => {
      const res = await apiFetch<SessionBundle>('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify(input),
      });
      authService.setSession(res.token, res.expiresAt);
      setUser(res.user);
      setWallet(res.wallet);
      setSessionNotice(null);
      return res.user;
    },
    []
  );

  const logout = useCallback(async () => {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // Ignore network error during explicit logout
    }
    forceClearAuth();
  }, [forceClearAuth]);

  return (
    <AuthContext.Provider
      value={{
        user,
        wallet,
        loading,
        sessionNotice,
        clearSessionNotice: () => setSessionNotice(null),
        login,
        register,
        logout,
        refreshMe,
        setWallet,
        setUser,
        forceClearAuth,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
