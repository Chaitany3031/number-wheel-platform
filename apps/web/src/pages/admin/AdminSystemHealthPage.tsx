import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Activity, AlertCircle, CheckCircle2, Database, RefreshCw, Server, Shield } from 'lucide-react';
import type { SystemHealthSnapshot } from '@wheel-platform/shared';
import { apiFetch } from '../../services/api';

export const AdminSystemHealthPage: React.FC = () => {
  const [diagnosticMode, setDiagnosticMode] = useState(false);

  const healthQuery = useQuery({
    queryKey: ['admin-system-health'],
    queryFn: () => apiFetch<SystemHealthSnapshot>('/api/admin/system-health'),
    refetchInterval: 5000,
  });

  const data = healthQuery.data;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 font-display text-2xl font-bold text-white">
            <Activity className="h-5 w-5 text-emerald-400" />
            System Health & Error Diagnostics
          </h2>
          <p className="text-xs text-slate-400">
            Live backend, database, auth, WebSocket, and redacted error telemetry
          </p>
        </div>

        <div className="flex items-center gap-2">
          <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-slate-200">
            <input
              type="checkbox"
              checked={diagnosticMode}
              onChange={(e) => setDiagnosticMode(e.target.checked)}
              className="accent-amber-500"
            />
            Diagnostic Stack View
          </label>
          <button
            onClick={() => void healthQuery.refetch()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-slate-200 hover:bg-slate-800"
          >
            <RefreshCw className="h-3.5 w-3.5" /> Refresh
          </button>
        </div>
      </div>

      {data && (
        <>
          {/* Service Status Cards */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {[
              { label: 'Backend Server', ok: data.backendAvailable, sub: `Uptime: ${data.uptimeSec}s`, icon: Server },
              { label: 'Database Connectivity', ok: data.databaseConnected, sub: data.environment, icon: Database },
              { label: 'Authentication Service', ok: data.authServiceStatus === 'healthy', sub: `Refresh fails: ${data.counters.authRefreshFailures}`, icon: Shield },
              { label: 'Realtime WebSocket Hub', ok: data.realtimeStatus === 'healthy', sub: `${data.activeWsConnections} sockets • ${data.onlineUsersCount} online`, icon: Activity },
            ].map((s) => {
              const Icon = s.icon;
              return (
                <div
                  key={s.label}
                  className="rounded-2xl border border-slate-800 bg-slate-950/90 p-4"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs text-slate-400">{s.label}</span>
                    <Icon className="h-4 w-4 text-sky-400" />
                  </div>
                  <div className="mt-2 flex items-center gap-2 font-display text-lg font-bold">
                    {s.ok ? (
                      <span className="inline-flex items-center gap-1 text-emerald-400">
                        <CheckCircle2 className="h-4 w-4" /> Healthy
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-red-400">
                        <AlertCircle className="h-4 w-4" /> Degraded
                      </span>
                    )}
                  </div>
                  <div className="mt-0.5 text-[11px] text-slate-400">{s.sub}</div>
                </div>
              );
            })}
          </div>

          {/* Failure & Recovery Counters */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            {[
              ['Failed API Requests', data.counters.failedApiRequests],
              ['Failed DB Ops', data.counters.failedDbOperations],
              ['Auth Refresh Fails', data.counters.authRefreshFailures],
              ['WS Reconnects', data.counters.wsReconnects],
              ['Round Transition Fails', data.counters.roundTransitionFailures],
            ].map(([label, val]) => (
              <div key={String(label)} className="rounded-xl border border-slate-800 bg-slate-950/90 p-3">
                <div className="text-[11px] text-slate-400">{String(label)}</div>
                <div className="mt-1 font-display text-xl font-bold text-amber-200">{Number(val)}</div>
              </div>
            ))}
          </div>

          {/* Redacted Application Error Log */}
          <div className="rounded-2xl border border-slate-800 bg-slate-950/90 p-4">
            <h3 className="mb-3 font-display text-base font-bold text-white">
              Centralized Application Error & Recovery Logs (Secrets Redacted)
            </h3>
            <div className="overflow-x-auto text-xs">
              <table className="w-full text-left">
                <thead className="border-b border-slate-800 text-slate-400">
                  <tr>
                    <th className="py-2 pr-3">Severity</th>
                    <th className="py-2 pr-3">Code</th>
                    <th className="py-2 pr-3">Component / Op</th>
                    <th className="py-2 pr-3">Message</th>
                    <th className="py-2 pr-3">Recovery</th>
                    <th className="py-2 text-right">Time</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {data.recentErrors.map((log) => (
                    <React.Fragment key={log.id}>
                      <tr>
                        <td className="py-2 pr-3 uppercase">
                          <span
                            className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                              log.severity === 'error' || log.severity === 'critical'
                                ? 'bg-red-500/20 text-red-300'
                                : 'bg-amber-500/20 text-amber-300'
                            }`}
                          >
                            {log.severity}
                          </span>
                        </td>
                        <td className="py-2 pr-3 font-mono text-amber-200">{log.errorCode}</td>
                        <td className="py-2 pr-3 text-slate-300">
                          {log.component} ({log.operation})
                        </td>
                        <td className="py-2 pr-3 text-slate-200">{log.message}</td>
                        <td className="py-2 pr-3 text-emerald-300">{log.recoveryStatus}</td>
                        <td className="py-2 text-right text-slate-400">
                          {new Date(log.timestamp).toLocaleString()}
                        </td>
                      </tr>
                      {diagnosticMode && log.stackTrace && (
                        <tr>
                          <td colSpan={6} className="bg-black/60 p-2 font-mono text-[10px] text-slate-400">
                            RequestId: {log.requestId || '—'} | User: {log.userId || 'anon'}
                            <pre className="mt-1 whitespace-pre-wrap">{log.stackTrace}</pre>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  ))}
                  {data.recentErrors.length === 0 && (
                    <tr>
                      <td colSpan={6} className="py-6 text-center text-slate-400">
                        Zero application errors recorded.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
};
