// Stage 2 of the dispatcher application: a short test on a computer (keyboard, mouse, attention, decisions by a rule,
// interruptions). This page only measures: what was typed and clicked, and how long it took. The raw results go to
// the server once, and the score is worked out there.
window.Stage2 = (() => {
  const esc = (s) => String(s === undefined || s === null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const now = () => performance.now();

  function run(root, def, send) {
    let starts = 1; try { starts = (+localStorage.getItem('s2starts') || 0) + 1; localStorage.setItem('s2starts', starts); } catch (e) { /* private window */ }
    const R = { typing: {}, copy: {}, mouse: {}, diff: {}, decide: {}, screen: { w: screen.width, h: screen.height, touch: navigator.maxTouchPoints > 0, starts } };
    const $ = (q) => root.querySelector(q);
    const frame = (n, title, text, body) => `<div class="ap ap2"><div class="aptop"><div class="row"><b>Computer test</b><span class="save">Part ${n} of 5</span></div>
      <div class="apbar"><i style="width:${n * 20}%"></i></div></div><h2>${esc(title)}</h2><p>${esc(text)}</p>${body}</div>`;
    // every part opens with its instructions; the clock runs only after Start
    const ready = (n, title, text, go) => { root.innerHTML = frame(n, title, text, `<button class="btn primary" id="go">Start part ${n}</button>`); $('#go').onclick = go; window.scrollTo(0, 0); };
    const parts = [typing, copy, mouse, diff, decide]; let at = -1;
    const next = () => { at++; if (at >= parts.length) return finish(); parts[at](); };

    function typing() {
      ready(1, 'Type a message', 'You will see a short message. Type it exactly as written, as fast as you can without mistakes. The clock starts with your first key.', () => {
        root.innerHTML = frame(1, 'Type a message', 'Type this text exactly. Press Done when you finish.',
          `<div class="apcard s2text" id="src">${esc(def.typing.text)}</div><textarea id="ty" class="s2area" rows="5" spellcheck="false" autocomplete="off" autocorrect="off" autocapitalize="off"></textarea>
           <div class="s2row"><button class="btn primary" id="done">Done</button></div>`);
        const ta = $('#ty'); let t0 = 0, pasted = false;
        ta.addEventListener('keydown', () => { if (!t0) t0 = now(); });
        ['paste', 'drop'].forEach((ev) => ta.addEventListener(ev, (e) => { e.preventDefault(); pasted = true; })); // this part is about typing
        $('#src').addEventListener('copy', (e) => e.preventDefault());
        ta.focus();
        $('#done').onclick = () => { if (ta.value.trim().length < 10) return ta.focus(); R.typing = { typed: ta.value, ms: t0 ? now() - t0 : 0, pasted }; next(); };
      });
    }

    function copy() {
      ready(2, 'Move the data', 'You will see three values on the left and three empty fields on the right. Put each value into its field exactly, as fast as you can.', () => {
        root.innerHTML = frame(2, 'Move the data', 'Put each value into its field exactly. Press Done when all three are in.',
          `<div class="s2two"><div class="apcard">${def.copy.items.map((it) => `<div class="s2val"><span>${esc(it.label)}</span><b>${esc(it.value)}</b></div>`).join('')}</div>
           <div class="apcard">${def.copy.items.map((it, i) => `<label class="apfld"><span>${esc(it.label)}</span><input type="text" data-i="${i}" maxlength="120" autocomplete="off" spellcheck="false"></label>`).join('')}</div></div>
           <div class="s2row"><button class="btn primary" id="done">Done</button></div>`);
        const t0 = now(); let pastes = 0, keyPastes = 0, typedChars = 0; const inputs = [...root.querySelectorAll('input')];
        inputs.forEach((inp) => {
          inp.addEventListener('paste', () => pastes++);
          inp.addEventListener('keydown', (e) => { if (((e.ctrlKey || e.metaKey) && String(e.key).toLowerCase() === 'v') || (e.shiftKey && e.key === 'Insert')) keyPastes++; });
          inp.addEventListener('input', (e) => { if (e.inputType === 'insertText') typedChars += (e.data || '').length; });
        });
        $('#done').onclick = () => { R.copy = { values: inputs.map((x) => x.value), ms: now() - t0, pastes, keyPastes, typedChars }; next(); };
      });
    }

    function mouse() {
      const n = def.mouse.targets;
      ready(3, 'Hit the targets', `A circle appears in a box. Click it and the next one appears somewhere else, ${n} in a row. They get smaller. Be fast, and do not click beside them.`, () => {
        root.innerHTML = frame(3, 'Hit the targets', 'Click each circle as soon as you see it.', '<div class="s2area2" id="area"><button class="s2dot" id="dot" aria-label="Target"></button></div>');
        const area = $('#area'), dot = $('#dot'); let hits = 0, misses = 0, sum = 0, t = 0, live = true;
        const place = () => { const size = hits < 4 ? 46 : hits < 8 ? 36 : 28; dot.style.cssText = `width:${size}px;height:${size}px;left:${Math.round(Math.random() * (area.clientWidth - size))}px;top:${Math.round(Math.random() * (area.clientHeight - size))}px`; t = now(); };
        const end = () => { if (!live) return; live = false; clearTimeout(cap); R.mouse = { hits, misses, avgMs: hits ? sum / hits : null }; next(); };
        const cap = setTimeout(end, 45000); // nobody is left waiting on this screen
        area.addEventListener('mousedown', (e) => { if (!live) return; if (e.target === dot) { sum += now() - t; hits++; if (hits >= n) return end(); place(); } else misses++; });
        place();
      });
    }

    function diff() {
      const d = def.diff;
      ready(4, 'Compare two lists', `Two lists of loads should be the same, but some rows are not. Click every row where the left and the right side differ. You have ${d.seconds} seconds. A wrong click costs a point.`, () => {
        root.innerHTML = frame(4, 'Compare two lists', 'Click every row where the two sides are not the same. Click again to undo.',
          `<div class="s2head"><span>List A &nbsp;·&nbsp; List B</span><b id="clock">${d.seconds} s</b></div>
           <div class="s2diff">${d.rows.map((r, i) => `<button class="s2rowd" data-i="${i}"><span>${esc(r[0])}</span><span>${esc(r[1])}</span></button>`).join('')}</div>
           <div class="s2row"><button class="btn primary" id="done">Done</button></div>`);
        const t0 = now(); let live = true; const picked = new Set();
        root.querySelectorAll('.s2rowd').forEach((b) => { b.onclick = () => { const i = +b.dataset.i; if (picked.has(i)) picked.delete(i); else picked.add(i); b.classList.toggle('on', picked.has(i)); }; });
        const end = () => { if (!live) return; live = false; clearInterval(tick); R.diff = { picked: [...picked], ms: now() - t0 }; next(); };
        const tick = setInterval(() => { const left = Math.ceil(d.seconds - (now() - t0) / 1000); const c = $('#clock'); if (c) c.textContent = Math.max(0, left) + ' s'; if (left <= 0) end(); }, 250);
        $('#done').onclick = end;
      });
    }

    function decide() {
      const d = def.decide, N = d.rounds.length;
      ready(5, 'Give out the loads', `${N} loads, one at a time, ${d.seconds} seconds each. The rule: ${d.rule} Sometimes a message from a driver pops up while you decide: press OK on it quickly and keep going.`, () => {
        root.innerHTML = frame(5, 'Give out the loads', d.rule, '<div id="round"></div><div id="pop"></div>');
        const box = $('#round'), pop = $('#pop'); const answers = [], ms = [], acks = d.interrupts.map(() => null); let i = 0;
        const popup = (k) => {
          const t = now(); let open = true; const shut = () => { if (!open) return; open = false; clearTimeout(to); pop.innerHTML = ''; };
          pop.innerHTML = '<div class="s2pop" role="alertdialog"><b>Message from a driver</b><p>Are you there? Press OK.</p><button class="btn primary">OK</button></div>';
          const to = setTimeout(shut, d.ack * 1000);
          pop.querySelector('button').onclick = () => { if (open) acks[k] = now() - t; shut(); };
        };
        const round = () => {
          if (i >= N) { pop.innerHTML = ''; R.decide = { answers, ms, acks }; return next(); }
          const r = d.rounds[i], t0 = now(); let over = false;
          box.innerHTML = `<div class="apcard"><div class="s2head"><span>Load ${i + 1} of ${N}</span><b>Pickup in ${r.due} minutes</b></div><div class="s2bar"><i style="animation-duration:${d.seconds}s"></i></div>
            <div class="s2drivers">${r.drivers.map((x, j) => `<button class="s2drv" data-a="${j}"><b>${esc(x[0])}</b><span>${x[1]} minutes away</span><em class="${x[2] ? 'free' : 'busy'}">${x[2] ? 'Free' : 'Busy'}</em></button>`).join('')}
            <button class="s2drv sup" data-a="sup"><b>Tell the supervisor</b><span>No free driver can make it</span></button></div></div>`;
          const end = (a) => { if (over) return; over = true; clearTimeout(to); answers[i] = a; ms[i] = a === null ? null : now() - t0; i++; round(); };
          const to = setTimeout(() => end(null), d.seconds * 1000);
          box.querySelectorAll('[data-a]').forEach((b) => { b.onclick = () => end(b.dataset.a === 'sup' ? 'sup' : +b.dataset.a); });
          const k = d.interrupts.indexOf(i - 1); if (k >= 0) setTimeout(() => popup(k), 1500);
        };
        round();
      });
    }

    async function finish() {
      root.innerHTML = '<div class="ap ap2"><div class="apcard done"><h1>Sending your results…</h1></div></div>';
      try { await send(R); try { localStorage.removeItem('s2starts'); } catch (e) { /* nothing to clear */ } }
      catch (e) {
        root.innerHTML = `<div class="ap ap2"><div class="apcard done"><h1>Not sent yet</h1><p>${esc(e.message)}</p><p>Check your connection. Your results are kept on this page.</p><button class="btn primary" id="again">Send again</button></div></div>`;
        $('#again').onclick = finish;
      }
    }

    root.innerHTML = `<div class="ap ap2"><div class="aptop"><div class="row"><b>Computer test</b><span class="save">Stage 2</span></div></div>
      <h1>Stage 2: the computer test</h1><p>About ${def.minutes} minutes, five short parts. Each part explains itself before its clock starts.</p>
      <div class="apcard"><ul class="aplist"><li>Use a real keyboard and a mouse.</li><li>Typing a message.</li><li>Moving data from one place to another.</li><li>Clicking targets.</li><li>Comparing two lists.</li><li>Giving out loads by a rule, with interruptions.</li></ul></div>
      <div class="apcard apsoft"><p class="aptext">The test can be taken once. Do not close or reload this page until you see that your results were sent. Do it alone, in a quiet place.</p></div>
      <button class="btn primary" id="go">I am ready</button></div>`;
    $('#go').onclick = next; window.scrollTo(0, 0);
  }
  return { run };
})();
