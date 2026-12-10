import sys, json
import numpy as np
from PIL import Image, ImageFilter
import potrace
order=open('/tmp/snk/ref/order.txt').read().split('\n')
def load(idx): return Image.open('/root/.claude/uploads/6e968a67-1d52-514b-b29f-1e978d0788f5/'+order[idx]).convert('RGB')
def trace(idx,box,mode,thr,name,up=4,minarea=6):
    x0,y0,x1,y1=box
    im=load(idx).crop((int(x0*3),int(y0*3),int(x1*3),int(y1*3)))
    big=im.resize((im.width*up,im.height*up),Image.BICUBIC).filter(ImageFilter.GaussianBlur(0.8*up/2))
    a=np.asarray(big).astype(float)
    if mode=='light': m=(a.min(axis=2)>=thr)
    elif mode=='dark': m=(a.max(axis=2)<=thr)
    elif mode=='band':
        lo,hi=thr; mn=a.min(axis=2); m=(mn>=lo)&(mn<hi)
    elif mode=='sat': # saturated/coloured vs grey bg
        m=((a.max(axis=2)-a.min(axis=2))>=thr)
    elif mode=='notbg':
        bg=np.median(a.reshape(-1,3),axis=0); m=(np.abs(a-bg).sum(axis=2)>=thr)
    bm=potrace.Bitmap(~m)
    pl=bm.trace(turdsize=minarea,alphamax=1.0,opticurve=True,opttolerance=0.4)
    W=im.width*up; H=im.height*up; S=(x1-x0)/W  # css units per px
    parts=[]
    f=lambda p:'%.2f %.2f'%(p.x*S,p.y*S)
    for c in pl:
        s='M'+f(c.start_point)
        for seg in c.segments:
            if seg.is_corner: s+='L'+f(seg.c)+'L'+f(seg.end_point)
            else: s+='C'+f(seg.c1)+' '+f(seg.c2)+' '+f(seg.end_point)
        parts.append(s+'Z')
    d=''.join(parts)
    svg='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 %.2f %.2f"><path fill-rule="evenodd" d="%s"/></svg>'%(x1-x0,y1-y0,d)
    open('/tmp/snk/ic/%s.svg'%name,'w').write(svg)
    json.dump({'w':x1-x0,'h':y1-y0,'d':d},open('/tmp/snk/ic/%s.json'%name,'w'))
    # preview png via cairosvg? fallback: render mask preview
    Image.fromarray((~m*255).astype('uint8')).resize((W//2,H//2)).save('/tmp/snk/ic/%s.png'%name)
    return len(d)
if __name__=='__main__':
    idx=int(sys.argv[1]); box=[float(v) for v in sys.argv[2:6]]; mode=sys.argv[6]; thr=(tuple(int(v) for v in sys.argv[7].split(',')) if ',' in sys.argv[7] else int(sys.argv[7])); name=sys.argv[8]
    print(trace(idx,box,mode,thr,name))
