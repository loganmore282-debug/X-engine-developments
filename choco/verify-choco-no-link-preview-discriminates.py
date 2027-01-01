#!/usr/bin/env python3
"""Mutation check for test-choco-no-link-preview.js: put each piece of the link preview back, the test must fail; the no-op control must pass."""
import subprocess, sys, os
os.chdir(os.path.dirname(os.path.abspath(__file__)))
def run(): return subprocess.run(['node','test-choco-no-link-preview.js'],capture_output=True,text=True,env=dict(os.environ)).returncode
MUT=[
 ('server.js', "app.get('/public/brand/:file'", "app.get('/public/link-preview-page', (q,r)=>r.end());\napp.get('/public/brand/:file'"),
 ('server.js', "app.get('/public/brand/:file'", "app.get('/public/link-preview-image', (q,r)=>r.end());\napp.get('/public/brand/:file'"),
 ('server.js', "function htmlText(", "function htmlText(") if False else ('server.js', "app.get('/public/brand/:file'", "async function linkPreviewPicture(){}\napp.get('/public/brand/:file'"),
 ('server.js', "brandName: 'Choco',", "brandName: 'Choco',\n  linkPreviewTitle: '',"),
 ('server.js', "app.get('/public/brand/:file'", "const _x = '<meta property=\"og:title\" content=\"x\">';\napp.get('/public/brand/:file'"),
 ('deploy/nginx-choco.conf.template', "location = /share.html { try_files $choco_bot_html /share.html", "location = /share.html { if ($choco_bot) { rewrite ^ /choco-link-preview last; } try_files $choco_bot_html /share.html"),
 ('deploy/nginx-choco.conf.template', "    location = /index.html { try_files $choco_bot_html /index.html", "    location = /index.html { try_files /index.html"),
 ('deploy/nginx-choco.conf.template', "    location ^~ /code= {\n        try_files $choco_bot_html /index.html =404;", "    location ^~ /code= {\n        try_files /index.html =404;"),
 ('deploy/nginx-choco.conf.template', "map $http_user_agent $choco_bot_html {", "map $request_uri $choco_code { default ''; }\nmap $http_user_agent $choco_bot_html {"),
 ('user/no-preview.html', "<", "<title>Choco</title><"),
 ('admin-src/pictures-tab.js', "  async function load(){", "  function lpCard(){ return 'lpCard'; }\n  async function load(){"),
 ('art.js', "  ['emptybox',", "  ['linkpreview', 'Link preview', 'Link preview picture', 'x', 1, 1, 1, 1],\n  ['emptybox',"),
 ('package.json', '"test:audit": "', '"test:audit": "node test-choco-link-preview.js && '),
]
assert run()==0, 'control (no change) must pass'
bad=0
for f,old,new in MUT:
    s=open(f,encoding='utf8').read()
    if s.count(old)<1: print('SKIP (anchor missing)',f,old[:50]); bad+=1; continue
    open(f,'w',encoding='utf8').write(s.replace(old,new,1))
    try: rc=run()
    finally: open(f,'w',encoding='utf8').write(s)
    print(('caught ' if rc!=0 else 'MISSED '),f,old[:48].replace('\n',' ')); bad+= rc==0
print('ALL GOOD (control passes, every mutation caught)' if bad==0 else f'{bad} PROBLEM(S)'); sys.exit(1 if bad else 0)
