// The dispatchers' own page and daily training: the profile (photo, level, XP, streak, badges), today's parts,
// the points, the feedback at the end of the day's training, and what an admin sees of each dispatcher.
// What is asked and how it is marked is in src/train.js.
// A dispatcher sees only his own; an admin sees every dispatcher's (and can do the training himself to try it).
const db = require('./db');
const lib = require('./lib');
const T = require('./train');
const hours = require('./api-hours');
const claude = require('./claude');
const kbase = require('./kb');
const stt = require('./transcribe');
const usage = require('./ai-usage');
const VOICE_RUNS = 3; // how many times a day one recording is written down again after "Record again"
const { q } = db;
const { wrap, needUser } = lib;

const IMG = /^image\/(jpeg|png|webp)$/;
const AUDIO = /^audio\/(webm|mp4|ogg|mpeg|wav|x-m4a|aac)$/;
// the two recordings of the day, in seconds: the audio note (3 minutes at least) and what to improve
const VOICE = { voice: { kind: 'update', min: 180, max: 600 }, grow: { kind: 'improve', min: 30, max: 180 } };
const text = (v, n) => String(v || '').replace(/\r/g, '').trim().slice(0, n);

// ---------- whose page ----------
// own page, or (an admin) the dispatcher named in ?user=
async function who(req, res) {
  const want = +req.query.user || 0;
  if (!want || want === req.user.id) return req.user;
  if (req.user.role !== 'admin') { res.status(403).json({ error: 'Only an admin can see other people' }); return null; }
  const u = (await q(`SELECT * FROM users WHERE id = $1 AND role = 'dispatcher'`, [want])).rows[0];
  if (!u) { res.status(404).json({ error: 'Dispatcher not found' }); return null; }
  return u;
}

// ---------- the day's row ----------
async function dayRow(userId, day) {
  await q(`INSERT INTO train_days (user_id, day) VALUES ($1, $2) ON CONFLICT DO NOTHING`, [userId, day]);
  return (await q(`SELECT tasks, score, done_at, feedback FROM train_days WHERE user_id = $1 AND day = $2`, [userId, day])).rows[0];
}
const setTask = (userId, day, key, value) => q(`UPDATE train_days SET tasks = jsonb_set(tasks, $3::text[], $4::jsonb) WHERE user_id = $1 AND day = $2`, [userId, day, [key], JSON.stringify(value)]);
// today's case stays the same once it was shown
async function caseOf(u, day, row) {
  const have = row.tasks.case && T.CASE_BY_ID[row.tasks.case.id];
  if (have && (!have.rule || row.tasks.case.first !== undefined)) return have;
  const ok = (await q(`SELECT case_id FROM train_rules`)).rows.map((r) => r.case_id);
  if (have && ok.includes(have.id)) return have;
  const recent = (await q(`SELECT tasks->'case'->>'id' id FROM train_days WHERE user_id = $1 AND day < $2 AND tasks->'case'->>'id' IS NOT NULL ORDER BY day DESC LIMIT 11`, [u.id, day])).rows.map((r) => r.id);
  // a case he missed comes back when it is due (3, 10, then 30 days later), before any new case
  const again = (await q(`SELECT case_id, stage FROM train_replay WHERE user_id = $1 AND cleared_at IS NULL AND due <= $2 ORDER BY due, case_id`, [u.id, day])).rows.find((r) => { const x = T.CASE_BY_ID[r.case_id]; return x && (!x.rule || ok.includes(x.id)); });
  if (again) { row.tasks.case = { id: again.case_id, replay: again.stage + 1 }; await setTask(u.id, day, 'case', row.tasks.case); return T.CASE_BY_ID[again.case_id]; }
  const c = T.caseFor(u.id, day, recent, ok);
  row.tasks.case = { id: c.id }; await setTask(u.id, day, 'case', row.tasks.case);
  return c;
}
const eyeDone = (e) => !!(e && (e.right || e.tries >= 2));
const caseDone = (k) => !!(k && k.selfTicks !== undefined);
const parts = (t) => ({ eye: eyeDone(t.eye), mem: eyeDone(t.mem), case: caseDone(t.case), reflect: !!(t.reflect && t.reflect.done), voice: !!(t.voice && t.voice.id), grow: !!(t.grow && t.grow.id), note: !!(t.note && t.note.id) });
// the two checks share their routes: "eye" is attention to detail, "mem" is memory
const slotOf = (req) => ((req.body || {}).slot === 'mem' ? 'mem' : 'eye');
const checkFor = (slot, userId, day, s = {}) => (slot === 'mem' ? T.memFor(userId, day, s.kind, s.lvl) : T.eyeFor(userId, day, s.kind, s.lvl));
// ---------- the level of each game: three right at once in a row is one level up, two misses in a row one level down ----------
const SKILL_UP = 3, SKILL_DOWN = 2, SKILL_MAX = 5;
async function skillOf(userId) {
  const o = { eye: { level: 1, run: 0 }, mem: { level: 1, run: 0 } };
  for (const r of (await q(`SELECT skill, level, run FROM train_skill WHERE user_id = $1`, [userId])).rows) if (o[r.skill]) o[r.skill] = { level: r.level, run: r.run };
  for (const k of ['eye', 'mem']) o[k].toNext = o[k].level >= SKILL_MAX ? null : SKILL_UP - Math.max(0, o[k].run);
  return o;
}
async function skillStep(userId, slot, right, tries) {
  const cur = (await q(`INSERT INTO train_skill (user_id, skill) VALUES ($1, $2) ON CONFLICT (user_id, skill) DO UPDATE SET skill = EXCLUDED.skill RETURNING level, run`, [userId, slot])).rows[0];
  let level = cur.level, run = cur.run; const was = level;
  if (right && tries === 1) { run = Math.max(run, 0) + 1; if (run >= SKILL_UP && level < SKILL_MAX) { level++; run = 0; } }
  else if (!right) { run = Math.min(run, 0) - 1; if (run <= -SKILL_DOWN && level > 1) { level--; run = 0; } }
  else run = 0; // right on the second try: neither up nor down
  run = Math.max(-SKILL_DOWN, Math.min(SKILL_UP, run));
  await q(`UPDATE train_skill SET level = $3, run = $4 WHERE user_id = $1 AND skill = $2`, [userId, slot, level, run]);
  return { was, now: level, toNext: level >= SKILL_MAX ? null : SKILL_UP - Math.max(0, run) };
}
// a day that starts now gets its two games and their levels once; they stay the same for that day
async function stamp(userId, day, row) {
  if (row.done_at) return row; let sk = null;
  for (const slot of ['eye', 'mem']) {
    const s = row.tasks[slot]; if (s && (s.kind || s.tries || s.asked)) continue;
    sk = sk || await skillOf(userId); row.tasks[slot] = { ...(s || {}), kind: T.kindFor(slot, userId, day), lvl: sk[slot].level }; await setTask(userId, day, slot, row.tasks[slot]);
  }
  return row;
}
const teamOf = async (userId) => (await q(`SELECT id, name FROM users WHERE active AND role = 'dispatcher' AND id <> $1 ORDER BY lower(name)`, [userId])).rows;

// ---------- XP ----------
// each thing earns its points once; a part marked again (the AI after the self-check) replaces its points
async function addXp(userId, day, kind, ref, xp) {
  await q(`INSERT INTO train_xp (user_id, day, kind, ref, xp) VALUES ($1, $2, $3, $4, $5) ON CONFLICT (user_id, kind, ref) DO UPDATE SET xp = EXCLUDED.xp`, [userId, day, kind, ref, Math.max(0, Math.round(xp))]);
}
const totalXp = async (userId) => +(await q(`SELECT coalesce(sum(xp), 0)::int n FROM train_xp WHERE user_id = $1`, [userId])).rows[0].n;
// shop tickets: 5 XP for opening one, 5 for closing it, 5 more when it is closed with the cost and the payment
// recorded; at most 30 a day, so tickets made only for points are not worth it
const TICKET_DAY_MAX = 30;
async function ticket(user, eventId, what) {
  if (!user || !['dispatcher', 'admin'].includes(user.role) || !['open', 'close', 'paid'].includes(what)) return;
  const day = await lib.today();
  const got = +(await q(`SELECT coalesce(sum(xp), 0)::int n FROM train_xp WHERE user_id = $1 AND kind = 'ticket' AND day = $2`, [user.id, day])).rows[0].n;
  if (got >= TICKET_DAY_MAX) return;
  await q(`INSERT INTO train_xp (user_id, day, kind, ref, xp) VALUES ($1, $2, 'ticket', $3, 5) ON CONFLICT DO NOTHING`, [user.id, day, `${eventId}:${what}`]);
}

// ---------- the streak ----------
// Days in a row with the training finished. A day that is not a working day for the person, or an approved day
// off, neither adds nor breaks. One missed working day a week (Monday to Sunday) is forgiven: the "freeze".
const monday = (d) => { const x = new Date(d + 'T12:00:00Z'); return T.addDays(d, -((x.getUTCDay() + 6) % 7)); };
async function streakOf(u, today) {
  const born = (await q(`SELECT (created_at AT TIME ZONE $2)::date::text d FROM users WHERE id = $1`, [u.id, db.settings.tz])).rows[0].d;
  const done = new Set((await q(`SELECT day::text d FROM train_days WHERE user_id = $1 AND done_at IS NOT NULL AND day >= $2::date - 400`, [u.id, today])).rows.map((r) => r.d));
  const offs = new Set((await q(`SELECT day::text d FROM days_off WHERE user_id = $1 AND day >= $2::date - 400`, [u.id, today])).rows.map((r) => r.d));
  const week = hours.weekOf(u); const works = (d) => !!week[new Date(d + 'T12:00:00Z').getUTCDay()] && !offs.has(d);
  let from = T.addDays(today, -400); if (born > from) from = born;
  let run = 0, best = 0, bank = 0; const frozen = new Set(); const days = []; // bank: saved days, one for every 7 trainings in a row, three at most
  for (let d = from; d <= today; d = T.addDays(d, 1)) {
    let s;
    if (done.has(d)) { run++; best = Math.max(best, run); if (run % 7 === 0) bank = Math.min(3, bank + 1); s = 'done'; }
    else if (d === today) s = 'today';
    else if (!works(d)) s = 'skip';
    else if (run > 0 && !frozen.has(monday(d))) { frozen.add(monday(d)); s = 'frozen'; }
    else if (run > 0 && bank > 0) { bank--; s = 'saved'; } // a saved day covers the miss
    else { run = 0; s = 'miss'; }
    days.push({ d, s });
  }
  return { current: run, best, atStake: run > 0 && !done.has(today) && works(today), freezeUsed: frozen.has(monday(today)), saved: bank, toSave: 7 - (run % 7), days: days.slice(-14) };
}

// ---------- badges ----------
async function counts(u) {
  const a = (await q(`SELECT count(*) FILTER (WHERE done_at IS NOT NULL)::int sessions, count(*) FILTER (WHERE done_at IS NOT NULL AND score >= 90)::int perfect,
      count(*) FILTER (WHERE (tasks->'eye'->>'right')::boolean AND (tasks->'eye'->>'tries')::int = 1)::int eye,
      count(*) FILTER (WHERE (tasks->'mem'->>'right')::boolean AND (tasks->'mem'->>'tries')::int = 1)::int mem,
      count(*) FILTER (WHERE (tasks->'case'->>'firstPts')::int = 10)::int ask, count(*) FILTER (WHERE (tasks->'case'->>'whyRight')::boolean)::int why,
      count(*) FILTER (WHERE done_at IS NOT NULL AND ((tasks->'case'->'ai'->>'replyScore')::int >= 4 OR (tasks->'case'->'ai' IS NULL AND (tasks->'case'->>'selfTicks')::int = 3)))::int voice,
      count(*) FILTER (WHERE (tasks->'reflect'->>'done')::boolean)::int reflect, round(avg(score) FILTER (WHERE done_at IS NOT NULL))::int avg
    FROM train_days WHERE user_id = $1`, [u.id])).rows[0];
  const notes = +(await q(`SELECT count(*)::int n FROM train_notes WHERE user_id = $1`, [u.id])).rows[0].n;
  const updates = +(await q(`SELECT count(*)::int n FROM train_voice WHERE user_id = $1 AND kind = 'update'`, [u.id])).rows[0].n;
  const kudos = +(await q(`SELECT count(*)::int n FROM train_named WHERE to_id = $1`, [u.id])).rows[0].n;
  const kb = +(await q(`SELECT count(*)::int n FROM tg_knowledge WHERE added_by_id = $1`, [u.id])).rows[0].n;
  const t = (await q(`SELECT count(*) FILTER (WHERE added_by_id = $1)::int opened, count(*) FILTER (WHERE closed_by_id = $1 AND status = 'fixed')::int closed,
      count(*) FILTER (WHERE closed_by_id = $1 AND status = 'fixed' AND cost IS NOT NULL AND paid)::int paid FROM truck_events WHERE added_by_id = $1 OR closed_by_id = $1`, [u.id])).rows[0];
  return { ...a, notes, updates, kudos, kb, ...t };
}
async function badgesOf(u, streak) {
  const c = await counts(u);
  const have = { d_streak: streak.best, d_sessions: c.sessions, d_perfect: c.perfect, d_eye: c.eye, d_ask: c.ask, d_why: c.why, d_voice: c.voice, d_reflect: c.reflect, d_notes: c.notes, d_opened: c.opened, d_closed: c.closed, d_paid: c.paid, d_mem: c.mem, d_updates: c.updates, d_kudos: c.kudos, d_kb: c.kb };
  const kept = Object.fromEntries((await q(`SELECT badge, max(level)::int level, max(earned_at) at FROM user_badges WHERE user_id = $1 AND badge LIKE 'd\\_%' GROUP BY 1`, [u.id])).rows.map((r) => [r.badge, r]));
  const fresh = [];
  for (const b of T.BADGES) {
    const now = b.need.filter((x) => (have[b.id] || 0) >= x).length; const before = kept[b.id] ? kept[b.id].level : 0;
    for (let l = before + 1; l <= now; l++) await q(`INSERT INTO user_badges (user_id, badge, level) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`, [u.id, b.id, l]);
    if (now > before) { fresh.push({ id: b.id, icon: b.icon, name: b.name, level: now, levelName: T.TIERS[now - 1], have: have[b.id], unit: b.unit }); kept[b.id] = { level: now, at: new Date() };
      await db.notify(db.pool, u.id, 'badge', `New badge: ${b.name}, ${T.TIERS[now - 1]}. ${have[b.id]} ${b.unit}.`, '#/me'); }
  }
  const list = T.BADGES.map((b) => { const lvl = kept[b.id] ? kept[b.id].level : 0; const n = have[b.id] || 0;
    return { id: b.id, group: b.group, icon: b.icon, name: b.name, what: b.what, unit: b.unit, need: b.need, have: n, level: lvl, levelName: lvl ? T.TIERS[lvl - 1] : null, next: lvl < 5 ? b.need[lvl] : null, nextName: lvl < 5 ? T.TIERS[lvl] : null, earnedAt: kept[b.id] ? kept[b.id].at : null }; });
  return { list, fresh, counts: c, earned: list.reduce((a, b) => a + b.level, 0), total: list.length * 5 };
}

// ---------- what the manager's last review asked for (from the driver groups; his own only) ----------
async function focusOf(userId) {
  const p = (await q(`SELECT profile FROM tg_people WHERE user_id = $1 AND profile IS NOT NULL ORDER BY profile_at DESC NULLS LAST LIMIT 1`, [userId])).rows[0];
  const x = (p && p.profile) || null; if (!x) return null;
  return { goal: (x.feedback || {}).goal || '', improve: (x.improve || []).slice(0, 3), tip: x.tip || '' };
}

// ---------- the feedback a dispatcher got, newest first, each with whether he marked it as read ----------
// coach: the AI coach's words after a day's training. grow: the coach's answer to what he said he wants to improve.
// review: the manager's review of how he writes to drivers. New = not marked as read, and at most FB_NEW_DAYS old
// (the review: until it is read), so the box does not fill with old days the first time it is opened.
const FB_NEW_DAYS = 7;
async function feedbackOf(userId, day) {
  const items = [];
  for (const d of (await q(`SELECT day::text d, score, feedback FROM train_days WHERE user_id = $1 AND feedback IS NOT NULL ORDER BY day DESC LIMIT 14`, [userId])).rows)
    items.push({ kind: 'coach', ref: d.d, day: d.d, score: d.score, feedback: d.feedback });
  for (const v of (await q(`SELECT id, day::text d, floor(extract(epoch FROM at))::bigint::text t, summary FROM train_voice WHERE user_id = $1 AND kind = 'improve' AND summary->'coach' IS NOT NULL ORDER BY day DESC LIMIT 10`, [userId])).rows)
    items.push({ kind: 'grow', ref: `${v.id}:${v.t}`, day: v.d, said: v.summary.summary || '', coach: v.summary.coach });
  const p = (await q(`SELECT profile, profile_at, (profile_at AT TIME ZONE $2)::date::text d FROM tg_people WHERE user_id = $1 AND profile IS NOT NULL AND profile_at IS NOT NULL ORDER BY profile_at DESC LIMIT 1`, [userId, db.settings.tz])).rows[0];
  if (p) { const x = p.profile || {}; const rv = { strengths: (x.strengths || []).slice(0, 3), improve: (x.improve || []).slice(0, 3), goal: (x.feedback || {}).goal || '', tip: x.tip || '' };
    if (rv.strengths.length || rv.improve.length || rv.goal || rv.tip) items.push({ kind: 'review', ref: new Date(p.profile_at).toISOString(), day: p.d, review: rv }); }
  const read = {}; for (const r of (await q(`SELECT kind, ref, at FROM train_fb_read WHERE user_id = $1`, [userId])).rows) read[r.kind + '|' + r.ref] = r.at;
  const since = T.addDays(day, -FB_NEW_DAYS);
  for (const it of items) { it.readAt = read[it.kind + '|' + it.ref] || null; it.fresh = !it.readAt && (it.kind === 'review' || it.day >= since); }
  items.sort((a, b) => (a.day < b.day ? 1 : a.day > b.day ? -1 : 0));
  return { items, fresh: items.filter((x) => x.fresh).length };
}

