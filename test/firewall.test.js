'use strict';
// Checks the nftables text with the real `nft` tool when this machine has it (-c means "check only", nothing is applied).
const { ok, done } = require('./lib'); const fs = require('fs'), os = require('os'); const fw = require('../lib/firewall'); const { spawnSync } = require('child_process');
const base = { iface: 'ugwg0', port: 51820, subnet: '10.66.0.0/22', ranges: ['41.75.192.0/19', '102.0.0.0/16', 'junk', '999.1.1.1/8'], allow: ['196.0.0.1'] };
const on = fw.ruleset(Object.assign({ ugOnly: true }, base)), off = fw.ruleset(Object.assign({ ugOnly: false }, base)), empty = fw.ruleset(Object.assign({ ugOnly: false }, base, { ranges: [], allow: [] }));
ok(!/junk|999/.test(on), 'bad ranges are dropped before they reach the firewall');
ok(/udp dport 51820 ip saddr != @ug4/.test(on) && !/udp dport 51820 ip saddr/.test(off), 'rule present only when Uganda-only is on');
ok(!/elements/.test(empty), 'empty sets have no elements line (nft would refuse it)');
ok(/\{ 25, 465, 587 \}/.test(on), 'mail ports blocked for clients');
const tf = os.tmpdir() + '/ugvpn-test-' + process.pid + '.nft'; fs.writeFileSync(tf, on);
const v = spawnSync('nft', ['-c', '-f', tf], { encoding: 'utf8' });
if (v.error || /Operation not permitted|Permission denied|netlink/i.test(v.stderr || '')) console.log('  (nft check skipped here: ' + ((v.error && v.error.code) || 'no permission') + ')');
else { ok(v.status === 0, 'real nft accepts the ruleset: ' + (v.stderr || '').slice(0, 200)); fs.writeFileSync(tf, empty); const w = spawnSync('nft', ['-c', '-f', tf], { encoding: 'utf8' }); ok(w.status === 0, 'real nft accepts the empty-set ruleset: ' + (w.stderr || '').slice(0, 200)); }
try { fs.unlinkSync(tf); } catch (_) {}
done();
