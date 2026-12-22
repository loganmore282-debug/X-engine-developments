/* mtConfetti({ intensity: 0.5-1.5, origin: 'cannons'|'top'|'both', duration: ms, zIndex: n })
 * Canvas confetti with simple physics (ES5, no libraries). Returns { stop() }.
 * A new call replaces the running one; nothing is drawn under reduced motion. */
(function (win, doc) {
  'use strict';

  var M = Math, PI = M.PI, TAU = PI * 2;
  var GOLDS = ['#ffb000', '#ffb000', '#ffd24a', '#ffd24a', '#ffe9a8', '#c98a10'];
  var ACCENTS = ['#ffe9a8', '#ffd24a', '#fff4d0', '#c98a10'];
  var SIZES = [[9, 15], [2.2, 3.4], [2.8, 4.8], [5.5, 8.5]]; // size ranges per kind
  var current = null; // the show now running

  function rnd(a, b) { return a + M.random() * (b - a); }
  function pick(list) { return list[(M.random() * list.length) | 0]; }

  // Lighten (amt > 0) or darken (amt < 0) a #rrggbb colour.
  function shade(hex, amt) {
    var n = parseInt(hex.slice(1), 16), c = [n >> 16, n >> 8 & 255, n & 255];
    return 'rgb(' + c.map(function (v) { return M.round(amt > 0 ? v + (255 - v) * amt : v * (1 + amt)); }) + ')';
  }

  win.mtConfetti = function (opts) {
    opts = opts || {};
    if (current) current.stop();
    if (win.matchMedia && win.matchMedia('(prefers-reduced-motion: reduce)').matches) return { stop: function () {} };

    var W = win.innerWidth, H = win.innerHeight;
    var dpr = M.min(win.devicePixelRatio || 1, 2), dur = (opts.duration || 3500) / 1000;
    // 120 pieces on phones (cap 140), 200 on wide screens.
    var base = W <= 600 ? 120 : 200;
    var total = M.round(base * M.max(0.5, M.min(1.17, opts.intensity || 1)));
    var sc = M.max(0.8, M.min(1.8, H / 780)), G = 900 * sc; // speed scale, gravity (px/s^2)
    var handle = { stop: stop }, parts = [], raf = 0, last = null, t = 0, done = false;

    var cv = doc.createElement('canvas');
    cv.style.cssText = 'position:fixed;left:0;top:0;pointer-events:none;width:' + W + 'px;height:' + H +
      'px;z-index:' + (opts.zIndex || 99999);
    cv.width = W * dpr | 0;
    cv.height = H * dpr | 0;
    doc.body.appendChild(cv);
    var ctx = cv.getContext('2d');

    // One piece: kind 0 paper, 1 ribbon, 2 circle, 3 star; vt = terminal speed.
    function make(x, y, vx, vy, delay, life, vt) {
      var r = M.random(), kind = r < 0.54 ? 0 : r < 0.69 ? 1 : r < 0.87 ? 2 : 3;
      var q = M.random(), col = q < 0.6 ? pick(GOLDS) : q < 0.72 ? '#ffffff' : pick(ACCENTS);
      var metal = M.random() < 0.35, z = rnd(0.55, 1.4); // z: fake depth
      var w = rnd(SIZES[kind][0], SIZES[kind][1]) * z;
      parts.push({
        kind: kind, x: x, y: y, vx: vx, vy: vy, vt: vt * z, w: w,
        h: kind === 0 ? w * rnd(0.45, 0.85) : kind === 1 ? rnd(24, 40) * z : w,
        age: -delay, life: M.max(0.4, M.min(life, dur - delay)),
        drag: rnd(1.4, 2.4), sw: rnd(0, TAU), swSpd: rnd(2, 5), swAmp: rnd(25, 80) * sc, // sway
        tilt: rnd(0, TAU), tiltSpd: rnd(6, 16) * (M.random() < 0.5 ? -1 : 1), // flip
        ang: rnd(0, TAU), spin: rnd(-4, 4) * (kind === 1 ? 0.4 : 1),
        c1: metal ? shade(col, 0.4) : col, // front face
        c2: shade(col, metal ? -0.35 : -0.18) // back face (metal: light/dark)
      });
    }

    // Cannons: bottom corners, aimed inward, two volleys. Rain: from above the top.
    function launch(n, cannons) {
      for (var i = 0; i < n; i++) {
        var left = i % 2 === 0, second = i > n * 0.65, a = rnd(56, 84) * PI / 180;
        var v = rnd(1000, 2300) * sc;
        if (cannons) make(left ? rnd(0, 12) : W - rnd(0, 12), H + 4, (left ? 1 : -1) * M.cos(a) * v, -M.sin(a) * v,
          second ? rnd(0.3, 0.5) : rnd(0, 0.18), rnd(2.3, 3.3), rnd(230, 360) * sc);
        else make(rnd(-10, W + 10), rnd(-50, -12), rnd(-30, 30), rnd(30, 120) * sc,
          rnd(0, 0.9), rnd(2.4, 3), rnd(190, 300) * sc);
      }
    }
    var nb = opts.origin === 'cannons' ? total : opts.origin === 'top' ? 0 : M.round(total * 0.58);
    launch(nb, true);
    launch(total - nb, false);

    // Draw one piece; f = cos(spin angle) squashes it, which makes the flip.
    function draw(p, f) {
      var c = M.cos(p.ang) * dpr, s = M.sin(p.ang) * dpr, i;
      var g = p.kind === 1 ? 1 : f < 0 ? M.min(f, -0.07) : M.max(f, 0.07); // never fully edge-on
      ctx.setTransform(c, s, -s * g, c * g, p.x * dpr, p.y * dpr); // rotate, then flip-squash
      ctx.fillStyle = ctx.strokeStyle = f > 0 ? p.c1 : p.c2;
      ctx.beginPath();
      if (p.kind === 0) { ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h); return; }
      if (p.kind === 1) { // ribbon: a wavy line, thinner when edge-on
        ctx.lineWidth = p.w * (0.35 + 0.65 * M.abs(f));
        for (i = 0; i <= 8; i++) ctx[i ? 'lineTo' : 'moveTo'](p.h * (i / 8 - 0.5), M.sin(p.tilt + i * 0.8) * p.h * 0.12);
        ctx.stroke();
        return;
      }
      if (p.kind === 2) ctx.arc(0, 0, p.w, 0, TAU);
      else for (i = 0; i < 10; i++) { // 5-point star
        var r = (i % 2 ? 0.45 : 1) * p.w;
        ctx[i ? 'lineTo' : 'moveTo'](M.sin(i * PI / 5) * r, -M.cos(i * PI / 5) * r);
      }
      ctx.fill();
    }

    function step(dt) {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, cv.width, cv.height);
      for (var i = parts.length - 1; i >= 0; i--) {
        var p = parts[i];
        p.age += dt;
        if (p.age < 0) continue; // not launched yet
        var u = p.age / p.life;
        if (u >= 1 || p.y > H + 60) { parts[i] = parts[parts.length - 1]; parts.pop(); continue; }
        p.tilt += p.tiltSpd * dt;
        var f = M.cos(p.tilt);
        var e = M.exp(-p.drag * (0.6 + 0.4 * M.abs(f)) * dt); // wide face, more drag
        p.vy = (p.vy + G * dt) * e;
        p.vx *= e;
        if (p.vy > p.vt) p.vy += (p.vt - p.vy) * M.min(1, 8 * dt); // ease to terminal speed
        p.sw += p.swSpd * dt;
        p.x += (p.vx + M.sin(p.sw) * p.swAmp) * dt;
        p.y += p.vy * dt;
        p.ang += p.spin * dt;
        ctx.globalAlpha = u > 0.8 ? (1 - u) / 0.2 : 1; // fade during the last 20 % of life
        draw(p, f);
      }
    }

    function frame(now) {
      raf = 0;
      if (done) return;
      var dt = last === null ? 0 : M.min((now - last) / 1000, 0.05); // no jumps after a stall
      last = now;
      t += dt;
      step(dt);
      if (t >= dur || !parts.length) stop(); else raf = win.requestAnimationFrame(frame);
    }

    function onVisibility() { // pause while the tab is hidden
      if (doc.hidden) { win.cancelAnimationFrame(raf); raf = 0; }
      else { last = null; raf = win.requestAnimationFrame(frame); }
    }

    function onResize() {
      var w2 = win.innerWidth, h2 = win.innerHeight; if (!w2 || !h2) return;
      cv.style.width = w2 + 'px'; cv.style.height = h2 + 'px'; cv.width = w2 * dpr | 0; cv.height = h2 * dpr | 0;
      W = w2; H = h2;
    }
    function stop() {
      if (done) return;
      done = true;
      win.cancelAnimationFrame(raf);
      doc.removeEventListener('visibilitychange', onVisibility);
      win.removeEventListener('resize', onResize);
      if (cv.parentNode) doc.body.removeChild(cv);
      parts.length = 0;
      if (current === handle) current = null;
    }

    doc.addEventListener('visibilitychange', onVisibility);
    win.addEventListener('resize', onResize); // the address bar sliding or the phone turning only re-fits the canvas: the show goes on
    if (!doc.hidden) raf = win.requestAnimationFrame(frame);
    current = handle;
    return handle;
  };
})(window, document);
