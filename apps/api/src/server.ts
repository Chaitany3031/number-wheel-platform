import { env } from './config/env.js';
import { createPlatformServer } from './app.js';

async function main() {
  const ctx = await createPlatformServer();
  ctx.server.listen(env.port, () => {
    console.log(
      `[API] Number Wheel Game Server listening on http://localhost:${env.port} (WS /ws, driver=${env.dbDriver}, demoSandbox=${env.demoSandboxMode})`
    );
  });

  const handleSignal = async () => {
    console.log('[API] Shutting down gracefully...');
    await ctx.shutdown();
    process.exit(0);
  };

  process.on('SIGINT', handleSignal);
  process.on('SIGTERM', handleSignal);
}

main().catch((err) => {
  console.error('[API] Fatal startup error:', err);
  process.exit(1);
});
