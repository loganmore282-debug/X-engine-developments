// check.js : overflow / clipped-text scan at 320, 390, 430 for EN and FR pages
const { chromium } = require('playwright'); const fs = require('fs'); const path = require('path');
const ROOT = path.join(__dirname, '..');
const only = (process.argv.find(a => a.startsWith('--only=')) || '').replace('--only=', '').split(',').filter(Boolean);
(async () => {
  const b = await chromium.launch(); const rep = []; let pages = 0;
  for (const dir of ['pages', 'fr']) {
    for (const f of fs.readdirSync(path.join(ROOT, dir)).filter(x => x.endsWith('.html'))) {
      const n = f.replace('.html', ''); if (only.length && !only.includes(n)) continue;
      for (const w of [320, 390, 430]) {
        const ctx = await b.newContext({ viewport: { width: w, height: 844 }, deviceScaleFactor: 1, reducedMotion: 'reduce' }); const p = await ctx.newPage();
        await p.goto(`file://${ROOT}/${dir}/${f}`); await p.waitForTimeout(250); pages++;
        const issues = await p.evaluate((w) => {
          const out = [];
          const vw = document.documentElement.clientWidth;
          if (document.documentElement.scrollWidth > vw + 1) out.push(`PAGE scrollWidth ${document.documentElement.scrollWidth} > ${vw}`);
          const skip = (el) => el.closest('.chips,.hero-track,.sheet:not(.show),.dialog:not(.show),.fab-menu,.toast:not(.static),.backdrop,.nav-progress,.page-loader,.boot .bar,.bg-top,.tabs-u,.hide,.wheel-box svg g') || getComputedStyle(el).visibility === 'hidden';
          const label = (el) => (el.className && el.className.baseVal === undefined ? '.' + String(el.className).trim().split(/\s+/).slice(0, 2).join('.') : el.tagName) + ' "' + (el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 28) + '"';
          document.querySelectorAll('.app *, .bnav-wrap *, .sheet.show *, .dialog.show *').forEach(el => {
            if (skip(el)) return; const r = el.getBoundingClientRect(); if (!r.width && !r.height) return;
            const cs = getComputedStyle(el);
            if (r.right > vw + 1.5 || r.left < -1.5) { if (!el.closest('svg') ) out.push(`OUT-OF-VIEW ${label(el)} [${Math.round(r.left)}..${Math.round(r.right)}]`); }
            const hasText = Array.prototype.some.call(el.childNodes, n => n.nodeType === 3 && n.textContent.trim());
            if (hasText && (cs.overflow !== 'visible' || cs.textOverflow === 'ellipsis') && el.scrollWidth > el.clientWidth + 1 && !el.closest('svg')) out.push(`CLIPPED-X ${label(el)} sw=${el.scrollWidth} cw=${el.clientWidth}`);
            if (hasText && cs.overflow !== 'visible' && cs.overflowY !== 'visible' && el.scrollHeight > el.clientHeight + 2 && cs.display !== 'inline' && !(cs.webkitLineClamp && cs.webkitLineClamp !== 'none')) out.push(`CLIPPED-Y ${label(el)} sh=${el.scrollHeight} ch=${el.clientHeight}`);
            // text wider than its container (visible overflow)
            if (hasText && cs.overflow === 'visible' && cs.display !== 'inline') { const par = el.parentElement; if (par) { const pr = par.getBoundingClientRect(); if (el.scrollWidth > el.clientWidth + 2 && el.clientWidth > 0) out.push(`TEXT-OVERFLOW ${label(el)} sw=${el.scrollWidth} cw=${el.clientWidth}`); } }
          });
          return [...new Set(out)].slice(0, 12);
        }, w);
        if (issues.length) rep.push({ page: `${dir}/${n}`, w, issues });
        await ctx.close();
      }
    }
  }
  await b.close();
  fs.writeFileSync(path.join(ROOT, 'compare/overflow-report.json'), JSON.stringify(rep, null, 1));
  console.log('checked', pages, 'page-widths; with issues:', rep.length);
  rep.slice(0, 60).forEach(r => console.log(r.page, r.w, '\n   ' + r.issues.join('\n   ')));
})();
