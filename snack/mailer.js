'use strict';
// A small SMTP sender with no npm package: it works with any mail service that gives an SMTP login (Brevo, Resend, Mailgun, Hostinger or Titan mail, Gmail app passwords...).
//   MAIL_HOST   the server, e.g. smtp-relay.brevo.com
//   MAIL_PORT   465 (secure from the first byte) or 587 (STARTTLS). Default 465.
//   MAIL_SECURE  tls (default for 465) | starttls (default for any other port) | none (only for tests)
//   MAIL_USER / MAIL_PASS   the login (kept in the server's secrets file, never in git)
//   MAIL_FROM   the sender, e.g.  Snack <no-reply@yourdomain.com>
// Every address and subject is stripped of line breaks, so nothing typed by a member can add a header or a second message.
const net = require('net'), tls = require('tls'), os = require('os'), crypto = require('crypto');

const clean = s => String(s == null ? '' : s).replace(/[\r\n\u0000]+/g, ' ').trim();
const addrOf = s => { const m = /<([^<>\s]+@[^<>\s]+)>/.exec(String(s)); return clean(m ? m[1] : s).replace(/[<>"\s]/g, ''); };
const validAddr = a => /^[^\s@<>"',;:()\[\]\\]{1,64}@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$/.test(a) && a.length <= 120;
const b64 = (buf, wrap) => { const s = Buffer.from(buf).toString('base64'); return wrap ? s.replace(/(.{76})/g, '$1\r\n') : s; };
const word = s => /^[\x20-\x7e]*$/.test(s) ? s : '=?UTF-8?B?' + b64(s) + '?=';

function configFrom(env) {
  env = env || process.env;
  const host = clean(env.MAIL_HOST), port = Number(env.MAIL_PORT) || 465, from = clean(env.MAIL_FROM);
  const secure = ['tls', 'starttls', 'none'].includes(clean(env.MAIL_SECURE).toLowerCase()) ? clean(env.MAIL_SECURE).toLowerCase() : (port === 465 ? 'tls' : 'starttls');
  return { host, port, secure, user: clean(env.MAIL_USER), pass: String(env.MAIL_PASS || ''), from, ready: !!(host && from && validAddr(addrOf(from))) };
}

// The message: a plain-text part and an HTML part, both base64 (safe for any character).
function build({ from, to, subject, text, html }) {
  const boundary = '=_snack_' + crypto.randomBytes(12).toString('hex'), fromName = clean(from).replace(/<[^>]*>/, '').replace(/["']/g, '').trim(), fromAddr = addrOf(from);
  const head = [
    'From: ' + (fromName ? word(fromName) + ' <' + fromAddr + '>' : fromAddr), 'To: ' + addrOf(to), 'Subject: ' + word(clean(subject)),
    'Date: ' + new Date().toUTCString(), 'Message-ID: <' + crypto.randomBytes(12).toString('hex') + '@' + (fromAddr.split('@')[1] || 'localhost') + '>',
    'MIME-Version: 1.0', 'Auto-Submitted: auto-generated', 'X-Auto-Response-Suppress: All', 'Content-Type: multipart/alternative; boundary="' + boundary + '"'
  ].join('\r\n');
  const part = (type, body) => '--' + boundary + '\r\nContent-Type: ' + type + '; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n' + b64(String(body || ''), true) + '\r\n';
  return head + '\r\n\r\n' + part('text/plain', text) + part('text/html', html || String(text || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/\n/g, '<br>')) + '--' + boundary + '--\r\n';
}

// One SMTP conversation. Resolves { ok: true } or throws an Error whose message says which step failed (never the password).
function send(opts, cfg) {
  cfg = cfg || configFrom();
  return new Promise((resolve, reject) => {
    if (!cfg.ready) return reject(new Error('Email sending is not set up on the server.'));
    const to = addrOf(opts.to), from = addrOf(cfg.from);
    if (!validAddr(to)) return reject(new Error('That email address is not valid.'));
    const message = build({ from: cfg.from, to, subject: opts.subject, text: opts.text, html: opts.html });
    let sock, buf = '', waiter = null, done = false, step = 'connecting';
    const fail = e => { if (done) return; done = true; clearTimeout(timer); try { sock && sock.destroy(); } catch (_) {} reject(e instanceof Error ? e : new Error(String(e))); };
    const finish = () => { if (done) return; done = true; clearTimeout(timer); try { sock.end(); } catch (_) {} resolve({ ok: true }); };
    const timer = setTimeout(() => fail(new Error('The mail server did not answer in time (' + step + ').')), Number(cfg.timeoutMs) || 20000);
    const take = () => {   // a complete reply = lines up to one whose 4th character is a space
      if (!waiter) return; const lines = buf.split('\r\n'); if (lines.length < 2) return;
      let last = -1; for (let i = 0; i < lines.length - 1; i++) if (/^\d{3} /.test(lines[i]) || /^\d{3}$/.test(lines[i])) { last = i; break; }
      if (last < 0) return;
      const reply = lines.slice(0, last + 1); buf = lines.slice(last + 1).join('\r\n');
      const w = waiter; waiter = null; if (w) w({ code: Number(reply[last].slice(0, 3)), text: reply.join('\n') });
    };
    const attach = s => { s.setEncoding('utf8'); s.on('data', d => { buf += d; take(); }); s.on('error', fail); s.on('close', () => { if (!done) fail(new Error('The mail server closed the connection (' + step + ').')); }); };
    const reply = () => new Promise(r => { waiter = r; take(); });
    const cmd = async (line, ok, what) => { step = what; sock.write(line + '\r\n'); const r = await reply(); if (!ok.includes(r.code)) throw new Error('The mail server refused (' + what + '): ' + r.text.slice(0, 120)); return r; };
    const run = async () => {
      let r = await reply(); if (r.code !== 220) throw new Error('The mail server did not greet us: ' + r.text.slice(0, 120));
      const me = clean(os.hostname()).replace(/[^A-Za-z0-9.-]/g, '') || 'localhost';
      r = await cmd('EHLO ' + me, [250], 'hello');
      if (cfg.secure === 'starttls') {
        await cmd('STARTTLS', [220], 'starttls'); sock.removeAllListeners('data'); sock.removeAllListeners('close'); buf = '';
        sock = tls.connect({ socket: sock, servername: cfg.host, rejectUnauthorized: cfg.rejectUnauthorized !== false }); attach(sock); await new Promise((ok, no) => { sock.once('secureConnect', ok); sock.once('error', no); });
        r = await cmd('EHLO ' + me, [250], 'hello');
      }
      if (cfg.user) {
        const methods = (r.text.match(/AUTH[ =](.*)/i) || [, ''])[1].toUpperCase();
        if (/PLAIN/.test(methods) || !/LOGIN/.test(methods)) await cmd('AUTH PLAIN ' + b64('\u0000' + cfg.user + '\u0000' + cfg.pass), [235], 'login');
        else { await cmd('AUTH LOGIN', [334], 'login'); await cmd(b64(cfg.user), [334], 'login'); await cmd(b64(cfg.pass), [235], 'login'); }
      }
      await cmd('MAIL FROM:<' + from + '>', [250], 'sender'); await cmd('RCPT TO:<' + to + '>', [250, 251], 'recipient'); await cmd('DATA', [354], 'data');
      step = 'sending'; sock.write(message.replace(/\r\n\./g, '\r\n..') + '\r\n.\r\n'); r = await reply(); if (r.code !== 250) throw new Error('The mail server did not accept the message: ' + r.text.slice(0, 120));
      try { sock.write('QUIT\r\n'); } catch (_) {} finish();
    };
    try {
      if (cfg.secure === 'tls') { sock = tls.connect({ host: cfg.host, port: cfg.port, servername: cfg.host, rejectUnauthorized: cfg.rejectUnauthorized !== false }); }
      else sock = net.connect({ host: cfg.host, port: cfg.port });
      attach(sock); run().catch(fail);
    } catch (e) { fail(e); }
  });
}

module.exports = { configFrom, send, build, validAddr, addrOf };
