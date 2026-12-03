// Habits: saved days for the streak, a missed case that comes back, the weak skill of the week, the dispatcher
// of the week, and what the app's bottom bar asks for.
//   DATABASE_URL=... node test/habits.js http://localhost:3999 admin@example.com password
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
  await db.migrate(); const { q } = db; const api = require('../src/api-train'), jobs = require('../src/train-jobs');
  const A = session(); await A('/api/login', { method: 'POST', body: { email, password: pw } });
  const mk = async (n) => { const em = `${n.toLowerCase()}${u}@example.com`; const id = (await A('/api/users', { method: 'POST', body: { name: `${n} Habit${u}`, email: em, password: 'habit-pass-1234', role: 'dispatcher' } })).body.id;
    await A(`/api/team/${id}/hours`, { method: 'PUT', body: { week: Array.from({ length: 7 }, () => ({ s: '09:00', e: '17:00' })) } }); await q(`UPDATE users SET created_at = now() - interval '60 days' WHERE id = $1`, [id]);
    const s = session(); await s('/api/login', { method: 'POST', body: { email: em, password: 'habit-pass-1234' } }); return { id, s, name: `${n} Habit${u}` }; };
  const ann = await mk('Ann'), ben = await mk('Ben'), cy = await mk('Cy');
  const day = (await ann.s('/api/train/me')).body.today; const week = T.addDays(day, -((new Date(day + 'T12:00:00Z').getUTCDay() + 6) % 7));
  const full = (why) => ({ eye: { pts: 10, right: true, tries: 1 }, mem: { pts: 10, right: true, tries: 1 }, case: { id: 'vague_eta', firstPts: 10, whyRight: why, pts: why ? 40 : 30, selfTicks: 3 }, reflect: { pts: 10, done: true } });
  const did = (id, d, why = true) => q(`INSERT INTO train_days (user_id, day, tasks, score, done_at) VALUES ($1, $2, $3::jsonb, 80, now()) ON CONFLICT (user_id, day) DO UPDATE SET tasks = EXCLUDED.tasks, score = 80, done_at = now()`, [id, d, JSON.stringify(full(why))]);

  // ---------- saved days ----------
  for (let i = 7; i >= 1; i--) await did(ann.id, T.addDays(day, -i));
  let r = await ann.s('/api/train/me'); ok(r.body.streak.current === 7 && r.body.streak.saved === 1 && r.body.streak.toSave === 7, 'seven trainings in a row earn one saved day');
  for (let i = 13; i >= 6; i--) await did(ben.id, T.addDays(day, -i)); await did(ben.id, T.addDays(day, -1)); // 8 in a row, then 4 missed days, then one done
  r = await ben.s('/api/train/me'); const marks = r.body.streak.days.map((x) => x.s);
  ok(marks.filter((x) => x === 'saved').length === 1 && r.body.streak.saved === 0, 'a missed day that the week does not forgive uses the saved day: ' + marks.slice(-6).join(' '));

  // ---------- a missed case comes back ----------
  r = await api.replayAfter(cy.id, day, 'vague_eta', { firstPts: 2, whyRight: true });
  let row = (await q(`SELECT stage, (due - $2::date) days, cleared_at FROM train_replay WHERE user_id = $1 AND case_id = 'vague_eta'`, [cy.id, day])).rows[0];
  ok(r.state === 'new' && r.days === 3 && row.days === 3 && row.stage === 0, 'a wrong first move: the case comes back in 3 days');
  ok((await api.replayAfter(cy.id, day, 'my_mistake', { firstPts: 10, whyRight: true })) === null, 'a case that went right is not put on the list');
  r = await cy.s('/api/train/me'); ok(r.body.replay.waiting === 1, 'the profile says one case will come back');
  await q(`UPDATE train_replay SET due = $2 WHERE user_id = $1`, [cy.id, day]);
  r = await cy.s('/api/train/today'); ok(r.body.case.id === 'vague_eta' && r.body.case.replay === 1, 'on the day it is due, it is today\'s case and marked as back');
  r = await api.replayAfter(cy.id, day, 'vague_eta', { replay: 1, firstPts: 10, whyRight: false });
  row = (await q(`SELECT stage, (due - $2::date) days FROM train_replay WHERE user_id = $1 AND case_id = 'vague_eta'`, [cy.id, day])).rows[0];
  ok(r.state === 'again' && row.days === 10 && row.stage === 1, 'missed again: next time in 10 days');
  r = await api.replayAfter(cy.id, day, 'vague_eta', { replay: 2, firstPts: 10, whyRight: true });
  ok(r.state === 'fixed' && r.xp === 10 && (await q(`SELECT cleared_at FROM train_replay WHERE user_id = $1 AND case_id = 'vague_eta'`, [cy.id])).rows[0].cleared_at && (await q(`SELECT xp FROM train_xp WHERE user_id = $1 AND kind = 'replay'`, [cy.id])).rows[0].xp === 10, 'right this time: off the list, +10 XP');

  // ---------- the weak skill of the week ----------
  for (const i of [8, 9, 10]) await did(cy.id, T.addDays(week, -i), false);
  let f = await api.weekFocusMake(cy.id, week); ok(f && f.skill === 'why' && f.before === 0 && f.fresh === true, 'the lowest skill of the last 30 days becomes the week\'s focus');
  ok((await api.weekFocusMake(cy.id, week)).fresh === false, 'it stays the same for the whole week');
  r = await cy.s('/api/train/me'); ok(r.body.skillWeek && r.body.skillWeek.skill === 'why' && r.body.skillWeek.goal === 10 && r.body.skillWeek.name === 'The reason', 'the profile shows the focus, the starting number and the goal');
  ok((await api.weekFocusMake(ann.id, week)) === null, 'someone whose lowest skill is already high gets no focus week');
  await q(`INSERT INTO train_focus (user_id, week, skill, before) VALUES ($1, $2::date - 7, 'why', 0) ON CONFLICT DO NOTHING`, [cy.id, week]);
  for (const i of [3, 4, 5]) await did(cy.id, T.addDays(week, -i), true);
  await api.weekFocusJudge(); const j = (await q(`SELECT after, won FROM train_focus WHERE user_id = $1 AND week = $2::date - 7`, [cy.id, week])).rows[0];
  ok(j.won === true && j.after === 100 && (await q(`SELECT xp FROM train_xp WHERE user_id = $1 AND kind = 'focus'`, [cy.id])).rows[0].xp === 30, 'the skill went up in 3 trainings: the week is won, +30 XP');

  // ---------- the dispatcher of the week ----------
  await q(`INSERT INTO train_thanks (from_id, to_id, day, text) VALUES ($1, $2, $3::date - 4, 'Covered my calls for an hour.')`, [ann.id, cy.id, week]);
  await api.bestOfWeek(); const best = (await q(`SELECT user_id, points, why FROM train_best WHERE week = $1::date - 7`, [week])).rows[0];
  ok(best && best.user_id && best.points >= 30, 'last week has a dispatcher of the week, by trainings, thanks and knowledge: ' + best.points + ' points');
  ok((await api.bestOfWeek()) === null && (await q(`SELECT count(*)::int n FROM train_best`)).rows[0].n === 1, 'it is decided once');
  r = await ann.s('/api/train/board'); ok(r.body.best && r.body.best.id === best.user_id && /training/.test(r.body.best.why), 'the leaderboard shows who, and why: ' + r.body.best.why);
  ok((await q(`SELECT xp FROM train_xp WHERE user_id = $1 AND kind = 'best'`, [best.user_id])).rows[0].xp === 25, 'the winner gets +25 XP');

  // ---------- the bottom bar, and the messages ----------
  r = await ann.s('/api/train/nudge'); ok(r.status === 200 && r.body.training === true && r.body.duel === false && typeof r.body.know === 'number', 'the bottom bar knows today\'s training is open');
  ok(typeof (await jobs.almost()) === 'number' && typeof (await jobs.weekly()) === 'number', 'the "almost there" and the weekly messages run');
  r = await fetch(base + '/manifest.webmanifest'); const man = await r.json(); ok(r.status === 200 && man.display === 'standalone' && man.icons.length === 2 && (await fetch(base + man.icons[0].src)).status === 200, 'the site can be put on the home screen (manifest and icon)');
  await db.pool.end();
})().catch((e) => { console.error(e); process.exit(1); });
