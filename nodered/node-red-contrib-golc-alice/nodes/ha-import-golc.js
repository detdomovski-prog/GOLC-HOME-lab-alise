'use strict';

const http = require('http');
const https = require('https');
const {
  buildStatePatch,
  buildYandexMapping,
  extractHaEntity,
  inferDomain,
  normalizeEntityId,
  resolveDeviceId,
  translatePendingActionToHaCalls,
} = require('./lib/ha-import-mapper');

function requestJson(method, targetUrl, headers, body, timeoutMs) {
  return new Promise((resolve, reject) => {
    let finished = false;
    const parsed = new URL(targetUrl);
    const lib = parsed.protocol === 'https:' ? https : http;
    const payload = body ? JSON.stringify(body) : null;

    const timer = setTimeout(() => {
      if (!finished) {
        finished = true;
        reject(new Error('TIMEOUT'));
      }
    }, timeoutMs || 10000);

    const req = lib.request(
      {
        method,
        hostname: parsed.hostname,
        port: parsed.port || (parsed.protocol === 'https:' ? 443 : 80),
        path: `${parsed.pathname}${parsed.search}`,
        headers: {
          Accept: 'application/json',
          ...(payload ? { 'Content-Type': 'application/json' } : {}),
          ...(payload ? { 'Content-Length': Buffer.byteLength(payload) } : {}),
          ...(headers || {})
        }
      },
      (res) => {
        let raw = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => {
          raw += chunk;
        });
        res.on('end', () => {
          if (finished) {
            return;
          }
          clearTimeout(timer);
          finished = true;
          try {
            resolve({ statusCode: res.statusCode || 0, body: raw ? JSON.parse(raw) : {} });
          } catch (error) {
            reject(error);
          }
        });
      }
    );

    req.on('error', (error) => {
      if (finished) {
        return;
      }
      clearTimeout(timer);
      finished = true;
      reject(error);
    });

    if (payload) {
      req.write(payload);
    }
    req.end();
  });
}

