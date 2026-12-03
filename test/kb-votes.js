// Dispatchers approve each other's knowledge base entries: when enough of them say an entry is right, it goes
// into use without an admin. The number is set on the Dispatcher training page (12 unless changed).
//   DATABASE_URL=... node test/kb-votes.js http://localhost:3999 admin@example.com password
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
const u = Date.now().toString().slice(-5);
(async () => {
  await db.migrate(); const { q } = db;
  const A = session(); await A('/api/login', { method: 'POST', body: { email, password: pw } });
  const D = [];
  for (const n of ['Ann', 'Ben', 'Cy', 'Dee']) {
    const em = `${n.toLowerCase()}${u}@example.com`; const id = (await A('/api/users', { method: 'POST', body: { name: `${n} Vote${u}`, email: em, password: 'votes-pass-1234', role: 'dispatcher' } })).body.id;
    const s = session(); await s('/api/login', { method: 'POST', body: { email: em, password: 'votes-pass-1234' } }); D.push({ id, s });
  }
  const [ann, ben, cy, dee] = D;
  const vote = (who, id, on) => who.s(`/api/train/kb/${id}/vote`, { method: 'POST', body: on === false ? { on: false } : {} });

  let r = await ann.s('/api/train/kb', { method: 'POST', body: { question: 'A driver cannot find the empty trailer at the yard. What now?', answer: 'Ask him for a photo of the row he is in, then call the yard office with the trailer number before he drives around and loses an hour.' } });
  const e1 = r.body.id; ok(r.status === 200 && e1, 'a dispatcher adds an entry');
  r = await ann.s('/api/train/kb'); const mine = r.body.mine.find((x) => x.id === e1);
  ok(r.body.need === 12 && mine && mine.state === 'wait' && mine.votes === 0 && !r.body.review.some((x) => x.id === e1), 'the writer sees it waiting, 0 of 12, and is not asked to approve his own');
  r = await ben.s('/api/train/kb'); const seen = r.body.review.find((x) => x.id === e1);
  ok(r.body.canVote && seen && seen.votes === 0 && seen.voted === false && /Ann Vote/.test(seen.by), 'a teammate sees it in the list to approve, with the writer\'s name');
  ok((await vote(ann, e1)).status === 400, 'the writer cannot approve his own entry');
  ok((await vote({ s: A }, e1)).status === 403, 'an admin does not vote here (he approves on the knowledge base page)');
  ok((await A('/api/train/setup', { method: 'POST', body: { kbVotes: 0 } })).status === 400, 'approvals needed: 0 is refused');
  r = await A('/api/train/setup', { method: 'POST', body: { kbVotes: 2 } }); ok(r.status === 200 && r.body.kbVotes === 2 && r.body.dispatchers >= 4, 'the admin sets the number to 2');

  r = await vote(ben, e1); ok(r.body.votes === 1 && r.body.need === 2 && r.body.approved === false, 'the first approval: 1 of 2, still waiting');
  r = await vote(ben, e1); ok(r.body.votes === 1, 'the same dispatcher twice counts once');
  r = await vote(ben, e1, false); ok(r.body.votes === 0, 'he takes it back: 0 of 2');
  await vote(ben, e1); r = await vote(cy, e1);
  const k = (await q(`SELECT active, review, approved_by FROM tg_knowledge WHERE id = $1`, [e1])).rows[0];
  ok(r.body.approved === true && k.active && !k.review && k.approved_by === 'the team (2 dispatchers)', 'the second approval puts the entry into use: approved by the team');
  ok((await q(`SELECT xp FROM train_xp WHERE user_id = $1 AND kind = 'kb' AND ref = $2`, [ann.id, `ok:${e1}`])).rows.length === 1, 'the writer gets the approval XP');
  ok((await q(`SELECT count(*)::int n FROM notices WHERE text LIKE '2 dispatchers approved a knowledge base entry%' AND text LIKE '%empty trailer%'`)).rows[0].n >= 1, 'the admins are told what the team approved');
  ok((await vote(dee, e1)).status === 409, 'an approved entry takes no more votes');
  r = await ann.s('/api/train/kb'); ok(r.body.mine.find((x) => x.id === e1).state === 'use' && r.body.counts.approved === 1, 'the writer sees it approved');

  // a lower number that is already reached approves what waits
  await A('/api/train/setup', { method: 'POST', body: { kbVotes: 3 } });
  r = await ann.s('/api/train/kb', { method: 'POST', body: { question: 'The broker asks for an update while the driver sleeps on his 10 hour break. What do I say?', answer: 'Give the last known location and the time his break ends from the ELD, and say when you will write again. Do not wake the driver for an update.' } });
  const e2 = r.body.id; await vote(ben, e2); r = await vote(cy, e2); ok(e2 && r.body.votes === 2 && r.body.need === 3 && !r.body.approved, 'with 3 needed, 2 approvals wait');
  await q(`UPDATE users SET active = false WHERE id = $1`, [cy.id]); await A('/api/train/setup', { method: 'POST', body: { kbVotes: 2 } });
  ok(!(await q(`SELECT active FROM tg_knowledge WHERE id = $1`, [e2])).rows[0].active, 'the approval of a dispatcher whose access was removed does not count');
  await q(`UPDATE users SET active = true WHERE id = $1`, [cy.id]); await A('/api/train/setup', { method: 'POST', body: { kbVotes: 2 } });
  ok((await q(`SELECT active FROM tg_knowledge WHERE id = $1`, [e2])).rows[0].active, 'the admin lowers the number to 2: the entry that already has 2 is approved');
  await db.pool.end();
})().catch((e) => { console.error(e); process.exit(1); });
