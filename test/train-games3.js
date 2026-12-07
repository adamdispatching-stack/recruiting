// The two communication games (Fix the message, Say it in one line) and Two things at once.
//   DATABASE_URL=... node test/train-games3.js http://localhost:3999 admin@example.com password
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
const stamp = Date.now().toString().slice(-6); let seq = 0;
(async () => {
  // ----- the generators, over many people and days -----
  let bad = 0, n = 0; const model = (e) => e.explain.match(/"(.*)"/)[1];
  for (let u = 1; u <= 40; u++) for (const L of [1, 2, 3, 4, 5]) {
    const day = T.addDays('2026-01-01', u * 3 + L); n += 1;
    const f = T.eyeFor(u, day, 'fixmsg', L);
    if (f.questions.length !== [1, 2, 2, 2, 3][L - 1] || f.questions.some((q, i) => new Set(q.options).size !== q.options.length || q.options.length < 3 || !(f.answer[i] >= 0) || /\{\w+\}/.test(q.q + q.options.join(' ')))) bad += 1;
    const o = T.eyeFor(u, day, 'oneline', L); const m = model(o);
    if (!T.lineCheck(o, m).right || m.split(/\s+/).length > o.words || T.eyeRight(o, 'The truck is late.') || T.eyeRight(o, o.text)) bad += 1;
    // the old ETA instead of the new one is not accepted
    const oldEta = o.text.match(/(?:not |told me )(\d\d:\d\d)/)[1]; if (T.lineCheck(o, m.replace(/\d\d:\d\d\.$/, oldEta + '.')).right) bad += 1;
    const d = T.memFor(u, day, 'twoat', L);
    if (d.steps.length !== d.answer.yes.length || d.answer.totals.some((x) => x < 0) || d.fields.length !== d.answer.totals.length || d.steps.some((s) => s.yes !== undefined) || /Is \d+:\d\d later than 0:/.test(JSON.stringify(d.steps))) bad += 1;
  }
  ok(bad === 0, `the three games are sound at every level (${n} people and days each)`);
  ok(new Set(T.FIX_MSGS.map((m) => m.best)).size === T.FIX_MSGS.length && T.FIX_MSGS.every((m) => m.easy.length === 2 && m.hard.length === 2 && m.why), 'every message has one right version, two plainly bad ones and two that are close');
  ok(T.EYE_SET.includes('fixmsg') && T.EYE_SET.includes('oneline') && T.MEM_SET.includes('twoat'), 'they are in the rotation of the day');
  const o = T.eyeFor(7, '2026-03-03', 'oneline', 3), m = model(o);
  ok(/Missing: .*the new ETA/.test(T.lineCheck(o, m.replace(/\d\d:\d\d/, 'soon')).note) && /more than one sentence/.test(T.lineCheck(o, m + ' Sorry about that.').note) && /Too long/.test(T.lineCheck(o, m.replace('.', ' ' + 'and so on '.repeat(12) + '.')).note), 'the one-line game says what is missing, that it is two sentences, or that it is too long');
  const h = +m.match(/(\d\d):(\d\d)\.$/)[1], mm = m.match(/(\d\d):(\d\d)\.$/)[2];
  ok(T.lineCheck(o, m.replace(/\d\d:\d\d\.$/, `${((h + 11) % 12) + 1}:${mm} PM.`)).right && T.lineCheck(o, m.toUpperCase()).right, 'the time may be written as 4:30 PM, and capitals do not matter');

  // ----- through the site -----
  const A = session(); await A('/api/login', { method: 'POST', body: { email, password: pw } });
  const person = async (name) => { const em = `h${stamp}${++seq}@example.com`; await A('/api/users', { method: 'POST', body: { name, email: em, password: 'game-pass-12345', role: 'dispatcher' } });
    const s = session(); await s('/api/login', { method: 'POST', body: { email: em, password: 'game-pass-12345' } }); const id = (await pool.query('SELECT id FROM users WHERE email = $1', [em])).rows[0].id; return { s, id }; };
  const day = (await A('/api/train/me')).body.today;
  const force = (id, tasks) => pool.query(`INSERT INTO train_days (user_id, day, tasks) VALUES ($1, $2, $3::jsonb) ON CONFLICT (user_id, day) DO UPDATE SET tasks = EXCLUDED.tasks`, [id, day, JSON.stringify(tasks)]);
  const eye = (p, answer, slot = 'eye') => p.s('/api/train/eye', { method: 'POST', body: { slot, answer } });

  // Fix the message
  let p = await person('Fiona Fix'); await force(p.id, { eye: { kind: 'fixmsg', lvl: 4 }, mem: { kind: 'memory', lvl: 1 } }); let e = T.eyeFor(p.id, day, 'fixmsg', 4);
  let r = await p.s('/api/train/today'); ok(r.body.eye.area === 'Communication' && r.body.eye.game === 'Fix the message' && r.body.eye.questions.length === 2 && r.body.eye.answer === undefined && !JSON.stringify(r.body.eye).includes(T.FIX_MSGS[0].why), 'Fix the message: shown as a communication game, without the answer');
  r = await eye(p, e.answer.map((x) => (x + 1) % 3)); ok(r.body.right === false && r.body.left === 1, 'Fix the message: a wrong pick leaves one more try');
  r = await eye(p, e.answer); ok(r.body.right && r.body.pts === 5 && r.body.explain === e.explain, 'Fix the message: right at the second try, half the points, with the reason');

  // Say it in one line
  p = await person('Olga Oneline'); await force(p.id, { eye: { kind: 'oneline', lvl: 3 }, mem: { kind: 'memory', lvl: 1 } }); e = T.eyeFor(p.id, day, 'oneline', 3);
  r = await p.s('/api/train/today'); ok(r.body.eye.input === 'line' && r.body.eye.text === e.text && r.body.eye.words === 24 && !JSON.stringify(r.body.eye).includes(model(e)), 'One line: the call and the word limit are shown, the model sentence is not');
  ok((await eye(p, '   ')).status === 400 && (await eye(p, ['a'])).status === 400, 'One line: an empty answer is not a try');
  r = await eye(p, 'The truck is late, sorry.'); ok(r.status === 200 && !r.body.right && !r.body.done && /Missing: what happened, where the truck is, the new ETA, the load ID\./.test(r.body.note), 'One line: a miss says what is missing');
  r = await p.s('/api/train/today'); ok(r.body.eye.state.note === (await Promise.resolve('Missing: what happened, where the truck is, the new ETA, the load ID.')), 'One line: the note is still there after a reload');
  r = await eye(p, model(e)); ok(r.body.right && r.body.done && r.body.pts === 5, 'One line: a sentence with all four facts is right');
  r = await p.s('/api/train/today'); ok(r.body.eye.state.given === model(e) && r.body.eye.state.explain === e.explain, 'One line: the sentence that was sent is kept whole');

  // Two things at once
  const quickOf = (x, miss = 0) => x.answer.yes.map((y, i) => (i < miss ? (y ? 0 : 1) : y ? 1 : 0));
  p = await person('Tara Two'); await force(p.id, { eye: { kind: 'scope', lvl: 1 }, mem: { kind: 'twoat', lvl: 3 } }); e = T.memFor(p.id, day, 'twoat', 3);
  r = await p.s('/api/train/today'); ok(r.body.mem.steps.length === 7 && r.body.mem.start.length === 2 && r.body.mem.fields === undefined && !JSON.stringify(r.body.mem).includes('"yes"'), 'Two things at once: the steps are shown without the answers to the quick questions');
  ok((await eye(p, { quick: quickOf(e), totals: e.answer.totals }, 'mem')).status === 400, 'Two things at once: no answer before the run');
  await p.s('/api/train/eye/ask', { method: 'POST', body: { slot: 'mem' } }); r = await p.s('/api/train/today'); ok(r.body.mem.steps === undefined && r.body.mem.start === undefined && r.body.mem.fields.length === 2, 'Two things at once: after the run the steps are gone');
  ok((await eye(p, { quick: quickOf(e), totals: ['', '3'] }, 'mem')).status === 400 && (await eye(p, [1, 2], 'mem')).status === 400, 'Two things at once: every count must be given');
  r = await eye(p, { quick: quickOf(e, 1), totals: e.answer.totals.map((x) => x + 1) }, 'mem'); ok(!r.body.right && !r.body.done && /quick answers were fine/.test(r.body.note), 'Two things at once: a wrong count with one quick miss leaves a second try');
  r = await eye(p, { quick: quickOf(e, 5), totals: e.answer.totals }, 'mem'); ok(r.body.right && r.body.pts === 5, 'Two things at once: the second try is for the counts only, the quick answers of the run stand');
  p = await person('Tom Two'); await force(p.id, { eye: { kind: 'scope', lvl: 1 }, mem: { kind: 'twoat', lvl: 1 } }); e = T.memFor(p.id, day, 'twoat', 1); await p.s('/api/train/eye/ask', { method: 'POST', body: { slot: 'mem' } });
  r = await eye(p, { quick: quickOf(e, 2), totals: e.answer.totals }, 'mem'); ok(!r.body.right && r.body.done && r.body.pts === 0 && /missed 2 quick questions/.test(r.body.note) && r.body.level, 'Two things at once: two quick misses end it, even with the right count');
  ok((await eye(p, { quick: quickOf(e), totals: e.answer.totals }, 'mem')).status === 400, 'Two things at once: and there is no second try after that');
  p = await person('Tess Two'); await force(p.id, { eye: { kind: 'scope', lvl: 1 }, mem: { kind: 'twoat', lvl: 5 } }); e = T.memFor(p.id, day, 'twoat', 5); await p.s('/api/train/eye/ask', { method: 'POST', body: { slot: 'mem' } });
  r = await eye(p, { quick: quickOf(e).map((x, i) => (i === 3 ? null : x)), totals: e.answer.totals.map(String) }, 'mem'); ok(r.body.right && r.body.pts === 10 && r.body.bonus === 4, 'Two things at once: one step that ran out of time is the one allowed miss');
  p = await person('Tia Two'); await force(p.id, { eye: { kind: 'scope', lvl: 1 }, mem: { kind: 'twoat', lvl: 2 } }); e = T.memFor(p.id, day, 'twoat', 2); await p.s('/api/train/eye/ask', { method: 'POST', body: { slot: 'mem' } });
  r = await eye(p, { totals: e.answer.totals }, 'mem'); ok(!r.body.right && r.body.done, 'Two things at once: a run that was interrupted counts every quick question as missed');
  await pool.end();
})().catch((e) => { console.error(e); process.exit(1); });

