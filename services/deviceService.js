const http = require('http');
const https = require('https');
const { isDemoModeEnabled } = require('../config/universalConfig');

// Built-in test devices. They are used as a fallback until real devices
// are registered from Node-RED.
const builtInDevices = {
  lamp1: {
    id: 'lamp1',
    name: 'Лампа',
    type: 'devices.types.light',
    status_info: { reportable: true },
    capabilities: [
      { type: 'devices.capabilities.on_off', retrievable: true }
    ],
    device_info: {
      manufacturer: 'DIY',
      model: 'lamp1',
      hw_version: '1.0',
      sw_version: '1.0'
    },
    // internal state
    state: {
      on: true
    }
  },
  socket1: {
    id: 'socket1',
    name: 'Розетка',
    type: 'devices.types.socket',
    status_info: { reportable: true },
    capabilities: [
      { type: 'devices.capabilities.on_off', retrievable: true }
    ],
    device_info: {
      manufacturer: 'DIY',
      model: 'socket1',
      hw_version: '1.0',
      sw_version: '1.0'
    },
    state: {
      on: false
    }
  },
  temp1: {
    id: 'temp1',
    name: 'Датчик температуры',
    type: 'devices.types.sensor.climate',
    status_info: { reportable: true },
    capabilities: [],
    properties: [
      {
        type: 'devices.properties.float',
        retrievable: true,
        reportable: true,
        parameters: {
          instance: 'temperature',
          unit: 'unit.temperature.celsius'
        }
      },
      {
        type: 'devices.properties.float',
        retrievable: true,
        reportable: true,
        parameters: {
          instance: 'humidity',
          unit: 'unit.percent'
        }
      }
    ],
    device_info: {
      manufacturer: 'DIY',
      model: 'temp1',
      hw_version: '1.0',
      sw_version: '1.0'
    },
    state: {
      temperature: 22.5,
      humidity: 48
    }
  },
  door1: {
    id: 'door1',
    name: 'Датчик открытия двери',
    type: 'devices.types.sensor.open',
    status_info: { reportable: true },
    capabilities: [],
    properties: [
      {
        type: 'devices.properties.event',
        retrievable: true,
        reportable: true,
        parameters: {
          instance: 'open',
          events: [
            { value: 'opened' },
            { value: 'closed' }
          ]
        }
      }
    ],
    device_info: {
      manufacturer: 'DIY',
      model: 'door1',
      hw_version: '1.0',
      sw_version: '1.0'
    },
    state: {
      opened: false
    }
  }
};

const virtualDevices = {};
const deletedVirtualDevices = {};
const pendingActions = {};
const pendingPollActivity = {};
const pendingConfirmations = {};
const pendingPollActiveWindowMs = Math.max(3000, Number(process.env.PENDING_POLL_ACTIVE_WINDOW_MS || 15000) || 15000);
const actionConfirmationWaitMs = Math.max(0, Number(process.env.ACTION_CONFIRMATION_WAIT_MS || 1800) || 1800);
const deletedVirtualDeviceTtlMs = Math.max(60000, Number(process.env.DELETED_VIRTUAL_DEVICE_TTL_MS || (30 * 24 * 60 * 60 * 1000)) || (30 * 24 * 60 * 60 * 1000));

function normalizeUrl(input) {
  return String(input || '').trim().replace(/\/$/, '');
}

function normalizeOwnerId(input) {
  return String(input || '').trim();
}

