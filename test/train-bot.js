// Dispatcher training in the background: sign-up through the bot (the invitation link), reminders, the weekly
// digest, points held for an empty recording, and the audio that goes after 15 days.
//   node test/train-bot.js
// It makes its own empty database and needs no web server (so it does not start 'src/server.js', whose own jobs would send the reminders first).
const W = __dirname + '/..'; const { Client } = require('pg');
const URL = process.env.DATABASE_URL || 'postgresql://postgres@localhost:5433/recruiting_test?host=/tmp';
const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
(async () => {
  const c = new Client({ connectionString: URL.replace('/recruiting_test', '/postgres') }); await c.connect();
  await c.query('DROP DATABASE IF EXISTS recruiting_test WITH (FORCE)'); await c.query('CREATE DATABASE recruiting_test'); await c.end();
  process.env.DATABASE_URL = URL; process.env.PGSSL = 'off'; process.env.PUBLIC_URL = 'https://site.example'; delete process.env.TELEGRAM_BOT_TOKEN; delete process.env.OPENAI_API_KEY; delete process.env.ANTHROPIC_API_KEY;
  const db = require(W + '/src/db'); const { q } = db; await db.migrate();
  const bot = require(W + '/src/tg/bot'); const sent = [];
  bot.send = async (chat, html, opts) => { sent.push({ chat: String(chat), html, opts }); return { message_id: sent.length }; }; bot.state.me = { id: 1, username: 'TestBot' }; bot.log = async () => {}; bot.on = () => true;
  const join = require(W + '/src/tg/join'), jobs = require(W + '/src/train-jobs'), api = require(W + '/src/api-train'), T = require(W + '/src/train');
  const admin = (await q(`INSERT INTO users (email, name, pass_hash, role) VALUES ('boss@example.com', 'Boss', $1, 'admin') RETURNING id`, [db.hashPassword('boss-pass-12345')])).rows[0].id;
  const person = async (id, name) => (await q(`INSERT INTO tg_people (tg_id, name, username, seen_at) VALUES ($1, $2, null, now()) ON CONFLICT (tg_id) DO UPDATE SET seen_at = now() RETURNING *`, [id, name])).rows[0];
  const say = async (id, text, name = 'Dan D') => { const n = sent.length; const handled = await join.privateMessage({ from: { id }, chat: { id }, text }, await person(id, name)); return { handled, out: sent.slice(n).map((s) => s.html).join(' | ') }; };

  // ---------- sign-up through the bot ----------
  const L = await join.link(); ok(/^https:\/\/t\.me\/TestBot\?start=team_[A-Za-z0-9]{10,}$/.test(L.link), 'the invitation link: ' + L.link.replace(L.code, '…'));
  let r = await say(501, 'hello'); ok(!r.handled && !r.out, 'a stranger who writes to the bot is not asked anything');
  r = await say(501, '/start team_wrongcode123'); ok(r.handled && /not complete/.test(r.out) && !/full name/.test(r.out), 'a wrong code from a stranger: refused');
  r = await say(501, '/start team'); ok(r.handled && /not complete/.test(r.out), 'no code from a stranger: refused');
  r = await say(501, '/start team_' + L.code); ok(r.handled && /full name/.test(r.out), 'the right link: asks the name');
  r = await say(501, 'x'); ok(r.handled && /full name/.test(r.out), 'a name that is too short: asked again');
  r = await say(501, 'Dan Dispatch'); ok(r.handled && /email/i.test(r.out), 'then asks the email');
  r = await say(501, 'not an email'); ok(r.handled && /does not look like an email/.test(r.out), 'a bad email: asked again');
  r = await say(501, 'boss@example.com'); ok(r.handled && /already has an account/.test(r.out), 'an email that is taken: asked for another');
  r = await say(501, 'Dan@Example.com'); const pw = (/<code>([^<]+)<\/code>/.exec(r.out) || [])[1];
  const dan = (await q(`SELECT * FROM users WHERE email = 'dan@example.com'`)).rows[0];
  ok(r.handled && dan && dan.role === 'dispatcher' && dan.active && dan.name === 'Dan Dispatch' && pw && pw.length >= 10 && db.checkPassword(pw, dan.pass_hash) && /site\.example/.test(r.out), 'the account is made and the password in the message signs in');
  ok((await q(`SELECT user_id FROM tg_people WHERE tg_id = 501`)).rows[0].user_id === dan.id, 'his Telegram is linked to the account');
  ok((await q(`SELECT count(*)::int n FROM notices WHERE user_id = $1 AND text LIKE '%made a dispatcher account through the bot%'`, [admin])).rows[0].n === 1, 'the admin is told');
  r = await say(501, '/start team_' + L.code); ok(r.handled && /already have an account/.test(r.out) && /dan@example\.com/.test(r.out) && /Hi Dan/.test(r.out), 'asking again: he already has an account, greeted by name');
  r = await say(501, '/start team_wrongcode123'); ok(r.handled && /already have an account/.test(r.out), 'the bot knows him by his Telegram, whatever the link');
  r = await say(501, 'just a message'); ok(!r.handled, 'after the sign-up his messages are ordinary again');
  // the account the bot made from the driver groups (no login) gets its login
  const ghost = (await q(`INSERT INTO users (email, name, pass_hash, role, from_tg) VALUES ('tg502@no-login.fleethire', 'Sam S', 'x', 'dispatcher', 502) RETURNING id`)).rows[0].id;
  await person(502, 'Sam S'); await q(`UPDATE tg_people SET user_id = $1, role = 'dispatch' WHERE tg_id = 502`, [ghost]);
  r = await say(502, '/start team_oldcode', 'Sam S'); ok(/Hello <b>Sam S<\/b>/.test(r.out) && /email/.test(r.out) && !/full name/.test(r.out), 'a dispatcher the bot knows from the groups: let in even from an old link, by name, and only asked the email');
  r = await say(502, 'sam@example.com', 'Sam S');
  const sam = (await q(`SELECT * FROM users WHERE id = $1`, [ghost])).rows[0];
  ok(sam.email === 'sam@example.com' && sam.name === 'Sam S' && (await q(`SELECT count(*)::int n FROM users WHERE role = 'dispatcher'`)).rows[0].n === 2, 'a bot-made account without a login gets the email and password (no second account)');
  ok((await join.link()).code === L.code, 'the link stays the same');
  const L2 = await join.link({ fresh: true }); r = await say(503, '/start team_' + L.code, 'Old Link'); ok(L2.code !== L.code && /full name/.test(r.out), 'even if the code is ever replaced, the old link keeps working');

  // ---------- reminders ----------
  const now = (await q(`SELECT (now() AT TIME ZONE $1)::date::text d, to_char(now() AT TIME ZONE $1 - interval '5 minutes', 'HH24:MI') hm, extract(dow FROM now() AT TIME ZONE $1)::int dow`, [db.settings.tz])).rows[0];
  const week = [1, 1, 1, 1, 1, 1, 1].map(() => ({ s: '00:00', e: '23:59' }));
  const works = await api.worksOn(dan, now.d);
  await db.saveSetting('train', { ...(db.settings.train || {}), remindAt: [now.hm] });
  sent.length = 0; let n = await jobs.remind();
  if (!works) console.log('note: today is not a working day in the default week, so the reminder checks are skipped');
  else {
    ok(n === 2 && sent.length === 2 && sent.some((s) => s.chat === '501' && /Dan, today's training is waiting/.test(s.html) && /About 25 minutes/.test(s.html)), 'both dispatchers are reminded by the bot: ' + n);
    ok(sent[0].opts && sent[0].opts.buttons && sent[0].opts.buttons[0][0][1] === 'https://site.example/#/daily', 'with a button that opens the training');
    ok((await q(`SELECT count(*)::int n FROM notices WHERE user_id = $1 AND link = '#/daily'`, [dan.id])).rows[0].n === 1, 'and a notice on the website');
    sent.length = 0; n = await jobs.remind(); ok(n === 0 && !sent.length, 'the same reminder is not sent twice');
    await q(`INSERT INTO train_days (user_id, day, score, done_at) VALUES ($1, $2, 80, now()) ON CONFLICT (user_id, day) DO UPDATE SET done_at = now(), score = 80`, [dan.id, now.d]);
    await q(`DELETE FROM tg_state WHERE key LIKE 'trainrem:%'`); sent.length = 0; n = await jobs.remind();
    ok(n === 1 && sent[0].chat === '502', 'a dispatcher who finished is not reminded');
    await db.saveSetting('train', { ...db.settings.train, remind: false }); await q(`DELETE FROM tg_state WHERE key LIKE 'trainrem:%'`); ok((await jobs.remind()) === 0, 'reminders switched off: none');
    await q(`INSERT INTO days_off (user_id, day) VALUES ($1, $2)`, [sam.id, now.d]).catch((e) => console.log('days_off insert:', e.message));
    await db.saveSetting('train', { ...db.settings.train, remind: true }); await q(`DELETE FROM tg_state WHERE key LIKE 'trainrem:%'`); sent.length = 0; n = await jobs.remind(); ok(n === 0, 'a day off: no reminder (' + n + ')');
  }
  void week;

  // ---------- held points ----------
  const day = now.d;
  const vid = (await q(`INSERT INTO train_voice (user_id, day, kind, mime, seconds, size, data, ai_state, transcript, summary) VALUES ($1, $2, 'update', 'audio/wav', 190, 5, 'abcde', 'done', 'uh', $3) RETURNING id`,
    [dan.id, day, JSON.stringify({ summary: 'Almost nothing was said in this recording.', points: [], attention: '', english: true, empty: true })])).rows[0].id;
  // (on a day off the reminder block above did not make the day, so it is made here)
  await q(`INSERT INTO train_days (user_id, day, score, done_at, tasks) VALUES ($1, $2, 80, now(), $3::jsonb) ON CONFLICT (user_id, day) DO UPDATE SET tasks = $3::jsonb, score = 80`, [dan.id, day, JSON.stringify({ voice: { id: vid, seconds: 190, pts: 15 } })]);
  await q(`INSERT INTO train_xp (user_id, day, kind, ref, xp) VALUES ($1, $2, 'task', $3, 15)`, [dan.id, day, `${day}:voice`]);
  await api.holdPoints({ id: vid, user_id: dan.id, kind: 'update', d: day });
  let d = (await q(`SELECT score, tasks FROM train_days WHERE user_id = $1 AND day = $2`, [dan.id, day])).rows[0]; let xp = (await q(`SELECT xp FROM train_xp WHERE user_id = $1 AND ref = $2`, [dan.id, `${day}:voice`])).rows[0].xp;
  ok(d.score === 65 && d.tasks.voice.pts === 0 && d.tasks.voice.heldPts === 15 && xp === 0 && (await q(`SELECT held FROM train_voice WHERE id = $1`, [vid])).rows[0].held === 'wait', 'an empty recording: its 15 points are taken off and wait (score 80 to 65, XP 0)');
  ok(await api.heldDecision(vid, true), 'the admin gives the points');
  d = (await q(`SELECT score, tasks FROM train_days WHERE user_id = $1 AND day = $2`, [dan.id, day])).rows[0]; xp = (await q(`SELECT xp FROM train_xp WHERE user_id = $1 AND ref = $2`, [dan.id, `${day}:voice`])).rows[0].xp;
  ok(d.score === 80 && d.tasks.voice.pts === 15 && d.tasks.voice.heldPts === undefined && xp === 15, 'the points are back (score 80, XP 15)');
  ok(!(await api.heldDecision(vid, true)), 'a second decision on the same recording is refused');

  // ---------- the weekly digest ----------
  const dow = (new Date(day + 'T12:00:00Z').getUTCDay() + 6) % 7; const monday = T.addDays(day, -dow);
  await q(`UPDATE train_voice SET summary = $2 WHERE id = $1`, [vid, JSON.stringify({ summary: 'A busy day.', points: [], attention: 'Asks for one more spare trailer at the yard.', english: true, empty: false })]);
  await q(`INSERT INTO train_kudos (day, from_id, to_id, text) VALUES ($1, $2, $3, 'Stayed calm')`, [day, sam.id, dan.id]).catch((e) => console.log('kudos insert:', e.message));
  const html = await jobs.digestText(monday);
  ok(/1 of 2 dispatchers trained/.test(html) && /<b>Dan Dispatch<\/b>: 1 day, average 80, named by teammates 1×/.test(html) && /<b>Sam S<\/b>: no training/.test(html) && /Needs attention/.test(html) && /spare trailer/.test(html), 'the digest: who trained, the average, who was named, what needs attention');
  console.log(html.replace(/<[^>]+>/g, '').split('\n').map((l) => '       ' + l).join('\n'));

  // ---------- the audio goes after 15 days ----------
  const old = (await q(`INSERT INTO train_voice (user_id, day, kind, mime, seconds, size, data, ai_state, transcript) VALUES ($1, $2::date - 16, 'update', 'audio/wav', 190, 5, 'abcde', 'done', 'kept text') RETURNING id`, [dan.id, day])).rows[0].id;
  await q(`INSERT INTO train_voice (user_id, day, kind, mime, seconds, size, data) VALUES ($1, $2::date - 15, 'update', 'audio/wav', 190, 5, 'abcde')`, [dan.id, day]);
  n = await jobs.purge(); const o = (await q(`SELECT size, octet_length(data) len, transcript, purged_at FROM train_voice WHERE id = $1`, [old])).rows[0];
  ok(n === 1 && o.size === 0 && o.len === 0 && o.transcript === 'kept text' && o.purged_at, 'audio older than 15 days is deleted, the text stays; day 15 is still kept');
  await db.pool.end();
})().catch((e) => { console.error(e); process.exit(1); });
