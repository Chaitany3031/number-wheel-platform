import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Crown, LogIn, ShieldCheck } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';

export const LoginPage: React.FC = () => {
  const { login } = useAuth();
  const { pushToast } = useToast();
  const navigate = useNavigate();

  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const user = await login(identifier, password);
      pushToast({
        title: `Welcome, ${user.displayName}`,
        message: 'Connected to the synchronized server game room.',
        variant: 'success',
      });
      navigate(user.role === 'super_admin' ? '/admin' : '/');
    } catch (err) {
      pushToast({
        title: 'Sign In Failed',
        message: err instanceof Error ? err.message : 'Check credentials and try again',
        variant: 'error',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const quickFill = (id: string, pw: string) => {
    setIdentifier(id);
    setPassword(pw);
  };

  return (
    <div className="mx-auto my-8 max-w-md px-4 pb-24">
      <div className="rounded-2xl bg-[#1a0d06]/95 p-6 gold-border-panel">
        <div className="mb-5 text-center">
          <div className="mx-auto mb-2 flex h-12 w-12 items-center justify-center rounded-full border border-amber-400/60 bg-emerald-800/70">
            <Crown className="h-6 w-6 text-amber-300" />
          </div>
          <h2 className="font-display text-2xl font-bold gold-text-glow">Sign In</h2>
          <p className="mt-1 text-xs text-stone-400">
            Free-to-play multiplayer number wheel • No real money
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="mb-1 block text-xs font-semibold text-stone-300">
              Username or Email
            </label>
            <input
              type="text"
              required
              value={identifier}
              onChange={(e) => setIdentifier(e.target.value)}
              placeholder="player1 or player1@wheelplatform.demo"
              className="w-full rounded-xl border border-stone-700 bg-black/50 px-3.5 py-2.5 text-sm text-white outline-none focus:border-amber-400"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-stone-300">Password</label>
            <input
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              className="w-full rounded-xl border border-stone-700 bg-black/50 px-3.5 py-2.5 text-sm text-white outline-none focus:border-amber-400"
            />
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-emerald-600 to-emerald-500 py-2.5 text-sm font-bold text-white shadow-lg transition hover:from-emerald-500 hover:to-emerald-400 disabled:opacity-50"
          >
            <LogIn className="h-4 w-4" />
            {submitting ? 'Signing in...' : 'Sign In to Arena'}
          </button>
        </form>

        {/* Client Demo Quick-Fill Credentials (dev/staging only; disabled in production builds) */}
        {(!import.meta.env.PROD || import.meta.env.VITE_SHOW_DEMO_LOGIN === 'true') && (
          <div className="mt-5 rounded-xl border border-amber-500/25 bg-black/40 p-3">
            <div className="mb-2 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-amber-300">
              <ShieldCheck className="h-3.5 w-3.5" /> Demo Showcase Accounts
            </div>
            <div className="grid grid-cols-2 gap-2 text-xs">
              <button
                type="button"
                onClick={() => quickFill('player1', 'Player@123')}
                className="rounded-lg border border-stone-700 bg-stone-900/80 px-2.5 py-1.5 text-left hover:border-emerald-400"
              >
                <div className="font-semibold text-emerald-300">Demo Player 1</div>
                <div className="text-[10px] text-stone-400">player1 / Player@123</div>
              </button>
              <button
                type="button"
                onClick={() => quickFill('player2', 'Player@123')}
                className="rounded-lg border border-stone-700 bg-stone-900/80 px-2.5 py-1.5 text-left hover:border-emerald-400"
              >
                <div className="font-semibold text-emerald-300">Demo Player 2</div>
                <div className="text-[10px] text-stone-400">player2 / Player@123</div>
              </button>
              <button
                type="button"
                onClick={() => quickFill('admin@wheelplatform.demo', 'SuperAdmin@Demo2026!')}
                className="col-span-2 rounded-lg border border-amber-500/40 bg-amber-950/40 px-2.5 py-1.5 text-left hover:border-amber-300"
              >
                <div className="font-semibold text-amber-300">Super Admin</div>
                <div className="text-[10px] text-stone-400">
                  admin@wheelplatform.demo / SuperAdmin@Demo2026!
                </div>
              </button>
            </div>
          </div>
        )}

        <p className="mt-4 text-center text-xs text-stone-400">
          Need a new demo account?{' '}
          <Link to="/register" className="font-semibold text-amber-300 hover:underline">
            Create Free Account
          </Link>
        </p>
      </div>
    </div>
  );
};
