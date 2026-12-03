// The reward shop, rare badges, the month as a story, "a month ago you said", and the live line.
//   DATABASE_URL=... node test/wow.js http://localhost:3999 admin@example.com password
const [, , base = 'http://localhost:3999', email = 'admin@example.com', pw = 'test-password-123'] = process.argv;
const db = require('../src/db'); const T = require('../src/train');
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
  const mk = async (n) => { const em = `${n.toLowerCase()}${u}@example.com`; const id = (await A('/api/users', { method: 'POST', body: { name: `${n} Wow${u}`, email: em, password: 'wows-pass-1234', role: 'dispatcher' } })).body.id;
    await q(`UPDATE users SET created_at = now() - interval '90 days' WHERE id = $1`, [id]);
    const s = session(); await s('/api/login', { method: 'POST', body: { email: em, password: 'wows-pass-1234' } }); return { id, s, name: `${n} Wow${u}` }; };
  const ann = await mk('Ann'), ben = await mk('Ben');
  const day = (await ann.s('/api/train/me')).body.today; const post = (who, path, body) => who(path, { method: 'POST', body });
  const tasks = (why) => JSON.stringify({ eye: { pts: 10 }, mem: { pts: 10 }, case: { id: 'vague_eta', firstPts: 10, whyRight: why, pts: why ? 40 : 30, selfTicks: 3 }, reflect: { pts: 10, done: true } });
  const did = (id, d, score, why = true) => q(`INSERT INTO train_days (user_id, day, tasks, score, done_at) VALUES ($1, $2, $3::jsonb, $4, now()) ON CONFLICT (user_id, day) DO UPDATE SET tasks = EXCLUDED.tasks, score = EXCLUDED.score, done_at = now()`, [id, d, tasks(why), score]);
  const xp = (id, n, ref, kind = 'task') => q(`INSERT INTO train_xp (user_id, day, kind, ref, xp) VALUES ($1, $2, $3, $4, $5)`, [id, day, kind, ref, n]);

  // ---------- the shop ----------
  ok((await post(A, '/api/train/shop/reward', { name: 'Late start', cost: 5 })).status === 400, 'a reward needs a real price');
  let r = await post(A, '/api/train/shop/reward', { name: 'Start one hour later', note: 'Agree the day first', cost: 50, perMonth: 1 }); const rid = r.body.id; ok(r.status === 200 && rid, 'the admin adds a reward');
  ok((await post(ann.s, '/api/train/shop/reward', { name: 'Free money', cost: 10 })).status === 403 && (await ann.s('/api/train/shop/admin')).status === 403, 'a dispatcher cannot change the shop');
  r = await post(ann.s, '/api/train/shop/buy', { id: rid }); ok(r.status === 409 && /50 more XP/.test(r.body.error), 'without the XP: told how much is missing');
  await xp(ann.id, 120, 'seed:1'); r = await ann.s('/api/train/shop');
  ok(r.body.balance === 120 && r.body.rewards.length === 1 && r.body.rewards[0].left === 1, 'the shop shows the balance and what is offered');
  r = await post(ann.s, '/api/train/shop/buy', { id: rid }); const o1 = r.body.id; ok(r.status === 200 && r.body.balance === 70, 'he asks for the reward: 50 XP are held');
  ok((await post(ann.s, '/api/train/shop/buy', { id: rid })).status === 409, 'once a month means once');
  r = await ann.s('/api/train/me'); ok(r.body.coins === 70 && r.body.xp.total === 120 && r.body.level.xp === 120, 'the level still counts all XP; only the balance went down');
  r = await A('/api/train/shop/admin'); ok(r.body.orders.some((o) => o.id === o1 && o.state === 'wait' && o.who === ann.name), 'the admin sees the request waiting');
  ok((await q(`SELECT count(*)::int n FROM notices WHERE text LIKE $1`, [`${ann.name} asks for a reward%`])).rows[0].n >= 1, 'and gets a notice');
  ok((await post(A, `/api/train/shop/order/${o1}`, { give: false })).status === 200 && (await ann.s('/api/train/shop')).body.balance === 120, 'refused: the XP are back');
  r = await post(ann.s, '/api/train/shop/buy', { id: rid }); const o2 = r.body.id; await post(A, `/api/train/shop/order/${o2}`, { give: true });
  r = await ann.s('/api/train/shop'); ok(r.body.balance === 70 && r.body.orders.find((o) => o.id === o2).state === 'given' && r.body.rewards[0].left === 0, 'given: it is his, and the month\'s one is used');
  ok((await post(A, `/api/train/shop/order/${o2}`, { give: false })).status === 409, 'a request is decided once');
  ok((await q(`SELECT count(*)::int n FROM notices WHERE user_id = $1 AND text LIKE 'Your reward is yours%'`, [ann.id])).rows[0].n === 1, 'he is told it was approved');
  await post(A, '/api/train/shop/reward', { id: rid, name: 'Start one hour later', cost: 50, perMonth: 1, active: false });
  ok((await ann.s('/api/train/shop')).body.rewards.length === 0, 'a reward taken out of the shop is no longer offered');

  // ---------- rare badges ----------
  r = await ben.s('/api/train/me'); ok(r.body.secrets.earned.length === 0 && r.body.secrets.hidden === 8, 'rare badges: eight hidden, none named');
  await xp(ben.id, 10, 'replay:vague_eta:x', 'replay'); const xb = (await ben.s('/api/train/me')).body;
  ok(xb.secrets.earned.length === 1 && xb.secrets.earned[0].id === 'comeback' && xb.secrets.earned[0].fresh === true && xb.secrets.hidden === 7, 'fixing a case that came back reveals one, +15 XP');
  r = await ben.s('/api/train/me'); ok(r.body.secrets.earned[0].fresh === false && r.body.xp.total === 25, 'it is announced once, and the 15 XP are counted once');
  r = await ann.s('/api/train/me?user=' + ben.id); ok(r.body.secrets.earned.length === 1 && r.body.secrets.earned[0].name === 'Second chance', 'a teammate sees the rare badge he found');
  ok((await ann.s('/api/train/me')).body.secrets.earned.length === 0, 'looking at it does not give it to the teammate');

  // ---------- the month as a story ----------
  const last = new Date(day.slice(0, 7) + '-01T12:00:00Z'); last.setUTCMonth(last.getUTCMonth() - 1); const ym = last.toISOString().slice(0, 7);
  await did(ann.id, ym + '-05', 70); await did(ann.id, ym + '-06', 95); await did(ann.id, ym + '-07', 81);
  await q(`INSERT INTO train_thanks (from_id, to_id, day, text) VALUES ($1, $2, $3, 'Stayed late to hand over the open loads.')`, [ben.id, ann.id, ym + '-06']);
  r = await ann.s('/api/train/story'); const s = r.body.story;
  ok(s && s.month === ym && s.days === 3 && s.best.score === 95 && s.best.day === ym + '-06' && s.avg === 82 && s.thanks.count === 1 && s.thanks.from === ben.name && s.strongest, 'last month as a story: trainings, best day, average, who thanked him');
  ok((await ben.s('/api/train/story')).body.story === null, 'no finished training last month: no story');
  ok((await ann.s('/api/train/story?month=' + day.slice(0, 7))).body.story === null, 'the month that is still running has no story yet');
  r = await ann.s('/api/train/me'); ok(!!r.body.story === (+day.slice(8) <= 10), 'the profile offers it in the first ten days of the month');

  // ---------- a month ago you said ----------
  const then = T.addDays(day, -30);
  await q(`INSERT INTO train_voice (user_id, day, kind, mime, seconds, size, data, ai_state, summary) VALUES ($1, $2, 'improve', 'audio/wav', 40, 5, 'abcde', 'done', $3::jsonb)`, [ben.id, then, JSON.stringify({ summary: 'Wants to answer brokers faster and stop guessing ETAs.', points: [], english: true, empty: false })]);
  await did(ben.id, T.addDays(then, -1), 60, false); await did(ben.id, then, 64, false); await did(ben.id, T.addDays(day, -2), 88); await did(ben.id, T.addDays(day, -1), 90);
  r = await ben.s('/api/train/me'); const lb = r.body.lookBack;
  ok(lb && /answer brokers faster/.test(lb.said) && lb.day === then && lb.then === 62 && lb.now === 89 && lb.skill && lb.skill.name === 'The reason', 'his words from a month ago, next to then and now: ' + (lb ? `${lb.then} to ${lb.now}` : ''));
  ok((await ann.s('/api/train/me')).body.lookBack === null, 'nothing said a month ago: nothing shown');

  // ---------- the live line ----------
  r = await ann.s('/api/train/live'); const lines = r.body.events.map((e) => e.text);
  ok(lines.some((t) => t === `${ben.name} finished the training`) && lines.some((t) => t === `${ben.name} earned a rare badge`), 'the live line: what a teammate just did');
  ok(!lines.some((t) => t.startsWith(ann.name)) && !lines.some((t) => /[0-9]{2}/.test(t.replace(u, ''))), 'never his own events, never a score');
  await db.pool.end();
})().catch((e) => { console.error(e); process.exit(1); });
