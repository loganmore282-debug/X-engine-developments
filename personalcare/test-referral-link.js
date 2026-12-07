'use strict';
// The shared referral link is <origin>/?ref=<CODE>, and opening it (or a link in any older form) lands on Sign Up with the code filled in.
const fs = require('node:fs'), assert = require('node:assert/strict'), vm = require('node:vm');
const mod = fs.readFileSync(__dirname + '/user-src/original_module.js', 'utf8');
let n = 0; const ok = (c, m) => { n++; assert.ok(c, m); };
ok(/return code \? `\$\{shareOrigin\(\)\}\/share\.html\?v=\$\{Math\.floor\(Date\.now\(\) \/ 1000\)\}&code=\$\{encodeURIComponent\(String\(code\)\.toUpperCase\(\)\)\}` : ''/.test(mod) && /const link = shareLinkFor\(code\)/.test(mod), 'the Share page builds the link: <address>/share.html?v=<time>&code=CODE');
ok(/share\.html\?v=\$\{Math/.test(mod), 'the link carries the share.html page and a time stamp');
// the real capture function, run against each link form
const a = mod.indexOf('function captureReferralFromUrl(){'); let d = 0, i = mod.indexOf('{', a); for (; i < mod.length; i++) { if (mod[i] === '{') d++; else if (mod[i] === '}' && --d === 0) break; }
const fnSrc = mod.slice(a, i + 1);
function open(url) {
  const u = new URL(url), box = { value: '' }, tabs = [];
  const c = { location: { search: u.search, hash: u.hash, pathname: u.pathname }, URLSearchParams, STATE: {}, $: () => box, showAuthTab: t => tabs.push(t), decodeURIComponent };
  vm.createContext(c); vm.runInContext(fnSrc + '\ncaptureReferralFromUrl();', c);
  return { code: box.value, tab: tabs[0], state: c.STATE.refCode };
}
const cur = open('https://muoj.mydomain.com/?ref=58E6BX');
ok(cur.code === '58E6BX' && cur.tab === 'register' && cur.state === '58E6BX', 'the new link <address>/?ref=CODE fills the code and opens Sign Up');
ok(open('https://x.com/?ref=58e6bx').code === '58E6BX', 'a lower-case code is made capital');
ok(open('https://x.com/h5/#/pages/login/reset?inviteCode=ac365fda').code === 'AC365FDA', 'the older /h5/#/pages/login/reset?inviteCode= links still work');
ok(open('https://x.com/?ref=58E6%20BX!').code === '58E6BX', 'spaces and signs are dropped');
ok(open('https://x.com/?ref=OLD1').code === 'OLD1', 'older ?ref= links still work');
ok(open('https://x.com/#pages/register/?ref=OLD2').code === 'OLD2', 'older #pages/register links still work');
ok(open('https://x.com/share.html?v=1&code=OLD3').code === 'OLD3', 'older share.html links still work');
ok(open('https://x.com/refCode=OLD4').code === 'OLD4', 'older /refCode= links still work');
ok(open('https://x.com/h5/').code === '' && open('https://x.com/h5/').tab === undefined, 'no code, nothing filled');
const nginx = fs.readFileSync(__dirname + '/deploy/make-nginx.js', 'utf8'), stat = fs.readFileSync(__dirname + '/static-server.js', 'utf8');
ok(/location = \/h5\/ \{\n(?:\s+if \(\$personalcare_tg_bot\)[^\n]*\n)?\s+try_files \$personalcare_bot_html \/index\.html =404;/.test(nginx) && /location = \/h5 \{ return 301 \/h5\/; \}/.test(nginx), 'nginx opens the app at /h5/');
ok(/pathname === '\/h5' \|\| pathname === '\/h5\/'\) pathname = '\/index\.html'/.test(stat), 'the built-in server opens the app at /h5/');
console.log(`PASS: referral link (${n} checks)`);
