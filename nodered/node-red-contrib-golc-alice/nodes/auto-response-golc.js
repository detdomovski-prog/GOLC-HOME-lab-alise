const { resolveAutoResponseDelayMs } = require('./lib/auto-response-config');

module.exports = function (RED) {
  function AutoResponseGolcNode(config) {
    RED.nodes.createNode(this, config);
    const node = this;
    node.responseDelayMs = resolveAutoResponseDelayMs(config.responseDelayMs);

    node.on('input', function (msg, send, done) {
      const sender = send || node.send.bind(node);
      const checkpoint = msg && msg.golcCheckpoint;

      if (!checkpoint || !checkpoint.awaitingConfirmation) {
        if (done) {
          done();
        }
        return;
      }

      const desired = msg.commandValue !== undefined ? msg.commandValue : msg.payload;
      const deviceId = msg.deviceId;
      const transportSource = msg.transportSource || msg.source || 'backend';

      node.status({
        fill: 'green',
        shape: 'dot',
        text: 'авто-ответ'
      });

      setTimeout(() => {
        sender([
          {
            topic: 'virtual-device-command',
            payload: desired,
            deviceId,
            source: 'virtual-device',
            transportSource
          },
          {
            topic: 'virtual-device-feedback',
            payload: desired,
            deviceId,
            source: 'device-feedback',
            transportSource
          }
        ]);

        if (done) {
          done();
        }
      }, node.responseDelayMs);
    });

    node.on('close', function () {
      node.status({});
    });
  }

  RED.nodes.registerType('auto-response-golc', AutoResponseGolcNode);
};