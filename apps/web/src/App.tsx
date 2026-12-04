import React, { useState } from 'react';
import { BrowserRouter, Link, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ToastProvider, useToast } from './context/ToastContext';
import { AuthProvider, useAuth } from './context/AuthContext';
import { GameSyncProvider, useGameSync } from './context/GameSyncContext';
import { apiFetch, formatActionableError } from './services/api';
import { Navbar } from './components/Navbar';
import { ArenaPage } from './pages/ArenaPage';
import { LoginPage } from './pages/LoginPage';
import { RegisterPage } from './pages/RegisterPage';
import { HistoryPage } from './pages/HistoryPage';
import { ProfilePage } from './pages/ProfilePage';
import { SupportPage } from './pages/SupportPage';
import { AdminLayout } from './pages/admin/AdminLayout';
import { AdminOverviewPage } from './pages/admin/AdminOverviewPage';
import { AdminLiveMonitorPage } from './pages/admin/AdminLiveMonitorPage';
import { AdminGameControlPage } from './pages/admin/AdminGameControlPage';
import { AdminUsersPage } from './pages/admin/AdminUsersPage';
import { AdminPointsPage } from './pages/admin/AdminPointsPage';
import { AdminAdsPage } from './pages/admin/AdminAdsPage';
import { AdminSettingsPage } from './pages/admin/AdminSettingsPage';
import { AdminAuditPage } from './pages/admin/AdminAuditPage';
import { AdminSystemHealthPage } from './pages/admin/AdminSystemHealthPage';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});

const AppShell: React.FC = () => {
  const { settings } = useGameSync();
  const { user, setUser, sessionNotice, clearSessionNotice } = useAuth();
  const { pushToast } = useToast();
  const [curPw, setCurPw] = useState('');
  const [newPw, setNewPw] = useState('');
  const [pwSaving, setPwSaving] = useState(false);

  const handleForcedPasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwSaving(true);
    try {
      const res = await apiFetch<{ user: NonNullable<typeof user> }>('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword: curPw, newPassword: newPw }),
      });
      setUser(res.user);
      setCurPw('');
      setNewPw('');
      pushToast({ title: 'Password Updated', message: 'Your permanent password is active.', variant: 'success' });
    } catch (err) {
      pushToast({ title: 'Password Update Error', message: formatActionableError(err), variant: 'error' });
    } finally {
      setPwSaving(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col bg-wood-texture text-stone-100">
      <Navbar />
      {user?.mustChangePassword && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <form
            onSubmit={handleForcedPasswordChange}
            className="w-full max-w-md space-y-3 rounded-2xl border border-amber-500/50 bg-[#1a0d06] p-6 text-xs shadow-2xl"
          >
            <h2 className="font-display text-xl font-bold text-amber-300">
              Change Temporary Password Required
            </h2>
            <p className="text-stone-300">
              For production security, replace your initial temporary credential before continuing.
            </p>
            <input
              type="password"
              required
              value={curPw}
              onChange={(e) => setCurPw(e.target.value)}
              placeholder="Current temporary password"
              className="w-full rounded-lg border border-stone-700 bg-black/50 px-3 py-2 text-sm text-white"
            />
            <input
              type="password"
              required
              minLength={10}
              value={newPw}
              onChange={(e) => setNewPw(e.target.value)}
              placeholder="New strong password (min 10 chars)"
              className="w-full rounded-lg border border-stone-700 bg-black/50 px-3 py-2 text-sm text-white"
            />
            <button
              type="submit"
              disabled={pwSaving}
              className="w-full rounded-lg bg-amber-500 py-2 font-bold text-stone-950 hover:bg-amber-400 disabled:opacity-50"
            >
              {pwSaving ? 'Updating...' : 'Set Permanent Password'}
            </button>
          </form>
        </div>
      )}
      {sessionNotice && (
        <div className="flex flex-wrap items-center justify-center gap-3 border-b border-red-500/40 bg-red-950/90 px-4 py-2 text-xs text-red-100">
          <span>{sessionNotice}</span>
          <Link
            to="/login"
            onClick={clearSessionNotice}
            className="rounded-lg bg-amber-400 px-2.5 py-1 font-bold text-stone-950 hover:bg-amber-300"
          >
            Sign In Again
          </Link>
        </div>
      )}
      <div className="flex-1">
        <Routes>
          <Route path="/" element={<ArenaPage />} />
          <Route path="/login" element={<LoginPage />} />
          <Route path="/register" element={<RegisterPage />} />
          <Route path="/history" element={<HistoryPage />} />
          <Route path="/profile" element={<ProfilePage />} />
          <Route path="/support" element={<SupportPage />} />

          <Route path="/admin" element={<AdminLayout />}>
            <Route index element={<AdminOverviewPage />} />
            <Route path="live" element={<AdminLiveMonitorPage />} />
            <Route path="game" element={<AdminGameControlPage />} />
            <Route path="users" element={<AdminUsersPage />} />
            <Route path="points" element={<AdminPointsPage />} />
            <Route path="ads" element={<AdminAdsPage />} />
            <Route path="settings" element={<AdminSettingsPage />} />
            <Route path="audit" element={<AdminAuditPage />} />
            <Route path="health" element={<AdminSystemHealthPage />} />
          </Route>
        </Routes>
      </div>
      <footer className="hidden border-t border-amber-500/20 bg-[#120804]/90 px-4 py-3 text-center text-[11px] text-stone-400 md:block">
        {settings?.footerContent ||
          'Free-to-Play Client Demonstration Platform • Virtual Demo Points Have No Monetary Value'}
      </footer>
    </div>
  );
};

export const App: React.FC = () => {
  return (
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <AuthProvider>
          <GameSyncProvider>
            <BrowserRouter>
              <AppShell />
            </BrowserRouter>
          </GameSyncProvider>
        </AuthProvider>
      </ToastProvider>
    </QueryClientProvider>
  );
};

export default App;
