import React from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { FileText, MessageSquare } from 'lucide-react';
import type { AuditLogEntry, SupportTicket } from '@wheel-platform/shared';
import { apiFetch } from '../../services/api';
import { useToast } from '../../context/ToastContext';

export const AdminAuditPage: React.FC = () => {
  const { pushToast } = useToast();
  const queryClient = useQueryClient();

  const logsQuery = useQuery({
    queryKey: ['admin-audit-logs'],
    queryFn: () => apiFetch<{ logs: AuditLogEntry[] }>('/api/admin/audit-logs?limit=100'),
  });

  const ticketsQuery = useQuery({
    queryKey: ['admin-support-tickets'],
    queryFn: () => apiFetch<{ tickets: SupportTicket[] }>('/api/admin/support-tickets'),
  });

  const handleResolve = async (t: SupportTicket) => {
    const reply = window.prompt('Reply to player:', 'Thank you — resolved in admin console.');
    if (reply === null) return;
    await apiFetch(`/api/admin/support-tickets/${t.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ status: 'RESOLVED', adminReply: reply }),
    });
    await queryClient.invalidateQueries({ queryKey: ['admin-support-tickets'] });
    pushToast({ title: 'Ticket Marked Resolved', variant: 'success' });
  };

  return (
    <div className="space-y-5">
      <div className="rounded-2xl border border-slate-800 bg-slate-950/90 p-5">
        <h2 className="mb-3 flex items-center gap-2 font-display text-xl font-bold text-white">
          <FileText className="h-5 w-5 text-amber-400" /> Immutable Admin Audit Log
        </h2>
        <div className="overflow-x-auto text-xs">
          <table className="w-full text-left">
            <thead className="border-b border-slate-800 text-slate-400">
              <tr>
                <th className="py-2 pr-3">Action</th>
                <th className="py-2 pr-3">Admin</th>
                <th className="py-2 pr-3">Target</th>
                <th className="py-2 pr-3">Diff (Prev → New)</th>
                <th className="py-2 pr-3">Reason / Req ID</th>
                <th className="py-2 text-right">Timestamp</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {(logsQuery.data?.logs ?? []).map((l) => (
                <tr key={l.id}>
                  <td className="py-2 pr-3 font-bold text-amber-300">
                    {l.action}
                    {!l.success && <span className="ml-1 text-red-400">(FAILED)</span>}
                  </td>
                  <td className="py-2 pr-3 text-white">{l.adminUsername}</td>
                  <td className="py-2 pr-3 text-slate-300">
                    {l.targetType}
                    {l.targetId ? ` (${l.targetId.slice(0, 8)})` : ''}
                  </td>
                  <td className="py-2 pr-3 font-mono text-[10px] text-slate-300">
                    {l.previousValue || l.newValue
                      ? `${JSON.stringify(l.previousValue ?? {})} → ${JSON.stringify(l.newValue ?? {})}`
                      : '—'}
                  </td>
                  <td className="py-2 pr-3 text-slate-300">
                    <div>{l.reason}</div>
                    {l.requestId && (
                      <div className="font-mono text-[10px] text-slate-500">req:{l.requestId.slice(0, 8)}</div>
                    )}
                  </td>
                  <td className="py-2 text-right text-slate-400">
                    {new Date(l.createdAt).toLocaleString()}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="rounded-2xl border border-slate-800 bg-slate-950/90 p-5">
        <h3 className="mb-3 flex items-center gap-2 font-display text-lg font-bold text-white">
          <MessageSquare className="h-5 w-5 text-emerald-400" /> Support Tickets
        </h3>
        <div className="space-y-2.5 text-xs">
          {(ticketsQuery.data?.tickets ?? []).map((t) => (
            <div key={t.id} className="rounded-xl border border-slate-800 bg-slate-900/60 p-3">
              <div className="flex items-center justify-between">
                <span className="font-bold text-white">
                  {t.subject} <span className="text-slate-400">({t.username})</span>
                </span>
                <div className="flex items-center gap-2">
                  <span className="rounded bg-amber-500/20 px-2 py-0.5 text-[10px] font-bold text-amber-300">
                    {t.status}
                  </span>
                  {t.status !== 'RESOLVED' && (
                    <button
                      onClick={() => void handleResolve(t)}
                      className="rounded bg-emerald-600 px-2.5 py-0.5 text-[10px] font-bold text-white"
                    >
                      Reply & Resolve
                    </button>
                  )}
                </div>
              </div>
              <p className="mt-1 text-slate-300">{t.message}</p>
            </div>
          ))}
          {(ticketsQuery.data?.tickets ?? []).length === 0 && (
            <p className="text-xs text-slate-400">No support tickets found.</p>
          )}
        </div>
      </div>
    </div>
  );
};
