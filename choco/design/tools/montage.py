import sys,os
from PIL import Image, ImageDraw
# montage.py out.png cols scale names...  (reads shots/<name>.png)
out=sys.argv[1]; cols=int(sys.argv[2]); sc=float(sys.argv[3]); names=sys.argv[4:]
ims=[]
for n in names:
    p=n if n.endswith('.png') else f'shots/{n}.png'
    im=Image.open(p).convert('RGB'); ims.append((os.path.basename(n),im))
w=int(780*sc); h=int(1688*sc)
rows=(len(ims)+cols-1)//cols
M=Image.new('RGB',(cols*(w+8)+8,rows*(h+22)+8),(60,50,40))
d=ImageDraw.Draw(M)
for i,(n,im) in enumerate(ims):
    r,c=divmod(i,cols)
    t=im.resize((w,int(im.height*w/im.width)))
    t=t.crop((0,0,w,h))
    x=8+c*(w+8); y=8+r*(h+22)
    d.text((x,y),n,fill=(255,255,255))
    M.paste(t,(x,y+14))
M.save(out)
