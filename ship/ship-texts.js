'use strict';
// Every wording a member reads on a screen that the owner may want to change, in ONE list. The admin panel (Texts tab) edits these; the server sends the
// current values to the app inside /public/settings as `texts` (an owner's edit if there is one, else the default below); the app shows them with T(key).
// Tokens in curly braces ({min}, {max}, {fee}, {from}, {to}, {l1}, {l2}, {l3}, {app}) are filled in by the app with the live figures.
// To make a new wording editable: add a row here, and read it in the app with T('key'). Nothing else is needed.
const TEXTS = [
  // ── Login and Create an account banners ──
  { key: 'authLoginTitle', group: 'Login page banner', label: 'Banner big words', def: 'Smart investing for' },
  { key: 'authLoginText', group: 'Login page banner', label: 'Banner small words', def: 'smarter living' },
  { key: 'authRegTitle', group: 'Create an account banner', label: 'Banner big words', def: 'Join us and earn money together!' },
  { key: 'authRegText', group: 'Create an account banner', label: 'Banner small words', def: '' },
  // ── Home ──
  { key: 'homeListTitle', group: 'Home', label: 'Product list heading', def: 'Investment list' },
  { key: 'homeNote', group: 'Home', label: 'Red note beside the heading', def: 'income is paid to your balance' },
  // ── Product details ──
  { key: 'productDesc', group: 'Product details page', label: 'Description (for a product with none of its own)', rows: 3, def: 'After purchase, your income is calculated automatically every 24 hours and added to your balance.' },
  // ── Welcome announcement ──
  { key: 'annTitle', group: 'Welcome announcement', label: 'Title', def: 'Platform announcement' },
  { key: 'annBody', group: 'Welcome announcement', label: 'Message (scrolls when long)', rows: 8,
    def: 'Welcome to {app}!\n\nInvest in a product, and its income is added to your balance every day.\n\nInvite friends with your link and earn a reward on every purchase they make.\n\nNeed help? Our customer service is online 24/7.' },
  { key: 'annJoinTitle', group: 'Welcome announcement', label: 'Join button title', def: 'Telegram group' },
  { key: 'annJoinText', group: 'Welcome announcement', label: 'Join button small words', def: 'Join the official group' },
  // ── Customer service ──
  { key: 'csHeroTitle', group: 'Customer service page', label: 'Top card title', def: 'Online service' },
  { key: 'csHeroHours', group: 'Customer service page', label: 'Top card hours', def: '24/7' },
  { key: 'csHeroText', group: 'Customer service page', label: 'Top card text', rows: 3, def: 'If you want to earn more money, join our official discussion group.' },
  { key: 'csServiceTitle', group: 'Customer service page', label: 'Card 1 title', def: 'Online customer service' },
  { key: 'csServiceText', group: 'Customer service page', label: 'Card 1 small words', def: '24/7' },
  { key: 'csGroupTitle', group: 'Customer service page', label: 'Card 2 title', def: 'Official Group' },
  { key: 'csGroupText', group: 'Customer service page', label: 'Card 2 small words', def: 'Join our official group to participate in interesting discussions!' },
  { key: 'csChannelTitle', group: 'Customer service page', label: 'Card 3 title', def: 'Official Channel' },
  { key: 'csChannelText', group: 'Customer service page', label: 'Card 3 small words', def: 'Stay updated with the latest news and announcements!' },
  { key: 'csWaTitle', group: 'Customer service page', label: 'Card 4 title (WhatsApp)', def: 'WhatsApp Group' },
  { key: 'csWaText', group: 'Customer service page', label: 'Card 4 small words (WhatsApp)', def: 'Join our WhatsApp group for quick help and daily updates!' },
  // ── Recharge ──
  { key: 'rechargeRules', group: 'Recharge page', label: 'Recharge Instructions (one line per point)', rows: 6,
    def: 'Min. Recharge: {min} to {max}.\nPayment Channel: MTN Mobile Money & Airtel Money.\nInstant automatic account recharge via BankPay checkout.\nNeed assistance? Please contact customer support.' },
  // ── Withdraw ──
  { key: 'withdrawRules', group: 'Withdraw page', label: 'Withdrawal Rules (one line per point)', rows: 8,
    def: 'Withdrawal Limit: {min} to {max}.\nWithdrawal Time: {from} to {to} (Daily).\nWithdrawal Fee: {fee}%. The charge will be deducted.\nProcessing Time: You will receive your payment within 1 to 24 hours.\nImportant: Please enter your account information carefully. We are not responsible for wrong numbers. You must use your own active device to withdraw.\nIf you face any issues, please contact our Customer Service immediately.' },
  { key: 'payoutNote', group: 'Withdraw page', label: 'Note under the account form', def: 'Please carefully check your withdrawal account details.' },
  // ── USDT recharge ──
  { key: 'usdtRules', group: 'USDT recharge page', label: 'USDT instructions (one line per point)', rows: 6,
    def: 'Send only USDT, on the network you chose above (TRON TRC20 or BNB Smart Chain BEP20). Any other coin or network cannot be recovered.\nSend exactly the amount shown, to the last digit. A different amount cannot be matched to you.\nYour request is valid for 1 hour. After you send, paste the transaction hash (TXID) and tap Submit.\nIf it is not credited within 15 minutes, contact customer support with your TXID.' },
  // ── Lucky wheel ──
  { key: 'wheelRules', group: 'Lucky wheel page', label: 'Event rules (one line per point; change them if you switch other ways to earn a spin on in Settings)', rows: 5,
    def: 'Get 1 spin on your first package purchase.\nFor each friend you invite who makes a recharge, you get one draw chance.' },
  // ── Download ──
  { key: 'downloadText', group: 'Download page', label: 'Words under the app name', def: 'Add {app} to your home screen to open it like an app: full screen and one tap away.' },
  // ── Team ──
  { key: 'teamAbout', group: 'Team page', label: 'About the team (one paragraph per line)', rows: 8,
    def: 'Our referral program rewards you across three levels.\nLevel 1: {l1}%\nLevel 2: {l2}%\nLevel 3: {l3}%\nEarning example: when someone you invited buys a product, you receive a percentage of the price straight to your balance.\nThe more people you invite, the more you earn.' },
];
const DEFAULTS = Object.fromEntries(TEXTS.map(t => [t.key, t.def]));
// What the member app is sent: the owner's wording where there is one, else the default.
function merged(stored) {
  const out = Object.assign({}, DEFAULTS);
  if (stored && typeof stored === 'object') for (const t of TEXTS) if (typeof stored[t.key] === 'string' && stored[t.key].trim()) out[t.key] = stored[t.key];
  return out;
}
// What the admin panel may save: known keys only, plain text, capped. An empty value means "go back to the default".
function clean(input) {
  const out = {};
  if (!input || typeof input !== 'object') return out;
  for (const t of TEXTS) {
    if (!(t.key in input)) continue;
    const v = String(input[t.key] == null ? '' : input[t.key]).replace(/[<>]/g, '').replace(/\r/g, '').trim().slice(0, t.rows ? 3000 : 300);
    out[t.key] = v;
  }
  return out;
}
module.exports = { TEXTS, DEFAULTS, merged, clean };
