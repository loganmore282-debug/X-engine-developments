'use strict';
// Lucky Wheel sound: made in the phone with the Web Audio API. A whoosh when the wheel is released, a click when a section edge knocks the pointer (never more than one
// every 28 ms), a chime at the end (a rising run for a prize, a low pair for none), and silence, with no error, where there is no audio support.
const fs = require('node:fs'), vm = require('node:vm'), assert = require('node:assert/strict');
let checks = 0; const ok = (c, m) => { checks++; assert.ok(c, m); }; const eq = (a, b, m) => { checks++; assert.deepEqual(a, b, m); };
const app = fs.readFileSync(__dirname + '/user-src/original_module.js', 'utf8');
const a = app.indexOf('var _whAudio = null'), b = app.indexOf('function wheelHubImg()');
ok(a > 0 && b > a, 'the sound code is in the app');
const code = app.slice(a, b);
function world(hasAudio) {
  const made = { osc: 0, noise: 0, freqs: [], resumed: 0 }; let now = 1000;
  class Ctx {
    constructor() { this.currentTime = 0; this.sampleRate = 8000; this.state = 'suspended'; this.destination = {}; }
    resume() { made.resumed++; this.state = 'running'; }
    createOscillator() { made.osc++; const o = { type: '', frequency: { setValueAtTime: (f) => made.freqs.push(Math.round(f)), exponentialRampToValueAtTime() {} }, connect() {}, start() {}, stop() {} }; return o; }
    createGain() { return { gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect() {} }; }
    createBuffer(ch, n) { return { getChannelData: () => new Float32Array(n) }; }
    createBufferSource() { made.noise++; return { connect() {}, start() {}, stop() {} }; }
    createBiquadFilter() { return { frequency: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, Q: {}, connect() {} }; }
  }
  const win = hasAudio ? { AudioContext: Ctx } : {};
  const ctx = vm.createContext({ window: win, performance: { now: () => now }, Math, Float32Array });
  vm.runInContext(code + '\nthis.api = { whTick, whWhoosh, whResultSound, whAudioCtx };', ctx);
  return { api: ctx.api, made, advance: ms => { now += ms; } };
}
let w = world(true);
w.api.whWhoosh(); eq([w.made.noise, w.made.osc], [1, 0], 'the whoosh is one burst of filtered noise');
eq(w.made.resumed, 1, 'a suspended audio context is resumed (the tap on SPIN switches the sound on)');
w.api.whTick(); w.api.whTick(); eq(w.made.osc, 1, 'two clicks in the same instant make one');
w.advance(40); w.api.whTick(); eq(w.made.osc, 2, 'a click 40 ms later is heard');
w.made.osc = 0; w.api.whResultSound(true); ok(w.made.osc >= 8, 'a prize plays a rising run of notes (' + w.made.osc + ' tones)');
w.made.osc = 0; w.api.whResultSound(false); eq(w.made.osc, 2, 'no prize plays a soft low pair');
w = world(false);
w.api.whWhoosh(); w.api.whTick(); w.api.whResultSound(true); w.api.whResultSound(false); eq(w.made.osc + w.made.noise, 0, 'no audio support: silence and no error');
// wired into the spin
const spin = app.slice(app.indexOf('window.spinWheel = async function(){'), app.indexOf('function finishSpin(r){'));
ok(/whAudioCtx\(\);\s+\/\/ switched on by this tap/.test(spin) && /whWhoosh\(\);\s+disc\.style\.transition/.test(spin) && /whTick\(\);\s+try \{ if \(navigator\.vibrate/.test(spin), 'the tap switches the sound on, the whoosh starts with the turn and a click goes with every knock of the pointer');
ok(/whResultSound\(prize > 0\)/.test(app.slice(app.indexOf('function finishSpin(r){'), app.indexOf('// ── BONUS (Home)'))), 'the result chime plays when the wheel stops');
console.log(`PASS: wheel sound (${checks} checks)`);
