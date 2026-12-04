import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Info,
  Lock,
  ShieldCheck,
  Sparkles,
  Trash2,
  Users,
} from 'lucide-react';
import type { GameResultRecord } from '@wheel-platform/shared';
import { useAuth } from '../context/AuthContext';
import { useGameSync } from '../context/GameSyncContext';
import { useToast } from '../context/ToastContext';
import { apiFetch, formatActionableError } from '../services/api';
import { NumberWheel } from '../features/game/NumberWheel';
import { FairnessModal } from '../features/game/FairnessModal';
import { AdSlot } from '../features/advertisements/AdSlot';

const CHIP_DENOMINATIONS = [
  { value: 1, bg: 'from-stone-200 to-stone-400 text-stone-900 border-stone-100' },
  { value: 5, bg: 'from-blue-400 to-blue-700 text-white border-blue-200' },
  { value: 10, bg: 'from-emerald-400 to-emerald-700 text-white border-emerald-200' },
  { value: 50, bg: 'from-purple-400 to-purple-700 text-white border-purple-200' },
  { value: 100, bg: 'from-red-500 to-red-800 text-white border-red-200' },
  { value: 500, bg: 'from-amber-400 to-amber-700 text-stone-950 border-amber-100' },
  { value: 1000, bg: 'from-cyan-400 to-cyan-700 text-stone-950 border-cyan-100' },
  { value: 5000, bg: 'from-pink-500 to-rose-800 text-white border-pink-200' },
];

const NUMBER_BAR_ORDER = [1, 2, 3, 4, 5, 6, 7, 8, 9, 0];

const PHASE_LABELS: Record<string, string> = {
  WAITING: 'NEXT ROUND SOON',
  BETTING_OPEN: 'PREDICTIONS OPEN',
  BETTING_CLOSED: 'PREDICTIONS LOCKED',
  SPINNING: 'WHEEL SPINNING',
  RESULT_DECLARED: 'RESULT DECLARED',
  ROUND_COMPLETED: 'ROUND COMPLETED',
  PAUSED: 'PAUSED BY ADMIN',
};

