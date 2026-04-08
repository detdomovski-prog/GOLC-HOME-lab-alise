// GET COMMENT 1.1.30:
// Эта версия фиксирует возврат к hosted/user-runtime-proxy схеме.
// Подробная памятка по авторизации и регистрации устройств: `f:\proekttt\skecch\GOLCHOMElab\reliiz\1.1.30.md`.
const axios = require('axios');
const { resolveResponseTimeoutMs } = require('./lib/auto-response-config');

const runtimeDevices = new Map();
let runtimeEndpointRegistered = false;
const DEFAULT_PUBLIC_AUTH_BACKEND_URL = 'https://alice.golchomelab.kz';
const DEFAULT_PENDING_POLL_INTERVAL_MS = 500;

function normalizeUrl(input) {
  return String(input || '').trim().replace(/\/$/, '');
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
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

function resolvePendingPollIntervalMs() {
  const configuredValue = Number(
    pickFirstValue(
      process.env.GOLC_PENDING_POLL_INTERVAL_MS,
      process.env.PENDING_ACTIONS_POLL_INTERVAL_MS,
      process.env.PENDING_POLL_INTERVAL_MS,
      process.env.GOLC_PENDING_ACTION_POLL_MS,
      DEFAULT_PENDING_POLL_INTERVAL_MS
    )
  );

  if (!Number.isFinite(configuredValue)) {
    return DEFAULT_PENDING_POLL_INTERVAL_MS;
  }

  return Math.min(5000, Math.max(250, Math.round(configuredValue)));
}

const knownPlaceholderTokens = new Set([
  'local-internal-token',
  'test-token',
  'alice-oauth-token-valid',
  'your-nodered-token'
]);

function isPublicBackendUrl(value) {
  return normalizeUrl(value).toLowerCase().includes('alice.golchomelab.kz');
}

function getBackendConfigWarnings(backend) {
  const warnings = [];
  const config = backend || {};
  const url = normalizeUrl(config.url);
  const token = String(config.token || '').trim();
  const accessToken = String(config.accessToken || '').trim();

  if (!url) {
    warnings.push('Не задан backendUrl.');
  }

  if (!token && !accessToken) {
    warnings.push('Не задан internalToken.');
  } else if (knownPlaceholderTokens.has(token)) {
    warnings.push(`Используется placeholder internalToken (${token}).`);
  }

  return warnings;
}

const pendingActionPollIntervalMs = resolvePendingPollIntervalMs();

function resolveRuntimeToken(req) {
  const authHeader = String((req.headers && req.headers.authorization) || '').trim();
  if (authHeader.toLowerCase().startsWith('bearer ')) {
    return authHeader.slice(7).trim();
  }

  return String(
    (req.headers && (req.headers['x-token'] || req.headers['x-internal-token'])) || ''
  ).trim();
}

module.exports = function (RED) {
  if (!runtimeEndpointRegistered) {
    RED.httpNode.post('/golchomelab/runtime/devices/:id/action', (req, res) => {
      const allowedTokens = [
        process.env.NODERED_TOKEN,
        process.env.INTERNAL_TOKEN,
        process.env.INTERNAL_AUTH_TOKEN
      ].map((item) => String(item || '').trim()).filter(Boolean);

      const token = resolveRuntimeToken(req);
      if (allowedTokens.length > 0 && (!token || !allowedTokens.includes(token))) {
        return res.status(401).json({ ok: false, error: 'unauthorized' });
      }

      const deviceId = String((req.params && req.params.id) || '').trim();
      const runtimeDevice = runtimeDevices.get(deviceId);
      if (!runtimeDevice || typeof runtimeDevice.handleExternalStateUpdate !== 'function') {
        RED.log.warn(`[golc] runtime push missed: device ${deviceId} not found in runtimeDevices`);
        return res.status(404).json({ ok: false, error: 'device_not_found' });
      }

      const statePatch = (req.body && req.body.state && typeof req.body.state === 'object')
        ? req.body.state
        : {};

      runtimeDevice.handleExternalStateUpdate(statePatch, {
        source: 'push',
        action: (req.body && req.body.action) || null
      });

      if (typeof runtimeDevice.status === 'function') {
        runtimeDevice.status({ fill: 'green', shape: 'dot', text: 'action via push' });
      }
      if (typeof runtimeDevice.log === 'function') {
        runtimeDevice.log(`[golc] action received via push for ${deviceId}: ${JSON.stringify(statePatch)}`);
      }

      return res.json({ ok: true, id: deviceId });
    });

    runtimeEndpointRegistered = true;
  }

  function DeviceProfileGolcNode(config) {
    RED.nodes.createNode(this, config);
    const node = this;

    const userProfile = RED.nodes.getNode(config.userProfile);

    this.deviceName = config.deviceName || '';
    this.deviceDescription = config.deviceDescription || '';
    this.deviceRoom = config.deviceRoom || 'Комната';
    this.deviceType = config.deviceType || 'devices.types.light';
    this.deviceId = String(config.deviceId || '').trim();
    this.userProfile = config.userProfile || '';

    const capabilityRegistry = new Map();
    const propertyRegistry = new Map();
    const stateListeners = new Map();
    const currentState = {};
    let lastSyncSignature = '';
    let syncChain = Promise.resolve();
    let pendingPollTimer = null;
    let pendingPollActive = false;
    let registrationKeepaliveTimer = null;
    const initialDefinitionSyncTimers = [];
    let isClosing = false;
    let lastKnownOwnerId = '';
    let lastKnownBackendConfig = null;

    this.getDeviceId = () => {
      if (this.deviceId) {
        return this.deviceId;
      }

      const room = (this.deviceRoom || 'room').toLowerCase().replace(/\s+/g, '_');
      const name = (this.deviceName || 'device').toLowerCase().replace(/\s+/g, '_');
      return `${room}_${name}`;
    };

    this.getUserProfile = () => userProfile || null;

    this.getOwnerId = () => {
      const authInfo = userProfile && typeof userProfile.getAuthInfo === 'function'
        ? userProfile.getAuthInfo()
        : {
            userId: (userProfile && userProfile.credentials && userProfile.credentials.userId) || ''
          };

      const ownerId = String((authInfo && authInfo.userId) || '').trim();
      if (ownerId) {
        lastKnownOwnerId = ownerId;
      }
      return ownerId;
    };

    this.getOwnerHeaders = (ownerIdOverride) => {
      const ownerId = String(ownerIdOverride || this.getOwnerId() || lastKnownOwnerId || '').trim();
      return ownerId ? { 'X-Owner-Id': ownerId } : {};
    };

    this.getAuthInfo = () => userProfile && typeof userProfile.getAuthInfo === 'function'
      ? userProfile.getAuthInfo()
      : {
          accessToken: (userProfile && userProfile.credentials && userProfile.credentials.accessToken) || '',
          userId: (userProfile && userProfile.credentials && userProfile.credentials.userId) || ''
        };

    this.getBackendConfig = () => {
      const localCredentials = this.credentials || {};
      const authInfo = this.getAuthInfo();
      const runtimeApiConfig = userProfile && typeof userProfile.getRuntimeApiConfig === 'function'
        ? userProfile.getRuntimeApiConfig()
        : null;
      const userBackend = userProfile && typeof userProfile.getBackendConfig === 'function'
        ? userProfile.getBackendConfig()
        : {
            url: ((userProfile && userProfile.credentials && userProfile.credentials.backendUrl) || '').replace(/\/$/, ''),
            token: (userProfile && userProfile.credentials && userProfile.credentials.internalToken) || ''
          };

      const url = String(localCredentials.backendUrl || userBackend.url || '').replace(/\/$/, '');
      const token = String(localCredentials.internalToken || userBackend.token || '').trim();

      if (url && token) {
        lastKnownBackendConfig = {
          mode: 'internal',
          url,
          token,
          accessToken: String(authInfo.accessToken || '').trim(),
          ownerId: String(authInfo.userId || '').trim()
        };
        return lastKnownBackendConfig;
      }

      if (runtimeApiConfig && runtimeApiConfig.mode === 'user-runtime-proxy' && runtimeApiConfig.url && runtimeApiConfig.accessToken) {
        lastKnownBackendConfig = {
          mode: 'user-runtime-proxy',
          url: String(runtimeApiConfig.url || '').replace(/\/$/, ''),
          token: '',
          accessToken: String(runtimeApiConfig.accessToken || '').trim(),
          ownerId: String(runtimeApiConfig.userId || '').trim()
        };
        return lastKnownBackendConfig;
      }

      const hostedUrl = resolveHostedRuntimeBackendUrl();
      const accessToken = String(authInfo.accessToken || '').trim();
      lastKnownBackendConfig = {
        mode: accessToken && hostedUrl ? 'user-runtime-proxy' : 'missing',
        url: url || hostedUrl,
        token,
        accessToken,
        ownerId: String(authInfo.userId || '').trim()
      };

      return lastKnownBackendConfig;
    };

    const ensureBackendConfig = (backend) => {
      const target = backend && typeof backend === 'object' ? backend : this.getBackendConfig();
      if (!String(target.url || '').trim()) {
        throw new Error('Backend URL is not configured in device-profile-golc');
      }
      if (target.mode === 'user-runtime-proxy') {
        if (!String(target.accessToken || '').trim()) {
          throw new Error('Access token is not configured in user-profile-golc');
        }
        return target;
      }
      if (!String(target.token || '').trim()) {
        throw new Error('Internal token is not configured in device-profile-golc');
      }
      return target;
    };

    const buildBackendHeaders = (backend, extraHeaders) => {
      const target = ensureBackendConfig(backend);
      if (target.mode === 'user-runtime-proxy') {
        return {
          Authorization: `Bearer ${target.accessToken}`,
          ...this.getOwnerHeaders(),
          ...(extraHeaders || {})
        };
      }

      return {
        'X-Internal-Token': target.token,
        ...this.getOwnerHeaders(),
        ...(extraHeaders || {})
      };
    };

    const buildBackendUrl = (backend, internalPath, proxyPath) => {
      const target = ensureBackendConfig(backend);
      if (target.mode === 'user-runtime-proxy') {
        return `${target.url}${proxyPath}`;
      }

      return `${target.url}${internalPath}`;
    };

    this.getRuntimeConfig = () => {
      const localCredentials = this.credentials || {};
      const url = normalizeUrl(
        localCredentials.runtimeUrl
        || process.env.NODERED_RUNTIME_URL
        || process.env.NODERED_PUBLIC_URL
        || process.env.NODERED_URL
        || ''
      );
      const token = String(
        localCredentials.runtimeToken
        || process.env.NODERED_TOKEN
        || process.env.INTERNAL_TOKEN
        || process.env.INTERNAL_AUTH_TOKEN
        || localCredentials.internalToken
        || (userProfile && userProfile.credentials && userProfile.credentials.internalToken)
        || ''
      ).trim();

      return { url, token };
    };

    this.credentials = {
      ...(userProfile && userProfile.credentials ? userProfile.credentials : {}),
      ...(this.credentials || {})
    };

    const buildDeviceDefinition = () => {
      const runtime = this.getRuntimeConfig();
      const ownerId = this.getOwnerId();

      return {
        id: this.getDeviceId(),
        name: this.deviceName || this.getDeviceId(),
        description: this.deviceDescription || '',
        room: this.deviceRoom || '',
        type: this.deviceType,
        status_info: { reportable: true },
        capabilities: Array.from(capabilityRegistry.values()),
        properties: Array.from(propertyRegistry.values()),
        device_info: {
          manufacturer: 'GOLC',
          model: this.getDeviceId(),
          hw_version: '1.0',
          sw_version: '1.1.16'
        },
        state: { ...currentState },
        ...(ownerId ? { ownerId } : {}),
        ...(runtime.url ? {
          runtime: {
            url: runtime.url,
            token: runtime.token
          }
        } : {})
      };
    };

    const hasRegisteredFeatures = () => capabilityRegistry.size > 0 || propertyRegistry.size > 0;

    const buildStatePatch = (previousState, nextState) => {
      const patch = {};
      const keys = new Set([
        ...Object.keys(previousState || {}),
        ...Object.keys(nextState || {})
      ]);

      keys.forEach((key) => {
        if (previousState[key] !== nextState[key]) {
          patch[key] = nextState[key];
        }
      });

      return patch;
    };

    const getCapabilityIndex = (capabilityDefinition) => {
      const definition = capabilityDefinition && typeof capabilityDefinition === 'object'
        ? capabilityDefinition
        : {};
      const type = String(definition.type || '').trim();
      const parameters = definition.parameters && typeof definition.parameters === 'object'
        ? definition.parameters
        : {};
      const instance = String(parameters.instance || '').trim();
      return `${type}.${instance}`;
    };

    const getPropertyIndex = (propertyDefinition) => {
      const definition = propertyDefinition && typeof propertyDefinition === 'object'
        ? propertyDefinition
        : {};
      const type = String(definition.type || '').trim();
      const parameters = definition.parameters && typeof definition.parameters === 'object'
        ? definition.parameters
        : {};
      const instance = String(parameters.instance || '').trim();
      return `${type}.${instance}`;
    };

    const ensureUniqueCapability = (nodeId, capabilityDefinition) => {
      const nextIndex = getCapabilityIndex(capabilityDefinition);
      if (!nextIndex || nextIndex === '.') {
        return;
      }

      for (const [existingNodeId, existingDefinition] of capabilityRegistry.entries()) {
        if (existingNodeId === nodeId) {
          continue;
        }

        if (getCapabilityIndex(existingDefinition) === nextIndex) {
          throw new Error(`Дублирующий capability на устройстве: ${nextIndex}`);
        }
      }
    };

    const ensureUniqueProperty = (nodeId, propertyDefinition) => {
      const nextIndex = getPropertyIndex(propertyDefinition);
      if (!nextIndex || nextIndex === '.') {
        return;
      }

      for (const [existingNodeId, existingDefinition] of propertyRegistry.entries()) {
        if (existingNodeId === nodeId) {
          continue;
        }

        if (getPropertyIndex(existingDefinition) === nextIndex) {
          throw new Error(`Дублирующий property на устройстве: ${nextIndex}`);
        }
      }
    };

    const notifyStateListeners = (statePatch, meta) => {
      if (!statePatch || Object.keys(statePatch).length < 1) {
        return;
      }

      for (const listener of stateListeners.values()) {
        try {
          listener(statePatch, meta || {});
        } catch (error) {
          node.debug(`Ошибка listener состояния: ${error.message}`);
        }
      }
    };

    this.handleExternalStateUpdate = (statePatch, meta) => {
      const nextPatch = statePatch && typeof statePatch === 'object' ? statePatch : {};
      if (Object.keys(nextPatch).length < 1) {
        return;
      }

      const effectivePatch = buildStatePatch(currentState, { ...currentState, ...nextPatch });
      Object.assign(currentState, nextPatch);
      notifyStateListeners(effectivePatch, meta || { source: 'push' });
    };

    const pollPendingActions = async () => {
      if (pendingPollActive) {
        return;
      }

      pendingPollActive = true;

      try {
        const backend = ensureBackendConfig(this.getBackendConfig());
        const response = await axios.request({
          timeout: 5000,
          method: 'GET',
          url: buildBackendUrl(backend, `/internal/devices/${encodeURIComponent(this.getDeviceId())}/pending-actions`, `/api/runtime/devices/${encodeURIComponent(this.getDeviceId())}/pending-actions`),
          headers: buildBackendHeaders(backend)
        });

        const payload = response && response.data && response.data.payload ? response.data.payload : {};
        const actions = Array.isArray(payload.actions) ? payload.actions : [];

        if (actions.length > 0) {
          node.status({ fill: 'yellow', shape: 'dot', text: `pending actions: ${actions.length}` });
          node.log(`[golc] pending actions pulled for ${this.getDeviceId()}: ${actions.length}`);
        }

        for (const item of actions) {
          const statePatch = item && item.state && typeof item.state === 'object' ? item.state : {};
          if (Object.keys(statePatch).length < 1) {
            continue;
          }

          this.handleExternalStateUpdate(statePatch, {
            source: 'poll',
            action: item.action || null,
            queued_at: item.created_at || null
          });

          node.status({ fill: 'green', shape: 'dot', text: 'action via poll' });
          node.log(`[golc] action received via poll for ${this.getDeviceId()}: ${JSON.stringify(statePatch)}`);
        }
      } catch (error) {
        const statusCode = error && error.response ? error.response.status : 0;
        if (statusCode && statusCode !== 404) {
          node.debug(`Ошибка poll pending actions для ${this.getDeviceId()}: ${error.message}`);
        }
      } finally {
        pendingPollActive = false;
      }
    };

    const ensurePendingPoll = () => {
      if (pendingPollTimer) {
        return;
      }

      pendingPollTimer = setInterval(() => {
        pollPendingActions().catch(() => null);
      }, pendingActionPollIntervalMs);

      if (pendingPollTimer && typeof pendingPollTimer.unref === 'function') {
        pendingPollTimer.unref();
      }

      pollPendingActions().catch(() => null);
      node.status({ fill: 'blue', shape: 'ring', text: 'poll fallback active' });
      node.log(`[golc] poll fallback active for ${this.getDeviceId()} (${pendingActionPollIntervalMs}ms)`);
    };

    const ensureRegistrationKeepalive = () => {
      if (registrationKeepaliveTimer) {
        return;
      }

      registrationKeepaliveTimer = setInterval(() => {
        if (!hasRegisteredFeatures()) {
          return;
        }

        syncDeviceDefinition().catch((error) => {
          node.debug(`Ошибка registration keepalive для ${this.getDeviceId()}: ${error.message}`);
        });
      }, 30000);

      if (registrationKeepaliveTimer && typeof registrationKeepaliveTimer.unref === 'function') {
        registrationKeepaliveTimer.unref();
      }
    };

    const clearInitialDefinitionSyncTimers = () => {
      while (initialDefinitionSyncTimers.length > 0) {
        const timer = initialDefinitionSyncTimers.pop();
        if (timer) {
          clearTimeout(timer);
        }
      }
    };

    const scheduleInitialDefinitionSync = () => {
      clearInitialDefinitionSyncTimers();

      [500, 1500, 4000].forEach((delayMs) => {
        const timer = setTimeout(() => {
          if (isClosing || !hasRegisteredFeatures()) {
            return;
          }

          queueDeviceDefinitionSync().catch((error) => {
            node.debug(`Ошибка initial definition sync для ${this.getDeviceId()}: ${error.message}`);
          });
        }, delayMs);

        if (timer && typeof timer.unref === 'function') {
          timer.unref();
        }

        initialDefinitionSyncTimers.push(timer);
      });
    };

    const forceDeleteDeviceRegistration = async () => {
      const backend = lastKnownBackendConfig || this.getBackendConfig();
      const ownerId = String(this.getOwnerId() || lastKnownOwnerId || '').trim();
      const deviceId = this.getDeviceId();

      if (!backend || !backend.url) {
        return null;
      }

      return axios.request({
        timeout: 10000,
        method: 'DELETE',
        url: buildBackendUrl(backend, `/internal/registry/devices/${encodeURIComponent(deviceId)}`, `/api/runtime/registry/devices/${encodeURIComponent(deviceId)}`),
        headers: buildBackendHeaders(backend, this.getOwnerHeaders(ownerId))
      }).catch((error) => {
        if (error && error.response && error.response.status === 404) {
          return { status: 404, data: { ok: true } };
        }
        throw error;
      });
    };

    const syncDeviceDefinition = async () => {
      if (isClosing && hasRegisteredFeatures()) {
        return null;
      }

      const backend = ensureBackendConfig(this.getBackendConfig());
      const runtime = this.getRuntimeConfig();
      const device = buildDeviceDefinition();
      const ownerId = this.getOwnerId();
      const backendWarnings = getBackendConfigWarnings(backend);
      const signature = hasRegisteredFeatures() ? JSON.stringify(device) : `deleted:${device.id}`;
      let lastError = null;

      if (hasRegisteredFeatures() && !ownerId) {
        node.warn(`[golc] устройство ${device.id} регистрируется без ownerId. Для owner-aware discovery подключите и авторизуйте user-profile-golc.`);
        node.status({ fill: 'yellow', shape: 'ring', text: 'нет ownerId для discovery' });
      }

      if (hasRegisteredFeatures() && backendWarnings.length > 0) {
        backendWarnings.forEach((warning) => {
          node.warn(`[golc] устройство ${device.id}: ${warning}`);
        });
        if (ownerId) {
          node.status({ fill: 'yellow', shape: 'ring', text: 'проверь backend/token' });
        }
      }

      for (let attempt = 1; attempt <= 3; attempt += 1) {
        try {
          const response = hasRegisteredFeatures()
            ? await axios.request({
                timeout: 10000,
                method: 'POST',
                url: buildBackendUrl(backend, '/internal/registry/devices', '/api/runtime/registry/devices'),
                headers: buildBackendHeaders(backend, {
                  'content-type': 'application/json',
                  ...(runtime.url ? { 'X-Runtime-Url': runtime.url } : {}),
                  ...(runtime.token ? { 'X-Runtime-Token': runtime.token } : {}),
                  ...(backend.mode === 'user-runtime-proxy' ? { 'X-Owner-Id': this.getOwnerId() } : {})
                }),
                data: { devices: [device] }
              })
            : await axios.request({
                timeout: 10000,
                method: 'DELETE',
                url: buildBackendUrl(backend, `/internal/registry/devices/${encodeURIComponent(device.id)}`, `/api/runtime/registry/devices/${encodeURIComponent(device.id)}`),
                headers: buildBackendHeaders(backend, this.getOwnerHeaders(this.getOwnerId() || lastKnownOwnerId))
              }).catch((error) => {
                if (error && error.response && error.response.status === 404) {
                  return { status: 404, data: { ok: true } };
                }
                throw error;
              });

          lastSyncSignature = signature;
          return response;
        } catch (error) {
          lastError = error;
          const statusCode = error && error.response ? error.response.status : 0;
          if (statusCode === 401) {
            node.status({ fill: 'red', shape: 'ring', text: '401 backend token' });
            node.warn(`[golc] регистрация устройства ${device.id} отклонена backend (${backend.url}) с HTTP 401. Проверьте backendUrl/internalToken в user-profile-golc.`);
          }
          if (attempt < 3) {
            node.warn(`Повтор регистрации устройства ${device.id}: попытка ${attempt + 1}/3`);
            await delay(attempt * 1000);
            continue;
          }
        }
      }

      throw lastError;
    };

    const queueDeviceDefinitionSync = () => {
      if (isClosing) {
        return syncChain;
      }

      syncChain = syncChain
        .catch(() => null)
        .then(async () => {
          const signature = JSON.stringify(buildDeviceDefinition());
          if (signature === lastSyncSignature) {
            return null;
          }

          return syncDeviceDefinition();
        });

      return syncChain;
    };

    this.registerCapability = async (nodeId, capabilityDefinition, initialState) => {
      if (isClosing) {
        return null;
      }
      ensureUniqueCapability(nodeId, capabilityDefinition);
      capabilityRegistry.set(nodeId, capabilityDefinition);
      if (initialState && typeof initialState === 'object') {
        Object.assign(currentState, initialState);
      }
      return queueDeviceDefinitionSync();
    };

    this.unregisterCapability = async (nodeId) => {
      if (isClosing) {
        return null;
      }
      capabilityRegistry.delete(nodeId);
      return queueDeviceDefinitionSync();
    };

    this.registerProperty = async (nodeId, propertyDefinition, initialState) => {
      if (isClosing) {
        return null;
      }
      ensureUniqueProperty(nodeId, propertyDefinition);
      propertyRegistry.set(nodeId, propertyDefinition);
      if (initialState && typeof initialState === 'object') {
        Object.assign(currentState, initialState);
      }
      return queueDeviceDefinitionSync();
    };

    this.unregisterProperty = async (nodeId) => {
      if (isClosing) {
        return null;
      }
      propertyRegistry.delete(nodeId);
      return queueDeviceDefinitionSync();
    };

    this.updateState = async (statePatch, options) => {
      if (isClosing) {
        return null;
      }
      const backend = ensureBackendConfig(this.getBackendConfig());
      const nextState = statePatch && typeof statePatch === 'object' ? statePatch : {};
      const timeoutMs = resolveResponseTimeoutMs(options && options.timeoutMs);
      Object.assign(currentState, nextState);

      try {
        return await axios.request({
          timeout: timeoutMs,
          method: 'POST',
          url: buildBackendUrl(backend, `/internal/devices/${encodeURIComponent(this.getDeviceId())}/state`, `/api/runtime/devices/${encodeURIComponent(this.getDeviceId())}/state`),
          headers: buildBackendHeaders(backend, { 'content-type': 'application/json' }),
          data: { state: nextState }
        });
      } catch (error) {
        if (error && (error.code === 'ECONNABORTED' || /timeout/i.test(String(error.message || '')))) {
          throw new Error('TIMEOUT');
        }
        const statusCode = error && error.response ? error.response.status : 0;
        if (statusCode === 401) {
          node.status({ fill: 'red', shape: 'ring', text: '401 backend token' });
          node.warn(`[golc] обновление состояния ${this.getDeviceId()} отклонено backend (${backend.url}) с HTTP 401. Проверьте backendUrl/internalToken в user-profile-golc.`);
        }
        if (statusCode === 404) {
          await queueDeviceDefinitionSync();
          return axios.request({
            timeout: 5000,
            method: 'POST',
            url: buildBackendUrl(backend, `/internal/devices/${encodeURIComponent(this.getDeviceId())}/state`, `/api/runtime/devices/${encodeURIComponent(this.getDeviceId())}/state`),
            headers: buildBackendHeaders(backend, { 'content-type': 'application/json' }),
            data: { state: nextState }
          });
        }

        throw error;
      }
    };

    this.ensureDeviceRegistered = async () => {
      if (isClosing) {
        return null;
      }
      const signature = JSON.stringify(buildDeviceDefinition());
      if (signature === lastSyncSignature) {
        return null;
      }
      return queueDeviceDefinitionSync();
    };

    this.registerStateListener = (listenerId, handler) => {
      if (!listenerId || typeof handler !== 'function') {
        return;
      }

      stateListeners.set(listenerId, handler);
    };

    this.unregisterStateListener = (listenerId) => {
      if (!listenerId) {
        return;
      }

      stateListeners.delete(listenerId);
    };

    runtimeDevices.set(this.getDeviceId(), this);
    ensurePendingPoll();
    ensureRegistrationKeepalive();
    scheduleInitialDefinitionSync();
    node.log(`[golc] device profile active for ${this.getDeviceId()}`);

    this.on('close', async (removed, done) => {
      isClosing = true;
      clearInitialDefinitionSyncTimers();
      if (pendingPollTimer) {
        clearInterval(pendingPollTimer);
        pendingPollTimer = null;
      }

      if (registrationKeepaliveTimer) {
        clearInterval(registrationKeepaliveTimer);
        registrationKeepaliveTimer = null;
      }

      runtimeDevices.delete(this.getDeviceId());
      stateListeners.clear();

      if (removed) {
        capabilityRegistry.clear();
        propertyRegistry.clear();
        try {
          await forceDeleteDeviceRegistration();
        } catch (error) {
          node.warn(`Не удалось удалить устройство ${this.getDeviceId()} из backend registry: ${error.message}`);
        }
      }

      done();
    });
  }

  RED.nodes.registerType('device-profile-golc', DeviceProfileGolcNode, {
    credentials: {
      userLabel: { type: 'text' },
      backendUrl: { type: 'text' },
      internalToken: { type: 'password' },
      runtimeUrl: { type: 'text' },
      runtimeToken: { type: 'password' }
    }
  });
};
