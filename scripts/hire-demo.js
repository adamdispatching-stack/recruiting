// Demo applicants for the Dispatcher hiring page: a fresh invitation, a saved draft, a locked submission, people at
// several review stages, an expired and a cancelled invitation. For a LOCAL copy of the website.
//   DATABASE_URL=postgresql://…localhost… node scripts/hire-demo.js [http://localhost:3000]
// It refuses any database that is not on this computer unless --yes is given. Running it again replaces the demo rows
// (labels starting with "DEMO") and prints new links and codes.
const base = (process.argv.slice(2).find((a) => /^https?:/.test(a)) || 'http://localhost:3000').replace(/\/+$/, '');
const dbUrl = process.env.DATABASE_URL || '';
if (!/localhost|127\.0\.0\.1/.test(dbUrl) && !process.argv.includes('--yes')) { console.error('This fills in demo applicants. The database is not on this computer, so nothing was done (add --yes if you really mean it).'); process.exit(1); }
const db = require('../src/db'); const H = require('../src/hire'); const api = require('../src/api-hire');

const T1 = { broker: 'Blue Ridge Logistics', load: 'BR-48213', putime: 'Tuesday 10:00 AM', puaddr: '2750 Industrial Pkwy, Atlanta, GA', deltime: 'Wednesday 8:00 AM', deladdr: '4140 Commerce St, Dallas, TX', rate: '$1,950', notes: 'Driver must call the receiver 1 hour before arrival. Pickup number 77410.' };
const T5 = { miles: '452', hours: '6 h 45 min', call: '9:00 AM', can: 'No' };
const ai = (levels, summary, concerns = '', invented = '') => ({ demo: true, model: 'demo', at: new Date().toISOString(), odd: false, summary, concerns, invented,
  criteria: Object.fromEntries(H.AI_KEYS.map((k, i) => [k, { level: levels[i], why: ['Nothing was written.', 'The answer misses most of what the task asked for.', 'The main points are there, but one part is missing or vague.', 'Complete and exact, in a few plain words.'][levels[i]] }])) });
// levels in the order: meaning, need, alt, resched, plan, follow, handover, priority, learn, english
// what the driver said on the phone, as each demo person remembered it; and the computer test of those who took it
const M2 = { truck: '418', city: 'Columbus, Ohio', door: '27', time: '3:40 PM', trailer: '5309', fuel: '30 minutes' };
const MEMORY = { 'DEMO weak': { truck: '481', city: 'Ohio', door: '', time: '4 PM', trailer: '', fuel: '30' }, 'DEMO low computer': { ...M2, trailer: '5390' }, 'DEMO shortlisted': { ...M2, door: '' } };
const BACKGROUND = { 'DEMO strong': ['About 8 years, every day', 'Sometimes, strategy games'], 'DEMO interview': ['6 years, at university and at work', 'No'], 'DEMO hired': ['10 years', 'Football games with friends'], 'DEMO low computer': ['Mostly my phone. A laptop a few times', 'No'], 'DEMO weak': ['2 years', 'Yes, shooters'] };
const H2 = require('../src/hire2');
// two demo computer tests, each on its own content: one strong in the office, one weaker at home
const demo2 = (seed, weak) => { const d = H2.make(seed), best = d.decide.rounds.map(H2.rightIn), row = d.find.rows.find((x) => x[0] === d.find.ask), diffs = d.diff.rows.map((x, i) => (x[0] !== x[1] ? i : -1)).filter((i) => i >= 0);
  const other = d.find.rows.find((x) => x[0] !== d.find.ask);
  return weak ? { typing: { typed: d.typing.text.replace('will take', 'wil take').replace('tomorrow', 'tommorow'), ms: 78000 }, copy: { values: [d.copy.items[0].value, d.copy.items[1].value, d.copy.items[2].value.slice(0, -1) + '0'], ms: 71000, pastes: 2, keyPastes: 0, typedChars: 18 }, mouse: { hits: 12, misses: 4, avgMs: 1180 },
    find: { values: [row[1].split(',')[0], row[3], other[4]], ms: 96000, ctrlF: false }, diff: { picked: [...diffs.slice(0, 3), diffs.includes(4) ? 5 : 4], ms: 75000 },
    decide: { answers: best.map((a, i) => (i === 3 ? (a === 'sup' ? 0 : 'sup') : i === 7 ? null : a)), ms: best.map(() => 8900), replies: d.decide.questions.map((q, i) => (i === 1 ? null : { pick: i === 2 ? (q.right + 1) % 3 : q.right, ms: 9000 })) }, screen: { w: 1366, h: 768, starts: 2 } }
    : { typing: { typed: d.typing.text, ms: 41000 }, copy: { values: d.copy.items.map((x) => x.value), ms: 24000, pastes: 3, keyPastes: 3 }, mouse: { hits: 12, misses: 1, avgMs: 780 },
      find: { values: [row[1], row[3], row[4]], ms: 31000, ctrlF: true }, diff: { picked: diffs, ms: 52000 }, decide: { answers: best, ms: best.map(() => 5200), replies: d.decide.questions.map((q) => ({ pick: q.right, ms: 6000 })) }, screen: { w: 1920, h: 1080, starts: 1 } }; };
