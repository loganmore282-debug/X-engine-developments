// TWO-WAY LANGUAGE SWEEP (Choco): run once per country. Côte d'Ivoire must show NO English sentence; Uganda must show NO French. French sweep (original description): signs in with a stubbed Firebase and a stubbed API, opens every screen/sheet and a set of empty-submit errors with the app in French (Côte d'Ivoire), and FAILS if any visible text is still an English sentence from the translation table or contains an unmistakably English word.
const { chromium } = require('playwright'); const http=require('http'),fs=require('fs'),path=require('path');
const RK = process.env.SWEEP_REGION;
if (!RK) { // driver: run the sweep for each country in its own process
  { // the table itself: a French cell that is still English (copied, or left behind by a rename) shows English to Cote d'Ivoire
    const src0 = fs.readFileSync(path.join(__dirname, 'user-src/original_module.js'), 'utf8'), a0 = src0.indexOf('var LANG_ROWS = ['), b0 = src0.indexOf('// ==== I18N TABLE: SHARED WITH THE ADMIN PANEL - END');
    const T = new Function(src0.slice(a0, b0) + ';return {R:LANG_ROWS,P:LANG_PATTERNS}')(), W0 = /(?<![\p{L}])(the|your|you|and|please|with|could|from|this|that|have|will|are|was|can|again|before|after|not|try|tap|failed|loading)(?![\p{L}])/iu, bad0 = [];
    for (const r of T.R.concat(T.P)) { const f0 = r[3]; if (!f0 || f0 === '=') continue; if (f0 === r[0] && / .* /.test(r[0])) bad0.push('same as English: ' + r[0]); else if (W0.test(f0) && !/[àâçéèêëîïôùûü]/.test(f0)) bad0.push('English words in the French cell: ' + f0); }
    if (bad0.length) { console.log('FRENCH TABLE HAS ENGLISH CELLS (' + bad0.length + '):'); bad0.forEach(x => console.log('  ' + x)); process.exit(1); }
  }
  const { spawnSync } = require('child_process'); let code = 0;
  for (const [k, port] of [['ci', 8863], ['ug', 8864]]) { const r = spawnSync(process.execPath, [__filename], { stdio: 'inherit', env: Object.assign({}, process.env, { SWEEP_REGION: k, SWEEP_PORT: String(port) }) }); if (r.status !== 0) code = 1; }
  process.exit(code);
}
const PORT = Number(process.env.SWEEP_PORT) || 8863;
const kit = require('./ui-kit.js');
const SWEEP=`()=>{const out=[],seen=new Set();
const vis=el=>{for(let n=el;n&&n.nodeType===1;n=n.parentElement){const st=getComputedStyle(n);if(st.display==='none'||st.visibility==='hidden'||st.opacity==='0')return false;}const r=el.getBoundingClientRect();return r.width>0&&r.height>0;};
const push=(t,el,k)=>{t=String(t||'').replace(/\\s+/g,' ').trim();if(!t)return;const key=k+t;if(seen.has(key))return;seen.add(key);out.push({t,k});};
const w=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT);
for(let n=w.nextNode();n;n=w.nextNode()){const p=n.parentElement;if(!p)continue;if(['SCRIPT','STYLE','TEXTAREA'].includes(p.tagName))continue;if(p.closest('[data-no-i18n]'))continue;if(!vis(p))continue;push(n.nodeValue,p,'text');}
for(const el of document.querySelectorAll('[placeholder],[aria-label],[title]')){if(el.closest('[data-no-i18n]'))continue;if(!vis(el))continue;for(const a of ['placeholder','aria-label','title'])if(el.hasAttribute(a))push(el.getAttribute(a),el,a);}
return out;}`;
const W = "await new Promise(r=>setTimeout(r,400));";
const STEPS=[
['home',"uiGo('home',null,{fast:true})"],['home-fab',"uiGo('home',null,{fast:true});"+W+"document.querySelector('.fab').click()"],['announcement',"STATE.settings.annEnabled=true;uiGo('home',null,{fast:true});"+W+"maybeShowAnnouncement()"],
['shop',"uiGo('shop',null,{fast:true})"],['shop-active',"uiGo('shop',null,{fast:true});"+W+"shopFilter('active')"],['shop-featured',"uiGo('shop',null,{fast:true});"+W+"shopFilter('featured')"],
['product',"uiGo('product',{key:'p1'},{fast:true})"],['product-soon',"uiGo('product',{key:'p6'},{fast:true})"],['buy-sheet',"uiGo('product',{key:'p1'},{fast:true});"+W+"openInvestConfirm('p1')"],['buy-low',"uiGo('product',{key:'p1'},{fast:true});"+W+"STATE.account.walletBalance=10;openInvestConfirm('p1')"],
['orders',"uiGo('orders',null,{fast:true})"],['orders-finished',"ORDERS.tab=1;uiGo('orders',null,{fast:true})"],['order',"uiGo('order',{id:'o1'},{fast:true})"],
['rewards',"uiGo('rewards',null,{fast:true})"],['spin',"uiGo('spin',null,{fast:true})"],['rewards-winners',"WHEEL.tab='winners';uiGo('spin',null,{fast:true})"],['wheel-result',"uiGo('spin',null,{fast:true});"+W+"wheelResultSheet({type:'cash',amount:3000})"],['wheel-lose',"uiGo('rewards',null,{fast:true});"+W+"wheelResultSheet({type:'cash',amount:0})"],
['profile',"uiGo('profile',null,{fast:true})"],['logout-dialog',"uiGo('profile',null,{fast:true});"+W+"confirmLogout()"],
['deposit',"uiGo('deposit',null,{fast:true})"],['deposit-usdt',"STATE.settings.usdtEnabled=true;STATE.settings.cardDepositEnabled=true;uiGo('deposit',null,{fast:true});"+W+"document.querySelector('[data-tab=usdt]').click()"],['deposit-card',"STATE.settings.usdtEnabled=true;STATE.settings.cardDepositEnabled=true;uiGo('deposit',null,{fast:true});"+W+"document.querySelector('[data-tab=card]').click()"],
['deposit-pay',"openDepositStatusModal(500,'0707070707')"],['deposit-pay-ok',"openDepositStatusModal(500,'0707070707');"+W+"setDepositStatusSuccess()"],['deposit-pay-fail',"openDepositStatusModal(500,'0707070707');"+W+"setDepositStatusFailed('')"],['deposit-pay-unknown',"openDepositStatusModal(500,'0707070707');"+W+"setDepositStatusUnknown()"],
['act-deposit',"uiGo('deposit',null,{fast:true});"+W+"document.getElementById('depAmount').value='';await depContinue();"],
['withdraw',"uiGo('withdraw',null,{fast:true})"],['withdraw-pin',"uiGo('withdraw',null,{fast:true});"+W+"document.getElementById('witAmount').value='50,000';wdSync();wdStart();"+W+"pinKey('1')"],['act-withdraw',"uiGo('withdraw',null,{fast:true});"+W+"wdStart()"],
['transactions',"uiGo('transactions',null,{fast:true})"],['transaction',"uiGo('transaction',{id:'t1'},{fast:true})"],['bank',"uiGo('bank',null,{fast:true})"],['act-bank',"uiGo('bank',null,{fast:true});"+W+"await submitWalletPage()"],
['team',"uiGo('team',null,{fast:true})"],['vip',"uiGo('vip',null,{fast:true})"],['checkin',"uiGo('checkin',null,{fast:true})"],['giftcode',"uiGo('giftcode',null,{fast:true})"],['act-giftcode',"uiGo('giftcode',null,{fast:true});"+W+"await submitChestKey()"],
['points',"uiGo('points',null,{fast:true})"],['act-points',"uiGo('points',null,{fast:true});"+W+"document.getElementById('ptsAmt').value='50';ptsSync();await ptsDo()"],['redeem',"uiGo('redeem',null,{fast:true})"],['redeem-confirm',"uiGo('redeem',null,{fast:true});"+W+"redeemDo('r1')"],
['salary-weekly',"uiGo('salary',{period:'weekly'},{fast:true})"],['salary-monthly',"uiGo('salary',{period:'monthly'},{fast:true})"],['salary-annual',"uiGo('salary',{period:'annual'},{fast:true})"],
['notifications',"uiGo('notifications',null,{fast:true})"],['notification',"uiGo('notification',{id:'n0'},{fast:true})"],['notification-delete',"uiGo('notification',{id:'n0'},{fast:true});"+W+"notifDelete()"],
['help',"uiGo('help',null,{fast:true})"],['settings',"uiGo('settings',null,{fast:true})"],['profile-edit',"uiGo('profileedit',null,{fast:true})"],['change-password',"uiGo('changepw',null,{fast:true})"],['act-change-password',"uiGo('changepw',null,{fast:true});"+W+"await submitLoginPasswordChange()"],
['pin-set',"uiGo('pinset',null,{fast:true})"],['about',"uiGo('about',null,{fast:true})"],['rules',"uiGo('rules',null,{fast:true})"],['terms',"uiGo('terms',null,{fast:true})"],['privacy',"uiGo('privacy',null,{fast:true})"],['app-download',"uiGo('appdownload',null,{fast:true})"],
['empty-orders',"uiGo('orders',null,{fast:true})"],['toast-ok',"notify('Purchase successful!',null,'ok')"],['toast-err',"notify('Network error. Try again.',null,'err')"],['dialog',"uiDialog({title:'Delete account',text:'Remove this payout account?',icon:'trash',tone:'red',ok:'Delete',cancel:'Cancel'})"],
['wave-form',"uiGo('deposit',null,{fast:true});"+W+"await openManualPayFlow(550)",'ci'],
];
const found=new Map(), errs=[];
(async()=>{
 const env=await kit.start({region:RK,port:PORT});
 async function mk(signed){const page=await env.open({signed,wait:signed?3000:1800});page.on('pageerror',e=>errs.push((signed?'in ':'out ')+String(e).slice(0,160)+' @'+(page.__step||'')));return page;}
 async function collect(page,label){let rows=[];try{rows=await page.evaluate("("+SWEEP+")()");}catch(e){errs.push(label+': '+e.message.slice(0,120));return;}for(const r of rows){const k=r.k+'|'+r.t;if(!found.has(k))found.set(k,new Set());found.get(k).add(label);}}
 let p=await mk(false);await collect(p,'login');await p.evaluate(()=>showAuthTab('register'));await p.waitForTimeout(600);await collect(p,'register');await p.evaluate(()=>showAuthTab('forgot'));await p.waitForTimeout(600);await collect(p,'forgot');await p.evaluate(()=>showAuthTab('login'));await p.waitForTimeout(300);await p.evaluate(()=>doLogin());await p.waitForTimeout(800);await collect(p,'login-empty');await p.evaluate(()=>showAuthTab('register'));await p.waitForTimeout(300);await p.evaluate(()=>doRegister());await p.waitForTimeout(800);await collect(p,'reg-empty');await p.evaluate(()=>openCountryPicker());await p.waitForTimeout(600);await collect(p,'country-picker');
 p=await mk(true);try{await p.evaluate(()=>closeAnnouncement())}catch(e){}
 for(const [l,js,only] of STEPS){if(only&&only!==RK)continue;p.__step=l;try{await p.evaluate(`(async()=>{${js}})()`);await p.waitForTimeout(900);await collect(p,l);await p.evaluate(()=>{try{mpClose()}catch(e){}try{uiCloseSheets()}catch(e){}try{uiDialogClose(false)}catch(e){}try{dismissNotify()}catch(e){}});await p.waitForTimeout(150);}catch(e){errs.push(l+': '+String(e).slice(0,120));}}
 errs.push(...env.errors.map(x=>'env '+x),...env.consoleErrors.map(x=>'console '+x));
 await env.close();

 const src=fs.readFileSync(path.join(__dirname,'user-src/original_module.js'),'utf8');
 const ta=src.indexOf('var LANG_ROWS = ['),tb=src.indexOf('// ==== I18N TABLE: SHARED WITH THE ADMIN PANEL - END');
 const {LANG_ROWS,LANG_PATTERNS}=new Function(src.slice(ta,tb)+';return {LANG_ROWS,LANG_PATTERNS}')();
 // an English source sentence from the table that is still on screen = a missed translation (strings French spells the same are exempt)
 const SAME=new Set(['Minutes','Transactions','Notifications','Promotions','Points','Type','Date','Code','Standard','Message','Choco','Min','Sec','Messages','Total','Recharge','Recharges','Mobile Money','USDT (TRC20)','Step 1','Step 2','copy','Account']);
 const EN=new Set(LANG_ROWS.filter(r=>r[3]&&r[3]!=='='&&!SAME.has(r[0])).map(r=>r[0]));
 const ENW=/(?<![\p{L}])(the|your|you|and|please|with|could|enter|from|this|that|have|will|are|was|can|again|before|after|not|try|tap|confirm|cancel|submit|failed|success|loading|wallet balance|withdrawal|deposit|invest|password|referral|network error|something went wrong)(?![\p{L}])/iu;
 const ALLOWED=/Côte d'Ivoire|FCFA|Uganda|UGX|CHOCO|Choco|Money|X{3,}|MarzPay|USDT|TRC20|TXID|MTN|Airtel|Orange|Moov|Telebirr|CBE|Commercial Bank of Ethiopia|Asset-\d|https?:\/\/\S+|Welcome to the app\.|Thanks for joining\.|Welcome\b|XOF|PIN|SMS|APP|OTP|VIP|Android|iPhone|WhatsApp|Telegram|Tron|\bID\b|FT|v2-hf?|Dear AMIR[^]*/g;
 // Uganda: any French in the page is a bug. Accented letters, common French words, or a French sentence from the table.
 const FR_ACCENT=/[àâäçéèêëîïôöùûüœÿÀÂÇÉÈÊÎÔÙÛ]/;
 const FRW=/(?<![\p{L}])(le|la|les|des|du|une|un|votre|vos|vous|pour|avec|dans|est|sont|pas|veuillez|retrait|dépôt|depot|mot de passe|solde|parrainage|réessayez|reessayez|confirmer|annuler|chargement|erreur|réseau|gains|équipe)(?![\p{L}])/iu;
 const FR_SENT=new Set(LANG_ROWS.filter(r=>r[3]&&r[3]!=='='&&r[3]!==r[0]).map(r=>r[3]));
 const bad=[];for(const [k,sc] of found){const kind=k.split('|')[0];const t=k.split('|').slice(1).join('|');if(kind==='placeholder'&&/^(Dear AMIR|https?:)/.test(t))continue;
  const left=t.replace(ALLOWED,' ');
  if(RK==='ug'){ if(t.trim().length<2)continue; if(FR_ACCENT.test(left)||FRW.test(left)||FR_SENT.has(t.trim()))bad.push(t+'   <'+[...sc].slice(0,2).join(',')+'>'); continue; }
  if(EN.has(t.trim())||ENW.test(left))bad.push(t+'   <'+[...sc].slice(0,2).join(',')+'>');}
 // Cote d'Ivoire, second net: a text that is NOT a French cell of the table (whole or as a template), has no French letter or French word and still has
 // plain English-looking words is a missed translation that the English-sentence check above cannot see (new screens, text built in code).
 if(RK==='ci'){
  const FRV=new Set(LANG_ROWS.map(r=>r[3]).filter(x=>x&&x!=='=')), FRP=LANG_PATTERNS.map(r=>r[3]).filter(x=>x&&x!=='=').map(x=>new RegExp('^'+String(x).replace(/[.*+?^${}()|[\]\\]/g,'\\$&').replace(/\\\{\d+\\\}/g,'[\\s\\S]*?')+'$'));
  const ENROW=new Set(LANG_ROWS.map(r=>r[0]));
  const FRSAME=/^(\d{1,2} (janv|févr|mars|avr|mai|juin|juil|août|sept|oct|nov|déc)\.? \d{4}|(janv|févr|mars|avr|mai|juin|juil|août|sept|oct|nov|déc)\.? \d{4}|Soumettre|Minutes|Transactions|Notifications|Promotions|Points|Type|Date|Code|Standard|Message|Total|Min|Sec|Messages|Recharge|Recharges|Mobile Money|Mobile|Account|Copy|OK|Support|Wave|Status|Transaction|ENGLISH|Frais|Ouvrir)$/i;
  const susp=[];for(const [k,sc] of found){const t=k.split('|').slice(1).join('|').trim();const left=t.replace(ALLOWED,' ').replace(/[0-9.,:%+\-/()#*&;'"!?|·•…_]+/g,' ').trim();
   if(!/[A-Za-z]{3}/.test(left))continue; if(/(janv|févr|mars|avr|mai|juin|juil|août|sept|oct|nov|déc)\.?\s*\d{4}/.test(t))continue; if(FRV.has(t)||FRP.some(re=>re.test(t))||FR_ACCENT.test(left)||FRW.test(left)||FRSAME.test(left)||/^(Frais|Ouvrir)\b/.test(left))continue;
   const words=left.split(/\s+/).filter(w=>/^[A-Za-z']{2,}$/.test(w)); if(!words.length)continue;
   susp.push(t+'   <'+[...sc].slice(0,2).join(',')+'>');}
  if(process.env.SWEEP_SUSPECTS){console.log('SUSPECTS ('+susp.length+'):');susp.forEach(x=>console.log('  '+x));}
  else if(susp.length){bad.push(...susp);}
 }
 if(errs.length){console.log('PAGE ERRORS',errs);process.exitCode=1;}
 if(bad.length){console.log((RK==='ug'?'FRENCH STILL VISIBLE IN UGANDA (':'ENGLISH STILL VISIBLE IN COTE D\'IVOIRE (')+bad.length+'):');bad.forEach(x=>console.log('  '+x));process.exitCode=1;}
 else console.log('PASS ('+RK+'): '+(RK==='ug'?'Uganda shows no French':'Cote d\'Ivoire shows no English')+' on '+found.size+' visible texts across the sign-in screens, every page and sheet');
})();
