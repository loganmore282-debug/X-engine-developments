#!/usr/bin/env python3
"""Makes the seven photo artworks of the app from the owner's own pictures (design/art-src/*.jpg) into design/art/*.webp.

  hero-1.webp        Home slide 1  (Shop Now)      cocoa pods and coins           1098 x 468
  hero-2.webp        Home slide 2  (Invite Friends) chocolate bar and coins        1098 x 468
  hero-3.webp        Home slide 3  (Spin Now)      red gift box and coins          1098 x 468
  promo-banner.webp  Home promo banner (Shop Now)  wafer rolls                     1098 x 429
  profile-banner.webp Profile banner (Explore Now) broken chocolate bar and coins  1086 x 465
  spot-gift.webp     Gift Code page picture        gift box and coin, transparent   480 x 480
  empty-box.webp     "Nothing here yet" box        open box with cocoa pods, transparent 420 x 360

Each banner is cut to its place's exact shape (the picture is only trimmed on the side or edge where there is empty background, never through the
subject) and is not stretched. The two pictures with a transparent background (gift, box) are cut out of their cream backdrop: the backdrop colour is
measured row by row, every pixel's distance from it becomes its opacity, and the colour is un-mixed from the backdrop, so soft shadows and sparkles stay.
Run:  python3 design/tools/photos.py   (needs Pillow and numpy)
"""
import os, sys
import numpy as np
from PIL import Image, ImageFilter

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(HERE, '..', 'art-src')
OUT = os.path.join(HERE, '..', 'art')

def load(name):
    return Image.open(os.path.join(SRC, name)).convert('RGB')

def banner(src, out, box, size, q=86):
    """box = (left, top, right, bottom) in the source; its shape must equal the target's shape (checked)."""
    im = load(src).crop(box)
    tw, th = size
    assert abs(im.width / im.height - tw / th) < 0.004, (out, im.size, size)
    im = im.resize(size, Image.LANCZOS)
    im.save(os.path.join(OUT, out), 'WEBP', quality=q, method=6)
    print('%-20s %dx%d  %d KB' % (out, im.width, im.height, os.path.getsize(os.path.join(OUT, out)) // 1024))

def cutout(src, out, crop, size, lo=7.0, hi=30.0, q=92, side=None):
    """Cut the cream backdrop away. crop = (left, top, right, bottom) of the area to keep; it is padded (transparent) to the target's shape."""
    full = np.asarray(load(src)).astype(np.float64)
    l, t, r, b = crop
    a = full[t:b, l:r]
    # backdrop colour per row from the two outer strips of the whole picture (the backdrop is a smooth vertical gradient)
    sl, sr = side if side else (0, full.shape[1])      # side = where the backdrop's own edges are (the picture's outer strips are the default; a picture on a card uses the card's inner edges)
    strips = np.concatenate([full[t:b, sl:sl + 14], full[t:b, sr - 14:sr]], axis=1)
    bg = np.median(strips, axis=1)[:, None, :]
    bg = np.apply_along_axis(lambda v: np.convolve(np.pad(v, 6, mode='edge'), np.ones(13) / 13, mode='valid'), 0, bg[:, 0, :])[:, None, :]
    d = np.sqrt(((a - bg) ** 2).sum(axis=2))
    s = np.clip((d - lo) / (hi - lo), 0, 1)
    alpha = s * s * (3 - 2 * s)
    # a pixel that is LIGHTER than the backdrop in every colour and close to it is a white glow on the floor, not part of the picture
    # (sparkles and shadows are darker in at least one colour): it becomes see-through
    alpha[((a - bg).min(axis=2) > -3) & (d < 34)] = 0
    safe = np.maximum(alpha, 1e-3)[..., None]
    fg = np.clip((a - (1 - alpha[..., None]) * bg) / safe, 0, 255)
    fg[alpha < 0.02] = 0
    # The soft floor shadow is not "an object": it is the backdrop darkened by a warm brown. Where a pixel is only a little darker than the backdrop, in the same
    # proportion in all three colours (sparkles are not: they lose mostly blue) and well away from the object, it becomes that brown at the matching opacity, so it
    # looks right on ANY page colour (un-mixing it as a solid pale grey leaves a speckled white cloud on a dark card).
    shade = np.array([58.0, 40.0, 26.0])
    k = np.clip((bg - a) / (bg - shade), -1, 1.5)
    neutral = (k.max(axis=2) - k.min(axis=2) < 0.09) & (d < 60) & (d > 3)
    obj = Image.fromarray(((d >= 60) * 255).astype(np.uint8)).filter(ImageFilter.MaxFilter(9))
    near_object = np.asarray(obj) > 0
    sh = neutral & ~near_object
    ka = np.clip(k.mean(axis=2), 0, 1)
    ka = np.asarray(Image.fromarray((ka * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(2.0))).astype(np.float64) / 255
    alpha = np.where(sh, ka, alpha)
    fg = np.where(sh[..., None], shade, fg)
    # whatever else is nearly the backdrop is the backdrop
    alpha[(d <= 3)] = 0
    rgba = np.dstack([fg, alpha * 255]).astype(np.uint8)
    im = Image.fromarray(rgba, 'RGBA')
    tw, th = size
    # fit inside the target with an even margin, without enlarging past the source's own pixels by more than 1.15x
    scale = min(tw / im.width, th / im.height)
    nw, nh = max(1, round(im.width * scale)), max(1, round(im.height * scale))
    im = im.resize((nw, nh), Image.LANCZOS)
    canvas = Image.new('RGBA', size, (0, 0, 0, 0))
    canvas.paste(im, ((tw - nw) // 2, (th - nh) // 2), im)
    canvas.save(os.path.join(OUT, out), 'WEBP', quality=q, method=6, alpha_quality=96)
    print('%-20s %dx%d  %d KB  (transparent)' % (out, canvas.width, canvas.height, os.path.getsize(os.path.join(OUT, out)) // 1024))

if __name__ == '__main__':
    # banners: trimmed only where the picture is empty background (left for the cocoa, top/bottom for the others)
    banner('hero-1-source.jpg',        'hero-1.webp',         (147, 0, 1573, 608), (1098, 468))     # cocoa pods: the empty left side is trimmed, the right edge is kept whole
    banner('hero-2-source.jpg',        'hero-2.webp',         (0, 62, 1397, 657),  (1098, 468))     # chocolate bar and coins: a little off the top and bottom
    banner('hero-3-source.jpg',        'hero-3.webp',         (0, 0, 1536, 655),   (1098, 468))     # gift box: 9 px off the bottom
    banner('promo-banner-source.jpg',  'promo-banner.webp',   (0, 40, 1493, 623),  (1098, 429))     # wafer rolls: 40 px off the top, 17 off the bottom
    banner('profile-banner-source.jpg','profile-banner.webp', (0, 18, 1468, 647),  (1086, 465))     # broken chocolate bar: 18 off the top, 25 off the bottom
    cutout('spot-gift-source.jpg', 'spot-gift.webp', (150, 230, 770, 880), (480, 480))
    cutout('empty-box-source.jpg', 'empty-box.webp', (200, 90, 700, 460), (420, 360))
