// Test of the joined page files (src/pages.js): one script, one style, kept by the browser until something changes.
//   node test/pages.js http://localhost:3999
const fs = require('fs'); const path = require('path');
const [, , base = 'http://localhost:3999'] = process.argv;
const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
const get = (p, h = {}) => fetch(base + p, { headers: h });
const PUB = path.join(__dirname, '..', 'public');
(async () => {
  const r = await get('/'); const html = await r.text();
  const js = [...html.matchAll(/<script src="([^"]+)"/g)].map((m) => m[1]), css = [...html.matchAll(/rel="stylesheet" href="([^"]+)"/g)].map((m) => m[1]);
  ok(r.status === 200 && js.length === 1 && css.length === 1, 'the page asks for one script and one style');
  ok(r.headers.get('cache-control') === 'no-cache' && /default-src 'self'/.test(r.headers.get('content-security-policy')), 'the page itself is checked each time, with the same protection as before');
  // (asked with http: fetch in Node adds "no-cache" of its own, a browser does not)
  const again = await new Promise((done, bad) => require('http').get(base + '/', { headers: { 'If-None-Match': r.headers.get('etag') } }, (x) => { x.resume(); done(x.statusCode); }).on('error', bad)); ok(again === 304, 'an unchanged page is not sent again');
  const src = fs.readFileSync(path.join(PUB, 'index.html'), 'utf8'); const parts = [...src.matchAll(/(?:src|href)="\/([\w.-]+\.(?:js|css))"/g)].map((m) => m[1]);
  for (const [url, ext, type] of [[js[0], 'js', /javascript/], [css[0], 'css', /text\/css/]]) {
    const plain = await get(url, { 'Accept-Encoding': 'identity' }); const text = await plain.text();
    ok(plain.status === 200 && type.test(plain.headers.get('content-type')) && !plain.headers.get('content-encoding'), `${ext}: sent, with the right type`);
    ok(/immutable/.test(plain.headers.get('cache-control')), `${ext}: kept by the browser`);
    let at = -1; ok(parts.filter((f) => f.endsWith('.' + ext)).every((f) => { const i = text.indexOf(fs.readFileSync(path.join(PUB, f), 'utf8'), at + 1); const good = i > at; at = i; return good; }), `${ext}: every file is in it, in the same order`);
    for (const enc of ['br', 'gzip']) { const z = await get(url, { 'Accept-Encoding': enc }); ok(z.headers.get('content-encoding') === enc && (await z.text()) === text && +(z.headers.get('vary') === 'Accept-Encoding'), `${ext}: the same text with ${enc}`); }
    const old = await get(url.replace(/[0-9a-f]{16}/, '0'.repeat(16))); ok(old.status === 200 && old.headers.get('cache-control') === 'no-cache' && (await old.text()) === text, `${ext}: an older name gets today's file and is not kept`);
  }
  ok((await get('/app.js')).status === 200 && (await get('/apply')).status === 200, 'the separate files and the applicants\' page still open');
  const deep = await (await get('/some/old/address')).text(); ok(/id="app"/.test(deep), 'an unknown address still opens the website');
})().catch((e) => { console.error(e); process.exit(1); });
