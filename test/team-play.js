// Dispatchers with each other: a teammate's profile (the public part only), thanks, comments on a waiting
// knowledge entry and the writer improving it, and the weekly duel (one case, two answers).
//   DATABASE_URL=... node test/team-play.js http://localhost:3999 admin@example.com password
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
  const mk = async (n) => { const em = `${n.toLowerCase()}${u}@example.com`; const id = (await A('/api/users', { method: 'POST', body: { name: `${n} Play${u}`, email: em, password: 'plays-pass-1234', role: 'dispatcher' } })).body.id;
    const s = session(); await s('/api/login', { method: 'POST', body: { email: em, password: 'plays-pass-1234' } }); return { id, s, name: `${n} Play${u}` }; };
  const ann = await mk('Ann'), ben = await mk('Ben'), cy = await mk('Cy'), dee = await mk('Dee');
  const xpOf = async (id) => +(await q(`SELECT coalesce(sum(xp), 0)::int n FROM train_xp WHERE user_id = $1`, [id])).rows[0].n;
  const post = (who, path, body) => who.s(path, { method: 'POST', body });

  // ---------- a teammate's profile ----------
  let r = await ann.s('/api/train/me?user=' + ben.id);
  ok(r.status === 200 && r.body.mate === true && r.body.person.name === ben.name && r.body.level && Array.isArray(r.body.badges) && r.body.thanks.left === 2, 'a dispatcher opens a teammate: name, level, badges');
  ok(!('voices' in r.body) && !('history' in r.body) && !('stats' in r.body) && !('day' in r.body) && !('focus' in r.body) && !('tickets' in r.body), 'the scores, the recordings and the coach\'s words are not in it');
  ok((await ann.s('/api/train/day?day=2026-01-05&user=' + ben.id)).status === 403, 'a teammate\'s training day stays closed');
  ok((await ann.s('/api/train/me?user=999999')).status === 404, 'a profile that does not exist: not found');
  r = await ann.s('/api/train/me'); ok(r.body.self === true && 'voices' in r.body, 'his own profile is the full one');
  r = await A('/api/train/me?user=' + ben.id); ok(r.status === 200 && !r.body.mate && 'voices' in r.body, 'an admin still sees the whole profile');

  // ---------- thanks ----------
  ok((await post(ann, '/api/train/thanks', { to: ben.id, text: 'thx' })).status === 400, 'thanks without a reason: refused');
  ok((await post(ann, '/api/train/thanks', { to: ann.id, text: 'I did very well today myself' })).status === 400, 'nobody thanks himself');
  const x0 = await xpOf(ben.id); r = await post(ann, '/api/train/thanks', { to: ben.id, text: 'Covered my load at night so the driver was not left waiting.' });
  ok(r.status === 200 && (await xpOf(ben.id)) === x0 + 5, 'thanks: the teammate gets +5 XP');
  r = await cy.s('/api/train/me?user=' + ben.id); ok(r.body.kudos.count === 1 && r.body.kudos.recent[0].from === ann.name && /Covered my load/.test(r.body.kudos.recent[0].text), 'it shows on his profile with the name of who thanked');
  r = await ben.s('/api/train/me'); ok(r.body.kudos.count === 1, 'and counts as being named by a teammate');
  ok((await q(`SELECT count(*)::int n FROM notices WHERE user_id = $1 AND text LIKE '%thanked you%'`, [ben.id])).rows[0].n === 1, 'he gets a notice');
  ok((await post(ann, '/api/train/thanks', { to: ben.id, text: 'And one more time for the same thing today.' })).status === 409, 'the same teammate twice in a day: refused');
  await post(ann, '/api/train/thanks', { to: cy.id, text: 'Explained the yard rules to the new driver.' });
  ok((await post(ann, '/api/train/thanks', { to: dee.id, text: 'Answered the broker while I was on a call.' })).status === 429, 'two thanks a day is the limit');
  r = await ann.s('/api/train/me?user=' + ben.id); ok(r.body.thanks.given === true && r.body.thanks.left === 0, 'the page knows he already thanked today');

  // ---------- comments on a waiting entry, and the writer improving it ----------
  r = await post(ann, '/api/train/kb', { question: 'A driver cannot find the empty trailer at the yard. What now?', answer: 'Ask him for a photo of the row he is in, then call the yard office with the trailer number before he drives around and loses an hour.' });
  const e = r.body.id;
  ok((await post(ben, `/api/train/kb/${e}/comment`, { text: 'no' })).status === 400, 'a comment of two letters: refused');
  ok((await post(ben, `/api/train/kb/${e}/comment`, { text: 'I call the yard first, because the photo often does not show the row number.' })).status === 200, 'a teammate comments on the entry');
  r = await ann.s('/api/train/kb'); const mine = r.body.mine.find((x) => x.id === e);
  ok(mine.notes.length === 1 && mine.notes[0].by === ben.name && !mine.notes[0].mine, 'the writer sees the comment with the name');
  r = await cy.s('/api/train/kb'); ok(r.body.review.find((x) => x.id === e).notes.length === 1 && r.body.review.find((x) => x.id === e).byId === ann.id, 'the others see it too, under the entry');
  ok((await q(`SELECT count(*)::int n FROM notices WHERE user_id = $1 AND text LIKE '%commented on your entry%'`, [ann.id])).rows[0].n === 1, 'the writer gets a notice');
  await post(ben, `/api/train/kb/${e}/vote`, {});
  ok((await post(ben, `/api/train/kb/${e}/edit`, { answer: 'Somebody else rewrites the answer, which must not be possible at all here.' })).status === 404, 'only the writer can change the entry');
  r = await post(ann, `/api/train/kb/${e}/edit`, { answer: 'Call the yard office with the trailer number first. If they do not answer in five minutes, ask the driver for a photo of the row he is in.' });
  const k = (await q(`SELECT answer, (SELECT count(*)::int FROM kb_votes WHERE entry_id = $1) v FROM tg_knowledge WHERE id = $1`, [e])).rows[0];
  ok(r.status === 200 && r.body.cleared === 1 && /Call the yard office/.test(k.answer) && k.v === 0, 'the writer improves the answer: the approvals of the old text start again');
  r = await A('/api/kb'); const ak = r.body.entries.find((x) => x.id === e); ok(ak && ak.notes && ak.notes.length === 1 && ak.votes === 0, 'the admin sees the comments on the knowledge base page');
  await A('/api/train/setup', { method: 'POST', body: { kbVotes: 1 } }); await post(ben, `/api/train/kb/${e}/vote`, {});
  ok((await post(cy, `/api/train/kb/${e}/comment`, { text: 'A comment that comes after the approval.' })).status === 409 && (await post(ann, `/api/train/kb/${e}/edit`, { answer: 'A change after the approval, which goes through the admin instead.' })).status === 409, 'an approved entry takes no comments and no changes here');

  // ---------- the weekly duel ----------
  const api = require('../src/api-train'); await api.duelPairs();
  const all = (await q(`SELECT * FROM train_duels`)).rows; const ids = all.flatMap((d) => [d.a_id, d.b_id]);
  ok(all.length === 2 && new Set(ids).size === 4 && [ann, ben, cy, dee].every((p) => ids.includes(p.id)), 'four dispatchers: two pairs, nobody twice');
  ok((await api.duelPairs()).length === 0, 'pairing again in the same week makes nothing new');
  const d = all.find((x) => [x.a_id, x.b_id].includes(ann.id)); const mate = [ben, cy, dee].find((p) => p.id === (d.a_id === ann.id ? d.b_id : d.a_id));
  r = await ann.s('/api/train/duel'); ok(r.body.duel && r.body.duel.with.id === mate.id && r.body.duel.situation.length > 40 && r.body.duel.mine === null && r.body.duel.theirs === null && r.body.duel.best === null, 'he sees the case and who he is paired with');
  ok((await post(ann, '/api/train/duel', { text: 'Too short.' })).status === 400, 'a one-line answer: refused');
  const xa = await xpOf(ann.id); r = await post(ann, '/api/train/duel', { text: 'First I ask the one thing that is unclear, in one message, and say when I will come back with the answer. Guessing costs more than asking.' });
  ok(r.status === 200 && (await xpOf(ann.id)) === xa + 10, 'the answer is in: +10 XP');
  r = await mate.s('/api/train/duel'); ok(r.body.duel.theirDone === true && r.body.duel.theirs === null, 'the other one sees that an answer is in, not the answer');
  ok((await post(ann, '/api/train/duel', { text: 'A second answer after reading nothing at all, which the site must not take from anybody.' })).status === 409, 'one answer each');
  await post(mate, '/api/train/duel', { text: 'I call first, because a call clears it up faster than three messages, and then I write down what was agreed in the group.' });
  r = await ann.s('/api/train/duel'); const m = await mate.s('/api/train/duel');
  ok(/I call first/.test(r.body.duel.theirs) && /Guessing costs more/.test(m.body.duel.theirs) && r.body.duel.best && r.body.duel.best.move.length > 5, 'after both answered each reads the other, and what the case teaches');
  ok((await q(`SELECT count(*)::int n FROM notices WHERE user_id = $1 AND text LIKE '%Both answers are open now%'`, [ann.id])).rows[0].n === 1, 'the first one gets a notice when the second answered');
  // the AI names the stronger answer (a stand-in for the model here)
  ok(r.body.duel.result === null && (await api.duelJudge(r.body.duel.id)) === null, 'without the AI nobody wins: the duel stays as it was');
  const did = r.body.duel.id; const dr = (await q(`SELECT a_id, b_id FROM train_duels WHERE id = $1`, [did])).rows[0]; const annIsA = dr.a_id === ann.id; let seen = null;
  // the stand-in picks the answer that calls first (the mate's), wherever it was shown
  const fake = async (body) => { seen = body; const u0 = body.messages[0].content; const aFirst = u0.indexOf('I call first') < u0.indexOf('ANSWER B'); const w = aFirst ? 'A' : 'B';
    return { content: [{ type: 'tool_use', input: { winner: w, reason: `Answer ${w} calls the driver first. Answer ${w === 'A' ? 'B' : 'A'} only writes.`, a_score: w === 'A' ? 5 : 3, b_score: w === 'B' ? 5 : 3, a_tip: 'Tip for A.', b_tip: 'Tip for B.' } }] }; };
  const xm = await xpOf(mate.id), xn = await xpOf(ann.id); const v = await api.duelJudge(did, fake);
  ok(v && v.winner === (annIsA ? 'b' : 'a') && !/Play/.test(seen.messages[0].content) && /ANSWER A/.test(seen.messages[0].content), 'the AI gets both answers without names and picks one');
  ok((await xpOf(mate.id)) === xm + 15 && (await xpOf(ann.id)) === xn, 'the winner gets 15 XP, the other one nothing more');
  r = await ann.s('/api/train/duel'); const m2 = await mate.s('/api/train/duel');
  ok(m2.body.duel.result.state === 'won' && m2.body.duel.result.xp === 15 && m2.body.duel.result.myScore === 5 && r.body.duel.result.state === 'lost' && r.body.duel.result.myScore === 3 && r.body.duel.result.xp === 0, 'each sees the result from his side, with his own mark');
  const mateName = (await q('SELECT name FROM users WHERE id = $1', [mate.id])).rows[0].name;
  ok(r.body.duel.result.why === mateName.split(' ')[0] + "'s answer calls the driver first. Ann's answer only writes." && r.body.duel.result.tip.length > 3, 'the reason names the people, not A and B, and there is a tip');
  ok((await api.duelJudge(did, fake)) === null && (await xpOf(mate.id)) === xm + 15, 'a judged duel is not judged again');
  ok((await q(`SELECT count(*)::int n FROM notices WHERE user_id = $1 AND text LIKE 'You won the duel%'`, [mate.id])).rows[0].n === 1 && (await q(`SELECT count(*)::int n FROM notices WHERE user_id = $1 AND text LIKE 'The duel is judged%'`, [ann.id])).rows[0].n === 1, 'both get a notice with the result');
  const bad = (await q(`SELECT id FROM train_duels WHERE id <> $1 LIMIT 1`, [did])).rows[0].id; await q(`UPDATE train_duels SET a_text = 'x', b_text = 'y' WHERE id = $1`, [bad]);
  ok((await api.duelJudge(bad, async () => ({ content: [{ type: 'text', text: 'no verdict' }] }))) === null && (await q(`SELECT verdict, judge_tries FROM train_duels WHERE id = $1`, [bad])).rows[0].judge_tries === 1, 'an answer of the model that is not a verdict changes nothing, and the try is counted');
  await api.duelJudge(bad, async () => ({ content: [{ type: 'tool_use', input: { winner: 'draw', reason: 'Both ask the same question.', a_score: 4, b_score: 4, a_tip: 't', b_tip: 't' } }] }));
  ok((await q(`SELECT count(*)::int n FROM train_xp WHERE ref = $1 AND xp = 5`, ['duelwin:' + bad])).rows[0].n === 2, 'a draw gives 5 XP to each');
  r = await A('/api/train/duels'); ok(r.body.duels.find((x) => x.id === did).verdict.winner === mateName, 'the admin sees who won and why');
  r = await A('/api/train/duels'); ok(r.status === 200 && r.body.duels.length === 2 && r.body.duels.some((x) => x.a.text && x.b.text), 'the admin reads the duels');
  ok((await ann.s('/api/train/duels')).status === 403, 'a dispatcher does not read other pairs');
  const eve = await mk('Eve'); await api.duelPairs(); r = await eve.s('/api/train/duel'); ok(r.status === 200 && r.body.duel === null, 'a fifth dispatcher waits for next Monday (no partner)');
  await db.pool.end();
})().catch((e) => { console.error(e); process.exit(1); });
