/* Snack Uganda: the two PAYMENT PAGES of Phone Store, ported (select the network and the number, then "Approve payment on your phone"), with their
   Loading box, notices, expired page, the dark "tap the X" coach after a paid recharge, and the floating EN / LU button.
   English and Luganda, and the language belongs to these pages ONLY (everything the translator does is cut back to what is inside #gpRoot).
   This file is the source; build-core.js splices it into the member bundle (and lifts the Luganda table in at MEMBER I18N), so edit it here.
   Only used when the server pays by phone approval (MarzPay / PesaJet: Uganda). Everything is inside one function: it exposes only
   snGpStart(amount) (Pay on the Recharge sheet), gpPop() (the phone's Back button) and snGpResume() (a request still open from before). */
(function () {
var G = function (id) { return document.getElementById(id); };
var PGP_IMG = {
  mtn: 'data:image/webp;base64,UklGRvASAABXRUJQVlA4TOMSAAAvd8AdACq80vavsuXmosSs7k2Hhw7zMDMzMzMzM88cGtq4GsXM98Hq3tS9WpQxS7uUsbTE6jpVYql1DTORQuwqMZ1MypiZtZKOxNqZ+GRiRkO2zCTakdkrNnTY0b4DMzMzZ86Y7WV2G8R3oNB1bsAU8QXY4UqX2TFHbO/M9C+HNJlD9ja7XSVmDURWNrmZqU9k3i5dgJc5G+rMzIynlI5PX4Apn3MJphXuNuMpM18DQ+iOzAzLk7WZT2zYoZkZfsrMjl2rlHVmR8vMAjN21eRzAxJo2zYj6QWVtm3btt1j27Zt27Zt27bNtq385CePom3taVvJhVSSfxmaOA4UAoVgmZkZwsxkkJX08nPPnQeY6f8ErA7/Xwv76vA/i5o2i/1xq8Z/V43/rBr/5lnIxnnNPi61j/u5Zsummzrq19NlPV2ykDtr+NXNfu7jUstriFFBRedU1GUhr/KmG+alpfHOrlJDqZqChbzbq9xZ47TkLbyLjaipaCE3souF89ayoZJBRcBkHfiCEVBJoEO8TJxbFrpM1OdEPI5gEiwTXb56BdpET0IT3I9McD9ski+yrea+/OvDDbRsnB3/fqT9rExJw1EUOErgJhqeeY/nFBFOoPz+Fx4vHcZLg0kMy+I0dpxgmWjwXJznY/MRLvDi4Ov3lgTf47SsYtpmrMaO5W2T9QbW/i8bE3kcQHpEtX/pxQzNGI7FCZaciQyTHllmTnmpfekRIfPDRLocnOln3tmS4VtxbVPOxDiNpWR5FOf40yVf1vY0kt38ENN2an7pMFl7JhTTspYCX72Mv+6w9edS4YtK19pf/94YZHZqWVQrokoWq/jXFMDjBCvjmFB5z5aW4Lq/tBLGRjTDgulh+LcmLkzjgQLGmeEZ+8rqMnBOHHLLDkmlqxAnqvjVMiZoEFgKfOtu8INoJ3QKajOx6KHStSGc4DMkmnUor8yEWnbox5eqWsQqGTACwvi3Iwrg/vTw+BXL2cX0rZat+6R37f7CMc+tiykiBUD5HbX54CgLEbD1NOY2pZn2NOJWyXEly4vrmEpwBlh6JKoI0IAREMa7GS1kLAOjBF7WtZNQKbPLwdkXKe/RchfTMW19zz4TVQQAaK2Ka0aXPYxFKCZY3OhnYmJKC7UvG11J1VInHd7J4nomOcDiYwkTAezS4Bt3yWLaliUIkF32fhYxAgAYoVqK83ubeOW+/6XCZNhdm5Kd0COq89dbwtA4lxf//NHglLEZzFDgdmIEIiE0l0oEqd95p9ey9iiBTXg/LBQitr30LEfhH+Uebu+GlNwsaRUiCYKkpSRH6mPq5bVEs6xVl+7XOHOkgZYfugK4R7k7bPPpSxHpMhAlVsuDrDnopP17x+3eH2umMpW1C533ePFwXfR4EXLyJ3wQVgL3413wXDda+4fudNb6rlfwaC4Jvi+Nmez2X1q1707xdkGPiMbqoXJQPewZ9VRcuPCMZfMtWfYPHsS5gGuwdXtSoUYmNaLLthK6BkWdyV3Rt5nSSFUy+CZ7thSrbYcq+jRTGqhGEbVIakaWPQy+UVxbyYVvsAtjX1/lArIsywXkSMdS1uRGabk40/esM44bdM3+X7Fddn9xU7jmlS8x5Zug7/GlQVYfkEUGRWTfc86kHI1Kkuuk8l4trpxHO6FKWR5OH9IVwLWArd/5J/u3R6Shd22TAYOAa8AVR1LELg27a4vjht6+vVIUBlpx6CrCM8ZTLayqFkWgkR7RtD98sTq2vHZZjhMsRsnyyV4vsohujjVBZf/6kuF7G3Gl5ePUMLu2SDzzykqGT3AvMttcNGAEloWz/c07WQL8iOYchonh2RLgZ6/jrgWVBAB2aQNkDMdq/9ZHOxt3UThGufuYfLESFJZFXb6bwQhEkB7RBlqy6IdCpU2G/S040VEMAKCSwVnvv1babPgmg23YG+vKmg3PvE2qBtW67vs4+Ia9SV4sJzdJoqhViV2Ir1RfZPy70YYibQAYAaGzzm+LhV8dtf4c4UCaxDNZVjBjkoxinfKurW76P456OhFfrYh6FWmQzCboVIwRMBaxDrd3c0nwvaxTp5dx1woYM7jGFBXJoaUwX1wrNr0eht1N/CzUNB8jgLVQMI70iGr98AXiBKu8W+tcMq4ZMkVUFOOQUazTTnJ+9AuxGxYQMgIA1YKqhbEaW8Y/WZaDRUGOayOmOM7NVUGvIIxQIxgBsZu+j2TAMsiyTBUTrKXD2NNZp9c6f72SigACALs08MoDl+WQZYpxlzAyhtq+nb8DjAAAL45+Lsat3YLIciCaZ65OO70lVsm+QkC+SV8uHdxrUWR/gDzClO+Doh3pEdX6pRfXNc/ltSiyfFkFjC+1gJTjnL7YXdp0GA0saGFkqoGSd0Y+lrTCTJVqy9a9sMWRmRYKho90OHXaGcvnW7Xthv0WR2ZaKFi+gEYkLVkMDh60PDLzAiVMjDEvre8tbIlk5gVKmQ9L6Bvnki2R7G9xShmP3jpcQGV6oIhKc0H4rXGBruxXf5OlsRO3iX/km/wJjQPNsRZoI7rYQXams05vnXZ4N/H/WfiB7rC52UFzjEDn3V5Sqqh1mapLMOkfs77z8/DNwex4qbuhD+PeWPHlhEw6x/dK9yvx5hcSx7gQ67rP0+3m0GDCdM7t7vKzxJD5ARK66PYyzI6tFaMQsodM1h7a4pN9hoAAB4itJddI7WVmB151oEd0WqvJnpYhz/FbWyPwABw6Fasa4O86bPU54LKjvX/W85rkZ+39brbwd3/gdQAugOOO91/rp2/ILTt9Tr/offKViZ4775z7v2MH4ATQPLP/5eL0/k10I/tneBpwA8DBR0yWd0DmmhyOri0AgRAiUiMQQkRGOBBCdGoOhBCNB16GYbQKcRhztGAYxpsRToZhNJQQxhxehmFmxYGbmaHUXeuXr85ffYvx5apWxQ4DR6MTbfEWav32TV/s0SgkfXTdPK32H/0WtphST+dWy6KBQ6fg6YvcTW9hi/FV6s2YHb8sdHXd90kBvJTxKFZjV/JuJFQo2Q4Aeu711Ygon/LFlcA7avPBonTQN5PcTCv5NGJ4u5TRKNxF95d8BACInepdsJTJ8P7/1HM3UsTsxId0xQmW/196HHFrxQgFsEt9zTz/F3/Q3X5W1pcKQaRWzrWlgHEsb8tLga8ntNoBCL2K2k4puIPMUftfdCLZjdAEYT5d9nx2B4JM4SsJPO+b9NlStIZ5/UVcBzkZ1gBFYGtbgwgyUsG9GQWcYcIt2/dmKlZ1iB12abD1e67LegvI6zWiIsDP7cx2RGgz6bLHs7tIZhTAK/o1/nZuQiORmjFlDyVTXAfZGQOMQFOJvqZrWkTSqZg3OKkSOCMHyK77P4k5ekS1v+vFjY1zBeWAy4DGJPCJKSJtmFCrNJUWQeYjB2y9T74UxAGXHtkCcioqAuKxe590+e0tW/XfvFpwtY+pF58r8qnIDDfGuZjQtIPWn25KNhIh1JIoTPQk1FXvp4qezUO3atdtK6Ew2Ma9l2Ovz2z8sRrbq2T4FK8WbiNG247h7CBjjBdHOJgubmDYFAw/VwzDrs9Wwmh0vr/ijTFMqFXnrk5Gw+/bIClv0EiKSOlv+I9CMnyuaIYtnRnbKvk2pvoQ8GESmAclR7GOd7bXbyO+1E56jpvNSxv4csSRDqXc0RwroWcwhYXMmR6OG/VEQnAYvA8dnI3rrOvrA4eY96HlItf1SnMJPY26eZO1Z72PJ1SQy5W2HhxJjwiZReCXq4dX4nSsWM7200qW++UYgdWIqBiwWiT18jwlzUbRjHNZJcNjtFjN8HKNsEq0wNBlw188Q5GbOcpJQ3JJg9HFQ37//UXzzN+klPno28MFrusV2THOxcii2V6/pMmozbjiD3lieHYmst2sLKOSwSyybMNs3+qy97ONihMshnJ30Doz0pGkO5frIDujQyT2PffMdqbQky/o3NrET0JlXTqhM9n6X3K8/8R6+aQhee2vdISQn/EG/qX/xcd9Trn4l7dzzSJu7d64As+7TV/kccKwezcvsQNKAXyCBxFBRcA8PjC+TI3Ts87lD8qXrvPTO9rpuC2Xaz87w2Y/kYcKT3Q/dLs8f7v3rQQe8HwJe5SThphQ7Z/e0c/GSEqmFMDLe7V8PQ6/c72d6zlXgFO1/+gljYwbDpd16iRXSb7rU0mwQhRelcxyrVOymwX5FitDYQM2KmDra9bZIw23f9Ody32SkFgnl3VpHzxU2beuJiJSyyJBYM3wUlHghCt4Nvmck4aYJgvebicd38nLBj0LrBiFbgc+kG/n6m/hyYpQmOhxOFxAdjfwXswBXo9oijcLTYrcXfV6EnmzcD2GVUNIOyk5zlM9rII1gnWEQ2kjSfVyObd2OPxSqhZwIAQvV865HQ5X9G4iY9a6f7QyFoMw2dOI23yh+6H3RiZ+GmoScHfd+8ma0izRdvZDwgH3h5qNSM9Uqv7v/z7yHYsjHkq7c7kOsjPLQOS8N0+gcPQzsUtqqNjgkufzFNcxufazs0JSg2Sw59m0lNT5rf/vgleqkkTR4Dlvt16BVtp8eK5fLm02mO6fZ/8X1lK8AhR6GnXrznL1v/RYspuJlKNViM+nVXCO9VkNdIjEgdcc2M4UvuWRjiUPm1Cj/ORWPjfXNvimvf3PacRnb+rzaSixWw1mEfWIOmr/4T5TYbXQ6sRPl5MapBlK3H+uZBxvnGBdevI3iywyvW9xvx35GFKEQMjBiyMeTruzuNdkNYqYUCW35topLIjmnNdvxbp3Gq5BgedLkuqkrSU30fLurSjga//lPfsQQojmxR6G3pNv57peUY9ooochBcO9xbTM+4vinbKOnRe/Fu+ZlgTfu+z1LCAwvS57vLizXI8h2QEAItZndedyHWRnfDnCBLcj0dqssCD3l385t8ATq2tP/DDkI8560lCcYDXZsw8BAESs3Q+5d2XZZpGSmyRxh/8yd1bRwW84K2CrFNCIL1e25jCDY5Fvl7bLcK/JIl6485PalsZMQgrgS2UmropezUmeLgsYoTdz1u9L2+ORb2ebRbIjYahtOyUMDNvSmUlIAeMv4jrI+ZyxeF6PCIHJ0TdTN0+b4v3CVJ8D9RfKVsuiAa1Bsqv6U30O1q/9V78ZAIxA/pUOvXP73auHVquHVjrt8DbMnq2X82ESABDTfPdP+SE45afglB+DR7kZMKT/vl6BVv+76z9UNg1IrPtf63/hyfa/vfWo8mHGurqmV5BOwQhMD0CnYnY2VqtiSLUFy7JNAQB4jUKsws3cjGBdhAcAYFiWnRtS9bKzsY0AAHivxF64kSg4EJiFAyFEp0YjxCMDoCMqAgChCA2GCCEEqRMIIcIAECZSBDTPQ4aaQrpRdraR9PI8AIoQdrvdzhN2BI6IQaaaAburXV3YQRCAEA004SAA0QAgLkt1ORzLUJBVXj5On1Y67f7l/esoxmSQrXiD2AGWHJWx6P/QU+ef0nt9jKChIrqZRoxWwQTbgKadg2/c+0eWneBu5Dk/+dV6HX/dz5yzM270k3ufcvll0pQfFjY6183QeEL//XsXMzYfr369Qs/MVHOx1i/fhI/C62PnbPgCM5bM6yia+mtgfbMiplpMdXHw68b3VNpmGGduTfJ86TOqR1RtbSfn/+P1FgV/qkZUxVHPJhTaPKFGzibwhMiOr1Ye/TK9jL3ud85paw7d/d7TB754WafOdSbUyn3POi9lPGzNoVPWuf0xCuCfcZDQQdpNzbmrhNe66P1yLWUdOzOVq6tEYeyzq9EsS8iTV47C8YvrGL/R/Yj78a5H95tYK+PN7zzE9eZ3N/g+lrcnehzas2ek4ymhpMmojxkXX95omq9+zwDLjwdfvxetYYeddbYX7nnkTeWIepyV1efUi8dcyDry8WS41k9dGufG6nZ/OErPaTOh2Jp9J75KwZ04bfPbVoXCNVYPqrzFl9mu6IHK2PT7mnV+0zXCK/mxGnuMc7ExL63FcHZ8jZLNVvRp9D/vuM4f76Qvlobfm47h7Ws67cgnknztP97TjntzJYZjWAMMsXl30fCnFZvu6+JNYr1Uxmww9I6tR+p+8H3NyBLjvNo7eqmKXo333mmb8UW1QkoajkY9nRj9Qmzmw2az2+xr9vnTPdBQO7bvalf7H/VM/Lnr/POedry70dKmw+mKPKfttv9jy1a938EXAKJevvY7W5upQv3jCwNbf5ybKy/HLvSZUC9Pu+WkRqlunkaARhE3/bpA/E4DpFHJLdfN82IEbubrG/Bzq5vFBgRksumBc24VFbUqdgIgVtRQghrpVAzOued2AoBzVoC5nQBzMxeGuZ0XJtSy6ATccdBAEACAVARoIAhANCAAIGgAGgHQCAAcALQDf3Bzzb1V49+dqSjSULoRC3m3d7yzxmnJ01E/RgUVnduFhbzKm26Yl5Zmy6ZbOhrQ09DCFvLKb/LPmqX2cz/3cc0aW9BmH/dzawp+nEVN21rCAQA=',
  airtel: 'data:image/webp;base64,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',
  head: 'data:image/webp;base64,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'
};
function img(slot) { var p = (window.STATE && STATE.payPics) || {}; return p[slot] || ''; }
function esc2(t) { return String(t == null ? '' : t).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
function numGroup(n) { return Math.round(Number(n) || 0).toLocaleString('en-US'); }
function dialPlus() { return '+' + String((window.REGION && REGION.dialCode) || '256'); }
function cleanPhone(raw) { var d = String(raw || '').replace(/\D/g, '').replace(/^256/, '').replace(/^0+/, ''); return d.length === 9 ? d : ''; }
function gpCur() { return cur(); }

/* ---------- language: English and Luganda, for the two payment pages only ---------- */
var LANGS = [{ code: 'en', name: 'English', native: 'English', tag: 'EN' }, { code: 'lg', name: 'Luganda', native: 'Luganda', tag: 'LU' }];
var LANG_CODES = LANGS.map(function (l) { return l.code; });
var LANG = 'en';
var LANG_KEY = 'snack_gp_lang', FAB_KEY = 'snack_gp_langfab';
// ==== MEMBER I18N: REPLACED BY build-core.js - BEGIN ====
// ==== MEMBER I18N: REPLACED BY build-core.js - END ====
function inPayScope(n) { var e = n && (n.nodeType === 1 ? n : n.parentElement); return !!(e && e.closest && e.closest('#gpRoot')); }
var _trAll = translateTree, _trBlock = i18nBlock, _trAttrs = i18nElementAttrs;
translateTree = function (root) { if (!root) return; if (root.nodeType === 9 || root === document.body || root === document.documentElement) { var g = document.getElementById('gpRoot'); if (g) _trAll(g); return; } if (inPayScope(root)) _trAll(root); };
i18nBlock = function (el) { return inPayScope(el) ? _trBlock(el) : false; };
i18nElementAttrs = function (el) { if (inPayScope(el)) _trAttrs(el); };
function langTag(c) { var m = langMeta(c); return m && m.tag ? m.tag : String(c || 'en').toUpperCase(); }
function setLang(code) {
  LANG = LANG_CODES.indexOf(code) >= 0 ? code : 'en';
  try { document.documentElement.setAttribute('data-gplang', LANG); } catch (_) {}
  try { localStorage.setItem(LANG_KEY, LANG); } catch (_) {}
  try { translateTree(document.body); } catch (_) {}
  paintLangFab();
}
function nextLang() { return LANG_CODES[(LANG_CODES.indexOf(LANG) + 1) % LANG_CODES.length]; }
var _fab = null, _fabPos = { side: 'r', y: 0.62 };
function fabSvg(cur, other) {
  return '<svg viewBox="0 0 112 112" width="100%" height="100%" aria-hidden="true">'
    + '<path class="fa" d="M70 28.75A13 13 0 0 1 83.25 41.5" fill="none" stroke="#0b6bb8" stroke-width="3.4"/>'
    + '<path class="fa g" d="M29.25 71A13 13 0 0 0 42.5 84" fill="none" stroke="#b6b6b6" stroke-width="3.4"/>'
    + '<rect x="51.25" y="52" width="38" height="36" rx="7.5" fill="#b6b6b6"/>'
    + '<text x="70.25" y="75.5" text-anchor="middle" font-family="Arial,Helvetica,sans-serif" font-size="15.5" fill="#fff" data-no-i18n>' + other + '</text>'
    + '<rect x="23.25" y="23.75" width="38" height="38" rx="7.5" fill="#0b6bb8" stroke="#fff" stroke-width="1.6"/>'
    + '<text x="42.25" y="48" text-anchor="middle" font-family="Arial,Helvetica,sans-serif" font-size="15.5" fill="#fff" data-no-i18n>' + cur + '</text></svg>';
}
function paintLangFab() {
  if (!_fab) return;
  _fab.innerHTML = fabSvg(langTag(LANG), langTag(nextLang()));
  _fab.setAttribute('aria-label', 'Language: ' + langMeta(LANG).name + '. Tap to switch to ' + langMeta(nextLang()).name);
}
function placeLangFab(animate) {
  if (!_fab) return;
  var w = _fab.offsetWidth || 56, h = _fab.offsetHeight || 56, vw = window.innerWidth, vh = window.innerHeight, edge = Math.round(w * 0.17);
  var y = Math.max(h * 0.5 + 8, Math.min(vh - h * 1.2 - 8, _fabPos.y * vh));
  _fab.style.transition = animate ? 'left .22s cubic-bezier(.2,.8,.3,1),top .22s cubic-bezier(.2,.8,.3,1)' : 'none';
  _fab.style.left = (_fabPos.side === 'l' ? edge : vw - w - edge) + 'px';
  _fab.style.top = y + 'px';
}
function initLangFab() {
  if (_fab || !document.body) return;
  try { var sv = JSON.parse(localStorage.getItem(FAB_KEY) || 'null'); if (sv && (sv.side === 'l' || sv.side === 'r') && isFinite(sv.y)) _fabPos = { side: sv.side, y: Math.max(0.05, Math.min(0.95, +sv.y)) }; } catch (_) {}
  _fab = document.createElement('button'); _fab.type = 'button'; _fab.id = 'langFab'; _fab.setAttribute('data-no-i18n', ''); _fab.setAttribute('translate', 'no');
  document.body.appendChild(_fab); paintLangFab(); placeLangFab(false);
  var st = null;
  _fab.addEventListener('pointerdown', function (e) {
    if (e.button != null && e.button > 0) return;
    var r = _fab.getBoundingClientRect(); st = { id: e.pointerId, dx: e.clientX - r.left, dy: e.clientY - r.top, x0: e.clientX, y0: e.clientY, moved: false };
    try { _fab.setPointerCapture(e.pointerId); } catch (_) {}
  });
  _fab.addEventListener('pointermove', function (e) {
    if (!st || e.pointerId !== st.id) return;
    if (!st.moved && Math.abs(e.clientX - st.x0) + Math.abs(e.clientY - st.y0) < 8) return;
    if (!st.moved) { st.moved = true; _fab.classList.add('drag'); _fab.style.transition = 'none'; }
    var w = _fab.offsetWidth, h = _fab.offsetHeight;
    _fab.style.left = Math.max(0, Math.min(window.innerWidth - w, e.clientX - st.dx)) + 'px';
    _fab.style.top = Math.max(0, Math.min(window.innerHeight - h, e.clientY - st.dy)) + 'px';
    e.preventDefault();
  });
  function end(e) {
    if (!st || e.pointerId !== st.id) return;
    var was = st; st = null; _fab.classList.remove('drag'); try { _fab.releasePointerCapture(e.pointerId); } catch (_) {}
    if (was.moved) {
      var r = _fab.getBoundingClientRect();
      _fabPos = { side: r.left + r.width / 2 < window.innerWidth / 2 ? 'l' : 'r', y: (r.top) / window.innerHeight };
      try { localStorage.setItem(FAB_KEY, JSON.stringify(_fabPos)); } catch (_) {}
      placeLangFab(true);
    } else if (e.type === 'pointerup') {
      _fab.classList.remove('fabturn'); void _fab.offsetWidth; _fab.classList.add('fabturn');
      setLang(nextLang());
    }
  }
  _fab.addEventListener('pointerup', end); _fab.addEventListener('pointercancel', end);
  _fab.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setLang(nextLang()); } });
  window.addEventListener('resize', function () { setGpK(); placeLangFab(false); });
  try { new MutationObserver(function () { if (document.body.classList.contains('gp-open')) placeLangFab(false); }).observe(document.body, { attributes: true, attributeFilter: ['class'] }); } catch (_) {}
  window.addEventListener('orientationchange', function () { setTimeout(function () { placeLangFab(false); }, 200); });
}

