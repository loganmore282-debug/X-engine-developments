#!/usr/bin/env python3
"""Re-break Ship's USDT recharge and Lucky wheel money logic, one way at a time, and make sure the tests notice.

Judged on the EXIT CODE of test-ship-usdt.js / test-ship-wheel.js, never on FAIL-line counts. Opens with a deliberate NO-OP asserted MISSED: if the control is
ever CAUGHT, every other CAUGHT means nothing. Each mutation runs in its own copy of the folder (node_modules is linked, not copied), a few at a time, because
the two tests take about a minute each. Run from anywhere:  python3 verify-ship-money-discriminates.py
"""
import concurrent.futures
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
TESTS = ('test-ship-usdt.js', 'test-ship-usdt-bep20.js', 'test-ship-wheel.js')
S = 'server.js'

MUTATIONS = [
    ('CONTROL: a declared-and-unused constant (must be MISSED)', S,
     "const WHEEL_SLICE_COUNT = 10;", "const WHEEL_SLICE_COUNT = 10;\nconst _unusedControl = 0;", False),
    # ── USDT ──
    ('any amount on chain is accepted (the exact-amount match is dropped)', S,
     "transfer = toUs.find(e => valueOf(e) === exact);", "transfer = toUs[0];", True),
    ('a payment to ANY wallet is accepted', S,
     "addrCore(e.result.to) === expectCore && expectCore !== ''", "true", True),
    ('a transfer of ANY coin is accepted (the USDT contract check is dropped)', S,
     "addrCore(e.contract_address) === contractCore && e.result", "e.result", True),
    ('a payment sent BEFORE the request was made is accepted', S,
     "if (opts.notBeforeMs && when < opts.notBeforeMs)", "if (false)", True),
    ('no offset is added, so two members cannot get different exact amounts', S,
     "baseCents * 10000 + crypto.randomInt(1, USDT_OFFSET_MAX + 1)", "baseCents * 10000", True),
    ('the minimum recharge no longer applies to USDT', S,
     "if (amountLocal < sett.minDeposit) return res.status(400)", "if (false) return res.status(400)", True),
    ('the wallet address leaks into the public settings', S,
     "if (['usdtWalletAddress', 'usdtWalletAddressBep20', 'usdtEnabled', 'usdtRate', 'wheelSlices'].includes(k)) continue;", "if (false) continue;", True),
    ('USDT stays on without a real wallet address', S,
     "enabled: s.usdtEnabled === true && rate > 0 && networks.length > 0, rate", "enabled: s.usdtEnabled === true && rate > 0, rate", True),
    # ── USDT on BNB Smart Chain (BEP20) ──
    ('BEP20: a payment of any amount is accepted (the exact-amount match is dropped)', S,
     "transfer = toUs.find(l => valueOf(l) === exact);", "transfer = toUs[0];", True),
    ('BEP20: a payment to ANY wallet is accepted', S,
     "&& String(l.topics[2]).toLowerCase().slice(-40) === wallet);", ");", True),
    ('BEP20: a transfer of ANY token is accepted (the USDT contract check is dropped)', S,
     "String(l.address || '').toLowerCase() === contract && Array.isArray(l.topics)", "Array.isArray(l.topics)", True),
    ('BEP20: a transaction that failed on chain is accepted', S,
     "if (r.status === '0x0') return", "if (false) return", True),
    ('BEP20: credited before it is 12 blocks deep', S,
     "if (!(deep >= BSC_CONFIRMATIONS)) return", "if (false) return", True),
    ('BEP20: a payment sent BEFORE the request was made is accepted', S,
     "if (when < opts.notBeforeMs) return { verified: false, conclusive: true", "if (false) return { verified: false, conclusive: true", True),
    ('BEP20: the amount is read with the wrong number of decimals (6 instead of 18)', S,
     "BigInt(opts.exactMicros) * 1000000000000n : null;", "BigInt(opts.exactMicros) : null;", True),
    ('BEP20: a BEP20 claim is checked on the TRON network', S,
     "if (opts.network === 'BEP20') return verifyBep20Tx(", "if (false) return verifyBep20Tx(", True),
    ('BEP20: a request for a network with no saved wallet is served', S,
     "|| !usdtNetworks(sett).includes(network)) return res.status(400)", ") return res.status(400)", True),
    # ── Lucky wheel ──
    ('a spin is never burnt, so one recharge can be spun forever', S,
     "const burnt = await spinDoc.ref.updateIf({ used: false }, { used: true, usedAt: now });", "const burnt = true;", True),
    ('a repeated credit grants a new spin every time (the spin id is no longer built from the deposit)', S,
     ".doc(id).createIfAbsent({ userId: String(userId), used: false,", ".doc(id + Math.random()).createIfAbsent({ userId: String(userId), used: false,", True),
    ('a recharge no longer gives a spin', S,
     "await grantDepositSpin(depDoc); await grantInviteSpin(depDoc);", "await grantInviteSpin(depDoc);", True),
    ('a friend\'s recharge no longer gives the inviter a spin', S,
     "await grantDepositSpin(depDoc); await grantInviteSpin(depDoc);", "await grantDepositSpin(depDoc);", True),
    ('the friend recharging again gives the inviter a new spin each time (the spin id is no longer the friend)', S,
     "grantWheelSpin('ref:' + dep.userId, inviter,", "grantWheelSpin('ref:' + depDoc.id, inviter,", True),
    ('the owner cannot switch off the friend-recharge spin', S,
     "sett.wheelEnabled === false || sett.wheelInviteRecharge === false) return false;\n    const made", "sett.wheelEnabled === false) return false;\n    const made", True),
    ('every package purchase gives a first-purchase spin (the once-only id is lost)', S,
     "grantWheelSpin('first:' + userId, userId,", "grantWheelSpin('first:' + investmentId, userId,", True),
    ('the first package purchase no longer gives a spin', S,
     "if (sett.wheelFirstPurchase !== false) granted = await grantWheelSpin('first:'", "if (false) granted = await grantWheelSpin('first:'", True),
    ('the wheel shows one section and lands on another', S,
     "index: roll.index,", "index: (roll.index + 1) % 10,", True),
    ('the draw ignores the owner\'s sections and uses the built-in ones', S,
     "const slices = wheelSlicesOf(sett), roll = rollWheel(slices)", "const slices = defaultWheelSlices(), roll = rollWheel(slices)", True),
    ('the free daily spin is given even when the owner switched it off', S,
     "const dailyAvailable = sett.wheelDailyFree === true && lastKey !== todayKey;", "const dailyAvailable = lastKey !== todayKey;", True),
    ('a switched-off wheel still pays', S,
     "if (sett.wheelEnabled === false) { result = { code: 400, body: { status: 'error', message: 'The wheel is not available right now.' } }; return; }", "", True),
]


