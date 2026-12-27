#!/usr/bin/env python3
"""Prove test-choco-photo-art.js (and test-choco-images.js for the server part) would catch a regression in the photo artwork, the 3D icon set and the 3D buttons.

Each mutation breaks exactly one thing the owner asked for; the app is really rebuilt and the tests really run, judged on the EXIT CODE (a crashing
test prints no FAIL line and would read as a pass). The first entry is a no-op control: it must NOT be caught, or the check proves nothing.
"""
import subprocess, shutil, sys, os, re

HERE = os.path.dirname(os.path.abspath(__file__))
TESTS = ['test-choco-photo-art.js', 'test-choco-images.js']

def P(*a): return os.path.join(HERE, *a)

# (name, file, old, new)  -- text mutations
MUT = [
    ("no-op control", 'art.js', "'hero-1.webp'", "'hero-1.webp'"),
    ("the build copies only .svg again, so no photo reaches the phone", 'build-core.js', "(svg|webp)", "(svg)"),
    ("the server labels a .webp built-in as SVG", 'server.js', "/\\.webp$/.test(f) ? 'image/webp' : 'image/svg+xml'", "'image/svg+xml'"),
    ("Home slide 2 asks for the old hero-2.svg", 'user-src/ui/10-home.js', 'src="art/hero-2.webp"', 'src="art/hero-2.svg"'),
    ("Home slide 3 asks for the old hero-3.svg", 'user-src/ui/10-home.js', 'src="art/hero-3.webp"', 'src="art/hero-3.svg"'),
    ("the Home promo banner asks for the old promo-banner.svg", 'user-src/ui/10-home.js', 'src="art/promo-banner.webp"', 'src="art/promo-banner.svg"'),
    ("the Profile banner asks for the old profile-banner.svg", 'user-src/ui/30-rewards.js', 'art/profile-banner.webp', 'art/profile-banner.svg'),
    ("the Gift Code page asks for the old spot-gift.svg", 'user-src/ui/50-more.js', "'spot-gift.webp'", "'spot-gift.svg'"),
    ("the empty box is looked up as .svg again", 'user-src/ui/20-shop.js', "(img === 'empty-box' ? '.webp' : '.svg')", "'.svg'"),
    ("the place table points Home slide 1 back at hero-1.svg", 'art.js', "'hero-1.webp'", "'hero-1.svg'"),
    ("the place table points the gift picture back at spot-gift.svg", 'art.js', "'spot-gift.webp'", "'spot-gift.svg'"),
    ("the docs table still lists the old promo banner", 'IMAGE-SLOTS.md', "design/art/promo-banner.webp", "design/art/promo-banner.svg"),
    ("the vector generator writes the old sketches over the photos again", 'design/tools/art.js', "if (!PHOTO_ART.has(name)) ", ""),
    ("the announcement default goes back to the old banner file", 'design/design-system.css', 'art/profile-banner.webp', 'art/profile-banner.svg'),
    # --- the 3D icons, salary pictures and 3D buttons ---
    ("the Home quick actions go back to drawn circles", 'user-src/ui/10-home.js', "(i3 ? ic3Tile(", "(false ? ic3Tile("),
    ("the Home grid goes back to drawn tiles", 'user-src/ui/10-home.js', "(IC3_TILES[t.key] ? ic3Tile(", "(false ? ic3Tile("),
    ("the quick-settings gear button goes back to the drawn gear", 'user-src/ui/10-home.js', "aria-expanded=\"false\">' + ic3Glyph('h-gear', 'h3')", "aria-expanded=\"false\">' + uiIc('gear')"),
    ("the quick menu loses its 3D headset", 'user-src/ui/10-home.js', "ic3Glyph('m-headset', 'm3')", "uiIc('headset')"),
    ("the Home salary cards ask for the old .svg pictures", 'user-src/ui/10-home.js', "img + '.webp', { w: 91, h: 70 }", "img + '.svg', { w: 91, h: 70 }"),
    ("the notification bell goes back to the drawn bell", 'user-src/ui/00-core.js', "k === 'cream' ? ic3Glyph('h-bell', 'h3')", "k === 'cream' ? uiIc('bell')"),
    ("the Profile wallet statistics go back to drawn icons", 'user-src/ui/30-rewards.js', "(S3[ic] ? '<span class=\"s3\">'", "(false ? '<span class=\"s3\">'"),
    ("the Profile list rows go back to drawn tiles", 'user-src/ui/30-rewards.js', "(L3[ic] ? '<span class=\"l3\">'", "(false ? '<span class=\"l3\">'"),
    ("the Quick Access title loses its 3D bolt", 'user-src/ui/30-rewards.js', "ic3Glyph('bolt', 'b3')", "uiFic('f-bolt', 'ic-18')"),
    ("a Profile Quick Access tile loses its picture", 'user-src/ui/30-rewards.js', "ic3Tile(pic, glow)", "'<span class=\"tile-ic\">' + uiIc('users') + '</span>'"),
    ("the bottom bar asks for a nav glyph that does not exist", 'user-src/index.html', 'src="art/ic-n-shop.webp"', 'src="art/ic-n-shop.png"'),
    ("the bottom bar shows both glyphs of the active item", 'design/design-system.css', ".bnav a.on .n3.off{display:none}", ".bnav a.on .n3.off{display:block}"),
    ("the red button stops sinking when pressed", 'design/design-system.css', ".btn-red:active{transform:translateY(2px)", ".btn-red:active{transform:none"),
    ("the red button loses its dark lip", 'design/design-system.css', "0 -3.5px 0 rgba(96,0,14,.42) inset,0 0 0 1px rgba(120,0,14,.5),0 9px 14px -6px", "0 0 0 1px rgba(120,0,14,.5),0 9px 14px -6px"),
    ("the Salary page asks for the old calendar sketch", 'art.js', "'salary-page-weekly.webp'", "'spot-calendar.svg'"),
    ("the Salary page code asks for the old trophy sketch", 'user-src/ui/50-more.js', "annual: { art: 'salary-page-annual'", "annual: { art: 'spot-trophy'"),
    # --- the second icon set (Profile header, Team, VIP, Orders, Points, Exchange, Lucky Draw, Deposit / Withdraw) ---
    ("the Profile support button goes back to a drawn red button", 'user-src/ui/30-rewards.js', "<a class=\"icon-btn pic\" href=\"#\" onclick=\"uiGo(\\'help\\')", "<a class=\"icon-btn red\" href=\"#\" onclick=\"uiGo(\\'help\\')"),
    ("the Profile bell loses its red 3D picture", 'user-src/ui/00-core.js', "k === 'red' ? ic3Pic('p-bell')", "k === 'red' ? uiIc('bell')"),
    ("the Level pill goes back to the drawn crown", 'user-src/ui/30-rewards.js', "ic3Glyph('crown-w', 'c3') + vipLabel()", "uiFic('crown-fill') + vipLabel()"),
    ("the Team card goes back to the drawn people tile", 'user-src/ui/50-more.js', "ic3Img('t-users')", "uiIc('users')"),
    ("an empty Team level asks for the old sketch", 'user-src/ui/50-more.js', "'empty-team.webp'", "'empty-team.svg'"),
    ("the VIP benefit tiles go back to drawn tiles", 'user-src/ui/50-more.js', "(VB[ic] ? ic3Tile(", "(false ? ic3Tile("),
    ("the VIP current level loses its red crown tile", 'user-src/ui/50-more.js', "(cur ? ic3Tile('v-crown-red', '214,30,70', 's36')", "(cur ? ic3Tile('v-crown-cream', '214,30,70', 's36')"),
    ("My Orders goes back to the drawn bag", 'user-src/ui/20-shop.js', "ic3Glyph('h-bag', 'h3 hb')", "uiIc('bag')"),
    ("Exchange Points goes back to the drawn gift", 'user-src/ui/50-more.js', "ic3Glyph('h-gift', 'h3 hg')", "uiIc('gift')"),
    ("the Lucky Draw header goes back to the drawn archive box", 'user-src/ui/30-rewards.js', "ic3Glyph('h-archive-w', 'h3 ha')", "uiIc('archive')"),
    ("the Lucky Draw bell loses its white 3D glyph", 'user-src/ui/00-core.js', "k === 'ghost' ? ic3Glyph('h-bell-w', 'h3 hw')", "k === 'ghost' ? uiIc('bell')"),
    ("Your Tokens goes back to the drawn ticket", 'user-src/ui/30-rewards.js', "ic3Tile('w-tokens', '214,150,40', 's38')", "'<span class=\"tile-ic soft\">' + uiIc('ticket') + '</span>'"),
    ("Draw Time goes back to the drawn clock", 'user-src/ui/30-rewards.js', "ic3Tile('w-clock', '214,150,40', 's32')", "'<span class=\"tile-ic soft\">' + uiIc('clock') + '</span>'"),
    ("the prize guide loses its medals", 'user-src/ui/30-rewards.js', "isRank ? 'w-rank' + rank : 'w-gift'", "'w-gift'"),
    ("the lucky-users banner goes back to the drawn people tile", 'user-src/ui/30-rewards.js', "ic3Tile('w-people', '206,30,50', 's36')", "'<span class=\"tile-ic\">' + uiIc('users') + '</span>'"),
    ("Deposit and Withdraw lose the 3D wallet tile", 'user-src/ui/40-money.js', "ic3Img('d-wallet')", "uiIc('wallet')"),
    ("the Deposit history button goes back to the drawn clock", 'user-src/ui/40-money.js', "ic3Glyph('h-history', 'h3 hh') + '</a>';\n    if (s.depositAvailable", "uiIc('history') + '</a>';\n    if (s.depositAvailable"),
    ("the points history loses its coin tile", 'user-src/ui/50-more.js', "ic3Tile('pt-coin', '214,160,60', 's38')", "uiTile('soft', 'coin', 'sm')"),
    ("the red Profile buttons keep a drawn red background behind the picture", 'design/design-system.css', ".icon-btn.pic{background:none;", ".icon-btn.pic{background:#a60f1d;"),
    ("the icon generator forgets the Lucky Draw medals", 'design/tools/icons3d.py', "('w-rank1', (52, 248, 142, 336)), ", ""),
    ("the icon generator stops making the page-sized Salary pictures", 'design/tools/icons3d.py', "'salary-page-%s.webp'", "'salary-pg-%s.webp'"),
]
# file mutations: replace a built-in picture with a wrong one
FILE_MUT = [
    ("the gift picture is replaced by an opaque banner (wrong size, no transparency)", 'design/art/spot-gift.webp', 'design/art/hero-1.webp', ['user/art/spot-gift.webp']),
    ("the box picture loses its transparency (a cream rectangle comes back)", 'design/art/empty-box.webp', 'design/art/profile-banner.webp', ['user/art/empty-box.webp']),
    ("Home slide 1 is a squashed picture of the wrong size", 'design/art/hero-1.webp', 'design/art/promo-banner.webp', ['user/art/hero-1.webp']),
    ("a 3D quick-action icon is replaced by an opaque banner", 'design/art/ic-deposit.webp', 'design/art/hero-1.webp', ['user/art/ic-deposit.webp']),
    ("the active Home glyph is replaced by an opaque banner", 'design/art/ic-n-home-on.webp', 'design/art/promo-banner.webp', ['user/art/ic-n-home-on.webp']),
    ("the Weekly Salary picture is replaced by an opaque banner", 'design/art/salary-weekly.webp', 'design/art/hero-2.webp', ['user/art/salary-weekly.webp']),
    ("the red Profile headset button is replaced by an opaque banner", 'design/art/ic-p-headset.webp', 'design/art/hero-1.webp', ['user/art/ic-p-headset.webp']),
    ("the three-person picture is replaced by an opaque banner", 'design/art/empty-team.webp', 'design/art/profile-banner.webp', ['user/art/empty-team.webp']),
    ("the gold medal is replaced by an opaque banner", 'design/art/ic-w-rank1.webp', 'design/art/promo-banner.webp', ['user/art/ic-w-rank1.webp']),
]

