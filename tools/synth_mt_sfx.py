"""
Matatu sounds made by OUR OWN synthesis (numpy / scipy / ffmpeg only; NO recording is cut, looped or re-encoded), tuned by measurement on the owner's reference screen recording
(Matatu_Dec_2026 clip: the cut at 6.2 s and the win cheer at 8.3 s of the recording).
  mt_sword  the cut (0.76 s, stereo like the reference): a noise swell, the thump (sub-bass pulse, 250-350 Hz body, a falling sweep) and the steel ring-out (partials 2205 / 2605 / 3209 / 4043 Hz ...)
  mt_win    the "congratulations" crowd (4.5 s, mono like the reference): 64 hand claps placed at the measured times and levels, a diffuse crowd bed, a few voice glides
  mt_lose   a lost game: a crowd "aaw" that slides down about 3 semitones (about 1.5 s)            (older recipe, only written with --all)
  mt_ask    the Ace: a wobbling tone (330 Hz up to 930, down to 385, up to 1650) + click (0.25 s)   (older recipe, only written with --all)
  mt_two    a played 2: a dive from 1750 Hz to 380, a bounce to 880 and a card snap (0.3 s)         (older recipe, only written with --all)
usage: python3 tools/synth_mt_sfx.py [outdir] [--all]   writes mt_sword.mp3 and mt_win.mp3 (96 kbps, 44.1 kHz) and prints their levels; --all also rewrites mt_lose / mt_ask / mt_two (ask and two come out byte-identical; lose is a fresh random draw of the same recipe, because it used to follow the old sword in the same random stream).
How the numbers below were obtained (reference 48 kHz, band-limited at 5.4 kHz, digital silence between sounds): band envelopes (STFT, 20-64 ms), noise-band levels fitted by analysis-by-synthesis
(render, measure, correct, 5 rounds, then straight-line simplification), partial tracks and decay slopes from long FFTs, clap onsets from a fast/slow envelope ratio above 1 kHz,
a static 21-point EQ so the long-term spectrum of the crowd matches within about 1 dB. The tables are measured parameters (levels, times, frequencies), not audio.
Loudness policy: both files peak below -3 dBFS after the mp3 round trip. The win is placed 9.1 dB (BS.1770 K-weighted event power) under the sword, as in the reference
(sword -30.3, win -39.4, play -42.7 dB; the recording's other sounds are not changed here). VOL below mirrors MT_SFX_VOL in tools/mt_port.js (sword .95, win .9).
"""

