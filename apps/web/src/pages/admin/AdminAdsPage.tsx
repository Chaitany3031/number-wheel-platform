import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Megaphone, Plus, Trash2, Edit3 } from 'lucide-react';
import type { AdPlacement, Advertisement } from '@wheel-platform/shared';
import { apiFetch, formatActionableError } from '../../services/api';
import { useToast } from '../../context/ToastContext';

const PLACEMENTS: Array<{ value: AdPlacement; label: string }> = [
  { value: 'header_banner', label: '1. Header Banner' },
  { value: 'above_game', label: '2. Above the Game' },
  { value: 'below_game', label: '3. Below the Game' },
  { value: 'sidebar', label: '4. Sidebar' },
  { value: 'between_results', label: '5. Between Previous Results' },
  { value: 'mobile_ad', label: '6. Mobile Advertisement Area' },
];

const EMPTY_FORM = {
  title: '',
  description: '',
  imageUrl: '',
  videoUrl: '',
  destinationUrl: '',
  placement: 'header_banner' as AdPlacement,
  isEnabled: true,
  priority: 50,
};

export const AdminAdsPage: React.FC = () => {
  const { pushToast } = useToast();
  const queryClient = useQueryClient();

  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);

  const adsQuery = useQuery({
    queryKey: ['admin-ads'],
    queryFn: () => apiFetch<{ advertisements: Advertisement[] }>('/api/admin/ads'),
  });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const payload = {
        ...form,
        imageUrl: form.imageUrl || null,
        videoUrl: form.videoUrl || null,
        destinationUrl: form.destinationUrl || null,
      };
      if (editingId) {
        await apiFetch(`/api/admin/ads/${editingId}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
      } else {
        await apiFetch('/api/admin/ads', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
      }
      setEditingId(null);
      setForm(EMPTY_FORM);
      await queryClient.invalidateQueries({ queryKey: ['admin-ads'] });
      pushToast({ title: editingId ? 'Advertisement Updated' : 'Advertisement Created', variant: 'success' });
    } catch (err) {
      pushToast({
        title: 'Unable to Save Advertisement',
        message: formatActionableError(err),
        variant: 'error',
      });
    }
  };

  const handleToggle = async (ad: Advertisement) => {
    await apiFetch(`/api/admin/ads/${ad.id}`, {
      method: 'PUT',
      body: JSON.stringify({
        title: ad.title,
        description: ad.description,
        imageUrl: ad.imageUrl ?? null,
        videoUrl: ad.videoUrl ?? null,
        destinationUrl: ad.destinationUrl ?? null,
        placement: ad.placement,
        isEnabled: !ad.isEnabled,
        priority: ad.priority,
      }),
    });
    await queryClient.invalidateQueries({ queryKey: ['admin-ads'] });
  };

  const handleDelete = async (id: string) => {
    await apiFetch(`/api/admin/ads/${id}`, { method: 'DELETE' });
    await queryClient.invalidateQueries({ queryKey: ['admin-ads'] });
    pushToast({ title: 'Advertisement Deleted', variant: 'info' });
  };

  return (
    <div className="space-y-5">
      <div>
        <h2 className="font-display text-2xl font-bold text-white">Advertisement Management</h2>
        <p className="text-xs text-slate-400">
          Configure external image/video ads across 6 placements without modifying source code (no money-gaming ads)
        </p>
      </div>

      <form
        onSubmit={handleSubmit}
        className="space-y-3 rounded-2xl border border-slate-800 bg-slate-950/90 p-5"
      >
        <h3 className="font-display text-base font-bold text-white">
          {editingId ? 'Edit Advertisement' : 'Create Advertisement'}
        </h3>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <input
            type="text"
            required
            value={form.title}
            onChange={(e) => setForm((p) => ({ ...p, title: e.target.value }))}
            placeholder="Advertisement Title"
            className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white"
          />
          <select
            value={form.placement}
            onChange={(e) => setForm((p) => ({ ...p, placement: e.target.value as AdPlacement }))}
            className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white"
          >
            {PLACEMENTS.map((pl) => (
              <option key={pl.value} value={pl.value}>
                {pl.label}
              </option>
            ))}
          </select>
          <input
            type="number"
            value={form.priority}
            onChange={(e) => setForm((p) => ({ ...p, priority: Number(e.target.value) }))}
            placeholder="Priority (0-1000)"
            className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white"
          />
          <input
            type="text"
            value={form.description}
            onChange={(e) => setForm((p) => ({ ...p, description: e.target.value }))}
            placeholder="Description"
            className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white sm:col-span-3"
          />
          <input
            type="url"
            value={form.imageUrl}
            onChange={(e) => setForm((p) => ({ ...p, imageUrl: e.target.value }))}
            placeholder="External Image URL (optional)"
            className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white"
          />
          <input
            type="url"
            value={form.videoUrl}
            onChange={(e) => setForm((p) => ({ ...p, videoUrl: e.target.value }))}
            placeholder="External Video URL (optional)"
            className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white"
          />
          <input
            type="url"
            value={form.destinationUrl}
            onChange={(e) => setForm((p) => ({ ...p, destinationUrl: e.target.value }))}
            placeholder="Destination URL (optional)"
            className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white"
          />
        </div>

        <div className="flex items-center justify-between pt-1">
          <label className="flex items-center gap-2 text-xs text-slate-300">
            <input
              type="checkbox"
              checked={form.isEnabled}
              onChange={(e) => setForm((p) => ({ ...p, isEnabled: e.target.checked }))}
              className="h-4 w-4 accent-emerald-500"
            />
            Enabled
          </label>
          <div className="flex gap-2">
            {editingId && (
              <button
                type="button"
                onClick={() => {
                  setEditingId(null);
                  setForm(EMPTY_FORM);
                }}
                className="rounded-xl border border-slate-700 px-3 py-1.5 text-xs text-slate-300"
              >
                Cancel
              </button>
            )}
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500 px-4 py-1.5 text-xs font-bold text-slate-950 hover:bg-amber-400"
            >
              <Plus className="h-3.5 w-3.5" /> {editingId ? 'Update Ad' : 'Add Ad'}
            </button>
          </div>
        </div>
      </form>

      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {(adsQuery.data?.advertisements ?? []).map((ad) => (
          <div
            key={ad.id}
            className="flex flex-col justify-between rounded-2xl border border-slate-800 bg-slate-950/90 p-4 text-xs"
          >
            <div>
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1 font-bold text-amber-300">
                  <Megaphone className="h-3.5 w-3.5" /> {ad.placement}
                </span>
                <button
                  onClick={() => void handleToggle(ad)}
                  className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                    ad.isEnabled
                      ? 'bg-emerald-500/20 text-emerald-300'
                      : 'bg-slate-800 text-slate-400'
                  }`}
                >
                  {ad.isEnabled ? 'ENABLED' : 'DISABLED'}
                </button>
              </div>
              <h4 className="mt-2 text-sm font-bold text-white">{ad.title}</h4>
              <p className="mt-0.5 text-slate-400">{ad.description}</p>
            </div>
            <div className="mt-3 flex items-center justify-between border-t border-slate-800 pt-2.5 text-[11px] text-slate-400">
              <span>Priority: {ad.priority}</span>
              <div className="flex gap-2">
                <button
                  onClick={() => {
                    setEditingId(ad.id);
                    setForm({
                      title: ad.title,
                      description: ad.description,
                      imageUrl: ad.imageUrl ?? '',
                      videoUrl: ad.videoUrl ?? '',
                      destinationUrl: ad.destinationUrl ?? '',
                      placement: ad.placement,
                      isEnabled: ad.isEnabled,
                      priority: ad.priority,
                    });
                  }}
                  className="inline-flex items-center gap-1 text-sky-300 hover:underline"
                >
                  <Edit3 className="h-3 w-3" /> Edit
                </button>
                <button
                  onClick={() => void handleDelete(ad.id)}
                  className="inline-flex items-center gap-1 text-red-400 hover:underline"
                >
                  <Trash2 className="h-3 w-3" /> Delete
                </button>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
