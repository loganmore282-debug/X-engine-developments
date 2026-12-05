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
# replace renderPayMethods with the gateway chooser and drop its manual-pay helpers
i,e=find_fn(s,'async function renderPayMethods(')
new_pay = r'''async function renderPayMethods(){
  const st = await api('/admin/settings');
  if (staleTab('paymethods')) return;
  if (!st || st.status!=='success'){ $('content').innerHTML='<div class="panel-card" style="color:var(--danger)">Could not load the payment settings.</div>'; return; }
  const v = (k,d)=> ((st.settings||{})[k]!=null ? st.settings[k] : d);
  const dep = normalizeProv(v('depositMethod','marzpay')), wit = v('withdrawMethod','follow');
  const radio = (name,id,val,checked,label,note)=>`<label style="width:auto;display:flex;align-items:center;gap:10px;margin-bottom:8px"><input type="radio" name="${name}" id="${id}" value="${val}" ${checked?'checked':''} style="width:auto"> ${label}${note?` <span class="muted" style="font-weight:400;font-size:11.5px">${note}</span>`:''}</label>`;
  $('content').innerHTML = `
    <h2 class="sec">Payments</h2>
    <div class="panel-card">
      <p class="muted" style="margin:0 0 10px">Members deposit and withdraw with MTN and Airtel mobile money. The gateway you choose here sends the payment request to their phone and pays withdrawals out. Its keys are kept in the server's secrets, never here.</p>
      <label>Deposit gateway</label>
      ${radio('depGateway','depGatewayMarz','marzpay',dep==='marzpay','MarzPay')}
      ${radio('depGateway','depGatewayPesa','pesajet',dep==='pesajet','PesaJet')}
      ${radio('depGateway','depGatewayTavu','tavupay',dep==='tavupay','TavuPay')}
      <h2 class="sec" style="margin:16px 0 4px">Withdrawals</h2>
      <p class="muted" style="margin:0 0 8px">Follows the deposit gateway by default. Pin a different one only if deposits and withdrawals should differ.</p>
      ${radio('witMethod','witMethodFollow','follow',wit==='follow','Follow the deposit gateway')}
      ${radio('witMethod','witMethodMarz','marzpay',wit==='marzpay'||wit==='automatic','Always automatic (MarzPay sends payouts)')}
      ${radio('witMethod','witMethodPesa','pesajet',wit==='pesajet','Always automatic (PesaJet sends payouts)')}
      ${radio('witMethod','witMethodTavu','tavupay',wit==='tavupay','Always automatic (TavuPay sends payouts)')}
      ${radio('witMethod','witMethodManual','manual',wit==='manual','Always by hand (you send payouts yourself)')}
      <button class="btn block" id="saveDepMethod" style="margin-top:10px">Save payment settings</button>
    </div>`;
  $('saveDepMethod').addEventListener('click', async()=>{
    const gateway = document.querySelector('input[name="depGateway"]:checked').value;
    const witMethod = (document.querySelector('input[name="witMethod"]:checked')||{}).value || 'follow';
    const d = await api('/admin/settings/update', { settings: { depositMethod: gateway, withdrawMethod: witMethod } });
    const payoutProv = witMethod==='follow' ? (gateway==='tavupay'?'marzpay':gateway) : witMethod;
    toast(d.status==='success' ? `Saved. Deposits: ${PROVIDER_LABEL[normalizeProv(gateway)]}. Payouts: ${PROVIDER_LABEL[normalizeProv(payoutProv)]}.` : (d.message||'Failed'), d.status==='success'?'ok':'err');
  });
}
'''
s=s[:i]+new_pay+s[e:]
# the duels tab + the messages tab
extra = r'''
// ── DUELS ──
async function renderDuels(silent){
  const r = await api('/admin/tapduel');
  if (staleTab('duels')) return;
  if (!r || r.status!=='success'){ if(!silent) $('content').innerHTML='<div class="panel-card" style="color:var(--danger)">Could not load Tap Duel.</div>'; return; }
  const rows = (r.duels||[]).map(d=>`<tr><td>${esc(fdate(d.at))}</td><td>${ugx(d.stake)}</td><td>${esc(d.seconds)}s</td><td>${esc((d.taps||[0,0]).join(' : '))}</td><td>${d.draw?'Draw':ugx(d.payout)}</td><td>${d.draw?'-':ugx(d.fee)}</td></tr>`).join('');
  if (silent && $('duelList') && !contentHasFocus()){
    $('duelOnline').textContent = r.online||0; $('duelEarned').textContent = ugx(r.earned||0);
    $('duelList').innerHTML = rows ? `<div class="table-scroll"><table><thead><tr><th>When</th><th>Stake</th><th>Round</th><th>Taps</th><th>Winner paid</th><th>Fee</th></tr></thead><tbody>${rows}</tbody></table></div>` : '<p class="muted">No duels played yet.</p>';
    return;
  }
  if (silent) return;
  $('content').innerHTML = `
    <h2 class="sec">Tap Duel</h2>
    <div class="cards">
      <div class="stat"><div class="n" id="duelOnline">${r.online||0}</div><div class="l">Players in the arena now</div></div>
      <div class="stat"><div class="n" id="duelEarned">${ugx(r.earned||0)}</div><div class="l">House fees (last 40 duels)</div></div>
    </div>
    <div class="panel-card" id="duelCard">
      <div class="switch-row"><span><b>Tap Duel is on</b> <span class="muted">(members can play only while this is on)</span></span><label style="width:auto;margin:0"><input type="checkbox" id="duelOn" style="width:auto" ${r.enabled?'checked':''}></label></div>
      <p class="muted" style="margin:10px 0 6px">Two members put in the same stake and tap a big circle for the same number of seconds. The one with more taps takes both stakes, less the fee on the loser's stake. Equal taps: both stakes go back, no fee. Nobody to play against within 30 seconds: the stake goes back.</p>
      <label>Stakes in UGX (whole numbers, comma between, up to 8)</label><input id="duelStakes" placeholder="2500, 5000, 15000, 50000, 200000, 500000" value="${esc((r.stakes||[]).join(', '))}">
      <label>Round lengths in seconds (comma between, up to 5)</label><input id="duelSeconds" placeholder="10, 20, 30" value="${esc((r.seconds||[]).join(', '))}">
      <div class="row" style="gap:8px;margin-top:6px">
        <div style="flex:1"><label>House fee % (taken from the loser's stake, 0 = none)</label><input id="duelFee" type="number" min="0" max="50" step="any" inputmode="decimal" value="${esc(r.feePct)}"></div>
        <div style="flex:1"><label>Most taps counted per second (6 to 20)</label><input id="duelTps" type="number" min="6" max="20" step="1" inputmode="numeric" value="${esc(r.maxTps)}"></div>
      </div>
      <label style="display:flex;align-items:center;gap:8px;margin-top:10px"><input id="duelDep" type="checkbox" style="width:auto" ${r.needsDeposit?'checked':''}> Only members who have made a deposit can play</label>
      <button class="btn block" id="saveDuel" style="margin-top:10px">Save Tap Duel</button>
    </div>
    <h2 class="sec">Latest duels</h2>
    <div class="panel-card" id="duelList">${rows ? `<div class="table-scroll"><table><thead><tr><th>When</th><th>Stake</th><th>Round</th><th>Taps</th><th>Winner paid</th><th>Fee</th></tr></thead><tbody>${rows}</tbody></table></div>` : '<p class="muted">No duels played yet.</p>'}</div>`;
  $('saveDuel').addEventListener('click', async()=>{
    const list = (x)=>String(x).split(/[,\s]+/).filter(Boolean);
    const stakes = list($('duelStakes').value), seconds = list($('duelSeconds').value);
    if (!stakes.length || stakes.some(x=>!/^\d+$/.test(x))) { toast('Stakes must be whole numbers, like 2500, 5000.','err'); return; }
    if (!seconds.length || seconds.some(x=>!/^\d+$/.test(x))) { toast('Round lengths must be whole seconds, like 10, 20, 30.','err'); return; }
    const d = await api('/admin/tapduel/save', { enabled: $('duelOn').checked, stakes: stakes.map(Number), seconds: seconds.map(Number), feePct: +$('duelFee').value, maxTps: +$('duelTps').value, needsDeposit: $('duelDep').checked });
    toast(d.status==='success'?'Tap Duel saved':(d.message||'Failed'), d.status==='success'?'ok':'err');
  });
}

// ── MESSAGES ──
async function renderMessages(){
  const r = await api('/admin/messages/list');
  if(staleTab('messages')) return;
  const list = r.messages||[];
  $('content').innerHTML = `
    <h2 class="sec">Messages</h2>
    <div class="panel-card">
      <div class="muted" style="font-size:12px;margin-bottom:8px">Broadcast to every member's Messages inbox (Account > Messages). Leave the ID blank to post a new message; fill it to edit an existing one.</div>
      <div class="row">
        <div style="flex:2"><label>Title</label><input id="mTitle" type="text" maxlength="200" placeholder="Welcome to Tap Duel"></div>
        <div><label>ID (blank = new)</label><input id="mId" type="text" placeholder="new"></div>
      </div>
      <div style="margin-top:6px"><label>Message</label><textarea id="mBody" rows="5" maxlength="4000" placeholder="Write the message members will read..."></textarea></div>
      <button class="btn" id="mSave" style="margin-top:10px">Post message</button>
    </div>
    <h3 class="sec" style="margin-top:18px">Posted messages</h3>
    ${list.length ? list.map(m=>`
      <div class="panel-card" style="margin-bottom:10px">
        <div style="font-weight:700">${esc(m.title||'')}</div>
        <div class="muted" style="font-size:11.5px;margin:2px 0 6px">${esc(m.id)} &middot; ${esc(m.date||'')} ${esc(m.time||'')}</div>
        <div style="font-size:13px;white-space:pre-line">${esc(m.body||'')}</div>
        <div style="margin-top:10px;display:flex;gap:8px"><button class="btn sm" data-medit="${esc(m.id)}">Edit</button><button class="btn sm danger" data-mdel="${esc(m.id)}">Delete</button></div>
      </div>`).join('') : '<div class="muted">No messages posted yet.</div>'}`;
  $('mSave').addEventListener('click', async ()=>{
    const title = $('mTitle').value.trim(), body = $('mBody').value.trim();
    if(!title) return toast('Enter a title','err'); if(!body) return toast('Enter the message','err');
    const d = await api('/admin/messages/save', { id: $('mId').value.trim(), title, body });
    toast(d.status==='success'?'Message posted':(d.message||'Failed'), d.status==='success'?'ok':'err');
    if(d.status==='success') renderMessages();
  });
  document.querySelectorAll('[data-medit]').forEach(b=>b.addEventListener('click',()=>{ const m = list.find(x=>x.id===b.dataset.medit); if(!m) return; $('mId').value = m.id; $('mTitle').value = m.title||''; $('mBody').value = m.body||''; window.scrollTo({ top:0, behavior:'smooth' }); }));
  document.querySelectorAll('[data-mdel]').forEach(b=>b.addEventListener('click',async()=>{
    if(!confirm('Delete this message? It disappears from every member\'s inbox.')) return;
    const d = await api('/admin/messages/delete', { id: b.dataset.mdel });
    toast(d.status==='success'?'Deleted':(d.message||'Failed'), d.status==='success'?'ok':'err');
    if(d.status==='success') renderMessages();
  }));
}
'''
# insert before "// ── ANALYTICS ──"
k=s.index('// ── ANALYTICS ──'); s=s[:k]+extra.lstrip('\n')+'\n'+s[k:]
# tx labels for duel types (the server writes tapduel_* types)
if "tapduel_stake" not in s:
    s=s.replace("investment_refund:","tapduel_stake: 'Tap Duel stake', tapduel_win: 'Tap Duel win', tapduel_refund: 'Tap Duel stake returned', tapduel_fee: 'Tap Duel house fee',\n  investment_refund:",1)
open(P,'w').write(s)
print('ok')
