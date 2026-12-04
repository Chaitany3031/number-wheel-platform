import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { UserProfile, VirtualWallet } from '@wheel-platform/shared';
import { apiFetch, getStoredToken, setStoredToken } from '../services/api';

interface AuthContextValue {
  user: UserProfile | null;
  wallet: VirtualWallet | null;
  loading: boolean;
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
  forceClearAuth: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [wallet, setWallet] = useState<VirtualWallet | null>(null);
  const [loading, setLoading] = useState(true);

  const forceClearAuth = useCallback(() => {
    setStoredToken(null);
    setUser(null);
    setWallet(null);
  }, []);

  const refreshMe = useCallback(async () => {
    const token = getStoredToken();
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
    } catch {
      forceClearAuth();
    } finally {
      setLoading(false);
    }
  }, [forceClearAuth]);

  useEffect(() => {
    void refreshMe();
  }, [refreshMe]);

  const login = useCallback(async (identifier: string, password: string) => {
    const res = await apiFetch<{ token: string; user: UserProfile; wallet: VirtualWallet }>(
      '/api/auth/login',
      {
        method: 'POST',
        body: JSON.stringify({ identifier, password }),
      }
    );
    setStoredToken(res.token);
    setUser(res.user);
    setWallet(res.wallet);
    return res.user;
  }, []);

  const register = useCallback(
    async (input: { username: string; displayName: string; email: string; password: string }) => {
      const res = await apiFetch<{ token: string; user: UserProfile; wallet: VirtualWallet }>(
        '/api/auth/register',
        {
          method: 'POST',
          body: JSON.stringify(input),
        }
      );
      setStoredToken(res.token);
      setUser(res.user);
      setWallet(res.wallet);
      return res.user;
    },
    []
  );

  const logout = useCallback(async () => {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // Ignore network error during logout
    }
    forceClearAuth();
  }, [forceClearAuth]);

  return (
    <AuthContext.Provider
      value={{
        user,
        wallet,
        loading,
        login,
        register,
        logout,
        refreshMe,
        setWallet,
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
