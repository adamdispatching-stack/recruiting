// Indeed messages the website asks the Chrome extension to send.
// When someone logs a call with no answer (or a voicemail) on a lead that has an Indeed chat, a short message
// is queued: "I just tried to call you…". A Chrome profile that has that chat, with Indeed Messages open and
// auto-reply on, takes it, sends it in the chat, and reports back. One per driver every 12 hours at most.
const db = require('./db');
const lib = require('./lib');
const { q } = db;
const { wrap, needUser, needKey } = lib;

const AFTER = ['No answer', 'Left voicemail'];
const STALE_MIN = +process.env.OUTBOX_STALE_MIN || 20; // taken but not reported back for this long
const GIVE_UP_H = 24;   // nobody could send it: failed
const first = (name) => String(name || '').trim().split(/\s+/)[0] || 'there';
const cidOf = (u) => { try { const c = new URL(u).searchParams.get('conversationId'); return c && c.length > 12 && !/\s/.test(c) ? c : null; } catch (e) { return null; } };
const textFor = (d, user) => String(db.settings.noAnswer.text || '').replace(/\{first\}/g, first(d.name)).replace(/\{me\}/g, first(user && user.name)).trim();

// After a call is logged. Returns { queued: true } or { skip: 'why not' }.
async function afterCall(d, user, outcome, noteId) {
  if (!AFTER.includes(outcome)) return { skip: 'not a missed call', why: 'notmissed' };
  const set = db.settings.noAnswer || {};
  if (!set.on || !String(set.text || '').trim()) return { skip: 'Indeed messages after missed calls are turned off in Settings', why: 'off' };
  if (!cidOf(d.conversation_url)) return { skip: 'this lead has no Indeed chat', why: 'nochat' };
  if (db.LOST.includes(d.status)) return { skip: `this lead is “${d.status}”`, why: 'lost' };
  const c = await db.pool.connect();
  try { // one at a time per driver: a double click does not queue two
    await c.query('BEGIN'); await c.query(`SELECT pg_advisory_xact_lock(hashtext(current_schema() || ':outbox'), $1)`, [d.id]);
    const recent = (await c.query(`SELECT 1 FROM indeed_outbox WHERE driver_id = $1 AND status <> 'failed' AND created_at > now() - interval '12 hours'`, [d.id])).rows[0];
    const r = recent ? null : await c.query(`INSERT INTO indeed_outbox (driver_id, note_id, created_by, text) VALUES ($1, $2, $3, $4) RETURNING id`, [d.id, noteId || null, user.id, textFor(d, user)]);
    await c.query('COMMIT');
    return r ? { queued: true, id: r.rows[0].id } : { skip: 'an Indeed message already went out after a missed call in the last 12 hours', why: 'recent' };
  } catch (e) { await c.query('ROLLBACK').catch(() => {}); throw e; } finally { c.release(); }
}

// The messages of one lead, for its page
async function ofDriver(driverId) {
  await sweep().catch((e) => console.error('outbox', e.message));
  return (await q(`SELECT id, note_id, text, status, error, created_at, done_at FROM indeed_outbox WHERE driver_id = $1 ORDER BY created_at DESC LIMIT 20`, [driverId])).rows
    .map((m) => ({ id: m.id, noteId: m.note_id, text: m.text, status: m.status, error: m.error, createdAt: m.created_at, doneAt: m.done_at }));
}

const tellCaller = async (m, text) => { if (m && m.created_by) await db.notify(db.pool, m.created_by, 'lead_update', text, `#/driver/${m.driver_id}`, { driverId: m.driver_id }); };
async function fail(id, error, from = 'sending') { // only from the state it was seen in: it may have moved on
  const m = (await q(`UPDATE indeed_outbox o SET status = 'failed', error = $2, done_at = now() FROM drivers d WHERE o.id = $1 AND d.id = o.driver_id AND o.status = $3
    RETURNING o.created_by, d.id driver_id, d.name`, [id, String(error || 'Not sent').slice(0, 300), from])).rows[0];
  if (m) await tellCaller(m, `Indeed message to ${m.name} after your call was not sent: ${String(error || '').slice(0, 200)}`);
  return m;
}
// It may have gone out and nobody can tell: never sent again on its own. The person who called looks at the chat and decides.
const UNSURE = 'It may have gone out. Look at the chat on Indeed, then mark it as sent or send it again';
async function unsure(id, error) {
  const m = (await q(`UPDATE indeed_outbox o SET status = 'uncertain', error = $2, done_at = now() FROM drivers d WHERE o.id = $1 AND d.id = o.driver_id AND o.status = 'sending'
    RETURNING o.created_by, d.id driver_id, d.name`, [id, String(error || UNSURE).slice(0, 300)])).rows[0];
  if (m) await tellCaller(m, `Please check: the Indeed message to ${m.name} after your call may or may not have gone out`);
  return m;
}