module.exports = function (RED) {
  function HaImportGolcNode(config) {
    RED.nodes.createNode(this, config);
    const node = this;

    const profile = RED.nodes.getNode(config.deviceProfile);

    node.entityId = normalizeEntityId(config.entityId || '');
    node.deviceId = String(config.deviceId || '').trim();
    node.deviceName = String(config.deviceName || '').trim();
    node.room = String(config.room || '').trim();
    node.backendUrl = String(config.backendUrl || 'http://localhost:3000').replace(/\/$/, '');
    node.internalToken = String(config.internalToken || 'local-internal-token').trim();
    node.autoRegister = config.autoRegister !== false && config.autoRegister !== 'false';
    node.pollIntervalMs = Math.max(500, Number(config.pollIntervalMs || 1000) || 1000);
    node.responseTimeoutMs = Math.max(1000, Number(config.responseTimeoutMs || 10000) || 10000);

    let lastDeviceSignature = '';
    let lastState = {};
    let pendingPollTimer = null;
    let pendingPollActive = false;
    let lastImportContext = {
      entityId: node.entityId,
      domain: inferDomain(node.entityId),
      deviceId: resolveDeviceId(node.entityId, node.deviceId),
    };

    function getBackendConfig() {
      if (profile && typeof profile.getBackendConfig === 'function') {
        return profile.getBackendConfig();
      }

      return {
        mode: 'internal',
        url: node.backendUrl,
        token: node.internalToken,
        accessToken: '',
        ownerId: ''
      };
    }

    function getOwnerHeaders(ownerIdOverride) {
      if (profile && typeof profile.getOwnerHeaders === 'function') {
        return profile.getOwnerHeaders(ownerIdOverride);
      }

      const ownerId = String(ownerIdOverride || '').trim();
      return ownerId ? { 'X-Owner-Id': ownerId } : {};
    }

    function buildBackendUrl(backend, internalPath, proxyPath) {
      if (backend.mode === 'user-runtime-proxy') {
        return `${backend.url}${proxyPath}`;
      }
      return `${backend.url}${internalPath}`;
    }

    function buildBackendHeaders(backend, extraHeaders) {
      if (backend.mode === 'user-runtime-proxy') {
        return {
          Authorization: `Bearer ${backend.accessToken}`,
          ...getOwnerHeaders(backend.ownerId),
          ...(extraHeaders || {})
        };
      }

      return {
        'X-Internal-Token': backend.token,
        ...getOwnerHeaders(backend.ownerId),
        ...(extraHeaders || {})
      };
    }

    function getRuntimeConfig() {
      if (profile && typeof profile.getRuntimeConfig === 'function') {
        return profile.getRuntimeConfig();
      }

      const url = String(
        process.env.NODERED_RUNTIME_URL
        || process.env.NODERED_PUBLIC_URL
        || process.env.NODERED_URL
        || ''
      ).trim().replace(/\/$/, '');
      const token = String(
        process.env.NODERED_TOKEN
        || process.env.INTERNAL_TOKEN
        || process.env.INTERNAL_AUTH_TOKEN
        || ''
      ).trim();

      return { url, token };
    }

    async function registerDevice(device) {
      const backend = getBackendConfig();
      if (!backend || !backend.url) {
        throw new Error('Backend URL is not configured');
      }
      if (backend.mode !== 'user-runtime-proxy' && !backend.token) {
        throw new Error('Internal token is not configured');
      }
      if (backend.mode === 'user-runtime-proxy' && !backend.accessToken) {
        throw new Error('Access token is not configured');
      }

      const runtime = getRuntimeConfig();
      const response = await requestJson(
        'POST',
        buildBackendUrl(backend, '/internal/registry/devices', '/api/runtime/registry/devices'),
        buildBackendHeaders(backend, {
          'Content-Type': 'application/json',
          ...(runtime.url ? { 'X-Runtime-Url': runtime.url } : {}),
          ...(runtime.token ? { 'X-Runtime-Token': runtime.token } : {}),
        }),
        { devices: [device] },
        node.responseTimeoutMs
      );

      return response;
    }

    async function updateState(deviceId, statePatch) {
      const backend = getBackendConfig();
      if (!backend || !backend.url) {
        throw new Error('Backend URL is not configured');
      }

      const response = await requestJson(
        'POST',
        buildBackendUrl(
          backend,
          `/internal/devices/${encodeURIComponent(deviceId)}/state`,
          `/api/runtime/devices/${encodeURIComponent(deviceId)}/state`
        ),
        buildBackendHeaders(backend, { 'Content-Type': 'application/json' }),
        { state: statePatch },
        node.responseTimeoutMs
      );

      return response;
    }

    async function fetchPendingActions(deviceId) {
      const backend = getBackendConfig();
      if (!backend || !backend.url || !deviceId) {
        return [];
      }

      const response = await requestJson(
        'GET',
        buildBackendUrl(
          backend,
          `/internal/devices/${encodeURIComponent(deviceId)}/pending-actions`,
          `/api/runtime/devices/${encodeURIComponent(deviceId)}/pending-actions`
        ),
        buildBackendHeaders(backend),
        null,
        Math.min(node.responseTimeoutMs, 5000)
      );

      const payload = response && response.body && response.body.payload ? response.body.payload : {};
      return Array.isArray(payload.actions) ? payload.actions : [];
    }

    async function pollPendingActions() {
      if (pendingPollActive) {
        return;
      }

      const deviceId = lastImportContext.deviceId || resolveDeviceId(node.entityId, node.deviceId);
      if (!deviceId) {
        return;
      }

      pendingPollActive = true;
      try {
        const actions = await fetchPendingActions(deviceId);
        if (actions.length > 0) {
          node.status({ fill: 'yellow', shape: 'dot', text: `actions ${actions.length}` });
        }

        actions.forEach((item) => {
          const calls = translatePendingActionToHaCalls(item, {
            entityId: lastImportContext.entityId || node.entityId,
            domain: lastImportContext.domain || inferDomain(lastImportContext.entityId || node.entityId),
            lastState,
          });

          calls.forEach((call) => {
            node.send([
              {
                topic: `ha-import/${deviceId}/action`,
                payload: call,
                entity_id: call.data.entity_id,
                ha: call,
                yandexAction: item,
                deviceId,
              },
              null
            ]);
          });
        });
      } catch (error) {
        const message = String((error && error.message) || '');
        if (!/404|TIMEOUT/i.test(message)) {
          node.debug(`pending-actions poll failed: ${message}`);
        }
      } finally {
        pendingPollActive = false;
      }
    }

    function ensurePendingPoll() {
      if (pendingPollTimer) {
        return;
      }

      pendingPollTimer = setInterval(() => {
        pollPendingActions().catch(() => null);
      }, node.pollIntervalMs);

      if (pendingPollTimer && typeof pendingPollTimer.unref === 'function') {
        pendingPollTimer.unref();
      }

      pollPendingActions().catch(() => null);
    }

    async function handleImport(msg, send, done) {
      const entity = extractHaEntity(msg, node.entityId);
      if (!entity) {
        node.status({ fill: 'yellow', shape: 'ring', text: 'нет HA entity' });
        done(new Error('Не удалось извлечь Home Assistant entity из сообщения.')); 
        return;
      }

      if (node.entityId && normalizeEntityId(entity.entity_id) !== node.entityId) {
        done();
        return;
      }

      const mapped = buildYandexMapping(entity, {
        deviceId: msg.deviceId || node.deviceId,
        deviceName: msg.deviceName || node.deviceName,
        room: msg.room || node.room,
        softwareVersion: '1.1.33'
      });

      const device = {
        ...mapped.device,
        ...(getBackendConfig().ownerId ? { ownerId: getBackendConfig().ownerId } : {})
      };
      lastImportContext = {
        entityId: entity.entity_id,
        domain: mapped.domain,
        deviceId: device.id,
      };

      const signature = JSON.stringify(device);
      let registrationResponse = null;
      if (node.autoRegister && signature !== lastDeviceSignature) {
        registrationResponse = await registerDevice(device);
        lastDeviceSignature = signature;
        node.status({ fill: 'green', shape: 'dot', text: `registered ${mapped.domain}` });
      }

      const statePatch = buildStatePatch(lastState, mapped.state);
      if (Object.keys(statePatch).length > 0) {
        await updateState(device.id, statePatch);
        lastState = { ...lastState, ...statePatch };
        node.status({ fill: 'green', shape: 'dot', text: `state ${mapped.domain}` });
      }

      send([
        null,
        {
          ...msg,
          payload: {
            ok: true,
            registered: !!registrationResponse,
            registrationResponse: registrationResponse ? registrationResponse.body : null,
            statePatch,
            yandexDevice: device
          },
          entity_id: entity.entity_id,
          haEntity: entity,
          yandexDevice: device,
          yandexState: mapped.state,
          deviceId: device.id,
        }
      ]);
      done();
    }

    node.on('input', async (msg, send, done) => {
      try {
        await handleImport(msg, send || node.send.bind(node), done);
      } catch (error) {
        node.status({ fill: 'red', shape: 'ring', text: 'ошибка импорта' });
        done(error);
      }
    });

    ensurePendingPoll();

    node.on('close', (removed, done) => {
      if (pendingPollTimer) {
        clearInterval(pendingPollTimer);
        pendingPollTimer = null;
      }
      done();
    });
  }

  RED.nodes.registerType('ha-import-golc', HaImportGolcNode);
};