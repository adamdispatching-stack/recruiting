// The weekly dispatcher tournament (the page #/tour).
//   Monday to Friday   a dispatcher joins for XP (taken from his balance). The AI writes the week's hard cases.
//   Saturday           with enough players the round opens; with too few it is cancelled and the XP goes back.
//   Saturday, Sunday   each player sits the round once, against the clock: every case, then its twist, and at the end
//                      a short essay about his own real work. No going back.
//   Sunday 20:00       the round closes. The AI judges every player the same way, without names: the cases, and four
//                      traits (responsible, proactive, trustworthy, dependable), half from the answers and half from
//                      what he really did with the drivers lately.
//   then               an admin reads the top answers and confirms the winner. Only then is the result announced.
//                      The prize is paid by the company, outside the website; the admin marks it paid.
// src/tour.js holds what the AI is asked and how the score is made.
const db = require('./db');
const lib = require('./lib');
const T = require('./train');
const R = require('./tour');
const claude = require('./claude');
const { q } = db;
const { wrap, needUser, needAdmin } = lib;

const DEFAULTS = { on: true, fee: 200, prize: 500000, minPlayers: 4, minutes: 45 };
const cfg = () => ({ ...DEFAULTS, ...((db.settings.train || {}).tour || {}) });
const CLOSE_HM = '20:00';
const weekOf = (day) => T.addDays(day, -((new Date(day + 'T12:00:00Z').getUTCDay() + 6) % 7)); // the Monday of the week
const clock = async () => (await q(`SELECT (now() AT TIME ZONE $1)::date::text d, to_char(now() AT TIME ZONE $1, 'HH24:MI') hm, extract(isodow FROM now() AT TIME ZONE $1)::int dow`, [db.settings.tz])).rows[0];
const hesc = (s) => String(s === undefined || s === null ? '' : s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
const money = (n) => `${(+n).toLocaleString('en-US')} UZS`;
const jobs = () => require('./train-jobs');
const site = () => require('./tg/join').site();
const turn = require('./turn');
const model = () => process.env.TRAIN_TOUR_MODEL || process.env.TRAIN_AI_MODEL || 'claude-sonnet-5-5';
const rules = () => [require('./tg/ai').DISP_RULES, String((db.settings.tg || {}).dispatchRules || '').trim()].filter(Boolean).join('\n');

async function say(userId, text, strong = 'Weekly tournament.') {
  await db.notify(db.pool, userId, 'training', text, '#/tour').catch(() => {});
  await jobs().tell(userId, `<b>${hesc(strong)}</b> ${hesc(text)}`, ['Open the tournament', site() + '/#/tour']).catch(() => {});
}
const dispatchers = async () => (await q(`SELECT id, name FROM users WHERE active AND role = 'dispatcher' AND email NOT LIKE '%@no-login.fleethire' ORDER BY id`)).rows;
const admins = async () => (await q(`SELECT id FROM users WHERE active AND role = 'admin'`)).rows;
const weekRow = async (week) => (!/^\d{4}-\d{2}-\d{2}$/.test(String(week || '')) ? null : (await q(`SELECT *, week::text w FROM tour_weeks WHERE week = $1`, [week])).rows[0] || null);
const entriesOf = async (week) => (await q(`SELECT e.*, u.name FROM tour_entries e JOIN users u ON u.id = e.user_id WHERE e.week = $1 ORDER BY e.id`, [week])).rows;

// ---------- the week's cases ----------
async function realSituations() {
  const bot = require('./tg/bot');
  const a = (await q(`SELECT c.summary, p.title FROM tg_cases c LEFT JOIN tg_playbooks p ON p.id = c.playbook_id WHERE c.opened_at > now() - interval '30 days' AND c.summary IS NOT NULL ORDER BY c.opened_at DESC LIMIT 40`).catch(() => ({ rows: [] }))).rows.map((r) => `${r.title ? r.title + ': ' : ''}${r.summary}`);
  const b = (await q(`SELECT text FROM tg_alerts WHERE at > now() - interval '14 days' ORDER BY at DESC LIMIT 30`).catch(() => ({ rows: [] }))).rows.map((r) => r.text);
  return [...a, ...b].map((x) => bot.redact(String(x || ''))).filter(Boolean);
}
// ask: for the checks, a function that stands in for the model
// The AI being unreachable, paused or over its daily budget is not a failed try: it is asked again on the next round.
const outage = (e) => ['paused', 'account', 'retry'].includes(e && e.kind);
// a notice sent once: key -> only the first caller gets true
const first = async (key) => (await q(`INSERT INTO tg_state (key, value) VALUES ($1, '{}'::jsonb) ON CONFLICT (key) DO NOTHING RETURNING key`, ['tour:' + key])).rows.length > 0;
const tellAdmins = async (text) => { for (const a of await admins()) await db.notify(db.pool, a.id, 'training', text, '#/tour').catch(() => {}); };
async function makeCases(week, ask, again) {
  if (!ask && !claude.on()) return null;
  const row = await weekRow(week); if (!row || (row.cases && !again) || row.state !== 'open' || (row.case_tries >= 8 && !again)) return null;
  const failed = () => q(`UPDATE tour_weeks SET case_tries = case_tries + 1 WHERE week = $1`, [week]);
  const body = R.casesBody({ rules: rules(), real: await realSituations() });
  let j; try { j = ask ? await ask(body, 'cases') : await claude.call({ source: 'website', feature: 'tournament_cases', model: model(), body, timeout: 120000 }); } catch (e) { if (!outage(e)) await failed(); throw e; }
  const cases = R.casesClean(j); if (!cases) { await failed(); return null; }
  await q(`UPDATE tour_weeks SET cases = $2, essay = $3 WHERE week = $1 AND state = 'open'`, [week, JSON.stringify(cases), JSON.stringify(R.essayClean(j))]);
  return cases;
}

// ---------- joining ----------
async function refund(e, why) {
  if (e.order_id) await q(`UPDATE train_orders SET state = 'refused', name = $2, decided_at = now(), decided_by = 'Tournament' WHERE id = $1`, [e.order_id, `Tournament entry (${why}: XP returned)`]);
}
async function cancel(row, why) {
  const set = await q(`UPDATE tour_weeks SET state = 'cancelled', note = $2 WHERE week = $1 AND state = 'open' RETURNING week`, [row.w, why]); if (!set.rows.length) return;
  for (const e of await entriesOf(row.w)) { await refund(e, 'cancelled'); await say(e.user_id, `This week's tournament is cancelled: ${why}. Your ${row.fee} XP are back in your balance.`); }
}

// ---------- the round ----------
// his minutes, but never past the moment the round closes for everyone
const deadlineOf = (e, row) => { const mine = new Date(e.started_at).getTime() + row.minutes * 60000; return new Date(row.closes_at ? Math.min(mine, new Date(row.closes_at).getTime()) : mine); };
const minutesLeft = (row) => (row.closes_at ? Math.max(0, Math.min(row.minutes, Math.floor((new Date(row.closes_at) - Date.now()) / 60000))) : row.minutes); // for a player who starts now
// where a player is: the case (0-based) and whether the first answer or the twist is due; null when all are answered
function posOf(e) {
  const a = Array.isArray(e.answers) ? e.answers : [];
  for (let i = 0; i < R.CASES; i++) { const x = a[i] || {}; if (!x.firstAt) return { i, phase: 'first' }; if (!x.twistAt) return { i, phase: 'twist' }; }
  return e.essay_at ? null : { i: R.CASES, phase: 'essay' }; // after the cases: the essay
}
// the answer to the question a player is on, put with the others
function withAnswer(e, pos, text, { pasted = 0, now = new Date() } = {}) {
  const a = Array.isArray(e.answers) ? e.answers.slice() : []; const cur = { ...(a[pos.i] || {}) }; const nowIso = new Date(now).toISOString();
  const prev = pos.phase === 'twist' ? cur.firstAt : (pos.i ? (a[pos.i - 1] || {}).twistAt : e.started_at); const sec = Math.max(0, Math.round((new Date(now) - new Date(prev)) / 1000));
  if (pos.phase === 'first') { cur.first = text; cur.firstAt = nowIso; cur.firstSec = sec; } else { cur.twist = text; cur.twistAt = nowIso; cur.twistSec = sec; }
  if (pasted) cur[pos.phase === 'first' ? 'firstPaste' : 'twistPaste'] = pasted;
  a[pos.i] = cur; return a;
}
// the round ends: what was typed and not sent yet counts too, then nothing more is taken
async function finish(e, row, at) {
  let answers = e.answers || [], essay = e.essay || null; const pos = posOf(e), d = e.draft;
  if (pos && d && d.text && +d.step === pos.i + 1 && d.phase === pos.phase) { if (pos.phase === 'essay') essay = R.tx(d.text, R.ESSAY_MAX); else answers = withAnswer(e, pos, R.tx(d.text, 1500), { pasted: d.pasted, now: at }); }
  const seconds = Math.max(0, Math.min(row.minutes * 60, Math.round((at - new Date(e.started_at)) / 1000)));
  await q(`UPDATE tour_entries SET finished_at = $2, seconds = $3, answers = $4, essay = $5, draft = NULL WHERE id = $1 AND finished_at IS NULL`, [e.id, at, seconds, JSON.stringify(answers), essay]);
  return { ...e, finished_at: at, seconds, answers, essay, draft: null };
}
async function expire(e, row) {
  if (!e.started_at || e.finished_at) return e;
  const dl = deadlineOf(e, row); return Date.now() < dl.getTime() ? e : finish(e, row, dl);
}

// ---------- the verdict ----------
async function workOf(userId, week, live) {
  const D = require('./tg/dispatchers');
  let p = (await q(`SELECT tg_id, profile, profile_at FROM tg_people WHERE user_id = $1 ORDER BY seen_at DESC NULLS LAST LIMIT 1`, [userId])).rows[0]; if (!p) return {};
  // a review older than a week is made again first, so the real-work half is about now (not when the checks stand in for the model)
  if (live && (!p.profile_at || Date.now() - new Date(p.profile_at) > 8 * 864e5)) { await D.build(p.tg_id, { force: true }).catch(() => null); p = (await q(`SELECT tg_id, profile, profile_at FROM tg_people WHERE tg_id = $1`, [p.tg_id])).rows[0] || p; }
  const fresh = p.profile && p.profile_at && Date.now() - new Date(p.profile_at) < 21 * 864e5 ? p.profile : null;
  const st = await D.stats(p.tg_id, { from: week, to: T.addDays(week, 7) }).catch(() => null);
  return R.workTraits(fresh, st);
}
const judging = new Set();
async function judgeEntry(id, ask, again) {
  if (judging.has(id) || (!ask && !claude.on())) return null; judging.add(id);
  try {
    const e = (await q(`SELECT *, week::text w FROM tour_entries WHERE id = $1`, [id])).rows[0];
    if (!e || !e.started_at || e.verdict || (e.judge_tries >= 3 && !again)) return null;
    const row = await weekRow(e.w); if (!row || !row.cases) return null;
    const failed = () => q(`UPDATE tour_entries SET judge_tries = judge_tries + 1 WHERE id = $1`, [id]);
    const waited = row.closes_at && Date.now() - new Date(row.closes_at) > 24 * 3600e3; // a day later every failure counts, so the week never hangs
    const body = R.verdictBody({ rules: rules(), cases: row.cases, answers: e.answers || [], essay: row.essay, essayText: e.essay || '' });
    let j; try { j = ask ? await ask(body, 'verdict', e) : await claude.call({ source: 'website', feature: 'tournament_judge', model: model(), body, timeout: 120000 }); } catch (er) { if (!outage(er) || waited) await failed(); throw er; }
    const v = R.verdictClean(j); if (!v) { await failed(); return null; }
    const work = await workOf(e.user_id, e.w, !ask).catch(() => ({}));
    const s = R.scoreOf(v, work);
    await q(`UPDATE tour_entries SET verdict = $2, work = $3, score = $4, parts = $5 WHERE id = $1 AND verdict IS NULL`, [id, JSON.stringify(v), JSON.stringify(work), s.total, JSON.stringify(s)]);
    return s;
  } finally { judging.delete(id); }
}

const lastStart = (row) => { const [h, m] = CLOSE_HM.split(':').map(Number); const t = h * 60 + m - row.minutes; return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`; };
// ---------- the clock: called every few minutes by the training jobs (now, ask: for the checks) ----------
async function tick(now, ask) {
  now = now || await clock(); const week = weekOf(now.d); const c = cfg();
  if (c.on && now.dow <= 5 && !(await weekRow(week))) {
    const made = await q(`INSERT INTO tour_weeks (week, fee, prize, min_players, minutes) VALUES ($1, $2, $3, $4, $5) ON CONFLICT DO NOTHING RETURNING week`, [week, c.fee, c.prize, c.minPlayers, c.minutes]);
    if (made.rows.length) for (const u of await dispatchers()) await say(u.id, `This week's tournament is open. Prize: ${money(c.prize)}. Joining costs ${c.fee} XP, until Friday night. The round is on Saturday and Sunday: ${R.CASES} hard cases and a short essay against the clock, judged by the AI on how you handle them and on four traits: responsible, proactive, trustworthy, dependable.`);
  }
  await q(`UPDATE tour_weeks SET closes_at = ((week + 6)::timestamp + $1::time) AT TIME ZONE $2 WHERE closes_at IS NULL`, [CLOSE_HM, db.settings.tz]);
  for (const row of (await q(`SELECT *, week::text w FROM tour_weeks WHERE state IN ('open', 'live', 'judging', 'review') ORDER BY week`)).rows) {
    const past = row.w < week; const dow = past ? 8 : now.dow; let state = row.state;
    if (state === 'open') {
      if (!row.cases) row.cases = await makeCases(row.w, ask).catch((e) => { console.error('tour cases', e.message); return null; });
      if (dow >= 6) {
        const n = (await entriesOf(row.w)).length;
        if (n < row.min_players) await cancel(row, `only ${n} of the ${row.min_players} players needed joined`);
        else if (!row.cases && dow === 6 && now.hm < '14:00') { if (await first('nocases:' + row.w)) await tellAdmins('The cases of this week\'s tournament are not written yet, so the round has not opened. Press "Write the cases now" on the tournament page. Without them it is cancelled at 14:00 and everyone gets the XP back.'); }
        else if (!row.cases) await cancel(row, 'the cases could not be written');
        else if ((await q(`UPDATE tour_weeks SET state = 'live' WHERE week = $1 AND state = 'open' RETURNING week`, [row.w])).rows.length) {
          state = 'live';
          for (const e of await entriesOf(row.w)) await say(e.user_id, `The round is open until Sunday ${CLOSE_HM}. You have ${row.minutes} minutes from the moment you start, in one sitting: pick a quiet time.`, 'The tournament has started.');
        }
      }
    }
    if (state === 'open' && dow === 4 && now.hm >= '12:00') { // Thursday: still short of players
      const es = await entriesOf(row.w); const need = row.min_players - es.length;
      if (need > 0 && await first('short:' + row.w)) for (const u of await dispatchers()) if (!es.some((e) => e.user_id === u.id)) await say(u.id, `${es.length} of the ${row.min_players} players needed are in. ${need} more by Friday night, or this week's tournament is cancelled. Prize: ${money(row.prize)}.`);
    }
    if (state === 'live' && dow === 7 && now.hm >= '12:00' && now.hm < CLOSE_HM && await first('unplayed:' + row.w)) for (const e of await entriesOf(row.w)) if (!e.started_at) await say(e.user_id, `You have not played yet. The round closes today at ${CLOSE_HM}; start before ${lastStart(row)} to have your full ${row.minutes} minutes.`);
    if (state === 'review' && past && now.hm >= '10:00' && await first('confirm:' + row.w + ':' + now.d)) await tellAdmins('The tournament is judged and the players are waiting: read the top answers and confirm the winner.');
    if (state === 'live') {
      let es = await entriesOf(row.w); for (let i = 0; i < es.length; i++) es[i] = await expire(es[i], row);
      const closing = dow > 7 || (dow === 7 && now.hm >= CLOSE_HM);
      if (closing || es.every((e) => e.finished_at)) {
        for (const e of es) if (e.started_at && !e.finished_at) await finish(e, row, new Date());
        if ((await q(`UPDATE tour_weeks SET state = 'judging' WHERE week = $1 AND state = 'live' RETURNING week`, [row.w])).rows.length) state = 'judging';
      }
    }
    if (state === 'judging') {
      for (const e of await entriesOf(row.w)) if (e.started_at && !e.verdict && e.judge_tries < 3) await judgeEntry(e.id, ask).catch((er) => console.error('tour judge', er.message));
      const es = await entriesOf(row.w);
      if (es.every((e) => !e.started_at || e.verdict || e.judge_tries >= 3) && (await q(`UPDATE tour_weeks SET state = 'review' WHERE week = $1 AND state = 'judging' RETURNING week`, [row.w])).rows.length) {
        const top = R.rank(es.filter((e) => e.verdict).map((e) => ({ id: e.id, score: +e.score, seconds: e.seconds, name: e.name })))[0];
        const un = es.filter((e) => e.started_at && !e.verdict).length;
        await tellAdmins(`The dispatcher tournament is judged${top ? `: ${top.name} leads with ${top.score} of 100` : ''}. ${un ? `${un} ${un === 1 ? 'player' : 'players'} could not be judged: judge them again first, then` : 'Read the top answers and'} confirm the winner.`);
      }
    }
  }
}

