import re,subprocess
subprocess.check_call(['python3','port_td.py'])
css=open('td_raw.css').read().split('\n')
out=[l for l in css if not (l.startswith('.td-fab') or l.startswith('@keyframes tdFabBob') or l.startswith('@keyframes tdPing'))]
tdcss='\n'.join(out).replace('.td-rules{position:absolute;','.td-rules{position:fixed;z-index:520;')+"\n.td-rules{z-index:520!important}.td-rules-card{max-width:540px;margin:0 auto;position:relative}.td-rules-card h3{padding-right:46px}.td-x{position:absolute;top:14px;right:14px;width:38px;height:38px;border-radius:50%;border:0;background:rgba(255,255,255,.16);color:#fff;display:flex;align-items:center;justify-content:center;cursor:pointer}.td-x svg{width:18px;height:18px}.td-x:active{transform:scale(.92)}.td-rules-card .td-btn{display:flex;width:100%;justify-content:center;align-items:center;text-align:center;margin-top:16px}.td-plus{position:fixed;z-index:700;pointer-events:none;margin:-12px 0 0 -10px;font:900 24px/1 Inter,Roboto,Arial,sans-serif;color:#7bf0b4;text-shadow:0 2px 8px rgba(0,0,0,.65);animation:tdPlusFly .62s cubic-bezier(.25,.7,.3,1) forwards}@keyframes tdPlusFly{0%{transform:translate(0,0) scale(1.25);opacity:1}70%{opacity:.95}100%{transform:translate(var(--dx),var(--dy)) scale(.45);opacity:0}}.td-score .td-av{display:flex;width:40px;height:40px;margin:0 auto 6px}.td-av.ph{background:#10205a}.td-av img{width:100%;height:100%;border-radius:50%;object-fit:cover;display:block}.td-stake.no.on{opacity:1}.td-stake.no.on small{color:#ffe27a}\n.td-lobby{display:block}\n.td-lobby .td-hero{margin-top:0}\nbody.td-open{overflow:hidden}\n"
extra=open('extra.css').read() if __import__('os').path.exists('extra.css') else ''
p='/tmp/claude-0/td-wt/tapduel/user-src/index.html'
h=open(p).read()
a=h.index('<style data-u type="text/u-css">'); b=h.index('</style>',a)+len('</style>')
h=h[:a]+'<style data-u type="text/u-css">\n'+open('app.css').read()+'\n'+extra+'\n</style>'+h[b:]
a2=h.index('<style>',h.index('</style>',a)); b2=h.index('</style>',a2)+len('</style>')
h=h[:a2]+'<style>\n'+tdcss+'\n</style>'+h[b2:]
open(p,'w').write(h)
mod=''.join(open(f).read() for f in ['main1.js','main2.js','main3.js'])
mod+="\n/* ====================== TAP DUEL (the real-time duel screens from PersonalCare) ====================== */\n"+open('td_port.js').read()
m4=open('main4.js').read()
m4=m4.replace("document.addEventListener('click', function (e) {\n  var el = e.target.closest('[data-a]');","A.tdBack = function(){ window.tdBack(); };\nA.tdRulesClose = function(){ tdRules(false); };\ndocument.addEventListener('click', function (e) {\n  var el = e.target.closest('[data-a]');",1)
open('/tmp/claude-0/td-wt/tapduel/user-src/original_module.js','w').write(mod+m4)
subprocess.check_call(['node','build-core.js'],cwd='/tmp/claude-0/td-wt/tapduel',stdout=subprocess.DEVNULL)
print('built')
