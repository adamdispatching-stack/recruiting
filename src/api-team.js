// Activity tracking, the Team pages, and the dashboard.
const db = require('./db');
const challenge = require('./challenge');
const idle = require('./idle');
const fb = require('./api-fb');
const lib = require('./lib');
const hours = require('./api-hours');
const { q } = db;
const { wrap, needUser, needAdmin, act, range } = lib;

const BEAT = 30; // seconds between the website's "I'm here" signals
const ENGAGED = ['Interested', 'Email collected', 'Relay invite sent', 'Signed up on Relay', 'Onboarding', 'Hired'];

// One row of numbers per person for a stretch of time. Effort (time, clicks, notes, calls) and results
// (their leads that moved to onboarding or got hired) are kept apart on purpose.
async function teamStats(r, userId = null) {
  const res = await q(`
    SELECT u.id, u.name, u.email, u.role, u.active, u.created_at, u.last_seen_at, u.last_visible_at, u.last_active_at,
      h.active_seconds, h.open_seconds, h.clicks, h.views, h.first_at, h.last_at, h.days_active,
      a.opened, a.notes, a.contacts, a.calls, a.added, a.followups, a.checks,
      f.forward, w.onboarded, w.hired, o.owned, o.due, o.cold, o.received, l.logins
    FROM users u
    LEFT JOIN LATERAL (SELECT COALESCE(sum(active_seconds), 0)::int active_seconds, COALESCE(sum(open_seconds), 0)::int open_seconds, COALESCE(sum(clicks), 0)::int clicks,
        COALESCE(sum(views), 0)::int views, min(first_at) first_at, max(last_at) last_at, count(DISTINCT (hour AT TIME ZONE $3)::date)::int days_active
      FROM activity_hours WHERE user_id = u.id AND hour >= $1 AND hour < $2) h ON TRUE
    LEFT JOIN LATERAL (SELECT count(DISTINCT driver_id) FILTER (WHERE type = 'open')::int opened, count(*) FILTER (WHERE type = 'note')::int notes,
        count(*) FILTER (WHERE type = 'contact')::int contacts, count(*) FILTER (WHERE type = 'contact' AND detail LIKE 'Call%')::int calls,
        count(*) FILTER (WHERE type = 'lead_add')::int added, count(*) FILTER (WHERE type = 'followup')::int followups, count(*) FILTER (WHERE type = 'check')::int checks
      FROM activity WHERE user_id = u.id AND at >= $1 AND at < $2) a ON TRUE
    LEFT JOIN LATERAL (SELECT count(*) FILTER (WHERE array_position($4::text[], to_status) > array_position($4::text[], from_status))::int forward
      FROM status_log WHERE user_id = u.id AND at >= $1 AND at < $2) f ON TRUE
    LEFT JOIN LATERAL (SELECT count(DISTINCT s.driver_id) FILTER (WHERE s.to_status = 'Onboarding')::int onboarded, count(DISTINCT s.driver_id) FILTER (WHERE s.to_status = 'Hired')::int hired
      FROM status_log s JOIN drivers d ON d.id = s.driver_id WHERE d.owner_id = u.id AND s.at >= $1 AND s.at < $2) w ON TRUE
    LEFT JOIN LATERAL (SELECT count(*) FILTER (WHERE status = ANY($5::text[]))::int owned, count(*) FILTER (WHERE follow_up IS NOT NULL AND follow_up <= $6::date AND NOT parked)::int due,
        count(*) FILTER (WHERE status = ANY($5::text[]) AND follow_up IS NULL AND updated_at < now() - make_interval(days => $7::int))::int cold,
        count(*) FILTER (WHERE COALESCE(assigned_at, lead_at, created_at) >= $1 AND COALESCE(assigned_at, lead_at, created_at) < $2 AND status <> 'Invited')::int received
      FROM drivers WHERE owner_id = u.id) o ON TRUE
    LEFT JOIN LATERAL (SELECT count(*)::int logins FROM logins WHERE user_id = u.id AND kind = 'in' AND at >= $1 AND at < $2) l ON TRUE
    WHERE ($8::int IS NULL OR u.id = $8::int)
    ORDER BY u.active DESC, lower(u.name)`,
  [r.from, r.to, r.tz, db.ROUTE, db.ACTIVE, r.today, db.COLD_DAYS, userId]);
  return res.rows.map((x) => ({ id: x.id, name: x.name, email: x.email, role: x.role, active: x.active, createdAt: x.created_at,
    lastSeenAt: x.last_seen_at, lastVisibleAt: x.last_visible_at, lastActiveAt: x.last_active_at,
    activeSeconds: x.active_seconds, openSeconds: x.open_seconds, clicks: x.clicks, views: x.views, firstAt: x.first_at, lastAt: x.last_at, daysActive: x.days_active,
    opened: x.opened, notes: x.notes, contacts: x.contacts, calls: x.calls, added: x.added, followups: x.followups, checks: x.checks,
    forward: x.forward, onboarded: x.onboarded, hired: x.hired, owned: x.owned, due: x.due, cold: x.cold, received: x.received, logins: x.logins }));
}

