#!/usr/bin/env python3
"""
mt_win  --  AUDIENCE APPLAUSE, built GRANULARLY.
  (SUPERSEDED Dec 2026: user/sound/mt_win.mp3 is now made by tools/synth_mt_sfx.py from measurements of the real app's win sound; this file is the older design, kept for reference.)
  1. a library of 40 synthetic single hand-clap grains (flat slap / cupped / fingertip tick),
  2. a crowd of individual clappers (Kuramoto-style loose sync + Poisson stragglers) split into
     three sections (left / centre = nearest / right = far), every clap = one randomised grain,
  3. smooth stereo synthetic room, 4. mastering, 5. QA numbers + spectrogram.
numpy / scipy / PIL / ffmpeg (only to encode mp3 and to cross-check LUFS). No recordings used.
usage: python3 synth_B.py [outdir]
"""
import numpy as np, subprocess, sys, os, wave, json
from scipy import signal
from scipy.ndimage import minimum_filter1d

SR = 44100
DUR = 4.5
NS = int(round(DUR * SR))
OUT = sys.argv[1] if len(sys.argv) > 1 else os.path.dirname(os.path.abspath(__file__))
SEED = int(os.environ.get('SEED', 2))
rng = np.random.default_rng(SEED)

# ---------------------------------------------------------------- tunables
P = dict(
    N_PER_SECTION=int(os.environ.get('NPS', 10)),   # individual clappers per section
    RATE_MEAN=3.0,           # Hz, preferred clapping rate
    RATE_SD=0.30,
    K_MAX=float(os.environ.get('KMAX', 11.0)),       # peak coupling to the crowd beat (rad/s)
    JITTER_MS=11.0,          # per-clap timing jitter
    POISSON_PER_SEC=float(os.environ.get('POIS', 1.5)),   # random extra clappers / s / section
    T_SWELL=0.6, T_HOLD_END=3.1, T_END=4.5,
    WET=0.25,
    SIG=float(os.environ.get('SIG', 0.6)),         # per-clap loudness spread (ln units)
    TARGET_LUFS=-16.0, TP=-1.0,
)

# ================================================================ 1. GRAIN LIBRARY
def bandpass(f, Q):
    w0 = 2 * np.pi * f / SR
    al = np.sin(w0) / (2 * Q)
    return [al, 0, -al], [1 + al, -2 * np.cos(w0), 1 - al]

# per type: resonance bands (Hz), Q range, decay range (s), amplitudes, broadband slap part, length range (s)
KINDS = {
    'flat':   dict(n=15, bands=[(1200, 2200), (2200, 3600), (3600, 5500)], Q=(3, 6),  dec=(0.006, 0.014),
                   amp=[1.0, 0.9, 0.6], broad=(0.7, 1500, 0.0025, 0.004), L=(0.050, 0.070)),
    'cupped': dict(n=15, bands=[(500, 800), (800, 1100), (1500, 2600)], Q=(4, 8), dec=(0.014, 0.030),
                   amp=[1.0, 0.8, 0.35], broad=(0.25, 800, 0.002, 0.004), L=(0.070, 0.090)),
    'tick':   dict(n=10, bands=[(2500, 3500), (3500, 5000), (5000, 6500)], Q=(3, 6), dec=(0.004, 0.009),
                   amp=[1.0, 0.8, 0.4], broad=(0.5, 2500, 0.0015, 0.0025), L=(0.040, 0.050)),
}

def make_grain(kind, r):
    k = KINDS[kind]
    n = int(r.uniform(*k['L']) * SR)
    t = np.arange(n) / SR
    g = np.zeros(n)
    nres = 3 if r.random() < 0.7 else 2
    idx = np.sort(r.choice(3, nres, replace=False)) if nres < 3 else np.arange(3)
    for j in idx:
        f = r.uniform(*k['bands'][j])
        Q = r.uniform(*k['Q'])
        b, a = bandpass(f, Q)
        comp = signal.lfilter(b, a, r.standard_normal(n))
        comp /= (np.std(comp) + 1e-12)
        g += k['amp'][j] * r.uniform(0.7, 1.15) * comp * np.exp(-t / r.uniform(*k['dec']))
    # broadband "slap" part: highpassed noise, very short decay
    ba, hpf, d0, d1 = k['broad']
    sos = signal.butter(2, hpf * r.uniform(0.8, 1.3), 'hp', fs=SR, output='sos')
    br = signal.sosfilt(sos, r.standard_normal(n))
    br /= (np.std(br) + 1e-12)
    g += ba * r.uniform(0.7, 1.2) * br * np.exp(-t / r.uniform(d0, d1))
    # sharp attack
    att = r.uniform(0.0002, 0.0006)
    g *= 1 - np.exp(-t / att)
    # tiny pre-echo (a faint tick 1.2-2.6 ms before the main hit) -> prepend
    lead = int(0.0035 * SR)
    out = np.zeros(n + lead)
    out[lead:] = g
    pe_pos = lead - int(r.uniform(0.0012, 0.0026) * SR)
    m = int(0.0009 * SR)
    pe = signal.sosfilt(signal.butter(2, 2000, 'hp', fs=SR, output='sos'), r.standard_normal(m))
    pe *= np.exp(-np.arange(m) / (0.0004 * SR)) * r.uniform(0.12, 0.28) * np.max(np.abs(g))
    out[pe_pos:pe_pos + m] += pe
    # DC removal, taper tail, normalise
    out -= out.mean()
    tl = int(0.008 * SR)
    out[-tl:] *= 0.5 * (1 + np.cos(np.linspace(0, np.pi, tl)))
    out /= np.max(np.abs(out))
    return out

