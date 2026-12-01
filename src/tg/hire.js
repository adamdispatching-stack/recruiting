// Dispatcher candidates register themselves with the bot, in a private chat, and get their personal link to the
// test, so the recruiter does not have to write to each one. The door is the link t.me/<bot>?start=job: only that
// opens the questions, so drivers and staff who write to the bot are not asked anything.
// The questions: name, phone, city, IELTS (score, and the certificate as a PDF or photo if they have one), and how
// they rate their own spoken English. IELTS and the self-rating are shown to the recruiter and are never part of a
// score. One registration per Telegram account. As everywhere, only the hashes of the link and the code are kept:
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
  phone: 'Your <b>phone number</b>, with the country code (for example +998 90 123 45 67)?',
  city: 'Which <b>city and country</b> do you live in?',
  ielts: 'Do you have an <b>IELTS</b> result?',
  score: 'What is your overall IELTS band score? (for example 6.5)',
  cert: 'Send your IELTS certificate here as a <b>PDF or a photo</b>. If you do not have it at hand, tap Skip.',
  speak: 'How do you rate your own <b>spoken English</b>, from 1 (very weak) to 10 (fluent)?'
};
const BUTTONS = {
  ielts: [[['Yes', 'hj:ielts:yes'], ['No', 'hj:ielts:no']]],
  cert: [[['Skip', 'hj:cert:skip']]],
  speak: [[1, 2, 3, 4, 5].map((n) => [String(n), 'hj:speak:' + n]), [6, 7, 8, 9, 10].map((n) => [String(n), 'hj:speak:' + n])]
};
const say = (chatId, html, buttons) => bot().send(chatId, html, buttons ? { buttons } : {});
const ask = (chatId, step, before = '') => say(chatId, (before ? before + '\n\n' : '') + ASK[step], BUTTONS[step]);
const row = async (tgId) => (await q(`SELECT * FROM hire_tg WHERE tg_id = $1`, [tgId])).rows[0];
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
  if (r) return ask(chatId, r.step, 'Let us continue your registration.');
  await q(`INSERT INTO hire_tg (tg_id, chat_id) VALUES ($1, $2) ON CONFLICT (tg_id) DO NOTHING`, [tgId, chatId]);
  return ask(chatId, 'name', `Hello! This is the application for the <b>${title}</b> job. No experience is needed.\n\nA few short questions first, then you get your personal link to the test. To stop, send /cancel.`);
}

// asked again after registering: the state of the application, or a fresh link while it is still open
async function again(r, chatId) {
  const i = r.invite_id ? (await q(`SELECT i.*, a.id app_id, a.submitted_at, a.status, a.stage2_at FROM hire_invites i LEFT JOIN hire_apps a ON a.invite_id = i.id WHERE i.id = $1`, [r.invite_id])).rows[0] : null;
  if (!i || i.revoked_at) return say(chatId, 'This application is closed. Thank you for your interest.');
  if (i.submitted_at) return say(chatId, `You have already applied. Your reference number is <b>DH-${String(i.app_id).padStart(4, '0')}</b>. I will write to you here about the next step.`);
  if (new Date(i.expires_at) <= new Date()) return say(chatId, 'Your invitation has ended, so the test can no longer be opened. If the recruiter opens it again, send /start job and I will give you a new link.');
  const n = +(r.data || {}).links || 1;
  if (n >= 6) return say(chatId, 'You have asked for a new link several times already. Use the last link I sent you above.');
  const token = db.token(), code = api().newCode();
  await q(`UPDATE hire_invites SET token_hash = $2, code_hash = $3 WHERE id = $1`, [i.id, sha(token), api().hashCode(code)]);
  await move(r.tg_id, 'done', { ...r.data, links: n + 1 });
  return say(chatId, linkText(token, code, i.expires_at, true));
}

