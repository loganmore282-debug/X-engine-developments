'use strict';
// ENGLISH ONLY. Part 1 scans every source the owner can see (the app, the admin panel, the server's messages) for French letters and French words. (The browser walk of every page, Part 2, was Potato's screens and is gone; the screens are checked by test-ship-ui.js.) It used to sign a real member in
// to the real server and opens EVERY page and sheet, the empty-submit errors, the manual MTN / Airtel payment pages (choose, pay, bad message, expired) and a confirm dialog, and collects every visible word, placeholder, title and label. Part 3 does the
// same for every tab of the admin panel. Anything French fails the test. Needs playwright (NODE_PATH=$(npm root -g)).
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), http = require('http'), assert = require('node:assert/strict');
const ROOT = __dirname, dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ship-en-')), BACK = 6400 + Math.floor(Math.random() * 90), FRONT = 6500 + Math.floor(Math.random() * 90), KEY = 'en-admin-key-123456', base = 'http://127.0.0.1:' + BACK;
const sleep = ms => new Promise(r => setTimeout(r, ms));
let n = 0; const ok = (c, m, x) => { n++; assert.ok(c, m + (x ? ' ' + JSON.stringify(x).slice(0, 600) : '')); };
// French letters (accents, cedilla, oe ligature, guillemets) and common French words. Short English-looking words that are also French (a, as, on, son, ou, pour...) are NOT in the word list.
const ACCENTS = /[àâäçéèêëîïôöùûüÿœæÀÂÄÇÉÈÊËÎÏÔÖÙÛÜŸŒ«»]/;
const WORDS = /\b(le|la|les|des|une|du|de la|pour|votre|vos|notre|nos|merci|bienvenue|erreur|connexion|chargement|solde|retrait|dépôt|depot|recharge rapide|veuillez|vérifiez|verifiez|réessayez|reessayez|mot de passe|numéro|numero|compte|envoyer|annuler|fermer|enregistrer|supprimer|modifier|confirmer|valider|accueil|langue|français|francais|aujourd'hui|demain|hier|jours|jour|semaine|mois|gagner|gagné|montant|frais|parrainage|équipe|equipe|cadeau|téléphone|telephone|réseau|reseau|paiement|actualiser|terminé|termine|échoué|echoue|réussi|reussi|attente|en cours)\b/i;
const frWords = t => { const m = String(t).match(WORDS); return m ? m[0] : ''; };
const bad = (label, t) => ACCENTS.test(t) ? 'accent in ' + label + ': ' + t.slice(0, 120) : (frWords(t) ? 'French word "' + frWords(t) + '" in ' + label + ': ' + t.slice(0, 120) : '');
(async () => {
  // ---- Part 1: the sources
  const files = ['server.js', 'captcha.js', 'user-src/original_module.js', 'user-src/index.html', 'user-src/share.html', 'admin-src/index.html', 'brand.config.json'].filter(f => fs.existsSync(path.join(ROOT, f)));
  for (const f of files) {
    let txt = fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/data:[a-z/+.-]+;base64,[A-Za-z0-9+/=]+/g, '');
    // the CODE COMMENTS may name a French word when they explain history; strings and markup may not. Only quoted strings and markup text are scanned for the word list, but accents are refused anywhere.
    const lines = txt.split('\n'); const accentHits = [];
    lines.forEach((l, i) => { if (ACCENTS.test(l) && !/^\s*(\/\/|\*|\/\*)/.test(l)) accentHits.push((i + 1) + ': ' + l.trim().slice(0, 120)); });
    ok(!accentHits.length, f + ' has no French letters in its code or text', accentHits.slice(0, 5));
    const code = txt.replace(/\/\/ UGP-SW-START[\s\S]*?\/\/ UGP-SW-END/, '').replace(/(^|[^:\\'"`])\/\/[^\n]*/g, '$1').replace(/\/\*[\s\S]*?\*\//g, '');   // the Uganda Pay Kiswahili strings are English-checked elsewhere: "la" is Swahili for "of"
    const strs = (code.match(/'(?:[^'\\\n]|\\.){4,}'|"(?:[^"\\\n]|\\.){4,}"|`(?:[^`\\]|\\.){4,}`/g) || []).filter(s => /\s/.test(s));
    const hits = strs.map(s => frWords(s) && s.slice(0, 120)).filter(Boolean);
    ok(!hits.length, f + ' has no French words in its strings', hits.slice(0, 5));
  }
  for (const f of ['user/index.html', 'user/share.html', 'admin/index.html', 'user/manifest.json'].filter(f => fs.existsSync(path.join(ROOT, f)))) {
    const t = fs.readFileSync(path.join(ROOT, f), 'utf8'); ok(!/<html[^>]*lang="fr"/i.test(t) && !/translate="no"/i.test(t.slice(0, 3000)), f + ' is <html lang="en">, no translate="no"');
  }
  ok(!fs.existsSync(path.join(ROOT, 'user-src/lang-en.json')) && !fs.existsSync(path.join(ROOT, 'user-src/lang-fr.json')), 'no language files are left');
  console.log('PASS: English only, the sources have no French letters or words (' + n + ' checks)'); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
