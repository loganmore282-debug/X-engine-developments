'use strict';
// The red -> light green icon recolour, for tests and scripts. It does NOT keep a second copy: it cuts the function out of admin-src/index.html (between the
// ICON-RECOLOR-BEGIN / ICON-RECOLOR-END markers) and runs that text, so the admin panel and the tests can never drift apart.
const fs = require('fs'), path = require('path');
const src = fs.readFileSync(path.join(__dirname, 'admin-src', 'index.html'), 'utf8');
const a = src.indexOf('// ICON-RECOLOR-BEGIN'), b = src.indexOf('// ICON-RECOLOR-END');
if (a < 0 || b < a) throw new Error('icon-recolor: markers not found in admin-src/index.html');
const code = src.slice(a, b);
const potatoRedToGreen = new Function(code + '\nreturn potatoRedToGreen;')();
module.exports = { potatoRedToGreen, code };
