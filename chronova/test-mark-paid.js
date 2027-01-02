/* CHRONOVA -- WITHDRAWALS ARE MARKED AS PAID BY HAND (owner 2027-01-02: "make withdrawals to be marked as paid, not processing via MarzPay").
   The admin button says "Mark as paid" and asks for confirmation that the owner already sent the money; /admin/withdraw/process only records it (no MarzPay call);
   the server's automatic release sweep never sends. The behaviour is also run for real in test-withdraw-concurrency.js and test-crash-before-gateway.js. */
const assert = require('node:assert/strict'), fs = require('node:fs');
const server = fs.readFileSync(__dirname + '/server.js', 'utf8'), admin = fs.readFileSync(__dirname + '/admin.html', 'utf8');
const route = server.slice(server.indexOf("app.post('/admin/withdraw/process'"), server.indexOf('// ACCOUNT', server.indexOf("app.post('/admin/withdraw/process'")));
assert.ok(route.length > 500, 'found the process route');
assert.ok(!/marzSendMoney\(/.test(route), 'the process route never calls MarzPay');
assert.ok(/completeWithdrawal\(witSnap\)/.test(route) && /provider: 'manual'/.test(route), 'it settles through completeWithdrawal and records provider manual');
assert.ok(!/status: 'sending'|status: 'processing'/.test(route), 'it never writes sending or processing');
const sweep = server.slice(server.indexOf('async function sweepPendingWithdrawals()'), server.indexOf('async function sweepPendingWithdrawals()') + 400);
assert.ok(/async function sweepPendingWithdrawals\(\) \{\n  return 0;/.test(sweep), 'the sweep returns at once and never releases a payout');
assert.ok(/data-proc="\$\{esc\(w\.id\)\}">Mark as paid<\/button>/.test(admin), 'the admin button says Mark as paid');
assert.ok(!/Send via MarzPay|Send this payout through MarzPay/.test(admin), 'no "send via MarzPay" wording is left');
assert.ok(/Mark this withdrawal as PAID\? Do this only after you have sent the money yourself/.test(admin), 'the confirmation tells the owner to send the money first');
console.log('PASS Chronova: withdrawals are marked as paid by hand (8 checks)');