function createCallbackTrace(deviceId, ownerId, statePatch, source) {
  const acceptedAtMs = Date.now();
  return {
    traceId: `cb-${acceptedAtMs.toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    deviceId: String(deviceId || '').trim(),
    ownerId: normalizeOwnerId(ownerId),
    source: String(source || 'runtime-state').trim() || 'runtime-state',
    changedKeys: Object.keys(statePatch || {}),
    acceptedAtMs,
    acceptedAtIso: new Date(acceptedAtMs).toISOString()
  };
}

function buildScopedDeviceKey(ownerId, deviceId) {
  const normalizedOwnerId = normalizeOwnerId(ownerId) || '__global__';
  return `${normalizedOwnerId}::${String(deviceId || '').trim()}`;
}

function resolveOwnerIdFromRequestMeta(requestMeta) {
  const headers = requestMeta && requestMeta.headers && typeof requestMeta.headers === 'object'
    ? requestMeta.headers
    : {};

  return normalizeOwnerId(
    headers['x-owner-id']
    || headers['X-Owner-Id']
    || headers['x-user-id']
    || headers['X-User-Id']
    || ''
  );
}

function getVirtualDeviceEntries(ownerId) {
  const normalizedOwnerId = normalizeOwnerId(ownerId);
  const devices = Object.values(virtualDevices);

  if (!normalizedOwnerId) {
    return devices;
  }

  return devices.filter((device) => normalizeOwnerId(device && device.ownerId) === normalizedOwnerId);
}

function getLegacyVirtualDeviceEntries() {
  return Object.values(virtualDevices).filter((device) => !normalizeOwnerId(device && device.ownerId));
}

function cleanupExpiredDeletedVirtualDevices() {
  const now = Date.now();
  Object.entries(deletedVirtualDevices).forEach(([scopedKey, record]) => {
    const deletedAt = Number(record && record.deletedAtMs || 0);
    if (!deletedAt || (now - deletedAt) > deletedVirtualDeviceTtlMs) {
      delete deletedVirtualDevices[scopedKey];
    }
  });
}

function getDeletedVirtualDevice(id, ownerId) {
  cleanupExpiredDeletedVirtualDevices();

  const normalizedId = String(id || '').trim();
  const normalizedOwnerId = normalizeOwnerId(ownerId);
  if (!normalizedId) {
    return null;
  }

  if (normalizedOwnerId) {
    const directMatch = deletedVirtualDevices[buildScopedDeviceKey(normalizedOwnerId, normalizedId)];
    if (directMatch) {
      return directMatch;
    }
  }

  const globalMatch = deletedVirtualDevices[buildScopedDeviceKey('', normalizedId)] || deletedVirtualDevices[normalizedId];
  if (globalMatch) {
    return globalMatch;
  }

  const matches = Object.values(deletedVirtualDevices).filter((record) => {
    if (!record || record.id !== normalizedId) {
      return false;
    }

    if (!normalizedOwnerId) {
      return true;
    }

    return normalizeOwnerId(record.ownerId) === normalizedOwnerId;
  });

  return matches[0] || null;
}

function clearDeletedVirtualDevice(id, ownerId) {
  const normalizedId = String(id || '').trim();
  const normalizedOwnerId = normalizeOwnerId(ownerId);
  if (!normalizedId) {
    return;
  }

  Object.keys(deletedVirtualDevices).forEach((scopedKey) => {
    const record = deletedVirtualDevices[scopedKey];
    if (!record || record.id !== normalizedId) {
      return;
    }

    const candidateOwnerId = normalizeOwnerId(record.ownerId);
    if (!normalizedOwnerId || candidateOwnerId === normalizedOwnerId || !candidateOwnerId) {
      delete deletedVirtualDevices[scopedKey];
    }
  });
}

function clearDeletedVirtualDevicesByOwner(ownerId) {
  const normalizedOwnerId = normalizeOwnerId(ownerId);
  if (!normalizedOwnerId) {
    return [];
  }

  const removedIds = [];
  Object.keys(deletedVirtualDevices).forEach((scopedKey) => {
    const record = deletedVirtualDevices[scopedKey];
    if (!record || normalizeOwnerId(record.ownerId) !== normalizedOwnerId) {
      return;
    }

    removedIds.push(String(record.id || '').trim());
    delete deletedVirtualDevices[scopedKey];
  });

  return Array.from(new Set(removedIds.filter(Boolean)));
}

function rememberDeletedVirtualDevice(device, scopedKeys) {
  cleanupExpiredDeletedVirtualDevices();

  const deletedAtMs = Date.now();
  const deletedAtIso = new Date(deletedAtMs).toISOString();
  const baseRecord = {
    id: String(device && device.id || '').trim(),
    ownerId: normalizeOwnerId(device && device.ownerId),
    name: String(device && device.name || '').trim(),
    type: String(device && device.type || '').trim(),
    deletedAtMs,
    deletedAtIso
  };

  (Array.isArray(scopedKeys) ? scopedKeys : []).forEach((scopedKey) => {
    if (!scopedKey) {
      return;
    }

    deletedVirtualDevices[scopedKey] = { ...baseRecord };
  });
}

function getVirtualDeviceByScopedId(id, ownerId) {
  const normalizedId = String(id || '').trim();
  const normalizedOwnerId = normalizeOwnerId(ownerId);

  if (!normalizedId) {
    return null;
  }

  if (normalizedOwnerId) {
    const directMatch = virtualDevices[buildScopedDeviceKey(normalizedOwnerId, normalizedId)];
    if (directMatch) {
      return directMatch;
    }

    const migratedLegacy = migrateLegacyVirtualDevice(normalizedId, normalizedOwnerId);
    if (migratedLegacy) {
      return migratedLegacy;
    }
  }

  const legacyMatch = virtualDevices[normalizedId];
  if (legacyMatch && (!normalizedOwnerId || normalizeOwnerId(legacyMatch.ownerId) === normalizedOwnerId)) {
    return legacyMatch;
  }

  const matches = Object.values(virtualDevices).filter((device) => {
    if (!device || device.id !== normalizedId) {
      return false;
    }

    if (!normalizedOwnerId) {
      return true;
    }

    return normalizeOwnerId(device.ownerId) === normalizedOwnerId;
  });

  return matches[0] || null;
}

function migrateLegacyVirtualDevice(deviceId, ownerId) {
  const normalizedId = String(deviceId || '').trim();
  const normalizedOwnerId = normalizeOwnerId(ownerId);

  if (!normalizedId || !normalizedOwnerId) {
    return null;
  }

  const globalScopedKey = buildScopedDeviceKey('', normalizedId);
  const legacyKey = virtualDevices[normalizedId]
    ? normalizedId
    : (virtualDevices[globalScopedKey] ? globalScopedKey : '');
  const legacyEntry = legacyKey ? virtualDevices[legacyKey] : null;
  if (!legacyEntry || normalizeOwnerId(legacyEntry.ownerId)) {
    return null;
  }

  const scopedKey = buildScopedDeviceKey(normalizedOwnerId, normalizedId);
  const nextEntry = {
    ...legacyEntry,
    ownerId: normalizedOwnerId
  };

  virtualDevices[scopedKey] = nextEntry;
  delete virtualDevices[legacyKey];

  if (Array.isArray(pendingActions[legacyKey])) {
    pendingActions[scopedKey] = pendingActions[legacyKey].slice();
    delete pendingActions[legacyKey];
  }

  if (pendingPollActivity[legacyKey]) {
    pendingPollActivity[scopedKey] = pendingPollActivity[legacyKey];
    delete pendingPollActivity[legacyKey];
  }

  if (Array.isArray(pendingConfirmations[legacyKey])) {
    pendingConfirmations[scopedKey] = pendingConfirmations[legacyKey].slice();
    delete pendingConfirmations[legacyKey];
  }

  return nextEntry;
}

function extractRemoteAddress(requestMeta) {
  const headers = requestMeta && requestMeta.headers && typeof requestMeta.headers === 'object'
    ? requestMeta.headers
    : {};

  const forwardedFor = String(headers['x-forwarded-for'] || headers['X-Forwarded-For'] || '').trim();
  const candidate = forwardedFor
    ? forwardedFor.split(',')[0].trim()
    : String((requestMeta && (requestMeta.remoteAddress || requestMeta.ip)) || '').trim();

  return candidate.replace(/^::ffff:/, '').trim();
}

function inferRuntimeFromRequest(requestMeta) {
  const headers = requestMeta && requestMeta.headers && typeof requestMeta.headers === 'object'
    ? requestMeta.headers
    : {};

  const explicitUrl = normalizeUrl(headers['x-runtime-url'] || headers['X-Runtime-Url'] || '');
  if (explicitUrl) {
    return {
      url: explicitUrl,
      token: String(headers['x-runtime-token'] || headers['X-Runtime-Token'] || headers['x-internal-token'] || headers['X-Internal-Token'] || '').trim()
    };
  }

  const address = extractRemoteAddress(requestMeta);
  if (!address) {
    return null;
  }

  const protocol = String(headers['x-runtime-proto'] || headers['X-Runtime-Proto'] || process.env.DEFAULT_NODERED_RUNTIME_PROTO || 'http').trim() || 'http';
  const port = String(headers['x-runtime-port'] || headers['X-Runtime-Port'] || process.env.DEFAULT_NODERED_RUNTIME_PORT || '1880').trim() || '1880';
  const token = String(headers['x-runtime-token'] || headers['X-Runtime-Token'] || headers['x-internal-token'] || headers['X-Internal-Token'] || '').trim();

  return {
    url: `${protocol}://${address}:${port}`,
    token
  };
}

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
    }, timeoutMs || 3000);

    const req = lib.request(
      {
        method,
        hostname: parsed.hostname,
        port: parsed.port || (parsed.protocol === 'https:' ? 443 : 80),
        path: `${parsed.pathname}${parsed.search || ''}`,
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
          if (finished) return;
          clearTimeout(timer);
          finished = true;

          let bodyJson = {};
          if (raw) {
            try {
              bodyJson = JSON.parse(raw);
            } catch (_error) {
              bodyJson = { raw };
            }
          }

          resolve({ statusCode: res.statusCode, body: bodyJson });
        });
      }
    );

    req.on('error', (error) => {
      if (finished) return;
      clearTimeout(timer);
      finished = true;
      reject(error);
    });

    if (payload) req.write(payload);
    req.end();
  });
}

