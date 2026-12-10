import json,sys
sys.path.insert(0,'/tmp/snk')
from glyphs import *
out={}
names=['home','income','share','team','my']; cx=[37,108,180,251,322]
for n,c in zip(names,cx):
    box=(c-22,566,c+22,597)
    if n=='home':
        g=glyph(30,box,'dark',110)           # active, navy on pale pill
        out['home_on']=g
    else:
        g=glyph(30,box,'notbg',150)
        out[n]=g
    print(n,g and (g['w'],g['h'],g['x'],g['y'],g['color']))
# active versions of the other four from other screenshots: income(#41) share(#42) team(#40/#49) my(#55/#10)
act={'income':(41,108),'share':(42,180),'team':(49,251),'my':(55,322)}
for n,(idx,c) in act.items():
    g=glyph(idx,(c-22,566,c+22,597),'dark',110) 
    out[n+'_on']=g; print(n+'_on',g and (g['w'],g['h'],g['color']))
json.dump(out,open('/tmp/snk/ic/nav.json','w'))
parts=[]
x=0
for k,g in out.items():
    if not g: continue
    parts.append(f'<g transform="translate({x} 4)"><path fill="{g["color"]}" fill-rule="evenodd" d="{g["d"]}"/></g>'); x+=g['w']+8
open('/tmp/snk/ic/nav_prev.svg','w').write(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {x} 40" width="{x*5}" height="200">'+''.join(parts)+'</svg>')
