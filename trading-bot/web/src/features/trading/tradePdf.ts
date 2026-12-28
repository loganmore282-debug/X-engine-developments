// The trade history as a PDF statement (A4), written by hand with the standard Helvetica fonts: no library, a few kilobytes, sharp at any size.
// The text is English and Western European letters only, because those are what the built-in fonts contain.
import { priceOf, reasonOf } from '../../core/fmt';
import type { TradeRow } from './Trading';

export interface PdfSummary { trades: number; wins: number; losses: number; net: number; grossProfit: number; grossLoss: number; best: number | null }
export interface PdfInfo { brand: string; holder: string; account: string; filter: string; currency: string; summary: PdfSummary; rows: TradeRow[]; cut: boolean }

const W = 595, H = 842, L = 40, R = W - 40;
type Rgb = [number, number, number];
const INK: Rgb = [0.07, 0.08, 0.1], GREY: Rgb = [0.42, 0.44, 0.48], LINE: Rgb = [0.89, 0.9, 0.92], SOFT: Rgb = [0.96, 0.965, 0.975], BLUE: Rgb = [0.08, 0.39, 0.88], RED: Rgb = [0.83, 0.19, 0.16];
// Widths of the characters 32 to 126, in thousandths of the font size.
const w = (s: string) => s.split(' ').map(Number);
const REG = w('278 278 355 556 556 889 667 191 333 333 389 584 278 333 278 278 556 556 556 556 556 556 556 556 556 556 278 278 584 584 584 556 1015 667 667 722 722 667 611 778 722 278 500 667 556 833 722 778 667 778 722 667 611 722 667 944 667 667 611 278 278 278 469 556 333 556 556 500 556 556 278 556 556 222 222 500 222 833 556 556 556 556 333 500 278 556 500 722 500 500 500 334 260 334 584');
const BOLD = w('278 333 474 556 556 889 722 238 333 333 389 584 278 333 278 278 556 556 556 556 556 556 556 556 556 556 333 333 584 584 584 611 975 722 722 722 722 667 611 778 722 278 556 722 611 833 722 778 667 778 722 667 611 722 667 944 667 667 611 333 278 333 584 556 333 556 611 556 611 556 333 611 611 278 278 556 278 889 611 611 611 611 389 556 333 611 556 778 556 556 500 389 280 389 584');
// One byte per character, as the fonts expect. The minus sign and the dashes have their own places; what the fonts do not have becomes a question mark.
const bytes = (s: string) => Array.from(s, (c) => { const n = c.codePointAt(0) as number; return n === 0x2212 || n === 0x2013 ? 0x96 : n === 0x2019 ? 0x92 : (n >= 32 && n < 127) || (n >= 160 && n < 256) ? n : 63; });
const width = (s: string, size: number, bold: boolean) => bytes(s).reduce((a, b) => a + ((bold ? BOLD : REG)[b - 32] ?? 556), 0) * size / 1000;
const num = (n: number) => String(Number(n.toFixed(2)));
const money = (n: number | null | undefined, sign = true) => (n == null || !Number.isFinite(n) ? '-' : `${sign && n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
const toneOf = (n: number | null | undefined): Rgb => (!n ? INK : n > 0 ? BLUE : RED);

class Sheet {
  out: string[] = [];
  text(s: string, x: number, y: number, size: number, { bold = false, color = INK, right = false, max = 0 }: { bold?: boolean; color?: Rgb; right?: boolean; max?: number } = {}) {
    let v = s; if (max) while (v.length > 1 && width(v, size, bold) > max) v = v.slice(0, -1);
    const hex = bytes(v).map((b) => b.toString(16).padStart(2, '0')).join('');
    this.out.push(`${color.join(' ')} rg BT /${bold ? 'B' : 'F'} ${size} Tf ${num(right ? x - width(v, size, bold) : x)} ${num(H - y)} Td <${hex}> Tj ET`);
  }
  box(x: number, y: number, bw: number, bh: number, color: Rgb) { this.out.push(`${color.join(' ')} rg ${num(x)} ${num(H - y - bh)} ${num(bw)} ${num(bh)} re f`); }
  line(y: number, color: Rgb = LINE) { this.out.push(`${color.join(' ')} RG 0.7 w ${L} ${num(H - y)} m ${R} ${num(H - y)} l S`); }
  // The logo, from the same drawing as components/Logo.tsx (a tile of 64 units).
  logo(x: number, y: number, size: number) {
    const k = size / 64; const r = 15, c = r * 0.4477; const o = this.out;
    o.push(`q ${k.toFixed(4)} 0 0 ${(-k).toFixed(4)} ${num(x)} ${num(H - y)} cm`);
    o.push(`${BLUE.join(' ')} rg ${r} 0 m ${64 - r} 0 l ${64 - c} 0 64 ${c} 64 ${r} c 64 ${64 - r} l 64 ${64 - c} ${64 - c} 64 ${64 - r} 64 c ${r} 64 l ${c} 64 0 ${64 - c} 0 ${64 - r} c 0 ${r} l 0 ${c} ${c} 0 ${r} 0 c f`);
    o.push('0.66 0.8 1 RG 4.4 w 1 J 1 j 7 53.5 m 16 44.5 l 22.5 51 l 27.5 44 l S');
    o.push('q 0.693 0.693 -0.693 0.693 41 23 cm 1 1 1 rg 0 -20 m 2.7 -20 4 -15.8 4 -11.8 c 4 -6.2 l 20 4.5 l 20 9.5 l 4 5.5 l 4 13.8 l 9 17.5 l 9 21.1 l 0 18.6 l -9 21.1 l -9 17.5 l -4 13.8 l -4 5.5 l -20 9.5 l -20 4.5 l -4 -6.2 l -4 -11.8 l -4 -15.8 -2.7 -20 0 -20 c f Q Q');
  }
}

const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }) : 'Date unknown');
const clock = (iso: string | null) => (iso ? new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : '-');
const COLS = [{ h: 'Closed', x: L + 8 }, { h: 'Pair', x: 100 }, { h: 'Type', x: 168 }, { h: 'Lots', x: 240, right: true }, { h: 'Opened at', x: 315, right: true }, { h: 'Closed at', x: 390, right: true }, { h: 'Ended by', x: 408 }, { h: 'Result', x: R - 8, right: true }];

export function tradePdf(d: PdfInfo): Blob {
  const pages: Sheet[] = []; let p = new Sheet(); let y = 0;
  const columns = () => { p.box(L, y, R - L, 22, SOFT); COLS.forEach((c) => p.text(c.h, c.x, y + 14.5, 8.5, { bold: true, color: GREY, right: c.right })); y += 22; };
  const page = (first: boolean) => {
    p = new Sheet(); pages.push(p);
    if (first) return;
    p.logo(L, 30, 18); p.text(d.brand, L + 25, 43, 10.5, { bold: true }); p.text('Trade history', R, 43, 9.5, { color: GREY, right: true }); y = 62; columns();
  };
  page(true);
  p.logo(L, 40, 34); p.text(d.brand, L + 44, 63, 18, { bold: true, max: 230 }); p.text('Trade history', R, 56, 14, { bold: true, right: true });
  p.text(`Made on ${new Date().toLocaleString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' })}`, R, 71, 9, { color: GREY, right: true }); p.line(90);
  [['Name', d.holder], ['Linked MT5 account', d.account], ['Shown', d.filter]].forEach(([k, v], i) => { const x = L + i * 175; p.text(k, x, 110, 8.5, { color: GREY }); p.text(v || '-', x, 124, 10.5, { bold: true, max: 165 }); });

  const s = d.summary; p.box(L, 144, R - L, 82, SOFT);
  p.text(`Net profit (${d.currency})`, L + 16, 167, 9, { color: GREY }); p.text(money(s.net), L + 16, 199, 26, { bold: true, color: toneOf(s.net) });
  const facts: [string, string, Rgb][] = [['Trades', String(s.trades), INK], ['Won', String(s.wins), INK], ['Lost', String(s.losses), INK], ['Profit', money(s.grossProfit, false), toneOf(s.grossProfit)], ['Loss', money(s.grossLoss), toneOf(s.grossLoss)], ['Best trade', money(s.best), toneOf(s.best)]];
  facts.forEach(([k, v, c], i) => { const x = 262 + (i % 3) * 98; const at = 162 + Math.floor(i / 3) * 34; p.text(k, x, at, 8.5, { color: GREY }); p.text(v, x, at + 14, 11.5, { bold: true, color: c }); });
  y = 246; columns();

  let key = ''; const lastDay = d.rows.length ? day(d.rows[d.rows.length - 1].closedAt) : ''; const totals = new Map<string, number>(); d.rows.forEach((r) => totals.set(day(r.closedAt), (totals.get(day(r.closedAt)) || 0) + (r.profit || 0)));
  d.rows.forEach((r, i) => {
    const k = day(r.closedAt); const head = k !== key; const last = i === d.rows.length - 1;
    if (y + (head ? 26 : 0) + 21 > H - 62) page(false);
    if (head) { key = k; p.text(k, L + 8, y + 18, 9.5, { bold: true }); if (!d.cut || k !== lastDay) p.text(money(totals.get(k)), R - 8, y + 18, 9.5, { bold: true, color: toneOf(totals.get(k)), right: true }); y += 26; p.line(y); }
    const v = y + 14; const buy = r.side === 'buy';
    p.text(clock(r.closedAt), COLS[0].x, v, 9.5, { color: GREY }); p.text(r.symbol, COLS[1].x, v, 9.5, { bold: true, max: 62 }); p.text(buy ? 'Buy' : 'Sell', COLS[2].x, v, 9.5, { color: buy ? BLUE : RED }); p.text(String(r.lots), COLS[3].x, v, 9.5, { right: true });
    p.text(priceOf(r.symbol, r.entry).replace('—', '-'), COLS[4].x, v, 9.5, { right: true }); p.text(priceOf(r.symbol, r.closePrice).replace('—', '-'), COLS[5].x, v, 9.5, { right: true }); p.text(reasonOf(r.closeReason, r.profit, r.closeCode) || '-', COLS[6].x, v, 9, { color: GREY, max: 78 });
    p.text(r.profit == null ? 'Not known' : money(r.profit), COLS[7].x, v, 9.5, { bold: true, color: toneOf(r.profit), right: true }); y += 21; if (!last) p.line(y);
  });
  if (d.cut) p.text(`Only the newest ${d.rows.length.toLocaleString('en-US')} trades are listed. The totals above count all of them.`, L + 8, y + 18, 8.5, { color: GREY });

  pages.forEach((q, i) => { q.line(H - 44); q.text('Results include commission and swap. Times are those of your device. Past results do not predict future ones.', L, H - 29, 8, { color: GREY }); q.text(`Page ${i + 1} of ${pages.length}`, R, H - 29, 8, { color: GREY, right: true }); });
  return write(pages.map((q) => q.out.join('\n')), `${d.brand} trade history`);
}

function write(content: string[], title: string): Blob {
  const kids = content.map((_, i) => `${5 + i * 2} 0 R`).join(' '); const objs = ['<< /Type /Catalog /Pages 2 0 R >>', `<< /Type /Pages /Count ${content.length} /Kids [${kids}] >>`];
  for (const f of ['Helvetica', 'Helvetica-Bold']) objs.push(`<< /Type /Font /Subtype /Type1 /BaseFont /${f} /Encoding /WinAnsiEncoding >>`);
  content.forEach((c, i) => { objs.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << /F 3 0 R /B 4 0 R >> >> /Contents ${6 + i * 2} 0 R >>`, `<< /Length ${c.length} >>\nstream\n${c}\nendstream`); });
  objs.push(`<< /Title <${bytes(title).map((b) => b.toString(16).padStart(2, '0')).join('')}> >>`);
  let out = '%PDF-1.4\n'; const at: number[] = []; objs.forEach((o, i) => { at.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; }); const xref = out.length;   // plain ASCII only, so characters and bytes are the same
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${at.map((n) => `${String(n).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objs.length + 1} /Root 1 0 R /Info ${objs.length} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new Blob([out], { type: 'application/pdf' });
}