// ----- Book, pass or verify? (the generator only; through the site it is a quiz like Fix the message, covered in train-games.js) -----
(() => {
  const mins = (t) => +t.slice(0, 2) * 60 + +t.slice(3, 5); const get = (rows, k) => rows.find((x) => x[0] === k)[1]; let bad = 0, n = 0; const seen = { 0: 0, 1: 0, v: 0 };
  for (let u = 1; u <= 300; u++) for (const L of [1, 2, 3, 4, 5]) {
    const e = T.eyeFor(u, T.addDays('2026-01-01', u + L), 'bookit', L);
    e.questions.forEach((q, i) => {
      n += 1; const c = q.card, a = e.answer[i]; seen[a > 1 ? 'v' : a] += 1;
      // the answer worked out again from what the card shows, by the company's rules
      const now = mins(c.now), pickup = mins(get(c.load, 'Pickup').split(' at ')[1]), d2 = +get(c.load, 'Delivery').match(/(\d+) loaded/)[1], pay = +get(c.load, 'Pays').replace(/[$,]/g, '');
      const to = get(c.truck, 'To the pickup'), hrs = get(c.truck, 'Drive hours left'), st = get(c.truck, 'Status'), nx = get(c.truck, 'Next commitment');
      const d1 = /^\d/.test(to) ? +to.split(' ')[0] : null, hours = /^\d/.test(hrs) ? parseFloat(hrs) : null, shop = /shop/.test(st), urgent = /must be home/.test(st);
      const fail = (pay / d2 < 2.9999 && !urgent) || (d1 !== null && now + d1 * 1.2 + 20 > pickup) || (d1 !== null && hours !== null && hours < (d1 + d2) / 50)
        || (nx !== 'none' && pickup + d2 * 1.2 + +nx.match(/, (\d+) miles/)[1] * 1.2 + 20 > mins(nx.match(/at (\d\d:\d\d),/)[1]));
      const want = fail ? 'Pass' : shop ? (L <= 2 ? 'Verify one fact first' : 'Verify: is the truck out of the shop') : hours === null ? (L <= 2 ? 'Verify one fact first' : 'Verify: the driver\'s hours') : d1 === null ? 'Verify: where the truck is' : 'Book it';
      if (q.options[a] !== want || /NaN|undefined/.test(JSON.stringify(c) + e.explain)) { bad += 1; if (bad < 4) console.log('  ', L, JSON.stringify(c), q.options[a], want); }
    });
  }
  ok(bad === 0, `Book, pass or verify: every answer follows the rules printed with the game (${n} loads: 50 mph, 20 minutes spare, $3.00 a mile unless urgent, the shop is verified)`);
  ok([seen[0], seen[1], seen.v].every((x) => x > n * 0.25 && x < n * 0.42), `Book, pass or verify: no answer is the safe guess (book ${seen[0]}, pass ${seen[1]}, verify ${seen.v})`);
  const e = T.eyeFor(4, '2026-05-05', 'bookit', 5); ok(e.questions.length === 3 && e.questions[0].options.length === 5 && T.eyeFor(4, '2026-05-05', 'bookit', 1).questions[0].options.length === 3 && e.area === 'Decisions' && T.EYE_SET.includes('bookit'), 'Book, pass or verify: one load and three answers at level 1; three loads and which fact to verify at level 5');
})();
