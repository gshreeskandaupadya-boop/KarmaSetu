function parseTrustProxySetting(value) {
  const raw = String(value ?? '').trim();
  if (!raw || raw === 'false') return false;
  if (raw === 'true' || raw.includes('*')) {
    throw new Error('TRUST_PROXY must be an explicit hop count or trusted proxy IP/CIDR list; wildcard trust is unsafe');
  }
  if (/^\d+$/.test(raw)) return Number(raw);
  const proxies = raw.split(',').map((entry) => entry.trim());
  if (proxies.some((entry) => !entry)) throw new Error('TRUST_PROXY contains an empty proxy entry');
  return proxies;
}

module.exports = { parseTrustProxySetting };
