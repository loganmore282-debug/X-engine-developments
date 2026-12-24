// The member app's script as one string: the logic module followed by the view files (user-src/ui/*.js, sorted), exactly as build-core.js bundles them.
// Tests that evaluate or search the app source read it from here, so they see the same code the built page runs.
'use strict';
const fs = require('fs'), path = require('path');
const dir = path.join(__dirname, 'user-src');
const ui = path.join(dir, 'ui');
module.exports = fs.readFileSync(path.join(dir, 'original_module.js'), 'utf8') +
  (fs.existsSync(ui) ? fs.readdirSync(ui).filter(f => f.endsWith('.js')).sort().map(f => '\n' + fs.readFileSync(path.join(ui, f), 'utf8')).join('\n') : '');
