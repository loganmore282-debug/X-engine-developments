"""
Matatu sounds made by OUR OWN synthesis (numpy / scipy / ffmpeg only, no recording used), designed from numbers measured on the owner's reference clip:
  mt_sword  the cut: scabbard tick, slash swoosh, build-up swell, then the clang (about 1.3 s)
  mt_lose   a lost game: a crowd "aaw" that slides down about 3 semitones (about 1.5 s)
  mt_ask    the Ace: a wobbling tone (330 Hz up to 930, down to 385, up to 1650) with its 2nd/3rd harmonics, then a click (about 0.25 s)
  mt_two    a played 2: a dive from 1750 Hz to 380, a bounce to 880 and a card snap (about 0.3 s)
usage: python3 tools/synth_mt_sfx.py [outdir]      writes <name>.mp3 (mono, 44.1 kHz, 96 kbps like the other table sounds) and prints their levels.
"""
# (the sword and the crowd below are the measured recipes)
import numpy as np, scipy.signal as sg, scipy.io.wavfile as w
SR=44100; rng=np.random.default_rng(7)
def db(x): return 10**(x/20)
def swoosh(dur,fa,fb,bw=1.0,seed=0,curve=1.0):
    """white noise shaped by a gaussian band (width bw octaves) whose centre glides fa->fb Hz (log) over dur seconds"""
    r=np.random.default_rng(seed); n=int(dur*SR); x=r.standard_normal(n)
    f,t,Z=sg.stft(x,SR,nperseg=512,noverlap=448)
    u=np.clip(t/dur,0,1)**curve; fc=fa*(fb/fa)**u
    lf=np.log2(np.maximum(f,1)[:,None]/fc[None,:])
    M=np.exp(-0.5*(lf/bw)**2); M[0,:]=0
    _,y=sg.istft(Z*M,SR,nperseg=512,noverlap=448); y=y[:n]; return y/np.sqrt(np.mean(y**2)+1e-12)
def env_ar(n,att,pk,dec_db_per_s):
    t=np.arange(n)/SR; e=np.where(t<pk,(t/max(pk,1e-6))**att,10**(-dec_db_per_s*(t-pk)/20)); return e
def lp(x,fc,order=4): 
    b,a=sg.butter(order,fc/(SR/2)); return sg.lfilter(b,a,x)
def hp(x,fc,order=2):
    b,a=sg.butter(order,fc/(SR/2),'high'); return sg.lfilter(b,a,x)
def put(buf,x,t0):
    i=int(t0*SR); buf[i:i+len(x)]+=x[:len(buf)-i]
def sword(total=1.40, compact=False):
    buf=np.zeros(int(total*SR))
    # 1. tiny pre-tick (ref: -37 dBFS, 290 Hz centroid, ~70 ms) - a soft scabbard 'tk'
    n=int(.03*SR); t=np.arange(n)/SR; tick=np.sin(2*np.pi*300*t)*np.exp(-t/.008)+0.3*rng.standard_normal(n)*np.exp(-t/.004)
    put(buf,tick*db(-34-(-14.1)+(-0)),0.07) if False else put(buf,tick*0.03,0.07)
    # 2. first swoosh 180-330 ms (ref: band 1.5-5 kHz, rises to peak at ~270ms, centre falls ~3.2k -> 1.2k at the end), peak ~ -16 dB under the hit
    d=0.16; s=swoosh(d,2000,3400,1.0,seed=1)*lp(np.ones(1),1000)[0]
    s2=swoosh(d,3600,1100,0.8,seed=2)
    e=np.sin(np.linspace(0,np.pi,int(d*SR)))**1.6
    put(buf,(0.5*s+0.5*s2)[:len(e)]*e*db(-27),0.18)
    # 3. build-up swell into the hit (ref 510->650 ms, -76 -> -23 dB, rising centre 1k->4k)
    d=0.16; s=swoosh(d,900,4200,1.1,seed=3); e=np.linspace(0,1,int(d*SR))**3.0
    put(buf,s[:len(e)]*e*db(-22),0.50)
    # 4. the hit at 650 ms: noise burst + body knock + metallic ring
    th=0.62; n=int((total-th)*SR); t=np.arange(n)/SR
    w0=rng.standard_normal(n)
    lo_b=lp(w0,1500,3)*(np.exp(-t/0.03)+0.10*np.exp(-t/0.15))       # low/mid part of the noise burst (slow-ish)
    hi_b=lp(hp(w0,1500,2),5200,3)*(np.exp(-t/0.016)+0.16*np.exp(-t/0.24))  # bright part decays faster
    burst=lo_b/np.std(lo_b[:2000])+0.45*hi_b/np.std(hi_b[:2000])
    # body knock (ref thump partials 62/87 Hz and a cluster 203-356 Hz), decays ~90 ms
    body=sum(a*np.sin(2*np.pi*f*t+rng.uniform(0,6.28))*np.exp(-t/tau) for f,a,tau in [(62,.8,.12),(87,.5,.10),(203,.9,.07),(259,.9,.07),(288,.6,.06),(336,.6,.06),(356,.6,.06)])
    # metallic ring: inharmonic partials measured in the tail (Hz, dB re strongest 2605 Hz)
    ring_p=[(2205,-19),(2605,0),(2972,-19),(3051,-20),(3082,-17),(3209,-6),(3228,-10),(3279,-19),(3342,-19),(3445,-19),(4044,-12),(4182,-20)]
    ring=sum(db(a)*np.sin(2*np.pi*f*t+rng.uniform(0,6.28))*np.exp(-t/(0.22+0.1*rng.random())) for f,a in ring_p)
    hit=0.55*burst/np.abs(burst).max()+0.75*body/np.abs(body).max()+0.045*ring
    # soft 3 ms attack so there is no click on the first sample
    hit*=np.minimum(1,t/0.003)
    put(buf,hit,th)
    buf=lp(buf,5000,4)
    buf/=np.abs(buf).max(); buf*=db(-3)
    return buf
