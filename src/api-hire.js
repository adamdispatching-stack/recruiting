// Hiring trainee dispatchers.
// - Applicants: no account. An invitation (a link, or a code typed by hand) opens one application, saved on the
//   server as they type; they can come back to it until they submit. Submitting locks it for good.
// - Admins only: the Dispatcher hiring page (invitations, the list of applications ranked by score, review, notes,
//   status, the interview scorecard). Every admin route checks the sign-in and the admin role.
// Invitations are made with the system's secure random numbers; only SHA-256 hashes of the link and the code are
// stored, so a copy of the database opens nobody's application.
const crypto = require('crypto');
const path = require('path');
const db = require('./db');
const lib = require('./lib');
const H = require('./hire');
const H2 = require('./hire2');
const { q, sha } = db;
const { wrap, needUser, needAdmin, act } = lib;

// ---------- links and codes ----------
const ALPHA = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // no I, L, O, 0, 1: easy to read and type from Telegram
const newCode = () => { let s = ''; for (let i = 0; i < 10; i++) s += ALPHA[crypto.randomInt(ALPHA.length)]; return s; };
const showCode = (c) => `${c.slice(0, 5)}-${c.slice(5)}`;
const codeOf = (v) => { const s = String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, ''); return s.length === 10 ? s : null; };
const hashCode = (c) => sha('hire-code:' + c);
// what the applicant holds: the long link token, or the short code
const where = (key) => { const k = String(key || '').trim(); const c = codeOf(k); return k.length >= 30 && k.length <= 80 ? ['token_hash', sha(k)] : c ? ['code_hash', hashCode(c)] : null; };

const STATE = `CASE WHEN a.submitted_at IS NOT NULL THEN 'submitted' WHEN i.revoked_at IS NOT NULL THEN 'revoked' WHEN i.expires_at <= now() THEN 'expired' WHEN a.id IS NOT NULL THEN 'in progress' ELSE 'active' END`;
const refOf = (id) => 'DH-' + String(id).padStart(4, '0');
// stage 2 opens for an applicant the recruiter moved on (Shortlisted or later) and is taken once
const PASSED = ['Shortlisted', 'Interview', 'Probation', 'Hired'];
// probation: one month from the day it starts, in the office's own time
const PROB = 'Probation';
const officeDay = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tashkent', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const plusMonth = (d) => { const [y, m, x] = d.split('-').map(Number); return new Date(Date.UTC(y, m, Math.min(x, new Date(Date.UTC(y, m + 1, 0)).getUTCDate()))).toISOString().slice(0, 10); };
const isDay = (v) => /^20\d\d-\d\d-\d\d$/.test(v) && !isNaN(new Date(v)) && new Date(v).toISOString().slice(0, 10) === v;
// what is kept when somebody goes on probation: the shift and dates they had stay when it was a wrong click
const probStart = (a) => { const old = a.probation || {}; const today = officeDay(); const keep = old.end && old.end >= today;
  return { shift: old.shift || null, group: !!old.group, start: keep ? old.start : today, end: keep ? old.end : plusMonth(today), from: a.status }; };
const stage2State = (a) => (a.stage2_at ? 'done' : !PASSED.includes(a.status) ? 'wait' : (a.stage2_starts || 0) >= H2.MAX_STARTS ? 'blocked' : 'open');
// the applicant's own computer test, made the first time it is opened
const receipt = (a) => ({ ref: refOf(a.id), submittedAt: a.submitted_at, name: (a.contact || {}).name || '', stage2: stage2State(a), stage2Minutes: H2.MINUTES, stage2Starts: a.stage2_starts || 0 });
// After the recruiter sets Shortlisted or Not selected, the bot tells a candidate who registered through it, a few
// minutes later, so a wrong click in the status menu can be undone before anyone is told. Scores are never sent.
const TELL_DELAY = () => Math.max(1, +process.env.HIRE_TELL_DELAY_S || 300);
const firstName = (a) => String((a.contact || {}).name || '').split(' ')[0].replace(/[<>&]/g, '');
const passText = (a) => `🎉 ${firstName(a) ? firstName(a) + ', you' : 'You'} passed stage 1.\n\n<b>Stage 2</b> is a short test on a computer, about ${H2.MINUTES} minutes. Open the same link I sent you above, this time on a computer or laptop with a keyboard and a mouse (a phone will not work). If you lost the link, send /start job here and I will give you a new one.\n\nIt can be taken once, so start when you have quiet time.`;
const noText = (a) => `Hello${firstName(a) ? ' ' + firstName(a) : ''}! Thank you for your time and for applying. After reviewing all applications, we will not move forward with yours this time. We wish you good luck.`;
// which message this applicant's current status calls for, if they have not had it yet
const tellKind = (a) => (!a.submitted_at ? null : a.status === 'Shortlisted' && stage2State(a) === 'open' && !(a.intake || {}).stage2Told ? 'pass' : a.status === 'Not selected' && !(a.intake || {}).noTold ? 'no' : null);
async function sendTell(a) {
  const kind = tellKind(a); if (!kind) return false;
  const sent = await require('./tg/hire').tell(a.id, kind === 'pass' ? passText(a) : noText(a));
  if (sent) await q(`UPDATE hire_apps SET tell_kind = NULL, tell_due = NULL, intake = COALESCE(intake, '{}'::jsonb) || jsonb_build_object($2::text, now()) WHERE id = $1`, [a.id, kind === 'pass' ? 'stage2Told' : 'noTold']);
  return sent;
}
// the messages whose few minutes are up. Taking them off the list first means each goes out once, even with two copies running.
async function tellDue() {
  const due = (await q(`UPDATE hire_apps SET tell_kind = NULL, tell_due = NULL WHERE tell_due <= now() RETURNING *`)).rows;
  for (const a of due) await sendTell(a).catch((e) => console.error('hire tell', e.message));
}
// a reminder to everyone who registered through the bot and has not finished stage 1 while their link is still open.
// Somebody reminded in the last 20 hours is skipped, so two clicks do not send two reminders.
const REMIND_GAP_H = 20;
const unfinished = async () => (await q(`SELECT a.id, a.contact, a.intake, i.expires_at, (a.intake->>'remindedAt')::timestamptz > now() - make_interval(hours => $1) recent
  FROM hire_apps a JOIN hire_invites i ON i.id = a.invite_id WHERE a.submitted_at IS NULL AND a.status = 'In progress' AND i.revoked_at IS NULL AND i.expires_at > now()
  AND EXISTS (SELECT 1 FROM hire_tg t WHERE t.invite_id = a.invite_id) ORDER BY a.id`, [REMIND_GAP_H])).rows;
