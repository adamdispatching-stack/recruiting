// The application a candidate fills in on their phone. The invitation (the part of the link after #, or a code typed
// by hand) is the key: it is sent with every save and never put in an address the server logs.
// Everything typed is saved on the server a moment after typing stops, so the same link opens the same draft later.
(() => {
  const root = document.getElementById('apply');
  const esc = (s) => String(s === undefined || s === null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const timeOf = (d) => new Date(d).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const dateOf = (d) => new Date(d).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  const S = { key: '', d: null, contact: {}, answers: {}, step: 0, savedAt: null, saving: false, dirty: false, failed: false, confirm: false, gaps: [], error: '' };

  async function post(path, body) {
    const r = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { const e = new Error(j.error || 'Something went wrong. Try again.'); e.status = r.status; e.data = j; throw e; }
    return j;
  }

  // ---------- saving ----------
  let timer = null, retry = null;
  const saveText = () => (S.d && S.d.submitted ? '' : S.failed ? 'Not saved. Check your connection' : S.saving ? 'Saving…' : S.dirty ? 'Saving…' : S.savedAt ? `Saved ${timeOf(S.savedAt)}` : '');
  function showSave() { const el = document.getElementById('save'); if (el) { el.textContent = saveText(); el.className = 'save' + (S.failed ? ' bad' : ''); } }
  function touched() { S.dirty = true; showSave(); clearTimeout(timer); timer = setTimeout(save, 1200); }
  async function save() {
    clearTimeout(timer); clearTimeout(retry);
    if (S.saving) { timer = setTimeout(save, 600); return false; }
    if (!S.d || S.d.submitted) return false;
    S.saving = true; S.dirty = false; showSave();
    try {
      const r = await post('/api/apply/save', { key: S.key, contact: S.contact, answers: { ...S.answers, step: S.step } });
      S.savedAt = r.savedAt; S.failed = false; S.d.started = true; if (r.far) S.answers.far = Math.max(S.answers.far || 0, r.far);
    } catch (e) {
      if (e.status === 409 || e.status === 410) { S.saving = false; return locked(e); }
      S.failed = true; S.dirty = true; retry = setTimeout(save, 5000); // the connection dropped: keep trying
    }
    S.saving = false; showSave(); return !S.failed;
  }
  // leaving the page with unsaved typing: one last save that survives the page closing
  window.addEventListener('pagehide', () => {
    if (S.dirty && S.d && !S.d.submitted && navigator.sendBeacon) navigator.sendBeacon('/api/apply/save', new Blob([JSON.stringify({ key: S.key, contact: S.contact, answers: { ...S.answers, step: S.step } })], { type: 'application/json' }));
  });
  function locked(e) {
    if (e.data && e.data.receipt) { S.d = { ...S.d, submitted: true, receipt: e.data.receipt }; return draw(); }
    S.error = e.message; S.d = null; draw();
  }

  // ---------- screens ----------
  const top = (title) => `<div class="aptop"><div class="row"><b>${esc(title)}</b><span id="save" class="save${S.failed ? ' bad' : ''}" role="status" aria-live="polite">${esc(saveText())}</span></div>
    ${S.d && !S.d.submitted && S.step > 0 ? `<div class="apbar" role="progressbar" aria-valuemin="0" aria-valuemax="${LAST()}" aria-valuenow="${S.step}" aria-label="Step ${S.step} of ${LAST()}"><i style="width:${Math.round(S.step * 100 / LAST())}%"></i></div>` : ''}</div>`;
  const nav = (next, back = true) => `<div class="apnav"><div class="row">${back ? '<button class="btn plain" data-go="back">Back</button>' : ''}<button class="btn primary" data-go="next">${esc(next)}</button></div></div>`;
  const rules = (open) => `<details class="aprules"${open ? ' open' : ''}><summary>How we work (you need these rules)</summary><ol>${S.d.rules.map((r) => `<li>${esc(r)}</li>`).join('')}</ol></details>`;
  const field = (group, f, val, fixed) => `<label class="apfld"><span>${esc(f.label)}</span>${f.options
    ? `<select data-g="${group}" data-k="${f.key}"><option value="">Choose…</option>${f.options.map((o) => `<option${o === val ? ' selected' : ''}>${esc(o)}</option>`).join('')}</select>`
    : f.long || f.max > 200
    ? `<textarea data-g="${group}" data-k="${f.key}" maxlength="${f.max}" rows="${f.max > 1000 ? 8 : f.max > 700 ? 6 : 4}"${fixed ? ' readonly' : ''}>${esc(val)}</textarea>`
    : `<input type="${f.key === 'email' ? 'email' : 'text'}" data-g="${group}" data-k="${f.key}" maxlength="${f.max}" value="${esc(val)}" autocomplete="${group === 'contact' ? ({ name: 'name', email: 'email', city: 'address-level2' }[f.key] || 'off') : 'off'}" autocapitalize="${f.key === 'email' || f.key === 'telegram' ? 'none' : 'sentences'}">`}
    ${f.hint ? `<small>${esc(f.hint)}</small>` : ''}</label>`;

  function viewCode() {
    document.title = 'Dispatcher application';
    root.innerHTML = `<div class="ap">${top('Dispatcher application')}
      <h1>Enter your invitation code</h1><p>The recruiter sent you a link and a code in Telegram. Open the link, or type the code here.</p>
      ${S.error ? `<div class="apwarn" role="alert">${esc(S.error)}</div>` : ''}
      <form id="codeform" class="apcard codebox"><label class="apfld"><span>Invitation code</span><input type="text" id="code" maxlength="14" placeholder="ABCDE-FGHJK" autocomplete="off" autocapitalize="characters" spellcheck="false"></label>
        <button class="btn primary" style="width:100%">Open my application</button></form></div>`;
    document.getElementById('codeform').onsubmit = (e) => { e.preventDefault(); const v = document.getElementById('code').value.trim(); if (v) open(v); };
  }

  const LAST = () => S.d.taskKeys.length + 2; // the review step
  // the three stages, with the one the applicant is at marked
  const stages = (at, minutes) => `<ol class="apstages">${[['Stage 1: on your phone', 'Short tasks, now. About thinking, attention, memory and English.'],
    ['Stage 2: on a computer', `For those who pass stage 1. About ${minutes || 6} minutes with a keyboard and a mouse, in our office or on your own computer.`],
    ['Stage 3: face to face', 'A live interview with the recruiter.']].map((x, i) => `<li class="${i + 1 < at ? 'past' : i + 1 === at ? 'now' : ''}"><b>${x[0]}</b><span>${x[1]}</span></li>`).join('')}</ol>`;
  const onComputer = () => window.matchMedia('(pointer: fine)').matches && window.innerWidth >= 900;

  // ---------- the voice message ----------
  const V = { rec: null, chunks: [], url: '', state: '', t0: 0, tick: null, msg: '', k: '', f: null };
  const canRecord = () => !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && window.MediaRecorder);
  function voiceHtml() {
    const v = S.answers[V.k][V.f.key];
    if (V.state === 'rec') return '<p class="aprec"><i></i>Recording… <b id="vsec">0</b> s (stops by itself at 45)</p><button class="btn primary" data-voice="stop">Stop</button>';
    if (V.state === 'up') return '<p>Saving your recording…</p>';
    return `${V.msg ? `<div class="apwarn" role="alert">${esc(V.msg)}</div>` : ''}
      ${v === 'recorded' ? `<div class="apnote">Your voice message is saved.</div>${V.url ? `<audio controls src="${V.url}"></audio>` : ''}` : v === 'skipped' ? '<div class="apnote">Noted: you could not record on this device. The recruiter will ask you to speak another way.</div>' : ''}
      <button class="btn ${v === 'recorded' ? 'plain' : 'primary'}" data-voice="start">${v === 'recorded' ? 'Record again' : 'Start recording'}</button>
      ${v !== 'recorded' && v !== 'skipped' && (V.msg || !canRecord()) ? '<button class="btn plain" data-voice="skip">I cannot record on this device</button>' : ''}`;
  }
  const drawVoice = () => { const el = document.getElementById('voice'); if (el) el.innerHTML = voiceHtml(); };
  const voiceStop = () => { if (V.rec && V.rec.state !== 'inactive') V.rec.stop(); };
  async function voiceStart() {
    V.msg = '';
    if (!canRecord()) { V.msg = 'This browser cannot record. Open the link in Chrome or Safari.'; return drawVoice(); }
    let stream; try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); } catch (e) { V.msg = 'The microphone is blocked. Allow the microphone for this page and try again.'; return drawVoice(); }
    V.chunks = []; const rec = V.rec = new MediaRecorder(stream, { audioBitsPerSecond: 32000 });
    rec.ondataavailable = (e) => { if (e.data && e.data.size) V.chunks.push(e.data); };
    rec.onstop = () => { stream.getTracks().forEach((t) => t.stop()); clearInterval(V.tick); voiceDone(new Blob(V.chunks, { type: rec.mimeType || 'audio/webm' }), Math.round((Date.now() - V.t0) / 1000)); };
    V.t0 = Date.now(); V.state = 'rec'; rec.start(); drawVoice();
    V.tick = setInterval(() => { const sec = Math.round((Date.now() - V.t0) / 1000); const el = document.getElementById('vsec'); if (el) el.textContent = sec; if (sec >= 45) voiceStop(); }, 500);
  }
  async function voiceDone(blob, seconds) {
    if (seconds < 5) { V.state = ''; V.msg = 'That was too short. Speak for 20 to 45 seconds.'; return drawVoice(); }
    V.state = 'up'; drawVoice();
    try {
      const data = await new Promise((ok, no) => { const fr = new FileReader(); fr.onload = () => ok(String(fr.result).split(',')[1]); fr.onerror = no; fr.readAsDataURL(blob); });
      await post('/api/apply/voice', { key: S.key, mime: blob.type, seconds, data });
      if (V.url) URL.revokeObjectURL(V.url); V.url = URL.createObjectURL(blob);
      S.answers[V.k][V.f.key] = 'recorded'; V.state = ''; S.gaps = []; drawVoice(); save();
    } catch (e) { V.state = ''; if (e.status === 409 || e.status === 410) return locked(e); V.msg = e.message; drawVoice(); }
  }
  let memoT = null;
  function viewIntro() {
    const r = S.d.role; const row = (k, v) => (v ? `<dt>${k}</dt><dd>${esc(v)}</dd>` : '');
    const left = Math.max(0, Math.ceil((new Date(S.d.expiresAt) - Date.now()) / 864e5));
    // one line of the recruiter's text per row: "what: how much" becomes a row with the value on the right, any other line a note
    const steps = (text) => `<ul class="apsteps">${String(text).split('\n').map((l) => l.trim()).filter(Boolean).map((l) => { const k = l.indexOf(': '); return k > 0 && k < 40 ? `<li><span>${esc(l.slice(0, k))}</span><b>${esc(l.slice(k + 2))}</b></li>` : `<li class="note">${esc(l)}</li>`; }).join('')}</ul>`;
    return `<h1>${esc(r.title)}</h1><p>No dispatch experience is needed. We are looking for people who think before they act, notice details, solve problems when a plan fails, and follow things through.</p>
            ${r.shift ? `<div class="apcard"><h3>Shifts${r.tz ? ` <span class="aptz">${esc(r.tz)}</span>` : ''}</h3>${steps(r.shift)}</div>` : ''}
      ${r.equipment || r.office ? `<div class="apcard"><h3>Where you work</h3>${r.office ? `<p class="aptext"><b>Office:</b> ${esc(r.office)} · <a href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(r.office)}" target="_blank" rel="noopener">Open on the map</a></p>` : ''}${r.equipment ? `<p class="aptext">${esc(r.equipment)}</p>` : ''}</div>` : ''}
      ${r.pay ? `<div class="apcard"><h3>Pay</h3>${steps(r.pay)}</div>` : ''}
      ${r.terms ? `<div class="apcard apsoft"><h3>Good to know before you start</h3><p class="aptext">${esc(r.terms)}</p></div>` : ''}
      ${r.about ? `<details class="apcard apabout"><summary><h3>About us and the role</h3></summary><p class="aptext">${esc(r.about)}</p></details>` : ''}
      <div class="apcard"><h3>How hiring works: three stages</h3>${stages(1, S.d.stage2Minutes)}</div>
      <div class="apcard"><h3>What you will do now</h3><ul class="aplist"><li>About <b>${r.minutes} minutes</b>, ${S.d.taskKeys.length} short tasks from a dispatcher's real day.</li>${S.d.taskKeys.map((k) => `<li>${esc(S.d.tasks[k].title)}</li>`).join('')}</ul></div>
      <div class="apcard"><h3>Have ready</h3><ul class="aplist"><li>Your full name.</li><li>Your Telegram username or phone number.</li><li>The city and country you live in.</li><li>A quiet place: one task asks you to record a short voice message in English.</li></ul></div>
      <div class="apcard"><h3>Good to know</h3><ul class="aplist"><li>Your answers are saved as you type. You can close this page and open the same link again to continue.</li><li>Every rule you need is given in the tasks. Use your own words: we want to see how you think, not perfect English.</li><li>You may use Google Maps or a search engine where a task says so. Write the answers yourself.</li><li>You can change your answers until you submit, except one that the page tells you about. After you submit the application is locked.</li>
        <li>This invitation is open until ${esc(dateOf(S.d.expiresAt))}${left <= 2 ? ` (${left <= 1 ? 'about a day' : '2 days'} left)` : ''}.</li></ul></div>`;
  }
  const certHtml = () => `<div class="apcard" id="certbox"><div class="apfld"><span>IELTS certificate (optional)</span>
    ${S.cert ? `<div class="apnote">Sent: ${esc(S.cert.name)}</div>` : ''}${S.certMsg ? `<div class="apwarn" role="alert">${esc(S.certMsg)}</div>` : ''}
    <input type="file" id="cert" accept="application/pdf,image/jpeg,image/png"><small>${S.certBusy ? 'Sending…' : 'Only if you have one. A PDF or a photo, up to 5 MB.' + (S.cert ? ' Sending another replaces it.' : '')}</small></div></div>`;
  const viewContact = () => `<p class="step">Step 1 of ${LAST()}</p><h2>Your details</h2><p>So the recruiter can reach you.</p><div class="apcard">${S.d.contactFields.map((f) => field('contact', f, S.contact[f.key])).join('')}</div>${certHtml()}`;
  // what a task gives to read: a message, a list of facts, or a chat
  const memoSeen = '<div class="apnote">You have read the call. It is not shown again. Continue to the next task.</div>';
  const block = (b, k) => (b.t === 'memo' ? (S.answers[k].seen ? memoSeen : `<div class="apcard apmemo" id="memo"><h3>${esc(b.title)}</h3><p>Press the button when you are ready. The text stays for ${b.seconds} seconds.</p><button class="btn primary" data-memo="${k}">Show the call</button></div>`)
    : b.t === 'msg' ? `<div class="apmsg"><b>${esc(b.title)}</b>${esc(b.text)}</div>`
    : b.t === 'chat' ? `<div class="apcard"><h3>${esc(b.title)}</h3><div class="apchat">${b.items.map((x) => `<div><span>${esc(x[0])} · ${esc(x[1])}</span><p>${esc(x[2])}</p></div>`).join('')}</div></div>`
    : `<div class="apcard"><h3>${esc(b.title)}</h3><ul class="aplist">${b.items.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>`);
  // an answer the next task gives feedback on can be written once: after moving on it is only shown
  // One that was left empty stays open until it is written and they move on (late): otherwise nobody could submit.
  const isEmpty = (k) => !S.d.tasks[k].fields.some((f) => String(S.answers[k][f.key] || '').trim());
  const pastOnce = (i) => !!S.d.tasks[S.d.taskKeys[i]].once && (S.answers.far || 0) > i + 2;
  const fixedTask = (i) => { const k = S.d.taskKeys[i]; return pastOnce(i) && !isEmpty(k) && S.answers.late !== k; };
  function viewTask(i) {
    const k = S.d.taskKeys[i], t = S.d.tasks[k], a = S.answers[k]; const fixed = fixedTask(i);
    const fld = (f) => { if (f.hidden) return ''; if (f.voice) { V.k = k; V.f = f; return `<div class="apfld apvoice"><span>${esc(f.label)}</span><div id="voice">${voiceHtml()}</div></div>`; } return field(k, f, a[f.key], fixed); };
    const shown = (p) => p.fields.some((f) => !f.hidden);
    const part = (p) => p.blocks.map((b) => block(b, k)).join('') + (!shown(p) ? '' : t.board ? `<div class="board"><div class="bhead">${esc(t.board)}<span>Practice</span></div><div class="bbody">${p.fields.map(fld).join('')}</div></div>` : `<div class="apcard">${p.fields.map(fld).join('')}</div>`);
    return `<p class="step">Step ${i + 2} of ${LAST()} · about ${t.minutes} minute${t.minutes === 1 ? '' : 's'}</p><h2>${esc(t.title)}</h2><p>${esc(t.intro)}</p>
      ${fixed && t.fields.some((f) => !f.hidden) ? '<div class="apnote">You already moved on from this answer, so it can no longer be changed.</div>' : ''}${rules(i === 0)}${t.parts.map(part).join('')}`;
  }
  function viewReview() {
    const dd = (v) => (String(v || '').trim() ? `<dd>${esc(v)}</dd>` : '<dd class="gap">Not answered yet</dd>');
    const block2 = (title, step, rows, fixed) => `<div class="rev"><div class="rhd">${esc(title)}${fixed ? '' : `<button data-step="${step}">Change</button>`}</div><dl>${rows.map(([l, v, opt]) => `<dt>${esc(l)}</dt>${opt && !String(v || '').trim() ? '<dd>Left empty</dd>' : dd(v)}`).join('')}</dl></div>`;
    return `<p class="step">Step ${LAST()} of ${LAST()}</p><h2>Check your answers</h2><p>Read everything once more. After you submit, you cannot change it.</p>
      ${S.gaps.length ? `<div class="apwarn" role="alert">Still missing: ${esc(S.gaps.join('; '))}</div>` : ''}
      ${block2('Your details', 1, S.d.contactFields.map((f) => [f.label.replace(' (optional)', ''), S.contact[f.key] || (f.need ? '' : 'Not given')]).concat([['IELTS certificate', S.cert ? S.cert.name : 'Not sent']]))}
      ${S.d.taskKeys.map((k, i) => block2(`Task ${i + 1}: ${S.d.tasks[k].title}`, i + 2, S.d.tasks[k].fields.filter((f) => !f.hidden).map((f) => [f.label, f.voice ? ({ recorded: 'Recorded', skipped: 'Could not record on this device' }[S.answers[k][f.key]] || '') : S.answers[k][f.key], f.optional]), fixedTask(i) || S.d.tasks[k].fields.every((f) => f.hidden))).join('')}
      ${S.confirm ? '<div class="apnote" role="alert">Submit now? You will not be able to change your answers afterwards.</div>' : ''}`;
  }
  function viewDone() {
    const r = S.d.receipt;
    const first = r.name ? ', ' + esc(r.name.split(' ')[0]) : '';
    const head = r.stage2 === 'open' ? `<h1>You passed stage 1</h1><p>Well done${first}. Next is stage 2, a short test on a computer.</p>`
      : r.stage2 === 'blocked' ? `<h1>The computer test was not finished</h1><p>It was started twice without finishing, so it is closed for now. If something went wrong, write to the recruiter in the Telegram bot chat to ask for another try.</p>`
      : r.stage2 === 'done' ? `<h1>Computer test finished</h1><p>Thank you${first}. Your results are with the recruiter, who will write to you on Telegram about the interview.</p>`
        : `<h1>Application received</h1><p>Thank you${first}. Your answers are locked and with the recruiter.</p>`;
    const next = r.stage2 === 'open' ? (S.d.stage2 && onComputer()
      ? `<div class="apcard"><h3>Stage 2: the computer test</h3><p>About ${r.stage2Minutes} minutes. You need a keyboard and a mouse. Start when you have quiet time: once it starts, finish it in one go.</p>${S.d.stage2.starts ? '<div class="apnote">You started the test before and did not finish. You can start once more; it will have new tasks. This is the last try.</div>' : ''}${S.error ? `<div class="apwarn" role="alert">${esc(S.error)}</div>` : ''}<button class="btn primary" data-s2="1" style="width:100%">Start the computer test</button></div>`
      : '<div class="apcard"><h3>Stage 2: the computer test</h3><p>This test needs a computer or laptop with a keyboard and a mouse. Open this same link there (your code works too), or take it in our office when the recruiter invites you.</p></div>')
      : r.stage2 === 'done' || r.stage2 === 'blocked' ? '' : '<p>Keep this reference number. The recruiter will write to you on Telegram. If you pass, stage 2 opens on this same link.</p>';
    root.innerHTML = `<div class="ap">${top('Dispatcher application')}<div class="apcard done"><div class="tick" aria-hidden="true">✓</div>${head}
      <div class="ref">${esc(r.ref)}</div><p class="mut">Submitted ${esc(dateOf(r.submittedAt))}</p>${next}</div>
      <div class="apcard"><h3>The three stages</h3>${stages(r.stage2 === 'done' ? 3 : r.stage2 === 'open' || r.stage2 === 'blocked' ? 2 : 1.5, r.stage2Minutes)}</div></div>`;
    document.title = r.stage2 === 'open' ? 'Stage 2: computer test' : 'Application received';
  }

  function draw() {
    clearInterval(memoT); if (V.state === 'rec') voiceStop();
    if (!S.d) return viewCode();
    if (S.d.submitted) return viewDone();
    document.title = `${S.d.role.title} application`;
    const at = S.step >= 2 && S.step < LAST() ? S.step - 2 : -1; const here = at >= 0 ? S.d.taskKeys[at] : '';
    if (here && pastOnce(at) && isEmpty(here)) S.answers.late = here; else if (S.answers.late && S.answers.late !== here) delete S.answers.late;
    const body = S.step === 0 ? viewIntro() : S.step === 1 ? viewContact() : S.step === LAST() ? viewReview() : viewTask(S.step - 2);
    const next = S.step === 0 ? (S.d.started ? 'Continue my application' : 'Start') : S.step === LAST() ? (S.confirm ? 'Yes, submit' : 'Submit my application') : S.fix ? 'Save and go back to review' : 'Save and continue';
    root.innerHTML = `<div class="ap">${top(S.d.role.title)}${S.error ? `<div class="apwarn" role="alert">${esc(S.error)}</div>` : ''}${body}</div>${nav(next, S.step > 0)}`;
    window.scrollTo(0, 0);
  }

  // ---------- typing and moving between steps ----------
  root.addEventListener('input', (e) => {
    const el = e.target; if (!el.dataset || !el.dataset.g) return;
    if (el.dataset.g === 'contact') S.contact[el.dataset.k] = el.value; else S.answers[el.dataset.g][el.dataset.k] = el.value;
    S.gaps = []; touched();
  });
  // the certificate: sent as soon as it is picked
  root.addEventListener('change', async (e) => {
    const inp = e.target; if (inp.id !== 'cert' || !inp.files || !inp.files[0]) return;
    const f = inp.files[0]; const redraw = () => { const box = document.getElementById('certbox'); if (box) box.outerHTML = certHtml(); };
    S.certMsg = ''; if (f.size > 5 * 1024 * 1024) { S.certMsg = 'That file is too big. The limit is 5 MB.'; return redraw(); }
    S.certBusy = true; redraw();
    try {
      const data = await new Promise((ok, no) => { const fr = new FileReader(); fr.onload = () => ok(String(fr.result).split(',')[1] || ''); fr.onerror = no; fr.readAsDataURL(f); });
      const r = await post('/api/apply/certificate', { key: S.key, name: f.name, data }); S.cert = { name: r.name };
    } catch (err) { S.certBusy = false; if (err.status === 409 || err.status === 410) return locked(err); S.certMsg = err.message; }
    S.certBusy = false; redraw();
  });
  root.addEventListener('click', async (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.memo) { // shown once: it is marked as seen the moment it opens
      const k = b.dataset.memo, m = S.d.tasks[k].parts[0].blocks.find((x) => x.t === 'memo'), el = document.getElementById('memo'); let left = m.seconds;
      S.answers[k].seen = '1'; S.error = ''; save();
      el.innerHTML = `<h3>${esc(m.title)} <span class="aptz" id="mleft">${left} s</span></h3><p class="apmemotext">${esc(m.text)}</p>`;
      clearInterval(memoT); memoT = setInterval(() => { left--; const c = document.getElementById('mleft'); if (!c) return clearInterval(memoT); if (left <= 0) { clearInterval(memoT); el.outerHTML = memoSeen; } else c.textContent = left + ' s'; }, 1000);
      return;
    }
    if (b.dataset.voice) {
      if (b.dataset.voice === 'start') return voiceStart();
      if (b.dataset.voice === 'stop') return voiceStop();
      S.answers[V.k][V.f.key] = 'skipped'; V.msg = ''; S.gaps = []; drawVoice(); return save();
    }
    if (b.dataset.s2) {
      b.disabled = true; b.textContent = 'Starting…'; let st;
      try { st = await post('/api/apply/stage2/start', { key: S.key }); }
      catch (err) { S.error = err.message; if (err.data && err.data.code === 'blocked') S.d.receipt = { ...S.d.receipt, stage2: 'blocked' }; return draw(); }
      S.error = '';
      return window.Stage2.run(root, st.test, async (results) => { await post('/api/apply/stage2', { key: S.key, results }); S.d = { ...S.d, stage2: null, receipt: { ...S.d.receipt, stage2: 'done' } }; draw(); });
    }
    if (b.dataset.step) { S.step = +b.dataset.step; S.fix = true; S.confirm = false; S.error = ''; draw(); return save(); } // "Change" on the review screen
    if (!b.dataset.go) return;
    S.error = '';
    if (b.dataset.go === 'back') { S.fix = false; S.step = Math.max(0, S.step - 1); S.confirm = false; draw(); return save(); }
    if (S.step === 0 && S.d.started && (S.answers.step || 0) > 0) { S.step = S.answers.step; draw(); return; } // back where they stopped
    const cur = S.step >= 2 && S.step < LAST() ? S.d.taskKeys[S.step - 2] : '';
    if (cur && S.d.tasks[cur].parts.some((x) => x.blocks.some((y) => y.t === 'memo')) && !S.answers[cur].seen) { S.error = 'Open the call and read it first.'; draw(); return; }
    if (cur && S.d.tasks[cur].once && isEmpty(cur)) { S.error = 'Write your answer first. After you continue, it cannot be changed.'; draw(); return; }
    if (S.step < LAST()) { S.step = S.fix ? LAST() : S.step + 1; S.fix = false; S.answers.far = Math.max(S.answers.far || 0, S.step); draw(); return save(); } // after a change, straight back to the review
    // the review screen: first tap asks, second tap submits
    if (!S.confirm) { S.confirm = true; draw(); window.scrollTo(0, document.body.scrollHeight); return; }
    b.disabled = true; b.textContent = 'Submitting…'; clearTimeout(timer);
    try {
      const r = await post('/api/apply/submit', { key: S.key, contact: S.contact, answers: { ...S.answers, step: LAST() } });
      S.d = { ...S.d, submitted: true, receipt: r.receipt }; S.dirty = false; draw();
    } catch (err) {
      S.confirm = false;
      if (err.status === 400 && err.data && err.data.missing) { S.gaps = err.data.missing; draw(); return; }
      if (err.status === 409 || err.status === 410) return locked(err);
      S.error = err.message + ' Your answers are still saved.'; draw();
    }
  });

  // ---------- opening ----------
  async function open(key) {
    root.innerHTML = '<div class="loading">Opening your application…</div>';
    try {
      const d = await post('/api/apply/open', { key });
      S.key = key; S.d = d; S.error = '';
      if (!d.submitted) { S.contact = d.contact; S.answers = d.answers; S.savedAt = d.savedAt; S.step = 0; S.cert = d.certificate || null; }
    } catch (e) { S.d = null; S.error = e.message; }
    draw();
  }
  const fromLink = decodeURIComponent((location.hash || '').replace(/^#\/?/, '')).trim();
  if (fromLink) open(fromLink); else draw();
  // the link tapped while this page is already open (on the code screen, say) only changes the part after #
  window.addEventListener('hashchange', () => location.reload());
})();