def sword_short():
    """compact UI version, ~0.75 s: one fast down-swoosh then the clang (same ring partials)"""
    total=0.75; buf=np.zeros(int(total*SR))
    d=0.20; s=0.6*swoosh(d,1500,4200,1.0,seed=5)+0.4*swoosh(d,4200,1300,0.8,seed=6)
    e=np.sin(np.linspace(0,np.pi*0.5,int(d*SR)))**2.0; put(buf,s[:len(e)]*e*db(-10),0.0)
    th=0.17; n=int((total-th)*SR); t=np.arange(n)/SR
    burst=lp(rng.standard_normal(n),5200,4)*(np.exp(-t/0.018)+0.04*np.exp(-t/0.22))
    body=sum(a*np.sin(2*np.pi*f*t)*np.exp(-t/tau) for f,a,tau in [(87,.5,.08),(203,.9,.06),(259,.9,.06),(336,.6,.05)])
    ring_p=[(2205,-19),(2605,0),(3209,-6),(3228,-10),(3342,-19),(4044,-12)]
    ring=sum(db(a)*np.sin(2*np.pi*f*t+rng.uniform(0,6.28))*np.exp(-t/0.26) for f,a in ring_p)
    hit=(0.55*burst+0.28*body/np.abs(body).max()+0.12*ring)*np.minimum(1,t/0.002); put(buf,hit,th)
    buf=lp(buf,5000,4); buf/=np.abs(buf).max(); return buf*db(-3)
def lose(total=1.5):
    """crowd 'aaw': many detuned voices on a spectral envelope measured from the reference, sliding down ~3 semitones"""
    n=int(total*SR); t=np.arange(n)/SR
    # spectral envelope (dB) measured in the reference, 200 Hz bins
    bins=np.arange(100,5200,200)+100
    lev=np.array([-84.3,-71.9,-68.4,-73.6,-75.2,-75.5,-82.1,-93.7,-97.7,-95.4,-89.8,-84.0,-79.8,-77.7,-85.2,-89.2,-91.1,-91.4,-97.1,-105.0,-108.9,-107.6,-105.5,-113.9,-128.9,-132.3])[:len(bins)]
    W=lambda f: 10**(np.interp(f,bins,lev-lev.max())/20)   # amplitude weight
    glide=-3.4*(1-np.exp(-np.maximum(t-0.08,0)/0.55))      # semitones
    L=np.zeros(n); R=np.zeros(n)
    f0s=np.exp(rng.uniform(np.log(125),np.log(268),9))
    for k,f0 in enumerate(f0s):
        vib=1+0.009*np.sin(2*np.pi*(5.2+rng.uniform(-.8,.8))*t+rng.uniform(0,6.28))*np.minimum(1,t/0.3)
        det=2**(rng.uniform(-0.25,0.25)/12)
        inst=f0*det*2**(glide/12)*vib
        ph=2*np.pi*np.cumsum(inst)/SR+rng.uniform(0,6.28)
        v=np.zeros(n); h=1
        while True:
            fh=f0*det*h
            if fh>5200: break
            # harmonic amplitude follows the measured envelope at its CURRENT (glided) frequency -> formants stay put like a vowel
            fcur=inst*h; amp=W(fcur)*(1.0/np.sqrt(h))
            v+=amp*np.sin(h*ph); h+=1
        pan=rng.uniform(-0.35,0.35); L+=v*np.sqrt(0.5*(1-pan)); R+=v*np.sqrt(0.5*(1+pan))
    # breath noise following the same envelope
    nz=rng.standard_normal(n); F,Tz,Z=sg.stft(nz,SR,nperseg=1024); Z*=W(F)[:,None]; _,nz=sg.istft(Z,SR,nperseg=1024); nz=nz[:n]
    nz/=np.std(nz)
    amp_env=np.where(t<0.10,(1-np.cos(np.pi*t/0.10))/2,1.0)*np.where(t<0.80,1.0,10**(-26*(t-0.80)/0.6/20)*1.0)
    amp_env=amp_env*np.where(t>total-0.08,np.clip((total-t)/0.08,0,1),1)
    sc=np.std(L)
    L=(L/sc+0.12*nz)*amp_env; R=(R/sc+0.12*nz)*amp_env
    out=np.stack([L,R],1); out=hp(lp(out.T,5400,3),130,2).T
    out/=np.abs(out).max(); return out*db(-4)