LIB = []
LIB_KIND = []
for kind, k in KINDS.items():
    for _ in range(k['n']):
        LIB.append(make_grain(kind, rng)); LIB_KIND.append(kind)
LIB_KIND = np.array(LIB_KIND)
KIND_IDX = {kd: np.where(LIB_KIND == kd)[0] for kd in KINDS}

def pitch_shift(g, ratio):
    """resample by ratio (>1 = higher & shorter)"""
    pos = np.arange(0, len(g) - 1, ratio)
    return np.interp(pos, np.arange(len(g)), g)

# ================================================================ 2. GRANULAR CROWD
def smooth_noise(T, fc, r, dt):
    n = int(T / dt) + 2
    z = r.standard_normal(n)
    sos = signal.butter(2, fc, 'lp', fs=1 / dt, output='sos')
    z = signal.sosfilt(sos, z)
    return z / (np.std(z) + 1e-12)

def density(t):
    """0 -> 1 over T_SWELL, hold to T_HOLD_END, then thin to 0 at T_END"""
    t = np.asarray(t, float)
    d = np.ones_like(t)
    a = np.clip(t / P['T_SWELL'], 0, 1)
    d = np.where(t < P['T_SWELL'], 0.5 - 0.5 * np.cos(np.pi * a), d)
    u = np.clip((t - P['T_HOLD_END']) / (P['T_END'] - P['T_HOLD_END']), 0, 1)
    d = np.where(t > P['T_HOLD_END'], (1 - u) ** 1.35, d)
    return d

SECTIONS = [
    # name, pan centre, pan spread, level, LP cutoff (tilt), wet fraction, reverb pre-delay
    dict(name='left',   pan=-0.80, spread=0.22, gain=0.72, lp=4300, wet=0.36, pre=0.014, N=P['N_PER_SECTION']),
    dict(name='centre', pan= 0.00, spread=0.45, gain=1.00, lp=9500, wet=0.14, pre=0.004, N=P['N_PER_SECTION']),
    dict(name='right',  pan= 0.78, spread=0.22, gain=0.76, lp=5200, wet=0.34, pre=0.017, N=P['N_PER_SECTION']),
]

def simulate_events():
    """returns list of dict arrays per section: t, gain, pan, kindpref"""
    dt = 0.002
    steps = int((DUR + 0.3) / dt)
    tt = np.arange(steps) * dt
    # crowd beat (master): ~3 Hz with slow wander; coupling strength wanders (loose sync drifting in/out)
    fm = P['RATE_MEAN'] + 0.22 * smooth_noise(DUR + 0.4, 0.5, rng, dt)[:steps]
    Kt = P['K_MAX'] * np.clip(0.55 + 0.75 * smooth_noise(DUR + 0.4, 0.6, rng, dt)[:steps], 0, 1)
    Theta = np.cumsum(2 * np.pi * fm * dt) + rng.uniform(0, 2 * np.pi)
    # loose sync grows only after the swell has started and dissolves again in the fade (claps are random at the edges)
    ss = lambda x: np.clip(x, 0, 1) ** 2 * (3 - 2 * np.clip(x, 0, 1))
    Kt = Kt * ss((tt - 0.15) / 0.95) * (1 - ss((tt - 3.1) / 1.0))
    ev = []
    for s in SECTIONS:
        N = s['N']
        f_i = np.clip(rng.normal(P['RATE_MEAN'], P['RATE_SD'], N), 2.2, 4.0)
        th = rng.uniform(0, 2 * np.pi, N)
        # swell: clappers join early (quick), stop spread across the fade
        start = 0.03 + 0.45 * rng.beta(1.2, 1.4, N)
        stop = P['T_HOLD_END'] - 0.15 + (P['T_END'] - 0.25 - (P['T_HOLD_END'] - 0.15)) * rng.beta(1.6, 1.6, N)
        strength = np.exp(rng.normal(0, 0.35, N))               # how hard each person claps
        suscept = rng.uniform(0.25, 1.0, N)                      # how much each person follows the crowd beat
        pan_i = np.clip(s['pan'] + s['spread'] * rng.uniform(-1, 1, N), -0.95, 0.95)
        pref = rng.random(N)                                    # type preference
        T, G, PAN, PR = [], [], [], []
        last = np.floor(th / (2 * np.pi))
        for k in range(steps):
            tk = tt[k]
            slow = 1 - 0.35 * np.clip((tk - P['T_HOLD_END']) / (P['T_END'] - P['T_HOLD_END']), 0, 1)  # slowing as they stop
            th = th + dt * (2 * np.pi * f_i * slow + Kt[k] * suscept * np.sin(Theta[k] - th)) + 0.15 * np.sqrt(dt) * rng.standard_normal(N)
            cur = np.floor(th / (2 * np.pi))
            fire = np.where(cur > last)[0]
            last = cur
            for i in fire:
                if tk < start[i] or tk > stop[i]:
                    continue
                te = tk + rng.normal(0, P['JITTER_MS'] / 1000)
                T.append(te); G.append(strength[i]); PAN.append(pan_i[i]); PR.append(pref[i])
        T = np.array(T)
        # Poisson stragglers / random clappers
        lam = P['POISSON_PER_SEC']
        tc = rng.uniform(0.03, P['T_END'] - 0.05, rng.poisson(lam * P['T_END'] * 1.0))
        keep = rng.random(len(tc)) < density(tc)
        tc = tc[keep]
        T = np.concatenate([T, tc])
        G = np.concatenate([G, np.exp(rng.normal(0, 0.35, len(tc)))])
        PAN = np.concatenate([PAN, np.clip(s['pan'] + s['spread'] * rng.uniform(-1, 1, len(tc)), -0.95, 0.95)])
        PR = np.concatenate([PR, rng.random(len(tc))])
        # fade: thin out (drop events) AND quieter, not just a volume ramp
        d = density(T)
        in_fade = T > P['T_HOLD_END']
        in_swell = T < P['T_SWELL']
        drop = (in_fade & (rng.random(len(T)) > d ** 0.8)) | (in_swell & (rng.random(len(T)) > d ** 0.9))
        ok = (~drop) & (T > 0.025) & (T < P['T_END'] - 0.03)
        ev.append(dict(t=T[ok], g=G[ok], pan=PAN[ok], pr=PR[ok]))
    return ev

