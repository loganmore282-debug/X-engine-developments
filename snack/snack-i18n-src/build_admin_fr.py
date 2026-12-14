#!/usr/bin/env python3
"""admin-src/lang-fr.json = admin-fr-base.json (the table the panel already had) + admin_fr_add.py (what Snack added). Run: python3 snack-i18n-src/build_admin_fr.py"""
import json, os, sys
here = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, here)
import admin_fr_add as A
b = json.load(open(os.path.join(here, 'admin-fr-base.json'), encoding='utf-8'))
d = dict(b['dict']); d.update(A.D)
pats = [p for p in b.get('pats', [])] + [list(p) for p in A.P]
out = dict(b); out['dict'] = d; out['pats'] = pats
out_path = os.path.join(here, '..', 'admin-src', 'lang-fr.json')
json.dump(out, open(out_path, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
print('admin French:', len(d), 'sentences,', len(pats), 'patterns')
