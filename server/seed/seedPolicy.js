function validateSeedConfig(databaseName, password) {
  if (!/_demo$/i.test(String(databaseName || ''))) {
    throw new Error('Refusing to seed: database name must end in _demo. Use the isolated KarmaSetu demo database.');
  }
  const length = String(password || '').length;
  if (length < 12 || length > 128) {
    throw new Error('Set DEMO_PASSWORD to a unique 12–128 character password in the local demo environment file.');
  }
  return true;
}

module.exports = { validateSeedConfig };
