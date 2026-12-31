#!/usr/bin/env node
'use strict';
/** Candle patterns with hand-drawn candles, ATR = 10 throughout. */
const { engulfing, pinBar, breakOfStructure, detectPatterns } = require('./patterns');
const { findSwings } = require('./levels');
const { defaultConfig } = require('./config');
const { ck, end } = require('./sim.testlib').checker();
const p = defaultConfig().patterns; const A = 10;
const k = (open, high, low, close) => ({ open, high, low, close });
const flip = (c) => k(200 - c.open, 200 - c.low, 200 - c.high, 200 - c.close);

const red = k(105, 106, 100, 101); const green = k(100.5, 108, 100, 107);
ck(engulfing(red, green, A, p) === 'buy', 'bullish engulfing: green body swallows red body');
ck(engulfing(flip(red), flip(green), A, p) === 'sell', 'bearish engulfing is the mirror image');
ck(engulfing(red, k(100.5, 108, 100, 104.5), A, p) === null, 'not engulfing: close stays inside the previous body');
ck(engulfing(red, k(102, 108, 100, 107), A, p) === null, 'not engulfing: open is inside the previous body');
ck(engulfing(k(101, 106, 100, 105), green, A, p) === null, 'not engulfing: previous candle has the same colour');
ck(engulfing(k(102, 103, 100, 101), k(100.9, 104, 100, 103), A, p) === null, 'not engulfing: body too small for the volatility');
ck(engulfing(k(101.1, 106, 100, 101), green, A, p) === null, 'not engulfing: previous candle is a doji');
ck(engulfing(undefined, green, A, p) === null && engulfing(red, green, 0, p) === null, 'no previous candle or no ATR gives nothing');

const pin = k(108, 110, 100, 109); // range 10, lower wick 8, body 1, upper wick 1
ck(pinBar(pin, A, p) === 'buy', 'bullish pin bar: long lower wick, close at the top');
ck(pinBar(flip(pin), A, p) === 'sell', 'bearish pin bar is the mirror image');
ck(pinBar(k(109, 110, 100, 108), A, p) === 'buy', 'the colour of the small body does not matter');
ck(pinBar(k(104, 110, 100, 109), A, p) === null, 'not a pin bar: body too large for the wick');
ck(pinBar(k(105, 110, 100, 105.5), A, p) === null, 'not a pin bar: wicks on both sides, close in the middle');
ck(pinBar(k(100.8, 101, 100, 100.9), A, p) === null, 'not a pin bar: tiny candle');
ck(pinBar(k(100, 100, 100, 100), A, p) === null, 'not a pin bar: candle without range');
ck(pinBar(k(106.2, 110, 100, 107), A, p) === null, 'not a pin bar: upper wick too long');

// A swing high of 120 at candle 3, confirmed at candle 5.
const base = [k(100, 105, 95, 100), k(100, 108, 98, 105), k(105, 112, 103, 110), k(110, 120, 108, 112), k(112, 115, 105, 108), k(108, 111, 104, 107), k(107, 112, 105, 111)];
const bos = (last, more = []) => { const c = [...base, last, ...more]; return breakOfStructure(c, c.length - 1, findSwings(c, 2, 2), A, p); };
let b = bos(k(111, 124, 110, 123)); ck(b && b.side === 'buy' && b.level === 120, 'break of structure: close above the confirmed swing high');
ck(bos(k(111, 125, 110, 119)) === null, 'not a break: only the wick went through');
ck(bos(k(111, 121, 110, 120.3)) === null, 'not a break: close within the buffer');
ck(bos(k(111, 124, 110, 123), [k(123, 128, 122, 127)]) === null, 'not a break: the level was already broken by the previous close');
const mir = [...base, k(111, 124, 110, 123)].map(flip); b = breakOfStructure(mir, 7, findSwings(mir, 2, 2), A, p); ck(b && b.side === 'sell' && b.level === 80, 'break of structure down is the mirror image');
const early = base.slice(0, 5).concat(k(108, 124, 107, 123)); ck(breakOfStructure(early, 5, findSwings(early, 2, 2), A, p) === null, 'not a break: the swing was not confirmed before this candle');
const both = detectPatterns([...base, k(111, 112, 104, 105), k(104.5, 124, 104, 123)], 8, A, findSwings([...base, k(111, 112, 104, 105), k(104.5, 124, 104, 123)], 2, 2), p);
ck(both.length === 2 && both.every((x) => x.side === 'buy'), 'one candle can be an engulfing and a break of structure');
end('patterns');