// ---------- today, as the phone may see it ----------
// ---------- the knowledge base, built by the dispatchers ----------
// A dispatcher writes a question (or a situation) and his answer, or answers a question the site asks him. The
// entry carries his name and waits in the knowledge base's "To approve" list; it earns XP when added and more when
// an admin approves it. Nothing that is already there is accepted: first by the words, then (AI on) by the meaning.
const KB_XP = { add: 10, approved: 15 }; const KB_DAY_MAX = 5; const KB_AI_ASKS = 6;
async function kbNear(question, answer, n = 8) {
  const rows = (await q(`SELECT id, question, answer, added_by, active FROM tg_knowledge ORDER BY id DESC LIMIT 4000`)).rows;
  const A = kbase.toks(question), AB = kbase.toks(question + ' ' + answer);
  return rows.map((r) => { const qq = kbase.sim(A, kbase.toks(r.question)); return { ...r, score: Math.max(qq, 0.5 * qq + 0.5 * kbase.sim(AB, kbase.toks(r.question + ' ' + r.answer))) }; })
    .sort((a, b) => b.score - a.score).slice(0, n);
}
// the entry this one repeats, or null
async function kbDuplicate(question, answer, { asked = false } = {}) {
  const near = await kbNear(question, answer);
  // an asked question is shared by everyone who gets it: for those, compare the answers
  const same = near.find((x) => (asked ? kbase.sim(kbase.toks(answer), kbase.toks(x.answer)) >= 0.6 : x.score >= 0.55));
  if (same) return same;
  const maybe = near.filter((x) => x.score >= 0.15).slice(0, 6);
  if (!maybe.length || !claude.on()) return null;
  try {
    const j = await claude.call({ source: 'website', feature: 'kb_duplicate', model: process.env.TRAIN_KB_MODEL || 'claude-haiku-5-5', body: T.kbDupBody({ question, answer }, maybe), timeout: 30000 });
    const id = +(((j.content || []).find((x) => x.type === 'tool_use') || {}).input || {}).duplicate_of || 0;
    return maybe.find((x) => x.id === id) || null;
  } catch (e) { return null; } // the words were checked; the reason is on the AI usage page
}
// the question waiting for this person; a new one when there is none
async function kbAsk(u) {
  const open = (await q(`SELECT id, question, by FROM kb_asks WHERE user_id = $1 AND state = 'open' ORDER BY id DESC LIMIT 1`, [u.id])).rows[0];
  if (open) return open;
  const mine = (await q(`SELECT question FROM kb_asks WHERE user_id = $1 ORDER BY id DESC LIMIT 200`, [u.id])).rows.map((r) => r.question);
  const have = (await q(`SELECT question FROM tg_knowledge WHERE kind = 'dispatch' ORDER BY id DESC LIMIT 400`)).rows.map((r) => r.question);
  const taken = (text) => [...mine, ...have].some((x) => kbase.sim(kbase.toks(text), kbase.toks(x)) >= 0.5);
  let question = '', by = 'site';
  const aiToday = +(await q(`SELECT count(*)::int n FROM kb_asks WHERE user_id = $1 AND by = 'ai' AND at > now() - interval '20 hours'`, [u.id])).rows[0].n;
  if (claude.on() && aiToday < KB_AI_ASKS) {
    try {
      const j = await claude.call({ source: 'website', feature: 'kb_ask', model: process.env.TRAIN_KB_MODEL || 'claude-haiku-5-5', body: T.kbAskBody([...mine, ...have]), timeout: 30000 });
      const x = text((((j.content || []).find((y) => y.type === 'tool_use') || {}).input || {}).question, 300);
      if (x.length >= 15 && !taken(x)) { question = x; by = 'ai'; }
    } catch (e) { /* the site's own questions below */ }
  }
  if (!question) { const left = T.KB_SEED.filter((x) => !taken(x)); if (!left.length) return null; question = left[Math.floor(Math.random() * left.length)]; }
  return (await q(`INSERT INTO kb_asks (user_id, question, by) VALUES ($1, $2, $3) RETURNING id, question, by`, [u.id, question, by])).rows[0];
}
const hesc = (s) => String(s === undefined || s === null ? '' : s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
// ---------- habits: a missed case comes back, the weak skill of the week, the dispatcher of the week ----------
const REPLAY_DAYS = [3, 10, 30]; const REPLAY_XP = 10; const FOCUS_XP = 30; const FOCUS_UP = 10; const BEST_XP = 25;
// after a case: a wrong first move or a wrong reason puts it on the list; getting it right when it comes back takes it off
async function replayAfter(userId, day, caseId, k) {
  const missed = (k.firstPts || 0) < 10 || !k.whyRight;
  if (k.replay) {
    if (!missed) { await q(`UPDATE train_replay SET cleared_at = now() WHERE user_id = $1 AND case_id = $2`, [userId, caseId]); await addXp(userId, day, 'replay', `replay:${caseId}:${day}`, REPLAY_XP); return { state: 'fixed', xp: REPLAY_XP }; }
    const days = REPLAY_DAYS[Math.min(k.replay, 2)];
    await q(`UPDATE train_replay SET stage = stage + 1, due = $3::date + $4::int WHERE user_id = $1 AND case_id = $2`, [userId, caseId, day, days]); return { state: 'again', days };
  }
  if (!missed) return null;
  await q(`INSERT INTO train_replay (user_id, case_id, stage, due, first_day) VALUES ($1, $2, 0, $3::date + $4::int, $3) ON CONFLICT (user_id, case_id) DO UPDATE SET stage = 0, due = EXCLUDED.due, cleared_at = NULL`, [userId, caseId, day, REPLAY_DAYS[0]]);
  return { state: 'new', days: REPLAY_DAYS[0] };
}
const replayWaiting = async (userId) => { const r = (await q(`SELECT count(*)::int n, min(due)::text next FROM train_replay WHERE user_id = $1 AND cleared_at IS NULL`, [userId])).rows[0]; return { waiting: r.n, next: r.next }; };
// each skill in percent over a set of finished days
const SKILL_NAMES = { eye: 'Attention to detail', mem: 'Memory', first: 'The first move', why: 'The reason', reply: 'The message', reflect: 'Reflection' };
const SKILL_TIPS = { eye: 'Read every line twice before you answer. Speed costs more than it saves.', mem: 'Say the numbers to yourself once before the screen changes.',
  first: 'Before you act, ask yourself: what is the one thing that is unclear here?', why: 'After each case, say the reason in one sentence in your own words.',
  reply: 'Write the message so the other person only has to pick or confirm.', reflect: 'Name one concrete thing, not a feeling: what happened, and what you do next time.' };
function skillsOf(rows) {
  const P = T.POINTS; const k = (t) => t.case || {};
  const pct = (f) => (rows.length ? Math.round(100 * rows.reduce((a, r) => a + Math.max(0, Math.min(1, f(r.tasks) || 0)), 0) / rows.length) : null);
  return { eye: pct((t) => (t.eye || {}).pts / P.eye), mem: pct((t) => (t.mem || {}).pts / P.mem), first: pct((t) => k(t).firstPts / 10), why: pct((t) => (k(t).whyRight ? 1 : 0)),
    reply: pct((t) => ((k(t).pts || 0) - (k(t).firstPts || 0) - (k(t).whyRight ? 10 : 0)) / 20), reflect: pct((t) => (t.reflect || {}).pts / P.reflect) };
}
const doneRows = async (userId, from, to) => (await q(`SELECT tasks, score FROM train_days WHERE user_id = $1 AND done_at IS NOT NULL AND day >= $2 AND day < $3`, [userId, from, to])).rows;
// the weak skill of the week: the lowest of the last 30 days, fixed on Monday, measured again through the week
async function weekFocusMake(userId, week) {
  const have = (await q(`SELECT skill, before FROM train_focus WHERE user_id = $1 AND week = $2`, [userId, week])).rows[0]; if (have) return { ...have, fresh: false };
  const rows = await doneRows(userId, T.addDays(week, -30), week); if (rows.length < 3) return null;
  const w = Object.entries(skillsOf(rows)).filter(([, v]) => v !== null).sort((a, b) => a[1] - b[1])[0]; if (!w || w[1] >= 85) return null;
  const made = (await q(`INSERT INTO train_focus (user_id, week, skill, before) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING RETURNING skill, before`, [userId, week, w[0], w[1]])).rows[0];
  return made ? { ...made, fresh: true } : null;
}
async function weekFocusOut(u, day) {
  const week = weekOf(day); const f = await weekFocusMake(u.id, week); if (!f) return null;
  const rows = await doneRows(u.id, week, T.addDays(week, 7)); const now = rows.length ? skillsOf(rows)[f.skill] : null;
  return { skill: f.skill, name: SKILL_NAMES[f.skill], tip: SKILL_TIPS[f.skill], before: f.before, now, days: rows.length, goal: Math.min(100, f.before + FOCUS_UP), needDays: 3, xp: FOCUS_XP };
}
// the weeks that are over: did the skill go up? (the background job calls this)
async function weekFocusJudge() {
  const day = await lib.today(); const out = [];
  for (const f of (await q(`SELECT user_id, week::text w, skill, before FROM train_focus WHERE judged_at IS NULL AND week < $1`, [weekOf(day)])).rows) {
    const rows = await doneRows(f.user_id, f.w, T.addDays(f.w, 7)); const after = rows.length ? skillsOf(rows)[f.skill] : null;
    const won = rows.length >= 3 && after !== null && after >= Math.min(100, f.before + FOCUS_UP);
    await q(`UPDATE train_focus SET after = $3, won = $4, judged_at = now() WHERE user_id = $1 AND week = $2`, [f.user_id, f.w, after, won]);
    if (won) await addXp(f.user_id, day, 'focus', `focus:${f.w}`, FOCUS_XP);
    out.push({ userId: f.user_id, skill: SKILL_NAMES[f.skill], before: f.before, after, won, days: rows.length });
  }
  return out;
}
// the dispatcher of last week: trainings done, thanks received, knowledge that was approved (the background job calls this on Monday)
async function bestOfWeek() {
  const day = await lib.today(); const week = weekOf(day); const from = T.addDays(week, -7);
  if ((await q(`SELECT 1 FROM train_best WHERE week = $1`, [from])).rows[0]) return null;
  let top = null;
  for (const u of (await q(`SELECT id, name FROM users WHERE active AND role = 'dispatcher' AND email NOT LIKE '%@no-login.fleethire'`)).rows) {
    const r = (await q(`SELECT (SELECT count(*)::int FROM train_days WHERE user_id = $1 AND done_at IS NOT NULL AND day >= $2 AND day < $3) days,
      (SELECT coalesce(round(avg(score)), 0)::int FROM train_days WHERE user_id = $1 AND done_at IS NOT NULL AND day >= $2 AND day < $3) avg,
      (SELECT count(*)::int FROM train_named WHERE to_id = $1 AND day >= $2 AND day < $3) named,
      (SELECT count(*)::int FROM tg_knowledge WHERE added_by_id = $1 AND active AND created_at::date >= $2 AND created_at::date < $3) kb`, [u.id, from, week])).rows[0];
    const points = r.days * 10 + r.named * 15 + r.kb * 20; if (r.days < 3) continue;
    if (!top || points > top.points || (points === top.points && r.avg > top.why.avg)) top = { id: u.id, name: u.name, points, why: r };
  }
  const made = (await q(`INSERT INTO train_best (week, user_id, points, why) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING RETURNING week`, [from, top ? top.id : null, top ? top.points : 0, JSON.stringify(top ? top.why : {})])).rows[0];
  if (!made || !top) return null;
  await addXp(top.id, day, 'best', `best:${from}`, BEST_XP);
  return { ...top, week: from, xp: BEST_XP };
}
const bestWhy = (w) => [w.days ? `${w.days} training${w.days === 1 ? '' : 's'}` : '', w.named ? `thanked ${w.named} time${w.named === 1 ? '' : 's'}` : '', w.kb ? `${w.kb} knowledge entr${w.kb === 1 ? 'y' : 'ies'}` : ''].filter(Boolean).join(', ');
// ---------- wow: the month as a story, his own words a month later, rare badges, the shop ----------
const monthBounds = (ym) => { const [y, m] = ym.split('-').map(Number); return { from: `${ym}-01`, to: new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 10) }; };
const prevMonth = (day) => { const d = new Date(day.slice(0, 7) + '-01T12:00:00Z'); d.setUTCMonth(d.getUTCMonth() - 1); return d.toISOString().slice(0, 7); };
const avgOf = (xs) => (xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : null);
const skillMove = (was, now) => { let top = null; for (const k of Object.keys(SKILL_NAMES)) { if (was[k] === null || now[k] === null) continue; const up = now[k] - was[k]; if (!top || up > top.up) top = { name: SKILL_NAMES[k], from: was[k], to: now[k], up }; } return top && top.up > 0 ? top : null; };
async function storyOf(u, ym) {
  const { from, to } = monthBounds(ym);
  const rows = (await q(`SELECT day::text d, score, tasks FROM train_days WHERE user_id = $1 AND done_at IS NOT NULL AND day >= $2 AND day < $3 ORDER BY day`, [u.id, from, to])).rows; if (!rows.length) return null;
  const pb = monthBounds(prevMonth(from)); const before = await doneRows(u.id, pb.from, pb.to); const now = skillsOf(rows);
  const strong = Object.entries(now).filter(([, v]) => v !== null).sort((a, b) => b[1] - a[1])[0]; const best = [...rows].sort((a, b) => b.score - a.score)[0];
  const xp = +(await q(`SELECT coalesce(sum(xp), 0)::int n FROM train_xp WHERE user_id = $1 AND day >= $2 AND day < $3`, [u.id, from, to])).rows[0].n;
  const th = (await q(`SELECT k.text, f.name FROM train_named k JOIN users f ON f.id = k.from_id WHERE k.to_id = $1 AND k.day >= $2 AND k.day < $3 ORDER BY k.at DESC`, [u.id, from, to])).rows;
  const kb = +(await q(`SELECT count(*)::int n FROM tg_knowledge WHERE added_by_id = $1 AND active AND created_at::date >= $2 AND created_at::date < $3`, [u.id, from, to])).rows[0].n;
  const duels = +(await q(`SELECT count(*)::int n FROM train_duels WHERE week >= $2 AND week < $3 AND ((a_id = $1 AND a_text IS NOT NULL) OR (b_id = $1 AND b_text IS NOT NULL))`, [u.id, from, to])).rows[0].n;
  const said = (await q(`SELECT summary->>'summary' s FROM train_voice WHERE user_id = $1 AND day >= $2 AND day < $3 AND summary->>'summary' IS NOT NULL AND coalesce(summary->>'empty', 'false') <> 'true' ORDER BY (kind = 'improve') DESC, day DESC LIMIT 1`, [u.id, from, to])).rows[0];
  return { month: ym, name: u.name, days: rows.length, avg: avgOf(rows.map((r) => r.score)), best: { day: best.d, score: best.score }, xp, strongest: strong ? { name: SKILL_NAMES[strong[0]], pct: strong[1] } : null,
    grew: before.length ? skillMove(skillsOf(before), now) : null, thanks: { count: th.length, text: th[0] ? th[0].text : null, from: th[0] ? th[0].name : null }, kb, duels, said: said ? said.s : null, level: T.levelOf(await totalXp(u.id)) };
}
const storyReady = async (u, day) => { if (+day.slice(8) > 10) return null; const ym = prevMonth(day); const b = monthBounds(ym); return (await doneRows(u.id, b.from, b.to)).length ? { month: ym } : null; };
// what he said he wanted to improve about a month ago, next to how the trainings went then and go now
async function lookBack(u, day) {
  const v = (await q(`SELECT day::text d, coalesce(summary->>'summary', left(transcript, 260)) said FROM train_voice WHERE user_id = $1 AND kind = 'improve' AND day <= $2::date - 28 AND day >= $2::date - 45
    AND coalesce(summary->>'summary', transcript) IS NOT NULL AND coalesce(summary->>'empty', 'false') <> 'true' ORDER BY day DESC LIMIT 1`, [u.id, day])).rows[0]; if (!v || !v.said) return null;
  const then = await doneRows(u.id, T.addDays(v.d, -13), T.addDays(v.d, 1)); const now = await doneRows(u.id, T.addDays(day, -13), T.addDays(day, 1));
  const both = then.length >= 2 && now.length >= 2;
  return { day: v.d, said: v.said, then: both ? avgOf(then.map((r) => r.score)) : null, now: both ? avgOf(now.map((r) => r.score)) : null, skill: both ? skillMove(skillsOf(then), skillsOf(now)) : null };
}
// rare badges: nobody sees what they are until someone earns one
const SECRETS = [
  { id: 'early', name: 'Early bird', what: 'Finished a training before 7 in the morning', sql: `EXISTS (SELECT 1 FROM train_days WHERE user_id = $1 AND done_at IS NOT NULL AND extract(hour FROM done_at AT TIME ZONE $2) < 7)` },
  { id: 'owl', name: 'Night owl', what: 'Finished a training after 11 at night', sql: `EXISTS (SELECT 1 FROM train_days WHERE user_id = $1 AND done_at IS NOT NULL AND extract(hour FROM done_at AT TIME ZONE $2) >= 23)` },
  { id: 'heart', name: 'Big heart', what: 'Thanked three teammates in one week', sql: `EXISTS (SELECT 1 FROM train_thanks WHERE from_id = $1 GROUP BY date_trunc('week', day) HAVING count(DISTINCT to_id) >= 3)` },
  { id: 'comeback', name: 'Second chance', what: 'Got a case right when it came back', sql: `EXISTS (SELECT 1 FROM train_xp WHERE user_id = $1 AND kind = 'replay')` },
  { id: 'sharp', name: 'Sharp week', what: 'Five trainings of 90 or more in one week', sql: `EXISTS (SELECT 1 FROM train_days WHERE user_id = $1 AND done_at IS NOT NULL AND score >= 90 GROUP BY date_trunc('week', day) HAVING count(*) >= 5)` },
  { id: 'duelist', name: 'Duelist', what: 'Answered four weekly duels', sql: `(SELECT count(*) FROM train_duels WHERE (a_id = $1 AND a_text IS NOT NULL) OR (b_id = $1 AND b_text IS NOT NULL)) >= 4` },
  { id: 'teacher', name: 'Teacher', what: 'The team approved a knowledge entry you wrote', sql: `EXISTS (SELECT 1 FROM tg_knowledge WHERE added_by_id = $1 AND active AND approved_by LIKE 'the team%')` },
  { id: 'magnet', name: 'Team favourite', what: 'Thanked by five different teammates', sql: `(SELECT count(DISTINCT from_id) FROM train_named WHERE to_id = $1) >= 5` }
];
const SECRET_XP = 15;
async function secretsOf(u, award) {
  const have = Object.fromEntries((await q(`SELECT badge_id, at FROM train_secret WHERE user_id = $1`, [u.id])).rows.map((r) => [r.badge_id, r.at])); const fresh = [];
  if (award) {
    const now = (await q(`SELECT ${SECRETS.map((s) => `(${s.sql}) AS ${s.id}`).join(', ')}, $2::text tz`, [u.id, db.settings.tz])).rows[0]; const day = await lib.today();
    for (const s of SECRETS) if (now[s.id] && !have[s.id]) {
      if (!(await q(`INSERT INTO train_secret (user_id, badge_id) VALUES ($1, $2) ON CONFLICT DO NOTHING RETURNING at`, [u.id, s.id])).rows[0]) continue;
      have[s.id] = new Date(); fresh.push(s.id); await addXp(u.id, day, 'secret', `secret:${s.id}`, SECRET_XP); }
  }
  const holders = Object.fromEntries((await q(`SELECT s.badge_id, count(*)::int n FROM train_secret s JOIN users x ON x.id = s.user_id WHERE x.active AND x.role = 'dispatcher' GROUP BY 1`)).rows.map((r) => [r.badge_id, r.n]));
  const team = +(await q(`SELECT count(*)::int n FROM users WHERE active AND role = 'dispatcher'`)).rows[0].n;
  const earned = SECRETS.filter((s) => have[s.id]).map((s) => ({ id: s.id, name: s.name, what: s.what, at: have[s.id], holders: holders[s.id] || 1, fresh: fresh.includes(s.id) }));
  return { earned, hidden: SECRETS.length - earned.length, team, xp: SECRET_XP };
}
// the shop: what he earned in XP, minus what he spent, buys what the admin offers. Levels keep counting all XP ever earned.
async function coinsOf(userId) {
  const xp = await totalXp(userId); const spent = +(await q(`SELECT coalesce(sum(cost), 0)::int n FROM train_orders WHERE user_id = $1 AND state <> 'refused'`, [userId])).rows[0].n;
  return { earned: xp, spent, balance: Math.max(0, xp - spent) };
}
const orderOut = (o) => ({ id: o.id, name: o.name, cost: o.cost, state: o.state, at: o.at, who: o.who || undefined, by: o.decided_by || null });
// ---------- dispatchers with each other: a teammate's profile, thanks, comments on an entry, the weekly duel ----------
const THANKS = { day: 2, xp: 5 }; const DUEL_XP = 10; const DUEL_WIN_XP = 15, DUEL_DRAW_XP = 5; // for the answer; on top for the one the AI names the stronger, or for each in a draw
const photoOf = async (id) => { const p = (await q(`SELECT at FROM user_photos WHERE user_id = $1`, [id])).rows[0]; return p ? new Date(p.at).getTime() : null; };
async function thanksLeft(me, toId, day) {
  const r = (await q(`SELECT count(*)::int n, count(*) FILTER (WHERE to_id = $3)::int him FROM train_thanks WHERE from_id = $1 AND day = $2`, [me.id, day, toId])).rows[0];
  return { left: me.role === 'admin' ? 1 : Math.max(0, THANKS.day - r.n), given: r.him > 0, xp: THANKS.xp, dayMax: THANKS.day };
}
// what a dispatcher sees of a teammate: the level, the badges, the thanks and the approved knowledge. Never the scores, the recordings or the coach's words.
async function mateOut(me, id) {
  const u = (await q(`SELECT * FROM users WHERE id = $1 AND active AND role = 'dispatcher'`, [id])).rows[0]; if (!u) return null;
  const day = await lib.today(); const streak = await streakOf(u, day); const b = await badgesOf(u, streak); const xp = await totalXp(u.id);
  const week = +(await q(`SELECT coalesce(sum(xp), 0)::int n FROM train_xp WHERE user_id = $1 AND day > $2::date - 7`, [u.id, day])).rows[0].n;
  const since = (await q(`SELECT (created_at AT TIME ZONE $2)::date::text d FROM users WHERE id = $1`, [u.id, db.settings.tz])).rows[0].d;
  const named = (await q(`SELECT k.day::text d, k.text, f.name FROM train_named k JOIN users f ON f.id = k.from_id WHERE k.to_id = $1 ORDER BY k.day DESC, k.at DESC LIMIT 8`, [u.id])).rows;
  const entries = (await q(`SELECT id, question, answer FROM tg_knowledge WHERE added_by_id = $1 AND active ORDER BY id DESC LIMIT 6`, [u.id])).rows;
  const kbOk = +(await q(`SELECT count(*)::int n FROM tg_knowledge WHERE added_by_id = $1 AND active`, [u.id])).rows[0].n;
  return { self: false, mate: true, today: day, person: { id: u.id, name: u.name, role: u.role, since, photo: await photoOf(u.id) }, level: T.levelOf(xp), xp: { total: xp, week },
    streak: { current: streak.current, best: streak.best }, badges: b.list, badgeGroups: T.BADGE_GROUPS.map((g) => ({ id: g.id, name: g.name, what: g.what })), earned: b.earned, total: b.total, tiers: T.TIERS,
    secrets: await secretsOf(u, false), kb: { approved: kbOk, entries }, kudos: { count: b.counts.kudos, recent: named.map((k) => ({ day: k.d, text: k.text, from: k.name })) }, thanks: await thanksLeft(me, u.id, day) };
}
// the comments on knowledge entries, by entry
async function kbNotes(ids, meId) {
  const out = {}; if (!ids.length) return out;
  for (const c of (await q(`SELECT c.id, c.entry_id, c.user_id, c.text, u.name, ${KB_CVOTES} votes, EXISTS (SELECT 1 FROM kb_comment_votes m WHERE m.comment_id = c.id AND m.user_id = $2) voted
      FROM kb_comments c JOIN users u ON u.id = c.user_id WHERE c.entry_id = ANY($1::int[]) ORDER BY c.id`, [ids, meId || 0])).rows)
    (out[c.entry_id] = out[c.entry_id] || []).push({ id: c.id, by: c.name, text: c.text, mine: c.user_id === meId, answer: c.text.length >= KB_ANSWER_MIN, votes: c.votes, voted: c.voted });
  return out;
}
// the weekly duel: two dispatchers, one case; each sees the other's answer after sending his own
const weekOf = (day) => T.addDays(day, -((new Date(day + 'T12:00:00Z').getUTCDay() + 6) % 7));
const duelCases = () => T.CASES.filter((c) => !c.rule);
async function duelPairs() { // called by the background job: pairs everyone with a login who has no duel this week
  const week = weekOf(await lib.today());
  const free = (await q(`SELECT u.id, u.name, EXISTS (SELECT 1 FROM train_duels d WHERE d.week = $1::date - 7 AND u.id IN (d.a_id, d.b_id)) last FROM users u
    WHERE u.active AND u.role = 'dispatcher' AND u.email NOT LIKE '%@no-login.fleethire' AND NOT EXISTS (SELECT 1 FROM train_duels d WHERE d.week = $1 AND u.id IN (d.a_id, d.b_id))`, [week])).rows;
  if (free.length < 2) return [];
  free.forEach((x) => { x.r = Math.random(); }); free.sort((a, b) => (a.last - b.last) || (a.r - b.r)); // whoever sat out last week goes first, so the one left over changes
  const made = [];
  for (let i = 0; i + 1 < free.length; i += 2) {
    const a = free[i], b = free[i + 1];
    const used = (await q(`SELECT case_id FROM train_duels WHERE a_id IN ($1, $2) OR b_id IN ($1, $2)`, [a.id, b.id])).rows.map((r) => r.case_id);
    const all = duelCases(); const pool = all.filter((c) => !used.includes(c.id)); const c = (pool.length ? pool : all)[Math.floor(Math.random() * (pool.length || all.length))];
    const d = (await q(`INSERT INTO train_duels (week, a_id, b_id, case_id) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING RETURNING id`, [week, a.id, b.id, c.id])).rows[0];
    if (d) made.push({ id: d.id, week, a, b, title: c.title });
  }
  return made;
}
async function duelView(d, me) {
  const first = d.a_id === me.id; const c = T.CASE_BY_ID[d.case_id] || { title: 'A case', situation: '', first: { options: [] } };
  const o = (await q(`SELECT id, name FROM users WHERE id = $1`, [first ? d.b_id : d.a_id])).rows[0] || { id: 0, name: 'A teammate' };
  const mine = first ? d.a_text : d.b_text, theirs = first ? d.b_text : d.a_text; const both = !!(mine && theirs);
  const best = [...c.first.options].sort((x, y) => y.pts - x.pts)[0];
  const v = both && d.verdict ? d.verdict : null; const side = first ? 'a' : 'b', oside = first ? 'b' : 'a';
  const result = v ? { state: v.winner === 'draw' ? 'draw' : v.winner === side ? 'won' : 'lost', why: v.reason, myScore: v[side].score, theirScore: v[oside].score, tip: v[side].tip, xp: v.winner === 'draw' ? DUEL_DRAW_XP : v.winner === side ? DUEL_WIN_XP : 0 } : null;
  return { id: d.id, week: d.w, with: { id: o.id, name: o.name, photo: await photoOf(o.id) }, title: c.title, situation: c.situation, mine: mine || null, theirDone: !!theirs, theirs: both ? theirs : null,
    best: both && best ? { move: best.t, note: best.note } : null, result, judging: both && !v && claude.on() && (d.judge_tries || 0) < 3 };
}
// the AI reads both answers and names the stronger one. The answers go in as A and B in a random order, without names.
// ask: for the checks, a function that stands in for the model. Returns the verdict, or null when there is none (yet).
const judging = new Set();
async function duelJudge(id, ask) {
  if (judging.has(id) || (!ask && !claude.on())) return null; judging.add(id);
  try {
    const d = (await q(`SELECT *, week::text w FROM train_duels WHERE id = $1`, [id])).rows[0];
    if (!d || !d.a_text || !d.b_text || d.verdict || d.judge_tries >= 3) return null;
    await q(`UPDATE train_duels SET judge_tries = judge_tries + 1 WHERE id = $1`, [id]);
    const c = T.CASE_BY_ID[d.case_id] || { situation: '', first: { options: [] } }; const flip = Math.random() < 0.5;
    const body = T.duelBody(c, flip ? d.b_text : d.a_text, flip ? d.a_text : d.b_text);
    const j = ask ? await ask(body, flip) : await claude.call({ source: 'website', feature: 'duel_judge', model: process.env.TRAIN_DUEL_MODEL || process.env.TRAIN_AI_MODEL || 'claude-sonnet-5-5', body, timeout: 60000 });
    const x = T.duelClean(j); if (!x) return null;
    const v = { winner: x.winner === 'draw' ? 'draw' : (x.winner === 'A') !== flip ? 'a' : 'b', reason: x.reason, a: flip ? x.b : x.a, b: flip ? x.a : x.b };
    // "answer A" in the reason is whoever was shown first: the names go in instead
    const names = Object.fromEntries((await q(`SELECT id, name FROM users WHERE id IN ($1, $2)`, [d.a_id, d.b_id])).rows.map((r) => [r.id, r.name.split(' ')[0]]));
    const nameOf = (L) => names[(L === 'A') !== flip ? d.a_id : d.b_id] || 'one of them';
    v.reason = v.reason.replace(/\banswers? ([AB])\b('s)?/gi, (m, L, s) => nameOf(L.toUpperCase()) + "'s answer");
    const set = await q(`UPDATE train_duels SET verdict = $2, judged_at = now() WHERE id = $1 AND verdict IS NULL RETURNING id`, [id, JSON.stringify(v)]); if (!set.rows.length) return null;
    const day = await lib.today(); const tj = require('./train-jobs'); const link = ['Open the duel', require('./tg/join').site() + '/#/duel'];
    for (const [uid, sd, other] of [[d.a_id, 'a', d.b_id], [d.b_id, 'b', d.a_id]]) {
      const xp = v.winner === 'draw' ? DUEL_DRAW_XP : v.winner === sd ? DUEL_WIN_XP : 0; if (xp) await addXp(uid, day, 'duel', `duelwin:${d.id}`, xp);
      const on = names[other] || 'your teammate';
      const msg = v.winner === 'draw' ? `The duel with ${on} is a draw: both answers were equally strong. +${xp} XP each.` : v.winner === sd ? `You won the duel with ${on}. +${xp} XP. Read why.` : `The duel is judged: ${on}'s answer was the stronger one this week. Read why, and the tip for yours.`;
      await db.notify(db.pool, uid, 'training', msg, '#/duel').catch(() => {});
      await tj.tell(uid, `<b>Weekly duel.</b> ${hesc(msg)}`, link).catch(() => {});
    }
    return v;
  } catch (e) { return null; } // the reason is on the AI usage page; the background job tries again (3 times at most)
  finally { judging.delete(id); }
}
// finished duels that have no verdict yet (the AI was off or failed when the second answer came in)
async function duelJudgeOpen() {
  if (!claude.on()) return 0; let n = 0;
  for (const r of (await q(`SELECT id FROM train_duels WHERE a_text IS NOT NULL AND b_text IS NOT NULL AND verdict IS NULL AND judge_tries < 3 AND week > now()::date - 15 ORDER BY id LIMIT 5`)).rows) if (await duelJudge(r.id)) n++;
  return n;
}
// dispatchers approve each other's entries: when enough of them said yes, the entry goes into use without an admin
const kbNeed = () => { const n = Math.round(+((db.settings.train || {}).kbVotes)); return n >= 1 && n <= 200 ? n : 12; };
const KB_VOTES = `(SELECT count(*)::int FROM kb_votes v JOIN users vu ON vu.id = v.user_id WHERE v.entry_id = k.id AND vu.active AND vu.role = 'dispatcher')`;
const KB_CVOTES = `(SELECT count(*)::int FROM kb_comment_votes v JOIN users vu ON vu.id = v.user_id WHERE v.comment_id = c.id AND vu.active AND vu.role = 'dispatcher')`;
const KB_ANSWER_MIN = 40; // a comment this long can be voted the answer; a shorter one is a remark
async function kbTeamApprove(id) {
  const need = kbNeed(); const row = (await q(`SELECT ${KB_VOTES} n FROM tg_knowledge k WHERE k.id = $1`, [id])).rows[0]; const votes = row ? +row.n : 0;
  if (votes < need) return { votes, need, approved: (await kbCommentWins(id, need)) };
  const k = (await q(`UPDATE tg_knowledge SET active = true, review = false, approved_by = $2 WHERE id = $1 AND NOT active AND review RETURNING *`, [id, `the team (${votes} dispatchers)`])).rows[0];
  if (!k) return { votes, need, approved: false };
  await kbApproved(k).catch(() => {});
  for (const a of (await q(`SELECT id FROM users WHERE active AND role = 'admin'`)).rows)
    await db.notify(db.pool, a.id, 'kb', `${votes} dispatchers approved a knowledge base entry by ${k.added_by || 'a dispatcher'}, so it is in use now: ${String(k.question).slice(0, 200)}`, '#/kb').catch(() => {});
  return { votes, need, approved: true };
}
// the comment the most dispatchers backed, once it has enough votes: its text becomes the answer and the entry goes into
// use. The old answer is kept under "other ways the team said it". The comment's writer gets the approval XP.
async function kbCommentWins(id, need) {
  const c = (await q(`SELECT c.id, c.user_id, c.text, u.name, ${KB_CVOTES} n FROM kb_comments c JOIN users u ON u.id = c.user_id
    WHERE c.entry_id = $1 AND length(c.text) >= $2 ORDER BY n DESC, c.id LIMIT 1`, [id, KB_ANSWER_MIN])).rows[0];
  if (!c || c.n < need) return false;
  const k = (await q(`UPDATE tg_knowledge SET variants = variants || jsonb_build_array(jsonb_build_object('answer', answer, 'by', added_by, 'at', now())), answer = $2,
      active = true, review = false, approved_by = $3, updated_at = now() WHERE id = $1 AND NOT active AND review RETURNING *`, [id, c.text, `the team (${c.n} dispatchers), with the answer by ${c.name}`])).rows[0];
  if (!k) return false;
  const day = await lib.today();
  await q(`INSERT INTO train_xp (user_id, day, kind, ref, xp) VALUES ($1, $2, 'kb', $3, $4) ON CONFLICT DO NOTHING`, [c.user_id, day, `okc:${k.id}`, KB_XP.approved]);
  await db.notify(db.pool, c.user_id, 'kb', `${c.n} teammates chose your comment as the answer (+${KB_XP.approved} XP): ${String(k.question).slice(0, 200)}`, '#/know').catch(() => {});
  if (k.added_by_id && k.added_by_id !== c.user_id) await db.notify(db.pool, k.added_by_id, 'kb', `The team chose ${c.name}'s answer to your question, and it is in the knowledge base now: ${String(k.question).slice(0, 200)}`, '#/know').catch(() => {});
  for (const a of (await q(`SELECT id FROM users WHERE active AND role = 'admin'`)).rows)
    await db.notify(db.pool, a.id, 'kb', `${c.n} dispatchers chose ${c.name}'s comment as the answer, so the entry is in use now: ${String(k.question).slice(0, 200)}`, '#/kb').catch(() => {});
  return true;
}
// an admin (or enough dispatchers) approved an entry a dispatcher wrote
async function kbApproved(k) {
  if (!k || !k.added_by_id) return;
  const day = await lib.today();
  await q(`INSERT INTO train_xp (user_id, day, kind, ref, xp) VALUES ($1, $2, 'kb', $3, $4) ON CONFLICT DO NOTHING`, [k.added_by_id, day, `ok:${k.id}`, KB_XP.approved]);
  await db.notify(db.pool, k.added_by_id, 'kb', `Your knowledge base entry was approved (+${KB_XP.approved} XP): ${String(k.question).slice(0, 200)}`, '#/know').catch(() => {});
}
// ---------- the recordings as text: OpenAI writes down what was said, Claude sums it up (both in the background) ----------
const isEnglish = (l) => !l || /^(en|english)$/i.test(l);
const VCOLS = `id, day::text d, seconds, kind, transcript, lang, summary, ai_state, ai_error, held, purged_at`;
const vOut = (v) => { const s = v.summary || null; const ready = v.ai_state === 'done';
  return { id: v.id, day: v.d, seconds: v.seconds, kind: v.kind, state: ready ? 'done' : v.ai_state === 'fail' ? 'fail' : stt.on() ? 'wait' : 'off', error: v.ai_state === 'fail' ? v.ai_error : null,
    english: ready ? isEnglish(v.lang) && (!s || s.english !== false) : null, lang: v.lang || null, empty: !!(s && s.empty), summary: s ? s.summary : null, points: s ? s.points || [] : [], attention: s ? s.attention || '' : '', transcript: v.transcript || null, held: v.held || null, audio: !v.purged_at, coach: (s && s.coach) || null }; };
// a recording with almost nothing said: its points wait until an admin gives them (or not)
const slotOfKind = (kind) => (kind === 'improve' ? 'grow' : 'voice');
async function holdPoints(v) {
  if (!(await q(`UPDATE train_voice SET held = 'wait' WHERE id = $1 AND held IS NULL RETURNING id`, [v.id])).rows[0]) return;
  const slot = slotOfKind(v.kind); const row = (await q(`SELECT tasks, done_at FROM train_days WHERE user_id = $1 AND day = $2`, [v.user_id, v.d])).rows[0];
  const t = row && row.tasks[slot]; if (!t || !t.pts) return;
  await setTask(v.user_id, v.d, slot, { ...t, pts: 0, heldPts: t.pts }); await addXp(v.user_id, v.d, 'task', `${v.d}:${slot}`, 0);
  if (row.done_at) await q(`UPDATE train_days SET score = greatest(0, score - $3) WHERE user_id = $1 AND day = $2`, [v.user_id, v.d, t.pts]);
  await db.notify(db.pool, v.user_id, 'voice', `Almost nothing was said in your ${v.kind === 'improve' ? 'recording about what to improve' : 'audio note'}, so its ${t.pts} points wait until your manager has listened.`, '#/me').catch(() => {});
}
async function heldDecision(id, give) {
  const v = (await q(`SELECT id, user_id, kind, day::text d, held FROM train_voice WHERE id = $1`, [id])).rows[0];
  if (!v || v.held !== 'wait') return false;
  const slot = slotOfKind(v.kind); let pts = 0;
  if (give) {
    const row = (await q(`SELECT tasks, done_at FROM train_days WHERE user_id = $1 AND day = $2`, [v.user_id, v.d])).rows[0]; const t = row && row.tasks[slot];
    if (t) { pts = t.heldPts || T.POINTS[slot]; const next = { ...t, pts }; delete next.heldPts;
      await setTask(v.user_id, v.d, slot, next); await addXp(v.user_id, v.d, 'task', `${v.d}:${slot}`, pts);
      if (row.done_at) await q(`UPDATE train_days SET score = least(100, score + $3) WHERE user_id = $1 AND day = $2`, [v.user_id, v.d, pts]); }
  }
  await q(`UPDATE train_voice SET held = $2 WHERE id = $1`, [id, give ? 'yes' : 'no']);
  await db.notify(db.pool, v.user_id, 'voice', give ? `Your manager gave the ${pts} points for your recording of ${v.d}.` : `No points for your recording of ${v.d}: almost nothing was said. Talk it through properly next time.`, '#/me').catch(() => {});
  return true;
}
const worksOn = async (u, day) => !!hours.weekOf(u)[new Date(day + 'T12:00:00Z').getUTCDay()] && !(await q(`SELECT 1 FROM days_off WHERE user_id = $1 AND day = $2`, [u.id, day])).rows[0];
const voiceBusy = new Set();
async function voiceText(id) {
  if (!stt.on() || voiceBusy.has(id)) return; voiceBusy.add(id); let again = false;
  try {
    const v = (await q(`SELECT id, user_id, kind, day::text d, mime, data, seconds, transcript, lang, ai_runs, purged_at, at::text a FROM train_voice WHERE id = $1`, [id])).rows[0]; if (!v || v.purged_at) return;
    await q(`UPDATE train_voice SET ai_state = 'work', ai_error = NULL, ai_tries = ai_tries + 1 WHERE id = $1`, [id]);
    let words = v.transcript, lang = v.lang;
    if (words === null) {
      // the controls on the AI usage page: the daily cost cap, the minutes a day, and not the same recording over and over
      const stop = v.ai_runs >= VOICE_RUNS ? `This recording was replaced more than ${VOICE_RUNS} times today, so no text is written for it.` : await usage.audioStop(v.seconds);
      if (stop) { const e = new Error(stop); e.held = true; throw e; }
      await q(`UPDATE train_voice SET ai_runs = ai_runs + 1 WHERE id = $1`, [id]);
      let r; try { r = await stt.run(v.data, v.mime); } catch (e) { await usage.record({ source: 'website', feature: usage.AUDIO_FEATURE, model: stt.model(), usage: null, ok: false }); throw e; }
      await usage.record({ source: 'website', feature: usage.AUDIO_FEATURE, model: stt.model(), usage: { input_tokens: r.seconds || v.seconds || 0 }, ok: true });
      words = r.text; lang = r.language;
      if (!(await q(`UPDATE train_voice SET transcript = $2, lang = $3 WHERE id = $1 AND at::text = $4`, [id, words, lang, v.a])).rowCount) { again = true; return; } // recorded again meanwhile
    }
    let sum = null;
    if (words.replace(/\s+/g, ' ').trim().length < 40) sum = { summary: 'Almost nothing was said in this recording.', points: [], attention: '', english: true, empty: true };
    else if (claude.on()) {
      const j = await claude.call({ source: 'website', feature: 'voice_summary', model: process.env.TRAIN_VOICE_MODEL || 'claude-haiku-5-5', body: T.voiceSumBody(v.kind, words, lang), timeout: 60000 });
      sum = T.voiceClean(((j.content || []).find((x) => x.type === 'tool_use') || {}).input);
    }
    if (!(await q(`UPDATE train_voice SET summary = $2, ai_state = 'done' WHERE id = $1 AND at::text = $3`, [id, sum ? JSON.stringify(sum) : null, v.a])).rowCount) { again = true; return; }
    if (sum && sum.empty) await holdPoints(v);
    if (!isEnglish(lang) || (sum && !sum.english)) await db.notify(db.pool, v.user_id, 'voice', `Your ${v.kind === 'improve' ? 'recording about what to improve' : 'audio note'} was not in English. Please record in English, so your manager and the whole team can use it.`, '#/me').catch(() => {});
  } catch (e) {
    // held back by a limit: not a failed try, so it is picked up again when the limit allows
    await q(`UPDATE train_voice SET ai_state = 'fail', ai_error = $2, ai_tries = ai_tries - $3 WHERE id = $1`, [id, String(e.why || e.message || 'It did not work').slice(0, 300), e.held || e.kind === 'paused' ? 1 : 0]).catch(() => {});
  } finally { voiceBusy.delete(id); if (again) setImmediate(() => voiceText(id).catch(() => {})); }
}
// recordings left without text (the server restarted, or the service was down): picked up when an admin opens the team page
async function voiceCatchUp() {
  if (!stt.on()) return;
  const rows = (await q(`SELECT id FROM train_voice WHERE ai_state IS DISTINCT FROM 'done' AND purged_at IS NULL AND ai_tries < 3 AND at > now() - interval '7 days' ORDER BY id DESC LIMIT 6`)).rows;
  for (const r of rows) await voiceText(r.id);
}
const rec = (v, slot) => ({ done: !!(v && v.id), id: (v || {}).id || null, seconds: (v || {}).seconds || 0, pts: (v || {}).pts || 0, min: VOICE[slot].min, max: VOICE[slot].max });
const pub = (e, s) => ({ ...T.eyePublic(e, s), state: { lvl: s.lvl ?? null, done: eyeDone(s), right: !!s.right, tries: s.tries || 0, pts: s.pts || 0, asked: !!s.asked, note: s.note || '', given: eyeDone(s) ? s.given : undefined, answer: eyeDone(s) ? e.answer : undefined, explain: eyeDone(s) ? e.explain : undefined } });
async function todayOf(u) {
  const day = await lib.today(); const row = await stamp(u.id, day, await dayRow(u.id, day)); const t = row.tasks;
  const e = checkFor('eye', u.id, day, t.eye); const m = checkFor('mem', u.id, day, t.mem); const c = await caseOf(u, day, row); const ord = T.optionOrder(u.id, day, c);
  const es = t.eye || {}, k = t.case || {}, f = t.reflect || {};
  const best = c.first.options.find((o) => o.pts === 10);
  return { day, done: !!row.done_at, score: row.score, skills: await skillOf(u.id), points: T.POINTS, ai: claude.on(), stt: stt.on(), parts: parts(t), feedback: row.feedback || null,
    eye: pub(e, es), mem: pub(m, t.mem || {}),
    case: { id: c.id, title: c.title, situation: c.situation, replay: k.replay || 0, pts: k.pts || 0, done: caseDone(k),
      first: { q: c.first.q, options: ord.first.map((i) => ({ i, t: c.first.options[i].t })), chosen: k.first ?? null, pts: k.firstPts ?? null, note: k.first !== undefined ? c.first.options[k.first].note : null, best: k.first !== undefined ? best.t : null },
      why: k.first === undefined ? null : { q: c.why.q, options: ord.why.map((i) => ({ i, t: c.why.options[i] })), chosen: k.why ?? null, right: k.why !== undefined ? !!k.whyRight : null, rightText: k.why !== undefined ? c.why.options[c.why.right] : null, explain: k.why !== undefined ? c.why.explain : null },
      write: k.why === undefined ? null : { ask: c.write.ask, reply: k.reply || '', model: k.reply ? c.write.model : null, points: k.reply ? c.write.points : null, self: k.self || null, ai: k.ai || null } },
    reflect: { questions: T.REFLECT, answers: f.done ? Object.fromEntries(T.REFLECT.map((x) => [x.key, f[x.key] || ''])) : null, kudos: f.kudos || null, done: !!f.done, pts: f.pts || 0 },
    voice: rec(t.voice, 'voice'), grow: rec(t.grow, 'grow'), team: await teamOf(u.id),
    note: { done: !!(t.note && t.note.id), id: (t.note || {}).id || null, pts: (t.note || {}).pts || 0 },
    // Truck school: one or two questions from lessons this person passed (a small extra, outside the 100 points)
    truck: await require('./api-truck').reviewOf(u.id, day).catch(() => null) };
}

// ---------- the end of the day's training ----------
const finishing = new Set();
async function finish(u) {
  const day = await lib.today(); let row = await dayRow(u.id, day); const t = row.tasks; const p = parts(t);
  if (Object.values(p).some((x) => !x)) { const e = new Error('Finish every part first'); e.status = 400; throw e; }
  const before = T.levelOf(await totalXp(u.id));
  if (!row.done_at) {
    const c = T.CASE_BY_ID[t.case.id];
    let fb = null;
    if (claude.on()) {
      try {
        const model = process.env.TRAIN_AI_MODEL || 'claude-sonnet-5-5';
        const j = await claude.call({ source: 'website', feature: 'train_feedback', model, body: T.aiBody(t, c, ((await focusOf(u.id)) || {}).goal), timeout: 60000 });
        fb = T.aiClean(((j.content || []).find((x) => x.type === 'tool_use') || {}).input);
      } catch (e) { fb = null; } // the reason is on the AI usage page; the training still ends, marked by the site
    }
    if (fb) {
      // the AI's mark replaces the self-check on the reply; a rude reply earns almost nothing, whatever else it says
      const replyPts = fb.respectful ? fb.replyScore * 4 : Math.min(fb.replyScore * 4, 4);
      t.case.ai = { replyScore: fb.replyScore, note: fb.replyNote, respectful: fb.respectful }; t.case.replyPts = replyPts;
      t.case.pts = (t.case.firstPts || 0) + (t.case.whyRight ? 10 : 0) + replyPts;
      t.reflect.pts = fb.reflectScore * 2; t.reflect.ai = fb.reflectScore;
      await addXp(u.id, day, 'task', `${day}:case`, t.case.pts); await addXp(u.id, day, 'task', `${day}:reflect`, t.reflect.pts);
    }
    const feedback = fb ? { good: fb.good, fix: fb.fix, tomorrow: fb.tomorrow, by: 'ai' } : T.ruleFeedback(t, c);
    const score = Math.min(100, (t.eye.pts || 0) + (t.mem.pts || 0) + (t.case.pts || 0) + (t.reflect.pts || 0) + (t.voice.pts || 0) + (t.grow.pts || 0) + (t.note.pts || 0) + T.POINTS.bonus);
    const claimed = (await q(`UPDATE train_days SET done_at = now(), score = $3, feedback = $4::jsonb, tasks = $5::jsonb WHERE user_id = $1 AND day = $2 AND done_at IS NULL RETURNING 1`, [u.id, day, score, JSON.stringify(feedback), JSON.stringify(t)])).rows[0];
    if (claimed) {
      await addXp(u.id, day, 'task', `${day}:bonus`, T.POINTS.bonus);
      const st = await streakOf(u, day);
      await addXp(u.id, day, 'streak', `${day}:streak`, Math.min(st.current, 10) * 2); // a longer streak is worth more, up to 20 a day
      await lib.act(u, 'training', null, `Finished the daily training: ${score} of 100`).catch(() => {});
    }
    row = await dayRow(u.id, day);
  }
  const streak = await streakOf(u, day); const b = await badgesOf(u, streak); const level = T.levelOf(await totalXp(u.id));
  const xpToday = +(await q(`SELECT coalesce(sum(xp), 0)::int n FROM train_xp WHERE user_id = $1 AND day = $2`, [u.id, day])).rows[0].n;
  return { ok: true, day, score: row.score, feedback: row.feedback, xpToday, streak: { current: streak.current, best: streak.best }, level, levelUp: level.n > before.n, fresh: b.fresh };
}

const xpTurn = require('./turn');
module.exports = (app) => {
  // ---------- the profile ----------
  app.get('/api/train/me', needUser, wrap(async (req, res) => {
    const want = +req.query.user || 0; // a dispatcher opens a teammate: the public part only
    if (want && want !== req.user.id && req.user.role === 'dispatcher') { const m = await mateOut(req.user, want); return m ? res.json(m) : res.status(404).json({ error: 'Dispatcher not found' }); }
    const u = await who(req, res); if (!u) return;
    const day = await lib.today(); const tz = db.settings.tz;
    const row = (await q(`SELECT tasks, score, done_at FROM train_days WHERE user_id = $1 AND day = $2`, [u.id, day])).rows[0] || { tasks: {}, score: null, done_at: null };
    const streak = await streakOf(u, day); const b = await badgesOf(u, streak); const xp = await totalXp(u.id);
    const x = (await q(`SELECT coalesce(sum(xp) FILTER (WHERE day = $2), 0)::int today, coalesce(sum(xp) FILTER (WHERE day > $2::date - 7), 0)::int week FROM train_xp WHERE user_id = $1`, [u.id, day])).rows[0];
    const photo = (await q(`SELECT at FROM user_photos WHERE user_id = $1`, [u.id])).rows[0];
    const hist = (await q(`SELECT day::text d, score, feedback, done_at IS NOT NULL done FROM train_days WHERE user_id = $1 AND (done_at IS NOT NULL OR day = $2) ORDER BY day DESC LIMIT 14`, [u.id, day])).rows;
    const notes = (await q(`SELECT id, day::text d FROM train_notes WHERE user_id = $1 ORDER BY day DESC LIMIT 12`, [u.id])).rows;
    const tk = (await q(`SELECT count(*) FILTER (WHERE added_by_id = $1 AND at > now() - interval '7 days')::int opened7, count(*) FILTER (WHERE closed_by_id = $1 AND fixed_at > now() - interval '7 days')::int closed7,
        count(*) FILTER (WHERE status <> 'fixed' AND (added_by_id = $1 OR truck_id IN (SELECT id FROM trucks WHERE dispatcher_id = $1)))::int open FROM truck_events`, [u.id])).rows[0];
    const avg7 = (await q(`SELECT round(avg(score))::int n FROM (SELECT score FROM train_days WHERE user_id = $1 AND done_at IS NOT NULL ORDER BY day DESC LIMIT 7) s`, [u.id])).rows[0].n;
    const kbXp = +(await q(`SELECT coalesce(sum(xp), 0)::int n FROM train_xp WHERE user_id = $1 AND kind = 'kb'`, [u.id])).rows[0].n;
    const kbOk = +(await q(`SELECT count(*)::int n FROM tg_knowledge WHERE added_by_id = $1 AND active`, [u.id])).rows[0].n;
    const kudos = (await q(`SELECT k.day::text d, k.text, f.name FROM train_named k JOIN users f ON f.id = k.from_id WHERE k.to_id = $1 ORDER BY k.day DESC, k.at DESC LIMIT 8`, [u.id])).rows;
    const voices = (await q(`SELECT ${VCOLS} FROM train_voice WHERE user_id = $1 ORDER BY day DESC, kind DESC LIMIT 10`, [u.id])).rows;
    const since = (await q(`SELECT (created_at AT TIME ZONE $2)::date::text d FROM users WHERE id = $1`, [u.id, tz])).rows[0].d;
    res.json({ self: u.id === req.user.id, today: day,
      person: { id: u.id, name: u.name, role: u.role, since, photo: photo ? new Date(photo.at).getTime() : null },
      feedback: await feedbackOf(u.id, day), skills: await skillOf(u.id), level: T.levelOf(xp), levels: T.LEVELS.map(([at, name], i) => ({ n: i + 1, at, name })), xp: { total: xp, today: x.today, week: x.week },
      streak, coins: (await coinsOf(u.id)).balance, secrets: await secretsOf(u, u.id === req.user.id), lookBack: await lookBack(u, day), story: u.id === req.user.id ? await storyReady(u, day) : null, skillWeek: await weekFocusOut(u, day), replay: await replayWaiting(u.id), day: { done: !!row.done_at, score: row.score, parts: parts(row.tasks), max: 100 },
      badges: b.list, badgeGroups: T.BADGE_GROUPS.map((g) => ({ id: g.id, name: g.name, what: g.what })), earned: b.earned, total: b.total, tiers: T.TIERS,
      stats: { sessions: b.counts.sessions, avg: b.counts.avg, avg7, perfect: b.counts.perfect, eye: b.counts.eye, bestMoves: b.counts.ask },
      tickets: { opened7: tk.opened7, closed7: tk.closed7, open: tk.open, opened: b.counts.opened, closed: b.counts.closed },
      kb: { added: b.counts.kb, approved: kbOk, xp: kbXp }, kudos: { count: b.counts.kudos, recent: kudos.map((k) => ({ day: k.d, text: k.text, from: k.name })) }, voices: voices.map(vOut),
      focus: await focusOf(u.id), history: hist.map((h) => ({ day: h.d, score: h.score, done: h.done, feedback: h.feedback || null })), notes: notes.map((n) => ({ id: n.id, day: n.d })) });
  }));
  // the photo: a small square JPEG the phone made
  app.post('/api/train/photo', needUser, wrap(async (req, res) => {
    const b = req.body || {}; if (!IMG.test(String(b.mime || ''))) return res.status(400).json({ error: 'A photo: JPG, PNG or WebP' });
    const buf = Buffer.from(String(b.data || ''), 'base64'); if (!buf.length) return res.status(400).json({ error: 'The photo is empty' });
    if (buf.length > 1500000) return res.status(400).json({ error: 'The photo is too big' });
    await q(`INSERT INTO user_photos (user_id, mime, data) VALUES ($1, $2, $3) ON CONFLICT (user_id) DO UPDATE SET mime = EXCLUDED.mime, data = EXCLUDED.data, at = now()`, [req.user.id, b.mime, buf]);
    res.json({ ok: true });
  }));
  app.delete('/api/train/photo', needUser, wrap(async (req, res) => { await q(`DELETE FROM user_photos WHERE user_id = $1`, [req.user.id]); res.json({ ok: true }); }));
  app.get('/api/train/photo/:id', needUser, wrap(async (req, res) => {
    const id = +req.params.id || 0; if (id !== req.user.id && !['admin', 'dispatcher'].includes(req.user.role)) return res.status(403).json({ error: 'Only an admin can see other people' });
    const p = (await q(`SELECT mime, data FROM user_photos WHERE user_id = $1`, [id])).rows[0]; if (!p) return res.status(404).json({ error: 'No photo' });
    res.set({ 'Content-Type': p.mime, 'Cache-Control': 'private, max-age=86400' }).send(p.data);
  }));

  // a dispatcher marks a piece of feedback as read and understood: his own only
  app.post('/api/train/feedback/read', needUser, wrap(async (req, res) => {
    const b = req.body || {}; const day = await lib.today(); const fb = await feedbackOf(req.user.id, day);
    const list = b.all ? fb.items.filter((x) => x.fresh) : fb.items.filter((x) => x.kind === String(b.kind) && x.ref === String(b.ref));
    if (!list.length) return res.status(b.all ? 200 : 404).json(b.all ? { ok: true, marked: 0, fresh: fb.fresh } : { error: 'This feedback is not here any more' });
    for (const it of list) await q(`INSERT INTO train_fb_read (user_id, kind, ref) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`, [req.user.id, it.kind, it.ref]);
    res.json({ ok: true, marked: list.length, fresh: (await feedbackOf(req.user.id, day)).fresh });
  }));
  // ---------- today's training ----------
  app.get('/api/train/today', needUser, wrap(async (req, res) => res.json(await todayOf(req.user))));
  // the memory check: the update is read, now the questions (the update is not shown again)
  app.post('/api/train/eye/ask', needUser, wrap(async (req, res) => {
    const u = req.user; const day = await lib.today(); const row = await stamp(u.id, day, await dayRow(u.id, day)); const slot = slotOf(req);
    const s = row.tasks[slot] || {}; const e = checkFor(slot, u.id, day, s);
    if (!e.before) return res.status(400).json({ error: 'Not today' });
    if (!s.asked) await setTask(u.id, day, slot, { ...s, asked: true });
    res.json({ ok: true });
  }));
  app.post('/api/train/eye', needUser, wrap(async (req, res) => {
    const u = req.user; const day = await lib.today(); const row = await dayRow(u.id, day); if (row.done_at) return res.status(400).json({ error: 'Today\'s training is finished' });
    await stamp(u.id, day, row); const slot = slotOf(req); const s = row.tasks[slot] || {}; const e = checkFor(slot, u.id, day, s);
    if (eyeDone(s)) return res.status(400).json({ error: 'Already answered' });
    if (e.before && !s.asked) return res.status(400).json({ error: 'Look at it first' });
    let given = (req.body || {}).answer;
    // two things at once: the quick answers are given once, during the run; a second try is for the counts only
    if (e.input === 'dual') { const g = given && typeof given === 'object' && !Array.isArray(given) ? given : null; if (!g || !Array.isArray(g.totals) || g.totals.length !== e.answer.totals.length || g.totals.some((x) => String(x).trim() === '')) return res.status(400).json({ error: 'Give your answer first' });
      given = { quick: Array.isArray(s.quick) ? s.quick : (Array.isArray(g.quick) ? g.quick : []).slice(0, e.answer.yes.length).map((x) => (x === null || x === undefined ? null : x ? 1 : 0)), totals: g.totals.map((x) => String(x).slice(0, 4)) }; }
    if (e.input === 'line' && (typeof given !== 'string' || !given.trim())) return res.status(400).json({ error: 'Write your sentence first' });
    if (given === undefined || given === null || given === '' || (['quiz', 'text'].includes(e.input) && (!Array.isArray(given) || given.length !== e.answer.length))) return res.status(400).json({ error: 'Give your answer first' });
    const chk = e.input === 'line' ? T.lineCheck(e, given) : e.input === 'dual' ? T.dualCheck(e, given) : null;
    const right = T.eyeRight(e, given); const tries = chk && chk.final ? 2 : (s.tries || 0) + 1; const done = right || tries >= 2; const note = chk && !right ? chk.note : '';
    const pts = right ? (tries === 1 ? T.POINTS[slot] : Math.round(T.POINTS[slot] / 2)) : 0;
    await setTask(u.id, day, slot, { ...s, kind: e.kind, tries, right, pts, note, ...(e.input === 'dual' ? { quick: given.quick } : {}), given: e.input === 'dual' ? given.totals : Array.isArray(given) ? given.slice(0, 12).map((x) => String(x).slice(0, 24)) : String(given).slice(0, e.input === 'line' ? 400 : 12), at: new Date().toISOString() });
    if (done) await addXp(u.id, day, 'task', `${day}:${slot}`, pts);
    // a game with a level: the level moves, and a harder level pays a little more when it is right at once
    let level = null, bonus = 0;
    if (done && s.lvl !== undefined) { level = await skillStep(u.id, slot, right, tries); if (right && tries === 1 && s.lvl > 1) { bonus = s.lvl - 1; await addXp(u.id, day, 'level', `${day}:${slot}:lvl`, bonus); } }
    res.json({ note, level, bonus, right, done, tries, pts, left: done ? 0 : 2 - tries, answer: done ? e.answer : undefined, explain: done ? e.explain : undefined });
  }));
  // the case, one step at a time: first -> why -> reply -> self (each once, in this order)
  app.post('/api/train/case', needUser, wrap(async (req, res) => {
    const u = req.user; const day = await lib.today(); const row = await dayRow(u.id, day); if (row.done_at) return res.status(400).json({ error: 'Today\'s training is finished' });
    const c = await caseOf(u, day, row); const k = row.tasks.case; const b = req.body || {}; const step = b.step;
    const bad = (m) => res.status(400).json({ error: m });
    if (step === 'first') {
      if (k.first !== undefined) return bad('Already answered');
      const o = c.first.options[+b.value]; if (!o || !Number.isInteger(+b.value)) return bad('Choose one');
      await setTask(u.id, day, 'case', { ...k, first: +b.value, firstPts: o.pts });
      return res.json({ pts: o.pts, note: o.note, best: c.first.options.find((x) => x.pts === 10).t });
    }
    if (step === 'why') {
      if (k.first === undefined) return bad('Answer the first question first'); if (k.why !== undefined) return bad('Already answered');
      if (!Number.isInteger(+b.value) || !c.why.options[+b.value]) return bad('Choose one');
      const right = +b.value === c.why.right;
      await setTask(u.id, day, 'case', { ...k, why: +b.value, whyRight: right });
      return res.json({ right, rightText: c.why.options[c.why.right], explain: c.why.explain });
    }
    if (step === 'reply') {
      if (k.why === undefined) return bad('Answer the questions first'); if (k.reply) return bad('Already sent');
      const reply = text(b.value, 1500); if (reply.length < 20) return bad('Write the message you would really send (at least a full sentence)');
      await setTask(u.id, day, 'case', { ...k, reply });
      return res.json({ model: c.write.model, points: c.write.points });
    }
    if (step === 'self') {
      if (!k.reply) return bad('Write your reply first'); if (k.selfTicks !== undefined) return bad('Already checked');
      const self = (Array.isArray(b.value) ? b.value : []).slice(0, 3).map((x) => !!x); while (self.length < 3) self.push(false);
      const ticks = self.filter(Boolean).length; const replyPts = [8, 12, 16, 20][ticks];
      const pts = (k.firstPts || 0) + (k.whyRight ? 10 : 0) + replyPts;
      await setTask(u.id, day, 'case', { ...k, self, selfTicks: ticks, replyPts, pts, at: new Date().toISOString() });
      await addXp(u.id, day, 'task', `${day}:case`, pts);
      return res.json({ pts, replyPts, replay: await replayAfter(u.id, day, c.id, k) });
    }
    bad('Unknown step');
  }));
  app.post('/api/train/reflect', needUser, wrap(async (req, res) => {
    const u = req.user; const day = await lib.today(); const row = await dayRow(u.id, day); if (row.done_at) return res.status(400).json({ error: 'Today\'s training is finished' });
    if ((row.tasks.reflect || {}).done) return res.status(400).json({ error: 'Already saved' });
    const b = req.body || {}; const out = {};
    for (const x of T.REFLECT) { out[x.key] = text(b[x.key], 800); if (out[x.key].length < 10) return res.status(400).json({ error: `Write a little more for: ${x.q}`, field: x.key }); }
    // the teammate who worked hard today, and what they did right (asked whenever there is a teammate to name)
    const team = await teamOf(u.id); let kudos = null;
    if (team.length) {
      const to = team.find((x) => x.id === +b.kudosTo); const why = text(b.kudosText, 500);
      if (!to) return res.status(400).json({ error: 'Choose the teammate who worked hard today', field: 'kudosTo' });
      if (why.length < 10) return res.status(400).json({ error: 'Write what they did well', field: 'kudosText' });
      kudos = { to: to.id, name: to.name, text: why };
    }
    await setTask(u.id, day, 'reflect', { ...out, kudos, done: true, pts: T.POINTS.reflect, at: new Date().toISOString() });
    if (kudos) {
      await q(`INSERT INTO train_kudos (from_id, to_id, day, text) VALUES ($1, $2, $3, $4) ON CONFLICT (from_id, day) DO UPDATE SET to_id = EXCLUDED.to_id, text = EXCLUDED.text, at = now()`, [u.id, kudos.to, day, kudos.text]);
      await db.notify(db.pool, kudos.to, 'kudos', `${u.name} named you for good work today: ${kudos.text}`, '#/me').catch(() => {});
    }
    await addXp(u.id, day, 'task', `${day}:reflect`, T.POINTS.reflect);
    res.json({ ok: true, pts: T.POINTS.reflect });
  }));
  // the voice update: one recording a day, in the dispatcher's own words (a new one replaces it until the
  // training is finished). He and an admin can listen to it.
  app.post('/api/train/voice', needUser, wrap(async (req, res) => {
    const u = req.user; const day = await lib.today(); const row = await dayRow(u.id, day); if (row.done_at) return res.status(400).json({ error: 'Today\'s training is finished' });
    const b = req.body || {}; const slot = b.slot === 'grow' ? 'grow' : 'voice'; const V = VOICE[slot]; const mime = String(b.mime || '').split(';')[0].trim().toLowerCase();
    if (!AUDIO.test(mime)) return res.status(400).json({ error: 'This recording cannot be used. Try again, or use another browser.' });
    const buf = Buffer.from(String(b.data || ''), 'base64'); const seconds = Math.max(0, Math.min(V.max + 5, parseInt(b.seconds, 10) || 0));
    if (buf.length < 2000 || seconds < V.min) return res.status(400).json({ error: `The recording is too short. Speak for at least ${V.min >= 60 ? V.min / 60 + ' minutes' : V.min + ' seconds'}.` });
    if (buf.length > 16 * 1024 * 1024) return res.status(413).json({ error: 'The recording is too big to save. Record a shorter one.' });
    const id = (await q(`INSERT INTO train_voice (user_id, day, kind, mime, seconds, size, data) VALUES ($1, $2, $3, $4, $5, $6, $7)
      ON CONFLICT (user_id, day, kind) DO UPDATE SET mime = EXCLUDED.mime, seconds = EXCLUDED.seconds, size = EXCLUDED.size, data = EXCLUDED.data, at = now(),
        transcript = NULL, lang = NULL, summary = NULL, ai_state = NULL, ai_error = NULL, ai_tries = 0, held = NULL, purged_at = NULL RETURNING id`, [u.id, day, V.kind, mime, seconds, buf.length, buf])).rows[0].id;
    await setTask(u.id, day, slot, { id, seconds, pts: T.POINTS[slot], at: new Date().toISOString() });
    await addXp(u.id, day, 'task', `${day}:${slot}`, T.POINTS[slot]);
    res.json({ ok: true, id, pts: T.POINTS[slot] });
    setImmediate(() => voiceText(id).catch(() => {})); // the text and the summary, in the background
  }));
  // write the text and the summary again (after a failure): the owner or an admin
  app.post('/api/train/voice/:id/text', needUser, wrap(async (req, res) => {
    const id = +req.params.id || 0; const v = (await q(`SELECT user_id, ai_state FROM train_voice WHERE id = $1`, [id])).rows[0];
    if (!v || (v.user_id !== req.user.id && req.user.role !== 'admin')) return res.status(404).json({ error: 'Not found' });
    if (!stt.on()) return res.status(400).json({ error: 'Speech to text is not set up: OPENAI_API_KEY is missing' });
    if (v.ai_state !== 'done') { await q(`UPDATE train_voice SET ai_tries = 0 WHERE id = $1`, [id]); setImmediate(() => voiceText(id).catch(() => {})); }
    res.json({ ok: true });
  }));
  app.get('/api/train/voice/:id', needUser, wrap(async (req, res) => {
    const v = (await q(`SELECT user_id, mime, data, purged_at FROM train_voice WHERE id = $1`, [+req.params.id || 0])).rows[0];
    if (!v || (v.user_id !== req.user.id && req.user.role !== 'admin')) return res.status(404).json({ error: 'Not found' });
    if (v.purged_at) return res.status(410).json({ error: 'The audio was deleted after 15 days. The text is kept.' });
    res.set({ 'Content-Type': v.mime, 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' }).send(v.data);
  }));
  const NOTE_DARK = 35, NOTE_FLAT = 8;
  // the notebook page: one photo a day (a new one replaces it until the training is finished)
  app.post('/api/train/note', needUser, wrap(async (req, res) => {
    const u = req.user; const day = await lib.today(); const row = await dayRow(u.id, day); if (row.done_at) return res.status(400).json({ error: 'Today\'s training is finished' });
    const b = req.body || {}; if (!IMG.test(String(b.mime || ''))) return res.status(400).json({ error: 'A photo: JPG, PNG or WebP' });
    const buf = Buffer.from(String(b.data || ''), 'base64'); if (buf.length < 2000) return res.status(400).json({ error: 'The photo is empty' });
    if (buf.length > 6 * 1024 * 1024) return res.status(400).json({ error: 'Up to 6 MB' });
    // the page measures how light the photo is: a black or empty picture is not a notebook page
    const look = b.look && typeof b.look === 'object' ? { mean: +b.look.mean, spread: +b.look.spread } : null;
    if (look && look.mean < NOTE_DARK) return res.status(400).json({ error: 'This photo is almost black. Turn on the light and take a photo of your notebook page.' });
    if (look && look.spread < NOTE_FLAT) return res.status(400).json({ error: 'Nothing can be seen in this photo. Take a photo of the page you wrote today.' });
    const id = (await q(`INSERT INTO train_notes (user_id, day, mime, size, data) VALUES ($1, $2, $3, $4, $5) ON CONFLICT (user_id, day) DO UPDATE SET mime = EXCLUDED.mime, size = EXCLUDED.size, data = EXCLUDED.data, at = now() RETURNING id`, [u.id, day, b.mime, buf.length, buf])).rows[0].id;
    await setTask(u.id, day, 'note', { id, pts: T.POINTS.note, at: new Date().toISOString() });
    await addXp(u.id, day, 'task', `${day}:note`, T.POINTS.note);
    res.json({ ok: true, id, pts: T.POINTS.note });
  }));
  app.get('/api/train/note/:id', needUser, wrap(async (req, res) => {
    const n = (await q(`SELECT user_id, mime, data FROM train_notes WHERE id = $1`, [+req.params.id || 0])).rows[0];
    if (!n || (n.user_id !== req.user.id && req.user.role !== 'admin')) return res.status(404).json({ error: 'Not found' });
    res.set({ 'Content-Type': n.mime, 'Cache-Control': 'private, max-age=3600' }).send(n.data);
  }));
  // an admin removes a photo that is not a notebook page: the photo goes, and so do its points
  app.post('/api/train/note/:id/reject', needUser, lib.needAdmin, wrap(async (req, res) => {
    const n = (await q(`DELETE FROM train_notes WHERE id = $1 RETURNING user_id, day::text d`, [+req.params.id || 0])).rows[0];
    if (!n) return res.status(404).json({ error: 'This photo is already gone' });
    const row = (await q(`SELECT tasks, done_at FROM train_days WHERE user_id = $1 AND day = $2`, [n.user_id, n.d])).rows[0];
    const pts = (row && row.tasks.note && row.tasks.note.pts) || 0;
    if (row) await q(`UPDATE train_days SET tasks = tasks - 'note', score = CASE WHEN done_at IS NULL THEN score ELSE greatest(0, score - $3) END WHERE user_id = $1 AND day = $2`, [n.user_id, n.d, pts]);
    await q(`DELETE FROM train_xp WHERE user_id = $1 AND kind = 'task' AND ref = $2`, [n.user_id, `${n.d}:note`]);
    const today = n.d === (await lib.today()) && row && !row.done_at;
    await db.notify(db.pool, n.user_id, 'train', `Your notebook photo of ${n.d} was not a notebook page, so it was removed${pts ? ` with its ${pts} points` : ''}. ${today ? 'Take a photo of the page you wrote today.' : 'Next time, take a photo of the page you wrote that day.'}`, '#/me').catch(() => {});
    await lib.act(req.user, 'training', null, `Removed a notebook photo of ${n.d}: not a notebook page`).catch(() => {});
    res.json({ ok: true, pts });
  }));
  app.post('/api/train/finish', needUser, wrap(async (req, res) => {
    const key = req.user.id; if (finishing.has(key)) return res.status(409).json({ error: 'Still working on it. One moment.' });
    finishing.add(key);
    try { res.json(await finish(req.user)); } catch (e) { if (e.status === 400) return res.status(400).json({ error: e.message }); throw e; } finally { finishing.delete(key); }
  }));

  // ---------- the leaderboard: the dispatchers by XP this week. Name, photo, level, XP and streak only:
  // nobody's answers, scores, feedback or review are shown to another dispatcher. ----------
  app.get('/api/train/board', needUser, wrap(async (req, res) => {
    const day = await lib.today();
    const people = (await q(`SELECT u.*, coalesce((SELECT sum(xp) FROM train_xp x WHERE x.user_id = u.id), 0)::int xp, coalesce((SELECT sum(xp) FROM train_xp x WHERE x.user_id = u.id AND x.day > $1::date - 7), 0)::int week,
        (SELECT p.at FROM user_photos p WHERE p.user_id = u.id) photo_at, EXISTS (SELECT 1 FROM train_days t WHERE t.user_id = u.id AND t.day = $1 AND t.done_at IS NOT NULL) today
      FROM users u WHERE u.active AND u.role = 'dispatcher'`, [day])).rows; const out = [];
    for (const u of people) { const st = await streakOf(u, day); const L = T.levelOf(u.xp);
      out.push({ id: u.id, name: u.name, photo: u.photo_at ? new Date(u.photo_at).getTime() : null, level: L.n, levelName: L.name, week: u.week, streak: st.current, today: u.today, me: u.id === req.user.id }); }
    out.sort((a, b) => b.week - a.week || b.streak - a.streak || a.name.localeCompare(b.name));
    const bw = (await q(`SELECT b.week::text w, b.why, u.id, u.name FROM train_best b JOIN users u ON u.id = b.user_id WHERE b.week = $1::date - 7`, [weekOf(day)])).rows[0];
    res.json({ best: bw ? { id: bw.id, name: bw.name, why: bestWhy(bw.why), me: bw.id === req.user.id } : null, people: out.map((p, i) => ({ ...p, rank: i + 1 })) });
  }));

  // ---------- one finished day, in full (his own, or an admin) ----------
  app.get('/api/train/day', needUser, wrap(async (req, res) => {
    const u = await who(req, res); if (!u) return; const day = String(req.query.day || ''); if (!lib.isDate(day)) return res.status(400).json({ error: 'Which day?' });
    const row = (await q(`SELECT tasks, score, done_at, feedback FROM train_days WHERE user_id = $1 AND day = $2`, [u.id, day])).rows[0];
    if (!row || (!row.done_at && req.user.role !== 'admin')) return res.status(404).json({ error: 'No finished training that day' });
    const vs = {}; for (const v of (await q(`SELECT ${VCOLS} FROM train_voice WHERE user_id = $1 AND day = $2`, [u.id, day])).rows) vs[v.kind] = vOut(v);
    const t = row.tasks; const e = checkFor('eye', u.id, day, t.eye); const m = t.mem ? checkFor('mem', u.id, day, t.mem) : null; const c = t.case && T.CASE_BY_ID[t.case.id]; const k = t.case || {}, f = t.reflect || {};
    res.json({ day, score: row.score, done: !!row.done_at, feedback: row.feedback || null,
      eye: { title: e.title, instruction: e.instruction, right: !!(t.eye || {}).right, tries: (t.eye || {}).tries || 0, pts: (t.eye || {}).pts || 0, explain: e.explain },
      case: c ? { title: c.title, situation: c.situation, first: k.first !== undefined ? c.first.options[k.first].t : null, firstPts: k.firstPts ?? null, best: c.first.options.find((o) => o.pts === 10).t,
        whyRight: k.why !== undefined ? !!k.whyRight : null, ask: c.write.ask, reply: k.reply || '', model: c.write.model, points: c.write.points, self: k.self || null, ai: k.ai || null, pts: k.pts || 0 } : null,
      mem: m ? { title: m.title, right: !!t.mem.right, tries: t.mem.tries || 0, pts: t.mem.pts || 0, explain: m.explain } : null,
      reflect: f.done ? T.REFLECT.filter((x) => f[x.key]).map((x) => ({ q: x.q, a: f[x.key] })) : null, reflectPts: f.pts || 0, kudos: f.kudos || null,
      voice: t.voice && t.voice.id ? vs.update || { id: t.voice.id, seconds: t.voice.seconds || 0 } : null, grow: t.grow && t.grow.id ? vs.improve || { id: t.grow.id, seconds: t.grow.seconds || 0 } : null, note: (t.note || {}).id || null });
  }));

  // ---------- cases that state a company rule: an admin approves each rule before dispatchers get the case ----------
  app.get('/api/train/rules', needUser, lib.needAdmin, wrap(async (req, res) => {
    const ok = Object.fromEntries((await q(`SELECT r.case_id, r.at, u.name FROM train_rules r LEFT JOIN users u ON u.id = r.by_id`)).rows.map((r) => [r.case_id, r]));
    res.json({ open: T.CASES.filter((c) => !c.rule).length,
      cases: T.CASES.filter((c) => c.rule).map((c) => ({ id: c.id, title: c.title, rule: c.rule, situation: c.situation, approved: !!ok[c.id], by: ok[c.id] ? ok[c.id].name : null, at: ok[c.id] ? ok[c.id].at : null })) });
  }));
  app.post('/api/train/rules', needUser, lib.needAdmin, wrap(async (req, res) => {
    const b = req.body || {}; const c = T.CASE_BY_ID[String(b.id || '')]; if (!c || !c.rule) return res.status(404).json({ error: 'No such case' });
    if (b.approved) await q(`INSERT INTO train_rules (case_id, by_id) VALUES ($1, $2) ON CONFLICT (case_id) DO UPDATE SET by_id = EXCLUDED.by_id, at = now()`, [c.id, req.user.id]);
    else await q(`DELETE FROM train_rules WHERE case_id = $1`, [c.id]);
    res.json({ ok: true });
  }));

  // ---------- the knowledge base, built by the dispatchers ----------
  app.get('/api/train/kb', needUser, wrap(async (req, res) => {
    const u = req.user; const day = await lib.today();
    const mine = (await q(`SELECT k.id, k.question, k.answer, k.active, k.review, k.created_at, ${KB_VOTES} votes FROM tg_knowledge k WHERE k.added_by_id = $1 ORDER BY k.id DESC LIMIT 60`, [u.id])).rows;
    const today = +(await q(`SELECT count(*)::int n FROM train_xp WHERE user_id = $1 AND kind = 'kb' AND day = $2 AND ref LIKE 'add:%'`, [u.id, day])).rows[0].n;
    const xp = +(await q(`SELECT coalesce(sum(xp), 0)::int n FROM train_xp WHERE user_id = $1 AND kind = 'kb'`, [u.id])).rows[0].n;
    const ask = await kbAsk(u);
    const others = (await q(`SELECT k.id, k.question, k.answer, k.added_by, k.added_by_id, k.created_at, ${KB_VOTES} votes, EXISTS (SELECT 1 FROM kb_votes m WHERE m.entry_id = k.id AND m.user_id = $1) voted
      FROM tg_knowledge k WHERE NOT k.active AND k.review AND k.added_by_id IS NOT NULL AND k.added_by_id <> $1 ORDER BY voted, k.id DESC LIMIT 40`, [u.id])).rows;
    const N = await kbNotes([...others.map((x) => x.id), ...mine.filter((x) => !x.active && x.review).map((x) => x.id)], u.id);
    res.json({ need: kbNeed(), canVote: u.role === 'dispatcher', review: others.map((x) => ({ id: x.id, question: x.question, answer: x.answer, by: x.added_by || null, byId: x.added_by_id, votes: x.votes, voted: x.voted, at: x.created_at, notes: N[x.id] || [] })),
      ai: claude.on(), stt: stt.on(), points: KB_XP, dayMax: KB_DAY_MAX, today, xp, ask: ask ? { id: ask.id, question: ask.question, by: ask.by } : null,
      counts: { added: mine.length, approved: mine.filter((x) => x.active).length, waiting: mine.filter((x) => !x.active && x.review).length },
      mine: mine.map((x) => ({ id: x.id, question: x.question, answer: x.answer, state: x.active ? 'use' : x.review ? 'wait' : 'off', votes: x.votes, at: x.created_at, notes: N[x.id] || [] })) });
  }));
  // a dispatcher says a teammate's entry is right (or takes it back); enough of them approve it
  app.post('/api/train/kb/:id/vote', needUser, wrap(async (req, res) => {
    const u = req.user; if (u.role !== 'dispatcher') return res.status(403).json({ error: 'Dispatchers approve here. An admin approves on the knowledge base page.' });
    const k = (await q(`SELECT id, added_by_id, active, review FROM tg_knowledge WHERE id = $1`, [+req.params.id || 0])).rows[0];
    if (!k || !k.added_by_id) return res.status(404).json({ error: 'Not found' });
    if (k.added_by_id === u.id) return res.status(400).json({ error: 'You cannot approve your own entry' });
    if (k.active || !k.review) return res.status(409).json({ error: 'This entry is no longer waiting for approval' });
    if ((req.body || {}).on === false) await q(`DELETE FROM kb_votes WHERE entry_id = $1 AND user_id = $2`, [k.id, u.id]);
    else { await q(`DELETE FROM kb_comment_votes WHERE user_id = $2 AND comment_id IN (SELECT id FROM kb_comments WHERE entry_id = $1)`, [k.id, u.id]); await q(`INSERT INTO kb_votes (entry_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`, [k.id, u.id]); }
    res.json({ ok: true, ...(await kbTeamApprove(k.id)) });
  }));
  // a dispatcher says a comment is the right answer (or takes it back). One vote per entry: it moves here from the entry or another comment.
  app.post('/api/train/kb/comments/:cid/vote', needUser, wrap(async (req, res) => {
    const u = req.user; if (u.role !== 'dispatcher') return res.status(403).json({ error: 'Dispatchers vote here' });
    const c = (await q(`SELECT c.id, c.user_id, c.text, k.id entry_id, k.active, k.review FROM kb_comments c JOIN tg_knowledge k ON k.id = c.entry_id WHERE c.id = $1`, [+req.params.cid || 0])).rows[0];
    if (!c) return res.status(404).json({ error: 'Not found' });
    if (c.user_id === u.id) return res.status(400).json({ error: 'You cannot vote for your own comment' });
    if (c.text.length < KB_ANSWER_MIN) return res.status(400).json({ error: 'This comment is too short to be the answer' });
    if (c.active || !c.review) return res.status(409).json({ error: 'This entry is no longer waiting for approval' });
    if ((req.body || {}).on === false) await q(`DELETE FROM kb_comment_votes WHERE comment_id = $1 AND user_id = $2`, [c.id, u.id]);
    else {
      await q(`DELETE FROM kb_votes WHERE entry_id = $1 AND user_id = $2`, [c.entry_id, u.id]);
      await q(`DELETE FROM kb_comment_votes WHERE user_id = $2 AND comment_id IN (SELECT id FROM kb_comments WHERE entry_id = $1 AND id <> $3)`, [c.entry_id, u.id, c.id]);
      await q(`INSERT INTO kb_comment_votes (comment_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`, [c.id, u.id]);
    }
    const need = kbNeed(); const votes = +(await q(`SELECT ${KB_CVOTES} n FROM kb_comments c WHERE c.id = $1`, [c.id])).rows[0].n;
    const r = await kbTeamApprove(c.entry_id);
    res.json({ ok: true, votes, need, approved: r.approved });
  }));
  app.post('/api/train/kb/skip', needUser, wrap(async (req, res) => {
    await q(`UPDATE kb_asks SET state = 'skipped' WHERE user_id = $1 AND state = 'open'`, [req.user.id]);
    const ask = await kbAsk(req.user); res.json({ ask: ask ? { id: ask.id, question: ask.question, by: ask.by } : null });
  }));
  app.post('/api/train/kb', needUser, wrap(async (req, res) => {
    const u = req.user; const b = req.body || {}; const day = await lib.today();
    const ask = b.askId ? (await q(`SELECT id, question FROM kb_asks WHERE id = $1 AND user_id = $2 AND state = 'open'`, [+b.askId || 0, u.id])).rows[0] : null;
    if (b.askId && !ask) return res.status(400).json({ error: 'This question is no longer open. Refresh the page.' });
    const question = ask ? ask.question : text(b.question, 600).replace(/\s+/g, ' '); const answer = text(b.answer, 1500);
    if (question.length < 12) return res.status(400).json({ error: 'Write the question or the situation in a full sentence', field: 'question' });
    if (answer.length < 40) return res.status(400).json({ error: 'Write a fuller answer: what to do, and why', field: 'answer' });
    const dup = await kbDuplicate(question, answer, { asked: !!ask });
    if (dup) return res.status(409).json({ error: 'This is already in the knowledge base', duplicate: { id: dup.id, question: dup.question, by: dup.added_by || null } });
    const id = (await q(`INSERT INTO tg_knowledge (question, answer, source, added_by, added_by_id, kind, topic, active, review, tidied, locked, last_seen)
      VALUES ($1, $2, 'added', $3, $4, 'dispatch', $5, false, true, true, true, now()) RETURNING id`, [question, answer, u.name, u.id, kbase.guess(question + ' ' + answer, 'dispatch')])).rows[0].id;
    if (ask) await q(`UPDATE kb_asks SET state = 'answered', entry_id = $2 WHERE id = $1`, [ask.id, id]);
    const today = +(await q(`SELECT count(*)::int n FROM train_xp WHERE user_id = $1 AND kind = 'kb' AND day = $2 AND ref LIKE 'add:%'`, [u.id, day])).rows[0].n;
    const xp = today < KB_DAY_MAX ? KB_XP.add : 0;
    if (xp) await addXp(u.id, day, 'kb', `add:${id}`, xp);
    await lib.act(u, 'training', null, `Added to the knowledge base: ${question.slice(0, 120)}`).catch(() => {});
    res.json({ ok: true, id, xp });
  }));

  // what waits for him, for the dots on the app's bottom bar
  app.get('/api/train/nudge', needUser, wrap(async (req, res) => {
    const u = req.user; const day = await lib.today();
    const row = (await q(`SELECT done_at FROM train_days WHERE user_id = $1 AND day = $2`, [u.id, day])).rows[0];
    const d = (await q(`SELECT a_id, a_text, b_text FROM train_duels WHERE week = $2 AND $1 IN (a_id, b_id)`, [u.id, weekOf(day)])).rows[0];
    const know = +(await q(`SELECT count(*)::int n FROM tg_knowledge k WHERE NOT k.active AND k.review AND k.added_by_id IS NOT NULL AND k.added_by_id <> $1 AND NOT EXISTS (SELECT 1 FROM kb_votes v WHERE v.entry_id = k.id AND v.user_id = $1)`, [u.id])).rows[0].n;
    // Truck school: reminders that are due today and not answered yet
    const school = !!(await q(`SELECT 1 FROM truck_daily WHERE user_id = $1 AND day = $2 AND done_at IS NULL
      UNION ALL SELECT 1 FROM truck_review r WHERE r.user_id = $1 AND r.due <= $2 AND NOT EXISTS (SELECT 1 FROM truck_daily d WHERE d.user_id = $1 AND d.day = $2) LIMIT 1`, [u.id, day])).rows[0];
    res.json({ school, feedback: (await feedbackOf(u.id, day)).fresh, training: !(row && row.done_at) && (await worksOn(u, day)), duel: !!d && !(d.a_id === u.id ? d.a_text : d.b_text), know });
  }));
  // ---------- the month as a story ----------
  app.get('/api/train/story', needUser, wrap(async (req, res) => {
    const day = await lib.today(); const ym = /^[0-9]{4}-(0[1-9]|1[0-2])$/.test(String(req.query.month || '')) ? String(req.query.month) : prevMonth(day);
    if (ym >= day.slice(0, 7) && req.query.now !== '1') return res.json({ story: null });
    res.json({ story: await storyOf(req.user, ym) });
  }));
  // ---------- the live line: what teammates just did (only what the leaderboard already shows) ----------
  app.get('/api/train/live', needUser, wrap(async (req, res) => {
    const me = req.user.id; const ev = []; const D = `x.active AND x.role = 'dispatcher'`;
    for (const r of (await q(`SELECT x.name, t.done_at at FROM train_days t JOIN users x ON x.id = t.user_id WHERE t.done_at > now() - interval '36 hours' AND ${D} AND x.id <> $1`, [me])).rows) ev.push({ at: r.at, text: `${r.name} finished the training` });
    for (const r of (await q(`SELECT f.name fn, x.name tn, x.id tid, t.at FROM train_thanks t JOIN users f ON f.id = t.from_id JOIN users x ON x.id = t.to_id WHERE t.at > now() - interval '36 hours' AND ${D} AND f.id <> $1`, [me])).rows) ev.push({ at: r.at, text: r.tid === me ? `${r.fn} thanked you` : `${r.fn} thanked ${r.tn}` });
    for (const r of (await q(`SELECT x.name, p.at FROM train_xp p JOIN users x ON x.id = p.user_id WHERE p.kind = 'kb' AND p.ref LIKE 'ok:%' AND p.at > now() - interval '36 hours' AND ${D} AND x.id <> $1`, [me])).rows) ev.push({ at: r.at, text: `${r.name}'s knowledge entry was approved` });
    for (const r of (await q(`SELECT x.name, s.at FROM train_secret s JOIN users x ON x.id = s.user_id WHERE s.at > now() - interval '36 hours' AND ${D} AND x.id <> $1`, [me])).rows) ev.push({ at: r.at, text: `${r.name} earned a rare badge` });
    for (const r of (await q(`SELECT x.name, p.at FROM train_xp p JOIN users x ON x.id = p.user_id WHERE p.kind = 'replay' AND p.at > now() - interval '36 hours' AND ${D} AND x.id <> $1`, [me])).rows) ev.push({ at: r.at, text: `${r.name} fixed a case that came back` });
    ev.sort((a, b) => new Date(b.at) - new Date(a.at)); res.json({ events: ev.slice(0, 10) });
  }));
  // ---------- the shop ----------
  app.get('/api/train/shop', needUser, wrap(async (req, res) => {
    const u = req.user; const c = await coinsOf(u.id);
    const rewards = (await q(`SELECT r.*, (SELECT count(*)::int FROM train_orders o WHERE o.reward_id = r.id AND o.user_id = $1 AND o.state <> 'refused' AND date_trunc('month', o.at) = date_trunc('month', now())) used FROM train_rewards r WHERE r.active ORDER BY r.cost, r.id`, [u.id])).rows;
    const orders = (await q(`SELECT * FROM train_orders WHERE user_id = $1 ORDER BY id DESC LIMIT 12`, [u.id])).rows;
    res.json({ ...c, rewards: rewards.map((r) => ({ id: r.id, name: r.name, note: r.note, cost: r.cost, perMonth: r.per_month, left: Math.max(0, r.per_month - r.used) })), orders: orders.map(orderOut) });
  }));
  app.post('/api/train/shop/buy', needUser, wrap((req, res) => xpTurn(req.user.id, async () => {
    const u = req.user; if (u.role !== 'dispatcher') return res.status(403).json({ error: 'The shop is for dispatchers' });
    const r = (await q(`SELECT r.*, (SELECT count(*)::int FROM train_orders o WHERE o.reward_id = r.id AND o.user_id = $2 AND o.state <> 'refused' AND date_trunc('month', o.at) = date_trunc('month', now())) used FROM train_rewards r WHERE r.id = $1 AND r.active`, [+(req.body || {}).id || 0, u.id])).rows[0];
    if (!r) return res.status(404).json({ error: 'This reward is no longer offered' });
    if (r.used >= r.per_month) return res.status(409).json({ error: `You can take this ${r.per_month === 1 ? 'once' : r.per_month + ' times'} a month` });
    const c = await coinsOf(u.id); if (c.balance < r.cost) return res.status(409).json({ error: `You need ${r.cost - c.balance} more XP for this` });
    const id = (await q(`INSERT INTO train_orders (user_id, reward_id, name, cost) VALUES ($1, $2, $3, $4) RETURNING id`, [u.id, r.id, r.name, r.cost])).rows[0].id;
    for (const a of (await q(`SELECT id FROM users WHERE active AND role = 'admin'`)).rows) await db.notify(db.pool, a.id, 'training', `${u.name} asks for a reward: ${r.name} (${r.cost} XP). Give it or refuse it on the Dispatcher training page.`, '#/training').catch(() => {});
    res.json({ ok: true, id, balance: c.balance - r.cost });
  })));
  app.get('/api/train/shop/admin', needUser, lib.needAdmin, wrap(async (req, res) => {
    const rewards = (await q(`SELECT * FROM train_rewards ORDER BY active DESC, cost, id`)).rows;
    const orders = (await q(`SELECT o.*, x.name who FROM train_orders o JOIN users x ON x.id = o.user_id WHERE o.state = 'wait' OR o.at > now() - interval '30 days' ORDER BY (o.state = 'wait') DESC, o.id DESC LIMIT 60`)).rows;
    res.json({ rewards: rewards.map((r) => ({ id: r.id, name: r.name, note: r.note, cost: r.cost, perMonth: r.per_month, active: r.active })), orders: orders.map(orderOut) });
  }));
  app.post('/api/train/shop/reward', needUser, lib.needAdmin, wrap(async (req, res) => {
    const b = req.body || {}; const name = text(b.name, 80), note = text(b.note, 300); const cost = Math.round(+b.cost), per = Math.round(+b.perMonth || 1);
    if (name.length < 3) return res.status(400).json({ error: 'Give the reward a name' });
    if (!(cost >= 10 && cost <= 100000)) return res.status(400).json({ error: 'The price is a number of XP, 10 or more' });
    if (!(per >= 1 && per <= 31)) return res.status(400).json({ error: 'Times a month: 1 to 31' });
    const active = b.active !== false;
    const id = b.id ? ((await q(`UPDATE train_rewards SET name = $2, note = $3, cost = $4, per_month = $5, active = $6 WHERE id = $1 RETURNING id`, [+b.id, name, note, cost, per, active])).rows[0] || {}).id
      : (await q(`INSERT INTO train_rewards (name, note, cost, per_month, active) VALUES ($1, $2, $3, $4, $5) RETURNING id`, [name, note, cost, per, active])).rows[0].id;
    if (!id) return res.status(404).json({ error: 'Not found' });
    await lib.act(req.user, 'admin', null, `Reward shop: ${name} (${cost} XP)`).catch(() => {});
    res.json({ ok: true, id });
  }));
  app.post('/api/train/shop/order/:id', needUser, lib.needAdmin, wrap(async (req, res) => {
    const give = !!(req.body || {}).give;
    const o = (await q(`UPDATE train_orders SET state = $2, decided_at = now(), decided_by = $3 WHERE id = $1 AND state = 'wait' RETURNING *`, [+req.params.id || 0, give ? 'given' : 'refused', req.user.name])).rows[0];
    if (!o) return res.status(409).json({ error: 'This request was already decided' });
    const msg = give ? `Your reward is yours: ${o.name}. ${req.user.name} approved it.` : `Your request for "${o.name}" was not approved. The ${o.cost} XP are back in your balance.`;
    await db.notify(db.pool, o.user_id, 'training', msg, '#/shop').catch(() => {});
    await require('./train-jobs').tell(o.user_id, `<b>Reward shop.</b> ${hesc(msg)}`).catch(() => {});
    res.json({ ok: true });
  }));
  // ---------- thanks on a teammate's profile ----------
  app.post('/api/train/thanks', needUser, wrap(async (req, res) => {
    const u = req.user; const b = req.body || {}; if (!['dispatcher', 'admin'].includes(u.role)) return res.status(403).json({ error: 'Not for this account' });
    const to = (await q(`SELECT id, name FROM users WHERE id = $1 AND active AND role = 'dispatcher'`, [+b.to || 0])).rows[0];
    if (!to || to.id === u.id) return res.status(400).json({ error: 'Choose a teammate' });
    const why = text(b.text, 300); if (why.length < 10) return res.status(400).json({ error: 'Write what they did, in a sentence' });
    const day = await lib.today(); const t = await thanksLeft(u, to.id, day);
    if (t.given) return res.status(409).json({ error: `You already thanked ${to.name} today` });
    if (!t.left) return res.status(429).json({ error: `You can thank ${THANKS.day} teammates a day. More tomorrow.` });
    const id = (await q(`INSERT INTO train_thanks (from_id, to_id, day, text) VALUES ($1, $2, $3, $4) RETURNING id`, [u.id, to.id, day, why])).rows[0].id;
    await addXp(to.id, day, 'thanks', `thanks:${id}`, THANKS.xp);
    await db.notify(db.pool, to.id, 'kudos', `${u.name} thanked you (+${THANKS.xp} XP): ${why}`, '#/me').catch(() => {});
    await require('./train-jobs').tell(to.id, `<b>${hesc(u.name)} thanked you</b> (+${THANKS.xp} XP): ${hesc(why)}`).catch(() => {});
    res.json({ ok: true, xp: THANKS.xp });
  }));
  // ---------- comments on a waiting knowledge entry, and the writer improving it ----------
  app.post('/api/train/kb/:id/comment', needUser, wrap(async (req, res) => {
    const u = req.user; if (!['dispatcher', 'admin'].includes(u.role)) return res.status(403).json({ error: 'Not for this account' });
    const k = (await q(`SELECT id, question, added_by_id, active, review FROM tg_knowledge WHERE id = $1`, [+req.params.id || 0])).rows[0];
    if (!k || !k.added_by_id) return res.status(404).json({ error: 'Not found' });
    if (k.active || !k.review) return res.status(409).json({ error: 'This entry is no longer waiting for approval' });
    const t = text((req.body || {}).text, 500); if (t.length < 10) return res.status(400).json({ error: 'Write the comment in a full sentence' });
    if (+(await q(`SELECT count(*)::int n FROM kb_comments WHERE entry_id = $1 AND user_id = $2`, [k.id, u.id])).rows[0].n >= 5) return res.status(429).json({ error: 'Five comments on one entry is the limit' });
    await q(`INSERT INTO kb_comments (entry_id, user_id, text) VALUES ($1, $2, $3)`, [k.id, u.id, t]);
    if (k.added_by_id !== u.id) await db.notify(db.pool, k.added_by_id, 'kb', `${u.name} commented on your entry "${String(k.question).slice(0, 80)}": ${t.slice(0, 200)}`, '#/know').catch(() => {});
    res.json({ ok: true });
  }));
  app.post('/api/train/kb/:id/edit', needUser, wrap(async (req, res) => {
    const u = req.user; const k = (await q(`SELECT id, answer, added_by_id, active, review FROM tg_knowledge WHERE id = $1`, [+req.params.id || 0])).rows[0];
    if (!k || k.added_by_id !== u.id) return res.status(404).json({ error: 'Not found' });
    if (k.active || !k.review) return res.status(409).json({ error: 'Only an entry that still waits can be changed here' });
    const answer = text((req.body || {}).answer, 1500); if (answer.length < 40) return res.status(400).json({ error: 'Write a fuller answer: what to do, and why' });
    if (answer === k.answer) return res.status(400).json({ error: 'Nothing was changed' });
    await q(`UPDATE tg_knowledge SET answer = $2, updated_at = now() WHERE id = $1`, [k.id, answer]);
    const cleared = (await q(`DELETE FROM kb_votes WHERE entry_id = $1 RETURNING user_id`, [k.id])).rows.length; // they approved the old text
    res.json({ ok: true, cleared });
  }));
  // ---------- the weekly duel ----------
  app.get('/api/train/duel', needUser, wrap(async (req, res) => {
    const u = req.user; const week = weekOf(await lib.today());
    const rows = (await q(`SELECT *, week::text w FROM train_duels WHERE $1 IN (a_id, b_id) ORDER BY week DESC LIMIT 6`, [u.id])).rows;
    const now = rows.find((d) => d.w === week); const past = [];
    for (const d of rows.filter((x) => x.w !== week && x.a_text && x.b_text).slice(0, 4)) past.push(await duelView(d, u));
    res.json({ week, xp: DUEL_XP, winXp: DUEL_WIN_XP, judge: claude.on(), duel: now ? await duelView(now, u) : null, past });
  }));
  app.post('/api/train/duel', needUser, wrap(async (req, res) => {
    const u = req.user; const day = await lib.today(); const week = weekOf(day);
    const d = (await q(`SELECT *, week::text w FROM train_duels WHERE week = $2 AND $1 IN (a_id, b_id)`, [u.id, week])).rows[0];
    if (!d) return res.status(404).json({ error: 'You have no duel this week' });
    const first = d.a_id === u.id; if (first ? d.a_text : d.b_text) return res.status(409).json({ error: 'Your answer is already in' });
    const t = text((req.body || {}).text, 1200); if (t.length < 60) return res.status(400).json({ error: 'Write a fuller answer: what you do first, the words you use, and why' });
    await q(`UPDATE train_duels SET ${first ? 'a_text = $2, a_at = now()' : 'b_text = $2, b_at = now()'} WHERE id = $1`, [d.id, t]);
    await addXp(u.id, day, 'duel', `duel:${d.id}`, DUEL_XP);
    const other = first ? d.b_id : d.a_id; const done = !!(first ? d.b_text : d.a_text);
    const msg = done ? `${u.name} answered the duel. Both answers are open now: read how they handled the same case.` : `${u.name} answered this week's duel. Write yours to see their answer.`;
    await db.notify(db.pool, other, 'training', msg, '#/duel').catch(() => {});
    await require('./train-jobs').tell(other, `<b>Weekly duel.</b> ${hesc(msg)}`, ['Open the duel', require('./tg/join').site() + '/#/duel']).catch(() => {});
    if (done) duelJudge(d.id).catch(() => {}); // both are in: the AI names the stronger answer (not waited for)
    res.json({ ok: true, xp: DUEL_XP });
  }));
  app.get('/api/train/duels', needUser, lib.needAdmin, wrap(async (req, res) => {
    const rows = (await q(`SELECT d.id, d.week::text w, d.case_id, d.a_text, d.b_text, d.verdict, a.name an, b.name bn FROM train_duels d JOIN users a ON a.id = d.a_id JOIN users b ON b.id = d.b_id WHERE d.week > now()::date - 21 ORDER BY d.week DESC, d.id`)).rows;
    res.json({ week: weekOf(await lib.today()), duels: rows.map((d) => ({ id: d.id, week: d.w, title: (T.CASE_BY_ID[d.case_id] || {}).title || d.case_id, a: { name: d.an, text: d.a_text }, b: { name: d.bn, text: d.b_text },
      verdict: d.verdict ? { winner: d.verdict.winner === 'draw' ? 'Draw' : d.verdict.winner === 'a' ? d.an : d.bn, why: d.verdict.reason, a: d.verdict.a.score, b: d.verdict.b.score } : null })) });
  }));
  // ---------- held points: an admin listens and decides ----------
  app.post('/api/train/voice/:id/points', needUser, lib.needAdmin, wrap(async (req, res) => {
    if (!(await heldDecision(+req.params.id || 0, !!(req.body || {}).give))) return res.status(400).json({ error: 'Nothing is waiting for this recording' });
    res.json({ ok: true });
  }));

  // ---------- set-up (admin): the invitation link for the bot, reminders, the weekly digest ----------
  const setupOut = async () => { const jobs = require('./train-jobs'); const c = db.settings.train || {}; const j = await require('./tg/join').link();
    return { bot: j.bot, link: j.link, botOn: require('./tg/bot').on(), remind: c.remind !== false, remindAt: jobs.times(), digest: c.digest !== false, keepDays: jobs.VOICE_KEEP_DAYS, kbVotes: kbNeed(), dispatchers: +(await q(`SELECT count(*)::int n FROM users WHERE active AND role = 'dispatcher'`)).rows[0].n }; };
  app.get('/api/train/setup', needUser, lib.needAdmin, wrap(async (req, res) => res.json(await setupOut())));
  app.post('/api/train/setup', needUser, lib.needAdmin, wrap(async (req, res) => {
    const b = req.body || {}; const c = { ...(db.settings.train || {}) };
    if (b.remind !== undefined) c.remind = !!b.remind;
    if (b.digest !== undefined) c.digest = !!b.digest;
    if (b.remindAt !== undefined) {
      const t = (Array.isArray(b.remindAt) ? b.remindAt : []).map((x) => String(x).trim()).filter(Boolean);
      if (!t.length || t.length > 3 || t.some((x) => !/^([01]\d|2[0-3]):[0-5]\d$/.test(x))) return res.status(400).json({ error: 'One to three times, like 14:00' });
      c.remindAt = [...new Set(t)].sort();
    }
    if (b.kbVotes !== undefined) { const n = Math.round(+b.kbVotes); if (!(n >= 1 && n <= 200)) return res.status(400).json({ error: 'Approvals needed: a number from 1 to 200' }); c.kbVotes = n; }
    await db.saveSetting('train', c);
    if (b.kbVotes !== undefined) for (const w of (await q(`SELECT id FROM tg_knowledge WHERE NOT active AND review AND added_by_id IS NOT NULL`)).rows) await kbTeamApprove(w.id); // a lower number may already be reached
    await lib.act(req.user, 'admin', null, 'Dispatcher training set-up changed').catch(() => {});
    res.json(await setupOut());
  }));
  // last week's digest, as the admins get it on Monday
  app.get('/api/train/digest', needUser, lib.needAdmin, wrap(async (req, res) => {
    const day = await lib.today(); const dow = (new Date(day + 'T12:00:00Z').getUTCDay() + 6) % 7; const from = T.addDays(day, -dow - (req.query.week === 'this' ? 0 : 7));
    res.json({ from, html: await require('./train-jobs').digestText(from) });
  }));

  // ---------- the last 30 days (admin): how much each one trained, and where each one is weak ----------
  // who the team praises: how often each dispatcher was named ("worked hard today" and thanks), by how many different
  // people, and what was written. A count only: what it means is for the admin to judge.
  app.get('/api/train/praise', needUser, lib.needAdmin, wrap(async (req, res) => {
    const day = await lib.today(); const from = { week: T.addDays(day, -6), month: T.addDays(day, -29), all: '' };
    const people = (await q(`SELECT id, name FROM users WHERE active AND role = 'dispatcher' ORDER BY lower(name)`)).rows;
    const rows = (await q(`SELECT n.to_id, n.from_id, n.day::text d, n.kind, n.text, f.name FROM train_named n JOIN users f ON f.id = n.from_id ORDER BY n.day DESC, n.at DESC LIMIT 20000`)).rows;
    const blank = () => ({ n: 0, day: 0, thanks: 0, from: 0, top: 0, gave: 0 });
    const by = new Map(people.map((u) => [u.id, { id: u.id, name: u.name, week: blank(), month: blank(), all: blank(), notes: [], givers: { week: {}, month: {}, all: {} } }]));
    for (const r of rows) {
      const to = by.get(r.to_id), giver = by.get(r.from_id);
      for (const span of ['week', 'month', 'all']) {
        if (r.d < from[span]) continue;
        if (to) { const s = to[span]; s.n += 1; s[r.kind === 'day' ? 'day' : 'thanks'] += 1; to.givers[span][r.from_id] = (to.givers[span][r.from_id] || 0) + 1; }
        if (giver) giver[span].gave += 1;
      }
      if (to && to.notes.length < 20) to.notes.push({ day: r.d, kind: r.kind, text: r.text, from: r.name });
    }
    for (const p of by.values()) { for (const span of ['week', 'month', 'all']) { const g = Object.values(p.givers[span]); p[span].from = g.length; p[span].top = g.length ? Math.max(...g) : 0; } delete p.givers; }
    res.json({ today: day, from, people: [...by.values()] });
  }));
  app.get('/api/train/trends', needUser, lib.needAdmin, wrap(async (req, res) => {
    const day = await lib.today(); const P = T.POINTS; const out = [];
    const people = (await q(`SELECT id, name FROM users WHERE active AND role = 'dispatcher' ORDER BY lower(name)`)).rows;
    const avg = (xs) => (xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : null);
    for (const u of people) {
      const rows = (await q(`SELECT day::text d, score, tasks FROM train_days WHERE user_id = $1 AND done_at IS NOT NULL AND day > $2::date - 30 ORDER BY day`, [u.id, day])).rows;
      const pct = (f) => (rows.length ? Math.round(100 * rows.reduce((a, r) => a + Math.max(0, Math.min(1, f(r.tasks) || 0)), 0) / rows.length) : null);
      const k = (t) => t.case || {};
      const skills = { eye: pct((t) => (t.eye || {}).pts / P.eye), mem: pct((t) => (t.mem || {}).pts / P.mem), first: pct((t) => k(t).firstPts / 10), why: pct((t) => (k(t).whyRight ? 1 : 0)),
        reply: pct((t) => ((k(t).pts || 0) - (k(t).firstPts || 0) - (k(t).whyRight ? 10 : 0)) / 20), reflect: pct((t) => (t.reflect || {}).pts / P.reflect) };
      const weakest = rows.length >= 3 ? Object.entries(skills).sort((a, b) => a[1] - b[1])[0] : null;
      const d7 = T.addDays(day, -7), d14 = T.addDays(day, -14);
      out.push({ id: u.id, name: u.name, days: rows.length, avg: avg(rows.map((r) => r.score)), last7: avg(rows.filter((r) => r.d > d7).map((r) => r.score)), prev7: avg(rows.filter((r) => r.d <= d7 && r.d > d14).map((r) => r.score)),
        skills, weakest: weakest && weakest[1] < 75 ? weakest[0] : null });
    }
    res.json({ today: day, skills: [['eye', 'Attention'], ['mem', 'Memory'], ['first', 'First move'], ['why', 'The reason'], ['reply', 'The message'], ['reflect', 'Reflection']], people: out.sort((a, b) => b.days - a.days || (b.avg || 0) - (a.avg || 0)) });
  }));
  // ---------- the team (admin): every dispatcher at a glance ----------
  // ---------- not a dispatcher: a driver or a fleet owner the bot took for one in the driver groups (admin) ----------
  // Off: the account is switched off (no sign-in, out of every list) and his Telegram is no longer read as a dispatcher's.
  // The link to his Telegram stays, so the bot does not make the account again. On again: the reverse.
  app.get('/api/train/off', needUser, lib.needAdmin, wrap(async (req, res) => res.json({ people: (await q(`SELECT id, name, email, from_tg FROM users WHERE NOT active AND role = 'dispatcher' ORDER BY lower(name)`)).rows
    .map((u) => ({ id: u.id, name: u.name, noLogin: String(u.email).endsWith('@no-login.fleethire'), fromBot: !!u.from_tg })) })));
  app.post('/api/train/off', needUser, lib.needAdmin, wrap(async (req, res) => {
    const b = req.body || {}; const on = b.on === true;
    const u = (await q(`SELECT id, name, active FROM users WHERE id = $1 AND role = 'dispatcher'`, [+b.id || 0])).rows[0]; if (!u) return res.status(404).json({ error: 'Dispatcher not found' });
    if (u.active === on) return res.json({ ok: true });
    await q(`UPDATE users SET active = $2 WHERE id = $1`, [u.id, on]);
    if (on) await q(`UPDATE tg_people SET role = 'dispatch' WHERE user_id = $1 AND role IS NULL`, [u.id]);
    else { await q(`DELETE FROM sessions WHERE user_id = $1`, [u.id]); await q(`UPDATE tg_people SET role = NULL WHERE user_id = $1 AND role = 'dispatch'`, [u.id]); }
    await lib.loadGone();
    await lib.act(req.user, 'admin', null, on ? `Made ${u.name} a dispatcher again` : `Marked ${u.name} as not a dispatcher: access removed`).catch(() => {});
    res.json({ ok: true });
  }));

  app.get('/api/train/team', needUser, lib.needAdmin, wrap(async (req, res) => {
    const day = await lib.today();
    const people = (await q(`SELECT * FROM users WHERE active AND role = 'dispatcher' ORDER BY lower(name)`)).rows; const out = [];
    // each dispatcher's numbers are worked out side by side, not one after another
    await Promise.all(people.map(async (u) => {
      const xp = await totalXp(u.id); const st = await streakOf(u, day);
      const d = (await q(`SELECT tasks, score, done_at FROM train_days WHERE user_id = $1 AND day = $2`, [u.id, day])).rows[0];
      const a = (await q(`SELECT count(*) FILTER (WHERE done_at IS NOT NULL)::int sessions, max(day) FILTER (WHERE done_at IS NOT NULL)::text last,
          (SELECT round(avg(score))::int FROM (SELECT score FROM train_days WHERE user_id = $1 AND done_at IS NOT NULL ORDER BY day DESC LIMIT 7) s) avg7,
          count(*) FILTER (WHERE done_at IS NOT NULL AND day > $2::date - 7)::int week FROM train_days WHERE user_id = $1`, [u.id, day])).rows[0];
      const tk = (await q(`SELECT count(*) FILTER (WHERE added_by_id = $1 AND at > now() - interval '7 days')::int opened7, count(*) FILTER (WHERE closed_by_id = $1 AND fixed_at > now() - interval '7 days')::int closed7 FROM truck_events WHERE added_by_id = $1 OR closed_by_id = $1`, [u.id])).rows[0];
      const p = d ? parts(d.tasks) : {};
      out.push({ id: u.id, name: u.name, photo: !!(await q(`SELECT 1 FROM user_photos WHERE user_id = $1`, [u.id])).rows[0], level: T.levelOf(xp), xp, streak: st.current, best: st.best, atStake: st.atStake,
        today: { done: !!(d && d.done_at), score: d ? d.score : null, parts: Object.values(p).filter(Boolean).length }, sessions: a.sessions, week: a.week, last: a.last, avg7: a.avg7, opened7: tk.opened7, closed7: tk.closed7,
        named7: +(await q(`SELECT count(*)::int n FROM train_named WHERE to_id = $1 AND day > $2::date - 7`, [u.id, day])).rows[0].n,
        noLogin: String(u.email).endsWith('@no-login.fleethire'), fromBot: !!u.from_tg, seenAt: u.last_seen_at || null,
        viaBot: !!(await q(`SELECT 1 FROM train_join WHERE user_id = $1 AND step = 'done'`, [u.id])).rows[0],
        said: (await q(`SELECT ${VCOLS} FROM train_voice WHERE user_id = $1 AND day = $2 ORDER BY kind DESC`, [u.id, day])).rows.map(vOut) });
    }));
    voiceCatchUp().catch(() => {});
    res.json({ today: day, ai: claude.on(), stt: stt.on(), people: out.sort((x, y) => y.xp - x.xp || x.name.localeCompare(y.name)) });
  }));
};
module.exports.ticket = ticket;
module.exports.streakOf = streakOf;
module.exports.worksOn = worksOn;
module.exports.parts = parts;
module.exports.heldDecision = heldDecision;
module.exports.finish = finish;
module.exports.kbApproved = kbApproved;
module.exports.holdPoints = holdPoints;
module.exports.duelPairs = duelPairs;
module.exports.duelJudge = duelJudge;
module.exports.duelJudgeOpen = duelJudgeOpen;
module.exports.totalXp = totalXp;
module.exports.badgesOf = badgesOf;
module.exports.weekFocusMake = weekFocusMake;
module.exports.weekFocusJudge = weekFocusJudge;
module.exports.bestOfWeek = bestOfWeek;
module.exports.bestWhy = bestWhy;
module.exports.SKILL_NAMES = SKILL_NAMES;
module.exports.replayAfter = replayAfter;
module.exports.storyOf = storyOf;
module.exports.storyReady = storyReady;
module.exports.lookBack = lookBack;
module.exports.secretsOf = secretsOf;
module.exports.coinsOf = coinsOf;
