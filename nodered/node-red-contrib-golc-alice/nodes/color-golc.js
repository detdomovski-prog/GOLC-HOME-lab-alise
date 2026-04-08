/**
 * color-golc — нода управления цветом устройства Алисы
 *
 * Тип: devices.capabilities.color_setting
 * Управляет RGB/HSV цветом, белой температурой и цветовыми сценами
 *
 * Входящий msg (select по типу msg.payload):
 *   - RGB объект: { r: 0-255, g: 0-255, b: 0-255 }
 *   - HSV объект: { h: 0-360, s: 0-100, v: 0-100 }
 *   - Temperature: число 2000-9000 K
 *   - Scene: строка из списка (alarm, alice, candle, dinner, fantasy, garland, jungle, movie, neon, night, ocean, party, reading, rest, romance, siren, sunrise, sunset)
 *
 * Выходы (3 порта):
 *   Порт 0: RGB/HSV цвет при изменении
 *   Порт 1: Белая температура (K) при изменении
 *   Порт 2: Сцена (строка) при изменении
 *
 * Исходящий msg:
 *   msg.payload         = отправленное значение на соответствующем выходе
 *   msg.commandValue    = то же унифицированное значение команды
 *   msg.backendResponse = ответ backend отдельно от значения команды
 *   msg.statusCode      = HTTP статус ответа backend
 *
 * Checkpoint (alwaysSuccess: false):
 *   цвет/температура/сцена от Яндекса сначала выходят из ноды, затем нода ждёт
 *   совпадающее подтверждение на входе.
 */

