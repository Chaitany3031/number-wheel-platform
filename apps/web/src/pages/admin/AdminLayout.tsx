import React from 'react';
import { Link, Navigate, Outlet, useLocation } from 'react-router-dom';
import {
  Activity,
  Coins,
  FileText,
  Gamepad2,
  HeartPulse,
  LayoutDashboard,
  Megaphone,
  Radio,
  Settings,
  ShieldAlert,
  Users,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';

const ADMIN_LINKS = [
  { to: '/admin', label: 'Overview', icon: LayoutDashboard },
  { to: '/admin/live', label: 'Live Monitor', icon: Radio },
  { to: '/admin/game', label: 'Game Control', icon: Gamepad2 },
  { to: '/admin/users', label: 'Users & Participation', icon: Users },
  { to: '/admin/points', label: 'Virtual Points', icon: Coins },
  { to: '/admin/ads', label: 'Advertisements', icon: Megaphone },
  { to: '/admin/settings', label: 'Platform Settings', icon: Settings },
  { to: '/admin/audit', label: 'Audit & Support', icon: FileText },
  { to: '/admin/health', label: 'System Health', icon: HeartPulse },
];

export const AdminLayout: React.FC = () => {
  const { user, loading } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <div className="p-10 text-center text-sm text-stone-400">Verifying admin privileges...</div>
    );
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  if (user.role !== 'super_admin') {
    return (
      <div className="mx-auto my-12 max-w-md rounded-2xl border border-red-500/40 bg-red-950/40 p-6 text-center">
        <ShieldAlert className="mx-auto h-10 w-10 text-red-400" />
        <h2 className="mt-3 font-display text-xl font-bold text-red-200">Access Denied</h2>
        <p className="mt-1 text-xs text-stone-300">
          This area is restricted to the Super Admin role.
        </p>
        <Link
          to="/"
          className="mt-4 inline-block rounded-xl bg-stone-800 px-4 py-2 text-xs font-semibold text-white"
        >
          Return to Game Arena
        </Link>
      </div>
    );
  }

  return (
    <div className="mx-auto flex max-w-7xl flex-col gap-5 px-3 pb-24 pt-5 sm:px-6 lg:flex-row">
      {/* Dark SaaS Sidebar */}
      <aside className="w-full shrink-0 rounded-2xl border border-stone-800 bg-slate-950/90 p-3 shadow-xl lg:w-60 lg:self-start">
        <div className="mb-3 flex items-center gap-2 border-b border-slate-800 px-2 pb-3">
          <Activity className="h-4 w-4 text-amber-400" />
          <div>
            <div className="text-xs font-bold uppercase tracking-wider text-slate-100">
              Super Admin
            </div>
            <div className="text-[10px] text-slate-400">Central Server Control</div>
          </div>
        </div>

        <nav className="flex gap-1 overflow-x-auto pb-1 lg:flex-col lg:overflow-visible lg:pb-0">
          {ADMIN_LINKS.map((item) => {
            const Icon = item.icon;
            const active =
              item.to === '/admin'
                ? location.pathname === '/admin'
                : location.pathname.startsWith(item.to);
            return (
              <Link
                key={item.to}
                to={item.to}
                className={`flex shrink-0 items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-semibold transition ${
                  active
                    ? 'bg-amber-500 text-slate-950 shadow'
                    : 'text-slate-300 hover:bg-slate-800/80 hover:text-white'
                }`}
              >
                <Icon className="h-4 w-4" />
                {item.label}
              </Link>
            );
          })}
        </nav>
      </aside>

      {/* Main Content */}
      <main className="min-w-0 flex-1">
        <Outlet />
      </main>
    </div>
  );
};