// ---------- what each side sees ----------
const boardOf = (es, meId, winnerId) => R.rank(es.map((e) => ({ id: e.id, userId: e.user_id, name: e.name, score: e.verdict ? +e.score : null, seconds: e.seconds, played: !!e.started_at })))
  .map((e, i) => ({ rank: e.score === null ? null : i + 1, name: e.name, score: e.score, minutes: e.seconds ? Math.round(e.seconds / 60) : null, played: e.played, me: e.userId === meId, won: e.userId === winnerId }));
function myResult(e, row) {
  if (!e.verdict) return e.started_at ? { failed: true } : { missed: true };
  const v = e.verdict, p = e.parts || {}, w = e.work || {};
  return { score: +e.score, cases: p.cases, essayPts: p.essay || 0, traitPts: p.traitPts, overall: v.overall,
    essay: { question: (row.essay || R.ESSAY_DEFAULT).question, text: e.essay || '', score: (v.essay || {}).score || 0, note: (v.essay || {}).note || '' },
    traits: R.TRAITS.map((t) => ({ key: t, name: R.TRAIT_NAME[t], score: (p.traits || {})[t] ? p.traits[t].score : v.traits[t].score, answers: v.traits[t].score, why: v.traits[t].why, work: w[t] ? w[t].score : null, workWhy: w[t] ? w[t].why : null })),
    list: row.cases.map((c, i) => { const a = (e.answers || [])[i] || {}; const x = v.cases[i]; return { n: c.n, title: c.title, situation: c.situation, twist: c.twist, first: a.first || '', second: a.twist || '', score: x.score, easy: x.easy, saw: x.saw, note: x.note, better: x.better }; }) };
}
// the end of a tournament, for one person: the board, the winner, his own result (only once the winner is confirmed)
function endOf(row, es, u) {
  const me = es.find((e) => e.user_id === u.id) || null;
  if (row.state !== 'done') return { week: row.w, state: row.state, joined: !!me, prize: row.prize };
  return { week: row.w, state: 'done', joined: !!me, prize: row.prize, board: boardOf(es, u.id, row.winner_id), winner: (es.find((e) => e.user_id === row.winner_id) || {}).name || null, paid: !!row.paid_at, result: me ? myResult(me, row) : null };
}
async function viewFor(u) {
  const now = await clock(); const week = weekOf(now.d); const c = cfg(); const coins = await require('./api-train').coinsOf(u.id);
  const cur = await weekRow(week);
  const last = (await q(`SELECT *, week::text w FROM tour_weeks WHERE week < $1 AND state <> 'cancelled' ORDER BY week DESC LIMIT 1`, [week])).rows[0] || null;
  const row = cur || last; // this week's tournament; before Monday's is made, the last one
  const past = (await q(`SELECT w.week::text w, w.prize, u.name, (SELECT count(*)::int FROM tour_entries e WHERE e.week = w.week) players, (SELECT e.score FROM tour_entries e WHERE e.week = w.week AND e.user_id = w.winner_id) score
    FROM tour_weeks w LEFT JOIN users u ON u.id = w.winner_id WHERE w.state = 'done' ORDER BY w.week DESC LIMIT 8`)).rows.map((r) => ({ week: r.w, winner: r.name || 'Nobody', score: r.score === null ? null : +r.score, players: r.players, prize: r.prize }));
  const base = { on: c.on, ai: claude.on(), balance: coins.balance, dispatcher: u.role === 'dispatcher', traits: R.TRAITS.map((t) => ({ name: R.TRAIT_NAME[t], what: R.TRAIT_WHAT[t] })), cases: R.CASES, closeAt: CLOSE_HM, past, next: { fee: c.fee, prize: c.prize, minutes: c.minutes, minPlayers: c.minPlayers } };
  if (!row) return { ...base, state: 'none' };
  let es = await entriesOf(row.w); let me = es.find((e) => e.user_id === u.id) || null;
  if (me && row.state === 'live') { me = await expire(me, row); es = es.map((e) => (e.id === me.id ? me : e)); }
  const out = { ...base, state: row.state, week: row.w, sat: T.addDays(row.w, 5), sun: T.addDays(row.w, 6), fee: row.fee, prize: row.prize, minutes: row.minutes, minPlayers: row.min_players, note: row.note || null,
    players: es.map((e) => ({ name: e.name, me: e.user_id === u.id })), joined: !!me, canJoin: row.state === 'open' && u.role === 'dispatcher' && !me && c.on, short: Math.max(0, row.fee - coins.balance) };
  if (me && row.state === 'live') {
    const pos = me.started_at && !me.finished_at ? posOf(me) : null;
    out.me = { minutes: minutesLeft(row), started: !!me.started_at, finished: !!me.finished_at, endsAt: me.started_at && !me.finished_at ? deadlineOf(me, row).toISOString() : null,
      step: pos ? pos.i + 1 : null, phase: pos ? pos.phase : null,
      now: !pos ? null : pos.phase === 'essay' ? { essay: true, question: (row.essay || R.ESSAY_DEFAULT).question, minWords: R.ESSAY_MIN_WORDS, max: R.ESSAY_MAX }
        : { ...R.casePublic(row.cases[pos.i], pos.phase === 'twist'), first: pos.phase === 'twist' ? ((me.answers || [])[pos.i] || {}).first || '' : undefined } };
    const dr = me.draft; if (pos && dr && +dr.step === pos.i + 1 && dr.phase === pos.phase) out.me.draft = dr.text; // on another device, or after a crash: what he had typed
  }
  if (row.state === 'done') Object.assign(out, endOf(row, es, u));
  // last week's, next to this week's: still being checked, or its result
  if (cur && last && ['judging', 'review', 'done'].includes(last.state)) out.prev = endOf(last, await entriesOf(last.w), u);
  return out;
}
async function adminView() {
  const c = cfg(); const rows = (await q(`SELECT *, week::text w FROM tour_weeks ORDER BY week DESC LIMIT 6`)).rows; const weeks = [];
  for (const row of rows) {
    const es = await entriesOf(row.w); const order = R.rank(es.map((e) => ({ id: e.id, score: e.verdict ? +e.score : null, seconds: e.seconds }))).map((x) => x.id);
    weeks.push({ week: row.w, state: row.state, fee: row.fee, prize: row.prize, minutes: row.minutes, minPlayers: row.min_players, note: row.note || null, caseTries: row.case_tries, cases: row.cases || null,
      essay: row.essay || (row.cases ? R.ESSAY_DEFAULT : null), winnerId: row.winner_id, confirmedBy: row.confirmed_by, paid: !!row.paid_at, paidBy: row.paid_by || null,
      entries: order.map((id) => es.find((e) => e.id === id)).map((e) => ({ id: e.id, userId: e.user_id, name: e.name, started: !!e.started_at, finished: !!e.finished_at, minutes: e.seconds ? Math.round(e.seconds / 60) : null,
        score: e.verdict ? +e.score : null, failed: !!e.started_at && !e.verdict && (e.judge_tries >= 3 || row.state === 'review'),
        pace: ['judging', 'review', 'done'].includes(row.state) ? (e.answers || []).map((a, i) => ({ n: i + 1, firstSec: (a || {}).firstSec ?? null, twistSec: (a || {}).twistSec ?? null, pasted: ((a || {}).firstPaste || 0) + ((a || {}).twistPaste || 0) })) : [], result: e.verdict ? myResult(e, row) : null,
        answers: !e.verdict && row.cases && ['judging', 'review', 'done'].includes(row.state) ? row.cases.map((cs, i) => ({ title: cs.title, first: ((e.answers || [])[i] || {}).first || '', second: ((e.answers || [])[i] || {}).twist || '' })) : undefined,
        essayText: !e.verdict && ['judging', 'review', 'done'].includes(row.state) ? e.essay || '' : undefined })) });
  }
  return { cfg: c, ai: claude.on(), weeks, traits: R.TRAITS.map((t) => R.TRAIT_NAME[t]) };
}