function resolveRuntimeTarget(device) {
  const runtime = device && device.runtime && typeof device.runtime === 'object'
    ? device.runtime
    : {};

  const fallbackUrl = normalizeUrl(process.env.NODERED_URL || '');
  const fallbackToken = String(
    process.env.NODERED_TOKEN
    || process.env.INTERNAL_TOKEN
    || process.env.INTERNAL_AUTH_TOKEN
    || ''
  ).trim();

  const runtimeUrl = normalizeUrl(runtime.url || runtime.runtimeUrl || '');
  const runtimeToken = String(runtime.token || runtime.runtimeToken || '').trim();

  return {
    url: runtimeUrl || fallbackUrl,
    token: runtimeToken || fallbackToken
  };
}

function ensureRuntimeTarget(runtimeTarget) {
  const target = runtimeTarget && typeof runtimeTarget === 'object' ? runtimeTarget : {};
  if (!String(target.url || '').trim()) {
    throw new Error('Runtime URL is not configured for device action delivery');
  }

  if (!String(target.token || '').trim()) {
    throw new Error('Runtime token is not configured for device action delivery');
  }
}

function enqueuePendingAction(deviceId, ownerId, statePatch, actionMeta) {
  const id = String(deviceId || '').trim();
  const scopedKey = buildScopedDeviceKey(ownerId, id);
  if (!id || !statePatch || Object.keys(statePatch).length < 1) {
    return;
  }

  if (!Array.isArray(pendingActions[scopedKey])) {
    pendingActions[scopedKey] = [];
  }

  pendingActions[scopedKey].push({
    created_at: new Date().toISOString(),
    state: { ...statePatch },
    action: actionMeta || null
  });

  if (pendingActions[scopedKey].length > 20) {
    pendingActions[scopedKey] = pendingActions[scopedKey].slice(-20);
  }
}

function takePendingActions(deviceId, ownerId) {
  const id = String(deviceId || '').trim();
  const scopedKey = buildScopedDeviceKey(ownerId, id);
  if (!id || !Array.isArray(pendingActions[scopedKey]) || pendingActions[scopedKey].length < 1) {
    return [];
  }

  const queued = pendingActions[scopedKey].slice();
  pendingActions[scopedKey] = [];
  return queued;
}

function markPendingPollActivity(deviceId, ownerId) {
  const id = String(deviceId || '').trim();
  const scopedKey = buildScopedDeviceKey(ownerId, id);
  if (!id) {
    return;
  }

  pendingPollActivity[scopedKey] = Date.now();
}

function isPendingPollActive(deviceId, ownerId) {
  const id = String(deviceId || '').trim();
  const scopedKey = buildScopedDeviceKey(ownerId, id);
  if (!id) {
    return false;
  }

  const lastSeenAt = Number(pendingPollActivity[scopedKey] || 0);
  if (!lastSeenAt) {
    return false;
  }

  return (Date.now() - lastSeenAt) <= pendingPollActiveWindowMs;
}

function cloneComparableValue(value) {
  if (Array.isArray(value)) {
    return value.map(cloneComparableValue);
  }

  if (value && typeof value === 'object') {
    const normalized = {};
    Object.keys(value).sort().forEach((key) => {
      normalized[key] = cloneComparableValue(value[key]);
    });
    return normalized;
  }

  return value;
}

function normalizeComparableValue(value) {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null;
  }

  if (typeof value === 'string') {
    return value.trim();
  }

  if (Array.isArray(value)) {
    return value.map(normalizeComparableValue);
  }

  if (value && typeof value === 'object') {
    const normalized = {};
    Object.keys(value).sort().forEach((key) => {
      normalized[key] = normalizeComparableValue(value[key]);
    });
    return normalized;
  }

  return value;
}

function valuesMatch(left, right) {
  const normalizedLeft = normalizeComparableValue(left);
  const normalizedRight = normalizeComparableValue(right);
  return JSON.stringify(normalizedLeft) === JSON.stringify(normalizedRight);
}

function matchesStatePatch(expectedState, actualState) {
  const expected = expectedState && typeof expectedState === 'object' ? expectedState : {};
  const actual = actualState && typeof actualState === 'object' ? actualState : {};

  return Object.keys(expected).every((key) => (
    Object.prototype.hasOwnProperty.call(actual, key) && valuesMatch(expected[key], actual[key])
  ));
}

function removePendingConfirmationEntry(scopedKey, entry) {
  const list = Array.isArray(pendingConfirmations[scopedKey]) ? pendingConfirmations[scopedKey] : [];
  const nextList = list.filter((item) => item !== entry);
  if (nextList.length > 0) {
    pendingConfirmations[scopedKey] = nextList;
  } else {
    delete pendingConfirmations[scopedKey];
  }
}

function settlePendingConfirmation(scopedKey, entry, result) {
  if (!entry || entry.settled) {
    return;
  }

  entry.settled = true;
  if (entry.timer) {
    clearTimeout(entry.timer);
    entry.timer = null;
  }

  removePendingConfirmationEntry(scopedKey, entry);
  entry.resolve(result);
}

