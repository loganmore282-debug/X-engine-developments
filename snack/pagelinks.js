'use strict';
// The pages a link can open directly (https://<host>/share). ONE list used by three things: the server (Admin > Banners > "Page links"), deploy/make-nginx.js
// (the member host answers these paths with the app instead of 404) and the tests. The app has its own slug -> page table (SN_GO in original_module.js); the
// browser test opens every slug listed here, so the two can never drift apart.
const PAGES = [
  { slug: 'home', name: 'Home page', note: 'The home page' },
  { slug: 'share', name: 'Share page', note: 'Invite link, QR and the reward tiers' },
  { slug: 'team', name: 'Team page', note: 'The member\'s network' },
  { slug: 'income', name: 'Income page', note: 'Orders, earnings and the next settlement' },
  { slug: 'my', name: 'My page', note: 'The profile page' },
  { slug: 'recharge', name: 'Recharge page', note: 'Opens the recharge page' },
  { slug: 'withdraw', name: 'Withdraw page', note: 'Opens the withdrawal page' },
  { slug: 'messages', name: 'Messages page', note: 'The member\'s inbox' },
  { slug: 'wallet', name: 'Wallet page', note: 'Saved withdrawal accounts' },
  { slug: 'records', name: 'Balance Record page', note: 'Every money record' },
  { slug: 'treasure', name: 'Treasure Chest page', note: 'Enter a treasure code' },
  { slug: 'password', name: 'Change Login Password page', note: 'Password change page' },
];
module.exports = { PAGES, SLUGS: PAGES.map(p => p.slug) };
