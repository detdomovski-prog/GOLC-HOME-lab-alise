const express = require('express');
const http = require('http');

const router = express.Router();

router.use((req, res) => {
  const options = {
    hostname: '127.0.0.1',
    port: 3001,
    path: `/api/yandex${req.url}`,
    method: req.method,
    headers: {
      ...req.headers,
      host: '127.0.0.1:3001'
    }
  };

  const proxyReq = http.request(options, (proxyRes) => {
    res.status(proxyRes.statusCode || 502);

    Object.entries(proxyRes.headers).forEach(([header, value]) => {
      if (value !== undefined) {
        res.setHeader(header, value);
      }
    });

    proxyRes.pipe(res);
  });

  proxyReq.on('error', (error) => {
    console.error('apiYandexBridge proxy error:', error.message);

    if (!res.headersSent) {
      res.status(503).json({
        error: 'Service Unavailable',
        message: 'OAuth service is not available'
      });
    }
  });

  req.pipe(proxyReq);
});

module.exports = router;
