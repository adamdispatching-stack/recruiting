// Which Telegram account is the driver's. The people in a driver's groups who are not on our team
// (not a website user, not marked team, dispatcher, ELD or accounting) are the candidates; someone set on the
// website as "not the driver" of this driver is never linked to them again by the bot's own guesses.
const { q } = require('../db');

const AUTO = '%@no-login.fleethire'; // the accounts of accounts.js
const TEAM_GROUPS = 5; // a driver is in one to three groups; someone in this many is almost surely our team

// For each driver id: { linked: [person], people: [person] }, people sorted: linked first, then who wrote most recently.
async function candidates(driverIds) {
  const ids = [...new Set(driverIds.map(Number).filter(Boolean))]; const out = {};
  for (const id of ids) out[id] = { linked: [], people: [], team: [] };
  if (!ids.length) return out;
  const chats = (await q(`SELECT chat_id, driver_id FROM tg_chats WHERE driver_id = ANY($1::int[]) AND active`, [ids])).rows;
  if (!chats.length) return out;
  const chatIds = chats.map((c) => String(c.chat_id)); const driverOf = Object.fromEntries(chats.map((c) => [String(c.chat_id), c.driver_id]));
  const members = (await q(`SELECT chat_id, tg_id FROM tg_members WHERE chat_id = ANY($1::bigint[])`, [chatIds])).rows;
  const wrote = (await q(`SELECT DISTINCT ON (chat_id, from_id) chat_id, from_id, text, media, at, is_bot FROM tg_messages WHERE chat_id = ANY($1::bigint[]) AND from_id IS NOT NULL ORDER BY chat_id, from_id, at DESC`, [chatIds])).rows;
  const counts = (await q(`SELECT chat_id, from_id, count(*)::int n FROM tg_messages WHERE chat_id = ANY($1::bigint[]) AND from_id IS NOT NULL GROUP BY chat_id, from_id`, [chatIds])).rows;
  const bots = new Set(wrote.filter((w) => w.is_bot).map((w) => String(w.from_id)));
  // driver id -> tg id -> { last, n }
  const seen = {};
  const at = (chat, tg) => { const d = driverOf[String(chat)]; seen[d] = seen[d] || {}; return (seen[d][String(tg)] = seen[d][String(tg)] || { last: null, n: 0 }); };
  for (const m of members) at(m.chat_id, m.tg_id);
  for (const w of wrote) { const s = at(w.chat_id, w.from_id); if (!s.last || new Date(w.at) > new Date(s.last.at)) s.last = w; }
  for (const c of counts) at(c.chat_id, c.from_id).n += c.n;
  const tgIds = [...new Set(Object.values(seen).flatMap((x) => Object.keys(x)))].filter((t) => !bots.has(t));
  if (!tgIds.length) return out;
  const tgNums = tgIds.map(Number);
  const people = (await q(`SELECT tg_id::text tg_id, name, username, role, driver_id, user_id, team_dismissed_at, EXISTS (SELECT 1 FROM users u WHERE u.id = user_id AND u.email LIKE $2) auto FROM tg_people WHERE tg_id::text = ANY($1::text[])`, [tgIds, AUTO])).rows;
  const otherIds = [...new Set(people.map((p) => p.driver_id).filter(Boolean))];
  const dn = otherIds.length ? Object.fromEntries((await q(`SELECT id, name FROM drivers WHERE id = ANY($1::int[])`, [otherIds])).rows.map((x) => [x.id, x.name])) : {};
  for (const p of people) p.driver_name = dn[p.driver_id] || null;
  const groupsOf = Object.fromEntries((await q(`SELECT tg_id::text tg_id, count(*)::int n FROM tg_members WHERE tg_id = ANY($1::bigint[]) GROUP BY tg_id`, [tgNums])).rows.map((x) => [x.tg_id, x.n]));
  for (const p of people) p.groups = groupsOf[p.tg_id] || 0;
  const nots = new Set((await q(`SELECT driver_id, tg_id::text tg_id FROM tg_not_driver WHERE driver_id = ANY($1::int[])`, [ids])).rows.map((x) => x.driver_id + ':' + x.tg_id));
  const came = new Set((await q(`SELECT chat_id, tg_id::text tg_id FROM tg_joins WHERE chat_id = ANY($1::bigint[]) AND at > now() - interval '3 days'`, [chatIds])).rows.map((x) => driverOf[String(x.chat_id)] + ':' + x.tg_id));
  for (const p of people) {
    if (p.user_id || (p.role && p.role !== 'driver')) { // our team, dispatchers, ELD, accounting: listed apart, because the bot can take the driver for one of them
      for (const d of ids) if (seen[d] && seen[d][p.tg_id]) out[d].team.push({ tgId: p.tg_id, name: p.name || 'No name', username: p.username || null, role: p.user_id && !(p.auto && p.role === 'dispatch') ? 'staff' : p.role, // an account the bot made by itself, nobody can sign in with it: may be a wrong guess
        messages: seen[d][p.tg_id].n });
      continue;
    }
    for (const d of ids) {
      const s = seen[d] && seen[d][p.tg_id]; if (!s) continue;
      const last = s.last ? { text: s.last.text || (s.last.media ? '[' + s.last.media + ']' : ''), at: s.last.at } : null;
      const x = { tgId: p.tg_id, name: p.name || 'No name', username: p.username || null, linked: p.role === 'driver' && p.driver_id === d,
        otherDriver: p.role === 'driver' && p.driver_id !== d ? { id: p.driver_id, name: p.driver_name } : null, notDriver: nots.has(d + ':' + p.tg_id),
        groups: p.groups, likelyTeam: p.groups >= TEAM_GROUPS && !p.team_dismissed_at, messages: s.n, joined: came.has(d + ':' + p.tg_id), last };
      out[d].people.push(x); if (x.linked) out[d].linked.push(x);
    }
  }
  for (const d of ids) out[d].team.sort((a, b) => a.name.localeCompare(b.name));
  for (const d of ids) out[d].people.sort((a, b) => (b.linked - a.linked) || (a.likelyTeam - b.likelyTeam) || (a.notDriver - b.notDriver) || (new Date(b.last ? b.last.at : 0) - new Date(a.last ? a.last.at : 0)));
  return out;
}

