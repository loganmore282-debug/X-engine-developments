#!/usr/bin/env python3
"""Cuts the app's 3D icons out of the owner's own pictures (design/art-src/ic-*-source.jpg, salary-*-source.jpg) into design/art/ic-*.webp and salary-*.webp.

  tiles   the coloured rounded-square 3D tiles (Home quick actions, Home grid, Profile Quick Access, wallet statistics, Profile list). A square "squircle" is fitted to
          the tile (so the edge is perfectly smooth, never ragged), the soft coloured glow under the tile is dropped (the app puts its own tinted shadow under every
          icon), and the colour at the rim is pulled in from inside so no cream halo is left.
  glyphs  the free-standing 3D glyphs (bottom bar, header buttons, menu, lightning bolt): opacity from the colour distance to the backdrop, colour un-mixed.
  nav     the bottom bar's picture shows Profile in its active (red) state and Home / Shop / Rewards in the resting (brown) state. The other state of each is made by
          giving the glyph the shading of the other one (same light and dark places), so all four exist in both states.
  salary  the three Salary pictures (calendar, wallet, trophy): backdrop removed, one shared crop so the three keep the same scale; once as the Home card
          (salary-*.webp, 118 x 91) and once square for the top of each Salary page (salary-page-*.webp, 104 x 104).
Run:  python3 design/tools/icons3d.py   (needs Pillow, numpy, scipy)
"""
import os, sys
import numpy as np
from PIL import Image
from scipy import ndimage as ndi
from scipy.optimize import minimize

HERE = os.path.dirname(os.path.abspath(__file__)); SRC = os.path.join(HERE, '..', 'art-src'); OUT = os.path.join(HERE, '..', 'art')
sys.path.insert(0, HERE)

def load(f): return np.asarray(Image.open(os.path.join(SRC, f)).convert('RGB')).astype(np.float64)