const http  = require('http');
const https = require('https');
const { createCheckpointController, normalizeCheckpointMeta, safeClone } = require('./lib/checkpoint');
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
  function ColorGolcNode(config) {
    RED.nodes.createNode(this, config);
    const node = this;

    const profile = RED.nodes.getNode(config.deviceProfile);

    node.colorSupport    = config.colorSupport === true || config.colorSupport === 'true';
    node.scheme          = node.colorSupport ? (config.scheme || 'rgb') : null;
    node.tempSupport     = config.tempSupport === true || config.tempSupport === 'true';
    node.tempMin         = Math.max(2000, parseInt(config.tempMin) || 2000);
    node.tempMax         = Math.min(9000, parseInt(config.tempMax) || 9000);
    node.scenes          = config.scenes || [];
    node.alwaysSuccess   = config.alwaysSuccess === true || config.alwaysSuccess === 'true';
    node.responseTimeoutMs = resolveResponseTimeoutMs(config.responseTimeoutMs);
    const checkpoint = createCheckpointController(node, {
      compare: (left, right) => JSON.stringify(left) === JSON.stringify(right)
    });
    const autoConfirm = createAutoConfirmScheduler(node, {
      applyConfirmation: async (expectedState) => {
        if (!profile || typeof profile.updateState !== 'function' || !expectedState || typeof expectedState !== 'object') {
          return;
        }

        const state = {};
        if (expectedState.kind === 'rgb') {
          state.rgb = rgbToNumber(expectedState.value || {});
        } else if (expectedState.kind === 'hsv') {
          state.hsv = safeClone(expectedState.value);
        } else if (expectedState.kind === 'temperature_k') {
          state.temperature_k = Number(expectedState.value);
        } else if (expectedState.kind === 'scene') {
          state.scene = String(expectedState.value || '').trim();
        }

        if (Object.keys(state).length > 0) {
          await profile.updateState(state, { timeoutMs: node.responseTimeoutMs });
        }
      },
      getLabel: () => resolveDeviceId({})
    });

    // Кэш последних значений для защиты от дублирования
    let lastRgbValue  = null;
    let lastTempValue = null;
    let lastSceneValue = null;

    const VALID_SCENES = [
      'alarm', 'alice', 'candle', 'dinner', 'fantasy', 'garland',
      'jungle', 'movie', 'neon', 'night', 'ocean', 'party',
      'reading', 'rest', 'romance', 'siren', 'sunrise', 'sunset'
    ];

    function getInitialState() {
      return {};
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

      const parameters = {};
      if (!node.colorSupport && !node.tempSupport && node.scenes.length < 1) {
        throw new Error('Хотя бы один параметр color_setting должен быть включён');
      }

      if (node.colorSupport) {
        parameters.color_model = node.scheme;
      }

      if (node.tempSupport) {
        parameters.temperature_k = {
          min: node.tempMin,
          max: node.tempMax
        };
      }

      if (node.scenes.length > 0) {
        parameters.color_scene = {
          scenes: node.scenes
            .filter((scene) => VALID_SCENES.includes(scene))
            .map((scene) => ({ id: scene }))
        };
      }

      await profile.registerCapability(
        node.id,
        {
          type: 'devices.capabilities.color_setting',
          retrievable: true,
          reportable: true,
          parameters
        },
        getInitialState()
      );
    }

    ensureCapabilityRegistered().catch((error) => {
      node.error(`Не удалось зарегистрировать capability: ${error.message}`);
    });

    if (profile && typeof profile.registerStateListener === 'function') {
      profile.registerStateListener(node.id, (statePatch, meta) => {
        const checkpointMeta = normalizeCheckpointMeta(meta, 'backend');
        const outmsgs = [null, null, null];
        let statusText = '';

        if (Object.prototype.hasOwnProperty.call(statePatch || {}, 'rgb')) {
          const rgbValue = Number(statePatch.rgb);
          if (Number.isFinite(rgbValue)) {
            lastRgbValue = rgbValue;
            outmsgs[0] = { payload: numberToRgb(rgbValue) };
            statusText = `RGB ← Яндекс`;
          }
        } else if (Object.prototype.hasOwnProperty.call(statePatch || {}, 'hsv')) {
          const hsvValue = statePatch.hsv;
          if (hsvValue && typeof hsvValue === 'object') {
            lastRgbValue = hsvValue;
            outmsgs[0] = { payload: hsvValue };
            statusText = `HSV ← Яндекс`;
          }
        }

        if (Object.prototype.hasOwnProperty.call(statePatch || {}, 'temperature_k')) {
          const temperatureValue = Number(statePatch.temperature_k);
          if (Number.isFinite(temperatureValue)) {
            lastTempValue = temperatureValue;
            outmsgs[1] = { payload: temperatureValue };
            statusText = `Темп: ${temperatureValue}K ← Яндекс`;
          }
        }

        if (Object.prototype.hasOwnProperty.call(statePatch || {}, 'scene')) {
          const sceneValue = String(statePatch.scene || '').trim();
          if (sceneValue) {
            lastSceneValue = sceneValue;
            outmsgs[2] = { payload: sceneValue };
            statusText = `Сцена: ${sceneValue} ← Яндекс`;
          }
        }

        if (outmsgs.some(Boolean)) {
          let expectedCheckpointState = null;

          if (outmsgs[0]) {
            expectedCheckpointState = Object.prototype.hasOwnProperty.call(statePatch || {}, 'hsv')
              ? { kind: 'hsv', value: safeClone(statePatch.hsv) }
              : { kind: 'rgb', value: safeClone(outmsgs[0].payload) };
          } else if (outmsgs[1]) {
            expectedCheckpointState = { kind: 'temperature_k', value: Number(statePatch.temperature_k) };
          } else if (outmsgs[2]) {
            expectedCheckpointState = { kind: 'scene', value: String(statePatch.scene || '').trim() };
          }

          if (!node.alwaysSuccess && expectedCheckpointState) {
            checkpoint.arm(expectedCheckpointState, checkpointMeta);
          } else if (node.alwaysSuccess && checkpointMeta.source === 'backend' && expectedCheckpointState) {
            autoConfirm.schedule(expectedCheckpointState);
          }

          node.status({ fill: 'green', shape: 'dot', text: statusText || 'color ← Яндекс' });
          outmsgs.forEach((item) => {
            if (item) {
              item.commandValue = safeClone(item.payload);
              item.deviceId = resolveDeviceId({});
              item.source = checkpointMeta.source;
              item.transportSource = checkpointMeta.transportSource;
              item.statePatch = { ...statePatch };
              if (!node.alwaysSuccess) {
                checkpoint.annotateMessage(item);
              }
            }
          });
          node.send(outmsgs);
        }
      });
    }

    // Преобразование RGB объекта в 24-bit число
    function rgbToNumber(rgb) {
      const r = Math.max(0, Math.min(255, parseInt(rgb.r) || 0));
      const g = Math.max(0, Math.min(255, parseInt(rgb.g) || 0));
      const b = Math.max(0, Math.min(255, parseInt(rgb.b) || 0));
      return (r << 16) | (g << 8) | b;
    }

    // Преобразование 24-bit числа в RGB объект
    function numberToRgb(num) {
      return {
        r: (num >> 16) & 0xFF,
        g: (num >> 8) & 0xFF,
        b: num & 0xFF
      };
    }

    node.on('input', async (msg, send, done) => {
      const sender   = send || node.send.bind(node);
      const backend  = resolveBackend();
      const deviceId = resolveDeviceId(msg);

      if (!deviceId) {
        node.status({ fill: 'red', shape: 'ring', text: 'нет ID устройства' });
        return done(new Error('Не задан ID устройства. Проверьте профиль device-profile-golc.'));
      }

      const payload = msg.payload;
      const outmsgs = [null, null, null]; // [color, temperature, scene]
      let stateToSend = null;
      let displayText = '';
      let checkpointState = null;
      const hasPendingCheckpoint = !node.alwaysSuccess && checkpoint.isActive();

      try {
        // Определяем тип входящего значения и валидируем
        if (typeof payload === 'object' && payload !== null) {
          // Проверяем RGB объект
          if ('r' in payload && 'g' in payload && 'b' in payload) {
            if (!node.colorSupport) {
              node.status({ fill: 'yellow', shape: 'ring', text: 'RGB отключён' });
              return done(new Error('Поддержка RGB отключена в конфигурации'));
            }
            const rgbNum = rgbToNumber(payload);
            if (rgbNum === lastRgbValue && !hasPendingCheckpoint) {
              node.debug('RGB значение не изменилось');
              return done();
            }
            stateToSend = { rgb: rgbNum };
            outmsgs[0] = { payload };
            lastRgbValue = rgbNum;
            displayText = `RGB(${payload.r},${payload.g},${payload.b})`;
            checkpointState = { kind: 'rgb', value: safeClone(payload) };
          }
          // Проверяем HSV объект
          else if ('h' in payload && 's' in payload && 'v' in payload) {
            if (!node.colorSupport) {
              node.status({ fill: 'yellow', shape: 'ring', text: 'HSV отключён' });
              return done(new Error('Поддержка HSV отключена в конфигурации'));
            }
            if (JSON.stringify(payload) === JSON.stringify(lastRgbValue) && !hasPendingCheckpoint) {
              node.debug('HSV значение не изменилось');
              return done();
            }
            stateToSend = { hsv: payload };
            outmsgs[0] = { payload };
            lastRgbValue = payload;
            displayText = `HSV(${payload.h}°,${payload.s}%,${payload.v}%)`;
            checkpointState = { kind: 'hsv', value: safeClone(payload) };
          } else {
            node.status({ fill: 'yellow', shape: 'ring', text: 'неверный объект' });
            return done(new Error('RGB объект требует {r,g,b} или HSV требует {h,s,v}'));
          }
        }
        // Число = белая температура
        else if (typeof payload === 'number') {
          if (!node.tempSupport) {
            node.status({ fill: 'yellow', shape: 'ring', text: 'температура отключена' });
            return done(new Error('Поддержка температуры отключена в конфигурации'));
          }
          const temp = Math.round(payload);
          if (temp < node.tempMin || temp > node.tempMax) {
            node.status({ fill: 'yellow', shape: 'ring', text: `${temp}K вне диапазона` });
            return done(new Error(`Температура ${temp}K вне диапазона [${node.tempMin}, ${node.tempMax}]`));
          }
          if (temp === lastTempValue && !hasPendingCheckpoint) {
            node.debug('Температура не изменилась');
            return done();
          }
          stateToSend = { temperature_k: temp };
          outmsgs[1] = { payload: temp };
          lastTempValue = temp;
          displayText = `Темп: ${temp}K`;
          checkpointState = { kind: 'temperature_k', value: temp };
        }
        // Строка = сцена
        else if (typeof payload === 'string') {
          if (node.scenes.length === 0) {
            node.status({ fill: 'yellow', shape: 'ring', text: 'сцены отключены' });
            return done(new Error('Сцены отключены в конфигурации'));
          }
          const scene = String(payload).trim();
          if (!node.scenes.includes(scene)) {
            node.status({ fill: 'yellow', shape: 'ring', text: 'сцена не в списке' });
            return done(new Error(`Сцена "${scene}" не в списке разрешённых`));
          }
          if (scene === lastSceneValue && !hasPendingCheckpoint) {
            node.debug('Сцена не изменилась');
            return done();
          }
          stateToSend = { scene: scene };
          outmsgs[2] = { payload: scene };
          lastSceneValue = scene;
          displayText = `Сцена: ${scene}`;
          checkpointState = { kind: 'scene', value: scene };
        } else {
          node.status({ fill: 'yellow', shape: 'ring', text: 'неверный тип' });
          return done(new Error(`Неподдерживаемый тип payload: ${typeof payload}`));
        }

        if (!node.alwaysSuccess) {
          const confirmation = checkpoint.confirm(checkpointState);
          if (confirmation.active && !confirmation.matched) {
            node.status({ fill: 'yellow', shape: 'ring', text: 'ожидание подтверждения' });
            return done(new Error('Подтверждение от устройства не совпадает с ожидаемым color checkpoint.'));
          }

          if (confirmation.matched) {
            msg.golcCheckpoint = {
              confirmed: true,
              expectedState: confirmation.pending.expectedState,
              armedAt: confirmation.pending.armedAt
            };
          }
        }

        node.status({ fill: 'blue', shape: 'dot', text: `отправка... ${displayText}` });

        // Отправляем на бэкенд
        const response = profile && typeof profile.updateState === 'function'
          ? await profile.updateState(stateToSend, { timeoutMs: node.responseTimeoutMs })
          : await requestJson(
            'POST',
            `${backend.url}/internal/devices/${encodeURIComponent(deviceId)}/state`,
            { 'X-Internal-Token': backend.token },
            { state: stateToSend },
            node.responseTimeoutMs
          );

        node.status({ fill: 'green', shape: 'dot', text: displayText });

        // Отправляем на выходы (с инфо о статусе)
        const result = normalizeBackendResult(response);
        outmsgs.forEach((m, idx) => {
          if (m) {
            m.commandValue = safeClone(m.payload);
            m.statusCode = result.statusCode;
            m.backendResponse = result.backendResponse;
            if (msg.golcCheckpoint) {
              m.golcCheckpoint = safeClone(msg.golcCheckpoint);
            }
          }
        });
        sender(outmsgs);
        done();

      } catch (err) {
        if (err.message === 'TIMEOUT' && node.alwaysSuccess) {
          node.status({ fill: 'yellow', shape: 'ring', text: `авто-ответ ${displayText}` });
          outmsgs.forEach((m, idx) => {
            if (m) {
              attachAliceAutoResponse(m, {
                payload: safeClone(m.payload),
                commandValue: safeClone(m.payload)
              });
            }
          });
          sender(outmsgs);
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

  RED.nodes.registerType('color-golc', ColorGolcNode);
};