// The life of a message: pending → sending (one Chrome profile has it) → sent, failed or uncertain.
//   claim   the profile takes it and gets a code; only that code can go on with it
//   begin   right before Send is pressed: the website says yes once more. Without that yes it is not sent.
//   done    the result. It may come late or twice; the answer is the same.
// A profile that took it and went silent: not pressed yet = safe to offer again; pressed (or an older extension, which
// does not say) = uncertain.
async function sweep() {
  await q(`UPDATE indeed_outbox SET status = 'pending', claim_token = NULL, claimed_by = NULL, claimed_at = NULL WHERE status = 'sending' AND safe_claim AND pressed_at IS NULL AND claimed_at < now() - interval '${STALE_MIN} minutes'`);
  for (const o of (await q(`SELECT id FROM indeed_outbox WHERE status = 'sending' AND coalesce(pressed_at, claimed_at) < now() - interval '${STALE_MIN} minutes'`)).rows) await unsure(o.id);
  for (const o of (await q(`SELECT id FROM indeed_outbox WHERE status = 'pending' AND created_at < now() - interval '${GIVE_UP_H} hours'`)).rows) await fail(o.id, 'No Chrome profile with this Indeed chat had Messages open (with auto-reply on) within a day', 'pending');
}

module.exports = (app) => {
  // ---------- for the Chrome extension ----------
  // a key sees, takes and starts only the messages of the leads it may see
  const MINE = (n) => `($${n}::int IS NULL OR d.owner_id = $${n}::int OR ${lib.unownedSql()})`;
  app.get('/api/ext/outbox', needKey, wrap(async (req, res) => {
    await sweep();
    const r = await q(`SELECT o.id, o.text, d.id crm_id, d.name, d.phones, d.emails, d.account, d.conversation_url FROM indeed_outbox o JOIN drivers d ON d.id = o.driver_id
      WHERE o.status = 'pending' AND ${MINE(1)} ORDER BY o.created_at LIMIT 200`, [lib.keyScope(req.key)]);
    res.json({ items: r.rows.map((m) => ({ id: m.id, crmId: m.crm_id, text: m.text, name: m.name, phones: m.phones || [], emails: m.emails || [], account: m.account, conversationUrl: m.conversation_url })) });
  }));
  // One Chrome profile takes a message, so two never send it
  app.post('/api/ext/outbox/:id/claim', needKey, wrap(async (req, res) => {
    const token = require('crypto').randomBytes(12).toString('hex');
    const r = await q(`UPDATE indeed_outbox o SET status = 'sending', claimed_by = $2, claimed_at = now(), claim_token = $3, safe_claim = $4, pressed_at = NULL FROM drivers d
      WHERE o.id = $1 AND d.id = o.driver_id AND o.status = 'pending' AND ${MINE(5)} RETURNING o.id`, [+req.params.id || 0, req.key.name, token, !!(req.body || {}).safe, lib.keyScope(req.key)]);
    if (!r.rows[0]) return res.status(409).json({ error: 'Already taken' });
    res.json({ ok: true, token });
  }));
  app.post('/api/ext/outbox/:id/begin', needKey, wrap(async (req, res) => {
    const id = +req.params.id || 0, token = String((req.body || {}).token || '');
    const m = (await q(`SELECT o.status, o.claim_token, d.status lead, ${MINE(2)} mine FROM indeed_outbox o JOIN drivers d ON d.id = o.driver_id WHERE o.id = $1`, [id, lib.keyScope(req.key)])).rows[0];
    if (!m || !token || m.status !== 'sending' || m.claim_token !== token || !m.mine) return res.status(409).json({ error: 'This message is not yours to send any more', stop: true });
    if (db.LOST.includes(m.lead)) { await fail(id, `the lead is “${m.lead}” now`); return res.status(409).json({ error: `The lead is "${m.lead}" now`, stop: true }); }
    const r = await q(`UPDATE indeed_outbox SET pressed_at = now() WHERE id = $1 AND status = 'sending' AND claim_token = $2 RETURNING id`, [id, token]);
    if (!r.rows[0]) return res.status(409).json({ error: 'This message is not yours to send any more', stop: true });
    res.json({ ok: true });
  }));
  // Sent, not sent (with the reason), or nobody knows. Not sent goes back for another profile only when asked (retry).
  app.post('/api/ext/outbox/:id/done', needKey, wrap(async (req, res) => {
    const id = +req.params.id || 0; const b = req.body || {};
    const cur = (await q(`SELECT * FROM indeed_outbox WHERE id = $1`, [id])).rows[0];
    if (!cur) return res.json({ ok: true, gone: true });
    // only whoever took it may say how it went (an older extension has no code: then the same Chrome profile)
    if (b.token ? cur.claim_token !== String(b.token) : cur.safe_claim || cur.claimed_by !== req.key.name) return res.status(409).json({ error: 'Another Chrome profile has this message', stop: true });
    if (b.retry) { await q(`UPDATE indeed_outbox SET status = 'pending', claimed_by = NULL, claimed_at = NULL, claim_token = NULL WHERE id = $1 AND status = 'sending' AND pressed_at IS NULL`, [id]); return res.json({ ok: true }); }
    if (b.uncertain) { await unsure(id, b.error); return res.json({ ok: true }); }
    if (!b.ok) { await fail(id, b.error || 'Not sent'); return res.json({ ok: true }); }
    const m = (await q(`UPDATE indeed_outbox SET status = 'sent', done_at = now(), error = NULL WHERE id = $1 AND status IN ('sending', 'uncertain') RETURNING driver_id, text, created_by`, [id])).rows[0];
    if (m) await wasSent(id, m);
    res.json({ ok: true });
  }));
  async function wasSent(id, m) {
    const who = m.created_by ? (await q(`SELECT name FROM users WHERE id = $1`, [m.created_by])).rows[0] : null;
    await q(`INSERT INTO driver_events (driver_id, t, type, text, who, fp) VALUES ($1, now(), 'manual', $2, $3, $4) ON CONFLICT DO NOTHING`, [m.driver_id, `Indeed message after a missed call: ${m.text.slice(0, 300)}`, who ? who.name : 'website', 'outbox:' + id]).catch((e) => console.error('outbox event', e.message));
    await q(`UPDATE drivers SET last_contact_at = now(), updated_at = now() WHERE id = $1`, [m.driver_id]);
  }

  // ---------- on the website ----------
  // Send again (a failed one, or an uncertain one after looking at the chat), say it did go out, or stop one still waiting
  app.post('/api/indeed-outbox/:id', needUser, wrap(async (req, res) => {
    const m = (await q(`SELECT o.*, d.id did FROM indeed_outbox o JOIN drivers d ON d.id = o.driver_id WHERE o.id = $1`, [+req.params.id || 0])).rows[0];
    if (!m) return res.status(404).json({ error: 'Message not found' });
    const d = await lib.loadDriver(req, res, m.did); if (!d) return;
    const act = (req.body || {}).action;
    if (act === 'retry' && ['failed', 'uncertain'].includes(m.status)) await q(`UPDATE indeed_outbox SET status = 'pending', error = NULL, done_at = NULL, claimed_by = NULL, claimed_at = NULL, claim_token = NULL, pressed_at = NULL, created_at = now() WHERE id = $1 AND status IN ('failed', 'uncertain')`, [m.id]);
    else if (act === 'sent' && m.status === 'uncertain') { const x = (await q(`UPDATE indeed_outbox SET status = 'sent', error = NULL, done_at = now() WHERE id = $1 AND status = 'uncertain' RETURNING driver_id, text, created_by`, [m.id])).rows[0]; if (x) await wasSent(m.id, x); }
    else if (act === 'cancel' && m.status === 'pending') { if (!(await q(`UPDATE indeed_outbox SET status = 'failed', error = 'Stopped on the website', done_at = now() WHERE id = $1 AND status = 'pending' RETURNING id`, [m.id])).rows[0]) return res.status(409).json({ error: 'Too late to stop it: it is being sent right now' }); }
    else return res.status(400).json({ error: m.status === 'sending' ? 'It is being sent right now' : 'Nothing to do for this message' });
    res.json({ ok: true });
  }));
};
module.exports.afterCall = afterCall;
module.exports.ofDriver = ofDriver;
module.exports.textFor = textFor;