const STAGE2 = { 'DEMO interview': { where: 'office', seed: 4242, results: demo2(4242, false) }, 'DEMO hired': { where: 'home', seed: 777, results: demo2(777, true) } };
const PEOPLE = [
  { label: 'DEMO strong', status: 'Needs review', contact: { name: 'Amira Haddad', telegram: '@amira_h', email: 'amira@example.com', city: 'Yunusobod' }, t1: T1,
    t2: { marcus: 'Better can mean more money, fewer miles, or a load that takes him toward home. He said this morning he wants to be in Nashville by Friday, and Dallas takes him the other way. I reply: "Marcus, what matters most for this one: the pay, or getting you toward Nashville for Friday? Tell me and I will look for that."',
      elena: 'She is telling me the 8:00 AM delivery in Dallas will be missed, and she needs the appointment moved. I ask her when she expects to be loaded and what arrival time is realistic. Then I write to the broker now: loading is delayed 3 hours at the shipper, can the delivery move, and I give the time Elena gave me. I tell Elena I will update her as soon as the broker answers, and check again in 30 minutes.' },
    t3: { print: 'I call QuickPrint now on 555-0142. If they answer I ask if the signs will be ready before tomorrow noon. If nobody answers or they cannot do it, I order from SignPro, the second approved shop, with the same deadline. I tell Andre where it stands and check again at 1:00 PM. Only if both shops fail I go to Alex.',
      pickup: 'I do not accept yet. I write to the broker: "Our driver can be at the shipper at 9:00 AM at the earliest. Can the pickup move to 9:00 AM or later?" I tell the driver I am waiting for the answer. If the broker says no, I look for another driver who can make 6:00 AM, or another load for him. I check back with the broker in 20 minutes if there is no reply.' },
    t4: { first: '1. Sara. Her truck is stopped at exit 112 on I-40 and the delivery is at 10:00 AM. Nobody told her broker. I message and call Sara now for her status, then tell the broker what I know and that I will update. 2. NW-5521. The signed confirmation is due at 8:00 AM, one hour from now. I get it signed and send it to Kelly. 3. Tom is empty in Houston. I start looking for a load for him.',
      handover: 'OPEN: Sara, truck stopped I-40 exit 112, delivery Nashville 10:00 AM. Me. Status from Sara and broker informed by 7:15. | NW-5521 signed confirmation to Kelly. Me. By 8:00 AM. | Tom empty in Houston, needs a load. Me. Today. | Fuel receipts to accounting. By Friday. | Tom medical card expires in 12 days. Safety, remind Tom this week. Ivan is on time for Memphis 9:30, nothing needed.' },
    t5: { ...T5, plan: 'Ivan cannot make it: Dallas to Memphis is about 450 miles, almost 7 hours, and he is only empty at 1:00 PM. I tell the broker the earliest he can be there is about 8:30 PM and ask if the pickup can move to 9:00 PM or Wednesday morning. If not, I offer another driver who is closer or pass on the load.' },
    t6: { reply: 'Hi Sara. Yesterday the shop said maybe Thursday, but that is not confirmed. Today they have not answered me yet. I am calling them now and I will write to you by 2:00 PM with what they say.' },
    t7: { reply: 'Hi Kelly. What I know: at 12:10 PM Ivan was 150 miles from the receiver. What I do not know: where he is right now, he has not answered since 1:45 PM, so I cannot confirm 5:00 PM yet. I am calling him now and will update you by 2:20 PM.' },
    ai: ai([3, 3, 3, 3, 3, 3, 3, 3, 3, 3], 'Asks before acting, connects what people said earlier, and always sets a time to check again. Never states a time she was not given.') },
  { label: 'DEMO shortlisted', status: 'Shortlisted', contact: { name: 'Diego Ramos', telegram: '@diegor', email: '', city: 'Chilonzor' }, t1: { ...T1, deltime: '8:00 AM', notes: 'Call receiver 1 hour before arrival' },
    t2: { marcus: 'I ask him: what do you mean by better, more money or less miles? Then I search.', elena: 'She will be late for the delivery. I tell the broker she is delayed at the shipper and ask if the receiver can take her later.' },
    t3: { print: 'I call the print shop by phone. If they do not answer I order from SignPro.', pickup: 'I ask the broker if the pickup can be at 9:00 AM because the driver cannot be there at 6:00. If not I look for another load.' },
    t4: { first: 'First Sara because her truck has a problem and delivery is 10 AM. Second the rate confirmation for Kelly before 8. Third Tom needs a load.', handover: 'Sara truck problem, I am on it. NW-5521 confirmation sent before 8. Tom needs load. Fuel receipts Friday.' },
    t5: { ...T5, hours: '7', plan: 'He cannot make 6 PM. I ask the broker for a later pickup time.' },
    t6: { reply: 'Hi Sara, the shop said maybe Thursday. I will ask them again and tell you.' },
    t7: { reply: 'Hi Kelly, at 12:10 he was 150 miles away. He is not answering right now so I cannot confirm 5 PM. I am calling him and will update you soon.' },
    ai: ai([2, 2, 3, 3, 2, 2, 2, 3, 2, 3], 'Sound decisions and clear writing. Asks before acting, but does not pick up on Nashville. Follow-up times are often missing.', 'Ask how he makes sure nothing is forgotten when several things are open.'), notes: ['Good first impression in Telegram, answers fast.'] },
  { label: 'DEMO interview', status: 'Interview', contact: { name: 'Nilufar Karimova', telegram: '+998 90 123 45 67', email: 'nilufar@example.com', city: 'Mirzo Ulug\'bek' }, t1: { ...T1, deltime: 'Wed 08:00', rate: '1950' },
    t2: { marcus: 'He wrote before that he wants to be home in Nashville on Friday. Dallas is far from Nashville. So maybe better is a load in direction of home. I ask him: "Do you want a load closer to Nashville, or more pay?"', elena: 'She cannot deliver at 8 AM. I ask her what time she can arrive really. I write the broker immediately and ask to change the appointment. I do not promise anything before broker answers.' },
    t3: { print: 'Call QuickPrint 555-0142. No answer or not ready in time: order at SignPro. Tell Andre. Check again at 2 PM. If both no, tell Alex.', pickup: 'Write to broker, ask to move pickup to 9:00 AM, this is earliest for my driver. Wait for answer, do not accept before. If no, find other driver or other load. Tell driver the status.' },
    t4: { first: '1) Sara, truck stopped, delivery 10:00, broker knows nothing. Ask Sara status, inform broker. 2) NW-5521 confirmation until 8:00. 3) Tom is empty, find load.', handover: 'Sara: truck stopped exit 112 I-40, delivery 10:00 Nashville, me, now. NW-5521: sign and send to Kelly, me, 8:00. Tom: empty Houston, find load, me, today. Fuel receipts: Friday. Medical card Tom: 12 days, safety.' },
    t5: { ...T5, plan: 'No, 450 miles is 7 hours, he arrives after 8 PM. I ask broker if pickup can be later, at 9 PM or next morning. If not possible I say we cannot take it.' },
    t6: { reply: 'Hello Sara, the shop told yesterday maybe Thursday but it is not sure. I am waiting their answer today. I will write you when I know.' },
    t7: { reply: 'Hello Kelly. Known: 12:10 PM driver was 150 miles from receiver. Not known: his position now, he does not answer from 1:45 PM. I cannot confirm 5 PM now. I call him now, next update 2:20 PM.' },
    ai: ai([3, 3, 3, 3, 3, 3, 3, 3, 3, 2], 'Thinks before acting and follows the rules precisely. Used the feedback fully in the second reply. The English has small slips but every line is understood.'),
    interview: { items: { first: { notes: 'Asked Sam for details, then checked Lena.', level: 2 }, notify: { notes: 'Broker and supervisor, in that order.', level: 3 } }, overall: 'Calm. Needed a prompt on documentation.', at: new Date().toISOString(), by: 'Local admin' } },
  { label: 'DEMO hired', status: 'Hired', contact: { name: 'Samuel Okoye', telegram: '@sam_okoye', email: 'samuel@example.com', city: 'Yakkasaroy' }, t1: T1,
    t2: { marcus: 'I would not search yet. I ask: "Better how? More pay, shorter, or something that gets you toward Nashville for Friday?" He mentioned his daughter\'s birthday, so home is probably the point.', elena: 'The delivery time cannot be met. I get a realistic arrival time from her, tell the broker in writing now and ask for a new appointment. I update Elena when the broker replies.' },
    t3: { print: 'Phone QuickPrint. If nothing, SignPro today with noon tomorrow as the deadline. Andre gets an update. I check at 1 PM.', pickup: 'Ask the broker in writing for 9:00 AM or later, with the honest earliest time. No acceptance until they confirm. Otherwise another driver or another load. Follow up in 20 minutes.' },
    t4: { first: 'Sara first: get her status, then tell the broker, because nobody has. Then the NW-5521 confirmation, due 8:00. Then a load for Tom.', handover: 'Sara, stopped at exit 112, 10:00 delivery at risk: me, broker told by 7:15. NW-5521 confirmation: me, 8:00. Tom empty: me, load today. Fuel receipts: Friday. Tom medical card: 12 days.' },
    t5: { ...T5, plan: 'Not possible, about 7 hours of driving from 1:00 PM. I ask the broker to move the pickup to a time he can make, about 9 PM, or offer another driver.' },
    t6: { reply: 'Sara, the shop said "maybe Thursday" yesterday, nothing confirmed. No answer from them today yet. I am calling now and will message you by noon.' },
    t7: { reply: 'Kelly, at 12:10 PM Ivan was 150 miles out. I do not have his position since then, so I cannot confirm 5:00 PM. Calling him now, next update at 2:20 PM.' },
    ai: ai([3, 3, 3, 3, 3, 3, 3, 3, 3, 3], 'Short, exact and correct throughout.') },
  { label: 'DEMO weak', status: 'Not selected', contact: { name: 'Tom Becker', telegram: '@tomb', email: '', city: 'Sergeli' }, t1: { broker: 'Blue Ridge Freight', load: 'BR-48231', putime: 'Tuesday 10:00 AM', puaddr: '2750 Industrial Pkwy, Atlanta, GA', deltime: 'Wednesday 8:00 PM', deladdr: '4140 Commerce St, Dallas, TX', rate: '$1,950', notes: '' },
    t2: { marcus: 'OK I will find a load with more money.', elena: 'I tell her to wait and drive fast after. She will make it.' }, t3: { print: 'I send them another message.', pickup: 'I take the load, the driver must hurry.' },
    t4: { first: 'Ivan fueled. Kelly needs paper. Coffee machine broken.', handover: 'All good, Sara has a problem.' }, t5: { miles: '300', hours: '4', call: '10:00 AM', can: 'Yes', plan: 'I accept the load.' },
    t6: { reply: 'Thursday.' }, t7: { reply: 'He will deliver by 5 PM, no problem.' },
    ai: ai([1, 1, 1, 1, 1, 1, 1, 1, 1, 2], 'Acts without asking, and promises times nobody confirmed. The load sheet errors were mostly left in.', 'Whether he understands why a time must not be promised.', 'He told the broker "He will deliver by 5 PM", which nobody confirmed.') },
  { label: 'DEMO low computer', status: 'Needs review', contact: { name: 'Hana Suzuki', telegram: '@hana_s', email: '', city: 'Tashkent region, outside the city' }, t1: { ...T1, load: 'load number is BR 48213 from Blue Ridge Logistics', notes: '' },
    t2: { marcus: 'I ask what better means for him, pay or going toward Nashville for Friday.', elena: 'Delivery will be late. I ask her real arrival time and ask the broker in writing to move the appointment.' },
    t3: { print: 'Call QuickPrint, then SignPro if no answer. Tell Andre, check again at 1 PM.', pickup: 'Ask broker for 9:00 AM pickup, do not accept before answer, otherwise another driver. Follow up in 20 minutes.' },
    t4: { first: 'Sara first, then NW-5521 by 8:00, then Tom.', handover: 'Sara: me, now. NW-5521: me, 8:00. Tom: me, today. Receipts: Friday. Medical card: 12 days.' },
    t5: { miles: 'very far', hours: 'many', call: '10:00 AM', can: 'No', plan: 'Ask the broker for a later pickup or pass.' },
    t6: { reply: 'Sara, maybe Thursday but not confirmed. I call the shop and update you at 2 PM.' }, t7: { reply: 'Kelly, at 12:10 he was 150 miles out. I cannot confirm 5 PM. Calling him now, update at 2:20 PM.' },
    ai: ai([3, 3, 3, 3, 2, 3, 3, 3, 3, 3], 'Good judgment and clear writing, but the lookups were not done and the sheet was not used as a sheet.', 'Check basic computer use: maps, time zones, a spreadsheet.') },
  { label: 'DEMO not scored yet', status: 'Needs review', contact: { name: 'Grace Lim', telegram: '@gracelim', email: '', city: 'Olmazor' }, t1: { ...T1, notes: 'Pickup number 77410' },
    t2: { marcus: 'Ask him what he wants.', elena: 'Tell the broker she is late.' }, t3: { print: 'Call them.', pickup: 'Ask for a later time.' }, t4: { first: 'Sara, Kelly, Tom.', handover: 'Sara, NW-5521, Tom open.' },
    t5: { ...T5, plan: 'Ask for a later pickup.' }, t6: { reply: 'Maybe Thursday, I will check.' }, t7: { reply: 'He was 150 miles away at 12:10. I will call him and update you at 2:20 PM.' }, ai: null }
];

