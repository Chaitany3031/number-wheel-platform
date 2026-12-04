import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import type {
  AdminNotification,
  Advertisement,
  AnnouncementItem,
  AuthProviderConfig,
  GameConfig,
  GameResultRecord,
  LiveActivityEvent,
  PlatformSettings,
  PlayerPrediction,
  PublicGameRound,
  UserPresenceRecord,
  WsServerMessage,
} from '@wheel-platform/shared';
import { apiFetch, getStoredToken } from '../services/api';
import { useAuth } from './AuthContext';
import { useToast } from './ToastContext';

interface BootstrapResponse {
  serverNow: number;
  settings: PlatformSettings;
  announcements: AnnouncementItem[];
  advertisements: Advertisement[];
  authProviders: AuthProviderConfig[];
  game: {
    round: PublicGameRound | null;
    config: GameConfig;
    recentResults: GameResultRecord[];
    onlineCount: number;
  };
}

interface GameSyncContextValue {
  connected: boolean;
  round: PublicGameRound | null;
  config: GameConfig | null;
  settings: PlatformSettings | null;
  announcements: AnnouncementItem[];
  advertisements: Advertisement[];
  authProviders: AuthProviderConfig[];
  recentResults: GameResultRecord[];
  myPredictions: PlayerPrediction[];
  lastRoundWinning: number;
  onlineCount: number;
  remainingMs: number;
  presences: UserPresenceRecord[];
  liveEvents: LiveActivityEvent[];
  adminNotifications: AdminNotification[];
  refreshBootstrap: () => Promise<void>;
  setMyPredictions: React.Dispatch<React.SetStateAction<PlayerPrediction[]>>;
  clearAdminNotifications: () => void;
}

const GameSyncContext = createContext<GameSyncContextValue | null>(null);

function resolveWsUrl(token: string | null): string {
  const configured = import.meta.env.VITE_WS_URL as string | undefined;
  let base: string;
  if (configured) {
    base = configured;
  } else {
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    base = `${proto}//${window.location.host}/ws`;
  }
  return token ? `${base}?token=${encodeURIComponent(token)}` : base;
}

