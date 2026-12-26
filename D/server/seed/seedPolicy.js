// Local-only MongoDB hosts. `mongo` is the Docker Compose service name for
// the local MongoDB container (see docker-compose.yml `seed` service); it is
// still guarded by the `_demo` database suffix, the non-production check and
// the empty-database refusal in seed.js, so it cannot target a real database.
const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', 'mongo']);

function validateSeedConfig(databaseName, password, mongoUri, nodeEnv = process.env.NODE_ENV) {
  if (String(nodeEnv || '').toLowerCase() === 'production') {
    throw new Error('Refusing to seed while NODE_ENV=production. Use a separate local demo environment.');
  }
  if (!/_demo$/i.test(String(databaseName || ''))) {
    throw new Error('Refusing to seed: database name must end in _demo. Use the isolated KarmaSetu demo database.');
  }
  const length = String(password || '').length;
  if (length < 12 || length > 128) {
    throw new Error('Set DEMO_PASSWORD to a unique 12–128 character password in the local demo environment file.');
  }
  if (mongoUri !== undefined) {
    let parsed;
    try {
      parsed = new URL(String(mongoUri));
    } catch {
      throw new Error('Refusing to seed: MONGO_URI is not a valid MongoDB URI.');
    }
    if (parsed.protocol !== 'mongodb:' || !LOOPBACK_HOSTS.has(parsed.hostname.toLowerCase())) {
      throw new Error('Refusing to seed: demo databases must use a local MongoDB host (localhost/loopback); remote or production hosts are not allowed.');
    }
    const uriDatabase = decodeURIComponent(parsed.pathname.replace(/^\//, ''));
    if (!uriDatabase || uriDatabase !== String(databaseName)) {
      throw new Error('Refusing to seed: MONGO_URI database name does not match the validated demo database.');
    }
  }
  return true;
}

module.exports = { validateSeedConfig };
