/**
 * mode-golc — нода режимов устройства Алисы
 *
 * Тип: devices.capabilities.mode
 *
 * Входящий msg:
 *   msg.payload = string (новый режим, например "eco")
 *   msg.deviceId = string (опционально, переопределить ID устройства)
 *
 * Логика:
 *   - проверяет что режим входит в список разрешённых
 *   - отправляет состояние в backend: POST /internal/devices/:id/state
 *   - при timeout 2 сек и включённой опции alwaysSuccess отправляет авто-ответ Алисе
 *
 * Исходящий msg:
 *   msg.payload         = строковое значение режима
 *   msg.commandValue    = то же унифицированное значение команды
 *   msg.backendResponse = ответ backend отдельно от значения команды
 *   msg.statusCode      = HTTP статус ответа backend
 *
 * Checkpoint (alwaysSuccess: false):
 *   режим от Яндекса сначала выдаётся наружу, затем нода ждёт совпадающее
 *   подтверждение на своём входе.
 */

const http = require('http');
const https = require('https');
const { createCheckpointController, normalizeCheckpointMeta } = require('./lib/checkpoint');
const { createAutoConfirmScheduler } = require('./lib/auto-confirm');
const { normalizeBackendResult, attachAliceAutoResponse } = require('./lib/node-result');
const { resolveResponseTimeoutMs } = require('./lib/auto-response-config');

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
    }, timeoutMs || 5000);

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
        res.on('data', (chunk) => { raw += chunk; });
        res.on('end', () => {
          if (finished) return;
          clearTimeout(timer);
          finished = true;
          try {
            resolve({ statusCode: res.statusCode, body: raw ? JSON.parse(raw) : {} });
          } catch (error) {
            reject(error);
          }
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

function parseModes(value) {
  if (!value || typeof value !== 'string') return [];
  return value
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean)
    .filter((entry, index, array) => array.indexOf(entry) === index);
}

module.exports = function (RED) {
  function ModeGolcNode(config) {
    RED.nodes.createNode(this, config);
    const node = this;

    const profile = RED.nodes.getNode(config.deviceProfile);

    node.instance = config.instance || 'thermostat';
    node.modes = parseModes(config.modesCsv);
    node.alwaysSuccess = config.alwaysSuccess === true || config.alwaysSuccess === 'true';
    node.responseTimeoutMs = resolveResponseTimeoutMs(config.responseTimeoutMs);
    const checkpoint = createCheckpointController(node, {
      compare: (left, right) => String(left || '').trim() === String(right || '').trim()
    });
    const autoConfirm = createAutoConfirmScheduler(node, {
      applyConfirmation: async (expectedState) => {
        if (profile && typeof profile.updateState === 'function') {
          const state = {};
          state[node.instance] = expectedState;
          await profile.updateState(state, { timeoutMs: node.responseTimeoutMs });
        }
      },
      getLabel: () => resolveDeviceId({})
    });

    let currentValue = null;
    let capabilityRegistered = false;

    function getInitialState(value) {
      const initialValue = typeof value === 'string' && value ? value : node.modes[0];
      return initialValue ? { [node.instance]: initialValue } : {};
    }

    function resolveDeviceId(msg) {
      if (msg.deviceId) return String(msg.deviceId).trim();
      if (!profile) return '';
      if (typeof profile.getDeviceId === 'function') {
        return profile.getDeviceId();
      }
      const room = (profile.deviceRoom || 'room').toLowerCase().replace(/\s+/g, '_');
      const name = (profile.deviceName || 'device').toLowerCase().replace(/\s+/g, '_');
      return `${room}_${name}`;
    }

    function resolveBackend() {
      if (!profile) return { url: 'http://localhost:3000', token: 'local-internal-token' };
      const credentials = profile.credentials || {};
      return {
        url: (credentials.backendUrl || 'http://localhost:3000').replace(/\/$/, ''),
        token: credentials.internalToken || 'local-internal-token'
      };
    }

    async function ensureCapabilityRegistered() {
      if (!profile || typeof profile.registerCapability !== 'function') {
        return;
      }

      if (node.modes.length < 1) {
        return;
      }

      await profile.registerCapability(
        node.id,
        {
          type: 'devices.capabilities.mode',
          retrievable: true,
          reportable: true,
          parameters: {
            instance: node.instance,
            modes: node.modes.map((value) => ({ value }))
          }
        },
        getInitialState(currentValue)
      );

      capabilityRegistered = true;
    }

    ensureCapabilityRegistered().catch((error) => {
      capabilityRegistered = false;
      node.error(`Не удалось зарегистрировать capability: ${error.message}`);
    });

    if (profile && typeof profile.registerStateListener === 'function') {
      profile.registerStateListener(node.id, (statePatch, meta) => {
        if (!Object.prototype.hasOwnProperty.call(statePatch || {}, node.instance)) {
          return;
        }

        const checkpointMeta = normalizeCheckpointMeta(meta, 'backend');

        const value = String(statePatch[node.instance] || '').trim();
        if (!value) {
          return;
        }

        currentValue = value;
        node.status({
          fill: 'green',
          shape: 'dot',
          text: `${node.instance}: ${value} ← Яндекс`
        });

        const outgoing = {
          payload: value,
          commandValue: value,
          deviceId: resolveDeviceId({}),
          instance: node.instance,
          source: checkpointMeta.source,
          transportSource: checkpointMeta.transportSource,
          statePatch: { ...statePatch }
        };

        if (!node.alwaysSuccess) {
          checkpoint.arm(value, checkpointMeta);
          checkpoint.annotateMessage(outgoing);
        } else if (checkpointMeta.source === 'backend') {
          autoConfirm.schedule(value);
        }

        node.send(outgoing);
      });
    }

    node.on('input', async (msg, send, done) => {
      const sender = send || node.send.bind(node);
      const deviceId = resolveDeviceId(msg);
      let confirmedCheckpoint = false;

      if (!deviceId) {
        node.status({ fill: 'red', shape: 'ring', text: 'нет ID устройства' });
        return done(new Error('Не задан ID устройства. Проверьте профиль device-profile-golc.'));
      }

      const newValue = msg.payload;
      if (typeof newValue !== 'string') {
        node.status({ fill: 'yellow', shape: 'ring', text: 'payload не строка' });
        return done(new Error(`msg.payload должен быть string, получено: ${typeof newValue}`));
      }

      if (node.modes.length < 1) {
        node.status({ fill: 'red', shape: 'ring', text: 'нет списка режимов' });
        return done(new Error('Список режимов пуст. Заполните поле "Допустимые режимы".'));
      }

      if (node.modes.indexOf(newValue) < 0) {
        node.status({ fill: 'yellow', shape: 'ring', text: 'режим не поддерживается' });
        return done(new Error(`Режим "${newValue}" не входит в допустимые: ${node.modes.join(', ')}`));
      }

      if (!capabilityRegistered) {
        try {
          await ensureCapabilityRegistered();
        } catch (error) {
          node.warn(`Повторная регистрация capability не удалась: ${error.message}`);
        }
      }

      if (!node.alwaysSuccess) {
        const confirmation = checkpoint.confirm(newValue);
        if (confirmation.active && !confirmation.matched) {
          node.status({ fill: 'yellow', shape: 'ring', text: 'ожидание подтверждения' });
          return done(new Error(`Ожидалось подтверждение режима "${confirmation.pending.expectedState}", получено "${newValue}".`));
        }

        if (confirmation.matched) {
          confirmedCheckpoint = true;
          msg.golcCheckpoint = {
            confirmed: true,
            expectedState: confirmation.pending.expectedState,
            armedAt: confirmation.pending.armedAt
          };
        }
      }

      if (newValue === currentValue && !confirmedCheckpoint) {
        node.debug('Режим не изменился, отправка пропущена');
        return done();
      }

      node.status({ fill: 'blue', shape: 'dot', text: 'отправка...' });

      try {
        const state = {};
        state[node.instance] = newValue;

        const response = profile && typeof profile.updateState === 'function'
          ? await profile.updateState(state, { timeoutMs: node.responseTimeoutMs })
          : await requestJson(
            'POST',
            `${resolveBackend().url}/internal/devices/${encodeURIComponent(deviceId)}/state`,
            { 'X-Internal-Token': resolveBackend().token },
            { state },
            node.responseTimeoutMs
          );

        currentValue = newValue;
        node.status({ fill: 'green', shape: 'dot', text: `${node.instance}: ${newValue}` });

        const result = normalizeBackendResult(response);
        msg.payload = newValue;
        msg.commandValue = newValue;
        msg.statusCode = result.statusCode;
        msg.backendResponse = result.backendResponse;
        sender(msg);
        done();
      } catch (error) {
        if (error.message === 'TIMEOUT' && node.alwaysSuccess) {
          currentValue = newValue;
          node.status({ fill: 'yellow', shape: 'ring', text: 'авто-ответ Алисе' });
          attachAliceAutoResponse(msg, {
            payload: newValue,
            commandValue: newValue
          });
          sender(msg);
          done();
        } else {
          node.status({ fill: 'red', shape: 'ring', text: 'ошибка' });
          done(error);
        }
      }
    });

    node.on('close', async (removed, done) => {
      try {
        checkpoint.clear();
        autoConfirm.clear();
        if (profile && typeof profile.unregisterStateListener === 'function') {
          profile.unregisterStateListener(node.id);
        }
        if (removed && profile && typeof profile.unregisterCapability === 'function') {
          await profile.unregisterCapability(node.id);
        }
      } catch (error) {
        node.debug(`Ошибка удаления capability: ${error.message}`);
      }
      node.status({});
      done();
    });
  }

  RED.nodes.registerType('mode-golc', ModeGolcNode);
};
