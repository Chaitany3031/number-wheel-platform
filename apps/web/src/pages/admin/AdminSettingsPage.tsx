import React, { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Save, Megaphone, KeyRound } from 'lucide-react';
import type {
  AnnouncementItem,
  AuthProviderConfig,
  PlatformSettings,
} from '@wheel-platform/shared';
import { apiFetch } from '../../services/api';
import { useToast } from '../../context/ToastContext';

export const AdminSettingsPage: React.FC = () => {
  const { pushToast } = useToast();
  const queryClient = useQueryClient();

  const [form, setForm] = useState<Partial<PlatformSettings>>({});
  const [annTitle, setAnnTitle] = useState('');
  const [annMessage, setAnnMessage] = useState('');

  const settingsQuery = useQuery({
    queryKey: ['admin-settings'],
    queryFn: () =>
      apiFetch<{
        settings: PlatformSettings;
        authProviders: AuthProviderConfig[];
        announcements: AnnouncementItem[];
      }>('/api/admin/settings'),
  });

  useEffect(() => {
    if (settingsQuery.data?.settings) {
      setForm(settingsQuery.data.settings);
    }
  }, [settingsQuery.data]);

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/admin/settings', {
        method: 'PUT',
        body: JSON.stringify(form),
      });
      await queryClient.invalidateQueries({ queryKey: ['admin-settings'] });
      pushToast({ title: 'Platform Settings Updated', variant: 'success' });
    } catch (err) {
      pushToast({
        title: 'Save Failed',
        message: err instanceof Error ? err.message : 'Error',
        variant: 'error',
      });
    }
  };

  const handleToggleProvider = async (p: AuthProviderConfig) => {
    try {
      await apiFetch('/api/admin/auth-providers', {
        method: 'PUT',
        body: JSON.stringify({ providerKey: p.providerKey, isEnabled: !p.isEnabled }),
      });
      await queryClient.invalidateQueries({ queryKey: ['admin-settings'] });
      pushToast({ title: `Updated ${p.displayName}`, variant: 'success' });
    } catch (err) {
      pushToast({
        title: 'Provider Toggle Blocked',
        message: err instanceof Error ? err.message : 'Credentials not configured',
        variant: 'error',
      });
    }
  };

  const handleAddAnnouncement = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiFetch('/api/admin/announcements', {
      method: 'POST',
      body: JSON.stringify({ title: annTitle, message: annMessage, severity: 'info', isActive: true }),
    });
    setAnnTitle('');
    setAnnMessage('');
    await queryClient.invalidateQueries({ queryKey: ['admin-settings'] });
    pushToast({ title: 'Announcement Published', variant: 'success' });
  };

  return (
    <div className="space-y-5">
      <div>
        <h2 className="font-display text-2xl font-bold text-white">Platform Settings</h2>
        <p className="text-xs text-slate-400">
          Branding, colors, availability switches, authentication methods, and announcements
        </p>
      </div>

      <form
        onSubmit={handleSaveSettings}
        className="space-y-4 rounded-2xl border border-slate-800 bg-slate-950/90 p-5 text-xs"
      >
        <div className="flex items-center justify-between">
          <h3 className="font-display text-base font-bold text-white">Branding & Availability</h3>
          <button
            type="submit"
            className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500 px-4 py-1.5 text-xs font-bold text-slate-950 hover:bg-amber-400"
          >
            <Save className="h-3.5 w-3.5" /> Save Settings
          </button>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {[
            ['Platform Name', 'platformName'],
            ['Game Title', 'gameTitle'],
            ['Logo URL', 'platformLogoUrl'],
            ['Favicon URL', 'faviconUrl'],
            ['Support Email', 'supportEmail'],
            ['Support Telegram URL', 'supportTelegramUrl'],
            ['Terms URL', 'termsUrl'],
            ['Privacy URL', 'privacyUrl'],
          ].map(([label, key]) => (
            <label key={key}>
              <span className="mb-1 block text-slate-400">{label}</span>
              <input
                type="text"
                value={String((form as Record<string, unknown>)[key] ?? '')}
                onChange={(e) => setForm((p) => ({ ...p, [key]: e.target.value }))}
                className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-white"
              />
            </label>
          ))}
        </div>

        <label className="block">
          <span className="mb-1 block text-slate-400">Top Announcement Banner</span>
          <input
            type="text"
            value={form.announcementBanner ?? ''}
            onChange={(e) => setForm((p) => ({ ...p, announcementBanner: e.target.value }))}
            className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-white"
          />
        </label>

        <label className="block">
          <span className="mb-1 block text-slate-400">Footer Content</span>
          <input
            type="text"
            value={form.footerContent ?? ''}
            onChange={(e) => setForm((p) => ({ ...p, footerContent: e.target.value }))}
            className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-white"
          />
        </label>

        <div className="flex flex-wrap gap-5 pt-1 text-slate-200">
          {[
            ['registrationEnabled', 'Registration Enabled'],
            ['loginEnabled', 'Player Login Enabled'],
            ['maintenanceMode', 'Maintenance Mode'],
            ['allowConcurrentSessions', 'Allow Multi-Device Concurrent Sessions'],
          ].map(([key, label]) => (
            <label key={key} className="flex cursor-pointer items-center gap-2">
              <input
                type="checkbox"
                checked={Boolean((form as Record<string, unknown>)[key])}
                onChange={(e) => setForm((p) => ({ ...p, [key]: e.target.checked }))}
                className="h-4 w-4 accent-emerald-500"
              />
              {label}
            </label>
          ))}
        </div>
      </form>

      {/* Authentication Providers */}
      <div className="rounded-2xl border border-slate-800 bg-slate-950/90 p-5 text-xs">
        <h3 className="mb-3 flex items-center gap-2 font-display text-base font-bold text-white">
          <KeyRound className="h-4 w-4 text-amber-400" /> Modular Authentication Methods
        </h3>
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
          {(settingsQuery.data?.authProviders ?? []).map((p) => (
            <div
              key={p.providerKey}
              className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-900/70 p-3"
            >
              <div>
                <div className="font-bold text-white">{p.displayName}</div>
                <div className="text-[10px] text-slate-400">
                  {p.isConfigured ? 'Configured' : 'Server creds not set'}
                </div>
              </div>
              <button
                onClick={() => void handleToggleProvider(p)}
                className={`rounded-full px-2.5 py-1 text-[10px] font-bold ${
                  p.isEnabled
                    ? 'bg-emerald-500/20 text-emerald-300'
                    : 'bg-slate-800 text-slate-400'
                }`}
              >
                {p.isEnabled ? 'ACTIVE' : 'OFF'}
              </button>
            </div>
          ))}
        </div>
      </div>

      {/* Announcements */}
      <div className="rounded-2xl border border-slate-800 bg-slate-950/90 p-5 text-xs">
        <h3 className="mb-3 flex items-center gap-2 font-display text-base font-bold text-white">
          <Megaphone className="h-4 w-4 text-emerald-400" /> Live Announcements
        </h3>
        <form onSubmit={handleAddAnnouncement} className="mb-4 grid grid-cols-1 gap-2 sm:grid-cols-3">
          <input
            type="text"
            required
            value={annTitle}
            onChange={(e) => setAnnTitle(e.target.value)}
            placeholder="Title"
            className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-white"
          />
          <input
            type="text"
            required
            value={annMessage}
            onChange={(e) => setAnnMessage(e.target.value)}
            placeholder="Announcement message"
            className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-white"
          />
          <button
            type="submit"
            className="rounded-lg bg-emerald-600 px-3 py-2 font-bold text-white hover:bg-emerald-500"
          >
            Publish Announcement
          </button>
        </form>
        <div className="space-y-2">
          {(settingsQuery.data?.announcements ?? []).map((a) => (
            <div key={a.id} className="flex items-center justify-between rounded-lg bg-slate-900 px-3 py-2">
              <div>
                <span className="font-bold text-white">{a.title}: </span>
                <span className="text-slate-300">{a.message}</span>
              </div>
              <button
                onClick={() =>
                  void apiFetch(`/api/admin/announcements/${a.id}/toggle`, { method: 'PATCH' }).then(() =>
                    queryClient.invalidateQueries({ queryKey: ['admin-settings'] })
                  )
                }
                className={`rounded px-2 py-0.5 text-[10px] font-bold ${
                  a.isActive ? 'bg-emerald-500/20 text-emerald-300' : 'bg-slate-800 text-slate-400'
                }`}
              >
                {a.isActive ? 'ACTIVE' : 'HIDDEN'}
              </button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
