// Truck school: lessons anyone on the team can take, one after another, with a test at the end of each;
// questions from passed lessons come back day by day; real photos of parts, approved by an admin.
const fs = require('fs');
const path = require('path');
const db = require('./db');
const lib = require('./lib');
const K = require('./truck');
const { addDays } = require('./train');
const { q } = db;
const { wrap, needUser } = lib;

const IMG = /^image\/(jpeg|png|webp)$/;
const PARTS = (() => { try { return JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'content', 'truck', 'parts.json'), 'utf8')); } catch (e) { return {}; } })();
const REVIEW_A_DAY = 2;

const addXp = (userId, day, kind, ref, xp) => q(`INSERT INTO train_xp (user_id, day, kind, ref, xp) VALUES ($1, $2, $3, $4, $5) ON CONFLICT (user_id, kind, ref) DO UPDATE SET xp = EXCLUDED.xp`, [userId, day, kind, ref, Math.max(0, Math.round(xp))]);
const passOf = async (userId) => new Map((await q(`SELECT lesson_id, best, tries, passed_at FROM truck_pass WHERE user_id = $1`, [userId])).rows.map((r) => [r.lesson_id, r]));
// inside a unit the lessons open one after another; every unit is open from the start
const stateOf = (pass, unit, i) => (pass.get(unit.lessons[i].id)?.passed_at ? 'done' : i === 0 || pass.get(unit.lessons[i - 1].id)?.passed_at ? 'open' : 'locked');

// ---------- the questions that come back ----------
// today's questions for one person: picked once a day from what is due, the same all day
async function reviewOf(userId, day) {
  let row = (await q(`SELECT qids, given, pts, done_at FROM truck_daily WHERE user_id = $1 AND day = $2`, [userId, day])).rows[0];
  if (!row) {
    const due = (await q(`SELECT qid FROM truck_review WHERE user_id = $1 AND due <= $2 ORDER BY due, box, qid LIMIT 40`, [userId, day])).rows.map((r) => r.qid).filter((id) => K.questions.has(id));
    // not two from the same lesson when there is a choice
    const picked = []; for (const id of due) { if (picked.length < REVIEW_A_DAY && !picked.some((p) => p.split(':')[0] === id.split(':')[0])) picked.push(id); }
    for (const id of due) { if (picked.length < REVIEW_A_DAY && !picked.includes(id)) picked.push(id); }
    if (!picked.length) return null;
    await q(`INSERT INTO truck_daily (user_id, day, qids) VALUES ($1, $2, $3::jsonb) ON CONFLICT (user_id, day) DO NOTHING`, [userId, day, JSON.stringify(picked)]);
    row = (await q(`SELECT qids, given, pts, done_at FROM truck_daily WHERE user_id = $1 AND day = $2`, [userId, day])).rows[0];
  }
  const done = !!row.done_at;
  const questions = row.qids.filter((id) => K.questions.has(id)).map((id, i) => {
    const x = K.questions.get(id); const s = K.shuffled(`${userId}:${day}:${id}`, x.q);
    return { qid: id, q: x.q.q, options: s.options, lesson: x.lesson.title, unit: x.unit.title, lessonId: x.lesson.id, ...(done ? { right: s.right, given: (row.given || [])[i], why: x.q.why } : {}) };
  });
  return questions.length ? { questions, done, pts: row.pts || 0, each: K.XP.review } : null;
}
async function reviewAnswer(userId, day, answers) {
  const row = (await q(`SELECT qids, done_at FROM truck_daily WHERE user_id = $1 AND day = $2`, [userId, day])).rows[0];
  if (!row) return { status: 400, error: 'Nothing to answer today' };
  if (row.done_at) return { status: 400, error: 'Already answered' };
  const ids = row.qids.filter((id) => K.questions.has(id));
  if (!Array.isArray(answers) || answers.length !== ids.length || answers.some((a) => !Number.isInteger(a) || a < 0 || a > 3)) return { status: 400, error: 'Answer every question first' };
  let right = 0;
  for (let i = 0; i < ids.length; i++) {
    const x = K.questions.get(ids[i]); const ok = K.shuffled(`${userId}:${day}:${ids[i]}`, x.q).right === answers[i]; if (ok) right += 1;
    const cur = (await q(`SELECT box FROM truck_review WHERE user_id = $1 AND qid = $2`, [userId, ids[i]])).rows[0] || { box: 0 };
    const box = ok ? Math.min(K.STEPS.length - 1, cur.box + 1) : 0;
    await q(`UPDATE truck_review SET box = $3, due = $4, seen = seen + 1, wrong = wrong + $5 WHERE user_id = $1 AND qid = $2`, [userId, ids[i], box, addDays(day, ok ? K.STEPS[box] : 1), ok ? 0 : 1]);
  }
  const pts = right * K.XP.review;
  await q(`UPDATE truck_daily SET given = $3::jsonb, pts = $4, done_at = now() WHERE user_id = $1 AND day = $2`, [userId, day, JSON.stringify(answers), pts]);
  await addXp(userId, day, 'truckrev', `${day}:truckrev`, pts);
  return { status: 200, right, pts };
}

