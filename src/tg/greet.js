// The welcome when a driver joins their own Dispatch group: a greeting and a few lines from their profile. It goes
// out once per driver, in every mode (Watch too: it answers the join), unless it is switched off or the bot is paused.
// Only plain facts are shown, because the driver and the whole group read it: never notes, scores, phone or papers.
// Who is the driver: the account already set as the driver, or a newcomer with the driver's name. Anyone else is not
// greeted; the recruiter is asked, and the greeting goes out as soon as the driver's account is known.
const db = require('../db');
const { q } = db;
const bot = () => require('./bot');
const on = () => (db.settings.tg || {}).greet !== false;
const BANK = `Here is your accounting group.

Please send us:
• Name on the bank account
• Routing Number
• Account Number

For tax purposes, we need to know the name on the account.
• If it is a Business account: we need the IRS document showing the EIN number AND the SSN of the beneficiary/owner/officer of that EIN.
• If it is a Personal account: we need a picture of the SSN card, to issue the 1099 at the closing date of tax return filings.`;
// The Accounting group: when the driver is in it, the bot asks for the bank details, once per driver (Telegram → Autopilot has the switch and the text)
const bankOn = () => (db.settings.tg || {}).bankAsk !== false;
const bankText = () => String((db.settings.tg || {}).bankText || '').trim() || BANK;
const isOn = (kind) => (kind === 'dispatch' ? on() : kind === 'accounting' ? bankOn() : false);
const DAYS = 3; // a driver recognized later than this after joining is not welcomed any more
const TEAM_WORD = /dispatch|\beld\b|account|safety|fleet|support|recruit|update|manager|office/i;
const words = (s) => bot().latin(s).split(/[^\p{L}]+/u).filter((w) => w.length > 2);

