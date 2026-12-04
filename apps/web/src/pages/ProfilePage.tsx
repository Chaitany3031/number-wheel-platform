import React from 'react';
import { Link } from 'react-router-dom';
import { Coins, Shield, User as UserIcon } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

export const ProfilePage: React.FC = () => {
  const { user, wallet } = useAuth();

  if (!user || !wallet) {
    return (
      <div className="mx-auto my-12 max-w-md rounded-2xl bg-[#180c06]/90 p-6 text-center gold-border-panel">
        <p className="text-sm text-stone-300">Please sign in to view your demo profile.</p>
        <Link
          to="/login"
          className="mt-3 inline-block rounded-xl bg-amber-500 px-4 py-2 text-xs font-bold text-stone-950"
        >
          Sign In
        </Link>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-3xl space-y-4 px-4 pb-24 pt-6">
      <div className="rounded-2xl bg-[#180c06]/90 p-6 gold-border-panel">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="flex h-12 w-12 items-center justify-center rounded-full border border-amber-400/50 bg-emerald-900/70">
              <UserIcon className="h-6 w-6 text-amber-300" />
            </div>
            <div>
              <h2 className="font-display text-xl font-bold text-white">{user.displayName}</h2>
              <p className="text-xs text-stone-400">
                @{user.username} • {user.email}
              </p>
            </div>
          </div>

          <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-500/40 bg-amber-500/15 px-3 py-1 text-xs font-bold uppercase text-amber-300">
            <Shield className="h-3.5 w-3.5" /> {user.role.replace('_', ' ')}
          </span>
        </div>

        <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-xl border border-stone-800 bg-black/40 p-3">
            <div className="text-[11px] text-stone-400">Balance</div>
            <div className="mt-1 flex items-center gap-1 font-display text-lg font-bold text-amber-300">
              <Coins className="h-4 w-4" />
              {wallet.balance.toLocaleString()}
            </div>
          </div>
          <div className="rounded-xl border border-stone-800 bg-black/40 p-3">
            <div className="text-[11px] text-stone-400">Total Issued</div>
            <div className="mt-1 font-display text-lg font-bold text-white">
              {wallet.totalIssued.toLocaleString()}
            </div>
          </div>
          <div className="rounded-xl border border-stone-800 bg-black/40 p-3">
            <div className="text-[11px] text-stone-400">Total Staked</div>
            <div className="mt-1 font-display text-lg font-bold text-white">
              {wallet.totalStaked.toLocaleString()}
            </div>
          </div>
          <div className="rounded-xl border border-stone-800 bg-black/40 p-3">
            <div className="text-[11px] text-stone-400">Total Won</div>
            <div className="mt-1 font-display text-lg font-bold text-emerald-400">
              {wallet.totalWon.toLocaleString()}
            </div>
          </div>
        </div>

        <div className="mt-5 rounded-xl border border-amber-500/25 bg-amber-950/25 p-3 text-xs text-amber-200/90">
          <strong>Free-to-Play Notice:</strong> Virtual demo points are strictly for demonstration
          purposes. They cannot be purchased, transferred, redeemed, or withdrawn for cash or prizes.
        </div>
      </div>
    </div>
  );
};
