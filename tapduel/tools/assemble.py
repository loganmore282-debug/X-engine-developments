import re,subprocess
subprocess.check_call(['python3','port_td.py'])
css=open('td_raw.css').read().split('\n')
out=[l for l in css if not (l.startswith('.td-fab') or l.startswith('@keyframes tdFabBob') or l.startswith('@keyframes tdPing'))]
tdcss='\n'.join(out).replace('.td-rules{position:absolute;','.td-rules{position:fixed;z-index:520;')+"\n.td-lobby{display:block}\n.td-lobby .td-hero{margin-top:0}\nbody.td-open{overflow:hidden}\n"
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
