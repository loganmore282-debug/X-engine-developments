// A pretend translation provider (Google v2, DeepL and LibreTranslate paths in one small HTTP server) for tests. It follows the request/response
// shapes of the providers' public documentation; it is NOT the real services. "Translating" = UPPER-CASING the words and prefixing the target language,
// while keeping what the protection markers say must be kept (<span translate="no"> for html, [[n]] tokens for the others).
'use strict';
const http = require('http');

function startProviderFake(opts = {}) {
  const st = {
    googleKey: opts.googleKey || 'G-KEY-123456', deeplKey: opts.deeplKey || 'D-KEY-123456:fx', libreKey: opts.libreKey || 'L-KEY-123456',
    requests: [], failNext: [], delayMs: 0, dropMarkers: false, inventPlaceholder: false, shortAnswer: false, calls: 0,
  };
  // transform the text outside the protected pieces
  const xlate = (text, target, html) => {
    const keep = html ? /(<span\b[^>]*translate="no"[^>]*>[\s\S]*?<\/span>)/g : /(\[\[\d+\]\])/g;
    // Google escapes apostrophes and quotes in the text of an html answer (not inside the tags)
    const esc = (t) => (html ? t.replace(/'/g, '&#39;').replace(/"/g, '&quot;') : t);
    let out = text.split(keep).map((part, i) => (i % 2 === 1 ? (st.dropMarkers ? '' : part) : esc(part.toUpperCase().replace(/&(LT|GT|AMP|QUOT);/g, (m) => m.toLowerCase())))).join('');
    if (st.inventPlaceholder) out += ' {surprise}';
    return `[${target}] ` + out;
  };
  const json = (res, code, body, headers = {}) => { res.writeHead(code, { 'Content-Type': 'application/json', ...headers }); res.end(JSON.stringify(body)); };

  const server = http.createServer((req, res) => {
    let raw = ''; req.on('data', (c) => (raw += c)); req.on('end', () => {
      const url = new URL(req.url, 'http://x'); const body = raw ? JSON.parse(raw) : {};
      st.requests.push({ method: req.method, path: url.pathname, query: Object.fromEntries(url.searchParams), headers: req.headers, body });
      const respond = () => {
        st.calls += 1;
        if (st.failNext.length) { const f = st.failNext.shift(); return json(res, f.status, f.body || { error: { message: 'boom' } }, f.headers || {}); }
        if (url.pathname === '/get') {   // MyMemory: always HTTP 200, the real status is inside
          if (st.memoryQuota) return json(res, 200, { responseData: { translatedText: 'MYMEMORY WARNING: YOU USED ALL AVAILABLE FREE TRANSLATIONS FOR TODAY.' }, quotaFinished: true, responseStatus: 429 });
          const [from, to] = String(url.searchParams.get('langpair')).split('|'); if (from !== 'en') return json(res, 200, { responseStatus: '403' });
          return json(res, 200, { responseData: { translatedText: xlate(url.searchParams.get('q'), to, false).replace(/'/g, '&#39;'), match: 0.85 }, quotaFinished: false, responseStatus: 200 });
        }
        if (req.method !== 'POST') return json(res, 405, { error: { message: 'POST only' } });
        if (url.pathname === '/language/translate/v2') {
          if (url.searchParams.get('key') !== st.googleKey) return json(res, 400, { error: { code: 400, message: `API key not valid. Please pass a valid API key. (key=${url.searchParams.get('key')})`, status: 'INVALID_ARGUMENT' } });
          if (!Array.isArray(body.q) || body.q.length > 128) return json(res, 400, { error: { code: 400, message: 'Invalid q' } });
          const out = body.q.map((t) => ({ translatedText: xlate(t, body.target, body.format === 'html'), detectedSourceLanguage: 'en' }));
          return json(res, 200, { data: { translations: st.shortAnswer ? out.slice(1) : out } });
        }
        if (url.pathname === '/v2/translate') {
          if (req.headers.authorization !== 'DeepL-Auth-Key ' + st.deeplKey) return json(res, 403, { message: 'Authorization failed. Please supply a valid auth_key parameter.' });
          if (!Array.isArray(body.text) || body.text.length > 50 || body.target_lang !== String(body.target_lang).toUpperCase()) return json(res, 400, { message: 'Value for target_lang not supported.' });
          return json(res, 200, { translations: body.text.map((t) => ({ detected_source_language: 'EN', text: xlate(t, body.target_lang, false) })) });
        }
        if (url.pathname === '/translate') {
          if (st.libreKey && body.api_key !== st.libreKey) return json(res, 400, { error: 'Invalid API key' });
          if (!Array.isArray(body.q)) return json(res, 400, { error: 'q must be an array' });
          return json(res, 200, { translatedText: body.q.map((t) => xlate(t, body.target, false)) });
        }
        return json(res, 404, { error: { message: 'not found' } });
      };
      if (st.delayMs) setTimeout(respond, st.delayMs); else respond();
    });
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => {
    const base = 'http://127.0.0.1:' + server.address().port;
    resolve({ st, base, endpoints: { google: base + '/language/translate/v2', deeplFree: base, deeplPro: base, mymemory: base }, close: () => new Promise((r) => { server.closeAllConnections && server.closeAllConnections(); server.close(r); }) });
  }));
}
module.exports = { startProviderFake };
