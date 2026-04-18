const path = require('path');

require('dotenv').config({ path: path.join(__dirname, '.env') });
require(path.join(__dirname, 'server.js'));

setInterval(() => {}, 60000000);