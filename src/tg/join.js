// A dispatcher makes his own website account by talking to the bot, in a private chat, the way job applicants
// register. The door is the invitation link from the Dispatcher training page: t.me/<bot>?start=team_<code>.
// Only that link opens the questions, so a stranger who writes to the bot gets nothing. The link stays the same for
// good (a link already shared keeps working), and the bot knows a dispatcher it already met in the driver groups by
// his Telegram profile: he is let in even from an old link, and not asked his name again. The bot asks the name and the email, makes the account (or gives a login to the
// account the bot had already made for him from the driver groups) and sends the address, email and password.
const db = require('../db');
const { q } = db;
const bot = () => require('./bot');
const { noLogin } = require('./accounts');
const esc = (s) => String(s === undefined || s === null ? '' : s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
const site = () => (process.env.PUBLIC_URL || (process.env.RAILWAY_PUBLIC_DOMAIN ? 'https://' + process.env.RAILWAY_PUBLIC_DOMAIN : '')).replace(/\/+$/, '');
const START = /^\s*\/start(?:@\w+)?\s+team(?:_([A-Za-z0-9_-]{1,60}))?\s*$/;
const EMAIL = /^[^\s@<>]{1,64}@[^\s@<>]{1,190}\.[a-z]{2,24}$/i;
const DAILY = 30; // new accounts a day, a brake
const code = () => String((db.settings.train || {}).joinCode || '');
// every code the link ever had: an older link still works
const codes = () => [code(), ...((db.settings.train || {}).joinOld || [])].filter(Boolean);
// the invitation link (a code is made the first time it is asked for)
async function link({ fresh = false } = {}) {
  let c = code();
  if (!c || fresh) { const old = c; c = db.token().replace(/[^A-Za-z0-9]/g, '').slice(0, 20); const cur = db.settings.train || {};
    await db.saveSetting('train', { ...cur, joinCode: c, joinOld: [...new Set([...(cur.joinOld || []), ...(old ? [old] : [])])].slice(-20) }); }
  const me = bot().state.me;
  return { code: c, bot: me ? me.username : null, link: me ? `https://t.me/${me.username}?start=team_${c}` : null };
}
const say = (chatId, html) => bot().send(chatId, html);
const row = async (tgId) => (await q(`SELECT * FROM train_join WHERE tg_id = $1`, [tgId])).rows[0];
const move = (tgId, step, data, userId = null) => q(`UPDATE train_join SET step = $2, data = $3::jsonb, user_id = coalesce($4, user_id), updated_at = now() WHERE tg_id = $1`, [tgId, step, JSON.stringify(data), userId]);
const userOf = async (person) => (person && person.user_id ? (await q(`SELECT id, email, name, role, active FROM users WHERE id = $1`, [person.user_id])).rows[0] : null);

async function begin(m, person) {
  const tgId = m.from.id, chatId = m.chat.id; const u = await userOf(person);
  if (u && !u.active) return say(chatId, 'Your account is switched off. Ask your manager.');
  if (u && !noLogin(u.email)) return say(chatId, `Hi ${esc(String(u.name || '').split(' ')[0] || 'there')}! You already have an account: <b>${esc(u.email)}</b>.\n${site() ? 'Open ' + site() + ' and sign in. ' : ''}Forgot the password? Ask your manager to set a new one.`);
  // a dispatcher the bot already knows from the driver groups: his name is known, only the email is asked
  if (u && u.role === 'dispatcher' && u.name) {
    await q(`INSERT INTO train_join (tg_id, chat_id, step, data) VALUES ($1, $2, 'email', $3::jsonb) ON CONFLICT (tg_id) DO UPDATE SET chat_id = $2, step = 'email', data = $3::jsonb, updated_at = now()`, [tgId, chatId, JSON.stringify({ name: u.name })]);
    return say(chatId, `Hello <b>${esc(u.name)}</b>! I know you from the driver groups. Let us make your login for the website.\n\nYour <b>email</b>? You will sign in with it.\n\n(Not ${esc(u.name)}? Send /cancel and tell your manager.)`);
  }
  await q(`INSERT INTO train_join (tg_id, chat_id, step, data) VALUES ($1, $2, 'name', '{}'::jsonb) ON CONFLICT (tg_id) DO UPDATE SET chat_id = $2, step = 'name', data = '{}'::jsonb, updated_at = now()`, [tgId, chatId]);
  return say(chatId, 'Hello! Let us make your dispatcher account for the website. Two quick questions.\n\nWhat is your <b>full name</b>?');
}

async function finish(r, m, person, data) {
  const chatId = m.chat.id;
  const today = +(await q(`SELECT count(*)::int n FROM train_join WHERE step = 'done' AND updated_at > now() - interval '1 day'`)).rows[0].n;
  if (today >= DAILY) return say(chatId, 'Too many accounts were made today. Please try again tomorrow.');
  const u = await userOf(person); const pw = db.token().replace(/[^A-Za-z0-9]/g, '').slice(0, 12); let id;
  try {
    if (u && noLogin(u.email) && u.role === 'dispatcher') { // the account the bot made from the driver groups: it gets its login
      id = u.id; await q(`UPDATE users SET email = $2, name = $3, pass_hash = $4 WHERE id = $1`, [id, data.email, data.name, db.hashPassword(pw)]);
    } else id = (await q(`INSERT INTO users (email, name, pass_hash, role) VALUES ($1, $2, $3, 'dispatcher') RETURNING id`, [data.email, data.name, db.hashPassword(pw)])).rows[0].id;
  } catch (e) {
    if (e.code === '23505') { await move(r.tg_id, 'email', { name: data.name }); return say(chatId, 'This email already has an account. Send another <b>email</b>, or ask your manager.'); }
    throw e;
  }
  await q(`UPDATE tg_people SET user_id = $2 WHERE tg_id = $1`, [r.tg_id, id]);
  await move(r.tg_id, 'done', { name: data.name }, id);
  await say(chatId, `✅ Your account is ready.\n\n${site() ? `Website: ${site()}\n` : ''}Email: <b>${esc(data.email)}</b>\nPassword: <code>${esc(pw)}</code>\n\n`
    + 'Sign in on your phone. You land on your profile: do the <b>daily training</b> there (about 25 minutes), and add what you know to the knowledge base.\n\n'
    + 'Change the password under Settings after you sign in, then delete this message. I will remind you here when the training is waiting.');
  await bot().log('fact', `${data.name} made a dispatcher account through the bot`, {}).catch(() => {});
  for (const a of (await q(`SELECT id FROM users WHERE active AND role = 'admin'`)).rows)
    await db.notify(db.pool, a.id, 'tg', `${data.name} made a dispatcher account through the bot (${data.email}). If this is wrong, remove the access on the Team page.`, '#/team/' + id).catch(() => {});
}

// a private message to the bot: true when it belonged to the sign-up (then it is not kept in the chat history)
async function privateMessage(m, person) {
  if (!m.from || !m.text) return false;
  const st = START.exec(m.text);
  if (st) {
    // the right code, or someone the bot knows from the driver groups by his Telegram profile
    const known = person && (person.user_id || person.role === 'staff');
    if (!known && !(st[1] && codes().includes(st[1]))) { await say(m.chat.id, 'This link is not complete. Ask your manager for the dispatcher link and open it again.'); return true; }
    await begin(m, person); return true;
  }
  const r = await row(m.from.id);
  if (!r || r.step === 'done' || new Date(r.updated_at) < new Date(Date.now() - 24 * 3600e3)) return false;
  if (/^\//.test(m.text)) { // any command leaves the sign-up
    if (/^\/cancel/.test(m.text)) { await q(`DELETE FROM train_join WHERE tg_id = $1`, [r.tg_id]); await say(m.chat.id, 'Stopped. Open the invitation link again when you are ready.'); return true; }
    return false;
  }
  const text = m.text.replace(/\s+/g, ' ').trim();
  if (r.step === 'name') {
    if (text.length < 3 || text.length > 80 || /[<>@]/.test(text) || !/\p{L}{2}/u.test(text)) { await say(m.chat.id, 'Please send your <b>full name</b>, for example: Dana Miller.'); return true; }
    await move(r.tg_id, 'email', { name: text });
    await say(m.chat.id, `Thank you, ${esc(text.split(' ')[0])}.\n\nYour <b>email</b>? You will sign in with it.`); return true;
  }
  if (r.step === 'email') {
    const email = text.toLowerCase();
    if (!EMAIL.test(email) || noLogin(email)) { await say(m.chat.id, 'That does not look like an email. Send it like this: name@example.com'); return true; }
    if ((await q(`SELECT 1 FROM users WHERE lower(email) = $1`, [email])).rows[0]) { await say(m.chat.id, 'This email already has an account. Send another <b>email</b>, or ask your manager.'); return true; }
    await finish(r, m, person, { name: (r.data || {}).name || 'Dispatcher', email }); return true;
  }
  return false;
}

module.exports = { privateMessage, link, site };
