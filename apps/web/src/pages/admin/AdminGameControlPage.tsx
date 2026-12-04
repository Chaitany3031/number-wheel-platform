import React, { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  FastForward,
  Pause,
  Play,
  Save,
  ShieldAlert,
  Square,
} from 'lucide-react';
import type { GameConfig, PlayerPrediction, PublicGameRound } from '@wheel-platform/shared';
import { useGameSync } from '../../context/GameSyncContext';
import { useToast } from '../../context/ToastContext';
import { apiFetch } from '../../services/api';

export const AdminGameControlPage: React.FC = () => {
  const { round, config, remainingMs } = useGameSync();
  const { pushToast } = useToast();
  const queryClient = useQueryClient();

  const [form, setForm] = useState<Partial<GameConfig>>({});
  const [manualNumber, setManualNumber] = useState<number>(7);
  const [manualReason, setManualReason] = useState('Client demo showcase of manual mode');
  const [reauthPassword, setReauthPassword] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (config) {
      setForm(config);
    }
  }, [config]);

  const activityQuery = useQuery({
    queryKey: ['admin-current-activity'],
    queryFn: () =>
      apiFetch<{
        round: PublicGameRound | null;
        predictions: PlayerPrediction[];
      }>('/api/admin/game/current-activity'),
    refetchInterval: 2500,
  });

  const handleEngineAction = async (
    action: 'start' | 'pause' | 'resume' | 'stop' | 'next_round'
  ) => {
    try {
      await apiFetch('/api/admin/game/control', {
        method: 'POST',
        body: JSON.stringify({ action }),
      });
      pushToast({
        title: `Engine Command: ${action.toUpperCase()}`,
        message: 'Broadcasted to all connected clients.',
        variant: 'success',
      });
      void queryClient.invalidateQueries({ queryKey: ['admin-current-activity'] });
    } catch (err) {
      pushToast({
        title: 'Control Failed',
        message: err instanceof Error ? err.message : 'Unable to execute command',
        variant: 'error',
      });
    }
  };

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await apiFetch('/api/admin/game/config', {
        method: 'PUT',
        body: JSON.stringify({
          gameTitle: form.gameTitle,
          availableNumbers: form.availableNumbers,
          roundDurationSec: Number(form.roundDurationSec),
          bettingDurationSec: Number(form.bettingDurationSec),
          bettingCloseBufferSec: Number(form.bettingCloseBufferSec),
          spinDurationSec: Number(form.spinDurationSec),
          resultDurationSec: Number(form.resultDurationSec),
          waitingDurationSec: Number(form.waitingDurationSec),
          minPoints: Number(form.minPoints),
          maxPoints: Number(form.maxPoints),
          defaultPoints: Number(form.defaultPoints),
          maxSelectionsPerRound: Number(form.maxSelectionsPerRound),
          allowMultipleNumbers: Boolean(form.allowMultipleNumbers),
          allowEditBeforeClose: Boolean(form.allowEditBeforeClose),
          autoNextRound: Boolean(form.autoNextRound),
          payoutMultiplier: Number(form.payoutMultiplier),
          resultMode: form.resultMode,
        }),
      });
      pushToast({
        title: 'Game Configuration Saved',
        message: 'All players synced with updated rules.',
        variant: 'success',
      });
    } catch (err) {
      pushToast({
        title: 'Save Failed',
        message: err instanceof Error ? err.message : 'Invalid configuration',
        variant: 'error',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleManualOverride = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!round) return;
    try {
      await apiFetch('/api/admin/game/manual-result', {
        method: 'POST',
        body: JSON.stringify({
          roundId: round.id,
          winningNumber: manualNumber,
          reason: manualReason,
          reauthPassword,
        }),
      });
      setReauthPassword('');
      pushToast({
        title: `Manual Demo Result Set (#${manualNumber})`,
        message: 'Round marked MANUAL DEMO RESULT and recorded in audit log.',
        variant: 'info',
      });
    } catch (err) {
      pushToast({
        title: 'Manual Override Rejected',
        message: err instanceof Error ? err.message : 'Unable to apply manual result',
        variant: 'error',
      });
    }
  };

  const toggleNumber = (num: number) => {
    const cur = form.availableNumbers ?? [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
    const next = cur.includes(num) ? cur.filter((n) => n !== num) : [...cur, num].sort((a, b) => a - b);
    if (next.length < 2) return;
    setForm((prev) => ({ ...prev, availableNumbers: next }));
  };

  return (
    <div className="space-y-5">
      {/* Live Engine Controls */}
      <div className="rounded-2xl border border-slate-800 bg-slate-950/90 p-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-xl font-bold text-white">Central Game Control</h2>
            <p className="text-xs text-slate-400">
              Round #{round?.roundNumber ?? '—'} • Phase:{' '}
              <span className="font-bold text-amber-300">{round?.status ?? '—'}</span> • Remaining:{' '}
              <span className="font-bold text-emerald-300">{Math.ceil(remainingMs / 1000)}s</span>
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              onClick={() => void handleEngineAction('start')}
              data-testid="admin-btn-start"
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-2 text-xs font-bold text-white hover:bg-emerald-500"
            >
              <Play className="h-3.5 w-3.5" /> Start
            </button>
            <button
              onClick={() => void handleEngineAction('pause')}
              data-testid="admin-btn-pause"
              className="inline-flex items-center gap-1.5 rounded-xl bg-amber-600 px-3 py-2 text-xs font-bold text-white hover:bg-amber-500"
            >
              <Pause className="h-3.5 w-3.5" /> Pause
            </button>
            <button
              onClick={() => void handleEngineAction('resume')}
              data-testid="admin-btn-resume"
              className="inline-flex items-center gap-1.5 rounded-xl bg-sky-600 px-3 py-2 text-xs font-bold text-white hover:bg-sky-500"
            >
              <Play className="h-3.5 w-3.5" /> Resume
            </button>
            <button
              onClick={() => void handleEngineAction('stop')}
              data-testid="admin-btn-stop"
              className="inline-flex items-center gap-1.5 rounded-xl bg-red-600 px-3 py-2 text-xs font-bold text-white hover:bg-red-500"
            >
              <Square className="h-3.5 w-3.5" /> Stop
            </button>
            <button
              onClick={() => void handleEngineAction('next_round')}
              data-testid="admin-btn-next"
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-bold text-white hover:bg-slate-700"
            >
              <FastForward className="h-3.5 w-3.5" /> Next Round
            </button>
          </div>
        </div>
      </div>

      {/* Rules & Timer Configuration */}
      <form
        onSubmit={handleSaveConfig}
        className="space-y-4 rounded-2xl border border-slate-800 bg-slate-950/90 p-5"
      >
        <div className="flex items-center justify-between">
          <h3 className="font-display text-lg font-bold text-white">Timer & Rules Configuration</h3>
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-amber-400 disabled:opacity-50"
          >
            <Save className="h-3.5 w-3.5" />
            {saving ? 'Saving...' : 'Save Configuration'}
          </button>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {[
            ['Betting (sec)', 'bettingDurationSec'],
            ['Close Buffer (sec)', 'bettingCloseBufferSec'],
            ['Spin (sec)', 'spinDurationSec'],
            ['Result (sec)', 'resultDurationSec'],
            ['Waiting (sec)', 'waitingDurationSec'],
            ['Round Target (sec)', 'roundDurationSec'],
            ['Min Points', 'minPoints'],
            ['Max Points', 'maxPoints'],
            ['Default Points', 'defaultPoints'],
            ['Max Picks/Round', 'maxSelectionsPerRound'],
            ['Payout Multiplier', 'payoutMultiplier'],
          ].map(([label, key]) => (
            <label key={key} className="block text-xs">
              <span className="mb-1 block text-slate-400">{label}</span>
              <input
                type="number"
                step={key === 'payoutMultiplier' ? '0.5' : '1'}
                value={Number((form as Record<string, unknown>)[key] ?? 0)}
                onChange={(e) => setForm((prev) => ({ ...prev, [key]: Number(e.target.value) }))}
                className="w-full rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-sm text-white"
              />
            </label>
          ))}
        </div>

        <div>
          <span className="mb-1.5 block text-xs text-slate-400">Available Numbers</span>
          <div className="flex flex-wrap gap-2">
            {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => {
              const active = (form.availableNumbers ?? []).includes(n);
              return (
                <button
                  type="button"
                  key={n}
                  onClick={() => toggleNumber(n)}
                  className={`h-9 w-9 rounded-full font-display text-sm font-bold transition ${
                    active
                      ? 'bg-emerald-600 text-white ring-2 ring-emerald-400'
                      : 'bg-slate-800 text-slate-500'
                  }`}
                >
                  {n}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex flex-wrap gap-5 pt-1 text-xs text-slate-300">
          {[
            ['allowMultipleNumbers', 'Allow Multiple Numbers'],
            ['allowEditBeforeClose', 'Allow Edit/Cancel Before Close'],
            ['autoNextRound', 'Auto-Create Next Round'],
          ].map(([key, label]) => (
            <label key={key} className="flex cursor-pointer items-center gap-2">
              <input
                type="checkbox"
                checked={Boolean((form as Record<string, unknown>)[key])}
                onChange={(e) => setForm((prev) => ({ ...prev, [key]: e.target.checked }))}
                className="h-4 w-4 accent-emerald-500"
              />
              {label}
            </label>
          ))}
        </div>
      </form>

      {/* Isolated Demo Sandbox Manual Result Mode (Mode B) */}
      <div className="rounded-2xl border-2 border-amber-500/40 bg-amber-950/20 p-5">
        <div className="flex items-start gap-2.5">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-400" />
          <div>
            <h3 className="font-display text-base font-bold text-amber-200">
              Mode B: Isolated Demo Manual Result Override (DEMO SANDBOX ONLY)
            </h3>
            <p className="mt-0.5 text-xs text-amber-100/80">
              {config?.demoSandboxEnabled
                ? 'Demo sandbox is active. Setting a manual outcome labels the round "MANUAL DEMO RESULT" to all players, disables fairness badge, and logs to the immutable audit trail.'
                : 'Disabled in production. Set DEMO_SANDBOX_MODE=true only in isolated client demo environments.'}
            </p>
          </div>
        </div>

        {config?.demoSandboxEnabled && (
          <form onSubmit={handleManualOverride} className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-4">
            <label className="text-xs">
              <span className="mb-1 block text-amber-200">Demo Winning Number</span>
              <select
                value={manualNumber}
                onChange={(e) => setManualNumber(Number(e.target.value))}
                className="w-full rounded-lg border border-amber-500/40 bg-slate-900 px-3 py-2 text-sm text-white"
              >
                {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => (
                  <option key={n} value={n}>
                    Number {n}
                  </option>
                ))}
              </select>
            </label>

            <label className="text-xs">
              <span className="mb-1 block text-amber-200">Audit Reason</span>
              <input
                type="text"
                required
                value={manualReason}
                onChange={(e) => setManualReason(e.target.value)}
                className="w-full rounded-lg border border-amber-500/40 bg-slate-900 px-3 py-2 text-sm text-white"
              />
            </label>

            <label className="text-xs">
              <span className="mb-1 block text-amber-200">Admin Re-auth Password</span>
              <input
                type="password"
                required
                value={reauthPassword}
                onChange={(e) => setReauthPassword(e.target.value)}
                placeholder="SuperAdmin password"
                className="w-full rounded-lg border border-amber-500/40 bg-slate-900 px-3 py-2 text-sm text-white"
              />
            </label>

            <div className="flex items-end">
              <button
                type="submit"
                className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-amber-500 px-3 py-2 text-xs font-bold text-slate-950 hover:bg-amber-400"
              >
                <ShieldAlert className="h-4 w-4" /> Set Manual Demo Result
              </button>
            </div>
          </form>
        )}
      </div>

      {/* Current Round Live Activity */}
      <div className="rounded-2xl border border-slate-800 bg-slate-950/90 p-5">
        <h3 className="mb-3 font-display text-base font-bold text-white">
          Current Round Activity (#{round?.roundNumber ?? '—'})
        </h3>
        <div className="overflow-x-auto text-xs">
          <table className="w-full text-left">
            <thead className="border-b border-slate-800 text-slate-400">
              <tr>
                <th className="py-2 pr-3">Player</th>
                <th className="py-2 pr-3">Number</th>
                <th className="py-2 pr-3">Demo Points</th>
                <th className="py-2">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {(activityQuery.data?.predictions ?? []).map((p) => (
                <tr key={p.id}>
                  <td className="py-2 pr-3 font-semibold text-white">{p.username ?? p.userId}</td>
                  <td className="py-2 pr-3 font-display font-bold text-emerald-400">
                    #{p.selectedNumber}
                  </td>
                  <td className="py-2 pr-3">{p.pointsStaked}</td>
                  <td className="py-2 text-slate-300">{p.status}</td>
                </tr>
              ))}
              {(activityQuery.data?.predictions ?? []).length === 0 && (
                <tr>
                  <td colSpan={4} className="py-4 text-center text-slate-400">
                    No active predictions in this round yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