import numpy as np, scipy.signal as sg, scipy.io.wavfile as w
SR=44100; rng=np.random.default_rng(7)
VOL=dict(mt_sword=.95, mt_win=.9)   # = MT_SFX_VOL in tools/mt_port.js; used only for the sword/win loudness balance
WIN_UNDER_SWORD_DB=-9.07            # reference: K-weighted event power of the win minus that of the sword
def db(x): return 10**(x/20)
# ---------------------------------------------------------------- measured recipes (tables)
# SWORD (the cut). Time t is seconds from the first sound.  SW_ENV = noise-band level (dB, band RMS) as straight-line breakpoints; tones = sine partials; ring = the steel-bar partials.
SW_DUR = 0.76
SW_BANDS = [(60,100), (100,150), (150,230), (230,300), (300,390), (390,520), (520,800), (800,1200), (1200,1800), (1800,2500), (2500,3400), (3400,4300), (4300,5400)]
SW_ENV = [
    [(0,-31),(0.03,-51),(0.085,-70.7),(0.11,-67.8),(0.14,-57),(0.165,-41.6),(0.18,-38.3),(0.225,-52.2),(0.27,-48.9),(0.32,-62.3),(0.35,-57.8),(0.42,-61.4),(0.47,-73.6),(0.565,-75.2),(0.635,-86.5),(0.67,-77),(0.705,-87.2),(0.74,-107.4),(0.755,-109.8)],  # 60-100 Hz
    [(0,-49.9),(0.035,-67),(0.095,-72.5),(0.145,-64.4),(0.18,-43.7),(0.195,-40.6),(0.23,-62.8),(0.26,-67.7),(0.295,-93.3),(0.335,-103.3),(0.36,-101.6),(0.385,-88.7),(0.42,-97.5),(0.465,-80.2),(0.51,-85.9),(0.555,-102.8),(0.605,-85.7),(0.635,-91.7),(0.675,-87.1),(0.7,-93),(0.73,-107.6),(0.755,-110)],  # 100-150 Hz
    [(0,-78.9),(0.035,-71.5),(0.065,-71.2),(0.105,-52.1),(0.14,-56.8),(0.17,-39.8),(0.185,-36.4),(0.215,-46.7),(0.29,-58.6),(0.325,-56.4),(0.375,-66.9),(0.445,-65.1),(0.49,-85.2),(0.53,-78.3),(0.56,-83.4),(0.595,-76.3),(0.63,-89.8),(0.69,-84.5),(0.705,-88.9),(0.735,-107),(0.755,-109.9)],  # 150-230 Hz
    [(0,-64.7),(0.025,-68.1),(0.06,-65.4),(0.1,-41.7),(0.14,-48.7),(0.175,-36),(0.28,-53.4),(0.315,-53.5),(0.38,-68.5),(0.42,-64.5),(0.455,-74.2),(0.485,-89.6),(0.52,-83),(0.55,-86.2),(0.59,-98.2),(0.675,-101.7),(0.71,-93.8),(0.74,-107.6),(0.755,-109.8)],  # 230-300 Hz
    [(0,-69.5),(0.025,-77.4),(0.045,-76.6),(0.07,-65),(0.1,-43.2),(0.15,-32.2),(0.185,-43.3),(0.225,-40),(0.27,-52.8),(0.3,-50.8),(0.33,-56.3),(0.37,-48.8),(0.405,-61.3),(0.47,-69.9),(0.52,-62.3),(0.625,-76.9),(0.665,-76.8),(0.71,-83.7),(0.74,-104.8),(0.755,-109.4)],  # 300-390 Hz
    [(0,-96.9),(0.055,-70),(0.1,-85),(0.11,-78.8),(0.135,-49.1),(0.145,-44.8),(0.18,-61.9),(0.21,-57.2),(0.265,-58.3),(0.31,-72.7),(0.385,-84.6),(0.42,-75.9),(0.53,-83.7),(0.585,-82.2),(0.68,-93.4),(0.73,-109.5),(0.755,-112)],  # 390-520 Hz
    [(0,-84.6),(0.035,-69.6),(0.075,-70.9),(0.12,-48.1),(0.205,-45.9),(0.295,-59.8),(0.415,-68.4),(0.45,-65.7),(0.515,-69.7),(0.565,-78),(0.615,-78.3),(0.7,-87.2),(0.735,-107.6),(0.755,-111.8)],  # 520-800 Hz
    [(0,-73.4),(0.095,-63.5),(0.14,-44.2),(0.16,-41.8),(0.245,-47.5),(0.3,-60.8),(0.365,-60.8),(0.395,-66.7),(0.7,-85.9),(0.715,-91.4),(0.74,-108.9),(0.755,-111.7)],  # 800-1200 Hz
    [(0,-65.8),(0.075,-60),(0.115,-51.4),(0.145,-37.5),(0.185,-36.9),(0.32,-57.8),(0.45,-63.2),(0.545,-73.8),(0.665,-77.3),(0.705,-84.7),(0.74,-108.1),(0.755,-111.6)],  # 1200-1800 Hz
    [(0,-77.5),(0.03,-63.7),(0.07,-64.6),(0.1,-53.1),(0.14,-45),(0.24,-44.1),(0.285,-53.2),(0.415,-65.7),(0.555,-70.5),(0.64,-82.3),(0.69,-83.8),(0.705,-88.5),(0.735,-108.3),(0.755,-111.9)],  # 1800-2500 Hz
    [(0,-65.9),(0.05,-57.6),(0.11,-56.8),(0.155,-43.2),(0.205,-48),(0.25,-43.2),(0.33,-54.7),(0.625,-69.2),(0.665,-78.1),(0.72,-109.9),(0.755,-112)],  # 2500-3400 Hz
    [(0,-71.9),(0.04,-61),(0.1,-61),(0.145,-48),(0.23,-53.2),(0.285,-51.5),(0.475,-65.7),(0.555,-81.2),(0.66,-90.2),(0.72,-110.2),(0.755,-112)],  # 3400-4300 Hz
    [(0,-101.5),(0.14,-77.3),(0.18,-81.2),(0.205,-71.5),(0.265,-60),(0.39,-65.5),(0.475,-77.5),(0.555,-80.9),(0.61,-95),(0.7,-96.9),(0.735,-110.4),(0.755,-112)],  # 4300-5400 Hz
]
SW_RHO = [(0.7,0.89), (0.18,0.77), (0.82,0.89), (0.92,0.67), (0.91,0.72), (0.86,0.93), (0.93,0.95), (0.98,0.98), (0.99,0.99), (0.99,0.98), (0.98,0.8), (0.95,0.64), (0.93,0.5)]   # L/R correlation of each band, early / late
SW_GL = [1.09, 0.88, 0.49, 1.02, 0.79, 0.84, 0.96, 1, 1.01, 0.98, 1, 0.99, 1]
SW_GR = [0.9, 1.11, 1.33, 0.98, 1.17, 1.14, 1.04, 1, 0.99, 1.02, 1, 1.01, 1]
SW_TONES = [   # f = Hz track, a = dB peak amplitude track, gl/gr = channel gains, phi = L-R phase
    dict(name='body350', gl=0.8, gr=1, phi=0.7,
         f=[(0.085,246),(0.105,246),(0.115,270),(0.125,305),(0.135,346),(0.15,350),(0.21,350),(0.26,338),(0.34,334)],
         a=[(0.085,-43.5),(0.145,-29.2),(0.185,-41.4),(0.215,-36.5),(0.235,-37.9),(0.265,-49.4),(0.315,-54.7),(0.335,-65.3)]),
    dict(name='thump_sweep', gl=0.45, gr=1, phi=0.9,
         f=[(0.14,350),(0.155,346),(0.165,275),(0.175,223),(0.185,188),(0.195,164),(0.205,117),(0.215,82),(0.225,60)],
         a=[(0.14,-27.4),(0.18,-28),(0.22,-47.3)]),
    dict(name='body246', gl=0.8, gr=1, phi=0.7,
         f=[(0.085,246),(0.115,246),(0.155,240),(0.2,246),(0.26,258),(0.32,230)],
         a=[(0.085,-43.5),(0.115,-39),(0.135,-47.3),(0.145,-47),(0.165,-32.6),(0.175,-29.6),(0.205,-42.6),(0.315,-55.6)]),
    dict(name='sub26', gl=1, gr=1, phi=0.3,
         f=[(0.1,26),(0.3,26)],
         a=[(0.1,-59.9),(0.13,-51.3),(0.16,-32.3),(0.18,-29.3),(0.2,-35.2),(0.24,-58.9),(0.29,-55.3)]),
]
SW_RING = [   # (Hz, dB peak at 0.3 s, dB/s slope, start s, gl, gr, L-R phase)
    (2205,-70.7,-58.5,0.17,1,1,0.4),
    (2605,-56.3,-38.8,0.17,1,1,0.4),
    (2628,-58.2,-38.7,0.17,1,1,0.4),
    (2971,-64.8,-60.5,0.17,1,1,0.8),
    (3051,-54,-77.5,0.17,1,1,0.8),
    (3082,-53.4,-90,0.17,1,1,0.8),
    (3207,-52.8,-41.8,0.17,1,1,0.8),
    (3229,-52.8,-59.4,0.17,1,1,0.8),
    (3280,-56.8,-80.7,0.17,1,1,0.8),
    (3342,-66.5,-58.3,0.17,1,1,0.8),
    (3445,-59,-62.1,0.17,1,1,1),
    (4008,-63.1,-59.3,0.17,1,1,1),
    (4043,-57.8,-61.8,0.17,1,1,1),
    (4178,-59.8,-90,0.17,1,1,1),
    (4254,-60,-95,0.17,1,1,1),
]
SW_RING_CAP = -50; SW_RING_RISE = 0.04

