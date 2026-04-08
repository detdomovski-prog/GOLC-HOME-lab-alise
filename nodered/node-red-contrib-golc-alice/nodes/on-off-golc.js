/**
 * on-off-golc — нода управления устройством Алисы (вкл/выкл)
 *
 * Режимы Split button (splitButton: true/false):
 *  - false → переключатель: входящий msg определяет on/off (msg.payload = true/false/"on"/"off", msg.command = "on"/"off")
 *  - true  → кнопка: любой входящий сигнал = нажатие (действие "button press" по документации Яндекс)
 *
 * Response (alwaysSuccess: true):
 *  Если бэкенд не ответил в течение 2 секунд — нода сама возвращает
 *  подтверждение успеха в умение Алисы (msg.aliceResponse = { status: 'ok' })
 *
 * Входящий msg:
 *   msg.payload = true / false / "on" / "off" / 1 / 0
 *   msg.command = "on" / "off"   (приоритет над payload при splitButton=false)
 *   msg.deviceId — переопределяет ID устройства из конфига
 *
 * Исходящий msg:
 *   msg.payload       = значение команды (`true` / `false`, для splitButton — `true`)
 *   msg.commandValue  = то же унифицированное значение команды
 *   msg.backendResponse = ответ backend отдельно от значения команды
 *   msg.statusCode    = HTTP статус backend
 *
 * Checkpoint (alwaysSuccess: false):
 *   если команда пришла от Яндекса, нода выдаёт её наружу и ждёт совпадающее
 *   подтверждение на своём входе; только после этого подтверждение уходит дальше.
 */

const { createCheckpointController, normalizeCheckpointMeta } = require('./lib/checkpoint');
const { normalizeBackendResult, attachAliceAutoResponse } = require('./lib/node-result');
const { resolveResponseTimeoutMs } = require('./lib/auto-response-config');

const backendAutoConfirmDelayMs = Math.max(
  200,
  Math.min(1500, Number(process.env.GOLC_BACKEND_AUTO_CONFIRM_MS || 1200) || 1200)
);

function toBoolean(value) {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number')  return value !== 0;
  if (typeof value === 'string') {
    const s = value.trim().toLowerCase();
    return s === 'on' || s === 'true' || s === '1';
  }
  return null; // невозможно определить
}

// ── Регистрация ноды ─────────────────────────────────────────────────────────

