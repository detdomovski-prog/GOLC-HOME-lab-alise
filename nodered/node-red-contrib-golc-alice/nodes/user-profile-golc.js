// GET COMMENT 1.1.30:
// Детальное описание текущей схемы one-click/multi-user авторизации и смысла изменений
// зафиксировано в `f:\proekttt\skecch\GOLCHOMElab\reliiz\1.1.30.md`.
const knownPlaceholderTokens = new Set([
  'local-internal-token',
  'test-token',
  'alice-oauth-token-valid',
  'your-nodered-token'
]);
const DEFAULT_PUBLIC_AUTH_BACKEND_URL = 'https://alice.golchomelab.kz';

function normalizeUrl(value) {
  return String(value || '').trim().replace(/\/$/, '');
}

function isPublicBackendUrl(value) {
  const url = normalizeUrl(value).toLowerCase();
  return url.includes('alice.golchomelab.kz');
}

function pickFirstValue(...values) {
  for (const value of values) {
    const normalized = String(value || '').trim();
    if (normalized) {
      return normalized;
    }
  }

  return '';
}

function resolveHostedRuntimeBackendUrl() {
  return normalizeUrl(
    pickFirstValue(
      process.env.GOLC_AUTH_BACKEND_URL,
      process.env.PUBLIC_AUTH_BACKEND_URL,
      process.env.PUBLIC_BACKEND_URL,
      process.env.GOLC_BACKEND_URL,
      process.env.BACKEND_URL,
      process.env.SMART_HOME_URL,
      process.env.AUTH_BACKEND_URL,
      process.env.OAUTH_BACKEND_URL,
      process.env.YANDEX_BRIDGE_URL,
      DEFAULT_PUBLIC_AUTH_BACKEND_URL
    )
  );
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
      token: String((this.credentials && this.credentials.internalToken) || '').trim()
    });

    this.getRuntimeApiConfig = () => {
      const authInfo = this.getAuthInfo();
      const backendUrl = normalizeUrl((this.credentials && this.credentials.backendUrl) || resolveHostedRuntimeBackendUrl());
      const accessToken = String((authInfo && authInfo.accessToken) || '').trim();
      const userId = String((authInfo && authInfo.userId) || '').trim();

      return {
        mode: accessToken && backendUrl ? 'user-runtime-proxy' : 'missing',
        url: backendUrl,
        accessToken,
        userId
      };
    };

    this.getBackendDiagnostics = () => buildBackendDiagnostics(this.getBackendConfig());

    const backendDiagnostics = this.getBackendDiagnostics();
    if (backendDiagnostics.hasWarnings && !this.getRuntimeApiConfig().accessToken) {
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
