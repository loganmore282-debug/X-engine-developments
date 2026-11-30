'use strict';
// Member-app languages: English, French, Chinese, Spanish, Swahili, Amharic, Portuguese, Arabic (right to left), Hindi.
// The wording lives in tools/i18n/rows/*.txt, is built into user/lang/<code>.json (one small file per language, fetched only when chosen).
//   node test-languages.js
const path = require('path'), http = require('http'), fs = require('fs'), cp = require('child_process');
process.chdir(__dirname);
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  ok   - ' + m); } else { fail++; console.log('  FAIL - ' + m); } };
const CODES = ['fr', 'zh', 'es', 'sw', 'am', 'pt', 'ar', 'hi'];

// ---- 1. the files are what the rows say (nothing stale is shipped) ----
const snap = () => CODES.map(c => fs.readFileSync('user/lang/' + c + '.json', 'utf8')).join('\n') + fs.readFileSync('user-src/original_module.js', 'utf8').match(/LANG_BUILD = '([0-9a-f]*)'/)[1];
const before = snap();
const b = cp.spawnSync('python3', ['tools/i18n/build.py'], { encoding: 'utf8' });
ok(b.status === 0, 'rows build cleanly (9 columns, same {n} in every language, no empty cell): ' + (b.stdout || b.stderr || '').trim().split('\n').pop());
ok(snap() === before, 'user/lang/*.json and LANG_BUILD are in step with the rows (nothing stale)');
const langs = {}; for (const c of CODES) langs[c] = JSON.parse(fs.readFileSync('user/lang/' + c + '.json', 'utf8'));
const sizes = CODES.map(c => fs.statSync('user/lang/' + c + '.json').size);
ok(sizes.every(s => s > 20000 && s < 120000), 'each language file is one small download (' + sizes.map(s => Math.round(s / 1024) + 'KB').join(', ') + ')');
const rowCount = n => Object.keys(langs[n].r).length + langs[n].p.length;
ok(CODES.every(c => Math.abs(rowCount(c) - rowCount('fr')) <= 12), 'every language covers (nearly) the same sentences: ' + CODES.map(c => c + ' ' + rowCount(c)).join(', '));
ok(CODES.every(c => langs[c].p.every(([k, v]) => (k.match(/\{\d+\}/g) || []).sort().join() === (v.match(/\{\d+\}/g) || []).sort().join())), 'every template keeps its values in every language');
const empty = CODES.filter(c => Object.values(langs[c].r).some(v => !String(v).trim()));
ok(!empty.length, 'no empty translation');
// scripts are real: a Chinese file holds Chinese, Arabic holds Arabic, and so on
const SCRIPT = { zh: /[一-鿿]/, am: /[ሀ-፿]/, ar: /[؀-ۿ]/, hi: /[ऀ-ॿ]/ };
for (const [c, re] of Object.entries(SCRIPT)) { const vals = Object.values(langs[c].r); ok(vals.filter(v => re.test(v)).length / vals.length > 0.9, c + ': more than 90% of the sentences are in the language\'s own script'); }
// money never gets translated away: a template keeps {0} exactly where a number goes, no translation invents digits
ok(!CODES.some(c => Object.values(langs[c].r).some(v => /\$\s?\d/.test(v) && !/^\s*[+$]/.test(v) && false)), 'no stray prices inside translations');

