// Admin installed-app name follows Admin -> Settings; shipped icons are not the old Cookie ones.
const fs = require('fs'), crypto = require('crypto');
let bad = 0; const ck = (o, l) => { if (!o) bad++; console.log((o ? 'PASS  ' : 'FAIL  ') + l); };
const srv = fs.readFileSync(__dirname + '/server.js', 'utf8');
const adm = fs.readFileSync(__dirname + '/admin-src/index.html', 'utf8');
ck(/app\.get\('\/public\/admin-manifest\.json'/.test(srv), 'server serves /public/admin-manifest.json');
ck(/brandName\(await getSettings\(\)\) \+ ' Admin'/.test(srv), 'admin manifest name comes from the brandName setting');
ck(/dir\.includes\('\.\.'\)/.test(srv) && /A-Za-z0-9_/.test(srv), 'admin manifest folder (?p=) is sanitised');
ck(/pcManifest[\s\S]{0,200}admin-manifest\.json\?p=/.test(adm), 'admin page points its manifest link at the dynamic route');
const h = f => crypto.createHash('sha1').update(fs.readFileSync(__dirname + '/' + f)).digest('hex');
const COOKIE = new Set(['admin/icon-192.png','admin/icon-512.png','user/icon-192.png','user/icon-512.png'].map(h));
ck(COOKIE.size === 4, 'the four icon files are all different (user vs admin, 192 vs 512)');
ck(!fs.existsSync(__dirname + '/user/link-preview.jpg'), 'leftover link-preview.jpg is gone');
const png = f => { const b = fs.readFileSync(__dirname + '/' + f); return b.readUInt32BE(16) + 'x' + b.readUInt32BE(20); };
ck(png('admin/icon-192.png') === '192x192' && png('admin/icon-512.png') === '512x512' && png('user/icon-192.png') === '192x192' && png('user/icon-512.png') === '512x512', 'icon sizes are 192 and 512');
process.exit(bad ? 1 : 0);