const feedRow = (a) => ({ id: a.id, at: a.at, type: a.type, userId: a.user_id, user: a.user_name, driverId: a.driver_id, driver: a.driver_name, text: a.detail });
function browserOf(ua) {
  const s = String(ua || ''); if (!s) return '';
  const b = /Edg\//.test(s) ? 'Edge' : /OPR\//.test(s) ? 'Opera' : /Firefox\//.test(s) ? 'Firefox' : /Chrome\//.test(s) ? 'Chrome' : /Safari\//.test(s) ? 'Safari' : 'Browser';
  const o = /Windows/.test(s) ? 'Windows' : /Android/.test(s) ? 'Android' : /iPhone|iPad/.test(s) ? 'iPhone or iPad' : /Mac OS X/.test(s) ? 'Mac' : /Linux/.test(s) ? 'Linux' : '';
  return o ? `${b} on ${o}` : b;
}

// Once a day, the first time the person is on the site: how many follow-ups are due today.
const fuChecked = new Map();
async function followupsDue(u) {
  const t = Date.now(); if (t - (fuChecked.get(u.id) || 0) < 3600000) return; fuChecked.set(u.id, t);
  const tz = db.settings.tz;
  const done = (await q(`SELECT 1 FROM notices WHERE user_id = $1 AND kind = 'followups' AND (created_at AT TIME ZONE $2)::date = (now() AT TIME ZONE $2)::date`, [u.id, tz])).rows[0];
  if (done) return;
  const n = (await q(`SELECT count(*)::int n FROM drivers WHERE owner_id = $1 AND follow_up IS NOT NULL AND follow_up <= (now() AT TIME ZONE $2)::date AND NOT (status = ANY($3::text[])) AND status <> 'Hired'`, [u.id, tz, db.LOST])).rows[0].n;
  if (n) await db.notify(db.pool, u.id, 'followups', `${n} follow-up${n === 1 ? '' : 's'} due today`, '#/leads?owner=me&due=1');
}

// Once a day in the afternoon: a streak is going and today's targets are not met yet.
const goalChecked = new Map();
async function streakAtStake(u) {
  const t = Date.now(); if (t - (goalChecked.get(u.id) || 0) < 3600000) return; goalChecked.set(u.id, t);
  const tz = db.settings.tz;
  const hour = (await q(`SELECT extract(hour FROM now() AT TIME ZONE $1)::int h`, [tz])).rows[0].h;
  if (hour < 14) return;
  const done = (await q(`SELECT 1 FROM notices WHERE user_id = $1 AND kind = 'goal' AND (created_at AT TIME ZONE $2)::date = (now() AT TIME ZONE $2)::date`, [u.id, tz])).rows[0];
  if (done) return;
  const g = await challenge.progress(u);
  if (!g.on || !g.atStake) return;
  const left = g.kinds.filter((k) => k.n < k.target).map((k) => `${k.target - k.n} ${{ picture: 'ad pictures', post: 'posts', comment: 'comments', contact: 'drivers', chat: 'group chats', ppost: 'personal posts', pcomment: 'other comments' }[k.k]}`).join(', ');
  await db.notify(db.pool, u.id, 'goal', `Keep your ${g.streak}-day streak: ${left} left today`, '#/facebook');
}