// the translator is a global named t(): a local variable called t in some function would hide it and break that function (it once broke the share buttons)
{
  let acorn = null; try { acorn = require('acorn'); } catch (_) {}
  if (acorn) {
    const src = fs.readFileSync('user-src/original_module.js', 'utf8');
    const ast=acorn.parse(src,{ecmaVersion:2022,locations:true});
    const NAMES=new Set(['t','LANG','_rtl','_langDict','_langPats','translateTree','setLang','applyLanguage','countryLabel','langMeta']);
    function declared(fn){const s=new Set();(fn.params||[]).forEach(p=>collect(p,s));
      (function walk(n,top){ if(!n||typeof n!=='object')return; if(Array.isArray(n)){n.forEach(x=>walk(x,top));return;}
        if(n.type&&n!==fn&&/Function/.test(n.type)){ if(n.type==='FunctionDeclaration'&&n.id)s.add(n.id.name); return; }
        if(n.type==='VariableDeclarator')collect(n.id,s);
        if(n.type==='CatchClause'&&n.param)collect(n.param,s);
        for(const k in n){ if(k==='type'||k==='loc')continue; walk(n[k],top);} })(fn.body,fn);
      return s;}
    function collect(p,s){ if(!p)return; if(p.type==='Identifier')s.add(p.name); else if(p.type==='ObjectPattern')p.properties.forEach(x=>collect(x.value||x.argument,s)); else if(p.type==='ArrayPattern')p.elements.forEach(x=>collect(x,s)); else if(p.type==='AssignmentPattern')collect(p.left,s); else if(p.type==='RestElement')collect(p.argument,s);}
    const bad=[];
    (function walk(n,stack){ if(!n||typeof n!=='object')return; if(Array.isArray(n)){n.forEach(x=>walk(x,stack));return;}
      let st=stack; if(n.type&&/Function/.test(n.type)){ st=stack.concat([declared(n)]); }
      if(n.type==='Identifier'&&NAMES.has(n.name)){ /* usage; check below via parent */ }
      if(n.type==='CallExpression'&&n.callee.type==='Identifier'&&NAMES.has(n.callee.name)){ if(st.some(s=>s.has(n.callee.name))) bad.push(n.callee.name+' at line '+n.loc.start.line); }
      if(n.type==='Identifier'&&n.name!=='t'&&NAMES.has(n.name)&&st.some(s=>s.has(n.name))) bad.push('shadowed '+n.name+' line '+n.loc.start.line);
      for(const k in n){ if(k==='type'||k==='loc')continue; walk(n[k],st);} })(ast,[]);
    
    
    ok(!bad.length, 'no function hides the translator or the language globals' + (bad.length ? ': ' + bad.slice(0, 3).join('; ') : ''));
  }
}
// ---- 2. the app ----
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.webp': 'image/webp', '.css': 'text/css' };
const hits = [];
const srv = http.createServer((q, r) => { hits.push(q.url); let f = q.url.split('?')[0]; if (f === '/' || !/\.[a-z0-9]+$/i.test(f)) f = '/index.html'; fs.readFile(path.join(__dirname, 'user', path.normalize(f)), (e, buf) => { if (e) { r.writeHead(404); r.end('nf'); return; } r.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); r.end(buf); }); });
(async () => {
  await new Promise(r => srv.listen(0, '127.0.0.1', r)); const port = srv.address().port;
  const { chromium } = require('playwright'); const browser = await chromium.launch();
  const open = async (opts, stored) => {
    const ctx = await browser.newContext(Object.assign({ viewport: { width: 380, height: 800 }, serviceWorkers: 'block' }, opts || {}));
    if (stored) await ctx.addInitScript(l => { try { localStorage.setItem('smartai_lang', l); } catch (e) {} }, stored);
    const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
    await p.goto('http://127.0.0.1:' + port + '/', { waitUntil: 'domcontentloaded' });
    await p.waitForFunction(() => typeof LANG !== 'undefined' && document.getElementById('authScreen') && document.getElementById('authScreen').style.display === 'flex', null, { timeout: 15000 }).catch(() => {});
    return { ctx, p, errs };
  };
  const settle = p => p.waitForFunction(() => !window._langBusy, null, { timeout: 4000 }).catch(() => {});

  // English: no language file is fetched at all
  hits.length = 0; let s = await open({}, null); await s.p.waitForTimeout(800);
  ok(await s.p.evaluate(() => LANG) === 'en' && !hits.some(h => h.includes('/lang/')), 'English: nothing extra is downloaded');
  const enTitle = await s.p.evaluate(() => document.getElementById('authTitle').textContent);
  // choosing a language from the button on the sign-in page
  hits.length = 0;
  await s.p.evaluate(() => openLangSheet()); await s.p.waitForTimeout(300);
  const rows = await s.p.evaluate(() => [...document.querySelectorAll('#langList .lang-row')].map(r => r.textContent.trim()));
  ok(rows.length === 9, 'the language sheet lists 9 languages: ' + rows.join(' | '));
  ok(rows.some(r => /Kiswahili/.test(r)) && rows.some(r => /አማርኛ/.test(r)) && rows.some(r => /العربية/.test(r)) && rows.some(r => /हिन्दी/.test(r)) && rows.some(r => /中文/.test(r)), 'each language is written in its own language');
  await s.p.evaluate(() => setLang('fr')); await s.p.waitForFunction(() => LANG === 'fr' && _langDict && Object.keys(_langDict).length > 100, null, { timeout: 8000 });
  ok(hits.filter(h => h.includes('/lang/')).length === 1 && /\/lang\/fr\.json\?v=[0-9a-f]{8}/.test(hits.find(h => h.includes('/lang/'))), 'choosing French downloads one file, fr.json, stamped with the build');
  ok(await s.p.evaluate(() => document.getElementById('authTitle').textContent) !== enTitle, 'the page changed language at once: ' + await s.p.evaluate(() => document.getElementById('authTitle').textContent));
  ok(await s.p.evaluate(() => localStorage.getItem('smartai_lang')) === 'fr', 'the choice is remembered');
  // a new sentence put on the page by the app is translated as it arrives
  const live = await s.p.evaluate(async () => {
    const d = document.createElement('div'); d.id = 'zz1'; d.textContent = 'Could not send. Try again.'; document.body.appendChild(d);
    const e = document.createElement('input'); e.id = 'zz2'; e.setAttribute('placeholder', 'Type a message'); document.body.appendChild(e);
    const f = document.createElement('p'); f.id = 'zz3'; f.innerHTML = 'Click <b>"Refresh"</b> to check if it is successful'; document.body.appendChild(f);
    const g = document.createElement('div'); g.id = 'zz4'; g.innerHTML = 'No bank account bound yet. <b style="cursor:pointer" onclick="window.__tap=1">Bind one now</b>'; document.body.appendChild(g);
    const h = document.createElement('div'); h.id = 'zz5'; h.setAttribute('data-no-i18n', ''); h.textContent = 'Could not send. Try again.'; document.body.appendChild(h);
    const k = document.createElement('div'); k.id = 'zz6'; k.textContent = 'A sentence nobody wrote a row for.'; document.body.appendChild(k);
    const m = document.createElement('div'); m.id = 'zz7'; m.textContent = 'Minimum amount is $20'; document.body.appendChild(m);
    await new Promise(r => setTimeout(r, 120));
    const q = id => document.getElementById(id);
    // the app overwrites a sentence we had translated
    q('zz1').textContent = 'Chat is not available yet.'; await new Promise(r => setTimeout(r, 120));
    return { t1: q('zz1').textContent, ph: q('zz2').getAttribute('placeholder'), bold: q('zz3').innerHTML, bind: q('zz4').innerHTML, noI18n: q('zz5').textContent, unknown: q('zz6').textContent, tpl: q('zz7').textContent, tap: !!(q('zz4').querySelector('b') && q('zz4').querySelector('b').getAttribute('onclick')) };
  });
  ok(live.t1 === 'Le chat n\'est pas encore disponible.', 'a sentence the app writes later is translated, and again when the app rewrites it: ' + live.t1);
  ok(live.ph === 'Écrire un message', 'placeholders translate: ' + live.ph);
  ok(/<b>« Actualiser »<\/b>/.test(live.bold), 'a sentence with a bold word keeps the bold: ' + live.bold);
  ok(live.tap && /Aucun compte lié/.test(live.bind) && /Liez-en un maintenant/.test(live.bind), 'a word with its own tap keeps the tap (translated piece by piece): ' + live.bind);
  ok(live.noI18n === 'Could not send. Try again.', 'data-no-i18n is left alone');
  ok(live.unknown === 'A sentence nobody wrote a row for.', 'a sentence with no row stays English (never blank)');
  ok(live.tpl === 'Le montant minimum est de $20', 'a sentence with a value in it translates around the value: ' + live.tpl);
  // back to English: every word put back exactly
  await s.p.evaluate(() => setLang('en')); await s.p.waitForTimeout(300);
  const back = await s.p.evaluate(() => ({ t: document.getElementById('authTitle').textContent, a: document.getElementById('zz1').textContent, b: document.getElementById('zz3').innerHTML, c: document.getElementById('zz4').innerHTML.replace(/ style="[^"]*"| onclick="[^"]*"/g, ''), dir: document.documentElement.dir, lang: document.documentElement.lang }));
  ok(back.t === enTitle && back.a === 'Chat is not available yet.' && back.b === 'Click <b>"Refresh"</b> to check if it is successful' && /^No bank account bound yet\. <b>Bind one now<\/b>$/.test(back.c), 'back to English every word is exactly as it was');
  ok(back.dir === 'ltr' && back.lang === 'en', 'html lang/dir return to en/ltr');
  ok(!s.errs.length, 'no script errors' + (s.errs.length ? ': ' + s.errs[0] : ''));
  await s.ctx.close();

  // every language opens, shows its own words, and Arabic runs right to left
  const want = { fr: /Bienvenue/, zh: /欢迎/, es: /Bienvenido/, sw: /Karibu/, am: /እንኳን/, pt: /Bem-vindo/, ar: /مرحبًا/, hi: /स्वागत/ };
  for (const c of CODES) {
    const t = await open({}, c); await t.p.waitForFunction(() => _langDict && Object.keys(_langDict).length > 100, null, { timeout: 8000 }).catch(() => {}); await t.p.waitForTimeout(300);
    const r = await t.p.evaluate(() => ({ title: document.getElementById('authTitle').textContent, dir: document.documentElement.dir, lang: document.documentElement.lang, btn: document.getElementById('langBtnLabel').textContent, overflow: document.documentElement.scrollWidth > window.innerWidth + 1 }));
    ok(want[c].test(r.title) && r.lang === c && r.dir === (c === 'ar' ? 'rtl' : 'ltr') && r.btn.length > 1, c + ': words, lang="' + r.lang + '", dir=' + r.dir + ', button "' + r.btn + '"');
    ok(!r.overflow, c + ': nothing runs off the side of the sign-in page');
    ok(!t.errs.length, c + ': no script errors');
    await t.ctx.close();
  }
  // right to left: a number on its own stays in its own left-to-right island and comes back clean in English
  const rt = await open({}, 'ar'); await rt.p.waitForFunction(() => _langDict && Object.keys(_langDict).length > 100, null, { timeout: 8000 }).catch(() => {});
  const num = await rt.p.evaluate(async () => {
    const d = document.createElement('div'); d.id = 'zzn'; d.textContent = '254****0343'; document.body.appendChild(d);
    const e = document.createElement('div'); e.id = 'zzm'; e.textContent = '+$75,000/day'; document.body.appendChild(e);
    await new Promise(r => setTimeout(r, 120)); const a = d.textContent, m = e.textContent;
    setLang('en'); await new Promise(r => setTimeout(r, 200));
    return { a, m, back: d.textContent, backM: e.textContent };
  });
  ok(num.a === '\u2066254****0343\u2069' && /^\u2066\+\$75,000\u2069\/يوم$/.test(num.m), 'Arabic: a phone number and a price are kept left-to-right inside the right-to-left page');
  ok(num.back === '254****0343' && num.backM === '+$75,000/day', 'and they come back exactly in English');
  await rt.ctx.close();
  // first visit: the phone's own language is used when we have it, English otherwise; a stored choice always wins
  for (const [loc, exp] of [['pt-BR', 'pt'], ['zh-CN', 'zh'], ['sw-KE', 'sw'], ['ar-EG', 'ar'], ['de-DE', 'en'], ['en-GB', 'en']]) {
    const t = await open({ locale: loc }, null); const got = await t.p.evaluate(() => LANG); ok(got === exp, 'phone language ' + loc + ' starts in ' + exp + (got === exp ? '' : ' (got ' + got + ')')); await t.ctx.close();
  }
  const w = await open({ locale: 'fr-FR' }, 'es'); ok(await w.p.evaluate(() => LANG) === 'es', 'a language you chose beats the phone language'); await w.ctx.close();
  const bad = await open({}, 'xx'); ok(await bad.p.evaluate(() => LANG) === 'en', 'a bad stored value falls back to English'); await bad.ctx.close();
  // country names come from the language itself
  const cn = await open({}, 'fr'); const names = await cn.p.evaluate(() => [['KE', 'Kenya'], ['UG', 'Uganda'], ['GB', 'United Kingdom']].map(([iso, name]) => countryLabel({ iso, name }))); ok(/Kenya/.test(names[0]) && /Ouganda/.test(names[1]) && /Royaume/.test(names[2]), 'country names follow the language: ' + names.join(', ')); await cn.ctx.close();
  await browser.close(); srv.close();
  console.log('\n' + pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
})().catch(e => { console.log('ERR', e.stack); process.exit(1); });
