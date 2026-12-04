import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { UserPlus } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';

export const RegisterPage: React.FC = () => {
  const { register } = useAuth();
  const { pushToast } = useToast();
  const navigate = useNavigate();

  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const user = await register({ username, displayName, email, password });
      pushToast({
        title: `Account Created (${user.username})`,
        message: 'Initial free virtual demo points credited.',
        variant: 'success',
      });
      navigate('/');
    } catch (err) {
      pushToast({
        title: 'Registration Failed',
        message: err instanceof Error ? err.message : 'Unable to register',
        variant: 'error',
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto my-8 max-w-md px-4 pb-24">
      <div className="rounded-2xl bg-[#1a0d06]/95 p-6 gold-border-panel">
        <div className="mb-5 text-center">
          <h2 className="font-display text-2xl font-bold gold-text-glow">Create Demo Account</h2>
          <p className="mt-1 text-xs text-stone-400">
            Receive free virtual demo points immediately • No monetary value
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div>
            <label className="mb-1 block text-xs font-semibold text-stone-300">Username</label>
            <input
              type="text"
              required
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="demo_player5"
              className="w-full rounded-xl border border-stone-700 bg-black/50 px-3.5 py-2 text-sm text-white outline-none focus:border-amber-400"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-stone-300">Display Name</label>
            <input
              type="text"
              required
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder="Demo Player 5"
              className="w-full rounded-xl border border-stone-700 bg-black/50 px-3.5 py-2 text-sm text-white outline-none focus:border-amber-400"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-stone-300">Email</label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="player5@example.com"
              className="w-full rounded-xl border border-stone-700 bg-black/50 px-3.5 py-2 text-sm text-white outline-none focus:border-amber-400"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-stone-300">
              Password (min 8 chars)
            </label>
            <input
              type="password"
              required
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="StrongPass@123"
              className="w-full rounded-xl border border-stone-700 bg-black/50 px-3.5 py-2 text-sm text-white outline-none focus:border-amber-400"
            />
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-amber-500 to-amber-600 py-2.5 text-sm font-bold text-stone-950 shadow-lg transition hover:from-amber-400 hover:to-amber-500 disabled:opacity-50"
          >
            <UserPlus className="h-4 w-4" />
            {submitting ? 'Creating Account...' : 'Register Free Account'}
          </button>
        </form>

        <p className="mt-4 text-center text-xs text-stone-400">
          Already registered?{' '}
          <Link to="/login" className="font-semibold text-amber-300 hover:underline">
            Sign In
          </Link>
        </p>
      </div>
    </div>
  );
};