def render_sections(ev):
    buses = []
    nev = 0
    pad = int(0.2 * SR)
    for s, e in zip(SECTIONS, ev):
        bus = np.zeros((NS + pad, 2))
        order = np.argsort(e['t'])
        for j in order:
            t = e['t'][j]
            pr = e['pr'][j]
            kind = 'flat' if pr < 0.45 else ('cupped' if pr < 0.73 else 'tick')
            if rng.random() < 0.18:                      # occasional cross-type clap
                kind = rng.choice(list(KINDS))
            g = LIB[rng.choice(KIND_IDX[kind])]
            ratio = np.exp(rng.uniform(np.log(0.85), np.log(1.25)))
            g = pitch_shift(g, ratio) * rng.choice([-1.0, 1.0])
            # loudness: person strength * per-clap variation * fade taper (quieter as it thins)
            taper = density(t) ** (0.85 if t > P['T_HOLD_END'] else 0.55) if (t > P['T_HOLD_END'] or t < P['T_SWELL']) else 1.0
            amp = e['g'][j] * np.exp(np.clip(rng.normal(0, P['SIG']), -2.2 * P['SIG'], 1.2 * P['SIG'])) * taper * s['gain']
            pan = np.clip(e['pan'][j] + rng.normal(0, 0.08), -1, 1)
            th = (pan + 1) * np.pi / 4
            i0 = int(round(t * SR))
            if i0 + len(g) > bus.shape[0]:
                continue
            bus[i0:i0 + len(g), 0] += amp * np.cos(th) * g
            bus[i0:i0 + len(g), 1] += amp * np.sin(th) * g
            nev += 1
        buses.append(bus)
    return buses, nev

# ================================================================ 3. ROOM
def make_ir(r, rt60=1.0, length=1.6):
    n = int(length * SR)
    t = np.arange(n) / SR
    irs = []
    base = r.standard_normal((2, n))
    shared = r.standard_normal(n)       # shared part so channels correlate partly (natural, not wide-phase)
    for c in range(2):
        nz = 0.92 * base[c] + 0.40 * shared
        lo = signal.sosfilt(signal.butter(2, 900, 'lp', fs=SR, output='sos'), nz)
        mid = signal.sosfilt(signal.butter(2, [900, 6000], 'bp', fs=SR, output='sos'), nz)
        hi = signal.sosfilt(signal.butter(2, 6000, 'hp', fs=SR, output='sos'), nz)
        dif = (lo * 0.9 * np.exp(-6.91 * t / (rt60 * 1.15)) + mid * np.exp(-6.91 * t / rt60) +
               hi * 0.18 * np.exp(-6.91 * t / (rt60 * 0.35)))
        onset = np.clip((t - 0.012) / 0.018, 0, 1)
        dif *= onset ** 2
        er = np.zeros(n)
        for _ in range(30):                                   # many soft early reflections, each smeared (no discrete-echo / comb flutter)
            p = int(r.uniform(0.004, 0.065) * SR)
            m = int(r.uniform(0.0008, 0.0022) * SR)
            burst = r.standard_normal(m) * np.hanning(m + 2)[1:-1]
            er[p:p + m] += r.choice([-1, 1]) * r.uniform(0.2, 0.7) * np.exp(-p / SR / 0.04) * burst
        er = signal.sosfilt(signal.butter(2, 6000, 'lp', fs=SR, output='sos'), er)
        ir = dif * 0.075 + er * 0.30
        ir[0] = 0.0
        irs.append(ir)
    ir = np.stack(irs, axis=1)
    ir /= np.sqrt((ir ** 2).sum(axis=0, keepdims=True))   # unit energy per channel
    return ir

def reverb_send(bus, ir, pre):
    mono = bus.sum(axis=1)
    mono = np.concatenate([np.zeros(int(pre * SR)), mono])
    return np.stack([signal.fftconvolve(mono, ir[:, 0]), signal.fftconvolve(mono, ir[:, 1])], axis=1)

