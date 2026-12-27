// The sign-in picture: 4 characters from the owner's charset, bold black letters on a transparent 140 x 50 picture with strike lines,
// answers are not case-sensitive, and a picture works only once.
const assert = require('assert');
const cap = require('./captcha.js');
const CH = /^[ABCDEFGHJKMNPRSTUVWXYZ23456789]{4}$/;
const ids = new Set();
for (let i = 0; i < 80; i++) {
  const c = cap.issue();
  assert(CH.test(c.code), 'code is 4 characters from the charset: ' + c.code);
  assert(c.image.startsWith('data:image/svg+xml;base64,'), 'the picture is an svg');
  const svg = Buffer.from(c.image.split(',')[1], 'base64').toString();
  assert(/viewBox="0 0 140 50"/.test(svg), 'the picture is 140 x 50');
  assert(!/<rect/i.test(svg), 'no background box: the picture is transparent');
  assert((svg.match(/<line /g) || []).length === 2, 'two strike lines');
  assert((svg.match(/<path /g) || []).length === 4, 'four letters');
  ids.add(c.id);
}
assert.strictEqual(ids.size, 80, 'every picture has its own id');
let c = cap.issue();
assert.strictEqual(cap.verify(c.id, c.code.toLowerCase()), true, 'a lowercase answer is accepted');
assert.strictEqual(cap.verify(c.id, c.code), false, 'a picture works only once');
c = cap.issue();
assert.strictEqual(cap.verify(c.id, '  ' + c.code + ' '), true, 'spaces around the answer are ignored');
c = cap.issue();
assert.strictEqual(cap.verify(c.id, 'zzzz9'), false, 'a wrong answer is refused');
assert.strictEqual(cap.verify(c.id, c.code), false, 'a wrong try uses the picture up');
assert.strictEqual(cap.verify('nope', 'ABCD'), false, 'an unknown picture is refused');
console.log('captcha: ok');
