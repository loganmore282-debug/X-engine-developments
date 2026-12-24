import sys,json
from fontTools.ttLib import TTFont
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
def textpath(text,font,size,tracking=0):
    f=TTFont(font); gs=f.getGlyphSet(); cmap=f.getBestCmap(); upm=f['head'].unitsPerEm
    sc=size/upm; x=0; ds=[]
    for ch in text:
        gn=cmap[ord(ch)]; g=gs[gn]
        pen=SVGPathPen(gs, ntos=lambda v: ('%.2f'%v).rstrip('0').rstrip('.'))
        tp=TransformPen(pen,(sc,0,0,-sc,x,0)); g.draw(tp)
        ds.append(pen.getCommands()); x+=g.width*sc+tracking
    return ' '.join(ds), x
out={}
for text,w,size,tr in [("Choco",'ExtraBold',100,-1),("CHOCO",'ExtraBold',100,6)]:
    d,wd=textpath(text,f'/usr/share/fonts/opentype/inter/Inter-{w}.otf',size,tr)
    out[text]={'d':d,'w':wd}
json.dump(out,open('tools/textpaths.json','w'))
print({k:v['w'] for k,v in out.items()})
