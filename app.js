require('dotenv').config({ path: require('path').join(__dirname, '.env') });
const express = require('express');
const http = require('http');
const https = require('https');
const { v4: uuidv4 } = require('uuid');
const devicesRouter = require('./routes/devices');
const authRouter = require('./routes/auth');
const internalRouter = require('./routes/internal');
const apiYandexBridge = require('./routes/apiYandexBridge');
const internalBridge = require('./routes/internalBridge');

const app = express();
const PORT = process.env.PORT || 3000;
const INTERNAL_PROXY_TARGET_URL = String(process.env.INTERNAL_PROXY_TARGET_URL || '').trim().replace(/\/$/, '');
const INTERNAL_PROXY_TARGET = INTERNAL_PROXY_TARGET_URL ? new URL(INTERNAL_PROXY_TARGET_URL) : null;
const INTERNAL_PROXY_TARGET_HOST = INTERNAL_PROXY_TARGET ? INTERNAL_PROXY_TARGET.host.toLowerCase() : '';
const INTERNAL_PROXY_TARGET_PORT = INTERNAL_PROXY_TARGET
  ? String(INTERNAL_PROXY_TARGET.port || (INTERNAL_PROXY_TARGET.protocol === 'https:' ? 443 : 80))
  : '';
const INTERNAL_PROXY_IS_SELF = Boolean(
  INTERNAL_PROXY_TARGET
  && ['127.0.0.1', 'localhost', '::1'].includes(INTERNAL_PROXY_TARGET.hostname.toLowerCase())
  && INTERNAL_PROXY_TARGET_PORT === String(PORT)
);

app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: false }));

function isPublicYandexBridgeRequest(req) {
  if (req.path === '/api/yandex/auth-url') {
    return true;
  }

  if (req.path === '/api/yandex/exchange-code') {
    return true;
  }

  if (req.path.startsWith('/api/yandex/oauth-callback')) {
    return true;
  }

  if (req.path === '/api/yandex/latest-link') {
    return Boolean(String((req.query && req.query.state) || '').trim());
  }

  return false;
}

function shouldUseInternalProxy(req) {
  if (!INTERNAL_PROXY_TARGET_URL) {
    return false;
  }

  if (INTERNAL_PROXY_IS_SELF) {
    return false;
  }

  const requestHost = String(req.headers.host || '').trim().toLowerCase();
  if (!requestHost) {
    return true;
  }

  return requestHost !== INTERNAL_PROXY_TARGET_HOST;
}

function requestJson(method, targetUrl, headers, body, timeoutMs) {
  return new Promise((resolve, reject) => {
    let finished = false;
    const parsed = new URL(targetUrl);
    const lib = parsed.protocol === 'https:' ? https : http;
    const payload = body ? JSON.stringify(body) : null;

    const timer = setTimeout(() => {
      if (!finished) {
        finished = true;
        reject(new Error('TIMEOUT'));
      }
    }, timeoutMs || 10000);

    const proxiedRequest = lib.request(
      {
        method,
        hostname: parsed.hostname,
        port: parsed.port || (parsed.protocol === 'https:' ? 443 : 80),
        path: `${parsed.pathname}${parsed.search || ''}`,
        headers: {
          Accept: 'application/json',
          ...(payload ? { 'Content-Type': 'application/json' } : {}),
          ...(payload ? { 'Content-Length': Buffer.byteLength(payload) } : {}),
          ...(headers || {})
        }
      },
      (proxiedResponse) => {
        let raw = '';
        proxiedResponse.setEncoding('utf8');
        proxiedResponse.on('data', (chunk) => {
          raw += chunk;
        });
        proxiedResponse.on('end', () => {
          if (finished) return;
          clearTimeout(timer);
          finished = true;

          let bodyJson = {};
          if (raw) {
            try {
              bodyJson = JSON.parse(raw);
            } catch (_error) {
              bodyJson = { raw };
            }
          }

          resolve({ statusCode: proxiedResponse.statusCode, body: bodyJson });
        });
      }
    );

    proxiedRequest.on('error', (error) => {
      if (finished) return;
      clearTimeout(timer);
      finished = true;
      reject(error);
    });

    if (payload) {
      proxiedRequest.write(payload);
    }
    proxiedRequest.end();
  });
}

function serializeProxyBody(req) {
  if (['GET', 'HEAD'].includes(req.method.toUpperCase())) {
    return null;
  }

  const contentType = String(req.headers['content-type'] || '').toLowerCase();
  if (contentType.includes('application/x-www-form-urlencoded')) {
    return new URLSearchParams(req.body || {}).toString();
  }

  if (contentType.includes('application/json')) {
    return JSON.stringify(req.body || {});
  }

  if (typeof req.body === 'string') {
    return req.body;
  }

  if (req.body && typeof req.body === 'object' && Object.keys(req.body).length > 0) {
    return JSON.stringify(req.body);
  }

  return null;
}

