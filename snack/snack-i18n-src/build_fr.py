# Rebuilds user-src/lang-fr.json = base (inverted Potato dictionary, kept in snack-i18n-src/base-fr.json) + fr_add.py + fr_server.py + fr_extra.py
import json, os, sys
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.dirname(HERE); sys.path.insert(0, HERE)
base = json.load(open(os.path.join(HERE, 'base-fr.json')))
dict_ = dict(base['dict']); pats = list(base.get('pats', []))
for mod in ('fr_add', 'fr_server', 'fr_extra'):
    if not os.path.exists(os.path.join(HERE, mod + '.py')): continue
    m = __import__(mod)
    dict_.update(getattr(m, 'D', {})); pats += [list(x) for x in getattr(m, 'P', [])]
# longer patterns first so the most specific one wins
pats.sort(key=lambda p: -len(p[0]))
out = {'dict': dict_, 'pats': pats}
json.dump(out, open(os.path.join(ROOT, 'user-src', 'lang-fr.json'), 'w'), ensure_ascii=False, separators=(',', ':'))
print('lang-fr.json:', len(dict_), 'sentences,', len(pats), 'patterns')
