// "Create group" on the driver's page. A bot cannot make a group itself, so the website opens the bot with a
// short-lived link (t.me/<bot>?start=grp_<code>), the bot shows Telegram's own "pick or create a group" button, and
// Telegram adds the bot to that group as an admin. The bot then names the group, connects it to the driver and hands
// over the invite link. Everything is said in the private chat; nothing is written in the group here.
const crypto = require('crypto');
const db = require('../db');
const { q } = db;
const bot = () => require('./bot');
const MINUTES = 30;
const HOLD = () => +process.env.TG_GRP_HOLD_MS || 20000;
const START = /^\s*\/start(?:@\w+)?\s+grp_([A-Za-z0-9_-]{8,50})\s*$/;
const KEY = (tgId) => 'grp:' + tgId;
const AGAIN = 'Press <b>Create group</b> on the driver\'s page again.';

// userId null: a link made to be shared. Whoever opens it only creates the group; no website account is tied to it.
async function makeLink(driverId, kind, userId) {
  const me = bot().state.me; if (!me) return null;
  const code = crypto.randomBytes(18).toString('base64url');
  await q(`INSERT INTO tg_links (code, driver_id, kind, user_id) VALUES ($1, $2, $3, $4)`, [code, driverId, kind, userId]);
  return `https://t.me/${me.username}?start=grp_${code}`;
}
const live = async (code) => (await q(`SELECT l.*, d.name, d.phones, u.active, u.name user_name FROM tg_links l JOIN drivers d ON d.id = l.driver_id LEFT JOIN users u ON u.id = l.user_id
  WHERE l.code = $1 AND l.used_at IS NULL AND l.created_at > now() - make_interval(mins => $2)`, [code, MINUTES])).rows[0];
const pending = async (tgId) => { const v = ((await q(`SELECT value FROM tg_state WHERE key = $1`, [KEY(tgId)])).rows[0] || {}).value; return v && Date.now() - v.at < MINUTES * 60000 ? v : null; };
const keep = (tgId, v) => q(`INSERT INTO tg_state (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = $2`, [KEY(tgId), JSON.stringify(v)]);

// the name a new group gets: the same way the team names them, so the title alone still says whose group it is
function titleFor(kind, name, phones) {
  const p = (phones || []).find((x) => /^\d{10}$/.test(x));
  return (kind === 'dispatch' ? `${name}${p ? ` +1 (${p.slice(0, 3)}) ${p.slice(3, 6)}-${p.slice(6)}` : ''}` : `${name} ${bot().KINDS[kind]}`).slice(0, 128);
}
// Telegram's button: only groups this person owns, or a new one; the bot goes in as an admin
function keyboard(req) {
  const none = { is_anonymous: false, can_manage_chat: true, can_delete_messages: false, can_manage_video_chats: false, can_restrict_members: false, can_promote_members: false, can_change_info: true, can_invite_users: true,
    can_post_stories: false, can_edit_stories: false, can_delete_stories: false, can_send_welcome_messages: false, can_pin_messages: true };
  return { resize_keyboard: true, one_time_keyboard: true, keyboard: [[{ text: '➕ Create the group', request_chat: { request_id: req, chat_is_channel: false, chat_is_created: true, request_title: true,
    user_administrator_rights: { ...none, can_promote_members: true }, bot_administrator_rights: none } }]] };
}
const DONE = { remove_keyboard: true };