// everything is answered: the invitation, the application with the details already in it, and the certificate
async function finish(r, chatId, data) {
  const today = (await q(`SELECT count(*)::int n FROM hire_tg WHERE invite_id IS NOT NULL AND updated_at > now() - interval '1 day'`)).rows[0].n;
  if (today >= DAILY) return say(chatId, 'Too many people registered today. Please send /start job again tomorrow.');
  let cert = null;
  if (data.cert) { try { const buf = await bot().download(data.cert.id); if (data.cert.mime !== 'application/pdf' || buf.slice(0, 5).toString() === '%PDF-') cert = { ...data.cert, buf }; } catch (e) { console.error('hire certificate', e.message); } }
  const token = db.token(), code = api().newCode(); const days = +setting().expireDays || 7;
  const contact = { name: data.name, telegram: [data.username ? '@' + data.username : '', data.phone].filter(Boolean).join(' · ').slice(0, 80), city: data.city };
  const intake = { from: 'telegram', tgId: String(r.tg_id), username: data.username || '', phone: data.phone, ielts: data.ielts === 'yes', ieltsScore: data.ielts === 'yes' ? data.score : null, certificate: !!cert, speaking: data.speak };
  const c = await db.pool.connect(); let inv = null;
  try {
    await c.query('BEGIN');
    const mine = (await c.query(`SELECT * FROM hire_tg WHERE tg_id = $1 FOR UPDATE`, [r.tg_id])).rows[0];
    if (mine && !mine.invite_id) { // two taps on the last button make one registration
      inv = (await c.query(`INSERT INTO hire_invites (label, token_hash, code_hash, expires_at, opened_at) VALUES ($1, $2, $3, now() + make_interval(days => $4), NULL) RETURNING id, expires_at`,
        [('Telegram: ' + data.name).slice(0, 80), sha(token), api().hashCode(code), days])).rows[0];
      const app = (await c.query(`INSERT INTO hire_apps (invite_id, contact, intake) VALUES ($1, $2::jsonb, $3::jsonb) RETURNING id`, [inv.id, JSON.stringify(contact), JSON.stringify(intake)])).rows[0];
      if (cert) await c.query(`INSERT INTO hire_files (app_id, name, mime, data) VALUES ($1, $2, $3, $4)`, [app.id, cert.name, cert.mime, cert.buf]);
      await c.query(`UPDATE hire_tg SET step = 'done', data = $2::jsonb, invite_id = $3, updated_at = now() WHERE tg_id = $1`, [r.tg_id, JSON.stringify({ ...data, cert: undefined, links: 1 }), inv.id]);
    }
    await c.query('COMMIT');
  } catch (e) { await c.query('ROLLBACK').catch(() => {}); throw e; } finally { c.release(); }
  if (!inv) return;
  return say(chatId, (data.cert && !cert ? 'I could not read the certificate file, so it was not saved. You can show it at the interview.\n\n' : '') + linkText(token, code, inv.expires_at, false));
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
    d.phone = '+' + digits; await move(r.tg_id, 'city', d); return ask(chatId, 'city');
  }
  if (r.step === 'city') {
    if (text.length < 2 || text.length > 120) return ask(chatId, 'city', 'Please write the city and the country.');
    d.city = text; await move(r.tg_id, 'ielts', d); return ask(chatId, 'ielts');
  }
  if (r.step === 'ielts') {
    const v = /^y(es)?$/i.test(text) ? 'yes' : /^no?$/i.test(text) ? 'no' : '';
    if (!v) return ask(chatId, 'ielts', 'Please tap Yes or No.');
    d.ielts = v; await move(r.tg_id, v === 'yes' ? 'score' : 'speak', d); return ask(chatId, v === 'yes' ? 'score' : 'speak', v === 'no' ? 'No problem, IELTS is not required.' : '');
  }
  if (r.step === 'score') {
    const n = Number(text.replace(',', '.'));
    if (!(n >= 1 && n <= 9) || (n * 2) % 1 !== 0) return ask(chatId, 'score', 'IELTS band scores go from 1 to 9 in half steps.');
    d.score = n; await move(r.tg_id, 'cert', d); return ask(chatId, 'cert');
  }
  if (r.step === 'cert') {
    if (!/^skip$/i.test(text)) {
      const doc = m && m.document, photo = m && m.photo && m.photo[m.photo.length - 1];
      const mime = doc ? String(doc.mime_type || '').toLowerCase() : photo ? 'image/jpeg' : '';
      if (!['application/pdf', 'image/jpeg', 'image/png'].includes(mime)) return ask(chatId, 'cert', 'Please send the certificate as a PDF or a photo, or tap Skip.');
      if (((doc || photo).file_size || 0) > 10 * 1024 * 1024) return ask(chatId, 'cert', 'That file is too big (the limit is 10 MB).');
      d.cert = { id: (doc || photo).file_id, mime, name: String((doc && doc.file_name) || 'ielts-certificate.jpg').replace(/[^\w. -]/g, '_').slice(0, 80) };
    }
    await move(r.tg_id, 'speak', d); return ask(chatId, 'speak', d.cert ? 'Got it, thank you.' : '');
  }
  if (r.step === 'speak') {
    const n = parseInt(text, 10);
    if (!(n >= 1 && n <= 10)) return ask(chatId, 'speak', 'Please tap a number from 1 to 10.');
    d.speak = n; await move(r.tg_id, 'speak', d); return finish(r, chatId, d);
  }
}

// a private message to the bot. True when it belonged to a registration (and is then not kept as a chat message).
async function privateMessage(m, me) {
  if (!m.from || m.from.is_bot) return false;
  const text = m.text || '';
  if (START.test(text)) { await begin(m); return true; }
  if (/^\//.test(text) && !/^\/cancel\b/.test(text)) return false; // the bot's other commands
  const r = await row(m.from.id); if (!r) return false;
  if (r.step === 'done') { // a candidate writing to the bot afterwards: say once what it can do, and leave staff alone
    if (bot().isStaff(me) || /^\/cancel\b/.test(text)) return false;
    await say(m.chat.id, 'I am a bot and cannot answer questions here. Your link to the test is in my message above. If you lost it, send /start job and I will make a new one.');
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
  await say(m.chat.id, `Hello! Are you here to apply for the <b>${esc(setting().title || 'Dispatcher / Fleet Support')}</b> job? Tap the button to start. It takes about 2 minutes, then you get your link to the test.`, [[['Apply for the job', 'hj:begin']]]);
  return true;
}

// from the website: a line to a candidate who came through the bot. False when there is no chat to write to.
async function tell(appId, html) {
  if (!bot().on()) return false;
  const r = (await q(`SELECT t.chat_id FROM hire_tg t JOIN hire_apps a ON a.invite_id = t.invite_id WHERE a.id = $1`, [appId])).rows[0];
  if (!r) return false;
  try { await say(r.chat_id, html); return true; } catch (e) { console.error('hire tell', e.message); return false; }
}
// the link the recruiter shares, once the bot knows its own name
const shareLink = () => (bot().on() && bot().state.me && bot().state.me.username && site() ? `https://t.me/${bot().state.me.username}?start=job` : '');

module.exports = { privateMessage, onButton, plainStart, tell, shareLink, open, site };
