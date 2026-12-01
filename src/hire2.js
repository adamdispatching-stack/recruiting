// Stage 2 of dispatcher hiring: a short test on a computer, for applicants who passed stage 1. It measures how the
// person handles a keyboard and a mouse, and a few things the job needs every minute: noticing differences, deciding
// by a rule under time pressure, and answering an interruption without dropping the main task.
// The page measures (times, what was typed, what was clicked) and sends the raw results once; the score is worked out
// here, so the same results always give the same score. The numbers come from the applicant's own browser, so a test
// done at home is a signal, not proof: the recruiter marks whether it was done in the office.
const PARTS = { keyboard: 'Typing and copy-paste', mouse: 'Mouse', attention: 'Spotting differences', decide: 'Decisions by a rule', multi: 'Handling interruptions' };
const WEIGHTS = { keyboard: 30, mouse: 15, attention: 20, decide: 20, multi: 15 };
const MINIMUM = 50;

const DEF = {
  minutes: 6,
  typing: { text: 'Driver Ivan is at the shipper in Atlanta. Loading will take 2 more hours. The new delivery time is 9:30 AM tomorrow. I will update you at 4:00 PM.' },
  copy: { items: [{ label: 'Load number', value: 'NW-77410-KX' }, { label: 'Pickup address', value: '2750 Industrial Pkwy, Atlanta, GA 30318' }, { label: 'Shipper phone', value: '+1 (404) 555-0142' }] },
  mouse: { targets: 12 },
  diff: { seconds: 75, rows: [
    ['BR-48213 · Atlanta, GA · Tue 10:00 AM', 'BR-48213 · Atlanta, GA · Tue 10:00 AM'],
    ['NW-5521 · Memphis, TN · Tue 6:00 PM', 'NW-5512 · Memphis, TN · Tue 6:00 PM'],
    ['KX-90417 · Columbus, OH · Wed 7:30 AM', 'KX-90417 · Columbus, OH · Wed 7:30 AM'],
    ['RT-33108 · Nashville, TN · Wed 3:00 PM', 'RT-33108 · Nashville, TN · Wed 3:00 AM'],
    ['PL-70266 · Charlotte, NC · Thu 9:15 AM', 'PL-70266 · Charlotte, NC · Thu 9:15 AM'],
    ['DM-15540 · Richmond, VA · Thu 1:45 PM', 'DM-15540 · Richmond, VA · Thu 1:45 PM'],
    ['HS-62093 · Newark, NJ · Fri 5:20 AM', 'HS-62093 · Newark, NY · Fri 5:20 AM'],
    ['TB-48877 · Pittsburgh, PA · Fri 11:00 AM', 'TB-48877 · Pittsburgh, PA · Fri 11:00 AM'],
    ['VC-20931 · Baltimore, MD · Sat 8:40 AM', 'VC-20931 · Baltimore, MD · Sat 8:10 AM'],
    ['QE-77125 · Allentown, PA · Sat 2:30 PM', 'QE-71725 · Allentown, PA · Sat 2:30 PM']] },
  // each round: the pickup is in "due" minutes; pick the closest FREE driver who gets there in time, else the supervisor
  decide: { seconds: 12, rule: 'Give the load to the closest FREE driver who can be there before the pickup time. If no free driver can make it, choose "Tell the supervisor".',
    rounds: [
      { due: 30, drivers: [['Ivan', 20, true], ['Sara', 12, true], ['Tom', 45, true]] },
      { due: 25, drivers: [['Andre', 10, false], ['Elena', 22, true], ['Marcus', 28, true]] },
      { due: 15, drivers: [['Ivan', 18, true], ['Sara', 40, true], ['Tom', 9, false]] },
      { due: 40, drivers: [['Andre', 35, true], ['Elena', 38, true], ['Marcus', 12, false]] },
      { due: 20, drivers: [['Ivan', 6, false], ['Sara', 19, true], ['Tom', 14, true]] },
      { due: 10, drivers: [['Andre', 12, true], ['Elena', 5, false], ['Marcus', 30, true]] },
      { due: 45, drivers: [['Ivan', 44, true], ['Sara', 50, true], ['Tom', 20, false]] },
      { due: 35, drivers: [['Andre', 36, true], ['Elena', 8, false], ['Marcus', 33, true]] },
      { due: 18, drivers: [['Ivan', 25, true], ['Sara', 20, true], ['Tom', 3, false]] },
      { due: 30, drivers: [['Andre', 15, true], ['Elena', 15, false], ['Marcus', 9, true]] }],
    // while deciding, a message pops up after these rounds (0-based) and must be acknowledged within "ack" seconds
    interrupts: [1, 4, 6, 8], ack: 6 }
};
// the right choice in a round: the index of the driver, or 'sup'
const rightIn = (r) => { let best = -1; r.drivers.forEach((d, i) => { if (d[2] && d[1] <= r.due && (best < 0 || d[1] < r.drivers[best][1])) best = i; }); return best < 0 ? 'sup' : best; };
const DIFFERENT = DEF.diff.rows.map((r, i) => (r[0] !== r[1] ? i : -1)).filter((i) => i >= 0);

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
  r = r && typeof r === 'object' ? r : {}; const t = r.typing || {}, c = r.copy || {}, m = r.mouse || {}, d = r.diff || {}, x = r.decide || {};
  const list = (v, n, f) => (Array.isArray(v) ? v.slice(0, n).map(f) : []);
  return {
    typing: { typed: String(t.typed || '').slice(0, 400), ms: num(t.ms, 0, 600000), pasted: t.pasted === true },
    copy: { values: list(c.values, 3, (v) => String(v || '').slice(0, 120)), ms: num(c.ms, 0, 600000), pastes: num(c.pastes, 0, 50) || 0, keyPastes: num(c.keyPastes, 0, 50) || 0, typedChars: num(c.typedChars, 0, 2000) || 0 },
    mouse: { hits: num(m.hits, 0, 50) || 0, misses: num(m.misses, 0, 200) || 0, avgMs: num(m.avgMs, 0, 60000) },
    diff: { picked: [...new Set(list(d.picked, 20, (v) => num(v, 0, 50)).filter((v) => v !== null))], ms: num(d.ms, 0, 600000) },
    decide: { answers: list(x.answers, DEF.decide.rounds.length, (v) => (v === 'sup' ? 'sup' : v === null || v === undefined ? null : num(v, 0, 5))), ms: list(x.ms, DEF.decide.rounds.length, (v) => num(v, 0, 60000)), acks: list(x.acks, DEF.decide.interrupts.length, (v) => (v === null || v === undefined ? null : num(v, 0, 60000))) },
    screen: { w: num((r.screen || {}).w, 0, 10000), h: num((r.screen || {}).h, 0, 10000), touch: (r.screen || {}).touch === true, starts: num((r.screen || {}).starts, 0, 99) || 1 }
  };
}
// the score of each part (0..100), the facts behind it for the recruiter, and the total
function score(res) {
  const r = clean(res); const out = {}, facts = {};
  // typing: speed counts only as far as the text is right
  const want = DEF.typing.text, typed = r.typing.typed.trim();
  const acc = typed ? Math.max(0, 1 - distance(typed, want) / want.length) : 0;
  const wpm = r.typing.ms && typed ? (typed.length / 5) / (r.typing.ms / 60000) : 0;
  const typing = scale(wpm, 12, 40) * (acc >= 0.9 ? acc : acc * 0.6);
  // copy-paste: the three values exactly right, quickly, and moved with the clipboard rather than retyped
  const rightCopy = DEF.copy.items.filter((it, i) => (r.copy.values[i] || '').trim() === it.value).length;
  const copySpeed = r.copy.ms ? scale(r.copy.ms / 1000, 90, 25) : 0;
  const copy = (rightCopy / 3) * (0.5 * copySpeed + (r.copy.pastes >= 3 ? 30 : r.copy.pastes > 0 ? 15 : 0) + (r.copy.keyPastes >= 3 ? 20 : r.copy.keyPastes > 0 ? 10 : 0));
  out.keyboard = 0.6 * typing + 0.4 * copy;
  facts.keyboard = { wordsPerMinute: Math.round(wpm), accuracy: Math.round(acc * 100), triedToPaste: r.typing.pasted, copiedRight: rightCopy, copySeconds: r.copy.ms ? Math.round(r.copy.ms / 1000) : null, usedPaste: r.copy.pastes > 0, usedCtrlV: r.copy.keyPastes > 0 };
  // mouse: every target hit, quickly, without clicking beside it
  const done = r.mouse.hits / DEF.mouse.targets;
  out.mouse = r.mouse.avgMs ? Math.max(0, done * scale(r.mouse.avgMs, 1700, 650) - Math.min(40, r.mouse.misses * 4)) : 0;
  facts.mouse = { hits: r.mouse.hits, of: DEF.mouse.targets, misses: r.mouse.misses, averageMs: r.mouse.avgMs ? Math.round(r.mouse.avgMs) : null };
  // differences: each one found counts, each wrong pick takes one away
  const found = r.diff.picked.filter((i) => DIFFERENT.includes(i)).length, wrongPick = r.diff.picked.length - found;
  out.attention = Math.max(0, ((found - wrongPick) / DIFFERENT.length) * 100);
  facts.attention = { found, of: DIFFERENT.length, wrong: wrongPick, seconds: r.diff.ms ? Math.round(r.diff.ms / 1000) : null };
  // decisions: right by the rule, inside the time
  const rightN = DEF.decide.rounds.filter((round, i) => r.decide.answers[i] === rightIn(round)).length;
  const times = r.decide.ms.filter((v) => v !== null && v !== undefined);
  out.decide = (rightN / DEF.decide.rounds.length) * 100;
  facts.decide = { right: rightN, of: DEF.decide.rounds.length, unanswered: DEF.decide.rounds.length - r.decide.answers.filter((v) => v !== null && v !== undefined).length, averageSeconds: times.length ? Math.round(times.reduce((s, v) => s + v, 0) / times.length / 100) / 10 : null };
  // interruptions: acknowledged in time, without the decisions suffering
  const acked = r.decide.acks.filter((v) => v !== null && v !== undefined && v <= DEF.decide.ack * 1000).length;
  out.multi = (acked / DEF.decide.interrupts.length) * 100;
  facts.multi = { answeredInTime: acked, of: DEF.decide.interrupts.length };
  const parts = Object.fromEntries(Object.keys(WEIGHTS).map((k) => [k, Math.round(out[k])]));
  const total = Math.round(Object.keys(WEIGHTS).reduce((s, k) => s + out[k] * WEIGHTS[k] / 100, 0));
  // results no hand produces: the recruiter is told, the score is left as measured
  const tooFast = [];
  if (wpm > 130) tooFast.push('typing');
  if (rightCopy === 3 && r.copy.ms !== null && r.copy.ms < 5000) tooFast.push('moving the data');
  if (r.mouse.hits >= 6 && r.mouse.avgMs !== null && r.mouse.avgMs < 280) tooFast.push('the mouse targets');
  if (found >= 4 && r.diff.ms !== null && r.diff.ms < 6000) tooFast.push('comparing the lists');
  if (rightN >= 8 && times.length && times.reduce((a, v) => a + v, 0) / times.length < 700) tooFast.push('the decisions');
  return { total, parts, facts, below: total < MINIMUM, tooFast, screen: r.screen };
}
// a stored result -> what the recruiter sees
const view = (row) => (row.stage2 ? { ...score(row.stage2), at: row.stage2_at, where: row.stage2_where || '' } : null);

module.exports = { DEF, PARTS, WEIGHTS, MINIMUM, clean, score, view, rightIn };
