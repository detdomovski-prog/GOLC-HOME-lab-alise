const deviceService = require('../services/deviceService');

function resolveOwnerId(req) {
  return String(
    (req.headers && (req.headers['x-owner-id'] || req.headers['x-user-id']))
    || req.user_id
    || ''
  ).trim();
}

// GET /v1.0/user/devices
exports.getDevices = (req, res) => {
  const requestId = req.requestId;
  const ownerId = resolveOwnerId(req);
  const devices = deviceService.getDevicesList(ownerId);
  res.status(200).json({ request_id: requestId, payload: { user_id: ownerId || 'test-user', devices } });
};

// POST /v1.0/user/devices/query
exports.queryDevices = (req, res) => {
  const requestId = req.requestId;
  const ownerId = resolveOwnerId(req);
  const body = req.body || {};
  const devicesArray = (body.payload && body.payload.devices) || body.devices || [];
  const ids = devicesArray.map(d => d.id);
  const states = deviceService.queryDevices(ids, ownerId);
  res.status(200).json({ request_id: requestId, payload: { devices: states } });
};

// POST /v1.0/user/devices/action
exports.actionDevices = async (req, res) => {
  const requestId = req.requestId;
  const ownerId = resolveOwnerId(req);
  const body = req.body || {};
  // expected body contains actions in typical Yandex payload structure
  // We'll apply actions and return action_result for each capability and device
  const results = await deviceService.applyActions(body, ownerId);
  res.status(200).json({ request_id: requestId, payload: { devices: results } });
};

// POST /v1.0/user/unlink
exports.unlinkUser = (req, res) => {
  const requestId = req.requestId;
  const ownerId = resolveOwnerId(req);
  const removedDeviceIds = deviceService.deleteVirtualDevicesByOwner(ownerId);

  console.log(`[devices] unlink cleanup: owner=${ownerId || 'unknown'} removed=${removedDeviceIds.length} ids=${removedDeviceIds.join(',')}`);
  res.status(200).json({ request_id: requestId });
};
