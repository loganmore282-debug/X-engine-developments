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
const ROOT=path.join(__dirname,'user'), LANGC=RK==='ug'?'en':'fr';
const API=(fs.readFileSync(path.join(__dirname,'user-src/original_module.js'),'utf8').match(/API_BASE\s*=\s*'([^']+)'/)||[])[1];
if(!API) throw new Error('API_BASE not found');
const REGION=RK==='ug'?{key:'ug',name:'Uganda',currency:'UGX',dialCode:'256',localLength:9,prefixes:['7'],utcOffsetMin:180,isDefault:false,languages:['en'],defaultLang:'en',usesBareLocal:false,payoutProviders:['MTN Mobile Money','Airtel Money']}:{key:'ci',name:"Côte d'Ivoire",currency:'XOF',dialCode:'225',localLength:10,prefixes:['01','05','07'],utcOffsetMin:0,isDefault:true,languages:['fr'],defaultLang:'fr',usesBareLocal:true,payoutProviders:['Wave']};
const ACCOUNT={phone:'0707070707',walletBalance:12850,totalDeposited:20000,totalEarned:3100,totalWithdrawn:2000,totalInvested:12000,checkinStreak:3,lastCheckinAt:null,referralCode:'ET7Q4X',publicId:'00042',registrationDone:true,spins:2,team:{l1:2,l2:1,l3:0,commission:420},region:REGION};
const SETTINGS={minDeposit:300,minWithdraw:200,withdrawFeePct:15,withdrawMultiple:50,commL1:27,commL2:2,commL3:1,annEnabled:false,annTitle:'Welcome',annBody:'Welcome to the app.',depositPayAEnabled:true,openingCountdownEnabled:false,maintenanceMode:false,dailyCheckin:50,turntableEnabled:true,brandName:'Choco',withdrawWindowEnabled:true,withdrawOpenFrom:'06:00',withdrawOpenTo:'17:00',usdtRate:120,cardEnabled:true,usdtEnabled:true};
const PRODUCTS=[{key:'p1',name:'Asset-1',price:3000,cycle:150,expectedReturn:90000,dailyPayout:600,image:'',active:true,spinCount:2,open:true},{key:'p2',name:'Asset-2',price:9000,cycle:150,expectedReturn:270000,dailyPayout:1800,image:'',active:true,comingSoon:true,open:false,openMode:'soon'}];
const INV=[{id:'i1',tierKey:'p1',tierName:'Asset-1',assetKey:'p1',assetName:'Asset-1',amount:3000,expectedReturn:90000,payoutsMade:4,payoutsTotal:150,paidOut:2400,status:'running',createdAt:'2026-09-10T18:13:00Z'},{id:'i2',tierKey:'p2',tierName:'Asset-2',amount:9000,expectedReturn:270000,payoutsMade:150,payoutsTotal:150,paidOut:270000,status:'matured',createdAt:'2026-03-01T09:00:00Z'}];
const TX=[{id:'t1',type:'deposit',amount:5000,status:'completed',description:'Deposit: Paid',date:'12/09/2026',time:'14:02'},{id:'t2',type:'withdraw',amount:-2000,status:'pending',description:'Withdrawal: Processing',date:'13/09/2026',time:'09:41'},{id:'t3',type:'withdraw',amount:-2000,status:'failed',description:'Withdrawal: Rejected',date:'13/09/2026',time:'10:02'},{id:'t4',type:'turntable',amount:70,status:'completed',description:'Turntable win',date:'14/09/2026',time:'07:15'},{id:'t5',type:'welcome_bonus',amount:700,status:'completed',description:'Welcome Bonus',date:'01/09/2026',time:'08:00'},{id:'t6',type:'commission',amount:810,status:'completed',description:'Level 1 Commission',date:'02/09/2026',time:'11:20'},{id:'t7',type:'cashback',amount:600,status:'completed',description:'Daily cashback',date:'14/09/2026',time:'00:05'},{id:'t8',type:'invest',amount:-3000,status:'completed',description:'Bought Asset-1',date:'10/09/2026',time:'18:13'}];
const MSG=[{id:'m1',title:'Welcome',body:'Thanks for joining.',createdAt:'2026-09-01T08:00:00Z',read:false}];
const WALLET=[{id:'w1',provider:RK==='ug'?'MTN Mobile Money':'Wave',accountNumber:'0707070707',accountName:'Abebe K',isDefault:true}];
const ROUTES={'/public/settings':{status:'success',region:REGION,settings:SETTINGS},'/public/products':{status:'success',products:PRODUCTS},'/public/activity-feed':{status:'success',feed:[{kind:'deposit',phone:'251****4417',amount:3000},{kind:'withdraw',phone:'251****9022',amount:2500}]},
'/account':{status:'success',account:ACCOUNT,region:REGION},'/investments':{status:'success',investments:INV},'/transactions':{status:'success',transactions:TX,truncated:false},'/messages':{status:'success',messages:MSG},'/bank/list':{status:'success',accounts:WALLET},'/bank/supported-banks':{status:'success',banks:['CBE Birr','Telebirr']},
'/team/members':{status:'success',members:[{phone:'0911223344',invested:9000,createdAt:'2026-09-01T10:00:00Z'}]},'/team/stats':{status:'success',referralCode:'ET7Q4X',commRates:{l1:27,l2:2,l3:1},team:{l1:2,l2:1,l3:0},totalTeam:3,teamCommission:420,teamDeposits:12000,milestones:[{key:'m1',type:'count',target:3,reward:50,claimed:false},{key:'m2',type:'deposit',target:5000,reward:100,claimed:false}]}};
ROUTES['/public/pay-channels']={status:'success',channels:[{id:'c1',name:'Wave',kind:'wave',logo:''}]};
ROUTES['/deposit/manual/order']={status:'success',depositId:'d1',reference:'M1',amount:550,expiresAt:Date.now()+(29*60+47)*1000,channel:{id:'c1',name:'Wave',kind:'wave',logo:''},payLink:'https://pay.wave.com/m/test/',qrImage:'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='};
const FB_APP="export const initializeApp=()=>({});export const getApps=()=>[];";
const EMAIL=(RK==='ug'?'256707070707':'0707070707')+'@choco-platform.com';
const fbAuth=u=>"const user="+(u?"{uid:'u1',email:'"+EMAIL+"',getIdToken:async()=>'tok',getIdTokenResult:async()=>({claims:{auth_time:Math.floor(Date.now()/1000)}})}":"null")+";export const getAuth=()=>({currentUser:user});export const createUserWithEmailAndPassword=async()=>({user});export const signInWithEmailAndPassword=async()=>({user});export const signOut=async()=>{};export const updatePassword=async()=>{};export const reauthenticateWithCredential=async()=>{};export const EmailAuthProvider={credential:()=>({})};export const setPersistence=async()=>{};export const browserSessionPersistence={};export const onAuthStateChanged=(a,cb)=>{setTimeout(()=>cb(user),0);};";
const SWEEP=`()=>{const out=[],seen=new Set();
const vis=el=>{for(let n=el;n&&n.nodeType===1;n=n.parentElement){const st=getComputedStyle(n);if(st.display==='none'||st.visibility==='hidden'||st.opacity==='0')return false;}const r=el.getBoundingClientRect();return r.width>0&&r.height>0;};
const push=(t,el,k)=>{t=String(t||'').replace(/\\s+/g,' ').trim();if(!t)return;const key=k+t;if(seen.has(key))return;seen.add(key);out.push({t,k});};
const w=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT);
for(let n=w.nextNode();n;n=w.nextNode()){const p=n.parentElement;if(!p)continue;if(['SCRIPT','STYLE','TEXTAREA'].includes(p.tagName))continue;if(p.closest('[data-no-i18n]'))continue;if(!vis(p))continue;push(n.nodeValue,p,'text');}
for(const el of document.querySelectorAll('[placeholder],[aria-label],[title]')){if(el.closest('[data-no-i18n]'))continue;if(!vis(el))continue;for(const a of ['placeholder','aria-label','title'])if(el.hasAttribute(a))push(el.getAttribute(a),el,a);}
return out;}`;
const STEPS=[
['home',"showPage('home')"],['assets',"showPage('assets')"],['assets-tab2',"showPage('assets');await new Promise(r=>setTimeout(r,400));switchAssetsTab('invested')"],['network',"showPage('network')"],['account',"showPage('account')"],
['deposit',"openDepositSheet()"],['deposit-card',"openDepositSheet();await new Promise(r=>setTimeout(r,400));selectDepMethod('card')"],['deposit-usdt',"openDepositSheet();await new Promise(r=>setTimeout(r,400));selectDepMethod('usdt')"],
['withdraw',"openWithdrawSheet()"],['wallet',"openWalletSheet()"],['wallet-edit',"openWalletSheet();await new Promise(r=>setTimeout(r,400));toggleWalletEdit(true)"],['balance-record',"openBalanceRecordSheet()"],
['messages',"openMessagesSheet()"],['msg-detail',"openMessagesSheet();await new Promise(r=>setTimeout(r,500));const row=document.querySelector('.msg-row,.msg-item');if(row)row.click();"],
['login-pw',"openChangeLoginPasswordSheet()"],['trade-pw',"openChangeTradePasswordSheet()"],['about',"openAboutSheet()"],['help',"openHelpSheet()"],['rules',"openRulesSheet()"],['support',"openSupportSheet()"],['security',"openSecuritySettingsSheet()"],
['chest',"openChestSheet()"],['checkin',"openCheckinSheet()"],['task-center',"openTaskCenter()"],['all-referrals',"openAllReferralsSheet()"],['statement',"openTransactionStatement()"],
['act-deposit',"openDepositSheet();await new Promise(r=>setTimeout(r,500));await submitDeposit();"],
['act-deposit-card',"openDepositSheet();await new Promise(r=>setTimeout(r,500));selectDepMethod('card');await new Promise(r=>setTimeout(r,300));await doCardDeposit();"],
['act-usdt-intent',"openDepositSheet();await new Promise(r=>setTimeout(r,500));selectDepMethod('usdt');await new Promise(r=>setTimeout(r,300));await doUsdtIntent();"],
['act-usdt-submit',"openDepositSheet();await new Promise(r=>setTimeout(r,500));selectDepMethod('usdt');await new Promise(r=>setTimeout(r,300));await doUsdtDeposit();"],
['act-withdraw',"openWithdrawSheet();await new Promise(r=>setTimeout(r,500));await submitWithdraw();"],
['act-wallet',"openWalletSheet();await new Promise(r=>setTimeout(r,400));toggleWalletEdit(true);await new Promise(r=>setTimeout(r,300));await submitWallet();"],
['act-loginpw',"openChangeLoginPasswordSheet();await new Promise(r=>setTimeout(r,400));await submitLoginPasswordChange();"],
['act-tradepw',"openChangeTradePasswordSheet();await new Promise(r=>setTimeout(r,400));await submitTradePasswordChange();"],
['act-checkin',"openCheckinSheet();await new Promise(r=>setTimeout(r,500));await submitCheckin();"],
['act-chest',"openChestSheet();await new Promise(r=>setTimeout(r,500));await submitChestKey();"],
['act-statement-tab',"openTransactionStatement();await new Promise(r=>setTimeout(r,500));switchStatementCategory('withdraw')"],
['act-balance-tabs',"openBalanceRecordSheet('deposit')"],
['act-hide',"toggleEarningsVisibility()"],
['wave-form',"STATE.settings.manualPay=true;openDepositSheet()",'ci'],
['wave-loader',"STATE.settings.manualPay=true;openManualPayFlow(550);await new Promise(r=>setTimeout(r,250))",'ci'],
['wave-pay-app',"STATE.settings.manualPay=true;openManualPayFlow(550);await new Promise(r=>setTimeout(r,2600))",'ci'],
['wave-pay-qr',"STATE.settings.manualPay=true;openManualPayFlow(550);await new Promise(r=>setTimeout(r,2600));wvTab('qr');await new Promise(r=>setTimeout(r,700))",'ci'],
['act-withdraw-picker',"openWithdrawSheet();await new Promise(r=>setTimeout(r,500));toggleWitWalletPicker()"],
['country-picker',"openCountryPicker()"],
['turntable',"openTurntable()"],['turntable-spin',"openTurntable();await new Promise(r=>setTimeout(r,600));await ttSpin()"],
['coming-soon',"openInvestConfirm('p1')"],
['invest-confirm',"openInvestConfirm('p1')"],['notify',"notify('Network error. Try again.')"],['confirm',"openSimpleConfirm('Confirm','Enter a valid amount.',()=>{})"],
['deposit-status',"openDepositStatusModal(500,'0707070707','')"],['info',"openInfoSheet('about')"],
];
const found=new Map(), errs=[];
const srv=http.createServer((q,r)=>{let f=path.join(ROOT,q.url.split('?')[0]);if(f.endsWith('/'))f+='index.html';fs.readFile(f,(e,d)=>{if(e){r.statusCode=404;return r.end();}r.setHeader('content-type',f.endsWith('.html')?'text/html':f.endsWith('.js')?'text/javascript':'application/octet-stream');r.end(d);});}).listen(PORT,async()=>{
 const b=await chromium.launch(); const ctx=await b.newContext({viewport:{width:390,height:844},serviceWorkers:'block'});
 async function mk(signed){const page=await ctx.newPage();page.on('pageerror',e=>errs.push((signed?'in ':'out ')+String(e).slice(0,160)+' @'+(page.__step||'')));
  await page.route(API+'/**',r=>{const u=new URL(r.request().url());const k=Object.keys(ROUTES).find(k=>u.pathname.endsWith(k));r.fulfill({status:200,contentType:'application/json',body:JSON.stringify(k?ROUTES[k]:{status:'success'})});});
  await page.route('https://fonts.googleapis.com/**',r=>r.fulfill({status:200,contentType:'text/css',body:''}));
  await page.route(/firebase-app\.js/,r=>r.fulfill({status:200,contentType:'text/javascript',body:FB_APP}));
  await page.route(/firebase-auth\.js/,r=>r.fulfill({status:200,contentType:'text/javascript',body:fbAuth(signed)}));
  await page.addInitScript(`try{localStorage.setItem('choco_region','${RK}')}catch(e){}`);
  await page.goto('http://127.0.0.1:'+PORT+'/index.html',{waitUntil:'commit'});await page.waitForTimeout(signed?4500:3500);return page;}
 async function collect(page,label){const SH=process.env.SWEEP_SHOTS;if(SH&&['login','register','home0','assets','network','deposit','withdraw','country-picker','statement','about','wave-form'].includes(label)){try{fs.mkdirSync(SH,{recursive:true});await page.screenshot({path:path.join(SH,RK+'-'+label+'.png')});}catch(e){}}
 let rows=[];try{rows=await page.evaluate("("+SWEEP+")()");}catch(e){errs.push(label+': '+e.message.slice(0,120));return;}for(const r of rows){const k=r.k+'|'+r.t;if(!found.has(k))found.set(k,new Set());found.get(k).add(label);}}
 let p=await mk(false);await collect(p,'login');await p.evaluate(()=>showAuthTab('register'));await p.waitForTimeout(600);await collect(p,'register');await p.evaluate(()=>showAuthTab('forgot'));await p.waitForTimeout(600);await collect(p,'forgot');await p.evaluate(()=>showAuthTab('login'));await p.waitForTimeout(300);await p.evaluate(()=>doLogin());await p.waitForTimeout(800);await collect(p,'login-empty');await p.evaluate(()=>showAuthTab('register'));await p.waitForTimeout(300);await p.evaluate(()=>doRegSendOtp());await p.waitForTimeout(800);await collect(p,'reg-send-empty');await p.evaluate(()=>doRegister());await p.waitForTimeout(800);await collect(p,'reg-empty');await p.evaluate(()=>showAuthTab('forgot'));await p.waitForTimeout(300);await p.close();
 p=await mk(true);try{await p.evaluate(()=>closeAnnouncement())}catch(e){}
 await collect(p,'home0');
 for(const [l,js,only] of STEPS){if(only&&only!==RK)continue;p.__step=l;try{await p.evaluate(`(async()=>{${js}})()`);await p.waitForTimeout(650);await collect(p,l);if(process.env.DBG)console.log(l,await p.evaluate(()=>STATE.page+' | '+document.body.innerText.replace(/\s+/g,' ').slice(0,100)));await p.evaluate(()=>{try{mpClose()}catch(e){}try{closeSheet()}catch(e){}try{closeAnnouncement()}catch(e){}try{closeLangPicker()}catch(e){}try{closeNotify()}catch(e){}try{closeDepositStatusModal()}catch(e){}});await p.waitForTimeout(150);}catch(e){errs.push(l+': '+String(e).slice(0,120));}}
 await b.close();srv.close();

 const src=fs.readFileSync(path.join(__dirname,'user-src/original_module.js'),'utf8');
 const ta=src.indexOf('var LANG_ROWS = ['),tb=src.indexOf('// ==== I18N TABLE: SHARED WITH THE ADMIN PANEL - END');
 const {LANG_ROWS,LANG_PATTERNS}=new Function(src.slice(ta,tb)+';return {LANG_ROWS,LANG_PATTERNS}')();
 // an English source sentence from the table that is still on screen = a missed translation (strings French spells the same are exempt)
 const SAME=new Set(['Choco','Min','Sec','Messages','Total','Recharge','Recharges','Mobile Money','USDT (TRC20)','Step 1','Step 2','copy','Account']);
 const EN=new Set(LANG_ROWS.filter(r=>r[3]&&r[3]!=='='&&!SAME.has(r[0])).map(r=>r[0]));
 const ENW=/(?<![\p{L}])(the|your|you|and|please|with|could|enter|from|this|that|have|will|are|was|can|again|before|after|not|try|tap|confirm|cancel|submit|failed|success|loading|wallet balance|withdrawal|deposit|invest|password|referral|network error|something went wrong)(?![\p{L}])/iu;
 const ALLOWED=/Côte d'Ivoire|FCFA|Uganda|UGX|CHOCO|Choco|Money|X{3,}|MarzPay|USDT|TRC20|TXID|MTN|Airtel|Orange|Moov|Telebirr|CBE|Commercial Bank of Ethiopia|Asset-\d|https?:\/\/\S+|Welcome to the app\.|Thanks for joining\.|Welcome\b|XOF|PIN|SMS|APP|OTP|Tron|\bID\b|FT|v2-hf?|Dear AMIR[^]*/g;
 // Uganda: any French in the page is a bug. Accented letters, common French words, or a French sentence from the table.
 const FR_ACCENT=/[àâäçéèêëîïôöùûüœÿÀÂÇÉÈÊÎÔÙÛ]/;
 const FRW=/(?<![\p{L}])(le|la|les|des|du|une|un|votre|vos|vous|pour|avec|dans|est|sont|pas|veuillez|retrait|dépôt|depot|mot de passe|solde|parrainage|réessayez|reessayez|confirmer|annuler|chargement|erreur|réseau|gains|équipe)(?![\p{L}])/iu;
 const FR_SENT=new Set(LANG_ROWS.filter(r=>r[3]&&r[3]!=='='&&r[3]!==r[0]).map(r=>r[3]));
 const bad=[];for(const [k,sc] of found){const kind=k.split('|')[0];const t=k.split('|').slice(1).join('|');if(kind==='placeholder'&&/^(Dear AMIR|https?:)/.test(t))continue;
  const left=t.replace(ALLOWED,' ');
  if(RK==='ug'){ if(FR_ACCENT.test(left)||FRW.test(left)||FR_SENT.has(t.trim()))bad.push(t+'   <'+[...sc].slice(0,2).join(',')+'>'); continue; }
  if(EN.has(t.trim())||ENW.test(left))bad.push(t+'   <'+[...sc].slice(0,2).join(',')+'>');}
 // Cote d'Ivoire, second net: a text that is NOT a French cell of the table (whole or as a template), has no French letter or French word and still has
 // plain English-looking words is a missed translation that the English-sentence check above cannot see (new screens, text built in code).
 if(RK==='ci'){
  const FRV=new Set(LANG_ROWS.map(r=>r[3]).filter(x=>x&&x!=='=')), FRP=LANG_PATTERNS.map(r=>r[3]).filter(x=>x&&x!=='=').map(x=>new RegExp('^'+String(x).replace(/[.*+?^${}()|[\]\\]/g,'\\$&').replace(/\\\{\d+\\\}/g,'[\\s\\S]*?')+'$'));
  const ENROW=new Set(LANG_ROWS.map(r=>r[0]));
  const FRSAME=/^(Total|Min|Sec|Messages|Recharge|Recharges|Mobile Money|Mobile|Account|Copy|OK|Support|Wave|Status|Transaction|ENGLISH|Frais|Ouvrir)$/i;
  const susp=[];for(const [k,sc] of found){const t=k.split('|').slice(1).join('|').trim();const left=t.replace(ALLOWED,' ').replace(/[0-9.,:%+\-/()#*&;'"!?|·•…_]+/g,' ').trim();
   if(!/[A-Za-z]{3}/.test(left))continue; if(FRV.has(t)||FRP.some(re=>re.test(t))||FR_ACCENT.test(left)||FRW.test(left)||FRSAME.test(left)||/^(Frais|Ouvrir)\b/.test(left))continue;
   const words=left.split(/\s+/).filter(w=>/^[A-Za-z']{2,}$/.test(w)); if(!words.length)continue;
   susp.push(t+'   <'+[...sc].slice(0,2).join(',')+'>');}
  if(process.env.SWEEP_SUSPECTS){console.log('SUSPECTS ('+susp.length+'):');susp.forEach(x=>console.log('  '+x));}
  else if(susp.length){bad.push(...susp);}
 }
 if(errs.length){console.log('PAGE ERRORS',errs);process.exitCode=1;}
 if(bad.length){console.log((RK==='ug'?'FRENCH STILL VISIBLE IN UGANDA (':'ENGLISH STILL VISIBLE IN COTE D\'IVOIRE (')+bad.length+'):');bad.forEach(x=>console.log('  '+x));process.exitCode=1;}
 else console.log('PASS ('+RK+'): '+(RK==='ug'?'Uganda shows no French':'Cote d\'Ivoire shows no English')+' on '+found.size+' visible texts across the sign-in screens, every page and sheet');
});
