// No driver is lost and nobody is contacted by mistake: older leads that come back at night are shared, leads of somebody
// who left are given on, the extension's sync never skips a change, a time changed by hand stays, follow-ups close when
// the contact is logged, two people with one name stay two leads, drivers who left are not asked anything, and the
// money and paper reminders.
//   bash test/all.sh nobody-lost
const BASE = process.argv[2] || 'http://localhost:3999';
const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
const db = require('../src/db'); const q = db.q;
function session() {
  let cookie = '';
  const s = async (path, body, method) => {
    const r = await fetch(BASE + path, { method: method || (body ? 'POST' : 'GET'), headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { Cookie: cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const sc = r.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
    const j = await r.json().catch(() => ({})); return { status: r.status, ...j };
  };
  return s;
}
(async () => {
  const A = session(); await A('/api/login', { email: 'admin@example.com', password: 'test-password-123' });
  const person = async (name, role) => { const email = `${name.toLowerCase().replace(/\W/g, '')}@example.com`; const id = (await A('/api/users', { name, email, password: 'lost-pass-12345', role })).id; const s = session(); await s('/api/login', { email, password: 'lost-pass-12345' }); return { id, s, email }; };
  const rita = await person('Rita Ready', 'member'), gone = await person('Gus Gone', 'member'), disp = await person('Dan Disp', 'dispatcher');
  const share = require('../src/share');
  await A('/api/settings', { share: { on: true, people: [rita.id], onlyOnline: true } }, 'PUT'); db.settings.share = { on: true, people: [rita.id], onlyOnline: true, moveAfter: 0 };
  const key = (await A('/api/keys', { name: 'Chrome 1' })).key;
  const ext = async (path, body) => { const r = await fetch(BASE + path, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key }, body: body ? JSON.stringify(body) : undefined }); return r.json(); };
  const add = async (name, more = {}) => { const id = (await q(`INSERT INTO drivers (name, name_key, status) VALUES ($1, $2, 'Interested') RETURNING id`, [name, db.keyOf(name)])).rows[0].id; const k = Object.keys(more); if (k.length) await q(`UPDATE drivers SET ${k.map((c, i) => `${c} = $${i + 2}`).join(', ')} WHERE id = $1`, [id, ...k.map((c) => more[c])]); return id; };
  const row = async (id) => (await q(`SELECT *, follow_up::text fu FROM drivers WHERE id = $1`, [id])).rows[0];
  const ago = (d) => new Date(Date.now() - d * 864e5); const online = (u, on) => q(`UPDATE users SET last_active_at = $2 WHERE id = $1`, [u.id, on ? new Date() : ago(1)]);

  // ---------- sharing ----------
  await online(rita, false);
  const old = await add('Olaf Older', { created_at: ago(20), web_updated_at: ago(20), updated_at: new Date(), phones: ['2155550101'] });
  const quiet = await add('Quin Quiet', { created_at: ago(20), web_updated_at: ago(20), updated_at: ago(9) });
  const byHand = await add('Hana Hand', { created_at: ago(20), web_updated_at: new Date(), updated_at: ago(0.01) });
  const left = await add('Lee Leftlead', { created_at: ago(20), web_updated_at: ago(20), updated_at: new Date(), owner_id: gone.id, assigned_at: ago(10) });
  await A('/api/users/' + gone.id, { active: false }, 'PATCH');
  await share.tick(); ok(!(await row(old)).owner_id, 'nobody is working: the lead waits');
  await online(rita, true); await share.tick();
  ok((await row(old)).owner_id === rita.id, 'an older driver who wrote at night goes to the first recruiter who starts');
  ok((await row(left)).owner_id === rita.id, 'so does a driver whose recruiter no longer has access');
  ok(!(await row(quiet)).owner_id && !(await row(byHand)).owner_id, 'a quiet old lead, and one an admin left without a recruiter, are not given out');

  // ---------- the sync with Chrome ----------
  await q(`INSERT INTO drivers (name, name_key, web_updated_at) SELECT 'Bulk ' || i, 'bulk ' || i, now() - interval '3 hours' + i * interval '1 second' FROM generate_series(1, 1500) i`);
  await q(`INSERT INTO drivers (name, name_key, web_updated_at) SELECT 'Same ' || i, 'same ' || i, now() - interval '1 hour' FROM generate_series(1, 1200) i`);
  let since = ago(0.5).toISOString(); const seen = new Set(); let pulls = 0;
  for (; pulls < 8; pulls++) { const r = await ext('/api/ext/pull?since=' + encodeURIComponent(since)); r.drivers.forEach((d) => seen.add(d.name)); since = r.now; if (r.drivers.length < 1000) break; }
  ok([...seen].filter((n) => /^Bulk /.test(n)).length === 1500 && [...seen].filter((n) => /^Same /.test(n)).length === 1200, `after many changes at once the next pull goes on where the last one stopped: all 2,700 arrive (${pulls + 1} pulls)`);
  const calm = await ext('/api/ext/pull?since=' + encodeURIComponent(new Date().toISOString())); ok(calm.drivers.length === 0, 'with nothing new, nothing is sent');

  // ---------- one name, two people ----------
  const chat = (n) => `https://employers.indeed.com/messages?conversationId=chatnumber${n}abcdef`;
  await ext('/api/ext/push', { drivers: [{ name: 'John Smith', account: 'a@x.com', phones: ['2155550111'], conversationUrl: chat(1), status: 'Interested' }] });
  await ext('/api/ext/push', { drivers: [{ name: 'John Smith', account: 'a@x.com', phones: ['3015550222'], conversationUrl: chat(2), status: 'Interested' }] });
  ok((await q(`SELECT 1 FROM drivers WHERE name = 'John Smith'`)).rows.length === 2, 'the same name with another phone and another chat is another person');
  await ext('/api/ext/push', { drivers: [{ name: 'John Smith', account: 'a@x.com', conversationUrl: chat(2), location: 'Dover, DE' }] });
  await ext('/api/ext/push', { drivers: [{ name: 'Mary Jones', account: 'a@x.com', status: 'Interested' }] }); await ext('/api/ext/push', { drivers: [{ name: 'Mary Jones', account: 'a@x.com', phones: ['2155550333'] }] });
  ok((await q(`SELECT 1 FROM drivers WHERE name = 'John Smith'`)).rows.length === 2 && (await q(`SELECT 1 FROM drivers WHERE name = 'Mary Jones'`)).rows.length === 1, 'the same chat, or a phone added later, is still the same person');

  // ---------- call-backs ----------
  const t1 = new Date(Date.now() + 3 * 3600e3).toISOString(), t2 = new Date(Date.now() + 27 * 3600e3).toISOString();
  const cb = { name: 'Carl Callme', account: 'a@x.com', phones: ['2155550444'], status: 'Interested', callbackAt: t1, callbackSaid: 'around 3' };
  await ext('/api/ext/push', { drivers: [cb] }); const cid = (await q(`SELECT id FROM drivers WHERE name = 'Carl Callme'`)).rows[0].id;
  await A(`/api/drivers/${cid}/callback`, { at: t2 }); await ext('/api/ext/push', { drivers: [{ ...cb, location: 'Reading, PA' }] });
  ok((await row(cid)).callback_at.toISOString() === t2, 'a time changed by hand is not put back by the next sync');
  await A('/api/drivers/' + cid, { status: 'Not interested', lostReason: 'Pay' }, 'PATCH'); ok((await row(cid)).callback_state === 'done', 'a lead closed by a person: no more call reminders');

  // ---------- follow-ups ----------
  const today = (await A('/api/me')).today; const tomorrow = (await q(`SELECT ($1::date + 1)::text d`, [today])).rows[0].d;
  const f1 = await add('Fay Follow', { owner_id: rita.id, follow_up: today, phones: ['2155550555'] }), f2 = await add('Finn Follow', { owner_id: rita.id, follow_up: today, phones: ['2155550666'] }), f3 = await add('Flo Future', { owner_id: rita.id, follow_up: '2099-01-01' });
  let r = await rita.s('/api/dashboard'); ok(r.calls.some((d) => d.id === f1), 'a due follow-up is on the call list');
  await rita.s(`/api/drivers/${f1}/notes`, { kind: 'call', outcome: 'Talked', body: 'He is in, the invite goes out today.', indeed: false });
  await rita.s(`/api/drivers/${f2}/notes`, { kind: 'call', outcome: 'No answer', indeed: false }); await rita.s(`/api/drivers/${f3}/notes`, { kind: 'call', outcome: 'Talked', body: 'Talked early, he still wants January.', indeed: false });
  ok((await row(f1)).fu === null, 'talked: the follow-up is done'); ok((await row(f2)).fu === tomorrow, 'no answer: it comes back tomorrow'); ok((await row(f3)).fu === '2099-01-01', 'a later follow-up stays');
  // the call list: new drivers, the longest wait first
  const n1 = await add('Nia New', { owner_id: rita.id, assigned_at: ago(0.1), phones: ['2155550777'] }), n2 = await add('Ned New', { owner_id: rita.id, assigned_at: ago(0.3), phones: ['2155550888'] }); await add('Nob Nophone', { owner_id: rita.id, assigned_at: ago(0.4) });
  r = await rita.s('/api/dashboard'); const names = r.fresh.map((d) => d.name);
  ok(names.indexOf('Ned New') >= 0 && names.indexOf('Ned New') < names.indexOf('Nia New') && !names.includes('Nob Nophone') && !names.includes('Fay Follow'), 'My day: new drivers with a phone, the longest wait first');
  await rita.s(`/api/drivers/${n2}/notes`, { kind: 'call', outcome: 'No answer', indeed: false }); r = await rita.s('/api/dashboard');
  ok(!r.fresh.some((d) => d.id === n2) && r.fresh.some((d) => d.id === n1), 'tried today: off the list until tomorrow');

  // ---------- drivers who left ----------
  const h = await add('Hal Hired', { status: 'Hired', cdl_expires: (await q(`SELECT ($1::date + 6)::text d`, [today])).rows[0].d });
  await q(`INSERT INTO home_time (driver_id, status, back_on) VALUES ($1, 'home', $2::date + 1)`, [h, today]);
  await q(`INSERT INTO tg_weeks (driver_id, week, summary, items, open, total, messages) VALUES ($1, $2::date - 7, 's', '[]', '["Tow bill of $400: who pays?","Toll of $18"]', 0, 5)`, [h, today]);
  r = await A('/api/money/open'); ok(r.list.length === 2 && r.list[0].driver === 'Hal Hired' && (await A('/api/dashboard')).attention.moneyOpen === 2, 'open money matters of the last weeks are in one list, and counted on the dashboard');
  ok((await A('/api/money/settle', { driverId: h, week: r.list[0].week, text: r.list[0].text })).status === 200 && (await A('/api/money/open')).list.length === 1 && (await A('/api/money/settle', { driverId: h, week: r.list[0].week, text: r.list[0].text })).status === 404, 'a settled one goes off the list, once');
  ok((await rita.s('/api/money/open')).status === 403 && (await disp.s('/api/money/open')).status === 403, 'the list is the admins\' own');
  const papers = require('../src/papers-due'); const got = async () => (await q(`SELECT text FROM notices WHERE kind = 'papers'`)).rows.map((x) => x.text);
  await papers.tick(true); ok((await got()).some((t) => /Hal Hired \(CDL in 6 days\)/.test(t)), 'a CDL that expires in 6 days: the admin is told'); const before = (await got()).length;
  await papers.tick(true); ok((await got()).length === before && papers.level(-3) === -1 && papers.level(0) === 0 && papers.level(8) === 14, 'once per step, not every hour');
  await A('/api/drivers/' + h, { leftOn: today, leftReason: 'Quit' }, 'PATCH');
  ok((await q(`SELECT status FROM home_time WHERE driver_id = $1`, [h])).rows[0].status === 'cancelled' && !(await A('/api/money/open')).list.length, 'a driver who left: his home time is closed and he is off the lists');

  // ---------- groups and passwords ----------
  await q(`INSERT INTO tg_chats (chat_id, title, kind, driver_id, active) VALUES (-900111, 'Hal', 'dispatch', $1, true)`, [h]);
  ok((await rita.s('/api/tg/chats/-900111/mode', { mode: 'updater' }, 'PATCH')).status === 404 && (await q(`SELECT mode FROM tg_chats WHERE chat_id = -900111`)).rows[0].mode !== 'updater', 'a recruiter cannot switch the bot in a group that is not his');
  const other = session(); await other('/api/login', { email: rita.email, password: 'lost-pass-12345' });
  await rita.s('/api/me/password', { current: 'lost-pass-12345', next: 'a-new-pass-12345' });
  ok((await rita.s('/api/me')).status === 200 && (await other('/api/me')).status === 401, 'a new password signs out every other device');

  // ---------- jobs ----------
  let runs = 0, open; const job = require('../src/solo')(() => { runs++; return new Promise((x) => { open = x; }); }); const first = job(); job(); job(); open(); await first; const again = job(); open(); await again; ok(runs === 2, 'a background job never runs on top of itself');
  const turn = require('../src/turn'); const order = []; await Promise.all([turn(1, async () => { await new Promise((x) => setTimeout(x, 30)); order.push('a'); }), turn(1, async () => { order.push('b'); }), turn(1, async () => { throw new Error('x'); }).catch(() => order.push('c'))]); ok(order.join('') === 'abc', 'two clicks of one person are handled one after the other');
  process.exit();
})().catch((e) => { console.log('FAIL', e.stack); process.exit(1); });
