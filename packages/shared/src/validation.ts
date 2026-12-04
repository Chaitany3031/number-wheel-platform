import { z } from 'zod';

export const registerSchema = z.object({
  username: z
    .string()
    .trim()
    .min(3, 'Username must be at least 3 characters')
    .max(24, 'Username must be 24 characters or fewer')
    .regex(/^[a-zA-Z0-9_]+$/, 'Username may contain only letters, numbers, and underscores'),
  displayName: z.string().trim().min(2).max(40),
  email: z.string().trim().email('Valid email required'),
  password: z.string().min(8, 'Password must be at least 8 characters').max(128),
});

export const loginSchema = z.object({
  identifier: z.string().trim().min(2, 'Email or username is required'),
  password: z.string().min(1, 'Password is required'),
});

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Current password is required'),
  newPassword: z.string().min(10, 'New password must be at least 10 characters').max(128),
});

export const submitPredictionSchema = z.object({
  roundId: z.string().uuid(),
  selectedNumber: z.number().int().min(0).max(9),
  pointsStaked: z.number().int().min(1).max(1000000),
  idempotencyKey: z.string().min(8).max(120),
});

export const gameControlSchema = z.object({
  action: z.enum(['start', 'pause', 'resume', 'stop', 'next_round']),
});

export const updateGameConfigSchema = z.object({
  gameTitle: z.string().trim().min(2).max(80).optional(),
  availableNumbers: z
    .array(z.number().int().min(0).max(9))
    .min(2)
    .max(10)
    .refine((nums) => new Set(nums).size === nums.length, 'Numbers must be unique')
    .optional(),
  roundDurationSec: z.number().int().min(15).max(600).optional(),
  bettingDurationSec: z.number().int().min(5).max(500).optional(),
  bettingCloseBufferSec: z.number().int().min(1).max(30).optional(),
  spinDurationSec: z.number().int().min(3).max(30).optional(),
  resultDurationSec: z.number().int().min(2).max(30).optional(),
  waitingDurationSec: z.number().int().min(1).max(60).optional(),
  minPoints: z.number().int().min(1).max(100000).optional(),
  maxPoints: z.number().int().min(1).max(1000000).optional(),
  defaultPoints: z.number().int().min(1).max(100000).optional(),
  maxSelectionsPerRound: z.number().int().min(1).max(10).optional(),
  allowMultipleNumbers: z.boolean().optional(),
  allowEditBeforeClose: z.boolean().optional(),
  autoNextRound: z.boolean().optional(),
  payoutMultiplier: z.number().min(1).max(50).optional(),
  resultMode: z.enum(['RANDOM_CSPRNG', 'MANUAL_DEMO']).optional(),
  initialDemoPoints: z.number().int().min(0).max(1000000).optional(),
  registrationBonusPoints: z.number().int().min(0).max(1000000).optional(),
  dailyAllowancePoints: z.number().int().min(0).max(100000).optional(),
  promotionalBonusPoints: z.number().int().min(0).max(100000).optional(),
  maxWalletCap: z.number().int().min(1000).max(100000000).optional(),
});

export const manualResultSchema = z.object({
  roundId: z.string().uuid(),
  winningNumber: z.number().int().min(0).max(9),
  reason: z.string().trim().min(3).max(240),
  reauthPassword: z.string().min(1, 'Admin re-authentication password is required'),
});

export const userStatusSchema = z.object({
  status: z.enum(['active', 'suspended']),
  reason: z.string().trim().min(3).max(240),
});

export const walletAdjustSchema = z.object({
  userIds: z.array(z.string().uuid()).min(1).max(100),
  operation: z.enum(['credit', 'debit']),
  txType: z.enum(['ADMIN_CREDIT', 'ADMIN_DEBIT', 'PROMO_BONUS', 'INITIAL_GRANT']),
  amount: z.number().int().min(1).max(1000000),
  reason: z.string().trim().min(3).max(240),
  idempotencyKey: z.string().min(8).max(120),
});

export const walletReverseSchema = z.object({
  originalTxId: z.string().uuid(),
  reason: z.string().trim().min(3).max(240),
  reauthPassword: z.string().min(1, 'Admin re-authentication password is required'),
});

export const adUpsertSchema = z.object({
  title: z.string().trim().min(2).max(120),
  description: z.string().trim().max(400).default(''),
  imageUrl: z.string().trim().url().or(z.literal('')).nullable().optional(),
  videoUrl: z.string().trim().url().or(z.literal('')).nullable().optional(),
  destinationUrl: z.string().trim().url().or(z.literal('')).nullable().optional(),
  placement: z.enum([
    'header_banner',
    'above_game',
    'below_game',
    'sidebar',
    'between_results',
    'mobile_ad',
  ]),
  isEnabled: z.boolean().default(true),
  priority: z.number().int().min(0).max(1000).default(10),
  startsAt: z.string().datetime().nullable().optional(),
  endsAt: z.string().datetime().nullable().optional(),
});

export const platformSettingsUpdateSchema = z.object({
  platformName: z.string().trim().min(2).max(80).optional(),
  platformLogoUrl: z.string().trim().max(500).optional(),
  faviconUrl: z.string().trim().max(500).optional(),
  primaryColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  accentColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  backgroundStyle: z.string().trim().min(2).max(50).optional(),
  gameTitle: z.string().trim().min(2).max(80).optional(),
  gameDescription: z.string().trim().max(500).optional(),
  supportEmail: z.string().trim().email().optional(),
  supportTelegramUrl: z.string().trim().max(300).optional(),
  registrationEnabled: z.boolean().optional(),
  loginEnabled: z.boolean().optional(),
  maintenanceMode: z.boolean().optional(),
  announcementBanner: z.string().trim().max(400).optional(),
  termsUrl: z.string().trim().max(300).optional(),
  privacyUrl: z.string().trim().max(300).optional(),
  footerContent: z.string().trim().max(400).optional(),
  socialLinks: z.record(z.string().max(300)).optional(),
  allowConcurrentSessions: z.boolean().optional(),
});

export const authProviderToggleSchema = z.object({
  providerKey: z.string().min(2).max(50),
  isEnabled: z.boolean(),
});

export const announcementSchema = z.object({
  title: z.string().trim().min(2).max(120),
  message: z.string().trim().min(2).max(500),
  severity: z.enum(['info', 'warning', 'success']).default('info'),
  isActive: z.boolean().default(true),
});

export const supportTicketSchema = z.object({
  subject: z.string().trim().min(3).max(120),
  message: z.string().trim().min(5).max(1500),
});

export const supportTicketReplySchema = z.object({
  status: z.enum(['OPEN', 'IN_PROGRESS', 'RESOLVED']),
  adminReply: z.string().trim().max(1000).optional(),
});

export const participationUpdateSchema = z.object({
  canParticipate: z.boolean(),
  reason: z.string().trim().min(3).max(240),
});

export const adminNotesUpdateSchema = z.object({
  adminNotes: z.string().trim().max(2000),
  reason: z.string().trim().min(3).max(240).default('Updated internal admin notes'),
});

export const clientErrorLogSchema = z.object({
  severity: z.enum(['info', 'warn', 'error', 'critical']).default('error'),
  errorCode: z.string().trim().min(1).max(80),
  message: z.string().trim().min(1).max(1000),
  component: z.string().trim().min(1).max(120),
  operation: z.string().trim().min(1).max(120),
  recoveryStatus: z.string().trim().max(120).default('unrecovered'),
});