export function GameSyncProvider({ children }: { children: React.ReactNode }) {
  const { user, setWallet, setUser, forceClearAuth } = useAuth();
  const { pushToast } = useToast();

  const [connected, setConnected] = useState(false);
  const [round, setRound] = useState<PublicGameRound | null>(null);
  const [config, setConfig] = useState<GameConfig | null>(null);
  const [settings, setSettings] = useState<PlatformSettings | null>(null);
  const [announcements, setAnnouncements] = useState<AnnouncementItem[]>([]);
  const [advertisements, setAdvertisements] = useState<Advertisement[]>([]);
  const [authProviders, setAuthProviders] = useState<AuthProviderConfig[]>([]);
  const [recentResults, setRecentResults] = useState<GameResultRecord[]>([]);
  const [myPredictions, setMyPredictions] = useState<PlayerPrediction[]>([]);
  const [lastRoundWinning, setLastRoundWinning] = useState<number>(0);
  const [onlineCount, setOnlineCount] = useState<number>(1);
  const [remainingMs, setRemainingMs] = useState<number>(0);
  const [presences, setPresences] = useState<UserPresenceRecord[]>([]);
  const [liveEvents, setLiveEvents] = useState<LiveActivityEvent[]>([]);
  const [adminNotifications, setAdminNotifications] = useState<AdminNotification[]>([]);

  const clockOffsetRef = useRef<number>(0);
  const wsRef = useRef<WebSocket | null>(null);

  const updateClockOffset = (serverNow: number) => {
    clockOffsetRef.current = serverNow - Date.now();
  };

  const refreshBootstrap = useCallback(async () => {
    try {
      const data = await apiFetch<BootstrapResponse>('/api/public/bootstrap');
      updateClockOffset(data.serverNow);
      setSettings(data.settings);
      setAnnouncements(data.announcements);
      setAdvertisements(data.advertisements);
      setAuthProviders(data.authProviders);
      setConfig(data.game.config);
      setRound(data.game.round);
      setRecentResults(data.game.recentResults);
      setOnlineCount(data.game.onlineCount);

      if (getStoredToken()) {
        const stateRes = await apiFetch<{ myPredictions?: PlayerPrediction[] }>('/api/game/state');
        setMyPredictions(stateRes.myPredictions ?? []);
      } else {
        setMyPredictions([]);
      }
    } catch {
      // Handled gracefully by reconnect/retry
    }
  }, []);

  useEffect(() => {
    void refreshBootstrap();
  }, [refreshBootstrap, user?.id]);

  // High-precision countdown derived strictly from authoritative server endsAt + clock offset
  useEffect(() => {
    const compute = () => {
      if (!round) {
        setRemainingMs(0);
        return;
      }
      if (round.status === 'PAUSED' && round.pausedRemainingMs !== null) {
        setRemainingMs(Math.max(0, round.pausedRemainingMs));
        return;
      }
      if (!round.phaseEndsAt) {
        setRemainingMs(0);
        return;
      }
      const serverNowApprox = Date.now() + clockOffsetRef.current;
      const endsAt = new Date(round.phaseEndsAt).getTime();
      setRemainingMs(Math.max(0, endsAt - serverNowApprox));
    };

    compute();
    const timer = setInterval(compute, 100);
    return () => clearInterval(timer);
  }, [round]);

  // WebSocket live connection with heartbeat & mobile sleep/wake recovery
  useEffect(() => {
    let closedByEffect = false;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let heartbeatTimer: ReturnType<typeof setInterval> | null = null;

    const connect = () => {
      if (closedByEffect) return;
      const ws = new WebSocket(resolveWsUrl(getStoredToken()));
      wsRef.current = ws;

      ws.onopen = () => {
        setConnected(true);
        if (heartbeatTimer) clearInterval(heartbeatTimer);
        heartbeatTimer = setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'HEARTBEAT' }));
          }
        }, 15_000);
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data as string) as WsServerMessage;
          if (msg.type === 'WELCOME') {
            updateClockOffset(msg.serverNow);
            setRound(msg.round);
            setConfig(msg.config);
            setRecentResults(msg.recentResults);
            setOnlineCount(msg.onlineCount);
            if (msg.myPredictions) setMyPredictions(msg.myPredictions);
          } else if (msg.type === 'SYNC_TICK') {
            updateClockOffset(msg.serverNow);
            setOnlineCount(msg.onlineCount);
            setRound((prev) =>
              prev && prev.id === msg.roundId
                ? {
                    ...prev,
                    status: msg.status,
                    phaseEndsAt: msg.phaseEndsAt,
                    pausedRemainingMs: msg.pausedRemainingMs,
                  }
                : prev
            );
          } else if (msg.type === 'ROUND_STATE_CHANGED') {
            updateClockOffset(msg.serverNow);
            setRound(msg.round);
            setConfig(msg.config);
            setOnlineCount(msg.onlineCount);
            if (msg.round.status === 'BETTING_OPEN' || msg.round.status === 'WAITING') {
              setMyPredictions((prev) => prev.filter((p) => p.roundId === msg.round.id));
            }
          } else if (msg.type === 'ROUND_RESULT') {
            updateClockOffset(msg.serverNow);
            setRecentResults(msg.recentResults);
          } else if (msg.type === 'ROUND_ACTIVITY') {
            setRound((prev) =>
              prev && prev.id === msg.roundId
                ? {
                    ...prev,
                    totalPredictionsCount: msg.totalPredictionsCount,
                    totalPointsStaked: msg.totalPointsStaked,
                  }
                : prev
            );
          } else if (msg.type === 'CONFIG_UPDATED') {
            setConfig(msg.config);
            if (msg.settings) setSettings(msg.settings);
            if (msg.ads) setAdvertisements(msg.ads);
            if (msg.announcements) setAnnouncements(msg.announcements);
          } else if (msg.type === 'WALLET_UPDATED') {
            setWallet(msg.wallet);
            if (msg.myPredictions) {
              setMyPredictions(msg.myPredictions);
              const totalWonThisRound = msg.myPredictions
                .filter((p) => p.status === 'WON')
                .reduce((acc, p) => acc + p.payoutPoints, 0);
              if (totalWonThisRound > 0) {
                setLastRoundWinning(totalWonThisRound);
                pushToast({
                  title: `Round Won: +${totalWonThisRound} Demo Points!`,
                  message: 'Virtual demo points credited to your balance.',
                  variant: 'success',
                });
              }
            }
          } else if (msg.type === 'PRESENCE_SNAPSHOT') {
            setOnlineCount(msg.onlineCount);
            setPresences(msg.presences);
          } else if (msg.type === 'LIVE_EVENT') {
            setLiveEvents((prev) => [msg.event, ...prev].slice(0, 80));
          } else if (msg.type === 'ADMIN_NOTIFICATION') {
            setAdminNotifications((prev) => [msg.notification, ...prev].slice(0, 40));
            pushToast({
              title: msg.notification.title,
              message: msg.notification.message,
              variant: msg.notification.severity === 'warning' ? 'error' : 'info',
            });
          } else if (msg.type === 'PARTICIPATION_UPDATED') {
            setUser((prev) =>
              prev
                ? {
                    ...prev,
                    canParticipate: msg.canParticipate,
                    participationNote: msg.reason,
                  }
                : prev
            );
            pushToast({
              title: msg.canParticipate ? 'Participation Enabled' : 'Participation Disabled',
              message: msg.reason,
              variant: msg.canParticipate ? 'success' : 'error',
            });
          } else if (msg.type === 'ANNOUNCEMENT_PUBLISHED') {
            setAnnouncements((prev) => [msg.announcement, ...prev.filter((a) => a.id !== msg.announcement.id)]);
            pushToast({
              title: msg.announcement.title,
              message: msg.announcement.message,
              variant: 'info',
            });
          } else if (msg.type === 'SESSION_REVOKED') {
            forceClearAuth(msg.reason);
            pushToast({
              title: 'Session Ended',
              message: msg.reason,
              variant: 'error',
            });
          }
        } catch {
          // Ignore invalid frames
        }
      };

      ws.onclose = () => {
        setConnected(false);
        if (heartbeatTimer) clearInterval(heartbeatTimer);
        if (!closedByEffect) {
          reconnectTimer = setTimeout(connect, 1500);
        }
      };
    };

    const handleWakeOrOnline = () => {
      if (document.visibilityState === 'visible') {
        void refreshBootstrap();
        if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
          wsRef.current?.close();
          connect();
        } else {
          wsRef.current.send(JSON.stringify({ type: 'HEARTBEAT' }));
        }
      }
    };

    window.addEventListener('online', handleWakeOrOnline);
    document.addEventListener('visibilitychange', handleWakeOrOnline);

    connect();
    return () => {
      closedByEffect = true;
      window.removeEventListener('online', handleWakeOrOnline);
      document.removeEventListener('visibilitychange', handleWakeOrOnline);
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (heartbeatTimer) clearInterval(heartbeatTimer);
      wsRef.current?.close();
      wsRef.current = null;
    };
  }, [user?.id, forceClearAuth, pushToast, refreshBootstrap, setUser, setWallet]);

  return (
    <GameSyncContext.Provider
      value={{
        connected,
        round,
        config,
        settings,
        announcements,
        advertisements,
        authProviders,
        recentResults,
        myPredictions,
        lastRoundWinning,
        onlineCount,
        remainingMs,
        presences,
        liveEvents,
        adminNotifications,
        refreshBootstrap,
        setMyPredictions,
        clearAdminNotifications: () => setAdminNotifications([]),
      }}
    >
      {children}
    </GameSyncContext.Provider>
  );
}

export function useGameSync() {
  const ctx = useContext(GameSyncContext);
  if (!ctx) throw new Error('useGameSync must be used within GameSyncProvider');
  return ctx;
}
