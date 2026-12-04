import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Ban,
  CheckCircle,
  Coins,
  Eye,
  KeyRound,
  Search,
  ShieldBan,
  ShieldCheck,
  StickyNote,
  X,
} from 'lucide-react';
import { apiFetch, formatActionableError } from '../../services/api';
import { useToast } from '../../context/ToastContext';

interface AdminUserRow {
  id: string;
  username: string;
  displayName: string;
  email: string;
  status: 'active' | 'suspended';
  canParticipate: boolean;
  participationNote?: string | null;
  adminNotes?: string | null;
  role: 'player' | 'super_admin';
  balance: number;
  onlineStatus: 'online' | 'stale' | 'offline';
  activeSessions: number;
  lastLoginAt: string | null;
  lastActiveAt?: string | null;
  createdAt: string;
}

export const AdminUsersPage: React.FC = () => {
  const { pushToast } = useToast();
  const queryClient = useQueryClient();

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [presenceFilter, setPresenceFilter] = useState('all');
  const [selectedUserId, setSelectedUserId] = useState<string | null>(null);
  const [notesDraft, setNotesDraft] = useState('');

  const usersQuery = useQuery({
    queryKey: ['admin-users', search, statusFilter, presenceFilter],
    queryFn: () =>
      apiFetch<{ users: AdminUserRow[] }>(
        `/api/admin/users?search=${encodeURIComponent(search)}&status=${statusFilter}&presence=${presenceFilter}`
      ),
  });

  const detailQuery = useQuery({
    queryKey: ['admin-user-detail', selectedUserId],
    enabled: Boolean(selectedUserId),
    queryFn: async () => {
      const res = await apiFetch<{
        user: AdminUserRow;
        sessions: Array<{
          id: string;
          ip_address: string | null;
          user_agent: string | null;
          is_revoked: number;
          created_at: string;
        }>;
        transactions: Array<{ id: string; txType: string; amount: number; reason: string; createdAt: string }>;
        predictions: Array<{ id: string; round_number: number; selected_number: number; points_staked: number; status: string }>;
        activityEvents: Array<{ id: string; event_type: string; message: string; created_at: string }>;
      }>(`/api/admin/users/${selectedUserId}`);
      setNotesDraft(res.user.adminNotes ?? '');
      return res;
    },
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
        title: 'Status Update Rejected',
        message: formatActionableError(err),
        variant: 'error',
      });
    }
  };

  const handleToggleParticipation = async (u: AdminUserRow) => {
    const next = !u.canParticipate;
    const reason = window.prompt(
      `Audit reason to ${next ? 'ALLOW' : 'PREVENT'} game participation for ${u.username}:`,
      next ? 'Participation restored by admin' : 'Participation disabled by admin'
    );
    if (!reason || reason.trim().length < 3) return;
    try {
      await apiFetch(`/api/admin/users/${u.id}/participation`, {
        method: 'PATCH',
        body: JSON.stringify({ canParticipate: next, reason }),
      });
      await queryClient.invalidateQueries({ queryKey: ['admin-users'] });
      pushToast({
        title: `Participation ${next ? 'Allowed' : 'Blocked'}`,
        message: `${u.username} updated immediately.`,
        variant: 'success',
      });
    } catch (err) {
      pushToast({
        title: 'Participation Update Rejected',
        message: formatActionableError(err),
        variant: 'error',
      });
    }
  };

  const handleSaveNotes = async () => {
    if (!selectedUserId) return;
    try {
      await apiFetch(`/api/admin/users/${selectedUserId}/notes`, {
        method: 'PATCH',
        body: JSON.stringify({ adminNotes: notesDraft, reason: 'Updated internal admin notes' }),
      });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['admin-users'] }),
        queryClient.invalidateQueries({ queryKey: ['admin-user-detail', selectedUserId] }),
      ]);
      pushToast({ title: 'Internal Notes Saved', variant: 'success' });
    } catch (err) {
      pushToast({
        title: 'Notes Update Rejected',
        message: formatActionableError(err),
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
        message: formatActionableError(err),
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
        title: 'Adjustment Rejected',
        message: formatActionableError(err),
        variant: 'error',
      });
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-2xl font-bold text-white">User & Participation Management</h2>
          <p className="text-xs text-slate-400">
            Filter online/offline users, control participation access, inspect activity logs, and manage notes
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <div className="relative">
            <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search ID, username, email..."
              className="rounded-xl border border-slate-700 bg-slate-950 py-1.5 pl-8 pr-3 text-xs text-white outline-none focus:border-amber-400"
            />
          </div>
          <select
            value={presenceFilter}
            onChange={(e) => setPresenceFilter(e.target.value)}
            className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-white"
          >
            <option value="all">All Connections</option>
            <option value="online">Online Now</option>
            <option value="offline">Offline</option>
          </select>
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
              <th className="py-2.5 pr-3">Presence</th>
              <th className="py-2.5 pr-3">Account</th>
              <th className="py-2.5 pr-3">Game Access</th>
              <th className="py-2.5 pr-3">Demo Balance</th>
              <th className="py-2.5 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/70">
            {(usersQuery.data?.users ?? []).map((u) => (
              <tr key={u.id} className="hover:bg-slate-900/50">
                <td className="py-2.5 pr-3">
                  <div className="font-bold text-white">
                    {u.username}{' '}
                    <span className="text-[10px] font-normal uppercase text-amber-300">({u.role})</span>
                  </div>
                  <div className="text-[11px] text-slate-400">{u.email}</div>
                </td>
                <td className="py-2.5 pr-3">
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                      u.onlineStatus === 'online'
                        ? 'bg-emerald-500/20 text-emerald-300'
                        : u.onlineStatus === 'stale'
                        ? 'bg-amber-500/20 text-amber-300'
                        : 'bg-slate-800 text-slate-400'
                    }`}
                  >
                    {u.onlineStatus}
                  </span>
                </td>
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
                <td className="py-2.5 pr-3">
                  <span
                    className={`rounded px-2 py-0.5 text-[10px] font-bold ${
                      u.canParticipate
                        ? 'bg-sky-500/20 text-sky-300'
                        : 'bg-red-500/20 text-red-300'
                    }`}
                  >
                    {u.canParticipate ? 'ALLOWED' : 'BLOCKED'}
                  </span>
                </td>
                <td className="py-2.5 pr-3 font-display font-bold text-amber-200">
                  {u.balance.toLocaleString()}
                </td>
                <td className="py-2.5 text-right">
                  <div className="inline-flex flex-wrap justify-end gap-1.5">
                    <button
                      onClick={() => setSelectedUserId(u.id)}
                      className="rounded-lg border border-slate-700 px-2 py-1 text-[11px] text-slate-200 hover:bg-slate-800"
                      title="Inspect User & Notes"
                    >
                      <Eye className="h-3.5 w-3.5" />
                    </button>
                    {u.role !== 'super_admin' && (
                      <button
                        onClick={() => void handleToggleParticipation(u)}
                        className={`rounded-lg border px-2 py-1 text-[11px] ${
                          u.canParticipate
                            ? 'border-amber-500/40 bg-amber-950/50 text-amber-200'
                            : 'border-emerald-500/40 bg-emerald-950/50 text-emerald-200'
                        }`}
                        title={u.canParticipate ? 'Disable Game Participation' : 'Enable Game Participation'}
                      >
                        {u.canParticipate ? (
                          <ShieldBan className="h-3.5 w-3.5" />
                        ) : (
                          <ShieldCheck className="h-3.5 w-3.5" />
                        )}
                      </button>
                    )}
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
              <div>
                <h3 className="font-display text-lg font-bold text-white">
                  User Detail: {detailQuery.data.user.username}
                </h3>
                <p className="text-[11px] text-slate-400">
                  ID: {detailQuery.data.user.id} • Registered:{' '}
                  {new Date(detailQuery.data.user.createdAt).toLocaleString()}
                </p>
              </div>
              <button onClick={() => setSelectedUserId(null)}>
                <X className="h-5 w-5 text-slate-400" />
              </button>
            </div>

            <div className="mt-4 space-y-4">
              {/* Internal Admin Notes */}
              <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-3">
                <label className="mb-1.5 flex items-center gap-1.5 font-bold uppercase text-amber-300">
                  <StickyNote className="h-3.5 w-3.5" /> Internal Admin Notes
                </label>
                <textarea
                  rows={2}
                  value={notesDraft}
                  onChange={(e) => setNotesDraft(e.target.value)}
                  placeholder="Private compliance/moderation notes..."
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 p-2 text-xs text-white"
                />
                <button
                  onClick={() => void handleSaveNotes()}
                  className="mt-2 rounded-lg bg-amber-500 px-3 py-1 text-[11px] font-bold text-slate-950 hover:bg-amber-400"
                >
                  Save Internal Notes
                </button>
              </div>

              <div>
                <h4 className="mb-1.5 font-bold uppercase text-amber-300">Activity Log</h4>
                <div className="max-h-36 space-y-1 overflow-y-auto">
                  {detailQuery.data.activityEvents.map((ev) => (
                    <div key={ev.id} className="flex justify-between rounded bg-slate-900 px-2.5 py-1.5">
                      <span>
                        <strong className="text-emerald-300">{ev.event_type}:</strong> {ev.message}
                      </span>
                      <span className="text-slate-400">{new Date(ev.created_at).toLocaleTimeString()}</span>
                    </div>
                  ))}
                  {detailQuery.data.activityEvents.length === 0 && (
                    <p className="text-slate-400">No recorded events yet.</p>
                  )}
                </div>
              </div>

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
                <h4 className="mb-1.5 font-bold uppercase text-amber-300">Participation History</h4>
                <div className="space-y-1">
                  {detailQuery.data.predictions.slice(0, 10).map((p) => (
                    <div key={p.id} className="flex justify-between rounded bg-slate-900 px-2.5 py-1.5">
                      <span>Round #{p.round_number} • Number #{p.selected_number}</span>
                      <span>{p.points_staked} pts ({p.status})</span>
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
