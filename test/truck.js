// Truck school: the lessons as written, passing a lesson, the questions that come back, and photos of parts.
//   DATABASE_URL=... node test/truck.js http://localhost:3999 admin@example.com password
const [, , base = 'http://localhost:3999', email = 'admin@example.com', pw = 'test-password-123'] = process.argv;
const fs = require('fs'); const path = require('path');
const K = require('../src/truck'); const T = require('../src/train');
const { Pool } = require('pg'); const pool = new Pool({ connectionString: process.env.DATABASE_URL, ssl: process.env.PGSSL === 'off' ? false : undefined });
function session() {
  let cookie = '';
  return async (p, opts = {}) => {
    const r = await fetch(base + p, { method: opts.method || 'GET', headers: { ...(opts.body ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { Cookie: cookie } : {}) }, body: opts.body ? JSON.stringify(opts.body) : undefined });
    const sc = r.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
    const t = await r.text(); let j; try { j = JSON.parse(t); } catch (e) { j = t; }
    return { status: r.status, body: j, headers: r.headers };
  };
}
const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
const stamp = Date.now().toString().slice(-6); let seq = 0;
(async () => {
  // ----- the lessons as written -----
  const PARTS = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'content', 'truck', 'parts.json'), 'utf8')); const pub = path.join(__dirname, '..', 'public');
  const model = fs.readFileSync(path.join(pub, 'truck', 'model.html'), 'utf8'); const flows = new Set([...model.slice(model.indexOf('const FLOWS=[')).matchAll(/\n \{id:'([a-z0-9_]+)'/g)].map((m) => m[1]));
  const lessons = K.units.flatMap((u) => u.lessons); const bad = [];
  for (const u of K.units) for (const [i, l] of u.lessons.entries()) {
    const say = (m) => bad.push(`${l.id}: ${m}`);
    if (l.id !== `${u.id}-${i + 1}`) say('id');
    if (!Array.isArray(l.simple) || l.simple.length < 3 || !l.phone || !l.phone.says || !l.phone.means || !l.phone.do || !Array.isArray(l.deeper) || l.deeper.length < 3) say('text');
    if (l.questions.length !== 5 || l.questions.some((x) => x.options.length !== 4 || new Set(x.options).size !== 4 || !x.why || !x.q)) say('questions');
    if (l.img && !fs.existsSync(path.join(pub, 'truck', 'img', l.img + '.webp'))) say('diagram ' + l.img);
    if (l.model && !(l.model.flow ? flows.has(l.model.flow) : PARTS[l.model.part])) say('model');
    if (l.parts.some((p) => !PARTS[p])) say('parts');
  }
  ok(K.units.length >= 12 && lessons.length >= 48 && !bad.length, `the course: ${K.units.length} units, ${lessons.length} lessons, ${lessons.length * 5} questions, every diagram, part and 3D link exists${bad.length ? ' — ' + bad.slice(0, 5).join('; ') : ''}`);
  const q0 = lessons[0].questions[0]; const a = K.shuffled('1:x', q0), b = K.shuffled('1:x', q0); let spots = new Set(); for (let i = 0; i < 40; i++) spots.add(K.shuffled('s' + i, q0).right);
  ok(a.right === b.right && a.options[a.right] === q0.options[0] && spots.size === 4, 'the options are shuffled the same way for the same person, and the right one lands in every place');
  ok(!/https?:\/\/(cdn|fonts|cdnjs)/.test(model) && model.includes('/truck/vendor/three.min.js') && fs.existsSync(path.join(pub, 'truck', 'vendor', 'three.min.js')), 'the 3D truck loads nothing from outside the site');

  // ----- through the site -----
  const A = session(); await A('/api/login', { method: 'POST', body: { email, password: pw } });
  const person = async (name, role = 'dispatcher') => { const em = `t${stamp}${++seq}@example.com`; await A('/api/users', { method: 'POST', body: { name, email: em, password: 'truck-pass-12345', role } });
    const s = session(); await s('/api/login', { method: 'POST', body: { email: em, password: 'truck-pass-12345' } }); return { s, id: (await pool.query('SELECT id FROM users WHERE email = $1', [em])).rows[0].id }; };
  const day = (await A('/api/train/me')).body.today; const xpOf = async (id) => +(await pool.query(`SELECT coalesce(sum(xp), 0)::int n FROM train_xp WHERE user_id = $1`, [id])).rows[0].n;
  ok((await session()('/api/truck')).status === 401, 'Truck school needs a sign-in');
  const p = await person('Tina Truck'), rec = await person('Rita Recruiter', 'member'); const U0 = K.units[0], L1 = U0.lessons[0], L2 = U0.lessons[1];
  let r = await p.s('/api/truck');
  ok(r.status === 200 && r.body.total === lessons.length && r.body.done === 0 && r.body.review === null && r.body.units.every((u) => u.lessons[0].state === 'open' && u.lessons.slice(1).every((l) => l.state === 'locked')), 'a new person: every unit is open at its first lesson, the rest are locked');
  ok((await rec.s('/api/truck')).status === 200 && (await rec.s('/api/truck/lesson/' + L1.id)).status === 200, 'a recruiter can take the lessons too');
  ok((await p.s('/api/truck/lesson/' + L2.id)).status === 403 && (await p.s('/api/truck/lesson/' + L2.id, { method: 'POST', body: { attempt: 0, answers: [0, 0, 0, 0, 0] } })).status === 403 && (await p.s('/api/truck/lesson/nope-9')).status === 404, 'a locked lesson cannot be opened or answered');
  r = await p.s('/api/truck/lesson/' + L1.id); const shown = r.body;
  ok(shown.questions.length === 5 && shown.attempt === 0 && !JSON.stringify(shown).includes(L1.questions[0].why) && shown.questions.every((x) => x.right === undefined) && shown.simple.length === L1.simple.length && shown.phone.says === L1.phone.says, 'a lesson comes with its text and five questions, without the answers');
  const rightOf = (les, userId, attempt) => les.questions.map((x, j) => K.shuffled(`${userId}:${les.id}:${attempt}:${j}`, x).right);
  ok(shown.questions.every((x, j) => x.options[rightOf(L1, p.id, 0)[j]] === L1.questions[j].options[0]), 'what the page shows is the shuffled order the answers are checked against');
  ok((await p.s('/api/truck/lesson/' + L1.id, { method: 'POST', body: { attempt: 0, answers: [0, 1] } })).status === 400 && (await p.s('/api/truck/lesson/' + L1.id, { method: 'POST', body: { attempt: 3, answers: [0, 0, 0, 0, 0] } })).status === 409, 'all five answers are needed, for the questions as they were shown');
  // three right: not passed, nothing earned, the next try is shuffled again
  let good = rightOf(L1, p.id, 0); r = await p.s('/api/truck/lesson/' + L1.id, { method: 'POST', body: { attempt: 0, answers: good.map((x, j) => (j < 3 ? x : (x + 1) % 4)) } });
  ok(r.body.score === 3 && !r.body.passed && r.body.xp === 0 && r.body.marks.length === 5 && r.body.marks[4].why === L1.questions[4].why && (await xpOf(p.id)) === 0, 'three right out of five: not passed, no XP, and every answer is explained');
  r = await p.s('/api/truck/lesson/' + L1.id); ok(r.body.attempt === 1 && r.body.best === 3 && r.body.state === 'open', 'the next try is a new attempt');
  good = rightOf(L1, p.id, 1); r = await p.s('/api/truck/lesson/' + L1.id, { method: 'POST', body: { attempt: 1, answers: good.map((x, j) => (j === 0 ? (x + 1) % 4 : x)) } });
  ok(r.body.score === 4 && r.body.passed && r.body.first && r.body.xp === K.XP.lesson && !r.body.unitDone && (await xpOf(p.id)) === K.XP.lesson, 'four right: passed, with the XP of a lesson');
  r = await p.s('/api/truck'); ok(r.body.done === 1 && r.body.units[0].lessons[0].state === 'done' && r.body.units[0].lessons[1].state === 'open' && r.body.xp === K.XP.lesson, 'the next lesson of the unit opens');
  good = rightOf(L1, p.id, 2); r = await p.s('/api/truck/lesson/' + L1.id, { method: 'POST', body: { attempt: 2, answers: good } });
  ok(r.body.passed && !r.body.first && r.body.xp === 0 && (await xpOf(p.id)) === K.XP.lesson, 'passing the same lesson again gives nothing more');
  // the whole unit
  for (const les of U0.lessons.slice(1)) r = await p.s('/api/truck/lesson/' + les.id, { method: 'POST', body: { attempt: 0, answers: rightOf(les, p.id, 0) } });
  ok(r.body.unitDone && r.body.xp === K.XP.lesson + K.XP.unit && (await xpOf(p.id)) === U0.lessons.length * K.XP.lesson + K.XP.unit, 'the last lesson of a unit adds the unit bonus');

  // ----- the questions that come back -----
  const rev = async () => (await pool.query('SELECT qid, box, due::text d, seen, wrong FROM truck_review WHERE user_id = $1 ORDER BY qid', [p.id])).rows;
  let rows = await rev(); ok(rows.length === U0.lessons.length * 5 && rows.every((x) => x.d > day) && rows.find((x) => x.qid === `${L1.id}:0`).d === T.addDays(day, 1), 'the questions of a passed lesson start coming back from tomorrow, the one that was wrong first');
  ok((await p.s('/api/truck/review')).body.review === null && (await p.s('/api/train/today')).body.truck === null, 'nothing is due on the day of the lesson');
  await pool.query('UPDATE truck_review SET due = $2 WHERE user_id = $1', [p.id, day]);
  r = await p.s('/api/train/today'); const tk = r.body.truck;
  ok(tk && tk.questions.length === 2 && !tk.done && tk.questions[0].qid.split(':')[0] !== tk.questions[1].qid.split(':')[0] && tk.questions.every((x) => x.right === undefined && x.why === undefined && x.options.length === 4), 'the daily training gets two due questions, from two different lessons, without the answers');
  ok(JSON.stringify((await p.s('/api/truck/review')).body.review.questions.map((x) => x.qid)) === JSON.stringify(tk.questions.map((x) => x.qid)), 'the same two all day');
  ok((await p.s('/api/truck/review', { method: 'POST', body: { answers: [0] } })).status === 400, 'both must be answered');
  const want = tk.questions.map((x) => K.shuffled(`${p.id}:${day}:${x.qid}`, K.questions.get(x.qid).q).right); const before = await xpOf(p.id);
  r = await p.s('/api/truck/review', { method: 'POST', body: { answers: [want[0], (want[1] + 1) % 4] } });
  ok(r.body.right === 1 && r.body.pts === K.XP.review && r.body.review.done && r.body.review.questions[1].why && r.body.review.questions[0].right === want[0] && (await xpOf(p.id)) === before + K.XP.review, 'one right, one wrong: XP for the right one, and both are explained');
  rows = await rev(); const r0 = rows.find((x) => x.qid === tk.questions[0].qid), r1 = rows.find((x) => x.qid === tk.questions[1].qid);
  ok(r0.box === 1 && r0.d === T.addDays(day, K.STEPS[1]) && r1.box === 0 && r1.d === T.addDays(day, 1) && r1.wrong === 1 && r0.seen === 1, `a right answer comes back in ${K.STEPS[1]} days, a wrong one tomorrow`);
  ok((await p.s('/api/truck/review', { method: 'POST', body: { answers: want } })).status === 400, 'once a day');
  r = await p.s('/api/train/today'); ok(r.body.truck.done && r.body.truck.pts === K.XP.review && r.body.points && (await p.s('/api/train/me')).status === 200, 'the daily training shows it as answered; the 100 points of the day are untouched');

  // ----- photos of parts -----
  const part = (lessons.find((l) => l.parts.length) || {}).parts[0]; const withPart = lessons.find((l) => l.parts.includes(part)); const png = Buffer.alloc(3000, 7).toString('base64');
  ok((await p.s('/api/truck/photo', { method: 'POST', body: { part: 'no_such_part', mime: 'image/jpeg', data: png } })).status === 400 && (await p.s('/api/truck/photo', { method: 'POST', body: { part, mime: 'image/svg+xml', data: png } })).status === 400 && (await p.s('/api/truck/photo', { method: 'POST', body: { part, mime: 'image/jpeg', data: 'aGk=' } })).status === 400, 'a photo needs a real part, a photo type and a picture');
  r = await p.s('/api/truck/photo', { method: 'POST', body: { part, mime: 'image/jpeg', data: png, note: 'From the yard' } }); const pid = r.body.id;
  ok(r.status === 200 && r.body.pending, 'a dispatcher\'s photo waits for an admin');
  ok((await p.s('/api/truck/photo/' + pid)).status === 200 && (await rec.s('/api/truck/photo/' + pid)).status === 404, 'until then only its owner and the admins see it');
  ok((await p.s('/api/truck/photos')).status === 403 && (await p.s(`/api/truck/photo/${pid}/decide`, { method: 'POST', body: { ok: true } })).status === 403, 'only an admin approves');
  r = await A('/api/truck/photos'); ok(r.body.photos.some((x) => x.id === pid && x.by === 'Tina Truck' && x.partName === PARTS[part]) && (await A('/api/truck')).body.pending >= 1, 'the admin sees it in the waiting list');
  const xp0 = await xpOf(p.id); r = await A(`/api/truck/photo/${pid}/decide`, { method: 'POST', body: { ok: true } });
  ok(r.status === 200 && (await xpOf(p.id)) === xp0 + K.XP.photo && (await rec.s('/api/truck/photo/' + pid)).status === 200, 'approved: everyone sees it and the sender gets XP');
  await A(`/api/truck/photo/${pid}/decide`, { method: 'POST', body: { ok: true } }); ok((await xpOf(p.id)) === xp0 + K.XP.photo, 'approving twice pays once');
  // the lesson must be open for this person to see the photo in it: use the path of the unit up to that lesson
  const hit = K.lessons.get(withPart.id); for (const les of hit.unit.lessons.slice(0, hit.index)) await rec.s('/api/truck/lesson/' + les.id, { method: 'POST', body: { attempt: 0, answers: rightOf(les, rec.id, 0) } });
  r = await rec.s('/api/truck/lesson/' + withPart.id); ok(r.status === 200 && r.body.parts.find((x) => x.key === part).photos.some((f) => f.id === pid && !f.pending && f.by === 'Tina Truck'), 'the photo shows in a lesson about that part');
  r = await p.s('/api/truck/photo/' + pid); ok(/sandbox/.test(r.headers.get('content-security-policy') || '') && r.headers.get('content-type') === 'image/jpeg', 'a photo is served as a picture and nothing else');
  r = await p.s('/api/truck/photo', { method: 'POST', body: { part, mime: 'image/png', data: png } }); const pid2 = r.body.id; await A(`/api/truck/photo/${pid2}/decide`, { method: 'POST', body: { ok: false } });
  ok((await p.s('/api/truck/photo/' + pid2)).status === 404 && (await xpOf(p.id)) === xp0 + K.XP.photo, 'a photo that is turned down is removed');
  r = await A('/api/truck/photo', { method: 'POST', body: { part, mime: 'image/webp', data: png } }); ok(r.body.pending === false, 'an admin\'s own photo needs no approval');

  // ----- the admin's view, and the page of the 3D truck -----
  r = await A('/api/truck/team'); const me = r.body.people.find((x) => x.id === p.id);
  ok(r.status === 200 && me && me.done === U0.lessons.length && me.units === 1 && me.seen === 2 && me.wrong === 1 && r.body.total === lessons.length && (await p.s('/api/truck/team')).status === 403, 'the admin sees who passed how many lessons and how the reminders go');
  r = await session()('/truck/model.html'); const csp = r.headers.get('content-security-policy') || '';
  ok(r.status === 200 && /frame-ancestors 'self'/.test(csp) && r.headers.get('x-frame-options') === 'SAMEORIGIN', 'the 3D truck may be framed by this site only');
  r = await session()('/'); ok(/frame-ancestors 'none'/.test(r.headers.get('content-security-policy') || '') && r.headers.get('x-frame-options') === 'DENY', 'every other page still cannot be framed at all');
  await pool.end();
})().catch((e) => { console.error(e); process.exit(1); });
