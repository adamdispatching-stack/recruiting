// Truck school (#/school): the truck, lesson by lesson. Read the simple version, hear what a driver says on the
// phone, look at the diagram and the 3D truck, then pass five questions. Questions from passed lessons come back
// day by day (here and as a small part of the daily training). Anyone can add a real photo of a part; an admin approves it.
(() => {
  const { esc, view, S, api, header, toast } = App;
  const rich = (t) => esc(t).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');
  const STEPS = ['Read', 'On the phone', 'Look', 'Test'];
  let P = null;                 // the path
  let L = null, U = null;       // the open lesson, and where the learner is in it
  const rev = { picks: [], busy: false };
  // movement: a draw that follows a real step (not a small redraw) gets a class once, and the styles animate from it
  let fx = ''; const take = () => { const f = fx; fx = ''; return f ? ' fx-' + f : ''; };
  const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  function celebrate(r) {
    if (calm()) return; const box = document.querySelector('.ts-result'); if (!box) return;
    const num = box.querySelector('.ts-num'); if (num && r.score) { let n = 0; num.textContent = `0 / ${r.of}`; const t = setInterval(() => { n += 1; if (!num.isConnected || n >= r.score) { n = r.score; clearInterval(t); } num.textContent = `${n} / ${r.of}`; }, 170); }
    if (!r.passed) return; const c = document.createElement('div'); c.className = 'ts-conf'; c.setAttribute('aria-hidden', 'true');
    for (let i = 0; i < 36; i++) { const p = document.createElement('i'); p.style.cssText = `left:${(Math.random() * 100).toFixed(1)}%;background:${['#F4B400', '#0A6847', '#5B8DEF', '#E5484D', '#19A974'][i % 5]};--d:${(Math.random() * 0.5).toFixed(2)}s;--x:${Math.round(Math.random() * 90 - 45)}px;--r:${Math.round(Math.random() * 600)}deg;--t:${(1.3 + Math.random() * 0.9).toFixed(2)}s`; c.appendChild(p); }
    box.appendChild(c); setTimeout(() => c.remove(), 3000);
  }

  // ---------- the questions that come back (also drawn inside the daily training) ----------
  function reviewHtml(r, where) {
    if (!r || !r.questions.length) return '';
    const n = r.questions.length; const all = r.questions.every((_, i) => rev.picks[i] !== undefined);
    return `<section class="ts-rev${r.done ? ' done' : ''}" data-where="${where}"><div class="ts-revh"><h2><img class="ts-ic" src="/truck/icons/remind.webp" alt="" width="34" height="34">Remember this?</h2><span>${r.done ? `+${r.pts} XP` : `${n} question${n === 1 ? '' : 's'} from lessons you passed · ${r.each} XP each`}</span></div>
      ${r.questions.map((x, i) => `<div class="ts-revq"><small>${esc(x.unit)} · ${esc(x.lesson)}</small><p class="ts-q">${esc(x.q)}</p>
        <ul class="ts-opts">${x.options.map((o, j) => { const mine = r.done ? x.given === j : rev.picks[i] === j; const c = r.done ? (x.right === j ? ' good' : mine ? ' bad' : '') : mine ? ' on' : '';
          return `<li><button type="button" class="ts-opt${c}" data-act="tsRevPick" data-q="${i}" data-o="${j}" ${r.done ? 'disabled' : ''}>${esc(o)}</button></li>`; }).join('')}</ul>
        ${r.done ? `<p class="ts-why ${x.given === x.right ? 'ok' : 'no'}"><b>${x.given === x.right ? 'Right.' : 'Not this time.'}</b> ${esc(x.why)} ${x.given === x.right ? '' : `<a href="#/school/${esc(x.lessonId)}">Read the lesson again</a>`}</p>` : ''}</div>`).join('')}
      ${r.done ? '' : `<button type="button" class="ts-go" data-act="tsRevSend" ${all ? '' : 'disabled'}>Check</button>`}</section>`;
  }
  App.on('tsRevPick', (b) => { rev.picks[+b.dataset.q] = +b.dataset.o; App.truck.redraw(); });
  App.on('tsRevSend', async () => {
    if (rev.busy) return; rev.busy = true;
    try { const r = await api('/api/truck/review', { method: 'POST', body: { answers: rev.picks.slice() } }); rev.picks = []; if (r.pts) toast(`+${r.pts} XP`); App.truck.onReview(r.review); } catch (e) { App.fail(e); } finally { rev.busy = false; }
  });
  App.truck = { reviewHtml, redraw: () => {}, onReview: () => {}, reset: () => { rev.picks = []; } };

  // ---------- the path ----------
  const ringOf = (done, total) => { const p = total ? done / total : 0; return `<svg class="ts-ring" viewBox="0 0 36 36" aria-hidden="true"><circle cx="18" cy="18" r="15.5" class="t"/><circle cx="18" cy="18" r="15.5" class="f" stroke-dasharray="${(p * 97.4).toFixed(1)} 97.4" transform="rotate(-90 18 18)"/></svg>`; };
  // The path: one unit is open at a time, its lessons on a line (finished, open or locked); the other units are closed
  // cards. It opens on the unit the learner is in.
  const ICON = { done: '<svg viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
    open: '<svg viewBox="0 0 24 24" width="28" height="28" fill="currentColor" aria-hidden="true"><path d="M8 5.2v13.6a1 1 0 001.5.86l11-6.8a1 1 0 000-1.72l-11-6.8A1 1 0 008 5.2z"/></svg>',
    locked: '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 018 0v3"/></svg>' };
  const ARROW = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 12h15M13 6l6 6-6 6"/></svg>';
  const CHEV = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg>';
  function unitHtml(u, i) {
    const n = u.lessons.length, d = u.lessons.filter((l) => l.state === 'done').length;
    if (P.open !== u.id) return `<section class="tu-unit shut${d === n ? ' full' : ''}"><button type="button" class="tu-shut" data-act="tsUnit" data-id="${esc(u.id)}" aria-expanded="false"><span><small>Unit ${i + 1}</small><b>${esc(u.title)}</b></span><em>${d === n ? 'Done' : d ? `${d} of ${n}` : ''}</em>${CHEV}</button></section>`;
    const cur = u.lessons.find((l) => l.state === 'open');
    return `<section class="tu-unit on${d === n ? ' full' : ''}" id="tu-${esc(u.id)}"><div class="tu-head"><div><small>Unit ${i + 1}</small><h2>${esc(u.title)}</h2><p>${esc(u.blurb)}</p></div><img src="/truck/icons/unit-${esc(u.id)}.webp" alt="" width="104" height="104"></div>
      <div class="tu-bar" role="img" aria-label="${d} of ${n} lessons complete"><i style="width:${Math.round((d / n) * 100)}%"></i></div><p class="tu-count">${d} of ${n} lessons complete${d === n ? ' · unit finished' : ''}</p>
      <ol class="tu-line">${u.lessons.map((l, j) => { const now = !!cur && l.id === cur.id;
        const body = `<span class="tu-dot">${ICON[l.state]}</span><span class="tu-text"><small>Lesson ${j + 1}</small><b>${esc(l.title)}</b>${now ? `<span class="tu-start">${l.best !== null ? 'Try again' : 'Start lesson'} ${ARROW}</span>` : l.state === 'done' ? `<i>Passed · best ${l.best} of 5</i>` : ''}</span>`;
        return l.state === 'locked' ? `<li class="locked" style="--i:${j}" aria-label="Lesson ${j + 1}: ${esc(l.title)}, locked. Pass the lesson before it first.">${body}</li>` : `<li class="${l.state}${now ? ' now' : ''}" style="--i:${j}"><a href="#/school/${esc(l.id)}">${body}</a></li>`; }).join('')}</ol></section>`;
  }
  function pathHtml() {
    const pct = P.total ? Math.round((P.done / P.total) * 100) : 0; const nextUp = P.units.flatMap((u) => u.lessons.map((l) => ({ u, l }))).find((x) => x.l.state === 'open');
    if (!P.open) P.open = nextUp ? nextUp.u.id : P.units[0] && P.units[0].id;
    return `<div class="ts${take()}">
      <div class="tu-sum"><div class="ts-big">${ringOf(P.done, P.total)}<b>${pct}%</b></div>
        <div><b>${P.done >= P.total ? 'You finished Truck school' : `${P.done} of ${P.total} lessons passed`}</b><span>${P.xp} XP earned here · ${P.pass} right out of 5 passes a lesson</span></div>
        ${nextUp ? `<a class="ts-go" href="#/school/${esc(nextUp.l.id)}">${P.done ? 'Continue' : 'Start'}</a>` : ''}</div>
      ${S.me.role === 'admin' && P.pending ? `<a class="ts-note" href="#/school/photos">${P.pending} photo${P.pending === 1 ? '' : 's'} of parts waiting for your approval</a>` : ''}
      ${reviewHtml(P.review, 'path')}
      <div class="tu-units">${P.units.map((u, i) => unitHtml(u, i)).join('')}</div></div>`;
  }
  App.on('tsUnit', (b) => { if (!P) return; P.open = b.dataset.id; fx = 'unit'; drawPath(); const el = document.getElementById('tu-' + b.dataset.id); if (el) { const r = el.getBoundingClientRect(); window.scrollTo({ top: window.scrollY + r.top - 84, behavior: calm() ? 'auto' : 'smooth' }); } });
  async function viewPath() {
    const live = App.drawing(); const r = await api('/api/truck'); if (!live()) return; P = r; L = null; rev.picks = [];
    App.truck.redraw = drawPath; App.truck.onReview = (review) => { P.review = review; fx = 'rev'; drawPath(); };
    document.title = 'Truck school · FleetHire'; fx = 'enter'; drawPath();
    // come back where the learner is: the open unit near the top of the screen (not while reminders wait above it)
    const on = document.querySelector('.tu-unit.on'); const waiting = P.review && P.review.questions.length && !P.review.done;
    if (on && P.done && !waiting) { const r2 = on.getBoundingClientRect(); if (r2.top > innerHeight * 0.6) window.scrollTo({ top: window.scrollY + r2.top - 84 }); }
  }
  function drawPath() { const y = window.scrollY; view.innerHTML = header('school') + `<main>${App.pageHead('Truck school', 'How a truck works, what a driver means on the phone, and what to do about it.')}${pathHtml()}</main>`; window.scrollTo(0, y); }

  // ---------- one lesson ----------
  const photoUrl = (id) => `/api/truck/photo/${+id}`;
  function lessonBody() {
    const s = U.step;
    if (s === 0) return `<h1>${esc(L.title)}</h1><div class="ts-read">${L.simple.map((p) => `<p>${rich(p)}</p>`).join('')}</div>
      <details class="ts-deep"><summary>Go deeper</summary><ul>${L.deeper.map((p) => `<li>${rich(p)}</li>`).join('')}</ul></details>`;
    if (s === 1) return `<h1 class="ts-h"><img src="/truck/icons/step-1.webp" alt="" width="44" height="44">On the phone</h1><div class="ts-phone"><div class="ts-says"><small>The driver says</small><p>"${esc(L.phone.says)}"</p></div>
      <div class="ts-means"><small>What it means</small><p>${esc(L.phone.means)}</p></div><div class="ts-do"><small>What you do</small><p>${esc(L.phone.do)}</p></div></div>`;
    if (s === 2) { const src = L.img ? (U.full || !L.img.simple ? L.img.full : L.img.simple) : '';
      return `<h1 class="ts-h"><img src="/truck/icons/step-2.webp" alt="" width="44" height="44">Look</h1>${L.img ? `${L.img.simple ? `<div class="seg ts-seg" role="group" aria-label="Diagram"><button type="button" data-act="tsImg" data-v="0" class="${U.full ? '' : 'on'}">Simple</button><button type="button" data-act="tsImg" data-v="1" class="${U.full ? 'on' : ''}">Full detail</button></div>` : ''}
        <button type="button" class="ts-img" data-act="tsZoom" data-src="${esc(src)}" aria-label="Open the diagram larger"><img src="${esc(src)}" alt="Diagram: ${esc(L.unit.title)}" loading="lazy"></button>` : ''}
      ${L.model ? `<button type="button" class="ts-go ghost" data-act="tsModel"><img class="ts-ic" src="/truck/icons/model.webp" alt="" width="36" height="36">See it on the 3D truck</button>` : ''}
      ${L.parts.length ? `<h2 class="ts-h2">Real photos of the parts</h2><p class="ts-hint">Seen one of these in the yard or at a shop? Add a photo. It shows here for everyone once an admin approves it${S.me.role === 'admin' ? '' : `, and you get ${L.xpPhoto} XP`}.</p>
        <ul class="ts-parts">${L.parts.map((p) => `<li><b>${esc(p.name)}</b><div class="ts-thumbs">${p.photos.map((f) => `<button type="button" class="ts-thumb${f.pending ? ' wait' : ''}" data-act="tsZoom" data-src="${photoUrl(f.id)}" title="${esc(f.pending ? 'Waiting for approval' : 'Photo by ' + f.by)}"><img src="${photoUrl(f.id)}" alt="${esc(p.name)}" loading="lazy">${f.pending ? '<i>Waiting</i>' : ''}</button>`).join('')}
          <button type="button" class="ts-add" data-act="tsPhoto" data-part="${esc(p.key)}" data-name="${esc(p.name)}"><img src="/truck/icons/camera.webp" alt="" width="38" height="38">Add a photo</button></div></li>`).join('')}</ul>` : ''}`; }
    if (s === 3) { const x = L.questions[U.qi]; const last = U.qi === L.questions.length - 1;
      return `<p class="ts-count"><img class="ts-ic" src="/truck/icons/step-3.webp" alt="" width="24" height="24">Question ${U.qi + 1} of ${L.questions.length}</p><p class="ts-q big">${esc(x.q)}</p>
        <ul class="ts-opts">${x.options.map((o, j) => `<li><button type="button" class="ts-opt${U.picks[U.qi] === j ? ' on' : ''}${U.just === j ? ' just' : ''}" data-act="tsPick" data-o="${j}">${esc(o)}</button></li>`).join('')}</ul>
        <div class="ts-nav">${U.qi ? '<button type="button" class="ts-go ghost" data-act="tsQBack">Back</button>' : '<button type="button" class="ts-go ghost" data-act="tsStep" data-d="-1">Back to the lesson</button>'}
          <button type="button" class="ts-go" data-act="${last ? 'tsSend' : 'tsQNext'}" ${U.picks[U.qi] === undefined ? 'disabled' : ''}>${last ? 'Check my answers' : 'Next'}</button></div>`; }
    const R = U.result;
    return `<div class="ts-result ${R.passed ? 'ok' : 'no'}"><img class="ts-cup big" src="/truck/icons/${R.passed ? (R.unitDone ? 'trophy' : 'dog-cheer') : 'dog-think'}.webp" alt="" width="112" height="112"><b class="ts-num">${R.score} / ${R.of}</b><h1>${R.passed ? (R.first ? 'Lesson passed' : 'Passed again') : 'Not yet'}</h1>
        <p>${R.passed ? (R.xp ? `+${R.xp} XP.${R.unitDone ? ' You finished this unit.' : ''} These questions will come back in the next days so the knowledge stays.` : 'You already had the XP for this lesson.') : `You need ${L.pass} right. Read the lesson once more and try again: the questions stay, the order changes.`}</p></div>
      <ol class="ts-marks">${L.questions.map((x, i) => { const m = R.marks[i];
        return `<li class="${m.ok ? 'ok' : 'no'}"><p class="ts-q">${esc(x.q)}</p>${m.ok ? '' : `<p class="ts-yours">Your answer: ${esc(x.options[U.picks[i]])}</p>`}<p class="ts-right">${esc(x.options[m.right])}</p><p class="ts-why">${esc(m.why)}</p></li>`; }).join('')}</ol>
      <div class="ts-nav">${R.passed ? (L.next ? `<a class="ts-go" href="#/school/${esc(L.next.id)}">Next lesson: ${esc(L.next.title)}</a>` : `<a class="ts-go" href="#/school">${L.nextUnit ? 'Unit finished. Back to the path' : 'Back to the path'}</a>`)
        : '<button type="button" class="ts-go" data-act="tsAgain"><img class="ts-ic" src="/truck/icons/again.webp" alt="" width="26" height="26">Read it again</button>'}<a class="ts-go ghost" href="#/school">All lessons</a></div>`;
  }
  function drawLesson(keep) {
    const y = window.scrollY; const s = U.step; const pct = Math.round(((Math.min(s, 3) + (s === 3 ? U.qi / L.questions.length : 0)) / 4) * 100);
    view.innerHTML = header('school') + `<main><div class="ts ts-lesson${take()}">
      <div class="ts-top"><a class="ts-x" href="#/school" aria-label="Back to all lessons">✕</a><div class="ts-bar"><i style="width:${s >= 4 ? 100 : pct}%"></i></div><span><img src="/truck/icons/unit-${esc(L.unit.id)}.webp" alt="" width="26" height="26">${esc(L.unit.title)} · ${L.index} of ${L.of}</span></div>
      ${s < 4 ? `<ol class="ts-steps">${STEPS.map((n, i) => `<li class="${i === s ? 'on' : i < s ? 'was' : ''}"><img src="/truck/icons/step-${i}.webp" alt="" width="20" height="20">${n}</li>`).join('')}</ol>` : ''}
      <section class="ts-card">${lessonBody()}</section>
      ${s < 3 ? `<div class="ts-nav">${s ? '<button type="button" class="ts-go ghost" data-act="tsStep" data-d="-1">Back</button>' : ''}<button type="button" class="ts-go" data-act="tsStep" data-d="1">${s === 2 ? 'Start the test' : 'Next'}</button></div>` : ''}
      ${L.state === 'done' && s < 3 ? `<p class="ts-hint center">You passed this lesson (best ${L.best} of 5). You can take the test again; it gives no more XP.</p>` : ''}</div></main>`;
    window.scrollTo(0, keep ? y : 0);
  }
  async function viewLesson(id) {
    const live = App.drawing(); let r; try { r = await api('/api/truck/lesson/' + encodeURIComponent(id)); } catch (e) { if (!live()) return; toast(e.message || 'This lesson is not open yet', true); location.hash = '#/school'; return; }
    if (!live()) return; L = r; L.xpPhoto = (P && P.points ? P.points.photo : 5); U = { step: 0, qi: 0, picks: [], full: false, result: null };
    App.truck.redraw = () => drawLesson(true); document.title = `${L.title} · Truck school`; fx = 'fwd'; drawLesson();
  }
  App.on('tsStep', (b) => { U.step = Math.max(0, Math.min(3, U.step + +b.dataset.d)); if (U.step === 3) U.qi = Math.min(U.qi, L.questions.length - 1); fx = +b.dataset.d > 0 ? 'fwd' : 'back'; drawLesson(); });
  App.on('tsImg', (b) => { U.full = b.dataset.v === '1'; drawLesson(true); });
  App.on('tsPick', (b) => { U.picks[U.qi] = +b.dataset.o; U.just = +b.dataset.o; drawLesson(true); U.just = null; });
  App.on('tsQNext', () => { if (U.picks[U.qi] === undefined) return; U.qi += 1; fx = 'fwd'; drawLesson(); });
  App.on('tsQBack', () => { U.qi = Math.max(0, U.qi - 1); fx = 'back'; drawLesson(); });
  App.on('tsAgain', () => viewLesson(L.id));
  App.on('tsSend', async (b) => {
    if (L.questions.some((_, i) => U.picks[i] === undefined)) return toast('Answer every question first', true); b.disabled = true;
    try { const r = await api('/api/truck/lesson/' + encodeURIComponent(L.id), { method: 'POST', body: { attempt: L.attempt, answers: U.picks.slice(0, L.questions.length) } });
      U.result = r; U.step = 4; if (r.xp) toast(`+${r.xp} XP`); fx = 'result'; drawLesson(); celebrate(r);
    } catch (e) { b.disabled = false; App.fail(e); }
  });
  // the diagram or a photo, large
  App.on('tsZoom', (b) => { modelShut(); const o = document.createElement('div'); o.className = 'ts-over'; o.innerHTML = `<div class="ts-overh"><b>Look closer</b><span>Drag to move around</span><button type="button" class="btn" data-act="tsModelShut">Close</button></div><div class="ts-pan"><img src="${esc(b.dataset.src)}" alt=""></div>`; document.body.appendChild(o); document.body.classList.add('ts-noscroll'); });
  // the 3D truck, opened at this lesson's part or flow
  App.on('tsModel', () => {
    const m = L.model || {}; const hash = m.flow ? `#flow=${encodeURIComponent(m.flow)}` : m.part ? `#part=${encodeURIComponent(m.part)}` : '';
    const o = document.createElement('div'); o.className = 'ts-over'; o.innerHTML = `<div class="ts-overh"><b>The 3D truck</b><span>Drag to turn it, pinch or scroll to zoom</span><button type="button" class="btn" data-act="tsModelShut">Close</button></div><iframe src="/truck/model.html${hash}" title="3D truck" allow="fullscreen"></iframe>`;
    document.body.appendChild(o); document.body.classList.add('ts-noscroll');
  });
  const modelShut = () => { document.querySelectorAll('.ts-over').forEach((x) => x.remove()); document.body.classList.remove('ts-noscroll'); };
  App.on('tsModelShut', modelShut); window.addEventListener('hashchange', modelShut);

  // ---------- a real photo of a part ----------
  // made smaller in the browser first: a phone photo is far larger than a lesson needs
  const shrink = (file) => new Promise((resolve, reject) => {
    const img = new Image(); const url = URL.createObjectURL(file);
    img.onload = () => { const k = Math.min(1, 1600 / Math.max(img.width, img.height)); const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url); resolve(c.toDataURL('image/jpeg', 0.85).split(',')[1]); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('This file is not a photo')); }; img.src = url;
  });
  App.on('tsPhoto', (b) => {
    const part = b.dataset.part, name = b.dataset.name; const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/jpeg,image/png,image/webp';
    inp.onchange = async () => { const f = inp.files && inp.files[0]; if (!f) return;
      try { const data = await shrink(f); const r = await api('/api/truck/photo', { method: 'POST', body: { part, mime: 'image/jpeg', data } });
        toast(r.pending ? `Photo of "${name}" sent. An admin will look at it.` : `Photo of "${name}" added.`);
        const fresh = await api('/api/truck/lesson/' + encodeURIComponent(L.id)); L.parts = fresh.parts; drawLesson(true);
      } catch (e) { App.fail(e); } };
    inp.click();
  });

  // ---------- an admin: photos waiting ----------
  let PH = null;
  async function viewPhotos() {
    if (S.me.role !== 'admin') { location.hash = '#/school'; return; }
    const live = App.drawing(); const r = await api('/api/truck/photos'); if (!live()) return; PH = r.photos; document.title = 'Photos to approve · Truck school';
    view.innerHTML = header('school') + `<main>${App.pageHead('Photos of parts', 'Sent by the team for Truck school. An approved photo shows in every lesson about that part.', '<a class="btn" href="#/school">Back to Truck school</a>')}
      <div class="ts">${PH.length ? `<ul class="ts-wait">${PH.map((p) => `<li><button type="button" class="ts-thumb big" data-act="tsZoom" data-src="${photoUrl(p.id)}"><img src="${photoUrl(p.id)}" alt="${esc(p.partName)}" loading="lazy"></button>
        <div><b>${esc(p.partName)}</b><small>From ${esc(p.by)}</small>${p.note ? `<p>${esc(p.note)}</p>` : ''}<div class="drow"><button type="button" class="btn primary" data-act="tsDecide" data-id="${p.id}" data-ok="1">Approve</button><button type="button" class="btn" data-act="tsDecide" data-id="${p.id}" data-ok="0">Not this part</button></div></div></li>`).join('')}</ul>`
        : '<p class="ts-hint">No photos are waiting.</p>'}</div></main>`;
  }
  App.on('tsDecide', async (b) => { b.disabled = true; try { await api(`/api/truck/photo/${+b.dataset.id}/decide`, { method: 'POST', body: { ok: b.dataset.ok === '1' } }); toast(b.dataset.ok === '1' ? 'Approved' : 'Removed'); viewPhotos(); } catch (e) { b.disabled = false; App.fail(e); } });

  App.route(/^#\/school$/, viewPath);
  App.route(/^#\/school\/photos$/, viewPhotos);
  App.route(/^#\/school\/([a-z0-9-]+)$/, (id) => viewLesson(id));
})();