# ================================================================ 4. MASTER
def high_shelf(x, f0, gain_db, S=0.8):
    A = 10 ** (gain_db / 40)
    w0 = 2 * np.pi * f0 / SR
    cw, sw = np.cos(w0), np.sin(w0)
    al = sw / 2 * np.sqrt((A + 1 / A) * (1 / S - 1) + 2)
    b0 = A * ((A + 1) + (A - 1) * cw + 2 * np.sqrt(A) * al)
    b1 = -2 * A * ((A - 1) + (A + 1) * cw)
    b2 = A * ((A + 1) + (A - 1) * cw - 2 * np.sqrt(A) * al)
    a0 = (A + 1) - (A - 1) * cw + 2 * np.sqrt(A) * al
    a1 = 2 * ((A - 1) - (A + 1) * cw)
    a2 = (A + 1) - (A - 1) * cw - 2 * np.sqrt(A) * al
    return signal.lfilter([b0 / a0, b1 / a0, b2 / a0], [1, a1 / a0, a2 / a0], x, axis=0)

def softlimit(x, ceil, knee=0.40, look=int(0.004 * SR)):
    l = np.max(np.abs(x), axis=1)
    c, k = ceil, knee
    lim = np.where(l <= k, l, k + (c - k) * np.tanh((l - k) / (c - k)))
    g = np.where(l > 1e-9, lim / np.maximum(l, 1e-9), 1.0)
    g = minimum_filter1d(g, size=2 * look + 1, mode='nearest')
    w = np.hanning(2 * look + 3)[1:-1]; w /= w.sum()
    gp = np.pad(g, look, mode='edge')
    g = np.convolve(gp, w, mode='valid')
    return x * g[:, None], g

def true_peak_db(x):
    up = signal.resample_poly(x, 4, 1, axis=0)
    return 20 * np.log10(np.max(np.abs(up)) + 1e-12)

def lufs_ffmpeg(x):
    p = subprocess.run(['ffmpeg', '-nostats', '-hide_banner', '-f', 'f32le', '-ar', str(SR), '-ac', '2', '-i', '-',
                        '-af', 'ebur128=peak=true', '-f', 'null', '-'], input=x.astype('<f4').tobytes(),
                       capture_output=True)
    txt = p.stderr.decode(errors='ignore')
    seg = txt[txt.rfind('Summary:'):]
    I = float(seg.split('I:')[1].split('LUFS')[0])
    tp = float(seg.split('Peak:')[1].split('dBFS')[0]) if 'Peak:' in seg else None
    return I, tp

def kweight_lufs(x):
    """own BS.1770 K-weighted gated loudness (cross-check of ffmpeg)"""
    f0, G, Q = 1681.974450955533, 3.999843853973347, 0.7071752369554196
    K = np.tan(np.pi * f0 / SR); Vh = 10 ** (G / 20); Vb = Vh ** 0.4996667741545416
    a0 = 1 + K / Q + K * K
    b = [(Vh + Vb * K / Q + K * K) / a0, 2 * (K * K - Vh) / a0, (Vh - Vb * K / Q + K * K) / a0]
    a = [1, 2 * (K * K - 1) / a0, (1 - K / Q + K * K) / a0]
    f0, Q = 38.13547087602444, 0.5003270373238773
    K = np.tan(np.pi * f0 / SR)
    a2 = [1, 2 * (K * K - 1) / (1 + K / Q + K * K), (1 - K / Q + K * K) / (1 + K / Q + K * K)]
    y = signal.lfilter([1, -2, 1], a2, signal.lfilter(b, a, x, axis=0), axis=0)
    blk, hop = int(0.4 * SR), int(0.1 * SR)
    z = np.array([np.sum(np.mean(y[i:i + blk] ** 2, axis=0)) for i in range(0, len(y) - blk + 1, hop)])
    lk = -0.691 + 10 * np.log10(z + 1e-12)
    g1 = z[lk > -70]
    thr = -0.691 + 10 * np.log10(g1.mean()) - 10
    g2 = z[lk > thr]
    return -0.691 + 10 * np.log10(g2.mean())

def master(dry_wet):
    x = dry_wet.copy()
    sos = signal.butter(4, 120, 'hp', fs=SR, output='sos')
    x = signal.sosfilt(sos, x, axis=0)
    x = high_shelf(x, 9000, -4.0)
    gain = 1.0
    ceil = 0.89
    for it in range(14):
        y, gr = softlimit(x * gain, ceil)
        n = np.arange(NS) / SR
        fin = np.clip(n / 0.005, 0, 1); fin = 0.5 - 0.5 * np.cos(np.pi * fin)       # 5 ms fade-in
        fo = np.clip((DUR - 0.03 - n) / 0.38, 0, 1); fo = 0.5 - 0.5 * np.cos(np.pi * fo)   # smooth fade to silence
        y = y * (fin * fo)[:, None]
        y[-int(0.03 * SR):] = 0.0
        I, tp_ff = lufs_ffmpeg(y)
        tp = true_peak_db(y)
        if abs(I - P['TARGET_LUFS']) < 0.08 and P['TP'] - 0.12 <= tp <= P['TP'] - 0.02:
            break
        gain *= 10 ** ((P['TARGET_LUFS'] - I) * 0.9 / 20)
        ceil = min(0.97, ceil * 10 ** ((P['TP'] - 0.06 - tp) / 20))
    return y, dict(gain=gain, ceil=ceil, iters=it + 1, max_gr_db=float(-20 * np.log10(gr.min())),
                   mean_gr_db_hold=float(-20 * np.log10(np.mean(gr[int(.8 * SR):int(3 * SR)]))))

