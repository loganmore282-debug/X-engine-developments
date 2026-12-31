# Can a model see direction? Every hour, 12 pairs. Walk forward: each year is predicted only from years before it.
import numpy as np,sys,datetime as d
from sklearn.ensemble import HistGradientBoostingRegressor as G
from sklearn.linear_model import Ridge
from sklearn.preprocessing import StandardScaler
from sklearn.pipeline import make_pipeline
root=sys.argv[1]; H=int(sys.argv[2])   # hours ahead
P=['AUDJPY','AUDUSD','EURCHF','EURGBP','EURJPY','EURUSD','GBPJPY','GBPUSD','USDCAD','USDCHF','USDJPY','XAUUSD']
C={'EURUSD':(1e-5,1e-5,7e-5),'GBPUSD':(3e-5,1e-5,7e-5),'AUDUSD':(2e-5,1e-5,7e-5),'USDCAD':(3e-5,1e-5,9e-5),'USDCHF':(3e-5,1e-5,7e-5),'EURGBP':(3e-5,1e-5,5.4e-5),'EURCHF':(5e-5,1e-5,7e-5),'USDJPY':(.002,.001,.0077),'EURJPY':(.004,.001,.0077),'GBPJPY':(.007,.001,.0077),'AUDJPY':(.005,.001,.0077),'XAUUSD':(.08,.03,.07)}
def h1(s):
    b=np.fromfile(f'{root}/{s}.M15.bin').reshape(-1,5); k=(b[:,0]//3600000).astype(np.int64); u,i=np.unique(k,return_index=True); e=np.r_[i[1:],len(b)]
    return u,b[i,1],np.maximum.reduceat(b[:,2],i),np.minimum.reduceat(b[:,3],i),b[e-1,4]
D={s:h1(s) for s in P}; X=[];Y=[];K=[];S=[];CO=[]
allk=np.unique(np.concatenate([D[s][0] for s in P])); mk={}
def roll(x,n): c=np.cumsum(np.r_[0,x]); r=np.full(len(x),np.nan); r[n-1:]=(c[n:]-c[:-n])/n; return r
usd={}
for s in P:
    u,o,h,l,c=D[s]; lc=np.log(c); r=np.r_[0,np.diff(lc)]; v=np.sqrt(roll(r*r,120)); f=np.full(len(allk),np.nan); f[np.searchsorted(allk,u)]=np.where(v>0,(lc-np.r_[np.full(24,np.nan),lc[:-24]])/v/5,np.nan); mk[s]=f
for q,s in enumerate(P):
    u,o,h,l,c=D[s]; n=len(c); lc=np.log(c); r=np.r_[0,np.diff(lc)]; v=np.sqrt(roll(r*r,120)); tr=np.maximum(h,np.r_[c[0],c[:-1]])-np.minimum(l,np.r_[c[0],c[:-1]]); atr=roll(tr,100)
    f=[]
    for m in (1,2,4,8,24,72,120,480,1440,2880,5760): f.append((lc-np.r_[np.full(m,np.nan),lc[:-m]])/(v*np.sqrt(m)))
    for m in (24,120,480):
        w=np.lib.stride_tricks.sliding_window_view; hi=np.r_[np.full(m-1,np.nan),w(h,m).max(1)]; lo=np.r_[np.full(m-1,np.nan),w(l,m).min(1)]; f.append((c-lo)/(hi-lo+1e-12))
    f.append((c-o)/atr); f.append(((c-l)-(h-c))/(h-l+1e-12)); f.append(roll(tr,10)/atr); f.append(atr/roll(tr,1000))
    hr=u%24; wd=(u//24+3)%7; f+= [hr.astype(float),wd.astype(float),np.full(n,float(q))]
    i=np.searchsorted(allk,u); f+=[mk[z][i] for z in ('EURUSD','USDJPY','XAUUSD','GBPUSD','AUDUSD')]
    F=np.array(f).T; ex=np.arange(n)+1; en=np.minimum(ex+H,n-1); ok=(ex+H<n)&np.isfinite(F[:,:16]).all(1)&np.isfinite(atr)&(hr!=20)&(hr!=21)&(hr!=22)
    ok&=(u[en]-u[np.minimum(ex,n-1)]<H+60); y=(o[en]-o[np.minimum(ex,n-1)])/(4*atr); a,b_,fee=C[s]; nights=((u[en]+2)//24-(u[np.minimum(ex,n-1)]+2)//24)
    cost=(a+2*b_+fee+o[en]*.035/365*nights)/(4*atr); X.append(F[ok]);Y.append(y[ok]);K.append(u[ok]);S.append(np.full(ok.sum(),q));CO.append(cost[ok])
X=np.concatenate(X);Y=np.concatenate(Y);K=np.concatenate(K);S=np.concatenate(S);CO=np.concatenate(CO); yr=np.array([d.datetime.fromtimestamp(int(z)*3600,d.timezone.utc).year for z in np.unique(K)]); yr=yr[np.searchsorted(np.unique(K),K)]
print('rows',len(Y),'hours ahead',H,'mean cost in R',CO.mean().round(4),flush=True)
Yc=np.clip(Y,-2,2)
def rep(name,p,m):
    e=m&np.isfinite(p); print(name,'corr',np.corrcoef(p[e],Yc[e])[0,1].round(4))
    for z in (0,1,2,5,10):
        th=np.quantile(np.abs(p[e]),1-z/100) if z else 0
        g=e&(np.abs(p)>=th); sg=np.sign(p[g]); gross=sg*Y[g]; net=gross-CO[g]; day=K[g]//24; ud,ix=np.unique(day,return_inverse=True); s2=np.bincount(ix,net-net.mean()); er=np.sqrt((s2**2).sum())/len(net)
        ys=' '.join(f'{y}:{net[yr[g]==y].mean():+.3f}' for y in np.unique(yr[g])); print(f'  top {z or 100}%  n {len(net):6d} before {gross.mean():+.4f} after {net.mean():+.4f} t {net.mean()/er:+.1f} win {100*(net>0).mean():.0f}%  {ys}',flush=True)
pg=np.full(len(Y),np.nan);pr=pg.copy()
for y in range(2015,2019):
    tr=(yr<y)&(K<K[yr==y].min()-H-48); te=yr==y; sub=tr&(K%(3 if H>=12 else 2)==0)
    g=G(max_iter=120,learning_rate=.04,max_leaf_nodes=15,min_samples_leaf=2000,l2_regularization=50,random_state=1).fit(X[sub],Yc[sub]); pg[te]=g.predict(X[te])
    Z=np.nan_to_num(X[:, :18]); m=make_pipeline(StandardScaler(),Ridge(5000)).fit(Z[sub],Yc[sub]); pr[te]=m.predict(Z[te])
t=yr>=2015; rep('trees',pg,t); rep('straight line',pr,t); rep('both',pg/np.nanstd(pg)+pr/np.nanstd(pr),t)
