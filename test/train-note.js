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
  const id = r.body.id, pts = r.body.pts;
  // a photo that got through but is not a notebook page: an admin removes it, and its points
  const { Pool } = require('pg'); const pool = new Pool({ connectionString: process.env.DATABASE_URL, ssl: process.env.PGSSL === 'off' ? false : undefined });
  const uid = (await pool.query('SELECT id FROM users WHERE email = $1', [em])).rows[0].id;
  const xp = async () => +(await pool.query("SELECT coalesce(sum(xp), 0)::int n FROM train_xp WHERE user_id = $1 AND ref LIKE '%:note'", [uid])).rows[0].n;
  ok(await xp() === pts, 'the dispatcher has the points for the page');
  r = await D(`/api/train/note/${id}/reject`, { method: 'POST' }); ok(r.status === 403, 'a dispatcher cannot remove a photo');
  r = await A(`/api/train/note/${id}/reject`, { method: 'POST' }); ok(r.status === 200 && r.body.pts === pts, 'an admin removes it');
  ok(await xp() === 0, 'its points are taken back');
  ok((await D(`/api/train/note/${id}`)).status === 404, 'the photo is gone');
  const task = (await pool.query('SELECT tasks FROM train_days WHERE user_id = $1 ORDER BY day DESC LIMIT 1', [uid])).rows[0].tasks;
  ok(!task.note, 'today the notebook step is open again');
  const nt = (await pool.query('SELECT text FROM notices WHERE user_id = $1 ORDER BY id DESC LIMIT 1', [uid])).rows[0];
  ok(nt && /not a notebook page/.test(nt.text) && /Take a photo/.test(nt.text), 'the dispatcher is told why');
  r = await A(`/api/train/note/${id}/reject`, { method: 'POST' }); ok(r.status === 404, 'removing it twice: already gone');
  await pool.end();
})().catch((e) => { console.error(e); process.exit(1); });
