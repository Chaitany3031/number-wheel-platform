import React, { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  Coins,
  Crown,
  Gift,
  History,
  HelpCircle,
  LogIn,
  LogOut,
  Menu,
  Shield,
  Sparkles,
  User,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useGameSync } from '../context/GameSyncContext';
import { apiFetch } from '../services/api';
import { useToast } from '../context/ToastContext';

export const Navbar: React.FC = () => {
  const { user, wallet, logout, setWallet } = useAuth();
  const { settings, connected, onlineCount } = useGameSync();
  const { pushToast } = useToast();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [claiming, setClaiming] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();

  const handleDailyClaim = async () => {
    setClaiming(true);
    try {
      const res = await apiFetch<{ wallet: typeof wallet; granted: number }>('/api/wallet/claim-daily', {
        method: 'POST',
      });
      setWallet(res.wallet);
      pushToast({
        title: `Claimed +${res.granted} Free Demo Points`,
        message: 'Added to your virtual demo wallet.',
        variant: 'success',
      });
    } catch (err) {
      pushToast({
        title: 'Daily Bonus Notice',
        message: err instanceof Error ? err.message : 'Unable to claim right now',
        variant: 'info',
      });
    } finally {
      setClaiming(false);
    }
  };

  const navLinks = [
    { to: '/', label: 'Arena', icon: Sparkles },
    { to: '/history', label: 'History', icon: History },
    { to: '/support', label: 'Support', icon: HelpCircle },
    { to: '/profile', label: 'Profile', icon: User },
  ];

  return (
    <>
      {/* Top Compliance / Announcement Ticker */}
      <div className="border-b border-amber-500/25 bg-[#120804] px-3 py-1.5 text-center text-[11px] font-semibold tracking-wide text-amber-200/90">
        {settings?.announcementBanner ||
          'FOR AMUSEMENT ONLY • NO CASH VALUE • FREE-TO-PLAY VIRTUAL DEMO POINTS ONLY'}
      </div>

      <header className="sticky top-0 z-40 border-b border-amber-500/30 bg-[#1a0d06]/95 backdrop-blur-md">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-3 py-2.5 sm:px-6">
          {/* Brand + Live Indicator */}
          <div className="flex items-center gap-3">
            <Link to="/" className="flex items-center gap-2.5">
              {settings?.platformLogoUrl ? (
                <img
                  src={settings.platformLogoUrl}
                  alt={settings.platformName}
                  className="h-9 w-9 rounded-full border border-amber-400/60 object-cover"
                />
              ) : (
                <div className="flex h-9 w-9 items-center justify-center rounded-full border border-amber-400/70 bg-gradient-to-br from-emerald-600 to-emerald-900 shadow-lg">
                  <Crown className="h-4 w-4 text-amber-300" />
                </div>
              )}
              <div>
                <h1 className="font-display text-base font-bold tracking-wide gold-text-glow sm:text-lg">
                  {settings?.gameTitle || 'FUN TARGET TIMER'}
                </h1>
                <div className="flex items-center gap-2 text-[10px] text-stone-400">
                  <span className="inline-flex items-center gap-1">
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        connected ? 'bg-emerald-400 animate-pulse' : 'bg-amber-400 animate-pulse'
                      }`}
                    />
                    {connected ? 'LIVE SYNC' : 'HTTP SYNC'}
                  </span>
                  <span>•</span>
                  <span>{onlineCount} online</span>
                </div>
              </div>
            </Link>
          </div>

          {/* Desktop Nav */}
          <nav className="hidden items-center gap-1 md:flex">
            {navLinks.map((item) => {
              const Icon = item.icon;
              const active = location.pathname === item.to;
              return (
                <Link
                  key={item.to}
                  to={item.to}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                    active
                      ? 'bg-amber-500/20 text-amber-300'
                      : 'text-stone-300 hover:bg-stone-800/70 hover:text-white'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {item.label}
                </Link>
              );
            })}

            {user?.role === 'super_admin' && (
              <Link
                to="/admin"
                className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-bold transition ${
                  location.pathname.startsWith('/admin')
                    ? 'border-amber-400 bg-amber-500/25 text-amber-200'
                    : 'border-amber-500/40 bg-amber-500/10 text-amber-300 hover:bg-amber-500/20'
                }`}
              >
                <Shield className="h-3.5 w-3.5" />
                Admin Panel
              </Link>
            )}
          </nav>

          {/* Right Wallet & Auth Actions */}
          <div className="flex items-center gap-2">
            {user && wallet ? (
              <>
                <div className="flex items-center gap-1.5 rounded-full border border-amber-500/40 bg-black/50 px-3 py-1 text-xs">
                  <Coins className="h-3.5 w-3.5 text-amber-400" />
                  <span className="font-display font-bold text-amber-200">
                    {wallet.balance.toLocaleString()}
                  </span>
                  <span className="hidden text-[10px] text-stone-400 sm:inline">PTS</span>
                </div>
                <button
                  onClick={handleDailyClaim}
                  disabled={claiming}
                  title="Claim Daily Free Demo Points"
                  className="hidden items-center gap-1 rounded-lg border border-emerald-500/40 bg-emerald-600/20 px-2.5 py-1.5 text-xs font-semibold text-emerald-200 transition hover:bg-emerald-600/35 disabled:opacity-50 sm:inline-flex"
                >
                  <Gift className="h-3.5 w-3.5" />
                  Daily
                </button>
                <button
                  onClick={() => {
                    void logout().then(() => navigate('/login'));
                  }}
                  title="Logout"
                  className="hidden rounded-lg border border-stone-700 bg-stone-900/70 p-1.5 text-stone-300 hover:text-white md:inline-flex"
                >
                  <LogOut className="h-4 w-4" />
                </button>
              </>
            ) : (
              <div className="flex items-center gap-2">
                <Link
                  to="/login"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/50 bg-amber-500/15 px-3 py-1.5 text-xs font-semibold text-amber-200 hover:bg-amber-500/25"
                >
                  <LogIn className="h-3.5 w-3.5" />
                  Sign In
                </Link>
              </div>
            )}

            <button
              onClick={() => setMobileOpen((v) => !v)}
              aria-label="Toggle Menu"
              className="rounded-lg border border-stone-700 p-1.5 text-stone-200 md:hidden"
            >
              {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          </div>
        </div>

        {/* Mobile Drawer */}
        {mobileOpen && (
          <div className="border-t border-amber-500/20 bg-[#180c05] px-4 py-3 md:hidden">
            <div className="flex flex-col gap-1.5">
              {navLinks.map((item) => {
                const Icon = item.icon;
                return (
                  <Link
                    key={item.to}
                    to={item.to}
                    onClick={() => setMobileOpen(false)}
                    className="flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium text-stone-200 hover:bg-stone-800/70"
                  >
                    <Icon className="h-4 w-4 text-amber-400" />
                    {item.label}
                  </Link>
                );
              })}
              {user && (
                <button
                  onClick={() => {
                    setMobileOpen(false);
                    void handleDailyClaim();
                  }}
                  className="flex items-center gap-2 rounded-lg px-3 py-2 text-left text-sm font-medium text-emerald-300 hover:bg-stone-800/70"
                >
                  <Gift className="h-4 w-4" />
                  Claim Daily Demo Points
                </button>
              )}
              {user?.role === 'super_admin' && (
                <Link
                  to="/admin"
                  onClick={() => setMobileOpen(false)}
                  className="flex items-center gap-2 rounded-lg bg-amber-500/15 px-3 py-2 text-sm font-bold text-amber-300"
                >
                  <Shield className="h-4 w-4" />
                  Super Admin Dashboard
                </Link>
              )}
              {user && (
                <button
                  onClick={() => {
                    setMobileOpen(false);
                    void logout().then(() => navigate('/login'));
                  }}
                  className="flex items-center gap-2 rounded-lg px-3 py-2 text-left text-sm font-medium text-red-300 hover:bg-stone-800/70"
                >
                  <LogOut className="h-4 w-4" />
                  Sign Out ({user.username})
                </button>
              )}
            </div>
          </div>
        )}
      </header>

      {/* Mobile Bottom Navigation */}
      <nav className="fixed bottom-0 left-0 right-0 z-40 flex items-center justify-around border-t border-amber-500/25 bg-[#160a04]/95 py-1.5 backdrop-blur-md md:hidden">
        {navLinks.map((item) => {
          const Icon = item.icon;
          const active = location.pathname === item.to;
          return (
            <Link
              key={item.to}
              to={item.to}
              className={`flex flex-col items-center gap-0.5 px-3 py-1 text-[10px] font-semibold ${
                active ? 'text-amber-300' : 'text-stone-400'
              }`}
            >
              <Icon className="h-4 w-4" />
              {item.label}
            </Link>
          );
        })}
        {user?.role === 'super_admin' && (
          <Link
            to="/admin"
            className={`flex flex-col items-center gap-0.5 px-3 py-1 text-[10px] font-semibold ${
              location.pathname.startsWith('/admin') ? 'text-amber-300' : 'text-stone-400'
            }`}
          >
            <Shield className="h-4 w-4" />
            Admin
          </Link>
        )}
      </nav>
    </>
  );
};
