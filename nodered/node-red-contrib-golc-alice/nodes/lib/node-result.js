function normalizeBackendResult(response, fallbackBody) {
  const safeResponse = response && typeof response === 'object' ? response : {};

  return {
    statusCode: safeResponse.status || safeResponse.statusCode || 200,
    backendResponse: safeResponse.data || safeResponse.body || fallbackBody || {}
  };
}

function attachAliceAutoResponse(message, options) {
  const settings = options && typeof options === 'object' ? options : {};

  if (!message || typeof message !== 'object') {
    return message;
  }

  if (Object.prototype.hasOwnProperty.call(settings, 'payload')) {
    message.payload = settings.payload;
  }

  if (Object.prototype.hasOwnProperty.call(settings, 'commandValue')) {
    message.commandValue = settings.commandValue;
  }

  if (Object.prototype.hasOwnProperty.call(settings, 'relative')) {
    message.relative = settings.relative;
  }

  message.backendResponse = { status: 'ok', source: 'auto-response' };
  message.aliceResponse = { status: 'ok' };
  message.statusCode = 200;

  return message;
}

module.exports = {
  normalizeBackendResult,
  attachAliceAutoResponse
};