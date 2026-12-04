// The notebook page of the daily training: a black or empty photo is refused, a real page is taken.
//   DATABASE_URL=... node test/train-note.js http://localhost:3999 admin@example.com password
const [, , base = 'http://localhost:3999', email = 'admin@example.com', pw = 'test-password-123'] = process.argv;
function session() {
  let cookie = '';
  return async (path, opts = {}) => {
    const r = await fetch(base + path, { method: opts.method || 'GET', headers: { ...(opts.body ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { Cookie: cookie } : {}) }, body: opts.body ? JSON.stringify(opts.body) : undefined });
    const sc = r.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
    const t = await r.text(); let j; try { j = JSON.parse(t); } catch (e) { j = t; }
    return { status: r.status, body: j };
  };
}
const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
(async () => {
  const A = session(); await A('/api/login', { method: 'POST', body: { email, password: pw } });
  const em = `note${Date.now().toString().slice(-6)}@example.com`;
  await A('/api/users', { method: 'POST', body: { name: 'Nora Note', email: em, password: 'note-pass-12345', role: 'dispatcher' } });
  const D = session(); await D('/api/login', { method: 'POST', body: { email: em, password: 'note-pass-12345' } });
  const data = Buffer.alloc(5000, 7).toString('base64');
  const send = (look) => D('/api/train/note', { method: 'POST', body: { mime: 'image/jpeg', data, look } });
  let r = await send({ mean: 4, spread: 3 }); ok(r.status === 400 && /almost black/.test(r.body.error), 'a black photo is refused');
  r = await send({ mean: 200, spread: 2 }); ok(r.status === 400 && /Nothing can be seen/.test(r.body.error), 'an empty, flat photo is refused');
  r = await send({ mean: 180, spread: 40 }); ok(r.status === 200 && r.body.pts > 0, 'a real notebook page is taken, with its points');
})().catch((e) => { console.error(e); process.exit(1); });
