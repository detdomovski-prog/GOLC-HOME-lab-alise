/**
 * toggle-golc — нода переключателей устройства Алисы
 *
 * Тип: devices.capabilities.toggle
 * Управляет бинарными параметрами устройства кроме вкл/выкл:
 *   подсветка, блокировка, ионизация, подогрев, тишина, осцилляция, пауза
 *
 * Входящий msg:
 *   msg.payload = true / false (включить / выключить параметр)
 *   msg.deviceId — переопределить ID из профиля
 *
 * Исходящий msg:
 *   msg.payload         = boolean значение команды
 *   msg.commandValue    = то же унифицированное значение команды
 *   msg.backendResponse = ответ backend отдельно от значения команды
 *   msg.statusCode      = HTTP статус ответа backend
 *
 * Checkpoint (alwaysSuccess: false):
 *   команда от Яндекса идёт на выход ноды, затем ожидается совпадающее
 *   входное подтверждение от устройства.
 */

const http  = require('http');
const https = require('https');
const { createCheckpointController, normalizeCheckpointMeta } = require('./lib/checkpoint');
const { createAutoConfirmScheduler } = require('./lib/auto-confirm');
const { normalizeBackendResult, attachAliceAutoResponse } = require('./lib/node-result');
const { resolveResponseTimeoutMs } = require('./lib/auto-response-config');

function requestJson(method, targetUrl, headers, body, timeoutMs) {
  return new Promise((resolve, reject) => {
    let finished = false;
    const parsed  = new URL(targetUrl);
    const lib     = parsed.protocol === 'https:' ? https : http;
    const payload = body ? JSON.stringify(body) : null;

    const timer = setTimeout(() => {
      if (!finished) { finished = true; reject(new Error('TIMEOUT')); }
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
          try { resolve({ statusCode: res.statusCode, body: raw ? JSON.parse(raw) : {} }); }
          catch (e) { reject(e); }
        });
      }
    );
    req.on('error', (err) => {
      if (finished) return;
      clearTimeout(timer);
      finished = true;
      reject(err);
    });
    if (payload) req.write(payload);
    req.end();
  });
}

