// Dispatcher candidates register themselves with the bot, in a private chat, and get their personal link to the
// test, so the recruiter does not have to write to each one. The door is the link t.me/<bot>?start=job: only that
// opens the questions, so drivers and staff who write to the bot are not asked anything.
// The bot asks two things only, the name and the phone number, and sends the link. Everything else (city, IELTS,
// the certificate, their own rating of their English) is asked on the website. One registration per Telegram account. As everywhere, only the hashes of the link and the code are kept:
// asking again makes a new link and the old one stops working.
const crypto = require('crypto');
const db = require('../db');
const { q } = db;
const bot = () => require('./bot');
const api = () => require('../api-hire');
const sha = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
const esc = (s) => String(s === undefined || s === null ? '' : s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
// the website's own address: PUBLIC_URL if set, else the public domain Railway gives the service
const site = () => (process.env.PUBLIC_URL || (process.env.RAILWAY_PUBLIC_DOMAIN ? 'https://' + process.env.RAILWAY_PUBLIC_DOMAIN : '')).replace(/\/+$/, '');
const setting = () => db.settings.hire || {};
const open = () => setting().botOpen !== false && !!site();
const DAILY = 300; // new registrations a day, a brake on a flood
const START = /^\s*(?:\/start(?:@\w+)?\s+job|\/(?:job|apply)(?:@\w+)?|job|apply)\s*$/i;

const ASK = {
  name: 'What is your <b>full name</b>?',
  phone: 'Your <b>phone number</b>, with the country code (for example +998 90 123 45 67)?'
};
const BUTTONS = {};
const say = (chatId, html, buttons) => bot().send(chatId, html, buttons ? { buttons } : {});
const ask = (chatId, step, before = '') => say(chatId, (before ? before + '\n\n' : '') + ASK[step], BUTTONS[step]);
const row = async (tgId) => (await q(`SELECT * FROM hire_tg WHERE tg_id = $1`, [tgId])).rows[0];
const keep = (appId, dir, text, by = null, media = null) => q(`INSERT INTO hire_msgs (app_id, dir, text, by_name, read_at, media) VALUES ($1, $2, $3, $4, CASE WHEN $2 = 'in' THEN NULL ELSE now() END, $5::jsonb)`, [appId, dir, String(text).slice(0, 4000), by, media ? JSON.stringify(media) : null]);
// the picture, recording or file in a message: what the website needs to fetch it from Telegram and show it
function mediaOf(m) {
  const of = (kind, f, mime, extra = {}) => ({ kind, id: f.file_id, mime: String(f.mime_type || mime).split(';')[0].toLowerCase(), ...(f.file_name ? { name: String(f.file_name).slice(0, 120) } : {}), ...(f.width || f.length ? { w: f.width || f.length, h: f.height || f.length } : {}), ...(f.duration ? { seconds: f.duration } : {}), ...(f.file_size ? { size: f.file_size } : {}), ...extra });
  if (m.photo && m.photo.length) return of('photo', m.photo[m.photo.length - 1], 'image/jpeg');
  if (m.voice) return of('voice', m.voice, 'audio/ogg'); if (m.audio) return of('voice', m.audio, 'audio/mpeg');
  if (m.video) return of('video', m.video, 'video/mp4'); if (m.video_note) return of('video', m.video_note, 'video/mp4');
  if (m.document) return of(/^image\/(jpeg|png|webp|gif)$/.test(m.document.mime_type || '') ? 'photo' : 'file', m.document, 'application/octet-stream');
  if (m.sticker) return m.sticker.is_animated || m.sticker.is_video ? null : of('sticker', m.sticker, 'image/webp');
  return null;
}
const LABEL = { photo: '📷 Photo', voice: '🎤 Voice message', video: '🎬 Video', file: '📎 File', sticker: 'Sticker' };
// one line for a list or a notice: the words, or what was sent
const lineOf = (text, media) => String(text || '').trim() || (media ? (media.kind === 'file' && media.name ? '📎 ' + media.name : LABEL[media.kind]) : '') || '(an empty message)';
const plain = (html) => String(html).replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const move = (tgId, step, data) => q(`UPDATE hire_tg SET step = $2, data = $3::jsonb, updated_at = now() WHERE tg_id = $1`, [tgId, step, JSON.stringify(data)]);

// the link and the code, as a message
function linkText(token, code, expiresAt, again) {
  const r = setting(); const until = new Date(expiresAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' });
  return `${again ? 'Here is a new link. The old one no longer works.' : '✅ You are registered.'}\n\n<b>Stage 1</b> is a test on your phone, about ${+r.minutes || 30} minutes. Your personal link:\n${site()}/apply#${token}\n\n`
    + `If the link does not open, go to ${site()}/apply and type this code: <code>${api().showCode(code)}</code>\n\n`
    + `• The link is open until ${until}.\n• Your answers are saved as you go, so you can stop and come back.\n• One task asks for a short voice message in English, so find a quiet place.\n\n`
    + 'Those who pass get <b>stage 2</b> (a short test on a computer) and then <b>stage 3</b> (a face-to-face interview). I will write to you here.';
}

async function begin(m) {
  const tgId = m.from.id, chatId = m.chat.id; const r = await row(tgId);
  if (r && r.step === 'done') return again(r, chatId);
  if (!open()) return say(chatId, 'Applications are closed right now. Thank you for your interest.');
  const title = esc(setting().title || 'Dispatcher / Fleet Support');
  if (r) return ASK[r.step] ? ask(chatId, r.step, 'Let us continue your registration.') : step(r, chatId, '', m);
  await q(`INSERT INTO hire_tg (tg_id, chat_id) VALUES ($1, $2) ON CONFLICT (tg_id) DO NOTHING`, [tgId, chatId]);
  return ask(chatId, 'name', `Hello! This is the application for the <b>${title}</b> job. No experience is needed.\n\nTwo quick questions, then you get your personal link to the test.`);
}

// asked again after registering: the state of the application, or a fresh link while it is still open
async function again(r, chatId) {
  const i = r.invite_id ? (await q(`SELECT i.*, a.id app_id, a.submitted_at, a.status, a.stage2_at, a.stage2_starts, a.stage2_started_at, a.intake FROM hire_invites i LEFT JOIN hire_apps a ON a.invite_id = i.id WHERE i.id = $1`, [r.invite_id])).rows[0] : null;
  if (!i || i.revoked_at) return say(chatId, 'This application is closed. Thank you for your interest.');
  if (i.submitted_at) {
    const s2 = (i.intake || {}).stage2Told ? api().stage2State(i) : 'wait'; // nobody hears they passed from here: only after the recruiter's message went out
    if (s2 === 'blocked') return say(chatId, 'The computer test was already started twice, so it is closed for now. If something went wrong, write to the recruiter here.');
    if (s2 === 'open') return stage2Link(r, i, chatId);
    return say(chatId, `You have already applied. Your reference number is <b>DH-${String(i.app_id).padStart(4, '0')}</b> (it is not a code for the test). I will write to you here about the next step.`);
  }
  if (new Date(i.expires_at) <= new Date()) {
    await say(chatId, 'Your link has run out, so the test cannot be opened now. I told the recruiter. If they open it again, the new link comes here.');
    // the recruiter hears about it, once in 12 hours
    if (i.app_id && !(await q(`SELECT 1 FROM hire_msgs WHERE app_id = $1 AND dir = 'bot' AND text LIKE 'Asked for the test again%' AND created_at > now() - interval '12 hours'`, [i.app_id])).rows[0]) {
      await keep(i.app_id, 'bot', 'Asked for the test again, but the link has run out.');
      for (const u of (await q(`SELECT id FROM users WHERE active AND role = 'admin'`)).rows) await db.notify(db.pool, u.id, 'hire', `${(r.data || {}).name || 'An applicant'} wants to take the test, but the link has run out`, `#/hiring?tab=chat&app=${i.app_id}`, { merge: true }).catch(() => {});
    }
    return;
  }
  const n = +(r.data || {}).links || 1;
  if (n >= 6) return say(chatId, 'You have asked for a new link several times already. Use the last link I sent you above.');
  const token = db.token(), code = api().newCode();
  await q(`UPDATE hire_invites SET token_hash = $2, code_hash = $3 WHERE id = $1`, [i.id, sha(token), api().hashCode(code)]);
  await move(r.tg_id, 'done', { ...r.data, links: n + 1 });
  await say(chatId, linkText(token, code, i.expires_at, true));
  if (i.app_id) await keep(i.app_id, 'bot', 'Asked again and got a new link to the test (the old one stopped working).');
}

// from the website: open the test again and send the new link, in one step. Saved answers stay. When Telegram does
// not take the message, everything is put back, so the link they already have is not lost.
async function sendLink(appId, days, byName) {
  if (!bot().on()) return { error: 'The Telegram bot is off on this server.' };
  if (!site()) return { error: 'The website does not know its own address (PUBLIC_URL), so it cannot make a link.' };
  const r = (await q(`SELECT t.tg_id, t.chat_id, t.data, a.submitted_at, i.id, i.token_hash, i.code_hash, i.expires_at, i.revoked_at FROM hire_tg t JOIN hire_apps a ON a.invite_id = t.invite_id JOIN hire_invites i ON i.id = a.invite_id WHERE a.id = $1`, [appId])).rows[0];
  if (!r) return { error: 'This applicant did not come through the bot, so there is no chat to send a link to.' };
  if (r.submitted_at) return { error: 'This applicant already sent in the test.' };
  const token = db.token(), code = api().newCode();
  const until = (await q(`UPDATE hire_invites SET token_hash = $2, code_hash = $3, revoked_at = NULL, expires_at = greatest(expires_at, now() + make_interval(days => $4)) WHERE id = $1 RETURNING expires_at`, [r.id, sha(token), api().hashCode(code), days])).rows[0].expires_at;
  try { await say(r.chat_id, linkText(token, code, until, true)); }
  catch (e) {
    await q(`UPDATE hire_invites SET token_hash = $2, code_hash = $3, revoked_at = $4, expires_at = $5 WHERE id = $1 AND token_hash = $6`, [r.id, r.token_hash, r.code_hash, r.revoked_at, r.expires_at, sha(token)]);
    return { error: /blocked|deactivated|chat not found/i.test(e.message) ? 'Not delivered: the applicant blocked the bot or deleted the chat.' : 'Not delivered: ' + e.message };
  }
  await move(r.tg_id, 'done', { ...r.data, links: 1 }); // and they can ask the bot for it again
  await keep(appId, 'bot', `${byName} sent a new link to the test. It is open until ${new Date(until).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })}.`);
  return { ok: true };
}

// passed stage 1 but lost the link: a fresh one for the computer test. While the test may be running in a browser the
// link stays as it is, or the results could not be sent in.
async function stage2Link(r, i, chatId) {
  if (i.stage2_starts && Date.now() - new Date(i.stage2_started_at) < 60 * 60000) return say(chatId, 'You started the computer test a short time ago. Go on in the same browser window. If that window is closed, open the same link again, or send /start job an hour after you started and I will give you a new link.');
  const n = +(r.data || {}).links2 || 0;
  if (n >= 5) return say(chatId, 'You have asked for a new link several times already. Use the last link I sent you above, or write to the recruiter here.');
  const token = db.token(), code = api().newCode();
  await q(`UPDATE hire_invites SET token_hash = $2, code_hash = $3 WHERE id = $1`, [i.id, sha(token), api().hashCode(code)]);
  await move(r.tg_id, 'done', { ...r.data, links2: n + 1 });
  await say(chatId, `Here is a new link for <b>stage 2</b>, the computer test. The old link and code no longer work.\n\n${site()}/apply#${token}\n\nOpen it on a computer or laptop with a keyboard and a mouse (a phone will not work). Or go to ${site()}/apply there and type this code: <code>${api().showCode(code)}</code>\n\nIt can be taken once, so start when you have quiet time.`);
  await keep(i.app_id, 'bot', 'Asked again and got a new link to the computer test (the old one stopped working).');
}

// both answers are in: the invitation, and the application with the name and phone already in it
async function finish(r, chatId, data) {
  const today = (await q(`SELECT count(*)::int n FROM hire_tg WHERE invite_id IS NOT NULL AND updated_at > now() - interval '1 day'`)).rows[0].n;
  if (today >= DAILY) return say(chatId, 'Too many people registered today. Please send /start job again tomorrow.');
  const token = db.token(), code = api().newCode(); const days = +setting().expireDays || 7;
  const contact = { name: data.name, telegram: [data.username ? '@' + data.username : '', data.phone].filter(Boolean).join(' · ').slice(0, 80) };
  const intake = { from: 'telegram', tgId: String(r.tg_id), username: data.username || '', phone: data.phone };
  const c = await db.pool.connect(); let inv = null;
  try {
    await c.query('BEGIN');
    const mine = (await c.query(`SELECT * FROM hire_tg WHERE tg_id = $1 FOR UPDATE`, [r.tg_id])).rows[0];
    if (mine && !mine.invite_id) { // two taps on the last button make one registration
      inv = (await c.query(`INSERT INTO hire_invites (label, token_hash, code_hash, expires_at, opened_at) VALUES ($1, $2, $3, now() + make_interval(days => $4), NULL) RETURNING id, expires_at`,
        [('Telegram: ' + data.name).slice(0, 80), sha(token), api().hashCode(code), days])).rows[0];
      await c.query(`INSERT INTO hire_apps (invite_id, contact, intake) VALUES ($1, $2::jsonb, $3::jsonb)`, [inv.id, JSON.stringify(contact), JSON.stringify(intake)]);
      await c.query(`UPDATE hire_tg SET step = 'done', data = $2::jsonb, invite_id = $3, updated_at = now() WHERE tg_id = $1`, [r.tg_id, JSON.stringify({ ...data, links: 1 }), inv.id]);
    }
    await c.query('COMMIT');
  } catch (e) { await c.query('ROLLBACK').catch(() => {}); throw e; } finally { c.release(); }
  if (!inv) return;
  await say(chatId, linkText(token, code, inv.expires_at, false));
  const app = (await q(`SELECT id FROM hire_apps WHERE invite_id = $1`, [inv.id])).rows[0]; if (app) await keep(app.id, 'bot', 'Registered and got the personal link to the test.');
}

// one answer moves the registration one step on
async function step(r, chatId, value, m) {
  const d = { ...(r.data || {}) }; const text = String(value || '').trim();
  if (r.step === 'name') {
    if (text.length < 3 || text.length > 100 || !/\p{L}{2}/u.test(text)) return ask(chatId, 'name', 'Please write your first and last name.');
    d.name = text; d.username = (m && m.from && m.from.username) || d.username || ''; await move(r.tg_id, 'phone', d); return ask(chatId, 'phone');
  }
  if (r.step === 'phone') {
    const digits = text.replace(/\D/g, '');
    if (digits.length < 7 || digits.length > 15) return ask(chatId, 'phone', 'That does not look like a phone number.');
    d.phone = '+' + digits; await move(r.tg_id, 'phone', d); return finish(r, chatId, d);
  }
  // somebody who was halfway through the longer questions of the first version: the name and phone are enough
  if (d.name && d.phone) return finish(r, chatId, d);
  await move(r.tg_id, 'name', d); return ask(chatId, 'name');
}

// a private message to the bot. True when it belonged to a registration (and is then not kept as a chat message).
async function privateMessage(m, me) {
  if (!m.from || m.from.is_bot) return false;
  const text = m.text || '';
  if (START.test(text)) { await begin(m); return true; }
  if (/^\//.test(text) && !/^\/cancel\b/.test(text)) return false; // the bot's other commands
  const r = await row(m.from.id); if (!r) return false;
  if (r.step === 'done') { // a candidate writing afterwards: kept with the application, for the recruiter to read and answer
    if (bot().isStaff(me) || /^\/cancel\b/.test(text)) return false;
    const app = r.invite_id ? (await q(`SELECT id, contact FROM hire_apps WHERE invite_id = $1`, [r.invite_id])).rows[0] : null;
    if (!app) return false;
    if (text && '+' + text.replace(/\D/g, '') === (r.data || {}).phone) return true; // the phone number sent twice while registering
    if (/^\s*DH[-\s]?\d{3,7}\s*$/i.test(text)) { // the reference number, sent as if it were the code
      await keep(app.id, 'in', text.trim()); await say(m.chat.id, 'That is your reference number, not the code. The code has 10 letters and numbers, like ABCDE-FGHJK, and is in the message with your link above. If you cannot find it, send /start job.');
      await keep(app.id, 'bot', 'Told them this is the reference number, not the code, and how to get a new link.'); return true;
    }
    const media = mediaOf(m); const what = text || m.caption || (media ? '' : (m.sticker && m.sticker.emoji) || '(sent something the website cannot show)');
    await keep(app.id, 'in', what, null, media);
    const admins = (await q(`SELECT id FROM users WHERE active AND role = 'admin'`)).rows;
    for (const u of admins) await db.notify(db.pool, u.id, 'hire', `${(app.contact || {}).name || 'An applicant'} wrote: ${lineOf(what, media).slice(0, 80)}`, `#/hiring?tab=chat&app=${app.id}`, { merge: true }).catch(() => {});
    // one short receipt a day, so they know it arrived without the bot chattering
    const recent = (await q(`SELECT 1 FROM hire_msgs WHERE app_id = $1 AND dir = 'bot' AND text LIKE 'Told them%' AND created_at > now() - interval '12 hours'`, [app.id])).rows[0];
    if (!recent) { await say(m.chat.id, 'Your message is passed to the recruiter. The answer will come here.'); await keep(app.id, 'bot', 'Told them the message was passed on.'); }
    return true;
  }
  if (/^\/cancel\b/.test(text)) { await q(`DELETE FROM hire_tg WHERE tg_id = $1 AND invite_id IS NULL`, [m.from.id]); await say(m.chat.id, 'Stopped. To begin again, send /start job.'); return true; }
  await step(r, m.chat.id, text, m); return true;
}
// a button under one of the questions
async function onButton(cq) {
  const [, st, v] = String(cq.data).split(':');
  if (st === 'begin' && cq.message) { await bot().dropButtons(cq.message.chat.id, cq.message.message_id).catch(() => {}); await begin({ from: cq.from, chat: cq.message.chat }); return ''; }
  const r = await row(cq.from.id);
  if (!r || r.step !== st || !cq.message) return 'This question is already answered.';
  await bot().dropButtons(cq.message.chat.id, cq.message.message_id).catch(() => {});
  await step(r, cq.message.chat.id, v, { from: cq.from });
  return '';
}

// a plain /start (someone found the bot by its name, or the share link lost its ending): offer the application with a button.
// Our own team gets the usual greeting, with one line on how to try the application.
async function plainStart(m, me) {
  if (bot().isStaff(me)) { await say(m.chat.id, 'Hi! I work in the driver groups. Add me to a group and send the link code from the website there. Alerts from the Indeed extension also come here.\n\nTo try the dispatcher application as a candidate would, send /job'); return true; }
  if (!open()) return false;
  await say(m.chat.id, `Hello! Are you here to apply for the <b>${esc(setting().title || 'Dispatcher / Fleet Support')}</b> job? Tap the button to start. Two quick questions, then you get your link to the test.`, [[['Apply for the job', 'hj:begin']]]);
  return true;
}

// An applicant did something in the private chat (a message, a tap, an emoji): they had it open, so everything above is seen
async function seen(u) {
  const x = u.message || u.edited_message || u.message_reaction || u.callback_query; if (!x) return;
  const from = x.from || x.user, chat = x.chat || (x.message || {}).chat;
  if (from && !from.is_bot && chat && chat.type === 'private') await q(`UPDATE hire_tg SET seen_at = now() WHERE tg_id = $1`, [from.id]);
}
// the last sign of them in the chat, for the application a (SQL); messages from before this was kept count too
const SEEN_SQL = `(SELECT greatest((SELECT max(g.seen_at) FROM hire_tg g WHERE g.invite_id = a.invite_id), (SELECT max(m.created_at) FROM hire_msgs m WHERE m.app_id = a.id AND m.dir = 'in')))`;

// from the website: a line to a candidate who came through the bot. False when there is no chat to write to.
async function tell(appId, html) {
  if (!bot().on()) return false;
  const r = (await q(`SELECT t.chat_id FROM hire_tg t JOIN hire_apps a ON a.invite_id = t.invite_id WHERE a.id = $1`, [appId])).rows[0];
  if (!r) return false;
  try { await say(r.chat_id, html); await keep(appId, 'bot', plain(html)); return true; } catch (e) { console.error('hire tell', e.message); return false; }
}
// the recruiter's own message: sent as plain text (nothing in it is read as formatting), kept with who wrote it
async function sendTo(appId, text, byName) {
  if (!bot().on()) return { error: 'The Telegram bot is off on this server.' };
  const r = (await q(`SELECT t.chat_id FROM hire_tg t JOIN hire_apps a ON a.invite_id = t.invite_id WHERE a.id = $1`, [appId])).rows[0];
  if (!r) return { error: 'This applicant did not come through the bot, so there is no chat to write to.' };
  try { await say(r.chat_id, esc(text)); }
  catch (e) { return { error: /blocked|deactivated|chat not found/i.test(e.message) ? 'Not delivered: the applicant blocked the bot or deleted the chat.' : 'Not delivered: ' + e.message }; }
  await keep(appId, 'out', text, byName); return { ok: true };
}
// the link the recruiter shares, once the bot knows its own name
const shareLink = () => (bot().on() && bot().state.me && bot().state.me.username && site() ? `https://t.me/${bot().state.me.username}?start=job` : '');

module.exports = { seen, SEEN_SQL, privateMessage, onButton, plainStart, tell, sendTo, sendLink, shareLink, open, site, plain, lineOf };
