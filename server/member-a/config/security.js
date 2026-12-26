const PLACEHOLDER_SECRET_PREFIXES = ['replace-', 'change-me', 'your-secret'];

function validateSecurityConfig(env = process.env) {
  const secret = String(env.JWT_SECRET || '');
  if (secret.length < 32 || PLACEHOLDER_SECRET_PREFIXES.some((prefix) => secret.toLowerCase().startsWith(prefix))) {
    throw new Error('JWT_SECRET must be a unique, non-placeholder secret of at least 32 characters');
  }

  const throttleSecret = String(env.RATE_LIMIT_HMAC_SECRET || '');
  if (throttleSecret && (throttleSecret.length < 32 || PLACEHOLDER_SECRET_PREFIXES.some((prefix) => throttleSecret.toLowerCase().startsWith(prefix)))) {
    throw new Error('RATE_LIMIT_HMAC_SECRET must be a unique, non-placeholder secret of at least 32 characters when configured');
  }

  const expiresIn = String(env.JWT_EXPIRES_IN || '8h');
  if (!/^[1-9]\d*(s|m|h|d)$/.test(expiresIn)) {
    throw new Error('JWT_EXPIRES_IN must be a positive duration with an explicit s, m, h, or d unit');
  }
  return true;
}

module.exports = { validateSecurityConfig };
