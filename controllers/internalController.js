const deviceService = require('../services/deviceService');
const { getConfiguredTokens } = require('../config/universalConfig');

function resolveOwnerId(req) {
  return String(
    (req.headers && (req.headers['x-owner-id'] || req.headers['x-user-id']))
    || ''
  ).trim();
}

function getInternalToken(req) {
  return req.headers['x-internal-token'] || req.headers['X-Internal-Token'];
}

function isInternalAuthorized(req) {
  const allowedTokens = getConfiguredTokens(process.env.INTERNAL_TOKEN, process.env.INTERNAL_AUTH_TOKEN);
  const receivedToken = String(getInternalToken(req) || '').trim();
  if (allowedTokens.size < 1) {
    return false;
  }
  return allowedTokens.has(receivedToken);
}

exports.ensureInternalAuth = (req, res, next) => {
  const allowedTokens = getConfiguredTokens(process.env.INTERNAL_TOKEN, process.env.INTERNAL_AUTH_TOKEN);
  if (allowedTokens.size < 1) {
    return res.status(503).json({ error: 'ServerNotConfigured', message: 'INTERNAL_TOKEN is not configured' });
  }
  if (!isInternalAuthorized(req)) {
    return res.status(401).json({ error: 'Unauthorized', message: 'Invalid internal token' });
  }
  return next();
};

exports.getStates = (req, res) => {
  const requestId = req.requestId;
  const ownerId = resolveOwnerId(req);
  const ids = req.query.ids ? String(req.query.ids).split(',').map(x => x.trim()).filter(Boolean) : [];
  const snapshot = deviceService.getStateSnapshot(ids, ownerId);
  res.status(200).json({ request_id: requestId, payload: { devices: snapshot } });
};

exports.updateSingleState = (req, res) => {
  const requestId = req.requestId;
  const ownerId = resolveOwnerId(req);
  const id = req.params.id;
  const statePatch = (req.body && req.body.state) || req.body || {};
  const updated = deviceService.updateDeviceState(id, statePatch, ownerId);

  if (!updated) {
    return res.status(404).json({ request_id: requestId, error: 'DEVICE_NOT_FOUND', message: 'Device not found' });
  }

  return res.status(200).json({ request_id: requestId, payload: updated });
};

exports.updateBulkStates = (req, res) => {
  const requestId = req.requestId;
  const ownerId = resolveOwnerId(req);
  const devices = (req.body && req.body.devices) || [];

  if (!Array.isArray(devices)) {
    return res.status(400).json({ request_id: requestId, error: 'INVALID_BODY', message: 'devices must be an array' });
  }

  const result = devices.map(item => {
    const id = item && item.id;
    const statePatch = (item && item.state) || {};
    const updated = deviceService.updateDeviceState(id, statePatch, ownerId);
    if (!updated) {
      return { id, error_code: 'DEVICE_NOT_FOUND', error_message: 'Device not found' };
    }
    return updated;
  });

  return res.status(200).json({ request_id: requestId, payload: { devices: result } });
};

exports.pullPendingActions = (req, res) => {
  const requestId = req.requestId;
  const ownerId = resolveOwnerId(req);
  const id = req.params.id;
  const actions = deviceService.pullPendingActions(id, ownerId);
  return res.status(200).json({ request_id: requestId, payload: { id, actions } });
};

exports.registerDevices = (req, res) => {
  const requestId = req.requestId;
  const ownerId = resolveOwnerId(req);
  const devices = (req.body && req.body.devices) || [];

  if (!Array.isArray(devices)) {
    return res.status(400).json({ request_id: requestId, error: 'INVALID_BODY', message: 'devices must be an array' });
  }

  const result = deviceService.registerVirtualDevices(devices, {
    ip: req.ip,
    remoteAddress: req.socket && req.socket.remoteAddress,
    headers: req.headers || {}
  }, ownerId);
  return res.status(200).json({ request_id: requestId, payload: { devices: result } });
};

exports.listRegisteredDevices = (req, res) => {
  const requestId = req.requestId;
  const ownerId = resolveOwnerId(req);
  const devices = deviceService.listVirtualDevices(ownerId);
  return res.status(200).json({ request_id: requestId, payload: { devices } });
};

exports.deleteRegisteredDevice = (req, res) => {
  const requestId = req.requestId;
  const ownerId = resolveOwnerId(req);
  const id = req.params.id;
  const removed = deviceService.deleteVirtualDevice(id, ownerId);

  if (!removed) {
    return res.status(404).json({ request_id: requestId, error: 'DEVICE_NOT_FOUND', message: 'Device not found' });
  }

  return res.status(200).json({ request_id: requestId, payload: { id, status: 'deleted' } });
};