module.exports = function (RED) {
  function OnOffGolcNode(config) {
    RED.nodes.createNode(this, config);
    const node = this;

    const profile = RED.nodes.getNode(config.deviceProfile);

    node.splitButton  = config.splitButton  === true || config.splitButton  === 'true';
    node.alwaysSuccess = config.alwaysSuccess === true || config.alwaysSuccess === 'true';
    node.responseTimeoutMs = resolveResponseTimeoutMs(config.responseTimeoutMs);
    let pendingAutoConfirm = null;
    const checkpoint = createCheckpointController(node, {
      compare: (left, right) => !!left === !!right
    });

    function clearPendingAutoConfirm() {
      if (!pendingAutoConfirm) {
        return;
      }

      if (pendingAutoConfirm.timer) {
        clearTimeout(pendingAutoConfirm.timer);
      }

      pendingAutoConfirm = null;
    }

    function scheduleAutoConfirm(expectedState) {
      clearPendingAutoConfirm();

      pendingAutoConfirm = {
        expectedState: !!expectedState,
        timer: setTimeout(async () => {
          const nextState = pendingAutoConfirm ? pendingAutoConfirm.expectedState : !!expectedState;
          pendingAutoConfirm = null;

          try {
            if (profile && typeof profile.updateState === 'function') {
              await profile.updateState({ on: nextState }, { timeoutMs: node.responseTimeoutMs });
            }
            node.status({ fill: 'yellow', shape: 'ring', text: 'авто-подтверждение Алисе' });
          } catch (error) {
            node.warn(`Не удалось выполнить авто-подтверждение для ${resolveDeviceId({})}: ${error.message}`);
          }
        }, backendAutoConfirmDelayMs)
      };

      if (pendingAutoConfirm.timer && typeof pendingAutoConfirm.timer.unref === 'function') {
        pendingAutoConfirm.timer.unref();
      }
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

    async function ensureCapabilityRegistered() {
      if (!profile || typeof profile.registerCapability !== 'function') {
        return;
      }

      await profile.registerCapability(
        node.id,
        {
          type: 'devices.capabilities.on_off',
          retrievable: true,
          reportable: true,
          parameters: { instance: 'on' }
        },
        { on: false }
      );
    }

    ensureCapabilityRegistered().catch((error) => {
      node.error(`Не удалось зарегистрировать capability: ${error.message}`);
    });

    if (profile && typeof profile.registerStateListener === 'function') {
      profile.registerStateListener(node.id, (statePatch, meta) => {
        if (!Object.prototype.hasOwnProperty.call(statePatch || {}, 'on')) {
          return;
        }

        const checkpointMeta = normalizeCheckpointMeta(meta, 'backend');

        const value = !!statePatch.on;
        node.status({
          fill: 'green',
          shape: 'dot',
          text: value ? 'вкл ← Яндекс' : 'выкл ← Яндекс'
        });

        const outgoing = {
          payload: value,
          commandValue: value,
          command: value ? 'on' : 'off',
          deviceId: resolveDeviceId({}),
          source: checkpointMeta.source,
          transportSource: checkpointMeta.transportSource,
          statePatch: { ...statePatch }
        };

        if (!node.alwaysSuccess) {
          checkpoint.arm(value, checkpointMeta);
          checkpoint.annotateMessage(outgoing);
        } else if (checkpointMeta.source === 'backend') {
          scheduleAutoConfirm(value);
        }

        node.send(outgoing);
      });
    }

    node.on('input', async (msg, send, done) => {
      const sender  = send  || node.send.bind(node);
      const deviceId = resolveDeviceId(msg);

      if (!deviceId) {
        node.status({ fill: 'red', shape: 'ring', text: 'нет ID устройства' });
        return done(new Error('Не задан ID устройства. Проверьте профиль device-profile-golc.'));
      }

      node.status({ fill: 'blue', shape: 'dot', text: 'отправка...' });

      try {
        let response;
        let commandValue;

        if (node.splitButton) {
          commandValue = true;
          response = profile && typeof profile.updateState === 'function'
            ? await profile.updateState({ button_pressed: true }, { timeoutMs: node.responseTimeoutMs })
            : { status: 200, data: { status: 'ok' } };
          node.status({ fill: 'green', shape: 'dot', text: 'нажато' });
        } else {
          const raw  = msg.command !== undefined ? msg.command : msg.payload;
          const onOff = toBoolean(raw);

          if (onOff === null) {
            node.status({ fill: 'yellow', shape: 'ring', text: 'неверный payload' });
            return done(new Error(
              `Невозможно определить on/off из msg.payload="${raw}". ` +
              'Используйте true/false, "on"/"off", 1/0 или msg.command.'
            ));
          }

          if (pendingAutoConfirm && pendingAutoConfirm.expectedState === !!onOff) {
            clearPendingAutoConfirm();
          }

          if (!node.alwaysSuccess) {
            const confirmation = checkpoint.confirm(onOff);
            if (confirmation.active && !confirmation.matched) {
              node.status({ fill: 'yellow', shape: 'ring', text: 'ожидание подтверждения' });
              return done(new Error(`Ожидалось подтверждение состояния ${confirmation.pending.expectedState ? 'on' : 'off'}, получено ${onOff ? 'on' : 'off'}.`));
            }

            if (confirmation.matched) {
              msg.golcCheckpoint = {
                confirmed: true,
                expectedState: confirmation.pending.expectedState,
                armedAt: confirmation.pending.armedAt
              };
            }
          }

          response = profile && typeof profile.updateState === 'function'
            ? await profile.updateState({ on: onOff }, { timeoutMs: node.responseTimeoutMs })
            : { status: 200, data: { status: 'ok' } };
          node.status({ fill: 'green', shape: 'dot', text: onOff ? 'вкл' : 'выкл' });
          commandValue = onOff;
        }

        const result = normalizeBackendResult(response, { status: 'ok' });
        msg.payload = commandValue;
        msg.commandValue = commandValue;
        msg.backendResponse = result.backendResponse;
        msg.statusCode = result.statusCode;
        sender(msg);
        done();

      } catch (err) {
        if (err.message === 'TIMEOUT' && node.alwaysSuccess) {
          // Response-режим: устройство не ответило за заданный таймаут → авто-подтверждение
          node.status({ fill: 'yellow', shape: 'ring', text: 'авто-ответ Алисе' });
          const autoPayload = node.splitButton ? true : toBoolean(msg.command !== undefined ? msg.command : msg.payload);
          attachAliceAutoResponse(msg, {
            payload: autoPayload,
            commandValue: autoPayload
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
        clearPendingAutoConfirm();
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

  RED.nodes.registerType('on-off-golc', OnOffGolcNode);
};
