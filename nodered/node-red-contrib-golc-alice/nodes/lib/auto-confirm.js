const backendAutoConfirmDelayMs = Math.max(
  200,
  Math.min(1500, Number(process.env.GOLC_BACKEND_AUTO_CONFIRM_MS || 1200) || 1200)
);

function createAutoConfirmScheduler(node, options) {
  const settings = options || {};
  const applyConfirmation = typeof settings.applyConfirmation === 'function'
    ? settings.applyConfirmation
    : null;
  const getLabel = typeof settings.getLabel === 'function'
    ? settings.getLabel
    : (() => 'устройства');

  let pending = null;

  function clear() {
    if (!pending) {
      return;
    }

    if (pending.timer) {
      clearTimeout(pending.timer);
    }

    pending = null;
  }

  function schedule(expectedState) {
    clear();

    pending = {
      expectedState,
      timer: setTimeout(async () => {
        const nextState = pending ? pending.expectedState : expectedState;
        pending = null;

        try {
          if (applyConfirmation) {
            await applyConfirmation(nextState);
          }
          node.status({ fill: 'yellow', shape: 'ring', text: 'авто-подтверждение Алисе' });
        } catch (error) {
          node.warn(`Не удалось выполнить авто-подтверждение для ${getLabel(nextState)}: ${error.message}`);
        }
      }, backendAutoConfirmDelayMs)
    };

    if (pending.timer && typeof pending.timer.unref === 'function') {
      pending.timer.unref();
    }
  }

  return {
    clear,
    schedule
  };
}

module.exports = {
  createAutoConfirmScheduler,
  backendAutoConfirmDelayMs
};