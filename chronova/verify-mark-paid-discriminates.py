#!/usr/bin/env python3
"""Mutation check for test-mark-paid.js: each mistake must make it fail; the no-op control must pass."""
import subprocess, sys, os
os.chdir(os.path.dirname(os.path.abspath(__file__)))
def run(): return subprocess.run(['node','test-mark-paid.js'],capture_output=True,text=True).returncode
MUT=[('server.js',"const done = await completeWithdrawal(witSnap);","const done = await completeWithdrawal(witSnap); await marzSendMoney({ amount: netAmount, phone, reference: 'x' });"),
 ('server.js',"provider: 'manual', processedBy, processedAt","provider: 'marzpay', processedBy, processedAt"),
 ('server.js',"const done = await completeWithdrawal(witSnap);","await witSnap.ref.update({ status: 'sending' }); const done = await completeWithdrawal(witSnap);"),
 ('server.js',"async function sweepPendingWithdrawals() {\n  return 0;","async function sweepPendingWithdrawals() {\n  if (false) return 0;"),
 ('admin.html',">Mark as paid</button>",">Send via MarzPay</button>"),
 ('admin.html',"Do this only after you have sent the money yourself.","")]
assert run()==0,'control must pass'
bad=0
for f,o,n in MUT:
    s=open(f,encoding='utf8').read()
    if s.count(o)!=1: print('SKIP anchor',o[:50]); bad+=1; continue
    open(f,'w',encoding='utf8').write(s.replace(o,n,1))
    try: rc=run()
    finally: open(f,'w',encoding='utf8').write(s)
    print(('caught ' if rc else 'MISSED '),f,o[:50].replace('\n',' ')); bad+= rc==0
print('ALL GOOD (control passes, every mutation caught)' if bad==0 else f'{bad} PROBLEM(S)'); sys.exit(1 if bad else 0)