// "Who is the driver?" is asked only when nobody is linked, about people who wrote or just joined, and were not ruled out.
function toAsk(c) {
  if (!c || c.linked.length) return [];
  return c.people.filter((p) => (p.messages || p.joined) && !p.notDriver && !p.otherDriver && !p.likelyTeam).slice(0, 3);
}

// The website's answer. 'driver': this account is the driver's (anyone else linked to this driver is unlinked and
// ruled out). 'not': this account is not the driver's.
async function answer(driverId, tgId, is) {
  tgId = String(tgId);
  if (is === 'driver') {
    const before = (await q(`SELECT tg_id::text tg_id FROM tg_people WHERE role = 'driver' AND driver_id = $1 AND tg_id <> $2`, [driverId, tgId])).rows;
    for (const b of before) await q(`INSERT INTO tg_not_driver (driver_id, tg_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`, [driverId, b.tg_id]);
    await q(`UPDATE tg_people SET role = NULL, driver_id = NULL WHERE role = 'driver' AND driver_id = $1 AND tg_id <> $2`, [driverId, tgId]);
    // the bot had taken him for a dispatcher and made him an account (without a login): that account is closed
    await q(`WITH u AS (UPDATE users SET active = false WHERE email LIKE $2 AND id = (SELECT user_id FROM tg_people WHERE tg_id = $1) RETURNING id) UPDATE tg_people SET user_id = NULL WHERE tg_id = $1 AND user_id IN (SELECT id FROM u)`, [tgId, AUTO]);
    await q(`UPDATE tg_people SET role = 'driver', driver_id = $2 WHERE tg_id = $1`, [tgId, driverId]);
    await q(`DELETE FROM tg_not_driver WHERE driver_id = $1 AND tg_id = $2`, [driverId, tgId]);
    return before.length;
  }
  await q(`INSERT INTO tg_not_driver (driver_id, tg_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`, [driverId, tgId]);
  await q(`UPDATE tg_people SET role = NULL, driver_id = NULL WHERE tg_id = $1 AND role = 'driver' AND driver_id = $2`, [tgId, driverId]);
  return 0;
}

const ruledOut = async (driverId, tgId) => !!(await q(`SELECT 1 FROM tg_not_driver WHERE driver_id = $1 AND tg_id = $2`, [driverId, String(tgId)])).rows[0];

// People the bot has not placed who are in many groups: probably our team (People tab, for an admin to confirm)
async function likelyTeam() {
  return (await q(`SELECT p.tg_id::text tg_id, p.name, p.username, p.role, d.name driver, x.groups FROM tg_people p
    JOIN (SELECT tg_id, count(*)::int groups FROM tg_members GROUP BY tg_id) x ON x.tg_id = p.tg_id LEFT JOIN drivers d ON d.id = p.driver_id
    WHERE p.user_id IS NULL AND (p.role IS NULL OR p.role = 'driver') AND p.team_dismissed_at IS NULL AND x.groups >= $1 ORDER BY x.groups DESC LIMIT 30`, [TEAM_GROUPS])).rows;
}

