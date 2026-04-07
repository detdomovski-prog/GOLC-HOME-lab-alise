const KNOWN_PLACEHOLDERS = new Set([
  'your-client-id-from-yandex',
  'your-client-secret-from-yandex',
  'your-nodered-token',
  'super-secret-jwt-key-change-in-prod',
  'super-secret-nodered-token-change-in-prod',
  'local-internal-token',
  'test-token',
  'alice-oauth-token-valid'
]);

function parseBoolean(value) {
  return ['1', 'true', 'yes', 'on'].includes(String(value || '').trim().toLowerCase());
}

function isDemoModeEnabled() {
  return parseBoolean(process.env.DEMO_MODE);
}

function normalizeUrl(value) {
  return String(value || '').trim().replace(/\/$/, '');
}

function readEnv(name, defaultValue = '') {
  const value = process.env[name];
  return String(value == null ? defaultValue : value).trim();
}

function isPlaceholderValue(value, extraPlaceholders) {
  const normalized = String(value || '').trim();
  if (!normalized) {
    return false;
  }

  const extra = Array.isArray(extraPlaceholders) ? extraPlaceholders : [];
  return KNOWN_PLACEHOLDERS.has(normalized) || extra.includes(normalized);
}

function getConfiguredTokens() {
  const values = Array.from(arguments)
    .map((item) => String(item || '').trim())
    .filter(Boolean);

  if (isDemoModeEnabled()) {
    values.push('alice-oauth-token-valid', 'local-internal-token', 'test-token');
  }

  return new Set(values.filter(Boolean));
}

function collectConfigProblems(entries) {
  return (Array.isArray(entries) ? entries : []).flatMap((entry) => {
    const name = String(entry && entry.name || '').trim();
    const value = String(entry && entry.value || '').trim();
    const placeholderValues = entry && entry.placeholderValues;

    if (!name) {
      return [];
    }

    if (!value) {
      return [`${name} is missing`];
    }

    if (isPlaceholderValue(value, placeholderValues)) {
      return [`${name} uses placeholder value`];
    }

    return [];
  });
}

module.exports = {
  collectConfigProblems,
  getConfiguredTokens,
  isDemoModeEnabled,
  isPlaceholderValue,
  normalizeUrl,
  readEnv
};
