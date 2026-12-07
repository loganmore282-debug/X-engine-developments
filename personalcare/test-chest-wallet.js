'use strict';
// One payout wallet (edited in place, no bin icon, no second row) and the Treasure Chest page words.
// Server: /bank/save replaces the single wallet. Drives source (and --built) in JSDOM.
const fs = require('node:fs'), zlib = require('node:zlib'), assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const built = process.argv.includes('--built');
const html = fs.readFileSync(__dirname + (built ? '/user/index.html' : '/user-src/index.html'), 'utf8');
const source = fs.readFileSync(__dirname + '/user-src/original_module.js', 'utf8');
const server = fs.readFileSync(__dirname + '/server.js', 'utf8');
const dom = new JSDOM(html, { url: 'https://mypersonalcare.personalcare.example.com/', runScripts: 'outside-only', pretendToBeVisual: true });
try { dom.window.localStorage.setItem('personalcare_lang', 'en'); } catch (_) {} // these checks read English; French is the shipped default
const w = dom.window, d = w.document;
w.scrollTo = () => {}; w.HTMLElement.prototype.scrollIntoView = () => {}; w.matchMedia = () => ({ matches: true, addListener() {}, removeListener() {} });
w.fetch = async () => ({ json: async () => ({ status: 'success', settings: {}, products: [], messages: [], accounts: [] }) }); w.open = () => null;
for (const s of d.scripts) {
  if (s.type === 'module' || s.src) continue;
  if (s.hasAttribute('data-nx-core')) w.eval(built ? zlib.inflateSync(Buffer.from(s.textContent.match(/atob\("([A-Za-z0-9+/=]+)"\)/)[1], 'base64')).toString() : source);
  else if (s.textContent.trim()) w.eval(s.textContent);
}
let n = 0; const ok = (c, m) => { n++; assert.ok(c, m); };
(async () => {
  await new Promise(r => setTimeout(r, 30));
  // Wallet: one saved row is shown, prefilled, with no delete control anywhere.
  w.eval('STATE.bankAccounts=[{id:"b1",network:"Manual Pay",phone:"771234567",holder:"Jane Doe"}]');
  w.eval('openSheet("Wallet","");renderWalletSheet()');
  ok(/Real Name : Jane Doe/.test(d.querySelector('#walCardBox').textContent), 'the black card shows the saved real name');
  ok(!/deleteWallet|Delete wallet/.test(d.getElementById('sheetBody').innerHTML), 'no delete / bin control');
  ok(d.getElementById('walProvider').value === 'Manual Pay' && d.getElementById('walPhone').value === '771234567' && d.getElementById('walHolder').value === 'Jane Doe', 'the form edits the saved wallet in place');
  ok(d.getElementById('walSaveBtn').textContent === 'Confirm', 'the button says Confirm');
  ok([...d.querySelectorAll('.ck-lab')].map(e => e.textContent).join('|') === 'Real Name|Wallet|Wallet Account', 'fields: Real Name, Wallet, Wallet Account');
  ok(typeof w.deleteWallet === 'undefined', 'deleteWallet is gone');
  w.eval('STATE.bankAccounts=[];openSheet("Wallet","");renderWalletSheet()');
  ok(/Real Name :\s*$/.test(d.querySelector('#walCardBox').textContent.trim()) && d.getElementById('walHolder').value === '', 'no wallet yet: an empty card and empty fields');
  // Treasure chest and gift codes are not in the owner's screenshots: the page, its code and the server route are gone.
  ok(typeof w.openChestSheet === 'undefined' && typeof w.submitChestKey === 'undefined' && typeof w.openTaskCenter === 'undefined' && typeof w.claimTask === 'undefined', 'no chest or Task Center page in the app');
  // Server: one wallet, edited in place; chest messages.
  ok(/MAX_SAVED_PAYOUT_ACCOUNTS = 1/.test(server), 'server keeps one wallet');
  ok(!/app\.post\('\/redeem'/.test(server) && !/app\.post\('\/team\/task\/claim'/.test(server) && !/promocodes/.test(server), 'no gift-code or Task Center route on the server');
ok(!/notify\('Giftcode redeemed successfully'\)/.test(source), 'the plain toast no longer replaces the card');
ok(/id="depPhone"/.test(source) && /Please enter the Deposit amount/.test(source) && /Please enter the Payment Number/.test(source) && /pgSealedPost\('\/deposit\/marzpay'/.test(source) && !/\/deposit\/order\/create/.test(source), 'the Deposit page asks for the amount and the deposit number, and starts the payment itself (no separate payment page)');
ok(/for="walPhone">Wallet Account<\/label>/.test(source) && !/for="walPhone">Phone Number/.test(source), 'the wallet number field is labelled Wallet Account');
ok(/\{4,64\}/.test(server) && !/\{4,34\}/.test(server), 'bank account numbers are not capped at 34 characters');
ok(/STATE\.supportedBanks && STATE\.supportedBanks\.length/.test(source), 'an empty bank list is not kept, so the wallet asks again next time');
console.log(`PASS: one wallet and treasure chest (${n} checks${built ? ', built bundle' : ''})`); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
