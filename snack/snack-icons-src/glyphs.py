import json, numpy as np, sys
from PIL import Image, ImageFilter
import potrace
order=open('/tmp/snk/ref/order.txt').read().split('\n')
def load(i): return Image.open('/root/.claude/uploads/6e968a67-1d52-514b-b29f-1e978d0788f5/'+order[i]).convert('RGB')
def trace_mask(m,S,turd=6):
    pl=potrace.Bitmap(~m).trace(turdsize=turd,alphamax=1.0,opticurve=True,opttolerance=0.4)
    f=lambda p:'%.2f %.2f'%(p.x*S,p.y*S); parts=[]
    for k in pl:
        s='M'+f(k.start_point)
        for seg in k.segments:
            if seg.is_corner: s+='L'+f(seg.c)+'L'+f(seg.end_point)
            else: s+='C'+f(seg.c1)+' '+f(seg.c2)+' '+f(seg.end_point)
        parts.append(s+'Z')
    return ''.join(parts)
def glyph(idx,box,mode,thr,up=4,pad=1.0,blur=1.0,turd=6):
    """returns dict with path normalised to its own tight bbox (css units), plus colour and bbox in page css"""
    x0,y0,x1,y1=box
    im=load(idx).crop((int(x0*3),int(y0*3),int(x1*3),int(y1*3)))
    big=im.resize((im.width*up,im.height*up),Image.BICUBIC).filter(ImageFilter.GaussianBlur(blur))
    a=np.asarray(big).astype(float)
    if mode=='light': m=(a.min(axis=2)>=thr)
    elif mode=='dark': m=(a.max(axis=2)<=thr)
    elif mode=='notbg':
        bg=np.median(a.reshape(-1,3),axis=0); m=(np.abs(a-bg).sum(axis=2)>=thr)
    elif mode=='minband':
        lo,hi=thr; mn=a.min(axis=2); m=(mn>=lo)&(mn<hi)
    elif mode=='yellow':
        m=(a[:,:,0]>190)&(a[:,:,1]>130)&(a[:,:,2]<140)
    elif mode=='red':
        m=(a[:,:,0]>180)&(a[:,:,1]<90)&(a[:,:,2]<100)
    elif mode=='sat':
        m=((a.max(axis=2)-a.min(axis=2))>=thr)
    ys,xs=np.where(m)
    if len(xs)==0: return None
    bx0,bx1,by0,by1=xs.min(),xs.max()+1,ys.min(),ys.max()+1
    mm=m[by0:by1,bx0:bx1]
    S=1/(3*up)
    d=trace_mask(mm,S,turd)
    col=np.median(np.asarray(im).reshape(-1,3)[(m[::1,::1][::up,::up] if False else np.ones(im.width*im.height,bool))],axis=0)
    # colour = median of pixels that are inside the mask (nearest sample)
    small=np.asarray(im).astype(int); ms=m[up//2::up,up//2::up][:small.shape[0],:small.shape[1]]
    c=np.median(small[ms],axis=0).astype(int) if ms.any() else np.array([0,0,0])
    return {'w':round((bx1-bx0)*S,2),'h':round((by1-by0)*S,2),'x':round(x0+bx0*S,2),'y':round(y0+by0*S,2),'d':d,'color':'#%02x%02x%02x'%tuple(c)}
