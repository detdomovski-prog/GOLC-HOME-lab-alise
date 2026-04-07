const assert = require('assert');
const fs = require('fs');
const path = require('path');

function read(relativePath) {
  return fs.readFileSync(path.join(__dirname, '..', relativePath), 'utf8');
}

function createFakeNodeBase() {
  const handlers = new Map();

  return {
    handlers,
    on(eventName, handler) {
      handlers.set(eventName, handler);
    },
    status() {},
    warn() {},
    error() {},
    log() {},
    debug() {}
  };
}

function createRed() {
  const registeredTypes = new Map();

  return {
    httpNode: {
      post() {}
    },
    nodes: {
      createNode(node, config) {
        Object.assign(node, createFakeNodeBase());
        node.id = config.id || 'device-profile-test-node';
      },
      getNode() {
        return null;
      },
      registerType(name, ctor) {
        registeredTypes.set(name, ctor);
      }
    },
    registeredTypes
  };
}

async function closeNode(node) {
  const closeHandler = node.handlers.get('close');
  if (!closeHandler) {
    return;
  }

  await new Promise((resolve) => {
    closeHandler(false, resolve);
  });
}

async function main() {
  const deviceProfileHtml = read(path.join('nodes', 'device-profile-golc.html'));
  const deviceProfileJs = read(path.join('nodes', 'device-profile-golc.js'));
  assert(deviceProfileHtml.includes("deviceId:          { value: '' }"), 'device-profile-golc should persist a hidden deviceId field');
  assert(deviceProfileHtml.includes('id="node-config-input-deviceId"'), 'device-profile-golc template should contain hidden deviceId input');
  assert(deviceProfileHtml.includes('oneditsave: function ()'), 'device-profile-golc should initialize deviceId during save');
  assert(deviceProfileHtml.includes('golcBuildLegacyDeviceId('), 'device-profile-golc should preserve legacy id on first save');
  assert(deviceProfileJs.includes('scheduleInitialDefinitionSync'), 'device-profile-golc should schedule an early definition sync after deploy');
  assert(deviceProfileJs.includes('[500, 1500, 4000]'), 'device-profile-golc should retry early definition sync before keepalive');

  const factory = require(path.join(__dirname, '..', 'nodes', 'device-profile-golc.js'));
  const RED = createRed();
  factory(RED);

  const DeviceProfileGolcNode = RED.registeredTypes.get('device-profile-golc');
  assert(DeviceProfileGolcNode, 'device-profile-golc type should be registered');

  const node = new DeviceProfileGolcNode({
    id: 'device-profile-test-node',
    deviceId: 'zal_torsher',
    deviceName: 'Торшер',
    deviceRoom: 'Зал',
    deviceType: 'devices.types.light.lamp'
  });

  assert.strictEqual(node.getDeviceId(), 'zal_torsher', 'saved deviceId should be used as stable identifier');

  node.deviceRoom = 'Кухня';
  assert.strictEqual(node.getDeviceId(), 'zal_torsher', 'changing room should not change stable deviceId');

  await closeNode(node);

  console.log('device room reassignment regression test passed');
}

main().catch((error) => {
  console.error(error && error.stack ? error.stack : error);
  process.exit(1);
});