# ================================================================ main synth
def synth():
    ev = simulate_events()
    buses, nev = render_sections(ev)
    ir = make_ir(rng)
    ds, ws = [], []
    for s, b in zip(SECTIONS, buses):
        sos = signal.butter(2, s['lp'], 'lp', fs=SR, output='sos')    # section spectral tilt (distance darkening)
        b = signal.sosfilt(sos, b, axis=0)
        w = reverb_send(b, ir, s['pre'])[:NS]
        d = b[:NS]
        w = w * np.sqrt(np.sum(d ** 2) / (np.sum(w ** 2) + 1e-20))     # wet bus energy-matched to its dry bus
        ds.append(d); ws.append(w)
    Es = np.array([np.sum(d ** 2) for d in ds])
    rel = np.array([s['wet'] for s in SECTIONS])                       # relative wetness: near section drier, far wetter
    m = P['WET'] / (np.sum(rel * Es) / np.sum(Es))
    wm = np.clip(rel * m, 0, 0.9)                                      # wet-knob (amplitude) per section; energy-weighted mean == WET (25 %)
    dry = sum((1 - a) * d for a, d in zip(wm, ds))                     # out = (1-a)*dry + a*wet_normalised
    wet = sum(a * w for a, w in zip(wm, ws))
    wet_sec = [dict(name=s['name'], wet_knob=float(a), events=int(len(e['t']))) for s, a, e in zip(SECTIONS, wm, ev)]
    mix = dry + wet
    e_dry = float(np.sum(dry ** 2)); e_wet = float(np.sum(wet ** 2))
    return mix, dict(events=nev, sections=wet_sec, wet_energy_fraction=e_wet / (e_wet + e_dry), ev=ev)

# ================================================================ 5. QA
def to_db(v): return 20 * np.log10(np.maximum(v, 1e-12))

def spectrogram_png(y, path, rms_info):
    from PIL import Image, ImageDraw, ImageFont
    mono = y.mean(axis=1)
    f, t, S = signal.spectrogram(mono, SR, nperseg=1024, noverlap=896, window='hann', mode='psd')
    S = 10 * np.log10(S + 1e-14)
    fmax = 12000
    m = f <= fmax
    S = S[m]; f = f[m]
    vmax = S.max(); vmin = vmax - 80
    Z = np.clip((S - vmin) / (vmax - vmin), 0, 1)[::-1]
    anchors = [(0, (0, 0, 20)), (0.2, (40, 10, 90)), (0.4, (130, 30, 110)), (0.6, (220, 70, 70)), (0.8, (250, 170, 50)), (1, (255, 250, 200))]
    xs = [a[0] for a in anchors]
    cm = np.stack([np.interp(Z, xs, [a[1][c] for a in anchors]) for c in range(3)], axis=-1).astype(np.uint8)
    W, H = 1600, 640
    img = Image.fromarray(cm).resize((W, H), Image.BILINEAR)
    ml, mt, mr, mb = 70, 30, 20, 40
    gh = 200
    canvas = Image.new('RGB', (ml + W + mr, mt + H + 50 + gh + mb), (14, 14, 18))
    canvas.paste(img, (ml, mt))
    d = ImageDraw.Draw(canvas)
    try: font = ImageFont.load_default(size=15)
    except Exception: font = ImageFont.load_default()
    d.text((ml, 6), 'mt_win (B, granular applause) - spectrogram 0-12 kHz, 80 dB range', fill=(230, 230, 230), font=font)
    for hz in range(0, fmax + 1, 2000):
        yy = mt + H - int(hz / fmax * H)
        d.line([(ml - 5, yy), (ml, yy)], fill=(200, 200, 200)); d.text((6, yy - 8), f'{hz/1000:g}k', fill=(200, 200, 200), font=font)
    for sec in np.arange(0, DUR + 0.01, 0.5):
        xx = ml + int(sec / DUR * W)
        d.line([(xx, mt + H), (xx, mt + H + 5)], fill=(200, 200, 200))
        d.text((xx - 10, mt + H + 7), f'{sec:g}s', fill=(200, 200, 200), font=font)
    win, hop = int(0.05 * SR), int(0.01 * SR)
    idx = np.arange(0, NS - win, hop)
    r = np.array([np.sqrt(np.mean(mono[i:i + win] ** 2)) for i in idx])
    rdb = to_db(r)
    top = mt + H + 50
    lo, hi = -70.0, 0.0
    d.rectangle([ml, top, ml + W, top + gh], outline=(80, 80, 90))
    pts = [(ml + int((i / SR + 0.025) / DUR * W), top + gh - int((np.clip(v, lo, hi) - lo) / (hi - lo) * gh)) for i, v in zip(idx, rdb)]
    d.line(pts, fill=(250, 190, 60), width=2)
    for lvl, col, lab in [(rms_info['median'], (90, 200, 120), 'median (hold)'), (rms_info['p10'], (230, 90, 90), 'P10 (hold)')]:
        yy = top + gh - int((lvl - lo) / (hi - lo) * gh)
        d.line([(ml, yy), (ml + W, yy)], fill=col)
        d.text((ml + W - 190, yy - 18), f'{lab} {lvl:.1f} dB', fill=col, font=font)
    d.text((ml, top - 20), '50 ms RMS (dBFS), 10 ms hop', fill=(220, 220, 220), font=font)
    for db_ in range(-60, 1, 20):
        yy = top + gh - int((db_ - lo) / (hi - lo) * gh)
        d.text((8, yy - 8), f'{db_}', fill=(160, 160, 160), font=font)
    canvas.save(path)