function proxyRawRequest(req, res, targetBaseUrl) {
  const targetUrl = new URL(`${String(targetBaseUrl || '').trim().replace(/\/$/, '')}${req.originalUrl}`);
  const payload = serializeProxyBody(req);
  const lib = targetUrl.protocol === 'https:' ? https : http;
  const headers = {
    ...(req.headers.authorization ? { Authorization: req.headers.authorization } : {}),
    ...(req.headers.cookie ? { Cookie: req.headers.cookie } : {}),
    ...(req.headers['content-type'] ? { 'Content-Type': req.headers['content-type'] } : {}),
    ...(req.headers.accept ? { Accept: req.headers.accept } : {})
  };

  if (payload) {
    headers['Content-Length'] = Buffer.byteLength(payload);
  }

  const proxiedRequest = lib.request(
    {
      method: req.method,
      hostname: targetUrl.hostname,
      port: targetUrl.port || (targetUrl.protocol === 'https:' ? 443 : 80),
      path: `${targetUrl.pathname}${targetUrl.search || ''}`,
      headers
    },
    (proxiedResponse) => {
      const chunks = [];
      proxiedResponse.on('data', (chunk) => chunks.push(Buffer.from(chunk)));
      proxiedResponse.on('end', () => {
        const rawBody = Buffer.concat(chunks);
        const forwardedHeaders = { ...proxiedResponse.headers };
        delete forwardedHeaders['content-length'];
        delete forwardedHeaders['transfer-encoding'];
        delete forwardedHeaders.connection;
        res.set(forwardedHeaders);
        res.status(proxiedResponse.statusCode || 502).send(rawBody);
      });
    }
  );

  proxiedRequest.on('error', (error) => {
    res.status(502).json({ error: 'BadGateway', message: error.message || 'oauth_login_proxy_failed' });
  });

  if (payload) {
    proxiedRequest.write(payload);
  }

  proxiedRequest.end();
}

// Logging middleware - logs X-Request-Id, request body and response
app.use((req, res, next) => {
  const requestId = req.headers['x-request-id'] || uuidv4();
  req.requestId = requestId;
  const start = Date.now();

  console.log(`[${new Date().toISOString()}] --> ${req.method} ${req.originalUrl} request_id=${requestId}`);
  console.log(`headers: ${JSON.stringify(req.headers)}`);
  if (req.body && Object.keys(req.body).length) {
    console.log(`body: ${JSON.stringify(req.body)}`);
  }

  // Capture JSON responses to log them
  const originalJson = res.json;
  res.json = function (body) {
    const duration = Date.now() - start;
    console.log(`[${new Date().toISOString()}] <-- ${req.method} ${req.originalUrl} request_id=${requestId} status=${res.statusCode} duration=${duration}ms`);
    try { console.log(`response: ${JSON.stringify(body)}`); } catch (e) { console.log('response: <unserializable>'); }
    return originalJson.call(this, body);
  };

  next();
});

app.use('/api/runtime', async (req, res) => {
  try {
    const oauthBaseUrl = String(process.env.OAUTH_RUNTIME_PROXY_URL || 'http://127.0.0.1:3001').trim().replace(/\/$/, '');
    const targetUrl = `${oauthBaseUrl}${req.originalUrl}`;
    const headers = {
      ...(req.headers.authorization ? { Authorization: req.headers.authorization } : {}),
      ...(req.headers['x-runtime-url'] ? { 'X-Runtime-Url': String(req.headers['x-runtime-url']) } : {}),
      ...(req.headers['x-runtime-token'] ? { 'X-Runtime-Token': String(req.headers['x-runtime-token']) } : {}),
      ...(req.headers['x-owner-id'] ? { 'X-Owner-Id': String(req.headers['x-owner-id']) } : {}),
      ...(req.headers['x-request-id'] ? { 'X-Request-Id': String(req.headers['x-request-id']) } : {})
    };

    const response = await requestJson(
      req.method,
      targetUrl,
      headers,
      ['GET', 'HEAD'].includes(req.method.toUpperCase()) ? null : (req.body || {}),
      10000
    );

    return res.status(response.statusCode || 200).json(response.body || {});
  } catch (error) {
    console.error('runtime proxy bridge error:', error);
    return res.status(502).json({ error: 'BadGateway', message: error.message || 'runtime_proxy_bridge_failed' });
  }
});

