// Dispatcher hiring (admins only): invitations to send in Telegram, every application ranked by score, and one
// applicant's answers with the AI's marks, your own marks, private notes and the interview scorecard. One page.
(() => {
  const { $, esc, view, S, api, toast, on, onChange, header, dialog, route, go, plural } = App;
  const when = (iso) => (iso ? new Date(iso).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '');
  const day = (iso) => (iso ? new Date(iso).toLocaleDateString([], { month: 'short', day: 'numeric' }) : '');
  const ST = { 'In progress': 'prog', 'Needs review': 'review', Shortlisted: 'short', Interview: 'iv', Probation: 'prob', Hired: 'hired', 'Not selected': 'no' };
  const stBadge = (s) => `<span class="hist ${ST[s] || ''}">${esc(s)}</span>`;
  const INV = { active: 'Not opened yet', 'in progress': 'In progress', submitted: 'Submitted', expired: 'Expired', revoked: 'Cancelled' };
  const LV = ['Missing', 'Weak', 'Acceptable', 'Strong'];
  const scoreCls = (n) => (n === null || n === undefined ? '' : n >= 75 ? 'hi' : n >= 50 ? 'mid' : 'lo');
  const bar = (n) => (n === null || n === undefined ? '<span class="none">–</span>' : `<span class="hibar ${scoreCls(n)}" title="${n} of 100"><i style="width:${n}%"></i></span><b>${n}</b>`);
  const copy = async (text, said) => {
    try { await navigator.clipboard.writeText(text); } catch (e) { const t = document.createElement('textarea'); t.value = text; document.body.appendChild(t); t.select(); document.execCommand('copy'); t.remove(); }
    toast(said || 'Copied');
  };
  let D = null; // the page's data
  const NEW = '~new'; // the filter "New messages" (the others are statuses)
  const F = { q: '', status: '', sort: 'score', inv: '' }; // what the lists are filtered by
  const ago = (iso) => { const m = Math.round((Date.now() - new Date(iso)) / 60000); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : day(iso); };
  const time = (v) => (v ? new Date(v).getTime() : 0);
  const wrote = () => D.apps.filter((a) => a.unread).sort((a, b) => time((b.lastMsg || {}).at) - time((a.lastMsg || {}).at));

  const REVIEW = 'Needs review';
  // finished the test and waits for a decision: the best score first
  const toReview = () => D.apps.filter((a) => a.status === REVIEW && a.submittedAt).sort((a, b) => (a.total === null) - (b.total === null) || ((a.below || []).length ? 1 : 0) - ((b.below || []).length ? 1 : 0) || (b.total || 0) - (a.total || 0) || time(a.submittedAt) - time(b.submittedAt));

  // shortlisted and finished the computer test in the last 3 days: they wait for the interview, the latest first
  const PASS = 'Shortlisted', FRESH_MS = 3 * 86400000;
  const fresh2 = (a) => a.status === PASS && !!a.stage2At && Date.now() - time(a.stage2At) < FRESH_MS;
  const doneWhen = (iso) => (Date.now() - time(iso) < 86400000 ? ago(iso) : when(iso));

  // ---------- the list of applications ----------
  function appRows() {
    const needle = F.q.trim().toLowerCase();
    const list = (F.status === NEW ? wrote() : D.apps.filter((a) => !F.status || a.status === F.status)).filter((a) => !needle || [a.name, a.telegram, a.city, a.label, a.ref].some((v) => String(v || '').toLowerCase().includes(needle)));
    const low = (a) => (a.below && a.below.length ? 1 : 0);
    if (F.status === NEW) return list; // the latest message first
    const first = (out) => (F.status === PASS ? [...out.filter(fresh2).sort((a, b) => time(b.stage2At) - time(a.stage2At)), ...out.filter((a) => !fresh2(a))] : out); // who just finished the computer test leads Shortlisted
    if (F.sort === 'score') return first(list.slice().sort((a, b) => (a.total === null) - (b.total === null) || low(a) - low(b) || (b.total === null ? -1 : b.total) - (a.total === null ? -1 : a.total) || time(b.submittedAt) - time(a.submittedAt) || b.id - a.id));
    return first(list.slice().sort((a, b) => time(b.submittedAt || b.savedAt) - time(a.submittedAt || a.savedAt)));
  }
  const pcCell = (a) => (a.stage2 === 'done' ? `<b class="${a.stage2Below ? 'hilow' : ''}" title="Computer test${a.stage2Where ? ', taken at ' + (a.stage2Where === 'office' ? 'the office' : 'home') : ''}">${a.stage2Total}</b>` : a.stage2 === 'open' ? '<span class="small mut" title="Open, not taken yet">Open</span>' : a.stage2 === 'blocked' ? '<span class="small hilow" title="Started twice without finishing">Stuck</span>' : '<span class="none">–</span>');
  const sel = new Set(); // ticked in the list
  const picked = () => appRows().filter((a) => sel.has(a.id)); // only what is on the screen: a search or a filter never acts on somebody hidden
  function bulkHtml() {
    const list = appRows(); if (!list.length) return ''; const n = picked().length; const ended = F.status === 'In progress' ? list.filter((a) => a.closed).length : 0;
    return `<label class="hiall"><input type="checkbox" data-ch="hiAll"${n === list.length ? ' checked' : ''}>${n ? `<b>${n} selected</b>` : `Select all ${list.length}`}</label>
      ${ended && ended < list.length && !n ? `<button type="button" class="linkbtn" data-act="hiEnded">Select the ${ended} whose link ran out</button>` : ''}
      ${n ? `<select data-ch="hiBulkStatus" aria-label="Set the status of the selected"><option value="">Set status</option>${D.statuses.filter((s) => s !== 'In progress').map((s) => `<option>${esc(s)}</option>`).join('')}</select><button type="button" class="btn danger sm" data-act="hiBulkDel">Delete</button><button type="button" class="linkbtn" data-act="hiNone">Clear</button>` : ''}`;
  }
  function drawBulk() { const el = $('#hi-bulk'); if (!el) return; el.innerHTML = bulkHtml(); el.hidden = !el.innerHTML; el.classList.toggle('on', !!picked().length); const all = el.querySelector('[data-ch=hiAll]'); const n = picked().length; if (all) all.indeterminate = n > 0 && n < appRows().length;
    document.querySelectorAll('#hi-list input[data-ch=hiSel]').forEach((x) => { x.checked = sel.has(+x.value); x.closest('tr').classList.toggle('sel', x.checked); }); }
  function listHtml() {
    const list = appRows();
    // the rank counts scored applications only, among everyone (not only the rows the filter leaves)
    const ranked = D.apps.filter((a) => a.total !== null).sort((a, b) => (a.below.length ? 1 : 0) - (b.below.length ? 1 : 0) || b.total - a.total || a.id - b.id).map((a) => a.id);
    if (!D.apps.length) return '<div class="hiempty"><b>No applicants yet</b><p>Make an invitation and send the link in Telegram. The person shows up here as soon as they start.</p></div>';
    if (!list.length) return F.status === NEW && !F.q.trim() ? '<div class="hiempty"><b>No new messages</b><p>You have read everything. When an applicant writes to the bot, it shows here.</p><button type="button" class="btn plain sm" data-act="hiFig" data-s="">Show all applicants</button></div>' : '<div class="hiempty"><b>Nobody here</b><p>No applicant matches this filter or search.</p><button type="button" class="btn plain sm" data-act="hiClear">Show all applicants</button></div>';
    const row = (a) => { const rank = ranked.indexOf(a.id) + 1;
      // the score of every part, for who wants it without opening the applicant
      const parts = a.cats ? Object.keys(D.cats).map((k) => `${D.short[k]}: ${a.cats[k] === null ? 'not marked' : a.cats[k]}`).join('\n') : '';
      const flags = [a.status === PASS && a.stage2At ? `<div class="small hidone${fresh2(a) ? ' on' : ''}" title="Finished the computer test ${esc(when(a.stage2At))}">PC test done ${esc(doneWhen(a.stage2At))}</div>` : '', a.closed ? '<div class="small mut">Invitation ended</div>' : '', a.below && a.below.length ? `<div class="small hilow">Low: ${esc(a.below.map((k) => D.short[k]).join(', '))}</div>` : '', a.invented ? '<div class="small hilow">Unconfirmed claim</div>' : ''].join('');
      return `<tr data-app="${a.id}" tabindex="0"${a.unread ? ' class="isnew"' : a.status === REVIEW ? ' class="isrev"' : fresh2(a) ? ' class="isdone"' : ''}><td class="hirk"><label class="hick"><input type="checkbox" data-ch="hiSel" value="${a.id}" aria-label="Select ${esc(a.name || a.ref)}"${sel.has(a.id) ? ' checked' : ''}></label>${rank ? `<span class="hirank${rank <= 3 ? ' top' : ''}" title="Place by score">${rank}</span>` : ''}</td>
        <td class="hiwho"><a class="nml" href="#/hiring?app=${a.id}"><b>${esc(a.name || 'No name yet')}</b></a>${a.unread ? `<span class="hinew">${a.unread} new</span>` : ''}<div class="small mut">${esc([a.telegram, a.city].filter(Boolean).join(' · ') || a.label || a.ref)}</div></td>
        <td class="hista">${stBadge(a.status)}${flags}</td>
        <td class="hiscore" title="${esc(parts)}">${a.submittedAt ? (a.total === null ? `<span class="small mut">${a.aiError ? 'AI could not score' : 'Not scored yet'}</span>` : bar(a.total)) : '<span class="none">–</span>'}</td>
        <td class="n hipc">${pcCell(a)}</td>
        <td class="hisumc">${a.unread && a.lastMsg ? `<div class="himsg" title="${esc(a.lastMsg.text)}"><b>Wrote ${esc(ago(a.lastMsg.at))}:</b> ${esc(a.lastMsg.text)}</div>` : `<div class="hisum" title="${esc(a.summary || '')}">${esc(a.summary || (a.submittedAt ? '' : `Still writing. Saved ${when(a.savedAt)}`))}</div>`}</td>
        <td class="small hisent">${a.submittedAt ? esc(day(a.submittedAt)) : ''}${a.notes ? `<div class="mut">${plural(a.notes, 'note')}</div>` : ''}</td></tr>`; };
    return `<table class="mini hitbl apps"><thead><tr><th>#</th><th>Applicant</th><th>Status</th><th title="Stage 1, the phone test">Phone test</th><th class="n" title="Stage 2, the computer test. It has its own score.">PC test</th><th>${F.status === NEW ? 'Message' : 'Summary'}</th><th>Sent</th></tr></thead><tbody>${list.map(row).join('')}</tbody></table>`;
  }
  // who wrote and is not read yet, on top of the page: the message itself, and one click to answer
  function reviewHtml() {
    const list = toReview(); if (!list.length || F.status === REVIEW || F.status === NEW) return '';
    const score = (a) => (a.total === null ? (a.aiError || !D.ai ? 'Not scored' : 'Being scored') : `<b class="${(a.below || []).length ? 'hilow' : ''}">${a.total}</b> of 100`);
    return `<section class="hinews rev" aria-label="Applicants to review"><h3><i aria-hidden="true"></i>${plural(list.length, 'applicant')} to review${list.length > 3 ? `<button type="button" class="linkbtn" data-act="hiFig" data-s="${REVIEW}">Show all ${list.length}</button>` : ''}</h3>
      <ul>${list.slice(0, 3).map((a) => `<li>${App.avatar(a.name, 'xs')}<a href="#/hiring?app=${a.id}"><b>${esc(a.name || a.ref)}</b><span class="himsgt">${esc(a.summary || 'Finished the phone test')}</span></a><span class="small mut">${score(a)} · ${esc(ago(a.submittedAt))}</span><a class="btn plain sm" href="#/hiring?app=${a.id}">Review</a></li>`).join('')}</ul></section>`;
  }
  function newsHtml() {
    const list = wrote(); if (!list.length || F.status === NEW) return '';
    return `<section class="hinews" aria-label="New messages"><h3><i aria-hidden="true"></i>New messages from ${plural(list.length, 'applicant')}${list.length > 3 ? `<button type="button" class="linkbtn" data-act="hiFig" data-s="${NEW}">Show all ${list.length}</button>` : ''}</h3>
      <ul>${list.slice(0, 3).map((a) => `<li>${App.avatar(a.name, 'xs')}<a href="#/hiring?tab=chat&app=${a.id}"><b>${esc(a.name || a.ref)}</b><span class="himsgt">${esc((a.lastMsg || {}).text || '')}</span></a><span class="small mut">${esc(ago((a.lastMsg || {}).at))}${a.unread > 1 ? ` · ${a.unread} new` : ''}</span><a class="btn plain sm" href="#/hiring?tab=chat&app=${a.id}">Reply</a></li>`).join('')}</ul></section>`;
  }
  function filtersHtml() {
    const n = (s) => D.apps.filter((a) => a.status === s).length; const nw = wrote().length; const f2 = D.apps.filter(fresh2).length;
    const b = (s, label, v, cls = '', more = '') => `<button type="button" class="hif${cls}${F.status === s ? ' on' : ''}" data-act="hiFig" data-s="${esc(s)}" aria-pressed="${F.status === s}">${label}<b>${v}</b>${more}</button>`;
    return b('', 'All', D.apps.length) + b(NEW, 'New messages', nw, nw ? ' new' : '') + D.statuses.map((s) => b(s, esc(s), n(s), s === REVIEW && n(s) ? ' rev' : '', s === PASS && f2 ? `<i class="hifd" title="Finished the computer test in the last 3 days">${f2} done</i>` : '')).join('');
  }
  // the parts that follow the filter and new messages, drawn again without touching the search box
  function drawList() { const w = $('#hi-list'); if (!w) return; $('#hi-news').innerHTML = reviewHtml() + newsHtml(); drawTabNew(); $('#hi-filters').innerHTML = filtersHtml(); w.innerHTML = listHtml(); drawBulk();
    document.querySelectorAll('.hisort button').forEach((x) => x.classList.toggle('on', x.dataset.v === F.sort)); $('.hisort').hidden = F.status === NEW; }
  function invHtml() {
    const list = D.invites.filter((i) => !F.inv || i.state === F.inv);
    if (!D.invites.length) return '<p class="hint">No invitations yet.</p>';
    if (!list.length) return '<p class="hint">No invitations in this state.</p>';
    return `<div class="scroll"><table class="mini hitbl"><thead><tr><th>Label</th><th>State</th><th>Made</th><th>Open until</th><th></th></tr></thead><tbody>${list.map((i) => `<tr>
      <td>${i.appId ? `<a class="nml" href="#/hiring?app=${i.appId}"><b>${esc(i.label || 'No label')}</b></a>` : `<b>${esc(i.label || 'No label')}</b>`}</td>
      <td><span class="hinv ${i.state.replace(' ', '')}">${INV[i.state]}</span>${i.state === 'active' && i.openedAt ? '<div class="small mut">Link opened</div>' : ''}</td>
      <td class="small">${esc(when(i.createdAt))}</td><td class="small">${esc(when(i.expiresAt))}</td>
      <td class="hiacts">${i.state === 'submitted' ? '' : `<button class="linkbtn" data-act="hiExtend" data-id="${i.id}">${i.state === 'expired' || i.state === 'revoked' ? 'Open again for 3 days' : 'Add 3 days'}</button>`}
        ${['active', 'in progress'].includes(i.state) ? `<button class="linkbtn red" data-act="hiRevoke" data-id="${i.id}">Cancel</button>` : ''}</td></tr>`).join('')}</tbody></table></div>`;
  }
  const roleMissing = () => ['shift', 'tz', 'pay', 'equipment'].filter((k) => !D.role[k] || /^Example:/.test(D.role[k]));
  function roleForm() {
    const r = D.role; const f = (k, label, ph, wide) => `<label class="fld${wide ? ' wide' : ''}">${label}<input type="text" id="hr-${k}" value="${esc(r[k] || '')}" placeholder="${esc(ph)}" maxlength="300"></label>`;
    const area = (k, label, rows, max) => `<label class="fld wide">${label}<textarea id="hr-${k}" rows="${rows}" maxlength="${max}">${esc(r[k] || '')}</textarea></label>`;
    return `<div class="higrid">${f('title', 'Job title', 'Dispatcher / Fleet Support')}${f('tz', 'Time zone of the shifts', 'For example: Tashkent time')}
      ${area('shift', 'Shifts, one per line (for example "Shift 1: 5:00 PM to 2:00 AM")', 3, 500)}${f('office', 'Office location (applicants get a map link)', 'For example: Korzinka Labzak, Tashkent', true)}${f('equipment', 'Where they work, and what they need', 'For example: in our office, we provide everything', true)}${area('pay', 'Pay, one step per line ("what: how much" shows as a row)', 6, 1000)}${area('terms', 'Good to know before they start (commitment, training fee)', 3, 1000)}${area('about', 'About the company and the role', 10, 4000)}
      <label class="fld">Assessment time shown, minutes<input type="number" id="hr-minutes" min="5" max="60" value="${r.minutes}"></label>
      <label class="fld">A new invitation stays open, days<input type="number" id="hr-expireDays" min="1" max="60" value="${D.expireDays}"></label></div>
      <button class="btn primary" data-act="hiRoleSave">Save the job details</button> <a class="btn plain" href="/apply" target="_blank" rel="noopener">See the code-entry page</a>`;
  }
  async function viewHiring(params) {
    if (S.me.role !== 'admin') return go('#/');
    const appId = +(params.get('app') || 0);
    if (params.get('tab') === 'chat') return viewChats(appId);
    if (appId) return viewApp(appId);
    sel.clear(); const live = App.drawing(); D = await api('/api/hire'); if (!live()) return;
    document.title = 'Dispatcher hiring · FleetHire';
    const tab = ['invites', 'job', 'probation'].includes(params.get('tab')) ? params.get('tab') : 'apps'; const miss = roleMissing();
    const botOpen = D.bot.link && D.bot.open;
    view.innerHTML = header('hiring') + `<main class="hiring">
      ${App.pageHead('Dispatcher hiring', 'Applicants are tested and ranked here. Who moves on is your decision.', `${botOpen ? '<button class="btn plain lg" data-act="hiCopyBot" title="One link for everybody: share it in a job post">Copy the job link</button>' : ''}<button class="btn primary lg" data-act="hiInvite">${App.plus} New invitation</button>`)}
      ${tabsHtml(tab, miss)}
      ${tab === 'apps' ? appsTab(miss) : tab === 'probation' ? '<div id="hp"></div>' : tab === 'invites' ? invTab() : jobTab(miss)}
    </main>`;
    drawProb();
    const qEl = $('#hi-q'); if (qEl) { qEl.oninput = () => { F.q = qEl.value; $('#hi-list').innerHTML = listHtml(); drawBulk(); }; drawList(); }
  }
  function tabsHtml(tab, miss = roleMissing()) {
    const openInv = D.invites.filter((i) => i.state === 'active').length; const nw = wrote().length;
    const t = (k, label, extra = '') => `<a href="#/hiring${k === 'apps' ? '' : '?tab=' + k}"${tab === k ? ' class="on" aria-current="page"' : ''}>${label}${extra}</a>`;
    return `<nav class="fbtabs hitabs" aria-label="Hiring pages">${t('apps', 'Applicants', `<span class="cnt">${D.apps.length}</span><span class="cnt rev" id="hi-tabrev" title="Applicants to review"${toReview().length ? '' : ' hidden'}>${toReview().length} to review</span>`)}${t('probation', 'Probation', onProb().length ? `<span class="cnt" title="People on probation">${onProb().length}</span>` : '')}${t('chat', 'Messages', `<span class="cnt new" id="hi-tabnew" title="Applicants with new messages"${nw ? '' : ' hidden'}>${nw}</span>`)}${t('invites', 'Invitations', openInv ? `<span class="cnt" title="Not opened yet">${openInv}</span>` : '')}${t('job', 'Job details', miss.length ? '<span class="cnt warn" title="Something is missing">!</span>' : '')}</nav>`;
  }
  function drawTabNew() { const b = $('#hi-tabnew'); if (b) { const n = wrote().length; b.textContent = n; b.hidden = !n; } const r = $('#hi-tabrev'); if (r) { const n = toReview().length; r.textContent = `${n} to review`; r.hidden = !n; } }

  // ---------- probation: everybody on trial, by shift, so nobody is forgotten ----------
  const PROB = 'Probation';
  const onProb = () => D.apps.filter((a) => a.status === PROB).sort((a, b) => String((a.prob || {}).end || '').localeCompare(String((b.prob || {}).end || '')) || a.name.localeCompare(b.name));
  const dDay = (d) => new Date(d + 'T12:00:00').toLocaleDateString([], { month: 'short', day: 'numeric' });
  const days = (from, to) => Math.round((new Date(to) - new Date(from)) / 86400000);
  const shiftOn = (s) => { const h = ((Date.now() / 3600000) + 5) % 24; return s.from < s.to ? h >= s.from && h < s.to : h >= s.from || h < s.to; }; // Tashkent is UTC+5 all year
  function probRow(a) {
    const p = a.prob || {}; const left = p.end ? days(D.today, p.end) : null; const total = p.start && p.end ? days(p.start, p.end) : 0; const at = p.start ? days(p.start, D.today) + 1 : 0;
    const when2 = left === null ? 'No dates' : at < 1 ? `Starts ${dDay(p.start)}` : left < 0 ? `Ended ${dDay(p.end)}` : left === 0 ? 'Last day today' : `Day ${Math.min(at, total)} of ${total}`;
    return `<li class="hpr${left !== null && left <= 3 ? ' due' : ''}"><div class="hpwho">${App.avatar(a.name, 'xs')}<div><a class="nml" href="#/hiring?app=${a.id}"><b>${esc(a.name || a.ref)}</b></a><div class="small mut">${esc(a.telegram || a.ref)}</div></div></div>
      <div class="hpday"><b>${when2}</b><button type="button" class="linkbtn" data-act="hpDates" data-id="${a.id}" title="Change the dates">${p.start ? `${dDay(p.start)} to ${dDay(p.end)}` : 'Set dates'}</button></div>
      <div class="hpnote">${p.note ? `<span title="${esc(p.note.text)}">${esc(p.note.text)}</span><div class="small mut">${esc(ago(p.note.at))}</div>` : '<span class="mut">No notes yet</span>'}</div>
      <label class="hpgrp"><input type="checkbox" data-ch="hpGroup" data-id="${a.id}"${p.group ? ' checked' : ''}>In group</label>
      <div class="hpacts">${a.chat ? `<a class="btn plain sm" href="#/hiring?tab=chat&app=${a.id}">Message${a.unread ? `<span class="hinew">${a.unread}</span>` : ''}</a>` : ''}<button type="button" class="btn plain sm" data-act="hpNote" data-id="${a.id}">Add note</button>
        <select data-ch="hpShift" data-id="${a.id}" aria-label="Shift of ${esc(a.name || a.ref)}"><option value="">Pick shift</option>${D.shifts.map((s) => `<option value="${s.key}"${p.shift === s.key ? ' selected' : ''}>${esc(s.label)}</option>`).join('')}</select>
        <select data-ch="hpDo" data-id="${a.id}" aria-label="Decision for ${esc(a.name || a.ref)}"><option value="">Decide</option><option value="Hired">Hire</option><option value="month">One more month</option><option value="Not selected">Did not pass</option><option value="back">Take off this list</option></select></div></li>`;
  }
  function drawProb() {
    const box = $('#hp'); if (!box) return; const all = onProb(); const of = (k) => all.filter((a) => ((a.prob || {}).shift || '') === k);
    const due = all.filter((a) => (a.prob || {}).end && days(D.today, a.prob.end) <= 3).length; const out = all.filter((a) => !(a.prob || {}).group).length; const none = of('');
    const group = (title, list, extra = '', cls = '') => `<section class="card hpg${cls}"><h3>${title}<span class="cnt">${list.length}</span>${extra}</h3>${list.length ? `<ul>${list.map(probRow).join('')}</ul>` : '<p class="hint">Nobody on this shift yet.</p>'}</section>`;
    box.innerHTML = `<div class="hptop"><p><b>${all.length === 1 ? '1 person' : all.length + ' people'} on probation</b>${[due ? `${due} to decide on` : '', all.length && out ? `${out} not in the training group` : ''].filter(Boolean).map((x) => `<span>${x}</span>`).join('')}</p><button type="button" class="btn primary" data-act="hpAdd">${App.plus} Add people</button></div>
      ${!all.length ? '<section class="card"><div class="hiempty"><b>Nobody on probation yet</b><p>Pick a shift, tick the people who work it, and they stay here until you decide.</p></div></section>'
        : `${none.length ? group('No shift yet', none, '', ' noshift') : ''}${D.shifts.map((s) => group(esc(s.label), of(s.key), shiftOn(s) ? '<span class="hpon">On shift now</span>' : '')).join('')}<p class="hint">Shifts are in Tashkent time. The bot does not write to anybody when you change something here.</p>`}`;
  }
  async function probSave(id, body, said) {
    try { await api('/api/hire/apps/' + id, { method: 'PATCH', body }); if (said) toast(said); } catch (e) { toast(e.message, true); }
    const next = await api('/api/hire'); if (!$('#hp')) return; D = next; drawProb(); const t = document.querySelector('.hitabs a.on .cnt'); if (t) t.textContent = onProb().length;
  }
  const pOf = (el) => D.apps.find((a) => a.id === +el.dataset.id);
  onChange('hpShift', (el) => probSave(+el.dataset.id, { probation: { shift: el.value } }, 'Shift saved'));
  onChange('hpGroup', (el) => probSave(+el.dataset.id, { probation: { group: el.checked } }));
  onChange('hpDo', (el) => { const a = pOf(el), v = el.value; if (!a || !v) return; const n = a.name || a.ref;
    return v === 'month' ? probSave(a.id, { probation: { month: true } }, `${n}: one more month`) : v === 'back' ? probSave(a.id, { status: (a.prob || {}).from || 'Interview' }, `${n} is back to ${(a.prob || {}).from || 'Interview'}`) : probSave(a.id, { status: v }, v === 'Hired' ? `${n} is hired` : `${n}: not selected. The bot does not tell them`); });
  on('hpDates', (b) => { const a = pOf(b), p = a.prob || {};
    dialog(`<form class="dform" id="hp-dates" data-id="${a.id}"><h2>Probation of ${esc(a.name || a.ref)}</h2><div class="grid2"><label class="fld">First day<input type="date" id="hp-start" required value="${p.start || D.today}"></label><label class="fld">Last day<input type="date" id="hp-end" required value="${p.end || ''}"></label></div><div class="acts"><button class="btn primary">Save</button><button type="button" class="btn plain" data-act="closeDialog">Cancel</button></div></form>`); });
  on('hpNote', (b) => { const a = pOf(b);
    dialog(`<form class="dform" id="hp-note" data-id="${a.id}"><h2>Note about ${esc(a.name || a.ref)}</h2><label class="fld">How are they doing? Only admins see this<textarea id="hp-text" rows="4" maxlength="2000" required></textarea></label><div class="acts"><button class="btn primary">Save</button><button type="button" class="btn plain" data-act="closeDialog">Cancel</button></div></form>`); });
  on('hpAdd', () => { const order = ['Hired', 'Interview', 'Shortlisted', 'Needs review', 'In progress', 'Not selected'];
    const list = D.apps.filter((a) => a.status !== PROB).sort((a, b) => order.indexOf(a.status) - order.indexOf(b.status) || (a.name || '~').localeCompare(b.name || '~'));
    dialog(`<form class="dform" id="hp-add"><h2>Add people to probation</h2><label class="fld">Their shift, Tashkent time<select id="hp-sh">${D.shifts.map((s) => `<option value="${s.key}">${esc(s.label)}</option>`).join('')}<option value="">Not decided yet</option></select></label>
      <input type="search" id="hp-q" placeholder="Search name or Telegram" aria-label="Search applicants"><div class="hppick">${list.map((a) => `<label data-n="${esc((a.name + ' ' + a.telegram + ' ' + a.ref).toLowerCase())}"><input type="checkbox" value="${a.id}"><b>${esc(a.name || a.ref)}</b>${stBadge(a.status)}</label>`).join('') || '<p class="hint">No applicants left to add.</p>'}</div>
      <p class="hint">Probation starts today and lasts one month. You can change the dates afterwards.</p><div class="acts"><button class="btn primary" id="hp-go" disabled>Add</button><button type="button" class="btn plain" data-act="closeDialog">Cancel</button></div></form>`);
    const f = $('#hp-add'); $('#hp-q').oninput = (e) => { const v = e.target.value.trim().toLowerCase(); f.querySelectorAll('.hppick label').forEach((l) => { l.hidden = !l.dataset.n.includes(v); }); };
    f.querySelector('.hppick').onchange = () => { const n = f.querySelectorAll('.hppick input:checked').length; $('#hp-go').disabled = !n; $('#hp-go').textContent = n ? `Add ${n}` : 'Add'; }; });
  document.addEventListener('submit', async (e) => {
    const f = e.target; if (!['hp-add', 'hp-note', 'hp-dates'].includes(f.id)) return; e.preventDefault(); const go1 = f.querySelector('.btn.primary'); if (go1.disabled) return; go1.disabled = true; const id = f.dataset.id;
    try {
      if (f.id === 'hp-add') { const r = await api('/api/hire/probation', { method: 'POST', body: { ids: [...f.querySelectorAll('.hppick input:checked')].map((x) => +x.value), shift: $('#hp-sh').value } }); toast(`${r.done === 1 ? '1 person' : r.done + ' people'} added`); }
      else if (f.id === 'hp-note') await api(`/api/hire/apps/${id}/notes`, { method: 'POST', body: { text: $('#hp-text').value } });
      else await api('/api/hire/apps/' + id, { method: 'PATCH', body: { probation: { start: $('#hp-start').value, end: $('#hp-end').value } } });
      $('#dlg').close(); App.render();
    } catch (x) { toast(x.message, true); go1.disabled = false; }
  });

  // ---------- messages, as in Telegram: everybody on the left with the last message, the conversation on the right ----------
  const C = { id: 0, q: '', only: false, drafts: {}, busy: false, timer: null }; // the open chat, the search, and what is typed but not sent, per person
  const clock = (iso) => new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const dayKey = (iso) => new Date(iso).toDateString();
  const dayName = (iso) => { const k = dayKey(iso); return k === new Date().toDateString() ? 'Today' : k === new Date(Date.now() - 86400000).toDateString() ? 'Yesterday' : new Date(iso).toLocaleDateString([], { month: 'long', day: 'numeric' }); };
  const shortWhen = (iso) => (dayKey(iso) === new Date().toDateString() ? clock(iso) : day(iso));
  function chatListHtml() {
    const needle = C.q.trim().toLowerCase(); const all = D.apps.filter((a) => a.chat || a.talk);
    const list = all.filter((a) => (!C.only || a.unread || a.id === C.id) && (!needle || [a.name, a.telegram, a.city, a.ref].some((v) => String(v || '').toLowerCase().includes(needle))))
      .sort((a, b) => time((b.talk || {}).at) - time((a.talk || {}).at) || b.id - a.id);
    if (!all.length) return '<p class="hcnone">No chats yet. When somebody registers through the bot, the chat shows here.</p>';
    if (!list.length) return `<p class="hcnone">${C.only && !needle ? 'No new messages.' : 'Nobody matches this search.'}</p>`;
    return list.map((a) => { const draft = a.id !== C.id && (C.drafts[a.id] || '').trim(); const t = a.talk;
      const last = draft ? `<em>Draft:</em> ${esc(draft)}` : t ? `${t.dir === 'out' ? `${ticks(t.at, a.seenAt)}<i>You:</i> ` : t.dir === 'bot' ? '<i>Bot:</i> ' : ''}${esc(t.text)}` : 'No messages yet';
      return `<a class="hcrow${a.id === C.id ? ' on' : ''}${a.unread ? ' isnew' : ''}" href="#/hiring?tab=chat&app=${a.id}"${a.id === C.id ? ' aria-current="true"' : ''}>${App.avatar(a.name || a.ref)}<span class="hcl"><b>${esc(a.name || a.ref)}</b><time>${t ? esc(shortWhen(t.at)) : ''}</time><span class="hct">${last}</span>${a.unread ? `<span class="hinew" aria-label="${a.unread} new">${a.unread}</span>` : ''}</span></a>`; }).join('');
  }
  function drawChatList() { const el = $('#hc-list'); if (!el) return; el.innerHTML = chatListHtml(); drawTabNew(); const o = $('#hc-only'); if (o) { o.classList.toggle('on', C.only); o.setAttribute('aria-pressed', String(C.only)); } }
  // one tick: sent. Two: seen. Telegram does not tell a bot about reading, so "seen" means they did something in the chat after it.
  const TICK = { sent: '<svg viewBox="0 0 18 12" width="18" height="12" aria-hidden="true"><path d="m5 6.5 3 3L14 3"/></svg>', seen: '<svg viewBox="0 0 18 12" width="18" height="12" aria-hidden="true"><path d="m1.5 6.5 3 3L10.5 3M8.5 9l.5.5L15.5 3"/></svg>' };
  const ticks = (at, seenAt, word) => { const ok = time(seenAt) > time(at);
    return `<span class="hitk${ok ? ' on' : ''}" title="${ok ? 'Seen: they wrote or tapped something in the chat after this message' : 'Sent. Telegram does not tell bots when a message is read. This turns to Seen when they write, tap a button or react.'}">${ok ? TICK.seen : TICK.sent}${word ? (ok ? 'Seen' : 'Sent') : `<span class="sr">${ok ? 'Seen' : 'Sent'}</span>`}</span>`; };
  const lastOut = () => A.messages.reduce((n, m, i) => (m.dir === 'out' ? i : n), -1); // the word goes under the newest one only
  function bubbles() {
    if (!A.messages.length) return '<p class="hcnone">No messages yet. Write the first one below.</p>';
    const firstNew = A.messages.findIndex(isNew), lo = lastOut();
    return A.messages.map((m, i) => `${!i || dayKey(m.created_at) !== dayKey(A.messages[i - 1].created_at) ? `<div class="hcday"><span>${esc(dayName(m.created_at))}</span></div>` : ''}${i === firstNew ? '<div class="himnew"><span>New</span></div>' : ''}<div class="hcb hcb-${m.dir}" title="${esc(`${m.dir === 'in' ? A.contact.name || 'Applicant' : m.dir === 'out' ? m.by_name || 'You' : 'The bot'}, ${when(m.created_at)}`)}">${mediaHtml(m)}${m.text ? `<p>${esc(m.text)}</p>` : ''}<time>${esc(clock(m.created_at))}${m.dir === 'out' ? ticks(m.created_at, A.seenAt, i === lo) : ''}</time></div>`).join('');
  }
  function paneHtml() {
    const a = A; const sub = [a.contact.telegram, a.contact.city].filter(Boolean).join(' · ') || a.ref;
    return `<header class="hchead"><a class="hcback" href="#/hiring?tab=chat" aria-label="Back to all chats">←</a>${App.avatar(a.contact.name || a.ref)}<div class="hcwho"><b>${esc(a.contact.name || a.ref)}</b><span>${esc(sub)}</span></div>${stBadge(a.status)}<a class="btn plain sm" href="#/hiring?app=${a.id}">Application</a></header>
      <div class="hctalk" id="hc-talk" tabindex="0" aria-label="Conversation">${bubbles()}</div>
      ${a.chat && a.closed && a.status === 'In progress' ? `<div class="hcended"><span><b>${a.closed === 'revoked' ? 'The invitation was cancelled.' : `The test link ran out on ${esc(day(a.expiresAt))}.`}</b> Saved answers are kept.</span><button type="button" class="btn primary sm" data-act="hiNewLink">Send a new link, 3 days</button></div>` : ''}
      ${a.chat ? `<form class="hcform" id="hc-form"><div class="hitpl">${!a.submittedAt && !a.closed && a.status === 'In progress' ? '<button type="button" class="linkbtn" data-act="hiNewLink" title="The old link stops working. Saved answers are kept.">Send a new test link</button>' : ''}${TEMPLATES.map((t, i) => `<button type="button" class="linkbtn" data-act="hiTpl" data-i="${i}">${t[0]}</button>`).join('')}</div><div class="hcline"><textarea id="hi-msg" rows="1" maxlength="3500" placeholder="Write a message" aria-label="Message to ${esc(a.contact.name || 'the applicant')}"></textarea><button class="btn primary">Send</button></div></form>` : '<p class="hcnone">This applicant is not connected to the bot, so you cannot write here.</p>'}`;
  }
  const grow = (el) => { el.style.height = 'auto'; el.style.height = Math.min(el.scrollHeight + 2, 160) + 'px'; };
  async function openChat(id) {
    const pane = $('#hc-pane'); C.id = id; $('#hc').classList.toggle('open', !!id);
    drawChatList();
    if (!id) { A = null; document.title = 'Messages · Dispatcher hiring'; pane.innerHTML = '<p class="hcnone hcpick">Choose a chat on the left</p>'; return; }
    let r; try { r = await api('/api/hire/apps/' + id); } catch (e) { if (C.id === id && $('#hc-pane') === pane) pane.innerHTML = `<p class="hcnone hcpick">${esc(e.message)}</p>`; return; }
    if (C.id !== id || $('#hc-pane') !== pane) return; // another chat was opened meanwhile
    A = r.app; P = r; pane.innerHTML = paneHtml(); document.title = `${A.contact.name || A.ref} · Messages`;
    const talk = $('#hc-talk'); const nw = talk.querySelector('.himnew'); talk.scrollTop = nw ? nw.offsetTop - talk.offsetTop - 12 : talk.scrollHeight;
    const box = $('#hi-msg');
    if (box) {
      box.value = C.drafts[id] || ''; grow(box); box.oninput = () => { C.drafts[id] = box.value; grow(box); };
      const touch = matchMedia('(pointer: coarse)').matches; if (!touch) box.focus({ preventScroll: true });
      // Enter sends, as in Telegram; Shift+Enter is a new line (on a phone Enter is always a new line)
      box.onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && !touch) { e.preventDefault(); sendChat(); } };
      $('#hc-form').onsubmit = (e) => { e.preventDefault(); sendChat(); };
    }
    seenHere();
  }
  // the open conversation is read: the list and the numbers say so at once
  function seenHere() { const row = D.apps.find((a) => a.id === C.id); if (row && row.unread) row.unread = 0; markRead(); drawChatList(); }
  async function sendChat() {
    const box = $('#hi-msg'); const id = C.id; const text = box.value.trim(); if (!text || C.busy) return;
    C.busy = true; const b = $('#hc-form .btn'); b.disabled = true; b.textContent = 'Sending…';
    try {
      const r = await api(`/api/hire/apps/${id}/messages`, { method: 'POST', body: { text } });
      const now = box.isConnected ? box.value.trim() : (C.drafts[id] || '').trim(); // what was typed while it was going out stays
      if (now === text) { delete C.drafts[id]; if (box.isConnected) { box.value = ''; grow(box); } }
      const row = D.apps.find((a) => a.id === id); if (row) row.talk = { dir: 'out', text: text.slice(0, 160), at: new Date().toISOString() };
      if (C.id === id && $('#hc-talk')) { A = r.app; const talk = $('#hc-talk'); talk.innerHTML = bubbles(); talk.scrollTop = talk.scrollHeight; seenHere(); } else drawChatList();
    } catch (e) { toast(e.message, true); }
    finally { C.busy = false; if (b.isConnected) { b.disabled = false; b.textContent = 'Send'; } }
  }
  async function viewChats(id) {
    // the page is already here: only the conversation changes, the list keeps its place
    if ($('#hc')) { const live = App.drawing(); if (live()) return openChat(id); }
    const live = App.drawing(); D = await api('/api/hire'); if (!live()) return;
    document.title = 'Messages · Dispatcher hiring';
    view.innerHTML = header('hiring') + `<main class="hiring hcpage">${tabsHtml('chat')}
      <div class="hc" id="hc"><aside class="hcside"><div class="hcfind"><input type="search" id="hc-q" placeholder="Search" aria-label="Search chats" value="${esc(C.q)}"><button type="button" class="hif" id="hc-only" data-act="hcOnly" title="Show only chats with new messages">Unread</button></div><nav id="hc-list" aria-label="Chats"></nav></aside><section class="hcpane" id="hc-pane"></section></div></main>`;
    $('#hc-q').oninput = (e) => { C.q = e.target.value; drawChatList(); };
    // while this page is open, look for new messages every 8 seconds instead of 30
    clearInterval(C.timer); C.timer = setInterval(() => { if (!$('#hc')) { clearInterval(C.timer); C.timer = null; } else document.dispatchEvent(new Event('hireread')); }, 8000);
    await openChat(id);
  }
  on('hiNewLink', async (b) => {
    const id = C.id; if (!id || b.disabled) return; b.disabled = true;
    try { await api(`/api/hire/apps/${id}/new-link`, { method: 'POST' }); toast('New link sent'); const row = D.apps.find((a) => a.id === id); if (row) row.closed = false; if (C.id === id && $('#hc-pane')) await openChat(id); }
    catch (e) { toast(e.message, true); if (b.isConnected) b.disabled = false; }
  });
  on('hcOnly', () => { C.only = !C.only; drawChatList(); });
  function appsTab(miss) {
    const waitingAi = D.apps.filter((a) => a.submittedAt && a.total === null).length;
    const tools = `${D.remind && D.remind.due ? `<button class="btn plain" data-act="hiRemind">Remind ${D.remind.due} unfinished</button>` : ''}${waitingAi && D.ai ? `<button class="btn plain" data-act="hiAiAll">Score ${waitingAi} with AI</button>` : ''}`;
    return `${miss.length ? `<div class="hiwarn">Applicants cannot see the ${missWords(miss)} yet. <a href="#/hiring?tab=job">Fill in the job details</a></div>` : ''}
      ${!D.ai ? '<div class="hiwarn">The AI is off on this server (no ANTHROPIC_API_KEY), so written answers wait for your own marks.</div>' : ''}
      <div id="hi-news"></div>
      <div class="hifs" id="hi-filters" role="group" aria-label="Show"></div>
      <section class="card hilist"><div class="hifilters"><input type="search" id="hi-q" placeholder="Search name, Telegram or city" value="${esc(F.q)}" aria-label="Search applicants">
          <div class="seg hisort" role="group" aria-label="Order"><button type="button" data-act="hiSort" data-v="score">Best score</button><button type="button" data-act="hiSort" data-v="new">Newest</button></div>${tools}</div>
        <div id="hi-bulk" class="hibulk" hidden></div><div id="hi-list"></div></section>
      <details class="hihow"><summary>How the score works</summary><p class="hint">The phone test score is ${Object.keys(D.weights).map((k) => `${D.weights[k]}% ${D.short[k].toLowerCase()}`).join(', ')}. ${Object.keys(D.minimum).map((k) => D.short[k]).join(' and ')} also have a minimum of ${Object.values(D.minimum)[0]}: anyone under it is listed after everyone who passes. Experience, self-rated English and word counts play no part. The PC test opens for an applicant when you set the status to Shortlisted.</p></details>`;
  }
  function invTab() {
    return `<section class="card"><h3>One link for everybody</h3>
        ${D.bot.link && D.bot.open ? `<p class="hint lead">Share this link anywhere: Indeed, Telegram, a job post. The bot asks for the name and phone number, then gives each person their own test. They show up under Applicants.</p>
          <div class="himade"><div class="hilink">${esc(D.bot.link)}</div><div class="hiacts"><button class="btn primary sm" data-act="hiCopyBot">Copy the link</button><button class="linkbtn" data-act="hiBotOpen" data-v="0">Stop new registrations</button></div></div>
          <p class="hint">When you set someone to Shortlisted or Not selected, the bot tells them a few minutes later, without any scores.</p>`
        : D.bot.link ? '<p class="hint lead">Registration through the bot is stopped. People who open the link are told that applications are closed.</p><div class="hiacts"><button class="btn primary sm" data-act="hiBotOpen" data-v="1">Open registration again</button></div>'
          : `<p class="hint">${!D.bot.on ? 'The Telegram bot is off on this server (no TELEGRAM_BOT_TOKEN), so there is no link to share here.' : !D.bot.site ? 'The server does not know its own address. Set PUBLIC_URL (for example https://recruiting.up.railway.app) in the server variables, so the bot can send links to the test.' : 'The bot is starting. Reload this page in a moment.'}</p>`}</section>
      <section class="card"><h3>Personal invitations<span class="grow"></span><select data-ch="hiInvState" aria-label="Invitation state"><option value="">Every state</option>${Object.keys(INV).map((k) => `<option value="${k}"${F.inv === k ? ' selected' : ''}>${INV[k]}</option>`).join('')}</select></h3>
        <div id="hi-inv">${invHtml()}</div></section>`;
  }
  const missWords = (miss) => miss.map((k) => ({ shift: 'shifts', tz: 'time zone', pay: 'pay', equipment: 'workplace' }[k])).join(', ');
  const jobTab = (miss) => `${miss.length ? `<div class="hiwarn">Still missing: ${missWords(miss)}. Fill it in before you send invitations.</div>` : ''}<section class="card"><h3>The job, as applicants see it</h3>${roleForm()}</section>`;
  // a new message came while the page is open: the list, or the open conversation, shows it by itself
  document.addEventListener('hirenews', async () => {
    try {
      if ($('#hc')) {
        const next = await api('/api/hire'); if (!$('#hc')) return; D = next;
        const id = C.id; const row = id && A && A.id === id && D.apps.find((a) => a.id === id);
        if (row && row.unread && !document.hidden) {
          const r = await api('/api/hire/apps/' + id); const talk = $('#hc-talk'); if (!talk || C.id !== id) return drawChatList();
          const end = talk.scrollHeight - talk.scrollTop - talk.clientHeight < 80; A = r.app; talk.innerHTML = bubbles(); if (end) talk.scrollTop = talk.scrollHeight; seenHere();
        } else drawChatList();
      } else if ($('#hp')) { const next = await api('/api/hire'); const box = $('#hp'); if (box && !box.contains(document.activeElement)) { D = next; drawProb(); drawTabNew(); } }
      else if ($('#hi-list')) { const next = await api('/api/hire'); if ($('#hi-list')) { D = next; drawList(); drawTabNew(); } }
      else if ($('#hi-app') && A && A.chat) { const id = A.id; const r = await api('/api/hire/apps/' + id); if (!$('#hi-app') || A.id !== id || r.app.messages.length === A.messages.length) return;
        A.messages = r.app.messages; A.seenAt = r.app.seenAt; const box = $('#hi-talk'); if (box) { box.innerHTML = talkHtml(); const ch = $('.hichat'); if (ch) ch.scrollTop = ch.scrollHeight; } markRead(); }
    } catch (e) { /* the next look brings it */ }
  });
  on('hiCopyBot', () => copy(D.bot.link, 'Link copied. Share it with candidates'));
  on('hiBotOpen', async (b) => { await api('/api/hire/role', { method: 'PUT', body: { ...D.role, expireDays: D.expireDays, botOpen: b.dataset.v === '1' } }); toast(b.dataset.v === '1' ? 'Registration is open' : 'Registration is stopped'); App.render(); });
  on('hiRemind', () => dialog(`<div class="dform"><h2>Remind ${plural(D.remind.due, 'applicant')} to finish</h2>
    <p class="hint">Everyone who registered through the bot, has not submitted stage 1, and whose link is still open. Each gets this message from the bot, with their own name and date:</p>
    <p class="hipre">${esc(D.remind.preview)}</p>
    ${D.remind.recent ? `<p class="hint">${plural(D.remind.recent, 'person')} reminded in the last 20 hours ${D.remind.recent === 1 ? 'is' : 'are'} skipped.</p>` : ''}
    <div class="drow"><button type="button" class="btn plain" data-act="closeDialog">Close</button><button type="button" class="btn primary" data-act="hiRemindGo">Send to ${D.remind.due}</button></div></div>`));
  on('hiRemindGo', async (b) => { b.disabled = true; b.textContent = 'Sending…';
    try { const r = await api('/api/hire/remind', { method: 'POST' }); const d = $('#dlg'); if (d) d.close(); toast(r.failed ? `Reminded ${r.sent}. ${r.failed} not delivered (they blocked the bot)` : `Reminded ${r.sent}`, !!r.failed); App.render(); }
    catch (e) { toast(e.message, true); b.disabled = false; b.textContent = 'Send'; } });
  onChange('hiSel', (el) => { if (el.checked) sel.add(+el.value); else sel.delete(+el.value); drawBulk(); });
  onChange('hiAll', () => { const list = appRows(); const all = picked().length === list.length; sel.clear(); if (!all) list.forEach((a) => sel.add(a.id)); drawBulk(); });
  on('hiNone', () => { sel.clear(); drawBulk(); });
  on('hiEnded', () => { sel.clear(); appRows().filter((a) => a.closed).forEach((a) => sel.add(a.id)); drawBulk(); });
  const names = (l) => `${l.slice(0, 5).map((a) => esc(a.name || a.ref)).join(', ')}${l.length > 5 ? ` and ${l.length - 5} more` : ''}`;
  let bulk = null; // what the open window is about
  onChange('hiBulkStatus', (el) => {
    const status = el.value; el.value = ''; if (!status) return; const all = picked(); const list = all.filter((a) => a.submittedAt || a.status === PROB || ['Not selected', PROB].includes(status)); const skip = all.length - list.length; const told = list.filter((a) => a.tells.includes(status)).length;
    if (!list.length) return toast(`They have not finished the test, so they cannot be set to ${status}`, true);
    bulk = { ids: list.map((a) => a.id), status };
    dialog(`<div class="dform"><h2>Set ${plural(list.length, 'applicant')} to ${esc(status)}?</h2><p>${names(list)}</p>
      ${skip ? `<p class="hint">${skip} more did not finish the test and will stay as they are.</p>` : ''}
      ${told ? `<p class="hiwarn">${status === 'Shortlisted' ? `The bot will tell ${told} of them that they passed and can take the computer test.` : `The bot will send ${told} of them a polite no.`} It goes out in about 5 minutes. Changing the status back before then stops it.</p>` : '<p class="hint">The bot does not write to anybody about this.</p>'}
      <div class="acts"><button type="button" class="btn primary" data-act="hiBulkGo" data-tell="1">${told ? `Set and tell ${told}` : 'Set status'}</button>${told ? '<button type="button" class="btn plain" data-act="hiBulkGo" data-tell="0">Set without telling</button>' : ''}<button type="button" class="btn plain" data-act="closeDialog">Cancel</button></div></div>`);
  });
  on('hiBulkDel', () => { const list = picked(); if (!list.length) return; const done = list.filter((a) => a.submittedAt).length; bulk = { ids: list.map((a) => a.id), delete: true };
    dialog(`<div class="dform"><h2>Delete ${plural(list.length, 'applicant')}?</h2><p>${names(list)}</p>
      <p class="hiwarn">This cannot be undone. Their answers, voice messages, certificates, scores, notes and chats are deleted too.${done ? ` ${done} of them finished the test.` : ''}</p><p class="hint">The bot does not tell them. Anybody who came through the bot cannot register again. To keep the record, use the status Not selected.</p>
      <div class="acts"><button type="button" class="btn danger" data-act="hiBulkGo">Delete ${list.length}</button><button type="button" class="btn plain" data-act="closeDialog">Cancel</button></div></div>`); });
  on('hiBulkGo', async (b) => {
    if (!bulk || b.disabled) return; const box = b.closest('.acts'); box.querySelectorAll('button').forEach((x) => { x.disabled = true; });
    try { const r = await api('/api/hire/bulk', { method: 'POST', body: { ...bulk, tell: b.dataset.tell !== '0' } });
      toast(bulk.delete ? `Deleted ${plural(r.done, 'applicant')}` : `${plural(r.done, 'applicant')}: ${bulk.status}${r.told ? `. The bot tells ${r.told} in about 5 minutes` : ''}`);
      bulk = null; $('#dlg').close(); document.dispatchEvent(new Event('hireread')); App.render();
    } catch (e) { toast(e.message, true); box.querySelectorAll('button').forEach((x) => { x.disabled = false; }); }
  });
  on('hiFig', (b) => { sel.clear(); F.status = b.dataset.s; drawList(); });
  on('hiClear', () => { F.status = ''; F.q = ''; $('#hi-q').value = ''; drawList(); });
  on('hiSort', (b) => { F.sort = b.dataset.v; drawList(); });
  onChange('hiInvState', (el) => { F.inv = el.value; $('#hi-inv').innerHTML = invHtml(); });
  document.addEventListener('click', (e) => { const tr = e.target.closest('tr[data-app]'); if (tr && !e.target.closest('a,button,label,input')) go('#/hiring?app=' + tr.dataset.app); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.matches && e.target.matches('tr[data-app]')) go('#/hiring?app=' + e.target.dataset.app); });
  on('hiRoleSave', async () => {
    const body = {}; for (const k of ['title', 'shift', 'tz', 'pay', 'terms', 'office', 'equipment', 'about', 'minutes', 'expireDays']) body[k] = $('#hr-' + k).value;
    await api('/api/hire/role', { method: 'PUT', body }); toast('Saved'); App.render();
  });
  on('hiAiAll', async (b) => { b.disabled = true; b.textContent = 'Scoring…'; const r = await api('/api/hire/ai-all', { method: 'POST' }); toast(r.failed ? `Scored ${r.done}. ${r.why}` : `Scored ${r.done}`, !!r.failed); App.render(); });

  // ---------- invitations ----------
  on('hiInvite', () => dialog(`<form class="dform" id="hi-new"><h2>New invitation</h2><p class="hint">One invitation is one link and one code, for one person.</p>
    <label class="fld">Label, so you know who it is for<input type="text" id="hi-label" maxlength="80" placeholder="For example: Aziz, Telegram, Dec 1"></label>
    <div class="grid2"><label class="fld">How many<input type="number" id="hi-count" min="1" max="50" value="1"></label><label class="fld">Open for, days<input type="number" id="hi-days" min="1" max="60" value="${D.expireDays}"></label></div>
    <div class="drow"><button type="button" class="btn plain" data-act="closeDialog">Close</button><button class="btn primary">Make the invitation</button></div></form>`, (d) => {
    d.querySelector('#hi-new').onsubmit = async (e) => {
      e.preventDefault();
      try { const r = await api('/api/hire/invites', { method: 'POST', body: { label: $('#hi-label').value, count: $('#hi-count').value, days: $('#hi-days').value } }); made(r.invites); }
      catch (err) { toast(err.message, true); }
    };
  }));
  const linkOf = (t) => `${location.origin}/apply#${t}`;
  const tgText = (i) => `Hello! Here is your personal link to apply for the ${D.role.title} job. It takes about ${D.role.minutes} minutes and works on your phone:\n${linkOf(i.token)}\n\nIf the link does not open, go to ${location.origin}/apply and type this code: ${i.code}\nThe link is open until ${day(i.expiresAt)}. Your answers are saved as you type, so you can stop and come back.`;
  let fresh = [];
  function made(list) {
    fresh = list;
    dialog(`<div class="dform"><h2>${list.length > 1 ? `${list.length} invitations made` : 'Invitation made'}</h2>
      <p class="hiwarn">Copy ${list.length > 1 ? 'them' : 'it'} now. For safety only a fingerprint is kept, so the link and the code cannot be shown again.</p>
      ${list.map((i, k) => `<div class="himade">${i.label ? `<b>${esc(i.label)}</b>` : ''}<div class="hilink">${esc(linkOf(i.token))}</div><div>Code: <b class="hicode">${esc(i.code)}</b> · open until ${esc(when(i.expiresAt))}</div>
        <div class="hiacts"><button class="btn primary sm" data-act="hiCopy" data-k="${k}" data-what="msg">Copy the Telegram message</button><button class="btn plain sm" data-act="hiCopy" data-k="${k}" data-what="link">Copy link</button><button class="btn plain sm" data-act="hiCopy" data-k="${k}" data-what="code">Copy code</button></div></div>`).join('')}
      ${list.length > 1 ? '<div class="hiacts"><button class="btn plain" data-act="hiCopy" data-what="all">Copy all (label, link, code)</button></div>' : ''}
      <div class="drow"><button type="button" class="btn primary" data-act="hiMadeDone">Done</button></div></div>`);
  }
  on('hiCopy', (b) => { const i = fresh[+b.dataset.k || 0]; const w = b.dataset.what;
    if (w === 'all') return copy(fresh.map((x) => `${x.label}\t${linkOf(x.token)}\t${x.code}`).join('\n'), 'Copied all');
    return copy(w === 'msg' ? tgText(i) : w === 'link' ? linkOf(i.token) : i.code, w === 'msg' ? 'Message copied. Paste it in Telegram' : w === 'link' ? 'Link copied' : 'Code copied'); });
  on('hiMadeDone', () => { fresh = []; const d = $('#dlg'); if (d) d.close(); App.render(); });
  on('hiExtend', async (b) => { await api(`/api/hire/invites/${b.dataset.id}/extend`, { method: 'POST', body: { days: 3 } }); toast('3 more days'); App.render(); });
  on('hiRevoke', async (b) => {
    if (b.dataset.sure !== '1') { b.dataset.sure = '1'; b.textContent = 'Cancel it? Click again'; setTimeout(() => { if (b.isConnected) { b.dataset.sure = ''; b.textContent = 'Cancel'; } }, 4000); return; }
    await api(`/api/hire/invites/${b.dataset.id}/revoke`, { method: 'POST' }); toast('Invitation cancelled'); App.render();
  });

  // ---------- one applicant ----------
  let A = null, P = null; // the application, and the page's fixed parts (tasks, criteria, interview plan)
  const mark = (s) => (s === 1 ? '<span class="hick ok">Right</span>' : s > 0 ? '<span class="hick part">Partly</span>' : '<span class="hick bad">Wrong</span>');
  function crit(k) {
    const c = P.criteria[k]; const ai = !c.manual && A.ai && A.ai.criteria[k]; const mine = A.mine[k]; const lv = A.score.level[k];
    return `<div class="hicrit" data-k="${k}"><div class="hicrit-h"><b>${esc(c.label)}</b><span class="small mut">${esc(P.cats[c.cat])}</span></div>
      ${ai ? `<p class="hiwhy"><b>AI: ${LV[ai.level]}.</b> ${esc(ai.why)}</p>` : `<p class="hiwhy mut">${c.manual ? 'Only you can mark this: listen to the recording. It counts in the score once you mark it.' : A.submittedAt ? 'The AI has not marked this yet.' : ''}</p>`}
      <div class="hilv" role="group" aria-label="Your mark for ${esc(c.label)}">${LV.map((name, i) => `<button type="button" class="${lv === i ? 'on' : ''}${ai && ai.level === i ? ' ai' : ''}" data-act="hiMark" data-k="${k}" data-v="${i}" aria-pressed="${lv === i}">${name}</button>`).join('')}
        ${Number.isInteger(mine) ? `<button type="button" class="linkbtn" data-act="hiMark" data-k="${k}" data-v="">${ai ? 'Back to the AI\'s mark' : 'Clear my mark'}</button><span class="small mut">Your mark</span>` : ai ? '<span class="small mut">AI\'s mark. Click another to change it</span>' : ''}</div>
      <details class="higuide"><summary>What weak, acceptable and strong look like</summary><dl><dt>Weak</dt><dd>${esc(c.weak)}</dd><dt>Acceptable</dt><dd>${esc(c.acceptable)}</dd><dt>Strong</dt><dd>${esc(c.strong)}</dd></dl></details></div>`;
  }
  const answer = (label, text) => `<div class="hians"><span>${esc(label)}</span><p>${text && String(text).trim() ? esc(text) : '<span class="none">No answer</span>'}</p></div>`;
  // what a task gave the applicant to read
  const blk = (b) => (b.t === 'memo' ? `<p class="hipre"><b>${esc(b.title)} (shown once, for ${b.seconds} seconds)</b>
${esc(b.text)}</p>` : b.t === 'msg' ? `<p class="hipre"><b>${esc(b.title)}</b>
${esc(b.text)}</p>`
    : `<p><b>${esc(b.title)}</b></p><ul>${b.items.map((x) => `<li>${esc(Array.isArray(x) ? `${x[0]} · ${x[1]}: ${x[2]}` : x)}</li>`).join('')}</ul>`);
  // one task: what they were given, what the site checked, each written answer with its marks
  function taskHtml(k, i, sub) {
    const t = P.tasks[k], cs = A.score.checks.filter((c) => c.task === k), crits = Object.keys(P.criteria).filter((c) => P.criteria[c].task === k);
    return `<section class="card"><h3>Task ${i + 1}: ${esc(t.title)}</h3>${(A.after || []).includes(k) ? '<div class="hiwarn">Written after they had already seen the feedback in the next task. Keep that in mind when you compare it.</div>' : ''}<details class="higuide"><summary>What they were given</summary>${t.parts.map((p) => p.blocks.map(blk).join('')).join('')}</details>
      ${cs.length ? `<div class="scroll"><table class="mini hifields"><thead><tr><th>Checked by the site</th><th>They entered</th><th>Expected</th><th></th></tr></thead><tbody>${cs.map((c) => `<tr><td>${esc(c.label)}<div class="small mut">${esc(P.cats[c.cat])}</div></td><td><b>${esc(c.got) || '<span class="none">Empty</span>'}</b>${c.note ? `<div class="small mut">${esc(c.note)}</div>` : ''}</td><td>${esc(c.want)}</td><td>${sub ? mark(c.score) : ''}</td></tr>`).join('')}</tbody></table></div>` : ''}
      ${t.fields.filter((f) => f.voice).map((f) => `<div class="hians"><span>${esc(f.label)}</span>${A.voice ? `<audio controls preload="none" src="/api/hire/apps/${A.id}/voice?t=${encodeURIComponent(A.voice.created_at)}"></audio><p class="small mut">${A.voice.seconds} seconds, recorded ${esc(when(A.voice.created_at))}</p>`
        : `<p>${A.answers[k][f.key] === 'skipped' ? '<span class="hick bad">No recording</span> They said the microphone did not work on their device. Ask them for a Telegram voice message, or hear them in the interview.' : '<span class="none">No recording</span>'}</p>`}</div>` + (sub ? crits.filter((c) => P.criteria[c].field === f.key).map(crit).join('') : '')).join('')}
      ${t.fields.filter((f) => f.long && !t.board).map((f) => answer(f.label, A.answers[k][f.key]) + (sub ? crits.filter((c) => P.criteria[c].field === f.key).map(crit).join('') : '')).join('')}</section>`;
  }
  const tg2 = () => `Hello${A.contact.name ? ' ' + A.contact.name.split(' ')[0] : ''}! You passed the first stage. Stage 2 is a short computer test, about ${P.stage2Plan.minutes} minutes. Open the same link I sent you before, this time on a computer or laptop with a keyboard and a mouse (a phone will not work). It can be taken once, so start when you have quiet time. Or tell me if you prefer to take it in our office.`;
  function stage2Html() {
    const st = A.stage2State, r = A.stage2, pl = P.stage2Plan;
    if (st === 'wait') return '<p class="hint">The computer test opens for this applicant when you set the status to Shortlisted (or Interview). They take it on the same link, on a computer, in the office or at home.</p>';
    if (st === 'blocked') return `<div class="hiwarn">Started twice without finishing (first start ${esc(when(A.stage2StartedAt))}), so it is closed. Each start had new content. If they had a real problem, open it again: they get one more start with new content.</div>
      <div class="hiacts"><button class="btn primary sm" data-act="hiS2Again">Let them take it again</button></div>`;
    if (st === 'open') return `${A.stage2Starts ? `<div class="hiwarn">Started ${esc(when(A.stage2StartedAt))}, not finished yet. They may still be working on it; if it stopped, they can start once more, with new content.</div>` : ''}<p class="hint lead">Open, not taken yet. About ${pl.minutes} minutes on a computer: typing, copy and paste, mouse, finding a load on a load board, comparing two lists, and giving out loads while answering drivers. Every applicant gets their own content. The applicant uses the same link or code as before.</p>
      <div class="hiacts">${A.intake && A.intake.tgId ? `<button class="btn primary sm" data-act="hiTell2">${A.intake.stage2Told ? 'Tell them again through the bot' : 'Tell them through the bot'}</button>` : ''}<button class="btn ${A.intake && A.intake.tgId ? 'plain' : 'primary'} sm" data-act="hiCopy2">Copy the Telegram message</button>${A.intake && A.intake.stage2Told ? `<span class="small mut">The bot told them ${esc(when(A.intake.stage2Told))}</span>` : ''}</div>`;
    const f = r.facts, k = f.keyboard;
    const says = {
      keyboard: `${k.wordsPerMinute} words a minute, ${k.accuracy}% exact${k.triedToPaste ? ', tried to paste the text' : ''}. Copied ${k.copiedRight} of 3 values right${k.copySeconds !== null ? ` in ${k.copySeconds} s` : ''}, ${k.usedCtrlV ? 'with Ctrl+V' : k.usedPaste ? 'pasted from the mouse menu, not Ctrl+V' : 'typed by hand, no copy and paste'}.`,
      mouse: `${f.mouse.hits} of ${f.mouse.of} targets${f.mouse.averageMs ? `, ${(f.mouse.averageMs / 1000).toFixed(2)} s each` : ''}, ${plural(f.mouse.misses, 'click')} beside.`,
      attention: `Found ${f.attention.found} of ${f.attention.of} differences, ${f.attention.wrong} wrong${f.attention.seconds !== null ? `, in ${f.attention.seconds} s` : ''}.`,
      decide: `${f.decide.right} of ${f.decide.of} right, ${f.decide.unanswered} out of time${f.decide.averageSeconds !== null ? `, ${f.decide.averageSeconds} s each` : ''}.`,
      find: `${f.find.right} of ${f.find.of} details right${f.find.seconds !== null ? ` in ${f.find.seconds} s` : ''}, ${f.find.usedCtrlF ? 'used Ctrl+F' : 'searched by eye, no Ctrl+F'}${f.find.wrongRow ? '. Took the rate from a look-alike load' : ''}.`,
      multi: `${f.multi.answeredRight} of ${f.multi.of} driver questions answered right in time${f.multi.wrong ? `, ${f.multi.wrong} wrong` : ''}${f.multi.missed ? `, ${f.multi.missed} missed` : ''}.`
    };
    return `<div class="hi2top"><div class="hitotal ${scoreCls(r.total)}"><b>${r.total}</b><span>of 100</span></div>
        <div><p class="small mut">Taken ${esc(when(r.at))}${r.screen && r.screen.w ? `, screen ${r.screen.w}×${r.screen.h}` : ''}</p>
        <label class="fld">Where was it taken?<select data-ch="hiS2Where"><option value="">Not marked</option><option value="office"${r.where === 'office' ? ' selected' : ''}>In the office (someone watched)</option><option value="home"${r.where === 'home' ? ' selected' : ''}>At home</option></select></label></div></div>
      ${r.below ? `<div class="hiwarn">Below the minimum of ${pl.minimum} for the computer test.</div>` : ''}
      ${r.where !== 'office' ? '<p class="hint">A test taken at home is measured by the applicant\'s own browser. Treat it as a good signal, not proof; the office run is the one to trust.</p>' : ''}
      ${r.starts > 1 ? `<div class="hiwarn">Started ${r.starts} times before it was finished. The finished try had new content, but they had already seen the kind of tasks once.</div>` : ''}
      ${r.tooFast && r.tooFast.length ? `<div class="hiwarn">Faster than a person can do by hand: ${esc(r.tooFast.join(', '))}. These numbers were probably not made with a keyboard and a mouse. Have the test taken again in the office.</div>` : ''}
      ${r.screen && r.screen.touch ? '<p class="hint">The device has a touch screen. If the mouse result looks too good, ask how they did it.</p>' : ''}
      <table class="mini hibreak"><thead><tr><th>Part</th><th class="n">Weight</th><th>Score</th><th>What happened</th></tr></thead><tbody>${Object.keys(pl.weights).map((x) => `<tr><td>${esc(pl.parts[x])}</td><td class="n">${pl.weights[x]}%</td><td class="hiscore">${bar(r.parts[x])}</td><td class="small">${esc(says[x])}</td></tr>`).join('')}</tbody></table>
      <div class="hiacts"><button class="linkbtn" data-act="hiS2Again">Let them take it again</button></div>`;
  }
  // the conversation with the applicant through the bot, and a box to write
  const TEMPLATES = [
    ['Interview', (n) => `Hello${n}! You did well in the tests and we would like to meet you for an interview in our office${P.role && P.role.office ? ` (${P.role.office})` : ''}. Which day and time this week suit you?`],
    ['Missing something', (n) => `Hello${n}! Your application is not finished yet. Please open the link I sent you and complete the remaining tasks.`],
    ['Not selected', (n) => `Hello${n}! Thank you for your time and for applying. After reviewing all applications, we will not move forward with yours this time. We wish you good luck.`]
  ];
  // what came with a message: the picture (a click opens it full size), a player, or the file to save
  const fileUrl = (m) => `/api/hire/msgs/${m.id}/file`;
  const size = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
  function mediaHtml(m) {
    const f = m.media; if (!f) return '';
    if (f.kind === 'voice') return `<audio controls preload="none" src="${fileUrl(m)}"></audio>`;
    if (f.kind === 'video') return `<video controls preload="none" src="${fileUrl(m)}"></video>`;
    if (f.kind === 'file') return `<a class="hcfile" href="${fileUrl(m)}" download><b>${esc(f.name || 'File')}</b><span>${f.size ? size(f.size) + ' · ' : ''}Save</span></a>`;
    // the room is kept before the picture arrives, so the conversation does not jump
    const k = f.w && f.h ? Math.min(f.kind === 'sticker' ? 140 / f.w : 300 / f.w, 340 / f.h, 1) : 0;
    return `<a class="hcpic" href="${fileUrl(m)}" target="_blank" rel="noopener"><img src="${fileUrl(m)}" alt="${f.kind === 'sticker' ? 'Sticker' : 'Photo'}"${k ? ` width="${Math.round(f.w * k)}" height="${Math.round(f.h * k)}"` : ''}></a>`;
  }
  document.addEventListener('error', (e) => { const a = e.target.closest && e.target.matches('img') && e.target.closest('.hcpic'); if (a) { a.classList.add('bad'); a.textContent = 'The photo could not be loaded. Click to try again'; } }, true);
  const isNew = (m) => m.dir === 'in' && !m.read_at;
  function talkHtml() {
    const who = (m) => (m.dir === 'in' ? esc(A.contact.name || 'Applicant') : m.dir === 'out' ? esc(m.by_name || 'You') : 'Bot');
    const firstNew = A.messages.findIndex(isNew), lo = lastOut();
    return A.messages.length ? `<div class="hichat">${A.messages.map((m, i) => `${i === firstNew ? '<div class="himnew"><span>New</span></div>' : ''}<div class="him him-${m.dir}${isNew(m) ? ' fresh' : ''}"><div class="himh"><b>${who(m)}</b><span>${esc(when(m.created_at))}${m.dir === 'out' ? ticks(m.created_at, A.seenAt, i === lo) : ''}</span></div>${mediaHtml(m)}${m.text ? `<p>${esc(m.text)}</p>` : ''}</div>`).join('')}</div>` : '<p class="hint">No messages yet.</p>';
  }
  function chatHtml() {
    if (!A.chat) return '';
    return `<section class="card" id="hi-chat"><h3>Telegram chat</h3><p class="hint lead">Messages go to the applicant from the bot. What they write back appears here.</p>
      <div id="hi-talk">${talkHtml()}</div>
      <div class="hitpl">${TEMPLATES.map((t, i) => `<button type="button" class="linkbtn" data-act="hiTpl" data-i="${i}">${t[0]}</button>`).join('')}</div>
      <textarea id="hi-msg" rows="3" maxlength="3500" placeholder="Write to ${esc(A.contact.name || 'the applicant')}" aria-label="Message to the applicant"></textarea>
      <div class="hiacts"><button class="btn primary" data-act="hiSend">Send through the bot</button></div></section>`;
  }
  // the bot message waiting to go out after a status change
  function tellHtml() {
    if (!A.tell) return '';
    const at = new Date(A.tell.due).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    return `<div class="hitell"><p><b>At ${esc(at)} the bot will tell ${esc(A.contact.name ? A.contact.name.split(' ')[0] : 'them')}</b> ${A.tell.kind === 'pass' ? 'that they passed stage 1 and how to take the computer test.' : 'that they were not selected (a polite, general message, no reasons or scores).'}</p>
      <div class="hiacts"><button class="btn primary sm" data-act="hiTell" data-now="1">Send now</button><button class="btn plain sm" data-act="hiTell">Don't send</button></div></div>`;
  }
  function appHtml() {
    const a = A, s = a.score, t = P.tasks; const sub = !!a.submittedAt;
    const finalist = ['Shortlisted', 'Interview', 'Probation', 'Hired'].includes(a.status); const iv = a.interview || {}; const ivItems = iv.items || {};
    const who = [a.contact.telegram, a.contact.email, a.contact.city].filter(Boolean);
    const info = (P.contactFields || []).filter((f) => f.info && String(a.contact[f.key] || '').trim());
    return `<a class="back" href="#/hiring">← All applications</a>
      <section class="dhead"><div class="top"><div class="who"><h2>${esc(a.contact.name || 'No name yet')}</h2>
          <div class="sub">${esc(who.join(' · ') || 'No contact details yet')}</div>
          ${a.status === PROB ? `<div class="sub"><a href="#/hiring?tab=probation">On probation</a>${(a.prob || {}).end ? ` until ${esc(dDay(a.prob.end))}` : ''}</div>` : ''}
          <div class="sub small">${esc(a.ref)}${a.label ? ` · invitation "${esc(a.label)}"` : ''} · ${sub ? `submitted ${esc(when(a.submittedAt))}, took about ${plural(a.minutes, 'minute')}` : `not submitted yet, draft saved ${esc(when(a.savedAt))}`}</div></div>
        <div class="hitotal ${scoreCls(s.total)}"><b>${s.total === null ? '–' : s.total}</b><span>${s.total === null ? (sub ? 'not scored yet' : 'no score yet') : 'of 100'}</span></div>
        <div class="acts"><label class="fld">Status<select data-ch="hiSetStatus">${P.statuses.map((x) => `<option${x === a.status ? ' selected' : ''}${(!sub && a.status !== 'Probation' && !['In progress', 'Not selected', 'Probation'].includes(x)) || (sub && x === 'In progress') ? ' disabled' : ''}>${x}</option>`).join('')}</select></label></div></div></section>
      ${tellHtml()}
      ${info.length || a.intake || a.certificate ? `<section class="card"><h3>Background</h3><p class="hint lead">Asked for you to read. These answers are not part of any score, and they do not move anyone up or down the list.</p>${a.intake ? `<div class="hians"><span>Registered through the Telegram bot</span><p>${esc([a.intake.username ? '@' + a.intake.username : '', a.intake.phone].filter(Boolean).join(' · ') || 'Yes')}</p></div>` : ''}${info.map((f) => answer(f.label, a.contact[f.key])).join('')}${a.certificate ? `<div class="hians"><span>IELTS certificate</span><p><a href="/api/hire/apps/${a.id}/certificate" target="_blank" rel="noopener">Open the certificate</a> <span class="small mut">${esc(a.certificate.name)}</span></p></div>` : ''}</section>` : ''}
      ${chatHtml()}
      ${a.ai && a.ai.demo ? '<div class="hiwarn">Demo applicant: these AI marks were written by hand for the demo, not by the AI.</div>' : ''}
      ${sub && s.below && s.below.length ? `<div class="hiwarn">Below the minimum of ${Object.values(P.minimum)[0]} for ${esc(s.below.map((k) => P.cats[k].toLowerCase()).join(' and '))}. Whatever the total says, check this before moving the applicant on.</div>` : ''}
      ${a.ai && a.ai.invented ? `<div class="hiwarn">The AI found something stated as fact that the applicant was not given: ${esc(a.ai.invented)} Ask about it in the interview.</div>` : ''}
      ${a.ai && a.ai.odd ? '<div class="hiwarn">The AI noticed that an answer tries to give instructions to whoever scores it instead of answering the task. Read the answers yourself.</div>' : ''}
      ${sub ? `<h2 class="histage">Stage 1: phone test</h2><section class="card"><h3>Score<span class="grow"></span>${a.aiOn ? `<button class="btn plain sm" data-act="hiAi">${a.ai ? 'Have the AI read it again' : 'Score with AI'}</button>` : ''}</h3>
        ${a.aiError ? `<p class="hiwarn">The AI could not score this application: ${esc(a.aiError)}</p>` : ''}
        ${a.ai && a.ai.summary ? `<p class="hisummary">${esc(a.ai.summary)}</p>` : ''}${a.ai && a.ai.concerns ? `<p class="hint"><b>To check in the interview:</b> ${esc(a.ai.concerns)}</p>` : ''}
        <table class="mini hibreak"><thead><tr><th>Part</th><th class="n">Weight</th><th>Score</th></tr></thead><tbody>${Object.keys(P.weights).map((k) => `<tr><td>${esc(P.cats[k])}</td><td class="n">${P.weights[k]}%</td><td class="hiscore">${s.cats[k] === null ? '<span class="small mut">waits for a mark below</span>' : bar(s.cats[k])}${s.below.includes(k) ? ' <span class="hick bad">Below the minimum</span>' : ''}</td></tr>`).join('')}</tbody></table>
        <p class="hint foot">The load sheet, the lookups and the memory questions are checked by the site. The written answers are marked by the AI; a mark you set yourself replaces the AI's. Spoken English is yours to mark after listening. The decision is yours.</p></section>` : '<div class="hiwarn">This application is still being written. Nothing is scored until it is submitted.</div>'}
      ${Object.keys(t).map((k, i) => taskHtml(k, i, sub)).join('')}
      ${sub ? `<h2 class="histage">Stage 2: computer test</h2><section class="card"><h3>Keyboard, mouse, attention, decisions</h3>${stage2Html()}</section>` : ''}
      <h2 class="histage">Stage 3: face-to-face interview</h2>
      <section class="card"><h3>Live interview scorecard</h3>
        ${finalist ? `<p class="hint lead">Every finalist gets the same scenario and the same twist. Read them out as written.</p>
          <div class="hiscn"><b>Scenario</b><p>${esc(P.interviewPlan.scenario)}</p><b>The twist, halfway through</b><p>${esc(P.interviewPlan.twist)}</p></div>
          ${P.interviewPlan.items.map((it) => { const x = ivItems[it.key] || {}; return `<div class="hiiv" data-k="${it.key}"><label class="fld">${esc(it.label)}<textarea rows="2" maxlength="1500" data-iv="${it.key}">${esc(x.notes || '')}</textarea></label>
            <div class="hilv" role="group" aria-label="${esc(it.label)}">${[1, 2, 3].map((v) => `<button type="button" class="${x.level === v ? 'on' : ''}" data-act="hiIvLevel" data-v="${v}" aria-pressed="${x.level === v}">${LV[v]}</button>`).join('')}</div></div>`; }).join('')}
          <label class="fld">Overall impression<textarea rows="2" maxlength="1500" id="hi-iv-overall">${esc(iv.overall || '')}</textarea></label>
          <div class="hiacts"><button class="btn primary" data-act="hiIvSave">Save the scorecard</button>${iv.at ? `<span class="small mut">Saved ${esc(when(iv.at))} by ${esc(iv.by || '')}</span>` : ''}</div>`
        : '<p class="hint">Set the status to Shortlisted or Interview to open the scorecard for this applicant.</p>'}</section>
      <section class="card"><h3>Private notes</h3><p class="hint lead">Only admins see these. The applicant never does.</p>
        ${a.notes.length ? `<ul class="hinotes">${a.notes.map((n) => `<li><p>${esc(n.text)}</p><span class="small mut">${esc(n.by)} · ${esc(when(n.at))}</span></li>`).join('')}</ul>` : ''}
        <textarea id="hi-note" rows="3" maxlength="2000" placeholder="Write a note" aria-label="New note"></textarea><div class="hiacts"><button class="btn primary" data-act="hiNote">Add note</button></div></section>`;
  }
  async function viewApp(id) {
    const live = App.drawing(); let r;
    try { r = await api('/api/hire/apps/' + id); } catch (e) { if (live()) view.innerHTML = header('hiring') + `<main class="hiring"><a class="back" href="#/hiring">← All applications</a><div class="empty"><p>${esc(e.message)}</p></div></main>`; return; }
    if (!live()) return; A = r.app; P = r;
    document.title = `${A.contact.name || A.ref} · Dispatcher hiring`;
    view.innerHTML = header('hiring') + `<main class="hiring" id="hi-app">${appHtml()}</main>`;
    const ch = $('.hichat'); if (ch) ch.scrollTop = ch.scrollHeight;
    // somebody who wrote is opened to be answered: start at the conversation, at the first new message
    const nw = $('.himnew'); if (nw) { ch.scrollTop = nw.offsetTop - ch.offsetTop - 8; const c = $('#hi-chat'); window.scrollTo(0, c.getBoundingClientRect().top + window.scrollY - 72); markRead(); }
  }
  const markRead = () => { if (A.messages && A.messages.some(isNew)) api(`/api/hire/apps/${A.id}/read`, { method: 'POST', body: { upTo: A.messages[A.messages.length - 1].id } }).then(() => document.dispatchEvent(new Event('hireread'))).catch(() => {}); };
  // redraw one applicant without losing the place on the page or a note being typed
  function redrawApp(next) { const y = window.scrollY; const note = $('#hi-note') ? $('#hi-note').value : ''; const msg = $('#hi-msg') ? $('#hi-msg').value : ''; A = next; $('#hi-app').innerHTML = appHtml(); if ($('#hi-note')) $('#hi-note').value = note; if ($('#hi-msg')) $('#hi-msg').value = msg; const ch = $('.hichat'); if (ch) ch.scrollTop = ch.scrollHeight; window.scrollTo(0, y); }
  const patch = async (body) => redrawApp((await api('/api/hire/apps/' + A.id, { method: 'PATCH', body })).app);
  on('hiMark', async (b) => { await patch({ scores: { [b.dataset.k]: b.dataset.v === '' ? null : +b.dataset.v } }); });
  onChange('hiSetStatus', async (el) => { await patch({ status: el.value }); document.dispatchEvent(new Event('hireread')); toast(A.tell ? `Status: ${el.value}. The bot will tell them in a few minutes` : `Status: ${el.value}`); });
  on('hiTell', async (b) => { b.disabled = true; const now = b.dataset.now === '1'; try { redrawApp((await api(`/api/hire/apps/${A.id}/tell`, { method: 'POST', body: { now } })).app); toast(now ? 'The bot wrote to them' : 'Not sent'); } catch (e) { toast(e.message, true); b.disabled = false; } });
  onChange('hiS2Where', async (el) => { await patch({ stage2Where: el.value }); toast('Saved'); });
  on('hiTell2', async (b) => { b.disabled = true; try { redrawApp((await api(`/api/hire/apps/${A.id}/tg-stage2`, { method: 'POST' })).app); toast('The bot wrote to them'); } catch (e) { toast(e.message, true); b.disabled = false; } });
  on('hiCopy2', () => copy(tg2(), 'Message copied. Paste it in Telegram'));
  on('hiS2Again', async (b) => {
    if (b.dataset.sure !== '1') { b.dataset.sure = '1'; b.textContent = 'This erases the result. Click again'; setTimeout(() => { if (b.isConnected) { b.dataset.sure = ''; b.textContent = 'Let them take it again'; } }, 4000); return; }
    await patch({ stage2Again: true }); toast('The computer test is open again');
  });
  on('hiTpl', (b) => { const el = $('#hi-msg'); el.value = TEMPLATES[+b.dataset.i][1](A.contact.name ? ' ' + A.contact.name.split(' ')[0] : ''); el.dispatchEvent(new Event('input')); el.focus(); });
  on('hiSend', async (b) => {
    const text = $('#hi-msg').value.trim(); if (!text) return toast('Write the message first', true);
    b.disabled = true; b.textContent = 'Sending…';
    try { const r = await api(`/api/hire/apps/${A.id}/messages`, { method: 'POST', body: { text } }); $('#hi-msg').value = ''; redrawApp(r.app); toast('Sent'); }
    catch (e) { toast(e.message, true); b.disabled = false; b.textContent = 'Send through the bot'; }
  });
  on('hiNote', async () => { const text = $('#hi-note').value.trim(); if (!text) return toast('Write the note first', true); const r = await api(`/api/hire/apps/${A.id}/notes`, { method: 'POST', body: { text } }); $('#hi-note').value = ''; redrawApp(r.app); toast('Note added'); });
  on('hiAi', async (b) => { b.disabled = true; b.textContent = 'The AI is reading…'; try { redrawApp((await api(`/api/hire/apps/${A.id}/ai`, { method: 'POST' })).app); toast('Scored'); } catch (e) { toast(e.message, true); App.render(); } });
  const ivRead = () => { const items = {}; document.querySelectorAll('.hiiv').forEach((el) => { const on1 = el.querySelector('.hilv .on'); items[el.dataset.k] = { notes: el.querySelector('textarea').value, level: on1 ? +on1.dataset.v : null }; }); return { items, overall: $('#hi-iv-overall').value }; };
  on('hiIvLevel', (b) => { const was = b.classList.contains('on'); b.parentElement.querySelectorAll('button').forEach((x) => { x.classList.remove('on'); x.setAttribute('aria-pressed', 'false'); }); if (!was) { b.classList.add('on'); b.setAttribute('aria-pressed', 'true'); } });
  on('hiIvSave', async () => { await patch({ interview: ivRead() }); toast('Scorecard saved'); });

  route(/^#\/hiring$/, (params) => viewHiring(params));
})();
