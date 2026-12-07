// The attention and memory games with levels: every game is played through the site, nothing leaks before it is
// answered, and the level goes up after three right at once and down after two misses.
//   DATABASE_URL=... node test/train-games.js http://localhost:3999 admin@example.com password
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
  const A = session(); await A('/api/login', { method: 'POST', body: { email, password: pw } });
  const person = async (name) => { const em = `g${stamp}${++seq}@example.com`; await A('/api/users', { method: 'POST', body: { name, email: em, password: 'game-pass-12345', role: 'dispatcher' } });
    const s = session(); await s('/api/login', { method: 'POST', body: { email: em, password: 'game-pass-12345' } }); const id = (await pool.query('SELECT id FROM users WHERE email = $1', [em])).rows[0].id; return { s, id }; };
  const day = (await A('/api/train/me')).body.today;
  const force = (id, tasks) => pool.query(`INSERT INTO train_days (user_id, day, tasks) VALUES ($1, $2, $3::jsonb) ON CONFLICT (user_id, day) DO UPDATE SET tasks = EXCLUDED.tasks`, [id, day, JSON.stringify(tasks)]);
  const skill = async (id, k) => (await pool.query('SELECT level, run FROM train_skill WHERE user_id = $1 AND skill = $2', [id, k])).rows[0];
  const setSkill = (id, k, level, run) => pool.query(`INSERT INTO train_skill (user_id, skill, level, run) VALUES ($1, $2, $3, $4) ON CONFLICT (user_id, skill) DO UPDATE SET level = $3, run = $4`, [id, k, level, run]);
  // the answer as the page sends it (a sentence for the one-line game, the quick answers and the counts for two things at once)
  const rightOf = (e) => (e.input === 'line' ? e.explain.match(/"(.*)"/)[1] : e.input === 'dual' ? { quick: e.answer.yes.map((y) => (y ? 1 : 0)), totals: e.answer.totals.map(String) } : e.answer);
  const wrongOf = (e) => (e.input === 'text' ? e.answer.map(() => 'X1') : e.input === 'quiz' ? e.answer.map((x) => (x + 1) % 4) : ['nope']);

  // a new day: both games and their levels are fixed at the first look
  const p0 = await person('Gina Games'); let r = await p0.s('/api/train/today');
  ok(T.EYE_SET.includes(r.body.eye.kind) && T.MEM_SET.includes(r.body.mem.kind) && r.body.eye.state.lvl === 1 && r.body.mem.state.lvl === 1, 'a new dispatcher starts both games at level 1');
  ok(r.body.eye.kind === T.kindFor('eye', p0.id, day) && r.body.mem.kind === T.kindFor('mem', p0.id, day) && r.body.skills.eye.toNext === 3, 'the game of the day comes from the rotation, three right to the next level');
  await setSkill(p0.id, 'eye', 4, 0); r = await p0.s('/api/train/today'); ok(r.body.eye.state.lvl === 1, 'the level of a day that was started does not change');

  // every attention game, at an easy and a hard level
  for (const kind of T.EYE_SET) for (const lvl of [1, 5]) {
    const p = await person(`Eve ${kind} ${lvl}`); await force(p.id, { eye: { kind, lvl }, mem: { kind: 'memory', lvl: 1 } });
    r = await p.s('/api/train/today'); const e = T.eyeFor(p.id, day, kind, lvl); const pubText = JSON.stringify(r.body.eye);
    ok(r.body.eye.kind === kind && r.body.eye.state.lvl === lvl && r.body.eye.answer === undefined && r.body.eye.explain === undefined && !pubText.includes(e.explain), `${kind}, level ${lvl}: shown without the answer`);
    r = await p.s('/api/train/eye', { method: 'POST', body: { slot: 'eye', answer: rightOf(e) } });
    ok(r.status === 200 && r.body.right && r.body.done && r.body.pts === 10 && r.body.bonus === lvl - 1 && r.body.level && r.body.level.was === 1, `${kind}, level ${lvl}: the right answer is taken${lvl > 1 ? ', with the bonus of the level' : ''}`);
  }
  // every memory game: nothing of the second half before the clock ran, nothing of the first half after
  for (const kind of T.MEM_SET) for (const lvl of [1, 3, 5]) {
    const p = await person(`Mem ${kind} ${lvl}`); await force(p.id, { eye: { kind: 'scope', lvl: 1 }, mem: { kind, lvl } });
    const e = T.memFor(p.id, day, kind, lvl); r = await p.s('/api/train/today'); const m = r.body.mem;
    ok(m.kind === kind && m.timed && e.before.every((k) => m[k] !== undefined) && e.after.every((k) => m[k] === undefined) && m.seconds === e.seconds, `${kind}, level ${lvl}: first only what there is to remember`);
    r = await p.s('/api/train/eye', { method: 'POST', body: { slot: 'mem', answer: e.answer } }); ok(r.status === 400, `${kind}, level ${lvl}: no answer before it was shown`);
    await p.s('/api/train/eye/ask', { method: 'POST', body: { slot: 'mem' } }); r = await p.s('/api/train/today');
    ok(e.before.every((k) => r.body.mem[k] === undefined) && e.after.every((k) => r.body.mem[k] !== undefined), `${kind}, level ${lvl}: then it is hidden for good`);
    r = await p.s('/api/train/eye', { method: 'POST', body: { slot: 'mem', answer: rightOf(e) } }); ok(r.status === 200 && r.body.right && r.body.bonus === lvl - 1, `${kind}, level ${lvl}: the right answer is taken`);
  }
  // typing a number back: spaces, dashes and small letters do not matter
  { const p = await person('Nia Number'); await force(p.id, { eye: { kind: 'scope', lvl: 1 }, mem: { kind: 'number', lvl: 5 } }); const e = T.memFor(p.id, day, 'number', 5);
    await p.s('/api/train/eye/ask', { method: 'POST', body: { slot: 'mem' } });
    r = await p.s('/api/train/eye', { method: 'POST', body: { slot: 'mem', answer: [e.items[0].value.replace(/-/g, ' '), ' ' + e.items[1].value.toLowerCase() + ' '] } }); ok(r.body.right === true, 'a number typed with spaces or small letters is right');
    const p2 = await person('Ned Number'); await force(p2.id, { eye: { kind: 'scope', lvl: 1 }, mem: { kind: 'number', lvl: 1 } }); const e2 = T.memFor(p2.id, day, 'number', 1);
    await p2.s('/api/train/eye/ask', { method: 'POST', body: { slot: 'mem' } });
    r = await p2.s('/api/train/eye', { method: 'POST', body: { slot: 'mem', answer: [e2.answer[0].slice(0, -1) + (e2.answer[0].slice(-1) === '1' ? '2' : '1')] } }); ok(r.body.right === false && r.body.left === 1, 'one wrong digit is wrong'); }

  // the level: three right at once in a row is one up
  { const p = await person('Lea Level'); await setSkill(p.id, 'eye', 2, 2); await force(p.id, { eye: { kind: 'zones', lvl: 2 }, mem: { kind: 'memory', lvl: 1 } }); const e = T.eyeFor(p.id, day, 'zones', 2);
    r = await p.s('/api/train/eye', { method: 'POST', body: { slot: 'eye', answer: e.answer } }); const sk = await skill(p.id, 'eye');
    ok(r.body.level.was === 2 && r.body.level.now === 3 && sk.level === 3 && sk.run === 0, 'the third right in a row: one level up, and the count starts again');
    const xp = (await pool.query(`SELECT xp FROM train_xp WHERE user_id = $1 AND kind = 'level'`, [p.id])).rows[0]; ok(xp && xp.xp === 1, 'a level 2 game right at once pays 1 XP more'); }
  // right on the second try: neither up nor down
  { const p = await person('Sol Second'); await setSkill(p.id, 'eye', 3, 2); await force(p.id, { eye: { kind: 'mismatch', lvl: 3 }, mem: { kind: 'memory', lvl: 1 } }); const e = T.eyeFor(p.id, day, 'mismatch', 3);
    await p.s('/api/train/eye', { method: 'POST', body: { slot: 'eye', answer: wrongOf(e) } }); r = await p.s('/api/train/eye', { method: 'POST', body: { slot: 'eye', answer: e.answer } }); const sk = await skill(p.id, 'eye');
    ok(r.body.right && r.body.pts === 5 && r.body.bonus === 0 && sk.level === 3 && sk.run === 0, 'right on the second try: half the points, no bonus, the level stays and the row is broken'); }
  // two misses in a row: one down, never under 1
  { const p = await person('Max Miss'); await setSkill(p.id, 'mem', 3, -1); await force(p.id, { eye: { kind: 'scope', lvl: 1 }, mem: { kind: 'changed', lvl: 3 } }); const e = T.memFor(p.id, day, 'changed', 3);
    await p.s('/api/train/eye/ask', { method: 'POST', body: { slot: 'mem' } }); await p.s('/api/train/eye', { method: 'POST', body: { slot: 'mem', answer: wrongOf(e) } });
    r = await p.s('/api/train/eye', { method: 'POST', body: { slot: 'mem', answer: wrongOf(e) } }); let sk = await skill(p.id, 'mem');
    ok(r.body.done && !r.body.right && r.body.level.now === 2 && sk.level === 2 && sk.run === 0, 'the second miss in a row: one level down');
    const p2 = await person('Lou Low'); await setSkill(p2.id, 'eye', 1, -1); await force(p2.id, { eye: { kind: 'wrongdriver', lvl: 1 }, mem: { kind: 'memory', lvl: 1 } });
    await p2.s('/api/train/eye', { method: 'POST', body: { slot: 'eye', answer: ['nope'] } }); await p2.s('/api/train/eye', { method: 'POST', body: { slot: 'eye', answer: ['nope'] } }); sk = await skill(p2.id, 'eye');
    ok(sk.level === 1, 'level 1 is the lowest');
    const p3 = await person('Tia Top'); await setSkill(p3.id, 'eye', 5, 2); await force(p3.id, { eye: { kind: 'zones', lvl: 5 }, mem: { kind: 'memory', lvl: 1 } }); const e3 = T.eyeFor(p3.id, day, 'zones', 5);
    r = await p3.s('/api/train/eye', { method: 'POST', body: { slot: 'eye', answer: e3.answer } }); ok(r.body.level.now === 5 && r.body.level.toNext === null && r.body.bonus === 4, 'level 5 is the highest'); }
  // a day from before the levels reads as it did, and does not move a level
  { const p = await person('Olga Old'); await force(p.id, { eye: { kind: 'filter', tries: 1, right: false }, mem: {} }); const e = T.eyeFor(p.id, day, 'filter');
    r = await p.s('/api/train/today'); ok(r.body.eye.kind === 'filter' && r.body.eye.state.lvl === null && r.body.mem.state.lvl === 1, 'a game started before the levels keeps going without one; the part not started yet gets one');
    r = await p.s('/api/train/eye', { method: 'POST', body: { slot: 'eye', answer: e.answer } }); ok(r.body.right && r.body.level === null && !(await skill(p.id, 'eye')), 'and it moves no level'); }
  // the profile and the day afterwards
  { r = await p0.s('/api/train/me'); ok(r.body.skills && r.body.skills.eye.level === 4 && r.body.skills.mem.level === 1, 'the profile shows the level of each game'); }
  await pool.end();
})().catch((e) => { console.error(e); process.exit(1); });