# WIN (congratulations crowd): hand claps at measured times (s, peak dB, centroid Hz) + a diffuse crowd bed + voice glides + a static EQ.
WN_DUR = 4.534
WN_CLAPS = [
    (0.024,-26.2,1742), (0.172,-36.6,1301), (0.211,-21.2,1236), (0.402,-20.4,1125), (0.474,-32.5,1411), (0.594,-30,1204),
    (0.686,-32.7,1236), (0.786,-22.8,1534), (0.897,-24.5,1848), (0.972,-24.3,1392), (0.984,-23.9,1428), (1.094,-24,1601),
    (1.164,-24.2,1352), (1.184,-20.8,1349), (1.295,-27,1165), (1.389,-23.5,1303), (1.449,-30.2,1394), (1.491,-30.1,1056),
    (1.597,-20.5,1367), (1.694,-28.1,1345), (1.764,-30,1765), (1.789,-23.8,1536), (1.815,-24.3,1136), (1.884,-24.2,1463),
    (1.899,-22.6,1341), (1.987,-24.5,1451), (2.042,-27.6,1338), (2.11,-27.4,1429), (2.13,-23.4,1602), (2.209,-30.3,1842),
    (2.236,-28.6,1529), (2.263,-29.4,1369), (2.289,-29.5,1155), (2.326,-29.2,1574), (2.441,-27.1,1343), (2.472,-24.7,1245),
    (2.55,-28,1316), (2.628,-29,1831), (2.686,-24.5,1857), (2.767,-27,1755), (2.811,-26.7,1029), (2.909,-31,1356),
    (2.925,-22.7,1451), (3.074,-33.6,968), (3.136,-29.8,1248), (3.196,-28.1,1717), (3.326,-35.7,1644), (3.35,-24.5,2056),
    (3.429,-23.3,1454), (3.54,-41.2,1498), (3.575,-31.4,922), (3.632,-43.1,1557), (3.66,-32,1243), (3.672,-25.1,1371),
    (3.721,-29.1,1521), (3.767,-27.8,1513), (3.892,-35.7,1234), (3.914,-23.4,1305), (4.062,-33,1554), (4.087,-32,1618),
    (4.137,-38.3,985), (4.335,-54.8,1151), (4.395,-37.9,1928), (4.423,-36.6,1866),
]
WN_BANDS = [(80,200), (200,400), (400,700), (700,1000), (1000,1400), (1400,1900), (1900,2600), (2600,3500), (3500,4500), (4500,5500)]
WN_BED = [   # crowd-bed level curve (dB, band RMS) per band
    [(0,-58.1),(0.15,-98.4),(0.2,-105.9),(0.3,-109.8),(0.45,-105.6),(0.65,-74.3),(0.8,-68.6),(1.1,-65.8),(1.35,-77.7),(1.65,-67.6),(1.9,-78),(2.1,-69.7),(2.45,-79.6),(2.6,-75.9),(2.65,-77.5),(2.8,-98.8),(2.85,-99.9),(3.1,-77.2),(3.2,-71.9),(3.45,-75.2),(3.6,-82.4),(3.95,-86.6),(4.05,-91.7),(4.4,-82.7)],  # 80-200 Hz
    [(0,-53.8),(0.15,-61),(0.5,-54.9),(0.65,-59),(1.1,-60.9),(1.9,-53),(2.5,-65.3),(3.05,-56.7),(3.2,-61.1),(3.4,-59.2),(3.6,-67.7),(3.85,-65.7),(4.25,-78.1),(4.4,-73.6)],  # 200-400 Hz
    [(0,-50.8),(0.1,-59.6),(0.15,-59.8),(0.95,-51.8),(1.9,-56.7),(2.1,-52.1),(2.35,-57.7),(2.5,-52.2),(2.85,-61.3),(3.05,-55.9),(3.25,-63),(3.4,-61),(3.6,-72.3),(3.8,-58.4),(3.95,-65.8),(4.1,-62.3),(4.3,-76.3),(4.4,-71.2)],  # 400-700 Hz
    [(0,-43),(0.1,-55.6),(0.35,-59.8),(0.55,-53.4),(0.9,-58.4),(1.2,-51.2),(1.35,-54.3),(1.5,-51.5),(1.7,-56.6),(2.05,-56.7),(2.3,-69.9),(2.45,-56.9),(2.6,-59.8),(2.7,-54.5),(2.85,-63.2),(3.15,-57),(3.25,-62.7),(3.45,-59.1),(3.6,-65.4),(3.75,-57),(3.8,-60.1),(3.95,-89.3),(4,-87.9),(4.1,-70.8),(4.15,-71),(4.25,-83.7),(4.3,-82.2),(4.4,-67.6)],  # 700-1000 Hz
    [(0,-44.8),(0.1,-56.2),(0.25,-52.1),(0.45,-62),(0.75,-58.8),(0.95,-64.7),(1.05,-62.7),(1.2,-49.6),(1.4,-56.8),(1.6,-51.7),(1.8,-57.5),(2.05,-53.6),(2.3,-75.5),(2.4,-72.8),(2.65,-54.2),(2.7,-56.2),(2.8,-69.4),(2.85,-70.9),(2.95,-61),(3.05,-57.2),(3.25,-63.6),(3.45,-62),(3.6,-70.9),(3.9,-68),(4.2,-88.1),(4.3,-82.6),(4.4,-67.1)],  # 1000-1400 Hz
    [(0,-71.5),(0.35,-54.7),(0.55,-61.5),(0.75,-59.4),(1,-62.5),(1.25,-55.9),(1.45,-57.6),(1.55,-54.5),(1.7,-66.5),(2,-78.8),(2.2,-56),(2.25,-56.3),(2.4,-73.1),(2.5,-74.6),(2.7,-68.8),(2.8,-69.7),(3,-53.7),(3.25,-63.9),(3.4,-59),(3.55,-71.9),(3.75,-62.8),(3.85,-66.1),(3.95,-75.8),(4,-76.1),(4.1,-68.3),(4.15,-70.3),(4.25,-83.8),(4.3,-85.6),(4.4,-77.3)],  # 1400-1900 Hz
    [(0,-89.3),(0.15,-65.4),(0.2,-60.9),(0.35,-62.3),(0.85,-54.4),(1.2,-53.7),(1.35,-57.6),(1.5,-51.8),(1.7,-57.4),(1.95,-52.4),(2.2,-54.3),(2.35,-65.2),(2.4,-65.4),(2.65,-54.5),(2.85,-57),(3,-53),(3.25,-67),(3.4,-54.6),(3.6,-63.9),(3.75,-61.5),(3.95,-75.9),(4.1,-67),(4.25,-79.2),(4.3,-79.9),(4.4,-71.4)],  # 1900-2600 Hz
    [(0,-57.9),(0.15,-69.1),(0.4,-56.3),(0.65,-60),(0.9,-53.3),(1.05,-57),(1.2,-53.2),(1.35,-55.9),(1.55,-53.4),(1.85,-62.4),(2,-55.5),(2.15,-60.4),(2.65,-51.6),(2.85,-57.6),(3.25,-61.6),(3.4,-58.4),(3.55,-64),(3.85,-64.7),(4,-75.2),(4.15,-78.3),(4.35,-105.9),(4.4,-108.9)],  # 2600-3500 Hz
    [(0,-57.7),(0.15,-75.6),(0.45,-65),(0.65,-67.4),(0.7,-72.7),(0.85,-99.6),(0.9,-102),(1.15,-73.3),(1.5,-65.4),(1.55,-65.6),(1.7,-85),(1.8,-90.4),(2,-68.3),(2.05,-66.1),(2.45,-68.1),(2.8,-82.6),(2.85,-81.8),(3,-68),(3.2,-73.2),(3.35,-67.1),(3.55,-79.5),(3.7,-75.9),(3.85,-86.6),(4,-83.6),(4.15,-86.7),(4.4,-108.9)],  # 3500-4500 Hz
    [(0,-103.4),(0.1,-105),(0.3,-94.9),(0.45,-102.1),(0.65,-100.6),(0.85,-108.2),(1,-101),(1.2,-76.1),(1.25,-77),(1.4,-92.6),(1.75,-109.6),(2.4,-109.6),(2.6,-99.7),(2.75,-105.8),(2.95,-92.6),(3.2,-108.7),(3.4,-100.9),(3.65,-109.5),(4,-109.9),(4.2,-105),(4.4,-109.6)],  # 4500-5500 Hz
]
WN_TONES = [   # voice glides
    dict(f=[(1.081,1475),(1.096,1469),(1.111,1455),(1.126,1433),(1.141,1411),(1.151,1408)],
         a=[(1.061,-120),(1.081,-53.7),(1.096,-42.2),(1.111,-41),(1.126,-42.8),(1.141,-42.4),(1.151,-45.9),(1.181,-120)]),
    dict(f=[(0.226,1254),(0.241,1252),(0.256,1250),(0.271,1246),(0.286,1224),(0.301,1198),(0.316,1202)],
         a=[(0.206,-120),(0.226,-45.2),(0.241,-42.7),(0.256,-42.1),(0.271,-42.6),(0.286,-45.2),(0.301,-45.6),(0.316,-56.1),(0.346,-120)]),
    dict(f=[(1.256,436),(1.271,443),(1.286,436),(1.301,438),(1.316,437),(1.331,424),(1.346,427),(1.361,424),(1.376,425),(1.381,427)],
         a=[(1.236,-120),(1.256,-44.8),(1.271,-48.7),(1.286,-47.1),(1.301,-44.7),(1.316,-46.3),(1.331,-49.8),(1.346,-49.3),(1.361,-49),(1.376,-49.8),(1.381,-49.3),(1.411,-120)]),
    dict(f=[(0.996,463),(1.011,466),(1.026,468),(1.041,470),(1.056,469),(1.071,470),(1.086,467),(1.106,467),(1.121,470),(1.136,462),(1.151,462),(1.166,462),(1.171,462)],
         a=[(0.976,-120),(0.996,-51.5),(1.011,-48.2),(1.026,-45.6),(1.041,-46.1),(1.056,-48),(1.071,-48.5),(1.086,-47.1),(1.106,-49.5),(1.121,-49),(1.136,-48.9),(1.151,-48),(1.166,-49.4),(1.171,-51.1),(1.201,-120)]),
    dict(f=[(0.906,494),(0.921,491),(0.936,479),(0.951,475),(0.966,468)],
         a=[(0.886,-120),(0.906,-46),(0.921,-49.2),(0.936,-51.8),(0.951,-51),(0.966,-48.2),(0.996,-120)]),
    dict(f=[(0.226,1555),(0.241,1563),(0.256,1561),(0.271,1557),(0.286,1526),(0.301,1485),(0.316,1454),(0.331,1394),(0.346,1344),(0.361,1306),(0.376,1259),(0.381,1245)],
         a=[(0.206,-120),(0.226,-50.3),(0.241,-49.8),(0.256,-49.4),(0.271,-51.7),(0.286,-54.8),(0.301,-52.9),(0.316,-50),(0.331,-48.2),(0.346,-47.6),(0.361,-45.2),(0.376,-50.1),(0.381,-51.6),(0.411,-120)]),
    dict(f=[(1.606,249),(1.621,238),(1.636,234),(1.651,239),(1.666,236),(1.681,243),(1.706,266),(1.721,260),(1.736,248),(1.751,245),(1.766,248),(1.781,234)],
         a=[(1.586,-120),(1.606,-51.6),(1.621,-49.8),(1.636,-51.9),(1.651,-53),(1.666,-53.1),(1.681,-51.2),(1.706,-53.3),(1.721,-56.9),(1.736,-53.8),(1.751,-53.2),(1.766,-54),(1.781,-54.4),(1.811,-120)]),
    dict(f=[(0.271,927),(0.286,921),(0.306,891),(0.321,857),(0.336,831),(0.351,801),(0.366,762),(0.381,740),(0.391,750)],
         a=[(0.251,-120),(0.271,-56.4),(0.286,-51.7),(0.306,-51.1),(0.321,-54.7),(0.336,-52.2),(0.351,-54.1),(0.366,-55.5),(0.381,-51.8),(0.391,-47.6),(0.421,-120)]),
    dict(f=[(2.971,352),(2.986,341),(3.001,338),(3.016,342),(3.031,334),(3.046,317),(3.056,322)],
         a=[(2.951,-120),(2.971,-56.3),(2.986,-53.6),(3.001,-51.1),(3.016,-51.1),(3.031,-52.7),(3.046,-54),(3.056,-55.8),(3.086,-120)]),
    dict(f=[(1.671,710),(1.686,712),(1.701,694),(1.716,682),(1.731,658)],
         a=[(1.651,-120),(1.671,-59.3),(1.686,-52.7),(1.701,-50.3),(1.716,-52.9),(1.731,-52.5),(1.761,-120)]),
    dict(f=[(1.806,240),(1.826,234),(1.841,238),(1.866,243),(1.881,230)],
         a=[(1.786,-120),(1.806,-54.6),(1.826,-50.5),(1.841,-53.9),(1.866,-54.1),(1.881,-52.4),(1.911,-120)]),
]
WN_EQ = [(50,-6.3), (95,-6.3), (116,-0.8), (143,2), (158,2.3), (192,-1.1), (237,-1.8), (321,1.4), (395,0.2), (728,0.8), (1097,-0.2), (1339,1.1), (1826,-2.9), (2018,-3.2), (2465,1.7), (2724,2), (3361,-4.1), (4105,-1.3), (4537,-2.7), (5014,-6.5), (6003,-6.5)]   # static long-term EQ (Hz, dB)
WN_PARAM = dict(tau1=0.0035, tau2=0.035, a2=0.12, bed_mod=0.4, clap_gain=0.9, lp=5300)

