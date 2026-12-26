require('../../../server/register-paths');
/**
 * Create the first real Admin account (production bootstrap).
 *
 * The demo seeder (`npm run seed`) is intentionally blocked in production and
 * only works on an empty `*_demo` database, so a real deployment needs this
 * script to create its first account. It never overwrites an existing user:
 * if ADMIN_EMAIL already exists it refuses and exits non-zero.
 *
 * Usage (Docker):
 *   docker compose run --rm \
 *     -e ADMIN_EMAIL=admin@example.org \
 *     -e ADMIN_PASSWORD='a-strong-12-plus-char-password' \
 *     -e ADMIN_NAME='KarmaSetu Admin' \
 *     api npm run create-admin
 *
 * Usage (local, repo-root .env provides MONGO_URI):
 *   ADMIN_EMAIL=... ADMIN_PASSWORD=... npm --prefix server run create-admin
 *
 * Environment:
 *   MONGO_URI       (required) MongoDB connection string for the target DB
 *   ADMIN_EMAIL     (required) email for the new Admin account
 *   ADMIN_PASSWORD  (required) 12–128 characters; never logged or stored raw
 *   ADMIN_NAME      (optional) display name, defaults to "KarmaSetu Admin"
 */
require('dotenv').config({ path: require('path').join(__dirname, '..', '..', '..', '.env') });

const mongoose = require('mongoose');
const bcrypt = require('bcrypt');

const connectDB = require('../config/db');
const User = require('../models/User');
const { logAudit } = require('../../../D/server/utils/audit');

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

async function createAdmin() {
  const mongoUri = String(process.env.MONGO_URI || '');
  if (!mongoUri) {
    throw new Error('MONGO_URI is not set. Point it at the target MongoDB first.');
  }

  const email = String(process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  if (!EMAIL_RE.test(email)) {
    throw new Error('ADMIN_EMAIL must be a valid email address.');
  }

  const password = String(process.env.ADMIN_PASSWORD || '');
  if (password.length < 12 || password.length > 128) {
    throw new Error('ADMIN_PASSWORD must be 12–128 characters.');
  }

  const name = String(process.env.ADMIN_NAME || 'KarmaSetu Admin').trim() || 'KarmaSetu Admin';
  if (name.length > 120) {
    throw new Error('ADMIN_NAME must be at most 120 characters.');
  }

  await connectDB(mongoUri);

  const existing = await User.findOne({ email }).select('_id email role').lean();
  if (existing) {
    throw new Error(
      `Refusing to overwrite: a user with email ${email} already exists (role ${existing.role}). ` +
        'Use the Admin UI to manage accounts, or reset the password through the normal flow.'
    );
  }

  const passwordHash = await bcrypt.hash(password, 12);
  const admin = await User.create({
    name,
    email,
    passwordHash,
    role: 'Admin',
    isActive: true,
    schemes: [],
    jurisdiction: {},
  });

  // Record the bootstrap in the same append-only audit chain as every other
  // critical operation. If this fails the account still exists; surface it.
  await logAudit('auth.admin.bootstrap', 'User', admin._id, { email, role: 'Admin' }, admin);

  // eslint-disable-next-line no-console
  console.log(`[create-admin] Admin account created: ${email}`);
  return admin;
}

if (require.main === module) {
  createAdmin()
    .then(async () => {
      await mongoose.connection.close();
      process.exit(0);
    })
    .catch(async (err) => {
      // eslint-disable-next-line no-console
      console.error('[create-admin] failed:', err.message);
      await mongoose.connection.close().catch(() => {});
      process.exit(1);
    });
}

module.exports = { createAdmin };
