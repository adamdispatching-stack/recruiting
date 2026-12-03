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
  const c = T.caseFor(u.id, day, recent, ok);
  row.tasks.case = { id: c.id }; await setTask(u.id, day, 'case', row.tasks.case);
  return c;
}
const eyeDone = (e) => !!(e && (e.right || e.tries >= 2));
const caseDone = (k) => !!(k && k.selfTicks !== undefined);
const parts = (t) => ({ eye: eyeDone(t.eye), mem: eyeDone(t.mem), case: caseDone(t.case), reflect: !!(t.reflect && t.reflect.done), voice: !!(t.voice && t.voice.id), grow: !!(t.grow && t.grow.id), note: !!(t.note && t.note.id) });
// the two checks share their routes: "eye" is attention to detail, "mem" is memory
const slotOf = (req) => ((req.body || {}).slot === 'mem' ? 'mem' : 'eye');
const checkFor = (slot, userId, day, kind) => (slot === 'mem' ? T.memFor(userId, day) : T.eyeFor(userId, day, kind));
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
  let run = 0, best = 0; const frozen = new Set(); const days = [];
  for (let d = from; d <= today; d = T.addDays(d, 1)) {
    let s;
    if (done.has(d)) { run++; best = Math.max(best, run); s = 'done'; }
    else if (d === today) s = 'today';
    else if (!works(d)) s = 'skip';
    else if (run > 0 && !frozen.has(monday(d))) { frozen.add(monday(d)); s = 'frozen'; }
    else { run = 0; s = 'miss'; }
    days.push({ d, s });
  }
  return { current: run, best, atStake: run > 0 && !done.has(today) && works(today), freezeUsed: frozen.has(monday(today)), days: days.slice(-14) };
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
  const kudos = +(await q(`SELECT count(*)::int n FROM train_kudos WHERE to_id = $1`, [u.id])).rows[0].n;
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
// an admin approved an entry a dispatcher wrote (called from the knowledge base page)
async function kbApproved(k) {
  if (!k || !k.added_by_id) return;
  const day = await lib.today();
  await q(`INSERT INTO train_xp (user_id, day, kind, ref, xp) VALUES ($1, $2, 'kb', $3, $4) ON CONFLICT DO NOTHING`, [k.added_by_id, day, `ok:${k.id}`, KB_XP.approved]);
  await db.notify(db.pool, k.added_by_id, 'kb', `Your knowledge base entry was approved (+${KB_XP.approved} XP): ${String(k.question).slice(0, 200)}`, '#/know').catch(() => {});
}
// ---------- the recordings as text: OpenAI writes down what was said, Claude sums it up (both in the background) ----------
const isEnglish = (l) => !l || /^(en|english)$/i.test(l);
const VCOLS = `id, day::text d, seconds, kind, transcript, lang, summary, ai_state, ai_error`;
const vOut = (v) => { const s = v.summary || null; const ready = v.ai_state === 'done';
  return { id: v.id, day: v.d, seconds: v.seconds, kind: v.kind, state: ready ? 'done' : v.ai_state === 'fail' ? 'fail' : stt.on() ? 'wait' : 'off', error: v.ai_state === 'fail' ? v.ai_error : null,
    english: ready ? isEnglish(v.lang) && (!s || s.english !== false) : null, lang: v.lang || null, empty: !!(s && s.empty), summary: s ? s.summary : null, points: s ? s.points || [] : [], attention: s ? s.attention || '' : '', transcript: v.transcript || null }; };