module.exports = function (RED) {
  function ToggleGolcNode(config) {
    RED.nodes.createNode(this, config);
    const node = this;

    const profile = RED.nodes.getNode(config.deviceProfile);

    node.instance      = config.instance     || 'backlight';
    node.alwaysSuccess = config.alwaysSuccess === true || config.alwaysSuccess === 'true';
    node.responseTimeoutMs = resolveResponseTimeoutMs(config.responseTimeoutMs);
    const checkpoint = createCheckpointController(node, {
      compare: (left, right) => !!left === !!right
    });
    const autoConfirm = createAutoConfirmScheduler(node, {
      applyConfirmation: async (expectedState) => {
        if (profile && typeof profile.updateState === 'function') {
          const state = {};
          state[node.instance] = !!expectedState;
          await profile.updateState(state, { timeoutMs: node.responseTimeoutMs });
        }
      },
      getLabel: () => resolveDeviceId({})
    });

    // Текущее значение для защиты от дублирования
    let currentValue = null;

    function getInitialState(value) {
      if (typeof value === 'boolean') {
        return { [node.instance]: value };
      }
      return { [node.instance]: false };
    }

    function resolveDeviceId(msg) {
      if (msg.deviceId) return String(msg.deviceId).trim();
      if (!profile) return '';
      const room = (profile.deviceRoom || 'room').toLowerCase().replace(/\s+/g, '_');
      const name = (profile.deviceName || 'device').toLowerCase().replace(/\s+/g, '_');
      return `${room}_${name}`;
    }

    function resolveBackend() {
      if (!profile) return { url: 'http://localhost:3000', token: 'local-internal-token' };
      return {
        url:   (profile.credentials.backendUrl    || 'http://localhost:3000').replace(/\/$/, ''),
        token: (profile.credentials.internalToken || 'local-internal-token')
      };
    }

    async function ensureCapabilityRegistered() {
      if (!profile || typeof profile.registerCapability !== 'function') {
        return;
      }

      await profile.registerCapability(
        node.id,
        {
          type: 'devices.capabilities.toggle',
          retrievable: true,
          reportable: true,
          parameters: {
            instance: node.instance
          }
        },
        getInitialState(currentValue)
      );
    }

    ensureCapabilityRegistered().catch((error) => {
      node.error(`Не удалось зарегистрировать capability: ${error.message}`);
    });

    if (profile && typeof profile.registerStateListener === 'function') {
      profile.registerStateListener(node.id, (statePatch, meta) => {
        if (!Object.prototype.hasOwnProperty.call(statePatch || {}, node.instance)) {
          return;
        }

        const checkpointMeta = normalizeCheckpointMeta(meta, 'backend');

        const value = !!statePatch[node.instance];
        currentValue = value;
        node.status({
          fill: 'green',
          shape: 'dot',
          text: `${node.instance}: ${value ? 'вкл' : 'выкл'} ← Яндекс`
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
      const sender   = send || node.send.bind(node);
      const backend  = resolveBackend();
      const deviceId = resolveDeviceId(msg);
      let confirmedCheckpoint = false;

      if (!deviceId) {
        node.status({ fill: 'red', shape: 'ring', text: 'нет ID устройства' });
        return done(new Error('Не задан ID устройства. Проверьте профиль device-profile-golc.'));
      }

      const val = msg.payload;
      if (typeof val !== 'boolean') {
        node.status({ fill: 'yellow', shape: 'ring', text: 'payload не boolean' });
        return done(new Error(`msg.payload должен быть boolean (true/false), получено: ${typeof val}`));
      }

      if (!node.alwaysSuccess) {
        const confirmation = checkpoint.confirm(val);
        if (confirmation.active && !confirmation.matched) {
          node.status({ fill: 'yellow', shape: 'ring', text: 'ожидание подтверждения' });
          return done(new Error(`Ожидалось подтверждение ${confirmation.pending.expectedState ? 'true' : 'false'}, получено ${val ? 'true' : 'false'}.`));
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

      // Не отправляем если значение не изменилось
      if (val === currentValue && !confirmedCheckpoint) {
        node.debug('Значение не изменилось, отправка пропущена');
        return done();
      }

      node.status({ fill: 'blue', shape: 'dot', text: 'отправка...' });

      try {
        const state = {};
        state[node.instance] = val;

        const response = profile && typeof profile.updateState === 'function'
          ? await profile.updateState(state, { timeoutMs: node.responseTimeoutMs })
          : await requestJson(
            'POST',
            `${backend.url}/internal/devices/${encodeURIComponent(deviceId)}/state`,
            { 'X-Internal-Token': backend.token },
            { state },
            node.responseTimeoutMs
          );

        currentValue = val;
        const labels = { true: 'вкл', false: 'выкл' };
        node.status({ fill: 'green', shape: 'dot', text: `${node.instance}: ${labels[val]}` });

        const result = normalizeBackendResult(response);
        msg.payload = val;
        msg.commandValue = val;
        msg.statusCode = result.statusCode;
        msg.backendResponse = result.backendResponse;
        sender(msg);
        done();

      } catch (err) {
        if (err.message === 'TIMEOUT' && node.alwaysSuccess) {
          node.status({ fill: 'yellow', shape: 'ring', text: 'авто-ответ Алисе' });
          currentValue      = val;
          attachAliceAutoResponse(msg, {
            payload: val,
            commandValue: val
          });
          sender(msg);
          done();
        } else {
          node.status({ fill: 'red', shape: 'ring', text: 'ошибка' });
          done(err);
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

  RED.nodes.registerType('toggle-golc', ToggleGolcNode);
};