function sameName(driver, person) {
  if (TEAM_WORD.test(person || '')) return false;
  const d = words(driver), p = new Set(words(person));
  return !!d.length && (p.has(d[0]) || p.has(d[d.length - 1]));
}
// The driver's own words from the Indeed chat: only short ones, and never with a phone number, an email, a link or money in it
// (a wrong answer sometimes lands in a field, for example a phone number under "CDL and record"). A plain "no" says nothing here.
function plain(v) {
  const s = (typeof v === 'string' ? v : '').replace(/\s+/g, ' ').trim().replace(/[.,;\s]+$/, '');
  if (!s || s.length > 90 || /@|\$|https?:|www\.|t\.me/i.test(s) || s.replace(/\D/g, '').length >= 7 || /^(no|none|nope|nah|n\/a|unknown|unclear|not sure|yes|ok)\b/i.test(s)) return '';
  return s;
}
// The last two jobs from the Indeed profile text: "Relevant Work Experience · Title · Company, 2024 - 2026 · Title · Company, 2023 - 2024 · Education · …"
function jobs(text) {
  const seg = String(text || '').split(/\s*·\s*/).map((x) => x.trim()).filter(Boolean);
  const from = seg.findIndex((x) => /work experience$/i.test(x)); if (from < 0) return [];
  const out = []; let title = '';
  for (const x of seg.slice(from + 1)) {
    if (/^(education|licenses?|certifications?|skills|languages|assessments|awards|military|links|groups|additional|preview)\b/i.test(x) && !/\d{4}/.test(x)) break;
    const m = x.match(/^(.+?),?\s+((?:[a-z]{3,9}\.? )?\d{4}(?:\s*(?:-|–|to)\s*(?:(?:[a-z]{3,9}\.? )?\d{4}|present|current|now))?)$/i);
    if (m && title) { const line = `${title}, ${m[1].replace(/,$/, '')} (${m[2]})`; if (line.length <= 110 && !/@|\d{7}/.test(line)) out.push(line); title = ''; }
    else title = m ? '' : x;
  }
  return out.slice(0, 2);
}
// A few facts, only the ones we have
function profileLines(d, today) {
  const n = (x, w) => `${+x} ${w}${+x === 1 ? '' : 's'}`;
  const kind = d.mode === 'Owner-operators' ? 'Owner-operator' : d.mode ? 'Company driver' : '';
  const exp = +d.exp_years > 0 ? `${n(d.exp_years, 'year')} with a CDL-A` : '';
  const a = d.answers && typeof d.answers === 'object' ? d.answers : {}; const say = (label, v) => (plain(v) ? `${label}: ${plain(v)}` : '');
  const classA = !exp && /^(class )?a\b|class a\b|cdl[- ]?a\b/i.test(plain(a.cdl)); // with the years it is said already
  const license = [classA ? 'Class A CDL' : '', d.license_state ? `${classA ? '' : 'CDL '}from ${d.license_state}` : ''].filter(Boolean).join(' ');
  const own = d.mode === 'Owner-operators' ? [d.truck_year, d.truck_model].filter(Boolean).join(' ') : '';
  const day = (x) => new Date(x + 'T12:00:00Z').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
  return [[kind, exp].filter(Boolean).join(', '), d.location ? `From ${d.location}` : '', license, say('Endorsements', a.endorsements),
    ...jobs(d.profile_summary).map((x, i) => `${i ? 'Before that' : 'Last job'}: ${x}`), say('Has hauled', a.freight),
    d.relay_before === true ? 'Has run Amazon Relay before' : d.relay_before === false ? 'New to Amazon Relay' : '', d.source === 'Indeed' ? say('Job', d.job) : '', say('Looking for', a.lookingFor), d.unit ? `Truck ${d.unit}${d.details ? ` (${d.details})` : ''}` : own ? `Own truck: ${own}` : '',
    d.arrive && !d.arrived_on && d.arrive >= today ? `Starts ${day(d.arrive)}` : !d.arrive && !d.arrived_on ? say('Can start', a.availability) : '',
    +d.weeks_out > 0 ? `${n(d.weeks_out, 'week')} on the road${+d.days_home > 0 ? `, then ${n(d.days_home, 'day')} home` : ''}` : say('Home time', a.homeTimeWanted),
    d.company ? `Company: ${d.company}` : '', d.owner_name ? `Recruiter: ${d.owner_name}` : ''].filter(Boolean);
}
async function text(driverId, person) {
  const B = bot();
  const d = (await q(`SELECT d.name, d.mode, d.status, d.location, d.exp_years, d.truck_year, d.truck_model, d.weeks_out, d.days_home, d.answers, d.profile_summary, d.relay_before, d.license_state, d.job, d.source, u.name owner_name, co.name company, t.unit, t.details,
      to_char(o.expected_arrival, 'YYYY-MM-DD') arrive, o.arrived_on, c.mode bot_mode, (now() AT TIME ZONE $2)::date::text today
    FROM drivers d LEFT JOIN users u ON u.id = d.owner_id AND u.active LEFT JOIN companies co ON co.id = d.company_id LEFT JOIN trucks t ON t.driver_id = d.id
    LEFT JOIN onboarding o ON o.driver_id = d.id LEFT JOIN onb_cases c ON c.driver_id = d.id WHERE d.id = $1 LIMIT 1`, [driverId, db.settings.tz])).rows[0];
  const lines = profileLines(d, d.today), answers = d.status !== 'Hired' && ['assist', 'run'].includes(d.bot_mode);
  const first = person && person.username ? '@' + B.esc(person.username) : person ? `<a href="tg://user?id=${person.tg_id}">${B.esc(d.name.split(/\s+/)[0])}</a>` : `<b>${B.esc(d.name.split(/\s+/)[0])}</b>`;
  return `👋 Welcome, ${first}! This is your group with our team. Write here any time you need something${answers ? ': I answer what I know and get the team for the rest' : ''}.`
    + `\n\n🚚 <b>${B.esc(d.name)}</b>${lines.map((l) => `\n• ${B.esc(l)}`).join('')}${lines.length ? '\n\nIs something here not right? Tell us here.' : ''}`;
}
// Someone came into a group (a message in that chat is being handled)
async function joined(chat, p) {
  await q(`INSERT INTO tg_joins (chat_id, tg_id) VALUES ($1, $2) ON CONFLICT (chat_id, tg_id) DO UPDATE SET at = now(), asked = tg_joins.asked AND tg_joins.at > now() - interval '2 minutes'`, [chat.chat_id, p.tg_id]);
  await settle(chat.chat_id, p.tg_id);
}
async function settle(chatId, tgId) {
  const B = bot();
  const r = (await q(`SELECT c.kind, c.driver_id, c.linked_at > now() - interval '30 days' AS fresh, d.name, d.status, d.owner_id, j.asked, p.tg_id::text tg_id, p.name pname, p.username, p.role, p.user_id, p.driver_id pdriver,
      (SELECT count(*)::int FROM tg_members m WHERE m.tg_id = p.tg_id) groups,
      EXISTS (SELECT 1 FROM tg_messages m WHERE m.chat_id = c.chat_id AND m.from_id = p.tg_id AND m.at < j.at - interval '1 minute') wrote,
      CASE WHEN c.kind = 'accounting' THEN EXISTS (SELECT 1 FROM tg_bank_asked g WHERE g.driver_id = d.id)
        OR EXISTS (SELECT 1 FROM checklist k WHERE k.driver_id = d.id AND k.label = 'Bank details taken by accounting' AND k.done)
        OR EXISTS (SELECT 1 FROM tg_messages b WHERE b.chat_id = c.chat_id AND b.text ~* 'routing')
        ELSE EXISTS (SELECT 1 FROM tg_greeted g WHERE g.driver_id = d.id) END done, EXISTS (SELECT 1 FROM tg_not_driver n WHERE n.driver_id = d.id AND n.tg_id = p.tg_id) ruled,
      EXISTS (SELECT 1 FROM tg_people x WHERE x.role = 'driver' AND x.driver_id = d.id AND x.tg_id <> p.tg_id) other
    FROM tg_joins j JOIN tg_chats c ON c.chat_id = j.chat_id AND c.active JOIN drivers d ON d.id = c.driver_id AND d.left_on IS NULL JOIN tg_people p ON p.tg_id = j.tg_id
    WHERE j.chat_id = $1 AND j.tg_id = $2 AND j.at > now() - make_interval(days => $3)`, [chatId, tgId, DAYS])).rows[0];
  if (!r || !isOn(r.kind) && r.kind !== 'dispatch' || !['dispatch', 'accounting'].includes(r.kind) || r.done || r.ruled || r.wrote || (r.status === 'Hired' && !r.fresh)) return false;
  let driver = r.role === 'driver' && r.pdriver === r.driver_id;
  if (!driver) {
    if (r.user_id || r.role || r.other || r.groups >= require('./whois').TEAM_GROUPS) return false; // our team, somebody else's driver, or the driver is another account
    if (sameName(r.name, r.pname)) { await q(`UPDATE tg_people SET role = 'driver', driver_id = $2 WHERE tg_id = $1 AND role IS NULL`, [r.tg_id, r.driver_id]); driver = true; }
    else if (isOn(r.kind) && !r.asked && !TEAM_WORD.test(r.pname || '')) {
      await q(`UPDATE tg_joins SET asked = true WHERE chat_id = $1 AND tg_id = $2`, [chatId, tgId]);
      const to = r.owner_id ? [r.owner_id] : (await q(`SELECT id FROM users WHERE active AND role = 'admin'`)).rows.map((u) => u.id);
      for (const id of to) await db.notify(db.pool, id, 'tg', `${r.pname || 'Someone'} joined ${r.name}'s ${r.kind === 'accounting' ? 'accounting ' : ''}group. Is this the driver? Pick it on the driver's page, and the bot ${r.kind === 'accounting' ? 'asks for the bank details' : 'welcomes them'}.`, '#/driver/' + r.driver_id, { driverId: r.driver_id });
    }
  }
  if (!driver || !isOn(r.kind) || B.paused()) return false;
  if (r.kind === 'accounting') return askBank(chatId, r.driver_id);
  if (!(await q(`INSERT INTO tg_greeted (driver_id, chat_id) VALUES ($1, $2) ON CONFLICT DO NOTHING RETURNING driver_id`, [r.driver_id, chatId])).rows[0]) return false;
  const undo = () => q(`DELETE FROM tg_greeted WHERE driver_id = $1`, [r.driver_id]);
  try {
    const m = await B.inChat(chatId, async () => B.send(chatId, await text(r.driver_id, r))); // an answer to the join, so Watch does not hold it
    if (!m || !m.message_id) { await undo(); return false; }
  } catch (e) { await undo(); throw e; }
  await require('../lib').history(r.driver_id, 'Welcomed in the Telegram group', 'Bot', 'telegram').catch(() => {});
  return true;
}
// Once per driver. Plain text, as written in the settings.
async function askBank(chatId, driverId) {
  const B = bot();
  if (!(await q(`INSERT INTO tg_bank_asked (driver_id, chat_id) VALUES ($1, $2) ON CONFLICT DO NOTHING RETURNING driver_id`, [driverId, chatId])).rows[0]) return false;
  const undo = () => q(`DELETE FROM tg_bank_asked WHERE driver_id = $1`, [driverId]);
  try {
    const m = await B.inChat(chatId, async () => B.send(chatId, B.esc(bankText())));
    if (!m || !m.message_id) { await undo(); return false; }
  } catch (e) { await undo(); throw e; }
  await require('../lib').history(driverId, 'Asked for the bank details in the accounting group', 'Bot', 'telegram').catch(() => {});
  return true;
}
// The team often adds the driver first and the bot last, so the bot never sees the driver join. Telegram does not list a
// group's people, but it does say whether one known account is inside: asked for the driver's account, in new groups only.
async function inside(chatId) {
  const B = bot();
  const r = (await q(`SELECT p.tg_id::text tg_id FROM tg_chats c JOIN tg_people p ON p.driver_id = c.driver_id AND p.role = 'driver'
    WHERE c.chat_id = $1 AND c.active AND c.kind = 'accounting' AND c.bank_wait AND NOT EXISTS (SELECT 1 FROM tg_joins j WHERE j.chat_id = c.chat_id AND j.tg_id = p.tg_id)
    ORDER BY p.seen_at DESC NULLS LAST LIMIT 1`, [chatId])).rows[0];
  if (!r) return;
  const cm = await B.call('getChatMember', { chat_id: chatId, user_id: +r.tg_id }).catch(() => null);
  if (!cm || !['member', 'restricted', 'administrator', 'creator'].includes(cm.status) || (cm.status === 'restricted' && cm.is_member === false)) return;
  await joined({ chat_id: chatId }, r);
}
// A group just became a driver's Accounting group. A group the bot was already in for a day is an old one: left alone.
async function linked(chatId) {
  await q(`UPDATE tg_chats SET bank_wait = (kind = 'accounting' AND created_at > now() - interval '1 day') WHERE chat_id = $1`, [chatId]);
  if (bot().state.me && bankOn() && !bot().paused()) await inside(chatId);
}
// Joined a while ago and only now known as the driver (picked on the website, or recognized from what they wrote)
async function tick() {
  if (!bot().state.me || bot().paused()) return;
  if (bankOn()) {
    for (const c of (await q(`SELECT chat_id FROM tg_chats c WHERE active AND kind = 'accounting' AND bank_wait AND linked_at > now() - make_interval(days => $1) AND NOT EXISTS (SELECT 1 FROM tg_bank_asked b WHERE b.driver_id = c.driver_id)`, [DAYS])).rows)
      await inside(c.chat_id).catch((e) => console.error('tg bank', e.message));
    for (const j of (await q(`SELECT j.chat_id, j.tg_id FROM tg_joins j JOIN tg_chats c ON c.chat_id = j.chat_id AND c.active AND c.kind = 'accounting' JOIN tg_people p ON p.tg_id = j.tg_id AND p.user_id IS NULL AND (p.role IS NULL OR p.driver_id = c.driver_id)
      WHERE j.at > now() - make_interval(days => $1) AND NOT EXISTS (SELECT 1 FROM tg_bank_asked b WHERE b.driver_id = c.driver_id)`, [DAYS])).rows)
      await settle(j.chat_id, j.tg_id).catch((e) => console.error('tg bank', e.message));
  }
  if (!on()) return;
  for (const j of (await q(`SELECT j.chat_id, j.tg_id FROM tg_joins j JOIN tg_chats c ON c.chat_id = j.chat_id AND c.active AND c.kind = 'dispatch' JOIN tg_people p ON p.tg_id = j.tg_id AND p.user_id IS NULL AND (p.role IS NULL OR p.driver_id = c.driver_id)
    WHERE j.at > now() - make_interval(days => $1) AND NOT EXISTS (SELECT 1 FROM tg_greeted g WHERE g.driver_id = c.driver_id)`, [DAYS])).rows)
    await settle(j.chat_id, j.tg_id).catch((e) => console.error('tg greet', e.message));
}
function start() { const run = require('../solo')(tick); setInterval(() => run().catch((e) => console.error('tg greet', e.message)), +process.env.TG_GREET_MS || 60000); }
module.exports = { start, tick, joined, linked, bankText, BANK, text, sameName, profileLines, jobs, plain };
