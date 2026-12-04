import React from 'react';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ToastProvider } from './context/ToastContext';
import { AuthProvider } from './context/AuthContext';
import { GameSyncProvider, useGameSync } from './context/GameSyncContext';
import { Navbar } from './components/Navbar';
import { ArenaPage } from './pages/ArenaPage';
import { LoginPage } from './pages/LoginPage';
import { RegisterPage } from './pages/RegisterPage';
import { HistoryPage } from './pages/HistoryPage';
import { ProfilePage } from './pages/ProfilePage';
import { SupportPage } from './pages/SupportPage';
import { AdminLayout } from './pages/admin/AdminLayout';
import { AdminOverviewPage } from './pages/admin/AdminOverviewPage';
import { AdminGameControlPage } from './pages/admin/AdminGameControlPage';
import { AdminUsersPage } from './pages/admin/AdminUsersPage';
import { AdminPointsPage } from './pages/admin/AdminPointsPage';
import { AdminAdsPage } from './pages/admin/AdminAdsPage';
import { AdminSettingsPage } from './pages/admin/AdminSettingsPage';
import { AdminAuditPage } from './pages/admin/AdminAuditPage';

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

  return (
    <div className="flex min-h-screen flex-col bg-wood-texture text-stone-100">
      <Navbar />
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
            <Route path="game" element={<AdminGameControlPage />} />
            <Route path="users" element={<AdminUsersPage />} />
            <Route path="points" element={<AdminPointsPage />} />
            <Route path="ads" element={<AdminAdsPage />} />
            <Route path="settings" element={<AdminSettingsPage />} />
            <Route path="audit" element={<AdminAuditPage />} />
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