def lp(x,fc,order=4): 
    b,a=sg.butter(order,fc/(SR/2)); return sg.lfilter(b,a,x)
def hp(x,fc,order=2):
    b,a=sg.butter(order,fc/(SR/2),'high'); return sg.lfilter(b,a,x)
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

def _pw(bp,t,lo=-200.0):   # breakpoints [(t, dB)] -> linear amplitude curve
    return 10**(np.interp(t,[p[0] for p in bp],[p[1] for p in bp],left=lo,right=lo)/20)
def sword_render(sr=SR, seed=3):
    """stereo (n,2): noise bands with fitted level curves + decorrelated L/R, three low tones + a 26 Hz pulse, 15 ring partials, 5.3 kHz low-pass"""
    n=int(SW_DUR*sr); t=np.arange(n)/sr; r=np.random.default_rng(seed); L=np.zeros(n); R=np.zeros(n)
    def nz(so):
        x=sg.sosfilt(so,r.standard_normal(n)); return x/np.std(x)
    for b,(lo,hi) in enumerate(SW_BANDS):
        so=sg.butter(6,[lo,hi],'band',fs=sr,output='sos'); nc,nl,nr=nz(so),nz(so),nz(so)
        rho=np.interp(t,[0.2,0.3],list(SW_RHO[b])); a,c=np.sqrt(rho),np.sqrt(1-rho)
        env=[(tt,min(v,-85.0) if tt<0.005 else v) for tt,v in SW_ENV[b]]        # starts from silence (the fitted first point is a measurement edge artefact)
        amp=_pw(env,t,-110.0)
        L+=amp*(a*nc+c*nl)*SW_GL[b]; R+=amp*(a*nc+c*nr)*SW_GR[b]
    for tn in SW_TONES:
        ft=np.exp(np.interp(t,[p[0] for p in tn['f']],np.log([p[1] for p in tn['f']])))
        ph=2*np.pi*np.cumsum(ft)/sr; am=_pw(tn['a'],t)
        L+=am*np.sin(ph)*tn['gl']; R+=am*np.sin(ph+tn['phi'])*tn['gr']
    for (f0,a300,slope,t0,gl,gr,phi) in SW_RING:
        am=10**(np.minimum(a300+slope*(t-0.3),SW_RING_CAP)/20)*np.clip((t-t0)/SW_RING_RISE,0,1)*(t>=t0)
        p0=f0%7; L+=am*np.sin(2*np.pi*f0*t+p0)*gl; R+=am*np.sin(2*np.pi*f0*t+p0+phi)*gr
    so=sg.butter(8,5300,'low',fs=sr,output='sos'); y=np.stack([sg.sosfilt(so,L),sg.sosfilt(so,R)],1)
    y*=np.clip(t/0.003,0,1)[:,None]; y[-int(0.01*sr):]*=np.linspace(1,0,int(0.01*sr))[:,None]
    return y
