import json, numpy as np
from PIL import Image, ImageFilter
import potrace
order=open('/tmp/snk/ref/order.txt').read().split('\n')
im0=Image.open('/root/.claude/uploads/6e968a67-1d52-514b-b29f-1e978d0788f5/'+order[30]).convert('RGB')
def circ(box):
    x0,y0,x1,y1=box
    c=im0.crop((int(x0*3),int(y0*3),int(x1*3),int(y1*3)))
    a=np.asarray(c).astype(int)
    # circle = strongly coloured pixels
    sat=(a.max(axis=2)-a.min(axis=2))>60
    ys,xs=np.where(sat)
    cx=(xs.min()+xs.max())/2/3; cy=(ys.min()+ys.max())/2/3; r=(xs.max()-xs.min()+1)/2/3
    col=np.median(a[sat],axis=0).astype(int)
    return c,cx,cy,r,'#%02x%02x%02x'%tuple(col)
def tr(c,cx,cy,r,x0,y0,up=4,thr=165):
    big=c.resize((c.width*up//3*1,c.height*up//3*1),Image.BICUBIC) if False else c.resize((c.width*up,c.height*up),Image.BICUBIC).filter(ImageFilter.GaussianBlur(1.2))
    a=np.asarray(big).astype(float)
    m=(a.min(axis=2)>=thr)
    # only inside the circle
    H,W=m.shape; yy,xx=np.mgrid[0:H,0:W]; s=3*up/3.0
    inside=((xx/(3*up)*1.0-cx)**2+(yy/(3*up)*1.0-cy)**2)<=(r*0.97)**2
    m=m&inside
    pl=potrace.Bitmap(~m).trace(turdsize=8,alphamax=1.0,opticurve=True,opttolerance=0.4)
    S=1/(3*up); parts=[]
    f=lambda p:'%.2f %.2f'%(p.x*S,p.y*S)
    for k in pl:
        s='M'+f(k.start_point)
        for seg in k.segments:
            if seg.is_corner: s+='L'+f(seg.c)+'L'+f(seg.end_point)
            else: s+='C'+f(seg.c1)+' '+f(seg.c2)+' '+f(seg.end_point)
        parts.append(s+'Z')
    return ''.join(parts)
out={}
for name,(x0,y0,x1,y1) in {'recharge':(28,236,84,290),'withdraw':(111,236,167,290),'channel':(193,236,249,290),'service':(276,236,332,290)}.items():
    c,cx,cy,r,col=circ((x0,y0,x1,y1))
    d=tr(c,cx,cy,r,x0,y0)
    out[name]={'w':x1-x0,'h':y1-y0,'cx':round(cx,2),'cy':round(cy,2),'r':round(r,2),'color':col,'d':d}
    print(name,out[name]['cx'],out[name]['cy'],out[name]['r'],col,len(d))
json.dump(out,open('/tmp/snk/ic/home_icons.json','w'))
# preview
parts=[]
for i,(n,o) in enumerate(out.items()):
    parts.append(f'<g transform="translate({i*70} 0)"><circle cx="{o["cx"]}" cy="{o["cy"]}" r="{o["r"]}" fill="{o["color"]}"/><path fill="#fff" fill-rule="evenodd" d="{o["d"]}"/></g>')
open('/tmp/snk/ic/home_prev.svg','w').write('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 290 60" width="870" height="180">'+''.join(parts)+'</svg>')