module.exports = (app) => {
  // ---------- "I'm here" signal ----------
  // Sent every 30 seconds while the site is open. A signal counts as active time only when the page was on
  // screen and the person clicked, typed, scrolled or moved the mouse since the last one. Time is credited
  // by the clock, so two open tabs never count twice.
  app.post('/api/beat', needUser, wrap(async (req, res) => {
    const b = req.body || {}; const u = req.user; const now = Date.now();
    if (lib.isMobile(req)) return res.json({ ok: true, counted: false }); // phones and tablets do not count as time on the site
    const visible = b.visible !== false; const active = !!b.active && visible;
    const clicks = Math.max(0, Math.min(600, parseInt(b.clicks, 10) || 0));
    const since = (t) => (t ? Math.round((now - new Date(t).getTime()) / 1000) : 1e9);
    const worked = active && !b.start ? Math.max(0, Math.min(BEAT, since(u.last_active_at))) : 0;
    const open = visible && !b.start ? Math.max(worked, Math.min(BEAT, since(u.last_visible_at))) : 0; // active time is always part of the time on site
    if (active) await idle.onActive(u.id, u.last_active_at).catch((e) => console.error('idle', e.message)); // back after a long gap: record it
    await q(`UPDATE users SET last_seen_at = now(), last_visible_at = CASE WHEN $2 THEN now() ELSE last_visible_at END, last_active_at = CASE WHEN $3 THEN now() ELSE last_active_at END WHERE id = $1`, [u.id, visible, active]);
    if (visible || clicks) {
      await q(`INSERT INTO activity_hours (user_id, hour, active_seconds, open_seconds, clicks) VALUES ($1, date_trunc('hour', now()), $2, $3, $4)
        ON CONFLICT (user_id, hour) DO UPDATE SET active_seconds = LEAST(3600, activity_hours.active_seconds + EXCLUDED.active_seconds),
          open_seconds = LEAST(3600, activity_hours.open_seconds + EXCLUDED.open_seconds), clicks = activity_hours.clicks + EXCLUDED.clicks, last_at = now()`, [u.id, worked, open, clicks]);
    }
    await followupsDue(u).catch(() => {});
    if (u.role === 'member') await streakAtStake(u).catch((e) => console.error('goal', e.message));
    if (u.role === 'member') require('./badges').hourly(u).catch((e) => console.error('badges', e.message)); // in the background: it can take a moment
    const notices = (await q(`SELECT id, kind, text, link, created_at FROM notices WHERE user_id = $1 AND seen_at IS NULL ORDER BY created_at DESC LIMIT 20`, [u.id])).rows;
    const unread = (await q(`SELECT count(*)::int n FROM notices WHERE user_id = $1 AND seen_at IS NULL`, [u.id])).rows[0].n;
    const goal = u.role === 'member' ? await challenge.progress(u).catch(() => null) : null;
    res.json({ ok: true, notices, unread, goal });
  }));
  // Notifications for the person signed in. Seen = read.
  app.get('/api/notices', needUser, wrap(async (req, res) => {
    res.json({ notices: (await q(`SELECT id, kind, text, link, created_at, seen_at FROM notices WHERE user_id = $1 ORDER BY created_at DESC LIMIT 30`, [req.user.id])).rows });
  }));
  app.post('/api/notices/seen', needUser, wrap(async (req, res) => {
    const ids = (Array.isArray((req.body || {}).ids) ? req.body.ids : []).map(Number).filter(Boolean);
    await q(`UPDATE notices SET seen_at = now() WHERE user_id = $1 AND seen_at IS NULL ${ids.length ? 'AND id = ANY($2::int[])' : ''}`, ids.length ? [req.user.id, ids] : [req.user.id]);
    res.json({ ok: true });
  }));
  // A page was opened. Opening a lead is also written to the person's feed (once per 10 minutes per lead).
  app.post('/api/track', needUser, wrap(async (req, res) => {
    const path = String((req.body || {}).path || '').slice(0, 120);
    if (lib.isMobile(req)) return res.json({ ok: true, counted: false });
    await q(`INSERT INTO activity_hours (user_id, hour, views) VALUES ($1, date_trunc('hour', now()), 1)
      ON CONFLICT (user_id, hour) DO UPDATE SET views = activity_hours.views + 1, last_at = now()`, [req.user.id]);
    const m = path.match(/^#\/driver\/(\d+)$/);
    if (m) {
      const d = (await q(`SELECT id, name, owner_id FROM drivers WHERE id = $1`, [+m[1]])).rows[0];
      if (d && lib.canSee(req.user, d)) {
        const recent = await q(`SELECT 1 FROM activity WHERE user_id = $1 AND type = 'open' AND driver_id = $2 AND at > now() - interval '10 minutes' LIMIT 1`, [req.user.id, d.id]);
        if (!recent.rows[0]) await act(req.user, 'open', d, 'Opened the lead');
      }
    }
    res.json({ ok: true });
  }));

  // ---------- Team ----------
  app.get('/api/team', needUser, needAdmin, wrap(async (req, res) => {
    const r = await range(req.query.period);
    const people = await teamStats(r);
    const att = await hours.attendance(await hours.loadPeople(people.map((p) => p.id)), r.fromDate, r.toDate);
    const fbC = r.days === 1 ? await fb.counts(people.map((p) => p.id), r.fromDate, r.fromDate) : null;
    for (const p of people) { if (fbC) p.fb = fb.score(fbC[p.id]); const a = att[p.id]; p.att = a.totals; p.weekText = a.weekText; if (r.days === 1) { const d = a.days[0]; p.day = { status: d.status, late: d.late, early: d.early, sch: d.sch, offReason: d.offReason, idle: d.idle, idles: d.idles }; } }
    res.json({ now: new Date().toISOString(), period: r.period, days: r.days, tz: r.tz, today: r.today, people });
  }));
  // The Dispatchers tab: their work in the driver groups, their trucks, their review, time on the website
  app.get('/api/team/dispatchers', needUser, needAdmin, wrap(async (req, res) => {
    const r = await range(req.query.period);
    const D = require('./tg/dispatchers'), acc = require('./tg/accounts');
    const site = Object.fromEntries((await teamStats(r)).map((p) => [p.id, p]));
    const users = (await q(`SELECT id, name, email, active, last_seen_at, coalesce(dispatch_level, 2) level FROM users WHERE role = 'dispatcher' ORDER BY active DESC, name`)).rows;
    const people = [];
    for (const u of users) {
      const tg = (await q(`SELECT tg_id, profile, profile_at FROM tg_people WHERE user_id = $1 ORDER BY profile_at DESC NULLS LAST, seen_at DESC NULLS LAST LIMIT 1`, [u.id])).rows[0];
      const st = tg ? await D.stats(tg.tg_id, { from: r.from, to: r.to }) : null;
      const tr = (await q(`SELECT count(*)::int trucks, count(*) FILTER (WHERE driver_id IS NULL AND driver_name IS NULL AND NOT out_of_service)::int empty,
          (SELECT count(*)::int FROM truck_events e JOIN trucks t2 ON t2.id = e.truck_id WHERE t2.dispatcher_id = $1 AND e.status <> 'fixed') issues FROM trucks WHERE dispatcher_id = $1`, [u.id])).rows[0];
      const p = (tg && tg.profile) || null; const sc = p && p.scores && p.scores.length ? p.scores.reduce((a, x) => a + (+x.score || 0), 0) / p.scores.length : null;
      const s = site[u.id] || {};
      people.push({ id: u.id, name: u.name, level: u.level, active: u.active, noLogin: acc.noLogin(u.email), tg: tg ? String(tg.tg_id) : null, activeSeconds: s.activeSeconds || 0, lastAt: s.lastAt || u.last_seen_at || null,
        msgs: st ? st.msgs : 0, groups: st ? st.groups : 0, answered: st ? st.his : 0, med: st ? st.med : null, fast: st && st.his ? Math.round((st.fast / st.his) * 100) : null, waited: st ? st.slow : 0, night: st ? st.night : 0,
        trucks: tr.trucks, empty: tr.empty, issues: tr.issues,
        review: p ? { score: sc, trend: (p.trend || {}).direction || null, flags: (p.red_flags || []).length, goal: (p.feedback || {}).goal || '', at: tg.profile_at, confidence: p.confidence || null } : null });
    }
    res.json({ period: r.period, days: r.days, people });
  }));
  // One person: numbers, time by hour or by day, sign-ins, and everything they did. Admins see anyone; a recruiter sees their own page.
  app.get('/api/team/:id', needUser, wrap(async (req, res) => {
    const id = req.params.id === 'me' ? req.user.id : +req.params.id;
    if (req.user.role !== 'admin' && id !== req.user.id) return res.status(403).json({ error: 'Only an admin can see other people' });
    const r = await range(req.query.period);
    const [person] = await teamStats(r, id);
    if (!person) return res.status(404).json({ error: 'Person not found' });
    { const a = (await hours.attendance(await hours.loadPeople([id]), r.fromDate, r.toDate))[id]; person.att = a.totals; person.weekText = a.weekText;
      if (r.days === 1) { const d = a.days[0]; person.day = { status: d.status, late: d.late, early: d.early, sch: d.sch, offReason: d.offReason }; } }
    const byHour = r.days === 1;
    const series = byHour
      ? await q(`SELECT to_char(g AT TIME ZONE $4, 'FMHH12 AM') label, COALESCE(h.active_seconds, 0)::int active, COALESCE(h.open_seconds, 0)::int open, COALESCE(h.clicks, 0)::int clicks, COALESCE(h.views, 0)::int views
          FROM generate_series($2::timestamptz, $3::timestamptz - interval '1 hour', interval '1 hour') g LEFT JOIN activity_hours h ON h.user_id = $1 AND h.hour >= g AND h.hour < g + interval '1 hour' ORDER BY g`, [id, r.from, r.to, r.tz])
      : await q(`SELECT to_char(g, 'Dy FMMon FMDD') label, COALESCE(s.active, 0)::int active, COALESCE(s.open, 0)::int open, COALESCE(s.clicks, 0)::int clicks, COALESCE(s.views, 0)::int views
          FROM generate_series(($2::timestamptz AT TIME ZONE $4)::date, ($3::timestamptz AT TIME ZONE $4)::date - 1, interval '1 day') g
          LEFT JOIN (SELECT (hour AT TIME ZONE $4)::date d, sum(active_seconds) active, sum(open_seconds) open, sum(clicks) clicks, sum(views) views FROM activity_hours WHERE user_id = $1 AND hour >= $2 AND hour < $3 GROUP BY 1) s ON s.d = g::date
          ORDER BY g`, [id, r.from, r.to, r.tz]);
    const logins = await q(`SELECT at, kind, ip, ua FROM logins WHERE user_id = $1 AND at >= $2 AND at < $3 ORDER BY at DESC LIMIT 100`, [id, r.from, r.to]);
    const feed = await q(`SELECT a.*, u.name user_name FROM activity a JOIN users u ON u.id = a.user_id WHERE a.user_id = $1 AND a.at >= $2 AND a.at < $3 ORDER BY a.at DESC LIMIT 300`, [id, r.from, r.to]);
    const coach = require('./api-coach');
    const plan = await coach.planOf(id, r.today);
    const tips = (await q(`SELECT c.id, c.tip, c.at, c.seen_at, c.reply, b.name by_name, d.name driver_name, c.driver_id FROM coaching c LEFT JOIN users b ON b.id = c.by_id LEFT JOIN drivers d ON d.id = c.driver_id WHERE c.user_id = $1 ORDER BY c.at DESC LIMIT 10`, [id])).rows
      .map((t) => ({ id: t.id, tip: t.tip, at: t.at, seenAt: t.seen_at, reply: t.reply, by: t.by_name, driver: t.driver_name, driverId: t.driver_id }));
    const unlogged = (await q(`SELECT count(DISTINCT driver_id)::int n FROM call_starts WHERE user_id = $1 AND logged_at IS NULL AND at < now() - interval '20 minutes' AND at > now() - interval '7 days'`, [id])).rows[0].n;
    let fleetWork = null;
    if ((await q(`SELECT role FROM users WHERE id = $1`, [id])).rows[0].role === 'dispatcher') {
      const fl = require('./fleet');
      const mine = (await q(`SELECT * FROM trucks WHERE dispatcher_id = $1 AND NOT out_of_service`, [id])).rows; const last = await fl.lastOils(mine.map((t) => t.id));
      const st = mine.map((t) => fl.oilStatus(t, last[t.id]).state);
      const done = (await q(`SELECT count(*)::int n FROM activity WHERE user_id = $1 AND type = 'truck' AND at >= $2 AND at < $3`, [id, r.from, r.to])).rows[0].n;
      fleetWork = { trucks: mine.map((t) => ({ id: t.id, unit: t.unit })), overdue: st.filter((x) => x === 'overdue').length, soon: st.filter((x) => x === 'soon').length, unknown: st.filter((x) => x === 'unknown').length, entries: done };
    }
    res.json({ now: new Date().toISOString(), period: r.period, days: r.days, tz: r.tz, today: r.today, person, unit: byHour ? 'hour' : 'day', series: series.rows, fleetWork, plan, tips, unlogged,
      logins: logins.rows.map((l) => ({ at: l.at, kind: l.kind, ip: req.user.role === 'admin' ? l.ip : undefined, browser: browserOf(l.ua) })), feed: feed.rows.map(feedRow) });
  }));

  // ---------- Dashboard ----------
  app.get('/api/dashboard', needUser, wrap(async (req, res) => {
    const u = req.user; const tz = db.settings.tz; const day = await range('today'); const now = new Date().toISOString();
    if (u.role !== 'admin') {
      // A recruiter's own day: who to call, what is going cold, and the same numbers the manager sees.
      const [stats] = await teamStats(day, u.id);
      // call-backs drivers asked for (today, or late) come first, by time; then follow-ups that are due
      const calls = await q(`SELECT id, name, status, phones, follow_up, mode, location, callback_at, callback_said, callback_tz, callback_state, (SELECT ${lib.NOTE_TEXT} FROM notes n WHERE n.driver_id = d.id ORDER BY n.updated_at DESC LIMIT 1) last_note
        FROM drivers d WHERE d.owner_id = $1 AND NOT d.parked AND ((d.follow_up IS NOT NULL AND d.follow_up <= $2::date) OR (d.callback_state = 'due' AND (d.callback_at AT TIME ZONE $3)::date <= $2::date))
        ORDER BY (d.callback_state = 'due') DESC, d.callback_at, d.follow_up, d.updated_at DESC LIMIT 40`, [u.id, day.today, db.settings.tz]);
      const cold = await q(`SELECT id, name, status, phones, updated_at FROM drivers d WHERE d.owner_id = $1 AND d.status = ANY($2::text[]) AND d.follow_up IS NULL AND d.updated_at < now() - make_interval(days => $3::int) ORDER BY d.updated_at LIMIT 15`, [u.id, db.ACTIVE, db.COLD_DAYS]);
      // new drivers with a phone number that nobody has talked to: those of the last 3 days first (the longest wait on top), then older ones, the newest first. One tried today is back tomorrow.
      const TRIES = `(SELECT count(*)::int FROM notes n WHERE n.driver_id = d.id AND n.kind = 'call' AND n.outcome <> 'Talked' AND n.created_at > now() - interval '14 days')`;
      const fresh = await q(`SELECT id, name, status, phones, coalesce(assigned_at, lead_at, created_at) since, ${TRIES} tries, (SELECT ${lib.NOTE_TEXT} FROM notes n WHERE n.driver_id = d.id ORDER BY n.updated_at DESC LIMIT 1) last_note, count(*) OVER ()::int total
        FROM drivers d WHERE d.owner_id = $1 AND d.status = ANY($2::text[]) AND d.worked_at IS NULL AND d.follow_up IS NULL AND cardinality(d.phones) > 0 AND coalesce(d.callback_state, '') <> 'due'
          AND NOT EXISTS (SELECT 1 FROM notes n WHERE n.driver_id = d.id AND n.kind IS NOT NULL AND (n.created_at AT TIME ZONE $3)::date = $4::date)
        ORDER BY (coalesce(assigned_at, lead_at, created_at) > now() - interval '3 days') DESC, CASE WHEN coalesce(assigned_at, lead_at, created_at) > now() - interval '3 days' THEN coalesce(assigned_at, lead_at, created_at) END, coalesce(assigned_at, lead_at, created_at) DESC LIMIT 10`, [u.id, db.FRESH.filter((x) => x !== 'Invited'), db.settings.tz, day.today]);
      const tried = Object.fromEntries((await q(`SELECT d.id, ${TRIES} tries FROM drivers d WHERE d.id = ANY($1::int[])`, [calls.rows.map((d) => d.id)])).rows.map((x) => [x.id, x.tries]));
      const pipe = await q(`SELECT status, count(*)::int n FROM drivers WHERE owner_id = $1 GROUP BY 1`, [u.id]);
      const pool = await q(`SELECT count(*)::int n FROM drivers d WHERE ${lib.unownedSql()} AND status = ANY($1::text[])`, [db.ACTIVE]);
      const onb = await q(`SELECT d.id, d.name, o.expected_arrival, o.arrived_on, (SELECT count(*) FROM checklist c WHERE c.driver_id = d.id)::int total, (SELECT count(*) FROM checklist c WHERE c.driver_id = d.id AND c.done)::int done
        FROM drivers d JOIN onboarding o ON o.driver_id = d.id WHERE d.owner_id = $1 AND d.status = 'Onboarding' ORDER BY o.expected_arrival NULLS LAST`, [u.id]);
      return res.json({ role: 'member', now, today: day.today, tz, stats,
        calls: calls.rows.map((d) => ({ id: d.id, name: d.name, status: d.status, phones: d.phones, followUp: d.follow_up, mode: d.mode, location: d.location, lastNote: d.last_note, tries: tried[d.id] || 0, callback: d.callback_state === 'due' ? { at: d.callback_at, said: d.callback_said, tz: d.callback_tz } : null })),
        fresh: fresh.rows.map((d) => ({ id: d.id, name: d.name, status: d.status, phones: d.phones, since: d.since, tries: d.tries, lastNote: d.last_note })), freshTotal: fresh.rows.length ? fresh.rows[0].total : 0,
        cold: cold.rows.map((d) => ({ id: d.id, name: d.name, status: d.status, phones: d.phones, updatedAt: d.updated_at })),
        pipeline: pipe.rows, unassigned: pool.rows[0].n,
        onboarding: onb.rows.map((d) => ({ id: d.id, name: d.name, expectedArrival: d.expected_arrival, arrivedOn: d.arrived_on, total: d.total, done: d.done })) });
    }
    const att = (await q(`SELECT
        (SELECT count(*) FROM drivers WHERE NOT parked AND follow_up IS NOT NULL AND follow_up <= t.today)::int due,
        (SELECT count(*) FROM drivers d WHERE ${lib.unownedSql()} AND status = ANY($2::text[]))::int unassigned,
        (SELECT count(*) FROM drivers WHERE status = ANY($2::text[]) AND follow_up IS NULL AND updated_at < now() - make_interval(days => $3::int))::int cold,
        (SELECT count(*) FROM drivers d JOIN onboarding o ON o.driver_id = d.id WHERE d.status = 'Onboarding' AND o.arrived_on IS NULL AND o.expected_arrival BETWEEN t.today AND t.today + 7)::int arriving,
        (SELECT count(*) FROM drivers d JOIN onboarding o ON o.driver_id = d.id WHERE d.status = 'Onboarding' AND o.arrived_on IS NULL AND o.expected_arrival < t.today)::int late,
        (SELECT count(*) FROM drivers d JOIN onboarding o ON o.driver_id = d.id WHERE d.status = 'Onboarding' AND o.progress_at < now() - interval '3 days' AND EXISTS (SELECT 1 FROM checklist c WHERE c.driver_id = d.id AND NOT c.done))::int stuck,
        (SELECT count(*) FROM drivers d WHERE d.status = 'Onboarding' AND EXISTS (SELECT 1 FROM checklist c WHERE c.driver_id = d.id) AND NOT EXISTS (SELECT 1 FROM checklist c WHERE c.driver_id = d.id AND NOT c.done))::int ready,
        (SELECT count(*) FROM drivers WHERE status = 'Onboarding')::int onboarding,
        (SELECT count(*) FROM trucks WHERE driver_id IS NULL AND driver_name IS NULL AND NOT out_of_service)::int empty_trucks,
        (SELECT count(*) FROM trucks)::int trucks,
        (SELECT count(*) FROM drivers WHERE status = 'Hired' AND left_on IS NULL)::int active_drivers,
        (SELECT count(*) FROM drivers WHERE status = 'Hired' AND left_on IS NULL AND (cdl_expires <= t.today + 30 OR med_expires <= t.today + 30))::int expiring,
        (SELECT count(*) FROM drivers WHERE status = 'Hired' AND left_on IS NULL AND (cdl_expires IS NULL OR med_expires IS NULL))::int missing_docs,
        (SELECT count(*) FROM tg_weeks w JOIN drivers d ON d.id = w.driver_id AND d.status = 'Hired' AND d.left_on IS NULL, jsonb_array_elements_text(coalesce(w.open, '[]')) x WHERE w.week > t.today - 63 AND NOT w.settled ? x)::int money_open,
        (SELECT count(*) FROM drivers WHERE status = 'Hired' AND left_on IS NULL AND out_since IS NOT NULL AND weeks_out IS NOT NULL AND out_since + round(weeks_out * 7)::int <= t.today + 3)::int due_home
      FROM (SELECT (now() AT TIME ZONE $1)::date today) t`, [tz, db.ACTIVE, db.COLD_DAYS])).rows[0];
    const pipe = await q(`SELECT status, count(*)::int n FROM drivers GROUP BY 1`);
    const week = await range('7d'); const month = await range('30d');
    const moved = (await q(`SELECT
        (SELECT count(*) FROM drivers WHERE lead_at >= $1 AND lead_at < $2)::int new_leads,
        (SELECT count(DISTINCT driver_id) FROM status_log WHERE at >= $1 AND at < $2 AND array_position($5::text[], to_status) > array_position($5::text[], from_status) AND to_status = ANY($6::text[]))::int forward,
        (SELECT count(DISTINCT driver_id) FROM status_log WHERE at >= $3 AND at < $4 AND to_status = 'Onboarding')::int onboarded,
        (SELECT count(DISTINCT driver_id) FROM status_log WHERE at >= $3 AND at < $4 AND to_status = 'Hired')::int hired`,
      [week.from, week.to, month.from, month.to, db.ROUTE, ENGAGED])).rows[0];
    // the last 30 days against the 30 before, for the trend on each figure
    const trend = (await q(`SELECT
        count(*) FILTER (WHERE lead_at >= $1 AND lead_at < $2)::int leads_now, count(*) FILTER (WHERE lead_at >= $1::timestamptz - interval '30 days' AND lead_at < $1)::int leads_before,
        (SELECT count(DISTINCT driver_id) FROM status_log WHERE to_status = 'Onboarding' AND at >= $1 AND at < $2)::int onb_now,
        (SELECT count(DISTINCT driver_id) FROM status_log WHERE to_status = 'Onboarding' AND at >= $1::timestamptz - interval '30 days' AND at < $1)::int onb_before,
        (SELECT count(DISTINCT driver_id) FROM status_log WHERE to_status = 'Hired' AND at >= $1 AND at < $2)::int hired_now,
        (SELECT count(DISTINCT driver_id) FROM status_log WHERE to_status = 'Hired' AND at >= $1::timestamptz - interval '30 days' AND at < $1)::int hired_before
      FROM drivers`, [month.from, month.to])).rows[0];
    const recent = await q(`SELECT id, name, mode, exp_years, source, status, owner_id, follow_up, company_id FROM drivers WHERE lead_at IS NOT NULL ORDER BY lead_at DESC, id DESC LIMIT 6`);
    const sources = await q(`SELECT COALESCE(source, 'Not set') source, count(*)::int leads, count(*) FILTER (WHERE status = ANY($3::text[]))::int engaged, count(*) FILTER (WHERE status IN ('Onboarding', 'Hired'))::int won
      FROM drivers WHERE lead_at >= $1 AND lead_at < $2 GROUP BY 1 ORDER BY 2 DESC, 1`, [month.from, month.to, ENGAGED]);
    const lost = await q(`SELECT COALESCE(NULLIF(lost_reason, ''), CASE WHEN status IN ('No CDL', 'Declined on Indeed') THEN status ELSE 'No reason given' END) reason, count(*)::int n FROM drivers d
      WHERE status = ANY($1::text[]) AND EXISTS (SELECT 1 FROM status_log s WHERE s.driver_id = d.id AND s.at >= $2 AND s.to_status = d.status) GROUP BY 1 ORDER BY 2 DESC, 1 LIMIT 8`, [db.LOST.concat('Stalled'), month.from]);
    const feed = await q(`SELECT a.*, u.name user_name FROM activity a JOIN users u ON u.id = a.user_id WHERE a.type NOT IN ('open', 'logout') ORDER BY a.at DESC LIMIT 40`);
    res.json({ role: 'admin', now, today: day.today, tz,
      attention: { due: att.due, unassigned: att.unassigned, cold: att.cold, arriving: att.arriving, late: att.late, stuck: att.stuck, ready: att.ready, onboarding: att.onboarding, emptyTrucks: att.empty_trucks, trucks: att.trucks,
        activeDrivers: att.active_drivers, expiring: att.expiring, missingDocs: att.missing_docs, moneyOpen: att.money_open, dueHome: att.due_home },
      pipeline: pipe.rows, week: { newLeads: moved.new_leads, forward: moved.forward }, month: { onboarded: moved.onboarded, hired: moved.hired },
      trend: { leads: [trend.leads_now, trend.leads_before], onboarded: [trend.onb_now, trend.onb_before], hired: [trend.hired_now, trend.hired_before] },
      recent: recent.rows.map((d) => ({ id: d.id, name: d.name, mode: d.mode, expYears: d.exp_years === null ? null : +d.exp_years, source: d.source, status: d.status, ownerId: d.owner_id, followUp: d.follow_up, companyId: d.company_id })),
      team: await teamStats(day), sources: sources.rows, lost: lost.rows, feed: feed.rows.map(feedRow) });
  }));
};
module.exports.teamStats = teamStats;
