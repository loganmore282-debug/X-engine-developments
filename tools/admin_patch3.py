import re
P='/tmp/claude-0/td-wt/tapduel/admin-src/index.html'
s=open(P).read()
n0=len(s)
# money section
s=s.replace('<div><label>Daily check-in reward (UGX)</label><input id="sCheckin" type="number" value="${esc(v(\'dailyCheckin\',500))}"></div>','')
s=re.sub(r"\n      \$\{sw\('sReqInvest','Member must own a product before withdrawing',s\.requireInvestToWithdraw!==false\)\}","",s)
s=s.replace("<label>Level 1 reward (%)</label>","<label>Level 1 reward (% of the house fee)</label>").replace("<label>Level 2 reward (%)</label>","<label>Level 2 reward (% of the house fee)</label>").replace("<label>Level 3 reward (%)</label>","<label>Level 3 reward (% of the house fee)</label>")
s=s.replace("dailyCheckin:num('sCheckin'), ","").replace("requireInvestToWithdraw:$('sReqInvest').checked, ","")
# welcome message section -> removed (the app has no welcome dialog / ticker)
a=s.index('    <h2 class="sec">Welcome message</h2>'); b=s.index('    <h2 class="sec">Customer Service</h2>')
s=s[:a]+s[b:]
s=re.sub(r"\n  \$\('saveAnn'\)\.onclick = .*?\n","\n",s,count=1)
s=s.replace("[['sAnnBody','annSize',28],['sAbout','aboutSize',26],['sRules','rulesSize',26]]","[['sAbout','aboutSize',26],['sRules','rulesSize',26]]")
# customer service: Service and Channel links on Home
a=s.index('    <h2 class="sec">Customer Service</h2>'); b=s.index('    <h2 class="sec">About us and Regulation</h2>')
cs='''    <h2 class="sec">Customer Service (the Service and Channel buttons on Home)</h2>
    <div class="panel-card">
      <label>Service link (WhatsApp or Telegram, a full https link)</label><input id="spWa" value="${esc(v('whatsappContact','')||v('supportTelegram',''))}" placeholder="https://wa.me/256700000000">
      <label>Channel link (WhatsApp channel/group or Telegram channel)</label><input id="spCh" value="${esc(v('whatsappGroup','')||v('telegramChannel',''))}" placeholder="https://whatsapp.com/channel/...">
      <label>Online time</label><input id="spHr" value="${esc(v('supportHours','9:00 AM-7:00 PM'))}" placeholder="9:00 AM-7:00 PM">
      <label>Support email (optional)</label><input id="spEm" value="${esc(v('supportEmail',''))}" placeholder="support@yourdomain.com">
      <button class="btn block" id="saveSupport" style="margin-top:10px">Save</button>
    </div>
'''
s=s[:a]+cs+s[b:]
s=re.sub(r"  \$\('saveSupport'\)\.onclick = .*?\n","  $('saveSupport').onclick = () => { const wa=$('spWa').value.trim(), ch=$('spCh').value.trim(); const isTg=u=>/^(https?:\\/\\/)?(t\\.me|telegram\\.me)\\//i.test(u)||/^@/.test(u); save({ whatsappContact:isTg(wa)?'':wa, supportTelegram:isTg(wa)?wa:'', whatsappGroup:isTg(ch)?'':ch, telegramChannel:isTg(ch)?ch:'', supportHours:$('spHr').value.trim(), supportEmail:$('spEm').value.trim() }, 'Saved'); };\n",s,count=1)
open(P,'w').write(s)
print(n0,len(s))