function waitForDeviceConfirmation(deviceId, ownerId, expectedState, waitMs) {
  const id = String(deviceId || '').trim();
  const normalizedOwnerId = normalizeOwnerId(ownerId);
  const scopedKey = buildScopedDeviceKey(normalizedOwnerId, id);
  const timeoutMs = Math.max(0, Number(waitMs) || 0);

  if (!id || !expectedState || Object.keys(expectedState).length < 1 || timeoutMs < 1) {
    return Promise.resolve({ matched: false, skipped: true });
  }

  return new Promise((resolve) => {
    const entry = {
      expectedState: cloneComparableValue(expectedState),
      createdAt: Date.now(),
      settled: false,
      resolve,
      timer: null
    };

    if (!Array.isArray(pendingConfirmations[scopedKey])) {
      pendingConfirmations[scopedKey] = [];
    }

    pendingConfirmations[scopedKey].push(entry);
    entry.timer = setTimeout(() => {
      settlePendingConfirmation(scopedKey, entry, {
        matched: false,
        timeout: true,
        expectedState: cloneComparableValue(entry.expectedState)
      });
    }, timeoutMs);
  });
}

function resolvePendingConfirmations(deviceId, ownerId, statePatch) {
  const id = String(deviceId || '').trim();
  const normalizedOwnerId = normalizeOwnerId(ownerId);
  const scopedKey = buildScopedDeviceKey(normalizedOwnerId, id);
  const list = Array.isArray(pendingConfirmations[scopedKey]) ? pendingConfirmations[scopedKey].slice() : [];

  if (!id || list.length < 1 || !statePatch || typeof statePatch !== 'object') {
    return;
  }

  list.forEach((entry) => {
    if (entry && !entry.settled && matchesStatePatch(entry.expectedState, statePatch)) {
      settlePendingConfirmation(scopedKey, entry, {
        matched: true,
        expectedState: cloneComparableValue(entry.expectedState),
        confirmedState: cloneComparableValue(statePatch)
      });
    }
  });
}

async function pushActionToNodeRed(deviceOrId, statePatch, actionMeta) {
  const targetDevice = deviceOrId && typeof deviceOrId === 'object' ? deviceOrId : null;
  const deviceId = String(targetDevice ? targetDevice.id : deviceOrId || '').trim();
  const runtimeTarget = resolveRuntimeTarget(targetDevice);

  if (!deviceId || !statePatch || Object.keys(statePatch).length < 1) {
    return;
  }

  ensureRuntimeTarget(runtimeTarget);

  await requestJson(
    'POST',
    `${runtimeTarget.url}/golchomelab/runtime/devices/${encodeURIComponent(deviceId)}/action`,
    {
      Authorization: `Bearer ${runtimeTarget.token}`,
      'X-Internal-Token': runtimeTarget.token,
      'X-Token': runtimeTarget.token
    },
    {
      state: statePatch,
      action: actionMeta || null
    },
    3000
  );
}

function buildCapabilityStateForCallback(device, capabilityDefinition, changedKeys) {
  const definition = capabilityDefinition || {};
  const params = definition.parameters || {};
  const instance = params.instance || 'on';
  const keys = new Set(Array.isArray(changedKeys) ? changedKeys : []);

  if (definition.type === 'devices.capabilities.on_off') {
    if (keys.size > 0 && !keys.has('on')) return null;
    return {
      type: definition.type,
      state: { instance: 'on', value: !!(device.state && device.state.on) }
    };
  }

  if (definition.type === 'devices.capabilities.toggle') {
    if (keys.size > 0 && !keys.has(instance)) return null;
    return {
      type: definition.type,
      state: { instance, value: !!(device.state && device.state[instance]) }
    };
  }

  if (definition.type === 'devices.capabilities.mode') {
    if (keys.size > 0 && !keys.has(instance)) return null;
    return {
      type: definition.type,
      state: { instance, value: typeof device.state?.[instance] === 'undefined' ? null : device.state[instance] }
    };
  }

  if (definition.type === 'devices.capabilities.range') {
    if (keys.size > 0 && !keys.has(instance)) return null;
    const value = Number(device.state && device.state[instance]);
    return {
      type: definition.type,
      state: { instance, value: Number.isFinite(value) ? value : 0 }
    };
  }

  if (definition.type === 'devices.capabilities.color_setting') {
    if (instance === 'scene' || keys.has('scene')) {
      if (!keys.size || keys.has('scene')) {
        const scene = device.state && device.state.scene;
        if (typeof scene === 'string' && scene) {
          return { type: definition.type, state: { instance: 'scene', value: scene } };
        }
      }
    }

    if (!keys.size || keys.has('temperature_k')) {
      const temperatureValue = Number(device.state && device.state.temperature_k);
      if (Number.isFinite(temperatureValue)) {
        return { type: definition.type, state: { instance: 'temperature_k', value: temperatureValue } };
      }
    }

    if (!keys.size || keys.has('hsv')) {
      const hsv = device.state && device.state.hsv;
      if (hsv && typeof hsv === 'object') {
        return { type: definition.type, state: { instance: 'hsv', value: hsv } };
      }
    }

    if (!keys.size || keys.has('rgb')) {
      const rgb = Number(device.state && device.state.rgb);
      if (Number.isFinite(rgb)) {
        return { type: definition.type, state: { instance: 'rgb', value: rgb } };
      }
    }
  }

  return null;
}

function buildPropertyStateForCallback(device, propertyDefinition, changedKeys) {
  const definition = propertyDefinition || {};
  const params = definition.parameters || {};
  const instance = params.instance;
  const keys = new Set(Array.isArray(changedKeys) ? changedKeys : []);

  if (!instance) {
    return null;
  }

  if (keys.size > 0 && !keys.has(instance) && !(instance === 'open' && keys.has('opened'))) {
    return null;
  }

  if (definition.type === 'devices.properties.float') {
    const value = Number(device.state && device.state[instance]);
    return {
      type: definition.type,
      state: { instance, value: Number.isFinite(value) ? value : 0 }
    };
  }

  if (definition.type === 'devices.properties.event') {
    let value = device.state && device.state[instance];
    if (instance === 'open' && typeof value === 'undefined') {
      value = device.state && device.state.opened ? 'opened' : 'closed';
    }

    return {
      type: definition.type,
      state: { instance, value: typeof value === 'undefined' ? null : value }
    };
  }

  return null;
}