// /start grp_CODE, in the private chat
async function privateMessage(m, who) {
  const s = START.exec(m.text || '');
  if (s) { await begin(m, s[1], who); return true; }
  if (m.chat_shared) { await picked(m, who); return true; }
  return false;
}
async function begin(m, code, who) {
  const L = await live(code);
  if (!L || (L.user_id && L.active === false) || !who) return bot().send(m.chat.id, `This link has expired. ${AGAIN}`);
  if (who.user_id && require('../lib').isGone(who.user_id)) return bot().send(m.chat.id, 'Your website account is switched off. Ask your manager.');
  if (who.role === 'driver') return bot().send(m.chat.id, 'Only our team can create driver groups.');
  // opened from his own signed-in page: this Telegram account is connected to the website too, like with /me
  let hello = '';
  if (!who.user_id && L.user_id) {
    await q(`UPDATE tg_people SET user_id = $2, role = 'staff' WHERE tg_id = $1`, [who.tg_id, L.user_id]);
    await bot().log('me', `${who.name} connected Telegram to the website (${L.user_name})`, { who });
    hello = `Your Telegram is now connected to the website as <b>${bot().esc(L.user_name)}</b>.\n\n`;
  }
  const req = crypto.randomInt(1, 2 ** 31 - 1);
  await keep(who.tg_id, { code, req, at: Date.now() });
  await bot().send(m.chat.id, `${hello}New ${bot().KINDS[L.kind]} group for <b>${bot().esc(L.name)}</b>\n\nTap <b>Create the group</b> below, then choose to create a new group. Any name is fine and you do not need to add anyone: I name it and give you the invite link.`, { keyboard: keyboard(req) });
}
// the group was picked (or just created) with the button
async function picked(m, who) {
  const c = m.chat_shared; const P = who && await pending(who.tg_id);
  if (!P || P.req !== c.request_id) return bot().send(m.chat.id, `This button has expired. ${AGAIN}`, { keyboard: DONE });
  await keep(who.tg_id, { ...P, chatId: String(c.chat_id), title: c.title || null });
  if (await finish(who, String(c.chat_id), c.title)) return;
  // Telegram tells us about the group before the bot is inside: it finishes when the bot is added. Still nothing after a moment: say what to do.
  const t = setTimeout(async () => {
    try {
      const now = await pending(who.tg_id); if (!now || now.code !== P.code || !(await live(P.code))) return;
      if (await finish(who, now.chatId, now.title)) return;
      await bot().send(m.chat.id, `I am not in that group yet. In the group: add <b>@${bot().esc(bot().state.me.username)}</b> and make me an admin. I connect it right after.`, { keyboard: DONE });
    } catch (e) { console.error('tg new group', e.message); }
  }, HOLD() / 4); if (t.unref) t.unref();
}
// The bot was added to a group by someone who is creating one right now: true = this file takes care of it
async function joined(chat, who) {
  const P = who && await pending(who.tg_id); if (!P) return false;
  if (P.chatId === String(chat.id)) await finish(who, P.chatId, chat.title);
  return true;
}
// true when this was settled, one way or the other; false when the bot cannot see the group yet
async function finish(who, chatId, title, moved = false) {
  const P = await pending(who.tg_id); const L = P && await live(P.code); if (!L) return true; // already finished
  const B = bot(); const say = (t, k = DONE) => B.send(who.tg_id, t, { keyboard: k });
  let me; try { me = await B.call('getChatMember', { chat_id: chatId, user_id: B.state.me.id }); }
  catch (e) { if (e.migrate && !moved) return finish(who, String(e.migrate), title, true); return false; }
  if (!['administrator', 'creator', 'member'].includes(me.status)) return false;
  await keep(who.tg_id, { ...P, settled: String(chatId) });
  const cur = (await q(`SELECT c.kind, c.driver_id, d.name FROM tg_chats c LEFT JOIN drivers d ON d.id = c.driver_id WHERE c.chat_id = $1 AND c.kind IS NOT NULL`, [chatId])).rows[0];
  if (cur) { await say(`That group is already ${cur.name ? `<b>${B.esc(cur.name)}</b>'s ${B.KINDS[cur.kind] || ''} group` : `a ${B.KINDS[cur.kind] || 'team'} group`}, so I changed nothing. Tap the button again and create a new one.`, keyboard(P.req)); return true; }
  const other = (await q(`SELECT title FROM tg_chats WHERE driver_id = $1 AND kind = $2 AND active AND chat_id <> $3`, [L.driver_id, L.kind, chatId])).rows[0];
  if (other) { await say(`<b>${B.esc(L.name)}</b> already has a ${B.KINDS[L.kind]} group: ${B.esc(other.title || 'a group')}. I changed nothing.`); return true; }
  if (!(await q(`UPDATE tg_links SET used_at = now() WHERE code = $1 AND used_at IS NULL RETURNING code`, [L.code])).rows[0]) return true;
  try {
    await q(`INSERT INTO tg_chats (chat_id, title) VALUES ($1, $2) ON CONFLICT (chat_id) DO UPDATE SET title = coalesce($2, tg_chats.title)`, [chatId, title || null]);
    // a new group (only its owner and the bot inside) gets its name; a group people already use keeps its own
    const count = await B.call('getChatMemberCount', { chat_id: chatId }).catch(() => null);
    let name = title || 'The group';
    if (count && count <= 2) {
      const want = titleFor(L.kind, L.name, L.phones);
      if (await B.call('setChatTitle', { chat_id: chatId, title: want }).then(() => true, () => false)) { name = want; await q(`UPDATE tg_chats SET title = $2 WHERE chat_id = $1`, [chatId, want]); }
    }
    await B.log('connect', `Created with the "Create group" button for ${L.name}`, { chatId, driverId: L.driver_id, who });
    await B.linkChat(chatId, L.kind, L.driver_id, L.user_id, who);
    const g = (await q(`SELECT invite_link, bot_admin FROM tg_chats WHERE chat_id = $1`, [chatId])).rows[0] || {};
    await say(`✅ <b>${B.esc(name)}</b> is ready and connected to ${B.esc(L.name)} on the website.\n\n${g.invite_link ? `${L.kind === 'dispatch' ? 'Send this link to the driver and your team' : 'Send this link to the people who belong in it'}:\n${B.esc(g.invite_link)}` : 'I could not make an invite link. Make me an admin of the group, or add the people yourself.'}${g.invite_link && !g.bot_admin ? '\n\nMake me an admin of the group, so I see every message.' : ''}`);
  } catch (e) { // not connected: the same link can be used again
    await q(`UPDATE tg_links SET used_at = NULL WHERE code = $1 AND NOT EXISTS (SELECT 1 FROM tg_chats WHERE chat_id = $2 AND driver_id = $3)`, [L.code, chatId, L.driver_id]).catch(() => {});
    console.error('tg new group', e.message); await say(`Something went wrong. ${AGAIN}`).catch(() => {});
  }
  return true;
}
// settled here, connected or refused: its title is not read on top of that
const settled = async (chat, who) => ((await pending(who.tg_id)) || {}).settled === String(chat.id);
module.exports = { settled, makeLink, privateMessage, joined, titleFor, HOLD };
