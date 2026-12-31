// The AI is not asked more often than it is worth: when a driver's profile and a dispatcher's review are written again,
// a failure is not repeated every 10 minutes, and how much the model thinks is set (and left out where it is not taken).
// Run against an empty database: node test/ai-cost.js http://localhost:3999   (DATABASE_URL set)
const http = require('http');
const PORT = 4300 + Math.floor(Math.random() * 500);
process.env.ANTHROPIC_API_KEY = 'test'; process.env.ANTHROPIC_BASE_URL = 'http://localhost:' + PORT; process.env.TG_DISP_MIN_MSGS = '20';
const db = require('../src/db'); const { q } = db;
const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
const seen = []; let mode = 'ok';
http.createServer((req, res) => { let b = ''; req.on('data', (c) => { b += c; }); req.on('end', () => {
  const j = JSON.parse(b); seen.push(j); res.setHeader('content-type', 'application/json');
  if (mode === 'bad') { res.statusCode = 400; return res.end(JSON.stringify({ error: { type: 'invalid_request_error', message: 'broken for the test' } })); }
  if (mode === 'noeffort' && j.output_config) { res.statusCode = 400; return res.end(JSON.stringify({ error: { type: 'invalid_request_error', message: 'This model does not support the effort parameter.' } })); }
  res.end(JSON.stringify({ content: [{ type: 'tool_use', name: j.tools[0].name, input: { summary: 'Fine' } }], usage: { input_tokens: 10, output_tokens: 5 } }));
}); }).listen(PORT);
(async () => {
  if (!+(await q(`SELECT count(*)::int n FROM users`)).rows[0].n) await db.migrate();
  const bot = require('../src/tg/bot'), profile = require('../src/tg/profile'), disp = require('../src/tg/dispatchers'), claude = require('../src/claude');
  bot.state.me = bot.state.me || { id: 1, username: 'test_bot' };
  const asked = async (f) => { const n = seen.length; await f(); return seen.length - n; };
  const driver = async (name, notes, used, ago) => {
    const id = (await q(`INSERT INTO drivers (name, name_key) VALUES ($1, lower($1)) RETURNING id`, [name])).rows[0].id;
    for (let i = 0; i < notes; i++) await q(`INSERT INTO driver_notes (driver_id, kind, text) VALUES ($1, 'other', $2)`, [id, 'note ' + i]);
    if (used !== null) await q(`INSERT INTO driver_profiles (driver_id, profile, notes_used, built_at) VALUES ($1, '{"summary":"old"}', $2, now() - $3::interval)`, [id, used, ago]);
    return id;
  };
  const again = async (notes, used, ago) => { await q(`DELETE FROM drivers`); await driver('Cost Driver', notes, used, ago); return asked(() => profile.tick()); };
  ok(await again(1, null) === 1, 'the first note: the profile is written at once');
  ok(await again(5, 3, '20 hours') === 0 && await again(5, 3, '25 hours') === 1, 'a new driver: once a day');
  ok(await again(40, 30, '30 hours') === 0 && await again(40, 30, '49 hours') === 1, '10 new notes on a known driver: after 2 days, not at once');
  ok(await again(33, 30, '3 days') === 0 && await again(33, 30, '8 days') === 1, '3 new notes on a known driver: after a week');
  ok(await again(30, 30, '60 days') === 0, 'nothing new: never');
  const p = seen[seen.length - 1];
  ok(p.output_config && p.output_config.effort === 'medium' && p.max_tokens >= 4000, 'the profile: thinking set to medium, room for the whole answer');
  mode = 'bad'; const one = await again(5, null), two = await asked(() => profile.tick()); mode = 'ok';
  ok(one === 1 && two === 0, 'a profile that failed is not asked for again 10 minutes later');

  await q(`INSERT INTO tg_chats (chat_id, title, kind) VALUES (-900, 'Group', 'dispatch')`);
  await q(`INSERT INTO tg_people (tg_id, name, role) VALUES (901, 'Dana Dispatch', 'dispatch')`);
  for (let i = 0; i < 25; i++) await q(`INSERT INTO tg_messages (chat_id, msg_id, from_id, from_name, text, at) VALUES (-900, $1, 901, 'Dana Dispatch', 'How is it going?', now() - interval '1 hour')`, [i + 1]);
  ok(await asked(() => disp.tick()) === 1, "a dispatcher's first review");
  const age = (t) => q(`UPDATE tg_people SET profile_at = now() - $1::interval WHERE tg_id = 901`, [t]);
  await age('5 days'); ok(await asked(() => disp.tick()) === 0, 'not again after 5 days');
  await age('8 days'); mode = 'bad'; const d1 = await asked(() => disp.tick()), d2 = await asked(() => disp.tick()); mode = 'ok';
  ok(d1 === 1 && d2 === 0, 'again after a week; a failure is not repeated at once');

  mode = 'noeffort'; const tool = { name: 't', input_schema: { type: 'object', properties: {} } };
  const ask = (model) => claude.call({ model, body: { max_tokens: 50, output_config: { effort: 'medium' }, tools: [tool], messages: [{ role: 'user', content: 'x' }] } });
  ok(await asked(() => ask('claude-sonnet-5')) === 2 && !seen[seen.length - 1].output_config, 'a model that refuses the setting is asked without it');
  ok(await asked(() => ask('claude-sonnet-5')) === 1, 'and that is remembered');
  ok(await asked(() => ask('claude-haiku-4-5')) === 1 && !seen[seen.length - 1].output_config, 'Haiku 4.5 never gets it');
  process.exit(process.exitCode || 0);
})().catch((e) => { console.error(e); process.exit(1); });
