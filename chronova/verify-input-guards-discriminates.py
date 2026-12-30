#!/usr/bin/env python3
"""Does test-input-guards.js notice when a money-input guard can break again?
Each mutation breaks server.js in one way, runs the test, and restores the file.  The control (no change) must PASS the test (not be
caught); every real mutation must be CAUGHT (the test exits non-zero).
(The three old gateway recharge routes are closed, so their ceilings are no longer mutated.  Two ideas were dropped as no-ops, not as gaps: reading an already-checked digit string with parseFloat gives the same number, and the final 7-then-8-digits
test already fixes the length after a 256 prefix.)
Run from this folder:  python3 verify-input-guards-discriminates.py   (needs NODE_PATH to reach `npm root -g`)"""
import os, subprocess, sys
HERE = os.path.dirname(os.path.abspath(__file__)); S = os.path.join(HERE, 'server.js'); T = 'test-input-guards.js'
def swap(old, new, cnt=1):
    def f(t):
        assert t.count(old) == cnt, 'anchor count %d (wanted %d): %s' % (t.count(old), cnt, old[:70])
        return t.replace(old, new)
    return f
def nth(old, new, n):          # change only the n-th copy (1-based) of a line that appears more than once
    def f(t):
        parts = t.split(old); assert len(parts) > n, 'anchor %s has %d copies' % (old[:60], len(parts) - 1)
        return old.join(parts[:n]) + new + old.join(parts[n:])
    return f
CEIL = "    if (amt > (sett.maxDeposit ?? MAX_DEPOSIT)) return res.status(400)"
ADMCAP = "if (amt > ADMIN_MAX_AMOUNT) return res.status(400)"
MUT = [
 ('control (no change)', lambda t: t),
 # ── withdrawal amount
 ('amount: read with parseFloat again ("20000abc", 20000.7, "1e5" accepted)', swap("if (!/^\\d{1,12}$/.test(amtText) || !(Number(amtText) > 0))", "if (!(parseFloat(amount) > 0))")),
 ('amount: text is not trimmed (" 20000 " refused)', swap("amount.trim() : '')", "amount : '')")),
 ('amount: an array or object is read as its own text', swap("const amtText = typeof amount === 'number' ? String(amount) : (typeof amount === 'string' ? amount.trim() : '');", "const amtText = String(amount == null ? '' : amount).trim();")),
 ('amount: decimals allowed', swap("/^\\d{1,12}$/.test(amtText)", "/^\\d{1,12}(\\.\\d+)?$/.test(amtText)")),
 # ── payout number
 ('number: not checked at all (refused numbers take the money)', swap("if (!fullPhone) return res.status(400).json({ status: 'error', message: 'Enter a valid mobile-money number (07XXXXXXXX)' });", "if (false) return res.status(400).json({})")),
 ('number: letters or symbols are ignored (0771000099abc accepted)', swap("if (!t || !/^[+\\d\\s().-]+$/.test(t)) return '';", "if (!t) return '';")),
 ('number: any first digit allowed (081... accepted)', swap("return /^7\\d{8}$/.test(local) ? '+256' + local : '';", "return /^\\d{9}$/.test(local) ? '+256' + local : '';")),
 ('number: an array or object is read as its own text', swap("  if (typeof raw !== 'string' && typeof raw !== 'number') return '';", "")),
 ('number: the nine-digit form (771000099) is refused', swap(": d.length === 9 ? d : '';", ": '';")),
 ('number: +256 form is refused', swap("d.length === 12 && d.startsWith('256') ? d.slice(3) : ", "")),
 ('number: 07 form is refused', swap("d.length === 10 && d.startsWith('0') ? d.slice(1) : ", "")),
 # ── saved payout account
 ('bank: any nine digits saved again', swap("  const fullBank = ugMobile(req.body.phone);\n  if (!fullBank) return res.status(400).json({ status: 'error', message: 'Enter a valid phone number' });\n  const digits = fullBank.slice(4);", "  const digits = String(req.body.phone || '').replace(/\\D/g, '').slice(-9);\n  if (digits.length < 9) return res.status(400).json({ status: 'error', message: 'Enter a valid phone number' });")),
 # ── deposit ceiling (the Uganda Pay order and the manual order; the three gateway recharge routes are closed) + setting
 ('deposit ceiling gone: Uganda Pay order', swap("    if (amt > maxDep) return refuse(400,", "    if (false) return refuse(400,")),
 ('deposit ceiling gone: manual order', nth(CEIL, "    if (false) return res.status(400)", 4)),
 ('deposit ceiling: the owner setting is ignored', swap("sett.maxDeposit ?? MAX_DEPOSIT", "MAX_DEPOSIT", 9)),
 ('deposit ceiling: ten times too high', swap("const MAX_DEPOSIT = 50000000;", "const MAX_DEPOSIT = 500000000;")),
 ('deposit ceiling: exactly the ceiling is refused (Uganda Pay order)', swap("    if (amt > maxDep) return refuse(400,", "    if (amt >= maxDep) return refuse(400,")),
 # ── owner's credit / debit
 ('credit: a negative or zero amount is accepted', swap("if (amt <= 0) return res.status(400).json({ status: 'error', message: 'The amount must be more than zero' });", "")),
 ('credit: no size limit', nth(ADMCAP, "if (false) return res.status(400)", 1)),
 ('debit: no size limit', nth(ADMCAP, "if (false) return res.status(400)", 2)),
 ('credit/debit: limit ten times too high', swap("const ADMIN_MAX_AMOUNT = 1000000000;", "const ADMIN_MAX_AMOUNT = 10000000000;")),
 ('credit/debit: exactly the limit is refused', swap("if (amt > ADMIN_MAX_AMOUNT) return", "if (amt >= ADMIN_MAX_AMOUNT) return", 2)),
]
def run():
    r = subprocess.run(['node', T], cwd=HERE, capture_output=True, text=True, timeout=200)
    out = (r.stdout + r.stderr).strip().splitlines()
    fl = [l for l in out if '❌' in l or 'SUITE CRASH' in l]
    return r.returncode, (fl[0].strip() if fl else (out[-1] if out else ''))
def main():
    orig = open(S, encoding='utf8').read(); bad = 0
    try:
        for name, fn in MUT:
            open(S, 'w', encoding='utf8').write(fn(orig))
            code, why = run(); caught = code != 0; control = name.startswith('control')
            good = (not caught) if control else caught
            if not good: bad += 1
            print('%-4s %-9s %-72s %s' % ('ok' if good else 'BAD', 'CAUGHT' if caught else 'PASSED', name, why[:70] if caught else ''), flush=True)
    finally:
        open(S, 'w', encoding='utf8').write(orig)
    print('control must pass, every mutation must be caught ->', 'ALL GOOD' if not bad else '%d PROBLEM(S)' % bad)
    sys.exit(1 if bad else 0)
main()
