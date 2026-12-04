import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { History, ShieldCheck, Coins } from 'lucide-react';
import type { GameResultRecord, PlayerPrediction, PointTransaction } from '@wheel-platform/shared';
import { useAuth } from '../context/AuthContext';
import { useGameSync } from '../context/GameSyncContext';
import { apiFetch } from '../services/api';
import { FairnessModal } from '../features/game/FairnessModal';

export const HistoryPage: React.FC = () => {
  const { user } = useAuth();
  const { config } = useGameSync();
  const [tab, setTab] = useState<'rounds' | 'predictions' | 'transactions'>('rounds');
  const [selectedResult, setSelectedResult] = useState<GameResultRecord | null>(null);

  const roundsQuery = useQuery({
    queryKey: ['game-history'],
    queryFn: () => apiFetch<{ results: GameResultRecord[] }>('/api/game/history?limit=40'),
  });

  const predictionsQuery = useQuery({
    queryKey: ['my-predictions', user?.id],
    enabled: Boolean(user),
    queryFn: () => apiFetch<{ predictions: PlayerPrediction[] }>('/api/predictions/mine?limit=50'),
  });

  const txQuery = useQuery({
    queryKey: ['my-transactions', user?.id],
    enabled: Boolean(user),
    queryFn: () => apiFetch<{ transactions: PointTransaction[] }>('/api/wallet/transactions?limit=50'),
  });

  return (
    <div className="mx-auto max-w-6xl space-y-4 px-4 pb-24 pt-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 font-display text-2xl font-bold gold-text-glow">
            <History className="h-6 w-6 text-amber-400" />
            History & Fairness Ledger
          </h2>
          <p className="text-xs text-stone-400">
            Immutable round results, commit-reveal verification, and demo-point transactions
          </p>
        </div>

        <div className="flex gap-1.5 rounded-xl border border-amber-500/30 bg-[#180c06] p-1 text-xs font-semibold">
          <button
            onClick={() => setTab('rounds')}
            className={`rounded-lg px-3 py-1.5 ${
              tab === 'rounds' ? 'bg-amber-500 text-stone-950' : 'text-stone-300 hover:text-white'
            }`}
          >
            Winning Numbers
          </button>
          {user && (
            <>
              <button
                onClick={() => setTab('predictions')}
                className={`rounded-lg px-3 py-1.5 ${
                  tab === 'predictions' ? 'bg-amber-500 text-stone-950' : 'text-stone-300 hover:text-white'
                }`}
              >
                My Predictions
              </button>
              <button
                onClick={() => setTab('transactions')}
                className={`rounded-lg px-3 py-1.5 ${
                  tab === 'transactions' ? 'bg-amber-500 text-stone-950' : 'text-stone-300 hover:text-white'
                }`}
              >
                Point Ledger
              </button>
            </>
          )}
        </div>
      </div>

      {tab === 'rounds' && (
        <div className="overflow-x-auto rounded-2xl bg-[#180c06]/90 p-4 gold-border-panel">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-amber-500/20 text-stone-400">
              <tr>
                <th className="py-2.5 pr-3">Round</th>
                <th className="py-2.5 pr-3">Winner</th>
                <th className="py-2.5 pr-3">Mode</th>
                <th className="py-2.5 pr-3">Total Staked</th>
                <th className="py-2.5 pr-3">Commit Hash</th>
                <th className="py-2.5 text-right">Verify</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-800/70">
              {(roundsQuery.data?.results ?? []).map((r) => (
                <tr key={r.id} className="hover:bg-white/5">
                  <td className="py-2.5 pr-3 font-display font-bold text-amber-200">#{r.roundNumber}</td>
                  <td className="py-2.5 pr-3">
                    <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-emerald-600 font-display font-bold text-white">
                      {r.winningNumber}
                    </span>
                  </td>
                  <td className="py-2.5 pr-3">
                    {r.isManualDemo ? (
                      <span className="rounded bg-amber-500/20 px-2 py-0.5 text-[10px] font-bold text-amber-300">
                        MANUAL DEMO RESULT
                      </span>
                    ) : (
                      <span className="rounded bg-emerald-500/20 px-2 py-0.5 text-[10px] font-bold text-emerald-300">
                        CSPRNG RANDOM
                      </span>
                    )}
                  </td>
                  <td className="py-2.5 pr-3">{r.totalStaked.toLocaleString()} pts</td>
                  <td className="py-2.5 pr-3 font-mono text-[11px] text-stone-400">
                    {r.commitHash.slice(0, 16)}...
                  </td>
                  <td className="py-2.5 text-right">
                    <button
                      onClick={() => setSelectedResult(r)}
                      className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/40 bg-emerald-950/50 px-2.5 py-1 text-[11px] font-semibold text-emerald-300 hover:bg-emerald-900/60"
                    >
                      <ShieldCheck className="h-3.5 w-3.5" /> Verify
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'predictions' && user && (
        <div className="overflow-x-auto rounded-2xl bg-[#180c06]/90 p-4 gold-border-panel">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-amber-500/20 text-stone-400">
              <tr>
                <th className="py-2.5 pr-3">Round</th>
                <th className="py-2.5 pr-3">Number</th>
                <th className="py-2.5 pr-3">Points</th>
                <th className="py-2.5 pr-3">Status</th>
                <th className="py-2.5 text-right">Payout</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-800/70">
              {(predictionsQuery.data?.predictions ?? []).map((p) => (
                <tr key={p.id}>
                  <td className="py-2.5 pr-3 font-display font-bold">#{p.roundNumber ?? '—'}</td>
                  <td className="py-2.5 pr-3">
                    <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-emerald-700 font-bold text-white">
                      {p.selectedNumber}
                    </span>
                  </td>
                  <td className="py-2.5 pr-3">{p.pointsStaked} pts</td>
                  <td className="py-2.5 pr-3 font-semibold">{p.status}</td>
                  <td className="py-2.5 text-right font-bold text-emerald-300">
                    {p.payoutPoints > 0 ? `+${p.payoutPoints}` : '0'}
                  </td>
                </tr>
              ))}
              {predictionsQuery.data?.predictions.length === 0 && (
                <tr>
                  <td colSpan={5} className="py-6 text-center text-stone-400">
                    No predictions recorded yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'transactions' && user && (
        <div className="overflow-x-auto rounded-2xl bg-[#180c06]/90 p-4 gold-border-panel">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-amber-500/20 text-stone-400">
              <tr>
                <th className="py-2.5 pr-3">Type</th>
                <th className="py-2.5 pr-3">Delta</th>
                <th className="py-2.5 pr-3">Balance After</th>
                <th className="py-2.5 pr-3">Reason</th>
                <th className="py-2.5 text-right">Time</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-800/70">
              {(txQuery.data?.transactions ?? []).map((t) => (
                <tr key={t.id}>
                  <td className="py-2.5 pr-3 font-semibold text-amber-200">{t.txType}</td>
                  <td
                    className={`py-2.5 pr-3 font-bold ${
                      t.amount >= 0 ? 'text-emerald-400' : 'text-red-300'
                    }`}
                  >
                    {t.amount >= 0 ? `+${t.amount}` : t.amount}
                  </td>
                  <td className="py-2.5 pr-3">
                    <span className="inline-flex items-center gap-1">
                      <Coins className="h-3 w-3 text-amber-400" />
                      {t.balanceAfter.toLocaleString()}
                    </span>
                  </td>
                  <td className="py-2.5 pr-3 text-stone-300">{t.reason}</td>
                  <td className="py-2.5 text-right text-stone-400">
                    {new Date(t.createdAt).toLocaleString()}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <FairnessModal
        result={selectedResult}
        availableNumbers={config?.availableNumbers ?? [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]}
        onClose={() => setSelectedResult(null)}
      />
    </div>
  );
};