async function notifyYandexStateChange(device, statePatch, traceMeta) {
  const skillId = String(process.env.YANDEX_REPORTABLE_SKILL_ID || process.env.YANDEX_SKILL_ID || '').trim();
  const oauthToken = String(process.env.YANDEX_REPORTABLE_TOKEN || process.env.YANDEX_SKILL_TOKEN || '').trim();
  const configuredReportableUserId = String(process.env.YANDEX_REPORTABLE_USER_ID || process.env.YANDEX_USER_ID || '').trim();
  const userId = normalizeOwnerId(
    (device && (device.ownerId || device.user_id))
    || configuredReportableUserId
    || ''
  );

  if (!skillId || !oauthToken || !userId || !device || !device.id) {
    return;
  }

  const changedKeys = Object.keys(statePatch || {});
  if (changedKeys.length < 1) {
    return;
  }

  const capabilities = (device.capabilities || [])
    .map((definition) => buildCapabilityStateForCallback(device, definition, changedKeys))
    .filter(Boolean);

  const properties = (device.properties || [])
    .map((definition) => buildPropertyStateForCallback(device, definition, changedKeys))
    .filter(Boolean);

  if (capabilities.length < 1 && properties.length < 1) {
    return;
  }

  const callbackLoggedAt = new Date().toISOString();
  const requestStartedAtMs = Date.now();

  const response = await requestJson(
    'POST',
    `https://dialogs.yandex.net/api/v1/skills/${encodeURIComponent(skillId)}/callback/state`,
    {
      Authorization: `OAuth ${oauthToken}`,
      'Content-Type': 'application/json'
    },
    {
      ts: Date.now() / 1000,
      payload: {
        user_id: userId,
        devices: [
          {
            id: device.id,
            ...(capabilities.length > 0 ? { capabilities } : {}),
            ...(properties.length > 0 ? { properties } : {})
          }
        ]
      }
    },
    5000
  );

  if (!response || response.statusCode < 200 || response.statusCode >= 300) {
    const errorMessage = response && response.body && (response.body.message || response.body.error_message || response.body.error || response.body.raw)
      ? (response.body.message || response.body.error_message || response.body.error || response.body.raw)
      : `HTTP ${response ? response.statusCode : 'UNKNOWN'}`;

    throw new Error(`Yandex callback/state rejected: ${errorMessage}`);
  }

  const callbackElapsedMs = Date.now() - requestStartedAtMs;
  const totalLatencyMs = traceMeta && Number.isFinite(Number(traceMeta.acceptedAtMs))
    ? Date.now() - Number(traceMeta.acceptedAtMs)
    : callbackElapsedMs;

  console.log(
    `Yandex callback/state delivered for ${device.id}: ${JSON.stringify({ ts: callbackLoggedAt, traceId: traceMeta && traceMeta.traceId ? traceMeta.traceId : '', ownerId: userId, changedKeys, statusCode: response.statusCode, callbackElapsedMs, totalLatencyMs, source: traceMeta && traceMeta.source ? traceMeta.source : 'runtime-state', acceptedAt: traceMeta && traceMeta.acceptedAtIso ? traceMeta.acceptedAtIso : '' })}`
  );
}

function getDiscoverySourceIds() {
  const ownerId = arguments[0];
  const virtualIds = getVirtualDeviceEntries(ownerId).map((device) => device.id);
  if (virtualIds.length > 0) {
    return virtualIds;
  }

  if (normalizeOwnerId(ownerId)) {
    const legacyIds = getLegacyVirtualDeviceEntries().map((device) => device.id);
    if (legacyIds.length > 0) {
      return legacyIds;
    }
  }

  if (isDemoModeEnabled()) {
    return Object.keys(builtInDevices);
  }

  return [];
}

function getDeviceById(id) {
  const ownerId = arguments[1];
  const virtualDevice = getVirtualDeviceByScopedId(id, ownerId);
  if (virtualDevice) {
    return virtualDevice;
  }

  if (isDemoModeEnabled()) {
    return builtInDevices[id] || null;
  }

  return null;
}

function getAllDeviceIds() {
  const ownerId = arguments[0];
  return getDiscoverySourceIds(ownerId);
}

function mapDeviceForList(d) {
  return {
    id: d.id,
    name: d.name,
    room: d.room || '',
    type: d.type,
    status_info: d.status_info || { reportable: true },
    capabilities: d.capabilities || [],
    properties: d.properties || [],
    device_info: d.device_info || {
      manufacturer: 'DIY',
      model: d.id,
      hw_version: '1.0',
      sw_version: '1.0'
    },
    ...(d.runtime ? { runtime: d.runtime } : {})
  };
}

function buildPropertyState(device, propertyDef) {
  const params = propertyDef.parameters || {};
  const instance = params.instance;
  const state = device.state || {};

  if (propertyDef.type === 'devices.properties.float') {
    const value = Number(state[instance]);
    return {
      type: propertyDef.type,
      state: {
        instance,
        value: Number.isFinite(value) ? value : 0
      }
    };
  }

  if (propertyDef.type === 'devices.properties.event') {
    let value = state[instance];
    if (instance === 'open' && typeof value === 'undefined') {
      value = state.opened ? 'opened' : 'closed';
    }
    return {
      type: propertyDef.type,
      state: {
        instance,
        value: typeof value === 'undefined' ? null : value
      }
    };
  }

  return { type: propertyDef.type };
}

exports.getDevicesList = function(ownerId) {
  return getAllDeviceIds(ownerId)
    .map(id => getDeviceById(id, ownerId))
    .filter(device => device && (((device.capabilities && device.capabilities.length) || 0) > 0 || ((device.properties && device.properties.length) || 0) > 0))
    .map(device => mapDeviceForList(device));
};