def build():
    r = subprocess.run(['node', 'build-core.js'], cwd=HERE, capture_output=True, text=True)
    ok = r.returncode == 0 and re.search(r'round-trip\s*:?\s*OK', r.stdout + r.stderr)
    if not ok: print('BUILD BROKE:', (r.stdout + r.stderr)[-400:])
    return bool(ok)

def run():
    env = dict(os.environ)
    for t in TESTS:
        if subprocess.run(['node', t], cwd=HERE, capture_output=True, text=True, env=env).returncode != 0: return False
    return True

def main():
    files = sorted(set([m[1] for m in MUT] + [m[1] for m in FILE_MUT] + [x for m in FILE_MUT for x in m[3]] + ['user/index.html', 'user/sw.js', 'user/share.html']))
    keep = {}
    for f in files:
        if os.path.exists(P(f)): keep[f] = open(P(f), 'rb').read()
    wrong = []
    try:
        for name, f, old, new in MUT:
            src = keep[f].decode('utf8')
            if src.count(old) != 1: print('MISSING TEXT for', name, '->', f); wrong.append(name + ' (text not found)'); continue
            open(P(f), 'w', encoding='utf8').write(src.replace(old, new, 1))
            if f.startswith(('user-src', 'build-core', 'art.js', 'server.js', 'design/design-system')) and not build():
                wrong.append(name + ' (build broke)')
            else:
                passed = run(); control = name.startswith('no-op')
                print(('PASS (control, not caught as it should be)' if passed and control else 'CAUGHT' if not passed and not control else 'MISSED' if passed else 'FAIL (control caught)'), '-', name)
                if (passed and not control) or (control and not passed): wrong.append(name)
            for g, data in keep.items(): open(P(g), 'wb').write(data)
        for name, f, donor, mirrors in FILE_MUT:
            data = open(P(donor), 'rb').read()
            for t in [f] + mirrors: open(P(t), 'wb').write(data)
            passed = run(); print('MISSED' if passed else 'CAUGHT', '-', name)
            if passed: wrong.append(name)
            for g, d in keep.items(): open(P(g), 'wb').write(d)
    finally:
        for g, d in keep.items(): open(P(g), 'wb').write(d)
        build()
    print('\n%d mutations + control; problems: %s' % (len(MUT) + len(FILE_MUT) - 1, wrong or 'none'))
    sys.exit(1 if wrong else 0)

if __name__ == '__main__':
    main()
