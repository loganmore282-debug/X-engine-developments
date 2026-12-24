from PIL import Image, ImageDraw, ImageFont
import os
R=os.path.join(os.path.dirname(__file__),'..'); T=R+'/compare/_tmp/'
U='/root/.claude/uploads/6e968a67-1d52-514b-b29f-1e978d0788f5/'
prof=Image.open(U+'391a4e32-image.jpg').convert('RGB'); home=Image.open(U+'d771bb16-image.jpg').convert('RGB')
rows=[ # label, ref image, crop box (ref px), our file
 ('Quick Access tiles',prof,(140,770,580,865),'qa.png'),
 ('Wallet stat circles',prof,(140,605,580,700),'stats.png'),
 ('Home quick actions',home,(140,575,580,665),'hq.png'),
 ('Home tiles',home,(140,1030,590,1110),'tiles.png'),
 ('Bottom nav',prof,(135,1090,595,1175),'nav.png'),
]
W=2300; pad=18; font=ImageFont.load_default()
try: font=ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',22)
except: pass
blocks=[]
for lab,img,box,f in rows:
    ref=img.crop(box); ref=ref.resize((ref.width*3,ref.height*3),Image.LANCZOS)
    ours=Image.open(T+f).convert('RGB')
    # scale ours so widths are comparable: ours was shot at 3.6 dsf of css px; ref crop at 3x ref px (1 css px ~ 1.2 ref px)
    sc=min(1.0,(W/2-pad*2)/ours.width)
    ours=ours.resize((int(ours.width*sc),int(ours.height*sc)),Image.LANCZOS)
    ref=ref.resize((int(ref.width*(W/2-pad*2)/ref.width),int(ref.height*(W/2-pad*2)/ref.width)),Image.LANCZOS)
    h=max(ref.height,ours.height)+44
    b=Image.new('RGB',(W,h),(250,244,230)); d=ImageDraw.Draw(b)
    d.text((pad,8),lab+'  -  reference',fill=(120,60,20),font=font); d.text((W//2+pad,8),lab+'  -  Choco',fill=(120,60,20),font=font)
    b.paste(ref,(pad,36)); b.paste(ours,(W//2+pad,36)); blocks.append(b)
grid=Image.open(T+'grid.png').convert('RGB'); gh=grid.height
gw=int(grid.width*W/grid.width)
title=Image.new('RGB',(W,48),(250,244,230)); ImageDraw.Draw(title).text((pad,12),'All icons at 48 px and 24 px (stroke 1.5, 24 grid)',fill=(120,60,20),font=font)
tot=sum(b.height for b in blocks)+title.height+grid.height
out=Image.new('RGB',(W,tot),(250,244,230)); y=0
for b in blocks: out.paste(b,(0,y)); y+=b.height
out.paste(title,(0,y)); y+=title.height
out.paste(grid,((W-grid.width)//2,y)); out.save(R+'/compare/icons-v2.png'); print(out.size)
