const { chromium } = require('playwright'); const path=require('path');
const items = [
 // [text, weight, refWidthCss, label]
 ['SM SOHAN MAHMOUD',800,175,'name'],['ID: 1711756277',400,77.5,'p-row'],['Invite Code: 0RAAGB',400,113,'p-row2'],['Joined: 31 Aug 2026',400,110,'p-row3'],['Level 1',700,33.5,'level'],
 ['My Wallet',700,62,'wallet title'],['View All',400,42.5,'viewall'],['Available Balance',400,90,'avail'],['RM 0.00',800,91,'amount'],['Deposit',700,43,'deposit'],['Withdraw',700,55,'withdraw'],
 ['Total Points',400,54.5,'tp'],['Exchange',700,48,'exch'],['Total Earnings',400,60.5,'stat label'],['Total Withdrawal',400,72,'stat label2'],['0 Members',700,64,'stat val'],
 ['Quick Access',700,90,'qa title'],['My Team',600,42.5,'qa label'],['Transactions',600,60.5,'qa label2'],['Explore Now',700,70,'explore'],
 ['Platform Live Since',400,86.5,'plat'],['Launched On',400,54.5,'launched'],['01 Sep 2026',700,60.5,'launch date'],['Weekly Salary',800,71,'salary'],['Claim every week',400,68.5,'salary sub'],
 ['Products',800,96.5,'title'],['Choose a product and start earning',400,182.5,'sub'],['All Products',700,61.5,'chip'],['My Orders',700,52,'myorders'],['View your orders',400,65.5,'viewyour'],
 ['30 Days',600,36.5,'days'],['Active',700,29.5,'active'],['Daily Profit',400,42.5,'fig label'],['RM 4.00',700,43.5,'fig val'],['Earn daily profit and get attractive bonuses.',400,197,'earn'],['RM 70.00',800,78,'price'],['Buy Now',700,50,'buy'],['100% Secure',400,51,'secure'],['Price',400,21,'price lbl'],
 ['Lucky Draw',800,117,'lucky title'],['Use token, spin the wheel and win amazing',400,214.5,'lucky blurb'],['Your Tokens',400,53,'tokens'],['07:00 PM',700,61,'draw time'],['ENTER TOKEN TO ACTIVATE WHEEL',700,202.5,'enter'],['Enter your token number',400,143.5,'placeholder'],['ACTIVATE',700,59,'activate'],
 ["Note: Each token can only be used once. Token will be valid for today's",400,322,'note'],['10 LUCKY USERS WILL WIN DAILY!',700,208.5,'lucky note'],['Rewards will be credited instantly to your account.',400,238,'lucky sub'],['Home',500,26.5,'nav'],['Profile',700,30.5,'nav on'],
];
(async()=>{
 const b=await chromium.launch(); const p=await b.newPage();
 await p.setContent(`<link rel=stylesheet href="file://${path.join(__dirname,'..','design-system.css')}"><body style="font-family:Inter"></body>`);
 for(const [t,w,ref,l] of items){
  const wd=await p.evaluate(([t,w])=>{const s=document.createElement('span');s.style.cssText=`font:${w} 100px Inter;white-space:nowrap;position:absolute;font-feature-settings:"cv11","ss01"`;s.textContent=t;document.body.appendChild(s);return s.getBoundingClientRect().width},[t,w]);
  console.log(l.padEnd(14), (ref/wd*100).toFixed(1)+'px');
 }
 await b.close();
})();
