import sys
from PIL import Image, ImageDraw
# cmp.py <refname> <shotfile> <out>
ref=Image.open(f'ref/{sys.argv[1]}-390.png').convert('RGB')
shot=Image.open(sys.argv[2]).convert('RGB').resize((390,844),Image.LANCZOS)
ref=ref.resize((390,846))
W=390*2; H=846*2
out=Image.new('RGB',(W*2+30,H),(120,120,120))
out.paste(ref.resize((W,H),Image.LANCZOS),(0,0)); out.paste(shot.resize((W,int(844*2))),(W+30,0))
out.save(sys.argv[3])
