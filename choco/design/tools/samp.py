import sys,json
from PIL import Image
def hx(p): return '#%02x%02x%02x'%p[:3]
def S(n,pts):
    im=Image.open(f'ref/{n}-390.png').convert('RGB')
    out=[]
    for lab,(x,y) in pts.items():
        px=[im.getpixel((x+dx,y+dy)) for dx in (-1,0,1) for dy in (-1,0,1)]
        a=tuple(sum(c[i] for c in px)//9 for i in range(3))
        out.append(f'{lab}{(x,y)}={hx(a)}')
    print(n,' | '.join(out))
