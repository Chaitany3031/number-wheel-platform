export type UserRole = 'player' | 'super_admin';
export type UserStatus = 'active' | 'suspended';

export type RoundPhase =
  | 'WAITING'
  | 'BETTING_OPEN'
  | 'BETTING_CLOSED'
  | 'SPINNING'
  | 'RESULT_DECLARED'
  | 'ROUND_COMPLETED'
  | 'PAUSED';

export type ResultMode = 'RANDOM_CSPRNG' | 'MANUAL_DEMO';
export type EngineState = 'RUNNING' | 'PAUSED' | 'STOPPED';

export type AdPlacement =
  | 'header_banner'
  | 'above_game'
  | 'below_game'
  | 'sidebar'
  | 'between_results'
  | 'mobile_ad';

export type PointTxType =
  | 'INITIAL_GRANT'
  | 'REGISTRATION_BONUS'
  | 'DAILY_ALLOWANCE'
  | 'PROMO_BONUS'
  | 'ADMIN_CREDIT'
  | 'ADMIN_DEBIT'
  | 'PREDICTION_STAKE'
  | 'PREDICTION_REFUND'
  | 'PREDICTION_WIN'
  | 'REVERSAL';

export interface UserProfile {
  id: string;
  username: string;
  displayName: string;
  email: string;
  role: UserRole;
  status: UserStatus;
  canParticipate: boolean;
  mustChangePassword?: boolean;
  participationNote?: string | null;
  adminNotes?: string | null;
  suspendedReason?: string | null;
  lastLoginAt?: string | null;
  lastActiveAt?: string | null;
  createdAt: string;
}

export interface VirtualWallet {
  userId: string;
  balance: number;
  totalIssued: number;
  totalStaked: number;
  totalWon: number;
  lastDailyClaimAt?: string | null;
}

export interface GameConfig {
  id: string;
  gameKey: string;
  gameTitle: string;
  availableNumbers: number[];
  roundDurationSec: number;
  bettingDurationSec: number;
  bettingCloseBufferSec: number;
  spinDurationSec: number;
  resultDurationSec: number;
  waitingDurationSec: number;
  minPoints: number;
  maxPoints: number;
  defaultPoints: number;
  maxSelectionsPerRound: number;
  allowMultipleNumbers: boolean;
  allowEditBeforeClose: boolean;
  autoNextRound: boolean;
  payoutMultiplier: number;
  resultMode: ResultMode;
  engineState: EngineState;
  initialDemoPoints: number;
  registrationBonusPoints: number;
  dailyAllowancePoints: number;
  promotionalBonusPoints: number;
  maxWalletCap: number;
  demoSandboxEnabled: boolean;
}

export interface PublicGameRound {
  id: string;
  roundNumber: number;
  status: RoundPhase;
  phaseStartedAt: string;
  phaseEndsAt: string | null;
  pausedRemainingMs: number | null;
  commitHash: string;
  algorithmVersion: string;
  resultMode: ResultMode;
  isManualDemo: boolean;
  totalPredictionsCount: number;
  totalPointsStaked: number;
  winningNumber?: number | null;
  revealSeed?: string | null;
}

export interface GameResultRecord {
  id: string;
  roundId: string;
  roundNumber: number;
  winningNumber: number;
  resultMode: ResultMode;
  isManualDemo: boolean;
  algorithmVersion: string;
  commitHash: string;
  revealSeed: string;
  totalStaked: number;
  totalPayout: number;
  winnersCount: number;
  generatedAt: string;
}

export interface PlayerPrediction {
  id: string;
  roundId: string;
  roundNumber?: number;
  userId: string;
  username?: string;
  selectedNumber: number;
  pointsStaked: number;
  payoutPoints: number;
  status: 'PENDING' | 'WON' | 'LOST' | 'CANCELLED';
  idempotencyKey: string;
  createdAt: string;
  updatedAt: string;
}

export interface PointTransaction {
  id: string;
  userId: string;
  username?: string;
  txType: PointTxType;
  amount: number;
  balanceBefore: number;
  balanceAfter: number;
  reason: string;
  referenceId?: string | null;
  reversedTxId?: string | null;
  createdBy?: string | null;
  createdAt: string;
}