const remindText = (a) => { const r = role(); const until = new Date(a.expires_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' });
  return `Hello${firstName(a) ? ' ' + firstName(a) : ''}! You registered for the <b>${r.title.replace(/[<>&]/g, '')}</b> job, but you have not finished the test yet. It takes about ${r.minutes} minutes on your phone.\n\nOpen the link I sent you above to finish it. Your answers are saved, so you continue where you stopped. The link is open until ${until}.\n\nIf you lost the link, send /job and I will send you a new one.`; };
const role = () => { const h = db.settings.hire || {}; return { title: h.title || 'Dispatcher / Fleet Support', minutes: +h.minutes || 30, shift: h.shift || '', tz: h.tz || '', pay: h.pay || '', terms: h.terms || '', equipment: h.equipment || '', office: h.office || '', about: h.about || '' }; };
// the tasks as the applicant sees them (never the expected answers)
const paper = () => ({ rules: H.RULES, tasks: H.TASKS, contactFields: H.CONTACT, taskKeys: H.TASK_KEYS, stage2Minutes: H2.MINUTES });

// a brake on guessing codes: 12 wrong tries per 15 minutes per address
const tries = new Map();
const blocked = (ip) => { const now = Date.now(); const t = (tries.get(ip) || []).filter((x) => now - x < 15 * 60000); tries.set(ip, t); if (tries.size > 5000) tries.clear(); return t.length >= 12; };
const wrong = (ip) => { const t = tries.get(ip) || []; t.push(Date.now()); tries.set(ip, t); };

// the invitation behind a link or code, with its application; answers with the right refusal when it cannot be used
async function invited(req, res, { forWrite = false, max = 40000 } = {}) {
  if (blocked(req.ip)) { res.status(429).json({ error: 'Too many tries. Wait 15 minutes, then try again.' }); return null; }
  if (+req.headers['content-length'] > max) { res.status(413).json({ error: 'That is too much text. Shorten your answers.' }); return null; } // an application is a few thousand characters
  const w = where((req.body || {}).key);
  const r = w ? (await q(`SELECT i.*, ${STATE} state, a.id app_id FROM hire_invites i LEFT JOIN hire_apps a ON a.invite_id = i.id WHERE i.${w[0]} = $1`, [w[1]])).rows[0] : null;
  if (!r && /^\s*DH[-\s]?\d{3,7}\s*$/i.test(String((req.body || {}).key || ''))) { wrong(req.ip); res.status(404).json({ error: 'That is your reference number, not the code. The code has 10 letters and numbers, like ABCDE-FGHJK, and is in the message with your link. Lost it? Send /start job to the bot in Telegram, or ask the recruiter.', code: 'invalid' }); return null; }
  if (!r) { wrong(req.ip); res.status(404).json({ error: 'This link or code is not valid. Check it, or ask the recruiter for a new one.', code: 'invalid' }); return null; }
  if (r.state === 'revoked') { res.status(410).json({ error: 'This invitation was cancelled. Ask the recruiter for a new one.', code: 'revoked' }); return null; }
  if (r.state === 'expired') { res.status(410).json({ error: 'This invitation has expired. Ask the recruiter for a new one.', code: 'expired' }); return null; }
  if (forWrite && r.state === 'submitted') {
    const a = (await q(`SELECT * FROM hire_apps WHERE invite_id = $1`, [r.id])).rows[0];
    res.status(409).json({ error: 'This application was already submitted and can no longer be changed.', code: 'submitted', receipt: receipt(a) }); return null;
  }
  return r;
}

// ---------- the AI's reading (after a submission, and on request) ----------
const scoring = new Set();
async function aiScore(id) {
  const claude = require('./claude');
  if (!claude.on()) return { ok: false, why: 'The AI is off: add ANTHROPIC_API_KEY on Railway (Variables). You can still score by hand.' };
  if (scoring.has(id)) return { ok: false, why: 'This application is being scored right now.' };
  scoring.add(id);
  try {
    const a = (await q(`SELECT * FROM hire_apps WHERE id = $1 AND submitted_at IS NOT NULL`, [id])).rows[0];
    if (!a) return { ok: false, why: 'Only a submitted application can be scored.' };
    const model = process.env.HIRE_AI_MODEL || 'claude-sonnet-5-5';
    const j = await claude.call({ source: 'website', feature: 'hire_score', model, body: H.aiBody(a), timeout: 90000 });
    const ai = H.aiClean(((j.content || []).find((c) => c.type === 'tool_use') || {}).input, j.model || model);
    if (!ai) throw Object.assign(new Error('The AI did not fill in the score sheet'), { why: 'The AI did not fill in the score sheet. Try again.' });
    await q(`UPDATE hire_apps SET ai = $2::jsonb, ai_error = NULL WHERE id = $1`, [id, JSON.stringify(ai)]);
    return { ok: true };
  } catch (e) {
    const why = String(e.why || e.message || 'The AI call failed').slice(0, 400);
    await q(`UPDATE hire_apps SET ai_error = $2 WHERE id = $1`, [id, why]).catch(() => {});
    return { ok: false, why };
  } finally { scoring.delete(id); }
}

// the voice field holds a word, never the recording: "recorded" only when a recording is really stored
async function voiceWord(answers, inviteId) {
  const v = (answers.v1 || {}).voice;
  if (v === 'recorded') { const has = (await q(`SELECT 1 FROM hire_voice v JOIN hire_apps a ON a.id = v.app_id WHERE a.invite_id = $1`, [inviteId])).rows[0]; answers.v1.voice = has ? 'recorded' : ''; }
  else if (answers.v1) answers.v1.voice = v === 'skipped' ? 'skipped' : '';
  return answers;
}

module.exports = (app) => {
  // the application page itself: public, on its own (no sign-in screen, no menu)
  app.get('/apply', (req, res) => res.set('Cache-Control', 'no-cache').sendFile(path.join(__dirname, '..', 'public', 'apply.html')));

  // =====================================================================================
  // applicants (no sign-in: the link or code is the key, sent in the body, never in the address)
  // =====================================================================================
  // open: what the job is, the tasks, and whatever was saved so far
  app.post('/api/apply/open', wrap(async (req, res) => {
    const inv = await invited(req, res); if (!inv) return;
    const a = inv.app_id ? (await q(`SELECT * FROM hire_apps WHERE id = $1`, [inv.app_id])).rows[0] : null;
    if (a && a.submitted_at) return res.json({ submitted: true, receipt: receipt(a), role: role(), ...(stage2State(a) === 'open' ? { stage2: { minutes: H2.MINUTES, starts: a.stage2_starts || 0 } } : {}) });
    if (!inv.opened_at) { await q(`UPDATE hire_invites SET opened_at = now() WHERE id = $1 AND opened_at IS NULL`, [inv.id]); await q(`UPDATE hire_apps SET started_at = now() WHERE invite_id = $1 AND answers = '{}'::jsonb`, [inv.id]); } // the clock of a bot registration starts when the test is first opened
    res.json({ submitted: false, role: role(), ...paper(), expiresAt: inv.expires_at, started: !!(a && Object.keys(a.answers || {}).length),
      certificate: a ? (await q(`SELECT name FROM hire_files WHERE app_id = $1`, [a.id])).rows[0] || null : null,
      contact: a ? H.cleanContact(a.contact) : H.cleanContact({}), answers: a ? H.cleanAnswers(a.answers) : H.cleanAnswers({}), savedAt: a ? a.saved_at : null });
  }));

  // save a draft (called as the applicant types). Refused once the application is submitted.
  app.post('/api/apply/save', wrap(async (req, res) => {
    const inv = await invited(req, res, { forWrite: true }); if (!inv) return;
    await q(`INSERT INTO hire_apps (invite_id) VALUES ($1) ON CONFLICT (invite_id) DO NOTHING`, [inv.id]);
    const old = (await q(`SELECT answers FROM hire_apps WHERE invite_id = $1`, [inv.id])).rows[0];
    const contact = H.cleanContact(req.body.contact), answers = await voiceWord(H.cleanAnswers(req.body.answers, old && old.answers), inv.id); // what is saved decides which answers are already fixed
    // the checks are in the UPDATE itself, so a draft arriving a moment after the submission (or after the invitation
    // ran out or was cancelled) changes nothing
    const r = await q(`UPDATE hire_apps a SET contact = $2::jsonb, answers = $3::jsonb, saved_at = now()
      WHERE a.invite_id = $1 AND a.submitted_at IS NULL AND EXISTS (SELECT 1 FROM hire_invites i WHERE i.id = a.invite_id AND i.revoked_at IS NULL AND i.expires_at > now()) RETURNING saved_at`,
      [inv.id, JSON.stringify(contact), JSON.stringify(answers)]);
    if (!r.rows[0]) return res.status(409).json({ error: 'This application can no longer be changed.', code: 'locked' });
    res.json({ ok: true, savedAt: r.rows[0].saved_at, far: answers.far });
  }));

  // the voice message: one short recording, replaced when they record again. Refused once the application is submitted.
  app.post('/api/apply/voice', wrap(async (req, res) => {
    const inv = await invited(req, res, { forWrite: true, max: 2600000 }); if (!inv) return;
    const mime = String(req.body.mime || '').split(';')[0].trim().toLowerCase();
    if (!/^audio\/(webm|mp4|ogg|mpeg|wav|x-m4a|aac)$/.test(mime)) return res.status(400).json({ error: 'This recording cannot be used. Try again, or use another browser.' });
    const data = Buffer.from(String(req.body.data || ''), 'base64');
    if (data.length < 2000) return res.status(400).json({ error: 'The recording is empty. Record again.' });
    if (data.length > 1800000) return res.status(413).json({ error: 'The recording is too long. Keep it under 45 seconds.' });
    await q(`INSERT INTO hire_apps (invite_id) VALUES ($1) ON CONFLICT (invite_id) DO NOTHING`, [inv.id]);
    const r = await q(`INSERT INTO hire_voice (app_id, mime, seconds, data) SELECT a.id, $2, $3, $4 FROM hire_apps a WHERE a.invite_id = $1 AND a.submitted_at IS NULL
      ON CONFLICT (app_id) DO UPDATE SET mime = EXCLUDED.mime, seconds = EXCLUDED.seconds, data = EXCLUDED.data, created_at = now() RETURNING app_id`, [inv.id, mime, Math.max(0, Math.min(120, parseInt(req.body.seconds, 10) || 0)), data]);
    if (!r.rows[0]) return res.status(409).json({ error: 'This application can no longer be changed.', code: 'locked' });
    res.json({ ok: true });
  }));

  // the IELTS certificate (optional): a PDF or a photo, replaced when they send another. Refused once submitted.
  // What the file is comes from its first bytes, not from what the browser says it is.
  app.post('/api/apply/certificate', wrap(async (req, res) => {
    const inv = await invited(req, res, { forWrite: true, max: 7300000 }); if (!inv) return;
    const data = Buffer.from(String(req.body.data || ''), 'base64');
    const mime = data.slice(0, 5).toString('latin1') === '%PDF-' ? 'application/pdf' : data[0] === 0xFF && data[1] === 0xD8 && data[2] === 0xFF ? 'image/jpeg' : data.slice(0, 4).equals(Buffer.from([0x89, 0x50, 0x4E, 0x47])) ? 'image/png' : '';
    if (!mime) return res.status(400).json({ error: 'Send the certificate as a PDF or a photo (JPG or PNG).' });
    if (data.length > 5 * 1024 * 1024) return res.status(413).json({ error: 'That file is too big. The limit is 5 MB.' });
    const name = String(req.body.name || '').replace(/[^\w. -]/g, '_').slice(0, 80) || 'certificate';
    await q(`INSERT INTO hire_apps (invite_id) VALUES ($1) ON CONFLICT (invite_id) DO NOTHING`, [inv.id]);
    const r = await q(`INSERT INTO hire_files (app_id, name, mime, data) SELECT a.id, $2, $3, $4 FROM hire_apps a WHERE a.invite_id = $1 AND a.submitted_at IS NULL
      ON CONFLICT (app_id) DO UPDATE SET name = EXCLUDED.name, mime = EXCLUDED.mime, data = EXCLUDED.data, created_at = now() RETURNING app_id`, [inv.id, name, mime, data]);
    if (!r.rows[0]) return res.status(409).json({ error: 'This application can no longer be changed.', code: 'locked' });
    res.json({ ok: true, name });
  }));

  // stage 2 starts: counted on the server, and only now is the content handed out. Every start gets new content, so a
  // restart (after a crash or on purpose) never shows the same tasks twice. The check is in the UPDATE, so of two
  // starts at the same moment each is counted.
  app.post('/api/apply/stage2/start', wrap(async (req, res) => {
    const inv = await invited(req, res); if (!inv) return;
    const r = await q(`UPDATE hire_apps SET stage2_starts = stage2_starts + 1, stage2_started_at = COALESCE(stage2_started_at, now()), stage2_seed = $2
      WHERE invite_id = $1 AND submitted_at IS NOT NULL AND stage2_at IS NULL AND status = ANY($3) AND stage2_starts < $4 RETURNING id, contact, stage2_seed, stage2_starts`,
      [inv.id, require('crypto').randomInt(1, 2147483646), PASSED, H2.MAX_STARTS]);
    if (!r.rows[0]) {
      const a = (await q(`SELECT * FROM hire_apps WHERE invite_id = $1`, [inv.id])).rows[0];
      if (a && stage2State(a) === 'blocked') return res.status(409).json({ error: 'The computer test was already started twice without finishing. Write to the recruiter in the bot chat to ask for another try.', code: 'blocked' });
      return res.status(409).json({ error: 'The computer test is not open for this application, or was already taken.', code: 'stage2' });
    }
    const a = r.rows[0];
    res.json({ test: H2.forPage(H2.defOf(a.stage2_seed)), starts: a.stage2_starts, maxStarts: H2.MAX_STARTS });
  }));

  // stage 2, the computer test: the results arrive once. The check is in the UPDATE itself, so of two sends one wins.
  app.post('/api/apply/stage2', wrap(async (req, res) => {
    const inv = await invited(req, res, { max: 60000 }); if (!inv) return;
    const results = H2.clean(req.body.results);
    const r = await q(`UPDATE hire_apps SET stage2 = $2::jsonb, stage2_at = now() WHERE invite_id = $1 AND submitted_at IS NOT NULL AND stage2_at IS NULL AND stage2_starts > 0 AND status = ANY($3) RETURNING id, contact`, [inv.id, JSON.stringify(results), PASSED]);
    if (!r.rows[0]) return res.status(409).json({ error: 'The computer test is not open for this application, or was already taken.', code: 'stage2' });
    res.json({ ok: true });
    const admins = (await q(`SELECT id FROM users WHERE active AND role = 'admin'`)).rows;
    for (const u of admins) await db.notify(db.pool, u.id, 'hire', `${(r.rows[0].contact || {}).name || 'An applicant'} finished the computer test`, `#/hiring?app=${r.rows[0].id}`).catch(() => {});
  }));

  // the final submission: one transaction. The invitation row is locked first, so of two requests arriving together
  // one waits, then finds the application already submitted and is refused.
  app.post('/api/apply/submit', wrap(async (req, res) => {
    const inv = await invited(req, res, { forWrite: true }); if (!inv) return;
    const old = (await q(`SELECT answers FROM hire_apps WHERE invite_id = $1`, [inv.id])).rows[0];
    const contact = H.cleanContact(req.body.contact), answers = await voiceWord(H.cleanAnswers(req.body.answers, old && old.answers), inv.id);
    const gaps = H.missing(contact, answers);
    if (gaps.length) return res.status(400).json({ error: 'Some answers are missing: ' + gaps.join('; '), missing: gaps, code: 'missing' });
    answers.step = answers.far = H.LAST_STEP;
    const c = await db.pool.connect(); let done = null, refuse = null;
    try {
      await c.query('BEGIN');
      const i = (await c.query(`SELECT * FROM hire_invites WHERE id = $1 FOR UPDATE`, [inv.id])).rows[0];
      if (!i || i.revoked_at) refuse = [410, { error: 'This invitation was cancelled. Ask the recruiter for a new one.', code: 'revoked' }];
      else if (new Date(i.expires_at) <= new Date()) refuse = [410, { error: 'This invitation has expired. Ask the recruiter for a new one.', code: 'expired' }];
      else {
        await c.query(`INSERT INTO hire_apps (invite_id) VALUES ($1) ON CONFLICT (invite_id) DO NOTHING`, [inv.id]);
        done = (await c.query(`UPDATE hire_apps SET contact = $2::jsonb, answers = $3::jsonb, auto = $4::jsonb, saved_at = now(), submitted_at = now(), status = CASE WHEN status = 'Probation' THEN status ELSE 'Needs review' END
          WHERE invite_id = $1 AND submitted_at IS NULL RETURNING *`, [inv.id, JSON.stringify(contact), JSON.stringify(answers), JSON.stringify(H.autoCheck(answers))])).rows[0];
        if (!done) { const a = (await c.query(`SELECT * FROM hire_apps WHERE invite_id = $1`, [inv.id])).rows[0]; refuse = [409, { error: 'This application was already submitted and can no longer be changed.', code: 'submitted', receipt: receipt(a) }]; }
      }
      await c.query(done ? 'COMMIT' : 'ROLLBACK');
    } catch (e) { await c.query('ROLLBACK').catch(() => {}); throw e; } finally { c.release(); }
    if (refuse) return res.status(refuse[0]).json(refuse[1]);
    res.json({ ok: true, receipt: receipt(done) });
    // the AI reads the answers afterwards; the applicant does not wait for it
    aiScore(done.id).catch((e) => require('./guard').record('hire-score', e));
    const admins = (await q(`SELECT id FROM users WHERE active AND role = 'admin'`)).rows;
    for (const u of admins) await db.notify(db.pool, u.id, 'hire', `New dispatcher application from ${contact.name || 'an applicant'}`, `#/hiring?app=${done.id}`).catch(() => {});
    require('./tg/hire').tell(done.id, `✅ Your application is received. Reference number: <b>${refOf(done.id)}</b>.\n\nIf you pass stage 1, I will write to you here about stage 2, the short test on a computer.`).catch(() => {});
  }));

  // =====================================================================================
  // admins
  // =====================================================================================
  const admin = [needUser, needAdmin];
  const short = (a) => { const s = H.scoreOf(a); const s2 = H2.view(a); return { total: s.total, cats: s.cats, below: s.below, stage2: stage2State(a), stage2At: a.stage2_at || null, stage2Total: s2 ? s2.total : null, stage2Below: !!(s2 && s2.below), stage2Where: a.stage2_where || '', scoredBy: Object.values(s.from).includes('recruiter') ? 'you' : a.ai ? 'ai' : null }; };

  // the whole page in one call: the job as applicants see it, every invitation, every application
  app.get('/api/hire', admin, wrap(async (req, res) => {
    const inv = await q(`SELECT i.id, i.label, i.created_at, i.expires_at, i.revoked_at, i.opened_at, ${STATE} state, a.id app_id FROM hire_invites i LEFT JOIN hire_apps a ON a.invite_id = i.id ORDER BY i.id DESC`);
    const apps = await q(`SELECT a.*, i.label, i.expires_at, i.revoked_at, (SELECT count(*)::int FROM hire_msgs m WHERE m.app_id = a.id AND m.dir = 'in' AND m.read_at IS NULL) unread, lm.text last_text, lm.media last_media, lm.created_at last_at,
      t.dir talk_dir, t.text talk_text, t.media talk_media, t.created_at talk_at, EXISTS (SELECT 1 FROM hire_tg g WHERE g.invite_id = a.invite_id) chat, ${require('./tg/hire').SEEN_SQL} seen_at FROM hire_apps a JOIN hire_invites i ON i.id = a.invite_id
      LEFT JOIN LATERAL (SELECT text, media, created_at FROM hire_msgs m WHERE m.app_id = a.id AND m.dir = 'in' ORDER BY m.id DESC LIMIT 1) lm ON true
      -- the last line of the conversation: what a person wrote, and the bot's own lines only when nobody wrote yet
      LEFT JOIN LATERAL (SELECT dir, text, media, created_at FROM hire_msgs m WHERE m.app_id = a.id ORDER BY (m.dir = 'bot'), m.id DESC LIMIT 1) t ON true ORDER BY a.id DESC`);
    const un = require('./tg/bot').on() ? await unfinished() : []; const due = un.filter((a) => !a.recent);
    const remind = { due: due.length, recent: un.length - due.length, preview: due[0] ? require('./tg/hire').plain(remindText(due[0])) : '' };
    const line = require('./tg/hire').lineOf;
    res.json({ remind, shifts: H.SHIFTS, today: officeDay(), role: role(), expireDays: +(db.settings.hire || {}).expireDays || 7, bot: { on: require('./tg/bot').on(), open: (db.settings.hire || {}).botOpen !== false, link: require('./tg/hire').shareLink(), site: !!require('./tg/hire').site() }, statuses: H.STATUSES, weights: H.WEIGHTS, cats: H.CATS, short: H.SHORT, minimum: H.MINIMUM, ai: require('./claude').on(),
      invites: inv.rows.map((i) => ({ id: i.id, label: i.label, state: i.state, createdAt: i.created_at, expiresAt: i.expires_at, openedAt: i.opened_at, appId: i.app_id })),
      apps: apps.rows.map((a) => ({ id: a.id, ref: refOf(a.id), label: a.label, name: (a.contact || {}).name || '', telegram: (a.contact || {}).telegram || '', city: (a.contact || {}).city || '', status: a.status, viaBot: !!(a.intake && a.intake.from === 'telegram'), unread: a.unread || 0, prob: a.status === PROB ? { ...(a.probation || {}), note: (a.notes || []).slice(-1)[0] || null } : null, tells: a.chat && a.status !== PROB && require('./tg/bot').on() ? ['Shortlisted', 'Not selected'].filter((s) => s !== a.status && tellKind({ ...a, status: s })) : [], lastMsg: a.last_at ? { text: line(a.last_text, a.last_media).slice(0, 240), at: a.last_at } : null, chat: a.chat, seenAt: a.seen_at || null, talk: a.talk_at ? { dir: a.talk_dir, text: line(a.talk_text, a.talk_media).slice(0, 160), at: a.talk_at } : null,
        startedAt: a.started_at, savedAt: a.saved_at, submittedAt: a.submitted_at, summary: (a.ai || {}).summary || '', invented: !!(a.ai || {}).invented, aiError: a.ai_error || '', notes: (a.notes || []).length,
        closed: !a.submitted_at && (!!a.revoked_at || new Date(a.expires_at) <= new Date()), ...(a.submitted_at ? short(a) : { total: null, cats: null, below: [], stage2: 'wait', stage2Total: null, stage2Below: false, stage2Where: '', scoredBy: null }) })) });
  }));

  // remind the unfinished ones through the bot, all at once
  app.post('/api/hire/remind', admin, wrap(async (req, res) => {
    if (!require('./tg/bot').on()) return res.status(400).json({ error: 'The Telegram bot is off on this server.' });
    const due = (await unfinished()).filter((a) => !a.recent); let sent = 0, failed = 0;
    for (const a of due) {
      if (await require('./tg/hire').tell(a.id, remindText(a))) { sent++; await q(`UPDATE hire_apps SET intake = COALESCE(intake, '{}'::jsonb) || jsonb_build_object('remindedAt', now()) WHERE id = $1`, [a.id]); }
      else failed++;
    }
    if (sent) await act(req.user, 'admin', null, `Reminded ${sent} dispatcher applicant${sent === 1 ? '' : 's'} to finish the test`);
    res.json({ sent, failed });
  }));

  // the job as applicants see it: shift hours, time zone, pay, equipment
  app.put('/api/hire/role', admin, wrap(async (req, res) => {
    const b = req.body || {}; const cur = db.settings.hire || {}; const s = (v, n) => String(v === undefined || v === null ? '' : v).trim().slice(0, n);
    const next = { ...cur, title: s(b.title, 80) || 'Dispatcher / Fleet Support', minutes: Math.max(5, Math.min(60, parseInt(b.minutes, 10) || 30)), shift: s(b.shift, 500), tz: s(b.tz, 80), pay: s(b.pay, 1000), terms: s(b.terms, 1000), equipment: s(b.equipment, 300), office: s(b.office, 200), about: s(b.about, 4000),
      expireDays: Math.max(1, Math.min(60, parseInt(b.expireDays, 10) || 7)), botOpen: b.botOpen === undefined ? cur.botOpen !== false : !!b.botOpen };
    await db.saveSetting('hire', next); await act(req.user, 'admin', null, 'Changed the dispatcher job details');
    res.json({ ok: true, role: role() });
  }));

  // new invitations. The link and the code are shown this once: only their hashes are kept.
  app.post('/api/hire/invites', admin, wrap(async (req, res) => {
    const b = req.body || {}; const n = Math.max(1, Math.min(50, parseInt(b.count, 10) || 1));
    const days = Math.max(1, Math.min(60, parseInt(b.days, 10) || +(db.settings.hire || {}).expireDays || 7));
    const label = String(b.label || '').trim().slice(0, 80); const made = [];
    for (let k = 0; k < n; k++) {
      const token = db.token(), code = newCode();
      const r = await q(`INSERT INTO hire_invites (label, token_hash, code_hash, created_by, expires_at) VALUES ($1, $2, $3, $4, now() + make_interval(days => $5)) RETURNING id, expires_at`,
        [n > 1 && label ? `${label} ${k + 1}` : label, sha(token), hashCode(code), req.user.id, days]);
      made.push({ id: r.rows[0].id, label: n > 1 && label ? `${label} ${k + 1}` : label, token, code: showCode(code), expiresAt: r.rows[0].expires_at });
    }
    await act(req.user, 'admin', null, `Made ${n} dispatcher invitation${n > 1 ? 's' : ''}${label ? ` (${label})` : ''}`);
    res.json({ invites: made });
  }));
  // cancel an invitation (not one that was already submitted), or give it more days
  app.post('/api/hire/invites/:id/:what(revoke|extend)', admin, wrap(async (req, res) => {
    const id = +req.params.id || 0;
    const i = (await q(`SELECT i.*, ${STATE} state FROM hire_invites i LEFT JOIN hire_apps a ON a.invite_id = i.id WHERE i.id = $1`, [id])).rows[0];
    if (!i) return res.status(404).json({ error: 'Invitation not found' });
    if (i.state === 'submitted') return res.status(400).json({ error: 'This application was already submitted' });
    if (req.params.what === 'revoke') await q(`UPDATE hire_invites SET revoked_at = now() WHERE id = $1 AND revoked_at IS NULL`, [id]);
    else { const days = Math.max(1, Math.min(60, parseInt((req.body || {}).days, 10) || 3)); await q(`UPDATE hire_invites SET revoked_at = NULL, expires_at = greatest(expires_at, now()) + make_interval(days => $2) WHERE id = $1`, [id, days]); }
    await act(req.user, 'admin', null, `${req.params.what === 'revoke' ? 'Cancelled' : 'Extended'} a dispatcher invitation${i.label ? ` (${i.label})` : ''}`);
    res.json({ ok: true });
  }));

  // one application: the answers, what was checked, the scores with their reasons, notes, the interview
  const full = async (id) => {
    const a = (await q(`SELECT a.*, i.label, i.expires_at, i.revoked_at, i.created_at invited_at, ${require('./tg/hire').SEEN_SQL} seen_at FROM hire_apps a JOIN hire_invites i ON i.id = a.invite_id WHERE a.id = $1`, [id])).rows[0];
    if (!a) return null;
    const s = H.scoreOf(a);
    return { id: a.id, ref: refOf(a.id), label: a.label, status: a.status, contact: H.cleanContact(a.contact), answers: H.cleanAnswers(a.answers), startedAt: a.started_at, savedAt: a.saved_at, submittedAt: a.submitted_at,
      minutes: a.submitted_at ? Math.max(1, Math.round((new Date(a.submitted_at) - new Date(a.started_at)) / 60000)) : null,
      score: { total: s.total, cats: s.cats, level: s.level, from: s.from, below: s.below, checks: s.auto.checks },
      ai: a.ai ? { criteria: a.ai.criteria, summary: a.ai.summary, concerns: a.ai.concerns, invented: a.ai.invented || '', odd: !!a.ai.odd, at: a.ai.at, demo: !!a.ai.demo } : null, aiError: a.ai_error || '', aiOn: require('./claude').on(), after: (H.cleanAnswers(a.answers).after || []),
      seenAt: a.seen_at || null, prob: a.status === PROB ? a.probation || {} : null, mine: a.scores || {}, notes: a.notes || [], interview: a.interview || {},
      chat: !!(await q(`SELECT 1 FROM hire_tg WHERE invite_id = $1`, [a.invite_id])).rows[0], messages: (await q(`SELECT id, dir, text, by_name, created_at, read_at, media - 'id' AS media FROM hire_msgs WHERE app_id = $1 ORDER BY id`, [a.id])).rows,
      closed: a.submitted_at ? '' : a.revoked_at ? 'revoked' : new Date(a.expires_at) <= new Date() ? 'expired' : '', expiresAt: a.expires_at,
      intake: a.intake || null, certificate: (await q(`SELECT name, mime FROM hire_files WHERE app_id = $1`, [a.id])).rows[0] || null,
      voice: (await q(`SELECT seconds, created_at FROM hire_voice WHERE app_id = $1`, [a.id])).rows[0] || null, stage2State: a.submitted_at ? stage2State(a) : 'wait', stage2: H2.view(a), stage2Starts: a.stage2_starts || 0, stage2StartedAt: a.stage2_started_at || null,
      tell: a.tell_kind ? { kind: a.tell_kind, due: a.tell_due } : null };
  };
  app.get('/api/hire/apps/:id', admin, wrap(async (req, res) => {
    const a = await full(+req.params.id || 0); if (!a) return res.status(404).json({ error: 'Application not found' });
    res.json({ app: a, role: role(), tasks: H.TASKS, rules: H.RULES, criteria: H.CRITERIA, levels: H.LEVELS, cats: H.CATS, weights: H.WEIGHTS, minimum: H.MINIMUM, statuses: H.STATUSES, interviewPlan: H.INTERVIEW, taskKeys: H.TASK_KEYS, stage2Minutes: H2.MINUTES, contactFields: H.CONTACT,
      stage2Plan: { parts: H2.PARTS, weights: H2.WEIGHTS, minimum: H2.MINIMUM, minutes: H2.MINUTES } });
  }));
  // the IELTS certificate a candidate sent to the bot. It is somebody's upload: served as a file of its own kind, sandboxed.
  app.get('/api/hire/apps/:id/certificate', admin, wrap(async (req, res) => {
    const f = (await q(`SELECT name, mime, data FROM hire_files WHERE app_id = $1`, [+req.params.id || 0])).rows[0];
    if (!f || !['application/pdf', 'image/jpeg', 'image/png'].includes(f.mime)) return res.status(404).json({ error: 'No certificate' });
    res.set({ 'Content-Type': f.mime, 'Content-Disposition': `inline; filename="${f.name.replace(/[^\w. -]/g, '_')}"`, 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:" }).send(f.data);
  }));
  // tell a candidate who came through the bot that the computer test is open (the recruiter's click, the bot's message)
  app.post('/api/hire/apps/:id/tg-stage2', admin, wrap(async (req, res) => {
    const a = (await q(`SELECT * FROM hire_apps WHERE id = $1`, [+req.params.id || 0])).rows[0];
    if (!a) return res.status(404).json({ error: 'No such application' });
    if (stage2State(a) !== 'open' || !a.submitted_at) return res.status(400).json({ error: 'The computer test is not open for this applicant.' });
    const sent = await require('./tg/hire').tell(a.id, passText(a));
    if (!sent) return res.status(400).json({ error: 'This applicant did not come through the bot, or the bot is off. Copy the message and send it yourself.' });
    await q(`UPDATE hire_apps SET tell_kind = NULL, tell_due = NULL, intake = COALESCE(intake, '{}'::jsonb) || jsonb_build_object('stage2Told', now()) WHERE id = $1`, [a.id]);
    await act(req.user, 'admin', null, `Dispatcher applicant ${(a.contact || {}).name || refOf(a.id)}: told through the bot that the computer test is open`);
    res.json({ app: await full(a.id) });
  }));
  // the bot message waiting after a status change: send it now, or do not send it
  app.post('/api/hire/apps/:id/tell', admin, wrap(async (req, res) => {
    const id = +req.params.id || 0; const a = (await q(`SELECT * FROM hire_apps WHERE id = $1`, [id])).rows[0];
    if (!a) return res.status(404).json({ error: 'No such application' });
    await q(`UPDATE hire_apps SET tell_kind = NULL, tell_due = NULL WHERE id = $1`, [id]);
    if ((req.body || {}).now === true) {
      if (!(await sendTell(a))) return res.status(400).json({ error: 'Nothing was sent: the bot is off, or there is no message to send for this status.' });
      await act(req.user, 'admin', null, `Dispatcher applicant ${(a.contact || {}).name || refOf(id)}: the bot message sent now`);
    } else if (a.tell_kind) await act(req.user, 'admin', null, `Dispatcher applicant ${(a.contact || {}).name || refOf(id)}: the bot message was not sent`);
    res.json({ app: await full(id) });
  }));
  // a picture, a recording or a file an applicant sent to the bot: fetched from Telegram when somebody looks at it, never
  // stored here. It is a stranger's upload: only plain pictures, sound and video are shown in the page, the rest is saved as a file.
  app.get('/api/hire/msgs/:id/file', admin, wrap(async (req, res) => {
    const m = ((await q(`SELECT media FROM hire_msgs WHERE id = $1 AND media IS NOT NULL`, [+req.params.id || 0])).rows[0] || {}).media;
    if (!m) return res.status(404).json({ error: 'No such file' });
    const bot = require('./tg/bot'); if (!bot.on()) return res.status(503).json({ error: 'The Telegram bot is off on this server.' });
    let data; try { data = await bot.download(m.id, 20 * 1024 * 1024); } catch (e) { return res.status(502).json({ error: 'Telegram did not give the file (it may be too big or gone).' }); }
    const show = /^(image\/(jpeg|png|webp|gif)|audio\/(ogg|mpeg|mp4|x-m4a|aac|wav)|video\/(mp4|webm))$/.test(m.mime || '');
    const name = String(m.name || m.kind).replace(/[^\w. -]/g, '_');
    res.set({ 'Content-Type': show ? m.mime : 'application/octet-stream', 'Content-Disposition': `${show ? 'inline' : 'attachment'}; filename="${name}"`, 'Cache-Control': 'private, max-age=3600', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:; media-src 'self'" }).send(data);
  }));
  // a message to the applicant through the bot
  app.post('/api/hire/apps/:id/messages', admin, wrap(async (req, res) => {
    const id = +req.params.id || 0; const text = String((req.body || {}).text || '').trim();
    if (!text) return res.status(400).json({ error: 'Write the message first' });
    if (text.length > 3500) return res.status(400).json({ error: 'The message is too long (3500 characters at most)' });
    if (!(await q(`SELECT 1 FROM hire_apps WHERE id = $1`, [id])).rows[0]) return res.status(404).json({ error: 'No such application' });
    const r = await require('./tg/hire').sendTo(id, text, req.user.name);
    if (r.error) return res.status(400).json({ error: r.error });
    res.json({ app: await full(id) });
  }));
  // open the test again for an applicant from the bot, and send them the new link
  app.post('/api/hire/apps/:id/new-link', admin, wrap(async (req, res) => {
    const id = +req.params.id || 0; const r = await require('./tg/hire').sendLink(id, 3, req.user.name);
    if (r.error) return res.status(400).json({ error: r.error });
    const a = await full(id); await act(req.user, 'admin', null, `Sent a new test link to ${a.contact.name || a.ref}`);
    res.json({ app: a });
  }));
  // replies count as read once the recruiter has the page open. upTo is the last message on the screen: one that
  // came a moment later stays new.
  app.post('/api/hire/apps/:id/read', admin, wrap(async (req, res) => {
    await q(`UPDATE hire_msgs SET read_at = now() WHERE app_id = $1 AND dir = 'in' AND read_at IS NULL AND ($2::int IS NULL OR id <= $2)`, [+req.params.id || 0, parseInt((req.body || {}).upTo, 10) || null]);
    res.json({ ok: true });
  }));
  // the voice message, for the recruiter to listen to
  app.get('/api/hire/apps/:id/voice', admin, wrap(async (req, res) => {
    const v = (await q(`SELECT mime, data FROM hire_voice WHERE app_id = $1`, [+req.params.id || 0])).rows[0];
    if (!v) return res.status(404).json({ error: 'No recording' });
    res.set({ 'Content-Type': v.mime, 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' }).send(v.data);
  }));
  // status, the recruiter's own marks (they win over the AI's), the interview scorecard
  // a new status, and the bot's message that goes with it a few minutes later (not when tell is false)
  const setStatus = async (a, status, user, tell = true) => {
    await q(`UPDATE hire_apps SET status = $2 WHERE id = $1`, [a.id, status]);
    if (status === PROB && a.status !== PROB) await q(`UPDATE hire_apps SET probation = $2::jsonb WHERE id = $1`, [a.id, JSON.stringify(probStart(a))]);
    await act(user, 'admin', null, `Dispatcher applicant ${(a.contact || {}).name || refOf(a.id)}: ${status}`);
    if (status === a.status) return null;
    // after working with us nobody gets the general "we will not move forward" line: that talk is yours
    const kind = tell && a.status !== PROB && require('./tg/bot').on() && (await q(`SELECT 1 FROM hire_tg WHERE invite_id = $1`, [a.invite_id])).rows[0] ? tellKind({ ...a, status }) : null;
    await q(`UPDATE hire_apps SET tell_kind = $2, tell_due = CASE WHEN $2::text IS NULL THEN NULL ELSE now() + make_interval(secs => $3) END WHERE id = $1`, [a.id, kind, TELL_DELAY()]);
    return kind;
  };
  // several applicants at once: one status for all of them, or delete them with everything they sent. Somebody from the
  // bot who is deleted stays known to the bot, so the test cannot be taken a second time.
  app.post('/api/hire/bulk', admin, wrap(async (req, res) => {
    const b = req.body || {}; const ids = Array.isArray(b.ids) ? [...new Set(b.ids.map(Number))].filter((n) => Number.isInteger(n) && n > 0) : [];
    if (!ids.length) return res.status(400).json({ error: 'Select applicants first' });
    if (ids.length > 1000) return res.status(400).json({ error: 'At most 1000 at once' });
    const list = (await q(`SELECT * FROM hire_apps WHERE id = ANY($1::int[]) ORDER BY id`, [ids])).rows;
    if (b.delete === true) {
      const gone = (await q(`DELETE FROM hire_invites WHERE id = ANY($1::int[]) RETURNING id`, [list.map((a) => a.invite_id)])).rows.length;
      const names = list.map((a) => (a.contact || {}).name || refOf(a.id));
      if (gone) await act(req.user, 'admin', null, `Deleted ${gone} dispatcher applicant${gone === 1 ? '' : 's'}: ${names.slice(0, 20).join(', ')}${names.length > 20 ? ` and ${names.length - 20} more` : ''}`);
      return res.json({ done: gone, skipped: 0, told: 0 });
    }
    if (!H.STATUSES.includes(b.status) || b.status === 'In progress') return res.status(400).json({ error: 'No such status' });
    let done = 0, skipped = 0, told = 0;
    for (const a of list) {
      if (!a.submitted_at && ![PROB, 'Not selected'].includes(b.status) && a.status !== PROB) { skipped++; continue; } // the test is not finished: nothing to move on yet
      if (a.status === b.status) { done++; continue; }
      if (await setStatus(a, b.status, req.user, b.tell !== false)) told++;
      done++;
    }
    res.json({ done, skipped, told });
  }));
  // put people on probation, all on one shift
  app.post('/api/hire/probation', admin, wrap(async (req, res) => {
    const b = req.body || {}; const ids = Array.isArray(b.ids) ? [...new Set(b.ids.map(Number))].filter((n) => Number.isInteger(n) && n > 0).slice(0, 200) : [];
    if (!ids.length) return res.status(400).json({ error: 'Select people first' });
    if (b.shift && !H.SHIFTS.some((s) => s.key === b.shift)) return res.status(400).json({ error: 'No such shift' });
    const list = (await q(`SELECT * FROM hire_apps WHERE id = ANY($1::int[]) AND status <> $2 ORDER BY id`, [ids, PROB])).rows;
    for (const a of list) { await setStatus(a, PROB, req.user); if (b.shift) await q(`UPDATE hire_apps SET probation = probation || jsonb_build_object('shift', $2::text) WHERE id = $1`, [a.id, b.shift]); }
    res.json({ done: list.length });
  }));
  app.patch('/api/hire/apps/:id', admin, wrap(async (req, res) => {
    const id = +req.params.id || 0; const b = req.body || {};
    const a = (await q(`SELECT * FROM hire_apps WHERE id = $1`, [id])).rows[0]; if (!a) return res.status(404).json({ error: 'Application not found' });
    if (b.status !== undefined) {
      if (!H.STATUSES.includes(b.status)) return res.status(400).json({ error: 'No such status' });
      if (!a.submitted_at && !['In progress', 'Not selected', PROB].includes(b.status) && a.status !== PROB) return res.status(400).json({ error: 'This application is not submitted yet' });
      if (a.submitted_at && b.status === 'In progress') return res.status(400).json({ error: 'A submitted application cannot go back to In progress' });
      await setStatus(a, b.status, req.user);
    }
    // on probation: the shift, the dates, and whether they are in the training group
    if (b.probation && typeof b.probation === 'object') {
      const now = (await q(`SELECT status, probation FROM hire_apps WHERE id = $1`, [id])).rows[0]; if (now.status !== PROB) return res.status(400).json({ error: 'This person is not on probation' });
      const x = b.probation; const p = { ...(now.probation || {}) };
      if (x.shift !== undefined) { if (x.shift && !H.SHIFTS.some((s) => s.key === x.shift)) return res.status(400).json({ error: 'No such shift' }); p.shift = x.shift || null; }
      if (x.group !== undefined) p.group = !!x.group;
      for (const k of ['start', 'end']) if (x[k] !== undefined) { if (!isDay(String(x[k]))) return res.status(400).json({ error: 'Pick the date' }); p[k] = x[k]; }
      if (x.month === true) { const t = officeDay(); p.end = plusMonth(p.end && p.end > t ? p.end : t); }
      if (p.start && p.end && p.end <= p.start) return res.status(400).json({ error: 'The last day must be after the first day' });
      await q(`UPDATE hire_apps SET probation = $2::jsonb WHERE id = $1`, [id, JSON.stringify(p)]);
    }
    if (b.scores && typeof b.scores === 'object') {
      const set = { ...(a.scores || {}) };
      for (const k of H.CRIT_KEYS) if (k in b.scores) { const v = b.scores[k]; if (v === null) delete set[k]; else if ([0, 1, 2, 3].includes(v)) set[k] = v; else return res.status(400).json({ error: 'A mark is 0, 1, 2 or 3' }); }
      await q(`UPDATE hire_apps SET scores = $2::jsonb WHERE id = $1`, [id, JSON.stringify(set)]);
    }
    // where the computer test was taken (the office is supervised, home is not), or let them take it again
    if (b.stage2Where !== undefined) await q(`UPDATE hire_apps SET stage2_where = $2 WHERE id = $1`, [id, ['office', 'home'].includes(b.stage2Where) ? b.stage2Where : null]);
    if (b.stage2Again === true) { await q(`UPDATE hire_apps SET stage2 = NULL, stage2_at = NULL, stage2_seed = NULL, stage2_starts = 0, stage2_started_at = NULL WHERE id = $1`, [id]); /* a new attempt gets new content */ await act(req.user, 'admin', null, `Dispatcher applicant ${(a.contact || {}).name || refOf(id)}: computer test opened again`); }
    if (b.interview && typeof b.interview === 'object') {
      const cur = a.interview || {}; const iv = { items: { ...(cur.items || {}) }, overall: cur.overall || '', at: cur.at || null, by: cur.by || null };
      for (const it of H.INTERVIEW.items) { const x = (b.interview.items || {})[it.key]; if (!x) continue; const lv = x.level === null || x.level === undefined ? null : Number(x.level);
        iv.items[it.key] = { notes: String(x.notes || '').slice(0, 1500), level: [1, 2, 3].includes(lv) ? lv : null }; }
      if (b.interview.overall !== undefined) iv.overall = String(b.interview.overall || '').slice(0, 1500);
      iv.at = new Date().toISOString(); iv.by = req.user.name;
      await q(`UPDATE hire_apps SET interview = $2::jsonb WHERE id = $1`, [id, JSON.stringify(iv)]);
    }
    res.json({ ok: true, app: await full(id) });
  }));
  // a private note (never shown to the applicant)
  app.post('/api/hire/apps/:id/notes', admin, wrap(async (req, res) => {
    const text = String((req.body || {}).text || '').trim().slice(0, 2000); if (!text) return res.status(400).json({ error: 'Write the note first' });
    const r = await q(`UPDATE hire_apps SET notes = notes || $2::jsonb WHERE id = $1 RETURNING id`, [+req.params.id || 0, JSON.stringify([{ by: req.user.name, at: new Date().toISOString(), text }])]);
    if (!r.rows[0]) return res.status(404).json({ error: 'Application not found' });
    res.json({ ok: true, app: await full(r.rows[0].id) });
  }));
  // have the AI read the answers (again)
  app.post('/api/hire/apps/:id/ai', admin, wrap(async (req, res) => {
    const id = +req.params.id || 0; const r = await aiScore(id);
    if (!r.ok) return res.status(400).json({ error: r.why });
    res.json({ ok: true, app: await full(id) });
  }));
  // every submitted application the AI has not read yet, one after another
  app.post('/api/hire/ai-all', admin, wrap(async (req, res) => {
    if (!require('./claude').on()) return res.status(400).json({ error: 'The AI is off: add ANTHROPIC_API_KEY on Railway (Variables).' });
    const ids = (await q(`SELECT id FROM hire_apps WHERE submitted_at IS NOT NULL AND ai IS NULL ORDER BY id LIMIT 60`)).rows.map((x) => x.id);
    let done = 0, failed = 0, why = '';
    for (const id of ids) { const r = await aiScore(id); if (r.ok) done++; else { failed++; why = r.why; if (/off|paused|credit|key/i.test(why)) break; } }
    res.json({ ok: true, done, failed, why });
  }));
};
module.exports.aiScore = aiScore;
module.exports.start = () => { setInterval(() => tellDue().catch((e) => console.error('hire tell', e.message)), +process.env.HIRE_TELL_TICK_MS || 30000); };
module.exports.stage2State = stage2State;
module.exports.newCode = newCode;
module.exports.hashCode = hashCode;
module.exports.showCode = showCode;
