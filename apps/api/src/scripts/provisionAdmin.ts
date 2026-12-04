import crypto from 'node:crypto';
import { getDb } from '../db/database.js';
import { hashPassword } from '../utils/crypto.js';

async function main() {
  const email = process.env.PROVISION_ADMIN_EMAIL?.trim().toLowerCase();
  const username = process.env.PROVISION_ADMIN_USERNAME?.trim() || 'superadmin';
  const displayName = process.env.PROVISION_ADMIN_DISPLAY_NAME?.trim() || 'Platform Super Admin';

  if (!email) {
    throw new Error('PROVISION_ADMIN_EMAIL is required (never reuse demo email in production)');
  }

  const suppliedPassword = process.env.PROVISION_ADMIN_PASSWORD?.trim();
  const tempPassword =
    suppliedPassword && suppliedPassword.length >= 12
      ? suppliedPassword
      : `${crypto.randomBytes(12).toString('base64url')}!A9`;

  const db = getDb();
  try {
    const existing = await db.get<{ id: string }>(
      'SELECT id FROM profiles WHERE LOWER(email) = LOWER(?) OR LOWER(username) = LOWER(?)',
      [email, username]
    );
    if (existing) {
      console.log('[provision-admin] Admin account already exists:', existing.id);
      return;
    }

    const now = new Date().toISOString();
    const adminId = crypto.randomUUID();
    await db.withTransaction(async () => {
      await db.run(
        `
        INSERT INTO profiles (
          id, username, display_name, email, password_hash, status,
          can_participate, must_change_password, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, 'active', TRUE, TRUE, ?, ?)
      `,
        [adminId, username, displayName, email, hashPassword(tempPassword), now, now]
      );

      await db.run(
        `
        INSERT INTO user_roles (id, user_id, role, assigned_by, created_at, updated_at)
        VALUES (?, ?, 'super_admin', ?, ?, ?)
      `,
        [crypto.randomUUID(), adminId, adminId, now, now]
      );

      await db.run(
        `
        INSERT INTO virtual_point_wallets (id, user_id, balance, total_issued, total_staked, total_won, created_at, updated_at)
        VALUES (?, ?, 10000, 10000, 0, 0, ?, ?)
      `,
        [crypto.randomUUID(), adminId, now, now]
      );
    });

    console.log('[provision-admin] Provisioned initial SUPER_ADMIN:', {
      adminId,
      username,
      email,
      mustChangePassword: true,
    });
    if (!suppliedPassword) {
      console.log(
        '[provision-admin] Generated one-time temporary password (change immediately on first login):',
        tempPassword
      );
    }
  } finally {
    await db.close();
  }
}

main().catch((err) => {
  console.error('[provision-admin] Failed:', err);
  process.exit(1);
});
