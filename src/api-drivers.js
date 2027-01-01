// Leads: the list, one driver, notes and contact log, who owns a lead.
const db = require('./db');
const lib = require('./lib');
const share = require('./share');
const outbox = require('./indeed-outbox');
const { q } = db;
const { wrap, needUser, needAdmin, act, history, record, loadDriver, visSql, canSee, isDate, niceDate } = lib;

const CONTACT = { call: ['Talked', 'No answer', 'Left voicemail', 'Wrong number'], text: ['Sent'], email: ['Sent'] };
const CONTACT_WORD = { call: 'Call', text: 'Text', email: 'Email' };
const LOST_REASONS = ['Pay', 'Home time', 'Found another job', 'No response', 'Not qualified', 'Driving record', 'Failed background check', 'Failed drug test', 'Location', 'Equipment', 'Changed their mind', 'Other'];
// a person who sets one of these on the website must say why (the Chrome extension sets some of them itself)
const NEEDS_REASON = [...db.LOST.filter((s) => s !== 'Declined on Indeed'), 'Stalled'];

function toClient(d) {
  return { id: d.id, name: d.name, status: d.status, statusLocked: d.status_locked, phones: d.phones, emails: d.emails, location: d.location, zip: d.zip,
    mode: d.mode, source: d.source, sourceDetail: d.source_detail, job: d.job, account: d.account, accounts: (d.accounts && d.accounts.length ? d.accounts : d.account ? [d.account] : []), answers: d.answers, aiSummary: d.ai_summary, redFlags: d.red_flags, transcript: d.transcript,
    conversationUrl: d.conversation_url, lastMessage: d.last_message, profileSummary: d.profile_summary, lastActive: d.last_active, invitedAt: d.invited_at,
    lastContactAt: d.last_contact_at, followUp: d.follow_up || null, tags: d.tags, ownerId: d.owner_id, createdBy: d.created_by, lostReason: d.lost_reason, leadAt: d.lead_at,
    weeksOut: d.weeks_out === null || d.weeks_out === undefined ? null : +d.weeks_out, daysHome: d.days_home ?? null, cdlExpires: d.cdl_expires || null, medExpires: d.med_expires || null,
    outSince: d.out_since || null, leftOn: d.left_on || null, leftReason: d.left_reason || null,
    relayBefore: d.relay_before === undefined ? null : d.relay_before, callPrep: d.call_prep || null, callPrepAt: d.call_prep_at || null, amazonStep: d.amazon_step || null, amazonLog: d.amazon_log || {}, relayCompanyId: d.relay_company_id || null, relayLog: d.relay_log || [], lostNote: d.lost_note || null, stage: d.stage,
    expYears: d.exp_years === null || d.exp_years === undefined ? null : +d.exp_years, experience: d.experience, truckYear: d.truck_year, truckModel: d.truck_model, companyId: d.company_id,
    callback: d.callback_at ? { at: d.callback_at, said: d.callback_said, tz: d.callback_tz, by: d.callback_by, state: d.callback_state } : null,
    licenseState: d.license_state || null, hasSsn4: d.ssn4 !== undefined ? !!d.ssn4 : undefined, ssn4At: d.ssn4_at || null,
    createdAt: d.created_at, updatedAt: d.updated_at, noteCount: d.note_count !== undefined ? +d.note_count : undefined, lastNote: d.last_note };
}
const cleanPhones = (list) => [...new Set((list || []).map(db.digits).filter(Boolean))];
const cleanEmails = (list) => [...new Set((list || []).map((e) => String(e || '').trim().toLowerCase()).filter((e) => /^\S+@\S+\.\S+$/.test(e)))];
// Experience and an owner-operator's own truck, from the add-lead form or the details form. Returns { set, error }.
const MODES = ['Company drivers', 'Owner-operators'];
const fullDate = (v) => new Date(v + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
function profileFields(b) {
  const set = {};
  if (b.expYears !== undefined) {
    const s = String(b.expYears ?? '').trim();
    if (!s) set.exp_years = null;
    else { const n = Math.round(Number(s) * 2) / 2; if (!(n >= 0 && n <= 60)) return { error: 'Years of experience: a number from 0 to 60' }; set.exp_years = n; }
  }
  if (b.experience !== undefined) set.experience = String(b.experience || '').trim().slice(0, 1000) || null;
  if (b.truckYear !== undefined) {
    const s = String(b.truckYear ?? '').trim(); const max = new Date().getFullYear() + 1;
    if (!s) set.truck_year = null;
    else { const n = +s; if (!Number.isInteger(n) || n < 1980 || n > max) return { error: `Truck year: from 1980 to ${max}` }; set.truck_year = n; }
  }
  if (b.truckModel !== undefined) set.truck_model = String(b.truckModel || '').trim().slice(0, 80) || null;
  // working period: weeks on the road, then days at home
  if (b.weeksOut !== undefined) {
    const s = String(b.weeksOut ?? '').trim();
    if (!s) set.weeks_out = null; else { const n = Math.round(Number(s) * 2) / 2; if (!(n >= 0.5 && n <= 26)) return { error: 'Weeks out: from 0.5 to 26' }; set.weeks_out = n; }
  }
  if (b.daysHome !== undefined) {
    const s = String(b.daysHome ?? '').trim();
    if (!s) set.days_home = null; else { const n = +s; if (!Number.isInteger(n) || n < 0 || n > 60) return { error: 'Days home: a whole number from 0 to 60' }; set.days_home = n; }
  }
  if (b.relayBefore !== undefined) set.relay_before = b.relayBefore === 'yes' || b.relayBefore === true ? true : b.relayBefore === 'no' || b.relayBefore === false ? false : null;
  for (const [k, col, label] of [['cdlExpires', 'cdl_expires', 'CDL expiry'], ['medExpires', 'med_expires', 'Medical card expiry'], ['outSince', 'out_since', 'Out since']]) {
    if (b[k] === undefined) continue;
    const v = String(b[k] || '').trim();
    if (v && !isDate(v)) return { error: `${label}: not a valid date` };
    set[col] = v || null;
  }
  return { set };
}
async function companyOf(id) { return id ? (await q(`SELECT id, name FROM companies WHERE id = $1`, [+id || 0])).rows[0] || null : null; }
const personName = async (id) => { const r = await q(`SELECT name FROM users WHERE id = $1`, [id]); return r.rows[0] ? r.rows[0].name : 'someone'; };

module.exports = (app) => {
  // ---------- list ----------
  // other leads that may be this driver (o is the other lead, d this one): the same name, or a phone or email in common. Nobody
  // is joined by name on their own; a person compares, and "Not the same driver" takes the pair off (driver_apart).
  const MAYBE = `o.id <> d.id AND (o.name_key = d.name_key OR (o.phones && d.phones) OR (o.emails && d.emails)) AND NOT EXISTS (SELECT 1 FROM driver_apart x WHERE x.a = LEAST(o.id, d.id) AND x.b = GREATEST(o.id, d.id))`;
  const SAME_NAME = (head, more = '') => `${head} FROM drivers o WHERE ${MAYBE}${more})`;
  // one lead that holds two chats and two phone numbers: from before names were told apart, it may be two drivers
  const MIXED = `(cardinality(d.conv_ids) > 1 AND cardinality(d.phones) > 1 AND cardinality(d.accounts) <= 1 AND NOT EXISTS (SELECT 1 FROM driver_apart x WHERE x.a = d.id AND x.b = d.id))`;
  app.get('/api/drivers', needUser, wrap(async (req, res) => {
    const { q: text = '', status = '', account = '', mode = '', due = '', today: dueToday = '', overdue = '', exclude = '', cold = '', working = '', owner = '', source = '', company = '', stage = '', multi = '', sort = 'updated', limit = '100', offset = '0' } = req.query;
    const where = []; const params = [];
    const P = (v) => { params.push(v); return '$' + params.length; };
    const vis = visSql(req.user, params); if (vis) where.push(vis);
    if (account) where.push(`(d.account = ${P(account)} OR ${P(account)} = ANY(d.accounts))`);
    // in two or more Indeed accounts: the same person for sure (same phone, email or chat), or a lead with the same name in another account
    if (multi === '1') where.push(`(cardinality(d.accounts) > 1 OR ${MIXED} OR ${SAME_NAME('EXISTS (SELECT 1')})`);
    if (mode) where.push(`d.mode = ${P(mode)}`);
    if (source) where.push(`d.source = ${P(source)}`);
    if (company === 'none') where.push('d.company_id IS NULL'); else if (+company) where.push(`d.company_id = ${P(+company)}`);
    if (owner === 'none') where.push(lib.unownedSql());
    else if (owner === 'me') where.push(`d.owner_id = ${P(req.user.id)}`);
    else if (+owner) where.push(`d.owner_id = ${P(+owner)}`);
    if (String(text).trim()) {
      const t = String(text).trim(); const dg = t.replace(/\D/g, ''); const i = P('%' + t.toLowerCase() + '%');
      let s = `(lower(d.name) LIKE ${i} OR lower(coalesce(d.location,'')) LIKE ${i} OR lower(coalesce(d.experience,'') || ' ' || coalesce(d.truck_model,'')) LIKE ${i} OR lower(array_to_string(d.emails,' ')) LIKE ${i} OR lower(coalesce(d.ai_summary,'')) LIKE ${i} OR lower(coalesce(d.red_flags,'')) LIKE ${i} OR lower(d.answers::text) LIKE ${i} OR lower(array_to_string(d.tags,' ')) LIKE ${i} OR lower(coalesce(d.source_detail,'')) LIKE ${i} OR EXISTS (SELECT 1 FROM notes n WHERE n.driver_id = d.id AND lower(n.body) LIKE ${i})`;
      if (dg.length >= 3) s += ` OR array_to_string(d.phones,' ') LIKE ${P('%' + dg + '%')}`;
      where.push(s + ')');
    }
    const dayP = P(await lib.today()); // one parameter for today, used by every date check below
    const dueSql = `(NOT d.parked AND d.follow_up IS NOT NULL AND d.follow_up <= ${dayP}::date)`;
    // the work views: overdue = a follow-up date before today, or a call-back time missed by 30+ minutes;
    // due today = a follow-up date of today, or a call-back time today (and not overdue)
    // a closed lead's old follow-up is parked (db.js, drivers_park) and never counts here
    const cbOpen = `(NOT d.parked AND d.callback_state = 'due' AND d.callback_at IS NOT NULL)`;
    const overdueSql = `((NOT d.parked AND d.follow_up IS NOT NULL AND d.follow_up < ${dayP}::date) OR (${cbOpen} AND d.callback_at < now() - interval '30 minutes'))`;
    const todaySql = `(NOT ${overdueSql} AND ((NOT d.parked AND d.follow_up IS NOT NULL AND d.follow_up = ${dayP}::date) OR (${cbOpen} AND (d.callback_at AT TIME ZONE ${P(db.settings.tz)}::text)::date = ${dayP}::date)))`;
    const workSql = `(d.status = ANY(${P(db.ACTIVE)}::text[]))`; // in progress: someone should be working these
    const coldSql = `(${workSql} AND d.follow_up IS NULL AND d.updated_at < now() - make_interval(days => ${P(db.COLD_DAYS)}::int))`;
    const base = where.length ? 'WHERE ' + where.join(' AND ') : '';
    // the counts on the status strip follow search and the dropdown filters, not the strip itself
    const counts = await q(`SELECT d.status, count(*)::int n, count(*) FILTER (WHERE ${todaySql} OR ${overdueSql})::int due, count(*) FILTER (WHERE ${todaySql})::int today, count(*) FILTER (WHERE ${overdueSql})::int overdue, count(*) FILTER (WHERE ${coldSql})::int cold, count(*) FILTER (WHERE ${workSql})::int working FROM drivers d ${base} GROUP BY d.status`, params);
    const w = [...where]; const p2 = [...params];
    if (due === '1') w.push(`(${todaySql} OR ${overdueSql})`); // due today and overdue
    if (dueToday === '1') w.push(todaySql);
    if (overdue === '1') w.push(overdueSql);
    if (cold === '1') w.push(coldSql);
    if (working === '1') w.push(workSql);
    if (status) { p2.push(status); w.push(`d.status = $${p2.length}`); }
    const ex = String(exclude).split(',').map((x) => x.trim()).filter(Boolean); // stages left out (the default: Onboarding and Hired)
    if (ex.length && !status) { p2.push(ex); w.push(`d.status <> ALL($${p2.length}::text[])`); }
    // how many in each stage, with every other filter on. "attention" is there so that every parameter is used.
    const stages = await q(`SELECT x.stage, count(*)::int n, count(*) FILTER (WHERE x.attention)::int attention FROM (SELECT ${db.stageSql()} stage, (${todaySql} OR ${overdueSql} OR ${coldSql}) attention
      FROM drivers d ${w.length ? 'WHERE ' + w.join(' AND ') : ''}) x GROUP BY x.stage`, p2);
    if (db.STAGES.includes(stage)) w.push(`${db.stageSql()} = '${stage}'`); // one of five fixed words
    const sortSql = { assigned: 'coalesce(d.assigned_at, d.created_at) DESC', due: `${overdueSql} DESC, ${todaySql} DESC, coalesce(LEAST(d.follow_up::timestamptz, CASE WHEN ${cbOpen} THEN d.callback_at END), 'infinity') ASC, d.updated_at DESC`, updated: 'd.updated_at DESC', name: 'lower(d.name) ASC', followup: 'd.follow_up ASC NULLS LAST, d.updated_at DESC', created: 'd.created_at DESC' }[sort] || 'd.updated_at DESC';
    const seen = lib.seesAll(req.user) ? '' : ` AND (o.owner_id = ${+req.user.id} OR ${lib.unownedSql('o')})`; // only leads he may see are counted
    const rows = await q(`SELECT d.*, ${db.stageSql()} stage, count(*) OVER() total_n, ${dueSql} is_due, ${coldSql} is_cold, ${todaySql} is_today, ${overdueSql} is_overdue, (SELECT count(*) FROM notes n WHERE n.driver_id = d.id) note_count, (SELECT count(*)::int FROM activity a WHERE a.driver_id = d.id AND a.type = 'open') opens, ${SAME_NAME('(SELECT count(*)::int', seen)} same_name, ${MIXED} mixed,
        (SELECT ${lib.NOTE_TEXT} FROM notes n WHERE n.driver_id = d.id ORDER BY n.updated_at DESC LIMIT 1) last_note
      FROM drivers d ${w.length ? 'WHERE ' + w.join(' AND ') : ''} ORDER BY ${sortSql}, d.id LIMIT ${Math.min(500, Math.max(1, +limit || 100))} OFFSET ${Math.max(0, +offset || 0)}`, p2);
    const pv = []; const v2 = visSql(req.user, pv);
    const accounts = await q(`SELECT DISTINCT account FROM drivers d WHERE account IS NOT NULL ${v2 ? 'AND ' + v2 : ''} ORDER BY 1`, pv);
    // the Telegram group of each lead on this page: the bot is in it (on), not an admin, or was removed
    const tgOf = rows.rows.length ? Object.fromEntries((await q(`SELECT DISTINCT ON (driver_id) driver_id, active, bot_admin FROM tg_chats WHERE kind = 'dispatch' AND driver_id = ANY($1::int[]) ORDER BY driver_id, active DESC, linked_at DESC NULLS LAST`, [rows.rows.map((d) => d.id)])).rows.map((x) => [x.driver_id, !x.active ? 'removed' : x.bot_admin ? 'on' : 'noadmin'])) : {};
    res.json({ total: rows.rows[0] ? +rows.rows[0].total_n : 0, drivers: rows.rows.map((d) => ({ telegram: tgOf[d.id] || null, ...toClient(d), cold: d.is_cold, dueToday: d.is_today, overdue: d.is_overdue, opens: d.opens, sameName: d.same_name || 0, mixed: d.mixed })), counts: counts.rows, stages: Object.fromEntries(db.STAGES.map((k) => [k, (stages.rows.find((x) => x.stage === k) || { n: 0 }).n])), accounts: accounts.rows.map((r) => r.account) });
  }));

  // The numbers in the menu: new leads for this person, and for an admin the applicants who need something: an unread
  // message, or a finished test to review (each counted once). last, review and scored tell an open page that something came.
  app.get('/api/leads/new-count', needUser, wrap(async (req, res) => {
    const hire = req.user.role === 'admin' ? (await q(`WITH m AS (SELECT app_id, max(id) id FROM hire_msgs WHERE dir = 'in' AND read_at IS NULL GROUP BY app_id), r AS (SELECT id, ai IS NOT NULL scored FROM hire_apps WHERE status = 'Needs review' AND submitted_at IS NOT NULL)
      SELECT (SELECT count(*) FROM (SELECT app_id FROM m UNION SELECT id FROM r) x)::int n, (SELECT COALESCE(max(id), 0) FROM m)::int AS last, (SELECT count(*) FROM r)::int review, (SELECT count(*) FROM r WHERE scored)::int scored`)).rows[0] : null;
    res.json({ n: (await q(`SELECT count(*)::int n FROM drivers d WHERE d.owner_id = $1 AND ${db.stageSql()} = 'new'`, [req.user.id])).rows[0].n, ...(hire ? { hire } : {}) });
  }));

  // Who opened a lead, how many times (opening it again within 10 minutes counts once), and when
  app.get('/api/drivers/:id/opens', needUser, wrap(async (req, res) => {
    const d = await loadDriver(req, res); if (!d) return;
    const people = (await q(`SELECT u.id, u.name, u.role, count(*)::int times, min(a.at) first, max(a.at) last FROM activity a JOIN users u ON u.id = a.user_id
      WHERE a.driver_id = $1 AND a.type = 'open' GROUP BY u.id ORDER BY max(a.at) DESC`, [d.id])).rows;
    const recent = (await q(`SELECT a.at, u.name FROM activity a JOIN users u ON u.id = a.user_id WHERE a.driver_id = $1 AND a.type = 'open' ORDER BY a.at DESC LIMIT 30`, [d.id])).rows;
    res.json({ total: people.reduce((n, p) => n + p.times, 0), ownerId: d.owner_id, assignedAt: d.assigned_at, people, recent });
  }));

  // The call-back time: set or change it (a person), mark it done, or clear it
  app.post('/api/drivers/:id/callback', needUser, wrap(async (req, res) => {
    const d = await loadDriver(req, res); if (!d) return;
    const b = req.body || {}; const cb = require('./callback');
    if (b.done || b.clear) {
      if (!(await cb.done(db.pool, d.id, req.user.name, b.clear ? 'cleared' : 'marked done'))) return res.status(400).json({ error: 'There is no call-back waiting on this lead' });
      await act(req.user, 'note', d, b.clear ? 'Cleared the call-back' : 'Call-back done'); return res.json({ ok: true });
    }
    const t = new Date(b.at);
    if (isNaN(t) || t < Date.now() - 5 * 60000 || t > Date.now() + 60 * 86400000) return res.status(400).json({ error: 'Pick a time from now on, within two months' });
    await cb.set(db.pool, d, { at: t, said: b.said || null, tz: b.tz || null, by: req.user.name });
    await act(req.user, 'note', d, `Call back at ${cb.when(t, b.tz)}`);
    res.json({ ok: true });
  }));

  // ---------- one driver ----------
  // other leads that may be this driver, and whether this lead itself may be two drivers
  app.get('/api/drivers/:id/same-name', needUser, wrap(async (req, res) => {
    const d = await loadDriver(req, res); if (!d) return;
    const params = [d.id]; const vis = visSql(req.user, params, 'o'); // only leads this person may see
    const r = await q(`SELECT o.id, o.name, o.account, o.status, o.location, o.phones, (o.phones && d.phones OR o.emails && d.emails) sure FROM drivers d JOIN drivers o ON ${MAYBE} WHERE d.id = $1 ${vis ? 'AND ' + vis : ''} ORDER BY o.updated_at DESC LIMIT 10`, params);
    const mixed = (await q(`SELECT ${MIXED} m FROM drivers d WHERE d.id = $1`, [d.id])).rows[0].m;
    res.json({ leads: r.rows, mixed: mixed ? { chats: d.conv_ids.length, phones: d.phones } : null });
  }));
  // A person compared two leads: not the same driver. With no other lead: this one lead was checked, it is one driver.
  app.post('/api/drivers/:id/not-same', needUser, wrap(async (req, res) => {
    const d = await loadDriver(req, res); if (!d) return;
    const o = +(req.body || {}).otherId || d.id;
    if (o !== d.id && !(await q(`SELECT 1 FROM drivers WHERE id = $1`, [o])).rows[0]) return res.status(404).json({ error: 'Driver not found' });
    await q(`INSERT INTO driver_apart (a, b, by_id) VALUES (LEAST($1::int, $2::int), GREATEST($1::int, $2::int), $3) ON CONFLICT DO NOTHING`, [d.id, o, req.user.id]);
    await history(d.id, o === d.id ? 'Checked: this lead is one driver' : `Checked: not the same driver as lead ${o}`, req.user.name);
    res.json({ ok: true });
  }));
  app.get('/api/drivers/:id', needUser, wrap(async (req, res) => {
    const d = await loadDriver(req, res); if (!d) return;
    await q(`UPDATE notices SET seen_at = now() WHERE user_id = $1 AND driver_id = $2 AND seen_at IS NULL`, [req.user.id, d.id]); // opening the lead reads its notifications
    const notes = await q(`SELECT n.*, u.name author FROM notes n LEFT JOIN users u ON u.id = n.user_id WHERE n.driver_id = $1 ORDER BY n.created_at DESC`, [d.id]);
    const ev = await q(`SELECT t, type, text, who FROM driver_events WHERE driver_id = $1 ORDER BY t DESC LIMIT 200`, [d.id]);
    const ops = require('./api-ops');
    const opens = (await q(`SELECT count(*)::int n FROM activity WHERE driver_id = $1 AND type = 'open'`, [d.id])).rows[0].n;
    d.stage = (await q(`SELECT ${db.stageSql()} stage FROM drivers d WHERE d.id = $1`, [d.id])).rows[0].stage;
    res.json({ opens, driver: toClient(d),
      notes: notes.rows.map((n) => ({ id: n.id, body: n.body, kind: n.kind, outcome: n.outcome, author: n.author || (n.source ? 'Chrome extension (' + n.source.slice(4) + ')' : 'Unknown'), mine: n.user_id === req.user.id, fromExtension: !!n.source, createdAt: n.created_at, updatedAt: n.updated_at })),
      events: ev.rows, onboarding: await ops.onboardingOf(d.id), orientation: await require('./orientation').list(d.id), lostReasons: LOST_REASONS, needed: (await require('./needed').neededFor([d.id]))[d.id] || [], indeedMsgs: await outbox.ofDriver(d.id),
      indeedChat: !!(d.conversation_url && /[?&]conversationId=/.test(d.conversation_url)),
      reach: d.status === 'Onboarding' ? await require('./reach').scoreOne(d.id) : null,
      dropFlag: d.status === 'Onboarding' ? ((await q(`SELECT drop_flag FROM onb_cases WHERE driver_id = $1 AND drop_dismissed_at IS NULL`, [d.id])).rows[0] || {}).drop_flag || null : null,
      mvrNeeds: require('./tg/mvr').needs(await require('./tg/mvr').driver(d.id)) });
  }));

  // ---------- the MVR and the drug test: CDL state, ZIP, the last 4 of the SSN (a Pennsylvania MVR) ----------
  // Only the driver's recruiter and admins see or set the last 4; every look is in the driver's history.
  const mayMvr = (u, d) => u.role === 'admin' || (u.role !== 'dispatcher' && (d.owner_id === u.id || !d.owner_id));
  app.patch('/api/drivers/:id/mvr', needUser, wrap(async (req, res) => {
    const d = await lib.loadDriver(req, res); if (!d) return;
    const b = req.body || {}; const mvr = require('./tg/mvr');
    if (b.licenseState !== undefined && b.licenseState !== '' && !mvr.stateCode(b.licenseState)) return res.status(400).json({ error: 'Pick a US state, like PA' });
    if (b.zip !== undefined && b.zip !== '' && !/^\d{5}$/.test(String(b.zip).trim())) return res.status(400).json({ error: 'A ZIP code is 5 digits' });
    if (b.ssn4 !== undefined && b.ssn4 !== '' && !/^\d{4}$/.test(String(b.ssn4))) return res.status(400).json({ error: 'Only the last 4 digits' });
    if (b.ssn4 !== undefined && !mayMvr(req.user, d)) return res.status(403).json({ error: 'Only the driver\'s recruiter or an admin' });
    if (b.licenseState === '') await q(`UPDATE drivers SET license_state = NULL WHERE id = $1`, [d.id]);
    if (b.zip === '') await q(`UPDATE drivers SET zip = NULL WHERE id = $1`, [d.id]);
    if (b.ssn4 === '') { await q(`UPDATE drivers SET ssn4 = NULL, ssn4_at = NULL WHERE id = $1`, [d.id]); await lib.history(d.id, 'Last 4 of SSN deleted', req.user.name, 'web'); }
    if (b.licenseState || b.zip || b.ssn4) await db.markWorked(db.pool, d.id, req.user.id);
    await mvr.setFacts(d.id, { state: b.licenseState || undefined, zip: b.zip ? String(b.zip).trim() : undefined, ssn4: b.ssn4 || undefined }, req.user.name, { quiet: true });
    await q(`UPDATE drivers SET updated_at = now() WHERE id = $1`, [d.id]);
    res.json({ ok: true, needs: mvr.needs(await mvr.driver(d.id)) });
  }));
  app.get('/api/drivers/:id/ssn4', needUser, wrap(async (req, res) => {
    const d = await lib.loadDriver(req, res); if (!d) return;
    if (!mayMvr(req.user, d)) return res.status(403).json({ error: 'Only the driver\'s recruiter or an admin' });
    if (!d.ssn4) return res.status(404).json({ error: 'Not given yet' });
    await lib.history(d.id, `${req.user.name} looked at the last 4 of SSN`, req.user.name, 'web');
    res.set('Cache-Control', 'no-store').json({ ssn4: d.ssn4 });
  }));
  app.post('/api/drivers/:id/ssn4-link', needUser, wrap(async (req, res) => {
    const d = await lib.loadDriver(req, res); if (!d) return;
    if (!mayMvr(req.user, d)) return res.status(403).json({ error: 'Only the driver\'s recruiter or an admin' });
    const url = await require('./tg/mvr').privateLink(d.id);
    if (!url) return res.status(409).json({ error: 'The Telegram bot is not running' });
    res.json({ url, text: `For your MVR (Pennsylvania) we need the last 4 digits of your Social Security number. Please send them privately to our bot here: ${url}` });
  }));

  // Add a lead by hand. The source is required, and someone already in the list is not added twice.
  app.post('/api/drivers', needUser, wrap(async (req, res) => {
    const b = req.body || {}; const name = String(b.name || '').trim().slice(0, 120);
    if (!name) return res.status(400).json({ error: 'Name is required' });
    const source = String(b.source || '').trim();
    if (!db.settings.sources.includes(source)) return res.status(400).json({ error: 'Choose where this lead came from' });
    if (b.followUp && !isDate(b.followUp)) return res.status(400).json({ error: 'The follow-up date is not a valid date' });
    const phones = cleanPhones([b.phone]); const emails = cleanEmails([b.email]);
    if (String(b.phone || '').trim() && !phones.length) return res.status(400).json({ error: 'The phone number needs 10 digits' });
    if (String(b.email || '').trim() && !emails.length) return res.status(400).json({ error: 'That email address does not look right' });
    // someone with the same phone or email is the same person; the same name alone may be a coincidence
    const strong = phones.length || emails.length ? (await q(`SELECT id, name, status, owner_id FROM drivers WHERE phones && $1::text[] OR emails && $2::text[] ORDER BY updated_at DESC LIMIT 5`, [phones, emails])).rows : [];
    const weak = strong.length || b.force ? [] : (await q(`SELECT id, name, status, owner_id FROM drivers WHERE name_key = $1 ORDER BY updated_at DESC LIMIT 5`, [db.keyOf(name)])).rows;
    if (strong.length || weak.length) {
      const people = Object.fromEntries((await q(`SELECT id, name FROM users`)).rows.map((u) => [u.id, u.name]));
      return res.status(409).json({ error: strong.length ? 'This person is already in the list' : 'Someone with this name is already in the list', canForce: !strong.length,
        duplicates: (strong.length ? strong : weak).map((x) => ({ id: canSee(req.user, x) ? x.id : null, name: x.name, status: x.status, owner: x.owner_id ? people[x.owner_id] || null : null })) });
    }
    const status = db.ORDER.includes(b.status) ? b.status : 'Interested';
    let ownerId = req.user.id; // a recruiter keeps the leads they find themselves
    if (req.user.role === 'admin' && b.ownerId !== undefined) ownerId = b.ownerId === 'share' ? await share.pick(db.pool, { anyone: true }) : b.ownerId ? +b.ownerId : null;
    if (ownerId && !(await q(`SELECT 1 FROM users WHERE id = $1 AND active`, [ownerId])).rows[0]) return res.status(400).json({ error: 'That person cannot take leads' });
    const mode = MODES.includes(b.mode) ? b.mode : null;
    const pf = profileFields(b); if (pf.error) return res.status(400).json({ error: pf.error });
    if (mode !== 'Owner-operators') { pf.set.truck_year = null; pf.set.truck_model = null; } // only owner-operators bring a truck
    const co = b.companyId ? await companyOf(b.companyId) : null;
    if (b.companyId && !co) return res.status(400).json({ error: 'That company is not in the list' });
    const r = await q(`INSERT INTO drivers (name, name_key, phones, emails, location, zip, mode, source, source_detail, status, status_locked, status_at, owner_id, created_by, assigned_at, follow_up, lead_at,
        exp_years, experience, truck_year, truck_model, company_id, weeks_out, days_home)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$13,$14,now(),$10::int,$11,CASE WHEN $10::int IS NULL THEN NULL ELSE now() END,$12::date,now(),$15,$16,$17,$18,$19,$20,$21) RETURNING *`,
      [name, db.keyOf(name), phones, emails, String(b.location || '').trim() || null, String(b.zip || '').trim().slice(0, 10) || null, mode, source, String(b.sourceDetail || '').trim().slice(0, 200) || null, ownerId, req.user.id, b.followUp || null, status,
        db.LOCKING.includes(status), pf.set.exp_years ?? null, pf.set.experience ?? null, pf.set.truck_year ?? null, pf.set.truck_model ?? null, co ? co.id : null, pf.set.weeks_out ?? null, pf.set.days_home ?? null]); // the starting status is a first guess: if the same person also chats on Indeed, the extension may move them forward
    const d = r.rows[0];
    if (pf.set.relay_before !== undefined && pf.set.relay_before !== null) await q(`UPDATE drivers SET relay_before = $2 WHERE id = $1`, [d.id, pf.set.relay_before]);
    await db.statusChanged(db.pool, { id: d.id, status: null }, status, { userId: req.user.id });
    await record(req, 'lead_add', d, `Added the lead (${source}${b.sourceDetail ? ': ' + String(b.sourceDetail).trim().slice(0, 80) : ''})`);
    const note = String(b.note || '').trim();
    if (note) { await db.markWorked(db.pool, d.id, req.user.id); await q(`INSERT INTO notes (driver_id, user_id, body) VALUES ($1, $2, $3)`, [d.id, req.user.id, note.slice(0, 5000)]); await act(req.user, 'note', d, note.slice(0, 140)); }
    if (d.owner_id && d.owner_id !== req.user.id) await db.notify(db.pool, d.owner_id, 'lead_new', `New lead for you: ${d.name} (${source}), added by ${req.user.name}`, `#/driver/${d.id}`, { driverId: d.id });
    res.json({ id: d.id });
  }));

  // Sharing leads evenly: who is in line, and handing out the leads nobody has (admin).
  app.get('/api/share', needUser, needAdmin, wrap(async (req, res) => {
    const people = (await share.standings()).sort(share.order);
    const waiting = (await q(`SELECT count(*)::int n FROM drivers d WHERE ${lib.unownedSql('d')} AND d.status <> 'Hired' AND NOT (d.status = ANY($1::text[]))`, [db.LOST])).rows[0].n;
    res.json({ ...share.cfg(), next: await share.pick(), people, waiting, onlineMin: share.ONLINE_MIN });
  }));
  app.post('/api/share/now', needUser, needAdmin, wrap(async (req, res) => {
    const c = await db.pool.connect(); const given = {}; const done = [];
    try {
      await c.query('BEGIN');
      const rows = (await c.query(`SELECT d.id FROM drivers d WHERE ${lib.unownedSql('d')} AND d.status <> 'Hired' AND NOT (d.status = ANY($1::text[])) ORDER BY d.created_at FOR UPDATE`, [db.LOST])).rows;
      for (const r of rows) {
        const to = await share.pick(c, { anyone: true }); if (!to) break;
        await c.query(`UPDATE drivers SET owner_id = $2, assigned_at = now() WHERE id = $1`, [r.id, to]);
        given[to] = (given[to] || 0) + 1; done.push([r.id, to]);
      }
      await c.query('COMMIT');
    } catch (e) { await c.query('ROLLBACK'); throw e; } finally { c.release(); }
    const names = Object.fromEntries((await q(`SELECT id, name FROM users WHERE id = ANY($1::int[])`, [Object.keys(given).map(Number)])).rows.map((x) => [x.id, x.name]));
    for (const [id, to] of done) await history(id, `Assigned to ${names[to]} (leads shared evenly)`, req.user.name);
    for (const [to, k] of Object.entries(given)) await db.notify(db.pool, +to, 'lead_new', `${req.user.name} shared ${k === 1 ? 'a lead' : `${k} leads`} with you`, '#/leads?owner=me&stage=new');
    const n = done.length;
    if (n) await act(req.user, 'assign', null, `Shared ${n} unassigned lead${n > 1 ? 's' : ''} evenly: ${Object.entries(given).map(([id, k]) => `${names[id]} ${k}`).join(', ')}`);
    res.json({ ok: true, shared: n, given: Object.entries(given).map(([id, k]) => ({ id: +id, name: names[id], n: k })) });
  }));

  // Give several leads to one recruiter at once.
  app.post('/api/drivers/assign', needUser, needAdmin, wrap(async (req, res) => {
    const ids = [...new Set((Array.isArray((req.body || {}).ids) ? req.body.ids : []).map((x) => +x).filter(Boolean))].slice(0, 2000);
    const ownerId = (req.body || {}).ownerId ? +req.body.ownerId : null;
    if (!ids.length) return res.status(400).json({ error: 'Select at least one lead' });
    if (ownerId && !(await q(`SELECT 1 FROM users WHERE id = $1 AND active`, [ownerId])).rows[0]) return res.status(400).json({ error: 'That person cannot take leads' });
    const who = ownerId ? await personName(ownerId) : null;
    const r = await q(`UPDATE drivers SET owner_id = $2::int, assigned_at = CASE WHEN $2::int IS NULL THEN NULL ELSE now() END WHERE id = ANY($1::int[]) AND owner_id IS DISTINCT FROM $2::int RETURNING id`, [ids, ownerId]);
    const text = who ? `Assigned to ${who}` : 'Set to no recruiter';
    for (const row of r.rows) await history(row.id, text, req.user.name);
    if (ownerId && ownerId !== req.user.id && r.rows.length) await db.notify(db.pool, ownerId, 'lead_new', r.rows.length === 1 ? `${req.user.name} gave you a lead` : `${req.user.name} gave you ${r.rows.length} leads`, r.rows.length === 1 ? `#/driver/${r.rows[0].id}` : '#/leads?owner=me&stage=new', r.rows.length === 1 ? { driverId: r.rows[0].id } : {});
    if (r.rows.length) await act(req.user, 'assign', null, who ? `Assigned ${r.rows.length} lead${r.rows.length > 1 ? 's' : ''} to ${who}` : `Removed the recruiter from ${r.rows.length} lead${r.rows.length > 1 ? 's' : ''}`);
    res.json({ ok: true, changed: r.rows.length });
  }));

  app.patch('/api/drivers/:id', needUser, wrap(async (req, res) => {
    const cur = await loadDriver(req, res); if (!cur) return;
    const id = cur.id; const b = req.body || {}; const u = req.user;
    const set = {}; const log = []; // log: [type, text]
    let newStatus = null;
    if (b.status !== undefined && db.ORDER.includes(b.status) && b.status !== cur.status) { newStatus = b.status; set.status = b.status; set.status_locked = true; set.status_at = new Date().toISOString(); log.push(['status', `Status: ${cur.status} to ${b.status}`]); }
    if (b.statusLocked === false) set.status_locked = false;
    if (b.working === true) { set.worked_at = new Date().toISOString(); log.push(['work', 'Moved to In process']); }
    if (b.followUp !== undefined && (b.followUp || null) !== (cur.follow_up || null)) {
      if (b.followUp && !isDate(b.followUp)) return res.status(400).json({ error: 'The follow-up date is not a valid date' });
      set.follow_up = b.followUp || null; log.push(['followup', b.followUp ? `Follow-up set for ${niceDate(b.followUp)}` : 'Follow-up cleared']);
    }
    if (Array.isArray(b.tags)) set.tags = [...new Set(b.tags.map((t) => String(t).trim().slice(0, 40)).filter(Boolean))].slice(0, 20);
    let edited = false;
    for (const [k, col] of [['name', 'name'], ['location', 'location'], ['zip', 'zip'], ['aiSummary', 'ai_summary'], ['redFlags', 'red_flags'], ['sourceDetail', 'source_detail']]) {
      if (b[k] !== undefined) { const v = String(b[k]).trim() || null; if (v !== cur[col]) { set[col] = v; edited = true; } }
    }
    if (set.name === null) delete set.name; if (set.name) set.name_key = db.keyOf(set.name);
    if (b.mode !== undefined) { const v = MODES.includes(b.mode) ? b.mode : null; if (v !== cur.mode) { set.mode = v; log.push(['edit', `Driver type: ${v ? v.replace(/s$/, '') : 'not set'}`]); } }
    {
      const pf = profileFields(b); if (pf.error) return res.status(400).json({ error: pf.error });
      const SAY = { cdl_expires: 'CDL expires', med_expires: 'Medical card expires', out_since: 'Out on the road since' };
      for (const [col, v] of Object.entries(pf.set)) {
        if (String(v ?? '') === String(cur[col] ?? '')) continue;
        set[col] = v;
        if (col === 'relay_before') log.push(['edit', `Ran Amazon Relay before: ${v === true ? 'yes' : v === false ? 'no' : 'not known'}`]);
        else if (SAY[col]) log.push(['edit', v ? `${SAY[col]} ${fullDate(v)}` : `${SAY[col]}: cleared`]); else edited = true;
      }
    }
    // a hired driver who left: no longer an active driver, and a fleet truck is freed
    if (b.leftOn !== undefined) {
      const v = String(b.leftOn || '').trim() || null;
      if (v && !isDate(v)) return res.status(400).json({ error: 'The date they left is not a valid date' });
      if (v && cur.status !== 'Hired') return res.status(400).json({ error: 'Only a hired driver can be marked as left' });
      if (v !== (cur.left_on || null)) {
        set.left_on = v; set.left_reason = v ? String(b.leftReason || '').trim().slice(0, 200) || null : null;
        log.push(['edit', v ? `Left the company on ${niceDate(v)}${set.left_reason ? `: ${set.left_reason}` : ''}` : 'Active driver again']);
        if (v) await q(`UPDATE home_time SET status = 'cancelled', updated_at = now() WHERE driver_id = $1 AND status IN ('planned', 'home')`, [id]); // nobody asks him when he comes back
        if (v) { const t = (await q(`SELECT unit FROM trucks WHERE driver_id = $1`, [id])).rows[0]; if (t) { await db.releaseTruck(db.pool, id); log.push(['truck', `Truck ${t.unit} released`]); } }
      }
    }
    // the company the driver works for. A driver in one of the fleet's trucks belongs to that truck's company.
    if (b.companyId !== undefined) {
      const to = b.companyId ? +b.companyId : null;
      if (to !== cur.company_id) {
        const co = to ? await companyOf(to) : null;
        if (to && !co) return res.status(400).json({ error: 'That company is not in the list' });
        const t = (await q(`SELECT t.unit, t.company_id, c.name FROM trucks t LEFT JOIN companies c ON c.id = t.company_id WHERE t.driver_id = $1`, [id])).rows[0];
        if (t && t.company_id && t.company_id !== to) return res.status(400).json({ error: `This driver has truck ${t.unit}, which belongs to ${t.name}. Pick a truck of the other company first, or release the truck.` });
        set.company_id = to; log.push(['edit', co ? `Company: ${co.name}` : 'Company removed']);
      }
    }
    if (b.source && b.source !== cur.source) {
      if (!db.settings.sources.includes(b.source)) return res.status(400).json({ error: 'Choose a source from the list' });
      set.source = b.source; log.push(['edit', `Source changed to ${b.source}`]);
    }
    if (Array.isArray(b.phones)) { const v = cleanPhones(b.phones); if (v.join() !== cur.phones.join()) { set.phones = v; edited = true; } }
    if (Array.isArray(b.emails)) { const v = cleanEmails(b.emails); if (v.join() !== cur.emails.join()) { set.emails = v; edited = true; } }
    if (b.answers && typeof b.answers === 'object') set.answers = JSON.stringify(b.answers);
    { // remembered as corrected by a person, so the next news from the extension does not undo it
      const old = cur.hand || {}, was = cur.answers || {}, f = new Set(old.fields || []); let gone = old.gone || [];
      for (const col of ['location', 'zip', 'mode', 'ai_summary', 'red_flags']) if (col in set) f.add(col);
      if (set.answers !== undefined) for (const k of new Set([...Object.keys(was), ...Object.keys(b.answers)])) if (JSON.stringify(was[k]) !== JSON.stringify(b.answers[k])) f.add('answers.' + k);
      for (const k of ['phones', 'emails']) if (set[k]) gone = [...new Set([...gone, ...cur[k].filter((x) => !set[k].includes(x))])].filter((x) => !set[k].includes(x));
      const now = { fields: [...f].sort(), gone: gone.slice(-40) };
      if (JSON.stringify(now) !== JSON.stringify({ fields: old.fields || [], gone: old.gone || [] })) set.hand = JSON.stringify(now);
    }
    if (b.lostReason !== undefined) { const v = LOST_REASONS.includes(b.lostReason) ? b.lostReason : null; if (v !== cur.lost_reason) { set.lost_reason = v; if (v) log.push(['edit', `Reason: ${v}`]); } }
    if (b.lostNote !== undefined) { const v = String(b.lostNote || '').trim().slice(0, 500) || null; if (v !== cur.lost_note) { set.lost_note = v; if (v) log.push(['edit', `Why: ${v}`]); } }
    // setting a lost status on the website needs a reason; "Other" also needs a few words
    if (newStatus && NEEDS_REASON.includes(newStatus)) {
      const why = set.lost_reason !== undefined ? set.lost_reason : cur.lost_reason; const words = set.lost_note !== undefined ? set.lost_note : cur.lost_note;
      if (!why) return res.status(400).json({ error: `Choose why this lead is ${newStatus === 'Stalled' ? 'stalled' : 'lost'}`, needsReason: true });
      if (why === 'Other' && !words) return res.status(400).json({ error: 'Write a few words on the reason', needsReason: true });
    }
    // Amazon Relay steps, set by hand (any step, so a mistake can be put right)
    let amazonSet = null;
    if (b.amazonStep !== undefined) {
      const k = b.amazonStep || null;
      if (k && db.amazonIdx(k) < 0) return res.status(400).json({ error: 'Unknown Amazon step' });
      if (k !== cur.amazon_step) {
        amazonSet = k; set.amazon_step = k;
        const step = db.AMAZON.find((x) => x.key === k);
        log.push(['edit', k ? `Amazon: ${step.long}` : 'Amazon steps cleared']);
        // the Relay statuses follow: invite sent, then signed up
        const at = db.ROUTE.indexOf(newStatus || cur.status);
        if (k && at >= 0 && at < db.ROUTE.indexOf('Signed up on Relay')) {
          const want = db.amazonIdx(k) >= db.amazonIdx('profile') ? 'Signed up on Relay' : 'Relay invite sent';
          if (db.ROUTE.indexOf(want) > at) { newStatus = want; set.status = want; set.status_locked = true; set.status_at = new Date().toISOString(); log.push(['status', `Status: ${cur.status} → ${want}`]); }
        }
      }
    }
    // the company whose Relay account he is under. Until Amazon verified him a change corrects the pick; after that it is a move
    // to another company's account, and the earlier one is kept (a pick changed within 10 minutes is a slip, not a move).
    if (b.relayCompanyId !== undefined) {
      const to = b.relayCompanyId ? +b.relayCompanyId : null;
      if (to !== (cur.relay_company_id || null)) {
        const co = to ? await companyOf(to) : null;
        if (to && !co) return res.status(400).json({ error: 'That company is not in the list' });
        const was = Array.isArray(cur.relay_log) ? cur.relay_log : []; const last = was[was.length - 1];
        const verified = (set.amazon_step !== undefined ? set.amazon_step : cur.amazon_step) === 'verified';
        const move = !!(co && last && verified && Date.now() - new Date(last.at) > 10 * 60000);
        const next = move || !last ? [...was] : was.slice(0, -1);
        const before = next[next.length - 1];
        if (co && !(before && before.id === co.id)) next.push({ id: co.id, name: co.name, at: new Date().toISOString(), by: u.name });
        set.relay_company_id = to; set.relay_log = JSON.stringify(next.slice(-20));
        log.push(['edit', !co ? 'Amazon Relay account: company cleared' : move ? `Amazon Relay account moved from ${last.name} to ${co.name}` : `Amazon Relay account under ${co.name}`]);
      }
    }
    if (edited) log.push(['edit', 'Edited contact details']);
    // who owns the lead: only an admin changes it (new leads are shared evenly)
    if (b.ownerId !== undefined) {
      const to = b.ownerId ? +b.ownerId : null;
      if (to !== cur.owner_id) {
        if (u.role !== 'admin') return res.status(403).json({ error: 'Only an admin can change the recruiter on a lead' });
        if (to && !(await q(`SELECT 1 FROM users WHERE id = $1 AND active`, [to])).rows[0]) return res.status(400).json({ error: 'That person cannot take leads' });
        set.owner_id = to; set.assigned_at = to ? new Date().toISOString() : null;
        log.push(['assign', to === u.id ? 'Took the lead' : to === null ? (cur.owner_id === u.id ? 'Released the lead' : 'Set to no recruiter') : `Assigned to ${await personName(to)}`]);
      }
    }
    if (!Object.keys(set).length) return res.json({ ok: true });
    const cols = Object.keys(set);
    const ownerOnly = cols.every((c) => c === 'owner_id' || c === 'assigned_at'); // handing a lead over is not work on the lead
    await q(`UPDATE drivers SET ${cols.map((k, i) => `${k} = $${i + 2}`).join(', ')}${ownerOnly ? '' : ', updated_at = now(), web_updated_at = now()'} WHERE id = $1`, [id, ...cols.map((k) => set[k])]);
    if (amazonSet) await q(`UPDATE drivers SET amazon_log = amazon_log || jsonb_build_object($2::text, now()) WHERE id = $1`, [id, amazonSet]);
    if (newStatus) for (const text of await db.statusChanged(db.pool, cur, newStatus, { userId: u.id })) log.push(['truck', text]);
    if (b.amazonStep !== undefined) await db.syncAuto(db.pool, id, u.id); // "Amazon Relay verified" on the checklist
    // information filled in or the lead moved on by its recruiter = in process
    if (set.owner_id === undefined && b.working !== true && (newStatus || set.answers !== undefined || log.some(([type]) => type === 'edit'))) await db.markWorked(db.pool, id, u.id);
    const named = { id, name: set.name || cur.name };
    for (const [type, text] of log) await record(req, type, named, text);
    {
      const link = `#/driver/${id}`; const nm = set.name || cur.name;
      if (set.owner_id !== undefined) {
        if (set.owner_id && set.owner_id !== u.id) await db.notify(db.pool, set.owner_id, 'lead_new', `${u.name} gave you the lead ${nm}`, link, { driverId: id });
        if (cur.owner_id && cur.owner_id !== u.id && cur.owner_id !== set.owner_id) await db.notify(db.pool, cur.owner_id, 'lead_moved', `${nm} was given to ${set.owner_id ? await personName(set.owner_id) : 'nobody for now'}`, null);
      }
      const owner = set.owner_id !== undefined ? set.owner_id : cur.owner_id;
      const told = log.filter(([type]) => ['status', 'followup', 'truck'].includes(type)).map(([, text]) => text);
      if (owner && owner !== u.id && told.length && set.owner_id === undefined) await db.notify(db.pool, owner, 'lead_update', `${u.name} changed ${nm}: ${told.join('; ')}`, link, { driverId: id, merge: true });
    }
    await require('./needed').check(id).catch((e) => console.error('needed', e.message)); // verified on Amazon: what is still missing
    res.json({ ok: true });
  }));

  app.delete('/api/drivers/:id', needUser, needAdmin, wrap(async (req, res) => {
    const d = await loadDriver(req, res); if (!d) return;
    await q(`DELETE FROM drivers WHERE id = $1`, [d.id]);
    await act(req.user, 'delete', { name: d.name }, 'Deleted this driver and their notes');
    res.json({ ok: true });
  }));

  // ---------- notes and the contact log ----------
  const touch = (id, contact) => q(`UPDATE drivers SET updated_at = now(), web_updated_at = now()${contact ? ', last_contact_at = now()' : ''} WHERE id = $1`, [id]);
  app.post('/api/drivers/:id/notes', needUser, wrap(async (req, res) => {
    const d = await loadDriver(req, res); if (!d) return;
    const b = req.body || {}; const body = String(b.body || '').trim().slice(0, 5000);
    const kind = CONTACT[b.kind] ? b.kind : null;
    const outcome = kind ? (CONTACT[kind].includes(b.outcome) ? b.outcome : CONTACT[kind][0]) : null;
    if (!kind && !body) return res.status(400).json({ error: 'Write something first' });
    // talking to a driver always leaves a note behind: what they said, what was agreed, what comes next
    const coach = require('./api-coach');
    if (kind === 'call' && outcome === 'Talked' && body.length < coach.TALK_MIN) return res.status(400).json({ error: 'Write what you talked about first (what he said, what you agreed, what comes next), then log the call', needNote: true });
    const r = await q(`INSERT INTO notes (driver_id, user_id, body, kind, outcome) VALUES ($1, $2, $3, $4, $5) RETURNING id`, [d.id, req.user.id, body, kind, outcome]);
    await touch(d.id, !!kind);
    if (!kind || outcome === 'Talked') await db.markWorked(db.pool, d.id, req.user.id); // no answer, voicemail or a text sent: still new
    if (kind === 'call') await require('./callback').onCall(db.pool, d.id, req.user.name, outcome === 'Talked');
    // a follow-up that was due is dealt with: talked, it is done; not reached, it comes back tomorrow
    if (kind) await q(`UPDATE drivers SET follow_up = CASE WHEN $2 THEN NULL ELSE (now() AT TIME ZONE $3)::date + 1 END WHERE id = $1 AND follow_up <= (now() AT TIME ZONE $3)::date AND coalesce(callback_state, '') <> 'due' AND NOT parked`, [d.id, outcome === 'Talked', db.settings.tz]);
    await coach.callLogged(req.user.id, d.id);
    if (kind) await act(req.user, 'contact', d, `${CONTACT_WORD[kind]}, ${outcome.toLowerCase()}${body ? ': ' + body.slice(0, 140) : ''}`);
    else await act(req.user, 'note', d, body.slice(0, 140));
    if (d.owner_id && d.owner_id !== req.user.id) await db.notify(db.pool, d.owner_id, 'note', `${req.user.name} on ${d.name}: ${kind ? CONTACT_WORD[kind] + ', ' + outcome.toLowerCase() + (body ? ' - ' : '') : ''}${body.slice(0, 160)}`, `#/driver/${d.id}`, { driverId: d.id });
    // a missed call on a lead with an Indeed chat: the Chrome extension sends "I just tried to call you" there
    const indeed = kind === 'call' && b.indeed !== false ? await outbox.afterCall(d, req.user, outcome, r.rows[0].id).catch((e) => ({ skip: e.message })) : null;
    res.json({ id: r.rows[0].id, indeed });
  }));
  async function ownNote(req, res) {
    const n = (await q(`SELECT * FROM notes WHERE id = $1`, [+req.params.id || 0])).rows[0];
    if (!n) { res.status(404).json({ error: 'Note not found' }); return null; }
    if (n.user_id !== req.user.id && req.user.role !== 'admin') { res.status(403).json({ error: 'You can only change your own notes' }); return null; }
    return n;
  }
  app.patch('/api/notes/:id', needUser, wrap(async (req, res) => {
    const n = await ownNote(req, res); if (!n) return;
    const body = String((req.body || {}).body || '').trim(); if (!body && !n.kind) return res.status(400).json({ error: 'A note cannot be empty. Delete it instead.' });
    await q(`UPDATE notes SET body = $2, updated_at = now() WHERE id = $1`, [n.id, body.slice(0, 5000)]); await touch(n.driver_id);
    const d = (await q(`SELECT id, name FROM drivers WHERE id = $1`, [n.driver_id])).rows[0];
    await act(req.user, 'note_edit', d, 'Edited a note');
    res.json({ ok: true });
  }));
  app.delete('/api/notes/:id', needUser, wrap(async (req, res) => {
    const n = await ownNote(req, res); if (!n) return;
    await q(`DELETE FROM notes WHERE id = $1`, [n.id]); await touch(n.driver_id);
    const d = (await q(`SELECT id, name FROM drivers WHERE id = $1`, [n.driver_id])).rows[0];
    await act(req.user, 'note_delete', d, n.kind ? 'Deleted a contact log entry' : 'Deleted a note');
    res.json({ ok: true });
  }));
};
module.exports.toClient = toClient;
module.exports.LOST_REASONS = LOST_REASONS;
