// Active drivers: hired and still with us. CDL and medical card expiry, working period, and home time.
(() => {
  const { $, esc, view, S, api, toast, on, onChange, header, dialog, plural, person, dateText, dayOf, fmtPhone, today, addDays } = App;
  const SOON = 30; // days before an expiry date when it starts to need attention
  const one = (mode) => (mode === 'Owner-operators' ? 'Owner operator' : mode === 'Company drivers' ? 'Company driver' : '');
  const days = (a, b) => Math.round((new Date(b + 'T12:00:00Z') - new Date(a + 'T12:00:00Z')) / 864e5); // from a to b
  const long = (ymd) => dateText(ymd, { year: 'numeric' });
  // "3 weeks out, 4 days home"
  const periodText = (d) => [d.weeksOut ? `${plural(d.weeksOut, 'week')} out` : '', d.daysHome !== null && d.daysHome !== undefined ? `${plural(d.daysHome, 'day')} home` : ''].filter(Boolean).join(', ');
  App.periodText = periodText; App.expiry = (ymd) => expiry(ymd, today()); App.road = (d) => road(d, today());

  // An expiry date: when, and how it stands today.
  function expiry(ymd, t) {
    if (!ymd) return { cls: 'missing', html: '<span class="none">Not entered</span>', state: 'missing' };
    const n = days(t, ymd);
    const state = n < 0 ? 'expired' : n <= SOON ? 'soon' : 'ok';
    const note = n < 0 ? `Expired ${plural(-n, 'day')} ago` : n === 0 ? 'Expires today' : n <= SOON ? `In ${plural(n, 'day')}` : '';
    return { state, html: `<b>${esc(long(ymd))}</b>${note ? `<span class="dtag ${n <= 0 ? 'bad' : 'warn'}">${note}</span>` : ''}` };
  }
  // Home time: out since a date, for so many weeks.
  function road(d, t) {
    if (!d.outSince) return { state: '', html: '<span class="none">Not entered</span>' };
    const on = days(d.outSince, t) + 1;
    if (!d.weeksOut) return { state: '', html: `Out since ${esc(dateText(d.outSince))}<div class="small mut">Day ${on}</div>` };
    const home = addDays(d.outSince, Math.round(d.weeksOut * 7)); const left = days(t, home);
    const state = left < 0 ? 'over' : left <= 3 ? 'due' : '';
    return { state, home, html: `Out since ${esc(dateText(d.outSince))}<div class="small ${state ? '' : 'mut'}">${left < 0 ? `<span class="dtag bad">Home time ${plural(-left, 'day')} overdue</span>` : left <= 3 ? `<span class="dtag warn">Due home ${left ? esc(dateText(home, { weekday: 'short' })) : 'today'}</span>` : `Due home ${esc(dateText(home, { weekday: 'short' }))}`}</div>` };
  }

  let filter = '', coFilter = '', data = null;
  const TGK = { dispatch: 'Dispatch', eld: 'ELD', accounting: 'Acct' };
  // Home time planner: at home and coming back (confirm 2 days before; ticket?), going home, weeks out nearly up
  const hnice = (d) => (d ? dateText(d, { weekday: 'short', month: 'short', day: 'numeric' }) : '');
  let hp = null;
  async function homePlan(el) {
    if (!el) return; try { hp = await api('/api/hometime'); } catch (e) { return; }
    const t = today(); const inD = (d) => { const n = days(t, d); return n === 0 ? 'today' : n === 1 ? 'tomorrow' : n > 0 ? `in ${n} days` : `${-n} days ago`; };
    const home = hp.now.filter((h) => h.status === 'home'), going = hp.now.filter((h) => h.status === 'planned');
    const five = (items) => `<ul class="hlist">${items.slice(0, 5).join('')}</ul>${items.length > 5 ? `<details><summary class="small">${items.length - 5} more</summary><ul class="hlist">${items.slice(5).join('')}</ul></details>` : ''}`;
    if (!home.length && !going.length && !hp.due.length) { el.innerHTML = ''; return; }
    const li = (h) => `<li data-h="${h.driver_id}"><a href="#/active/${h.driver_id}"><b>${esc(h.name)}</b></a>${h.truck ? ` <span class="small mut">truck ${esc(h.truck)}</span>` : ''}
        <span class="small">${h.status === 'planned' && h.leave_on ? `Leaves ${esc(hnice(h.leave_on))} · ` : ''}${h.back_on ? `Back <b>${esc(hnice(h.back_on))}</b> (${inD(h.back_on)})` : '<span class="cwarn">Return date not known</span>'}
        ${h.needs_ticket ? ' · <span class="dtag warn">Needs a ticket</span>' : ''}${h.confirmed_at ? ' · <span class="okt">Confirmed</span>' : h.confirm_asked_at ? ' · <span class="small mut">asked, not confirmed yet</span>' : ''}${h.back_on && days(t, h.back_on) < 0 ? ' · <span class="dtag bad">Late</span>' : ''}</span>
        <span class="hact"><button class="linkbtn" data-act="hBack">Back on the road</button> <button class="linkbtn" data-act="hEdit">Change</button></span></li>`;
    el.innerHTML = `<section class="card homeplan"><h3>Home time</h3><div class="hcols">
      <div><h4>At home <span class="cnt">${home.length}</span></h4>${home.length ? five(home.map(li)) : '<p class="small mut">Nobody.</p>'}</div>
      <div><h4>Going home <span class="cnt">${going.length}</span></h4>${going.length ? five(going.map(li)) : '<p class="small mut">Nobody planned.</p>'}</div>
      <div><h4>Weeks out nearly up <span class="cnt">${hp.due.length}</span></h4>${hp.due.length ? five(hp.due.map((d) => `<li data-h="${d.driver_id}"><a href="#/active/${d.driver_id}"><b>${esc(d.name)}</b></a>
        <span class="small">${+d.days_left < 0 ? `<span class="dtag bad">${-d.days_left} days overdue</span>` : `home by ${esc(hnice(d.home_by))} (${inD(d.home_by)})`}</span> <span class="hact"><button class="linkbtn" data-act="hEdit">Plan</button></span></li>`)) : '<p class="small mut">Nobody in the next 2 weeks.</p>'}</div></div>
      <p class="small mut">From the driver groups. Two days before he comes back the bot asks him to confirm (ticket?) and tells his recruiter and dispatcher.</p></section>`;
  }
  on('hBack', async (b) => { const id = +b.closest('[data-h]').dataset.h; try { await api('/api/hometime', { method: 'POST', body: { driverId: id, status: 'back' } }); toast('Back on the road: his days on the road start today'); viewActive(); } catch (e) { App.fail(e); } });
  on('hEdit', (b) => { const id = +b.closest('[data-h]').dataset.h; const h = hp.now.find((x) => x.driver_id === id) || { driver_id: id, status: 'planned', name: (hp.due.find((x) => x.driver_id === id) || {}).name };
    dialog(`<form id="hForm" class="dform"><h2>Home time: ${esc(h.name || '')}</h2>
      <label class="fld">Now<select name="status"><option value="planned" ${h.status === 'planned' ? 'selected' : ''}>Going home</option><option value="home" ${h.status === 'home' ? 'selected' : ''}>At home</option><option value="cancelled">Called off</option></select></label>
      <div class="frow"><label class="fld">Leaves<input type="date" name="leaveOn" value="${esc(h.leave_on || '')}"></label><label class="fld">Comes back<input type="date" name="backOn" value="${esc(h.back_on || '')}"></label></div>
      <label class="chk"><input type="checkbox" name="needsTicket" ${h.needs_ticket ? 'checked' : ''}> Needs a ticket to come back</label>
      <label class="chk"><input type="checkbox" name="confirmed" ${h.confirmed_at ? 'checked' : ''}> He confirmed the date</label>
      <p class="err" id="hErr" role="alert"></p><div class="drow"><button class="btn primary">Save</button><button type="button" class="btn plain" data-act="closeDialog">Cancel</button></div></form>`, (d) => {
      $('#hForm', d).onsubmit = async (e) => { e.preventDefault(); const f = new FormData(e.target);
        try { await api('/api/hometime', { method: 'POST', body: { driverId: id, status: f.get('status'), leaveOn: f.get('leaveOn'), backOn: f.get('backOn'), needsTicket: !!f.get('needsTicket'), confirmed: !!f.get('confirmed') } }); d.close(); toast('Saved'); viewActive(); } catch (er) { $('#hErr').textContent = er.message; } };
    }); });
  // money matters the AI read in the driver groups that nobody has settled yet (admins)
  async function moneyCard(el) {
    if (!el || S.me.role !== 'admin') return; let r; try { r = await api('/api/money/open'); } catch (e) { return; }
    if (!el.isConnected || !r.list.length) { el.innerHTML = ''; return; }
    el.innerHTML = `<details class="card monopen" ${moneyShown ? 'open' : ''}><summary><h3>Money to settle <span class="cnt">${r.list.length}</span></h3><span class="small mut">from the weekly money summaries, last 8 weeks</span></summary>
      <ul class="list">${r.list.map((x, i) => `<li><a class="nml mdr" href="#/active/${x.driverId}">${i && r.list[i - 1].driverId === x.driverId ? '' : `<b>${esc(x.driver)}</b>${x.unit ? ` <span class="small mut">${esc(x.unit)}</span>` : ''}`}</a><span class="grow">${esc(x.text)} <span class="small mut">week of ${esc(dateText(x.week))}</span></span><button type="button" class="btn plain sm" data-act="moneySettle" data-driver="${x.driverId}" data-week="${x.week}" data-text="${esc(x.text)}">Settled</button></li>`).join('')}</ul></details>`;
    const d = el.querySelector('details'); d.ontoggle = () => { moneyShown = d.open; };
  }
  let moneyShown = false;
  on('moneySettle', async (b) => { b.disabled = true; try { await api('/api/money/settle', { method: 'POST', body: { driverId: +b.dataset.driver, week: b.dataset.week, text: b.dataset.text } }); toast('Settled'); moneyCard(document.getElementById('moneyOpen')); } catch (e) { b.disabled = false; toast(e.message, true); } });
  async function viewActive(params) {
    const show = params && params.get ? params.get('show') : null; // a link from the dashboard
    if (show) { history.replaceState(null, '', '#/active'); if (show === 'money') moneyShown = true; else if (['mood', 'leaving', 'expiring', 'missing', 'home'].includes(show)) { filter = show; coFilter = ''; } }
    const live = App.drawing(); const r = await api('/api/active'); if (!live()) return; data = r;
    document.title = 'Active drivers · FleetHire';
    const t = r.today;
    const rows = r.drivers.map((d) => ({ d, cdl: expiry(d.cdlExpires, t), med: expiry(d.medExpires, t), road: road(d, t) }));
    const bad = (x) => ['expired', 'soon'].includes(x.cdl.state) || ['expired', 'soon'].includes(x.med.state);
    const missing = (x) => x.cdl.state === 'missing' || x.med.state === 'missing';
    const due = (x) => ['due', 'over'].includes(x.road.state);
    const inCo = (x) => !coFilter || (coFilter === 'none' ? !x.d.companyId : x.d.companyId === +coFilter);
    const moody = (x) => x.d.moodIssue || x.d.openAlerts > 0;
    const leaving = (x) => x.d.risk && x.d.risk.level !== 'low';
    const tests = { '': () => true, mood: moody, leaving, expiring: bad, missing, home: due };
    const shown = rows.filter((x) => inCo(x) && tests[filter](x));
    const n = (f) => rows.filter((x) => inCo(x) && f(x)).length;
    // one table per company; drivers who need attention first
    const sortD = (a, b) => (((b.d.risk || {}).score || 0) >= 50) - (((a.d.risk || {}).score || 0) >= 50) || (moody(b) - moody(a)) || a.d.name.localeCompare(b.d.name);
    const groups = [...(S.me.companies || []).map((c) => [c, shown.filter((x) => x.d.companyId === c.id)]), [null, shown.filter((x) => !x.d.companyId || !(S.me.companies || []).some((c) => c.id === x.d.companyId))]]
      .filter(([, l]) => l.length).map(([c, l]) => [c, l.sort(sortD)]);
    // one line per driver: short dates, the tags only when something needs attention
    const short = (ymd) => (ymd ? dateText(ymd, { month: 'short', day: 'numeric', year: '2-digit' }) : '');
    const doc = (ymd, x) => (!ymd ? '<span class="none">—</span>' : `<span class="${x.state === 'expired' ? 'cbad' : x.state === 'soon' ? 'cwarn' : ''}" title="${esc(long(ymd))}${x.state === 'expired' ? ', expired' : x.state === 'soon' ? ', expires soon' : ''}">${esc(short(ymd))}</span>`);
    const roadCell = (d, rd) => { if (!d.outSince) return `<span class="none">${esc(periodText(d)) || '—'}</span>`;
      const on = days(d.outSince, t) + 1; const tag = rd.state === 'over' ? '<span class="dtag bad">Home overdue</span>' : rd.state === 'due' ? '<span class="dtag warn">Due home</span>' : '';
      return `<span title="Out since ${esc(long(d.outSince))}${periodText(d) ? '. ' + esc(periodText(d)) : ''}">Day ${on}${d.weeksOut ? ` of ${Math.round(d.weeksOut * 7)}` : ''}</span>${tag ? `<div>${tag}</div>` : ''}`; };
    const row = ({ d, cdl, med, road: rd }) => `<tr data-id="${d.id}">
      <th scope="row"><a class="nml" href="#/active/${d.id}"><b>${esc(d.name)}</b></a>${d.mode === 'Owner-operators' ? ' <span class="mtag" title="Owner operator">OO</span>' : d.mode === 'Company drivers' ? ' <span class="mtag" title="Company driver">CD</span>' : ''}${d.openAlerts ? ` <a class="latetag" href="#/active/${d.id}">${plural(d.openAlerts, 'alert')}</a>` : ''}${d.risk && d.risk.level !== 'low' ? ` <a class="dtag ${d.risk.level === 'high' ? 'bad' : 'warn'}" href="#/active/${d.id}" title="${esc(d.risk.reasons.join('\n'))}">May leave</a>` : ''}</th>
      <td class="nowrap">${d.truck ? (d.truck.id ? `<a href="#/truck/${d.truck.id}">${esc(d.truck.unit)}</a>` : esc(d.truck.unit)) : '<span class="none">—</span>'}</td>
      <td class="nowrap small">${d.phone ? App.phone(d.phone, '') : ''}</td>
      <td class="exp nowrap">${doc(d.cdlExpires, cdl)}</td><td class="exp nowrap">${doc(d.medExpires, med)}</td>
      <td class="nowrap">${roadCell(d, rd)}</td>
      <td class="nowrap small mut" title="${d.ownerId ? 'Recruiter: ' + esc(person(d.ownerId)) : ''}">${d.hiredAt ? esc(short(dayOf(d.hiredAt))) : ''}</td>
      <td>${App.moodDots(d.mood)}</td>
      <td class="tgmini">${['dispatch', 'eld', 'accounting'].map((k) => (d.groups && d.groups[k] ? `<a class="on" href="#/telegram/${d.groups[k]}" title="${TGK[k]} group">${TGK[k][0]}</a>` : `<span title="No ${TGK[k]} group yet">${TGK[k][0]}</span>`)).join('')}</td>
      <td>${S.me.role === 'dispatcher' ? '' : '<button class="linkbtn" data-act="activeEdit">Edit</button>'}</td></tr>`;
    const seg = [['', `All ${n(() => true)}`], ['mood', `Needs attention ${n(moody)}`], ['leaving', `May leave ${n(leaving)}`], ['expiring', `Expiring ${n(bad)}${n((x) => x.cdl.state === 'expired' || x.med.state === 'expired') ? ` (${n((x) => x.cdl.state === 'expired' || x.med.state === 'expired')} expired)` : ''}`], ['missing', `Dates missing ${n(missing)}`], ['home', `Due home ${n(due)}`]];
    view.innerHTML = header('active') + `<main>${App.pageHead('Active drivers', `${plural(n(() => true), 'hired driver')} on the road: documents, days on the road and home time.`)}
      <div id="moneyOpen"></div><div id="homePlan"></div>
      <div class="pagebar"><div class="seg" role="group" aria-label="Show">${seg.map(([k, l]) => `<button data-act="activeFilter" data-k="${k}" class="${filter === k ? 'on' : ''}" aria-pressed="${filter === k}">${l}</button>`).join('')}</div>
        ${(S.me.companies || []).length ? `<select class="pick line" data-ch="activeCo" aria-label="Company"><option value="">All companies</option>${S.me.companies.map((c) => `<option value="${c.id}" ${String(c.id) === coFilter ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}<option value="none" ${coFilter === 'none' ? 'selected' : ''}>No company</option></select>` : ''}
        <span class="grow"></span></div>
      ${r.drivers.length ? `${groups.map(([co, list]) => `<section class="cotable"><h3 class="cohead">${co ? App.coTag(co.id, true) : '<span class="co none">No company</span>'}<span class="small mut">${plural(list.length, 'driver')}</span></h3>
        <div class="sheet"><table class="active compact"><colgroup><col><col style="width:70px"><col style="width:150px"><col style="width:96px"><col style="width:96px"><col style="width:150px"><col style="width:82px"><col style="width:80px"><col style="width:76px"><col style="width:44px"></colgroup>
        <thead><tr><th>Driver</th><th>Truck</th><th>Phone</th><th title="CDL expires">CDL</th><th title="Medical card expires">Medical</th><th title="Days on the road this stretch, of the planned days out">On the road</th><th>Hired</th><th title="Mood the last 3 days">Mood</th><th title="Telegram groups: Dispatch, ELD, Accounting">Groups</th><th></th></tr></thead>
        <tbody>${list.map(row).join('')}</tbody></table></div></section>`).join('') || '<div class="empty"><p>No drivers in this group.</p></div>'}
        <p class="hint foot">Mood: the driver's mood each of the last 3 days, from the evening summary of his Telegram groups (a red edge means an alert that day). Dates turn yellow ${SOON} days before they expire and red once expired. Enter only the expiry dates here, never license numbers. A driver is listed here once marked hired.</p>`
        : '<div class="empty"><p>No active drivers yet.</p>Drivers appear here once they are marked hired at the end of onboarding.</div>'}
      ${r.left.length ? `<section class="card" style="margin-top:14px"><h3>Left in the last 6 months</h3><ul class="list">${r.left.map((d) => `<li data-id="${d.id}"><span class="grow"><a class="nml" href="#/driver/${d.id}"><b>${esc(d.name)}</b></a> ${App.coTag(d.companyId)}
          <span class="small mut">left ${esc(long(d.leftOn))}${d.leftReason ? `: ${esc(d.leftReason)}` : ''}</span></span><button class="btn plain sm" data-act="activeBack">Active again</button></li>`).join('')}</ul></section>` : ''}
    </main>`;
    homePlan(document.getElementById('homePlan')); moneyCard(document.getElementById('moneyOpen'));
  }
  on('activeFilter', (b) => { filter = b.dataset.k; viewActive(); });
  onChange('activeCo', (el) => { coFilter = el.value; viewActive(); });
  on('activeEdit', (b) => activeDialog(data.drivers.find((d) => d.id === +b.closest('[data-id]').dataset.id), viewActive));
  on('activeBack', async (b) => { await api('/api/drivers/' + b.closest('[data-id]').dataset.id, { method: 'PATCH', body: { leftOn: null } }); toast('Back on the active list'); viewActive(); });

  // Documents, working period and home time for one driver (this page and the driver's own page).
  function activeDialog(d, after) {
    const t = today();
    dialog(`<form id="actForm" class="dform"><h2>${esc(d.name)}</h2>
      <h3 class="fsub first">Documents</h3><div class="grid2">
        <label class="fld">CDL expires<input name="cdlExpires" type="date" value="${esc(d.cdlExpires || '')}"></label>
        <label class="fld">Medical card expires<input name="medExpires" type="date" value="${esc(d.medExpires || '')}"></label></div>
      <p class="hint" style="margin-top:-4px">Only the expiry dates. Never type license numbers here.</p>
      <h3 class="fsub">Working period</h3><div class="grid2">
        <label class="fld">Weeks out before going home<input name="weeksOut" type="number" min="0.5" max="26" step="0.5" value="${d.weeksOut ?? ''}" placeholder="e.g. 3"></label>
        <label class="fld">Days home<input name="daysHome" type="number" min="0" max="60" step="1" value="${d.daysHome ?? ''}" placeholder="e.g. 4"></label>
        <label class="fld">Out on the road since<span class="inrow"><input name="outSince" type="date" value="${esc(d.outSince || '')}" max="${t}"><button type="button" class="btn plain sm" data-act="outToday">Today</button></span></label></div>
      <p class="err" id="actErr" role="alert"></p>
      <div class="drow"><button class="btn primary">Save</button><button type="button" class="btn plain" data-act="closeDialog">Cancel</button></div>
      <details class="leftbox"><summary>The driver left the company</summary>
        <div class="form" style="margin-top:10px"><label class="fld">Left on<input id="leftOn" type="date" value="${t}" max="${t}"></label>
          <label class="fld">Why<input id="leftWhy" type="text" maxlength="200" placeholder="Quit, let go, moved to another carrier" list="leftReasons"></label>
          <datalist id="leftReasons"><option value="Quit"><option value="Let go"><option value="Went to another carrier"><option value="Home time"><option value="Pay"><option value="Truck issues"></datalist>
          <button type="button" class="btn danger" data-act="markLeft">Mark as left</button></div>
        <p class="hint">They leave this list and keep their history. A truck from the fleet is freed.</p></details></form>`, (dl) => {
      $('#actForm', dl).onsubmit = async (e) => {
        e.preventDefault(); const body = Object.fromEntries(new FormData(e.target));
        try { await api('/api/drivers/' + d.id, { method: 'PATCH', body }); dl.close(); toast('Saved'); after(); } catch (err) { $('#actErr').textContent = err.message; }
      };
      dl.leftFor = { d, after };
    });
  }
  App.activeDialog = activeDialog;
  on('outToday', () => { const i = $('#actForm [name=outSince]'); if (i) i.value = today(); });
  on('markLeft', async () => {
    const dl = $('#dlg'); const { d, after } = dl.leftFor;
    if (!confirm(`Mark ${d.name} as left on ${long($('#leftOn').value)}?`)) return;
    try { await api('/api/drivers/' + d.id, { method: 'PATCH', body: { leftOn: $('#leftOn').value, leftReason: $('#leftWhy').value } }); dl.close(); toast('Marked as left'); after(); } catch (err) { $('#actErr').textContent = err.message; }
  });

  App.route(/^#\/active$/, viewActive);
})();
