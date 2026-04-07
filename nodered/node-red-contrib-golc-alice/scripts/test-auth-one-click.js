const assert = require('assert');
const fs = require('fs');
const path = require('path');

function read(relativePath) {
  return fs.readFileSync(path.join(__dirname, '..', relativePath), 'utf8');
}

function main() {
  const userProfileHtml = read(path.join('nodes', 'user-profile-golc.html'));
  const authEasyHtml = read(path.join('nodes', 'golc-auth-easy.html'));
  const authEasyJs = read(path.join('nodes', 'golc-auth-easy.js'));

  assert(userProfileHtml.includes('startAutoFinishPolling()'), 'user-profile-golc should start automatic finish polling');
  assert(userProfileHtml.includes("window.open(verificationUrl, '_blank');"), 'user-profile-golc should auto-open Yandex auth URL');
  assert(userProfileHtml.includes('Данные подтянулись автоматически'), 'user-profile-golc should announce automatic data pull');

  assert(authEasyHtml.includes('startAutoFinishPolling()'), 'golc-auth-easy should start automatic finish polling');
  assert(authEasyHtml.includes("window.open(verificationUrl, '_blank');"), 'golc-auth-easy should auto-open Yandex auth URL');
  assert(authEasyHtml.includes('сама подтягивает токен и User ID'), 'golc-auth-easy help should describe automatic pull');

  assert(authEasyJs.includes("hint: 'Открой Яндекс, авторизуйся и затем нажми Submit. Код можно не вставлять.'"), 'backend auth flow should still support no-code backend pull');

  console.log('auth one-click regression test passed');
}

try {
  main();
} catch (error) {
  console.error(error && error.stack ? error.stack : error);
  process.exit(1);
}