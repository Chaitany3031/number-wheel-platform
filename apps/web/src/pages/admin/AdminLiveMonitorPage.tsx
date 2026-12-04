import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Bell,
  CheckCircle2,
  Megaphone,
  Radio,
  Send,
  ShieldBan,
  ShieldCheck,
  Users,
  Wifi,
  WifiOff,
} from 'lucide-react';
import type {
  LiveActivityEvent,
  PlayerPrediction,
  PublicGameRound,
  UserPresenceRecord,
} from '@wheel-platform/shared';
import { apiFetch, formatActionableError } from '../../services/api';
import { useGameSync } from '../../context/GameSyncContext';
import { useToast } from '../../context/ToastContext';

interface LiveMonitorResponse {
  serverNow: number;
  onlineCount: number;
  round: PublicGameRound | null;
  presences: UserPresenceRecord[];
  events: LiveActivityEvent[];
  roundPredictions: PlayerPrediction[];
  counts: {
    totalRegistered: number;
    online: number;
    stale: number;
    offline: number;
    activeParticipants: number;
  };
}

export const AdminLiveMonitorPage: React.FC = () => {
  const { presences: wsPresences, liveEvents: wsEvents, adminNotifications, clearAdminNotifications, round, remainingMs } =
    useGameSync();
  const { pushToast } = useToast();
  const queryClient = useQueryClient();

  const [filter, setFilter] = useState<'all' | 'online' | 'offline'>('all');
  const [annTitle, setAnnTitle] = useState('');
  const [annMessage, setAnnMessage] = useState('');

  const monitorQuery = useQuery({
    queryKey: ['admin-live-monitor'],
    queryFn: () => apiFetch<LiveMonitorResponse>('/api/admin/live-monitor'),
    refetchInterval: 4000,
  });

  const presences =
    wsPresences.length > 0 ? wsPresences : monitorQuery.data?.presences ?? [];
  const events = [...wsEvents, ...(monitorQuery.data?.events ?? [])]
    .filter((ev, idx, arr) => arr.findIndex((x) => x.id === ev.id) === idx)
    .slice(0, 60);

  const onlineCount = presences.filter((p) => p.onlineStatus === 'online').length;
  const staleCount = presences.filter((p) => p.onlineStatus === 'stale').length;
  const offlineCount = presences.filter((p) => p.onlineStatus === 'offline').length;
  const participantCount = presences.filter((p) => p.hasParticipatedCurrentRound).length;

  const filteredPresences = presences.filter((p) => {
    if (filter === 'online') return p.onlineStatus === 'online' || p.onlineStatus === 'stale';
    if (filter === 'offline') return p.onlineStatus === 'offline';
    return true;
  });

  const toggleParticipation = async (p: UserPresenceRecord) => {
    const next = !p.canParticipate;
    const reason = window.prompt(
      `Audit reason to ${next ? 'ALLOW' : 'PREVENT'} participation for ${p.username}:`,
      next ? 'Participation approved by admin' : 'Temporarily restricted by admin'
    );
    if (!reason || reason.trim().length < 3) return;
    try {
      await apiFetch(`/api/admin/users/${p.userId}/participation`, {
        method: 'PATCH',
        body: JSON.stringify({ canParticipate: next, reason }),
      });
      await queryClient.invalidateQueries({ queryKey: ['admin-live-monitor'] });
      pushToast({
        title: `Participation ${next ? 'Enabled' : 'Disabled'}`,
        message: `${p.username} updated immediately.`,
        variant: 'success',
      });
    } catch (err) {
      pushToast({
        title: 'Participation Update Error',
        message: formatActionableError(err),
        variant: 'error',
      });
    }
  };

  const handlePublishAnnouncement = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/admin/announcements', {
        method: 'POST',
        body: JSON.stringify({
          title: annTitle,
          message: annMessage,
          severity: 'info',
          isActive: true,
        }),
      });
      setAnnTitle('');
      setAnnMessage('');
      pushToast({
        title: 'Live Announcement Broadcasted',
        message: 'All connected clients received the announcement without refreshing.',
        variant: 'success',
      });
    } catch (err) {
      pushToast({
        title: 'Announcement Error',
        message: formatActionableError(err),
        variant: 'error',
      });
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 font-display text-2xl font-bold text-white">
            <Radio className="h-5 w-5 text-emerald-400 animate-pulse" />
            Live Server Monitor & Participation Control
          </h2>
          <p className="text-xs text-slate-400">
            Real-time presence across the single shared server • Round #{round?.roundNumber ?? '—'} •{' '}
            {round?.status ?? '—'} ({Math.ceil(remainingMs / 1000)}s)
          </p>
        </div>
      </div>

      {/* Live Counters */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        <div className="rounded-xl border border-slate-800 bg-slate-950/90 p-3">
          <div className="text-[11px] text-slate-400">Registered</div>
          <div className="mt-1 font-display text-2xl font-bold text-white">{presences.length}</div>
        </div>
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-950/25 p-3">
          <div className="text-[11px] text-emerald-300">Online Now</div>
          <div className="mt-1 font-display text-2xl font-bold text-emerald-400" data-testid="live-online-count">
            {onlineCount}
          </div>
        </div>
        <div className="rounded-xl border border-amber-500/30 bg-amber-950/25 p-3">
          <div className="text-[11px] text-amber-300">Stale / Reconnecting</div>
          <div className="mt-1 font-display text-2xl font-bold text-amber-300">{staleCount}</div>
        </div>
        <div className="rounded-xl border border-slate-800 bg-slate-950/90 p-3">
          <div className="text-[11px] text-slate-400">Offline</div>
          <div className="mt-1 font-display text-2xl font-bold text-slate-300">{offlineCount}</div>
        </div>
        <div className="rounded-xl border border-sky-500/30 bg-sky-950/25 p-3">
          <div className="text-[11px] text-sky-300">Round Participants</div>
          <div className="mt-1 font-display text-2xl font-bold text-sky-300">{participantCount}</div>
        </div>
      </div>

      {/* Quick Broadcast Announcement */}
      <form
        onSubmit={handlePublishAnnouncement}
        className="rounded-2xl border border-slate-800 bg-slate-950/90 p-4 text-xs"
      >
        <h3 className="mb-2.5 flex items-center gap-2 font-display text-sm font-bold text-white">
          <Megaphone className="h-4 w-4 text-amber-400" /> Broadcast Live Announcement to All Users
        </h3>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-4">
          <input
            type="text"
            required
            value={annTitle}
            onChange={(e) => setAnnTitle(e.target.value)}
            placeholder="Announcement title (e.g. New Round Opening)"
            className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-white"
          />
          <input
            type="text"
            required
            value={annMessage}
            onChange={(e) => setAnnMessage(e.target.value)}
            placeholder="Message delivered immediately to all connected devices"
            className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-white sm:col-span-2"
          />
          <button
            type="submit"
            data-testid="live-publish-announcement"
            className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-amber-500 px-3 py-2 font-bold text-slate-950 hover:bg-amber-400"
          >
            <Send className="h-3.5 w-3.5" /> Broadcast Now
          </button>
        </div>
      </form>

      {/* Live Presence Table */}
      <div className="rounded-2xl border border-slate-800 bg-slate-950/90 p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h3 className="flex items-center gap-2 font-display text-base font-bold text-white">
            <Users className="h-4 w-4 text-sky-400" /> User Presence & Participation Status
          </h3>
          <div className="flex gap-1.5 text-xs">
            {(['all', 'online', 'offline'] as const).map((f) => (
              <button
                key={f}
                onClick={() => setFilter(f)}
                className={`rounded-lg px-3 py-1 font-semibold capitalize ${
                  filter === f
                    ? 'bg-amber-500 text-slate-950'
                    : 'border border-slate-700 text-slate-300 hover:bg-slate-800'
                }`}
              >
                {f}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto text-xs">
          <table className="w-full text-left">
            <thead className="border-b border-slate-800 text-slate-400">
              <tr>
                <th className="py-2 pr-3">User</th>
                <th className="py-2 pr-3">Connection</th>
                <th className="py-2 pr-3">Room / Round</th>
                <th className="py-2 pr-3">Participation</th>
                <th className="py-2 pr-3">Last Active</th>
                <th className="py-2 text-right">Control</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {filteredPresences.map((p) => (
                <tr key={p.userId} data-testid={`presence-row-${p.username}`}>
                  <td className="py-2.5 pr-3">
                    <div className="font-bold text-white">{p.username}</div>
                    <div className="text-[10px] text-slate-400">
                      {p.displayName} • {p.role}
                    </div>
                  </td>
                  <td className="py-2.5 pr-3">
                    <span
                      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                        p.onlineStatus === 'online'
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : p.onlineStatus === 'stale'
                          ? 'bg-amber-500/20 text-amber-300'
                          : 'bg-slate-800 text-slate-400'
                      }`}
                    >
                      {p.onlineStatus === 'online' ? (
                        <Wifi className="h-3 w-3" />
                      ) : (
                        <WifiOff className="h-3 w-3" />
                      )}
                      {p.onlineStatus}
                    </span>
                  </td>
                  <td className="py-2.5 pr-3 text-slate-300">
                    {p.currentRoom} • #{p.currentRoundNumber ?? '—'}
                    {p.hasParticipatedCurrentRound && (
                      <span className="ml-1.5 inline-flex items-center gap-0.5 rounded bg-emerald-500/20 px-1.5 py-0.5 text-[10px] text-emerald-300">
                        <CheckCircle2 className="h-2.5 w-2.5" /> Active
                      </span>
                    )}
                  </td>
                  <td className="py-2.5 pr-3">
                    <span
                      className={`rounded px-2 py-0.5 text-[10px] font-bold ${
                        p.canParticipate
                          ? 'bg-emerald-500/15 text-emerald-300'
                          : 'bg-red-500/20 text-red-300'
                      }`}
                    >
                      {p.canParticipate ? 'ALLOWED' : 'BLOCKED'}
                    </span>
                  </td>
                  <td className="py-2.5 pr-3 text-slate-400">
                    {new Date(p.lastSeenAt).toLocaleTimeString()}
                  </td>
                  <td className="py-2.5 text-right">
                    {p.role !== 'super_admin' && (
                      <button
                        onClick={() => void toggleParticipation(p)}
                        data-testid={`toggle-participation-${p.username}`}
                        className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-semibold ${
                          p.canParticipate
                            ? 'border-red-500/40 bg-red-950/40 text-red-200 hover:bg-red-900/50'
                            : 'border-emerald-500/40 bg-emerald-950/40 text-emerald-200 hover:bg-emerald-900/50'
                        }`}
                      >
                        {p.canParticipate ? (
                          <>
                            <ShieldBan className="h-3 w-3" /> Prevent
                          </>
                        ) : (
                          <>
                            <ShieldCheck className="h-3 w-3" /> Allow
                          </>
                        )}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Live Notifications & Database Event Stream */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="rounded-2xl border border-slate-800 bg-slate-950/90 p-4 text-xs">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="flex items-center gap-2 font-display text-sm font-bold text-white">
              <Bell className="h-4 w-4 text-amber-400" /> Real-Time Admin Notifications
            </h3>
            {adminNotifications.length > 0 && (
              <button
                onClick={clearAdminNotifications}
                className="text-[11px] text-slate-400 hover:text-white"
              >
                Clear
              </button>
            )}
          </div>
          <div className="max-h-72 space-y-2 overflow-y-auto">
            {adminNotifications.map((n) => (
              <div key={n.id} className="rounded-xl border border-slate-800 bg-slate-900/70 p-2.5">
                <div className="flex items-center justify-between font-bold text-amber-200">
                  <span>{n.title}</span>
                  <span className="text-[10px] font-normal text-slate-400">
                    {new Date(n.createdAt).toLocaleTimeString()}
                  </span>
                </div>
                <p className="mt-0.5 text-slate-300">{n.message}</p>
              </div>
            ))}
            {adminNotifications.length === 0 && (
              <p className="text-slate-400">Listening for live server events...</p>
            )}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-800 bg-slate-950/90 p-4 text-xs">
          <h3 className="mb-3 font-display text-sm font-bold text-white">
            Persisted Activity Event Stream
          </h3>
          <div className="max-h-72 space-y-1.5 overflow-y-auto">
            {events.map((ev) => (
              <div
                key={ev.id}
                className="flex items-center justify-between gap-2 rounded-lg border border-slate-800/70 bg-slate-900/50 px-2.5 py-1.5"
              >
                <div className="min-w-0">
                  <span className="font-bold text-emerald-300">{ev.eventType}</span>
                  <span className="mx-1.5 text-slate-500">•</span>
                  <span className="text-slate-200">{ev.message}</span>
                </div>
                <span className="shrink-0 text-[10px] text-slate-400">
                  {new Date(ev.createdAt).toLocaleTimeString()}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
