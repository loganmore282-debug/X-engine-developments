#!/usr/bin/env python3
"""Does test-ship-cs-bank.js notice when "Forgot password?" stops opening the Customer service page, the agent picture is cut at the head again or resized,
a bank account number is capped / reshaped like a phone number, or the Admin > Texts agent upload disappears?
Each mutation breaks one thing in the SOURCE, the app and panel are rebuilt, and the test must FAIL. The first mutation changes nothing (control, must PASS).
Everything is restored afterwards (sources and the built user/ and admin/ folders)."""
import os, shutil, subprocess, sys, tempfile
ROOT = os.path.dirname(os.path.abspath(__file__))
def sh(*a, t=280): return subprocess.run(a, cwd=ROOT, capture_output=True, text=True, timeout=t, env=dict(os.environ))
def swap(old, new):
    def f(t):
        assert t.count(old) == 1, 'anchor not unique/missing: ' + old[:70] + ' x%d' % t.count(old)
        return t.replace(old, new)
    return f
def cut_head(_t):
    from PIL import Image
    p = os.path.join(ROOT, 'user/img/agent.png'); im = Image.open(p).convert('RGBA'); w, h = im.size
    im.crop((0, 40, w, h)).resize((w, h)).save(p)      # the top of the head cut off, as in the file the owner sent
    return _t
U, M, A = 'user-src/index.html', 'user-src/original_module.js', 'admin-src/index.html'
MUT = [
 ('control (no change)', M, lambda t: t),
 ('Forgot password? opens a bare Telegram link again', U, swap('onclick="openCustomerService();return false;">Forgot password?', 'onclick="openContactLink(\'service\');return false;">Forgot password?')),
 ('the Customer service page stays under the sign-in screen', U, swap('body.auth-sheet #sheetBg{z-index:310;}', 'body.auth-sheet #sheetBg{z-index:200;}')),
 ('the agent is 100 x 151 px again', U, swap('left:22px;bottom:0;width:87px;height:144px;', 'left:17px;bottom:0;width:100px;height:151px;')),
 ('the agent picture is cut at the head again', 'user/img/agent.png', cut_head),
 ('the number box is capped at 12 characters', M, swap('type="tel" inputmode="numeric" maxlength="34"', 'type="tel" inputmode="numeric" maxlength="12"')),
 ('a bank account number is shown like a phone number (zeros cut, 0 added)', M, swap("(shIsBankNet(w.network) ? String(w.phone || '') : walletLocalPhone(w.phone))", "walletLocalPhone(w.phone)")),
 ('a bank account number must be 9 digits like a phone', M, swap("shIsBankNet(_payNet) ? !/^[A-Za-z0-9]{6,34}$/.test(String(phone).replace(/[\\s-]/g, '')) : String(phone).replace(/\\D/g, '').length < 9", "String(phone).replace(/\\D/g, '').length < 9 || String(phone).replace(/\\D/g, '').length > 10")),
 ('the WhatsApp card is gone', M, swap("      ${row('whatsapp', Tx('csWaTitle'), Tx('csWaText'))}\n", '')),
 ('the WhatsApp card uses the Telegram icon', M, swap("<span class=\"cs-tg${kind === 'whatsapp' ? ' wa' : ''}\">", '<span class="cs-tg">')),
 ('the WhatsApp card opens nothing', M, swap("kind === 'whatsapp' ? (s.whatsappGroup || '') : ", "")),
 ('Admin > Texts loses the agent photo upload', A, swap('<input type="file" id="csAgentFile" accept="image/*" hidden>', '<input type="file" id="csAgentFileX" accept="image/*" hidden>')),
]
def main():
    keep = tempfile.mkdtemp()
    for d in ('user', 'admin'): shutil.copytree(os.path.join(ROOT, d), os.path.join(keep, d))
    results = []
    try:
        for name, path, fn in MUT:
            full = os.path.join(ROOT, path); binary = path.endswith('.png')
            orig = None if binary else open(full).read()
            try:
                if binary: fn(None)
                else: open(full, 'w').write(fn(orig))
                b = sh('node', 'build-core.js'); b2 = sh('node', 'build-admin.js')
                if b.returncode or b2.returncode: results.append((name, 'BUILD-FAIL', (b.stderr + b2.stderr)[-80:])); continue
                r = sh('node', 'test-ship-cs-bank.js')
                results.append((name, 'PASSED' if r.returncode == 0 else 'CAUGHT', (r.stderr.strip().splitlines() or [''])[-1][:90] if r.returncode else ''))
            finally:
                if not binary: open(full, 'w').write(orig)
                else: shutil.copy2(os.path.join(keep, 'user/img/agent.png'), full)
    finally:
        for d in ('user', 'admin'):
            shutil.rmtree(os.path.join(ROOT, d)); shutil.copytree(os.path.join(keep, d), os.path.join(ROOT, d))
        shutil.rmtree(keep)
    bad = 0
    for name, st, why in results:
        good = (st == 'PASSED') if name.startswith('control') else (st == 'CAUGHT')
        bad += 0 if good else 1
        print('%-4s %-9s %-66s %s' % ('ok' if good else 'BAD', st, name, why))
    print('control must pass, every mutation must be caught ->', 'ALL GOOD' if not bad else '%d PROBLEM(S)' % bad)
    sys.exit(1 if bad else 0)
main()
