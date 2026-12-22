'use strict';
// WireGuard keys use the X25519 curve; Node can make them directly (no wg tool needed).
const crypto = require('crypto');
const b64 = s => Buffer.from(s, 'base64url').toString('base64');
function genKeyPair() {
  const { privateKey } = crypto.generateKeyPairSync('x25519');
  const j = privateKey.export({ format: 'jwk' });
  return { priv: b64(j.d), pub: b64(j.x) };
}
const genPsk = () => crypto.randomBytes(32).toString('base64');
function validPub(k) {
  if (typeof k !== 'string' || !/^[A-Za-z0-9+/]{43}=$/.test(k)) return false;
  return Buffer.from(k, 'base64').length === 32;
}
// public key from a private key (used by tests and as a sanity check)
function pubFromPriv(priv) {
  const raw = Buffer.from(priv, 'base64');
  const der = Buffer.concat([Buffer.from('302e020100300506032b656e04220420', 'hex'), raw]);
  const k = crypto.createPrivateKey({ key: der, format: 'der', type: 'pkcs8' });
  return b64(crypto.createPublicKey(k).export({ format: 'jwk' }).x);
}
module.exports = { genKeyPair, genPsk, validPub, pubFromPriv };
