'use strict';
(function () {
  const $app = document.getElementById('app'); let KEY = ''; try { KEY = sessionStorage.getItem('vk') || ''; } catch (_) {}
  const ICON = {
    users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8"/>',
    gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
    plus: '<path d="M12 5v14M5 12h14"/>', out: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/>'
  };
  const svg = n => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICON[n]}</svg>`;
  function h(tag, attrs, ...kids) {
    const e = document.createElement(tag);
    for (const k in attrs || {}) { const v = attrs[k]; if (k === 'class') e.className = v; else if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else if (k === 'html') e.innerHTML = v; else if (v !== false && v != null) e.setAttribute(k, v); }
    for (const c of kids.flat()) if (c != null && c !== false) e.append(c.nodeType ? c : document.createTextNode(String(c)));
    return e;
  }
  const put = (el, ...kids) => el.replaceChildren(...kids.flat(2).filter(c => c != null && c !== false));
  async function api(method, path, body) {
    const r = await fetch('/api/admin' + path, { method, headers: { 'content-type': 'application/json', 'x-admin-key': KEY }, body: body ? JSON.stringify(body) : undefined });
    let j = {}; try { j = await r.json(); } catch (_) {}
    if (r.status === 401) { KEY = ''; try { sessionStorage.removeItem('vk'); } catch (_) {} if (document.querySelector('.nav')) render(); throw new Error('Wrong admin key'); }
    if (!r.ok) throw new Error(j.error || 'Something went wrong (' + r.status + ')');
    return j;
  }
  const fmtDate = ms => new Date(ms).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Africa/Kampala' });
  const fmtTime = ms => ms ? new Date(ms).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Kampala' }) : 'never';
  const bytes = n => n < 1024 ? n + ' B' : n < 1048576 ? (n / 1024).toFixed(1) + ' KB' : n < 1073741824 ? (n / 1048576).toFixed(1) + ' MB' : (n / 1073741824).toFixed(2) + ' GB';
  const left = ms => { const d = Math.ceil((ms - Date.now()) / 86400000); return d > 0 ? d + ' day' + (d === 1 ? '' : 's') + ' left' : 'ended ' + fmtDate(ms); };
  let toastT; function toast(m) { document.querySelectorAll('.toast').forEach(x => x.remove()); const t = h('div', { class: 'toast' }, m); document.body.append(t); clearTimeout(toastT); toastT = setTimeout(() => t.remove(), 2600); }
  function sheet(title, ...kids) { const dim = h('div', { class: 'dim', onclick: e => { if (e.target === dim) dim.remove(); } }, h('div', { class: 'sheet' }, h('h2', null, title), kids)); document.body.append(dim); return dim; }
  const copy = async t => { try { await navigator.clipboard.writeText(t); toast('Copied'); } catch (_) { toast('Press and hold to copy'); } };
  function confirmBox(title, text, ok, fn) { const s = sheet(title, h('p', { class: 'm', style: 'margin-bottom:14px' }, text), h('div', { class: 'row' }, h('button', { class: 'btn d sp', onclick: async () => { s.remove(); try { await fn(); } catch (e) { toast(e.message); } } }, ok), h('button', { class: 'btn s sp', onclick: () => s.remove() }, 'Cancel'))); }

  let tab = 'users', data = null, q = '', timer = null;
  function render() {
    clearInterval(timer);
    if (!KEY) return loginView();
    put($app, 
      h('div', { class: 'top' }, h('h1', null, tab === 'users' ? 'People' : 'Settings'), h('button', { 'aria-label': 'Sign out', onclick: () => { KEY = ''; try { sessionStorage.removeItem('vk'); } catch (_) {} render(); } }, h('span', { html: svg('out') }))),
      h('div', { class: 'wrap', id: 'main' }),
      h('div', { class: 'nav' }, ['users', 'gear'].map(t => h('button', { class: tab === t ? 'on' : '', onclick: () => { tab = t; render(); } }, h('span', { html: svg(t) }), t === 'users' ? 'People' : 'Settings'))),
      tab === 'users' ? h('button', { class: 'fab', 'aria-label': 'Add person', onclick: createSheet }, h('span', { html: svg('plus') })) : null);
    if (tab === 'users') { loadUsers(); timer = setInterval(() => { if (!document.hidden && !document.querySelector('.dim')) loadUsers(); }, 15000); } else loadSettings();
  }
  function loginView() {
    const i = h('input', { type: 'password', placeholder: 'Admin key', autocomplete: 'current-password' }); const msg = h('div', { class: 'err', style: 'display:none' });
    const go = async () => { KEY = i.value.trim(); try { await api('GET', '/users'); try { sessionStorage.setItem('vk', KEY); } catch (_) {} render(); } catch (e) { msg.style.display = ''; msg.textContent = e.message; KEY = ''; } };
    i.addEventListener('keydown', e => { if (e.key === 'Enter') go(); });
    put($app, h('div', { class: 'login' }, h('h1', null, 'LOCAL VPN admin'), msg, i, h('button', { class: 'btn', style: 'width:100%', onclick: go }, 'Sign in')));
  }
  async function loadUsers() {
    try { data = await api('GET', '/users'); } catch (e) { if (KEY) toast(e.message); return; }
    const m = document.getElementById('main'); if (!m) return; const t = data.totals;
    const list = data.users.filter(u => !q || (u.name + ' ' + u.note).toLowerCase().includes(q.toLowerCase())).sort((a, b) => (b.online - a.online) || (a.status === 'active' ? -1 : 1) - (b.status === 'active' ? -1 : 1) || b.createdAt - a.createdAt);
    const search = h('input', { placeholder: 'Search by name or note', value: q, oninput: e => { q = e.target.value; const pos = e.target.selectionStart; loadUsers().then(() => { const n = document.querySelector('#main input'); if (n) { n.focus(); n.setSelectionRange(pos, pos); } }); } });
    put(m, 
      data.syncError ? h('div', { class: 'err' }, 'WireGuard problem: ' + data.syncError) : null, data.firewallError ? h('div', { class: 'err' }, 'Firewall problem: ' + data.firewallError) : null,
      h('div', { class: 'tot' }, [['Online now', t.online], ['Active', t.active], ['Expired', t.expired], ['Paused', t.paused], ['Downloaded', bytes(t.tx)], ['Uploaded', bytes(t.rx)]].map(([k, v]) => h('div', null, h('b', null, v), h('span', null, k)))),
      search, list.length ? list.map(userCard) : h('div', { class: 'empty' }, data.users.length ? 'Nobody matches.' : 'No one yet. Tap + to add the first person.'));
  }
  function userCard(u) {
    const act = (label, fn, cls) => h('button', { class: 'btn s ' + (cls || ''), onclick: async () => { try { await fn(); } catch (e) { toast(e.message); } } }, label);
    return h('div', { class: 'card' },
      h('div', { class: 'row' }, h('span', { class: 'dot' + (u.online ? ' on' : '') }), h('span', { class: 'b sp' }, u.name), h('span', { class: 'pill ' + u.status }, u.status)),
      h('div', { class: 'm', style: 'margin-top:6px' }, left(u.expiresAt) + ' · ' + u.devices.length + '/' + u.deviceLimit + ' device' + (u.deviceLimit === 1 ? '' : 's') + ' · last seen ' + fmtTime(u.lastSeen)),
      u.note ? h('div', { class: 'm' }, u.note) : null,
      u.devices.map(d => h('div', { class: 'row m', style: 'margin-top:4px' }, h('span', { class: 'sp' }, d.name + ' · ' + d.ip), h('span', null, '↓' + bytes(d.tx) + ' ↑' + bytes(d.rx)), h('button', { class: 'btn s', style: 'padding:3px 9px', onclick: () => confirmBox('Remove device?', d.name + ' will be disconnected and must connect again.', 'Remove', async () => { await api('DELETE', '/users/' + u.id + '/devices/' + d.id); loadUsers(); }) }, 'Remove'))),
      h('div', { class: 'acts' },
        act(u.paused ? 'Resume' : 'Pause', async () => { await api('PUT', '/users/' + u.id, { paused: !u.paused }); loadUsers(); }),
        act('+30 days', async () => { await api('PUT', '/users/' + u.id, { addDays: 30 }); toast('30 days added'); loadUsers(); }),
        act('+7', async () => { await api('PUT', '/users/' + u.id, { addDays: 7 }); toast('7 days added'); loadUsers(); }),
        act('New password', () => confirmBox('New password?', 'The old password stops working and ' + u.name + ' is signed out everywhere.', 'Make new password', async () => { const r = await api('POST', '/users/' + u.id + '/reset-password'); passSheet(u.name, r.password); })),
        act('Delete', () => confirmBox('Delete ' + u.name + '?', 'Their VPN stops at once. This cannot be undone.', 'Delete', async () => { await api('DELETE', '/users/' + u.id); toast('Deleted'); loadUsers(); }), 'd')));
  }
  function passSheet(name, pw) {
    const s = sheet('Sign-in for ' + name, h('p', { class: 'm', style: 'margin-bottom:8px' }, 'Name (not case-sensitive):'), h('div', { class: 'big' }, name), h('p', { class: 'm', style: 'margin:10px 0 8px' }, 'Password. It is shown only once:'), h('div', { class: 'big' }, pw),
      h('div', { class: 'row', style: 'margin-top:14px' }, h('button', { class: 'btn sp', onclick: () => copy('Name: ' + name + '\nPassword: ' + pw) }, 'Copy both'), h('button', { class: 'btn s sp', onclick: () => s.remove() }, 'Done')));
  }
  function createSheet() {
    const f = { name: h('input', { placeholder: 'Name or phone number', maxlength: 40 }), days: h('input', { type: 'number', value: 30, min: 1 }), dev: h('input', { type: 'number', value: 1, min: 1, max: 5 }), note: h('input', { placeholder: 'Optional note', maxlength: 120 }) };
    const s = sheet('Add a person', h('label', null, 'Name'), f.name, h('label', null, 'Days of VPN'), f.days, h('label', null, 'Devices allowed (1 to 5)'), f.dev, h('label', null, 'Note'), f.note,
      h('button', { class: 'btn', style: 'width:100%', onclick: async e => { e.target.disabled = true; try { const r = await api('POST', '/users', { name: f.name.value, days: +f.days.value, deviceLimit: +f.dev.value, note: f.note.value }); s.remove(); passSheet(r.user.name, r.password); loadUsers(); } catch (er) { toast(er.message); e.target.disabled = false; } } }, 'Create'));
    f.name.focus();
  }
  async function loadSettings() {
    let r; try { r = await api('GET', '/settings'); } catch (e) { toast(e.message); return; }
    const S = r.settings, m = document.getElementById('main'); if (!m) return;
    const f = { appName: h('input', { value: S.appName, maxlength: 30 }), endpoint: h('input', { value: S.endpoint, placeholder: 'e.g. 161.97.98.107 or vpn.yourdomain.com' }), port: h('input', { type: 'number', value: S.port }), dns: h('input', { value: S.dns.join(', ') }), mtu: h('input', { type: 'number', value: S.mtu }), notice: h('textarea', { rows: 2, maxlength: 200 }, S.notice), allow: h('input', { value: S.allow.join(', '), placeholder: 'Addresses that may always connect, e.g. your own' }) };
    const ug = h('input', { type: 'checkbox' }); ug.checked = !!S.ugOnly;
    const save = h('button', { class: 'btn', style: 'width:100%', onclick: async () => { save.disabled = true; try { const x = await api('PUT', '/settings', { appName: f.appName.value, endpoint: f.endpoint.value.trim(), port: +f.port.value, dns: f.dns.value, mtu: +f.mtu.value, notice: f.notice.value, allow: f.allow.value, ugOnly: ug.checked }); toast(x.firewallError ? 'Saved, but the firewall said: ' + x.firewallError : 'Saved'); loadSettings(); } catch (e) { toast(e.message); ug.checked = !!S.ugOnly; } save.disabled = false; } }, 'Save settings');
    const ref = h('button', { class: 'btn s', onclick: async () => { ref.disabled = true; ref.textContent = 'Loading…'; try { const x = await api('POST', '/geo/refresh'); toast(x.count + ' Uganda ranges loaded'); loadSettings(); } catch (e) { toast(e.message); ref.disabled = false; ref.textContent = 'Refresh Uganda list'; } } }, 'Refresh Uganda list');
    put(m, 
      r.firewallError ? h('div', { class: 'err' }, 'Firewall problem: ' + r.firewallError) : null,
      h('div', { class: 'card' }, h('div', { class: 'b' }, 'Only people in Uganda can connect'), h('p', { class: 'm', style: 'margin:6px 0' }, 'When this is on, the VPN port ignores every address outside Uganda. ' + r.geo.count + ' Uganda ranges' + (r.geo.at ? ' from ' + r.geo.source + ', updated ' + fmtTime(r.geo.at) : ' (none loaded yet)') + '.'),
        h('label', { class: 'chk' }, ug, 'Uganda only'), r.geo.enforced ? null : h('p', { class: 'err' }, S.ugOnly ? 'Not active yet: the Uganda list has not loaded, so everyone can still connect. Tap Refresh.' : 'Off: anyone can reach the VPN port.'), ref, h('p', { class: 'm', style: 'margin-top:10px' }, 'A phone using mobile data abroad, or some roaming SIMs, can look foreign and will be blocked. Add your own address below so you can always test.'), h('label', null, 'Always allowed'), f.allow),
      h('div', { class: 'card' }, h('label', null, 'App name'), f.appName, h('label', null, 'Server address people connect to'), f.endpoint, h('label', null, 'VPN port (UDP)'), f.port, h('label', null, 'DNS servers (up to 3)'), f.dns, h('label', null, 'MTU'), f.mtu, h('label', null, 'Message shown in the app'), f.notice,
        h('p', { class: 'm' }, 'Server key: ' + (r.serverPublicKey || 'not available (is WireGuard running?)')), h('p', { class: 'm' }, 'Tunnel addresses: ' + r.subnet)), save);
  }
  render();
})();
