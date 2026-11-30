#!/usr/bin/env python3
"""Builds user/lang/<code>.json from tools/i18n/rows/*.txt and stamps LANG_BUILD into user-src/original_module.js.

A row is one line:  English ¦ French ¦ Chinese ¦ Spanish ¦ Swahili ¦ Amharic ¦ Portuguese ¦ Arabic ¦ Hindi
  - '¦' (broken bar) separates the columns; lines starting with # and blank lines are ignored.
  - a cell '=' means the English wording IS right in that language (nothing is stored).
  - an English column holding {0} {1} ... is a TEMPLATE (a sentence with a value in it); the same numbers must appear in every translation.
Run:  python3 tools/i18n/build.py        (then node build-core.js)
"""
import glob, hashlib, json, os, re, sys
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.dirname(os.path.dirname(HERE))
CODES = ['fr', 'zh', 'es', 'sw', 'am', 'pt', 'ar', 'hi']
rows = {}; errors = []
for f in sorted(glob.glob(os.path.join(HERE, 'rows', '*.txt'))):
    for n, line in enumerate(open(f, encoding='utf-8'), 1):
        line = line.rstrip('\n')
        if not line.strip() or line.lstrip().startswith('#'): continue
        cells = [c.strip() for c in line.split('¦')]
        if len(cells) != 9: errors.append(f'{os.path.basename(f)}:{n}: {len(cells)} columns (need 9): {line[:70]}'); continue
        en = re.sub(r'\s+', ' ', re.sub(r'</?(?:b|em|i|u|strong|br)>', '', cells[0]))   # bold/italic/break marks may be written in the English column; the key is the plain sentence
        if en in rows: errors.append(f'{os.path.basename(f)}:{n}: duplicate English: {en[:60]}'); continue
        ph = sorted(set(re.findall(r'\{\d+\}', en)))
        for i, c in enumerate(cells[1:]):
            if c and c != '=' and sorted(set(re.findall(r'\{\d+\}', c))) != ph: errors.append(f'{os.path.basename(f)}:{n}: {CODES[i]} placeholders differ: {en[:50]}')
            if not c: errors.append(f'{os.path.basename(f)}:{n}: empty {CODES[i]} cell (use = if English is right): {en[:50]}')
        rows[en] = cells[1:]
if errors:
    print('\n'.join(errors[:60])); print(len(errors), 'problem(s)'); sys.exit(1)
out_dir = os.path.join(ROOT, 'user', 'lang'); os.makedirs(out_dir, exist_ok=True)
blob = ''
for i, code in enumerate(CODES):
    r = {}; p = []
    for en, cells in rows.items():
        v = cells[i]
        if not v or v == '=': continue
        if re.search(r'\{\d+\}', en): p.append([en, v])
        else: r[en] = v
    data = json.dumps({'r': r, 'p': p}, ensure_ascii=False, separators=(',', ':'))
    open(os.path.join(out_dir, code + '.json'), 'w', encoding='utf-8').write(data); blob += data
build = hashlib.sha1(blob.encode()).hexdigest()[:8]
mod = os.path.join(ROOT, 'user-src', 'original_module.js'); s = open(mod, encoding='utf-8').read()
s2 = re.sub(r"LANG_BUILD = '[0-9a-f]*'", f"LANG_BUILD = '{build}'", s, count=1)
if s2 != s: open(mod, 'w', encoding='utf-8').write(s2)
print(f'{len(rows)} rows, 8 languages, build {build}')
