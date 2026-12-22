'use strict';
// Preloaded (node -r) by the tests that start server.js as a separate process: the sign-up picture's answer never leaves the server, so these runs accept 0000
// (the real check is covered by test-captcha.js). Nothing else is changed.
const cap = require('../captcha.js'); const real = cap.verify; cap.verify = (id, code) => code === '0000' ? true : real(id, code);
