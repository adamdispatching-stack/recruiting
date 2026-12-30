// The weekly dispatcher tournament (#/tour): join for XP, sit the round against the clock (each case, then its twist),
// the AI's verdict on the cases and on four traits, the board. An admin sets it up, reads the answers and confirms the winner.
(() => {
  const { esc, view, S, api, header, toast } = App;
  const num = (n) => Number(n || 0).toLocaleString('en-US');
  const money = (n) => `${num(n)} UZS`;
  const dayName = (ymd, opts) => (ymd ? new Date(ymd + 'T12:00:00Z').toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'long', month: 'short', day: 'numeric', ...opts }) : '');
  const weekName = (w) => `week of ${dayName(w, { weekday: undefined })}`;
  const one = (n) => (Math.round(n * 10) / 10).toString();
  let timer = 0;

  // ---------- the result of one player: the score, the traits, each case with the judge's notes ----------
  const bar = (v) => `<i class="tr-bar"><i style="width:${Math.max(0, Math.min(100, v * 10))}%"></i></i>`;
  function resultHtml(x) {
    if (!x) return '';
    if (x.missed) return '<div class="gm-res info"><b>You did not play this round</b>The entry was used. Next week starts on Monday.</div>';
    if (x.failed) return '<div class="gm-res info"><b>Your answers could not be judged</b>The manager has been told and will look at them.</div>';
    return `<div class="tr-score"><b>${one(x.score)}</b><span>of 100</span><small>Cases ${one(x.cases)} of 40 · Essay ${one(x.essayPts)} of 10 · Traits ${one(x.traitPts)} of 50</small></div>
      ${x.overall ? `<p class="tr-over">${esc(x.overall)}</p>` : ''}
      <h3>The four traits</h3>
      <div class="tr-traits">${x.traits.map((t) => `<div class="tr-trait"><p><b>${esc(t.name)}</b><span>${one(t.score)} of 10</span></p>${bar(t.score)}
        <p class="tr-why"><b>In your answers (${t.answers} of 10)</b>${esc(t.why)}</p>
        ${t.work === null ? '<p class="tr-why mut"><b>From your real work</b>Not enough to go on yet, so this trait counts from the answers only.</p>' : `<p class="tr-why"><b>From your real work (${one(t.work)} of 10)</b>${esc(t.workWhy || '')}</p>`}</div>`).join('')}</div>
      <h3>Case by case</h3>
      ${x.list.map((c) => `<details class="gm-past tr-case"><summary>${c.n}. ${esc(c.title)} <small>${c.score} of 10${c.easy ? ' · took the easy way out' : ''}${c.saw ? ' · saw the hidden problem' : ''}</small></summary>
        <p class="gm-ask">${esc(c.situation)}</p><div class="gm-mine"><b>Your first answer</b>${esc(c.first) || '<i>No answer</i>'}</div>
        <p class="gm-ask tr-tw"><b>The twist</b>${esc(c.twist)}</p><div class="gm-mine"><b>Your answer to the twist</b>${esc(c.second) || '<i>No answer</i>'}</div>
        <div class="gm-res ${c.score >= 7 ? 'ok' : 'info'}"><b>The judge</b>${esc(c.note)}</div>${c.better ? `<div class="gm-res ok"><b>A stronger answer</b>${esc(c.better)}</div>` : ''}</details>`).join('')}
      ${x.essay ? `<details class="gm-past tr-case"><summary>The essay <small>${x.essay.score} of 10</small></summary><p class="gm-ask">${esc(x.essay.question)}</p><div class="gm-mine"><b>Your essay</b>${esc(x.essay.text) || '<i>No essay</i>'}</div>${x.essay.note ? `<div class="gm-res ${x.essay.score >= 7 ? 'ok' : 'info'}"><b>The judge</b>${esc(x.essay.note)}</div>` : ''}</details>` : ''}`;
  }
  const boardHtml = (b) => `<ol class="tr-board">${b.map((p) => `<li class="${p.me ? 'me' : ''}${p.won ? ' won' : ''}"><i>${p.rank || '–'}</i><span>${esc(p.name)}${p.won ? ' <em>winner</em>' : ''}${p.me ? ' <em class="you">you</em>' : ''}</span><b>${p.score === null ? (p.played ? 'not judged' : 'did not play') : one(p.score)}</b></li>`).join('')}</ol>`;
  // a finished tournament: the winner, the board, my own result
  const endHtml = (e, title) => (e.state !== 'done' ? `<section class="gm-part"><p class="gm-kick">${esc(title)}</p><h2 style="margin-top:0">The answers are being checked</h2><p class="gm-tip" style="margin:0">The AI judges every player the same way, without names. Then the manager reads the top answers and confirms the winner. You get a notice.</p></section>`
    : `<section class="gm-part"><p class="gm-kick">${esc(title)}<span>${money(e.prize)}</span></p><h2 style="margin-top:0">${e.winner ? `${esc(e.winner)} won` : 'No winner this time'}</h2>${boardHtml(e.board)}</section>
      ${e.result ? `<section class="gm-part tr-mine"><p class="gm-kick">Your result</p>${resultHtml(e.result)}</section>` : ''}`);

  // ---------- the round itself ----------
  const draftKey = (r) => `tour:${r.week}:${r.me.step}:${r.me.phase}`;
  function playHtml(r) {
    const m = r.me, c = m.now; let draft = ''; try { draft = sessionStorage.getItem(draftKey(r)) || ''; } catch (e) { /* no storage: nothing kept */ }
    if (!draft) draft = m.draft || '';
    if (c.essay) return `<section class="gm-part tr-play"><p class="gm-kick">The essay · last part<span id="tr-clock" data-end="${esc(m.endsAt)}"></span></p>
      <h2 style="margin-top:0">A short essay about your own work</h2><p class="gm-ask">${esc(c.question)}</p>
      <label class="fq" for="tr-a">Your essay, ${c.minWords} to 200 words. A real moment, in your own words.</label>
      <textarea id="tr-a" maxlength="${c.max}" rows="10" data-step="${m.step}" data-phase="essay" data-min="${c.minWords}" placeholder="What happened, what you did, what you do differently now.">${esc(draft)}</textarea>
      <p class="tr-count" id="tr-count"></p>
      <button type="button" class="gm-next" data-act="trSend">Send the essay and finish</button>
      <button type="button" class="tr-skip" data-act="trSkip">Skip the essay (no points for it)</button>
      <p class="gm-tip" style="margin:12px 0 0">The judge looks for honesty and detail, not for perfect English. General statements earn nothing.</p></section>`;
    return `<section class="gm-part tr-play"><p class="gm-kick">Case ${m.step} of ${r.cases}${m.phase === 'twist' ? ' · the twist' : ''}<span id="tr-clock" data-end="${esc(m.endsAt)}"></span></p>
      <h2 style="margin-top:0">${esc(c.title)}</h2><p class="gm-ask">${esc(c.situation)}</p>
      ${m.phase === 'twist' ? `<div class="gm-mine"><b>Your first answer</b>${esc(c.first) || '<i>No answer</i>'}</div><p class="gm-ask tr-tw"><b>Now this happens</b>${esc(c.twist)}</p>` : ''}
      <label class="fq" for="tr-a">${m.phase === 'twist' ? 'What do you do now, and what exactly do you write or say?' : 'What do you do first, and what exactly do you write or say? Add why.'}</label>
      <textarea id="tr-a" maxlength="1500" rows="7" data-step="${m.step}" data-phase="${m.phase}" placeholder="Your move, the words you would use, and the reason.">${esc(draft)}</textarea>
      <button type="button" class="gm-next" data-act="trSend">Send and go on</button>
      <button type="button" class="tr-skip" data-act="trSkip">Skip this one (no points for it)</button>
      <p class="gm-tip" style="margin:12px 0 0">You cannot come back to an answer once it is sent. The clock does not stop if you leave the page. When the time runs out, what you have written so far is taken as your answer.</p></section>`;
  }
  function tickClock() {
    const el = document.getElementById('tr-clock'); if (!el) { clearInterval(timer); timer = 0; return; }
    const left = Math.round((new Date(el.dataset.end) - Date.now()) / 1000);
    if (left <= 3 && !el.dataset.kept) { el.dataset.kept = '1'; keep(); } // the last words, just before the end
    if (left <= 0) { clearInterval(timer); timer = 0; toast('Time is up. What you wrote is in.'); setTimeout(() => App.render(), 1200); return; }
    el.textContent = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')} left`; el.classList.toggle('low', left < 300);
  }

  // what is typed is kept on the server every few seconds, so nothing is lost when the time or the battery runs out
  let keepT = 0, pasted = 0;
  function keep() {
    clearTimeout(keepT); keepT = 0; const ta = document.getElementById('tr-a'); if (!ta || !ta.value.trim()) return;
    api('/api/train/tour/draft', { method: 'POST', body: { step: +ta.dataset.step, phase: ta.dataset.phase, text: ta.value, pasted } }).catch(() => {});
  }

  // ---------- the dispatcher's page ----------
  const rulesHtml = (r) => `<ul class="tr-rules">
      <li><b>${r.cases} hard cases and a short essay, ${r.minutes} minutes.</b> One sitting. Each case has a twist that comes after your first answer. The essay is about a real moment from your own work.</li>
      <li><b>Written answers only.</b> What you do, and the exact words you would use. The AI judges every player the same way and never sees the names.</li>
      <li><b>Half the score is the cases (40) and the essay (10)</b>: the right and safe move, clear words, nothing missed; and an honest, specific essay.</li>
      <li><b>Half is four traits</b>: ${r.traits.map((t) => esc(t.name.toLowerCase())).join(', ')}. Each one counts from your answers and essay, and from what you really did with your drivers lately.</li>
      <li><b>Same score: the faster round wins.</b> Your work counts from your own words: the manager sees how long each answer took and what was pasted.</li>
      <li><b>The manager confirms the winner</b> before the result is announced. The prize is paid by the company.</li>
      <li>Fewer than ${r.minPlayers} players by Saturday: the tournament is cancelled and the XP comes back.</li></ul>`;
  const traitsHtml = (r) => `<div class="tr-tlist">${r.traits.map((t) => `<p><b>${esc(t.name)}</b>${esc(t.what)}</p>`).join('')}</div>`;
  function bodyHtml(r) {
    const who = r.players && r.players.length ? `<p class="tr-who"><b>${r.players.length} in${r.state === 'open' ? ` (${r.minPlayers} needed)` : ''}:</b> ${r.players.map((p) => esc(p.name) + (p.me ? ' (you)' : '')).join(', ')}</p>` : (r.state === 'open' ? `<p class="tr-who">Nobody has joined yet. ${r.minPlayers} players are needed.</p>` : '');
    const hero = (kick, h, extra) => `<section class="gm-part tr-hero"><p class="gm-kick">${kick}<span>${r.week ? esc(weekName(r.week)) : ''}</span></p><div class="tr-prize"><b>${money(r.prize ?? r.next.prize)}</b><span>to the winner</span></div><h1>${h}</h1>${extra || ''}</section>`;
    if (r.state === 'none' || (!r.on && r.state !== 'live' && r.state !== 'done')) return hero('Weekly tournament', r.on ? 'The next tournament opens on Monday' : 'The tournament is switched off for now', `<p class="gm-tip" style="margin:0">Joining costs ${num(r.next.fee)} XP. You have ${num(r.balance)} XP.</p>`) + (r.on ? `<section class="gm-part">${rulesHtml({ ...r, minutes: r.next.minutes, minPlayers: r.next.minPlayers })}</section>` : '');
    if (r.state === 'open') return hero('Weekly tournament', r.joined ? 'You are in' : 'Join this week\'s tournament',
      `<p class="gm-tip" style="margin:0 0 12px">Join until Friday night. The round is open on ${esc(dayName(r.sat))} and ${esc(dayName(r.sun))} until ${esc(r.closeAt)}.</p>${who}
      ${r.joined ? '<p class="gm-res ok" style="margin-top:0"><b>Your place is booked</b>You get a notice when the round opens on Saturday.</p><button type="button" class="tr-skip" data-act="trLeave">Leave and take the XP back</button>'
        : !r.dispatcher ? '<p class="gm-tip" style="margin:0">Only dispatchers play.</p>'
        : r.short ? `<p class="gm-res info" style="margin-top:0"><b>You need ${num(r.short)} more XP</b>Joining costs ${num(r.fee)} XP and you have ${num(r.balance)}. The daily training earns it.</p>`
        : `<button type="button" class="gm-next" data-act="trJoin">Join for ${num(r.fee)} XP</button><p class="gm-tip" style="margin:10px 0 0">You have ${num(r.balance)} XP. The entry is taken now; it comes back only if the tournament is cancelled or you leave before Saturday.</p>`}`)
      + `<section class="gm-part"><h2 style="margin-top:0">How it works</h2>${rulesHtml(r)}${traitsHtml(r)}</section>`;
    if (r.state === 'cancelled') return hero('Weekly tournament', 'Cancelled this week', `<p class="gm-tip" style="margin:0">${esc(r.note || '')}. Every entry was returned. The next one opens on Monday.</p>`);
    if (r.state === 'live') {
      if (!r.joined) return hero('Weekly tournament', 'The round is running', `<p class="gm-tip" style="margin:0">Joining closed on Friday. The next tournament opens on Monday.</p>${who}`);
      const m = r.me;
      if (m.finished) return hero('Weekly tournament', 'Your answers are in', `<p class="gm-tip" style="margin:0">The round closes on ${esc(dayName(r.sun))} at ${esc(r.closeAt)}. Then every player is judged and the manager confirms the winner. You get a notice.</p>${who}`);
      if (!m.started && m.minutes < 1) return hero('Weekly tournament', 'The round has closed', `<p class="gm-tip" style="margin:0">You did not play this week. The next tournament opens on Monday.</p>${who}`);
      const short = m.minutes < r.minutes ? `<p class="gm-res info" style="margin-top:0"><b>Only ${m.minutes} minutes are left</b>The round closes for everyone at ${esc(r.closeAt)}, so you get ${m.minutes} minutes instead of ${r.minutes}.</p>` : '';
      if (!m.started) return hero('The round is open', 'Ready when you are', `<p class="gm-tip" style="margin:0 0 12px">Open until ${esc(dayName(r.sun))} ${esc(r.closeAt)}. You start the clock yourself, once.</p>${who}`)
        + `<section class="gm-part"><h2 style="margin-top:0">Before you start</h2>${rulesHtml(r)}${short}<button type="button" class="gm-next" data-act="trStart">Start my ${m.minutes} minutes</button><p class="gm-tip" style="margin:10px 0 0">Pick a time when nobody needs you for ${m.minutes} minutes. Once started, the clock runs to the end.</p></section>`;
      return playHtml(r);
    }
    if (r.state === 'judging' || r.state === 'review') return endHtml({ state: r.state }, 'This week\'s tournament') + (who ? `<section class="gm-part">${who}</section>` : '');
    return endHtml(r, `Tournament, ${weekName(r.week)}`);
  }

  // ---------- the admin's side ----------
  const STATE = { open: 'Open for joining', live: 'The round is running', judging: 'Being judged', review: 'Waiting for you to confirm the winner', done: 'Finished', cancelled: 'Cancelled' };
  const secs = (n) => (n === null || n === undefined ? 'no answer' : n < 60 ? `${n} s` : `${Math.floor(n / 60)} min ${n % 60} s`);
  function adminHtml(a) {
    const c = a.cfg;
    const setup = `<section class="gm-part"><h2 style="margin-top:0">Set-up</h2>
      <form id="tr-setup" class="tr-form"><label class="chk"><input type="checkbox" name="on" ${c.on ? 'checked' : ''}><span>Run a tournament every week</span></label>
        <label>Prize, UZS<input name="prize" type="number" min="0" step="1000" value="${c.prize}"></label><label>Entry, XP<input name="fee" type="number" min="0" value="${c.fee}"></label>
        <label>Players needed<input name="minPlayers" type="number" min="2" value="${c.minPlayers}"></label><label>Minutes for the round<input name="minutes" type="number" min="15" max="180" value="${c.minutes}"></label>
        <button class="gm-next" style="margin-top:6px">Save</button></form>
      <p class="gm-tip" style="margin:10px 0 0">A change counts from the next tournament: the one already open keeps its prize and entry. The website only records the prize as owed; you pay it yourself.${a.ai ? '' : ' <b>AI is off (no ANTHROPIC_API_KEY): no cases can be written and nothing can be judged.</b>'}</p></section>`;
    const week = (w) => {
      const top = w.entries.find((e) => e.score !== null);
      const un = w.entries.filter((e) => e.failed);
      const played = w.entries.filter((e) => e.started).length;
      const ent = w.entries.length ? w.entries.map((e, i) => `<details class="gm-past"><summary>${e.score !== null ? `${i + 1}. ` : ''}${esc(e.name)} <small>${e.score !== null ? `${one(e.score)} of 100${e.minutes ? ` · ${e.minutes} min` : ''}` : e.failed ? 'could not be judged' : e.finished ? 'answers in' : e.started ? 'playing now' : 'has not played'}${w.winnerId === e.userId ? ' · winner' : ''}</small></summary>
          ${e.result ? resultHtml(e.result).replace(/In your answers/g, 'In the answers').replace(/From your real work/g, 'From real work').replace(/Your (first answer|answer to the twist|essay)/g, 'The $1') : e.answers ? e.answers.map((x) => `<div class="gm-mine"><b>${esc(x.title)}</b>${esc(x.first) || '<i>No answer</i>'}${x.second ? `<br><br>${esc(x.second)}` : ''}</div>`).join('') + (e.essayText ? `<div class="gm-mine"><b>The essay</b>${esc(e.essayText)}</div>` : '') : '<p class="gm-tip">Nothing to show yet.</p>'}
          ${(e.pace || []).length ? `<p class="gm-tip"><b>Time for each answer (first, then the twist):</b> ${e.pace.map((p) => `case ${p.n}: ${secs(p.firstSec)}, ${secs(p.twistSec)}${p.pasted ? ` <b>(${p.pasted} letters pasted)</b>` : ''}`).join(' · ')}</p>` : ''}
          ${e.failed && w.state === 'review' ? `<button type="button" class="gm-go alt" data-act="trRejudge" data-id="${e.id}">Judge these answers again</button>` : ''}
          ${w.state === 'review' && e.score !== null && top && e.id !== top.id ? `<button type="button" class="gm-go alt" style="margin-top:10px" data-act="trConfirm" data-week="${w.week}" data-user="${e.userId}" data-name="${esc(e.name)}" data-un="${un.length}">Make ${esc(e.name)} the winner instead</button>` : ''}</details>`).join('') : '<p class="gm-tip">Nobody has joined.</p>';
      const cases = w.cases ? `<details class="gm-past"><summary>The ${w.cases.length} cases <small>and the essay question, with the judge's notes: do not share before the round</small></summary>${w.cases.map((cs) => `<h3>${cs.n}. ${esc(cs.title)} <small>(${esc(cs.trait)})</small></h3><p class="gm-ask">${esc(cs.situation)}</p><p class="gm-ask tr-tw"><b>The twist</b>${esc(cs.twist)}</p>
          <div class="gm-res info"><b>Hidden problem</b>${esc(cs.hidden)}</div><div class="gm-res info"><b>The easy way out</b>${esc(cs.easy)}</div><div class="gm-res ok"><b>A strong answer</b>${esc(cs.strong)}</div>`).join('')}
          ${w.essay ? `<h3>The essay question</h3><p class="gm-ask">${esc(w.essay.question)}</p><div class="gm-res info"><b>What the judge looks for</b>${esc(w.essay.looks)}</div>` : ''}
          ${w.state === 'open' ? `<button type="button" class="gm-go alt" style="margin-top:12px" data-act="trCases" data-week="${w.week}">Write new cases</button>` : ''}</details>`
        : w.state === 'open' ? `<p class="gm-tip">The cases are not written yet${a.ai ? (w.caseTries >= 8 ? ': the AI failed 8 times. Without cases the week is cancelled on Saturday' : ' (the AI writes them within a few minutes)') : ''}.</p>${a.ai ? `<button type="button" class="gm-go alt" data-act="trCases" data-week="${w.week}">Write the cases now</button>` : ''}` : '';
      const act = w.state === 'review' ? (un.length ? `<div class="gm-res info"><b>${un.length} not judged yet: ${un.map((e) => esc(e.name)).join(', ')}</b>They played and could still win. Judge them before you confirm.</div>${un.map((e) => `<button type="button" class="gm-go alt" data-act="trRejudge" data-id="${e.id}">Judge ${esc(e.name)} again</button>`).join('')}` : '') + (played === 1 ? '<div class="gm-res info"><b>Only one player played</b>Nobody to compare with. You can still confirm, or close it without a winner.</div>' : '') + (top ? `<div class="gm-res ok"><b>${esc(top.name)} leads with ${one(top.score)} of 100</b>Read the top answers below, then confirm. Nothing is announced until you do.</div>
          <button type="button" class="gm-next" data-act="trConfirm" data-week="${w.week}" data-user="${top.userId}" data-name="${esc(top.name)}" data-un="${un.length}">Confirm ${esc(top.name)} as the winner (${money(w.prize)})</button>` : '<div class="gm-res info"><b>Nobody could be judged</b>Judge the answers again below, or close it without a winner.</div>')
          + `<button type="button" class="tr-skip" data-act="trNone" data-week="${w.week}">Close without a winner</button>`
        : w.state === 'done' && w.winnerId ? (w.paid ? `<p class="gm-res ok"><b>Prize paid</b>${money(w.prize)}, marked by ${esc(w.paidBy || '')}.</p>` : `<p class="gm-res info"><b>Prize owed: ${money(w.prize)}</b>Pay it to the winner, then mark it here.</p><button type="button" class="gm-go alt" data-act="trPaid" data-week="${w.week}">Mark the prize as paid</button>`) : '';
      return `<section class="gm-part"><p class="gm-kick">${esc(weekName(w.week))}<span>${esc(STATE[w.state] || w.state)}</span></p><h2 style="margin-top:0">${w.entries.length} player${w.entries.length === 1 ? '' : 's'} · ${money(w.prize)} · ${num(w.fee)} XP to join</h2>
        ${w.note ? `<p class="gm-tip">${esc(w.note)}</p>` : ''}${act}${cases}<h3>Players</h3>${ent}</section>`;
    };
    return setup + (a.weeks.length ? a.weeks.map(week).join('') : '<section class="gm-part"><p class="gm-tip" style="margin:0">No tournament yet. The first one opens on the next Monday to Friday while it is switched on.</p></section>');
  }

  async function viewTour() {
    const live = App.drawing(); const admin = S.me.role === 'admin';
    const [r, a] = await Promise.all([api('/api/train/tour'), admin ? api('/api/train/tour/admin') : null]); if (!live()) return;
    document.title = 'Tournament · FleetHire';
    view.innerHTML = header('tour') + `<main><div class="gm gm-run tr">
      ${admin ? '<a class="back" href="#/training">← Dispatcher training</a>' : '<a class="back" href="#/me">← My profile</a>'}
      ${admin ? `<section class="gm-part tr-hero"><p class="gm-kick">Dispatcher tournament</p><div class="tr-prize"><b>${money(a.cfg.prize)}</b><span>to the winner, every week</span></div><h1>Weekly tournament</h1><p class="gm-tip" style="margin:0">Dispatchers join for XP from Monday to Friday and play on the weekend. The AI judges; you confirm the winner.</p></section>` + adminHtml(a) : bodyHtml(r)}
      ${!admin && r.prev ? `<h2>Last week</h2>${endHtml(r.prev, `Tournament, ${weekName(r.prev.week)}`)}` : ''}
      ${r.past.length ? `<h2>Winners so far</h2><section class="gm-part"><ol class="tr-board past">${r.past.map((p) => `<li><i>★</i><span>${esc(p.winner)} <em class="you">${esc(weekName(p.week))} · ${p.players} players</em></span><b>${p.score === null ? '' : one(p.score)}</b></li>`).join('')}</ol></section>` : ''}
    </div></main>`;
    clearInterval(timer); timer = 0; if (document.getElementById('tr-clock')) { tickClock(); timer = setInterval(tickClock, 1000); }
    const ta = document.getElementById('tr-a'); const cnt = document.getElementById('tr-count');
    const count = () => { if (!cnt) return; const n = (ta.value.trim().match(/\S+/g) || []).length; cnt.textContent = `${n} word${n === 1 ? '' : 's'}${n < +ta.dataset.min ? ` · ${+ta.dataset.min - n} more needed` : ''}`; }; if (ta && cnt) count();
    pasted = 0; clearTimeout(keepT); keepT = 0;
    if (ta) ta.addEventListener('paste', (e) => { pasted += String((e.clipboardData && e.clipboardData.getData('text')) || '').length; });
    if (ta) ta.addEventListener('input', () => { count(); if (!keepT) keepT = setTimeout(keep, 4000); try { sessionStorage.setItem(`tour:${r.week}:${ta.dataset.step}:${ta.dataset.phase}`, ta.value); } catch (e) { /* no storage */ } });
    const f = document.getElementById('tr-setup'); if (f) f.onsubmit = async (e) => { e.preventDefault(); const d = new FormData(f);
      try { await api('/api/train/tour/setup', { method: 'POST', body: { on: !!d.get('on'), prize: d.get('prize'), fee: d.get('fee'), minPlayers: d.get('minPlayers'), minutes: d.get('minutes') } }); toast('Saved'); App.render(); } catch (er) { toast(er.message || 'Could not save', true); } };
  }
  const post = async (b, url, body, done) => { b.disabled = true; try { await api(url, { method: 'POST', body: body || {} }); if (done) toast(done); App.render(); } catch (e) { b.disabled = false; toast(e.message || 'Could not do that', true); if (e.data && (e.data.over || e.data.stale)) App.render(); } };
  App.on('trJoin', (b) => post(b, '/api/train/tour/join', {}, 'You are in'));
  App.on('trLeave', (b) => post(b, '/api/train/tour/leave', {}, 'You left. The XP is back.'));
  App.on('trStart', (b) => post(b, '/api/train/tour/start'));
  const send = (b, skip) => { const ta = document.getElementById('tr-a'); if (!ta) return; const v = ta.value.trim();
    const nw = (v.match(/\S+/g) || []).length;
    if (!skip && ta.dataset.phase === 'essay' && nw < +ta.dataset.min) return toast(`The essay needs at least ${ta.dataset.min} words: you have ${nw}`, true);
    if (!skip && ta.dataset.phase !== 'essay' && v.length < 30) return toast('Write what you do and the words you use. To leave it empty, use Skip.', true);
    return post(b, '/api/train/tour/answer', { step: +ta.dataset.step, phase: ta.dataset.phase, text: skip ? '' : v, skip: !!skip, pasted }); };
  App.on('trSend', (b) => send(b, false));
  App.on('trSkip', (b) => { if (b.dataset.sure) return send(b, true); b.dataset.sure = '1'; b.textContent = 'Tap again to skip: this answer gets no points'; return null; });
  App.on('trConfirm', (b) => { if (b.dataset.sure) return post(b, '/api/train/tour/confirm', { week: b.dataset.week, userId: +b.dataset.user, anyway: +b.dataset.un > 0 }, 'Winner confirmed and announced'); b.dataset.sure = '1'; b.textContent = `Tap again: ${b.dataset.name} wins${+b.dataset.un ? `, with ${b.dataset.un} not judged,` : ''} and every player is told`; return null; });
  App.on('trNone', (b) => { if (b.dataset.sure) return post(b, '/api/train/tour/confirm', { week: b.dataset.week, none: true, anyway: true }, 'Closed without a winner'); b.dataset.sure = '1'; b.textContent = 'Tap again to close it without a winner'; return null; });
  App.on('trPaid', (b) => post(b, '/api/train/tour/paid', { week: b.dataset.week }, 'Marked as paid'));
  App.on('trCases', (b) => { b.textContent = 'Writing new cases…'; return post(b, '/api/train/tour/cases', { week: b.dataset.week }, 'New cases written'); });
  App.on('trRejudge', (b) => { b.textContent = 'Judging…'; return post(b, '/api/train/tour/rejudge', { id: +b.dataset.id }, 'Judged'); });
  App.route(/^#[/]tour$/, viewTour);
})();