def wr(name,x):
    x=np.atleast_2d(x.T).T if x.ndim==1 else x
    w.write(name,SR,(np.clip(x,-1,1)*32767).astype(np.int16))
def tone_track(pts, n, base=None):
    """instantaneous frequency (Hz) from (time s, Hz) points, interpolated on a log scale; held after the last point"""
    t=np.arange(n)/SR; ts=np.array([p[0] for p in pts]); fs=np.log(np.array([p[1] for p in pts]))
    return np.exp(np.interp(t,ts,fs))
def click(n, tau=.006, hz=1800):
    t=np.arange(n)/SR; return (np.random.default_rng(11).standard_normal(n)*np.exp(-t/tau)+.6*np.sin(2*np.pi*hz*t)*np.exp(-t/(tau*1.5)))
def ace(total=0.27):
    """the Ace ask: 330 Hz -> 930 Hz (60 ms) -> 385 Hz (100 ms) -> exponential climb to 1650 Hz (205 ms), 2nd and 3rd harmonic, then a click"""
    n=int(total*SR); t=np.arange(n)/SR
    f=tone_track([(0,330),(.06,930),(.10,385),(.205,1650)],n)
    ph=2*np.pi*np.cumsum(f)/SR
    y=np.sin(ph)+.38*np.sin(2*ph)+.16*np.sin(3*ph)
    env=np.minimum(1,t/.006)*np.where(t<.205,1,np.exp(-(t-.205)/.012))
    y=y*env*.8
    c=int(.205*SR); k=click(n-c,.005,2400)*.55; y[c:]+=k
    y=lp(y,5200,3); y/=np.abs(y).max(); return y*db(-10.5)
def two(total=0.32):
    """a played 2: a dive 1750 Hz -> 380 Hz (160 ms), a bounce up to 880 Hz (200 ms), then the card snap at 210 ms"""
    n=int(total*SR); t=np.arange(n)/SR
    f=tone_track([(0,1750),(.16,380),(.20,880),(.21,880)],n)
    ph=2*np.pi*np.cumsum(f)/SR
    y=np.sin(ph)+.3*np.sin(2*ph)+.12*np.sin(3*ph)
    env=np.minimum(1,t/.006)*np.where(t<.205,1,np.exp(-(t-.205)/.010))
    y=y*env*.8
    c=int(.21*SR); k=click(n-c,.012,1200)*.9; k*=np.exp(-np.arange(n-c)/SR/.05); y[c:]+=k
    y=lp(y,5200,3); y/=np.abs(y).max(); return y*db(-10.5)
def fade_tail(x,sec):
    k=int(sec*SR); x=x.copy(); x[-k:]*=np.linspace(1,0,k)**2; return x
def mono(x): return x if x.ndim==1 else x.mean(1)
def main(out):
    import subprocess,os
    os.makedirs(out,exist_ok=True)
    sw=fade_tail(sword(1.30),.18)                     # the clang is the loud part: cut the long quiet tail
    ls=fade_tail(mono(lose(1.5)),.10)
    for name,x,peak in [('mt_sword',sw,-4.0),('mt_lose',ls,-5.0),('mt_ask',ace(),-9.0),('mt_two',two(),-9.0)]:
        x=x/np.abs(x).max()*db(peak)                  # file peak below -3 dBFS (the mp3 can overshoot a little); played with a gain under 1 as well
        wav=os.path.join(out,name+'.wav'); mp3=os.path.join(out,name+'.mp3')
        w.write(wav,SR,(np.clip(x,-1,1)*32767).astype(np.int16))
        subprocess.run(['ffmpeg','-v','error','-y','-i',wav,'-c:a','libmp3lame','-b:a','96k','-ac','1','-ar','44100',mp3],check=True)
        dec=np.frombuffer(subprocess.run(['ffmpeg','-v','error','-i',mp3,'-f','f32le','-ac','1','-ar','44100','-'],capture_output=True).stdout,dtype='<f4')
        pk=20*np.log10(np.abs(dec).max()); act=dec[np.abs(dec)>db(-50)]; rms=20*np.log10(np.sqrt(np.mean(act**2)))
        print('%-9s %.2f s  mp3 peak %.1f dBFS  active RMS %.1f dBFS  %d bytes'%(name,len(dec)/SR,pk,rms,os.path.getsize(mp3)))
if __name__=='__main__':
    import sys; main(sys.argv[1] if len(sys.argv)>1 else '.')
