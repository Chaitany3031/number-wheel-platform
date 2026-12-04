import React from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  AreaChart,
  Area,
  CartesianGrid,
} from 'recharts';
import { Users, Radio, Gamepad2, Coins, Megaphone, Activity } from 'lucide-react';
import type { AuditLogEntry } from '@wheel-platform/shared';
import { apiFetch } from '../../services/api';
import { useGameSync } from '../../context/GameSyncContext';

interface OverviewResponse {
  totalUsers: number;
  activeUsers: number;
  onlinePlayers: number;
  totalRounds: number;
  totalDemoPointsIssued: number;
  totalDemoPointsInCirculation: number;
  totalPredictionsSubmitted: number;
  adsSummary: { total: number; active: number };
  numberFrequency: Array<{ number: number; count: number }>;
  recentRoundsChart: Array<{
    roundNumber: number;
    winningNumber: number;
    totalStaked: number;
    totalPayout: number;
  }>;
  recentAuditLogs: AuditLogEntry[];
}

export const AdminOverviewPage: React.FC = () => {
  const { round, remainingMs, onlineCount } = useGameSync();

  const { data, isLoading } = useQuery({
    queryKey: ['admin-overview'],
    queryFn: () => apiFetch<OverviewResponse>('/api/admin/overview'),
    refetchInterval: 5000,
  });

  if (isLoading || !data) {
    return <div className="p-6 text-sm text-slate-400">Loading platform overview...</div>;
  }

  const cards = [
    {
      label: 'Registered / Active Users',
      value: `${data.totalUsers} / ${data.activeUsers}`,
      icon: Users,
      accent: 'text-sky-400',
    },
    {
      label: 'Online Connections',
      value: String(onlineCount),
      icon: Radio,
      accent: 'text-emerald-400',
    },
    {
      label: 'Current Round & Timer',
      value: `#${round?.roundNumber ?? '—'} • ${Math.ceil(remainingMs / 1000)}s`,
      sub: round?.status,
      icon: Gamepad2,
      accent: 'text-amber-400',
    },
    {
      label: 'Demo Points Circulating',
      value: data.totalDemoPointsInCirculation.toLocaleString(),
      sub: `Issued: ${data.totalDemoPointsIssued.toLocaleString()}`,
      icon: Coins,
      accent: 'text-yellow-300',
    },
    {
      label: 'Total Rounds / Picks',
      value: `${data.totalRounds} / ${data.totalPredictionsSubmitted}`,
      icon: Activity,
      accent: 'text-purple-400',
    },
    {
      label: 'Advertisements Active',
      value: `${data.adsSummary.active} / ${data.adsSummary.total}`,
      icon: Megaphone,
      accent: 'text-rose-400',
    },
  ];

  return (
    <div className="space-y-5">
      <div>
        <h2 className="font-display text-2xl font-bold text-white">Platform Overview</h2>
        <p className="text-xs text-slate-400">
          Real-time server metrics, virtual demo-point circulation, and administrative activity
        </p>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {cards.map((c) => {
          const Icon = c.icon;
          return (
            <div
              key={c.label}
              className="rounded-2xl border border-slate-800 bg-slate-950/85 p-4 shadow-lg"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-400">{c.label}</span>
                <Icon className={`h-4 w-4 ${c.accent}`} />
              </div>
              <div className="mt-2 font-display text-2xl font-bold text-white">{c.value}</div>
              {c.sub && <div className="mt-0.5 text-[11px] text-slate-400">{c.sub}</div>}
            </div>
          );
        })}
      </div>

      {/* Charts */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <div className="rounded-2xl border border-slate-800 bg-slate-950/85 p-4">
          <h3 className="mb-3 text-xs font-bold uppercase tracking-wider text-slate-300">
            Winning Number Distribution (0–9)
          </h3>
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.numberFrequency}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                <XAxis dataKey="number" stroke="#94a3b8" fontSize={12} />
                <YAxis stroke="#94a3b8" fontSize={12} allowDecimals={false} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#0f172a',
                    borderColor: '#334155',
                    fontSize: '12px',
                  }}
                />
                <Bar dataKey="count" fill="#22c55e" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-800 bg-slate-950/85 p-4">
          <h3 className="mb-3 text-xs font-bold uppercase tracking-wider text-slate-300">
            Recent Rounds Demo Points (Staked vs Payout)
          </h3>
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={data.recentRoundsChart}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                <XAxis dataKey="roundNumber" stroke="#94a3b8" fontSize={12} />
                <YAxis stroke="#94a3b8" fontSize={12} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#0f172a',
                    borderColor: '#334155',
                    fontSize: '12px',
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="totalStaked"
                  stroke="#f59e0b"
                  fill="#f59e0b33"
                  name="Staked"
                />
                <Area
                  type="monotone"
                  dataKey="totalPayout"
                  stroke="#10b981"
                  fill="#10b98133"
                  name="Payout"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Recent Audit Feed */}
      <div className="rounded-2xl border border-slate-800 bg-slate-950/85 p-4">
        <h3 className="mb-3 text-xs font-bold uppercase tracking-wider text-slate-300">
          Recent Administrative Activities
        </h3>
        <div className="space-y-2 text-xs">
          {data.recentAuditLogs.map((log) => (
            <div
              key={log.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-800/80 bg-slate-900/50 px-3 py-2"
            >
              <div>
                <span className="font-bold text-amber-300">{log.action}</span>
                <span className="mx-1.5 text-slate-500">•</span>
                <span className="text-slate-300">{log.reason || log.targetType}</span>
              </div>
              <span className="text-[11px] text-slate-400">
                by {log.adminUsername} • {new Date(log.createdAt).toLocaleString()}
              </span>
            </div>
          ))}
          {data.recentAuditLogs.length === 0 && (
            <p className="text-slate-400">No administrative actions logged yet.</p>
          )}
        </div>
      </div>
    </div>
  );
};
