const axios = require('axios');

const runtimeDevices = new Map();
let runtimeEndpointRegistered = false;

function normalizeUrl(input) {
  return String(input || '').trim().replace(/\/$/, '');
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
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

  if (!url) {
    warnings.push('Не задан backendUrl.');
  }

  if (isPublicBackendUrl(url)) {
    warnings.push(`Используется публичный backend URL ${url}. Для live-регистрации обычно нужен внутренний backend.`);
  }

  if (!token) {
    warnings.push('Не задан internalToken.');
  } else if (knownPlaceholderTokens.has(token)) {
    warnings.push(`Используется placeholder internalToken (${token}).`);
  }

  return warnings;
}

const pendingActionPollIntervalMs = Math.max(
  200,
  Number(process.env.GOLC_PENDING_ACTION_POLL_MS || 500) || 500
);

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
        process.env.INTERNAL_AUTH_TOKEN,
        'local-internal-token',
        'test-token',
        'alice-oauth-token-valid'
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
    let isClosing = false;
    let lastKnownOwnerId = '';
    let lastKnownBackendConfig = null;

    this.getDeviceId = () => {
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

    this.getBackendConfig = () => {
      const localCredentials = this.credentials || {};
      const userBackend = userProfile && typeof userProfile.getBackendConfig === 'function'
        ? userProfile.getBackendConfig()
        : {
            url: ((userProfile && userProfile.credentials && userProfile.credentials.backendUrl) || '').replace(/\/$/, ''),
            token: (userProfile && userProfile.credentials && userProfile.credentials.internalToken) || ''
          };

      const url = String(localCredentials.backendUrl || userBackend.url || 'http://localhost:3000').replace(/\/$/, '');
      const token = String(localCredentials.internalToken || userBackend.token || 'local-internal-token');
      lastKnownBackendConfig = { url, token };

      return { url, token };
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
        || 'local-internal-token'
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
        const backend = this.getBackendConfig();
        const response = await axios.request({
          timeout: 5000,
          method: 'GET',
          url: `${backend.url}/internal/devices/${encodeURIComponent(this.getDeviceId())}/pending-actions`,
          headers: {
            'X-Internal-Token': backend.token,
            ...this.getOwnerHeaders()
          }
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
        url: `${backend.url}/internal/registry/devices/${encodeURIComponent(deviceId)}`,
        headers: {
          'X-Internal-Token': backend.token,
          ...this.getOwnerHeaders(ownerId)
        }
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

      const backend = this.getBackendConfig();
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
                url: `${backend.url}/internal/registry/devices`,
                headers: {
                  'content-type': 'application/json',
                  'X-Internal-Token': backend.token,
                  ...this.getOwnerHeaders(),
                  ...(runtime.url ? { 'X-Runtime-Url': runtime.url } : {}),
                  ...(runtime.token ? { 'X-Runtime-Token': runtime.token } : {})
                },
                data: { devices: [device] }
              })
            : await axios.request({
                timeout: 10000,
                method: 'DELETE',
                url: `${backend.url}/internal/registry/devices/${encodeURIComponent(device.id)}`,
                headers: {
                  'X-Internal-Token': backend.token,
                  ...this.getOwnerHeaders(this.getOwnerId() || lastKnownOwnerId)
                }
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

    this.updateState = async (statePatch) => {
      if (isClosing) {
        return null;
      }
      const backend = this.getBackendConfig();
      const nextState = statePatch && typeof statePatch === 'object' ? statePatch : {};
      Object.assign(currentState, nextState);

      try {
        return await axios.request({
          timeout: 5000,
          method: 'POST',
          url: `${backend.url}/internal/devices/${encodeURIComponent(this.getDeviceId())}/state`,
          headers: {
            'content-type': 'application/json',
            'X-Internal-Token': backend.token,
            ...this.getOwnerHeaders()
          },
          data: { state: nextState }
        });
      } catch (error) {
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
            url: `${backend.url}/internal/devices/${encodeURIComponent(this.getDeviceId())}/state`,
            headers: {
              'content-type': 'application/json',
              'X-Internal-Token': backend.token,
              ...this.getOwnerHeaders()
            },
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
    node.log(`[golc] device profile active for ${this.getDeviceId()}`);

    this.on('close', async (removed, done) => {
      isClosing = true;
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
