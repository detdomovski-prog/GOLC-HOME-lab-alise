const assert = require('assert');
const path = require('path');

function createFakeNodeBase() {
  const handlers = new Map();
  const statuses = [];
  const sentMessages = [];

  return {
    handlers,
    statuses,
    sentMessages,
    on(eventName, handler) {
      handlers.set(eventName, handler);
    },
    send(message) {
      sentMessages.push(message);
    },
    status(value) {
      statuses.push(value);
    }
  };
}

function createRed() {
  const registeredTypes = new Map();

  return {
    nodes: {
      createNode(node) {
        Object.assign(node, createFakeNodeBase());
      },
      registerType(name, ctor) {
        registeredTypes.set(name, ctor);
      }
    },
    registeredTypes
  };
}

async function main() {
  const baseDir = path.resolve(__dirname, '..');
  const factory = require(path.join(baseDir, 'nodes', 'auto-response-golc.js'));
  const RED = createRed();
  factory(RED);

  const NodeCtor = RED.registeredTypes.get('auto-response-golc');
  assert(NodeCtor, 'auto-response-golc should register itself');

  const node = new NodeCtor({});
  const inputHandler = node.handlers.get('input');
  assert(inputHandler, 'input handler must exist');

  let doneCalled = false;
  inputHandler(
    {
      payload: true,
      deviceId: 'dev-a'
    },
    (messages) => {
      node.sentMessages.push(messages);
    },
    () => {
      doneCalled = true;
    }
  );

  await new Promise((resolve) => setTimeout(resolve, 180));
  assert.strictEqual(node.sentMessages.length, 0, 'no checkpoint should not emit messages');
  assert.strictEqual(doneCalled, true, 'done should be called for bypass case');

  doneCalled = false;
  inputHandler(
    {
      golcCheckpoint: { awaitingConfirmation: true },
      commandValue: false,
      payload: true,
      deviceId: 'dev-b',
      transportSource: 'poll'
    },
    (messages) => {
      node.sentMessages.push(messages);
    },
    () => {
      doneCalled = true;
    }
  );

  await new Promise((resolve) => setTimeout(resolve, 180));

  assert.strictEqual(node.sentMessages.length, 1, 'checkpoint case should emit exactly once');
  assert.strictEqual(doneCalled, true, 'done should be called for checkpoint case');

  const [commandMessage, feedbackMessage] = node.sentMessages[0];
  assert.deepStrictEqual(commandMessage, {
    topic: 'virtual-device-command',
    payload: false,
    deviceId: 'dev-b',
    source: 'virtual-device',
    transportSource: 'poll'
  });
  assert.deepStrictEqual(feedbackMessage, {
    topic: 'virtual-device-feedback',
    payload: false,
    deviceId: 'dev-b',
    source: 'device-feedback',
    transportSource: 'poll'
  });

  console.log('auto-response-golc test passed');
}

main().catch((error) => {
  console.error(error.stack || String(error));
  process.exit(1);
});