exports.queryDevices = function(ids, ownerId) {
  if (!ids || ids.length === 0) {
    ids = getAllDeviceIds(ownerId);
  }
  return ids.map(id => {
    const d = getDeviceById(id, ownerId);
    if (!d) {
      const deletedDevice = getDeletedVirtualDevice(id, ownerId);
      return {
        id,
        error_code: 'DEVICE_NOT_FOUND',
        error_message: deletedDevice ? 'Device was removed from Node-RED' : 'Device not found'
      };
    }
    // Build capabilities states
    const caps = (d.capabilities || []).map(c => {
      if (c.type === 'devices.capabilities.on_off') {
        return { type: c.type, state: { instance: 'on', value: !!d.state.on } };
      }
      if (c.type === 'devices.capabilities.toggle') {
        const params = c.parameters || {};
        const instance = params.instance || 'backlight';
        return {
          type: c.type,
          state: {
            instance,
            value: !!(d.state && d.state[instance])
          }
        };
      }
      if (c.type === 'devices.capabilities.mode') {
        const params = c.parameters || {};
        const instance = params.instance || 'thermostat';
        const value = d.state ? d.state[instance] : undefined;
        return {
          type: c.type,
          state: {
            instance,
            value: typeof value === 'undefined' ? null : value
          }
        };
      }
      if (c.type === 'devices.capabilities.range') {
        const params = c.parameters || {};
        const instance = params.instance || 'brightness';
        const rawValue = d.state ? d.state[instance] : undefined;
        const value = Number(rawValue);
        return {
          type: c.type,
          state: {
            instance,
            value: Number.isFinite(value) ? value : 0
          }
        };
      }
      if (c.type === 'devices.capabilities.color_setting') {
        const state = d.state || {};
        if (typeof state.scene === 'string' && state.scene) {
          return { type: c.type, state: { instance: 'scene', value: state.scene } };
        }
        if (Number.isFinite(Number(state.temperature_k))) {
          return { type: c.type, state: { instance: 'temperature_k', value: Number(state.temperature_k) } };
        }
        if (state.hsv && typeof state.hsv === 'object') {
          return { type: c.type, state: { instance: 'hsv', value: state.hsv } };
        }
        if (Number.isFinite(Number(state.rgb))) {
          return { type: c.type, state: { instance: 'rgb', value: Number(state.rgb) } };
        }
        return { type: c.type, state: { instance: 'rgb', value: 0 } };
      }
      return { type: c.type };
    });

    const props = (d.properties || []).map(p => buildPropertyState(d, p));

    return { id: d.id, capabilities: caps, properties: props };
  });
};

