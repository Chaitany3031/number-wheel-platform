import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../../../../.env') });
dotenv.config();

export const env = {
  port: Number(process.env.PORT ?? 4000),
  nodeEnv: process.env.NODE_ENV ?? 'development',
  corsOrigin: (process.env.CORS_ORIGIN ?? 'http://localhost:5173,http://127.0.0.1:5173')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
  dbDriver: (process.env.DB_DRIVER ?? 'sqlite') as 'sqlite' | 'postgres',
  sqlitePath: process.env.SQLITE_PATH
    ? path.resolve(process.cwd(), process.env.SQLITE_PATH)
    : process.env.VERCEL === '1'
    ? '/tmp/game-platform.sqlite'
    : path.resolve(process.cwd(), './data/game-platform.sqlite'),
  databaseUrl: process.env.DATABASE_URL ?? '',
  authProvider: (process.env.AUTH_PROVIDER ?? 'local') as 'local' | 'supabase',
  jwtSecret:
    process.env.JWT_SECRET ??
    'dev-only-number-wheel-secret-change-me-in-production-env-2026',
  sessionTtlHours: Number(process.env.SESSION_TTL_HOURS ?? 24),
  supabaseUrl: process.env.SUPABASE_URL ?? '',
  supabaseAnonKey: process.env.SUPABASE_ANON_KEY ?? '',
  supabaseServiceRoleKey: process.env.SUPABASE_SERVICE_ROLE_KEY ?? '',
  // Isolated Demo Mode B toggle: strictly false in production unless explicitly enabled for a non-prod showcase
  demoSandboxMode:
    process.env.DEMO_SANDBOX_MODE !== undefined
      ? process.env.DEMO_SANDBOX_MODE === 'true'
      : (process.env.NODE_ENV ?? 'development') !== 'production',
  seedAdminEmail: process.env.SEED_ADMIN_EMAIL ?? 'admin@wheelplatform.demo',
  seedAdminPassword: process.env.SEED_ADMIN_PASSWORD ?? 'SuperAdmin@Demo2026!',
};
