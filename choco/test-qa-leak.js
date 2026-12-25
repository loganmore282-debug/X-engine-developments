'use strict';
// QA: long-session leak check. 200 navigations through every page; live timers (setInterval/setTimeout loops), event listeners, DOM nodes and JS heap are compared
// before / after (after a forced garbage collection). Usage: NODE_PATH=$(npm root -g) node test-qa-leak.js [ug|ci]
const L = require('./test-qa-lib');
const rk = process.argv[2] || 'ug';
const INIT = `(function(){
  var iv=new Set(), orig={si:window.setInterval,ci:window.clearInterval};
  window.setInterval=function(f,t){var id=orig.si.apply(window,arguments);iv.add(id);return id};
  window.clearInterval=function(id){iv.delete(id);return orig.ci.apply(window,arguments)};
  window.__ivCount=function(){return iv.size};
  var lc={document:0,window:0,body:0}, oa={d:document.addEventListener,w:window.addEventListener}, or={d:document.removeEventListener,w:window.removeEventListener};
  document.addEventListener=function(t,f,o){lc.document++;return oa.d.apply(document,arguments)};document.removeEventListener=function(t,f,o){lc.document--;return or.d.apply(document,arguments)};
  window.addEventListener=function(t,f,o){lc.window++;return oa.w.apply(window,arguments)};window.removeEventListener=function(t,f,o){lc.window--;return or.w.apply(window,arguments)};
  window.__lc=lc;
})();`;
(async () => {
  const qa = await L.start(), h = qa.h;
  try {
    const m = await qa.seed(rk, 7);
    const orders = (await h.get(m, '/orders')).j.orders, notes = (await h.get(m, '/notifications')).j.notifications;
    const p = await qa.page({ member: m, wait: 3500, init: INIT });
    await p.evaluate(() => { try { closeAnnouncement(); } catch (_) {} });
    const cdp = await p._ctx.newCDPSession(p);
    await cdp.send('Performance.enable');
    const snap = async () => { await cdp.send('HeapProfiler.collectGarbage'); await p.waitForTimeout(500); const ms = (await cdp.send('Performance.getMetrics')).metrics, g = n => (ms.find(x => x.name === n) || {}).value;
      const x = await p.evaluate(() => ({ iv: window.__ivCount(), lc: Object.assign({}, window.__lc), dom: document.getElementsByTagName('*').length })); return { heapMB: +(g('JSHeapUsedSize') / 1048576).toFixed(1), nodes: g('Nodes'), listeners: g('JSEventListeners'), intervals: x.iv, docWinListeners: x.lc.document + x.lc.window, dom: x.dom }; };
    const PAGES = [['home'], ['shop'], ['product', { key: m.prods[0].key }], ['orders'], ['order', { id: orders[0].id }], ['profile'], ['rewards'], ['spin'], ['deposit'], ['withdraw'], ['transactions'], ['team'], ['vip'], ['checkin'], ['points'], ['redeem'], ['salary', { period: 'weekly' }], ['notifications'], ['notification', { id: notes[0].id }], ['help'], ['settings']];
    for (let i = 0; i < 20; i++) { const [n, pr] = PAGES[i % PAGES.length]; await p.evaluate(a => uiGo(a[0], a[1], { fast: true }), [n, pr || null]); await p.waitForTimeout(120); }
    await p.evaluate(() => uiGo('home', null, { fast: true })); await p.waitForTimeout(800);
    const before = await snap(); const t0 = Date.now();
    for (let i = 0; i < 200; i++) { const [n, pr] = PAGES[i % PAGES.length]; await p.evaluate(a => uiGo(a[0], a[1], { fast: true }), [n, pr || null]); await p.waitForTimeout(60); }
    await p.evaluate(() => uiGo('home', null, { fast: true })); await p.waitForTimeout(1500);
    const after = await snap();
    console.log(rk, 'before', JSON.stringify(before)); console.log(rk, 'after 200 navigations (' + Math.round((Date.now() - t0) / 1000) + 's)', JSON.stringify(after));
    const d = { heapMB: after.heapMB - before.heapMB, nodes: after.nodes - before.nodes, listeners: after.listeners - before.listeners, intervals: after.intervals - before.intervals, docWinListeners: after.docWinListeners - before.docWinListeners };
    console.log(rk, 'delta', JSON.stringify(d));
    if (d.intervals > 3) qa.find('P2', 'setInterval leak after 200 navigations', d); if (d.listeners > 200) qa.find('P2', 'event listeners grow with navigation', d); if (d.docWinListeners > 10) qa.find('P2', 'document/window listeners grow with navigation', d); if (d.heapMB > 8) qa.find('P2', 'heap grows', d);
    console.log('page errors', JSON.stringify(p.qa.errors), 'requests', p.qa.reqs.length, 'bad', JSON.stringify(p.qa.bad.slice(0, 5)));
  } catch (e) { console.error(e); } finally { await qa.stop(); }
})();