exports.applyActions = async function(body, ownerId) {
  // body may contain payload.devices or devices depending on client
  const results = [];
  const devicesArray = (body.payload && body.payload.devices) || body.devices || [];

  for (const dev of devicesArray) {
    const id = dev.id;
    const d = getDeviceById(id, ownerId);
    if (!d) {
      const deletedDevice = getDeletedVirtualDevice(id, ownerId);
      results.push({
        id,
        action_result: {
          status: 'ERROR',
          error_code: 'DEVICE_NOT_FOUND',
          ...(deletedDevice ? { error_message: 'Device was removed from Node-RED' } : {})
        }
      });
      continue;
    }
    const capsRes = [];
    const statePatch = {};
    const requestedCapabilities = dev.capabilities || dev.actions || [];
    if (Array.isArray(requestedCapabilities)) {
      for (const cap of requestedCapabilities) {
        const instance = (cap.state && cap.state.instance) || 'on';
        if (cap.type === 'devices.capabilities.on_off') {
          const supportsOnOff = (d.capabilities || []).some(c => c.type === 'devices.capabilities.on_off');
          if (!supportsOnOff) {
            capsRes.push({
              type: cap.type,
              state: {
                instance,
                action_result: { status: 'ERROR', error_code: 'NOT_SUPPORTED_IN_CURRENT_MODE' }
              }
            });
            continue;
          }

          let value = cap.state && cap.state.value;
          if (value === 'true') value = true;
          if (value === 'false') value = false;

          if (typeof value === 'boolean') {
            d.state.on = value;
            statePatch.on = value;
            capsRes.push({
              type: cap.type,
              state: {
                instance,
                action_result: { status: 'DONE' }
              }
            });
          } else {
            capsRes.push({
              type: cap.type,
              state: {
                instance,
                action_result: { status: 'ERROR', error_code: 'INVALID_VALUE' }
              }
            });
          }
        } else if (cap.type === 'devices.capabilities.toggle') {
          const supportsToggle = (d.capabilities || []).find((item) => {
            if (item.type !== 'devices.capabilities.toggle') {
              return false;
            }
            const params = item.parameters || {};
            return (params.instance || 'backlight') === instance;
          });

          if (!supportsToggle) {
            capsRes.push({
              type: cap.type,
              state: {
                instance,
                action_result: { status: 'ERROR', error_code: 'NOT_SUPPORTED_IN_CURRENT_MODE' }
              }
            });
            continue;
          }

          let value = cap.state && cap.state.value;
          if (value === 'true') value = true;
          if (value === 'false') value = false;

          if (typeof value !== 'boolean') {
            capsRes.push({
              type: cap.type,
              state: {
                instance,
                action_result: { status: 'ERROR', error_code: 'INVALID_VALUE' }
              }
            });
            continue;
          }

          d.state[instance] = value;
          statePatch[instance] = value;
          capsRes.push({
            type: cap.type,
            state: {
              instance,
              action_result: { status: 'DONE' }
            }
          });
        } else if (cap.type === 'devices.capabilities.mode') {
          const supportsMode = (d.capabilities || []).find(c => c.type === 'devices.capabilities.mode');
          if (!supportsMode) {
            capsRes.push({
              type: cap.type,
              state: {
                instance,
                action_result: { status: 'ERROR', error_code: 'NOT_SUPPORTED_IN_CURRENT_MODE' }
              }
            });
            continue;
          }

          const params = supportsMode.parameters || {};
          const modes = Array.isArray(params.modes) ? params.modes : [];
          const allowedValues = modes.map(item => item && item.value).filter(Boolean);
          const value = cap.state && cap.state.value;

          if (typeof value !== 'string' || allowedValues.indexOf(value) < 0) {
            capsRes.push({
              type: cap.type,
              state: {
                instance,
                action_result: { status: 'ERROR', error_code: 'INVALID_VALUE' }
              }
            });
            continue;
          }

          d.state[instance] = value;
          statePatch[instance] = value;
          capsRes.push({
            type: cap.type,
            state: {
              instance,
              action_result: { status: 'DONE' }
            }
          });
        } else if (cap.type === 'devices.capabilities.range') {
          const supportsRange = (d.capabilities || []).find(c => c.type === 'devices.capabilities.range');
          if (!supportsRange) {
            capsRes.push({
              type: cap.type,
              state: {
                instance,
                action_result: { status: 'ERROR', error_code: 'NOT_SUPPORTED_IN_CURRENT_MODE' }
              }
            });
            continue;
          }

          const params = supportsRange.parameters || {};
          const range = params.range || {};
          const min = Number.isFinite(Number(range.min)) ? Number(range.min) : 0;
          const max = Number.isFinite(Number(range.max)) ? Number(range.max) : 100;
          const current = Number(d.state && d.state[instance]);

          let value = cap.state && cap.state.value;
          const isRelative = !!(cap.state && cap.state.relative);
          value = Number(value);

          if (!Number.isFinite(value)) {
            capsRes.push({
              type: cap.type,
              state: {
                instance,
                action_result: { status: 'ERROR', error_code: 'INVALID_VALUE' }
              }
            });
            continue;
          }

          let nextValue = value;
          if (isRelative) {
            const baseValue = Number.isFinite(current) ? current : min;
            nextValue = baseValue + value;
          }

          if (nextValue < min) nextValue = min;
          if (nextValue > max) nextValue = max;

          d.state[instance] = nextValue;
          statePatch[instance] = nextValue;
          capsRes.push({
            type: cap.type,
            state: {
              instance,
              action_result: { status: 'DONE' }
            }
          });
        } else if (cap.type === 'devices.capabilities.color_setting') {
          const supportsColor = (d.capabilities || []).find(c => c.type === 'devices.capabilities.color_setting');
          if (!supportsColor) {
            capsRes.push({
              type: cap.type,
              state: {
                instance,
                action_result: { status: 'ERROR', error_code: 'NOT_SUPPORTED_IN_CURRENT_MODE' }
              }
            });
            continue;
          }

          const value = cap.state && cap.state.value;

          if (instance === 'scene') {
            if (typeof value !== 'string' || !value.trim()) {
              capsRes.push({
                type: cap.type,
                state: {
                  instance,
                  action_result: { status: 'ERROR', error_code: 'INVALID_VALUE' }
                }
              });
              continue;
            }

            d.state.scene = value;
            statePatch.scene = value;
          } else if (instance === 'temperature_k') {
            const nextValue = Number(value);
            if (!Number.isFinite(nextValue)) {
              capsRes.push({
                type: cap.type,
                state: {
                  instance,
                  action_result: { status: 'ERROR', error_code: 'INVALID_VALUE' }
                }
              });
              continue;
            }

            d.state.temperature_k = nextValue;
            statePatch.temperature_k = nextValue;
          } else if (instance === 'rgb') {
            const nextValue = Number(value);
            if (!Number.isFinite(nextValue)) {
              capsRes.push({
                type: cap.type,
                state: {
                  instance,
                  action_result: { status: 'ERROR', error_code: 'INVALID_VALUE' }
                }
              });
              continue;
            }

            d.state.rgb = nextValue;
            statePatch.rgb = nextValue;
          } else if (instance === 'hsv') {
            if (!value || typeof value !== 'object') {
              capsRes.push({
                type: cap.type,
                state: {
                  instance,
                  action_result: { status: 'ERROR', error_code: 'INVALID_VALUE' }
                }
              });
              continue;
            }

            d.state.hsv = value;
            statePatch.hsv = value;
          } else {
            capsRes.push({
              type: cap.type,
              state: {
                instance,
                action_result: { status: 'ERROR', error_code: 'NOT_SUPPORTED_IN_CURRENT_MODE' }
              }
            });
            continue;
          }

          capsRes.push({
            type: cap.type,
            state: {
              instance,
              action_result: { status: 'DONE' }
            }
          });
        } else {
          capsRes.push({
            type: cap.type,
            state: {
              instance,
              action_result: { status: 'ERROR', error_code: 'NOT_SUPPORTED_IN_CURRENT_MODE' }
            }
          });
        }
      }
    }

    if (Object.keys(statePatch).length > 0) {
      const resolvedOwnerId = normalizeOwnerId((d && d.ownerId) || ownerId || '');
      const actionMeta = {
        deviceId: d.id,
        requestedCapabilities
      };
      const confirmationPromise = actionConfirmationWaitMs > 0
        ? waitForDeviceConfirmation(
          d.id,
          resolvedOwnerId,
          statePatch,
          actionConfirmationWaitMs
        )
        : null;

      if (isPendingPollActive(d.id, resolvedOwnerId)) {
        enqueuePendingAction(d.id, resolvedOwnerId, statePatch, {
          ...actionMeta,
          fallback: 'pending-actions-poll-active'
        });
      } else {
        try {
          await pushActionToNodeRed(d, statePatch, actionMeta);
        } catch (error) {
          const runtimeTarget = resolveRuntimeTarget(d);
          console.warn(`Node-RED push action failed for ${d.id} -> ${runtimeTarget.url}: ${error.message}`);
          enqueuePendingAction(d.id, resolvedOwnerId, statePatch, {
            ...actionMeta,
            fallback: 'pending-actions-poll'
          });
        }
      }

      const confirmation = confirmationPromise ? await confirmationPromise : null;
      if (confirmationPromise && (!confirmation || !confirmation.matched)) {
        capsRes.forEach((item) => {
          if (
            item &&
            item.state &&
            item.state.action_result &&
            item.state.action_result.status === 'DONE'
          ) {
            item.state.action_result = {
              status: 'ERROR',
              error_code: 'DEVICE_UNREACHABLE'
            };
          }
        });
      }
    }

    results.push({ id: d.id, capabilities: capsRes });
  }

  return results;
};

exports.updateDeviceState = function(id, patch, ownerId) {
  const d = getDeviceById(id, ownerId);
  if (!d) return null;

  const nextState = patch || {};
  const resolvedOwnerId = normalizeOwnerId((d && d.ownerId) || ownerId || '');
  const callbackTrace = createCallbackTrace(id, resolvedOwnerId, nextState, 'runtime-state');

  if (Object.prototype.hasOwnProperty.call(nextState, 'on')) {
    d.state.on = !!nextState.on;
  }
  if (Object.prototype.hasOwnProperty.call(nextState, 'temperature')) {
    d.state.temperature = Number(nextState.temperature);
  }
  if (Object.prototype.hasOwnProperty.call(nextState, 'humidity')) {
    d.state.humidity = Number(nextState.humidity);
  }
  if (Object.prototype.hasOwnProperty.call(nextState, 'opened')) {
    d.state.opened = !!nextState.opened;
  }

  if (Object.prototype.hasOwnProperty.call(nextState, 'open')) {
    d.state.open = nextState.open;
  }

  for (const key of Object.keys(nextState)) {
    if (
      key !== 'on' &&
      key !== 'temperature' &&
      key !== 'humidity' &&
      key !== 'opened' &&
      key !== 'open'
    ) {
      d.state[key] = nextState[key];
    }
  }

  console.log(
    `Runtime state update accepted for ${d.id}: ${JSON.stringify({ ts: callbackTrace.acceptedAtIso, traceId: callbackTrace.traceId, ownerId: resolvedOwnerId || '', state: nextState, changedKeys: callbackTrace.changedKeys, source: callbackTrace.source })}`
  );

  resolvePendingConfirmations(d.id, resolvedOwnerId, nextState);

  notifyYandexStateChange(d, nextState, callbackTrace).catch((error) => {
    const totalLatencyMs = Date.now() - callbackTrace.acceptedAtMs;
    console.warn(`Yandex callback state failed for ${d.id}: ${JSON.stringify({ traceId: callbackTrace.traceId, ownerId: resolvedOwnerId || '', changedKeys: callbackTrace.changedKeys, source: callbackTrace.source, totalLatencyMs, error: error.message })}`);
  });

  return { id: d.id, state: { ...d.state } };
};

