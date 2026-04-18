const path = require('path');

const projectRoot = path.resolve(__dirname, '..', '..');

require('dotenv').config({ path: path.join(projectRoot, '.env') });
require('dotenv').config({ path: path.join(__dirname, '.env') });

process.env.SMART_HOME_URL = process.env.SMART_HOME_URL || process.env.AUTH_BACKEND_URL || 'http://127.0.0.1:3000';
process.env.SMART_HOME_TOKEN = process.env.SMART_HOME_TOKEN || process.env.AUTH_TOKEN || '';
process.env.SMART_HOME_INTERNAL_TOKEN = process.env.SMART_HOME_INTERNAL_TOKEN || process.env.INTERNAL_TOKEN || process.env.INTERNAL_AUTH_TOKEN || '';

require(path.join(__dirname, 'server.js'));

setInterval(() => {}, 60000000);