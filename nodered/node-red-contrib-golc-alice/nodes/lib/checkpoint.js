function safeClone(value) {
  if (value === null || typeof value !== 'object') {
    return value;
  }

  try {
    return JSON.parse(JSON.stringify(value));
  } catch (_error) {
    return value;
  }
}

function normalizeCheckpointMeta(meta, fallbackSource) {
  const baseMeta = meta && typeof meta === 'object' ? { ...meta } : {};
  const transportSource = String(baseMeta.source || fallbackSource || 'backend').trim() || 'backend';
  const source = transportSource === 'poll' || transportSource === 'push'
    ? 'backend'
    : transportSource;

  return {
    ...baseMeta,
    source,
    transportSource
  };
}

function createCheckpointController(_node, options) {
  const settings = options || {};
  const compare = typeof settings.compare === 'function'
    ? settings.compare
    : ((left, right) => JSON.stringify(left) === JSON.stringify(right));

  let pending = null;

  function arm(expectedState, meta) {
    pending = {
      expectedState: safeClone(expectedState),
      meta: meta && typeof meta === 'object' ? { ...meta } : {},
      armedAt: new Date().toISOString()
    };

    return pending;
  }

  function clear() {
    pending = null;
  }

  function isActive() {
    return !!pending;
  }

  function getPending() {
    if (!pending) {
      return null;
    }

    return {
      expectedState: safeClone(pending.expectedState),
      meta: { ...pending.meta },
      armedAt: pending.armedAt
    };
  }

  function annotateMessage(message) {
    if (!message || !pending) {
      return message;
    }

    message.golcCheckpoint = {
      awaitingConfirmation: true,
      expectedState: safeClone(pending.expectedState),
      source: String((pending.meta && pending.meta.source) || 'backend').trim() || 'backend',
      armedAt: pending.armedAt
    };

    return message;
  }

  function confirm(candidateState) {
    if (!pending) {
      return { active: false, matched: false, pending: null };
    }

    const snapshot = getPending();
    const matched = compare(candidateState, pending.expectedState);

    if (matched) {
      clear();
    }

    return {
      active: true,
      matched,
      pending: snapshot
    };
  }

  return {
    arm,
    clear,
    isActive,
    getPending,
    annotateMessage,
    confirm
  };
}

module.exports = {
  createCheckpointController,
  normalizeCheckpointMeta,
  safeClone
};