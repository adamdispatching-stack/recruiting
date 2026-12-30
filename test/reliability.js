// The promises the extension and the recruiters depend on: nobody is joined to somebody else by name, nothing counts as
// saved unless it is, a message for Indeed never goes out twice, closed leads leave the call lists, and a key shows
// only what its recruiter may see. Every check here once failed on real code.
// Run against an empty database: node test/reliability.js http://localhost:3999   (DATABASE_URL set)
const BASE = process.argv[2] || 'http://localhost:3999';
const db = require('../src/db'); const { q } = db;
const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
const session = () => { let jar = ''; return async (path, body, method) => { const r = await fetch(BASE + path, { method: method || (body ? 'POST' : 'GET'), headers: { 'Content-Type': 'application/json', Cookie: jar }, body: body ? JSON.stringify(body) : undefined }); const sc = r.headers.get('set-cookie'); if (sc && /sid=/.test(sc)) jar = sc.split(';')[0]; const j = await r.json().catch(() => ({})); return { http: r.status, ...j }; }; };
const chat = (n) => `https://employers.indeed.com/messages?conversationId=reliablechat${n}abcdef`;
(async () => {
  const A = session(); await A('/api/login', { email: 'admin@example.com', password: 'test-password-123' });
  const person = async (name) => { const email = `${name.toLowerCase().replace(/\W/g, '')}@example.com`; const id = (await A('/api/users', { name, email, password: 'reliable-pass-1', role: 'member' })).id; const s = session(); await s('/api/login', { email, password: 'reliable-pass-1' }); return { id, s }; };
  const rita = await person('Rita Rely'), sam = await person('Sam Second'), gus = await person('Gus Gone');
  await A('/api/settings', { share: { on: false, people: null } }, 'PUT');
  const mkKey = async (name, assignTo) => { const key = (await A('/api/keys', { name, assignTo })).key; return async (path, body) => { const r = await fetch(BASE + path, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key }, body: body ? JSON.stringify(body) : undefined }); return { http: r.status, ...(await r.json().catch(() => ({}))) }; }; };
  const ext = await mkKey('Chrome all'), extRita = await mkKey('Chrome Rita', rita.id), extSam = await mkKey('Chrome Sam', sam.id), extGus = await mkKey('Chrome Gus', gus.id);
  const push = (d, X = ext) => X('/api/ext/push', { drivers: Array.isArray(d) ? d : [d] });
  const named = async (n) => (await q(`SELECT * FROM drivers WHERE name = $1 ORDER BY id`, [n])).rows;
  const today = (await A('/api/me')).today;

  // ---------- 1. one name, two drivers ----------
  await push({ id: 'a', name: 'Juan Garcia', account: 'a@x.com', phones: ['2155551001'], conversationUrl: chat('j1'), status: 'Rejected', statusLocked: true });
  await push({ id: 'b', name: 'Juan Garcia', account: 'a@x.com', emails: ['other.juan@example.com'], conversationUrl: chat('j2'), status: 'Interested' });
  let r = await named('Juan Garcia');
  ok(r.length === 2 && r[0].status === 'Rejected' && r[1].status === 'Interested' && !r[0].emails.length, 'same name, same account, another chat and only an email: another driver, with his own status');
  await push({ id: 'c', name: 'Juan Garcia', account: 'b@x.com', phones: ['2155551003'], conversationUrl: chat('j3'), status: 'Replied' });
  ok((await named('Juan Garcia')).length === 3, 'the same name in another account with another phone: a third driver');
  await push({ id: 'b', name: 'Juan Garcia', account: 'a@x.com', phones: ['2155551099'], conversationUrl: chat('j2'), status: 'Interested' });
  r = await named('Juan Garcia'); ok(r.length === 3 && r[1].phones.join() === '2155551099' && r[1].emails.length === 1, 'a new phone number in the same chat is still the same driver');
  // the later chat reaches the website first
  await push({ id: 'z2', name: 'Omar Order', account: 'a@x.com', phones: ['2155551012'], conversationUrl: chat('o2'), status: 'Interested' });
  await push({ id: 'z1', name: 'Omar Order', account: 'a@x.com', phones: ['2155551011'], conversationUrl: chat('o1'), status: 'Not interested' });
  await push({ id: 'z2', name: 'Omar Order', account: 'a@x.com', phones: ['2155551012'], conversationUrl: chat('o2'), status: 'Email collected' });
  r = await named('Omar Order'); ok(r.length === 2 && r[0].status === 'Email collected' && r[1].status === 'Not interested', 'the order they arrive in does not matter');
  await push({ id: 'h', name: 'Mary Phone', account: 'a@x.com', phones: ['2155551020'], conversationUrl: chat('m1'), status: 'Interested' });
  await push({ id: 'w', name: 'Peter Husband', account: 'a@x.com', phones: ['2155551020'], conversationUrl: chat('m2'), status: 'Rejected', statusLocked: true });
  ok((await named('Mary Phone'))[0].status === 'Interested' && (await named('Peter Husband')).length === 1, 'two people with one phone, each with a chat, stay two leads');
  await push({ id: 'i', name: 'Ivan Invited', account: 'a@x.com' }); await push({ id: 'i', name: 'Ivan Invited', account: 'a@x.com', phones: ['2155551030'], conversationUrl: chat('i1') });
  ok((await named('Ivan Invited')).length === 1, 'the driver we invited, answering for the first time, is the same lead');
  const [j1, j2] = await named('Juan Garcia');
  await push({ id: 'x', name: 'Zed Wrong', crmId: j1.id, phones: ['2155551040'], status: 'Hired' });
  ok((await named('Juan Garcia'))[0].status === 'Rejected' && (await named('Zed Wrong')).length === 1, 'a lead number that does not fit the driver is not believed');
  const same = await A(`/api/drivers/${j1.id}/same-name`);
  ok((same.leads || []).some((o) => o.id === j2.id), 'the lead page lists the others with this name, also from the same Indeed account');
  await A(`/api/drivers/${j1.id}/not-same`, { otherId: j2.id });
  ok(!(await A(`/api/drivers/${j1.id}/same-name`)).leads.some((o) => o.id === j2.id), '"Not the same driver" takes the pair off');
  await q(`INSERT INTO drivers (name, name_key, account, phones, conv_ids) VALUES ('Old Mixed', 'old mixed', 'a@x.com', '{2155551051,2155551052}', '{oldmixedchat1abc,oldmixedchat2abc}')`);
  const mix = (await named('Old Mixed'))[0]; const mx = await A(`/api/drivers/${mix.id}/same-name`);
  ok(mx.mixed && mx.mixed.chats === 2 && (await named('Old Mixed')).length === 1, 'an old lead that may hold two drivers is marked for a person, not split');
  await A(`/api/drivers/${mix.id}/not-same`, {}); ok((await A(`/api/drivers/${mix.id}/same-name`)).mixed === null, 'and the mark goes away once somebody checked it');
  // two Chrome profiles bring the same new driver at the same moment
  await Promise.all(Array.from({ length: 12 }, (_, i) => push({ id: 't' + i, name: 'Tina Twice', account: `acc${i % 3}@x.com`, phones: ['2155551060'], status: 'Interested' }, i % 2 ? ext : extRita)));
  r = await named('Tina Twice'); ok(r.length === 1 && r[0].accounts.length === 3, `the same driver from several profiles at the same moment: one lead (${r.length})`);
  // the chat link and its account belong together
  await push({ id: 'k', name: 'Kim Pair', account: 'a@x.com', phones: ['2155551070'], conversationUrl: chat('k1') }); await push({ id: 'k', name: 'Kim Pair', account: 'b@x.com', phones: ['2155551070'] });
  r = (await named('Kim Pair'))[0]; ok(r.account === 'a@x.com' && r.accounts.includes('b@x.com'), 'a chat keeps the account it is in when the driver also shows up in another');

  // ---------- 2. sync ----------
  let p = await push([{ id: 's1', v: 'v1', name: 'Sue Sync', phones: ['2155552001'] }, { id: 's2', v: 'v9', name: '', phones: ['2155552002'] }, { id: 's3', v: 'v3', name: 'Bad Time', phones: ['2155552003'], transcript: 'x\u0000y' }, { id: 's4', v: 'v4', name: 'Sal Sync', phones: ['2155552004'] }]);
  ok((p.saved || []).map((x) => x.id + x.v).join() === 's1v1,s4v4' && p.saved.every((x) => x.crmId > 0 && x.url), 'the answer names exactly the records and versions that were saved');
  ok((p.failed || []).map((x) => x.id).sort().join() === 's2,s3', 'and the ones that were not, inside a batch that went through');
  const pull = await ext('/api/ext/pull?since=1970-01-01T00:00:00Z');
  const pj = pull.drivers.find((d) => d.id === j2.id); ok(pj && pj.convIds.length === 1 && 'statusAt' in pj, 'the pull names each lead by its number and chats, not only by name');
  await q(`UPDATE drivers SET owner_id = CASE WHEN id = $1 THEN $2::int ELSE $3::int END WHERE id IN ($1, $4)`, [j1.id, rita.id, sam.id, j2.id]);
  const pull2 = await ext('/api/ext/pull?since=' + encodeURIComponent(new Date().toISOString()));
  ok(!pull2.owners['juan garcia'] && pull2.ownerIds[j1.id] === 'Rita Rely' && pull2.ownerIds[j2.id] === 'Sam Second', 'two drivers with one name and two recruiters: no recruiter is shown by name, each is right by number');
  const who = await ext('/api/ext/whois', { drivers: [{ id: 'l1', name: 'Juan Garcia', cids: ['reliablechatj2abcdef'], phones: [], emails: [] }, { id: 'l2', name: 'Juan Garcia', cids: [], phones: [], emails: [] }] });
  ok(who.ids && who.ids.l1 === j2.id && !who.ids.l2, 'an older record learns its lead number by its chat, never by its name');
  // two people set a status by hand
  const sue = (await named('Sue Sync'))[0]; await A('/api/drivers/' + sue.id, { status: 'Rejected', lostReason: 'Other', lostNote: 'test' }, 'PATCH');
  p = await push({ id: 's1', v: 'v2', name: 'Sue Sync', phones: ['2155552001'], status: 'Onboarding', statusLocked: true, statusAt: new Date(Date.now() - 3600e3).toISOString() });
  ok((await named('Sue Sync'))[0].status === 'Rejected' && (p.conflicts || []).length === 1 && p.conflicts[0].kept === 'Rejected', 'an older choice by hand in Chrome does not replace a newer one on the website, and Chrome is told');
  await push({ id: 's1', v: 'v3', name: 'Sue Sync', phones: ['2155552001'], status: 'Relay invite sent', statusLocked: true, statusAt: new Date(Date.now() + 2000).toISOString() });
  ok((await named('Sue Sync'))[0].status === 'Relay invite sent', 'a later choice by hand in Chrome does');

  // ---------- 3. closed leads and the call lists ----------
  const add = async (name, more) => { const id = (await q(`INSERT INTO drivers (name, name_key, status, phones) VALUES ($1, $2, 'Interested', '{2155553000}') RETURNING id`, [name, db.keyOf(name)])).rows[0].id; const k = Object.keys(more); await q(`UPDATE drivers SET ${k.map((c, i) => `${c} = $${i + 2}`).join(', ')} WHERE id = $1`, [id, ...k.map((c) => more[c])]); return id; };
  const lists = async (id) => { const dash = await rita.s('/api/dashboard'), due = await rita.s('/api/drivers?due=1&owner=me&limit=500'), over = await rita.s('/api/drivers?overdue=1&owner=me&limit=500'); const sg = (await rita.s('/api/plan')).suggestions || []; return [dash.calls.some((d) => d.id === id), due.drivers.some((d) => d.id === id), over.drivers.some((d) => d.id === id), sg.some((d) => d.id === id)]; };
  const due0 = (await A('/api/dashboard')).attention.due;
  const h = await add('Hank Hired', { owner_id: rita.id, follow_up: '2020-01-01' }), n = await add('Nora No', { owner_id: rita.id, follow_up: today });
  ok((await lists(h)).slice(0, 3).every(Boolean) && (await lists(n))[0], 'an open lead with a follow-up that is due is on the lists');
  await A('/api/drivers/' + h, { status: 'Hired' }, 'PATCH'); await rita.s('/api/drivers/' + n, { status: 'Not interested', lostReason: 'Pay' }, 'PATCH');
  ok(!(await lists(h)).some(Boolean) && !(await lists(n)).some(Boolean), 'hired and not interested: off the call list, off due, off overdue');
  ok((await A('/api/dashboard')).attention.due === due0, 'and off the admin\'s count');
  ok((await q(`SELECT 1 FROM drivers WHERE id = ANY($1::int[]) AND follow_up IS NOT NULL`, [[h, n]])).rows.length === 2, 'the date itself is kept');
  await rita.s('/api/drivers/' + n, { status: 'Interested' }, 'PATCH'); ok((await lists(n))[0], 'opened again: back on the call list');
  await rita.s('/api/drivers/' + n, { status: 'Not interested', lostReason: 'Pay' }, 'PATCH'); await rita.s('/api/drivers/' + n, { followUp: '2099-01-01' }, 'PATCH'); await q(`UPDATE drivers SET follow_up = $2 WHERE id = $1`, [n, today]);
  ok((await lists(n))[0], 'a date picked after the lead was closed ("call me in spring") still comes up');
  // a call-back that was done
  const c1 = await add('Cal Called', { owner_id: rita.id }), c2 = await add('Cid Notreached', { owner_id: rita.id });
  for (const id of [c1, c2]) await rita.s(`/api/drivers/${id}/callback`, { at: new Date(Date.now() + 30 * 60000).toISOString() });
  await rita.s(`/api/drivers/${c1}/callback`, { done: true }); ok(!(await lists(c1))[0], 'a call-back marked as called takes the driver off the list');
  await rita.s(`/api/drivers/${c2}/notes`, { kind: 'call', outcome: 'No answer', indeed: false });
  ok((await q(`SELECT follow_up > $2::date t FROM drivers WHERE id = $1`, [c2, today])).rows[0].t === true || (await lists(c2))[0] === false, 'not reached at the call-back: he comes back tomorrow');
  ok((await q(`SELECT follow_up FROM drivers WHERE id = $1`, [c2])).rows[0].follow_up !== null, 'and is not forgotten');
  // the AI closes a lead: no reminder rings for him
  await push({ id: 'cb', name: 'Clark Closed', account: 'a@x.com', phones: ['2155553090'], conversationUrl: chat('cl'), status: 'Interested', callbackAt: new Date(Date.now() + 3600e3).toISOString() });
  await push({ id: 'cb', name: 'Clark Closed', account: 'a@x.com', phones: ['2155553090'], conversationUrl: chat('cl'), status: 'Not interested', updatedAt: new Date(Date.now() + 1000).toISOString(), callbackAt: undefined });
  const cl = (await named('Clark Closed'))[0]; await q(`UPDATE drivers SET callback_at = callback_at WHERE id = $1`, [cl.id]); db.settings.tz = db.settings.tz || 'America/New_York';
  const n0 = +(await q(`SELECT count(*) n FROM notices WHERE driver_id = $1`, [cl.id])).rows[0].n; await q(`UPDATE drivers SET callback_reminded = 0 WHERE id = $1`, [cl.id]);
  await require('../src/callback').tick(); ok(+(await q(`SELECT count(*) n FROM notices WHERE driver_id = $1`, [cl.id])).rows[0].n === n0 && (await named('Clark Closed'))[0].callback_state === 'done', 'not interested, told by the AI: his old call-back does not ring');

  // ---------- 4. Indeed messages: once, or a person looks ----------
  const lead = async (nm, cid, phone, owner) => { await push({ id: cid, name: nm, account: 'a@x.com', phones: [phone], conversationUrl: chat(cid), status: 'Interested' }); const d = (await named(nm))[0]; if (owner) await q(`UPDATE drivers SET owner_id = $2 WHERE id = $1`, [d.id, owner]); await A(`/api/drivers/${d.id}/notes`, { kind: 'call', outcome: 'No answer' }); return { id: d.id, m: (await q(`SELECT id FROM indeed_outbox WHERE driver_id = $1`, [d.id])).rows[0].id }; };
  const st = async (id) => (await q(`SELECT status FROM indeed_outbox WHERE id = $1`, [id])).rows[0].status;
  const older = (id) => q(`UPDATE indeed_outbox SET claimed_at = now() - interval '2 hours', pressed_at = CASE WHEN pressed_at IS NULL THEN NULL ELSE now() - interval '2 hours' END WHERE id = $1`, [id]).catch(() => q(`UPDATE indeed_outbox SET claimed_at = now() - interval '2 hours' WHERE id = $1`, [id]));
  const m1 = await lead('Dora Delivered', 'd1', '2155554001');
  let c = await ext(`/api/ext/outbox/${m1.m}/claim`, { safe: true }); await ext(`/api/ext/outbox/${m1.m}/begin`, { token: c.token });
  await older(m1.m); await ext('/api/ext/outbox');
  ok((await st(m1.m)) === 'uncertain' && !(await ext('/api/ext/outbox')).items.some((x) => x.id === m1.m), 'Send was pressed and no answer came: uncertain, and never offered again');
  await ext(`/api/ext/outbox/${m1.m}/done`, { ok: true, token: c.token }); await ext(`/api/ext/outbox/${m1.m}/done`, { ok: true, token: c.token });
  ok((await st(m1.m)) === 'sent' && +(await q(`SELECT count(*) n FROM driver_events WHERE driver_id = $1 AND text LIKE 'Indeed message after%'`, [m1.id])).rows[0].n === 1, 'the answer that comes late, and twice, makes it sent, once');
  const m2 = await lead('Dan Dropped', 'd2', '2155554002');
  c = await ext(`/api/ext/outbox/${m2.m}/claim`, { safe: true }); await older(m2.m);
  ok((await ext('/api/ext/outbox')).items.some((x) => x.id === m2.m), 'taken but Send never pressed: offered to another profile');
  const c9 = await extRita(`/api/ext/outbox/${m2.m}/claim`, { safe: true });
  ok((await ext(`/api/ext/outbox/${m2.m}/begin`, { token: c.token })).http === 409 && (await extRita(`/api/ext/outbox/${m2.m}/begin`, { token: c9.token })).ok, 'the first profile waking up late may not send it any more, the second may');
  ok((await ext(`/api/ext/outbox/${m2.m}/done`, { ok: false, error: 'x', token: c.token })).http === 409 && (await st(m2.m)) === 'sending', 'nor may it say how it went');
  const m3 = await lead('Olly Oldext', 'd3', '2155554003'); await ext(`/api/ext/outbox/${m3.m}/claim`, {}); await older(m3.m); await ext('/api/ext/outbox');
  ok((await st(m3.m)) === 'uncertain', 'an older extension that went silent: uncertain, not sent again');
  ok((await A('/api/indeed-outbox/' + m3.m, { action: 'retry' })).ok && (await st(m3.m)) === 'pending', 'a person who looked at the chat can send it again');
  const both = await lead('Bea Both', 'd4', '2155554004'); const cs = await Promise.all([ext, extRita, ext, extRita, ext].map((X) => X(`/api/ext/outbox/${both.m}/claim`, { safe: true })));
  ok(cs.filter((x) => x.ok).length === 1, 'five profiles at the same moment: one gets it');
  const winner = cs.find((x) => x.ok); await A('/api/drivers/' + both.id, { status: 'Rejected', lostReason: 'Other', lostNote: 'test' }, 'PATCH');
  ok((await ext(`/api/ext/outbox/${both.m}/begin`, { token: winner.token })).http === 409 && (await st(both.m)) === 'failed', 'the lead was closed meanwhile: not sent');

  // ---------- 5. who may see what ----------
  await A('/api/settings', { visibility: 'own' }, 'PUT');
  const priv = await lead('Paula Private', 'p1', '2155555001', sam.id);
  ok(!(await extRita('/api/ext/outbox')).items.some((x) => x.id === priv.m) && (await extSam('/api/ext/outbox')).items.some((x) => x.id === priv.m), 'a recruiter\'s Chrome sees only the messages of its own leads');
  ok((await extRita(`/api/ext/outbox/${priv.m}/claim`, { safe: true })).http === 409, 'and cannot take another\'s');
  ok(!(await extRita('/api/ext/whois', { drivers: [{ id: 'q', name: 'Paula Private', cids: [], phones: ['2155555001'], emails: [] }] })).ids?.q, 'nor learn who a phone number belongs to');
  await push({ id: 'pp', name: 'Paula Private', account: 'b@x.com', phones: ['2155555099'], conversationUrl: chat('pp2') }); const mineP = (await named('Paula Private')).find((d) => d.phones.includes('2155555099')); await q(`UPDATE drivers SET owner_id = $2 WHERE id = $1`, [mineP.id, rita.id]);
  ok((await rita.s(`/api/drivers/${mineP.id}/same-name`)).leads.length === 0, 'the list of possible duplicates does not show a recruiter somebody else\'s lead');
  ok(!(await extRita('/api/ext/pull?since=' + encodeURIComponent(new Date().toISOString()))).shared['paula private'], 'nor does the list of names in several accounts');
  await A('/api/settings', { visibility: 'all' }, 'PUT');
  await A('/api/users/' + gus.id, { active: false }, 'PATCH');
  ok((await extGus('/api/ext/pull')).http === 403 && (await extGus('/api/ext/outbox')).http === 403 && (await extGus('/api/ext/tg/info')).http === 403 && (await extGus('/api/ext/ping')).http === 403, 'the key of somebody without access shows nothing');
  p = await push({ id: 'gg', name: 'Gail Applied', phones: ['2155555010'], status: 'Interested' }, extGus); const gail = (await named('Gail Applied'))[0];
  ok(p.ok && gail && !gail.owner_id, 'but the applicant it brings in is not lost, and goes to nobody in particular');

  // ---------- 6. where the alerts go ----------
  const APPL = 700000001, BOSS = 700000002, DRVG = -700000003, UNK = -700000004;
  await q(`INSERT INTO tg_people (tg_id, name) VALUES ($1, 'Andy Applicant')`, [APPL]);
  await q(`INSERT INTO tg_messages (chat_id, msg_id, from_id, from_name, is_bot, text, at) VALUES ($1, 1, $1, 'Andy Applicant', false, 'hello?', now())`, [APPL]);
  await q(`INSERT INTO tg_chats (chat_id, title, kind, driver_id, active) VALUES ($1, 'Hank dispatch', 'dispatch', $2, true)`, [DRVG, h]);
  ok(!(await ext('/api/ext/tg/recent-chat')).chatId, 'an applicant who wrote to the bot last is never offered as the place for the alerts');
  let i = await ext('/api/ext/tg/info?chat=' + APPL); ok(!i.alertChat && i.allowed === false, 'his private chat is not allowed');
  ok((await ext('/api/ext/tg/info?chat=' + DRVG)).allowed === false && (await ext('/api/ext/tg/info?chat=' + UNK)).allowed === false, 'nor a driver\'s group, nor a group nobody knows');
  ok((await ext('/api/ext/tg/messages?chat=' + APPL + '&after=0')).http === 403 && (await ext('/api/ext/tg/messages?chat=' + DRVG + '&latest=1')).http === 403, 'and a key cannot read those chats');
  await q(`INSERT INTO tg_people (tg_id, name, user_id, role) VALUES ($1, 'Boss on Telegram', (SELECT id FROM users WHERE role = 'admin' ORDER BY id LIMIT 1), 'staff')`, [BOSS]);
  i = await ext('/api/ext/tg/info?chat=' + BOSS); ok(i.alertChat.chatId === String(BOSS) && i.allowed === true, 'the admin who connected Telegram on the website is');
  await q(`INSERT INTO tg_people (tg_id, name, user_id, role) VALUES (700000005, 'Gus on Telegram', $1, 'staff')`, [gus.id]);
  ok((await ext('/api/ext/tg/info?chat=700000005')).allowed === false, 'somebody whose access was removed is not');
  await q(`UPDATE tg_people SET user_id = NULL, role = 'driver' WHERE tg_id = $1`, [BOSS]); ok((await ext('/api/ext/tg/info?chat=' + BOSS)).allowed === false, 'and it is checked again each time');

  // ---------- 7. found by a second look ----------
  await push({ id: 'g1', name: 'Pedro Molina', account: 'a@x.com', phones: ['2155557001'], conversationUrl: chat('g1'), status: 'Interested' });
  await push({ id: 'g2', name: 'Lucia Molina', account: 'a@x.com', phones: ['2155557001'], conversationUrl: chat('g2'), status: 'Rejected', statusLocked: true });
  await push({ id: 'g3', name: 'Oscar Molina', account: 'b@x.com', phones: ['2155557001'], status: 'Replied' });
  ok((await named('Pedro Molina'))[0].status === 'Interested' && (await named('Lucia Molina')).length === 1 && (await named('Oscar Molina')).length === 1, 'a family with one surname and one phone: each his own lead');
  await push({ id: 'g4', name: 'Pedro', account: 'b@x.com', phones: ['2155557001'], status: 'Replied' }); ok((await named('Pedro')).length === 0, 'the same first name and phone, written shorter, is the same driver');
  const hw = (await A('/api/drivers', { name: 'Hector Walkin', source: 'Facebook' })).id;
  await push({ id: 'hw', name: 'Hector Walkin', account: 'a@x.com', phones: ['2155557010'], conversationUrl: chat('hw'), status: 'Replied' });
  ok(hw && (await named('Hector Walkin')).length === 2, 'a lead added by hand with only a name is not joined to an applicant with that name');
  // corrections by hand
  const fx = { id: 'fx', name: 'Fay Fixed', account: 'a@x.com', phones: ['2155557020', '2155557021'], location: 'Wrong Town, PA', answers: { cdl: 'B', home: 'x' }, conversationUrl: chat('fx'), status: 'Replied' };
  await push(fx); const fay = (await named('Fay Fixed'))[0];
  await A('/api/drivers/' + fay.id, { location: 'Reading, PA', phones: ['2155557020'], answers: { cdl: 'A', home: 'x' } }, 'PATCH');
  await push({ ...fx, answers: { cdl: 'B', home: 'weekly' }, lastMessage: 'hi', updatedAt: new Date().toISOString() }); let f2 = (await named('Fay Fixed'))[0];
  ok(f2.location === 'Reading, PA' && f2.phones.join() === '2155557020' && f2.answers.cdl === 'A' && f2.answers.home === 'weekly' && f2.last_message === 'hi', 'what a person corrected stays, the rest is still updated: ' + JSON.stringify([f2.location, f2.phones, f2.answers]));
  await A('/api/drivers/' + fay.id, { phones: ['2155557020', '2155557021'] }, 'PATCH'); await push(fx); ok((await named('Fay Fixed'))[0].phones.length === 2, 'a number put back by hand is back');
  // recruiters and hired drivers' groups
  const hd = (await named('Hector Walkin'))[0].id; await q(`UPDATE drivers SET status = 'Hired', owner_id = $2, follow_up = NULL WHERE id = $1`, [hd, rita.id]);
  await q(`INSERT INTO tg_chats (chat_id, title, kind, driver_id, active) VALUES (-700000010, 'Hector dispatch', 'dispatch', $1, true)`, [hd]); await q(`INSERT INTO tg_messages (chat_id, msg_id, from_id, from_name, is_bot, text, at) VALUES (-700000010, 1, 5, 'X', false, 'secret pay talk', now())`);
  const shut = []; for (const [p2, b2] of [['tg-chat'], ['tg-chat', { text: 'hello' }], ['tg'], ['tg-people'], ['weeks'], ['weeks/build', { week: '2026-01-04' }], ['profile'], ['profile/build', {}]]) shut.push((await rita.s(`/api/drivers/${hd}/${p2}`, b2)).http);
  ok(shut.every((x) => x === 404 || x === 403), 'a recruiter does not read or write the groups of a hired driver, by any address: ' + shut.join()); ok(JSON.stringify(await A(`/api/drivers/${hd}/tg-chat`)).includes('secret pay talk'), 'an admin does');
  await q(`INSERT INTO tg_questions (chat_id, driver_id, msg_id, text, asked_at) VALUES (-700000010, $1, 1, 'hired question', now())`, [hd]); await q(`INSERT INTO tg_drafts (chat_id, driver_id, driver_text, draft, kind) VALUES (-700000010, $1, 'x', 'hired draft', 'reply')`, [hd]);
  ok(!/hired question/.test(JSON.stringify(await rita.s('/api/tg/questions'))) && !/hired draft/.test(JSON.stringify(await rita.s('/api/tg/drafts'))) && /hired draft/.test(JSON.stringify(await A('/api/tg/drafts'))), 'nor the questions and waiting replies from them');
  // closed leads stay off the list
  const ph = (await named('Lucia Molina'))[0].id; await q(`UPDATE drivers SET follow_up = '2026-01-01', status = 'Rejected', parked = TRUE WHERE id = $1`, [ph]); await q(`UPDATE drivers SET parked = TRUE WHERE id = $1`, [ph]);
  await A(`/api/drivers/${ph}/notes`, { kind: 'call', outcome: 'No answer' }); ok((await q(`SELECT parked FROM drivers WHERE id = $1`, [ph])).rows[0].parked === true, 'a missed call logged on a closed lead does not put him back on the call list');
  // Indeed messages: the same moment
  await push({ id: 'dc', name: 'Dina Double', account: 'a@x.com', phones: ['2155557030'], conversationUrl: chat('dc'), status: 'Interested' }); const dc = (await named('Dina Double'))[0];
  await Promise.all([1, 2, 3, 4].map(() => A(`/api/drivers/${dc.id}/notes`, { kind: 'call', outcome: 'No answer' }))); const dq = (await q(`SELECT id FROM indeed_outbox WHERE driver_id = $1`, [dc.id])).rows;
  ok(dq.length === 1, 'four clicks on "No answer" at once: one Indeed message, not ' + dq.length);
  const race = await Promise.all([A('/api/indeed-outbox/' + dq[0].id, { action: 'cancel' }), ext(`/api/ext/outbox/${dq[0].id}/claim`, { safe: true })]);
  ok((race[0].ok ? 1 : 0) + (race[1].ok ? 1 : 0) === 1, 'stopped and taken at the same moment: only one of the two happens');
  // somebody who left, in Telegram; the plan
  const lib = require('../src/lib'), bot = require('../src/tg/bot'); await lib.loadGone();
  ok(!bot.isStaff({ user_id: gus.id, role: 'staff' }) && bot.isStaff({ user_id: rita.id }) && bot.isStaff({ role: 'staff' }), 'the bot no longer obeys somebody whose access was removed');
  await q(`UPDATE drivers SET owner_id = $2 WHERE id = $1`, [dc.id, rita.id]); const coach = require('../src/api-coach');
  const plan = { goal: 'Talk to Dina about the lease', items: [{ driverId: dc.id, time: '00:00' }] }; await rita.s('/api/plan', plan); await q(`UPDATE day_plans SET items = jsonb_set(items, '{0,reminded}', 'true') WHERE user_id = $1`, [rita.id]); await rita.s('/api/plan', { ...plan, goal: plan.goal + ' today' });
  ok((await q(`SELECT items FROM day_plans WHERE user_id = $1`, [rita.id])).rows[0].items[0].reminded === true, 'saving the plan again does not bring the same reminder twice');
  await Promise.all([db.migrate(), db.migrate(), db.migrate()]); ok((await named('Fay Fixed'))[0].location === 'Reading, PA', 'three copies updating the database at once: no error, nothing changed');
  ok('coachNudge' in db.settings, 'the Monday reminder is remembered over a restart');
  // a waiting Telegram reply, sent by two people at once, and one Telegram never answers for
  let went = 0; const real = globalThis.fetch; process.env.TELEGRAM_BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN || '999:test'; let how = 'ok';
  globalThis.fetch = async (u, o) => { if (!/sendMessage/.test(String(u))) return real(u, o); went++; await new Promise((r) => setTimeout(r, 50)); if (how === 'silent') throw new Error('timeout'); return { ok: how === 'ok', status: how === 'ok' ? 200 : 400, json: async () => (how === 'ok' ? { ok: true, result: { message_id: 9000 + went, date: 1 } } : { ok: false, error_code: 400, description: 'chat not found' }) }; };
  const onb = require('../src/tg/onboard'); const mk = async () => (await q(`INSERT INTO tg_drafts (chat_id, driver_id, driver_text, draft, kind) VALUES (-700000010, $1, 'x', 'hi there', 'case') RETURNING *`, [hd])).rows[0]; const stOf = async (d) => (await q(`SELECT state FROM tg_drafts WHERE id = $1`, [d.id])).rows[0].state;
  let dr = await mk(); const two = await Promise.allSettled([onb.postDraft(dr, 'hi there', { name: 'A' }), onb.postDraft(dr, 'hi there', { name: 'B' })]);
  ok(went === 1 && two.filter((x) => x.status === 'fulfilled').length === 1, 'two people send the same waiting reply at once: it goes out once');
  how = 'no'; dr = await mk(); await onb.postDraft(dr, 'x', { name: 'A' }).catch(() => {}); ok((await stOf(dr)) === 'open', 'Telegram says no: the reply waits again');
  how = 'silent'; dr = await mk(); const er = await onb.postDraft(dr, 'x', { name: 'A' }).catch((e) => e); ok((await stOf(dr)) === 'uncertain' && /may have gone out/.test(er.message), 'Telegram does not answer: it is not offered again, and the person is told to look');
  process.exit();
})().catch((e) => { console.log('FAIL stopped: ' + e.stack); process.exit(1); });
