/* CHOCO -- NO LINK PREVIEW. Owner (2027-01-01): "remove link preview completely on choco". Pasting a link to the app in WhatsApp / Telegram / Facebook / X shows only the link:
   preview crawlers are sent the empty page (/no-preview.html), the server has no preview page or picture route, the admin has no words card and no picture slot. */
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const rd = f => fs.readFileSync(path.join(__dirname, f), 'utf8');
const server = rd('server.js'), ng = rd('deploy/nginx-choco.conf.template'), art = rd('art.js'), pic = rd('admin-src/pictures-tab.js'), pkg = rd('package.json');

// server: no preview page, no preview picture, no preview words
for (const bad of ["'/public/link-preview-page'", "'/public/link-preview-image'", 'linkPreviewPicture', 'linkPreviewTitle', 'linkPreviewText', "getArtRecord('linkpreview')"])
  assert.ok(!server.includes(bad), 'server.js no longer has ' + bad);
assert.ok(!server.includes('og:title') && !server.includes('twitter:card'), 'server.js builds no og: or twitter: page');

// nginx: crawlers get the empty page, nothing is proxied to a preview page
for (const bad of ['choco-link-preview', 'link-preview-page', '$choco_bot)', '$choco_code']) assert.ok(!ng.includes(bad), 'nginx template no longer has ' + bad);
assert.match(ng, /map \$http_user_agent \$choco_bot_html \{[^}]*WhatsApp[^}]*\/no-preview\.html/s, 'crawlers map to /no-preview.html');
for (const loc of [/location \^~ \/code= \{[^}]*try_files \$choco_bot_html \/index\.html/s, /location = \/ \{\s*try_files \$choco_bot_html \/index\.html =404/s, /location = \/index\.html \{ try_files \$choco_bot_html/, /location = \/share\.html \{ try_files \$choco_bot_html/])
  assert.match(ng, loc, 'crawlers get the empty page at ' + loc);
const empty = rd('user/no-preview.html'); assert.ok(!/<title|<link|<img|property=|name=/i.test(empty), "no-preview.html has no title, description, og tags, link or picture");

// admin: no words card, no picture slot
assert.ok(!/lpCard|lpSave|linkPreviewTitle/.test(pic), 'the Pictures tab has no link-preview words card');
assert.ok(!art.includes("['linkpreview'"), 'art.js has no linkpreview picture slot');
assert.ok(!/test-choco-link-preview/.test(pkg) && /test-choco-no-link-preview/.test(pkg), 'the audit list runs this test and no old link-preview test');
console.log('PASS Choco: no link preview (server, nginx, admin): ' + 16 + ' checks');
