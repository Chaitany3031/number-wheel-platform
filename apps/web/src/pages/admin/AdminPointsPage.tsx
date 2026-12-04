import React, { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Coins, RotateCcw, Save, Send } from 'lucide-react';
import type { PointTransaction } from '@wheel-platform/shared';
import { useGameSync } from '../../context/GameSyncContext';
import { useToast } from '../../context/ToastContext';
import { apiFetch } from '../../services/api';

export const AdminPointsPage: React.FC = () => {
  const { config } = useGameSync();
  const { pushToast } = useToast();
  const queryClient = useQueryClient();

  const [initialDemoPoints, setInitialDemoPoints] = useState(1000);
  const [registrationBonusPoints, setRegistrationBonusPoints] = useState(1000);
  const [dailyAllowancePoints, setDailyAllowancePoints] = useState(250);
  const [promotionalBonusPoints, setPromotionalBonusPoints] = useState(100);
  const [maxWalletCap, setMaxWalletCap] = useState(1000000);

  const [selectedUserIds, setSelectedUserIds] = useState<string[]>([]);
  const [bulkOp, setBulkOp] = useState<'credit' | 'debit'>('credit');
  const [bulkTxType, setBulkTxType] = useState<'ADMIN_CREDIT' | 'ADMIN_DEBIT' | 'PROMO_BONUS'>('PROMO_BONUS');
  const [bulkAmount, setBulkAmount] = useState(250);
  const [bulkReason, setBulkReason] = useState('Promotional free demo points');

  useEffect(() => {
    if (config) {
      setInitialDemoPoints(config.initialDemoPoints);
      setRegistrationBonusPoints(config.registrationBonusPoints);
      setDailyAllowancePoints(config.dailyAllowancePoints);
      setPromotionalBonusPoints(config.promotionalBonusPoints);
      setMaxWalletCap(config.maxWalletCap);
    }
  }, [config]);

  const usersQuery = useQuery({
    queryKey: ['admin-users-for-points'],
    queryFn: () =>
      apiFetch<{ users: Array<{ id: string; username: string; balance: number }> }>('/api/admin/users'),
  });

  const txQuery = useQuery({
    queryKey: ['admin-all-tx'],
    queryFn: () => apiFetch<{ transactions: PointTransaction[] }>('/api/admin/wallet/transactions?limit=80'),
  });

  const saveLimits = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/admin/game/config', {
        method: 'PUT',
        body: JSON.stringify({
          initialDemoPoints,
          registrationBonusPoints,
          dailyAllowancePoints,
          promotionalBonusPoints,
          maxWalletCap,
        }),
      });
      pushToast({ title: 'Demo Token Policy Saved', variant: 'success' });
    } catch (err) {
      pushToast({
        title: 'Save Failed',
        message: err instanceof Error ? err.message : 'Error',
        variant: 'error',
      });
    }
  };

  const handleBulkAdjust = async (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedUserIds.length === 0) {
      pushToast({ title: 'Select at least one user', variant: 'info' });
      return;
    }
    try {
      await apiFetch('/api/admin/wallet/adjust', {
        method: 'POST',
        body: JSON.stringify({
          userIds: selectedUserIds,
          operation: bulkOp,
          txType: bulkOp === 'debit' ? 'ADMIN_DEBIT' : bulkTxType,
          amount: bulkAmount,
          reason: bulkReason,
          idempotencyKey: crypto.randomUUID(),
        }),
      });
      setSelectedUserIds([]);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['admin-all-tx'] }),
        queryClient.invalidateQueries({ queryKey: ['admin-users-for-points'] }),
      ]);
      pushToast({
        title: 'Bulk Demo Points Applied',
        message: `Updated ${selectedUserIds.length} user wallet(s).`,
        variant: 'success',
      });
    } catch (err) {
      pushToast({
        title: 'Adjustment Failed',
        message: err instanceof Error ? err.message : 'Error',
        variant: 'error',
      });
    }
  };

  const handleReverseTx = async (tx: PointTransaction) => {
    const reason = window.prompt('Audit reason for reversing this transaction:', 'Correcting admin entry');
    if (!reason || reason.trim().length < 3) return;
    const reauthPassword = window.prompt('Enter Super Admin password to confirm reversal:');
    if (!reauthPassword) return;
    try {
      await apiFetch('/api/admin/wallet/reverse', {
        method: 'POST',
        body: JSON.stringify({ originalTxId: tx.id, reason, reauthPassword }),
      });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['admin-all-tx'] }),
        queryClient.invalidateQueries({ queryKey: ['admin-users-for-points'] }),
      ]);
      pushToast({
        title: 'Compensating Reversal Recorded',
        message: `Immutable REVERSAL entry created for ${tx.username}.`,
        variant: 'success',
      });
    } catch (err) {
      pushToast({
        title: 'Reversal Rejected',
        message: err instanceof Error ? err.message : 'Error',
        variant: 'error',
      });
    }
  };

  return (
    <div className="space-y-5">
      <div>
        <h2 className="font-display text-2xl font-bold text-white">Virtual Demo-Point System</h2>
        <p className="text-xs text-slate-400">
          Free-to-play virtual point policies, multi-user allocations, and immutable compensating reversals
        </p>
      </div>

      {/* Allowances Form */}
      <form
        onSubmit={saveLimits}
        className="space-y-3 rounded-2xl border border-slate-800 bg-slate-950/90 p-5"
      >
        <div className="flex items-center justify-between">
          <h3 className="font-display text-base font-bold text-white">Allowances & Caps</h3>
          <button
            type="submit"
            className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500 px-3.5 py-1.5 text-xs font-bold text-slate-950 hover:bg-amber-400"
          >
            <Save className="h-3.5 w-3.5" /> Save Limits
          </button>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
          {[
            ['Initial Demo Pts', initialDemoPoints, setInitialDemoPoints],
            ['Registration Bonus', registrationBonusPoints, setRegistrationBonusPoints],
            ['Daily Allowance', dailyAllowancePoints, setDailyAllowancePoints],
            ['Promo Preset', promotionalBonusPoints, setPromotionalBonusPoints],
            ['Max Wallet Cap', maxWalletCap, setMaxWalletCap],
          ].map(([label, val, setter]) => (
            <label key={String(label)} className="text-xs">
              <span className="mb-1 block text-slate-400">{String(label)}</span>
              <input
                type="number"
                value={Number(val)}
                onChange={(e) => (setter as React.Dispatch<React.SetStateAction<number>>)(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-sm text-white"
              />
            </label>
          ))}
        </div>
      </form>

      {/* Multi-User Allocation */}
      <form
        onSubmit={handleBulkAdjust}
        className="space-y-3 rounded-2xl border border-slate-800 bg-slate-950/90 p-5"
      >
        <h3 className="font-display text-base font-bold text-white">
          Allocate / Deduct Demo Points (Single or Multiple Users)
        </h3>
        <div className="flex flex-wrap gap-2">
          {(usersQuery.data?.users ?? []).map((u) => {
            const checked = selectedUserIds.includes(u.id);
            return (
              <button
                type="button"
                key={u.id}
                onClick={() =>
                  setSelectedUserIds((prev) =>
                    checked ? prev.filter((id) => id !== u.id) : [...prev, u.id]
                  )
                }
                className={`rounded-lg border px-2.5 py-1 text-xs font-semibold transition ${
                  checked
                    ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                    : 'border-slate-700 bg-slate-900 text-slate-300'
                }`}
              >
                {u.username} ({u.balance})
              </button>
            );
          })}
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
          <select
            value={bulkOp}
            onChange={(e) => setBulkOp(e.target.value as 'credit' | 'debit')}
            className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white"
          >
            <option value="credit">Issue (Credit)</option>
            <option value="debit">Deduct (Debit)</option>
          </select>

          <select
            value={bulkTxType}
            onChange={(e) =>
              setBulkTxType(e.target.value as 'ADMIN_CREDIT' | 'ADMIN_DEBIT' | 'PROMO_BONUS')
            }
            disabled={bulkOp === 'debit'}
            className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white"
          >
            <option value="PROMO_BONUS">Promotional Bonus</option>
            <option value="ADMIN_CREDIT">Admin Credit</option>
          </select>

          <input
            type="number"
            min={1}
            value={bulkAmount}
            onChange={(e) => setBulkAmount(Number(e.target.value))}
            className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white"
          />

          <input
            type="text"
            required
            minLength={3}
            value={bulkReason}
            onChange={(e) => setBulkReason(e.target.value)}
            placeholder="Mandatory reason"
            className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white"
          />
        </div>

        <button
          type="submit"
          className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-500"
        >
          <Send className="h-3.5 w-3.5" /> Execute Ledger Update
        </button>
      </form>

      {/* Platform Ledger */}
      <div className="overflow-x-auto rounded-2xl border border-slate-800 bg-slate-950/90 p-5">
        <h3 className="mb-3 flex items-center gap-2 font-display text-base font-bold text-white">
          <Coins className="h-4 w-4 text-amber-400" /> Immutable Virtual Point Ledger
        </h3>
        <table className="w-full text-left text-xs">
          <thead className="border-b border-slate-800 text-slate-400">
            <tr>
              <th className="py-2 pr-3">User</th>
              <th className="py-2 pr-3">Type</th>
              <th className="py-2 pr-3">Amount</th>
              <th className="py-2 pr-3">After</th>
              <th className="py-2 pr-3">Reason</th>
              <th className="py-2 text-right">Reverse</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/70">
            {(txQuery.data?.transactions ?? []).map((tx) => (
              <tr key={tx.id}>
                <td className="py-2 pr-3 font-semibold text-white">{tx.username}</td>
                <td className="py-2 pr-3 text-amber-300">{tx.txType}</td>
                <td className={`py-2 pr-3 font-bold ${tx.amount >= 0 ? 'text-emerald-400' : 'text-red-300'}`}>
                  {tx.amount >= 0 ? `+${tx.amount}` : tx.amount}
                </td>
                <td className="py-2 pr-3">{tx.balanceAfter.toLocaleString()}</td>
                <td className="py-2 pr-3 text-slate-300">{tx.reason}</td>
                <td className="py-2 text-right">
                  {tx.txType !== 'REVERSAL' && (
                    <button
                      onClick={() => void handleReverseTx(tx)}
                      className="inline-flex items-center gap-1 rounded border border-slate-700 px-2 py-0.5 text-[11px] text-slate-300 hover:border-amber-400 hover:text-amber-200"
                    >
                      <RotateCcw className="h-3 w-3" /> Reverse
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};
