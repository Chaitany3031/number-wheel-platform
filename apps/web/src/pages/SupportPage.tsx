import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { HelpCircle, Send, Mail } from 'lucide-react';
import type { SupportTicket } from '@wheel-platform/shared';
import { useAuth } from '../context/AuthContext';
import { useGameSync } from '../context/GameSyncContext';
import { useToast } from '../context/ToastContext';
import { apiFetch } from '../services/api';

export const SupportPage: React.FC = () => {
  const { user } = useAuth();
  const { settings } = useGameSync();
  const { pushToast } = useToast();
  const queryClient = useQueryClient();

  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const ticketsQuery = useQuery({
    queryKey: ['my-support-tickets', user?.id],
    enabled: Boolean(user),
    queryFn: () => apiFetch<{ tickets: SupportTicket[] }>('/api/support/tickets/mine'),
  });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await apiFetch('/api/support/tickets', {
        method: 'POST',
        body: JSON.stringify({ subject, message }),
      });
      setSubject('');
      setMessage('');
      await queryClient.invalidateQueries({ queryKey: ['my-support-tickets'] });
      pushToast({ title: 'Support Ticket Sent', message: 'An administrator will review it.', variant: 'success' });
    } catch (err) {
      pushToast({
        title: 'Submission Error',
        message: err instanceof Error ? err.message : 'Unable to send ticket',
        variant: 'error',
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto max-w-4xl space-y-5 px-4 pb-24 pt-6">
      <div className="rounded-2xl bg-[#180c06]/90 p-6 gold-border-panel">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 font-display text-2xl font-bold gold-text-glow">
              <HelpCircle className="h-6 w-6 text-amber-400" /> Support Center
            </h2>
            <p className="text-xs text-stone-400">
              Reach out for technical help or demo feedback.
            </p>
          </div>
          {settings?.supportEmail && (
            <a
              href={`mailto:${settings.supportEmail}`}
              className="inline-flex items-center gap-1.5 rounded-xl border border-amber-500/40 bg-black/40 px-3 py-2 text-xs text-amber-200 hover:border-amber-400"
            >
              <Mail className="h-3.5 w-3.5" /> {settings.supportEmail}
            </a>
          )}
        </div>

        {user ? (
          <form onSubmit={handleSubmit} className="mt-5 space-y-3">
            <input
              type="text"
              required
              minLength={3}
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder="Subject"
              className="w-full rounded-xl border border-stone-700 bg-black/50 px-3.5 py-2 text-sm text-white outline-none focus:border-amber-400"
            />
            <textarea
              required
              minLength={5}
              rows={4}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Describe your question or issue..."
              className="w-full rounded-xl border border-stone-700 bg-black/50 px-3.5 py-2 text-sm text-white outline-none focus:border-amber-400"
            />
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-500 disabled:opacity-50"
            >
              <Send className="h-3.5 w-3.5" />
              {submitting ? 'Sending...' : 'Submit Support Ticket'}
            </button>
          </form>
        ) : (
          <p className="mt-4 text-xs text-stone-400">Sign in to submit and track support tickets.</p>
        )}
      </div>

      {user && (
        <div className="rounded-2xl bg-[#180c06]/90 p-5 gold-border-panel">
          <h3 className="font-display text-sm font-bold uppercase tracking-wider text-amber-300">
            Your Tickets
          </h3>
          <div className="mt-3 space-y-2.5">
            {(ticketsQuery.data?.tickets ?? []).map((t) => (
              <div key={t.id} className="rounded-xl border border-stone-800 bg-black/40 p-3 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-white">{t.subject}</span>
                  <span className="rounded bg-amber-500/20 px-2 py-0.5 text-[10px] font-bold text-amber-300">
                    {t.status}
                  </span>
                </div>
                <p className="mt-1 text-stone-300">{t.message}</p>
                {t.adminReply && (
                  <div className="mt-2 rounded-lg border border-emerald-500/30 bg-emerald-950/40 p-2 text-emerald-200">
                    <strong>Admin Reply:</strong> {t.adminReply}
                  </div>
                )}
              </div>
            ))}
            {ticketsQuery.data?.tickets.length === 0 && (
              <p className="text-xs text-stone-400">No support tickets submitted yet.</p>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
