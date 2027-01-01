// Test: the bot connects a group from its title (name, phone, ELD/Accounting), and collects what the MVR and the drug test need.
// It starts the website itself (with /tmp/fresh.sh-style settings) pointed at the fakes.
//   node test/telegram.js
const http = require('http');
const { execSync } = require('child_process');
const BASE = 'http://localhost:3999';
const DB = 'postgresql://postgres@localhost:5433/recruiting_test?host=/tmp';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };

// ---------- fake Telegram ----------
const tg = { updates: [], nextUpdate: 1, sent: [], edits: [], answers: [], nextMsg: 1000, files: {} };
const BOT = { id: 999, is_bot: true, first_name: 'FleetHire', username: 'fleethire_test_bot' };
http.createServer((req, res) => {
  let body = ''; req.on('data', (c) => { body += c; });
  req.on('end', async () => {
    const out = (result) => { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ ok: true, result })); };
    let p; try { p = JSON.parse(body || '{}'); } catch (e) { // a file (multipart): keep the chat, the caption and the size
      p = { chat_id: (/name="chat_id"\r\n\r\n(-?\d+)/.exec(body) || [])[1], caption: (/name="caption"\r\n\r\n([^\r]*)/.exec(body) || [])[1], filename: (/filename="([^"]*)"/.exec(body) || [])[1], bytes: body.length }; }
    if (/send(Photo|Document)$/.test(req.url)) { (tg.files_sent = tg.files_sent || []).push({ method: req.url.split('/').pop(), ...p }); res.setHeader('content-type', 'application/json'); return res.end(JSON.stringify({ ok: true, result: { message_id: 7000 + tg.files_sent.length, date: 0, chat: { id: +p.chat_id } } })); }
    const fm = /^\/file\/bot[^/]+\/(.+)$/.exec(req.url); if (fm) { res.end(tg.files[fm[1]] || ''); return; }
    const method = req.url.split('/').pop();
    if (method === 'getMe') return out(BOT);
    if (method === 'getUpdates') {
      for (let i = 0; i < 10 && !tg.updates.some((u) => u.update_id >= (p.offset || 0)); i++) await sleep(100);
      return out(tg.updates.filter((u) => u.update_id >= (p.offset || 0)));
    }
    if (method === 'sendMessage') { const m = { message_id: ++tg.nextMsg, date: Math.floor(Date.now() / 1000), chat: { id: p.chat_id }, text: p.text, reply_markup: p.reply_markup }; tg.sent.push({ ...p, message_id: m.message_id }); return out(m); }
    if (method === 'editMessageText' || method === 'editMessageReplyMarkup') { tg.edits.push({ method, ...p }); return out(true); }
    if (method === 'setMessageReaction') { (tg.reactions = tg.reactions || []).push(p); return out(true); }
    if (method === 'getChatAdministrators') return out((tg.admins || {})[p.chat_id] || []);
    if (method === 'getChatMemberCount') return out((tg.counts || {})[p.chat_id] || 3);
    if (method === 'answerCallbackQuery') { tg.answers.push(p); return out(true); }
    if (method === 'getChatMember' && +p.user_id !== BOT.id) return out({ status: (tg.in || new Set()).has(p.chat_id + ':' + p.user_id) ? 'member' : 'left', user: { id: +p.user_id } });
    if (method === 'getChatMember') return (tg.outside || new Set()).has(String(p.chat_id)) ? out({ status: 'left', user: BOT }) : out({ status: 'administrator', user: BOT });
    if (method === 'setChatTitle') { (tg.titles = tg.titles || []).push(p); return out(true); }
    if (method === 'exportChatInviteLink' && tg.invites) return out('https://t.me/+inv' + String(p.chat_id).slice(-3));
    if (method === 'getFile') return out({ file_id: p.file_id, file_path: 'f/' + p.file_id, file_size: 10 });
    if (method === 'deleteMessage') { (tg.deleted = tg.deleted || []).push(p); return out(true); }
    if (method === 'setMyCommands') { (tg.commands = tg.commands || []).push(p); return out(true); }
    res.statusCode = 404; res.end(JSON.stringify({ ok: false, description: 'unknown ' + method }));
  });
}).listen(4999);
// ---------- fake AI: the start date from the chat ----------
const AI = {};
http.createServer((req, res) => {
  let body = ''; req.on('data', (c) => { body += c; });
  req.on('end', () => {
    const j = JSON.parse(body); j.system = (Array.isArray(j.system) ? j.system.map((b) => b.text).join('\n') : j.system || '') + '\n' + j.messages.map((m) => (typeof m.content === 'string' ? m.content : m.content.filter((c) => c.type === 'text').map((c) => c.text).join('\n'))).join('\n'); /* the instructions and the group details, as one text */
    const tool = j.tools[0].name;
    if (tool === 'group_digest') { const who = (/group of ([^,.\n]+)/.exec(j.system) || [])[1]; AI.dg = AI.dg || {}; AI.dg[who] = (AI.dg[who] || 0) + 1; AI.lastDigest = { model: j.model, cached: !!j.tools[0].cache_control && Array.isArray(JSON.parse(body).system) }; }
    if (tool === 'group_digest' && /ONBOARDING STEPS/.test(j.system)) {
      const fresh = ((j.messages[0].content.find((c) => c.type === 'text') || {}).text || '').split('NEW MESSAGES:')[1] || '';
      const today = /Today is \w+ (\d{4}-\d{2}-\d{2})/.exec(j.system)[1]; const day = (dow) => { const d = new Date(today + 'T12:00:00Z'); do d.setUTCDate(d.getUTCDate() + 1); while (d.getUTCDay() !== dow); return d.toISOString().slice(0, 10); };
      const o = { summary: 'Onboarding.', waiting_on: 'driver', next_step: 'Start', blockers: [], open_questions: [], driver_mood: 'good', done_steps: [] };
      if (/ready to roll on Monday/.test(fresh)) { o.start_date = day(1); o.travel = 'Greyhound, arrives Newark Sunday 6 PM, ticket 88812345'; }
      if (/actually Wednesday/.test(fresh)) o.start_date = day(3);
      if (/not be able to come/.test(fresh)) o.dropping_out = { quote: 'I will not be able to come, found a local job', reason: 'Found another job' };
      AI.seen = (AI.seen || 0) + 1;
      res.setHeader('content-type', 'application/json'); return res.end(JSON.stringify({ content: [{ type: 'tool_use', name: tool, input: { truck_events: [], driver_notes: [], alerts: [], learned: [], onboarding: o } }] }));
    }
    if (tool === 'group_digest') { // a working group: who is who, and a container mix-up
      const fresh = ((j.messages[0].content.find((c) => c.type === 'text') || {}).text || '').split('NEW MESSAGES:')[1] || '';
      const unk = (/People whose role is not known yet: (.*)\./.exec(j.system) || [])[1];
      const people = unk ? unk.split('; ').map((n) => ({ name: n, role: /Dispatch/.test(n) ? 'dispatcher' : /Hank/.test(n) ? 'driver' : 'other' })) : [];
      const alerts = /CONTAINER ABCU9/.test(fresh) ? [{ kind: 'container_mismatch', severity: 'high', text: 'Container number does not match', ask_driver: 'is ABCU9 the right container?' }] : [];
      const working = /This is a WORKING driver/.test(j.system); const load_updates = [], dispatch_lessons = [];
      if (working) {
        const at = /\[#(\d+) [^\]]*\] [^:]+: Arrived at the shipper/.exec(fresh); if (at) load_updates.push({ msg_id: +at[1], status: 'at_pickup', place: 'the shipper', by: 'driver' });
        const rl = /\[#(\d+) [^\]]*\] [^:]+: Rolling, ETA 4 PM/.exec(fresh); if (rl) load_updates.push({ msg_id: +rl[1], status: 'rolling', eta: '4 PM', place: 'Harrisburg', by: 'driver' });
        if (/send the BOL when loaded/.test(fresh)) dispatch_lessons.push({ situation: 'The driver arrives at the shipper', practice: 'Thanks him and asks for a photo of the BOL once loaded' });
      }
      const promises = [], promise_results = [];
      if (working) {
        const pm = /\[#(\d+) [^\]]*\] [^:]+: I will be at the receiver by 6 AM/.exec(fresh); if (pm) promises.push({ msg_id: +pm[1], what: 'Be at the receiver by 6 AM', due: '6 AM' });
        const op = /OPEN PROMISES \(id: what, due\): (\d+): Be at the receiver/.exec(j.system);
        if (op && /Sorry, overslept, will be there at 8/.test(fresh)) promise_results.push({ id: +op[1], result: 'broken', evidence: 'Overslept, 2 hours late' });
      }
      // the case playbook: a breakdown on the Turnpike; then he moved off it
      const cases_opened = [], case_updates = [];
      if (working) {
        AI.playbook = /CASE PLAYBOOK/.test(j.system);
        const pbid = (/\n(\d+): Breakdown on the NJ Turnpike/.exec(j.system) || [])[1];
        const bd = /\[#(\d+) [^\]]*\] [^:]+: Truck broke down on the turnpike/.exec(fresh); if (bd && pbid) cases_opened.push({ playbook_id: +pbid, msg_id: +bd[1], summary: 'Truck broke down on the NJ Turnpike near exit 7A', city: 'Elizabeth', state: 'NJ' });
        const oc = (/case (\d+): Breakdown on the NJ Turnpike/.exec(j.system) || [])[1];
        if (oc && /moved to the service area/.test(fresh)) case_updates.push({ case_id: +oc, steps_done: [1, 2], note: 'At the Molly Pitcher service area', resolved: false });
      }
      // shops, home time, leaving signs, the orientation day
      const places = [], leaving_signs = [], orientation_done = [], desk_asks = []; let home_time;
      if (working) AI.words = /didn't catch/.test(j.system);
      const shift_note = working && /Update for next shift/.test(fresh) ? { by: 'Dan Dispatch' } : undefined;
      if (working && /wake up at 10:30/.test(fresh)) desk_asks.push({ kind: 'rest', until: '10:30', quote: 'I will wake up at 10:30' });
      if (working && /I am empty in Harrisburg/.test(fresh)) desk_asks.push({ kind: 'needs_load', place: 'Harrisburg, PA', quote: 'I am empty, need a load' });
      if (working && /trailer door is broken at the dock/.test(fresh)) desk_asks.push({ kind: 'problem', quote: 'trailer door is broken at the dock', ask: 'The trailer door is broken at the dock; the load may be refused. Who calls the broker?' });
      if (working && /delivering in Hazleton at 4/.test(fresh)) desk_asks.push({ kind: 'prebook', place: 'Hazleton, PA', quote: 'delivering in Hazleton at 4' });
      if (working) {
        if (/Use Mikes Diesel/.test(fresh)) places.push({ name: 'Mikes Diesel Repair', kind: 'shop', services: ['DPF cleaning', 'air leaks'], phone: '(410) 555-0199', city: 'Baltimore', state: 'MD', area: 'Baltimore area', outcome: 'unknown' });
        if (/fixed at Mikes Diesel/.test(fresh)) places.push({ name: 'Mikes Diesel Repair', kind: 'shop', phone: '4105550199', outcome: 'good', cost: 850, note: 'Fixed the air leak', services: ['air leaks'] });
        const today = (/Today is \w+ (\d{4}-\d{2}-\d{2})/.exec(j.system) || [])[1];
        const plus = (n) => { const d = new Date(today + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
        if (/going home tomorrow, back in 2 days, need a ticket/.test(fresh) && today) home_time = { event: 'going_home', leave_on: plus(1), back_on: plus(2), needs_ticket: true, quote: 'going home tomorrow' };
        if (/back on the road now/.test(fresh)) home_time = { event: 'back_on_road', quote: 'back on the road now' };
        if (/offer from another company/.test(fresh)) leaving_signs.push({ kind: 'other_offer', strength: 'strong', quote: 'Got an offer from another company' });
        if (/ELD works, I am logged in/.test(fresh) && /or_eld:/.test(j.system)) orientation_done.push('or_eld');
      }
      AI.working = (AI.working || 0) + (working ? 1 : 0);
      res.setHeader('content-type', 'application/json'); return res.end(JSON.stringify({ content: [{ type: 'tool_use', name: tool, input: { truck_events: [], driver_notes: [], alerts, learned: [], ...(shift_note ? { shift_note } : {}), desk_asks, places, leaving_signs, orientation_done, ...(home_time ? { home_time } : {}), cases_opened, case_updates, people, load_updates, dispatch_lessons, promises, promise_results } }] }));
    }
    if (tool === 'dispatcher_profile') { AI.disp = (AI.disp || 0) + 1; res.setHeader('content-type', 'application/json'); return res.end(JSON.stringify({ content: [{ type: 'tool_use', name: tool, input: { summary: 'Short, clear messages.', tone: 'friendly', clarity: 'clear', professionalism: 'high', update_habits: ['Asks for the BOL photo once loaded'], phrases: ['Send me the BOL once loaded'], strengths: ['Answers fast'], improve: ['Ask for the ETA earlier'],
      scores: [{ area: 'speed', score: 4, seen: 'Answers within 20 minutes.', example: 'Send me the ETA please' }, { area: 'driver_care', score: 2, seen: 'Pushed a tired driver.' }],
      issues: [{ situation: 'Driver late to the receiver', what_he_did: 'Asked for a new ETA', verdict: 'ok', better_way: 'Call the receiver first' }], thinking: 'Reacts more than he plans.', drivers_view: 'Drivers trust him.',
      red_flags: AI.disp > 1 ? ['Told a driver to keep driving past his hours'] : [], feedback: { praise_first: 'You answer fast.', main_point: 'Ask for the ETA before the driver is late.', how_to_say_it: 'Dan, you answer fast. Ask for the ETA earlier.', goal: 'ETA asked at every pickup', check_how: 'Look for ETA questions after loaded' },
      tip: 'Ask for the ETA as soon as the driver says loaded.', trend: { direction: AI.disp > 1 ? 'better' : 'first', what_changed: '' }, confidence: 'low' } }] })); }
    const input = tool === 'group_digest' ? { truck_events: [], driver_notes: [], alerts: [], learned: [] } : tool === 'reply_plan' ? { is_question: false, confident: false, answer: '', progress: 'none', mood: 'neutral' } : { summary: 'A day.', issues: [], mood: 'good' };
    res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ content: [{ type: 'tool_use', name: tool, input }] }));
  });
}).listen(4998);

const push = (u) => { u.update_id = tg.nextUpdate++; tg.updates.push(u); };
const RITA = { id: 11, is_bot: false, first_name: 'Rita', last_name: 'Recruiter', username: 'rita_r' };
const PAUL = { id: 45, is_bot: false, first_name: 'Paul', last_name: 'Penn' };
const STRANGER = { id: 99, is_bot: false, first_name: 'Some', last_name: 'One' };
const PCHAT = { id: -100701, type: 'supergroup', title: 'Paul Penn +1 (267) 555-0177' };
const ECHAT = { id: -100702, type: 'supergroup', title: 'ELD - Paul Penn' };
const NCHAT = { id: -100703, type: 'supergroup', title: 'Nina Newbie 610.555.0199' };
const SCHAT = { id: -100704, type: 'supergroup', title: 'Mark Marshall' };
let mid = 1;
const say = (from, text, chat) => push({ message: { message_id: mid++, from, chat, date: Math.floor(Date.now() / 1000), text } });
const priv = (from, text) => push({ message: { message_id: mid++, from, chat: { id: from.id, type: 'private', first_name: from.first_name }, date: Math.floor(Date.now() / 1000), text } });
const added = (chat, by) => push({ my_chat_member: { chat, from: by, date: Math.floor(Date.now() / 1000), old_chat_member: { status: 'left', user: BOT }, new_chat_member: { status: 'administrator', user: BOT } } });
const tap = (from, data, chat, msgId = 1) => push({ callback_query: { id: 'cq' + mid++, from, data, message: { message_id: msgId, chat, reply_markup: { inline_keyboard: [[{ text: 'x', callback_data: data }]] } } } });
const sentSince = (n) => tg.sent.slice(n);
const inChat = (n, chat) => sentSince(n).filter((m) => String(m.chat_id) === String(chat.id));
async function until(f, ms = 8000, what = '') { for (let i = 0; i < ms / 100; i++) { const v = await f(); if (v) return v; await sleep(100); } console.log('   (timed out waiting for ' + what + ')'); return null; }

(async () => {
  execSync(`pkill -f "node src/serve[r].js" || true; sleep 0.4; su postgres -c "psql -q -h /tmp -p 5433 -c 'DROP DATABASE IF EXISTS recruiting_test' -c 'CREATE DATABASE recruiting_test'"`, { stdio: 'ignore' });
  const env = { ...process.env, DATABASE_URL: DB, PGSSL: 'off', ADMIN_EMAIL: 'admin@example.com', ADMIN_PASSWORD: 'test-password-123', PORT: '3999',
    TELEGRAM_BOT_TOKEN: '999:test', TG_CASE_MS: '1500', TG_API_BASE: 'http://localhost:4999', TG_POLL_SECONDS: '1', TG_TICK_MS: '1000', TG_GRP_HOLD_MS: '2000', TG_GREET_MS: '1000', TG_NO_QUIET: '1', TG_DIGEST_MS: '1000', TG_DIGEST_SETTLE_MIN: '0.03', TG_PROFILE_MS: '1500', TG_TEAM_MS: '1000', TG_DISP_MIN_MSGS: '2', ANTHROPIC_API_KEY: 'test', ANTHROPIC_BASE_URL: 'http://localhost:4998' };
  require('child_process').spawn('node', ['src/server.js'], { cwd: __dirname + '/..', env, stdio: ['ignore', require('fs').openSync('/tmp/server.log', 'w'), require('fs').openSync('/tmp/server.log', 'a')], detached: true }).unref();
  let cookie = '';
  const web = async (path, opts = {}) => { const r = await fetch(BASE + path, { method: opts.method || 'GET', headers: { 'Content-Type': 'application/json', Cookie: opts.cookie || cookie }, body: opts.body ? JSON.stringify(opts.body) : undefined }); const sc = r.headers.get('set-cookie'); if (sc && !opts.cookie) cookie = sc.split(';')[0]; const t = await r.text(); try { return { status: r.status, ...JSON.parse(t) }; } catch (e) { return { status: r.status, text: t }; } };
  await until(async () => { try { return (await fetch(BASE + '/healthz')).ok; } catch (e) { return false; } }, 15000, 'server');
  await web('/api/login', { method: 'POST', body: { email: 'admin@example.com', password: 'test-password-123' } });
  await until(async () => { const s = await web('/api/tg/status'); return s.running && s.bot; }, 10000, 'bot');
  const { Client } = require('pg'); const pg = new Client({ connectionString: DB }); await pg.connect();
  const rita = (await web('/api/users', { method: 'POST', body: { name: 'Rita Recruiter', email: 'rita@example.com', password: 'rita-pass-1234' } })).id;
  const paul = (await web('/api/drivers', { method: 'POST', body: { name: 'Paul Penn', source: 'Indeed', phone: '267-555-0177', ownerId: rita } })).id;
  await web('/api/drivers/' + paul, { method: 'PATCH', body: { status: 'Onboarding' } });
  const mark = (await web('/api/drivers', { method: 'POST', body: { name: 'Mark Marshall', source: 'Indeed', phone: '4845550111', ownerId: rita } })).id;
  const me = await web('/api/tg/me-code', { method: 'POST', body: {} });
  priv(RITA, '/me ' + me.code);
  await until(() => tg.sent.some((m) => /Connected: you are/.test(m.text)));

  // Rita adds the bot to "Paul Penn +1 (267) 555-0177": matched by the phone, connected, watch and learn
  let n = tg.sent.length; added(PCHAT, RITA);
  ok(await until(async () => ((await pg.query(`SELECT driver_id FROM tg_chats WHERE chat_id = $1`, [PCHAT.id])).rows[0] || {}).driver_id === paul), 'bot added by the team: the title\'s phone finds Paul, the group is connected, no command');
  ok(((await until(async () => (await pg.query(`SELECT mode FROM onb_cases WHERE driver_id = $1`, [paul])).rows[0])) || {}).mode === 'watch', 'it starts in Watch and learn');
  await sleep(500); ok(!inChat(n, PCHAT).length, 'silent: nothing written in the group');
  ok((await pg.query(`SELECT kind, driver_id FROM tg_chats WHERE chat_id = $1`, [PCHAT.id])).rows[0].driver_id === paul, 'linked to Paul on the website');
  // an ELD group: the title says ELD
  n = tg.sent.length; added(ECHAT, RITA);
  ok(await until(async () => ((await pg.query(`SELECT kind, driver_id FROM tg_chats WHERE chat_id = $1`, [ECHAT.id])).rows[0] || {}).kind === 'eld'), '"ELD - Paul Penn": connected as Paul\'s ELD group');
  // someone outside the team adds the bot: it asks the team to confirm
  n = tg.sent.length; added(SCHAT, STRANGER);
  await until(async () => (await web('/api/tg/waiting')).waiting.length, 5000);
  ok(!(await pg.query(`SELECT driver_id FROM tg_chats WHERE chat_id = $1`, [SCHAT.id])).rows[0].driver_id && !inChat(n, SCHAT).length, 'added by someone unknown (name only): nothing connected, nothing written in the group');
  let wt = (await web('/api/tg/waiting')).waiting;
  ok(wt.length === 1 && wt[0].driverId === mark && /looks like Mark Marshall's Dispatch group/.test(wt[0].what) && /Some One added the bot but has not connected Telegram/.test(wt[0].what), 'the website: waiting, "looks like Mark Marshall\'s group … Some One has not connected Telegram"');
  ok((await pg.query(`SELECT text FROM notices WHERE text LIKE 'Waiting:%'`)).rows.length >= 1, 'the admins are told');
  // he connects his Telegram: the group is connected by itself
  const sam = (await web('/api/users', { method: 'POST', body: { name: 'Sam Staff', email: 'sam@example.com', password: 'sam-pass-12345' } })).id;
  const sl = await fetch(BASE + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'sam@example.com', password: 'sam-pass-12345' }) });
  const scode = (await web('/api/tg/me-code', { method: 'POST', body: {}, cookie: sl.headers.get('set-cookie').split(';')[0] })).code;
  n = tg.sent.length; priv(STRANGER, '/me ' + scode);
  ok(await until(async () => (await pg.query(`SELECT driver_id FROM tg_chats WHERE chat_id = $1`, [SCHAT.id])).rows[0].driver_id === mark), 'he connects Telegram (/me): Mark\'s group is connected right away');
  ok(await until(() => sentSince(n).some((m) => m.chat_id === STRANGER.id && /Also connected what was waiting for you: <b>Mark Marshall<\/b>/.test(m.text))), 'and he is told');
  ok(!(await web('/api/tg/waiting')).waiting.length, 'nothing waiting any more');
  // someone unknown again: the admin connects it on the website, or dismisses it
  const tom = (await web('/api/drivers', { method: 'POST', body: { name: 'Tom Tester', source: 'Indeed', phone: '2155550123' } })).id;
  const TCHAT = { id: -100705, type: 'supergroup', title: 'Tom Tester' }, ZCHAT = { id: -100706, type: 'supergroup', title: 'Zack Zero' };
  const X = { id: 77, is_bot: false, first_name: 'Xavier', last_name: 'X' };
  added(TCHAT, X); added(ZCHAT, X);
  wt = await until(async () => { const w = (await web('/api/tg/waiting')).waiting; return w.length === 2 ? w : null; });
  ok(wt && wt.find((w) => w.chatId == TCHAT.id).driverId === tom && !wt.find((w) => w.chatId == ZCHAT.id).driverId, 'two waiting: Tom\'s group (found by name) and Zack Zero (nobody found)');
  ok((await web('/api/tg/waiting/' + wt.find((w) => w.chatId == TCHAT.id).id, { method: 'POST', body: {} })).ok && (await pg.query(`SELECT driver_id FROM tg_chats WHERE chat_id = $1`, [TCHAT.id])).rows[0].driver_id === tom, 'the admin taps "Connect to Tom Tester" on the website');
  ok((await web('/api/tg/waiting/' + wt.find((w) => w.chatId == ZCHAT.id).id, { method: 'POST', body: { dismiss: true } })).ok && !(await web('/api/tg/waiting')).waiting.length, 'Dismiss');
  // nobody on the website: a new driver in onboarding, with the phone from the title
  n = tg.sent.length; added(NCHAT, RITA);
  const nw = await until(async () => (await web('/api/tg/waiting')).waiting.find((w) => w.chatId == NCHAT.id));
  ok(nw && nw.newName === 'Nina Newbie' && /nobody on the website/.test(nw.what) && !inChat(n, NCHAT).length, 'unknown name and phone: waiting on the website, "Add Nina Newbie", nothing in the group');
  await web('/api/tg/waiting/' + nw.id, { method: 'POST', body: { newDriver: 'onboarding' } });
  const nina = await until(async () => (await pg.query(`SELECT d.id, d.status, d.phones FROM drivers d JOIN tg_chats c ON c.driver_id = d.id WHERE c.chat_id = $1`, [NCHAT.id])).rows[0]);
  ok(nina && nina.status === 'Onboarding' && nina.phones.includes('6105550199') && (await pg.query(`SELECT 1 FROM onboarding WHERE driver_id = $1`, [nina.id])).rows.length === 1, 'Nina added in onboarding, with the phone, and her group connected');

  // someone not connected adds the bot, but the title has a driver's phone: connected by itself
  const yon = (await web('/api/drivers', { method: 'POST', body: { name: 'Yonis Santa', source: 'Indeed', phone: '4844541057', ownerId: rita } })).id;
  const UPD = { id: 55, is_bot: false, first_name: 'Update', last_name: 'Department' };
  const YCHAT = { id: -100708, type: 'supergroup', title: 'Yonis Santa +1 (484) 454-1057' };
  n = tg.sent.length; added(YCHAT, UPD);
  ok(await until(async () => ((await pg.query(`SELECT driver_id FROM tg_chats WHERE chat_id = $1`, [YCHAT.id])).rows[0] || {}).driver_id === yon), 'added by "Update Department" (not connected): the phone in the title matches Yonis Santa, connected by itself');
  ok(!(await web('/api/tg/waiting')).waiting.some((w) => w.chatId == YCHAT.id), 'nothing left waiting for it');
  // "is our team" on the waiting card: marked, and their groups connect
  const KCHAT = { id: -100709, type: 'supergroup', title: 'Kim Kane' };
  const kim = (await web('/api/drivers', { method: 'POST', body: { name: 'Kim Kane', source: 'Indeed', phone: '6105550100' } })).id;
  added(KCHAT, UPD);
  const kw = await until(async () => (await web('/api/tg/waiting')).waiting.find((w) => w.chatId == KCHAT.id));
  const tr = await web('/api/tg/waiting/' + kw.id, { method: 'POST', body: { team: true } });
  ok(tr.ok && tr.connected === 1 && (await pg.query(`SELECT driver_id FROM tg_chats WHERE chat_id = $1`, [KCHAT.id])).rows[0].driver_id === kim && (await pg.query(`SELECT role FROM tg_people WHERE tg_id = 55`)).rows[0].role === 'staff', '"Update Department is our team": marked, Kim\'s group connected');
  const K2 = { id: -100710, type: 'supergroup', title: 'Kim Kane ELD' };
  added(K2, UPD);
  ok(await until(async () => ((await pg.query(`SELECT driver_id, kind FROM tg_chats WHERE chat_id = $1`, [K2.id])).rows[0] || {}).kind === 'eld'), 'from then on, groups they add connect by themselves (by name too)');

  // ---------- "Create group" on the driver's page, and the welcome: run on their own by test/telegram-groups.js ----------
  if (process.env.TG_PART === 'groups') {
    tg.counts = tg.counts || {}; tg.invites = true;
    const row = async (id) => (await pg.query('SELECT title, kind, driver_id, invite_link, active FROM tg_chats WHERE chat_id = $1', [id])).rows[0] || {};
    const shared = (from, req, chat_id, title) => push({ message: { message_id: mid++, from, chat: { id: from.id, type: 'private' }, date: Math.floor(Date.now() / 1000), chat_shared: { request_id: req, chat_id, title } } });
    const open = async (from, driver, kind) => {
      const r = await web(`/api/drivers/${driver}/tg-new-group`, { method: 'POST', body: { kind } }); const code = (/^https:\/\/t\.me\/fleethire_test_bot\?start=(grp_[\w-]{20,64})$/.exec(r.url || '') || [])[1];
      const k = tg.sent.length; priv(from, '/start ' + code);
      const m = await until(() => sentSince(k).find((x) => x.chat_id === from.id && x.reply_markup && x.reply_markup.keyboard), 8000, 'the create button');
      return { code, m, rc: m && m.reply_markup.keyboard[0][0].request_chat };
    };
    const gus = (await web('/api/drivers', { method: 'POST', body: { name: 'Gus Green', source: 'Indeed', phone: '6105550177', ownerId: rita } })).id;
    const gina = (await web('/api/drivers', { method: 'POST', body: { name: 'Gina Gold', source: 'Indeed', phone: '6105550178', ownerId: rita } })).id;
    let o = await open(RITA, gus, 'dispatch');
    ok(o.rc && o.rc.chat_is_channel === false && o.rc.chat_is_created === true && o.rc.bot_administrator_rights.can_invite_users && Object.entries(o.rc.bot_administrator_rights).every(([k, v]) => !v || o.rc.user_administrator_rights[k]), 'Create group: the website link opens the bot, with Telegram\'s own create button (the bot goes in as an admin)');
    // the bot is added first, with a title that says nothing; then Telegram says which group it was
    const G1 = { id: -100801, type: 'group', title: 'asdf' }; tg.counts[G1.id] = 2; let k = tg.sent.length;
    added(G1, RITA); await sleep(300); shared(RITA, o.rc.request_id, G1.id, G1.title);
    const done = await until(() => sentSince(k).find((m) => +m.chat_id === RITA.id && /is ready and connected to Gus Green/.test(m.text)));
    let g = await row(G1.id);
    ok(g.driver_id === gus && g.kind === 'dispatch' && g.title === 'Gus Green +1 (610) 555-0177' && tg.titles.some((t) => +t.chat_id === G1.id && t.title === g.title), 'the new group is named after the driver and connected');
    ok(done && /https:\/\/t\.me\/\+inv801/.test(done.text) && done.reply_markup.remove_keyboard, 'the invite link is handed over in the private chat, the button is gone');
    await sleep(2300);
    ok(!inChat(k, G1).length && !(await web('/api/tg/waiting')).waiting.some((w) => +w.chatId === G1.id), 'nothing is written in the group, and nothing waits on the website');
    const view = (await web(`/api/drivers/${gus}/tg`)).groups.find((x) => x.kind === 'dispatch');
    ok(view && view.invite === 'https://t.me/+inv801', 'the driver\'s page has the invite link');
    // Telegram turns it into a supergroup with a new id, and the "added" message for the new id comes first
    const G1b = { id: -100811, type: 'supergroup', title: g.title };
    await pg.query('INSERT INTO tg_chats (chat_id, title) VALUES ($1, $2)', [G1b.id, g.title]);
    push({ message: { message_id: mid++, from: RITA, chat: G1, date: 1, migrate_to_chat_id: G1b.id } });
    ok(await until(async () => (await row(G1b.id)).driver_id === gus), 'the group gets a new id from Telegram: it stays connected');
    k = tg.sent.length; priv(RITA, '/start ' + o.code);
    ok(await until(() => sentSince(k).some((m) => /link has expired/.test(m.text))), 'the link works once');
    ok(/already has that group/.test((await web(`/api/drivers/${gus}/tg-new-group`, { method: 'POST', body: { kind: 'dispatch' } })).error || ''), 'no second dispatch group for the same driver');
    // a group that belongs to another driver is left alone; then an existing group with people keeps its name; the bot comes in late
    o = await open(RITA, gina, 'eld'); k = tg.sent.length; shared(RITA, o.rc.request_id, G1b.id, g.title);
    ok(await until(() => sentSince(k).some((m) => /already <b>Gus Green<\/b>'s Dispatch group/.test(m.text) && m.reply_markup.keyboard)) && (await row(G1b.id)).driver_id === gus, 'picking another driver\'s group changes nothing, and the button comes back');
    const G2 = { id: -100802, type: 'supergroup', title: 'Night crew' }; tg.counts[G2.id] = 6; tg.outside = new Set([String(G2.id)]);
    k = tg.sent.length; shared(RITA, o.rc.request_id, G2.id, G2.title);
    ok(await until(() => sentSince(k).some((m) => /I am not in that group yet/.test(m.text))) && !(await row(G2.id)).driver_id, 'the bot is not inside yet: it says what to do');
    tg.outside.clear(); added(G2, RITA);
    await until(async () => (await row(G2.id)).driver_id === gina); g = await row(G2.id);
    ok(g.driver_id === gina && g.kind === 'eld' && g.title === 'Night crew' && !tg.titles.some((t) => +t.chat_id === G2.id), 'added a moment later: connected as the ELD group, and a group with people keeps its name');
    // while a button is open, the bot is added to some other group: that one is still read from its title
    const hal = (await web('/api/drivers', { method: 'POST', body: { name: 'Hal Hunter', source: 'Indeed', phone: '6105550179', ownerId: rita } })).id;
    o = await open(RITA, gina, 'accounting'); added({ id: -100893, type: 'supergroup', title: 'Hal Hunter' }, RITA);
    ok(await until(async () => (await row(-100893)).driver_id === hal), 'another group added meanwhile still connects by its title');
    // ---------- the welcome when the driver joins ----------
    const join = (chat, ...who) => push({ message: { message_id: mid++, from: who[0], chat, date: Math.floor(Date.now() / 1000), new_chat_members: who } });
    const U = (id, first_name, last_name, username) => ({ id, is_bot: false, first_name, last_name, username });
    await pg.query(`UPDATE drivers SET mode = 'Company drivers', exp_years = 6, location = 'Philadelphia, PA', weeks_out = 3, days_home = 1, red_flags = 'SECRETFLAG', ai_summary = 'SECRETNOTE', emails = '{gus@x.test}', relay_before = false, license_state = 'PA', source = 'Indeed', job = 'OTR Amazon drop and hook',
      profile_summary = 'Relevant Work Experience · Delivery Driver · Breakthru Beverage Group, 2024 - 2026 · Truck Driver · Amazon DSP, 2023 - 2024 · Education · Location Degree, NY High School · Licenses and certifications · CDL A · Preview',
      answers = '{"cdl":"A","qualify":"302-388-7970","qualifyNote":"SECRETSCREEN","lookingFor":"company driver job, Amazon drop and hook","notes":"SECRETPHONE trouble","payExpectation":"$1,800 SECRETPAY","endorsements":"302-388-7970","freight":"Dry van"}' WHERE id = $1`, [gus]);
    await web('/api/drivers/' + gus, { method: 'PATCH', body: { status: 'Onboarding' } });
    await pg.query("UPDATE onboarding SET expected_arrival = current_date + 5 WHERE driver_id = $1", [gus]);
    k = tg.sent.length; join(G1b, RITA, U(820, 'Night', 'Dispatch')); await sleep(1500);
    ok(!inChat(k, G1b).length, 'our team joining the group: no welcome');
    join(G1b, U(821, 'Gus', 'G', 'gus_g'));
    const hi = await until(() => inChat(k, G1b)[0]);
    ok(hi && /Welcome, @gus_g!/.test(hi.text) && /Company driver, 6 years with a CDL-A/.test(hi.text) && /From Philadelphia, PA/.test(hi.text) && /Starts \w+, \w+ \d+/.test(hi.text) && /3 weeks on the road, then 1 day home/.test(hi.text) && /Recruiter: Rita Recruiter/.test(hi.text), 'the driver joins a Watch group: welcomed, with a short profile');
    ok(hi && /• CDL from PA\n• Last job: Delivery Driver, Breakthru Beverage Group \(2024 - 2026\)\n• Before that: Truck Driver, Amazon DSP \(2023 - 2024\)\n• Has hauled: Dry van\n• New to Amazon Relay\n• Job: OTR Amazon drop and hook\n• Looking for: company driver job, Amazon drop and hook\n/.test(hi.text) && !/Education|7970|Endorsements/.test(hi.text), 'with his last jobs, license, freight and what he looks for; a phone number in a wrong field is left out');
    { const g = require('../src/tg/greet'); const L = (d) => g.profileLines({ answers: {}, ...d }, '2026-01-01').join('|');
      ok(L({ mode: 'Company drivers', answers: { cdl: 'A' } }) === 'Company driver|Class A CDL' && L({ mode: 'Company drivers', answers: { cdl: 'No', lookingFor: 'no', homeTimeWanted: 'every 2 weeks', availability: 'next Monday' } }) === 'Company driver|Can start: next Monday|Home time: every 2 weeks' && L({ answers: null }) === '' && !g.jobs('Skills · Welding').length && g.jobs('Work Experience · Driver · ACME, LLC, March 2022 - Present')[0] === 'Driver, ACME, LLC (March 2022 - Present)', 'only what is known is listed'); }
    ok(hi && !/SECRET|gus@x|555/.test(hi.text) && !/I answer/.test(hi.text), 'no notes, flags, email or phone in it, and no promise to answer in Watch');
    ok((await pg.query('SELECT role, driver_id FROM tg_people WHERE tg_id = 821')).rows[0].driver_id === gus, 'the driver\'s Telegram account is known from then on');
    join(G1b, U(821, 'Gus', 'G', 'gus_g')); await sleep(1500);
    ok(inChat(k, G1b).length === 1, 'leaving and joining again: welcomed once');
    // another name: the recruiter is asked, the welcome goes out once the driver is picked; ELD groups stay silent
    const G3 = { id: -100805, type: 'supergroup', title: 'Hal Hunter' }; await pg.query('UPDATE tg_chats SET chat_id = $1 WHERE driver_id = $2', [G3.id, hal]);
    k = tg.sent.length; join(G3, U(822, 'Blue', 'Sky')); join(G2, U(823, 'Gina', 'Gold'));
    ok(await until(async () => (await pg.query("SELECT 1 FROM notices WHERE user_id = $1 AND text LIKE 'Blue Sky joined Hal Hunter''s group. Is this the driver?%'", [rita])).rows[0]) && !inChat(k, G3).length, 'somebody with another name: the recruiter is asked, nothing is written');
    ok((await web(`/api/drivers/${hal}/tg-people`)).ask.includes('822'), 'the driver\'s page asks "Who is the driver?" right away');
    await web(`/api/drivers/${hal}/tg-people`, { method: 'POST', body: { tgId: '822', is: 'driver' } });
    ok(await until(() => inChat(k, G3).some((m) => /Welcome, <a href="tg:\/\/user\?id=822">Hal<\/a>/.test(m.text))), 'picked on the website: welcomed');
    ok(!inChat(k, G2).length, 'nothing in the ELD group');
    // no "joined" line in the chat: the member update alone is enough; both for one join: asked and welcomed once
    const mem = (chat, u, from, to) => push({ chat_member: { chat, from: RITA, date: Math.floor(Date.now() / 1000), old_chat_member: { status: from, user: u }, new_chat_member: { status: to, user: u } } });
    const noa = (await web('/api/drivers', { method: 'POST', body: { name: 'Noa Fields', source: 'Indeed', phone: '6105550171', ownerId: rita } })).id, G5 = { id: -100807, type: 'supergroup', title: 'Noa Fields' };
    k = tg.sent.length; added(G5, RITA); await until(async () => (await row(G5.id)).driver_id === noa); mem(G5, U(840, 'Noa', 'Fields'), 'left', 'member'); join(G5, U(840, 'Noa', 'Fields'));
    ok(await until(() => inChat(k, G5).some((m) => /Welcome/.test(m.text))), 'added by an admin with no message in the chat: the driver is seen and welcomed'); await sleep(900);
    ok(inChat(k, G5).filter((m) => /Welcome/.test(m.text)).length === 1, 'the same join told twice: one welcome');
    mem(G5, U(840, 'Noa', 'Fields'), 'member', 'left'); ok(await until(async () => !(await pg.query('SELECT 1 FROM tg_members WHERE tg_id = 840')).rows[0]), 'he left: not in the group any more');
    // a driver the bot never saw: the admins and the number of people are shown, a wrong label can be put right, one tap sets him
    const pia = (await web('/api/drivers', { method: 'POST', body: { name: 'Pia Lane', source: 'Indeed', phone: '6105550172', ownerId: rita } })).id, G6 = { id: -100808, type: 'supergroup', title: 'Pia Lane' };
    tg.counts = { ...(tg.counts || {}), [G6.id]: 5 }; tg.admins = { [G6.id]: [{ status: 'creator', user: U(841, 'Group', 'Owner') }, { status: 'administrator', user: BOT }] };
    added(G6, RITA); await until(async () => (await row(G6.id)).driver_id === pia);
    await pg.query("INSERT INTO tg_people (tg_id, name, role) VALUES (842, 'Pia L', 'dispatch')"); await pg.query('INSERT INTO tg_members VALUES ($1, 842)', [G6.id]);
    let w = await web(`/api/drivers/${pia}/tg-people`);
    ok(w.people.some((p) => p.tgId === '841') && !w.people.some((p) => p.tgId === '999') && w.groups[0].people === 4 && w.groups[0].known < 4, 'the group owner is listed without having written, the bot is not, and it says some people are not known');
    ok(w.team.some((p) => p.tgId === '842' && p.role === 'dispatch'), 'somebody labelled as our team is listed too');
    k = tg.sent.length; await web(`/api/drivers/${pia}/tg-people/ask`, { method: 'POST' }); const btnMsg = inChat(k, G6)[0];
    ok(btnMsg && /Pia, please tap/.test(btnMsg.text) && btnMsg.reply_markup.inline_keyboard[0][0].callback_data === 'who:' + pia, 'asked in the group with a button');
    const tapWho = (u) => push({ callback_query: { id: 'w' + u.id, from: u, data: 'who:' + pia, message: { message_id: btnMsg.message_id, chat: G6 } } });
    tapWho(U(842, 'Pia', 'L')); ok(await until(() => tg.answers.some((a) => a.callback_query_id === 'w842' && /for the driver/.test(a.text))), 'our team taps it: nothing is set');
    tapWho(U(843, 'Blue', 'Moon')); ok(await until(() => inChat(k, G6).some((m) => /Welcome/.test(m.text))) && (await pg.query('SELECT driver_id FROM tg_people WHERE tg_id = 843')).rows[0].driver_id === pia, 'the driver taps it: set, and welcomed');
    // the bot also made him a dispatcher account by itself (no login): still only a guess
    await pg.query("INSERT INTO users (email, name, pass_hash, role, from_tg) VALUES ('tg842@no-login.fleethire', 'Pia L', 'x', 'dispatcher', 842) ON CONFLICT (email) DO NOTHING"); await pg.query("UPDATE tg_people SET user_id = (SELECT id FROM users WHERE email = 'tg842@no-login.fleethire') WHERE tg_id = 842");
    await web(`/api/drivers/${pia}/tg-people`, { method: 'POST', body: { tgId: '842', is: 'driver' } });
    ok((await pg.query('SELECT role, driver_id FROM tg_people WHERE tg_id = 842')).rows[0].driver_id === pia && !(await pg.query("SELECT 1 FROM users WHERE email = 'tg842@no-login.fleethire' AND active")).rows[0] && !(await pg.query('SELECT user_id FROM tg_people WHERE tg_id = 842')).rows[0].user_id, 'a wrong label is put right from the list, and the account the bot made for him is closed');
    await pg.query('DELETE FROM tg_people WHERE tg_id BETWEEN 840 AND 843');
    // switched off, and an old group of a working driver
    const ivy = (await web('/api/drivers', { method: 'POST', body: { name: 'Ivy Irons', source: 'Indeed', phone: '6105550170', ownerId: rita } })).id, G4 = { id: -100806, type: 'supergroup', title: 'Ivy Irons' };
    added(G4, RITA); await until(async () => (await row(G4.id)).driver_id === ivy);
    await web('/api/tg/autopilot', { method: 'PUT', body: { greet: false } }); k = tg.sent.length; join(G4, U(824, 'Ivy', 'Irons')); await sleep(1500);
    ok(!inChat(k, G4).length, 'switched off: no welcome');
    await pg.query("UPDATE drivers SET status = 'Hired' WHERE id = $1", [ivy]); await pg.query("UPDATE tg_chats SET linked_at = now() - interval '60 days' WHERE chat_id = $1", [G4.id]);
    await web('/api/tg/autopilot', { method: 'PUT', body: { greet: true } }); await sleep(2200);
    ok(!inChat(k, G4).length, 'a working driver back in an old group: no welcome');
    await pg.query('DELETE FROM tg_people WHERE tg_id BETWEEN 820 AND 824');
    // ---------- the bank details, asked in the Accounting group ----------
    const mk = async (name, phone) => (await web('/api/drivers', { method: 'POST', body: { name, source: 'Indeed', phone, ownerId: rita } })).id;
    const bank = (n, chat) => inChat(n, chat).filter((m) => /Routing Number/.test(m.text));
    const abe = await mk('Abe Stone', '6105550281'), A1 = { id: -100821, type: 'supergroup', title: 'Accounting Abe Stone' };
    k = tg.sent.length; added(A1, RITA); await until(async () => (await row(A1.id)).driver_id === abe); await sleep(1300);
    ok((await row(A1.id)).kind === 'accounting' && !bank(k, A1).length, 'accounting group, no driver in it yet: nothing is sent');
    join(A1, RITA, U(830, 'Books', 'Accounting')); await sleep(1300); ok(!bank(k, A1).length, 'the accounting team joins: nothing is sent');
    join(A1, U(831, 'Abe', 'Stone')); const ask = await until(() => bank(k, A1)[0]);
    ok(ask && /Name on the bank account/.test(ask.text) && /EIN number AND the SSN/.test(ask.text) && /picture of the SSN card/.test(ask.text), 'the driver joins a silent accounting group: asked for the bank details');
    join(A1, U(831, 'Abe', 'Stone')); await sleep(1300); ok(bank(k, A1).length === 1 && !inChat(k, A1).some((m) => /Welcome/.test(m.text)), 'once only, and no Dispatch welcome there');
    // what he answers is not kept in readable form
    say(U(831, 'Abe', 'Stone'), 'Abe Stone\n021000021\n4455667788990\n12-3456789 start 2027-01-05', A1);
    const kept = await until(async () => (await pg.query("SELECT text FROM tg_messages WHERE chat_id = $1 AND from_id = 831 AND text LIKE 'Abe Stone%'", [A1.id])).rows[0]);
    ok(kept && !/021000021|4455667788990|3456789/.test(kept.text) && /2027-01-05/.test(kept.text), 'his account, routing and EIN numbers are hidden in what is saved');
    // the chat on the driver's page: his picture is shown, and a message goes out through the bot into the chosen group
    tg.files['f/CARD'] = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
    push({ message: { message_id: mid++, from: U(831, 'Abe', 'Stone'), chat: A1, date: Math.floor(Date.now() / 1000), photo: [{ file_id: 'CARD', file_size: 7 }] } });
    const pm = await until(async () => (await web(`/api/drivers/${abe}/tg-chat`)).msgs.find((m) => m.file === 'photo'));
    const fr = pm && await fetch(`${BASE}/api/drivers/${abe}/tg-file/${A1.id}/${pm.msgId}`, { headers: { cookie } });
    ok(fr && fr.status === 200 && fr.headers.get('content-type') === 'image/jpeg' && /no-store/.test(fr.headers.get('cache-control')) && (await fr.arrayBuffer()).byteLength === 7, 'a picture from the group is shown on the website');
    ok(pm && (await fetch(`${BASE}/api/drivers/${gina}/tg-file/${A1.id}/${pm.msgId}`, { headers: { cookie } })).status === 404, 'not through another driver');
    // one click keeps it with his papers: for admins only until an admin opens it up
    const login2 = async (email, password) => ((await fetch(BASE + '/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password }) })).headers.get('set-cookie') || '').split(';')[0];
    await pg.query("INSERT INTO users (name, email, pass_hash, role) SELECT 'Paper Recruiter', 'paperrec@example.com', pass_hash, 'member' FROM users WHERE role = 'admin' ORDER BY id LIMIT 1");
    const rec = await login2('paperrec@example.com', 'test-password-123'), as = (c, p, method = 'GET', body) => fetch(BASE + p, { method, headers: { cookie: c, 'content-type': 'application/json' }, body: body && JSON.stringify(body) });
    await pg.query("UPDATE drivers SET owner_id = (SELECT id FROM users WHERE email = 'paperrec@example.com') WHERE id = $1", [abe]);
    const saveUrl = `/api/drivers/${abe}/tg-file/${A1.id}/${pm.msgId}/save`, docsOf = async (c) => (await (await as(c, '/api/docs?driverId=' + abe)).json()).docs;
    ok(rec && (await as(rec, saveUrl, 'POST')).status === 403 && (await as('', saveUrl, 'POST')).status === 401 && !(await docsOf(cookie)).length, 'a recruiter cannot save a picture');
    ok((await as(cookie, `/api/drivers/${gina}/tg-file/${A1.id}/${pm.msgId}/save`, 'POST')).status === 404, 'not into another driver\'s papers');
    const sv = await Promise.all([1, 2].map(() => as(cookie, saveUrl, 'POST').then((x) => x.json()))); let dl = await docsOf(cookie);
    ok(sv.every((x) => x.ok) && dl.length === 1 && dl[0].private && dl[0].kind === 'other' && /^Accounting group \w+ \d+\.jpg$/.test(dl[0].name), 'saved once with two clicks, for admins only: ' + (dl[0] || {}).name);
    const fileOf = (c) => as(c, `/api/docs/${dl[0].id}/file`);
    ok((await (await fileOf(cookie)).arrayBuffer()).byteLength === 7 && (await docsOf(rec)).length === 0 && (await fileOf(rec)).status === 404 && (await as(rec, '/api/docs/' + dl[0].id, 'DELETE')).status === 404, 'the recruiter does not see it, open it or delete it');
    ok((await web(`/api/drivers/${abe}/tg-chat`)).msgs.find((m) => m.msgId === pm.msgId).saved === true, 'the chat shows it is in Papers');
    ok((await as(rec, '/api/docs/' + dl[0].id, 'PATCH', { kind: 'other', private: false })).status === 403, 'a recruiter cannot open it up');
    await as(cookie, '/api/docs/' + dl[0].id, 'PATCH', { kind: 'cdl', private: true }); dl = await docsOf(rec);
    ok(dl.length === 1 && dl[0].kind === 'cdl' && (await fileOf(rec)).status === 200, 'marked as his CDL by an admin: the recruiter sees it');
    await as(cookie, '/api/docs/' + dl[0].id, 'DELETE'); ok(!(await web(`/api/drivers/${abe}/tg-chat`)).msgs.find((m) => m.msgId === pm.msgId).saved, 'deleted from Papers: it can be saved again');
    tg.files['f/ODD'] = Buffer.from('<html>hello</html>'); await pg.query("UPDATE tg_messages SET file_id = 'ODD' WHERE chat_id = $1 AND msg_id = $2", [A1.id, pm.msgId]);
    ok((await as(cookie, saveUrl, 'POST')).status === 400 && !(await docsOf(cookie)).length, 'a file that is not a picture or PDF is refused');
    k = tg.sent.length; await web(`/api/drivers/${abe}/tg-chat`, { method: 'POST', body: { text: 'Got it, thanks', kind: 'accounting' } });
    ok(sentSince(k).length === 1 && sentSince(k)[0].chat_id == A1.id && sentSince(k)[0].text === 'Got it, thanks', 'written on the website: the bot sends it to that group only, without the name of who wrote it');
    const shown = await web(`/api/drivers/${abe}/tg-chat`); const mine = shown.msgs.find((m) => m.text === 'Got it, thanks');
    ok(mine && mine.side === 'team' && mine.who && mine.who !== 'Bot', 'the website still shows who wrote it');
    ok(shown.people[0].tgId === '831' && shown.people[0].driver, 'the driver is the first one to tag');
    k = tg.sent.length; await web(`/api/drivers/${abe}/tg-chat`, { method: 'POST', body: { text: '@Abe is <b>this</b> yours? @Eve', kind: 'accounting', tags: [{ id: '831', label: 'Abe' }, { id: '999999', label: 'Eve' }] } });
    ok(sentSince(k)[0].text === '<a href="tg://user?id=831">Abe</a> is &lt;b&gt;this&lt;/b&gt; yours? @Eve', 'the driver without a user name is tagged by his account; a stranger is not');
    // the driver was added first, the bot last (known from the Dispatch group)
    const bea = await mk('Bea Lake', '6105550282'), A2 = { id: -100822, type: 'supergroup', title: 'Accounting Bea Lake' };
    await pg.query("INSERT INTO tg_people (tg_id, name, role, driver_id) VALUES (832, 'H', 'driver', $1)", [bea]); tg.in = new Set([A2.id + ':832']);
    k = tg.sent.length; added(A2, RITA); ok(await until(() => bank(k, A2)[0]), 'the driver was in before the bot: asked as soon as the bot is added');
    await sleep(2500); ok(bank(k, A2).length === 1, 'and only once');
    // already asked by hand, done already, an old group, switched off
    const cal = await mk('Cal Reed', '6105550283'), A3 = { id: -100823, type: 'supergroup', title: 'Accounting Cal Reed' };
    k = tg.sent.length; added(A3, RITA); await until(async () => (await row(A3.id)).driver_id === cal); say(RITA, 'Name on the bank account\nRouting Number\nAccount Number', A3); await sleep(600); join(A3, U(833, 'Cal', 'Reed')); await sleep(1500);
    ok(!bank(k, A3).length, 'the team asked by hand already: not asked again');
    const dee = await mk('Dee Moss', '6105550284'), A4 = { id: -100824, type: 'supergroup', title: 'Accounting Dee Moss' };
    await pg.query("INSERT INTO checklist (driver_id, key, label, position, done) VALUES ($1, 'bank', 'Bank details taken by accounting', 99, true) ON CONFLICT (driver_id, key) DO UPDATE SET done = true", [dee]);
    k = tg.sent.length; added(A4, RITA); await until(async () => (await row(A4.id)).driver_id === dee); join(A4, U(834, 'Dee', 'Moss')); await sleep(1500);
    ok(!bank(k, A4).length, 'bank details already ticked in onboarding: not asked');
    const ed1 = await mk('Edd Frost', '6105550285'), A5 = { id: -100825, type: 'supergroup', title: 'Accounting Edd Frost' };
    await web('/api/tg/autopilot', { method: 'PUT', body: { bankAsk: false } }); k = tg.sent.length; added(A5, RITA); await until(async () => (await row(A5.id)).driver_id === ed1); join(A5, U(835, 'Edd', 'Frost')); await sleep(1500);
    ok(!inChat(k, A5).length, 'switched off: nothing is sent');
    await web('/api/tg/autopilot', { method: 'PUT', body: { bankAsk: true, bankText: 'Routing Number & <name>, please' } });
    ok(await until(() => bank(k, A5).some((m) => m.text === 'Routing Number &amp; &lt;name&gt;, please')), 'switched on with our own text: that text goes out');
    await web('/api/tg/autopilot', { method: 'PUT', body: { bankText: '' } }); ok(/EIN number/.test((await web('/api/tg/readiness')).settings.bankText), 'an empty text means the standard one');
    await pg.query('DELETE FROM tg_people WHERE tg_id BETWEEN 830 AND 835');
    // a new Telegram account opening it from the website is connected to that website account; a driver's account is not
    const NEWT = { id: 810, is_bot: false, first_name: 'New', last_name: 'Phone' };
    o = await open(NEWT, gina, 'accounting');
    ok(o.m && /now connected to the website as/.test(o.m.text) && (await pg.query('SELECT user_id, role FROM tg_people WHERE tg_id = 810')).rows[0].role === 'staff', 'the first time, Telegram is connected to the website account too');
    await pg.query("INSERT INTO tg_people (tg_id, name, role) VALUES (811, 'A Driver', 'driver')");
    const r2 = await web(`/api/drivers/${gina}/tg-new-group`, { method: 'POST', body: { kind: 'accounting' } }); k = tg.sent.length;
    priv({ id: 811, is_bot: false, first_name: 'A', last_name: 'Driver' }, '/start ' + r2.url.split('start=')[1]);
    ok(await until(() => sentSince(k).some((m) => m.chat_id === 811 && /Only our team/.test(m.text))), 'a driver who gets the link cannot use it');
    // "Copy link", passed on to a teammate: the group is made, but his Telegram is not tied to the account of whoever copied it
    const MATE = { id: 812, is_bot: false, first_name: 'Team', last_name: 'Mate' }; const gil = (await web('/api/drivers', { method: 'POST', body: { name: 'Gil Grant', source: 'Indeed', phone: '6105550263', ownerId: rita } })).id;
    const r3 = await web(`/api/drivers/${gil}/tg-new-group`, { method: 'POST', body: { kind: 'eld', share: true } }); k = tg.sent.length; priv(MATE, '/start ' + r3.url.split('start=')[1]);
    const sm = await until(() => sentSince(k).find((x) => x.chat_id === 812 && x.reply_markup && x.reply_markup.keyboard));
    ok(sm && !/connected to the website/.test(sm.text) && !(await pg.query('SELECT user_id FROM tg_people WHERE tg_id = 812')).rows[0].user_id, 'a copied link does not connect the teammate to somebody else\'s website account');
    const G9 = { id: -100809, type: 'supergroup', title: 'x' }; tg.counts[G9.id] = 2; added(G9, MATE); await sleep(300); shared(MATE, sm.reply_markup.keyboard[0][0].request_chat.request_id, G9.id, G9.title);
    ok(await until(async () => { const x = await row(G9.id); return x.driver_id === gil && x.kind === 'eld' && /Gil Grant/.test(x.title); }), 'the group the teammate makes is named and connected to the driver');
    await pg.query("UPDATE tg_links SET created_at = now() - interval '31 minutes' WHERE used_at IS NULL"); k = tg.sent.length; shared(NEWT, o.rc.request_id, -100804, 'Late');
    await sleep(1500); ok(!(await row(-100804)).driver_id, 'after 30 minutes the button does nothing');
    await pg.query('DELETE FROM tg_people WHERE tg_id IN (810, 811, 812)'); tg.invites = false;
    await pg.end(); process.exit();
  }

  // the MVR and the drug test, in Paul's group, the bot watching
  n = tg.sent.length;
  say(RITA, 'Paul, which state is your CDL from?', PCHAT); await sleep(200);
  say(PAUL, 'Pennsylvania', PCHAT);
  ok(await until(async () => (await pg.query(`SELECT license_state FROM drivers WHERE id = $1`, [paul])).rows[0].license_state === 'PA'), 'the driver answers "Pennsylvania": CDL state PA');
  ok(await until(async () => (await pg.query(`SELECT text FROM notices WHERE user_id = $1`, [rita])).rows.some((r) => /CDL is from Pennsylvania: the MVR needs the last 4 of the SSN/.test(r.text))), 'Rita is told: a PA MVR needs the last 4 of the SSN');
  let dv = await web('/api/drivers/' + paul);
  ok(dv.mvrNeeds.map((x) => x.key).join() === 'ssn4,zip,start', 'the driver page: still needed: last 4 of SSN, ZIP, start date');
  say(RITA, 'Please send the last 4 of your SSN for the MVR', PCHAT); await sleep(200);
  const m4 = mid; say(PAUL, '4321', PCHAT);
  ok(await until(async () => (await pg.query(`SELECT ssn4 FROM drivers WHERE id = $1`, [paul])).rows[0].ssn4 === '4321'), 'the 4 digits are saved');
  ok((await pg.query(`SELECT text FROM tg_messages WHERE chat_id = $1 AND msg_id = $2`, [PCHAT.id, m4])).rows[0].text === '[last 4 of SSN, hidden]', 'the saved message hides them');
  say(RITA, 'And your ZIP code for the drug test?', PCHAT); await sleep(200);
  say(PAUL, '19103', PCHAT);
  ok(await until(async () => (await pg.query(`SELECT zip FROM drivers WHERE id = $1`, [paul])).rows[0].zip === '19103'), 'the ZIP for the drug test is saved');
  const m9 = mid; say(PAUL, 'my social is 123456789', PCHAT); await sleep(800);
  ok((await pg.query(`SELECT text FROM tg_messages WHERE chat_id = $1 AND msg_id = $2`, [PCHAT.id, m9])).rows[0].text !== 'my social is 123456789', 'a full SSN is never saved');
  ok((tg.deleted || []).some((d) => d.chat_id === PCHAT.id && d.message_id === m9) && (await pg.query(`SELECT ssn4 FROM drivers WHERE id = $1`, [paul])).rows[0].ssn4 === '6789', 'a full SSN in the group: deleted, only the last 4 kept');
  ok(!inChat(n, PCHAT).length, 'watch and learn: the bot wrote nothing in the group');
  dv = await web('/api/drivers/' + paul);
  ok(dv.driver.licenseState === 'PA' && dv.driver.hasSsn4 && !('ssn4' in dv.driver) && dv.mvrNeeds.map((x) => x.key).join() === 'start', 'the driver page: PA, last 4 given (not sent with the page), only the start date missing');
  // "ready to roll on Monday": the start date on the website, from the chat
  say(PAUL, 'I will be ready to roll on Monday, taking the Greyhound', PCHAT);
  const ob1 = await until(async () => (await pg.query(`SELECT to_char(expected_arrival, 'YYYY-MM-DD') ea, extract(dow FROM expected_arrival)::int dow, arrival_by, arrival_note FROM onboarding WHERE driver_id = $1 AND expected_arrival IS NOT NULL`, [paul])).rows[0], 15000, 'start date');
  ok(ob1 && ob1.dow === 1 && ob1.arrival_by === 'ai', '"ready to roll on Monday": the start date is set to Monday');
  const note1 = await until(async () => (await pg.query(`SELECT arrival_note FROM onboarding WHERE driver_id = $1 AND arrival_note IS NOT NULL`, [paul])).rows[0]);
  ok(note1 && /Greyhound/.test(note1.arrival_note) && !/88812345/.test(note1.arrival_note), 'and the travel details (no ticket number)');
  ok((await pg.query(`SELECT text FROM notices WHERE user_id = $1 AND text LIKE 'Paul Penn: start date%'`, [rita])).rows.length === 0, 'no notification for it (it is in the bot history)');
  ok((await pg.query(`SELECT done FROM checklist WHERE driver_id = $1 AND key = 'arrival_date'`, [paul])).rows[0].done, 'the "Arrival date set" step ticks itself');
  // the team sets another date: the chat never overwrites it, the recruiter is told instead
  const tue = new Date(new Date(ob1.ea + 'T12:00:00Z').getTime() + 864e5).toISOString().slice(0, 10);
  await web(`/api/drivers/${paul}/onboarding`, { method: 'PATCH', body: { expectedArrival: tue } });
  ok(!(await pg.query(`SELECT arrival_by FROM onboarding WHERE driver_id = $1`, [paul])).rows[0].arrival_by, 'Rita changes it on the website (Tuesday): the team\'s date now');
  say(PAUL, 'actually Wednesday is better', PCHAT);
  ok(await until(async () => (await pg.query(`SELECT 1 FROM tg_log WHERE text LIKE 'The chat says the start is%'`)).rows.length === 1, 15000), 'the driver says Wednesday: the bot history shows the chat and the website differ (no notification)');
  ok((await pg.query(`SELECT extract(dow FROM expected_arrival)::int d FROM onboarding WHERE driver_id = $1`, [paul])).rows[0].d === 2, 'the team\'s date (Tuesday) stays');
  ok((await web(`/api/drivers/${paul}/ssn4`)).ssn4 === '6789', 'Show: the admin sees the 4 digits');
  ok((await pg.query(`SELECT 1 FROM driver_events WHERE driver_id = $1 AND text LIKE '%looked at the last 4 of SSN%'`, [paul])).rows.length === 1, 'and the look is in the history');
  const disp = (await web('/api/users', { method: 'POST', body: { name: 'Dee Dispatch', email: 'dee@example.com', password: 'dee-pass-12345', role: 'dispatcher' } }));
  const dl = await fetch(BASE + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'dee@example.com', password: 'dee-pass-12345' }) });
  if (disp.id) ok((await web(`/api/drivers/${paul}/ssn4`, { cookie: dl.headers.get('set-cookie').split(';')[0] })).status === 403, 'a dispatcher cannot see it');

  // the private link: the driver sends the 4 digits to the bot, not in the group
  await web(`/api/drivers/${paul}/mvr`, { method: 'PATCH', body: { ssn4: '' } });
  ok(!(await pg.query(`SELECT ssn4 FROM drivers WHERE id = $1`, [paul])).rows[0].ssn4, 'Delete on the website');
  const ln = await web(`/api/drivers/${paul}/ssn4-link`, { method: 'POST' });
  const code = (/start=(s4_\S+)/.exec(ln.url || '') || [])[1];
  ok(!!code && /fleethire_test_bot/.test(ln.url) && /last 4 digits/.test(ln.text), 'a private link to copy for the driver');
  n = tg.sent.length; priv(PAUL, '/start ' + code);
  ok(await until(() => sentSince(n).some((m) => m.chat_id === PAUL.id && /last 4 digits/.test(m.text))), 'the driver opens it: the bot asks privately');
  priv(PAUL, 'abc'); ok(await until(() => sentSince(n).some((m) => m.chat_id === PAUL.id && /just the last 4/.test(m.text))), 'not 4 digits: asks again');
  const pm = mid; priv(PAUL, '5555');
  ok(await until(async () => (await pg.query(`SELECT ssn4 FROM drivers WHERE id = $1`, [paul])).rows[0].ssn4 === '5555'), 'saved from the private chat');
  ok(!(await pg.query(`SELECT 1 FROM tg_messages WHERE chat_id = $1 AND msg_id = $2`, [PAUL.id, pm])).rows.length, 'and that private message is not kept');

  // run mode: the bot asks for what is missing (once)
  await pg.query(`UPDATE drivers SET zip = NULL WHERE id = $1`, [paul]);
  n = tg.sent.length; await web(`/api/drivers/${paul}/tg-mode`, { method: 'PATCH', body: { mode: 'run' } });
  ok(await until(() => inChat(n, PCHAT).some((m) => /What is your ZIP code\? We will book your drug test/i.test(m.text)), 10000), 'run mode: the bot asks for the ZIP code');
  await sleep(2500); ok(inChat(n, PCHAT).filter((m) => /ZIP code/.test(m.text)).length === 1, 'only once');
  // the 30 days
  await pg.query(`UPDATE drivers SET ssn4_at = now() - interval '31 days' WHERE id = $1`, [paul]);
  ok(await until(async () => !(await pg.query(`SELECT ssn4 FROM drivers WHERE id = $1`, [paul])).rows[0].ssn4, 5000), 'the last 4 are deleted after 30 days');
  ok((await web(`/api/drivers/${paul}/mvr`, { method: 'PATCH', body: { zip: '123' } })).status === 400, 'a wrong ZIP is refused');

  // ---------- working drivers' groups: more than 10 people ----------
  tg.counts = {};
  const hank = (await web('/api/drivers', { method: 'POST', body: { name: 'Hank Hired', source: 'Referral', phone: '2155550177' } })).id;
  await pg.query(`UPDATE drivers SET status = 'Hired' WHERE id = $1`, [hank]);
  const HCHAT = { id: -100720, type: 'supergroup', title: 'Hank Hired' }; tg.counts[HCHAT.id] = 14;
  n = tg.sent.length; added(HCHAT, UPD);
  ok(await until(async () => ((await pg.query(`SELECT driver_id, member_count, mode FROM tg_chats WHERE chat_id = $1`, [HCHAT.id])).rows[0] || {}).driver_id === hank), '14 people, "Hank Hired": the one active driver with that name, connected');
  ok((await pg.query(`SELECT member_count, mode FROM tg_chats WHERE chat_id = $1`, [HCHAT.id])).rows[0].mode === 'watch' && !inChat(n, HCHAT).length, 'watch and learn, nothing written');
  // a truck number in the title
  const t140 = (await web('/api/trucks', { method: 'POST', body: { unit: '140', details: '2023 Freightliner Cascadia' } })).id;
  const walt = (await web('/api/drivers', { method: 'POST', body: { name: 'Walt Worker', source: 'Referral' } })).id;
  await pg.query(`UPDATE drivers SET status = 'Hired' WHERE id = $1`, [walt]); await pg.query(`UPDATE trucks SET driver_id = $2 WHERE id = $1`, [t140, walt]);
  const TRK = { id: -100721, type: 'supergroup', title: 'Truck #140 updates' }; tg.counts[TRK.id] = 22;
  added(TRK, UPD);
  ok(await until(async () => ((await pg.query(`SELECT driver_id FROM tg_chats WHERE chat_id = $1`, [TRK.id])).rows[0] || {}).driver_id === walt), '"Truck #140 updates": the driver on truck 140');
  // a big group, but the website has the driver in onboarding: connected, no onboarding started, admins asked to check
  const ona = (await web('/api/drivers', { method: 'POST', body: { name: 'Ona Old', source: 'Indeed', phone: '6105550444' } })).id;
  await web('/api/drivers/' + ona, { method: 'PATCH', body: { status: 'Onboarding' } });
  const OCHAT = { id: -100722, type: 'supergroup', title: 'Ona Old 610 555 0444' }; tg.counts[OCHAT.id] = 12;
  n = tg.sent.length; added(OCHAT, UPD);
  ok(await until(async () => ((await pg.query(`SELECT driver_id FROM tg_chats WHERE chat_id = $1`, [OCHAT.id])).rows[0] || {}).driver_id === ona), 'Ona (in onboarding) by phone, 12 people: connected');
  await sleep(500);
  ok(!(await pg.query(`SELECT 1 FROM onb_cases WHERE driver_id = $1`, [ona])).rows.length && !inChat(n, OCHAT).length, 'no onboarding started there, nothing written');
  ok((await pg.query(`SELECT 1 FROM notices WHERE text LIKE '%has 12 people, so it looks like a working driver''s group, but Ona Old is "Onboarding"%'`)).rows.length >= 1, 'the admins are asked to check her status');
  say(PAUL, 'hello', OCHAT); await sleep(600); ok(!(await pg.query(`SELECT 1 FROM onb_cases WHERE driver_id = $1`, [ona])).rows.length, 'messages there do not start onboarding either');
  // nobody found in a big group: "Add as an active driver"
  const GCHAT = { id: -100723, type: 'supergroup', title: 'Gary Gone 484 555 0999' }; tg.counts[GCHAT.id] = 15;
  added(GCHAT, UPD);
  const gw = await until(async () => (await web('/api/tg/waiting')).waiting.find((w) => w.chatId == GCHAT.id));
  ok(gw && gw.big && gw.members === 15 && gw.newName === 'Gary Gone', 'nobody found, 15 people: waiting, offered as a new active driver');
  // learning who is who; how fast dispatchers answer
  const HANK = { id: 61, is_bot: false, first_name: 'Hank', last_name: 'Hired' }, DAN = { id: 62, is_bot: false, first_name: 'Dan', last_name: 'Dispatch' };
  say(HANK, 'Arrived at the shipper, door 12', HCHAT); await sleep(300); say(DAN, 'Thanks Hank, send the BOL when loaded', HCHAT);
  ok(await until(async () => ((await pg.query(`SELECT role FROM tg_people WHERE tg_id = 62`)).rows[0] || {}).role === 'dispatch', 15000), 'learned: Dan is a dispatcher');
  ok(((await pg.query(`SELECT role, driver_id FROM tg_people WHERE tg_id = 61`)).rows[0] || {}).driver_id === hank, 'learned: Hank is the driver of this group');
  await pg.query(`UPDATE tg_messages SET at = now() - interval '20 minutes' WHERE chat_id = $1 AND from_id = 61`, [HCHAT.id]);
  const ppl = (await web('/api/tg/people')).people;
  const dan = ppl.find((x) => x.tg_id === '62');
  ok(ppl[0].role === 'dispatch' && dan.msgs7 === 1 && dan.reply_min >= 19 && dan.reply_min <= 21, 'People: dispatchers first, Dan answers the driver in about 20 min');
  // load updates and how the dispatchers work
  ok(await until(async () => (await pg.query(`SELECT status FROM tg_updates WHERE chat_id = $1`, [HCHAT.id])).rows.some((x) => x.status === 'at_pickup')), 'load update seen: at the shipper');
  say(HANK, 'Rolling, ETA 4 PM', HCHAT);
  ok(await until(async () => (await pg.query(`SELECT eta FROM tg_updates WHERE chat_id = $1 AND status = 'rolling'`, [HCHAT.id])).rows[0]), 'and "Rolling, ETA 4 PM"');
  const lesson = (await web('/api/tg/knowledge')).knowledge.find((x) => x.kind === 'dispatch');
  ok(lesson && /arrives at the shipper/.test(lesson.question) && lesson.review && !lesson.active, 'a dispatching practice learned, waiting for approval');
  const ad = await web('/api/active/' + hank);
  ok(ad.updates && ad.updates[0].status === 'rolling' && ad.updates[0].eta === '4 PM', 'the active driver page: the latest load update');
  ok(((await web('/api/tg/chats')).chats.find((c) => c.chatId == HCHAT.id).lastUpdate || {}).status === 'rolling', 'the groups list: the latest update');
  // cheaper reading: "ok" and 👍 need no AI call; groups are read by the cheaper model with its instructions cached
  const hd0 = (AI.dg || {})['Hank Hired'] || 0;
  say(HANK, 'ok', HCHAT); say(DAN, '👍', HCHAT);
  ok(await until(async () => (await pg.query(`SELECT bool_and(digested) x FROM tg_messages WHERE chat_id = $1`, [HCHAT.id])).rows[0].x, 15000) && ((AI.dg || {})['Hank Hired'] || 0) === hd0, '"ok" and 👍: marked read without an AI call');
  ok(AI.lastDigest && AI.lastDigest.model === 'claude-haiku-5-5' && AI.lastDigest.cached, 'the groups are read by Haiku, with the instructions cached');
  // the case playbook: a breakdown on the NJ Turnpike
  ok((await web('/api/playbooks')).playbooks.length >= 11, 'the playbook starts with the common road cases');
  const njTow = (await web('/api/places', { method: 'POST', body: { name: 'Turnpike Towing', kind: 'tow', services: 'heavy tow', phone: '7325550188', city: 'Edison', state: 'NJ' } })).id;
  say(HANK, 'Truck broke down on the turnpike near exit 7A, waiting for amazon roadside', HCHAT);
  const cs = await until(async () => ((await web('/api/cases')).cases || []).find((c) => c.driver_id === hank), 15000);
  ok(AI.playbook && cs && /Turnpike/.test(cs.title) && cs.next === 1 && cs.steps.length === 6 && cs.rules.some((r) => /never leave him waiting on the shoulder/.test(r)), 'the bot opens the case "Breakdown on the NJ Turnpike" with its steps and if/else rules');
  const csd = await until(async () => ((await web('/api/cases')).cases || []).find((c) => c.id === cs.id && c.draft), 15000);
  ok(csd && /Are you safe/.test(csd.draft.text) && !tg.sent.some((m) => /Are you safe/.test(m.text)), 'Watch: the message for the driver waits on the website');
  ok(cs.state === 'NJ' && (cs.nearby || []).some((p) => p.name === 'Turnpike Towing'), 'the case knows it is in NJ and shows the towing we have there');
  ok((await pg.query(`SELECT 1 FROM notices WHERE text LIKE 'Hank Hired: Breakdown on the NJ Turnpike%'`)).rows.length >= 1, 'the team is told, with the first step');
  say(HANK, 'Ok I moved to the service area, truck still runs rough', HCHAT);
  const cs2 = await until(async () => { const c = ((await web('/api/cases')).cases || []).find((x) => x.id === cs.id); return c && c.next === 3 ? c : null; }, 15000);
  ok(cs2 && cs2.done.includes(2) && /Molly Pitcher/.test(cs2.note), 'he moved off the Turnpike: steps 1 and 2 done, next is calling road service');
  await pg.query(`UPDATE tg_cases SET step_since = now() - interval '45 minutes' WHERE id = $1`, [cs.id]);
  ok(await until(async () => (await pg.query(`SELECT 1 FROM notices WHERE text LIKE 'Hank Hired: Breakdown on the NJ Turnpike%Step 3 is waiting%'`)).rows.length >= 1, 15000), 'step 3 waits longer than 30 min: raised with the team');
  ok((await web('/api/cases/' + cs.id + '/step', { method: 'POST', body: { step: 3 } })).ok && (await web('/api/cases/' + cs.id + '/step', { method: 'POST', body: { step: 4 } })).ok, 'the dispatcher ticks steps 3 and 4 on the website');
  const cs3 = ((await web('/api/cases')).cases || []).find((x) => x.id === cs.id);
  ok(cs3.next === 5, 'next: tell Amazon about the delay');
  const n5 = tg.sent.length; const d4 = (await pg.query(`SELECT id FROM tg_drafts WHERE chat_id = $1 AND kind = 'case' AND state = 'open'`, [HCHAT.id])).rows[0];
  if (d4) await web('/api/cases/drafts/' + d4.id + '/skip', { method: 'POST' });
  ok((await web('/api/cases/' + cs.id + '/close', { method: 'POST', body: { note: 'Fixed at the service area', lesson: 'On the Turnpike, move the truck off before calling road service.', cost: 1200, placeId: njTow, rate: 'good' } })).ok, 'resolved, with what to do next time');
  const cst = await web('/api/cases/stats?days=30'); const k1 = cst.kinds.find((x) => /Turnpike/.test(x.label));
  ok(k1 && k1.cases === 1 && +k1.cost === 1200 && cst.places.some((x) => x.label === 'Turnpike Towing'), 'Times and costs: the case, its cost and the towing company');
  ok(((await web('/api/places')).places.find((p) => p.id === njTow) || {}).good === 1, 'the towing company gets a 👍');
  ok((await pg.query(`SELECT 1 FROM tg_knowledge WHERE question = 'Case: Breakdown on the NJ Turnpike or Garden State Parkway' AND review AND NOT active`)).rows.length === 1, 'the lesson waits in Knowledge to approve');
  ok(((await web('/api/cases?status=closed')).cases || []).some((x) => x.id === cs.id), 'listed under Closed, last 7 days');
  const pbs = (await web('/api/playbooks')).playbooks; const tp = pbs.find((x) => x.key === 'breakdown_toll_road');
  ok((await web('/api/playbooks/' + tp.id, { method: 'PUT', body: { title: tp.title, when: tp.when_text, steps: [...tp.steps, { text: 'Send the repair invoice to accounting', driver: '', wait: 0 }], rules: tp.rules } })).ok
    && (await web('/api/playbooks')).playbooks.find((x) => x.id === tp.id).steps.length === 7, 'an admin adds a step to the playbook');
  // shops and services from the group
  say(DAN, 'Use Mikes Diesel in Baltimore for the DPF, (410) 555-0199', HCHAT);
  const md = await until(async () => ((await web('/api/places')).places || []).find((p) => p.name === 'Mikes Diesel Repair'), 15000);
  ok(md && md.state === 'MD' && md.services.includes('DPF cleaning') && md.source === 'ai' && md.area === 'Baltimore area', 'a shop shared in the group goes to Shops & services: what they fix, where');
  say(HANK, 'Truck fixed at Mikes Diesel, $850, good job', HCHAT);
  const md2 = await until(async () => { const p = ((await web('/api/places')).places || []).find((x) => x.name === 'Mikes Diesel Repair'); return p && p.good === 1 ? p : null; }, 15000);
  ok(md2 && +md2.last_cost === 850 && md2.uses === 1 && (await web('/api/places')).places.filter((x) => x.name === 'Mikes Diesel Repair').length === 1, 'how it went and what it cost, on the same shop (no duplicate)');
  // the orientation day
  await pg.query(`INSERT INTO onboarding (driver_id, arrived_on) VALUES ($1, (now() AT TIME ZONE 'America/New_York')::date) ON CONFLICT (driver_id) DO UPDATE SET arrived_on = EXCLUDED.arrived_on`, [hank]);
  ok(((await web('/api/active/' + hank)).orientation || []).length === 8, 'he arrived: the orientation day list (8 steps)');
  say(HANK, 'ELD works, I am logged in', HCHAT);
  ok(await until(async () => ((await web('/api/active/' + hank)).orientation || []).some((x) => x.key === 'or_eld' && x.done && /AI/.test(x.done_by)), 15000), 'the bot ticks "ELD works" from the group');
  ok((await web('/api/orientation/' + hank + '/or_fuel', { method: 'POST', body: { done: true } })).orientation.some((x) => x.key === 'or_fuel' && x.done), 'the dispatcher ticks "Fuel card given"');
  // home time: going home, the question 2 days before he comes back, back on the road
  say(HANK, 'I am going home tomorrow, back in 2 days, need a ticket', HCHAT);
  const ht = await until(async () => ((await web('/api/hometime')).now || []).find((h) => h.driver_id === hank), 15000);
  ok(ht && ht.status === 'planned' && ht.back_on && ht.needs_ticket, 'home time: going home, back date, needs a ticket');
  ok(await until(async () => (await pg.query(`SELECT 1 FROM tg_drafts WHERE driver_id = $1 AND kind = 'remind' AND draft LIKE '%coming back on%'`, [hank])).rows.length === 1, 15000), '2 days before he comes back: the question for him waits on the website (Watch)');
  ok(await until(async () => (await pg.query(`SELECT 1 FROM notices WHERE text LIKE 'Hank Hired comes back%book his ticket%'`)).rows.length >= 1, 15000), 'and the recruiter / dispatcher is told to confirm and book the ticket');
  say(HANK, 'I am back on the road now', HCHAT);
  ok(await until(async () => !((await web('/api/hometime')).now || []).some((h) => h.driver_id === hank), 15000), 'back on the road: off the home time list');
  // leaving signs
  say(HANK, 'Got an offer from another company, thinking about it', HCHAT);
  const rkd = await until(async () => { const x = ((await web('/api/active')).drivers || []).find((d) => d.id === hank); return x && x.risk && x.risk.level === 'high' ? x : null; }, 15000);
  ok(rkd && rkd.risk.reasons.some((r) => /another offer/.test(r)), 'May leave: another offer (high)');
  ok(await until(async () => (await pg.query(`SELECT 1 FROM notices WHERE kind = 'leaving' AND text LIKE 'Hank Hired may leave%'`)).rows.length >= 1, 15000), 'his recruiter and the admins are told to call him');
  ok((await web('/api/active/' + hank + '/leaving-ok', { method: 'POST' })).ok && !(((await web('/api/active')).drivers.find((d) => d.id === hank) || {}).risk || { reasons: [] }).reasons.some((r) => /another offer/.test(r)), 'Talked to him: the signs are cleared');
  // the driver's word
  say(HANK, 'I will be at the receiver by 6 AM', HCHAT);
  ok(await until(async () => (await pg.query(`SELECT 1 FROM tg_promises WHERE driver_id = $1 AND state = 'open'`, [hank])).rows.length, 15000), 'a promise: "be at the receiver by 6 AM"');
  say(HANK, 'Sorry, overslept, will be there at 8', HCHAT);
  ok(await until(async () => (await pg.query(`SELECT 1 FROM tg_promises WHERE driver_id = $1 AND state = 'broken'`, [hank])).rows.length, 15000), 'not kept: overslept');
  const ad2 = await web('/api/active/' + hank);
  ok(ad2.promises[0].state === 'broken' && ad2.word.broken === 1, 'the active driver page: Keeps his word, 0 of 1');
  // checking the load updates; the dispatch autopilot
  const upd = (await web('/api/tg/chats/' + HCHAT.id)).updates;
  ok((await web('/api/tg/updates/' + upd[0].id, { method: 'POST', body: { ok: true } })).ok && (await web('/api/tg/updates/' + upd[1].id, { method: 'POST', body: { ok: false } })).ok, 'the team checks two load updates: right, wrong');
  const dr = await web('/api/tg/dispatch-readiness');
  ok(dr.groups.groups >= 2 && dr.updates.ok === 1 && dr.updates.wrong === 1 && dr.updates.accuracy === 0.5 && dr.practices.waiting >= 1 && dr.promises.broken === 1 && !dr.ready, 'Dispatch autopilot: groups, 50% read right, 1 practice to approve, 1 promise broken, still learning');
  say(DAN, 'Ok Hank, let me know when you are rolling', HCHAT); say(DAN, 'Send me the ETA please', HCHAT);
  ok(await until(async () => ((await web('/api/tg/dispatch-readiness')).dispatchers.find((x) => x.name === 'Dan Dispatch') || {}).profile, 15000), 'Dan\'s dispatcher profile is written');
  const dd = (await web('/api/tg/dispatch-readiness')).dispatchers.find((x) => x.name === 'Dan Dispatch');
  ok(dd.profile.tone === 'friendly' && dd.profile.update_habits.length && dd.msgs30 >= 1, 'with tone, how he runs updates, messages');
  // a dispatcher the bot learned gets a website account (no login yet), the admins are told
  const danU = await until(async () => (await pg.query(`SELECT u.id, u.email, u.role, u.from_tg FROM tg_people p JOIN users u ON u.id = p.user_id WHERE p.tg_id = $1`, [DAN.id])).rows[0], 15000);
  ok(danU && danU.role === 'dispatcher' && /@no-login\.fleethire$/.test(danU.email) && +danU.from_tg === DAN.id, 'Dan gets a dispatcher account made by the bot, nobody can sign in with it yet');
  ok((await pg.query(`SELECT 1 FROM notices WHERE text LIKE 'Dan Dispatch writes as a dispatcher%'`)).rows.length >= 1, 'the admins are told to give him a login');
  ok((await fetch(BASE + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: danU.email, password: 'whatever-123' }) })).status !== 200, 'no sign in with the made-up email');
  const tdp = (await web('/api/team/dispatchers?period=7d')).people.find((x) => x.id === danU.id);
  ok(tdp && tdp.msgs >= 2 && tdp.noLogin && tdp.review && tdp.review.goal, 'Team → Dispatchers: Dan with his messages, no login yet, his review');
  // his work review
  const rv = await web('/api/tg/dispatchers/u' + danU.id);
  ok(rv.profile && rv.profile.feedback.goal && rv.profile.scores.length === 2 && rv.stats.msgs >= 2 && rv.user.noLogin && rv.history.length === 1, 'work review: scores, feedback to give, his numbers, linked account');
  say(DAN, 'Hank, call me when you are empty', HCHAT);
  await until(async () => +(await pg.query(`SELECT count(*) n FROM tg_messages WHERE from_id = $1 AND text IS NOT NULL`, [DAN.id])).rows[0].n >= 3, 15000);
  const rvn = await web('/api/tg/dispatchers/' + DAN.id + '/review', { method: 'POST' }); ok(rvn.ok, 'Review again now ' + (rvn.ok ? '' : JSON.stringify(rvn)));
  const rv2 = await web('/api/tg/dispatchers/' + DAN.id);
  ok(rv2.history.length === 2 && rv2.profile.trend.direction === 'better', 'two reviews: the trend shows');
  ok(await until(async () => (await pg.query(`SELECT 1 FROM notices WHERE text LIKE 'Dispatcher Dan Dispatch: Told a driver%'`)).rows.length === 1), 'a red flag: the admins are told (once)');
  // the admin gives him a login; he sees his own coaching with the goal
  ok((await web('/api/users/' + danU.id, { method: 'PATCH', body: { email: 'dan@example.com', password: 'dan-pass-12345' } })).ok, 'the admin gives Dan an email and password');
  const dnl = await fetch(BASE + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'dan@example.com', password: 'dan-pass-12345' }) });
  const dco = dnl.status === 200 ? await web('/api/me/coaching', { cookie: dnl.headers.get('set-cookie').split(';')[0] }) : {};
  ok(dco.coaching && dco.coaching.goal === 'ETA asked at every pickup' && dco.coaching.improve.length && /ETA as soon as/.test(dco.coaching.tip), 'Dan signs in and sees his own coaching, goal and this week\'s tip');
  ok((await web('/api/tg/dispatchers/' + DAN.id, { cookie: dnl.headers.get('set-cookie').split(';')[0] })).status === 403, 'but not the admin review');
  // someone with an account already: linked by name, no second account
  await pg.query(`INSERT INTO tg_people (tg_id, name, role) VALUES (64, 'Dee Dispatch', 'dispatch') ON CONFLICT (tg_id) DO UPDATE SET role = 'dispatch', user_id = NULL`);
  ok(await until(async () => +((await pg.query(`SELECT user_id FROM tg_people WHERE tg_id = 64`)).rows[0] || {}).user_id === disp.id, 15000) && (await pg.query(`SELECT 1 FROM users WHERE from_tg = 64`)).rows.length === 0, 'Dee writes as a dispatcher: linked to her account, none made');
  ok((await web('/api/tg/autopilot', { method: 'PUT', body: { workMode: 'updater' } })).ok && (await web('/api/tg/dispatch-readiness')).settings.workMode === 'updater', 'new working groups can start in Updater');
  const U2 = { id: -100724, type: 'supergroup', title: 'Walt Worker 2' }; tg.counts[U2.id] = 11;
  added(U2, UPD);
  ok(await until(async () => ((await pg.query(`SELECT mode FROM tg_chats WHERE chat_id = $1 AND driver_id = $2`, [U2.id, walt])).rows[0] || {}).mode === 'updater'), 'and they do');
  await web('/api/tg/autopilot', { method: 'PUT', body: { workMode: 'watch' } });
  // an onboarding group whose driver is hired: it becomes a dispatch group, the bot learns dispatching there
  await web('/api/drivers/' + nina.id, { method: 'PATCH', body: { status: 'Hired' } });
  ok(await until(async () => (await web('/api/tg/log?chat=' + NCHAT.id)).log.some((x) => /is active now: this is the driver's dispatch group/.test(x.text))), 'Nina hired: her group is now a dispatch group (history)');
  const w0 = AI.working; say(PAUL, 'test message', NCHAT);
  ok(await until(() => AI.working > w0, 15000), 'and the bot reads it as a working group (learns updates)');
  // the group page; updater mode
  const gp = await web('/api/tg/chats/' + HCHAT.id);
  ok(gp.chat.working && gp.chat.members === 14 && gp.chat.mode === 'watch' && gp.chat.learning.msgs >= 3 && gp.chat.learning.dispatchers === 1 && gp.chat.learning.updates >= 2 && gp.chat.learning.lessons >= 1 && gp.updates.length >= 2, 'the group page: working group, 14 people, 3 messages read, 1 dispatcher, 2 load updates, 1 practice');
  n = tg.sent.length; say(HANK, 'loaded CONTAINER ABCU9', HCHAT);
  ok(await until(async () => (await pg.query(`SELECT 1 FROM tg_alerts WHERE chat_id = $1`, [HCHAT.id])).rows.length, 15000), 'watch: the container mix-up is an alert on the website');
  await sleep(500); ok(!inChat(n, HCHAT).length, 'and nothing is written in the group');
  ok((await web(`/api/tg/chats/${HCHAT.id}/mode`, { method: 'PATCH', body: { mode: 'updater' } })).ok, 'switch to 🚚 Updater on the website');
  n = tg.sent.length; say(HANK, 'second one CONTAINER ABCU9', HCHAT);
  ok(await until(() => inChat(n, HCHAT).some((m) => /is ABCU9 the right container\?/.test(m.text)), 15000), 'updater: the bot asks the driver about the container');
  n = tg.sent.length; say(RITA, '/mode', HCHAT);
  const mb = await until(() => inChat(n, HCHAT).find((m) => /Now: 🚚 Updater/.test(m.text)));
  ok(mb && /^✓ 🚚/.test(mb.reply_markup.inline_keyboard[1][0].text), '/mode in a working group: Watch and learn / Updater');
  say(RITA, '/mode watch', HCHAT);
  ok(await until(async () => (await pg.query(`SELECT mode FROM tg_chats WHERE chat_id = $1`, [HCHAT.id])).rows[0].mode === 'watch'), '/mode watch: back to watching');

  // ---------- /empty: the empty trucks ----------
  const co = (await pg.query(`INSERT INTO companies (name) VALUES ('Bobtail Trucking') RETURNING id`)).rows[0].id;
  await pg.query(`INSERT INTO trucks (unit, company_id) VALUES ('T7', $1), ('T9', $1)`, [co]);
  const cody = (await web('/api/drivers', { method: 'POST', body: { name: 'Cody Coming', source: 'Indeed' } })).id;
  await web('/api/drivers/' + cody, { method: 'PATCH', body: { status: 'Onboarding' } });
  await pg.query(`UPDATE trucks SET driver_id = $1 WHERE unit = 'T9'`, [cody]); // Cody is coming for T9
  n = tg.sent.length; priv(RITA, '/empty');
  const em = await until(() => sentSince(n).find((m) => m.chat_id === RITA.id && /empty truck/.test(m.text)));
  ok(em && /<b>Bobtail Trucking<\/b> \(2\)/.test(em.text) && /<b>T7<\/b>/.test(em.text) && /coming: Cody Coming/.test(em.text) && /a day/.test(em.text), '/empty in a private chat: the empty trucks by company, the cost, who is coming');
  n = tg.sent.length; priv(RITA, 'empty');
  ok(await until(() => sentSince(n).some((m) => m.chat_id === RITA.id && /empty truck/.test(m.text))), 'just "empty" works too');
  n = tg.sent.length; say(RITA, '/empty', HCHAT);
  ok(await until(() => sentSince(n).some((m) => String(m.chat_id) === String(RITA.id) && /empty truck/.test(m.text))) && !inChat(n, HCHAT).length, 'in a driver\'s group: sent to Rita privately, nothing in the group');
  n = tg.sent.length; priv(X, '/empty');
  ok(await until(() => sentSince(n).some((m) => m.chat_id === X.id && /Only our team/.test(m.text))), 'someone not on the team: refused');
  n = tg.sent.length; say(HANK, '/empty', HCHAT); await sleep(600);
  { const got = sentSince(n); const mine = got.filter((m) => [String(HANK.id), String(HCHAT.id)].includes(String(m.chat_id)) || /empty truck|Only our team/.test(m.text || '')); // another job of the bot may write to someone else in these 600 ms: that is not an answer to him
    ok(!mine.length, 'a driver typing it: nothing' + (got.length ? ' (sent meanwhile: ' + got.map((m) => m.chat_id + ' ' + String(m.text || '').slice(0, 60)).join(' | ') + ')' : '')); }

  // ---------- /onboard and management groups ----------
  await pg.query(`UPDATE drivers SET amazon_step = 'verified', mode = 'Owner-operators', truck_year = 2021, truck_model = 'Freightliner Cascadia' WHERE id = $1`, [paul]);
  const cara = (await web('/api/drivers', { method: 'POST', body: { name: 'Cara Company', source: 'Indeed' } })).id;
  await web('/api/drivers/' + cara, { method: 'PATCH', body: { status: 'Onboarding' } });
  await pg.query(`UPDATE drivers SET amazon_step = 'verified', mode = 'Company drivers' WHERE id = $1`, [cara]);
  await pg.query(`UPDATE drivers SET amazon_step = 'accurate', amazon_log = jsonb_build_object('accurate', (now() - interval '6 hours')::text), owner_id = $2 WHERE id = $1`, [cody, rita]);
  await pg.query(`UPDATE tg_people SET user_id = $1 WHERE tg_id = 11`, [rita]); // Rita's Telegram is Rita on the website
  n = tg.sent.length; priv(RITA, '/onboard');
  const ob = await until(() => sentSince(n).find((m) => String(m.chat_id) === String(RITA.id) && /Onboarding: \d+<\/b>/.test(m.text)), 20000);
  ok(ob && /<b>Amazon verified<\/b> \(2\)\nCD \(1\)\nCara Company — no start date\nOO \(1\)\nPaul Penn — [A-Z][a-z]{2} \d+\n/.test(ob.text), 'plain: Amazon verified → CD, OO; name and start date');
  ok(ob && /<b>Amazon pending<\/b> \(2\)/.test(ob.text) && /Cody Coming — no start date/.test(ob.text) && !/[🟢🟡🔴✈️🗓📝💬]|Rita|Background check/.test(ob.text), 'Amazon pending too; no icons, scores, recruiters or stats');
  const MCHAT = { id: -100740, type: 'supergroup', title: 'Management Team' };
  // the morning report window (3 hours from its time) must not be now, or it posts the moment the group connects
  await web('/api/tg/autopilot', { method: 'PUT', body: { teamReportAt: new Date(Date.now() + 6 * 3600000).toLocaleTimeString('en-GB', { timeZone: 'America/New_York', hour: '2-digit', minute: '2-digit' }) } });
  n = tg.sent.length; added(MCHAT, RITA);
  ok(await until(async () => ((await pg.query(`SELECT kind FROM tg_chats WHERE chat_id = $1`, [MCHAT.id])).rows[0] || {}).kind === 'management'), '"Management Team" added by Rita: our team\'s group');
  await sleep(500);
  ok(!inChat(n, MCHAT).length, 'silent when connected');
  n = tg.sent.length; say(RITA, '/onboard', MCHAT);
  ok(await until(() => inChat(n, MCHAT).some((m) => /Onboarding: \d+<\/b>/.test(m.text))), '/onboard in the management group: posted there');
  // the morning report and follow-ups
  await pg.query(`UPDATE drivers SET callback_state = 'due', callback_at = now() - interval '1 hour', callback_said = '3 PM' WHERE id = $1`, [cody]);
  const codyStep = (await pg.query(`SELECT amazon_step FROM drivers WHERE id = $1`, [cody])).rows[0].amazon_step;
  await pg.query(`UPDATE drivers SET amazon_step = 'invite', amazon_log = jsonb_build_object('invite', (now() - interval '6 days')::text) WHERE id = $1`, [cody]);
  const nowT = new Date(Date.now() - 60000).toLocaleTimeString('en-GB', { timeZone: (await pg.query(`SELECT value FROM settings WHERE key = 'tz'`)).rows[0]?.value || 'America/New_York', hour: '2-digit', minute: '2-digit' });
  await pg.query(`DELETE FROM tg_state WHERE key LIKE 'mreport:%'`); // run between 9 and 12 ET, the default 9:00 report already went out earlier in this test
  n = tg.sent.length; ok((await web('/api/tg/autopilot', { method: 'PUT', body: { teamReportAt: nowT } })).ok, 'morning report time set');
  ok(await until(() => inChat(n, MCHAT).some((m) => /Good morning, team/.test(m.text)), 15000), 'the morning report is posted');
  ok(await until(() => inChat(n, MCHAT).some((m) => /🔔 @rita_r: Cody Coming has been on "Invite sent" with Amazon for 6 days/.test(m.text)), 15000), 'follow-up: Amazon stuck, Rita tagged');
  ok(await until(() => inChat(n, MCHAT).some((m) => /🔔 @rita_r missed the call-back to Cody Coming/.test(m.text)), 15000), 'follow-up: a missed call-back');
  await sleep(2500); ok(inChat(n, MCHAT).filter((m) => /Invite sent" with Amazon/.test(m.text)).length === 1, 'each follow-up once a day');
  await pg.query(`UPDATE drivers SET callback_state = NULL, amazon_step = $2, amazon_log = jsonb_build_object($2::text, (now() - interval '6 days')::text) WHERE id = $1`, [cody, codyStep]);
  // ---------- /oil ----------
  await pg.query(`UPDATE trucks SET odometer = 412500 WHERE unit = '140'`);
  await pg.query(`INSERT INTO truck_events (truck_id, kind, title, status, odometer, at, fixed_at, done_on) SELECT id, 'oil_change', 'Oil change', 'fixed', 386000, now() - interval '40 days', now() - interval '40 days', (now() - interval '40 days')::date FROM trucks WHERE unit = '140'`);
  await pg.query(`UPDATE trucks SET odometer = 120400 WHERE unit = 'T7'`);
  await pg.query(`INSERT INTO truck_events (truck_id, kind, title, status, odometer, at, fixed_at, done_on) SELECT id, 'oil_change', 'Oil change', 'fixed', 110000, now() - interval '10 days', now() - interval '10 days', (now() - interval '10 days')::date FROM trucks WHERE unit = 'T7'`);
  n = tg.sent.length; priv(RITA, '/oil');
  const oil = await until(() => sentSince(n).find((m) => String(m.chat_id) === String(RITA.id) && /Oil changes: \d+ trucks/.test(m.text)));
  ok(oil && /<b>Overdue<\/b> \(1\)\n140 — Walt Worker — now 412,500 mi — done at 386,000 mi on \w+ \d+ — due at 411,000 mi \(1,500 over\)/.test(oil.text), '/oil: overdue first: truck, driver, miles now, done at, due at (miles over)');
  ok(oil && /T7 — no driver — now 120,400 mi — done at 110,000 mi on \w+ \d+ — due at 135,000 mi \(14,600 left\), by \w+ \d+/.test(oil.text) && /<b>No oil change on record<\/b>/.test(oil.text), 'OK trucks with miles left and the date; trucks with no oil change on record');
  n = tg.sent.length; priv(X, '/oil');
  ok(await until(() => sentSince(n).some((m) => m.chat_id === X.id && /Only our team/.test(m.text))), 'not for people outside the team');

  // ---------- the chance to make it: how the driver responds ----------
  await pg.query(`UPDATE tg_messages SET at = at - interval '3 days' WHERE chat_id = $1`, [PCHAT.id]);
  say(RITA, 'Paul, are you there?', PCHAT); await sleep(300); say(RITA, 'Paul, please call me back', PCHAT);
  for (let i = 0; i < 3; i++) await pg.query(`INSERT INTO notes (driver_id, user_id, body, kind, outcome) VALUES ($1, $2, 'called', 'call', 'No answer')`, [cody, rita]);
  const lr = await until(async () => { const r = (await web('/api/drivers/' + paul)).reach; return r && r.unanswered >= 2 ? r : null; });
  ok(lr && lr.silentDays === 3 && lr.unanswered === 2 && lr.level !== 'likely' && lr.reasons.some((x) => /silent 3 days, 2 messages unanswered/.test(x.text)), 'Paul silent 3 days, 2 of our messages unanswered: his chance drops, with the reasons');
  const cr = (await web('/api/drivers/' + cody)).reach;
  ok(cr && cr.calls.noAnswer === 3 && cr.reasons.some((x) => /not reachable by phone/.test(x.text)), 'Cody: 3 calls not answered this week');
  const obl = await web('/api/onboarding');
  ok(obl.drivers.every((d) => d.reach && typeof d.reach.score === 'number'), 'the onboarding page shows each driver\'s chance');
  await sleep(2500); ok(!inChat(0, MCHAT).some((m) => /has been silent|of our messages unanswered/.test(m.text)), 'management group: a driver not answering us is not alerted');
  n = tg.sent.length; priv(RITA, '/onboard');
  const ob2 = await until(() => sentSince(n).find((m) => String(m.chat_id) === String(RITA.id) && /Onboarding: \d+<\/b>/.test(m.text)), 20000);
  ok(ob2 && /Paul Penn — [A-Z][a-z]{2} \d+/.test(ob2.text) && !/🔇/.test(ob2.text), '/onboard stays plain (the chance and the silence are on the website and in the follow-ups)');

  // someone not on the team adds the bot to a team group: the website connects it
  const OPS = { id: -100741, type: 'supergroup', title: 'Ops office' };
  added(OPS, X);
  const ow = await until(async () => (await web('/api/tg/waiting')).waiting.find((w) => w.chatId == OPS.id));
  ok(ow && ow.kind === 'management', 'added by someone not connected: waiting as a management group');
  await web('/api/tg/waiting/' + ow.id, { method: 'POST', body: { kind: 'management' } });
  ok(((await pg.query(`SELECT kind FROM tg_chats WHERE chat_id = $1`, [OPS.id])).rows[0] || {}).kind === 'management', 'connected on the website');
  ok((await web(`/api/tg/chats/${MCHAT.id}/report`, { method: 'POST' })).ok, '"Send the onboarding list now" on the group page');

  // ---------- ELD and accounting groups ----------
  const ella = (await web('/api/drivers', { method: 'POST', body: { name: 'Ella Evans', source: 'Referral' } })).id;
  await pg.query(`UPDATE drivers SET status = 'Hired' WHERE id = $1`, [ella]);
  const E1 = { id: -100730, type: 'supergroup', title: 'Ella Evans - ELD team +1 215 555 0999' };
  added(E1, X); // someone not connected; the phone is not on the website
  ok(await until(async () => ((await pg.query(`SELECT kind, driver_id FROM tg_chats WHERE chat_id = $1`, [E1.id])).rows[0] || {}).kind === 'eld'), '"Ella Evans - ELD team +1 215…": the ELD word is seen, Ella (active) found by name, connected as her ELD group');
  ok(((await pg.query(`SELECT driver_id FROM tg_chats WHERE chat_id = $1`, [E1.id])).rows[0] || {}).driver_id === ella, 'to Ella');
  await sleep(800); ok(!tg.sent.some((m) => String(m.chat_id) === String(E1.id)) && (await pg.query(`SELECT mode FROM tg_chats WHERE chat_id = $1`, [E1.id])).rows[0].mode === 'watch', 'Ella is already active: silent, no ELD setup messages, reads only');
  say(PAUL, 'logs look fine today', E1); await sleep(800); ok(!tg.sent.some((m) => String(m.chat_id) === String(E1.id)), 'messages there get no answer from the bot');
  const E2 = { id: -100731, type: 'supergroup', title: 'Аccounting Ella Evans' }; // Cyrillic А
  added(E2, X);
  ok(await until(async () => ((await pg.query(`SELECT kind, driver_id FROM tg_chats WHERE chat_id = $1`, [E2.id])).rows[0] || {}).kind === 'accounting'), '"Аccounting" typed on a Russian keyboard: her accounting group');
  await sleep(800); ok(!tg.sent.some((m) => String(m.chat_id) === String(E2.id)), 'her accounting group: silent too');
  // switched on from the website: the ELD setup starts
  ok((await web(`/api/tg/chats/${E1.id}/mode`, { method: 'PATCH', body: { mode: 'updater' } })).ok && (await until(() => tg.sent.some((m) => String(m.chat_id) === String(E1.id)))), 'switched on on the group page: the ELD setup posts');
  await web(`/api/tg/chats/${E1.id}/mode`, { method: 'PATCH', body: { mode: 'watch' } });
  // ---------- papers: uploaded on the website, shared in the ELD group with /info ----------
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64').toString('base64');
  const up1 = await web('/api/docs', { method: 'POST', body: { driverId: ella, kind: 'cdl', name: 'ella-cdl.png', mime: 'image/png', data: png } });
  ok(up1.doc && up1.doc.kind === 'cdl', 'CDL uploaded on the website');
  ok((await web('/api/docs', { method: 'POST', body: { driverId: ella, kind: 'cdl', name: 'x.exe', mime: 'application/x-msdownload', data: png } })).status === 400, 'only photos and PDFs');
  const tE = (await pg.query(`INSERT INTO trucks (unit, details, vin, plate) VALUES ('E22', '2022 Volvo VNL', '4V4NC9EH1NN000001', 'PA 12345') RETURNING id`)).rows[0].id;
  await pg.query(`UPDATE trucks SET driver_id = $1 WHERE id = $2`, [ella, tE]);
  await pg.query(`UPDATE drivers SET phones = ARRAY['2155550999'], emails = ARRAY['ella@example.com'] WHERE id = $1`, [ella]);
  const pdf = Buffer.from('%PDF-1.4 test registration').toString('base64');
  ok((await web('/api/docs', { method: 'POST', body: { truckId: tE, kind: 'registration', name: 'e22-registration.pdf', mime: 'application/pdf', data: pdf } })).doc, 'truck registration uploaded');
  const fl = await fetch(BASE + '/api/docs/' + up1.doc.id + '/file', { headers: { Cookie: cookie } });
  ok(fl.ok && fl.headers.get('content-type') === 'image/png', 'the file opens on the website');
  n = tg.sent.length; const f0 = (tg.files_sent || []).length;
  say(PAUL, '/info', E1); await sleep(700);
  ok(!sentSince(n).length && (tg.files_sent || []).length === f0, 'someone not on the team types /info: nothing');
  say(RITA, '/info', E1);
  const info = await until(() => sentSince(n).find((m) => String(m.chat_id) === String(E1.id) && /🪪 <b>Ella Evans<\/b>/.test(m.text)));
  ok(info && /📞 \(215\) 555-0999/.test(info.text) && /✉️ ella@example.com/.test(info.text) && /🚛 E22 · 2022 Volvo VNL · VIN 4V4NC9EH1NN000001 · plate PA 12345/.test(info.text), '/info in the ELD group: name, phone, email, the truck');
  const fs2 = await until(() => { const f = (tg.files_sent || []).slice(f0); return f.length >= 2 ? f : null; });
  ok(fs2 && fs2.some((f) => f.method === 'sendPhoto' && /CDL/.test(f.caption) && String(f.chat_id) === String(E1.id)) && fs2.some((f) => f.method === 'sendDocument' && /Truck registration · truck E22/.test(f.caption)), 'and the CDL photo and the truck registration PDF');
  ok((await web('/api/tg/log?chat=' + E1.id)).log.some((x) => /\/info: driver info and 2 papers shared/.test(x.text)), 'in the bot history');
  // nothing automatic in a new ELD group
  const nd = (await web('/api/drivers', { method: 'POST', body: { name: 'Nate Newdriver', source: 'Indeed', phone: '2155551234' } })).id;
  await web('/api/drivers/' + nd, { method: 'PATCH', body: { status: 'Onboarding' } });
  const NE = { id: -100736, type: 'supergroup', title: 'Nate Newdriver ELD 215 555 1234' };
  n = tg.sent.length; added(NE, RITA);
  ok(await until(async () => ((await pg.query(`SELECT kind, mode FROM tg_chats WHERE chat_id = $1`, [NE.id])).rows[0] || {}).kind === 'eld'), 'a new driver\'s ELD group connects');
  await sleep(800); ok(!inChat(n, NE).length, 'and stays silent: no automatic info or questions');

  // nobody fits: the card lets you pick the group type and any driver
  const E3 = { id: -100732, type: 'supergroup', title: 'Zed Zero ELD 610 555 0101' };
  added(E3, X);
  const e3 = await until(async () => (await web('/api/tg/waiting')).waiting.find((w) => w.chatId == E3.id));
  ok(e3 && e3.kind === 'eld' && e3.others.some((o) => o.id === walt) && e3.others[0].status === 'Hired', 'nobody fits: waiting as an ELD group, every driver to pick from (active first)');
  await web('/api/tg/waiting/' + e3.id, { method: 'POST', body: { driverId: walt, kind: 'eld' } });
  ok(((await pg.query(`SELECT kind, driver_id FROM tg_chats WHERE chat_id = $1`, [E3.id])).rows[0] || {}).driver_id === walt, 'picked Walt: his ELD group');
  // a dispatch group renamed to say ELD: the same driver's ELD group now
  push({ message: { message_id: mid++, from: RITA, chat: { ...YCHAT, title: 'Yonis Santa ELD' }, date: Math.floor(Date.now() / 1000), new_chat_title: 'Yonis Santa ELD' } });
  ok(await until(async () => ((await pg.query(`SELECT kind, driver_id FROM tg_chats WHERE chat_id = $1`, [YCHAT.id])).rows[0] || {}).kind === 'eld'), 'renamed "Yonis Santa ELD": now his ELD group');

  // ---------- a group linked as the wrong type, and fixed ----------
  const zed = (await web('/api/drivers', { method: 'POST', body: { name: 'Zed Zulu', source: 'Indeed', phone: '6105550999', ownerId: rita } })).id;
  await web('/api/drivers/' + zed, { method: 'PATCH', body: { status: 'Onboarding' } });
  const ZD = { id: -100801, type: 'supergroup', title: 'Zed Zulu 610 555 0999' }, ZE = { id: -100802, type: 'supergroup', title: 'Zed Zulu ELD 610 555 0999' };
  added(ZD, RITA); added(ZE, RITA);
  await until(async () => (await pg.query(`SELECT count(*)::int n FROM tg_chats WHERE chat_id IN ($1, $2) AND driver_id = $3`, [ZD.id, ZE.id, zed])).rows[0].n === 2, 15000);
  ok((await web(`/api/tg/chats/${ZE.id}/link`, { method: 'PATCH', body: { kind: 'dispatch', driverId: zed } })).ok, 'the mistake: the ELD group is set as Dispatch');
  const zm = Object.fromEntries((await pg.query(`SELECT chat_id::text id, kind FROM tg_chats WHERE chat_id IN ($1, $2)`, [ZD.id, ZE.id])).rows.map((x) => [x.id, x.kind]));
  ok(zm[ZE.id] === 'dispatch' && zm[ZD.id] === null && (await pg.query(`SELECT 1 FROM tg_log WHERE chat_id = $1 AND text LIKE '%was Zed Zulu''s Dispatch group: it is unlinked now%'`, [ZD.id])).rows.length === 1, 'the real Dispatch group is pushed out, and the bot history says so');
  const fx = await web(`/api/tg/chats/${ZE.id}/link`, { method: 'PATCH', body: { kind: 'eld', driverId: zed } });
  const zm2 = Object.fromEntries((await pg.query(`SELECT chat_id::text id, kind, driver_id FROM tg_chats WHERE chat_id IN ($1, $2)`, [ZD.id, ZE.id])).rows.map((x) => [x.id, x]));
  ok(fx.ok && fx.restored.length === 1 && zm2[ZE.id].kind === 'eld' && zm2[ZD.id].kind === 'dispatch' && zm2[ZD.id].driver_id === zed, 'fixed on the group page: ELD again, and the real Dispatch group is back');
  ok(+((await pg.query(`SELECT chat_id FROM onb_cases WHERE driver_id = $1`, [zed])).rows[0] || {}).chat_id === ZD.id, 'the onboarding conversation is in the right group');

  // ---------- the shift desk: one to one with the dispatcher on shift ----------
  ok((await web('/api/tg/desk', { method: 'PUT', body: { on: true, where: 'private', answerMin: 15, shifts: [{ name: 'All day', start: '00:00', end: '23:59', people: [danU.id] }] } })).ok, 'a shift with Dan on it');
  push({ message: { message_id: mid++, from: DAN, chat: { id: DAN.id, type: 'private' }, date: Math.floor(Date.now() / 1000), text: '/start' } }); await sleep(1500);
  let dn = tg.sent.length; say(HANK, 'Going to sleep, I will wake up at 10:30', HCHAT);
  const q1 = await until(() => sentSince(dn).find((m) => String(m.chat_id) === String(DAN.id) && /will be up at/.test(m.text)), 15000);
  ok(q1 && /10:30/.test(q1.text) && /No calls until then/.test(q1.text) && !inChat(dn, HCHAT).some((m) => /will be up at/.test(m.text)), 'the driver will wake up at 10:30: the bot asks Dan privately, nothing in the group');
  const cid = /desk:(\d+):ok/.exec(JSON.stringify(q1.reply_markup))[1];
  tap(DAN, `desk:${cid}:ok`, { id: DAN.id, type: 'private' }, q1.message_id);
  ok(await until(async () => ((await pg.query(`SELECT state, answered_by FROM tg_checks WHERE id = $1`, [cid])).rows[0] || {}).answered_by === 'Dan Dispatch'), 'Dan taps Got it');
  dn = tg.sent.length; await pg.query(`UPDATE tg_checks SET until_at = now() - interval '1 minute' WHERE id = $1`, [cid]);
  ok(await until(() => sentSince(dn).some((m) => String(m.chat_id) === String(DAN.id) && /should be up now/.test(m.text)), 15000), 'at 10:30 the bot checks back: he should be up now');
  dn = tg.sent.length; say(HANK, 'Delivered. I am empty in Harrisburg', HCHAT);
  const q2 = await until(() => sentSince(dn).find((m) => String(m.chat_id) === String(DAN.id) && /needs a load/.test(m.text)), 15000);
  ok(q2 && /best option you see now, and why it is good or not/.test(q2.text), 'he is empty: Dan is asked for a load, or the best option he sees and why');
  push({ message: { message_id: mid++, from: DAN, chat: { id: DAN.id, type: 'private' }, date: Math.floor(Date.now() / 1000), text: 'Harrisburg to Newark tomorrow 6 AM, $2,100 for 170 miles: good rate, close to home', reply_to_message: { message_id: q2.message_id } } });
  ok(await until(async () => /Harrisburg to Newark/.test(((await pg.query(`SELECT answer FROM tg_checks WHERE driver_id = $1 AND kind = 'needs_load' ORDER BY id DESC LIMIT 1`, [hank])).rows[0] || {}).answer || '')), 'his load option and why is saved');
  const dk = await web('/api/tg/desk');
  ok(dk.now === 'All day' && dk.checks.some((c) => c.kind === 'needs_load' && c.answered_by === 'Dan Dispatch') && dk.speed.some((x) => x.name === 'Dan Dispatch' && x.answered >= 2), 'Shift desk: on shift now, what was asked and answered, how fast');

  // a Telegram group for the shift: the bot asks there, tagging the dispatcher
  const SG = { id: -100901, type: 'supergroup', title: 'Dispatch day shift' }; added(SG, RITA); await sleep(1500);
  say(RITA, 'register shift All day', SG);
  ok(await until(async () => ((await pg.query(`SELECT kind FROM tg_chats WHERE chat_id = $1`, [SG.id])).rows[0] || {}).kind === 'shift', 15000) && String(((await web('/api/tg/desk')).desk.shifts[0].groups || [])[0].chatId) === String(SG.id), '"register shift All day" in a group: it is that shift\'s group');
  ok((await web('/api/tg/desk', { method: 'PUT', body: { where: 'shift', answerMin: 15, shifts: (await web('/api/tg/desk')).desk.shifts } })).ok, 'ask in the shift\'s group');
  await pg.query(`UPDATE tg_checks SET state = 'done' WHERE driver_id = $1`, [hank]);
  dn = tg.sent.length; say(HANK, 'Delivered again. I am empty in Harrisburg', HCHAT);
  const q3 = await until(() => sentSince(dn).find((m) => String(m.chat_id) === String(SG.id) && /needs a load/.test(m.text)), 15000);
  ok(q3 && !sentSince(dn).some((m) => String(m.chat_id) === String(DAN.id) && /needs a load/.test(m.text)), 'the question goes to the shift group (tagging Dan), not privately');
  push({ message: { message_id: mid++, from: DAN, chat: SG, date: Math.floor(Date.now() / 1000), text: 'Booked Harrisburg to Baltimore, $1,400, leaves 4 PM', reply_to_message: { message_id: q3.message_id, from: { id: 999, is_bot: true } } } });
  ok(await until(async () => /Harrisburg to Baltimore/.test(((await pg.query(`SELECT answer FROM tg_checks WHERE driver_id = $1 AND kind = 'needs_load' ORDER BY id DESC LIMIT 1`, [hank])).rows[0] || {}).answer || '')), 'Dan replies in the shift group: saved');
  // two groups on the shift, each for its own companies: the driver's company decides
  const coB = (await pg.query(`INSERT INTO companies (name) VALUES ('Shift Test Co') RETURNING id`)).rows[0].id;
  await pg.query(`UPDATE drivers SET company_id = $2 WHERE id = $1`, [hank, coB]);
  const SG2 = { id: -100902, type: 'supergroup', title: 'Dispatch day shift Bobtail' }; added(SG2, RITA); say(DAN, 'Hi team', SG2); await sleep(1500);
  const sh0 = (await web('/api/tg/desk')).desk.shifts[0];
  ok((await web('/api/tg/desk', { method: 'PUT', body: { where: 'shift', answerMin: 15, shifts: [{ ...sh0, groups: [{ chatId: String(SG.id), companies: [] }, { chatId: String(SG2.id), companies: [coB] }] }] } })).ok, 'the shift has two groups: one for every company, one for Bobtail');
  await pg.query(`UPDATE tg_checks SET state = 'done' WHERE driver_id = $1`, [hank]);
  dn = tg.sent.length; say(HANK, 'Delivered, I am empty in Harrisburg again', HCHAT);
  const q4 = await until(() => sentSince(dn).find((m) => /needs a load/.test(m.text)), 15000);
  ok(q4 && String(q4.chat_id) === String(SG2.id), 'Hank drives for Bobtail: the question goes to the Bobtail group');
  // the shift's hours in Tashkent time
  const tk = (await pg.query(`SELECT extract(hour FROM now() AT TIME ZONE 'Asia/Tashkent')::int h`)).rows[0].h; const hh = (x) => String((x + 24) % 24).padStart(2, '0') + ':00';
  ok((await web('/api/tg/desk', { method: 'PUT', body: { where: 'private', answerMin: 15, shifts: [{ name: 'Tashkent day', start: hh(tk), end: hh(tk + 1), tz: 'Asia/Tashkent', people: [danU.id], groups: [] }] } })).ok
    && (await web('/api/tg/desk')).now === 'Tashkent day', 'a shift set in Tashkent time is on shift now by Tashkent hours');
  await web('/api/tg/desk', { method: 'PUT', body: { where: 'private', answerMin: 15, shifts: [{ ...sh0, groups: [] }] } });

  // ---------- shift routines: the words, the booking list, the update notes ----------
  const rt0 = await web('/api/tg/routines');
  ok(rt0.terms.some((t) => t.term === "didn't catch" && /could not book/.test(t.meaning)) && AI.words, 'the words our team uses ("didn\'t catch", "post truck"...) go to the AI with its instructions');
  const nyNow = (await pg.query(`SELECT extract(hour FROM now() AT TIME ZONE 'America/New_York')::int * 60 + extract(minute FROM now() AT TIME ZONE 'America/New_York')::int m`)).rows[0].m;
  const hm2 = (m) => { m = ((m % 1440) + 1440) % 1440; return String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0'); };
  ok((await web('/api/tg/desk', { method: 'PUT', body: { where: 'private', answerMin: 15, routines: { board: true, boardMin: 45, notes: true, notesMin: 45 },
    shifts: [{ name: 'Test shift', start: hm2(nyNow - 50), end: hm2(nyNow + 30), tz: 'America/New_York', people: [danU.id], groups: [] }] } })).ok, 'a shift that started 50 min ago and ends in 30');
  dn = tg.sent.length;
  ok(await until(() => sentSince(dn).some((m) => String(m.chat_id) === String(DAN.id) && /please post the booking list/.test(m.text) && /Chambersburg/.test(m.text)), 40000), 'no booking list yet: the shift is reminded, with the locations');
  ok(await until(() => sentSince(dn).some((m) => String(m.chat_id) === String(DAN.id) && /shift ends soon/.test(m.text) && /Hank Hired/.test(m.text)), 40000), '30 min before the end: the groups still without an update note (Hank)');
  push({ message: { message_id: mid++, from: DAN, chat: { id: DAN.id, type: 'private' }, date: Math.floor(Date.now() / 1000), text: 'Chambersburg:\nHank Hired\nBaltimore: Dora*\nHazleton\nKearney: none' } });
  const bd = await until(async () => ((await web('/api/tg/routines')).boards || {}).latest, 15000);
  ok(bd && bd.items.some((x) => x.hub === 'Chambersburg' && x.driverId === hank && !x.star) && bd.items.some((x) => x.hub === 'Baltimore' && x.star) && bd.posted_by === 'Dan Dispatch', 'the booking list is read: Hank ready in Chambersburg, Dora* finishing near Baltimore');
  say(DAN, 'Update for next shift: Hank rolling to Newark, ETA 6 PM, next load not booked yet', HCHAT);
  ok(await until(async () => ((((await web('/api/tg/routines')).shifts || [])[0] || { drivers: [] }).drivers.find((d) => d.id === hank) || {}).note, 15000), 'Dan writes the update note in Hank\'s group: seen');
  dn = tg.sent.length; ok((await web('/api/tg/notes/' + hank, { method: 'POST', body: { text: '📝 Test shift update\nNow: rolling' } })).ok && sentSince(dn).some((m) => String(m.chat_id) === String(HCHAT.id) && /Test shift update/.test(m.text)), 'a suggested note posted in his group from the website');
  await web('/api/tg/desk', { method: 'PUT', body: { where: 'private', answerMin: 15, shifts: [{ name: 'Late shift', start: hm2(nyNow - 120), end: hm2(nyNow - 10), tz: 'America/New_York', people: [danU.id], groups: [] }] } });
  dn = tg.sent.length;
  ok(await until(() => sentSince(dn).some((m) => String(m.chat_id) === String(DAN.id) && /Late shift shift notes: \d+ of \d+ groups/.test(m.text)), 40000), 'after the shift: who has an update note');
  await web('/api/tg/desk', { method: 'PUT', body: { where: 'private', answerMin: 15, shifts: [{ ...sh0, groups: [] }] } });

  // ---------- dispatcher levels: each question to the right level ----------
  const SAM = { id: 314, is_bot: false, first_name: 'Sam', last_name: 'Senior' };
  const samU = (await web('/api/users', { method: 'POST', body: { name: 'Sam Senior', email: 'senior.sam@example.com', password: 'sam-pass-12345', role: 'dispatcher' } })).id;
  await pg.query(`INSERT INTO tg_people (tg_id, name, user_id, role, seen_at) VALUES ($1, 'Sam Senior', $2, 'staff', now()) ON CONFLICT (tg_id) DO UPDATE SET user_id = $2`, [SAM.id, samU]);
  push({ message: { message_id: mid++, from: SAM, chat: { id: SAM.id, type: 'private' }, date: Math.floor(Date.now() / 1000), text: '/start' } }); await sleep(1200);
  await pg.query(`UPDATE trucks SET dispatcher_id = $1 WHERE driver_id = $2`, [danU.id, hank]);
  const lvPut = await web('/api/tg/desk', { method: 'PUT', body: { where: 'private', answerMin: 15, shifts: [{ ...sh0, people: [danU.id, samU], groups: [] }], peopleLevels: { [danU.id]: 1, [samU]: 3 }, rolling: { on: true, hours: 6 } } });
  const dkl = await web('/api/tg/desk');
  ok(lvPut.ok && dkl.people.find((p) => p.id === danU.id).level === 1 && dkl.people.find((p) => p.id === samU).level === 3 && dkl.desk.levels.problem === 3 && dkl.desk.levels.rolling === 1 && dkl.desk.levels.prebook === 2, 'levels: Dan level 1 (updates), Sam level 3 (senior); hard situations go to level 3, "rolling to" to level 1');
  ok((await web('/api/team/dispatchers')).people.find((p) => p.id === samU).level === 3, 'the Team page shows each dispatcher\'s level');
  const toSam = (n) => sentSince(n).filter((m) => String(m.chat_id) === String(SAM.id)), toDan = (n) => sentSince(n).filter((m) => String(m.chat_id) === String(DAN.id));
  // a hard situation: Hank's own dispatcher is Dan, but Dan is level 1 → Sam
  dn = tg.sent.length; say(HANK, 'The trailer door is broken at the dock, they may not take it', HCHAT);
  const qp = await until(() => toSam(dn).find((m) => /⚠️/.test(m.text) && /What is the plan/.test(m.text)), 15000, 'problem');
  ok(qp && /Who calls the broker/.test(qp.text) && !toDan(dn).some((m) => /⚠️/.test(m.text)), 'a hard situation goes to Sam (level 3), not to Dan (level 1, though it is his truck)');
  push({ message: { message_id: mid++, from: SAM, chat: { id: SAM.id, type: 'private' }, date: Math.floor(Date.now() / 1000), text: 'I call the broker now, driver takes photos, we ask for a TONU if refused', reply_to_message: { message_id: qp.message_id } } });
  ok(await until(async () => /TONU/.test(((await pg.query(`SELECT answer FROM tg_checks WHERE driver_id = $1 AND kind = 'problem' ORDER BY id DESC LIMIT 1`, [hank])).rows[0] || {}).answer || '')), 'Sam\'s plan is saved');
  // next load: level 2; nobody of level 2 on shift → the level up (Sam)
  dn = tg.sent.length; say(HANK, 'I am delivering in Hazleton at 4 today', HCHAT);
  const qb = await until(() => toSam(dn).find((m) => /pre-booked/.test(m.text)), 15000, 'prebook');
  ok(qb && /Hazleton/.test(qb.text) && !toDan(dn).some((m) => /pre-booked/.test(m.text)), 'is the next load pre-booked (level 2): nobody of level 2 on shift, so the level up: Sam');
  // where is he rolling to: level 1 (Dan), regular check for a working driver with no update for a while
  await pg.query(`UPDATE tg_updates SET at = at - interval '1 day' WHERE driver_id = $1`, [hank]);
  await pg.query(`UPDATE tg_checks SET created_at = created_at - interval '1 day', until_at = NULL WHERE driver_id = $1`, [hank]);
  dn = tg.sent.length;
  const qr = await until(() => toDan(dn).find((m) => /Where is <b><a href="https:\/\/t\.me\/c\/720\/\d+">Hank Hired<\/a><\/b>/.test(m.text) && /rolling to/.test(m.text)), 15000, 'rolling');
  ok(qr && !toSam(dn).some((m) => /rolling to/.test(m.text)), 'no update from Hank for hours: Dan (level 1) is asked where he is rolling to');
  push({ message: { message_id: mid++, from: DAN, chat: { id: DAN.id, type: 'private' }, date: Math.floor(Date.now() / 1000), text: 'Rolling to Kearny, ETA 7:30 PM', reply_to_message: { message_id: qr.message_id } } });
  ok(await until(async () => (await pg.query(`SELECT 1 FROM tg_updates WHERE driver_id = $1 AND status = 'rolling' AND text LIKE 'Rolling to Kearny%'`, [hank])).rows.length === 1), 'Dan\'s answer is kept as Hank\'s latest update');
  // "Empty, no load" on a rolling question → the booking level is asked for a load
  await pg.query(`UPDATE tg_updates SET at = at - interval '1 day' WHERE driver_id = $1`, [hank]);
  await pg.query(`UPDATE tg_checks SET created_at = created_at - interval '1 day' WHERE driver_id = $1`, [hank]);
  dn = tg.sent.length;
  const qr2 = await until(() => toDan(dn).find((m) => /rolling to/.test(m.text)), 15000, 'rolling 2');
  const rid = qr2 && /desk:(\d+):empty/.exec(JSON.stringify(qr2.reply_markup))[1];
  dn = tg.sent.length; tap(DAN, `desk:${rid}:empty`, { id: DAN.id, type: 'private' }, qr2.message_id);
  ok(await until(() => toSam(dn).some((m) => /needs a load/.test(m.text)), 15000, 'load after empty'), 'Dan taps "Empty, no load": the load question goes to the booking level (Sam, as nobody is level 2)');
  // no answer in time: the level up
  dn = tg.sent.length; const open = (await pg.query(`INSERT INTO tg_checks (chat_id, driver_id, kind, quote, level, asked_at) VALUES ($1, $2, 'question', 'Where do I park?', 1, now() - interval '30 minutes') RETURNING id`, [HCHAT.id, hank])).rows[0].id;
  await pg.query(`INSERT INTO tg_check_asks (check_id, user_id, tg_id) VALUES ($1, $2, $3)`, [open, danU.id, DAN.id]);
  ok(await until(() => toSam(dn).some((m) => /Where do I park/.test(m.text)), 15000, 'escalate'), 'Dan did not answer in 15 min: the level up (Sam) is asked');
  ok((await web('/api/tg/desk')).checks.some((c) => c.kind === 'problem' && c.level === 3), 'the Shift desk shows each question\'s level');
  await pg.query(`UPDATE tg_checks SET state = 'done' WHERE driver_id = $1`, [hank]);
  await web('/api/tg/desk', { method: 'PUT', body: { where: 'private', answerMin: 15, shifts: [{ ...sh0, groups: [] }], rolling: { on: false, hours: 6 } } });

  // ---------- the contract and the Clearinghouse ----------
  ok((await pg.query(`SELECT count(*)::int n FROM checklist WHERE driver_id = $1 AND key IN ('contract_sent', 'contract_signed', 'ch_registered', 'ch_query', 'ch_consent')`, [zed])).rows[0].n === 5, 'onboarding has the contract and Clearinghouse steps');
  await pg.query(`UPDATE onb_cases SET started_at = now() - interval '2 hours' WHERE driver_id = $1`, [zed]);
  ok(await until(async () => (await pg.query(`SELECT 1 FROM tg_drafts WHERE driver_id = $1 AND kind = 'remind' AND draft LIKE '%clearinghouse.fmcsa.dot.gov/register%'`, [zed])).rows.length === 1, 15000), 'Watch: how to register in the Clearinghouse waits on the website for the driver');
  await pg.query(`UPDATE checklist SET done = true, done_at = now() - interval '25 hours' WHERE driver_id = $1 AND key = 'contract_sent'`, [zed]);
  ok(await until(async () => (await pg.query(`SELECT 1 FROM tg_drafts WHERE driver_id = $1 AND kind = 'remind' AND draft LIKE '%contract from our safety team%'`, [zed])).rows.length === 1, 15000), 'the contract was sent a day ago, not signed: a reminder for him');
  ok((await web('/api/tg/drafts?driverId=' + zed)).drafts.some((x) => x.kind === 'remind'), 'shown on his lead page as Reply ready to send');

  // ---------- All groups: every group, connected or not, changed in the row ----------
  const RC = { id: -100803, type: 'supergroup', title: 'Random chat' }; added(RC, RITA);
  const agN = await until(async () => ((await web('/api/tg/all-groups')).groups || []).find((g) => g.chat_id === String(RC.id) && !g.kind), 15000);
  const agZ = (await web('/api/tg/all-groups')).groups.find((g) => g.chat_id === String(ZE.id));
  ok(agN && agN.active && agN.guess && agZ && agZ.kind === 'eld' && agZ.driver === 'Zed Zulu', 'All groups: the new group is listed as not connected, the others with their type and driver');
  ok((await web(`/api/tg/chats/${RC.id}/link`, { method: 'PATCH', body: { kind: 'management' } })).ok && (await pg.query(`SELECT kind FROM tg_chats WHERE chat_id = $1`, [RC.id])).rows[0].kind === 'management'
    && !(await pg.query(`SELECT 1 FROM tg_waiting WHERE chat_id = $1 AND done_at IS NULL`, [RC.id])).rows.length, 'connected right there as a management group (no longer waiting)');
  ok((await web(`/api/tg/chats/${RC.id}/link`, { method: 'PATCH', body: { kind: 'none' } })).ok && (await pg.query(`SELECT kind FROM tg_chats WHERE chat_id = $1`, [RC.id])).rows[0].kind === null, 'and disconnected');

  // ---------- dropping out ----------
  const dora = (await web('/api/drivers', { method: 'POST', body: { name: 'Dora Drop', source: 'Indeed', phone: '6105550777', ownerId: rita } })).id;
  await web('/api/drivers/' + dora, { method: 'PATCH', body: { status: 'Onboarding' } });
  const DCH = { id: -100750, type: 'supergroup', title: 'Dora Drop 610 555 0777' };
  added(DCH, RITA);
  await until(async () => (await pg.query(`SELECT 1 FROM onb_cases WHERE driver_id = $1`, [dora])).rows[0]);
  const DORA = { id: 77, is_bot: false, first_name: 'Dora', last_name: 'Drop' };
  say(DORA, 'Sorry guys, I will not be able to come, found a local job', DCH);
  ok(await until(async () => ((await pg.query(`SELECT drop_flag FROM onb_cases WHERE driver_id = $1`, [dora])).rows[0] || {}).drop_flag, 45000), 'the driver writes he is not coming: flagged (the status is not changed)');
  ok((await pg.query(`SELECT status FROM drivers WHERE id = $1`, [dora])).rows[0].status === 'Onboarding', 'still in onboarding until the team confirms');
  ok(await until(async () => (await pg.query(`SELECT 1 FROM notices WHERE user_id = $1 AND text LIKE 'Dora Drop says he is not coming%'`, [rita])).rows.length === 1), 'Rita is told');
  let dz = await web('/api/dropouts');
  ok(dz.dropping.some((x) => x.id === dora && /local job/.test(x.quote) && x.reason === 'Found another job'), 'the dashboard: "says he is not coming", to confirm');
  ok((await web('/api/onboarding')).drivers.find((x) => x.id === dora).drop && (await web('/api/drivers/' + dora)).reach.score <= 5, 'the onboarding page flags the row; the chance drops to almost 0');
  ok((await web(`/api/drivers/${dora}/drop-dismiss`, { method: 'POST' })).ok && !(await web('/api/dropouts')).dropping.some((x) => x.id === dora), 'Still with us: the flag is set aside');
  ok((await web('/api/drivers/' + dora, { method: 'PATCH', body: { status: 'Rejected' } })).status === 400, 'Dropped out needs a reason');
  ok((await web('/api/drivers/' + dora, { method: 'PATCH', body: { status: 'Rejected', lostReason: 'Found another job', lostNote: 'local job' } })).status === 200, 'Dropped out: Rejected with the reason');
  dz = await web('/api/dropouts');
  ok(dz.dropped.some((x) => x.id === dora && x.reason === 'Found another job' && x.note === 'local job') && !(await web('/api/onboarding')).drivers.some((x) => x.id === dora), 'the dashboard: dropped out this week, with why; off the onboarding list');

  // the bot's history: reactions and replies to the bot
  const bm = tg.sent.filter((m) => String(m.chat_id) === String(PCHAT.id)).pop();
  push({ message_reaction: { chat: PCHAT, message_id: bm.message_id, user: PAUL, date: Math.floor(Date.now() / 1000), old_reaction: [], new_reaction: [{ type: 'emoji', emoji: '👍' }] } });
  push({ message: { message_id: mid++, from: PAUL, chat: PCHAT, date: Math.floor(Date.now() / 1000), text: 'ok my zip is 19104', reply_to_message: { message_id: bm.message_id, from: BOT, text: bm.text } } });
  const lg = await until(async () => { const r = await web('/api/tg/log'); return r.log.some((x) => x.kind === 'reaction') && r.log.some((x) => x.kind === 'reply' && /Replied to the bot .*ok my zip/.test(x.text)) ? r : null; });
  ok(lg && /Reacted 👍 to the bot/.test(lg.log.find((x) => x.kind === 'reaction').text) && lg.log.find((x) => x.kind === 'reaction').who === 'Paul Penn', 'history: Paul reacted 👍 to the bot');
  ok(lg && /Replied to the bot .*ok my zip is ••••/.test(lg.log.find((x) => x.kind === 'reply' && /Replied to the bot .*ok my zip/.test(x.text)).text), 'history: Paul replied to the bot (numbers hidden)');
  const kinds = new Set(); for (const k of ['join', 'title', 'connect', 'wait', 'me', 'said', 'fact', 'mode', 'ask']) if ((await web('/api/tg/log?kinds=' + k)).log.length) kinds.add(k);
  ok(['join', 'title', 'connect', 'wait', 'me', 'said', 'fact', 'mode', 'ask'].every((k) => kinds.has(k)), 'history: joined, read the title, connected, waiting, Telegram connected, bot messages, saved facts, mode, asked');
  ok(!(await pg.query(`SELECT 1 FROM tg_log WHERE text ~ '4321|6789|5555'`)).rows.length, 'history never shows the SSN digits');
  const lp = await web('/api/tg/log?chat=' + PCHAT.id + '&kinds=tap,reaction,reply');
  ok(lp.log.length && lp.log.every((x) => String(x.chatId) === String(PCHAT.id) && ['tap', 'reaction', 'reply'].includes(x.kind)), 'filtered by group and by "reactions"');
  if (process.env.SHOTS) {
    const { chromium } = require('playwright'); const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
    const p = await (await b.newContext({ viewport: { width: 1300, height: 1000 } })).newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
    await p.goto(BASE + '/#/login'); await p.fill('input[name=email]', 'admin@example.com'); await p.fill('input[name=password]', 'test-password-123'); await p.click('#lf button'); await p.waitForSelector('.rail');
    added({ id: -100707, type: 'supergroup', title: 'Mark Marshall ELD' }, X); added({ id: -100733, type: 'supergroup', title: 'Nobody Here ELD 6105550199' }, X); added({ id: -100711, type: 'supergroup', title: 'New group' }, X); await sleep(1500);
    await p.goto(BASE + '/#/telegram?tab=groups'); await p.waitForSelector('.tgwait'); await p.locator('.tgwait').screenshot({ path: '/tmp/shot/wait.png' });
    await p.goto(BASE + '/#/telegram?tab=history'); await p.waitForSelector('.tgloglist li'); await p.screenshot({ path: '/tmp/shot/hist.png', fullPage: false });
    await p.click('[data-act=tgLogF][data-k="tap,reaction,reply"]'); await p.waitForTimeout(500); await p.screenshot({ path: '/tmp/shot/hist2.png' });
    await p.goto(BASE + '/#/telegram/' + HCHAT.id); await p.waitForSelector('.tgwork'); await p.locator('.tgwork').screenshot({ path: '/tmp/shot/work.png' });
    await p.goto(BASE + '/#/telegram?tab=knowledge'); await p.waitForSelector('.dautop'); await p.locator('.dautop').screenshot({ path: '/tmp/shot/dauto.png' });
    await p.goto(BASE + '/#/active/' + hank); await p.waitForSelector('.list'); await p.screenshot({ path: '/tmp/shot/driver.png', fullPage: true });
    await p.goto(BASE + '/#/telegram/' + MCHAT.id); await p.waitForSelector('#teamForm'); await p.locator('.tgwork').screenshot({ path: '/tmp/shot/team.png' });
    await p.goto(BASE + '/#/telegram?tab=people'); await p.waitForSelector('table.tgt'); await p.locator('table.tgt').screenshot({ path: '/tmp/shot/people.png' });
    await p.goto(BASE + '/#/telegram/' + PCHAT.id); await p.waitForSelector('#tgLogBox li.tglog'); await p.locator('.tglogc').screenshot({ path: '/tmp/shot/histc.png' });
    await p.setViewportSize({ width: 390, height: 900 }); await p.goto(BASE + '/#/telegram?tab=history'); await p.waitForSelector('.tgloglist li'); await p.screenshot({ path: '/tmp/shot/hist-m.png' });
    ok(!errs.length, 'no page errors ' + errs.join(' | ')); await b.close();
  }
  await pg.end();
  execSync('pkill -f "node src/serve[r].js" || true');
  process.exit(process.exitCode || 0);
})().catch((e) => { console.error(e); process.exit(1); });
