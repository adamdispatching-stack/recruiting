// A driver or a fleet owner the bot took for a dispatcher: an admin switches him off, and can undo it.
//   DATABASE_URL=... node test/not-dispatcher.js http://localhost:3999 admin@example.com password
const [, , base = 'http://localhost:3999', email = 'admin@example.com', pw = 'test-password-123'] = process.argv;
const db = require('../src/db');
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
const u = Date.now().toString().slice(-6);
(async () => {
  await db.migrate(); const { q } = db;
  const A = session(); await A('/api/login', { method: 'POST', body: { email, password: pw } });
  const post = (who, path, body) => who(path, { method: 'POST', body });
  // a real dispatcher with a login, and the account the bot made for a fleet owner who writes in the driver groups
  const em = `real${u}@example.com`; const real = (await post(A, '/api/users', { name: `Real Disp${u}`, email: em, password: 'real-pass-1234', role: 'dispatcher' })).body.id;
  const D = session(); await post(D, '/api/login', { email: em, password: 'real-pass-1234' });
  const tg = 7000000 + +u;
  const owner = (await q(`INSERT INTO users (email, name, pass_hash, role, from_tg) VALUES ($1, $2, 'x', 'dispatcher', $3) RETURNING id`, [`tg${tg}@no-login.fleethire`, `Fleet Owner${u}`, tg])).rows[0].id;
  await q(`INSERT INTO tg_people (tg_id, name, role, user_id) VALUES ($1, $2, 'dispatch', $3)`, [tg, `Fleet Owner${u}`, owner]);
  const names = async (path, who = A) => ((await who(path)).body.people || []).map((p) => p.id);

  let r = await A('/api/train/team'); const row = r.body.people.find((p) => p.id === owner);
  ok(row && row.noLogin && row.fromBot, 'the team list marks the account the bot made: no login');
  const rr = r.body.people.find((p) => p.id === real); ok(rr && !rr.noLogin && rr.seenAt === null && row.seenAt === null && !rr.viaBot, 'and tells who has a login and who has opened the site: the new one has a login, never signed in');
  await D('/api/beat', { method: 'POST', body: { visible: true, active: true, start: true } }); const r2 = (await A('/api/train/team')).body.people.find((p) => p.id === real); ok(r2 && r2.seenAt, 'after he opens the site he counts as signed in');
  ok((await names('/api/train/board', D)).includes(owner), 'before: he is in the leaderboard');
  ok((await post(D, '/api/train/off', { id: owner })).status === 403, 'a dispatcher cannot switch anyone off');
  ok((await post(A, '/api/train/off', { id: 99999999 })).status === 404, 'an unknown person: not found');

  ok((await post(A, '/api/train/off', { id: owner })).status === 200, 'the admin marks him as not a dispatcher');
  ok(!(await names('/api/train/team')).includes(owner) && !(await names('/api/train/board', D)).includes(owner), 'gone from the team list and the leaderboard');
  ok((await D(`/api/train/me?user=${owner}`)).status !== 200, 'his profile no longer opens for a teammate');
  let p = (await q(`SELECT role, user_id FROM tg_people WHERE tg_id = $1`, [tg])).rows[0];
  ok(p.role === null && p.user_id === owner, 'his Telegram is no longer a dispatcher\'s, and stays linked so the bot does not make the account again');
  ok(await require('../src/tg/accounts').ensure(tg) === null && +(await q(`SELECT count(*)::int n FROM users WHERE from_tg = $1`, [tg])).rows[0].n === 1, 'the bot makes no second account');
  ok((await names('/api/train/off')).includes(owner), 'he is listed under Switched off');

  // a dispatcher with a login who is switched off loses the site at once
  ok((await post(A, '/api/train/off', { id: real })).status === 200 && (await D('/api/train/me')).status === 401, 'a signed-in person is signed out');
  ok((await post(session(), '/api/login', { email: em, password: 'real-pass-1234' })).status !== 200, 'and cannot sign in again');

  ok((await post(A, '/api/train/off', { id: owner, on: true })).status === 200 && (await names('/api/train/team')).includes(owner), 'undo: a dispatcher again');
  p = (await q(`SELECT role FROM tg_people WHERE tg_id = $1`, [tg])).rows[0]; ok(p.role === 'dispatch', 'and his Telegram is a dispatcher\'s again');
  ok((await post(A, '/api/train/off', { id: real, on: true })).status === 200 && (await post(session(), '/api/login', { email: em, password: 'real-pass-1234' })).status === 200, 'the other one signs in again');
  await db.pool.end();
})().catch((e) => { console.error(e); process.exit(1); });
