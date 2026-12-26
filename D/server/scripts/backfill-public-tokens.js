require('../../../server/register-paths');
/**
 * Backfill `publicToken` (QR status tracker) for tasks created before the
 * field existed. New tasks get a token automatically via the Task schema
 * default. Idempotent: only tasks without a token are updated.
 *
 * Usage:
 *   npm --prefix server run backfill-public-tokens
 *   docker compose run --rm api npm run backfill-public-tokens
 */
require('dotenv').config({ path: require('path').join(__dirname, '..', '..', '..', '.env') });

const crypto = require('node:crypto');
const mongoose = require('mongoose');
const connectDB = require('../../../A/server/config/db');
const Task = require('../../../B/server/models/Task');

async function backfillPublicTokens() {
  const mongoUri = String(process.env.MONGO_URI || '');
  if (!mongoUri) {
    throw new Error('MONGO_URI is not set. Point it at the target MongoDB first.');
  }
  await connectDB(mongoUri);
  const missing = await Task.find({
    $or: [{ publicToken: { $exists: false } }, { publicToken: null }, { publicToken: '' }],
  })
    .select('_id')
    .lean();
  for (const doc of missing) {
    await Task.updateOne(
      { _id: doc._id },
      { $set: { publicToken: crypto.randomBytes(18).toString('hex') } }
    );
  }
  // eslint-disable-next-line no-console
  console.log(`[backfill-public-tokens] assigned public tokens to ${missing.length} task(s)`);
  return missing.length;
}

if (require.main === module) {
  backfillPublicTokens()
    .then(async () => {
      await mongoose.connection.close();
      process.exit(0);
    })
    .catch(async (err) => {
      // eslint-disable-next-line no-console
      console.error('[backfill-public-tokens] failed:', err.message);
      await mongoose.connection.close().catch(() => {});
      process.exit(1);
    });
}

module.exports = { backfillPublicTokens };