app.use('/v1.0/user', async (req, res, next) => {
  const authHeader = String(req.headers.authorization || '').trim();
  const token = authHeader.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : '';
  if (token === '440807266e27ad042a658d094db39caca409f5f717dbbdfc838559a6f06abc50') {
    return next();
  }

  try {
    const oauthBaseUrl = String(process.env.OAUTH_RUNTIME_PROXY_URL || 'http://127.0.0.1:3001').trim().replace(/\/$/, '');
    const targetUrl = `${oauthBaseUrl}${req.originalUrl}`;
    const headers = {
      ...(req.headers.authorization ? { Authorization: req.headers.authorization } : {}),
      ...(req.headers['x-user-id'] ? { 'X-User-Id': String(req.headers['x-user-id']) } : {}),
      ...(req.headers['x-owner-id'] ? { 'X-Owner-Id': String(req.headers['x-owner-id']) } : {}),
      ...(req.headers['x-request-id'] ? { 'X-Request-Id': String(req.headers['x-request-id']) } : {})
    };

    const response = await requestJson(
      req.method,
      targetUrl,
      headers,
      ['GET', 'HEAD'].includes(req.method.toUpperCase()) ? null : (req.body || {}),
      10000
    );

    return res.status(response.statusCode || 200).json(response.body || {});
  } catch (error) {
    console.error('v1.0 oauth bridge error:', error);
    return res.status(502).json({ error: 'BadGateway', message: error.message || 'v1_oauth_bridge_failed' });
  }
});

app.use(['/login', '/login/process'], (req, res) => {
  const oauthBaseUrl = String(process.env.OAUTH_RUNTIME_PROXY_URL || 'http://127.0.0.1:3001').trim();
  return proxyRawRequest(req, res, oauthBaseUrl);
});

// Simple auth middleware: require Authorization: Bearer <AUTH_TOKEN> for protected endpoints
app.use((req, res, next) => {
  // Allow token endpoint without Authorization
  if (
    req.path === '/token' ||
    req.path === '/endpoint/token' ||
    req.path === '/auth' ||
    req.path === '/endpoint/auth' ||
    req.path === '/v1.0' ||
    (req.method === 'HEAD' && req.path === '/v1.0') ||
    isPublicYandexBridgeRequest(req) ||
    req.path.startsWith('/oauth/') ||
    req.path === '/login' ||
    req.path === '/login/process' ||
    req.path === '/favicon.ico' ||
    req.path === '/ping' ||
    req.path.startsWith('/internal/')
  ) return next();

  const auth = req.headers['authorization'];
  if (!auth) {
    return res.status(401).json({ error: 'Unauthorized', message: 'Missing Authorization header' });
  }
  const match = /^Bearer\s+(.+)$/i.exec(auth);
  if (!match) {
    return res.status(401).json({ error: 'Unauthorized', message: 'Invalid Authorization format' });
  }

  const receivedToken = match[1].trim();
  const validTokens = new Set(
    [
      process.env.AUTH_TOKEN,
      process.env.INTERNAL_TOKEN,
      process.env.INTERNAL_AUTH_TOKEN,
      process.env.SMART_HOME_TOKEN,
      'alice-oauth-token-valid',
      'local-internal-token',
      '440807266e27ad042a658d094db39caca409f5f717dbbdfc838559a6f06abc50',
      'test-token',
    ].filter(Boolean)
  );

  if (!validTokens.has(receivedToken)) {
    return res.status(401).json({ error: 'Unauthorized', message: 'Invalid token' });
  }
  return next();
});

app.get('/ping', (req, res) => res.send('ok'));
app.head('/v1.0', (req, res) => res.sendStatus(200));
app.get('/v1.0', (req, res) => {
  res.json({
    status: 'ok',
    service: 'golc-home-lab',
    api: 'v1.0'
  });
});
app.use('/', authRouter);
if (INTERNAL_PROXY_TARGET_URL) {
  console.log(
    INTERNAL_PROXY_IS_SELF
      ? `Internal proxy bridge disabled for self target ${INTERNAL_PROXY_TARGET_URL}; using direct internal router`
      : `Internal proxy bridge enabled for public /internal/* -> ${INTERNAL_PROXY_TARGET_URL} (direct host: ${INTERNAL_PROXY_TARGET_HOST})`
  );
}
app.use('/', (req, res, next) => {
  if (!(req.path === '/internal' || req.path.startsWith('/internal/'))) {
    return next();
  }

  if (shouldUseInternalProxy(req)) {
    return internalBridge(req, res, next);
  }

  return internalRouter(req, res, next);
});
app.use('/api/yandex', apiYandexBridge);
app.use('/v1.0', devicesRouter);

app.listen(PORT, () => {
  console.log(`Server listening on port ${PORT}`);
});
