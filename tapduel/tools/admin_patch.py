import re
P='/tmp/claude-0/td-wt/tapduel/admin-src/index.html'
s=open(P).read()
def find_fn(t, head):
    i=t.index(head); j=t.index('{', i); d=0; k=j
    while True:
        c=t[k]
        if c=='{': d+=1
        elif c=='}':
            d-=1
            if d==0: break
        k+=1
    e=k+1
    while t[e:e+1]=='\n': e+=1
    return i,e
def del_fn(t, head):
    i,e=find_fn(t,head); return t[:i]+t[e:]
# 1. tab buttons
a=s.index('<button class="tab active" data-tab="dashboard">'); b=s.index('<button class="tab hidden" data-tab="admins"')
tabs='''<button class="tab active" data-tab="dashboard">Dashboard</button>
        <button class="tab" data-tab="analytics">Analytics</button>
        <button class="tab" data-tab="users">Users</button>
        <button class="tab" data-tab="deposits">Deposits</button>
        <button class="tab" data-tab="withdrawals">Withdrawals <span class="badge-n hidden" id="wBadge"></span></button>
        <button class="tab" data-tab="paymethods" id="payMethodsTab">Payment</button>
        <button class="tab" data-tab="messages">Messages</button>
        <button class="tab" data-tab="transactions">Transactions</button>
        <button class="tab" data-tab="referrals">Referrals</button>
        <button class="tab" data-tab="duels">Duels</button>
        <button class="tab" data-tab="settings" id="settingsTab">Settings</button>
        '''
s=s[:a]+tabs+s[b:]
# 2. router tables
s=s.replace("const VALID_TABS = new Set(['dashboard','analytics','users','deposits','withdrawals','products','messages','transactions','referrals','settings','banners','admins','auditlog']);","const VALID_TABS = new Set(['dashboard','analytics','users','deposits','withdrawals','paymethods','messages','transactions','referrals','duels','settings','admins','auditlog']);")
a=s.index("const fn = ({ dashboard:renderDashboard"); b=s.index("[name]);",a)
s=s[:a]+"const fn = ({ dashboard:renderDashboard, analytics:renderAnalytics, users:renderUsers, deposits:renderDeposits, withdrawals:renderWithdrawals,\n     transactions:renderTransactions, referrals:renderReferrals, duels:renderDuels, messages:renderMessages, settings:renderSettings, paymethods:renderPayMethods, admins:renderAdmins, auditlog:renderAuditLog }"+s[b:]
s=s.replace("const LIVE_TABS=new Set(['dashboard','analytics','users','deposits','withdrawals','products','transactions','referrals','auditlog']);","const LIVE_TABS=new Set(['dashboard','analytics','users','deposits','withdrawals','transactions','referrals','duels','auditlog']);")
s=s.replace("withdrawals:()=>quietRefreshWithdrawals(), products:()=>renderProducts(),","withdrawals:()=>quietRefreshWithdrawals(), duels:()=>renderDuels(true),")
# 3. remove dead renderers
for h in ['async function renderProducts(','async function renderTasks(','async function renderGiftCodes(','async function renderBanks(','async function renderBanners(']:
    s=del_fn(s,h)
# 4. analytics: product/plan panels + investor cards
s=re.sub(r'\n    <div class="panel-card"><h2 class="sec" style="margin-top:0">Plans: active, maturity dates and most purchased</h2>.*?\n    </div>(?=\n    <div class="panel-card"><h2 class="sec" style="margin-top:0">Running products)', '', s, flags=re.S)
s=re.sub(r'\n    <div class="panel-card"><h2 class="sec" style="margin-top:0">Running products \(active contracts\)</h2>.*?</table></div\n?', '', s, flags=re.S)
s=s.replace('''      <div class="stat"><div class="n">${k.activeInvestors||0}</div><div class="l">Active investors</div></div>
      <div class="stat"><div class="n">${ugx(k.investedAmount)}</div><div class="l">Invested (all time)</div></div>
      <div class="stat"><div class="n">${ugx(k.commissionsPaid)}</div><div class="l">Commissions paid (all time)</div></div>''','''      <div class="stat"><div class="n">${ugx(k.commissionsPaid)}</div><div class="l">Team rewards paid (all time)</div></div>''')
# 5. dashboard
s=s.replace('''      <div class="stat"><div class="n">${ugx(stats.withdrawAmount)}</div><div class="l">Total cashed out</div></div>
      <div class="stat"><div class="n">${ugx(stats.investedAmount)}</div><div class="l">Total invested</div></div>`;''','''      <div class="stat"><div class="n">${ugx(stats.withdrawAmount)}</div><div class="l">Total cashed out</div></div>`;''')
s=s.replace('''      <div class="stat"><div class="n">${stats.activeInvestments||0}</div><div class="l">Active plans</div></div>
''','''      <div class="stat"><div class="n" id="dashOnline">-</div><div class="l">Players in the arena now</div></div>
      <div class="stat"><div class="n" id="dashFees">-</div><div class="l">House fees (last 40 duels)</div></div>
''')
s=s.replace("  const r = await api('/admin/transactions/list', { limit: 12 });\n  if(staleTab('dashboard')) return;","  api('/admin/tapduel').then(d=>{ if(staleTab('dashboard')||d.status!=='success') return; if($('dashOnline')) $('dashOnline').textContent=d.online||0; if($('dashFees')) $('dashFees').textContent=ugx(d.earned||0); });\n  const r = await api('/admin/transactions/list', { limit: 12 });\n  if(staleTab('dashboard')) return;",1)
open(P,'w').write(s)
print('ok',len(s.split('\n')))