exports.getStateSnapshot = function(ids, ownerId) {
  const targetIds = Array.isArray(ids) && ids.length ? ids : getAllDeviceIds(ownerId);

  return targetIds.map(id => {
    const d = getDeviceById(id, ownerId);
    if (!d) {
      const deletedDevice = getDeletedVirtualDevice(id, ownerId);
      return {
        id,
        error_code: 'DEVICE_NOT_FOUND',
        error_message: deletedDevice ? 'Device was removed from Node-RED' : 'Device not found'
      };
    }
    return { id: d.id, state: { ...d.state } };
  });
};

exports.registerVirtualDevices = function(items, requestMeta, ownerId) {
  const devicesList = Array.isArray(items) ? items : [];
  const inferredRuntime = inferRuntimeFromRequest(requestMeta);
  const requestOwnerId = normalizeOwnerId(ownerId || resolveOwnerIdFromRequestMeta(requestMeta));

  return devicesList.map(item => {
    const id = item && item.id ? String(item.id) : '';
    if (!id) {
      return { id: null, error_code: 'INVALID_DEVICE', error_message: 'id is required' };
    }

    const runtimeSource = item && item.runtime && typeof item.runtime === 'object'
      ? item.runtime
      : {};
    const runtimeUrl = normalizeUrl(runtimeSource.url || runtimeSource.runtimeUrl || item.runtimeUrl || '');
    const runtimeToken = String(runtimeSource.token || runtimeSource.runtimeToken || item.runtimeToken || '').trim();
    const effectiveRuntimeUrl = runtimeUrl || (inferredRuntime && inferredRuntime.url) || '';
    const effectiveRuntimeToken = runtimeToken || (inferredRuntime && inferredRuntime.token) || '';

    const effectiveOwnerId = normalizeOwnerId((item && (item.ownerId || item.user_id)) || requestOwnerId);
    if (effectiveOwnerId) {
      migrateLegacyVirtualDevice(id, effectiveOwnerId);
    }
    clearDeletedVirtualDevice(id, effectiveOwnerId);
    const scopedKey = buildScopedDeviceKey(effectiveOwnerId, id);

    virtualDevices[scopedKey] = {
      id,
      ...(effectiveOwnerId ? { ownerId: effectiveOwnerId } : {}),
      name: item.name || id,
      room: item.room || '',
      type: item.type || 'devices.types.other',
      status_info: item.status_info || { reportable: true },
      capabilities: Array.isArray(item.capabilities) ? item.capabilities : [],
      properties: Array.isArray(item.properties) ? item.properties : [],
      device_info: item.device_info || {
        manufacturer: 'Node-RED',
        model: id,
        hw_version: '1.0',
        sw_version: '1.0'
      },
      state: item.state && typeof item.state === 'object' ? { ...item.state } : {},
      ...(effectiveRuntimeUrl ? {
        runtime: {
          url: effectiveRuntimeUrl,
          ...(effectiveRuntimeToken ? { token: effectiveRuntimeToken } : {})
        }
      } : {})
    };

    return { id, status: 'registered', ...(effectiveOwnerId ? { ownerId: effectiveOwnerId } : {}) };
  });
};

exports.listVirtualDevices = function(ownerId) {
  return getVirtualDeviceEntries(ownerId).map(d => mapDeviceForList(d));
};

exports.deleteVirtualDevicesByOwner = function(ownerId) {
  const normalizedOwnerId = normalizeOwnerId(ownerId);
  if (!normalizedOwnerId) {
    return [];
  }

  const idsToDelete = Array.from(new Set(
    getVirtualDeviceEntries(normalizedOwnerId)
      .map((device) => String(device && device.id || '').trim())
      .filter(Boolean)
  ));

  idsToDelete.forEach((id) => {
    exports.deleteVirtualDevice(id, normalizedOwnerId, { hardDelete: true });
  });

  clearDeletedVirtualDevicesByOwner(normalizedOwnerId);

  return idsToDelete;
};

exports.pullPendingActions = function(id, ownerId) {
  markPendingPollActivity(id, ownerId);
  return takePendingActions(id, ownerId);
};

exports.deleteVirtualDevice = function(id, ownerId, options) {
  const targetDevice = getVirtualDeviceByScopedId(id, ownerId);
  if (!targetDevice) return false;
  const hardDelete = !!(options && options.hardDelete);

  const normalizedTargetOwnerId = normalizeOwnerId(targetDevice.ownerId);
  const aliasesToDelete = Object.entries(virtualDevices)
    .filter(([, device]) => {
      if (!device || device.id !== targetDevice.id) {
        return false;
      }

      const candidateOwnerId = normalizeOwnerId(device.ownerId);
      if (!normalizedTargetOwnerId) {
        return true;
      }

      return candidateOwnerId === normalizedTargetOwnerId || !candidateOwnerId;
    })
    .map(([key]) => key);

  if (!hardDelete) {
    rememberDeletedVirtualDevice(targetDevice, aliasesToDelete);
  }

  aliasesToDelete.forEach((scopedKey) => {
    delete virtualDevices[scopedKey];
    delete pendingActions[scopedKey];
    delete pendingPollActivity[scopedKey];
    delete pendingConfirmations[scopedKey];
    if (hardDelete) {
      delete deletedVirtualDevices[scopedKey];
    }
  });

  return true;
};