def _clap(r,sr,fc,tau1,tau2,a2,dur=0.07):
    """one hand clap: band-passed noise, 0.4 ms attack, a fast 3.5 ms body and a 35 ms tail"""
    n=int(dur*sr); t=np.arange(n)/sr
    w0=fc/(sr/2); bw=0.7*w0; so=sg.butter(2,[max(w0-bw/2,0.01),min(w0+bw/2,0.95)],'band',output='sos')
    y=sg.sosfilt(so,r.standard_normal(n)); y/=np.std(y[:int(.01*sr)])+1e-9
    g=y*(np.exp(-t/tau1)+a2*np.exp(-t/tau2))*np.clip(t/0.0004,0,1); g-=g.mean(); k=int(.005*sr); g[-k:]*=np.linspace(1,0,k)
    return g/np.abs(g).max()
def win_render(sr=SR, seed=11):
    """mono (n,): claps at the measured times + crowd bed (noise bands, level curves, light crackle) + voice glides, static EQ, 5.3 kHz low-pass"""
    P=WN_PARAM; n=int(WN_DUR*sr); t=np.arange(n)/sr; r=np.random.default_rng(seed); out=np.zeros(n)
    for (tc,dbv,cen) in WN_CLAPS:
        fc=np.clip(cen*r.uniform(0.85,1.15),700,3500)
        g=_clap(r,sr,fc,P['tau1']*r.uniform(0.7,1.4),P['tau2']*r.uniform(0.7,1.4),P['a2'])
        i=int(tc*sr); m=min(len(g),n-i)
        if m>0: out[i:i+m]+=g[:m]*10**(dbv/20)*P['clap_gain']*r.choice([-1,1])
    for b,(lo,hi) in enumerate(WN_BANDS):
        so=sg.butter(4,[lo,hi],'band',fs=sr,output='sos'); x=sg.sosfilt(so,r.standard_normal(n)); x/=np.std(x)
        mod=np.abs(sg.sosfilt(sg.butter(2,[20,200],'band',fs=sr,output='sos'),r.standard_normal(n))); mod/=mod.mean()
        out+=_pw(WN_BED[b],t,-110.0)*x*(1-P['bed_mod']+P['bed_mod']*mod)
    for tn in WN_TONES:
        ft=np.exp(np.interp(t,[p[0] for p in tn['f']],np.log([p[1] for p in tn['f']])))
        out+=_pw(tn['a'],t)*np.sin(2*np.pi*np.cumsum(ft)/sr)
    fq=np.fft.rfftfreq(n,1/sr); g=np.interp(np.log(np.maximum(fq,1)),np.log([p[0] for p in WN_EQ]),[p[1] for p in WN_EQ]); out=np.fft.irfft(np.fft.rfft(out)*10**(g/20),n)
    out=sg.sosfilt(sg.butter(12,P['lp'],'low',fs=sr,output='sos'),out); out=sg.sosfilt(sg.butter(2,70,'high',fs=sr,output='sos'),out)
    out*=np.clip(t/0.003,0,1); k=int(0.02*sr); out[-k:]*=np.linspace(1,0,k)
    return out