module.exports = (app) => {
  // the path: every unit with its lessons and where this person stands
  app.get('/api/truck', needUser, wrap(async (req, res) => {
    const u = req.user; const day = await lib.today(); const pass = await passOf(u.id);
    const units = K.units.map((un) => ({ id: un.id, title: un.title, blurb: un.blurb, lessons: un.lessons.map((l, i) => ({ id: l.id, title: l.title, state: stateOf(pass, un, i), best: pass.get(l.id)?.best ?? null })) }));
    const total = units.reduce((a, x) => a + x.lessons.length, 0), done = units.reduce((a, x) => a + x.lessons.filter((l) => l.state === 'done').length, 0);
    const xp = +(await q(`SELECT coalesce(sum(xp), 0)::int n FROM train_xp WHERE user_id = $1 AND kind IN ('truck', 'truckrev', 'truckphoto')`, [u.id])).rows[0].n;
    const review = await reviewOf(u.id, day);
    const pending = u.role === 'admin' ? +(await q(`SELECT count(*)::int n FROM truck_photos WHERE state = 'pending'`)).rows[0].n : 0;
    res.json({ units, total, done, xp, pass: K.PASS, points: K.XP, review, pending });
  }));

  // one lesson, without the answers
  app.get('/api/truck/lesson/:id', needUser, wrap(async (req, res) => {
    const u = req.user; const hit = K.lessons.get(String(req.params.id)); if (!hit) return res.status(404).json({ error: 'No such lesson' });
    const pass = await passOf(u.id); const state = stateOf(pass, hit.unit, hit.index);
    if (state === 'locked') return res.status(403).json({ error: 'Pass the lesson before this one first' });
    const l = hit.lesson; const mine = pass.get(l.id); const attempt = mine ? mine.tries : 0;
    const photos = l.parts.length ? (await q(`SELECT p.id, p.part, p.note, p.state, u.name FROM truck_photos p JOIN users u ON u.id = p.user_id WHERE p.part = ANY($1) AND (p.state = 'approved' OR p.user_id = $2) ORDER BY p.at DESC LIMIT 60`, [l.parts, u.id])).rows : [];
    const next = hit.unit.lessons[hit.index + 1] || null; const ui = K.units.indexOf(hit.unit);
    res.json({ id: l.id, title: l.title, unit: { id: hit.unit.id, title: hit.unit.title, n: ui + 1 }, index: hit.index + 1, of: hit.unit.lessons.length, state, best: mine ? mine.best : null,
      simple: l.simple, phone: l.phone, deeper: l.deeper, img: K.imgOf(l.img), model: l.model,
      parts: l.parts.map((k) => ({ key: k, name: PARTS[k] || k, photos: photos.filter((p) => p.part === k).map((p) => ({ id: p.id, by: p.name, note: p.note, pending: p.state !== 'approved' })) })),
      attempt, pass: K.PASS, questions: l.questions.map((x, j) => ({ q: x.q, options: K.shuffled(`${u.id}:${l.id}:${attempt}:${j}`, x).options })),
      next: next ? { id: next.id, title: next.title } : null, nextUnit: !next && K.units[ui + 1] ? { id: K.units[ui + 1].id, title: K.units[ui + 1].title } : null });
  }));

  // the test at the end of a lesson: all five answers at once
  app.post('/api/truck/lesson/:id', needUser, wrap(async (req, res) => {
    const u = req.user; const day = await lib.today(); const hit = K.lessons.get(String(req.params.id)); if (!hit) return res.status(404).json({ error: 'No such lesson' });
    const pass = await passOf(u.id); if (stateOf(pass, hit.unit, hit.index) === 'locked') return res.status(403).json({ error: 'Pass the lesson before this one first' });
    const l = hit.lesson; const mine = pass.get(l.id); const attempt = mine ? mine.tries : 0; const b = req.body || {};
    if (+b.attempt !== attempt) return res.status(409).json({ error: 'The questions changed. Open the lesson again.' });
    if (!Array.isArray(b.answers) || b.answers.length !== l.questions.length || b.answers.some((a) => !Number.isInteger(a) || a < 0 || a > 3)) return res.status(400).json({ error: 'Answer every question first' });
    const marks = l.questions.map((x, j) => { const s = K.shuffled(`${u.id}:${l.id}:${attempt}:${j}`, x); return { right: s.right, ok: s.right === b.answers[j], why: x.why }; });
    const score = marks.filter((m) => m.ok).length; const passed = score >= K.PASS; const first = passed && !(mine && mine.passed_at);
    await q(`INSERT INTO truck_pass (user_id, lesson_id, best, tries, passed_at) VALUES ($1, $2, $3, 1, $4)
      ON CONFLICT (user_id, lesson_id) DO UPDATE SET best = GREATEST(truck_pass.best, EXCLUDED.best), tries = truck_pass.tries + 1, passed_at = COALESCE(truck_pass.passed_at, EXCLUDED.passed_at)`, [u.id, l.id, score, passed ? new Date() : null]);
    let xp = 0, unitDone = false;
    if (first) {
      xp = K.XP.lesson; await addXp(u.id, day, 'truck', l.id, K.XP.lesson);
      // its questions start coming back: tomorrow, and sooner again for the ones that were wrong
      for (let j = 0; j < l.questions.length; j++) await q(`INSERT INTO truck_review (user_id, qid, box, due) VALUES ($1, $2, 0, $3) ON CONFLICT (user_id, qid) DO NOTHING`, [u.id, `${l.id}:${j}`, addDays(day, marks[j].ok ? 2 + (j % 3) : 1)]);
      const after = await passOf(u.id); unitDone = hit.unit.lessons.every((x) => after.get(x.id)?.passed_at);
      if (unitDone) { xp += K.XP.unit; await addXp(u.id, day, 'truck', `unit:${hit.unit.id}`, K.XP.unit); lib.act(u, 'Truck school', null, `Finished the unit "${hit.unit.title}"`); }
    }
    res.json({ score, of: l.questions.length, passed, first, xp, unitDone, marks });
  }));

  // the questions of the day from passed lessons (also shown as a small part of the daily training)
  app.get('/api/truck/review', needUser, wrap(async (req, res) => res.json({ review: await reviewOf(req.user.id, await lib.today()) })));
  app.post('/api/truck/review', needUser, wrap(async (req, res) => {
    const day = await lib.today(); const r = await reviewAnswer(req.user.id, day, (req.body || {}).answers);
    if (r.status !== 200) return res.status(r.status).json({ error: r.error });
    res.json({ right: r.right, pts: r.pts, review: await reviewOf(req.user.id, day) });
  }));

  // ---------- real photos of the parts ----------
  app.post('/api/truck/photo', needUser, wrap(async (req, res) => {
    const u = req.user; const b = req.body || {}; const part = String(b.part || '');
    if (!PARTS[part]) return res.status(400).json({ error: 'Choose the part the photo shows' });
    if (!IMG.test(String(b.mime || ''))) return res.status(400).json({ error: 'A photo: JPG, PNG or WebP' });
    const buf = Buffer.from(String(b.data || ''), 'base64'); if (buf.length < 2000) return res.status(400).json({ error: 'The photo is empty' });
    if (buf.length > 6 * 1024 * 1024) return res.status(400).json({ error: 'Up to 6 MB' });
    const admin = u.role === 'admin';
    if (!admin && +(await q(`SELECT count(*)::int n FROM truck_photos WHERE user_id = $1 AND state = 'pending'`, [u.id])).rows[0].n >= 20) return res.status(400).json({ error: 'You have 20 photos waiting for approval. Wait for those first.' });
    const note = String(b.note || '').replace(/\s+/g, ' ').trim().slice(0, 200);
    const id = (await q(`INSERT INTO truck_photos (part, user_id, mime, size, data, note, state, by_id, decided_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
      [part, u.id, b.mime, buf.length, buf, note, admin ? 'approved' : 'pending', admin ? u.id : null, admin ? new Date() : null])).rows[0].id;
    lib.act(u, 'Truck school', null, `Uploaded a photo of: ${PARTS[part]}`);
    res.json({ ok: true, id, pending: !admin });
  }));
  app.get('/api/truck/photo/:id', needUser, wrap(async (req, res) => {
    const p = (await q(`SELECT user_id, state, mime, data FROM truck_photos WHERE id = $1`, [+req.params.id || 0])).rows[0];
    if (!p || (p.state !== 'approved' && p.user_id !== req.user.id && req.user.role !== 'admin')) return res.status(404).json({ error: 'Not found' });
    res.set({ 'Content-Type': p.mime, 'Cache-Control': 'private, max-age=3600', 'Content-Security-Policy': "sandbox; default-src 'none'" }).send(p.data);
  }));
  app.get('/api/truck/photos', needUser, lib.needAdmin, wrap(async (req, res) => {
    const rows = (await q(`SELECT p.id, p.part, p.note, p.state, p.at, u.name, u.id uid FROM truck_photos p JOIN users u ON u.id = p.user_id WHERE p.state = $1 ORDER BY p.at DESC LIMIT 200`, [req.query.state === 'approved' ? 'approved' : 'pending'])).rows;
    res.json({ photos: rows.map((p) => ({ id: p.id, part: p.part, partName: PARTS[p.part] || p.part, note: p.note, by: p.name, byId: p.uid, at: p.at, state: p.state })) });
  }));
  app.post('/api/truck/photo/:id/decide', needUser, lib.needAdmin, wrap(async (req, res) => {
    const day = await lib.today(); const ok = (req.body || {}).ok === true;
    const p = (await q(`SELECT id, part, user_id, state FROM truck_photos WHERE id = $1`, [+req.params.id || 0])).rows[0]; if (!p) return res.status(404).json({ error: 'Not found' });
    if (ok) {
      if (p.state !== 'approved') { await q(`UPDATE truck_photos SET state = 'approved', by_id = $2, decided_at = now() WHERE id = $1`, [p.id, req.user.id]);
        if (p.user_id !== req.user.id) { await addXp(p.user_id, day, 'truckphoto', String(p.id), K.XP.photo); await db.notify(db.pool, p.user_id, 'truck', `Your photo of "${PARTS[p.part] || p.part}" is now in Truck school. +${K.XP.photo} XP`, '#/truck').catch(() => {}); } }
    } else {
      await q(`DELETE FROM truck_photos WHERE id = $1`, [p.id]); await q(`DELETE FROM train_xp WHERE user_id = $1 AND kind = 'truckphoto' AND ref = $2`, [p.user_id, String(p.id)]);
      if (p.user_id !== req.user.id) await db.notify(db.pool, p.user_id, 'truck', `Your photo of "${PARTS[p.part] || p.part}" was not used in Truck school. Send a clear photo of the part itself.`, '#/truck').catch(() => {});
    }
    lib.act(req.user, 'Truck school', null, `${ok ? 'Approved' : 'Removed'} a photo of: ${PARTS[p.part] || p.part}`);
    res.json({ ok: true });
  }));

  // an admin: who is where in Truck school
  app.get('/api/truck/team', needUser, lib.needAdmin, wrap(async (req, res) => {
    const total = K.units.reduce((a, x) => a + x.lessons.length, 0);
    const rows = (await q(`SELECT u.id, u.name, u.role, count(p.lesson_id) FILTER (WHERE p.passed_at IS NOT NULL)::int done, max(p.passed_at) last,
        coalesce((SELECT sum(seen)::int FROM truck_review r WHERE r.user_id = u.id), 0) seen, coalesce((SELECT sum(wrong)::int FROM truck_review r WHERE r.user_id = u.id), 0) wrong
      FROM users u LEFT JOIN truck_pass p ON p.user_id = u.id WHERE u.active GROUP BY u.id HAVING u.role = 'dispatcher' OR count(p.lesson_id) > 0 ORDER BY 4 DESC, lower(u.name)`)).rows;
    const passed = (await q(`SELECT user_id, lesson_id FROM truck_pass WHERE passed_at IS NOT NULL`)).rows; const by = new Map(); passed.forEach((r) => by.set(r.user_id, (by.get(r.user_id) || new Set()).add(r.lesson_id)));
    res.json({ total, units: K.units.map((x) => ({ id: x.id, title: x.title, lessons: x.lessons.length })),
      people: rows.map((r) => { const mine = by.get(r.id) || new Set(); return { id: r.id, name: r.name, role: r.role, done: r.done, last: r.last, seen: r.seen, wrong: r.wrong, units: K.units.filter((x) => x.lessons.every((l) => mine.has(l.id))).length,
        at: (K.units.find((x) => x.lessons.some((l) => mine.has(l.id)) && !x.lessons.every((l) => mine.has(l.id))) || {}).title || null }; }) });
  }));
};
module.exports.reviewOf = reviewOf;
module.exports.reviewAnswer = reviewAnswer;
