const assert = require('assert');
const path = require('path');

process.env.GOLC_BACKEND_AUTO_CONFIRM_MS = '200';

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
    credentials: {},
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
    credentials: {
      backendUrl: 'http://localhost:3000',
      internalToken: 'test-token'
    },
    registerCapabilityCalls: [],
    unregisterCapabilityCalls: [],
    registerPropertyCalls: [],
    unregisterPropertyCalls: [],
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
    async registerProperty(nodeId, definition, initialState) {
      profile.registerPropertyCalls.push({ nodeId, definition, initialState });
      return { ok: true };
    },
    async unregisterProperty(nodeId) {
      profile.unregisterPropertyCalls.push(nodeId);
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
      return { status: 200, data: { status: 'ok', state: statePatch } };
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
        node.credentials = config.credentials || {};
      },
      getNode(id) {
        return id ? profile : null;
      },
      registerType(name, ctor) {
        registeredTypes.set(name, ctor);
      }
    },
    httpAdmin: {
      get() {},
      post() {}
    },
    auth: {
      needsPermission() {
        return (_req, _res, next) => {
          if (typeof next === 'function') next();
        };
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

async function wait(ms) {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

function getStateListener(profile, nodeId) {
  const stateListener = profile.registeredStateListeners.get(nodeId);
  assert(stateListener, `state listener for ${nodeId} should be registered`);
  return stateListener;
}

function expectAutoResponseMessage(message, expectedPayload, expectedCommandValue) {
  assert(message, 'auto-response message should exist');
  assert.deepStrictEqual(message.aliceResponse, { status: 'ok' });
  assert.deepStrictEqual(message.backendResponse, { status: 'ok', source: 'auto-response' });
  assert.strictEqual(message.statusCode, 200);
  if (expectedPayload !== undefined) {
    assert.deepStrictEqual(message.payload, expectedPayload);
  }
  if (expectedCommandValue !== undefined) {
    assert.deepStrictEqual(message.commandValue, expectedCommandValue);
  }
}

async function testOnOffNode(baseDir) {
  const factory = require(path.join(baseDir, 'nodes', 'on-off-golc.js'));

  {
    const profile = createProfile();
    const RED = createRed(profile);
    factory(RED);
    const NodeCtor = RED.registeredTypes.get('on-off-golc');
    const node = new NodeCtor({ id: 'on-off-checkpoint', deviceProfile: 'profile-1', splitButton: false, alwaysSuccess: false });
    await Promise.resolve();

    getStateListener(profile, 'on-off-checkpoint')({ on: true }, { source: 'poll' });
    const outgoing = node.sentMessages.pop();
    assert.strictEqual(outgoing.payload, true);
    assert.strictEqual(outgoing.golcCheckpoint.awaitingConfirmation, true);
    assert.strictEqual(outgoing.source, 'backend');
    assert.strictEqual(outgoing.transportSource, 'poll');

    const mismatch = await invokeInput(node, { payload: false });
    assert(mismatch.error);
    assert.match(mismatch.error.message, /Ожидалось подтверждение состояния on/i);

    const matched = await invokeInput(node, { payload: true });
    assert.strictEqual(matched.error, null);
    const confirmed = node.sentMessages.pop();
    assert.strictEqual(confirmed.golcCheckpoint.confirmed, true);
    assert.deepStrictEqual(confirmed.backendResponse, { status: 'ok', state: { on: true } });
    assert.strictEqual(confirmed.statusCode, 200);
  }

  {
    const profile = createProfile({
      async updateState(statePatch) {
        profile.updateStateCalls.push(statePatch);
        throw new Error('TIMEOUT');
      }
    });
    const RED = createRed(profile);
    factory(RED);
    const NodeCtor = RED.registeredTypes.get('on-off-golc');
    const node = new NodeCtor({ id: 'on-off-auto', deviceProfile: 'profile-2', splitButton: false, alwaysSuccess: true });
    await Promise.resolve();

    const result = await invokeInput(node, { payload: true });
    assert.strictEqual(result.error, null);
    expectAutoResponseMessage(node.sentMessages.pop(), true, true);
  }
}

async function testToggleNode(baseDir) {
  const factory = require(path.join(baseDir, 'nodes', 'toggle-golc.js'));

  {
    const profile = createProfile();
    const RED = createRed(profile);
    factory(RED);
    const NodeCtor = RED.registeredTypes.get('toggle-golc');
    const node = new NodeCtor({ id: 'toggle-checkpoint', deviceProfile: 'profile-1', instance: 'backlight', alwaysSuccess: false });
    await Promise.resolve();

    getStateListener(profile, 'toggle-checkpoint')({ backlight: true }, { source: 'push' });
    const outgoing = node.sentMessages.pop();
    assert.strictEqual(outgoing.payload, true);
    assert.strictEqual(outgoing.golcCheckpoint.awaitingConfirmation, true);
    assert.strictEqual(outgoing.transportSource, 'push');

    const mismatch = await invokeInput(node, { payload: false });
    assert(mismatch.error);
    const matched = await invokeInput(node, { payload: true });
    assert.strictEqual(matched.error, null);
    const confirmed = node.sentMessages.pop();
    assert.strictEqual(confirmed.golcCheckpoint.confirmed, true);
    assert.deepStrictEqual(confirmed.backendResponse, { status: 'ok', state: { backlight: true } });
  }

  {
    const profile = createProfile({
      async updateState(statePatch) {
        profile.updateStateCalls.push(statePatch);
        throw new Error('TIMEOUT');
      }
    });
    const RED = createRed(profile);
    factory(RED);
    const NodeCtor = RED.registeredTypes.get('toggle-golc');
    const node = new NodeCtor({ id: 'toggle-auto', deviceProfile: 'profile-2', instance: 'backlight', alwaysSuccess: true });
    await Promise.resolve();

    const result = await invokeInput(node, { payload: true });
    assert.strictEqual(result.error, null);
    expectAutoResponseMessage(node.sentMessages.pop(), true, true);
  }

  {
    const profile = createProfile();
    const RED = createRed(profile);
    factory(RED);
    const NodeCtor = RED.registeredTypes.get('toggle-golc');
    const node = new NodeCtor({ id: 'toggle-auto-backend', deviceProfile: 'profile-3', instance: 'backlight', alwaysSuccess: true });
    await Promise.resolve();

    getStateListener(profile, 'toggle-auto-backend')({ backlight: true }, { source: 'backend' });
    await wait(260);
    assert.deepStrictEqual(profile.updateStateCalls.pop(), { backlight: true });
  }
}

async function testRangeNode(baseDir) {
  const factory = require(path.join(baseDir, 'nodes', 'range-golc.js'));

  {
    const profile = createProfile();
    const RED = createRed(profile);
    factory(RED);
    const NodeCtor = RED.registeredTypes.get('range-golc');
    const node = new NodeCtor({ id: 'range-checkpoint', deviceProfile: 'profile-1', instance: 'brightness', alwaysSuccess: false });
    await Promise.resolve();

    getStateListener(profile, 'range-checkpoint')({ brightness: 55 }, { source: 'poll' });
    const outgoing = node.sentMessages.pop();
    assert.strictEqual(outgoing.payload, 55);
    assert.strictEqual(outgoing.golcCheckpoint.awaitingConfirmation, true);

    const mismatch = await invokeInput(node, { payload: 50 });
    assert(mismatch.error);
    const matched = await invokeInput(node, { payload: 55 });
    assert.strictEqual(matched.error, null);
    const confirmed = node.sentMessages.pop();
    assert.strictEqual(confirmed.golcCheckpoint.confirmed, true);
    assert.deepStrictEqual(confirmed.backendResponse, { status: 'ok', state: { brightness: 55 } });
  }

  {
    const profile = createProfile({
      async updateState(statePatch) {
        profile.updateStateCalls.push(statePatch);
        throw new Error('TIMEOUT');
      }
    });
    const RED = createRed(profile);
    factory(RED);
    const NodeCtor = RED.registeredTypes.get('range-golc');
    const node = new NodeCtor({ id: 'range-auto', deviceProfile: 'profile-2', instance: 'brightness', alwaysSuccess: true });
    await Promise.resolve();

    const result = await invokeInput(node, { payload: 42 });
    assert.strictEqual(result.error, null);
    const message = node.sentMessages.pop();
    expectAutoResponseMessage(message, 42, 42);
    assert.strictEqual(message.relative, false);
  }

  {
    const profile = createProfile();
    const RED = createRed(profile);
    factory(RED);
    const NodeCtor = RED.registeredTypes.get('range-golc');
    const node = new NodeCtor({ id: 'range-auto-backend', deviceProfile: 'profile-3', instance: 'brightness', alwaysSuccess: true });
    await Promise.resolve();

    getStateListener(profile, 'range-auto-backend')({ brightness: 77 }, { source: 'backend' });
    await wait(260);
    assert.deepStrictEqual(profile.updateStateCalls.pop(), { brightness: 77 });
  }
}

async function testModeNode(baseDir) {
  const factory = require(path.join(baseDir, 'nodes', 'mode-golc.js'));

  {
    const profile = createProfile();
    const RED = createRed(profile);
    factory(RED);
    const NodeCtor = RED.registeredTypes.get('mode-golc');
    const node = new NodeCtor({ id: 'mode-checkpoint', deviceProfile: 'profile-1', instance: 'fan_speed', modesCsv: 'low,medium,high', alwaysSuccess: false });
    await Promise.resolve();

    getStateListener(profile, 'mode-checkpoint')({ fan_speed: 'medium' }, { source: 'push' });
    const outgoing = node.sentMessages.pop();
    assert.strictEqual(outgoing.payload, 'medium');
    assert.strictEqual(outgoing.golcCheckpoint.awaitingConfirmation, true);

    const mismatch = await invokeInput(node, { payload: 'low' });
    assert(mismatch.error);
    const matched = await invokeInput(node, { payload: 'medium' });
    assert.strictEqual(matched.error, null);
    const confirmed = node.sentMessages.pop();
    assert.strictEqual(confirmed.golcCheckpoint.confirmed, true);
    assert.deepStrictEqual(confirmed.backendResponse, { status: 'ok', state: { fan_speed: 'medium' } });
  }

  {
    const profile = createProfile({
      async updateState(statePatch) {
        profile.updateStateCalls.push(statePatch);
        throw new Error('TIMEOUT');
      }
    });
    const RED = createRed(profile);
    factory(RED);
    const NodeCtor = RED.registeredTypes.get('mode-golc');
    const node = new NodeCtor({ id: 'mode-auto', deviceProfile: 'profile-2', instance: 'fan_speed', modesCsv: 'low,medium,high', alwaysSuccess: true });
    await Promise.resolve();

    const result = await invokeInput(node, { payload: 'high' });
    assert.strictEqual(result.error, null);
    expectAutoResponseMessage(node.sentMessages.pop(), 'high', 'high');
  }

  {
    const profile = createProfile();
    const RED = createRed(profile);
    factory(RED);
    const NodeCtor = RED.registeredTypes.get('mode-golc');
    const node = new NodeCtor({ id: 'mode-auto-backend', deviceProfile: 'profile-3', instance: 'fan_speed', modesCsv: 'low,medium,high', alwaysSuccess: true });
    await Promise.resolve();

    getStateListener(profile, 'mode-auto-backend')({ fan_speed: 'high' }, { source: 'backend' });
    await wait(260);
    assert.deepStrictEqual(profile.updateStateCalls.pop(), { fan_speed: 'high' });
  }
}

async function testEventNode(baseDir) {
  const factory = require(path.join(baseDir, 'nodes', 'event-golc.js'));

  {
    const profile = createProfile();
    const RED = createRed(profile);
    factory(RED);
    const NodeCtor = RED.registeredTypes.get('event-golc');
    const node = new NodeCtor({ id: 'event-checkpoint', deviceProfile: 'profile-1', instance: 'open', events: ['opened', 'closed'], alwaysSuccess: false });
    await Promise.resolve();

    getStateListener(profile, 'event-checkpoint')({ open: 'opened' }, { source: 'backend' });
    const outgoing = node.sentMessages.pop();
    assert.strictEqual(outgoing.payload, 'opened');
    assert.strictEqual(outgoing.golcCheckpoint.awaitingConfirmation, true);

    const mismatch = await invokeInput(node, { payload: 'closed' });
    assert(mismatch.error);
    const matched = await invokeInput(node, { payload: 'opened' });
    assert.strictEqual(matched.error, null);
    const confirmed = node.sentMessages.pop();
    assert.strictEqual(confirmed.golcCheckpoint.confirmed, true);
    assert.deepStrictEqual(confirmed.backendResponse, { status: 'ok', state: { open: 'opened' } });
  }

  {
    const profile = createProfile({
      async updateState(statePatch) {
        profile.updateStateCalls.push(statePatch);
        throw new Error('TIMEOUT');
      }
    });
    const RED = createRed(profile);
    factory(RED);
    const NodeCtor = RED.registeredTypes.get('event-golc');
    const node = new NodeCtor({ id: 'event-auto', deviceProfile: 'profile-2', instance: 'open', events: ['opened', 'closed'], alwaysSuccess: true });
    await Promise.resolve();

    const result = await invokeInput(node, { payload: 'opened' });
    assert.strictEqual(result.error, null);
    expectAutoResponseMessage(node.sentMessages.pop(), 'opened', 'opened');
  }

  {
    const profile = createProfile();
    const RED = createRed(profile);
    factory(RED);
    const NodeCtor = RED.registeredTypes.get('event-golc');
    const node = new NodeCtor({ id: 'event-auto-backend', deviceProfile: 'profile-3', instance: 'open', events: ['opened', 'closed'], alwaysSuccess: true });
    await Promise.resolve();

    getStateListener(profile, 'event-auto-backend')({ open: 'opened' }, { source: 'backend' });
    await wait(260);
    assert.deepStrictEqual(profile.updateStateCalls.pop(), { open: 'opened' });
  }
}

async function testColorNode(baseDir) {
  const factory = require(path.join(baseDir, 'nodes', 'color-golc.js'));

  {
    const profile = createProfile();
    const RED = createRed(profile);
    factory(RED);
    const NodeCtor = RED.registeredTypes.get('color-golc');
    const node = new NodeCtor({
      id: 'color-checkpoint',
      deviceProfile: 'profile-1',
      colorSupport: true,
      scheme: 'rgb',
      tempSupport: false,
      scenes: [],
      alwaysSuccess: false
    });
    await Promise.resolve();

    getStateListener(profile, 'color-checkpoint')({ rgb: 0xff0000 }, { source: 'poll' });
    const outgoing = node.sentMessages.pop();
    assert(Array.isArray(outgoing));
    assert.deepStrictEqual(outgoing[0].payload, { r: 255, g: 0, b: 0 });
    assert.strictEqual(outgoing[0].golcCheckpoint.awaitingConfirmation, true);

    const mismatch = await invokeInput(node, { payload: { r: 0, g: 255, b: 0 } });
    assert(mismatch.error);
    const matched = await invokeInput(node, { payload: { r: 255, g: 0, b: 0 } });
    assert.strictEqual(matched.error, null);
    const confirmed = node.sentMessages.pop();
    assert(Array.isArray(confirmed));
    assert.strictEqual(confirmed[0].golcCheckpoint.confirmed, true);
    assert.deepStrictEqual(confirmed[0].backendResponse, { status: 'ok', state: { rgb: 16711680 } });
  }

  {
    const profile = createProfile({
      async updateState(statePatch) {
        profile.updateStateCalls.push(statePatch);
        throw new Error('TIMEOUT');
      }
    });
    const RED = createRed(profile);
    factory(RED);
    const NodeCtor = RED.registeredTypes.get('color-golc');
    const node = new NodeCtor({
      id: 'color-auto',
      deviceProfile: 'profile-2',
      colorSupport: true,
      scheme: 'rgb',
      tempSupport: false,
      scenes: [],
      alwaysSuccess: true
    });
    await Promise.resolve();

    const rgb = { r: 10, g: 20, b: 30 };
    const result = await invokeInput(node, { payload: rgb });
    assert.strictEqual(result.error, null);
    const messages = node.sentMessages.pop();
    assert(Array.isArray(messages));
    expectAutoResponseMessage(messages[0], rgb, rgb);
  }

  {
    const profile = createProfile();
    const RED = createRed(profile);
    factory(RED);
    const NodeCtor = RED.registeredTypes.get('color-golc');
    const node = new NodeCtor({
      id: 'color-auto-backend',
      deviceProfile: 'profile-3',
      colorSupport: true,
      scheme: 'rgb',
      tempSupport: false,
      scenes: [],
      alwaysSuccess: true
    });
    await Promise.resolve();

    getStateListener(profile, 'color-auto-backend')({ rgb: 0xff0000 }, { source: 'backend' });
    await wait(260);
    assert.deepStrictEqual(profile.updateStateCalls.pop(), { rgb: 16711680 });
  }
}

async function testSensorNode(baseDir) {
  const factory = require(path.join(baseDir, 'nodes', 'sensor-golc.js'));

  {
    const profile = createProfile();
    const RED = createRed(profile);
    factory(RED);
    const NodeCtor = RED.registeredTypes.get('sensor-golc');
    const node = new NodeCtor({ id: 'sensor-success', deviceProfile: 'profile-1', instance: 'temperature', unit: 'unit.temperature.celsius', alwaysSuccess: false });
    await Promise.resolve();

    const result = await invokeInput(node, { payload: 21.37 });
    assert.strictEqual(result.error, null);
    const message = node.sentMessages.pop();
    assert.strictEqual(message.payload, 21.4);
    assert.deepStrictEqual(message.backendResponse, { status: 'ok', state: { temperature: 21.4 } });
    assert.strictEqual(message.golcCheckpoint, undefined, 'sensor-golc should not arm checkpoint');
  }

  {
    const profile = createProfile({
      async updateState(statePatch) {
        profile.updateStateCalls.push(statePatch);
        throw new Error('TIMEOUT');
      }
    });
    const RED = createRed(profile);
    factory(RED);
    const NodeCtor = RED.registeredTypes.get('sensor-golc');
    const node = new NodeCtor({ id: 'sensor-auto', deviceProfile: 'profile-2', instance: 'temperature', unit: 'unit.temperature.celsius', alwaysSuccess: true });
    await Promise.resolve();

    const result = await invokeInput(node, { payload: 22.22 });
    assert.strictEqual(result.error, null);
    expectAutoResponseMessage(node.sentMessages.pop(), 22.2);
  }
}

async function testGolcAuthFallback(baseDir) {
  const factory = require(path.join(baseDir, 'nodes', 'golc-auth.js'));
  const RED = createRed(createProfile());
  factory(RED);
  const NodeCtor = RED.registeredTypes.get('golchomelab-auth');
  const node = new NodeCtor({
    id: 'golc-auth-fallback',
    alwaysSuccess: true,
    credentials: {
      userId: '',
      accessToken: '',
      refreshToken: ''
    }
  });

  const result = await invokeInput(node, {});
  assert.strictEqual(result.error, null);
  const message = node.sentMessages.pop();
  assert.deepStrictEqual(message.payload, { status: 'no_token', userId: '' });
}

async function main() {
  const baseDir = path.join(__dirname, '..');

  await testOnOffNode(baseDir);
  await testToggleNode(baseDir);
  await testRangeNode(baseDir);
  await testModeNode(baseDir);
  await testEventNode(baseDir);
  await testColorNode(baseDir);
  await testSensorNode(baseDir);
  await testGolcAuthFallback(baseDir);

  console.log('PASS on-off-golc: checkpoint + auto-response');
  console.log('PASS toggle-golc: checkpoint + auto-response');
  console.log('PASS range-golc: checkpoint + auto-response');
  console.log('PASS mode-golc: checkpoint + auto-response');
  console.log('PASS event-golc: checkpoint + auto-response');
  console.log('PASS color-golc: checkpoint + auto-response');
  console.log('PASS sensor-golc: auto-response only (checkpoint not applicable)');
  console.log('PASS golchomelab-auth: fallback alwaysSuccess');
  console.log('DONE audit: alice-device, alice-service, device-profile-golc, golc-auth-easy, golc-auth-simple, golchomelab-virtual-device, qr-golc, video-golc do not implement checkpoint/Авто-ответ Алисе logic.');
}

main().catch((error) => {
  console.error('FAIL', error && error.stack ? error.stack : error);
  process.exitCode = 1;
});