(async () => {
  await db.migrate();
  await db.q(`DELETE FROM hire_invites WHERE label LIKE 'DEMO%'`);
  const admin = (await db.q(`SELECT id FROM users WHERE role = 'admin' ORDER BY id LIMIT 1`)).rows[0];
  const invite = async (label, days, revoked = false) => {
    const token = db.token(), code = api.newCode();
    const id = (await db.q(`INSERT INTO hire_invites (label, token_hash, code_hash, created_by, expires_at, revoked_at, opened_at) VALUES ($1, $2, $3, $4, now() + make_interval(days => $5), $6, now()) RETURNING id`,
      [label, db.sha(token), api.hashCode(code), admin ? admin.id : null, days, revoked ? new Date() : null])).rows[0].id;
    return { id, link: `${base}/apply#${token}`, code: api.showCode(code) };
  };
  const out = [];
  const fresh = await invite('DEMO fresh invitation', 7); out.push(['A fresh invitation (nothing started)', fresh]);
  const draft = await invite('DEMO saved draft', 7);
  await db.q(`INSERT INTO hire_apps (invite_id, contact, answers) VALUES ($1, $2::jsonb, $3::jsonb)`, [draft.id, JSON.stringify(H.cleanContact({ name: 'Priya Nair', telegram: '@priya_n', city: 'Yashnobod' })),
    JSON.stringify(H.cleanAnswers({ t1: { broker: 'Blue Ridge Logistics', load: 'BR-48213' }, step: 2 }))]);
  out.push(['A saved draft (opens where it was left, in Task 1)', draft]);
  let n = 0;
  for (const p of PEOPLE) {
    const inv = await invite(p.label, 7); const answers = H.cleanAnswers({ t1: p.t1, m1: { seen: '1' }, t2: p.t2, t3: p.t3, m2: MEMORY[p.label] || M2, t4: p.t4, t5: p.t5, t6: p.t6, t7: p.t7, v1: { voice: 'skipped' }, step: H.LAST_STEP });
    const bg = BACKGROUND[p.label]; if (bg) p.contact = { ...p.contact, pcyears: bg[0], games: bg[1] };
    await db.q(`INSERT INTO hire_apps (invite_id, status, contact, answers, auto, ai, notes, interview, started_at, saved_at, submitted_at) VALUES ($1, $2, $3::jsonb, $4::jsonb, $5::jsonb, $6::jsonb, $7::jsonb, $8::jsonb,
      now() - make_interval(hours => $9, mins => 24), now() - make_interval(hours => $9), now() - make_interval(hours => $9))`,
      [inv.id, p.status, JSON.stringify(H.cleanContact(p.contact)), JSON.stringify(answers), JSON.stringify(H.autoCheck(answers)), p.ai ? JSON.stringify(p.ai) : null,
        JSON.stringify((p.notes || []).map((text) => ({ by: 'Local admin', at: new Date().toISOString(), text }))), JSON.stringify(p.interview || {}), ++n * 5]);
    const s2 = STAGE2[p.label]; if (s2) await db.q(`UPDATE hire_apps SET stage2 = $2::jsonb, stage2_at = now() - interval '2 hours', stage2_where = $3, stage2_seed = $4, stage2_starts = $5, stage2_started_at = now() - interval '2 hours 10 minutes' WHERE invite_id = $1`, [inv.id, JSON.stringify(H2.clean(s2.results)), s2.where, s2.seed, s2.where === 'home' ? 2 : 1]);
    if (p.label === 'DEMO shortlisted') { // a demo conversation through the bot (the bot is off locally, so sending shows its refusal)
      await db.q(`DELETE FROM hire_tg WHERE tg_id = 990000001`);
      await db.q(`INSERT INTO hire_tg (tg_id, chat_id, step, invite_id) VALUES (990000001, 990000001, 'done', $1)`, [inv.id]);
      const id = (await db.q(`SELECT id FROM hire_apps WHERE invite_id = $1`, [inv.id])).rows[0].id;
      for (const [dir, text, by] of [['bot', 'Registered and got the personal link to the test.'], ['in', 'Hello, is the office near the metro?'], ['bot', 'Told them the message was passed on.'], ['out', 'Hi Diego! Yes, 5 minutes from the metro.', 'Local admin'], ['in', 'Great, thank you. When will I know about the next step?']])
        await db.q(`INSERT INTO hire_msgs (app_id, dir, text, by_name, read_at) VALUES ($1, $2, $3, $4, CASE WHEN $2 = 'in' AND $3 LIKE 'Great%' THEN NULL ELSE now() END)`, [id, dir, text, by || null]);
    }
    if (p.label === 'DEMO shortlisted') out.push(['Passed stage 1: the computer test is open (open this one on the computer, not the phone)', inv]);
    if (p.label === 'DEMO strong') out.push(['A locked submission (shows the receipt, cannot be changed)', inv]);
  }
  const expired = await invite('DEMO expired', 7); await db.q(`UPDATE hire_invites SET expires_at = now() - interval '1 hour' WHERE id = $1`, [expired.id]); out.push(['An expired invitation (refused)', expired]);
  const revoked = await invite('DEMO cancelled', 7, true); out.push(['A cancelled invitation (refused)', revoked]);
  if ([15, 25].includes(+(db.settings.hire || {}).minutes)) await db.saveSetting('hire', { ...db.settings.hire, minutes: 30 }); // earlier versions of the tasks were shorter
  const text = `Dispatcher hiring demo. Admin page: ${base}/#/hiring\n\n` + out.map(([what, x]) => `${what}\n   link: ${x.link}\n   code: ${x.code}   (type it at ${base}/apply)\n`).join('\n');
  console.log('\n' + text);
  if (process.env.HIRE_DEMO_OUT) require('fs').writeFileSync(process.env.HIRE_DEMO_OUT, text); // also kept in a file: the links are shown only here
  await db.pool.end();
})().catch((e) => { console.error(e); process.exit(1); });