const voiceBusy = new Set();
async function voiceText(id) {
  if (!stt.on() || voiceBusy.has(id)) return; voiceBusy.add(id); let again = false;
  try {
    const v = (await q(`SELECT id, user_id, kind, mime, data, seconds, transcript, lang, ai_runs, at::text a FROM train_voice WHERE id = $1`, [id])).rows[0]; if (!v) return;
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
    if (!isEnglish(lang) || (sum && !sum.english)) await db.notify(db.pool, v.user_id, 'voice', `Your ${v.kind === 'improve' ? 'recording about what to improve' : 'audio note'} was not in English. Please record in English, so your manager and the whole team can use it.`, '#/me').catch(() => {});
  } catch (e) {
    // held back by a limit: not a failed try, so it is picked up again when the limit allows
    await q(`UPDATE train_voice SET ai_state = 'fail', ai_error = $2, ai_tries = ai_tries - $3 WHERE id = $1`, [id, String(e.why || e.message || 'It did not work').slice(0, 300), e.held || e.kind === 'paused' ? 1 : 0]).catch(() => {});
  } finally { voiceBusy.delete(id); if (again) setImmediate(() => voiceText(id).catch(() => {})); }
}
// recordings left without text (the server restarted, or the service was down): picked up when an admin opens the team page
async function voiceCatchUp() {
  if (!stt.on()) return;
  const rows = (await q(`SELECT id FROM train_voice WHERE ai_state IS DISTINCT FROM 'done' AND ai_tries < 3 AND at > now() - interval '7 days' ORDER BY id DESC LIMIT 6`)).rows;
  for (const r of rows) await voiceText(r.id);
}
const rec = (v, slot) => ({ done: !!(v && v.id), id: (v || {}).id || null, seconds: (v || {}).seconds || 0, pts: (v || {}).pts || 0, min: VOICE[slot].min, max: VOICE[slot].max });
const pub = (e, s) => ({ ...T.eyePublic(e, s), state: { done: eyeDone(s), right: !!s.right, tries: s.tries || 0, pts: s.pts || 0, asked: !!s.asked, given: eyeDone(s) ? s.given : undefined, answer: eyeDone(s) ? e.answer : undefined, explain: eyeDone(s) ? e.explain : undefined } });
async function todayOf(u) {
  const day = await lib.today(); const row = await dayRow(u.id, day); const t = row.tasks;
  const e = T.eyeFor(u.id, day, (t.eye || {}).kind); const m = T.memFor(u.id, day); const c = await caseOf(u, day, row); const ord = T.optionOrder(u.id, day, c);
  const es = t.eye || {}, k = t.case || {}, f = t.reflect || {};
  const best = c.first.options.find((o) => o.pts === 10);
  return { day, done: !!row.done_at, score: row.score, points: T.POINTS, ai: claude.on(), stt: stt.on(), parts: parts(t), feedback: row.feedback || null,
    eye: pub(e, es), mem: pub(m, t.mem || {}),
    case: { id: c.id, title: c.title, situation: c.situation, pts: k.pts || 0, done: caseDone(k),
      first: { q: c.first.q, options: ord.first.map((i) => ({ i, t: c.first.options[i].t })), chosen: k.first ?? null, pts: k.firstPts ?? null, note: k.first !== undefined ? c.first.options[k.first].note : null, best: k.first !== undefined ? best.t : null },
      why: k.first === undefined ? null : { q: c.why.q, options: ord.why.map((i) => ({ i, t: c.why.options[i] })), chosen: k.why ?? null, right: k.why !== undefined ? !!k.whyRight : null, rightText: k.why !== undefined ? c.why.options[c.why.right] : null, explain: k.why !== undefined ? c.why.explain : null },
      write: k.why === undefined ? null : { ask: c.write.ask, reply: k.reply || '', model: k.reply ? c.write.model : null, points: k.reply ? c.write.points : null, self: k.self || null, ai: k.ai || null } },
    reflect: { questions: T.REFLECT, answers: f.done ? Object.fromEntries(T.REFLECT.map((x) => [x.key, f[x.key] || ''])) : null, kudos: f.kudos || null, done: !!f.done, pts: f.pts || 0 },
    voice: rec(t.voice, 'voice'), grow: rec(t.grow, 'grow'), team: await teamOf(u.id),
    note: { done: !!(t.note && t.note.id), id: (t.note || {}).id || null, pts: (t.note || {}).pts || 0 } };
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

module.exports = (app) => {
  // ---------- the profile ----------
  app.get('/api/train/me', needUser, wrap(async (req, res) => {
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
    const kudos = (await q(`SELECT k.day::text d, k.text, f.name FROM train_kudos k JOIN users f ON f.id = k.from_id WHERE k.to_id = $1 ORDER BY k.day DESC, k.id DESC LIMIT 8`, [u.id])).rows;
    const voices = (await q(`SELECT ${VCOLS} FROM train_voice WHERE user_id = $1 ORDER BY day DESC, kind DESC LIMIT 10`, [u.id])).rows;
    const since = (await q(`SELECT (created_at AT TIME ZONE $2)::date::text d FROM users WHERE id = $1`, [u.id, tz])).rows[0].d;
    res.json({ self: u.id === req.user.id, today: day,
      person: { id: u.id, name: u.name, role: u.role, since, photo: photo ? new Date(photo.at).getTime() : null },
      level: T.levelOf(xp), levels: T.LEVELS.map(([at, name], i) => ({ n: i + 1, at, name })), xp: { total: xp, today: x.today, week: x.week },
      streak, day: { done: !!row.done_at, score: row.score, parts: parts(row.tasks), max: 100 },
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

  // ---------- today's training ----------
  app.get('/api/train/today', needUser, wrap(async (req, res) => res.json(await todayOf(req.user))));
  // the memory check: the update is read, now the questions (the update is not shown again)
  app.post('/api/train/eye/ask', needUser, wrap(async (req, res) => {
    const u = req.user; const day = await lib.today(); const row = await dayRow(u.id, day); const slot = slotOf(req);
    const s = row.tasks[slot] || {}; const e = checkFor(slot, u.id, day, s.kind);
    if (e.kind !== 'memory') return res.status(400).json({ error: 'Not today' });
    if (!s.asked) await setTask(u.id, day, slot, { ...s, asked: true });
    res.json({ questions: T.eyePublic(e, { asked: true }).questions });
  }));
  app.post('/api/train/eye', needUser, wrap(async (req, res) => {
    const u = req.user; const day = await lib.today(); const row = await dayRow(u.id, day); if (row.done_at) return res.status(400).json({ error: 'Today\'s training is finished' });
    const slot = slotOf(req); const s = row.tasks[slot] || {}; const e = checkFor(slot, u.id, day, s.kind);
    if (eyeDone(s)) return res.status(400).json({ error: 'Already answered' });
    if (e.kind === 'memory' && !s.asked) return res.status(400).json({ error: 'Read the update first' });
    const given = (req.body || {}).answer; if (given === undefined || given === null || given === '' || (Array.isArray(given) && e.input === 'quiz' && given.length !== e.answer.length)) return res.status(400).json({ error: 'Give your answer first' });
    const right = T.eyeRight(e, given); const tries = (s.tries || 0) + 1; const done = right || tries >= 2;
    const pts = right ? (tries === 1 ? T.POINTS[slot] : Math.round(T.POINTS[slot] / 2)) : 0;
    await setTask(u.id, day, slot, { ...s, kind: e.kind, tries, right, pts, given: Array.isArray(given) ? given.slice(0, 12).map(String) : String(given).slice(0, 12), at: new Date().toISOString() });
    if (done) await addXp(u.id, day, 'task', `${day}:${slot}`, pts);
    res.json({ right, done, tries, pts, left: done ? 0 : 2 - tries, answer: done ? e.answer : undefined, explain: done ? e.explain : undefined });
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
      return res.json({ pts, replyPts });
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
        transcript = NULL, lang = NULL, summary = NULL, ai_state = NULL, ai_error = NULL, ai_tries = 0 RETURNING id`, [u.id, day, V.kind, mime, seconds, buf.length, buf])).rows[0].id;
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
    const v = (await q(`SELECT user_id, mime, data FROM train_voice WHERE id = $1`, [+req.params.id || 0])).rows[0];
    if (!v || (v.user_id !== req.user.id && req.user.role !== 'admin')) return res.status(404).json({ error: 'Not found' });
    res.set({ 'Content-Type': v.mime, 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' }).send(v.data);
  }));
  // the notebook page: one photo a day (a new one replaces it until the training is finished)
  app.post('/api/train/note', needUser, wrap(async (req, res) => {
    const u = req.user; const day = await lib.today(); const row = await dayRow(u.id, day); if (row.done_at) return res.status(400).json({ error: 'Today\'s training is finished' });
    const b = req.body || {}; if (!IMG.test(String(b.mime || ''))) return res.status(400).json({ error: 'A photo: JPG, PNG or WebP' });
    const buf = Buffer.from(String(b.data || ''), 'base64'); if (buf.length < 2000) return res.status(400).json({ error: 'The photo is empty' });
    if (buf.length > 6 * 1024 * 1024) return res.status(400).json({ error: 'Up to 6 MB' });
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
    res.json({ people: out.map((p, i) => ({ ...p, rank: i + 1 })) });
  }));

  // ---------- one finished day, in full (his own, or an admin) ----------
  app.get('/api/train/day', needUser, wrap(async (req, res) => {
    const u = await who(req, res); if (!u) return; const day = String(req.query.day || ''); if (!lib.isDate(day)) return res.status(400).json({ error: 'Which day?' });
    const row = (await q(`SELECT tasks, score, done_at, feedback FROM train_days WHERE user_id = $1 AND day = $2`, [u.id, day])).rows[0];
    if (!row || (!row.done_at && req.user.role !== 'admin')) return res.status(404).json({ error: 'No finished training that day' });
    const vs = {}; for (const v of (await q(`SELECT ${VCOLS} FROM train_voice WHERE user_id = $1 AND day = $2`, [u.id, day])).rows) vs[v.kind] = vOut(v);
    const t = row.tasks; const e = T.eyeFor(u.id, day, (t.eye || {}).kind); const m = t.mem ? T.memFor(u.id, day) : null; const c = t.case && T.CASE_BY_ID[t.case.id]; const k = t.case || {}, f = t.reflect || {};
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
    const mine = (await q(`SELECT id, question, answer, active, review, created_at FROM tg_knowledge WHERE added_by_id = $1 ORDER BY id DESC LIMIT 60`, [u.id])).rows;
    const today = +(await q(`SELECT count(*)::int n FROM train_xp WHERE user_id = $1 AND kind = 'kb' AND day = $2 AND ref LIKE 'add:%'`, [u.id, day])).rows[0].n;
    const xp = +(await q(`SELECT coalesce(sum(xp), 0)::int n FROM train_xp WHERE user_id = $1 AND kind = 'kb'`, [u.id])).rows[0].n;
    const ask = await kbAsk(u);
    res.json({ ai: claude.on(), stt: stt.on(), points: KB_XP, dayMax: KB_DAY_MAX, today, xp, ask: ask ? { id: ask.id, question: ask.question, by: ask.by } : null,
      counts: { added: mine.length, approved: mine.filter((x) => x.active).length, waiting: mine.filter((x) => !x.active && x.review).length },
      mine: mine.map((x) => ({ id: x.id, question: x.question, answer: x.answer, state: x.active ? 'use' : x.review ? 'wait' : 'off', at: x.created_at })) });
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

  // ---------- the team (admin): every dispatcher at a glance ----------
  app.get('/api/train/team', needUser, lib.needAdmin, wrap(async (req, res) => {
    const day = await lib.today();
    const people = (await q(`SELECT * FROM users WHERE active AND role = 'dispatcher' ORDER BY lower(name)`)).rows; const out = [];
    for (const u of people) {
      const xp = await totalXp(u.id); const st = await streakOf(u, day);
      const d = (await q(`SELECT tasks, score, done_at FROM train_days WHERE user_id = $1 AND day = $2`, [u.id, day])).rows[0];
      const a = (await q(`SELECT count(*) FILTER (WHERE done_at IS NOT NULL)::int sessions, max(day) FILTER (WHERE done_at IS NOT NULL)::text last,
          (SELECT round(avg(score))::int FROM (SELECT score FROM train_days WHERE user_id = $1 AND done_at IS NOT NULL ORDER BY day DESC LIMIT 7) s) avg7,
          count(*) FILTER (WHERE done_at IS NOT NULL AND day > $2::date - 7)::int week FROM train_days WHERE user_id = $1`, [u.id, day])).rows[0];
      const tk = (await q(`SELECT count(*) FILTER (WHERE added_by_id = $1 AND at > now() - interval '7 days')::int opened7, count(*) FILTER (WHERE closed_by_id = $1 AND fixed_at > now() - interval '7 days')::int closed7 FROM truck_events WHERE added_by_id = $1 OR closed_by_id = $1`, [u.id])).rows[0];
      const p = d ? parts(d.tasks) : {};
      out.push({ id: u.id, name: u.name, photo: !!(await q(`SELECT 1 FROM user_photos WHERE user_id = $1`, [u.id])).rows[0], level: T.levelOf(xp), xp, streak: st.current, best: st.best, atStake: st.atStake,
        today: { done: !!(d && d.done_at), score: d ? d.score : null, parts: Object.values(p).filter(Boolean).length }, sessions: a.sessions, week: a.week, last: a.last, avg7: a.avg7, opened7: tk.opened7, closed7: tk.closed7,
        named7: +(await q(`SELECT count(*)::int n FROM train_kudos WHERE to_id = $1 AND day > $2::date - 7`, [u.id, day])).rows[0].n,
        said: (await q(`SELECT ${VCOLS} FROM train_voice WHERE user_id = $1 AND day = $2 ORDER BY kind DESC`, [u.id, day])).rows.map(vOut) });
    }
    voiceCatchUp().catch(() => {});
    res.json({ today: day, ai: claude.on(), stt: stt.on(), people: out.sort((x, y) => y.xp - x.xp || x.name.localeCompare(y.name)) });
  }));
};
module.exports.ticket = ticket;
module.exports.streakOf = streakOf;
module.exports.finish = finish;
module.exports.kbApproved = kbApproved;