def save(im, name, q=92):
    p = os.path.join(OUT, name); im.save(p, 'WEBP', quality=q, method=6, alpha_quality=100); print('%-26s %3dx%-3d %3d KB' % (name, im.width, im.height, max(1, os.path.getsize(p) // 1024)))

# ---------------------------------------------------------------- tiles
def sq_f(shape, p):
    cx, cy, a, b, n = p; h, w = shape; yy, xx = np.mgrid[0:h, 0:w]
    return (np.abs((xx + .5 - cx) / a) ** n + np.abs((yy + .5 - cy) / b) ** n) ** (1.0 / n)

def fit_squircle(mask, a, n=3.1):
    """centre of a square squircle of half-size a (exponent n) that best covers the mask. Ideal pixels outside the mask cost more than mask pixels outside the shape,
    so a glow under the tile cannot drag the shape down."""
    ys, xs = np.where(mask); cx = (xs.min() + xs.max() + 1) / 2; cy = (ys.min() + ys.max() + 1) / 2
    def cost(q):
        ideal = sq_f(mask.shape, [q[0], q[1], a, a, n]) <= 1
        return 2.0 * (ideal & ~mask).sum() + 0.5 * (mask & ~ideal).sum()
    best = None
    for dy in (0, -6, 6):
        r = minimize(cost, [cx, cy + dy], method='Nelder-Mead', options={'xatol': .05, 'fatol': 1, 'maxiter': 300})
        if best is None or r.fun < best.fun: best = r
    return [best.x[0], best.x[1], a, a, n]

def tile(a, box, shrink=1.0, thr=48.0, sat_min=0.45, pad=46, n=3.1, feather=1.2, auto=False):
    H, W, _ = a.shape; x0, y0, x1, y1 = box
    cx0, cy0, cx1, cy1 = max(0, x0 - pad), max(0, y0 - pad), min(W, x1 + pad), min(H, y1 + pad); c = a[cy0:cy1, cx0:cx1]; h, w, _ = c.shape
    left = np.median(c[:, :6], axis=1); right = np.median(c[:, -6:], axis=1)
    bg = ndi.uniform_filter1d((left + right) / 2, 9, axis=0)[:, None, :]
    d = np.sqrt(((c - bg) ** 2).sum(2)); mx = c.max(2); mn = c.min(2); sat = np.where(mx > 0, (mx - mn) / np.maximum(mx, 1e-6), 0)
    m = ndi.binary_closing((d > thr) & (sat > sat_min), iterations=2); lab, _ = ndi.label(m); best = None
    for i, sl in enumerate(ndi.find_objects(lab), 1):
        if sl[0].start == 0 or sl[1].start == 0 or sl[0].stop == h or sl[1].stop == w: continue
        sz = (lab[sl] == i).sum()
        if best is None or sz > best[0]: best = (sz, i)
    mask = ndi.binary_opening(ndi.binary_fill_holes(lab == best[1]), iterations=2)
    half = (x1 - x0) / 2.0 - shrink
    if auto:   # the size from the picture itself (width of what was found), for tiles whose box was only estimated by eye
        xs_ = np.where(mask.any(axis=0))[0]; half = (xs_.max() - xs_.min() + 1) / 2.0 - shrink
    p = fit_squircle(mask, half, n)
    f = sq_f(mask.shape, p); al = np.clip((1 - f) * half / feather + .5, 0, 1)
    ideal = al > .5; core = ndi.distance_transform_edt(ideal) >= 3
    idx = ndi.distance_transform_edt(~core, return_distances=False, return_indices=True)
    fg = np.where(core[..., None], c, c[idx[0], idx[1]])
    ys, xs = np.where(al > .01); y0_, y1_, x0_, x1_ = ys.min(), ys.max() + 1, xs.min(), xs.max() + 1
    im = Image.fromarray(np.clip(np.dstack([fg, al * 255])[y0_:y1_, x0_:x1_], 0, 255).astype(np.uint8), 'RGBA'); im.off = (cx0 + x0_, cy0 + y0_); return im

# ---------------------------------------------------------------- glyphs
def glyph(a, box, pad=18, thr=30.0, close=3, keep_frac=.04, soft=.5, fill=True):
    H, W, _ = a.shape; x0, y0, x1, y1 = box
    cx0, cy0, cx1, cy1 = max(0, x0 - pad), max(0, y0 - pad), min(W, x1 + pad), min(H, y1 + pad); c = a[cy0:cy1, cx0:cx1]; h, w, _ = c.shape
    ring = np.concatenate([c[:4].reshape(-1, 3), c[-4:].reshape(-1, 3), c[:, :4].reshape(-1, 3), c[:, -4:].reshape(-1, 3)]); bgc = np.median(ring, axis=0)
    d = np.sqrt(((c - bgc) ** 2).sum(2)); m = ndi.binary_closing(d > thr, iterations=close); lab, _ = ndi.label(m)
    objs = [(sl, (lab[sl] == i).sum(), i) for i, sl in enumerate(ndi.find_objects(lab), 1)]
    objs = [o for o in objs if not (o[0][0].start == 0 or o[0][1].start == 0 or o[0][0].stop == h or o[0][1].stop == w)]
    big = max(o[1] for o in objs); keep = np.zeros_like(m)
    for sl, sz, i in objs:
        if sz >= big * keep_frac: keep |= (lab == i)
    if fill: keep = ndi.binary_fill_holes(keep)
    core = ndi.binary_erosion(keep, iterations=3)
    dc = np.percentile(d[core], 40) if core.any() else d[keep].max()
    alpha = np.clip((d - 6) / (soft * dc - 6), 0, 1) * ndi.binary_dilation(keep, iterations=2); alpha = np.where(core, 1.0, alpha)
    safe = np.maximum(alpha, 1e-3)[..., None]; fg = np.clip((c - (1 - alpha[..., None]) * bgc) / safe, 0, 255); fg = np.where((alpha >= .999)[..., None], c, fg); fg[alpha < .02] = 0
    ys, xs = np.where(alpha > .02); y0_, y1_, x0_, x1_ = ys.min(), ys.max() + 1, xs.min(), xs.max() + 1
    im = Image.fromarray(np.clip(np.dstack([fg, alpha * 255])[y0_:y1_, x0_:x1_], 0, 255).astype(np.uint8), 'RGBA'); im.off = (cx0 + x0_, cy0 + y0_); return im

def disc(a, box, pad=30, thr=48.0, sat_min=0.45):
    """a round button (the red plus badge, the red people ball): found by its colour, drawn as a perfect circle of the same size and centre, colour taken from the picture"""
    H, W, _ = a.shape; x0, y0, x1, y1 = box
    cx0, cy0, cx1, cy1 = max(0, x0 - pad), max(0, y0 - pad), min(W, x1 + pad), min(H, y1 + pad); c = a[cy0:cy1, cx0:cx1]; h, w, _ = c.shape
    mx = c.max(2); mn = c.min(2); sat = np.where(mx > 0, (mx - mn) / np.maximum(mx, 1e-6), 0)
    m = ndi.binary_fill_holes(ndi.binary_opening((sat > sat_min) & (mx > 120), iterations=2)); lab, _ = ndi.label(m)
    sizes = ndi.sum(m, lab, range(1, lab.max() + 1)); m = lab == (1 + int(np.argmax(sizes)))
    ys, xs = np.where(m); cx, cy = xs.mean() + .5, ys.mean() + .5; r = np.sqrt(m.sum() / np.pi)
    yy, xx = np.mgrid[0:h, 0:w]; al = np.clip(r - np.hypot(xx + .5 - cx, yy + .5 - cy) + .5, 0, 1)
    core = ndi.distance_transform_edt(al > .5) >= 3
    idx = ndi.distance_transform_edt(~core, return_distances=False, return_indices=True)
    fg = np.where(core[..., None], c, c[idx[0], idx[1]])
    ys, xs = np.where(al > .01); y0_, y1_, x0_, x1_ = ys.min(), ys.max() + 1, xs.min(), xs.max() + 1
    im = Image.fromarray(np.clip(np.dstack([fg, al * 255])[y0_:y1_, x0_:x1_], 0, 255).astype(np.uint8), 'RGBA'); im.off = (cx0 + x0_, cy0 + y0_); return im

def compose(*parts):
    """pieces cut from the same source (each knows where it sat) laid back into one picture, first piece at the bottom"""
    X0 = min(p.off[0] for p in parts); Y0 = min(p.off[1] for p in parts); X1 = max(p.off[0] + p.width for p in parts); Y1 = max(p.off[1] + p.height for p in parts)
    out = Image.new('RGBA', (X1 - X0, Y1 - Y0), (0, 0, 0, 0))
    for p in parts: out.alpha_composite(p, (p.off[0] - X0, p.off[1] - Y0))
    out.off = (X0, Y0); return out

def fit(im, side, by='max'):
    """scaled so its longest side (or its width / height) is `side` px: the pictures are kept at about 3x the size they are shown at"""
    k = side / (max(im.size) if by == 'max' else im.width if by == 'w' else im.height)
    return im.resize((max(1, round(im.width * k)), max(1, round(im.height * k))), Image.LANCZOS)

def reshade(src, ramp):
    """gives src the colours of ramp: every opaque pixel takes the colour that ramp has at the same brightness rank (so the lit and shaded places stay where they are)"""
    s = np.asarray(src).astype(np.float64); r = np.asarray(ramp).astype(np.float64)
    ls = s[..., :3] @ np.array([.299, .587, .114]); lr = r[..., :3] @ np.array([.299, .587, .114])
    sm = s[..., 3] > 200; rm = r[..., 3] > 200
    rr = np.argsort(lr[rm]); rcol = r[..., :3][rm][rr]
    rank = np.zeros(sm.sum()); order = np.argsort(ls[sm]); rank[order] = np.arange(len(order)) / max(1, len(order) - 1)
    idx = np.clip((rank * (len(rcol) - 1)).astype(int), 0, len(rcol) - 1)
    out = s.copy(); out[..., :3][sm] = rcol[idx]
    # the antialiased rim keeps its own opacity; its colour follows the nearest opaque pixel
    near = ndi.distance_transform_edt(~sm, return_distances=False, return_indices=True)
    out[..., :3] = np.where(sm[..., None], out[..., :3], out[near[0], near[1]][..., :3])
    return Image.fromarray(np.clip(out, 0, 255).astype(np.uint8), 'RGBA')

# ---------------------------------------------------------------- the second set: Profile header, Team, VIP, Orders, Points, Exchange, Lucky Draw, Deposit / Withdraw
CREAM = {'thr': 18.0, 'sat_min': 0.0, 'pad': 30, 'shrink': 2.2, 'auto': True}     # cream / pale tiles on a cream card (the rim is only a little darker than the card)

def more():
    a = load('ic-profile-header-source.jpg')                                         # the two red Profile header buttons, whole, and the white crown of the "Level" pill
    save(fit(tile(a, (280, 222, 625, 566), auto=True), 120), 'ic-p-headset.webp')
    save(fit(tile(a, (680, 222, 1025, 566), auto=True), 120), 'ic-p-bell.webp')
    save(fit(glyph(a, (500, 830, 600, 920), pad=6, thr=34, fill=False), 44), 'ic-crown-w.webp')
    save(fit(tile(load('ic-team-card-source.jpg'), (265, 285, 740, 760), auto=True, thr=40, pad=40, shrink=2.0), 132), 'ic-t-users.webp')   # gold-edged brown tile on the dark Team card
    a = load('ic-vip-source.jpg')
    for nm, box in (('v-trend', (70, 58, 155, 145)), ('v-up', (458, 58, 545, 145)), ('v-calendar', (70, 275, 155, 362)), ('v-crown', (458, 275, 545, 362)), ('v-crown-red', (70, 552, 155, 640))):
        save(fit(tile(a, box, auto=True, pad=30), 108), 'ic-%s.webp' % nm)
    save(fit(tile(a, (70, 667, 155, 755), **dict(CREAM, pad=10)), 108), 'ic-v-crown-cream.webp')
    save(fit(tile(load('ic-points-source.jpg'), (56, 122, 146, 214), **dict(CREAM, pad=10)), 114), 'ic-pt-coin.webp')
    # header buttons: only the brown glyph (the cream button under it is drawn by the app)
    save(fit(glyph(load('ic-orders-source.jpg'), (890, 165, 988, 270), pad=10, thr=30), 72), 'ic-h-bag.webp')
    save(fit(glyph(load('ic-exchange-source.jpg'), (1342, 180, 1460, 300), pad=10, thr=30), 72), 'ic-h-gift.webp')
    save(fit(glyph(load('ic-deposit-page-source.jpg'), (784, 138, 892, 248), pad=8, thr=30, fill=False), 72), 'ic-h-history.webp')
    a = load('ic-wheel-head-source.jpg')                                             # the dark Lucky Draw header: white archive box and white bell on a dark glass circle
    save(fit(glyph(a, (404, 320, 552, 458), pad=10, thr=30), 72), 'ic-h-archive-w.webp')
    save(fit(glyph(a, (818, 308, 952, 470), pad=10, thr=30), 72), 'ic-h-bell-w.webp')
    a = load('ic-wheel-top-source.jpg')
    tok = compose(tile(a, (104, 157, 239, 293), **dict(CREAM, auto=False, shrink=1.0)), disc(a, (185, 240, 270, 324)))   # the ticket tile with its red plus badge
    save(fit(tok, round(max(tok.size) * 100 / 135)), 'ic-w-tokens.webp')
    save(fit(tile(a, (894, 157, 1030, 293), **CREAM), 100), 'ic-w-clock.webp')
    save(fit(glyph(a, (112, 458, 180, 508), pad=6, thr=24), 56), 'ic-w-ticket.webp')
    a = load('ic-wheel-prizes-source.jpg')
    save(fit(disc(a, (52, 46, 146, 138)), 112), 'ic-w-people.webp')
    for nm, box in (('w-rank1', (52, 248, 142, 336)), ('w-rank2', (52, 350, 142, 438)), ('w-rank3', (52, 452, 142, 540))):
        save(fit(tile(a, box, auto=True, thr=26, sat_min=0.0, pad=10, shrink=1.5, n=4.0), 104), 'ic-%s.webp' % nm)
    save(fit(tile(a, (52, 554, 142, 642), **dict(CREAM, pad=10)), 104), 'ic-w-gift.webp')
    save(fit(tile(load('ic-deposit-page-source.jpg'), (622, 400, 860, 640), auto=True, thr=40, pad=40, shrink=2.0), 132), 'ic-d-wallet.webp')   # brown tile with the gold wallet, on the dark balance card
    import photos
    photos.cutout('ic-team-empty-source.jpg', 'empty-team.webp', (530, 88, 910, 414), (420, 360), side=(70, 1370))     # the three-person picture of an empty team level

# ---------------------------------------------------------------- the list of everything
HOME_QUICK = [('deposit', (171, 13, 386, 229)), ('withdraw', (567, 13, 784, 230)), ('invite', (963, 12, 1181, 230)), ('checkin', (1361, 14, 1576, 229)), ('gift-red', (1757, 13, 1974, 229))]
HOME_GRID = [('shopping', (125, 67, 267, 210)), ('redeem', (463, 67, 606, 210)), ('download', (800, 67, 943, 210)), ('team', (1138, 67, 1281, 210)),
             ('lucky', (125, 431, 267, 573)), ('vip', (463, 431, 606, 573)), ('gift', (800, 430, 943, 573)), ('settings', (1138, 430, 1281, 573))]
QUICK_ACCESS = [('q-team', (160, 234, 330, 403)), ('q-orders', (436, 235, 605, 403)), ('q-vip', (711, 234, 881, 404)), ('q-transactions', (987, 234, 1156, 403)), ('q-gift', (1262, 234, 1431, 404))]
STATS = [('s-earnings', (263, 52, 419, 208)), ('s-deposit', (650, 52, 806, 208)), ('s-withdrawal', (1037, 52, 1193, 208)), ('s-team', (1424, 52, 1580, 208))]
LIST = [('l-payout', (86, 65, 190, 168)), ('l-settings', (86, 242, 190, 346)), ('l-help', (86, 420, 190, 523)), ('l-logout', (86, 598, 190, 701))]
NAV = [('home', (224, 182, 334, 284)), ('shop', (606, 174, 742, 294)), ('rewards', (1340, 184, 1452, 304)), ('profile', (1768, 184, 1860, 296))]
HEADER_MENU = [('h-gear', (636, 138, 726, 228)), ('h-bell', (850, 138, 935, 232)), ('m-headset', (72, 382, 168, 478)), ('m-gear', (72, 580, 168, 672)), ('m-gift', (74, 776, 164, 870))]
SALARY = [('weekly', 'salary-weekly-source.jpg'), ('monthly', 'salary-monthly-source.jpg'), ('annual', 'salary-annual-source.jpg')]

def main():
    os.makedirs(OUT, exist_ok=True)
    for src, items, kw in (('ic-home-quick-source.jpg', HOME_QUICK, {}), ('ic-home-grid-source.jpg', HOME_GRID, {}), ('ic-quick-access-source.jpg', QUICK_ACCESS, {}),
                           ('ic-stats-source.jpg', STATS, {'thr': 40.0}), ('ic-list-source.jpg', LIST, {'thr': 26.0, 'sat_min': 0.0, 'pad': 30, 'shrink': 2.2})):
        a = load(src)
        for nm, box in items: save(tile(a, box, **kw), 'ic-' + nm + '.webp')
    a = load('ic-header-menu-source.jpg')
    for nm, box in HEADER_MENU: save(glyph(a, box, thr=30), 'ic-' + nm + '.webp')
    save(glyph(load('ic-quick-access-source.jpg'), (112, 104, 188, 196), pad=14), 'ic-bolt.webp')
    a = load('ic-nav-source.jpg'); nav = {nm: glyph(a, box, pad=16, thr=34) for nm, box in NAV}
    brown = nav['home']; red = nav['profile']
    for nm in ('home', 'shop', 'rewards'):
        save(nav[nm], 'ic-n-%s.webp' % nm); save(reshade(nav[nm], red), 'ic-n-%s-on.webp' % nm)
    save(reshade(red, brown), 'ic-n-profile.webp'); save(red, 'ic-n-profile-on.webp')
    import photos
    for nm, f in SALARY:
        photos.cutout(f, 'salary-%s.webp' % nm, (80, 180, 950, 850), (480, 370))            # Home card: 118 x 91 on screen, the same crop for all three so they keep one scale
        photos.cutout(f, 'salary-page-%s.webp' % nm, (60, 100, 964, 1004), (480, 480))     # top card of each Salary page: 104 x 104, square
    more()

if __name__ == '__main__':
    main()