def qa(y16):
    L = {}
    x = y16.astype(np.float64) / 32768
    mono = x.mean(axis=1)
    L['duration_s'] = len(x) / SR
    L['clipped_samples(|x|>=32767)'] = int(np.sum(np.abs(y16) >= 32767))
    L['sample_peak_dBFS'] = float(to_db(np.max(np.abs(x))))
    L['true_peak_dBFS(4x os)'] = float(true_peak_db(x))
    I, tpff = lufs_ffmpeg(x)
    L['LUFS_integrated_ffmpeg_ebur128'] = I
    L['true_peak_dBFS_ffmpeg'] = tpff
    L['LUFS_integrated_own_K-weight'] = float(kweight_lufs(x))
    n20 = int(0.02 * SR)
    L['first_20ms_peak_dBFS'] = float(to_db(np.max(np.abs(x[:n20]))))
    L['last_20ms_peak_dBFS'] = float(to_db(np.max(np.abs(x[-n20:]))))
    L['last_20ms_all_zero'] = bool(np.all(y16[-n20:] == 0))
    win = int(0.05 * SR)
    hold = (int(0.8 * SR), int(3.0 * SR))
    info = None
    for hop_name, hop in (('hop50ms', win), ('hop10ms', int(0.01 * SR))):
        idx = np.arange(hold[0], hold[1] - win, hop)
        r = to_db(np.array([np.sqrt(np.mean(mono[i:i + win] ** 2)) for i in idx]))
        L[f'rms50_{hop_name}_median_dB'] = float(np.median(r))
        L[f'rms50_{hop_name}_P10_dB'] = float(np.percentile(r, 10))
        L[f'rms50_{hop_name}_median_minus_P10_dB'] = float(np.median(r) - np.percentile(r, 10))
        L[f'rms50_{hop_name}_P90_minus_P10_dB'] = float(np.percentile(r, 90) - np.percentile(r, 10))
        if hop_name == 'hop10ms':
            info = dict(median=float(np.median(r)), p10=float(np.percentile(r, 10)))
    env = []
    for s0 in np.arange(0, DUR - 0.2, 0.25):
        seg = mono[int(s0 * SR):int((s0 + 0.25) * SR)]
        env.append(round(float(to_db(np.sqrt(np.mean(seg ** 2)))), 1))
    L['rms_per_0.25s_dB'] = env
    blk = [to_db(np.sqrt(np.mean(mono[int(a * SR):int((a + 0.1) * SR)] ** 2))) for a in np.arange(0.2, 0.9, 0.1)]
    L['swell_rms_per_0.1s_from_0.2s_dB'] = [round(float(v), 1) for v in blk]
    L['swell_max_drop_between_0.1s_blocks_dB'] = float(-min(np.diff(blk)))
    L['rms_first_0.25s_minus_hold_median_dB'] = float(to_db(np.sqrt(np.mean(mono[:int(0.25 * SR)] ** 2))) - L['rms50_hop10ms_median_dB'])
    idx = np.arange(0, int(1.5 * SR), int(0.01 * SR))
    rr = to_db(np.array([np.sqrt(np.mean(mono[i:i + win] ** 2)) for i in idx]))
    med = L['rms50_hop10ms_median_dB']
    rs = np.convolve(rr, np.ones(10) / 10, mode='same')
    L['swell_time_to_within_4dB_of_hold_median_s'] = float(idx[np.argmax(rs > med - 4)] / SR)
    sp = np.abs(np.fft.rfft(mono * np.hanning(len(mono)))) ** 2
    fr = np.fft.rfftfreq(len(mono), 1 / SR)
    L['spectral_centroid_whole_Hz'] = float((sp * fr).sum() / sp.sum())
    f, t, Z = signal.stft(mono, SR, nperseg=2048, noverlap=1536)
    P2 = np.abs(Z) ** 2
    cs = (P2 * f[:, None]).sum(0) / (P2.sum(0) + 1e-20)
    th = (t > 0.8) & (t < 3.0)
    L['spectral_centroid_hold_mean_Hz'] = float(np.mean(cs[th]))
    L['spectral_centroid_hold_min_max_Hz'] = [float(cs[th].min()), float(cs[th].max())]
    l, r_ = x[:, 0], x[:, 1]
    L['stereo_correlation_whole'] = float(np.corrcoef(l, r_)[0, 1])
    L['stereo_correlation_hold'] = float(np.corrcoef(l[hold[0]:hold[1]], r_[hold[0]:hold[1]])[0, 1])
    L['S_over_M_dB(side vs mid rms)'] = float(to_db(np.sqrt(np.mean((l - r_) ** 2))) - to_db(np.sqrt(np.mean((l + r_) ** 2))))
    f2, t2, Z2 = signal.stft(mono, SR, nperseg=1024, noverlap=768)
    P3 = np.abs(Z2) ** 2
    th2 = (t2 > 0.8) & (t2 < 3.0)
    bands = [(500, 800), (800, 1250), (1250, 2000), (2000, 3150), (3150, 5000)]
    bd = {}
    for lo_, hi_ in bands:
        m = (f2 >= lo_) & (f2 < hi_)
        lv = to_db(np.sqrt(P3[m][:, th2].mean(0)))
        bd[f'{lo_}-{hi_}Hz'] = round(float(np.median(lv) - np.percentile(lv, 10)), 1)
    L['band_median_minus_P10_dB(hold)'] = bd
    ltas = to_db(np.sqrt(P3[:, th2].mean(1)))
    mx = 0.0
    for k in range(len(f2)):
        if 300 < f2[k] < 6000:
            nb = (f2 > f2[k] / 1.26) & (f2 < f2[k] * 1.26)
            mx = max(mx, ltas[k] - np.median(ltas[nb]))
    L['max_narrowband_bump_vs_local_median_dB(300-6k)'] = float(mx)
    sos = signal.butter(4, 800, 'hp', fs=SR, output='sos')
    hp = signal.sosfilt(sos, mono)
    e = np.convolve(np.abs(hp), np.ones(int(0.002 * SR)) / int(0.002 * SR), mode='same')
    pk, _ = signal.find_peaks(e[hold[0]:hold[1]], height=np.percentile(e[hold[0]:hold[1]], 70), distance=int(0.008 * SR))
    L['transient_peaks_per_s_in_hold(>P70 env, 8ms apart)'] = float(len(pk) / ((hold[1] - hold[0]) / SR))
    seg = [to_db(np.sqrt(np.mean(mono[int(a * SR):int((a + 0.1) * SR)] ** 2))) for a in np.arange(3.1, 4.4, 0.1)]
    L['tail_rms_per_0.1s_from_3.1s_dB'] = [round(float(v), 1) for v in seg]
    L['tail_max_rise_between_0.1s_blocks_dB(single claps bump this)'] = float(max(np.diff(seg)))
    seg = [to_db(np.sqrt(np.mean(mono[int(a * SR):int((a + 0.25) * SR)] ** 2))) for a in np.arange(3.0, 4.3, 0.25)]
    L['tail_rms_per_0.25s_from_3.0s_dB'] = [round(float(v), 1) for v in seg]
    L['tail_max_rise_between_0.25s_blocks_dB'] = float(max(np.diff(seg)))
    return L, info

