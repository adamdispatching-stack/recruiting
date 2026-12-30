// CDLs and medical cards of active drivers about to expire: 30, 14 and 7 days before, on the day, and once when expired.
// Each person gets one notice that lists the drivers, never one per driver: the admins all of them, a truck's dispatcher his own.
const db = require('./db');
const { q } = db;
const LEVELS = [0, 7, 14, 30];
const level = (days) => (days < 0 ? -1 : LEVELS.find((l) => days <= l));
async function tick(force) {
  const L = (await q(`SELECT (now() AT TIME ZONE $1)::date::text d, extract(hour FROM now() AT TIME ZONE $1)::int h`, [db.settings.tz])).rows[0];
  if (!force && (L.h < 9 || L.h >= 20)) return 0; // daytime only
  const rows = (await q(`SELECT d.id, d.name, x.kind, x.on_day::text on_day, x.on_day - $1::date days, (SELECT dispatcher_id FROM trucks WHERE driver_id = d.id AND dispatcher_id IS NOT NULL ORDER BY id LIMIT 1) disp
    FROM drivers d, LATERAL (VALUES ('CDL', d.cdl_expires::date), ('medical card', d.med_expires::date)) x(kind, on_day)
    WHERE d.status = 'Hired' AND d.left_on IS NULL AND x.on_day <= $1::date + 30 ORDER BY x.on_day`, [L.d])).rows;
  const news = [];
  for (const r of rows) { // a new date starts over: the date is part of the key
    const made = await q(`INSERT INTO tg_state (key, value) VALUES ($1, '{}'::jsonb) ON CONFLICT (key) DO NOTHING RETURNING key`, [`paper:${r.id}:${r.kind}:${r.on_day}:${level(+r.days)}`]);
    if (made.rows[0]) news.push(r);
  }
  if (!news.length) return 0;
  const say = (r) => `${r.name} (${r.kind} ${+r.days < 0 ? 'expired' : +r.days === 0 ? 'expires today' : `in ${r.days} day${+r.days === 1 ? '' : 's'}`})`;
  const text = (l) => `Papers to renew: ${l.slice(0, 6).map(say).join(', ')}${l.length > 6 ? ` and ${l.length - 6} more` : ''}.`;
  for (const a of (await q(`SELECT id FROM users WHERE active AND role = 'admin'`)).rows) await db.notify(db.pool, a.id, 'papers', text(news), '#/active?show=expiring');
  for (const id of [...new Set(news.map((r) => r.disp).filter(Boolean))]) await db.notify(db.pool, id, 'papers', text(news.filter((r) => r.disp === id)), '#/active?show=expiring');
  return news.length;
}
function start() { const run = () => tick().catch((e) => console.error('papers tick', e.message)); setTimeout(run, 60000); setInterval(run, 3600000); }
module.exports = { tick, start, level };
