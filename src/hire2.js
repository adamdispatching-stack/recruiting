// Stage 2 of dispatcher hiring: a short test on a computer, for applicants who passed stage 1. It measures how the
// person handles a keyboard and a mouse, and a few things the job needs every minute: finding a load in a long list,
// noticing differences, deciding by a rule under time pressure, and answering drivers without dropping the main task.
// Every applicant gets their own content, made from a number (the seed) kept with the application, so answers
// shared on Telegram do not help, and the same seed always rebuilds the same test for scoring.
// The page measures (times, what was typed, what was clicked) and sends the raw results once; the score is worked out
// here, so the same results always give the same score. The numbers come from the applicant's own browser, so a test
// done at home is a signal, not proof: the recruiter marks whether it was done in the office.
const PARTS = { keyboard: 'Typing and copy-paste', mouse: 'Mouse', find: 'Finding a load', attention: 'Spotting differences', decide: 'Decisions by a rule', multi: 'Answering drivers while working' };
const WEIGHTS = { keyboard: 25, mouse: 10, find: 20, attention: 15, decide: 15, multi: 15 };
const MINIMUM = 50;
const MINUTES = 8;
const MAX_STARTS = 2; // one restart is allowed (a crash, a lost connection), with new content; after that the recruiter decides

// ---------- making one applicant's test ----------
function rng(seed) { let a = (seed >>> 0) || 1; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const NAMES = ['Ivan', 'Sara', 'Tom', 'Andre', 'Elena', 'Marcus', 'Kelly', 'Omar', 'Lena', 'Victor', 'Nadia', 'Paul', 'Rosa', 'Dmitri', 'Grace', 'Sam'];
const CITIES = [['Atlanta', 'GA'], ['Memphis', 'TN'], ['Columbus', 'OH'], ['Nashville', 'TN'], ['Charlotte', 'NC'], ['Richmond', 'VA'], ['Newark', 'NJ'], ['Pittsburgh', 'PA'], ['Baltimore', 'MD'], ['Allentown', 'PA'], ['Dallas', 'TX'], ['Chicago', 'IL'], ['Indianapolis', 'IN'], ['Louisville', 'KY'], ['Jacksonville', 'FL'], ['Harrisburg', 'PA'], ['Savannah', 'GA'], ['Toledo', 'OH']];
const STATES = ['GA', 'TN', 'OH', 'NC', 'VA', 'NJ', 'PA', 'MD', 'TX', 'IL', 'IN', 'KY', 'FL', 'NY', 'SC', 'AL'];
const PREFIX = ['BR', 'NW', 'KX', 'RT', 'PL', 'DM', 'HS', 'TB', 'VC', 'QE', 'MZ', 'LT'];
const STREETS = ['Industrial Pkwy', 'Commerce St', 'Logistics Dr', 'Distribution Way', 'Warehouse Rd', 'Freight Ave'];
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const time = (h, m) => `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
const swapEnd = (s) => { const a = s.slice(0, -2), x = s.slice(-2); return x[0] === x[1] ? a + x[0] + ((+x[1] + 1) % 10) : a + x[1] + x[0]; };

function make(seed) {
  const R = rng(seed); const int = (lo, hi) => lo + Math.floor(R() * (hi - lo + 1)); const pick = (a) => a[Math.floor(R() * a.length)];
  const shuffle = (a) => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(R() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const some = (a, n) => shuffle(a).slice(0, n);
  const loadId = () => `${pick(PREFIX)}-${int(10000, 99999)}`;
  const place = () => pick(CITIES);

  // 1. typing: a driver update in plain words
  const tc = place(), at = pick([['shipper', 'Loading'], ['receiver', 'Unloading'], ['warehouse', 'Loading']]);
  const typing = { text: `Driver ${pick(NAMES)} is at the ${at[0]} in ${tc[0]}. ${at[1]} will take ${int(2, 4)} more hours. The new delivery time is ${time(int(6, 11), pick([0, 15, 30, 45]))} tomorrow. I will update you at ${time(int(13, 17), pick([0, 30]))}.` };
  // 2. copy: three values to move exactly
  const cc = place();
  const copy = { items: [{ label: 'Load number', value: `${loadId()}-${String.fromCharCode(65 + int(0, 25))}${String.fromCharCode(65 + int(0, 25))}` },
    { label: 'Pickup address', value: `${int(100, 9999)} ${pick(STREETS)}, ${cc[0]}, ${cc[1]} ${int(10000, 99999)}` },
    { label: 'Shipper phone', value: `+1 (${int(201, 989)}) 555-0${int(100, 199)}` }] };
  // 3. find: one load on a long board, asked for by number (with a look-alike number on the board too)
  const fr = []; const ids = new Set(); while (ids.size < 30) ids.add(loadId());
  for (const id of ids) { const a = place(); let b = place(); while (b[0] === a[0]) b = place(); fr.push({ id, from: `${a[0]}, ${a[1]}`, to: `${b[0]}, ${b[1]}`, pickup: `${pick(DAYS)} ${time(int(5, 18), pick([0, 15, 30, 45]))}`, rate: int(36, 140) * 25, miles: int(120, 900) }); }
  const target = int(14, 29), twin = int(2, 12);
  fr[twin].id = swapEnd(fr[target].id); if (fr.some((x, i) => i !== twin && x.id === fr[twin].id)) fr[twin].id = fr[twin].id.slice(0, -1) + ((+fr[twin].id.slice(-1) + 5) % 10);
  const find = { ask: fr[target].id, rows: fr.map((x) => [x.id, x.from, x.to, x.pickup, `$${x.rate.toLocaleString('en-US')}`, `${x.miles} mi`]) };
  // 4. differences: ten rows, five changed in small ways a tired eye misses
  const base = Array.from({ length: 10 }, () => { const c = place(); return { id: loadId(), city: c[0], st: c[1], day: pick(DAYS), h: int(5, 18), m: pick([0, 15, 30, 45]) }; });
  const show = (x) => `${x.id} · ${x.city}, ${x.st} · ${x.day} ${time(x.h, x.m)}`;
  const changed = some([0, 1, 2, 3, 4, 5, 6, 7, 8, 9], 5); const kinds = shuffle(['id', 'state', 'ampm', 'minutes', 'day']);
  const diff = { seconds: 75, rows: base.map((x, i) => {
    const k = changed.indexOf(i); if (k < 0) return [show(x), show(x)];
    const y = { ...x }; const kind = kinds[k];
    if (kind === 'id') y.id = swapEnd(x.id);
    if (kind === 'state') { let st = pick(STATES); while (st === x.st) st = pick(STATES); y.st = st; }
    if (kind === 'ampm') y.h = (x.h + 12) % 24;
    if (kind === 'minutes') y.m = (x.m + 30) % 60;
    if (kind === 'day') y.day = DAYS[(DAYS.indexOf(x.day) + 1) % DAYS.length];
    return [show(x), show(y)];
  }) };
  // 5. decisions, with drivers writing in between: their answers are in "today's notes"
  const plan = shuffle(['ok', 'ok', 'ok', 'ok', 'busy', 'busy', 'busy', 'sup', 'sup', 'tight']);
  const rounds = plan.map((kind) => {
    const due = int(12, 45); const who = some(NAMES, 3); const used = new Set();
    const d = (lo, hi) => { let v = int(lo, hi), n = 0; while ((used.has(v) || v === due) && n++ < 100) v = v + 1 > hi ? lo : v + 1; used.add(v); return v; };
    let drivers;
    if (kind === 'sup') drivers = [[who[0], d(due + 2, due + 25), true], [who[1], d(due + 2, due + 30), true], [who[2], d(2, due - 2), false]];
    else if (kind === 'tight') drivers = [[who[0], due - 1, true], [who[1], due + 1, true], [who[2], d(2, due - 3), false]];
    else { const right = d(5, due - 2); drivers = [[who[0], right, true], [who[1], d(right + 2, due + 20), true], [who[2], kind === 'busy' ? d(1, right - 1) : d(1, due + 20), false]]; }
    return { due, drivers: shuffle(drivers) };
  });
  const door = int(3, 38), closeH = int(15, 19), fee = pick([75, 100, 125, 150, 175, 200]), po = int(100000, 999999);
  const opts = (right, wrong) => { const all = shuffle([right, ...wrong]); return { options: all, right: all.indexOf(right) }; };
  const questions = shuffle([
    { q: 'Which door do I go to at the receiver?', ...opts(`Door ${door}`, [`Door ${door + 10}`, `Door ${door + 1}`]) },
    { q: 'Until what time is the receiver open today?', ...opts(time(closeH, 0), [time(closeH - 1, 0), time(closeH + 1, 0)]) },
    { q: 'How much is the lumper fee there?', ...opts(`$${fee}`, [`$${fee + 50}`, `$${fee - 25}`]) },
    { q: 'What number do I give at check-in?', ...opts(`PO ${po}`, [`PO ${swapEnd(String(po))}`, `PO ${po + 100}`]) }
  ]).map((x) => ({ ...x, from: pick(NAMES) }));
  const decide = { seconds: 12, rule: 'Give the load to the closest FREE driver who can be there before the pickup time. If no free driver can make it, choose "Tell the supervisor".',
    rounds, notes: [`Receiver door: ${door}`, `Receiver closes at ${time(closeH, 0)}`, `Lumper fee: $${fee}`, `Check-in number: PO ${po}`], questions, interrupts: [1, 3, 5, 7], ack: 20 };
  return { minutes: MINUTES, typing, copy, mouse: { targets: 12 }, find, diff, decide };
}
// what the page gets: everything it shows, but not which answer to a driver is right
const forPage = (def) => ({ ...def, decide: { ...def.decide, questions: def.decide.questions.map(({ q, options, from }) => ({ q, options, from })) } });
const DEF = make(1); // the test of an application that has no seed of its own
const defOf = (seed) => make(+seed || 1);

// the right choice in a round: the index of the driver, or 'sup'
const rightIn = (r) => { let best = -1; r.drivers.forEach((d, i) => { if (d[2] && d[1] <= r.due && (best < 0 || d[1] < r.drivers[best][1])) best = i; }); return best < 0 ? 'sup' : best; };

// how many single-character changes turn a into b (to count typing mistakes)
function distance(a, b) {
  const m = a.length, n = b.length; let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) { const cur = [i]; for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); prev = cur; }
  return prev[n];
}
const num = (v, lo, hi) => { if (v === null || v === undefined || v === '') return null; const n = Number(v); return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : null; };
const scale = (v, zero, full) => Math.max(0, Math.min(100, ((v - zero) / (full - zero)) * 100)); // zero -> 0, full -> 100, either direction

// what the page sent, made safe to store (numbers in range, short texts, nothing else)
function clean(r) {
  r = r && typeof r === 'object' ? r : {}; const t = r.typing || {}, c = r.copy || {}, m = r.mouse || {}, f = r.find || {}, d = r.diff || {}, x = r.decide || {};
  const list = (v, n, fn) => (Array.isArray(v) ? v.slice(0, n).map(fn) : []);
  const pickOf = (v) => (v === 'sup' ? 'sup' : v === null || v === undefined ? null : num(v, 0, 5));
  return {
    typing: { typed: String(t.typed || '').slice(0, 400), ms: num(t.ms, 0, 600000), pasted: t.pasted === true },
    copy: { values: list(c.values, 3, (v) => String(v || '').slice(0, 120)), ms: num(c.ms, 0, 600000), pastes: num(c.pastes, 0, 50) || 0, keyPastes: num(c.keyPastes, 0, 50) || 0, typedChars: num(c.typedChars, 0, 2000) || 0 },
    mouse: { hits: num(m.hits, 0, 50) || 0, misses: num(m.misses, 0, 200) || 0, avgMs: num(m.avgMs, 0, 60000) },
    find: { values: list(f.values, 3, (v) => String(v || '').slice(0, 60)), ms: num(f.ms, 0, 600000), ctrlF: f.ctrlF === true },
    diff: { picked: [...new Set(list(d.picked, 20, (v) => num(v, 0, 50)).filter((v) => v !== null))], ms: num(d.ms, 0, 600000) },
    decide: { answers: list(x.answers, 10, pickOf), ms: list(x.ms, 10, (v) => num(v, 0, 60000)),
      replies: list(x.replies, 6, (v) => (v && typeof v === 'object' ? { pick: num(v.pick, 0, 5), ms: num(v.ms, 0, 120000) } : null)) },
    screen: { w: num((r.screen || {}).w, 0, 10000), h: num((r.screen || {}).h, 0, 10000), touch: (r.screen || {}).touch === true, starts: num((r.screen || {}).starts, 0, 99) || 1 }
  };
}
const low = (s) => String(s || '').toLowerCase().replace(/\s+/g, '');
// the score of each part (0..100), the facts behind it for the recruiter, and the total
function score(res, def = DEF) {
  const r = clean(res); const out = {}, facts = {};
  // typing: speed counts only as far as the text is right
  const want = def.typing.text, typed = r.typing.typed.trim();
  const acc = typed ? Math.max(0, 1 - distance(typed, want) / want.length) : 0;
  const wpm = r.typing.ms && typed ? (typed.length / 5) / (r.typing.ms / 60000) : 0;
  const typing = scale(wpm, 12, 40) * (acc >= 0.9 ? acc : acc * 0.6);
  // copy-paste: the three values exactly right, quickly, and moved with the clipboard rather than retyped
  const rightCopy = def.copy.items.filter((it, i) => (r.copy.values[i] || '').trim() === it.value).length;
  const copySpeed = r.copy.ms ? scale(r.copy.ms / 1000, 90, 25) : 0;
  const copy = (rightCopy / 3) * (0.5 * copySpeed + (r.copy.pastes >= 3 ? 30 : r.copy.pastes > 0 ? 15 : 0) + (r.copy.keyPastes >= 3 ? 20 : r.copy.keyPastes > 0 ? 10 : 0));
  out.keyboard = 0.6 * typing + 0.4 * copy;
  facts.keyboard = { wordsPerMinute: Math.round(wpm), accuracy: Math.round(acc * 100), triedToPaste: r.typing.pasted, copiedRight: rightCopy, copySeconds: r.copy.ms ? Math.round(r.copy.ms / 1000) : null, usedPaste: r.copy.pastes > 0, usedCtrlV: r.copy.keyPastes > 0 };
  // mouse: every target hit, quickly, without clicking beside it
  const done = r.mouse.hits / def.mouse.targets;
  out.mouse = r.mouse.avgMs ? Math.max(0, done * scale(r.mouse.avgMs, 1700, 650) - Math.min(40, r.mouse.misses * 4)) : 0;
  facts.mouse = { hits: r.mouse.hits, of: def.mouse.targets, misses: r.mouse.misses, averageMs: r.mouse.avgMs ? Math.round(r.mouse.avgMs) : null };
  // finding a load: the asked load's pickup place, time and rate, quickly; Ctrl+F is the quick way
  const row = def.find.rows.find((x) => x[0] === def.find.ask); const fv = r.find.values;
  const checks = [low(fv[0]).includes(low(row[1].split(',')[0])), low(fv[1]).replace(/(^|[a-z])0(\d:)/, '$1$2').includes(low(row[3].split(' ').slice(1).join(' '))), String(fv[2] || '').replace(/\D/g, '') === row[4].replace(/\D/g, '')];
  const rightFind = checks.filter(Boolean).length;
  out.find = (rightFind / 3) * ((r.find.ms ? 0.7 * scale(r.find.ms / 1000, 120, 25) : 0) + (r.find.ctrlF ? 30 : 0));
  const tookOther = def.find.rows.some((x) => x[0] !== def.find.ask && String(fv[2] || '').replace(/\D/g, '') && x[4].replace(/\D/g, '') === String(fv[2]).replace(/\D/g, ''));
  facts.find = { right: rightFind, of: 3, seconds: r.find.ms ? Math.round(r.find.ms / 1000) : null, usedCtrlF: r.find.ctrlF, wrongRow: !checks[2] && tookOther };
  // differences: each one found counts, each wrong pick takes one away
  const different = def.diff.rows.map((x, i) => (x[0] !== x[1] ? i : -1)).filter((i) => i >= 0);
  const found = r.diff.picked.filter((i) => different.includes(i)).length, wrongPick = r.diff.picked.length - found;
  out.attention = Math.max(0, ((found - wrongPick) / different.length) * 100);
  facts.attention = { found, of: different.length, wrong: wrongPick, seconds: r.diff.ms ? Math.round(r.diff.ms / 1000) : null };
  // decisions: right by the rule, inside the time
  const rightN = def.decide.rounds.filter((round, i) => r.decide.answers[i] === rightIn(round)).length;
  const times = r.decide.ms.filter((v) => v !== null && v !== undefined);
  out.decide = (rightN / def.decide.rounds.length) * 100;
  facts.decide = { right: rightN, of: def.decide.rounds.length, unanswered: def.decide.rounds.length - r.decide.answers.filter((v) => v !== null && v !== undefined).length, averageSeconds: times.length ? Math.round(times.reduce((s, v) => s + v, 0) / times.length / 100) / 10 : null };
  // drivers' questions, answered right from today's notes while the loads kept coming
  const qs = def.decide.questions, rep = r.decide.replies;
  const rightQ = qs.filter((q, i) => rep[i] && rep[i].pick === q.right && rep[i].ms !== null && rep[i].ms <= def.decide.ack * 1000).length;
  const wrongQ = qs.filter((q, i) => rep[i] && rep[i].pick !== null && rep[i].pick !== q.right).length;
  out.multi = (rightQ / qs.length) * 100;
  facts.multi = { answeredRight: rightQ, wrong: wrongQ, missed: qs.length - rightQ - wrongQ, of: qs.length };
  const parts = Object.fromEntries(Object.keys(WEIGHTS).map((k) => [k, Math.round(out[k])]));
  const total = Math.round(Object.keys(WEIGHTS).reduce((s, k) => s + out[k] * WEIGHTS[k] / 100, 0));
  // results no hand produces: the recruiter is told, the score is left as measured
  const tooFast = [];
  if (wpm > 130) tooFast.push('typing');
  if (rightCopy === 3 && r.copy.ms !== null && r.copy.ms < 5000) tooFast.push('moving the data');
  if (r.mouse.hits >= 6 && r.mouse.avgMs !== null && r.mouse.avgMs < 280) tooFast.push('the mouse targets');
  if (rightFind === 3 && r.find.ms !== null && r.find.ms < 4000) tooFast.push('finding the load');
  if (found >= 4 && r.diff.ms !== null && r.diff.ms < 6000) tooFast.push('comparing the lists');
  if (rightN >= 8 && times.length && times.reduce((a, v) => a + v, 0) / times.length < 700) tooFast.push('the decisions');
  return { total, parts, facts, below: total < MINIMUM, tooFast, screen: r.screen };
}
// a stored result -> what the recruiter sees
const view = (row) => (row.stage2 ? { ...score(row.stage2, defOf(row.stage2_seed)), at: row.stage2_at, where: row.stage2_where || '', starts: row.stage2_starts || 1, startedAt: row.stage2_started_at || null } : null);

module.exports = { DEF, MINUTES, MAX_STARTS, PARTS, WEIGHTS, MINIMUM, make, defOf, forPage, clean, score, view, rightIn };
