// Phone numbers from every country. New accounts are stored in the international form (+256772123456). Accounts made before that were
// stored the way they are dialled locally (0772123456, from Uganda, Kenya or Tanzania): they are left as they are and are still found.
'use strict';
const { parsePhoneNumberFromString, isSupportedCountry, getCountryCallingCode } = require('libphonenumber-js');

const HOME = 'UG';   // a number typed without a country code is read as a Ugandan one
const LEGACY = ['256', '254', '255'];

// raw: what was typed. country: the two letters chosen beside it (optional). Returns null when it cannot be a phone number.
function parsePhone(raw, country) {
  const text = String(raw || '').trim().slice(0, 40); if (!text) return null;
  const c = String(country || '').toUpperCase(); const cc = isSupportedCountry(c) ? c : HOME;
  let n;
  try { n = parsePhoneNumberFromString(text, cc); } catch (_) { n = undefined; }
  if (!n || !n.isPossible()) return null;   // the length is checked, not the exact network prefix: new prefixes appear all the time
  // Several countries share one code (+44, +1, +39): the one chosen beside the number wins.
  return { e164: n.number, country: n.countryCallingCode === getCountryCallingCode(cc) ? cc : n.country || '', code: n.countryCallingCode, national: String(n.nationalNumber) };
}

// Every way this number may be stored: the international form first, then the old local form.
function storedForms(p) { return LEGACY.includes(p.code) && p.national.length === 9 ? [p.e164, '0' + p.national] : [p.e164]; }

// The account that owns this number. The exact international number always wins over an old local one.
async function findByPhone(col, p) {
  for (const phone of storedForms(p)) { const u = await col.findOne({ phone }); if (u) return u; }
  return null;
}

function displayPhone(stored) {
  const s = String(stored || ''); if (!s.startsWith('+')) return s;
  try { const n = parsePhoneNumberFromString(s); return n ? n.formatInternational() : s; } catch (_) { return s; }
}

function normalizeEmail(raw) { return String(raw || '').trim().toLowerCase(); }
const isValidEmail = (e) => e.length <= 254 && /^[^\s@<>"'(),:;\\[\]]{1,64}@([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(e) && !/\.\.|^\.|\.@/.test(e);

module.exports = { parsePhone, storedForms, findByPhone, displayPhone, normalizeEmail, isValidEmail };