NOTES = """\
Method: 40 synthetic clap grains (15 flat-slap, 15 cupped, 10 fingertip-tick; 2-3 damped noise resonances each,
Q 3-8, decay 4-30 ms, 0.2-0.6 ms attack, 1.2-2.6 ms pre-echo, peak-normalised) -> 30 clappers in 3 sections
(left/right = far, darker, wetter, quieter; centre = near, bright, driest, loudest). Each clapper is a phase oscillator
(~3 Hz, own rate) pulled toward a drifting crowd beat with its own susceptibility and a slowly wandering coupling,
plus per-clap jitter and a few Poisson stragglers. Sync is deliberately faded in after 0.15 s and dissolved after 3.1 s so
the swell and fade are random claps, not a rhythm. Every clap: random grain, pitch 0.85-1.25, polarity, lognormal gain, pan.
Swell: clappers join over 0.03-0.48 s AND clap events are thinned by the density curve (0 -> 1 in 0.6 s); fade: clappers
stop between 2.95 and 4.25 s, events are dropped by (1-u)^1.35 density AND get quieter (density^0.85), then a master
raised-cosine fade (last 0.38 s) ends in exact digital zero from 4.47 s.
Room: synthetic stereo IR, RT60 1.0 s (lows 1.15 s, highs >6 kHz damped, RT 0.35 s), 30 smeared early reflections 4-65 ms,
diffuse tail starts at 12 ms with smooth onset, per-section pre-delay 4-17 ms.
WET: implemented as a 25 % dry/wet MIX KNOB (out = (1-a)*dry + a*wet, wet bus level-matched to dry bus; per-section a:
near 0.14, far 0.35, energy-weighted average 0.25). In energy terms that is ~11 % wet energy (about -9.5 dB under dry).
A literal 25 % wet ENERGY share fills the gaps between claps and caps the dip depth at about 4 dB (measured), which
contradicts the 6 dB dip requirement, so the knob reading was used.
Event density: the brief says both 8-16 claps/s per section and 'several thousand grains'; those are incompatible for a
4.5 s file (that is ~150 events). This version has ~300 grain events (~100 per second in the hold, ~30 per section per
second). Denser crowds were tried (up to ~480 events) but the 50 ms RMS dips then fall to 3-4 dB (fails the requirement).
Loudness: BS.1770 integrated loudness measured with ffmpeg ebur128 (and a separate own K-weighting implementation).
Limiter barely works (max gain reduction ~1.5 dB, ~0.05 dB average in the hold), so the sound is not squashed; the
true peak lands below -1.0 dBFS because -16 LUFS is reached before the ceiling is.
Seed choice: dip depth varies by about +-2 dB between random seeds; seed 2 was selected out of 16 after a scan (all
parameters printed above). Re-running synth_B.py is deterministic.
NOT verifiable without ears: whether it sounds like a real crowd, whether the ~3 Hz beat is too audible, grain realism.
"""