export interface Advertisement {
  id: string;
  title: string;
  description: string;
  imageUrl?: string | null;
  videoUrl?: string | null;
  destinationUrl?: string | null;
  placement: AdPlacement;
  isEnabled: boolean;
  priority: number;
  startsAt?: string | null;
  endsAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PlatformSettings {
  id: string;
  platformName: string;
  platformLogoUrl: string;
  faviconUrl: string;
  primaryColor: string;
  accentColor: string;
  backgroundStyle: string;
  gameTitle: string;
  gameDescription: string;
  supportEmail: string;
  supportTelegramUrl: string;
  registrationEnabled: boolean;
  loginEnabled: boolean;
  maintenanceMode: boolean;
  announcementBanner: string;
  termsUrl: string;
  privacyUrl: string;
  footerContent: string;
  socialLinks: Record<string, string>;
  allowConcurrentSessions: boolean;
}

export interface AuthProviderConfig {
  providerKey: string;
  displayName: string;
  isEnabled: boolean;
  isConfigured: boolean;
}

export interface AnnouncementItem {
  id: string;
  title: string;
  message: string;
  severity: 'info' | 'warning' | 'success';
  isActive: boolean;
  startsAt?: string | null;
  endsAt?: string | null;
  createdAt: string;
}

export interface SupportTicket {
  id: string;
  userId: string;
  username?: string;
  subject: string;
  message: string;
  status: 'OPEN' | 'IN_PROGRESS' | 'RESOLVED';
  adminReply?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AuditLogEntry {
  id: string;
  adminId: string;
  adminUsername?: string;
  action: string;
  targetType: string;
  targetId?: string | null;
  reason: string;
  previousValue?: Record<string, unknown> | null;
  newValue?: Record<string, unknown> | null;
  requestId?: string | null;
  success: boolean;
  payload: Record<string, unknown>;
  ipAddress?: string | null;
  createdAt: string;
}

export type PresenceStatus = 'online' | 'stale' | 'offline';

export interface UserPresenceRecord {
  userId: string;
  sessionId: string | null;
  username: string;
  displayName: string;
  role: UserRole;
  accountStatus: UserStatus;
  onlineStatus: PresenceStatus;
  connectionStatus: 'connected' | 'reconnecting' | 'disconnected';
  currentRoom: string;
  currentRoundId: string | null;
  currentRoundNumber: number | null;
  canParticipate: boolean;
  hasParticipatedCurrentRound: boolean;
  joinedAt: string;
  lastSeenAt: string;
  lastActiveAt: string;
}

export interface LiveActivityEvent {
  id: string;
  eventType: string;
  userId?: string | null;
  username?: string | null;
  roundId?: string | null;
  message: string;
  metadata: Record<string, unknown>;
  createdAt: string;
}

export interface AdminNotification {
  id: string;
  title: string;
  message: string;
  severity: 'info' | 'warning' | 'success' | 'error';
  eventType: string;
  userId?: string | null;
  username?: string | null;
  createdAt: string;
}

export interface ApplicationLogEntry {
  id: string;
  timestamp: string;
  severity: 'info' | 'warn' | 'error' | 'critical';
  environment: string;
  errorCode: string;
  message: string;
  requestId?: string | null;
  userId?: string | null;
  component: string;
  operation: string;
  recoveryStatus: string;
  stackTrace?: string | null;
}

export interface SystemHealthSnapshot {
  status: 'healthy' | 'degraded';
  timestamp: string;
  uptimeSec: number;
  environment: string;
  backendAvailable: boolean;
  databaseConnected: boolean;
  authServiceStatus: 'healthy' | 'degraded';
  realtimeStatus: 'healthy' | 'degraded';
  activeWsConnections: number;
  onlineUsersCount: number;
  staleUsersCount: number;
  engineState: EngineState;
  currentRoundNumber: number | null;
  counters: {
    failedApiRequests: number;
    failedDbOperations: number;
    authRefreshFailures: number;
    wsReconnects: number;
    roundTransitionFailures: number;
  };
  recentErrors: ApplicationLogEntry[];
}

export type WsServerMessage =
  | {
      type: 'WELCOME';
      serverNow: number;
      round: PublicGameRound | null;
      config: GameConfig;
      recentResults: GameResultRecord[];
      onlineCount: number;
      myPredictions?: PlayerPrediction[];
      canParticipate?: boolean;
    }
  | {
      type: 'SYNC_TICK';
      serverNow: number;
      roundId: string | null;
      status: RoundPhase;
      phaseEndsAt: string | null;
      pausedRemainingMs: number | null;
      onlineCount: number;
    }
  | {
      type: 'ROUND_STATE_CHANGED';
      serverNow: number;
      round: PublicGameRound;
      config: GameConfig;
      onlineCount: number;
    }
  | {
      type: 'ROUND_RESULT';
      serverNow: number;
      result: GameResultRecord;
      recentResults: GameResultRecord[];
    }
  | {
      type: 'ROUND_ACTIVITY';
      roundId: string;
      totalPredictionsCount: number;
      totalPointsStaked: number;
    }
  | {
      type: 'CONFIG_UPDATED';
      config: GameConfig;
      settings?: PlatformSettings;
      ads?: Advertisement[];
      announcements?: AnnouncementItem[];
    }
  | {
      type: 'WALLET_UPDATED';
      wallet: VirtualWallet;
      myPredictions?: PlayerPrediction[];
    }
  | {
      type: 'PRESENCE_SNAPSHOT';
      onlineCount: number;
      presences: UserPresenceRecord[];
    }
  | {
      type: 'LIVE_EVENT';
      event: LiveActivityEvent;
    }
  | {
      type: 'ADMIN_NOTIFICATION';
      notification: AdminNotification;
    }
  | {
      type: 'PARTICIPATION_UPDATED';
      canParticipate: boolean;
      reason: string;
    }
  | {
      type: 'ANNOUNCEMENT_PUBLISHED';
      announcement: AnnouncementItem;
    }
  | {
      type: 'SESSION_REVOKED';
      reason: string;
    };
