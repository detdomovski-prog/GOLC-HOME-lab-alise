const knownPlaceholderTokens = new Set([
  'local-internal-token',
  'test-token',
  'alice-oauth-token-valid',
  'your-nodered-token'
]);

function normalizeUrl(value) {
  return String(value || '').trim().replace(/\/$/, '');
}

function isPublicBackendUrl(value) {
  const url = normalizeUrl(value).toLowerCase();
  return url.includes('alice.golchomelab.kz');
}

function buildBackendDiagnostics(config) {
  const backend = config || {};
  const url = normalizeUrl(backend.url);
  const token = String(backend.token || '').trim();
  const warnings = [];

  if (!url) {
    warnings.push('Не задан backendUrl.');
  }

  if (!token) {
    warnings.push('Не задан internalToken.');
  } else if (knownPlaceholderTokens.has(token)) {
    warnings.push(`Сохранён placeholder internalToken (${token}). Для live-регистрации нужен реальный токен backend.`);
  }

  return {
    url,
    token,
    warnings,
    hasWarnings: warnings.length > 0,
    isPlaceholderToken: knownPlaceholderTokens.has(token),
    isPublicBackendUrl: isPublicBackendUrl(url)
  };
}

module.exports = function (RED) {
  function UserProfileGolcNode(config) {
    RED.nodes.createNode(this, config);

    this.profileName = config.profileName || '';
    this.userLabel = config.userLabel || '';
    this.clientId = config.clientId || '';

    this.getAuthInfo = () => ({
      accessToken: (this.credentials && this.credentials.accessToken) || '',
      userId: (this.credentials && this.credentials.userId) || ''
    });

    this.getBackendConfig = () => ({
      url: normalizeUrl((this.credentials && this.credentials.backendUrl) || 'https://alice.golchomelab.kz'),
      token: String((this.credentials && this.credentials.internalToken) || 'local-internal-token').trim()
    });

    this.getBackendDiagnostics = () => buildBackendDiagnostics(this.getBackendConfig());

    const backendDiagnostics = this.getBackendDiagnostics();
    if (backendDiagnostics.hasWarnings) {
      backendDiagnostics.warnings.forEach((warning) => {
        this.warn(`[golc] user-profile-golc ${this.profileName || this.userLabel || this.id}: ${warning}`);
      });
    }
  }

  RED.nodes.registerType('user-profile-golc', UserProfileGolcNode, {
    credentials: {
      backendUrl: { type: 'text' },
      internalToken: { type: 'password' },
      accessToken: { type: 'password' },
      userId: { type: 'text' }
    }
  });
};