var _langStarted = false;
function startLang() {
  if (_langStarted) return; _langStarted = true;
  var c = ''; try { c = localStorage.getItem(LANG_KEY) || ''; } catch (_) {}
  LANG = LANG_CODES.indexOf(c) >= 0 ? c : 'en';
  try { document.documentElement.setAttribute('data-gplang', LANG); } catch (_) {}
  try { startI18nObserver(); } catch (_) {}
  initLangFab();
}

/* ---- the two pages (the same look, colours and loader as Phone Store) ---- */
var _gp = { amount: 0, network: '', order: null, skew: 0, expMs: 0, timer: null, poll: null, busy: false, finished: false, auto: true, paidOk: false, skelT: null };
var _gpActive = false, _gpOpen = false, _gpIgnorePop = false, _gpToastT = null, _gpLoadN = 0, _gpDigits = '';
var GP_AUTO_MS = 15 * 60 * 1000, PEND_KEY = 'snack_mz_pending';
var GP_ICONS = {
  check: '<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7"/></svg>',
  warn: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="10.4" y="4.6" width="3.2" height="10.2" rx="1.6"/><circle cx="12" cy="18.7" r="1.9"/></svg>',
  arrow: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14M13 6l6 6-6 6"/></svg>',
  // The Submit arrow: a darker disc with a light chevron (the owner's screenshot: disc 55 px, chevron 3.8 px, on a 229,134,8 button).
  chev: '<svg viewBox="0 0 55 55" aria-hidden="true"><circle cx="27.5" cy="27.5" r="27.5" fill="rgba(0,0,0,.157)"/><path d="M21.75 14.5L34.35 27.1L21.75 39.5" fill="none" stroke="#efb468" stroke-width="3.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  // The four step pictures, drawn on a 90 x 90 grid = the 90 px disc of the owner's screenshots (all #6f849f on #ebecf0).
  card: '<svg viewBox="0 0 90 90" aria-hidden="true"><g fill="#6f849f"><rect x="24.4" y="25.6" width="41.6" height="10" rx="2"/><rect x="24.4" y="38.6" width="41.6" height="25" rx="2.5"/></g><rect x="49.4" y="54.4" width="12.2" height="3" rx="1.5" fill="#ebecf0"/></svg>',
  refresh: '<svg viewBox="0 0 90 90" aria-hidden="true"><circle cx="45" cy="44.6" r="26" fill="#6f849f"/><path d="M53.2 34.8A12.8 12.8 0 1 0 53.2 54.4" fill="none" stroke="#ebecf0" stroke-width="3" stroke-linecap="round"/><path d="M47 40.5H58.5V30" fill="none" stroke="#ebecf0" stroke-width="3" stroke-linejoin="miter"/></svg>',
  person: '<svg viewBox="0 0 90 90" aria-hidden="true"><rect x="19" y="24" width="42" height="35.4" rx="3.5" fill="#6f849f"/><rect x="27" y="33" width="11" height="3.6" rx="1.8" fill="#ebecf0"/><rect x="27" y="42.6" width="11" height="4" rx="2" fill="#ebecf0"/><g fill="#6f849f" stroke="#ebecf0" stroke-width="2.4" paint-order="stroke"><circle cx="56" cy="38" r="8.8"/><path d="M38 59.4C38 51.5 46 49 56 49S74 51.5 74 59.4Z"/></g></svg>',
  bulb: '<svg viewBox="0 0 90 90" aria-hidden="true"><g fill="#6f849f"><circle cx="45" cy="44" r="17"/><rect x="37" y="63" width="16" height="3.4" rx="1.7"/><rect x="41" y="69" width="8" height="3.6" rx="1.8"/><rect x="42.3" y="17.4" width="5.4" height="7.2" rx="2.7"/><rect x="16.9" y="39.4" width="9" height="4.4" rx="2.2"/><rect x="64.1" y="39.4" width="9" height="4.4" rx="2.2"/><rect x="22.5" y="25.4" width="9" height="4.4" rx="2.2" transform="rotate(42 27 27.6)"/><rect x="58.1" y="25.4" width="9" height="4.4" rx="2.2" transform="rotate(-42 62.6 27.6)"/></g></svg>',
  // The copy picture: a square with a plus in front of a second one (the owner's screenshot, 80 px grid, #70675e, 4.6 px line).
  copy: '<svg viewBox="0 0 80 80" fill="none" stroke="#70675e" stroke-width="4.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M56.9 18.8V17Q56.9 11.9 51.8 11.9H18.2Q13.1 11.9 13.1 17V50Q13.1 55 18.2 55H19.4"/><rect x="25.1" y="23.1" width="40" height="40" rx="7"/><path d="M36.5 43.1H54.1M45 34.9V52.3"/></svg>',
  swoosh: '<svg viewBox="0 0 24 24" fill="none" stroke="#f7ead2" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M5 17L17 7M9.5 7H17v7.5"/></svg>'
};
function gpHeadArt() {
  document.querySelectorAll('.gp-ov [data-gp]').forEach(function (n) { if (!n.firstChild && GP_ICONS[n.dataset.gp]) n.innerHTML = GP_ICONS[n.dataset.gp]; });
}
function gpNow() { return Date.now() + (_gp.skew || 0); }
var GP_DOM = `  <div class="gp-ov" id="pcGpPick">
    <button type="button" class="gp-x" data-a="gpClose" aria-label="Close"><svg viewBox="0 0 14 14" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M3 3l8 8M11 3l-8 8"/></svg></button>
    <div class="gp-wrap"><div class="gp-card1">
      <img class="gp-logo1" id="gpLogo1" alt="">
      <p class="gp-t">Please fill in your payment method and the actual payment account you will use to make the payment.</p>
      <div class="gp-amt-line">Payment Amount: <b><small id="gpCur1">UGX</small><span id="gpAmt1">0</span></b></div>
      <div class="gp-sel-t">Please select a payment method</div>
      <div class="gp-methods">
        <span id="gpManual" style="display:contents"></span>
      </div>
      <div class="gp-numbox" id="gpNumBox"><b id="gpDial">+256</b><input id="gpPhone" type="tel" inputmode="numeric" maxlength="13" autocomplete="off" placeholder="Please enter your actual payment account"></div>
      <div class="gp-warn" id="gpWarn"><i><svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="10.4" y="4.6" width="3.2" height="10.2" rx="1.6"/><circle cx="12" cy="18.7" r="1.9"/></svg></i><span>Please fill in your payment account accurately,<br> incorrect filling may result in the loss of the transferred funds.</span></div>
      <button type="button" class="gp-btn" id="gpConfirm" data-a="gpConfirm"><span>Confirm</span><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14M13 6l6 6-6 6"/></svg></button>
    </div></div>
  </div>

  <div class="gp-ov" id="pcGpPay">
    <button type="button" class="gp-x" data-a="gpClose" aria-label="Close"><svg viewBox="0 0 14 14" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M3 3l8 8M11 3l-8 8"/></svg></button>
    <div class="gp-head">
      <img class="gp-logo2" id="gpLogo2" alt="">
      <div class="gp-ribbon">Transaction expires later</div>
      <div class="gp-timer" id="gpTimer"><i>0</i><i>0</i><em>:</em><i>1</i><i>5</i><em>:</em><i>0</i><i>0</i></div>
    </div>
    <div class="gp-card2">
      <section class="gp-step"><span class="gp-ic" data-gp="card"></span>
        <h4 class="gp-h" id="gpStep1T">Approve payment on your phone</h4>
        <p class="gp-sub gp-skel-hide" id="gpCopySub"></p>
        <div class="gp-box">
          <p class="gp-lab">Total Amount:</p>
          <div class="gp-money"><span id="gpCur2">UGX</span><b id="gpAmt2">0</b></div>
          <p class="gp-lab l1" id="gpAcctLab">Payment request sent to:</p>
          <div class="gp-row"><span class="gp-big" id="gpAcct"></span></div>
        </div>
      </section>
      <section class="gp-step"><span class="gp-ic" data-gp="refresh"></span>
        <h4 class="gp-h">Payment completed?</h4>
        <p class="gp-sub gp-skel-hide">Click <b>"Refresh"</b> to check if it is successful</p>
        <div class="gp-box">
          <div class="gp-paid"><span class="l">Amount paid:</span></div>
          <div class="gp-row gp-skel-hide" style="margin-top:5.1px"><div class="gp-paidv" id="gpPaid"><small id="gpCur3">UGX</small><b id="gpPaidN">0</b><span class="gp-tick" data-gp="check"></span></div><button type="button" class="gp-refresh" id="gpRefresh">Refresh</button></div>
          <hr class="gp-hr">
          <p class="gp-note gp-skel-hide">The payment is expected to be successful in 1-3 minutes.<br> Click to refresh the results.</p>
        </div>
      </section>
      <section class="gp-step" id="gpMineSec" style="display:none"><span class="gp-ic" data-gp="person"></span>
        <h4 class="gp-h">Your payment account:</h4>
        <div class="gp-box gp-skel-hide" id="gpMineBox" style="cursor:pointer" data-a="gpCopyMine"><p class="gp-acct" id="gpMine"></p></div>
      </section>
      <section class="gp-step gp-skel-hide"><span class="gp-ic" data-gp="bulb"></span>
        <h4 class="gp-h">Payment reminder</h4>
        <div class="gp-box"><p class="gp-how" id="gpHow"></p><ul class="gp-steps" id="gpSteps"></ul></div>
      </section>
  </div>
  </div>
`;
// The pages and their notices are built once, the first time they are needed.
// Snack's page is drawn 360 wide and scaled to the phone ("width=360"), but these pages are Phone Store's, whose sizes are real phone pixels: --gpk is the number of layout pixels
// that make one real phone pixel (build-core.js turns every px of the payment pages' CSS into calc(var(--gpk)*N)). On a desktop window (the meta is ignored) it stays 1.
function setGpK() {
  try {
    var sw = Math.min(screen.width || 0, screen.height || 0) || screen.width || 0, iw = window.innerWidth || 0, k = 1;
    if (sw > 0 && sw <= 700 && iw > 0 && iw <= 700) k = Math.max(0.6, Math.min(1.25, iw / sw));
    document.documentElement.style.setProperty('--gpk', k + 'px');
  } catch (_) {}
}
function gpEnsure() {
  setGpK();
  if (G('pcGpPick')) return;
  var wrap = document.createElement('div'); wrap.id = 'gpRoot'; wrap.innerHTML = GP_DOM
    + '<div class="gp-toast" id="gpToast" role="status"></div>'
    + '<div class="gp-loading" id="gpLoading" role="status"><i></i><span>Loading...</span></div>'
    + '<div class="gp-done" id="gpDone"><div class="c"><div class="pic" id="gpDonePic"></div><h3 id="gpDoneT"></h3><p id="gpDoneP"></p><button type="button" class="gp-btn" id="gpDoneBtn"><span>OK</span></button></div></div>'
    + '<div class="gp-exp" id="gpExpired" data-a="gpExpiredClose"><div class="c"><div id="geArt"></div><p>The transaction has expired</p></div></div>';
  document.body.appendChild(wrap);
  wrap.addEventListener('click', gpClick);
  G('gpDial').textContent = dialPlus();
  gpHeadArt(); gpPics(); startLang();
}
/* the actions of the buttons on the pages (data-a) */
var GP_ACT = {
  gpClose: function () { if (_gp.paidOk) gpFinish(); else gpLeave(false); },
  gpPick: function (el) { gpPickNet(el.dataset.name); },
  gpConfirm: function () { gpConfirm(); },
  gpCopyMine: function (el) { gpCopy(G('gpMine').textContent, 'Copied.', true, el); },
  gpExpiredClose: function () { gpExpiredClose(); }
};
function gpClick(e) {
  var a = e.target && e.target.closest ? e.target.closest('[data-a]') : null;
  if (!a || !G('gpRoot').contains(a)) return;
  var f = GP_ACT[a.getAttribute('data-a')]; if (f) f(a);
}
/* the pictures the admin set for the payment pages (Admin > Banners > Payment pages), else the built-in ones: logo, top picture of page 2, the MTN and Airtel cards */
function gpPics() {
  var logo = img('paylogo') || (window.STATE && STATE.brandLogo) || ((document.querySelector('link[rel="icon"]') || {}).href) || '/icon-192.png';
  ['gpLogo1', 'gpLogo2'].forEach(function (id) { var el = G(id); if (el) el.src = logo; });
  var head = document.querySelector('#pcGpPay .gp-head'); if (head) head.style.backgroundImage = 'url(' + (img('payhead') || PGP_IMG.head) + ')';
}
/* ---- notices ---- */
function gpToast(msg, pill, anchor) {
  var el = G('gpToast'); if (!el) return;
  el.textContent = msg; el.className = 'gp-toast' + (pill ? ' pill' : '');
  // "Copied." sits on the box that was tapped (centred across, at that box's height); every other notice is in the middle of the screen.
  if (pill && anchor && anchor.getBoundingClientRect) { var r = anchor.getBoundingClientRect(); el.style.top = Math.round(r.top + r.height / 2) + 'px'; } else el.style.top = '';
  void el.offsetWidth; el.classList.add('show');
  clearTimeout(_gpToastT); _gpToastT = setTimeout(function () { el.classList.remove('show'); }, pill ? 1500 : 2300);
}
// The Loading box stays up for at least 0.8 s, however fast the server answers.
var _gpLoadAt = 0, _gpLoadHide = null;
function gpLoading(on) {
  _gpLoadN = Math.max(0, _gpLoadN + (on ? 1 : -1));
  var el = G('gpLoading'); if (!el) return;
  clearTimeout(_gpLoadHide);
  if (_gpLoadN > 0) { if (!el.classList.contains('show')) _gpLoadAt = Date.now(); el.classList.add('show'); return; }
  var wait = Math.max(0, 800 - (Date.now() - _gpLoadAt));
  _gpLoadHide = setTimeout(function () { if (_gpLoadN === 0) el.classList.remove('show'); }, wait);
}
function gpCopyFallback(text) {
  try {
    var t = document.createElement('textarea');
    t.value = text; t.setAttribute('readonly', ''); t.style.cssText = 'position:fixed;top:0;left:0;opacity:0;font-size:16px';
    document.body.appendChild(t); t.select(); t.setSelectionRange(0, t.value.length);
    var ok = document.execCommand('copy'); document.body.removeChild(t); return !!ok;
  } catch (e) { return false; }
}
// The clipboard API only exists on a secure address; the older way still works on the preview address, so both are tried.
function gpCopy(text, msg, pill, anchor) {
  text = String(text || ''); if (!text) return;
  var ok = function () { gpToast(msg || 'Copied.', pill, anchor); };
  var bad = function () { if (gpCopyFallback(text)) ok(); else gpToast('Could not copy'); };
  if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(text).then(ok, bad); else bad();
}
/* ---- showing a page ---- */
function gpShow(id, over) {
  var el = G(id); if (!el) return;
  var prev = over ? G('pcGpPick') : null;
  if (prev && prev !== el) setTimeout(function () { if (prev !== el) prev.classList.remove('show'); }, 360);
  el.scrollTop = 0; el.classList.add('show');
  document.body.classList.add('gp-open');
  // The pages own one history entry: Back closes them and stays on the Recharge sheet.
  try { if (_gpOpen) history.replaceState({ gp: 1 }, ''); else history.pushState({ gp: 1 }, ''); } catch (e) {}
  _gpOpen = true; _gpActive = true;
  gpTour(id);
}
// Hides the pages and stops the clock and the check (the request stays open on the phone, so it is watched quietly). fromPop: Back already took the history entry.
function gpLeave(fromPop) {
  gpCoachHide(); try { snTour.stop(); } catch (_) {}
  var o = _gp.order, still = !!(o && o.depositId && !_gp.finished && !_gp.paidOk);
  _gpActive = false; clearInterval(_gp.timer); clearInterval(_gp.poll); clearTimeout(_gp.skelT); _gp.timer = null; _gp.poll = null; _gp.busy = false;
  _gp.hold = null; clearInterval(_gp.holdT); _gp.holdT = null; _gp.resumed = false; markClosed();
  ['pcGpPick', 'pcGpPay', 'gpDone', 'gpExpired'].forEach(function (id) { var el = G(id); if (el) el.classList.remove('show'); });
  _gpLoadN = 0; clearTimeout(_gpLoadHide); var l = G('gpLoading'); if (l) l.classList.remove('show');
  document.body.classList.remove('gp-open');
  var was = _gpOpen; _gpOpen = false;
  if (was && !fromPop) { try { if (history.state && history.state.gp) { _gpIgnorePop = true; setTimeout(function () { _gpIgnorePop = false; }, 700); history.back(); } } catch (e) {} }
  if (still) watchQuiet(o);
}
// The phone's Back button: called first by the popstate handler.
function gpPop() {
  if (_gpIgnorePop) { _gpIgnorePop = false; return true; }
  if (_gpOpen) { gpLeave(true); return true; }
  return false;
}
// Paid (or the OK after a payment): back to the app (the Recharge sheet is left too), the account asked again.
function gpFinish() {
  var wasOpen = _gpOpen;
  if (wasOpen && _gp.resumed) { gpLeave(false); try { refreshAfterWithdraw(); } catch (e) {} return; }   // brought back after a reload: no Recharge sheet under it, one step back only
  gpLeave(true);
  if (wasOpen) { try { closeSheet({ keepHistory: true }); } catch (e) {} try { _gpIgnorePop = true; setTimeout(function () { _gpIgnorePop = false; }, 700); history.go(-2); } catch (e) { _gpIgnorePop = false; } }
  try { refreshAfterWithdraw(); } catch (e) {}
}
/* ---- Pay on the Recharge sheet -> page 1 ---- */
window.snGpStart = function (amount) {
  if (_gpOpen || _gp.busy) return;
  gpEnsure(); gpPics();
  _gp.amount = Number(amount) || 0; _gp.network = ''; _gp.busy = false;
  G('gpAmt1').textContent = numGroup(_gp.amount); G('gpCur1').textContent = gpCur(); G('gpPhone').value = '';
  G('gpConfirm').disabled = false; G('pcGpPick').classList.remove('busy');
  var cards = [{ net: 'MTN', label: 'MTN' }, { net: 'Airtel', label: 'Airtel' }];
  G('gpManual').innerHTML = cards.map(function (c) {
    var low = c.net.toLowerCase(), logo = low === 'mtn' ? (img('paymtn') || PGP_IMG.mtn) : (img('payairtel') || PGP_IMG.airtel);
    return '<button type="button" class="gp-m" data-name="' + esc2(c.net) + '" data-a="gpPick">' + (logo ? '<img src="' + logo + '" alt="">' : '') + '<span class="gp-ml" data-no-i18n>' + esc2(c.label) + '</span><i class="gp-tri">' + GP_ICONS.check + '</i></button>';
  }).join('');
  gpShow('pcGpPick');
};
function gpPickNet(n) {
  _gp.network = n;
  document.querySelectorAll('#pcGpPick .gp-m').forEach(function (e) { e.classList.toggle('on', e.dataset.name === n); });
}
async function gpConfirm() {
  if (_gp.busy) return;
  if (!_gp.network) { gpToast('Please select a payment method first'); return; }
  var raw = G('gpPhone').value.trim();
  if (!raw) { gpToast('Please enter payment account number'); return; }
  var d9 = cleanPhone(raw);
  if (!d9) { gpToast('The mobile phone number format is incorrect'); return; }
  _gp.busy = true; G('gpConfirm').disabled = true; G('pcGpPick').classList.add('busy'); gpLoading(true);
  var r, airtel = /^airtel$/i.test(_gp.network);
  // The guide on page 2 has not been seen yet: page 2 opens first and the request is sent to the phone only when that guide ends (Skip or the last step).
  var guided = false; try { guided = !!(window.snTour && snTour.enabled && snTour.enabled() && !snTour.seen('gp_pay')); } catch (_) {}
  if (guided) {
    _gp.hold = { phone: d9, airtel: airtel, at: Date.now() };
    var ho = { status: 'success', held: true, depositId: '', reference: '', amount: _gp.amount, network: airtel ? 'Airtel' : 'MTN', label: airtel ? 'Airtel' : 'MTN', payerPhone: '0' + d9, serverNow: Date.now(), expiresAt: Date.now() + GP_AUTO_MS };
    gpOpenPay(ho, true);
    return;
  }
  try { r = await post('/deposit/marzpay/order', { amount: _gp.amount, phone: dialPlus() + d9, network: airtel ? 'Airtel' : 'MTN' }); } catch (_) { r = null; }
  _gp.busy = false;
  if (r && r.stale) { gpLoading(false); G('gpConfirm').disabled = false; G('pcGpPick').classList.remove('busy'); return; }
  if (!_gpActive || !r || r.status !== 'success' || !r.depositId) {
    gpLoading(false); G('gpConfirm').disabled = false; G('pcGpPick').classList.remove('busy');
    if (_gpActive) gpToast((r && r.message) || 'Could not start the payment');
    return;
  }
  var net = /^(airtel|mtn)$/i.test(String(r.network || '')) ? (/^airtel$/i.test(r.network) ? 'Airtel' : 'MTN') : (airtel ? 'Airtel' : 'MTN');
  var o = { status: 'success', auto: true, depositId: r.depositId, reference: r.reference || '', amount: Number(r.amount) || _gp.amount, network: net, label: net, payerPhone: r.phone || ('0' + d9), serverNow: Number(r.serverNow) || Date.now(), expiresAt: Number(r.expiresAt) || (Date.now() + GP_AUTO_MS) };
  saveQuiet(o, true);
  gpOpenPay(o, true);   // page 2 fades in as an empty skeleton while the Loading box is still up, then the values fill in
}
// The held request: sent when page 2's guide ends (Skip or the last step), or by the safety check if the guide could not start. Leaving the page before that sends nothing.
async function gpSendHeld() {
  var h = _gp.hold; if (!h || !_gpActive || _gp.sending) return;
  _gp.sending = true; _gp.hold = null; clearInterval(_gp.holdT); _gp.holdT = null; _gp.busy = true; gpLoading(true);
  var r; try { r = await post('/deposit/marzpay/order', { amount: _gp.amount, phone: dialPlus() + h.phone, network: h.airtel ? 'Airtel' : 'MTN' }); } catch (_) { r = null; }
  _gp.sending = false; _gp.busy = false; gpLoading(false);
  if (r && r.stale) return;
  var ok = r && r.status === 'success' && r.depositId;
  var net = ok ? (/^(airtel|mtn)$/i.test(String(r.network || '')) ? (/^airtel$/i.test(r.network) ? 'Airtel' : 'MTN') : (h.airtel ? 'Airtel' : 'MTN')) : '';
  var o = ok ? { status: 'success', auto: true, depositId: r.depositId, reference: r.reference || '', amount: Number(r.amount) || _gp.amount, network: net, label: net, payerPhone: r.phone || ('0' + h.phone), serverNow: Number(r.serverNow) || Date.now(), expiresAt: Number(r.expiresAt) || (Date.now() + GP_AUTO_MS) } : null;
  if (!_gpActive) { if (o) { saveQuiet(o, false); watchQuiet(o); } return; }   // the member left while it was sent: the request is open on the phone, so it is watched quietly
  if (!o) {   // it could not be sent: back to page 1 with the reason
    gpToast((r && r.message) || 'Could not start the payment');
    var pay = G('pcGpPay'); if (pay) pay.classList.remove('show');
    G('gpConfirm').disabled = false; G('pcGpPick').classList.remove('busy'); _gp.order = null; _gp.finished = false;
    clearInterval(_gp.timer); _gp.timer = null;
    gpShow('pcGpPick');
    return;
  }
  saveQuiet(o, true);
  gpOpenPay(o, false);   // the same page fills in with the real request
}
/* ---- page 2 ---- */
function gpOpenPay(o, skeleton) {
  gpEnsure(); gpPics();
  _gp.order = o; _gp.amount = Number(o.amount) || 0; _gp.network = o.network;
  _gp.skew = (Number(o.serverNow) || Date.now()) - Date.now(); _gp.expMs = Number(o.expiresAt) || (gpNow() + GP_AUTO_MS);
  _gp.finished = false; _gp.paidOk = false; _gp.busy = false; _gp.auto = true;
  var net = String(o.network || ''), amt = String(Math.round(_gp.amount)), shown = String(o.label || net);
  gpHeadArt();
  var shownPhone = '+' + String((window.REGION && REGION.dialCode) || '256') + ' ' + String(o.payerPhone || '').replace(/^0/, '').replace(/(\d{3})(\d{3})(\d{3})/, '$1 $2 $3');
  G('gpStep1T').innerHTML = 'Approve payment on your phone';
  G('gpCopySub').innerHTML = o.held ? 'The payment request will be sent to your <b>' + esc2(shown) + '</b> phone when the guide ends' : 'A payment request was sent to your <b>' + esc2(shown) + '</b> phone. Enter your PIN to approve';
  G('gpAcctLab').textContent = 'Payment request sent to:';
  G('gpMineSec').style.display = o.payerPhone ? '' : 'none'; G('gpMine').textContent = o.payerPhone || '';
  G('gpAcct').className = 'gp-big';
  G('gpCur2').textContent = gpCur(); G('gpCur3').textContent = gpCur();
  G('gpAmt2').textContent = numGroup(_gp.amount);
  G('gpAcct').textContent = shownPhone;
  var air = /^airtel$/i.test(net), steps;
  G('gpHow').innerHTML = 'If the request does not appear on your phone (<b>' + (air ? 'AIRTEL' : 'MTN') + '</b>)';
  steps = air
    ? ['1: Keep your phone on and wait about a minute', '2: Enter your <b>PIN</b> code when the request appears', '3: No request? Dial <b>*185#</b>', '4: Open <b>My Account</b>, then <b>Approvals</b>', '5: Choose the pending payment of <b>' + amt + '</b>', '6: Enter your <b>PIN</b> code to approve', '7: Come back here and tap <b>Refresh</b>']
    : ['1: Keep your phone on and wait about a minute', '2: Enter your <b>PIN</b> code when the request appears', '3: No request? Dial <b>*165#</b>', '4: Open <b>My Account</b>, then <b>My Approvals</b>', '5: Choose the pending payment of <b>' + amt + '</b>', '6: Enter your <b>PIN</b> code to approve', '7: Come back here and tap <b>Refresh</b>'];
  G('gpSteps').innerHTML = steps.map(function (t, i) { return '<li' + (i === 1 ? ' class="gap"' : '') + '>' + t + '</li>'; }).join('');
  var paid = G('gpPaid'); paid.className = 'gp-paidv'; G('gpPaidN').textContent = '0';
  var note = document.querySelector('#pcGpPay .gp-note'); if (note) note.innerHTML = 'The payment is expected to be successful in 1-3 minutes.<br> Click to refresh the results.';
  var rb = G('gpRefresh'); rb.textContent = 'Refresh'; rb.classList.remove('paid'); rb.disabled = false; rb.onclick = gpRefresh;
  G('gpDone').classList.remove('show'); G('gpExpired').classList.remove('show');
  var ov = G('pcGpPay');
  ov.classList.remove('gp-pop');
  if (skeleton) {
    ov.classList.add('gp-skel');
    gpShow('pcGpPay', true);
    clearTimeout(_gp.skelT);
    _gp.skelT = setTimeout(function () {
      ov.classList.remove('gp-skel'); ov.classList.add('gp-pop');
      gpLoading(false); var b = G('gpConfirm'); if (b) b.disabled = false; G('pcGpPick').classList.remove('busy');
      setTimeout(function () { ov.classList.remove('gp-pop'); }, 900);
    }, 520);
  } else { ov.classList.remove('gp-skel'); gpShow('pcGpPay'); }
  try { translateTree(G('gpRoot')); } catch (_) {}
  gpTick();
  clearInterval(_gp.timer); clearInterval(_gp.poll); clearInterval(_gp.holdT); _gp.holdT = null;
  if (o.held) {
    // Nothing is sent yet. Safety: if the guide never starts (or ends without telling us), the request is sent anyway after a while, so the page never hangs.
    var t0 = Date.now();
    _gp.holdT = setInterval(function () {
      if (!_gp.hold) { clearInterval(_gp.holdT); _gp.holdT = null; return; }
      var guideOn = false; try { guideOn = !!snTour.active(); } catch (_) {}
      if (!guideOn && Date.now() - t0 > 12000) gpSendHeld();
    }, 1500);
    return;
  }
  _gp.timer = setInterval(gpTick, 250);
  _gp.poll = setInterval(function () { if (!document.hidden) gpCheck(false); }, 3000);
  setTimeout(function () { if (!document.hidden) gpCheck(false); }, 900);
}
function gpTick() {
  var rem = _gp.expMs - gpNow(); if (rem < 0) rem = 0;
  var s = Math.floor(rem / 1000), hh = Math.floor(s / 3600), mm = Math.floor((s % 3600) / 60), ss = s % 60;
  var txt = (hh < 10 ? '0' : '') + hh + (mm < 10 ? '0' : '') + mm + (ss < 10 ? '0' : '') + ss;
  if (txt !== _gpDigits) {
    _gpDigits = txt;
    var el = G('gpTimer'), cells = el ? el.querySelectorAll('i') : [];
    for (var i = 0; i < cells.length && i < 6; i++) cells[i].textContent = txt.charAt(i);
    if (el) el.classList.toggle('low', rem > 0 && rem < 120000);
  }
  if (rem <= 0 && !_gp.finished) gpExpired();
}
var _geHTML = '<svg class="ge-svg" viewBox="285 575 500 450" aria-hidden="true"><defs><linearGradient id="geArc" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#f5dd9b" stop-opacity="0"/><stop offset=".45" stop-color="#f2d27f" stop-opacity=".9"/><stop offset="1" stop-color="#f5dd9b" stop-opacity="0"/></linearGradient><linearGradient id="gePap" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fde9df"/><stop offset=".6" stop-color="#f9c9b6"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient><linearGradient id="geHand" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fdd2c2"/><stop offset="1" stop-color="#f6a592"/></linearGradient><linearGradient id="geCuff" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#a9dcf6"/><stop offset="1" stop-color="#78bfee"/></linearGradient><radialGradient id="geFace" cx=".45" cy=".4" r=".7"><stop offset="0" stop-color="#fff"/><stop offset="1" stop-color="#f6e6e6"/></radialGradient><linearGradient id="geRed" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ff5d55"/><stop offset="1" stop-color="#d81f1f"/></linearGradient></defs><path d="M470 592A212 212 0 0 1 565 1012" fill="none" stroke="url(#geArc)" stroke-width="4" stroke-linecap="round"/><path d="M300 848Q300 832 325 838L480 862L598 884Q604 924 562 944Q520 954 470 946Q415 938 398 962V1008Q402 1024 430 1022L560 1016" fill="url(#gePap)"/><path d="M500 718L656 750L612 802L522 792Z" fill="#fdeae0"/><path d="M356 864L440 890M520 748L604 770M508 790L580 812" stroke="#ecbaa9" stroke-width="7" stroke-linecap="round" opacity=".75"/><path d="M292 745H340Q362 758 362 800V842Q330 836 306 816Q292 792 292 745Z" fill="url(#geCuff)"/><path d="M322 742Q306 684 346 644Q392 616 432 634Q458 652 448 690L470 700L500 704Q522 710 526 732Q530 760 508 776Q530 792 526 812Q516 842 482 842L402 844Q332 832 322 742Z" fill="url(#geHand)"/><path d="M500 704Q522 710 526 732M508 776Q530 792 526 812" fill="none" stroke="#eaa08c" stroke-width="3" opacity=".6"/><circle cx="432" cy="764" r="74" fill="url(#geRed)"/><circle cx="432" cy="764" r="53" fill="url(#geFace)"/><circle cx="432" cy="764" r="53" fill="none" stroke="#f0d6d6" stroke-width="3"/><circle cx="432" cy="669" r="14" fill="none" stroke="#e24444" stroke-width="7"/><rect x="424" y="680" width="16" height="14" rx="3" fill="#d92b2b"/><path d="M432 764L407 736" stroke="#2c2c2c" stroke-width="7" stroke-linecap="round"/><path d="M432 764L456 722" stroke="#e53935" stroke-width="3.5" stroke-linecap="round"/><circle cx="432" cy="764" r="8" fill="#fff" stroke="#222" stroke-width="4"/><path d="M498 704Q522 706 528 730Q532 758 510 774" fill="none" stroke="url(#geHand)" stroke-width="26" stroke-linecap="round"/><path d="M512 776Q534 792 528 814Q518 840 486 842" fill="none" stroke="url(#geHand)" stroke-width="26" stroke-linecap="round"/><path d="M470 818Q505 826 490 842" fill="none" stroke="url(#geHand)" stroke-width="26" stroke-linecap="round"/><path d="M581 666L605 642M604 688L641 678M597 711L618 719" stroke="#22a0f0" stroke-width="13" stroke-linecap="round"/></svg>';
function gpExpired() {
  _gp.finished = true; clearInterval(_gp.timer); clearInterval(_gp.poll); clearQuiet();
  var art = G('geArt'); if (art && !art.firstChild) art.innerHTML = _geHTML;
  var e = G('gpExpired'); if (e) e.classList.add('show');
}
// A tap anywhere on it closes the pages and goes back to the Recharge sheet to start a new recharge.
function gpExpiredClose() {
  var e = G('gpExpired'); if (e) e.classList.remove('show');
  gpLeave(false);
}
var GP_TICK = '<svg viewBox="0 0 84 84"><circle cx="42" cy="42" r="40" fill="#2fb457"/><path d="M24 43l12 12 25-27" fill="none" stroke="#fff" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
var GP_CROSS = '<svg viewBox="0 0 84 84"><circle cx="42" cy="42" r="40" fill="#e0413f"/><path d="M28 28l28 28M56 28L28 56" fill="none" stroke="#fff" stroke-width="6" stroke-linecap="round"/></svg>';
function gpDialog(kind, title, text) {
  G('gpDonePic').innerHTML = kind === 'tick' ? GP_TICK : GP_CROSS; G('gpDoneT').textContent = title; G('gpDoneP').textContent = text;
  G('gpDoneBtn').onclick = kind === 'tick' ? gpFinish : function () { gpLeave(false); };
  G('gpDone').classList.add('show');
}
/* ---- Refresh: where is this order now? ---- */
async function gpCheck(manual) {
  if (!_gp.order || !_gp.order.depositId || _gp.finished || _gp.busy) return;
  if (manual) { _gp.busy = true; G('gpRefresh').disabled = true; gpLoading(true); }
  var r;
  try { r = await post('/deposit/marzpay/status', { depositId: _gp.order.depositId }); }
  catch (_) { r = null; }
  finally { if (manual) { gpLoading(false); _gp.busy = false; G('gpRefresh').disabled = false; } }
  if (!r || !_gpActive || !_gp.order || _gp.finished) return;
  if (r.status !== 'success') { if (manual) gpToast(r.message || 'Could not check the payment right now'); return; }
  if (r.state === 'matched') {
    _gp.finished = true; clearInterval(_gp.timer); clearInterval(_gp.poll); clearQuiet();
    gpPaidUi(r.amountPaid || _gp.amount);
    return;
  }
  if (r.state === 'failed') {
    _gp.finished = true; clearInterval(_gp.timer); clearInterval(_gp.poll); clearQuiet();
    gpDialog('cross', 'Payment Not Completed', r.message || 'This payment was not completed.');
    return;
  }
  if (r.state === 'expired') { gpExpired(); return; }
  if (manual) gpToast('Not received yet. Approve the request on your phone, then tap Refresh.');
}
function gpRefresh() { gpCheck(true); }
// Paid: the amount shows with a green tick and the Refresh button turns into "Paid" (a tap on it goes back to the app). The wallet is refreshed behind it.
function gpPaidUi(amount) {
  G('gpPaidN').textContent = numGroup(Number(amount) || 0); G('gpPaid').classList.add('ok');
  var note = document.querySelector('#pcGpPay .gp-note'); if (note) note.innerHTML = 'Your payment was received.<br> Your wallet has been credited.';
  var b = G('gpRefresh'); b.textContent = 'Paid'; b.classList.add('paid'); b.disabled = false; b.onclick = gpFinish;
  gpToast('Payment received. Your wallet has been credited.');
  try { translateTree(G('gpRoot')); } catch (_) {}
  _gp.paidOk = true;   // from now on the round X goes back to the app (like Paid) instead of to the Recharge sheet
  clearTimeout(_gpCoachT); _gpCoachT = setTimeout(gpCoachShow, 2000);   // two seconds after the payment: the page darkens and only the X stays lit
  try { refreshAfterWithdraw(); } catch (_) {}
}
/* ---- after a paid recharge, 2 seconds later (once on a device): the guided tutorial darkens the page, only the round X stays lit and tappable, "After deposit, tap here to go back and purchase", OK ---- */
var _gpCoachT = 0;
function gpCoachHide() { clearTimeout(_gpCoachT); }
function gpCoachShow() {
  var pay = G('pcGpPay'); if (!_gpOpen || !_gp.paidOk || !pay || !pay.classList.contains('show')) return;
  try { pay.scrollTop = 0; } catch (e) {}   // the X scrolls with the page: bring it back into view first
  try { snTour.stop(); } catch (_) {}
  gpTourRun('gp_paid', [{ sel: '#pcGpPay .gp-x', title: 'Payment received', text: 'After deposit, tap here to go back and purchase', tap: true, pad: 9, radius: 999 }], { last: 'OK' });
}
/* ---- the guided tutorial on these pages: ONCE on a device each (the X to cancel first), in the page's language (the EN / LU button) ---- */
function gpTourRun(key, steps, extra) {
  var root = G('gpRoot'); if (!root || !window.snTour) return;
  var o = { root: root, onPaint: function (layer) { try { translateTree(layer); } catch (_) {} } }; for (var k in (extra || {})) o[k] = extra[k];
  snTour.run(key, steps, o);
}
var GP_TOURS = {
  pcGpPick: ['gp_pick', [
    { sel: '#pcGpPick .gp-x', title: 'Cancel anytime', text: 'Tap the X to cancel and go back to the app.', pad: 9, radius: 999 },
    { sel: '#pcGpPick .gp-methods', title: 'Choose your network', text: 'Pick MTN or Airtel, the network of the phone that will pay.', pad: 6, radius: 14 },
    { sel: '#gpNumBox', title: 'Your phone number', text: 'Type the number that will approve the payment. The request is sent to this phone.', pad: 5, radius: 12 },
    { sel: '#gpConfirm', title: 'Confirm', text: 'Tap Confirm to go on to the payment request.', pad: 5, radius: 999 }]],
  pcGpPay: ['gp_pay', [
    { sel: '#pcGpPay .gp-x', title: 'Cancel anytime', text: 'Tap the X to leave. If you already approved on your phone, your wallet still updates by itself.', pad: 9, radius: 999 },
    { sel: '#pcGpPay .gp-step', title: 'Approve on your phone', text: 'A payment request was sent to your phone. Open it and enter your PIN to approve.', pad: 4, radius: 14 },
    { sel: '#gpRefresh', title: 'Refresh', text: 'After you approve, tap Refresh to see your payment. It usually takes 1 to 3 minutes.', pad: 5, radius: 999 }]]
};
var _gpTourT = 0;
// While the request is held, the words on page 2 say it goes out when the guide ends.
function gpTourSteps(id) {
  var t = GP_TOURS[id]; if (!t) return null;
  if (id !== 'pcGpPay' || !_gp.hold) return t[1];
  return [
    { sel: '#pcGpPay .gp-x', title: 'Cancel anytime', text: 'Tap the X to leave. Nothing is sent to your phone until this guide ends.', pad: 9, radius: 999 },
    { sel: '#pcGpPay .gp-step', title: 'Approve on your phone', text: 'The payment request is sent to your phone when this guide ends. Then open it and enter your PIN to approve.', pad: 4, radius: 14 },
    { sel: '#gpRefresh', title: 'Refresh', text: 'After you approve, tap Refresh to see your payment. When this guide ends, the request is sent to your phone.', pad: 5, radius: 999 }];
}
function gpTour(id) {
  var t = GP_TOURS[id]; clearTimeout(_gpTourT); try { snTour.stop(); } catch (_) {}
  if (!t || !window.snTour || snTour.seen(t[0])) { if (id === 'pcGpPay' && _gp.hold) gpSendHeld(); return; }   // no guide to wait for: send it
  var tries = 0;
  (function wait() {
    _gpTourT = setTimeout(function () {
      var pg = G(id); if (!_gpOpen || !pg || !pg.classList.contains('show')) return;
      if (pg.classList.contains('gp-skel') || G('gpLoading') && G('gpLoading').classList.contains('show')) { if (++tries < 20) wait(); else if (id === 'pcGpPay' && _gp.hold) gpSendHeld(); return; }   // still loading
      if (id === 'pcGpPay' && _gp.paidOk) return;   // already paid: the paid tour speaks instead
      gpTourRun(t[0], gpTourSteps(id), id === 'pcGpPay' ? { onEnd: gpSendHeld } : null);
    }, tries ? 500 : 800);
  })();
}
/* ---- a request still open on the phone when the pages are closed (the X, Back, or the app was closed): it is watched quietly, and the wallet updates by itself ---- */
var _q = { id: '', t: null, n: 0 };
function saveQuiet(o, open) { try { localStorage.setItem(PEND_KEY, JSON.stringify({ id: o.depositId, amount: o.amount, expiresAt: o.expiresAt, skew: (Number(o.serverNow) || Date.now()) - Date.now(), at: Date.now(), open: !!open, network: o.network, label: o.label, payerPhone: o.payerPhone, reference: o.reference })); } catch (_) {} }
// The member closed the page himself (the X, Back, Paid): it must not come back by itself after a reload.
function markClosed() { try { var p = JSON.parse(localStorage.getItem(PEND_KEY) || 'null'); if (p && p.open) { p.open = false; localStorage.setItem(PEND_KEY, JSON.stringify(p)); } } catch (_) {} }
function clearQuiet() { clearTimeout(_q.t); _q.id = ''; try { localStorage.removeItem(PEND_KEY); } catch (_) {} }
function watchQuiet(o) {
  if (!o || !o.depositId) return;
  clearTimeout(_q.t); _q.id = o.depositId; _q.n = 0;
  var amt = Number(o.amount) || 0;
  (function again(d) {
    _q.t = setTimeout(async function () {
      if (_q.id !== o.depositId) return;
      var r = null; try { if (window.STATE && STATE.account) r = await post('/deposit/marzpay/status', { depositId: o.depositId }); } catch (_) {}
      if (_q.id !== o.depositId) return;
      if (r && r.status === 'success') {
        if (r.state === 'matched') { clearQuiet(); notify(gpCur() + ' ' + numGroup(r.amountPaid || amt) + ' added to your wallet'); try { refreshAfterWithdraw(); } catch (_) {} return; }
        if (r.state === 'failed' || r.state === 'expired') { clearQuiet(); return; }
      }
      if (++_q.n < 300) again(4000); else clearQuiet();
    }, d);
  })(2500);
}
window.snGpResume = function () {
  try {
    var p = JSON.parse(localStorage.getItem(PEND_KEY) || 'null');
    if (!p || !p.id || Date.now() - Number(p.at) > 3 * 3600 * 1000) { clearQuiet(); return; }
    // The page was open when the app was left (to approve on the phone) and the app came back fresh: bring the "Approve payment" page back, not the home screen.
    var left = Number(p.expiresAt) - (Date.now() + (Number(p.skew) || 0));
    if (p.open && p.network && left > 0) {
      var tries = 0;
      (function back() {
        if (_gpOpen) return;
        if (!(window.STATE && STATE.account)) { if (++tries < 30) setTimeout(back, 500); else watchQuiet({ depositId: p.id, amount: p.amount }); return; }
        _gp.resumed = true; _gp.amount = Number(p.amount) || 0;
        gpOpenPay({ status: 'success', auto: true, depositId: p.id, reference: p.reference || '', amount: Number(p.amount) || 0, network: p.network, label: p.label || p.network, payerPhone: p.payerPhone || '', serverNow: Date.now() + (Number(p.skew) || 0), expiresAt: Number(p.expiresAt) }, false);
      })();
      return;
    }
    if (_q.id === p.id) return;
    watchQuiet({ depositId: p.id, amount: p.amount });
  } catch (_) {}
};
window.gpPop = gpPop;
document.addEventListener('visibilitychange', function () { if (!document.hidden && _gpActive && _gp.order && !_gp.finished) gpCheck(false); });
})();