export const ArenaPage: React.FC = () => {
  const { user, wallet, setWallet } = useAuth();
  const {
    round,
    config,
    settings,
    announcements,
    advertisements,
    recentResults,
    myPredictions,
    lastRoundWinning,
    onlineCount,
    remainingMs,
    setMyPredictions,
  } = useGameSync();
  const { pushToast } = useToast();

  const [selectedChip, setSelectedChip] = useState<number>(10);
  const [submittingNumber, setSubmittingNumber] = useState<number | null>(null);
  const [verifyingResult, setVerifyingResult] = useState<GameResultRecord | null>(null);

  const availableChips = useMemo(() => {
    if (!config) return CHIP_DENOMINATIONS;
    const filtered = CHIP_DENOMINATIONS.filter(
      (c) => c.value >= config.minPoints && c.value <= config.maxPoints
    );
    return filtered.length > 0 ? filtered : CHIP_DENOMINATIONS.slice(0, 4);
  }, [config]);

  const effectiveChip = useMemo(() => {
    if (availableChips.some((c) => c.value === selectedChip)) return selectedChip;
    return config?.defaultPoints ?? availableChips[0]?.value ?? 10;
  }, [availableChips, selectedChip, config?.defaultPoints]);

  const totalBetCurrentRound = useMemo(
    () => myPredictions.filter((p) => p.status !== 'CANCELLED').reduce((acc, p) => acc + p.pointsStaked, 0),
    [myPredictions]
  );

  const predictionMap = useMemo(() => {
    const map = new Map<number, (typeof myPredictions)[number]>();
    for (const p of myPredictions) {
      if (p.status !== 'CANCELLED') {
        map.set(p.selectedNumber, p);
      }
    }
    return map;
  }, [myPredictions]);

  const secondsLeft = Math.ceil(remainingMs / 1000);
  const isBettingOpen = round?.status === 'BETTING_OPEN';
  const canUserParticipate = user ? user.canParticipate !== false : true;

  const handleNumberClick = async (num: number) => {
    if (!user) {
      pushToast({
        title: 'Sign in required',
        message: 'Sign in with a free demo account to submit predictions.',
        variant: 'info',
      });
      return;
    }
    if (!canUserParticipate) {
      pushToast({
        title: 'Participation Restricted',
        message: user.participationNote || 'Your participation is currently disabled by an administrator.',
        variant: 'error',
      });
      return;
    }
    if (!round || round.status !== 'BETTING_OPEN') {
      pushToast({
        title: 'Predictions Closed',
        message: 'Wait for the next round to open.',
        variant: 'error',
      });
      return;
    }

    const existing = predictionMap.get(num);
    const nextStake = existing ? existing.pointsStaked + effectiveChip : effectiveChip;

    setSubmittingNumber(num);
    try {
      const res = await apiFetch<{
        wallet: NonNullable<typeof wallet>;
        myPredictions: typeof myPredictions;
      }>('/api/predictions', {
        method: 'POST',
        body: JSON.stringify({
          roundId: round.id,
          selectedNumber: num,
          pointsStaked: nextStake,
          idempotencyKey: crypto.randomUUID(),
        }),
      });
      setWallet(res.wallet);
      setMyPredictions(res.myPredictions);
      pushToast({
        title: `Predicted #${num}`,
        message: `${nextStake} demo points placed on number ${num}.`,
        variant: 'success',
      });
    } catch (err) {
      pushToast({
        title: 'Prediction Rejected',
        message: formatActionableError(err),
        variant: 'error',
      });
    } finally {
      setSubmittingNumber(null);
    }
  };

  const handleClearPending = async () => {
    if (!user || !isBettingOpen || myPredictions.length === 0) return;
    try {
      for (const pred of myPredictions) {
        if (pred.status === 'PENDING') {
          const res = await apiFetch<{
            wallet: NonNullable<typeof wallet>;
            myPredictions: typeof myPredictions;
          }>(`/api/predictions/${pred.id}`, { method: 'DELETE' });
          setWallet(res.wallet);
          setMyPredictions(res.myPredictions);
        }
      }
      pushToast({
        title: 'Selections Cleared',
        message: 'Pending demo points returned to your balance.',
        variant: 'info',
      });
    } catch (err) {
      pushToast({
        title: 'Unable to Clear',
        message: err instanceof Error ? err.message : 'Editing is disabled or round closed',
        variant: 'error',
      });
    }
  };

  if (settings?.maintenanceMode && user?.role !== 'super_admin') {
    return (
      <div className="mx-auto my-16 max-w-lg rounded-2xl border border-amber-500/40 bg-[#1c0f08] p-8 text-center">
        <AlertTriangle className="mx-auto h-10 w-10 text-amber-400" />
        <h2 className="mt-3 font-display text-2xl font-bold text-amber-200">Platform Maintenance</h2>
        <p className="mt-2 text-sm text-stone-300">
          The administrator has temporarily enabled maintenance mode. Please check back shortly.
        </p>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-7xl space-y-4 px-3 pb-24 pt-4 sm:px-6 md:pb-10">
      {/* Header Ad Placement */}
      <AdSlot placement="header_banner" ads={advertisements} compact />

      {/* Live Announcements */}
      {announcements.length > 0 && (
        <div className="flex items-center gap-2.5 rounded-xl border border-emerald-500/30 bg-emerald-950/35 px-3.5 py-2 text-xs text-emerald-100">
          <Info className="h-4 w-4 shrink-0 text-emerald-400" />
          <p className="truncate">
            <span className="font-bold">{announcements[0].title}: </span>
            {announcements[0].message}
          </p>
        </div>
      )}

      {/* Manual Demo Warning Banner */}
      {round?.isManualDemo && (
        <div
          data-testid="manual-demo-banner"
          className="flex items-center justify-center gap-2 rounded-xl border-2 border-amber-400 bg-amber-950/80 px-4 py-2 text-center text-xs font-bold uppercase tracking-wider text-amber-200 shadow-lg"
        >
          <AlertTriangle className="h-4 w-4 text-amber-300" />
          MANUAL DEMO RESULT MODE ACTIVE — ISOLATED DEMO SANDBOX ONLY (NOT RANDOM)
        </div>
      )}

      {user && !canUserParticipate && (
        <div
          data-testid="participation-blocked-banner"
          className="flex items-center justify-center gap-2 rounded-xl border border-red-500/50 bg-red-950/75 px-4 py-2 text-center text-xs font-semibold text-red-200"
        >
          <Lock className="h-4 w-4 text-red-300" />
          Participation is disabled for your account{user.participationNote ? `: ${user.participationNote}` : '.'}
        </div>
      )}

      {/* Above Game Ad Placement */}
      <AdSlot placement="above_game" ads={advertisements} compact />

      {/* Main 3-Column Casino Arena */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 lg:items-center">
        {/* LEFT PANEL: Chips + Balance/Bet/Winning */}
        <section className="order-2 space-y-4 rounded-2xl bg-[#180c06]/85 p-4 gold-border-panel lg:order-1 lg:col-span-3">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-xs font-bold uppercase tracking-widest text-amber-300">
              Select Demo Points
            </h2>
            {config?.allowEditBeforeClose && myPredictions.length > 0 && isBettingOpen && (
              <button
                onClick={handleClearPending}
                className="inline-flex items-center gap-1 rounded-lg border border-red-500/40 bg-red-950/60 px-2 py-1 text-[11px] font-semibold text-red-200 hover:bg-red-900/70"
              >
                <Trash2 className="h-3 w-3" /> Clear
              </button>
            )}
          </div>

          {/* Chip Grid */}
          <div className="grid grid-cols-4 gap-2 sm:grid-cols-8 lg:grid-cols-3">
            {availableChips.map((chip) => {
              const active = effectiveChip === chip.value;
              return (
                <button
                  key={chip.value}
                  onClick={() => setSelectedChip(chip.value)}
                  data-testid={`chip-${chip.value}`}
                  className={`relative mx-auto flex h-12 w-12 items-center justify-center rounded-full border-2 border-dashed bg-gradient-to-b font-display text-xs font-bold shadow-lg transition-transform ${
                    chip.bg
                  } ${
                    active
                      ? 'scale-110 ring-2 ring-amber-300 ring-offset-2 ring-offset-[#180c06]'
                      : 'opacity-85 hover:scale-105 hover:opacity-100'
                  }`}
                >
                  {chip.value}
                </button>
              );
            })}
          </div>

          {/* Stat Boxes (BALANCE / TOTAL BET / WINNING) */}
          <div className="grid grid-cols-3 gap-2 pt-1 lg:grid-cols-1">
            <div className="rounded-xl border border-amber-500/40 bg-gradient-to-b from-[#3d0a0a] to-[#230505] px-3 py-2 text-center">
              <div className="font-display text-base font-bold text-amber-200 sm:text-lg" data-testid="player-balance">
                {wallet ? wallet.balance.toLocaleString() : '—'}
              </div>
              <div className="text-[10px] font-semibold uppercase tracking-widest text-amber-400/80">
                BALANCE
              </div>
            </div>

            <div className="rounded-xl border border-amber-500/40 bg-gradient-to-b from-[#3d0a0a] to-[#230505] px-3 py-2 text-center">
              <div className="font-display text-base font-bold text-white sm:text-lg" data-testid="total-bet">
                {totalBetCurrentRound.toLocaleString()}
              </div>
              <div className="text-[10px] font-semibold uppercase tracking-widest text-amber-400/80">
                TOTAL BET
              </div>
            </div>

            <div className="rounded-xl border border-amber-400/60 bg-gradient-to-b from-[#4c1d05] to-[#290e02] px-3 py-2 text-center">
              <div className="font-display text-base font-bold text-emerald-300 sm:text-lg">
                {lastRoundWinning.toLocaleString()}
              </div>
              <div className="text-[10px] font-semibold uppercase tracking-widest text-amber-300">
                WINNING
              </div>
            </div>
          </div>

          {!user && (
            <div className="rounded-xl border border-amber-500/30 bg-amber-950/30 p-3 text-center text-xs text-amber-200">
              <p className="font-semibold">Spectator Mode</p>
              <p className="mt-0.5 text-[11px] opacity-80">
                Watching live synchronized server wheel. Sign in to place free demo predictions.
              </p>
              <Link
                to="/login"
                className="mt-2 inline-block rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-bold text-stone-950 hover:bg-amber-400"
              >
                Sign In / Register
              </Link>
            </div>
          )}
        </section>

        {/* CENTER PANEL: Spinning 0-9 Wheel */}
        <section className="order-1 flex flex-col items-center justify-center lg:order-2 lg:col-span-6">
          {/* Status Pill */}
          <div className="mb-2 flex flex-wrap items-center justify-center gap-2">
            <span
              data-testid="round-phase-badge"
              className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1 font-display text-xs font-bold tracking-wider ${
                isBettingOpen
                  ? 'border-emerald-400/60 bg-emerald-950/70 text-emerald-300'
                  : round?.status === 'PAUSED'
                  ? 'border-red-400/60 bg-red-950/70 text-red-200'
                  : 'border-amber-400/60 bg-amber-950/70 text-amber-200'
              }`}
            >
              {isBettingOpen ? (
                <Sparkles className="h-3.5 w-3.5" />
              ) : (
                <Lock className="h-3.5 w-3.5" />
              )}
              {PHASE_LABELS[round?.status ?? 'WAITING'] ?? round?.status}
            </span>
            <span className="rounded-full border border-stone-700 bg-black/45 px-3 py-1 text-xs text-stone-300" data-testid="round-number">
              Round #{round?.roundNumber ?? '—'}
            </span>
          </div>

          <NumberWheel
            status={round?.status}
            winningNumber={round?.winningNumber}
            spinDurationSec={config?.spinDurationSec ?? 6}
            isManualDemo={round?.isManualDemo}
            roundNumber={round?.roundNumber}
          />

          {/* Commit Hash Pill */}
          {round?.commitHash && (
            <div className="mt-3 flex items-center gap-1.5 rounded-full border border-stone-700/80 bg-black/50 px-3 py-1 font-mono text-[10px] text-stone-300">
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
              <span>Commit: {round.commitHash.slice(0, 18)}...</span>
            </div>
          )}
        </section>

        {/* RIGHT PANEL: Countdown Timer, Last 10 Data, Disclaimer, Sidebar Ad */}
        <section className="order-3 space-y-3 rounded-2xl bg-[#180c06]/85 p-4 gold-border-panel lg:col-span-3">
          {/* Glowing Circular Countdown Timer */}
          <div className="flex items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-stone-400">
                <Clock className="h-3.5 w-3.5 text-amber-400" />
                Server Countdown
              </div>
              <div className="mt-1 flex items-center gap-1.5 text-xs text-stone-300">
                <Users className="h-3.5 w-3.5 text-emerald-400" />
                <span>{onlineCount} active</span>
                <span>•</span>
                <span>{round?.totalPredictionsCount ?? 0} picks</span>
              </div>
              <div className="mt-1 text-[11px] text-amber-300/90">
                Payout: {config?.payoutMultiplier ?? 9}x Demo Pts
              </div>
            </div>

            <div
              data-testid="countdown-timer"
              className={`flex h-20 w-20 shrink-0 flex-col items-center justify-center rounded-full border-4 shadow-[0_0_25px_rgba(245,158,66,0.45)] ${
                secondsLeft <= 5 && isBettingOpen
                  ? 'border-red-400 bg-gradient-to-b from-red-600 to-red-900'
                  : 'border-amber-300 bg-gradient-to-b from-amber-500 to-orange-700'
              }`}
            >
              <span className="font-display text-2xl font-bold leading-none text-white">
                {round?.status === 'PAUSED' ? 'PAUSE' : `${secondsLeft}s`}
              </span>
              <span className="mt-0.5 text-[9px] font-bold uppercase tracking-widest text-amber-100">
                TIMER
              </span>
            </div>
          </div>

          {/* Last 10 Data */}
          <div className="rounded-xl border border-amber-500/25 bg-black/45 p-3">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-amber-300">
                Last 10 Data
              </span>
              <span className="text-[10px] text-stone-400">Click to verify</span>
            </div>
            <div className="grid grid-cols-5 gap-1.5" data-testid="last-10-results">
              {recentResults.slice(0, 10).map((item) => (
                <button
                  key={item.id}
                  onClick={() => setVerifyingResult(item)}
                  title={`Round #${item.roundNumber} — Click to verify fairness`}
                  className={`flex h-8 items-center justify-center rounded-lg border font-display text-sm font-bold transition hover:scale-105 ${
                    item.isManualDemo
                      ? 'border-amber-400/70 bg-amber-900/50 text-amber-200'
                      : 'border-emerald-500/50 bg-emerald-900/60 text-white'
                  }`}
                >
                  {item.winningNumber}
                </button>
              ))}
            </div>
          </div>

          {/* Amusement / Legal Notice matching Reference Video */}
          <div className="rounded-xl border border-stone-700 bg-black/60 px-3 py-2 text-center text-[10px] font-bold uppercase tracking-wider text-stone-300">
            FOR AMUSEMENT ONLY • NO CASH VALUE
          </div>

          <AdSlot placement="sidebar" ads={advertisements} compact />
        </section>
      </div>

      {/* BOTTOM NUMBER SELECTION BAR (1 2 3 4 5 6 7 8 9 0) */}
      <section className="rounded-2xl bg-[#180c06]/90 p-3.5 gold-border-panel sm:p-4">
        <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-display font-bold uppercase tracking-wider text-amber-300">
            Pick Your Number ({effectiveChip} pts per tap)
          </span>
          <span className="text-stone-400">
            Limits: {config?.minPoints ?? 1}–{config?.maxPoints ?? 5000} pts • Max{' '}
            {config?.maxSelectionsPerRound ?? 5} numbers/round
          </span>
        </div>

        <div className="grid grid-cols-5 gap-2.5 sm:grid-cols-10">
          {NUMBER_BAR_ORDER.map((num) => {
            const enabled = config?.availableNumbers.includes(num) ?? true;
            const placed = predictionMap.get(num);
            const busy = submittingNumber === num;
            return (
              <button
                key={num}
                disabled={!enabled || !isBettingOpen || !canUserParticipate || busy}
                onClick={() => void handleNumberClick(num)}
                data-testid={`number-btn-${num}`}
                className={`group relative flex h-14 flex-col items-center justify-center rounded-full border-2 font-display text-xl font-bold shadow-lg transition-all sm:h-16 ${
                  placed
                    ? 'border-amber-300 bg-gradient-to-b from-emerald-400 to-emerald-700 text-white ring-2 ring-amber-400/70'
                    : enabled && isBettingOpen
                    ? 'border-emerald-300/70 bg-gradient-to-b from-emerald-500 to-emerald-800 text-white hover:-translate-y-0.5 hover:border-amber-300 active:scale-95'
                    : 'cursor-not-allowed border-stone-700 bg-stone-800/70 text-stone-500 opacity-60'
                }`}
              >
                <span>{num}</span>
                {placed && (
                  <span className=" -mt-0.5 rounded-full bg-amber-400 px-1.5 py-0.2 text-[10px] font-extrabold text-stone-950 shadow">
                    {placed.pointsStaked}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </section>

      {/* Current Predictions & Between-Results Ad */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="rounded-2xl bg-[#180c06]/85 p-4 gold-border-panel lg:col-span-7">
          <h3 className="font-display text-sm font-bold uppercase tracking-wider text-amber-300">
            Your Active Round Predictions
          </h3>
          {myPredictions.length === 0 ? (
            <p className="mt-2 text-xs text-stone-400">
              No demo predictions submitted in Round #{round?.roundNumber ?? '—'} yet.
            </p>
          ) : (
            <div className="mt-3 flex flex-wrap gap-2">
              {myPredictions.map((p) => (
                <div
                  key={p.id}
                  className="flex items-center gap-2 rounded-xl border border-amber-500/30 bg-black/45 px-3 py-1.5 text-xs"
                >
                  <span className="flex h-6 w-6 items-center justify-center rounded-full bg-emerald-600 font-display font-bold text-white">
                    {p.selectedNumber}
                  </span>
                  <span className="font-semibold text-amber-200">{p.pointsStaked} pts</span>
                  {p.status === 'WON' && (
                    <span className="inline-flex items-center gap-1 font-bold text-emerald-400">
                      <CheckCircle2 className="h-3.5 w-3.5" /> +{p.payoutPoints}
                    </span>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="space-y-3 lg:col-span-5">
          <AdSlot placement="between_results" ads={advertisements} />
          <div className="md:hidden">
            <AdSlot placement="mobile_ad" ads={advertisements} compact />
          </div>
        </div>
      </div>

      {/* Below Game Ad */}
      <AdSlot placement="below_game" ads={advertisements} />

      <FairnessModal
        result={verifyingResult}
        availableNumbers={config?.availableNumbers ?? [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]}
        onClose={() => setVerifyingResult(null)}
      />
    </div>
  );
};
