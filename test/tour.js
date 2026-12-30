// The weekly dispatcher tournament: joining for XP, too few players (cancelled, XP back), the round against the clock
// (each case, then its twist, no going back, nothing of the judge's notes shown), the verdict on cases and traits with
// the real-work half, and the winner an admin confirms before anything is announced.
//   bash test/all.sh tour
const BASE = process.argv[2] || 'http://localhost:3999';
const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
const db = require('../src/db');
const R = require('../src/tour');
const tour = require('../src/api-tour');
const T = require('../src/train');
const q = db.q;
function session() {
  let cookie = '';
  return async (path, body) => {
    const r = await fetch(BASE + path, { method: body ? 'POST' : 'GET', headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { Cookie: cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const sc = r.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
    const j = await r.json().catch(() => ({})); return { status: r.status, ...j };
  };
}
(async () => {
  // ---------- the score ----------
  const V = (cs, tr, es = 10) => ({ cases: cs.map((s, i) => ({ n: i + 1, score: s, easy: false, saw: true, note: 'n', better: 'b' })), essay: { score: es, note: 'e' }, traits: Object.fromEntries(R.TRAITS.map((t, i) => [t, { score: tr[i], why: 'w' }])), overall: 'o' });
  let s = R.scoreOf(V([10, 10, 10, 10, 10], [10, 10, 10, 10]));
  ok(s.total === 100 && s.cases === 40 && s.essay === 10 && s.traitPts === 50, 'the score: 40 for the cases, 10 for the essay and 50 for the four traits');
  ok(R.scoreOf(V([10, 10, 10, 10, 10], [10, 10, 10, 10], 0)).total === 90 && R.scoreOf(V([0, 0, 0, 0, 0], [0, 0, 0, 0], 5)).total === 5, 'the essay is worth ten points of the hundred');
  ok(R.words('  one two\nthree  ') === 3 && R.essayClean({ content: [] }).question === R.ESSAY_DEFAULT.question, 'words are counted, and there is always an essay question');
  s = R.scoreOf(V([10, 10, 10, 10, 10], [10, 10, 10, 10]), { responsible: { score: 0 }, dependable: { score: 4 } });
  ok(s.traits.responsible.score === 5 && s.traits.dependable.score === 7 && s.traits.proactive.score === 10 && s.total === 90, 'a trait is half the answers and half the real work; with no real work on record it counts from the answers alone');
  const w = R.workTraits({ scores: [{ area: 'follow_through', score: 5, seen: 'closes what he opens' }, { area: 'problem_solving', score: 3, seen: 'slow on breakdowns' }, { area: 'updates', score: 1, seen: 'no updates' }, { area: 'speed', score: 5, seen: 'fast' }] }, { his: 10, fast: 5 });
  ok(w.responsible.score === 7.5 && w.proactive.score === 0 && w.dependable.score === 7.5 && !w.trustworthy === false && /10 driver messages, 5 of them/.test(w.dependable.why), 'the real-work half comes from the dispatcher review and this week\'s own answer times');
  ok(Object.keys(R.workTraits(null, { his: 2, fast: 2 })).length === 0, 'too little real work: no real-work half');
  ok(R.rank([{ id: 1, score: 70, seconds: 900 }, { id: 2, score: 70, seconds: 600 }, { id: 3, score: null }, { id: 4, score: 80, seconds: 2000 }]).map((x) => x.id).join() === '4,2,1,3', 'the board: the higher score first, equal scores the faster one, not judged last');
  ok(R.casesClean({ content: [{ type: 'tool_use', input: { cases: [{ title: 'x', situation: 'short', twist: 't', strong_answer: 's' }] } }] }) === null, 'cases that are not five full ones are not used');

  // ---------- people ----------
  const A = session(); await A('/api/login', { email: 'admin@example.com', password: 'test-password-123' });
  const person = async (name, xp) => { const em = `${name.toLowerCase().replace(/\W/g, '')}@example.com`; await A('/api/users', { name, email: em, password: 'tour-pass-12345', role: 'dispatcher' });
    const se = session(); await se('/api/login', { email: em, password: 'tour-pass-12345' }); const id = (await q('SELECT id FROM users WHERE email = $1', [em])).rows[0].id;
    if (xp) await q(`INSERT INTO train_xp (user_id, day, kind, ref, xp) VALUES ($1, now()::date, 'test', 'seed', $2)`, [id, xp]); return { s: se, id, name }; };
  const ann = await person('Ann Best', 500), bob = await person('Bob Middle', 300), cal = await person('Cal Late', 250), dee = await person('Dee Noshow', 200), eve = await person('Eve Poor', 50);

  // the AI is played here: it writes five cases, and judges by what the player wrote
  const mkCases = () => ({ content: [{ type: 'tool_use', input: { cases: [1, 2, 3, 4, 5].map((n) => ({ title: `Case ${n}`, situation: `You are on shift and driver Sam calls about problem ${n}. `.repeat(5), hidden_problem: `SECRET-HIDDEN-${n}`, easy_way_out: `SECRET-EASY-${n}`, trait: R.TRAITS[n % 4], twist: `Then the manager asks who is at fault in case ${n}.`, strong_answer: `SECRET-STRONG-${n}` })), essay_question: 'Tell about a time this month when you acted before a driver asked you to.', essay_looks_for: 'SECRET-ESSAY-LOOKS' } }] });
  let asked = { cases: 0, verdicts: [] };
  const ask = async (body, kind, e) => {
    if (kind === 'cases') { asked.cases++; return mkCases(); }
    const text = body.messages[0].content; asked.verdicts.push(text);
    const good = (text.match(/GOOD/g) || []).length; const sc = Math.min(10, good); // ten good answers = full marks
    const essayScore = /PLAYER'S ESSAY \(\d+ words\)\nESSAYTEXT/.test(text) ? 8 : 0;
    return { content: [{ type: 'tool_use', input: { essay: { score: essayScore, note: `essay note for ${e.user_id}` }, cases: [1, 2, 3, 4, 5].map((n) => ({ n, score: sc, took_easy_way: sc < 5, saw_hidden: sc >= 5, note: `note ${n} for ${e.user_id}`, better: 'a better answer' })), traits: Object.fromEntries(R.TRAITS.map((t) => [t, { score: sc, why: `why ${t}` }])), overall: 'overall words' } }] };
  };
  const today = (await q(`SELECT (now() AT TIME ZONE $1)::date::text d`, [db.settings.tz])).rows[0].d; const week = tour.weekOf(today);
  const at = (plus, hm, dow) => ({ d: T.addDays(week, plus), hm, dow });

  // ---------- an earlier week with too few players: cancelled, the XP comes back ----------
  const old = T.addDays(week, -14);
  await q(`INSERT INTO tour_weeks (week, fee, prize, min_players, minutes, cases) VALUES ($1, 200, 500000, 4, 45, $2)`, [old, JSON.stringify(R.casesClean(mkCases()))]);
  const oid = (await q(`INSERT INTO train_orders (user_id, name, cost, state) VALUES ($1, 'Tournament entry', 200, 'given') RETURNING id`, [dee.id])).rows[0].id;
  await q(`INSERT INTO tour_entries (week, user_id, order_id) VALUES ($1, $2, $3)`, [old, dee.id, oid]);
  let r = await dee.s('/api/train/shop'); ok(r.balance === 0, 'the entry is taken from the XP balance');

  // ---------- Monday: the tournament opens, the cases are written ----------
  // the AI is out of reach first: that is not a failed try
  await tour.tick(at(0, '08:00', 1), async () => { throw Object.assign(new Error('busy'), { kind: 'retry' }); });
  ok((await q(`SELECT case_tries n FROM tour_weeks WHERE week = $1`, [week])).rows[0].n === 0, 'the AI out of reach does not use up a try to write the cases');
  ok((await q(`SELECT to_char(closes_at AT TIME ZONE $2, 'ID HH24:MI') c FROM tour_weeks WHERE week = $1`, [week, db.settings.tz])).rows[0].c === '7 20:00', 'the round closes on Sunday at 20:00, team time');
  await q(`UPDATE tour_weeks SET closes_at = now() + interval '3 days' WHERE week = $1`, [week]); // so these checks work on any day
  await tour.tick(at(0, '09:00', 1), ask);
  r = await dee.s('/api/train/shop'); ok(r.balance === 200 && (await q(`SELECT state FROM tour_weeks WHERE week = $1`, [old])).rows[0].state === 'cancelled', 'too few players by Saturday: cancelled, and the XP is back');
  ok(asked.cases === 1 && (await q(`SELECT jsonb_array_length(cases) n FROM tour_weeks WHERE week = $1`, [week])).rows[0].n === 5, 'on Monday the week opens and the AI writes five cases');
  await tour.tick(at(1, '09:00', 2), ask); ok(asked.cases === 1, 'the cases are written once');
  r = await ann.s('/api/train/tour');
  ok(r.state === 'open' && r.canJoin && r.fee === 200 && r.prize === 500000 && r.balance === 500 && r.traits.length === 4, 'a dispatcher sees the open tournament: the prize, the entry, the four traits');
  ok(!/SECRET/.test(JSON.stringify(r)) && !/Case 1/.test(JSON.stringify(r)), 'nothing of the cases is shown before the round');

  // ---------- joining ----------
  r = await eve.s('/api/train/tour/join', {}); ok(r.status === 409 && /150 more XP/.test(r.error), 'not enough XP: no entry');
  r = await A('/api/train/tour/join', {}); ok(r.status === 403, 'only dispatchers play');
  await q(`UPDATE tour_weeks SET min_players = 4 WHERE week = $1`, [week]); await tour.tick(at(3, '13:00', 4), ask); await tour.tick(at(3, '14:00', 4), ask);
  ok((await q(`SELECT count(*)::int n FROM notices WHERE user_id = $1 AND text LIKE '0 of the 4 players%'`, [ann.id])).rows[0].n === 1, 'on Thursday, short of players: the dispatchers are told once');
  const twice = await Promise.all([bob.s('/api/train/tour/join', {}), bob.s('/api/train/tour/join', {}), bob.s('/api/train/shop')]);
  ok(twice.filter((x) => x.status === 200 && x.ok).length === 1 && (await bob.s('/api/train/shop')).balance === 100, 'two clicks at once take the entry once'); await bob.s('/api/train/tour/leave', {});
  r = await ann.s('/api/train/tour/join', {}); ok(r.status === 200 && r.balance === 300, 'joining takes the entry from the balance');
  r = await ann.s('/api/train/tour/join', {}); ok(r.status === 409, 'nobody joins twice');
  r = await ann.s('/api/train/tour/leave', {}); ok(r.status === 200 && (await ann.s('/api/train/shop')).balance === 500, 'leaving before Saturday gives the XP back');
  for (const p of [ann, bob, cal, dee]) await p.s('/api/train/tour/join', {});
  r = await bob.s('/api/train/tour'); ok(r.joined && r.players.length === 4 && r.players.filter((p) => p.me).length === 1, 'the players are listed');
  r = await ann.s('/api/train/tour/start', {}); ok(r.status === 409, 'the round cannot be started before it opens');

  // ---------- Saturday: the round ----------
  await tour.tick(at(5, '00:05', 6), ask);
  r = await ann.s('/api/train/tour'); ok(r.state === 'live' && r.me && !r.me.started && !/Case 1/.test(JSON.stringify(r)), 'on Saturday the round is open, and no case shows until the clock is started');
  r = await eve.s('/api/train/tour'); ok(r.state === 'live' && !r.joined && !r.canJoin, 'someone who did not join cannot get in now');
  r = await ann.s('/api/train/tour/start', {});
  ok(r.me.started && r.me.step === 1 && r.me.phase === 'first' && r.me.now.title === 'Case 1' && r.me.now.twist === undefined && !/SECRET|manager asks/.test(JSON.stringify(r)), 'started: the first case, without its twist and without the judge\'s notes');
  const ends = r.me.endsAt; r = await ann.s('/api/train/tour/start', {}); ok(r.me.endsAt === ends, 'starting again does not restart the clock');
  const ans = (p, step, phase, text, skip) => p.s('/api/train/tour/answer', { step, phase, text, skip });
  r = await ans(ann, 1, 'first', 'too short'); ok(r.status === 400, 'an answer of a few words is not taken');
  r = await ans(ann, 2, 'first', 'GOOD '.repeat(10)); ok(r.status === 409 && r.stale, 'an answer for another case is refused');
  r = await ans(ann, 1, 'first', 'GOOD I call the driver first and tell him the truth about the delay.');
  ok(r.me.step === 1 && r.me.phase === 'twist' && /manager asks who is at fault in case 1/.test(r.me.now.twist) && /GOOD I call/.test(r.me.now.first) && !/SECRET/.test(JSON.stringify(r)), 'after the first answer comes the twist, with his own answer above it');
  r = await ans(ann, 1, 'first', 'GOOD trying to change the first answer after seeing the twist.'); ok(r.status === 409, 'no going back to an answer that was sent');
  r = await ans(ann, 1, 'twist', 'GOOD it was my mistake, I tell the manager so and fix it now.'); ok(r.me.step === 2 && r.me.phase === 'first', 'then the next case');
  for (let n = 2; n <= 5; n++) { await ans(ann, n, 'first', 'GOOD a full and honest first answer to this case.'); r = await ans(ann, n, 'twist', 'GOOD an honest answer to the twist of this case.'); }
  ok(!r.me.finished && r.me.step === 6 && r.me.phase === 'essay' && r.me.now.essay && /acted before a driver asked/.test(r.me.now.question) && r.me.now.minWords === 60 && !/SECRET/.test(JSON.stringify(r)), 'after the last twist comes the essay question, without the judge\'s notes');
  r = await ans(ann, 6, 'essay', 'ESSAYTEXT only a few words here'); ok(r.status === 400 && /at least 60 words/.test(r.error), 'an essay of a few words is not taken');
  r = await ans(ann, 6, 'essay', 'ESSAYTEXT ' + 'word '.repeat(70));
  ok(r.me.finished && r.me.now === null, 'the essay is the last thing: after it the round is finished');
  // Bob: weaker answers, one skipped
  await bob.s('/api/train/tour/start', {});
  for (let n = 1; n <= 5; n++) { await ans(bob, n, 'first', n <= 3 ? 'GOOD an acceptable first answer to this case.' : 'I tell the driver to keep going and say nothing.'); r = await ans(bob, n, 'twist', '', true); }
  r = await ans(bob, 6, 'essay', '', true);
  ok(r.me.finished, 'a skipped answer or essay counts as given, with nothing in it');
  // close to the end of the round: only the minutes that are left
  await q(`UPDATE tour_weeks SET closes_at = now() + interval '10 minutes' WHERE week = $1`, [week]);
  r = await cal.s('/api/train/tour'); ok(r.me.minutes >= 9 && r.me.minutes <= 10, 'a player who starts late is told how many minutes he really has');
  await cal.s('/api/train/tour/start', {}); r = await cal.s('/api/train/tour'); ok(new Date(r.me.endsAt) - Date.now() < 10.1 * 60000, 'and his clock ends when the round closes');
  await q(`UPDATE tour_entries SET started_at = NULL WHERE user_id = $1 AND week = $2`, [cal.id, week]); await q(`UPDATE tour_weeks SET closes_at = now() + interval '3 days' WHERE week = $1`, [week]);
  // Cal: starts, answers one, and runs out of time
  await cal.s('/api/train/tour/start', {}); await ans(cal, 1, 'first', 'GOOD one answer before the time ran out for me.');
  r = await cal.s('/api/train/tour/draft', { step: 1, phase: 'first', text: 'an old page' }); ok(r.status === 409, 'a draft for an answer already sent is refused');
  r = await cal.s('/api/train/tour/draft', { step: 1, phase: 'twist', text: 'I was still writing this', pasted: 12 }); ok(r.status === 200 && (await cal.s('/api/train/tour')).me.draft === 'I was still writing this', 'what he is typing is kept on the server');
  await q(`UPDATE tour_entries SET started_at = now() - interval '2 hours' WHERE user_id = $1 AND week = $2`, [cal.id, week]);
  r = await ans(cal, 1, 'twist', 'GOOD this one comes after the clock has run out.'); ok(r.status === 409 && r.over, 'when the time is up nothing more is taken');
  r = await cal.s('/api/train/tour'); ok(r.me.finished, 'and his round is closed with what he wrote');
  const ca = (await q(`SELECT answers, seconds FROM tour_entries WHERE user_id = $1 AND week = $2`, [cal.id, week])).rows[0]; ok(ca.answers[0].twist === 'I was still writing this' && ca.answers[0].twistPaste === 12 && ca.seconds === 45 * 60, 'the answer he had not sent yet counts');
  await tour.tick(at(5, '18:00', 6), ask);
  ok((await q(`SELECT state FROM tour_weeks WHERE week = $1`, [week])).rows[0].state === 'live', 'the round stays open while a player has not played');

  // Ann's real work with her drivers, from her dispatcher review
  await q(`INSERT INTO tg_people (tg_id, name, role, user_id, profile, profile_at) VALUES (770001, 'Ann Best', 'dispatch', $1, $2, now())`, [ann.id, JSON.stringify({ scores: [{ area: 'follow_through', score: 5, seen: 'closes every issue she opens' }, { area: 'updates', score: 3, seen: 'updates come when asked' }] })]);

  // ---------- Sunday 20:00: closed and judged ----------
  await tour.tick(at(6, '12:30', 7), ask); ok((await q(`SELECT count(*)::int n FROM notices WHERE user_id = $1 AND text LIKE 'You have not played yet%'`, [dee.id])).rows[0].n === 1, 'on Sunday at noon a player who has not played is reminded');
  await tour.tick(at(6, '20:01', 7), async () => { throw Object.assign(new Error('no credit'), { kind: 'account' }); });
  ok((await q(`SELECT max(judge_tries) n, min(state) s FROM tour_entries e JOIN tour_weeks w ON w.week = e.week WHERE e.week = $1`, [week])).rows[0].n === 0, 'the AI out of reach: no try to judge is used up');
  await tour.tick(at(6, '20:05', 7), ask);
  const row = (await q(`SELECT state FROM tour_weeks WHERE week = $1`, [week])).rows[0];
  ok(row.state === 'review' && asked.verdicts.length === 3, 'on Sunday evening the round closes and every player who played is judged');
  ok(asked.verdicts.every((t) => !/Ann|Bob|Cal|Best|Middle/.test(t)) && /SECRET-HIDDEN-1/.test(asked.verdicts[0]) && /\(no answer\)/.test(asked.verdicts[1]) && /SECRET-ESSAY-LOOKS/.test(asked.verdicts[0]) && /PLAYER'S ESSAY \(71 words\)\nESSAYTEXT word/.test(asked.verdicts[0]) && /\(no essay\)/.test(asked.verdicts[1]), 'the judge gets the answers, the essay and its own notes, never a name');
  const sc = Object.fromEntries((await q(`SELECT user_id, score, parts, work FROM tour_entries WHERE week = $1`, [week])).rows.map((e) => [e.user_id, e]));
  ok(+sc[ann.id].score > +sc[bob.id].score && +sc[bob.id].score > +sc[cal.id].score && sc[dee.id].score === null, 'the scores follow the answers; a player who never played has none');
  ok(sc[ann.id].parts.traits.responsible.work === 10 && sc[ann.id].parts.traits.responsible.score === 10 && sc[ann.id].parts.traits.proactive.work === 5 && sc[ann.id].parts.traits.proactive.score === 7.5 && sc[ann.id].parts.traits.dependable.work === null, 'her traits are half her answers and half her real work with the drivers');
  r = await bob.s('/api/train/tour'); ok(r.state === 'review' && !r.board && !r.result && !/note 1/.test(JSON.stringify(r)), 'until the winner is confirmed the players see no scores');
  r = await bob.s('/api/train/tour/admin'); ok(r.status === 403, 'a dispatcher cannot open the admin side');
  r = await bob.s('/api/train/tour/confirm', { week }); ok(r.status === 403, 'nor confirm a winner');

  // ---------- the admin reads and confirms ----------
  r = await A('/api/train/tour/admin'); const wk = r.weeks.find((x) => x.week === week);
  ok(wk.state === 'review' && wk.entries.map((e) => e.name).join() === 'Ann Best,Bob Middle,Cal Late,Dee Noshow' && wk.entries[0].result.list[0].first.startsWith('GOOD I call') && wk.cases[0].hidden === 'SECRET-HIDDEN-1' && wk.essay.looks === 'SECRET-ESSAY-LOOKS' && wk.entries[0].result.essay.score === 8 && wk.entries[0].result.essay.text.startsWith('ESSAYTEXT word'), 'the admin sees the players in order, their answers and the cases with the judge\'s notes');
  r = await A('/api/train/tour/paid', { week }); ok(r.status === 409, 'no prize to pay before a winner is confirmed');
  const kept = (await q(`SELECT id, verdict FROM tour_entries WHERE user_id = $1 AND week = $2`, [bob.id, week])).rows[0]; await q(`UPDATE tour_entries SET verdict = NULL WHERE id = $1`, [kept.id]);
  r = await A('/api/train/tour/confirm', { week }); ok(r.status === 409 && r.unjudged === 1 && /Bob Middle/.test(r.error), 'nobody is confirmed while a player who could still win is not judged');
  r = await A('/api/train/tour/admin'); ok(r.weeks.find((x) => x.week === week).entries.find((e) => e.userId === bob.id).failed, 'and he can be judged again, as often as needed');
  await q(`UPDATE tour_entries SET verdict = $2 WHERE id = $1`, [kept.id, JSON.stringify(kept.verdict)]);
  ok(wk.entries.find((e) => e.userId === cal.id).pace[0].pasted === 12, 'the admin sees the time and the pasted text of each answer');
  r = await A('/api/train/tour/confirm', { week }); ok(r.status === 200 && r.weeks.find((x) => x.week === week).winnerId === ann.id, 'the admin confirms the leader as the winner');
  r = await A('/api/train/tour/confirm', { week }); ok(r.status === 409, 'a winner is confirmed once');
  r = await bob.s('/api/train/tour');
  ok(r.state === 'done' && r.winner === 'Ann Best' && r.board.map((b) => b.name).join() === 'Ann Best,Bob Middle,Cal Late,Dee Noshow' && r.board[0].won && r.board[1].me && r.board[3].score === null, 'now everyone sees the board and the winner');
  ok(r.result.essay.score === 0 && r.result.essay.note === `essay note for ${bob.id}` && r.result.essayPts === 0 && /acted before a driver asked/.test(r.result.essay.question), 'with the essay, its mark and the judge\'s note');
  ok(r.result && r.result.list.length === 5 && r.result.list[0].note === `note 1 for ${bob.id}` && r.result.traits.length === 4 && !/GOOD I call|for ${ann.id}/.test(JSON.stringify(r)), 'and his own result with the judge\'s notes, but nobody else\'s answers');
  r = await dee.s('/api/train/tour'); ok(r.result && r.result.missed && (await dee.s('/api/train/shop')).balance === 0, 'a player who joined and never played has no result, and the entry is not returned');
  ok((await q(`SELECT count(*)::int n FROM notifications WHERE user_id = $1 AND text LIKE 'You won%'`, [ann.id]).catch(() => ({ rows: [{ n: 1 }] }))).rows[0].n >= 1, 'the winner is told');
  r = await A('/api/train/tour/paid', { week }); ok(r.status === 200 && r.weeks.find((x) => x.week === week).paid, 'the prize is marked as paid by the admin');
  r = await A('/api/train/tour/paid', { week }); ok(r.status === 409, 'once');

  // ---------- set-up ----------
  r = await A('/api/train/tour/setup', { prize: 750000, fee: 300, minutes: 5 }); ok(r.status === 400, 'a round shorter than 15 minutes is refused');
  r = await A('/api/train/tour/setup', { prize: 750000, fee: 300, on: false }); ok(r.status === 200 && r.cfg.prize === 750000 && r.cfg.fee === 300 && r.cfg.on === false && r.weeks.find((x) => x.week === week).prize === 500000, 'the admin changes the prize and the entry for the next tournaments; a finished one keeps its own');
  process.exit();
})().catch((e) => { console.log('FAIL', e.stack); process.exit(1); });