def kpower(x,sr=SR):
    """BS.1770 K-weighted mean power (dB) over the whole event; mono is counted as dual mono (it plays on both speakers)"""
    x=np.atleast_2d(x.T).T if x.ndim==1 else x
    if x.shape[1]==1: x=np.repeat(x,2,1)
    f0,G,Q=1681.974450955533,3.999843853973347,0.7071752369554196
    K=np.tan(np.pi*f0/sr); Vh=10**(G/20); Vb=Vh**0.4996667741545416; a0=1+K/Q+K*K
    b=[(Vh+Vb*K/Q+K*K)/a0,2*(K*K-Vh)/a0,(Vh-Vb*K/Q+K*K)/a0]; a=[1,2*(K*K-1)/a0,(1-K/Q+K*K)/a0]
    f0,Q=38.13547087602444,0.5003270373238773; K=np.tan(np.pi*f0/sr); a2=[1,2*(K*K-1)/(1+K/Q+K*K),(1-K/Q+K*K)/(1+K/Q+K*K)]
    y=sg.lfilter([1,-2,1],a2,sg.lfilter(b,a,x,axis=0),axis=0)
    return -0.691+10*np.log10(np.mean(np.sum(y**2,1))+1e-14)
def _encode(name,x,out,ch):
    import subprocess,os
    wav=os.path.join(out,name+'.wav'); mp3=os.path.join(out,name+'.mp3')
    w.write(wav,SR,(np.clip(x,-1,1)*32767).astype(np.int16))
    subprocess.run(['ffmpeg','-v','error','-y','-i',wav,'-c:a','libmp3lame','-b:a','96k','-ac',str(ch),'-ar','44100',mp3],check=True)
    os.remove(wav)
    return np.frombuffer(subprocess.run(['ffmpeg','-v','error','-i',mp3,'-f','f32le','-ac',str(ch),'-ar','44100','-'],capture_output=True).stdout,dtype='<f4').reshape(-1,ch).astype(float)