module.exports = (app) => {
  app.get('/api/train/tour', needUser, wrap(async (req, res) => res.json(await viewFor(req.user))));
  app.post('/api/train/tour/join', needUser, wrap((req, res) => turn(req.user.id, async () => {
    const u = req.user; if (u.role !== 'dispatcher') return res.status(403).json({ error: 'The tournament is for dispatchers' });
    const now = await clock(); const row = await weekRow(weekOf(now.d));
    if (!cfg().on || !row || row.state !== 'open') return res.status(409).json({ error: 'Joining is closed for this week' });
    if ((await q(`SELECT 1 FROM tour_entries WHERE week = $1 AND user_id = $2`, [row.w, u.id])).rows.length) return res.status(409).json({ error: 'You are already in' });
    const coins = await require('./api-train').coinsOf(u.id); if (coins.balance < row.fee) return res.status(409).json({ error: `You need ${row.fee - coins.balance} more XP to join` });
    const order = (await q(`INSERT INTO train_orders (user_id, reward_id, name, cost, state, decided_at, decided_by) VALUES ($1, NULL, $2, $3, 'given', now(), 'Tournament') RETURNING id`, [u.id, `Tournament entry, week of ${row.w}`, row.fee])).rows[0].id;
    const made = await q(`INSERT INTO tour_entries (week, user_id, order_id) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING RETURNING id`, [row.w, u.id, order]);
    if (!made.rows.length) { await q(`DELETE FROM train_orders WHERE id = $1`, [order]); return res.status(409).json({ error: 'You are already in' }); }
    res.json({ ok: true, balance: coins.balance - row.fee });
  })));
  app.post('/api/train/tour/leave', needUser, wrap(async (req, res) => {
    const now = await clock(); const row = await weekRow(weekOf(now.d)); if (!row || row.state !== 'open') return res.status(409).json({ error: 'The round has started: you cannot leave now' });
    const e = (await q(`DELETE FROM tour_entries WHERE week = $1 AND user_id = $2 RETURNING *`, [row.w, req.user.id])).rows[0]; if (!e) return res.status(404).json({ error: 'You are not in this tournament' });
    await refund(e, 'you left'); res.json({ ok: true });
  }));
  const liveEntry = async (u) => { const e = (await q(`SELECT e.*, e.week::text w FROM tour_entries e JOIN tour_weeks w ON w.week = e.week WHERE e.user_id = $1 AND w.state = 'live' ORDER BY e.week DESC LIMIT 1`, [u.id])).rows[0]; return e ? { e, row: await weekRow(e.w) } : null; };
  app.post('/api/train/tour/start', needUser, wrap(async (req, res) => {
    const x = await liveEntry(req.user); if (!x) return res.status(409).json({ error: 'The round is not open for you' });
    if (!x.row.cases) return res.status(409).json({ error: 'The cases are not ready' });
    if (!x.e.started_at && minutesLeft(x.row) < 1) return res.status(409).json({ error: 'The round has closed' });
    await q(`UPDATE tour_entries SET started_at = now() WHERE id = $1 AND started_at IS NULL`, [x.e.id]);
    res.json(await viewFor(req.user));
  }));
  app.post('/api/train/tour/answer', needUser, wrap(async (req, res) => {
    const x = await liveEntry(req.user); if (!x || !x.e.started_at) return res.status(409).json({ error: 'The round is not open for you' });
    let e = await expire(x.e, x.row); if (e.finished_at) return res.status(409).json({ error: 'Time is up: your round is closed with what you wrote', over: true });
    const b = req.body || {}; const pos = posOf(e); if (!pos) return res.status(409).json({ error: 'You answered every case' });
    if (+b.step !== pos.i + 1 || b.phase !== pos.phase) return res.status(409).json({ error: 'This answer is already in. The page is showing the next one.', stale: true });
    if (pos.phase === 'essay') {
      const t = R.tx(b.text, R.ESSAY_MAX); if (!b.skip && R.words(t) < R.ESSAY_MIN_WORDS) return res.status(400).json({ error: `The essay needs at least ${R.ESSAY_MIN_WORDS} words: you have ${R.words(t)}. To leave it empty, use Skip.` });
      await q(`UPDATE tour_entries SET essay = $2, draft = NULL, essay_at = now(), finished_at = now(), seconds = extract(epoch FROM now() - started_at)::int WHERE id = $1 AND finished_at IS NULL`, [e.id, b.skip ? '' : t]);
      return res.json(await viewFor(req.user));
    }
    const t = R.tx(b.text, 1500); if (t.length < 30 && !b.skip) return res.status(400).json({ error: 'Write what you do and the words you use. To leave it empty, use Skip.' });
    const a = withAnswer(e, pos, b.skip ? '' : t, { pasted: b.skip ? 0 : Math.max(0, Math.min(5000, Math.round(+b.pasted || 0))) });
    await q(`UPDATE tour_entries SET answers = $2, draft = NULL WHERE id = $1 AND finished_at IS NULL`, [e.id, JSON.stringify(a)]);
    res.json(await viewFor(req.user));
  }));
  // what he is typing, kept every few seconds: when the time runs out, or his computer stops, it counts as his answer
  app.post('/api/train/tour/draft', needUser, wrap(async (req, res) => {
    const x = await liveEntry(req.user); if (!x || !x.e.started_at || x.e.finished_at || Date.now() >= deadlineOf(x.e, x.row).getTime()) return res.status(409).json({ error: 'Time is up', over: true });
    const b = req.body || {}; const pos = posOf(x.e); if (!pos || +b.step !== pos.i + 1 || b.phase !== pos.phase) return res.status(409).json({ error: 'This answer is already in', stale: true });
    const d = { step: pos.i + 1, phase: pos.phase, text: String(b.text || '').slice(0, pos.phase === 'essay' ? R.ESSAY_MAX : 1500), pasted: Math.max(0, Math.min(5000, Math.round(+b.pasted || 0))) };
    await q(`UPDATE tour_entries SET draft = $2 WHERE id = $1 AND finished_at IS NULL AND answers = $3::jsonb`, [x.e.id, JSON.stringify(d), JSON.stringify(x.e.answers || [])]);
    res.json({ ok: true });
  }));

  // ---------- the admin's side ----------
  app.get('/api/train/tour/admin', needUser, needAdmin, wrap(async (req, res) => res.json(await adminView())));
  app.post('/api/train/tour/setup', needUser, needAdmin, wrap(async (req, res) => {
    const b = req.body || {}; const c = cfg(); const int = (v, lo, hi, what) => { const n = Math.round(+v); if (!(n >= lo && n <= hi)) throw Object.assign(new Error(what), { status: 400 }); return n; };
    try {
      if (b.on !== undefined) c.on = !!b.on;
      if (b.fee !== undefined) c.fee = int(b.fee, 0, 100000, 'The entry is a number of XP, 0 or more');
      if (b.prize !== undefined) c.prize = int(b.prize, 0, 1e9, 'The prize is an amount in UZS');
      if (b.minPlayers !== undefined) c.minPlayers = int(b.minPlayers, 2, 100, 'Players needed: 2 or more');
      if (b.minutes !== undefined) c.minutes = int(b.minutes, 15, 180, 'Minutes for the round: 15 to 180');
    } catch (e) { return res.status(400).json({ error: e.message }); }
    await db.saveSetting('train', { ...(db.settings.train || {}), tour: c });
    await lib.act(req.user, 'admin', null, `Dispatcher tournament set-up: ${c.on ? 'on' : 'off'}, entry ${c.fee} XP, prize ${money(c.prize)}`).catch(() => {});
    res.json(await adminView());
  }));
  app.post('/api/train/tour/cases', needUser, needAdmin, wrap(async (req, res) => { // write this week's cases again (only before the round opens)
    const row = await weekRow(String((req.body || {}).week || '')); if (!row || row.state !== 'open') return res.status(409).json({ error: 'The cases can be written again only before the round opens' });
    if (!claude.on()) return res.status(400).json({ error: 'AI is off: add ANTHROPIC_API_KEY on Railway' });
    // the cases there are stay until the new ones are written
    const cases = await makeCases(row.w, null, true).catch((e) => { console.error('tour cases', e.message); return null; }); if (!cases) return res.status(502).json({ error: 'The AI could not write the cases now: try again in a minute' });
    res.json(await adminView());
  }));
  app.post('/api/train/tour/rejudge', needUser, needAdmin, wrap(async (req, res) => { // an entry the AI could not judge: once more
    const e = (await q(`UPDATE tour_entries e SET judge_tries = e.judge_tries FROM tour_weeks w WHERE e.id = $1 AND w.week = e.week AND w.state = 'review' AND e.verdict IS NULL AND e.started_at IS NOT NULL RETURNING e.id`, [+(req.body || {}).id || 0])).rows[0];
    if (!e) return res.status(409).json({ error: 'Nothing to judge again' });
    const s = await judgeEntry(e.id, null, true).catch((er) => { console.error('tour judge', er.message); return null; }); if (!s) return res.status(502).json({ error: 'The AI could not judge it now: try again in a minute' });
    res.json(await adminView());
  }));
  app.post('/api/train/tour/confirm', needUser, needAdmin, wrap(async (req, res) => {
    const b = req.body || {}; const row = await weekRow(String(b.week || '')); if (!row || row.state !== 'review') return res.status(409).json({ error: 'This tournament is not waiting for a winner' });
    const all = await entriesOf(row.w); const un = all.filter((e) => e.started_at && !e.verdict);
    if (un.length && !b.anyway) return res.status(409).json({ error: `${un.map((e) => e.name).join(', ')} ${un.length === 1 ? 'is' : 'are'} not judged yet and could still win. Judge again first.`, unjudged: un.length });
    const es = all.filter((e) => e.verdict); const top = R.rank(es.map((e) => ({ id: e.id, score: +e.score, seconds: e.seconds })))[0];
    const win = b.none ? null : b.userId ? es.find((e) => e.user_id === +b.userId) : top ? es.find((e) => e.id === top.id) : null;
    if (!b.none && !win) return res.status(400).json({ error: 'Pick a player who was judged' });
    await q(`UPDATE tour_weeks SET state = 'done', winner_id = $2, confirmed_by = $3, confirmed_at = now() WHERE week = $1 AND state = 'review'`, [row.w, win ? win.user_id : null, req.user.name]);
    for (const e of await entriesOf(row.w)) {
      if (win && e.user_id === win.user_id) await say(e.user_id, `You won this week's tournament with ${+win.score} of 100. The prize is ${money(row.prize)}: the company pays it to you. Open your result to read the judge's notes.`, 'You won the tournament.');
      else await say(e.user_id, win ? `${win.name} won this week's tournament with ${+win.score} of 100. Your result and the judge's notes on each of your answers are open.` : 'This week\'s tournament ended without a winner. Your result and the judge\'s notes are open.');
    }
    await lib.act(req.user, 'admin', null, `Dispatcher tournament ${row.w}: ${win ? `${win.name} confirmed as the winner (${money(row.prize)})` : 'closed without a winner'}`).catch(() => {});
    res.json(await adminView());
  }));
  app.post('/api/train/tour/paid', needUser, needAdmin, wrap(async (req, res) => {
    const set = await q(`UPDATE tour_weeks SET paid_at = now(), paid_by = $2 WHERE week = $1 AND state = 'done' AND winner_id IS NOT NULL AND paid_at IS NULL RETURNING week`, [String((req.body || {}).week || ''), req.user.name]);
    if (!set.rows.length) return res.status(409).json({ error: 'Nothing to mark as paid' });
    res.json(await adminView());
  }));
};
module.exports.tick = tick;
module.exports.makeCases = makeCases;
module.exports.judgeEntry = judgeEntry;
module.exports.weekOf = weekOf;
module.exports.cfg = cfg;
