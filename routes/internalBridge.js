const express = require('express');
const http = require('http');
const https = require('https');

const router = express.Router();

function getInternalProxyBaseUrl() {
  return String(process.env.INTERNAL_PROXY_TARGET_URL || '').trim().replace(/\/$/, '');
}

function serializeRequestBody(req) {
  if (['GET', 'HEAD'].includes(String(req.method || '').toUpperCase())) {
    return null;
  }

  if (Buffer.isBuffer(req.body)) {
    return req.body;
  }

  if (typeof req.body === 'string') {
    return Buffer.from(req.body, 'utf8');
  }

  if (req.body && typeof req.body === 'object') {
    return Buffer.from(JSON.stringify(req.body), 'utf8');
  }

  return null;
}

router.use((req, res) => {
  const proxyBaseUrl = getInternalProxyBaseUrl();

  if (!proxyBaseUrl) {
    return res.status(503).json({
      error: 'ServiceUnavailable',
      message: 'INTERNAL_PROXY_TARGET_URL is not configured'
    });
  }

  let target;
  try {
    target = new URL(`${proxyBaseUrl}${req.originalUrl}`);
  } catch (error) {
    return res.status(500).json({
      error: 'ProxyConfigurationError',
      message: error.message || 'invalid_internal_proxy_target'
    });
  }

  const transport = target.protocol === 'https:' ? https : http;
  const payload = serializeRequestBody(req);
  const headers = {
    ...req.headers,
    host: target.host,
    'x-forwarded-host': req.headers.host || '',
    'x-forwarded-proto': req.headers['x-forwarded-proto'] || req.protocol || 'http'
  };

  if (payload) {
    headers['content-length'] = Buffer.byteLength(payload);
    headers['content-type'] = headers['content-type'] || 'application/json';
  } else {
    delete headers['content-length'];
  }

  const proxyRequest = transport.request(
    {
      protocol: target.protocol,
      hostname: target.hostname,
      port: target.port || (target.protocol === 'https:' ? 443 : 80),
      method: req.method,
      path: `${target.pathname}${target.search || ''}`,
      headers
    },
    (proxyResponse) => {
      res.status(proxyResponse.statusCode || 502);

      Object.entries(proxyResponse.headers || {}).forEach(([header, value]) => {
        if (typeof value !== 'undefined') {
          res.setHeader(header, value);
        }
      });

      proxyResponse.pipe(res);
    }
  );

  proxyRequest.on('error', (error) => {
    console.error('internalBridge proxy error:', error.message);

    if (!res.headersSent) {
      res.status(502).json({
        error: 'BadGateway',
        message: error.message || 'internal_proxy_failed'
      });
    }
  });

  if (payload) {
    proxyRequest.write(payload);
  }

  proxyRequest.end();
});

module.exports = router;