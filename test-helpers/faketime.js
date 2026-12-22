// preload: Date.now() and new Date() add the number of ms written in $FAKE_OFFSET_FILE
const fs = require('fs'), RD = Date, F = process.env.FAKE_OFFSET_FILE;
const off = () => { try { return Number(fs.readFileSync(F, 'utf8')) || 0; } catch (_) { return 0; } };
class FD extends RD { constructor(...a) { if (a.length === 0) super(RD.now() + off()); else super(...a); } static now() { return RD.now() + off(); } }
global.Date = FD;