def main():
    mix, info = synth()
    y, mi = master(mix)
    y16 = np.clip(np.round(y * 32767), -32768, 32767).astype('<i2')
    wavp = os.path.join(OUT, 'mt_win.wav')
    with wave.open(wavp, 'wb') as w:
        w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR); w.writeframes(y16.tobytes())
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', wavp, '-c:a', 'libmp3lame', '-b:a', '128k', '-ac', '2',
                    os.path.join(OUT, 'mt_win.mp3')], check=True)
    L, rinfo = qa(y16)
    # MP3 round-trip check (decode the 128 kbps file, measure again)
    dec = subprocess.run(['ffmpeg', '-v', 'error', '-i', os.path.join(OUT, 'mt_win.mp3'), '-f', 'f32le', '-ac', '2', '-ar', str(SR), '-'],
                         capture_output=True).stdout
    xm = np.frombuffer(dec, dtype='<f4').reshape(-1, 2).astype(np.float64)
    Im, tpm = lufs_ffmpeg(xm)
    mp3chk = dict(decoded_samples=int(len(xm)), decoded_duration_s=len(xm) / SR, peak_dBFS=float(to_db(np.max(np.abs(xm)))),
                  true_peak_dBFS=float(true_peak_db(xm)), LUFS=Im, samples_over_0dBFS=int(np.sum(np.abs(xm) >= 1.0)))
    spectrogram_png(y16.astype(float) / 32768, os.path.join(OUT, 'spectrogram.png'), rinfo)
    ev = info['ev']
    allt = np.concatenate([e['t'] for e in ev])
    rep = dict(seed=SEED, params={k: v for k, v in P.items()}, grain_library=len(LIB),
               grain_kinds={k: int(v.size) for k, v in KIND_IDX.items()},
               grain_events_total=int(info['events']),
               events_per_section={s['name']: int(len(e['t'])) for s, e in zip(SECTIONS, ev)},
               events_per_second_total_in_hold=float(np.sum((allt > 0.8) & (allt < 3.0)) / 2.2),
               events_per_second_per_section_in_hold={s['name']: float(np.sum((e['t'] > 0.8) & (e['t'] < 3.0)) / 2.2) for s, e in zip(SECTIONS, ev)},
               wet_energy_fraction_resulting=info['wet_energy_fraction'], sections=info['sections'], master=mi, qa=L, mp3_roundtrip=mp3chk)
    chk = {
        'P10 at least 6 dB under median (hop10ms)': L['rms50_hop10ms_median_minus_P10_dB'] >= 6,
        'P10 at least 6 dB under median (hop50ms)': L['rms50_hop50ms_median_minus_P10_dB'] >= 6,
        'zero clipped samples': L['clipped_samples(|x|>=32767)'] == 0,
        'true peak <= -1.0 dBFS': L['true_peak_dBFS(4x os)'] <= -1.0 and (L['true_peak_dBFS_ffmpeg'] is None or L['true_peak_dBFS_ffmpeg'] <= -0.99),
        'LUFS -16 +/- 0.5': abs(L['LUFS_integrated_ffmpeg_ebur128'] + 16) <= 0.5,
        'first 20 ms near silence (< -60 dBFS)': L['first_20ms_peak_dBFS'] < -60,
        'last 20 ms digital silence': L['last_20ms_all_zero'],
        'centroid 1.5-3 kHz (whole)': 1500 <= L['spectral_centroid_whole_Hz'] <= 3000,
        'centroid 1.5-3 kHz (hold mean)': 1500 <= L['spectral_centroid_hold_mean_Hz'] <= 3000,
        'stereo corr 0.3-0.8': 0.3 <= L['stereo_correlation_whole'] <= 0.8,
        'no tonal/steady line (bump < 6 dB)': L['max_narrowband_bump_vs_local_median_dB(300-6k)'] < 6,
        'every 500-5k band dips >= 4 dB (no steady hiss)': all(v >= 4 for v in L['band_median_minus_P10_dB(hold)'].values()),
        'swell: reaches hold level (within 4 dB) in 0.35-0.8 s': 0.35 <= L['swell_time_to_within_4dB_of_hold_median_s'] <= 0.8,
        'swell: no collapse between 0.1 s blocks (< 6 dB drop)': L['swell_max_drop_between_0.1s_blocks_dB'] < 6,
        'tail 0.25 s blocks never rise > 2.0 dB': L['tail_max_rise_between_0.25s_blocks_dB'] < 2.0,
    }
    rep['checks'] = chk
    rep['all_pass'] = all(chk.values())
    with open(os.path.join(OUT, 'report.txt'), 'w') as f:
        f.write('mt_win (design B: granular applause)  -  QA report\n' + '=' * 60 + '\n')
        f.write(NOTES + '\n' + '=' * 60 + '\n')
        f.write(json.dumps(rep, indent=1, default=float))
        f.write('\n')
    print(json.dumps(rep, indent=1, default=float))

if __name__ == '__main__':
    main()
