// Encrypts secrets we must keep (the owner asked: MT5 passwords encrypted with AES-256).
//
// AES-256-GCM (authenticated: any change to the stored text is detected, it does not just decrypt to garbage).
// - The KEY is never in the database or the admin panel: it comes from the server environment (CREDENTIAL_KEY, 32 random bytes as 64 hex
//   characters or base64). With no key the vault REFUSES to store anything (fail closed): it never invents a key, because a key that
//   changes on restart would make every saved password unreadable.
// - Each value gets its own random 12-byte nonce, and is BOUND to a context string (the user's id): a stolen encrypted value pasted into
//   another user's record fails to decrypt.
// - Key rotation: set the new key as CREDENTIAL_KEY and the old one as CREDENTIAL_KEY_PREVIOUS (comma-separated for several). Values are
//   tagged with a short key id, new writes use the current key, old ones still read, and `needsRotation()` says which to re-encrypt.
// Format: "v1.<keyId>.<nonce b64url>.<tag b64url>.<ciphertext b64url>".
'use strict';
const crypto = require('crypto');

const b64u = (b) => Buffer.from(b).toString('base64url');
const unb64u = (s) => Buffer.from(String(s), 'base64url');

function parseKey(raw) {
  const t = String(raw || '').trim();
  if (!t) return null;
  let buf = null;
  if (/^[0-9a-fA-F]{64}$/.test(t)) buf = Buffer.from(t, 'hex');
  else { try { const b = Buffer.from(t, 'base64'); if (b.length === 32 && b.toString('base64').replace(/=+$/, '') === t.replace(/=+$/, '')) buf = b; } catch (_) { /* not base64 */ } }
  return buf && buf.length === 32 ? buf : null;
}
const keyId = (key) => crypto.createHash('sha256').update(key).update('vault-key-id').digest('hex').slice(0, 8);

function createVault(env = process.env) {
  const current = parseKey(env.CREDENTIAL_KEY);
  const previous = String(env.CREDENTIAL_KEY_PREVIOUS || '').split(',').map(parseKey).filter(Boolean);
  const keys = new Map(); for (const k of [current, ...previous]) if (k) keys.set(keyId(k), k);
  const ready = !!current;
  const problem = !String(env.CREDENTIAL_KEY || '').trim() ? 'CREDENTIAL_KEY is not set' : !current ? 'CREDENTIAL_KEY must be 32 random bytes (64 hex characters)' : '';

  function encrypt(plain, context) {
    if (!ready) throw Object.assign(new Error('The credential vault is not set up: ' + problem), { code: 'vault_not_ready' });
    const iv = crypto.randomBytes(12);
    const c = crypto.createCipheriv('aes-256-gcm', current, iv);
    c.setAAD(Buffer.from(String(context || ''), 'utf8'));
    const ct = Buffer.concat([c.update(String(plain), 'utf8'), c.final()]);
    return ['v1', keyId(current), b64u(iv), b64u(c.getAuthTag()), b64u(ct)].join('.');
  }
  function decrypt(token, context) {
    const parts = String(token || '').split('.');
    if (parts.length !== 5 || parts[0] !== 'v1') throw Object.assign(new Error('Unreadable stored credential'), { code: 'vault_bad_format' });
    const key = keys.get(parts[1]);
    if (!key) throw Object.assign(new Error('The key that encrypted this credential is not available'), { code: 'vault_key_missing' });
    try {
      const d = crypto.createDecipheriv('aes-256-gcm', key, unb64u(parts[2]));
      d.setAAD(Buffer.from(String(context || ''), 'utf8')); d.setAuthTag(unb64u(parts[3]));
      return Buffer.concat([d.update(unb64u(parts[4])), d.final()]).toString('utf8');
    } catch (_) { throw Object.assign(new Error('Stored credential failed its integrity check'), { code: 'vault_tampered' }); }
  }
  const needsRotation = (token) => { const p = String(token || '').split('.'); return !!current && p[0] === 'v1' && p[1] !== keyId(current); };
  return { ready, problem, encrypt, decrypt, needsRotation, keyId: current ? keyId(current) : null };
}
const generateKey = () => crypto.randomBytes(32).toString('hex');

module.exports = { createVault, generateKey, parseKey };
