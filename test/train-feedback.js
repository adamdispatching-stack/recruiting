// The feedback box on a dispatcher's profile: the coach's feedback, the coach's answer to what he wants to improve
// and the manager's review, each new until he marks it as read. And the AI prompt for that recording.
//   DATABASE_URL=... node test/train-feedback.js http://localhost:3999 admin@example.com password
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
  // the prompt: only the "improve" recording asks for the coach's answer, and the answer is cleaned
  const g = T.voiceSumBody('improve', 'I want to get better at ETAs', 'english'), n = T.voiceSumBody('update', 'The day went fine', 'english');
  ok(g.tools[0].input_schema.required.includes('coach_advice') && /coach_advice/.test(g.system) && /Do not state or invent company rules/.test(g.system), 'the recording about what to improve asks the AI for a coach\'s answer, without company rules');
  ok(!n.tools[0].input_schema.properties.coach_advice && !/coach/.test(n.system), 'the audio note of the day does not');
  const c = T.voiceClean({ summary: 'He wants better ETAs.', points: [], attention: '', english: true, empty: false, coach_advice: 'Ask where he is and what is left.', coach_steps: ['Ask for the mile marker', 'Add the stops', 'Write the ETA down', 'a fourth'] });
  ok(c.coach && c.coach.advice && c.coach.steps.length === 3, 'the answer is kept with at most three steps');
  ok(!T.voiceClean({ summary: 'Nothing.', points: [], attention: '', english: true, empty: true, coach_advice: 'Advice' }).coach, 'an empty recording gets no answer');

  const A = session(); await A('/api/login', { method: 'POST', body: { email, password: pw } });
  const mk = async (name, i) => { const em = `f${stamp}${i}@example.com`; await A('/api/users', { method: 'POST', body: { name, email: em, password: 'feed-pass-12345', role: 'dispatcher' } });
    const s = session(); await s('/api/login', { method: 'POST', body: { email: em, password: 'feed-pass-12345' } }); return { s, id: (await pool.query('SELECT id FROM users WHERE email = $1', [em])).rows[0].id }; };
  const fay = await mk('Fay Feedback', 1), tom = await mk('Tom Other', 2);
  const day = (await A('/api/train/me')).body.today; const fb = (t) => JSON.stringify({ good: 'Good ' + t, fix: 'Fix ' + t, tomorrow: 'Tomorrow ' + t });
  for (const [back, t] of [[1, 'one'], [3, 'three'], [20, 'twenty']]) await pool.query(`INSERT INTO train_days (user_id, day, tasks, score, done_at, feedback) VALUES ($1, $2, '{}'::jsonb, 80, now(), $3::jsonb)`, [fay.id, T.addDays(day, -back), fb(t)]);
  const vid = (await pool.query(`INSERT INTO train_voice (user_id, day, mime, seconds, size, data, kind, transcript, summary, ai_state) VALUES ($1, $2, 'audio/webm', 70, 10, $3, 'improve', 'text', $4::jsonb, 'done') RETURNING id`,
    [fay.id, T.addDays(day, -1), Buffer.from('0123456789'), JSON.stringify({ summary: 'She wants clearer ETAs.', points: [], attention: '', english: true, empty: false, coach: { advice: 'Ask where he is.', steps: ['Ask for the exit number'] } })])).rows[0].id;
  await pool.query(`INSERT INTO tg_people (tg_id, name, role, user_id, profile, profile_at) VALUES ($1, 'Fay Feedback', 'staff', $2, $3::jsonb, now() - interval '30 days')`,
    [900000 + +stamp, fay.id, JSON.stringify({ strengths: ['Answers fast'], improve: ['Give the reason with the instruction'], feedback: { goal: 'Every update has a time' }, tip: 'Read it once before sending' })]);

  let r = await fay.s('/api/train/me'); let f = r.body.feedback; const kinds = (list) => list.map((x) => x.kind + ':' + x.day).join(' ');
  ok(f && f.items.length === 5 && f.fresh === 4, 'the profile lists the coach\'s feedback, the coach\'s answer and the manager\'s review: 5 pieces, 4 of them new');
  ok(f.items.find((x) => x.day === T.addDays(day, -20)).fresh === false && f.items.find((x) => x.kind === 'review').fresh === true, 'a training of 20 days ago is not shown as new; the manager\'s review is new until it is read, however old');
  const grow = f.items.find((x) => x.kind === 'grow'); ok(grow && grow.coach.advice === 'Ask where he is.' && grow.said === 'She wants clearer ETAs.', 'the coach\'s answer comes with what she said');
  ok(f.items[0].day >= f.items[1].day && f.items[1].day >= f.items[2].day, 'newest first');
  r = await fay.s('/api/train/nudge'); ok(r.body.feedback === 4, 'the Home tab knows there is new feedback');

  // marking as read
  const one = f.items.find((x) => x.kind === 'coach' && x.day === T.addDays(day, -1));
  r = await tom.s('/api/train/feedback/read', { method: 'POST', body: { kind: one.kind, ref: one.ref } }); ok(r.status === 404, 'another dispatcher cannot mark it: it is not his');
  r = await fay.s('/api/train/feedback/read', { method: 'POST', body: { kind: 'coach', ref: '1999-01-01' } }); ok(r.status === 404, 'feedback that does not exist cannot be marked');
  r = await fay.s('/api/train/feedback/read', { method: 'POST', body: { kind: one.kind, ref: one.ref } }); ok(r.status === 200 && r.body.fresh === 3, 'she marks one as read: 3 new left');
  r = await fay.s('/api/train/feedback/read', { method: 'POST', body: { kind: one.kind, ref: one.ref } }); ok(r.status === 200 && r.body.fresh === 3, 'marking it twice changes nothing');
  r = await fay.s('/api/train/me'); const got = r.body.feedback.items.find((x) => x.kind === 'coach' && x.ref === one.ref); ok(got.readAt && !got.fresh, 'it is kept as read, with the day she read it');
  r = await A(`/api/train/me?user=${fay.id}`); ok(r.body.feedback.fresh === 3 && r.body.feedback.items.find((x) => x.ref === one.ref).readAt, 'the admin sees what she read and what she did not');
  r = await A('/api/train/feedback/read', { method: 'POST', body: { kind: 'review', ref: f.items.find((x) => x.kind === 'review').ref } }); ok(r.status === 404, 'the admin cannot mark her feedback as read for her');
  r = await fay.s('/api/train/feedback/read', { method: 'POST', body: { all: true } }); ok(r.status === 200 && r.body.marked === 3 && r.body.fresh === 0, 'mark all as read: nothing new left');
  r = await fay.s('/api/train/nudge'); ok(r.body.feedback === 0, 'and the dot on Home goes away');

  // a new piece comes in as new, the read ones stay read
  await pool.query(`INSERT INTO train_days (user_id, day, tasks, score, done_at, feedback) VALUES ($1, $2, '{}'::jsonb, 90, now(), $3::jsonb) ON CONFLICT (user_id, day) DO UPDATE SET feedback = EXCLUDED.feedback, score = 90, done_at = now()`, [fay.id, day, fb('today')]);
  await pool.query(`UPDATE tg_people SET profile = $2::jsonb, profile_at = now() WHERE user_id = $1`, [fay.id, JSON.stringify({ strengths: [], improve: ['Shorter messages'], feedback: { goal: '' }, tip: '' })]);
  await pool.query(`UPDATE train_voice SET at = now() + interval '5 seconds', summary = jsonb_set(summary, '{coach,advice}', '"A new answer."') WHERE id = $1`, [vid]);
  r = await fay.s('/api/train/me'); f = r.body.feedback;
  ok(f.fresh === 3 && f.items.filter((x) => x.fresh).map((x) => x.kind).sort().join() === 'coach,grow,review', 'today\'s feedback, a new review and a recording made again all come in as new');
  ok(f.items.filter((x) => x.readAt).length === 2, 'what she read before stays read');
  r = await tom.s('/api/train/me'); ok(r.body.feedback.items.length === 0, 'someone with no feedback has an empty box');
  r = await tom.s(`/api/train/me?user=${fay.id}`); ok(r.status === 200 && r.body.feedback === undefined, 'a teammate never sees her feedback');
  await pool.end();
})().catch((e) => { console.error(e); process.exit(1); });
