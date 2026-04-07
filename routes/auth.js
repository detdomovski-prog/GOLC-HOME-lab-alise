const express = require('express');
const router = express.Router();

function getIssuedToken() {
  return process.env.AUTH_TOKEN || 'alice-oauth-token-valid';
}

function getAllowedTokens() {
  return new Set([
    process.env.AUTH_TOKEN,
    'alice-oauth-token-valid',
    'test-token'
  ].filter(Boolean));
}

function handleAuthorize(req, res) {
  const redirectUri = req.query.redirect_uri;
  const state = req.query.state;

  if (!redirectUri) {
    return res.status(400).json({ error: 'invalid_request', message: 'Missing redirect_uri' });
  }

  const code = 'test-code';
  const redirectUrl = new URL(redirectUri);
  redirectUrl.searchParams.set('code', code);
  if (state) redirectUrl.searchParams.set('state', state);

  return res.redirect(redirectUrl.toString());
}

// Simple token endpoint - returns a test token for use in Authorization header
router.get('/auth', handleAuthorize);
router.get('/endpoint/auth', handleAuthorize);
router.get('/oauth/authorize', handleAuthorize);

router.post('/token', (req, res) => {
  // In a real implementation this would validate client credentials
  const token = getIssuedToken();

  res.json({
    access_token: token,
    token_type: 'bearer',
    expires_in: 31536000,
    refresh_token: token,
  });
});

router.post('/endpoint/token', (req, res) => {
  const token = getIssuedToken();

  res.json({
    access_token: token,
    token_type: 'bearer',
    expires_in: 31536000,
    refresh_token: token,
  });
});

router.post('/oauth/token', (req, res) => {
  const token = getIssuedToken();

  res.json({
    access_token: token,
    token_type: 'bearer',
    expires_in: 31536000,
    refresh_token: token,
  });
});

router.get('/oauth/userinfo', (req, res) => {
  const auth = String(req.headers.authorization || '').trim();
  const match = /^Bearer\s+(.+)$/i.exec(auth);
  if (!match) {
    return res.status(401).json({ error: 'unauthorized' });
  }

  const token = match[1].trim();
  if (!getAllowedTokens().has(token)) {
    return res.status(401).json({ error: 'invalid_token' });
  }

  return res.json({
    id: 'user123',
    username: 'admin',
    email: 'admin@golc.kz'
  });
});

module.exports = router;
