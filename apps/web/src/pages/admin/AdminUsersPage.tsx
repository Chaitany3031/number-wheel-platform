import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Ban, CheckCircle, Eye, KeyRound, Search, Coins, X } from 'lucide-react';
import { apiFetch } from '../../services/api';
import { useToast } from '../../context/ToastContext';

interface AdminUserRow {
  id: string;
  username: string;
  displayName: string;
  email: string;
  status: 'active' | 'suspended';
  role: 'player' | 'super_admin';
  balance: number;
  activeSessions: number;
  lastLoginAt: string | null;
  createdAt: string;
}

export const AdminUsersPage: React.FC = () => {
  const { pushToast } = useToast();
  const queryClient = useQueryClient();

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [selectedUserId, setSelectedUserId] = useState<string | null>(null);

  const usersQuery = useQuery({
    queryKey: ['admin-users', search, statusFilter],
    queryFn: () =>
      apiFetch<{ users: AdminUserRow[] }>(
        `/api/admin/users?search=${encodeURIComponent(search)}&status=${statusFilter}`
      ),
  });

  const detailQuery = useQuery({
    queryKey: ['admin-user-detail', selectedUserId],
    enabled: Boolean(selectedUserId),
    queryFn: () =>
      apiFetch<{
        user: AdminUserRow;
        sessions: Array<{
          id: string;
          ip_address: string | null;
          user_agent: string | null;
          is_revoked: number;
          created_at: string;
        }>;
        transactions: Array<{ id: string; txType: string; amount: number; reason: string; createdAt: string }>;
      }>(`/api/admin/users/${selectedUserId}`),
  });

  const handleToggleStatus = async (u: AdminUserRow) => {
    const nextStatus = u.status === 'active' ? 'suspended' : 'active';
    const reason = window.prompt(
      `Enter audit reason to mark ${u.username} as ${nextStatus}:`,
      nextStatus === 'suspended' ? 'Suspicious activity review' : 'Account cleared'
    );
    if (!reason || reason.trim().length < 3) return;
    try {
      await apiFetch(`/api/admin/users/${u.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus, reason }),
      });
      await queryClient.invalidateQueries({ queryKey: ['admin-users'] });
      pushToast({ title: `User ${nextStatus}`, message: u.username, variant: 'success' });
    } catch (err) {
      pushToast({
        title: 'Status Update Failed',
        message: err instanceof Error ? err.message : 'Error',
        variant: 'error',
      });
    }
  };

  const handleRevokeSessions = async (u: AdminUserRow) => {
    try {
      const res = await apiFetch<{ revokedCount: number }>(
        `/api/admin/users/${u.id}/revoke-sessions`,
        { method: 'POST' }
      );
      await queryClient.invalidateQueries({ queryKey: ['admin-users'] });
      pushToast({
        title: 'Sessions Revoked',
        message: `${res.revokedCount} session(s) terminated for ${u.username}.`,
        variant: 'info',
      });
    } catch (err) {
      pushToast({
        title: 'Revoke Failed',
        message: err instanceof Error ? err.message : 'Error',
        variant: 'error',
      });
    }
  };

  const handleQuickAdjust = async (u: AdminUserRow, op: 'credit' | 'debit') => {
    const amountStr = window.prompt(`Demo points to ${op} for ${u.username}:`, '500');
    if (!amountStr) return;
    const amount = Number(amountStr);
    if (!Number.isInteger(amount) || amount <= 0) return;
    const reason = window.prompt('Mandatory audit reason:', `Admin ${op} adjustment`);
    if (!reason || reason.trim().length < 3) return;

    try {
      await apiFetch('/api/admin/wallet/adjust', {
        method: 'POST',
        body: JSON.stringify({
          userIds: [u.id],
          operation: op,
          txType: op === 'credit' ? 'ADMIN_CREDIT' : 'ADMIN_DEBIT',
          amount,
          reason,
          idempotencyKey: crypto.randomUUID(),
        }),
      });
      await queryClient.invalidateQueries({ queryKey: ['admin-users'] });
      pushToast({ title: `Points ${op}ed`, message: `${amount} pts for ${u.username}`, variant: 'success' });
    } catch (err) {
      pushToast({
        title: 'Adjustment Failed',
        message: err instanceof Error ? err.message : 'Error',
        variant: 'error',
      });
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-2xl font-bold text-white">User Management</h2>
          <p className="text-xs text-slate-400">
            Search accounts, inspect sessions, suspend/reactivate, and issue demo points
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <div className="relative">
            <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search username or email..."
              className="rounded-xl border border-slate-700 bg-slate-950 py-1.5 pl-8 pr-3 text-xs text-white outline-none focus:border-amber-400"
            />
          </div>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-white"
          >
            <option value="all">All Statuses</option>
            <option value="active">Active</option>
            <option value="suspended">Suspended</option>
          </select>
        </div>
      </div>

      <div className="overflow-x-auto rounded-2xl border border-slate-800 bg-slate-950/90 p-4">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-slate-800 text-slate-400">
            <tr>
              <th className="py-2.5 pr-3">User</th>
              <th className="py-2.5 pr-3">Role</th>
              <th className="py-2.5 pr-3">Status</th>
              <th className="py-2.5 pr-3">Demo Balance</th>
              <th className="py-2.5 pr-3">Sessions</th>
              <th className="py-2.5 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/70">
            {(usersQuery.data?.users ?? []).map((u) => (
              <tr key={u.id} className="hover:bg-slate-900/50">
                <td className="py-2.5 pr-3">
                  <div className="font-bold text-white">{u.username}</div>
                  <div className="text-[11px] text-slate-400">{u.email}</div>
                </td>
                <td className="py-2.5 pr-3 uppercase text-amber-300">{u.role}</td>
                <td className="py-2.5 pr-3">
                  <span
                    className={`rounded px-2 py-0.5 text-[10px] font-bold uppercase ${
                      u.status === 'active'
                        ? 'bg-emerald-500/20 text-emerald-300'
                        : 'bg-red-500/20 text-red-300'
                    }`}
                  >
                    {u.status}
                  </span>
                </td>
                <td className="py-2.5 pr-3 font-display font-bold text-amber-200">
                  {u.balance.toLocaleString()}
                </td>
                <td className="py-2.5 pr-3">{u.activeSessions}</td>
                <td className="py-2.5 text-right">
                  <div className="inline-flex flex-wrap justify-end gap-1.5">
                    <button
                      onClick={() => setSelectedUserId(u.id)}
                      className="rounded-lg border border-slate-700 px-2 py-1 text-[11px] text-slate-200 hover:bg-slate-800"
                      title="Inspect User"
                    >
                      <Eye className="h-3.5 w-3.5" />
                    </button>
                    <button
                      onClick={() => void handleQuickAdjust(u, 'credit')}
                      className="rounded-lg border border-emerald-500/40 bg-emerald-950/50 px-2 py-1 text-[11px] text-emerald-300"
                      title="Issue Demo Points"
                    >
                      +<Coins className="inline h-3 w-3" />
                    </button>
                    <button
                      onClick={() => void handleQuickAdjust(u, 'debit')}
                      className="rounded-lg border border-amber-500/40 bg-amber-950/50 px-2 py-1 text-[11px] text-amber-300"
                      title="Deduct Demo Points"
                    >
                      -<Coins className="inline h-3 w-3" />
                    </button>
                    <button
                      onClick={() => void handleRevokeSessions(u)}
                      className="rounded-lg border border-sky-500/40 bg-sky-950/50 px-2 py-1 text-[11px] text-sky-300"
                      title="Revoke Active Sessions"
                    >
                      <KeyRound className="h-3.5 w-3.5" />
                    </button>
                    {u.role !== 'super_admin' && (
                      <button
                        onClick={() => void handleToggleStatus(u)}
                        className="rounded-lg border border-red-500/40 bg-red-950/50 px-2 py-1 text-[11px] text-red-300"
                        title={u.status === 'active' ? 'Suspend User' : 'Reactivate User'}
                      >
                        {u.status === 'active' ? (
                          <Ban className="h-3.5 w-3.5" />
                        ) : (
                          <CheckCircle className="h-3.5 w-3.5" />
                        )}
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* User Detail Modal */}
      {selectedUserId && detailQuery.data && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="max-h-[85vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-700 bg-slate-950 p-5 text-xs text-slate-200">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <h3 className="font-display text-lg font-bold text-white">
                User Detail: {detailQuery.data.user.username}
              </h3>
              <button onClick={() => setSelectedUserId(null)}>
                <X className="h-5 w-5 text-slate-400" />
              </button>
            </div>
            <div className="mt-4 space-y-4">
              <div>
                <h4 className="mb-1.5 font-bold uppercase text-amber-300">Recent Login Sessions</h4>
                <div className="space-y-1">
                  {detailQuery.data.sessions.map((s) => (
                    <div key={s.id} className="flex justify-between rounded bg-slate-900 px-2.5 py-1.5">
                      <span>{s.ip_address || 'local'} • {s.user_agent?.slice(0, 40) || 'browser'}</span>
                      <span className={s.is_revoked ? 'text-red-400' : 'text-emerald-400'}>
                        {s.is_revoked ? 'REVOKED' : 'ACTIVE'}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
              <div>
                <h4 className="mb-1.5 font-bold uppercase text-amber-300">Point Transactions</h4>
                <div className="space-y-1">
                  {detailQuery.data.transactions.slice(0, 10).map((t) => (
                    <div key={t.id} className="flex justify-between rounded bg-slate-900 px-2.5 py-1.5">
                      <span>{t.txType}: {t.reason}</span>
                      <span className={t.amount >= 0 ? 'text-emerald-400' : 'text-red-300'}>
                        {t.amount >= 0 ? `+${t.amount}` : t.amount}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
