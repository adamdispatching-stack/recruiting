// Most praised: how many times each dispatcher was named by the others, by how many different people, for the admin.
//   DATABASE_URL=... node test/train-praise.js http://localhost:3999 admin@example.com password
const [, , base = 'http://localhost:3999', email = 'admin@example.com', pw = 'test-password-123'] = process.argv;
const T = require('../src/train');
const { Pool } = require('pg'); const pool = new Pool({ connectionString: process.env.DATABASE_URL, ssl: process.env.PGSSL === 'off' ? false : undefined });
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
const stamp = Date.now().toString().slice(-6);
(async () => {
  const A = session(); await A('/api/login', { method: 'POST', body: { email, password: pw } });
  const mk = async (name, i) => { const em = `p${stamp}${i}@example.com`; await A('/api/users', { method: 'POST', body: { name, email: em, password: 'praise-pass-12345', role: 'dispatcher' } });
    const s = session(); await s('/api/login', { method: 'POST', body: { email: em, password: 'praise-pass-12345' } }); return { s, id: (await pool.query('SELECT id FROM users WHERE email = $1', [em])).rows[0].id }; };
  const ann = await mk('Ann Praised ' + stamp, 1), bob = await mk('Bob Giver ' + stamp, 2), cy = await mk('Cy Quiet ' + stamp, 3);
  const day = (await A('/api/train/me')).body.today;
  const kudos = (from, to, back, text) => pool.query('INSERT INTO train_kudos (from_id, to_id, day, text) VALUES ($1, $2, $3, $4)', [from.id, to.id, T.addDays(day, -back), text]);
  const thanks = (from, to, back, text) => pool.query('INSERT INTO train_thanks (from_id, to_id, day, text) VALUES ($1, $2, $3, $4)', [from.id, to.id, T.addDays(day, -back), text]);
  // Ann: named by Bob today, 2, 3 and 10 days ago and 40 days ago; thanked by Cy 5 days ago. Bob: named by Ann 8 days ago.
  for (const b of [0, 2, 3, 10, 40]) await kudos(bob, ann, b, 'Covered the night loads, ' + b + ' days back');
  await thanks(cy, ann, 5, 'Thanks for the help with the reefer load'); await kudos(ann, bob, 8, 'Fixed the late pickup fast');

  ok((await ann.s('/api/train/praise')).status === 403 && (await session()('/api/train/praise')).status === 401, 'only an admin reads the praise counts');
  const r = await A('/api/train/praise'); const of = (x) => r.body.people.find((p) => p.id === x.id); const a = of(ann), b = of(bob), c = of(cy);
  ok(r.status === 200 && a && b && c && r.body.from.week === T.addDays(day, -6) && r.body.from.month === T.addDays(day, -29), 'the list has every dispatcher, and the periods are the last 7 and the last 30 days');
  ok(a.week.n === 4 && a.week.day === 3 && a.week.thanks === 1 && a.week.from === 2, 'last 7 days: named 4 times, 3 as "worked hard today" and 1 thanks, by 2 different people');
  ok(a.month.n === 5 && a.month.from === 2 && a.month.top === 4, 'last 30 days: 5 times, 4 of them from one person');
  ok(a.all.n === 6 && a.all.day === 5 && a.all.top === 5, 'all time: 6 times');
  ok(b.week.n === 0 && b.month.n === 1 && b.month.gave === 4 && b.all.gave === 5 && b.week.gave === 3, 'the praise a dispatcher gave is counted too');
  ok(c.all.n === 0 && c.all.from === 0 && c.month.gave === 1 && c.notes.length === 0, 'a dispatcher nobody named has zero');
  ok(a.notes.length === 6 && a.notes[0].day === day && a.notes[0].from.startsWith('Bob Giver') && a.notes.some((x) => x.kind === 'thanks' && /reefer/.test(x.text)), 'what was written comes with it, newest first, with who wrote it');
  for (let i = 0; i < 25; i++) await thanks(cy, ann, 50 + i, 'Thanks number ' + i);
  const a2 = (await A('/api/train/praise')).body.people.find((p) => p.id === ann.id);
  ok(a2.all.n === 31 && a2.notes.length === 20, 'the count is complete; the notes are the latest 20');
  await pool.end();
})().catch((e) => { console.error(e); process.exit(1); });
