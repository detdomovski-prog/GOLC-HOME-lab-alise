const path = require('path');

const projectRoot = path.resolve(__dirname, '..', '..');

module.exports = {
  apps: [
    {
      name: 'yandex-home',
      script: path.join(projectRoot, 'bootstrap-yandex-home.js'),
      cwd: projectRoot,
      exec_mode: 'fork',
      instances: 1,
      autorestart: true,
      watch: false,
      merge_logs: true,
      time: true
    },
    {
      name: 'golc-oauth',
      script: path.join(projectRoot, 'backend', 'oauth', 'bootstrap-oauth.js'),
      cwd: path.join(projectRoot, 'backend', 'oauth'),
      exec_mode: 'fork',
      instances: 1,
      autorestart: true,
      watch: false,
      merge_logs: true,
      time: true
    },
    {
      name: 'golc-nodered-api',
      script: path.join(projectRoot, 'backend', 'nodered-api', 'bootstrap-nodered-api.js'),
      cwd: path.join(projectRoot, 'backend', 'nodered-api'),
      exec_mode: 'fork',
      instances: 1,
      autorestart: true,
      watch: false,
      merge_logs: true,
      time: true
    }
  ]
};