// Telegram never gives a bot the list of a group's people, only its admins and how many are inside. Both are asked when
// the driver is not known yet (at most once in 2 minutes per group). Returns how many people are in the groups and how many the bot knows.
const looked = new Map();
async function look(driverId) {
  const B = require('./bot'); const groups = (await q(`SELECT chat_id::text chat_id, kind FROM tg_chats WHERE driver_id = $1 AND active ORDER BY kind = 'dispatch' DESC, linked_at DESC NULLS LAST`, [driverId])).rows;
  if (!B.state.me) return [];
  const soon = (p) => Promise.race([p, new Promise((r) => setTimeout(r, 4000, null))]).catch(() => null);
  return Promise.all(groups.map(async (g) => {
    let s = looked.get(g.chat_id);
    if (!s || Date.now() - s.at > 120000) {
      const [admins, count] = await Promise.all([soon(B.call('getChatAdministrators', { chat_id: g.chat_id })), soon(B.call('getChatMemberCount', { chat_id: g.chat_id }))]);
      for (const a of Array.isArray(admins) ? admins : []) {
        const u = a.user; if (!u || u.is_bot || a.is_anonymous) continue;
        await q(`INSERT INTO tg_people (tg_id, name, username) VALUES ($1, $2, $3) ON CONFLICT (tg_id) DO UPDATE SET name = $2, username = $3`, [u.id, [u.first_name, u.last_name].filter(Boolean).join(' ') || 'No name', u.username || null]);
        await q(`INSERT INTO tg_members (chat_id, tg_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`, [g.chat_id, u.id]);
      }
      s = { at: Date.now(), people: count ? Math.max(0, count - 1) : null }; looked.set(g.chat_id, s); // without the bot itself
      if (looked.size > 2000) looked.delete(looked.keys().next().value);
    }
    const known = (await q(`SELECT count(*)::int n FROM tg_members WHERE chat_id = $1`, [g.chat_id])).rows[0].n;
    return { kind: g.kind, people: s.people, known };
  }));
}
// "Ask in the group": one tap by the driver tells the bot which account is his
async function askInGroup(driverId, by) {
  const B = require('./bot');
  const g = (await q(`SELECT c.chat_id::text chat_id, d.name FROM tg_chats c JOIN drivers d ON d.id = c.driver_id WHERE c.driver_id = $1 AND c.active ORDER BY c.kind = 'dispatch' DESC, c.linked_at DESC NULLS LAST LIMIT 1`, [driverId])).rows[0];
  if (!g) return null;
  return B.send(g.chat_id, `👋 ${B.esc(g.name.split(/\s+/)[0])}, please tap the button below, so I know which account is yours.`, { buttons: [[['🚚 I am the driver', `who:${driverId}`]]], human: true, by });
}
async function onButton(cq, who, chat) {
  const id = +cq.data.split(':')[1]; if (!chat || !who || chat.driver_id !== id) return 'This button is not for this group any more.';
  if (who.user_id || (who.role && who.role !== 'driver') || (who.role === 'driver' && who.driver_id !== id)) return 'This button is for the driver.';
  if (await ruledOut(id, who.tg_id)) return 'Our team set another account as the driver here. Ask your recruiter if that is wrong.';
  const B = require('./bot'), drop = () => B.dropButtons(cq.message.chat.id, cq.message.message_id);
  const cur = (await q(`SELECT tg_id::text tg_id FROM tg_people WHERE role = 'driver' AND driver_id = $1 LIMIT 1`, [id])).rows[0];
  if (cur && cur.tg_id !== String(who.tg_id)) { await drop(); return 'The driver is already known here. Ask your recruiter if that is wrong.'; }
  await answer(id, who.tg_id, 'driver'); await drop();
  await require('../lib').history(id, `Telegram: ${who.name} is the driver's account (tapped "I am the driver")`, 'Bot', 'telegram').catch(() => {});
  // his join was missed: he is welcomed now (or asked for the bank details), once, as if he had just come in
  await require('./greet').joined(chat, who).catch((e) => console.error('tg greet', e.message));
  return 'Thank you, got it ✓';
}

module.exports = { look, askInGroup, onButton, candidates, toAsk, answer, ruledOut, likelyTeam, TEAM_GROUPS };
