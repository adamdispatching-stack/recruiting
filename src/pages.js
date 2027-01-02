// The website's own files, joined. The server is far from the office (about a quarter of a second each way), and the page
// has some 30 scripts and styles: asked for one by one they took seconds on every visit. Here they go out as one script and
// one style, already compressed, under a name that changes with what is in them, so a browser keeps them until we change
// something. Each screen still lives in its own file in public/.
const fs = require('fs'); const path = require('path'); const vm = require('vm'); const zlib = require('zlib'); const crypto = require('crypto');
const PUB = path.join(__dirname, '..', 'public');
const SCRIPT = /<script src="\/([\w.-]+\.js)"><\/script>\n?/g, STYLE = /<link rel="stylesheet" href="\/([\w.-]+\.css)">\n?/g;
const hash = (s) => crypto.createHash('sha256').update(s).digest('hex').slice(0, 16);
const read = (f) => fs.readFileSync(path.join(PUB, f), 'utf8');
const pack = (type, text) => { const raw = Buffer.from(text); return { type, raw, tag: hash(raw), br: zlib.brotliCompressSync(raw, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 9, [zlib.constants.BROTLI_PARAM_SIZE_HINT]: raw.length } }), gzip: zlib.gzipSync(raw, { level: 9 }) }; };

function build() {
  const html = read('index.html'); const js = [...html.matchAll(SCRIPT)].map((m) => m[1]), css = [...html.matchAll(STYLE)].map((m) => m[1]);
  // one screen failing to start must not stop the ones after it, the same as with separate files
  const script = js.map((f) => `// ${f}\ntry {\n${read(f)}\n} catch (e) { console.error('${f}', e); }\n`).join('');
  new vm.Script(script); // a typing mistake is found here, before any browser gets it
  const S = pack('application/javascript; charset=utf-8', script), C = pack('text/css; charset=utf-8', css.map((f) => `/* ${f} */\n${read(f)}\n`).join(''));
  let n = 0, m = 0;
  const page = html.replace(STYLE, () => (n++ ? '' : `<link rel="stylesheet" href="/site-${C.tag}.css">\n`)).replace(SCRIPT, () => (m++ ? '' : `<script src="/site-${S.tag}.js"></script>\n`));
  return { files: ['index.html', ...js, ...css], js: S, css: C, page: pack('text/html; charset=utf-8', page) };
}
// built once; built again when a file changes (only while working on the site: on the live server files never change)
const stamp = (files) => files.map((f) => { const s = fs.statSync(path.join(PUB, f)); return `${s.mtimeMs}:${s.size}`; }).join();
let made = null, mark = '';
function site() {
  if (made && stamp(made.files) === mark) return made;
  const next = build(); mark = stamp(next.files); return (made = next);
}
function give(req, res, f, cache) {
  res.set({ 'Content-Type': f.type, 'Cache-Control': cache, ETag: `W/"${f.tag}"`, Vary: 'Accept-Encoding' });
  if (req.fresh) return res.status(304).end();
  const enc = req.acceptsEncodings('br', 'gzip');
  if (enc === 'br' || enc === 'gzip') res.set('Content-Encoding', enc);
  res.end(req.method === 'HEAD' ? undefined : f[enc] || f.raw);
}
module.exports = (app) => {
  const safe = (fn) => (req, res, next) => { let s; try { s = site(); } catch (e) { console.error('pages', e.message); return next(); } return fn(s, req, res); };
  try { site(); } catch (e) { console.error('pages', e.message); } // ready before the first visitor; if it fails, the separate files are served as before
  app.get(['/', '/index.html'], safe((s, req, res) => give(req, res, s.page, 'no-cache')));
  // an older name (a page opened during an update) gets today's file, but is not kept
  app.get(/^\/site-([0-9a-f]{16})\.(js|css)$/, safe((s, req, res) => { const f = s[req.params[1]]; give(req, res, f, req.params[0] === f.tag ? 'public, max-age=31536000, immutable' : 'no-cache'); }));
};
