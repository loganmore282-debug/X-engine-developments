import json,re
J=lambda n:json.load(open(f'/tmp/snk/ic/{n}.json'))
import sys; sys.path.insert(0,'/tmp/snk')
from glyphs import glyph
home=J('home_icons'); nav=J('nav'); menu=J('menu')
plane=glyph(25,(112,508,150,542),'light',235); tick=glyph(25,(34,329,52,345),'dark',140)
chip={n:J(n) for n in ['chip_all','chip_pale','chip_mid']}
def svg(w,h,body,extra=''): return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {h}" width="{w}" height="{h}" {extra}>{body}</svg>'
def p(d,fill,extra=''): return f'<path fill="{fill}" fill-rule="evenodd" d="{d}" {extra}/>'
ICO={}
# --- home circles
for k in ['recharge','withdraw','channel','service']:
    o=home[k]; vb=f'{o["cx"]-o["r"]:.2f} {o["cy"]-o["r"]:.2f} {2*o["r"]:.2f} {2*o["r"]:.2f}'
    ICO['q_'+k]=f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{vb}" width="{2*o["r"]:.1f}" height="{2*o["r"]:.1f}"><circle cx="{o["cx"]}" cy="{o["cy"]}" r="{o["r"]}" fill="{o["color"]}"/>{p(o["d"],"#fff")}</svg>'
# --- nav (fill currentColor)
NAV={}
for k,key in [('home','home'),('income','assets'),('share','promo'),('team','network'),('my','account')]:
    g=nav['home_on'] if k=='home' else nav[k]
    NAV[key]=f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {g["w"]} {g["h"]}" width="{g["w"]}" height="{g["h"]}">{p(g["d"],"currentColor")}</svg>'
# --- menu icons (yellow -> the theme orange)
def mk(g,color): return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {g["w"]} {g["h"]}" width="{g["w"]}" height="{g["h"]}">{p(g["d"],color)}</svg>'
ICO['msg']=mk(menu['msg'],'#ff8a00'); ICO['wal']=mk(menu['wallet'],'#ff8a00'); ICO['rec']=mk(menu['balrec'],'#ff8a00'); ICO['dl']=mk(menu['download'],'#ff8a00')
ICO['pw']=mk(menu['lock'],'#142639'); ICO['out']=mk(menu['signout'],'#e10815'); ICO['chev']=mk(menu['chev'],'#bdbdbd')
ICO['plane_w']=mk(plane,'#fff'); ICO['tick']=mk(tick,'#1d1d1d')
# chip: three layers
w,h=chip['chip_all']['w'],chip['chip_all']['h']
ICO['chip']=f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {h}" width="{w}" height="{h}">{p(chip["chip_all"]["d"],"#b8923a")}{p(chip["chip_pale"]["d"],"#e8cd85")}{p(chip["chip_mid"]["d"],"#deb865")}</svg>'
misc=J('misc')
ICO['eye_off']=mk(misc['eye'],misc['eye']['color']); ICO['person_plus']=mk(misc['personplus'],misc['personplus']['color']); ICO['lock_fill']=mk(misc['lockfill'],misc['lockfill']['color'])
ICO['cart']=mk(misc['cart'],'#073049'); ICO['lock_soon']=mk(misc['locksoon'],'#fff'); ICO['clock']=mk(misc['clock'],misc['clock']['color']); ICO['hot']=mk(misc['hot'],misc['hot']['color'])
ICO['back']=mk(misc['back'],'#fff'); ICO['mail']=mk(misc['mail'],'#fffccb'); ICO['globe']=mk(misc['globe'],misc['globe']['color'])
bk=J('basket')
# circle: css centre (179.8,238.5) r 57.5 relative to the traced bbox origin
cx=179.8-bk['x']; cy=238.5-bk['y']
ICO['tray']=f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{cx-57.5:.2f} {cy-57.5:.2f} 115 115" width="115" height="115"><circle cx="{cx:.2f}" cy="{cy:.2f}" r="57.5" fill="#fff1db"/><path fill="#cdb8a6" fill-rule="evenodd" d="{bk["d"]}"/></svg>'
js='// ==== SNACK TRACED ICONS (generated from the owner\'s screenshots with potrace; do not edit by hand) ====\n'
js+='var SN_TRACED = '+json.dumps(ICO)+';\nvar SN_NAV_TRACED = '+json.dumps(NAV)+';\n'
js+='''Object.assign(SN_ICO, { plane: SN_TRACED.q_channel, wallet: SN_TRACED.q_withdraw, headset: SN_TRACED.q_service, qBr: SN_TRACED.q_recharge,
  msg: SN_TRACED.msg, wal: SN_TRACED.wal, rec: SN_TRACED.rec, dl: SN_TRACED.dl, pw: SN_TRACED.pw, out: SN_TRACED.out, chev: SN_TRACED.chev, planeW: SN_TRACED.plane_w, tick: SN_TRACED.tick, chip: SN_TRACED.chip, tray: SN_TRACED.tray, eyeOff: SN_TRACED.eye_off, personPlus: SN_TRACED.person_plus, lockFill: SN_TRACED.lock_fill, cart: SN_TRACED.cart, lockSoon: SN_TRACED.lock_soon, clock: SN_TRACED.clock, hot: SN_TRACED.hot, back: SN_TRACED.back, mail: SN_TRACED.mail, globe: SN_TRACED.globe });
Object.assign(NAV_SVG, SN_NAV_TRACED);
'''
src=open('/tmp/claude-0/snack-wt/snack/user-src/original_module.js').read()
m=re.search(r"\n// ==== SNACK TRACED ICONS.*?(?=\n// ==== END TRACED ICONS ====)\n// ==== END TRACED ICONS ====\n",src,re.S)
block='\n'+js+'// ==== END TRACED ICONS ====\n'
if m: src=src.replace(m.group(0),block)
else: src+=block
open('/tmp/claude-0/snack-wt/snack/user-src/original_module.js','w').write(src)
print(len(js))
