const assert = require('assert');
const path = require('path');

function createFakeNodeBase() {
  const handlers = new Map();
  const sentMessages = [];
  const statuses = [];
  const warnings = [];
  const errors = [];
  const logs = [];
  const debugs = [];

  return {
    handlers,
    sentMessages,
    statuses,
    warnings,
    errors,
    logs,
    debugs,
    on(eventName, handler) {
      handlers.set(eventName, handler);
    },
    send(message) {
      sentMessages.push(message);
    },
    status(value) {
      statuses.push(value);
    },
    warn(message) {
      warnings.push(message);
    },
    error(message) {
      errors.push(message);
    },
    log(message) {
      logs.push(message);
    },
    debug(message) {
      debugs.push(message);
    }
  };
}

function createProfile(overrides = {}) {
  const profile = {
    deviceRoom: 'Лаба',
    deviceName: 'ст113тест',
    registerCapabilityCalls: [],
    unregisterCapabilityCalls: [],
    updateStateCalls: [],
    registeredStateListeners: new Map(),
    getDeviceId() {
      return 'лаба_ст113тест';
    },
    async registerCapability(nodeId, definition, initialState) {
      profile.registerCapabilityCalls.push({ nodeId, definition, initialState });
      return { ok: true };
    },
    async unregisterCapability(nodeId) {
      profile.unregisterCapabilityCalls.push(nodeId);
      return { ok: true };
    },
    registerStateListener(nodeId, handler) {
      profile.registeredStateListeners.set(nodeId, handler);
    },
    unregisterStateListener(nodeId) {
      profile.registeredStateListeners.delete(nodeId);
    },
    async updateState(statePatch) {
      profile.updateStateCalls.push(statePatch);
      return { status: 200, data: { status: 'ok' } };
    }
  };

  return Object.assign(profile, overrides);
}

function createRed(profile) {
  const registeredTypes = new Map();

  return {
    nodes: {
      createNode(node, config) {
        Object.assign(node, createFakeNodeBase());
        node.id = config.id || 'test-node-id';
      },
      getNode(id) {
        return id ? profile : null;
      },
      registerType(name, ctor) {
        registeredTypes.set(name, ctor);
      }
    },
    registeredTypes
  };
}

async function invokeInput(node, message) {
  const handler = node.handlers.get('input');
  assert(handler, 'input handler must exist');

  return new Promise((resolve) => {
    handler(
      message,
      (outgoing) => {
        node.sentMessages.push(outgoing);
      },
      (error) => resolve({ error: error || null })
    );
  });
}

async function main() {
  const onOffFactory = require(path.join(__dirname, '..', 'nodes', 'on-off-golc.js'));

  {
    const profile = createProfile();
    const RED = createRed(profile);
    onOffFactory(RED);
    const OnOffNode = RED.registeredTypes.get('on-off-golc');
    assert(OnOffNode, 'on-off-golc type should be registered');

    const node = new OnOffNode({
      id: 'checkpoint-node',
      deviceProfile: 'profile-1',
      splitButton: false,
      alwaysSuccess: false
    });

    await Promise.resolve();

    assert.strictEqual(profile.registerCapabilityCalls.length, 1, 'capability should be registered once');

    const stateListener = profile.registeredStateListeners.get('checkpoint-node');
    assert(stateListener, 'state listener should be registered');

    stateListener({ on: true }, { source: 'poll' });

    assert.strictEqual(node.sentMessages.length, 1, 'backend command should be emitted into flow');
    assert.strictEqual(node.sentMessages[0].payload, true, 'backend command payload should be true');
    assert.strictEqual(node.sentMessages[0].source, 'backend', 'source should be normalized to backend');
    assert.strictEqual(node.sentMessages[0].transportSource, 'poll', 'transport source should preserve poll');
    assert.strictEqual(node.sentMessages[0].golcCheckpoint.awaitingConfirmation, true, 'checkpoint should be armed');

    const mismatch = await invokeInput(node, { payload: false });
    assert(mismatch.error, 'mismatched confirmation should return an error');
    assert.match(mismatch.error.message, /Ожидалось подтверждение состояния on, получено off/i);

    const matched = await invokeInput(node, { payload: true });
    assert.strictEqual(matched.error, null, 'matching confirmation should pass');

    const confirmedMessage = node.sentMessages[node.sentMessages.length - 1];
    assert.strictEqual(confirmedMessage.payload, true, 'confirmed payload should remain true');
    assert.strictEqual(confirmedMessage.golcCheckpoint.confirmed, true, 'message should be marked confirmed');
    assert.deepStrictEqual(profile.updateStateCalls[0], { on: true }, 'device state update should be forwarded');
  }

  {
    const profile = createProfile({
      async updateState(statePatch) {
        profile.updateStateCalls.push(statePatch);
        throw new Error('TIMEOUT');
      }
    });
    const RED = createRed(profile);
    onOffFactory(RED);
    const OnOffNode = RED.registeredTypes.get('on-off-golc');
    const node = new OnOffNode({
      id: 'auto-response-node',
      deviceProfile: 'profile-2',
      splitButton: false,
      alwaysSuccess: true
    });

    await Promise.resolve();

    const result = await invokeInput(node, { payload: true });
    assert.strictEqual(result.error, null, 'auto-response should swallow TIMEOUT');

    const autoResponseMessage = node.sentMessages[node.sentMessages.length - 1];
    assert.strictEqual(autoResponseMessage.payload, true, 'auto-response payload should be true');
    assert.deepStrictEqual(autoResponseMessage.aliceResponse, { status: 'ok' }, 'Alice response should be synthesized');
    assert.deepStrictEqual(autoResponseMessage.backendResponse, { status: 'ok', source: 'auto-response' }, 'backend response should be marked as auto-response');
  }

  console.log('PASS checkpoint-mode: backend command is emitted, mismatched confirmation is rejected, matching confirmation is accepted.');
  console.log('PASS auto-response: TIMEOUT produces msg.aliceResponse={status:"ok"}.');
}

main().catch((error) => {
  console.error('FAIL', error && error.stack ? error.stack : error);
  process.exitCode = 1;
});