def prepare(tag):
    d = Path(tempfile.mkdtemp(prefix='ship-mut-' + tag + '-'))
    for item in HERE.iterdir():
        if item.name in ('node_modules', '.git'):
            continue
        dest = d / item.name
        if item.is_dir():
            shutil.copytree(item, dest)
        else:
            shutil.copy2(item, dest)
    nm = HERE / 'node_modules'
    if nm.exists():
        os.symlink(nm, d / 'node_modules')
    return d


def run_tests(d):
    worst = 0
    for t in TESTS:
        r = subprocess.run(['node', t], cwd=d, capture_output=True, text=True, timeout=600)
        worst = worst or r.returncode
    return worst


def one(args):
    i, (label, name, old, new, expect) = args
    d = prepare(str(i))
    try:
        target = d / name
        text = target.read_text()
        hits = text.count(old)
        if hits != 1:
            return label, None, expect, 'ABORT anchor matches %d times (need exactly 1)' % hits
        target.write_text(text.replace(old, new, 1))
        return label, run_tests(d) != 0, expect, ''
    finally:
        shutil.rmtree(d, ignore_errors=True)


def main():
    base = prepare('base')
    try:
        if run_tests(base) != 0:
            print('REFUSING TO RUN: the tests are not green at HEAD')
            return 1
    finally:
        shutil.rmtree(base, ignore_errors=True)
    fails = 0
    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
        for label, caught, expect, note in pool.map(one, list(enumerate(MUTATIONS))):
            if caught is None:
                print(note + ': ' + label)
                return 1
            ok = caught == expect
            fails += 0 if ok else 1
            print('%-7s %s%s' % ('CAUGHT' if caught else 'MISSED', label, '' if ok else '   <-- WRONG, wanted %s' % ('CAUGHT' if expect else 'MISSED')))
    print()
    print('%d mutation(s) behaved wrongly' % fails if fails else 'all %d mutations behaved as intended' % len(MUTATIONS))
    return 1 if fails else 0


if __name__ == '__main__':
    sys.exit(main())
