// The dispatcher training's background jobs (they run in the one copy of the server that runs the bot):
// - reminders: a dispatcher who works today and has not finished the training hears from the bot at the set times
//   (Settings train.remindAt, team time; default 14:00 and 20:00), and gets a notice on the website
// - the weekly digest: on Monday morning the admins get last week in one message: who trained, the "needs
//   attention" lines from the audio notes, who was named by teammates
// - the recordings: the audio is deleted after 15 days; the text and the summary stay
const db = require('./db');
const { q } = db;
const T = require('./train');
const esc = (s) => String(s === undefined || s === null ? '' : s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
const plain = (html) => String(html).replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const api = () => require('./api-train');
const bot = () => require('./tg/bot');
const site = () => require('./tg/join').site();
const cfg = () => db.settings.train || {};
const VOICE_KEEP_DAYS = 15;
const HM = /^([01]\d|2[0-3]):[0-5]\d$/;
const times = () => { const t = (Array.isArray(cfg().remindAt) ? cfg().remindAt : ['14:00', '20:00']).filter((x) => HM.test(x)).sort(); return t.slice(0, 3); };
const mins = (hm) => +hm.slice(0, 2) * 60 + +hm.slice(3);
const once = async (key) => !!(await q(`INSERT INTO tg_state (key, value) VALUES ($1, '{}'::jsonb) ON CONFLICT (key) DO NOTHING RETURNING key`, [key])).rows[0];
const clock = async () => (await q(`SELECT (now() AT TIME ZONE $1)::date::text d, to_char(now() AT TIME ZONE $1, 'HH24:MI') hm, extract(isodow FROM now() AT TIME ZONE $1)::int dow`, [db.settings.tz])).rows[0];
// a private message from the bot to a team member (false when he has no Telegram linked, or never opened the bot)
async function tell(userId, html, button) {
  if (!bot().on()) return false;
  const p = (await q(`SELECT tg_id FROM tg_people WHERE user_id = $1 ORDER BY seen_at DESC NULLS LAST LIMIT 1`, [userId])).rows[0]; if (!p) return false;
  try { const r = await bot().send(p.tg_id, html, button && /^https:/.test(button[1]) ? { buttons: [[button]] } : {}); return !!(r && r.message_id); } catch (e) { return false; }
}

// ---------- reminders ----------
async function remind() {
  if (cfg().remind === false) return 0;
  const now = await clock(); const due = times().filter((t) => mins(t) <= mins(now.hm) && mins(now.hm) - mins(t) <= 90); if (!due.length) return 0;
  const slot = due[due.length - 1]; let sent = 0;
  const people = (await q(`SELECT * FROM users WHERE active AND role = 'dispatcher' AND email NOT LIKE '%@no-login.fleethire'`)).rows;
  for (const u of people) {
    const row = (await q(`SELECT tasks, done_at FROM train_days WHERE user_id = $1 AND day = $2`, [u.id, now.d])).rows[0];
    if (row && row.done_at) continue;
    const st = await api().streakOf(u, now.d); const today = st.days[st.days.length - 1];
    if (!today || today.s !== 'today' || !(await api().worksOn(u, now.d))) continue; // a day off: no reminder
    if (!(await once(`trainrem:${now.d}:${u.id}:${slot}`))) continue;
    const done = row ? Object.values(api().parts(row.tasks)).filter(Boolean).length : 0;
    const first = String(u.name || '').split(' ')[0];
    const html = `<b>${esc(first)}, today's training is waiting.</b>\n${done ? `${done} of 7 parts are done. ` : 'About 25 minutes, seven parts. '}`
      + (st.current > 0 ? `Your ${st.current}-day streak ends tonight unless you finish.` : 'Finish it today and your streak starts.') + (site() ? '' : '\nOpen the website and tap Daily training.');
    await tell(u.id, html, ['Open the training', site() + '/#/daily']);
    await db.notify(db.pool, u.id, 'training', plain(html).replace(/\n/g, ' '), '#/daily').catch(() => {});
    sent++;
  }
  return sent;
}

// ---------- the weekly digest ----------
// the week that starts on `from` (a Monday), for the admins
async function digestText(from) {
  const to = T.addDays(from, 7);
  const people = (await q(`SELECT id, name FROM users WHERE active AND role = 'dispatcher' ORDER BY lower(name)`)).rows; if (!people.length) return null;
  const lines = []; let trained = 0;
  for (const u of people) {
    const d = (await q(`SELECT count(*) FILTER (WHERE done_at IS NOT NULL)::int n, round(avg(score) FILTER (WHERE done_at IS NOT NULL))::int avg FROM train_days WHERE user_id = $1 AND day >= $2 AND day < $3`, [u.id, from, to])).rows[0];
    const named = +(await q(`SELECT count(*)::int n FROM train_named WHERE to_id = $1 AND day >= $2 AND day < $3`, [u.id, from, to])).rows[0].n;
    const kb = +(await q(`SELECT count(*)::int n FROM tg_knowledge WHERE added_by_id = $1 AND (created_at AT TIME ZONE $4)::date >= $2::date AND (created_at AT TIME ZONE $4)::date < $3::date`, [u.id, from, to, db.settings.tz]).catch(() => ({ rows: [{ n: 0 }] }))).rows[0].n;
    if (d.n) trained++;
    lines.push({ n: d.n, text: `${d.n ? '•' : '◦'} <b>${esc(u.name)}</b>: ${d.n ? `${d.n} day${d.n === 1 ? '' : 's'}, average ${d.avg}` : 'no training'}${named ? `, named by teammates ${named}×` : ''}${kb ? `, ${kb} knowledge base entr${kb === 1 ? 'y' : 'ies'}` : ''}` });
  }
  lines.sort((a, b) => b.n - a.n);
  const v = (await q(`SELECT u.name, v.day::text d, v.kind, v.lang, v.held, v.summary FROM train_voice v JOIN users u ON u.id = v.user_id WHERE v.day >= $1 AND v.day < $2 ORDER BY v.day, u.name`, [from, to])).rows;
  const att = v.filter((x) => x.summary && x.summary.attention).slice(0, 12).map((x) => `• <b>${esc(x.name)}</b> (${x.d.slice(5)}): ${esc(x.summary.attention)}`);
  const notEn = v.filter((x) => (x.lang && !/^(en|english)$/i.test(x.lang)) || (x.summary && x.summary.english === false)).length;
  const held = +(await q(`SELECT count(*)::int n FROM train_voice WHERE held = 'wait'`)).rows[0].n;
  const waitKb = +(await q(`SELECT count(*)::int n FROM tg_knowledge WHERE added_by_id IS NOT NULL AND NOT active AND review`).catch(() => ({ rows: [{ n: 0 }] }))).rows[0].n;
  return `<b>Dispatcher training, week of ${from}</b>\n${trained} of ${people.length} dispatchers trained.\n\n${lines.map((l) => l.text).join('\n')}`
    + (att.length ? `\n\n<b>Needs attention</b> (from the audio notes)\n${att.join('\n')}` : '')
    + (notEn ? `\n\n${notEn} recording${notEn === 1 ? ' was' : 's were'} not in English.` : '')
    + (held || waitKb ? `\n\n<b>Waiting for you</b>\n${held ? `• ${held} recording${held === 1 ? '' : 's'} with almost nothing said: give the points or not\n` : ''}${waitKb ? `• ${waitKb} knowledge base entr${waitKb === 1 ? 'y' : 'ies'} to approve` : ''}` : '');
}
async function digest() {
  if (cfg().digest === false) return false;
  const now = await clock(); if (now.dow !== 1 || now.hm < '09:00') return false;
  const from = T.addDays(now.d, -7); if (!(await once(`traindigest:${from}`))) return false;
  const html = await digestText(from); if (!html) return false;
  for (const a of (await q(`SELECT id FROM users WHERE active AND role = 'admin'`)).rows) {
    await tell(a.id, html, ['Open Dispatcher training', site() + '/#/training']);
    await db.notify(db.pool, a.id, 'training', plain(html.split('\n').slice(0, 2).join(' ')) + ' The details are on the Dispatcher training page.', '#/training').catch(() => {});
  }
  return true;
}

// ---------- the audio goes after 15 days (the text and the summary stay) ----------
async function purge() {
  const r = await q(`UPDATE train_voice SET data = ''::bytea, size = 0, purged_at = now() WHERE purged_at IS NULL AND day < (now() AT TIME ZONE $1)::date - $2::int`, [db.settings.tz, VOICE_KEEP_DAYS]);
  return r.rowCount;
}

let lastPurge = 0;
// ---------- habits: the week's focus, the dispatcher of the week, "almost there" ----------
const logins = async () => (await q(`SELECT * FROM users WHERE active AND role = 'dispatcher' AND email NOT LIKE '%@no-login.fleethire'`)).rows;
const say = async (userId, html, link, label) => { await tell(userId, html, [label, site() + '/' + link]); await db.notify(db.pool, userId, 'training', plain(html), link).catch(() => {}); };
async function weekly() {
  const now = await clock(); const a = api(); let n = 0;
  for (const j of await a.weekFocusJudge()) { if (!j.won) continue; n++;
    await say(j.userId, `<b>Focus week won.</b> ${esc(j.skill)} went from ${j.before}% to ${j.after}%. +30 XP.`, '#/me', 'Open my profile'); }
  const week = (await q(`SELECT ($1::date - (extract(isodow FROM $1::date)::int - 1))::text w`, [now.d])).rows[0].w;
  for (const u of await logins()) { const f = await a.weekFocusMake(u.id, week); if (!f || !f.fresh) continue; n++;
    await say(u.id, `<b>Your focus this week: ${esc(a.SKILL_NAMES[f.skill])}.</b> It was ${f.before}% in the last 30 days. Bring it up by 10 points in at least 3 trainings: +30 XP.`, '#/me', 'Open my profile'); }
  const best = await a.bestOfWeek();
  if (best) { n++; const why = a.bestWhy(best.why);
    for (const u of await logins()) await say(u.id, u.id === best.id ? `<b>You are the dispatcher of the week.</b> ${esc(why)}. +${best.xp} XP.` : `<b>Dispatcher of the week: ${esc(best.name)}.</b> ${esc(why)}.`, '#/me', 'Open my profile');
    for (const ad of (await q(`SELECT id FROM users WHERE active AND role = 'admin'`)).rows) await db.notify(db.pool, ad.id, 'training', `Dispatcher of the week: ${best.name} (${why}).`, '#/training').catch(() => {}); }
  return n;
}
// one message a day at most, and each target once: a level, a badge level or a saved day that is one step away
async function almost() {
  const now = await clock(); if (mins(now.hm) < 11 * 60 || mins(now.hm) > 20 * 60) return 0; const a = api(); let sent = 0;
  for (const u of await logins()) {
    const st = await a.streakOf(u, now.d); const today = st.days[st.days.length - 1]; const open = today && today.s === 'today' && (await a.worksOn(u, now.d));
    const xp = await a.totalXp(u.id); const L = T.levelOf(xp); const b = await a.badgesOf(u, st); let key = null, html = null;
    const tier = b.list.find((x) => x.id === 'd_streak' && x.next === st.current + 1);
    const near = b.list.find((x) => x.id !== 'd_streak' && x.next && x.have > 0 && x.next - x.have === 1);
    if (open && st.current > 0 && tier) { key = `streak:${tier.next}:${now.d}`; html = `<b>One training from ${esc(tier.nextName)}.</b> Finish today and your streak badge moves up: ${tier.next} days in a row.`; }
    else if (open && st.current > 0 && (st.current + 1) % 7 === 0) { key = `save:${now.d}`; html = `<b>One training from a saved day.</b> Finish today (day ${st.current + 1} in a row) and one missed day later will not break your streak.`; }
    else if (L.next && L.next - xp <= 30) { key = `level:${L.n + 1}`; html = `<b>${L.next - xp} XP to Level ${L.n + 1}, ${esc(L.nextName)}.</b> ${open ? 'Today\'s training gives up to 100.' : 'A knowledge entry or a thanks from a teammate is enough.'}`; }
    else if (near) { key = `badge:${near.id}:${near.next}`; html = `<b>One step from ${esc(near.nextName)}.</b> The "${esc(near.name)}" badge needs ${near.next}, you have ${near.have}.`; }
    if (!html || !(await once(`almost:${u.id}:${key}`)) || !(await once(`almostday:${now.d}:${u.id}`))) continue;
    await say(u.id, html, open ? '#/daily' : '#/me', open ? 'Open the training' : 'Open my profile'); sent++;
  }
  return sent;
}
// the month as a story: a notice in the first days of the month, once
async function monthly() {
  const now = await clock(); if (+now.d.slice(8) > 3 || mins(now.hm) < 10 * 60) return 0; let n = 0;
  for (const u of await logins()) { const s = await api().storyReady(u, now.d); if (!s || !(await once(`trainstory:${s.month}:${u.id}`))) continue; n++;
    await say(u.id, `<b>Your month is ready.</b> Your trainings, your best day, who thanked you: last month in a few screens.`, '#/story', 'See my month'); }
  return n;
}
// ---------- the weekly duel: the pairs are made here (one copy of the server, so nobody is paired twice) ----------
async function duels() {
  const made = await api().duelPairs(); const now = await clock();
  for (const d of made) for (const [me, other] of [[d.a, d.b], [d.b, d.a]]) {
    const html = `<b>This week's duel: you and ${esc(other.name)}.</b> One case for both. Send your answer, then you see theirs. +10 XP${require('./claude').on() ? ', and +15 more for the stronger answer' : ''}.`;
    await tell(me.id, html, ['Open the duel', site() + '/#/duel']);
    await db.notify(db.pool, me.id, 'training', plain(html), '#/duel').catch(() => {});
  }
  if (now.dow >= 4) // from Thursday: one nudge for an answer that is still missing
    for (const d of (await q(`SELECT d.id, d.a_id, d.b_id, d.a_text, d.b_text FROM train_duels d WHERE d.week > now()::date - 7 AND (d.a_text IS NULL OR d.b_text IS NULL)`)).rows)
      for (const [id, mine, theirs] of [[d.a_id, d.a_text, d.b_text], [d.b_id, d.b_text, d.a_text]]) {
        if (mine || !(await once(`trainduel:${d.id}:${id}`))) continue;
        const html = `<b>Your duel answer is still open.</b> ${theirs ? 'Your teammate has answered and waits for yours.' : 'It closes on Sunday.'}`;
        await tell(id, html, ['Open the duel', site() + '/#/duel']); await db.notify(db.pool, id, 'training', plain(html), '#/duel').catch(() => {});
      }
  await api().duelJudgeOpen().catch((e) => console.error('train duel judge', e.message)); // finished duels the AI has not judged yet
  return made.length;
}
async function tick() {
  await remind().catch((e) => console.error('train remind', e.message));
  await digest().catch((e) => console.error('train digest', e.message));
  await duels().catch((e) => console.error('train duels', e.message));
  await weekly().catch((e) => console.error('train weekly', e.message));
  await require('./api-tour').tick().catch((e) => console.error('train tournament', e.message)); // the weekly tournament: opens, closes, is judged
  await almost().catch((e) => console.error('train almost', e.message));
  await monthly().catch((e) => console.error('train monthly', e.message));
  if (Date.now() - lastPurge > 6 * 3600e3) { lastPurge = Date.now(); await purge().catch((e) => console.error('train purge', e.message)); }
}
function start() { const run = require('./solo')(tick); setTimeout(run, 45000); setInterval(run, +process.env.TRAIN_TICK_MS || 5 * 60000); }

module.exports = { start, tick, remind, digest, digestText, purge, times, VOICE_KEEP_DAYS, tell, duels, weekly, almost, monthly };