def _report(name,dec,mp3):
    import os
    act=dec[np.abs(dec).max(1)>db(-60)]
    print('%-9s %.2f s  %s  mp3 peak %.1f dBFS  active RMS %.1f dBFS  K-power %.1f dB  %d bytes'%(name,len(dec)/SR,'stereo' if dec.shape[1]==2 else 'mono',20*np.log10(np.abs(dec).max()),20*np.log10(np.sqrt(np.mean(act**2))),kpower(dec),os.path.getsize(mp3)))
def main(out,all_=False):
    import os
    os.makedirs(out,exist_ok=True)
    # sword: the loudest sound, its peak sets the scale (decoded peak -3.4 dBFS: below the -3 dBFS rule)
    sw=sword_render(); sw=sw/np.abs(sw).max()*db(-3.5)
    dsw=_encode('mt_sword',sw,out,2)
    for _ in range(6):                                   # bring the DECODED mp3 peak to -3.4 dBFS (the encoder moves peaks by a few tenths of a dB)
        pk=20*np.log10(np.abs(dsw).max())
        if abs(pk+3.4)<0.1: break
        sw=sw*db(-3.4-pk); dsw=_encode('mt_sword',sw,out,2)
    assert 20*np.log10(np.abs(dsw).max())<-3.0
    _report('mt_sword',dsw,os.path.join(out,'mt_sword.mp3'))
    # win: K-weighted event power = sword's - 9.07 dB, corrected for the two playback volumes
    wn=win_render(); target=kpower(dsw)+WIN_UNDER_SWORD_DB+20*np.log10(VOL['mt_sword']/VOL['mt_win'])
    wn=wn*db(target-kpower(wn))
    dwn=_encode('mt_win',wn,out,1); 
    for _ in range(2):                                   # one correction for the mp3 round trip
        wn=wn*db(target-kpower(dwn)); dwn=_encode('mt_win',wn,out,1)
    assert 20*np.log10(np.abs(dwn).max())<-3.0
    _report('mt_win',dwn,os.path.join(out,'mt_win.mp3'))
    print('win - sword (K-power, with playback volumes) = %.2f dB (reference %.2f)'%(kpower(dwn)+20*np.log10(VOL['mt_win'])-kpower(dsw)-20*np.log10(VOL['mt_sword']),WIN_UNDER_SWORD_DB))
    if all_:
        ls=fade_tail(mono(lose(1.5)),.10)
        for name,x,peak in [('mt_lose',ls,-5.0),('mt_ask',ace(),-9.0),('mt_two',two(),-9.0)]:
            x=x/np.abs(x).max()*db(peak)                  # file peak below -3 dBFS (the mp3 can overshoot a little); played with a gain under 1 as well
            d=_encode(name,x,out,1); _report(name,d,os.path.join(out,name+'.mp3'))
if __name__=='__main__':
    import sys; a=[x for x in sys.argv[1:] if not x.startswith('--')]; main(a[0] if a else '.', '--all' in sys.argv)
