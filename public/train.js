// The dispatchers' own page (#/me), the daily training (#/daily), shop tickets (#/tickets) and, for an admin,
// every dispatcher's training at a glance (#/training). Made for a phone first.
(() => {
  const { esc, view, S, api, header, toast } = App;
  const TIER = ['Not yet', 'Bronze', 'Silver', 'Gold', 'Platinum', 'Diamond'];
  const ROMAN = ['', 'I', 'II', 'III', 'IV', 'V'];
  // Line icons, drawn the same way as the menu's (24 by 24, stroke only).
  const IC = {
    flame: '<path d="M12 3c.6 3.4 4.6 5.2 4.6 9.6a4.6 4.6 0 0 1-9.2 0c0-1.6.7-2.9 1.6-3.9.3 1.4 1 2.100 1.900 2.400C10.600 8.400 10.600 5.600 12 3z"/>',
    cap: '<path d="M2.500 9 12 4.500 21.500 9 12 13.500z"/><path d="M6.500 11v4.600c1.500 1.400 3.300 2.100 5.500 2.100s4-.7 5.500-2.100V11"/><path d="M21.500 9v5"/>',
    star: '<path d="m12 3.500 2.600 5.300 5.900.9-4.300 4.100 1 5.800L12 16.900l-5.200 2.700 1-5.800L3.500 9.700l5.900-.9z"/>',
    eye: '<path d="M2.500 12S6 5.500 12 5.500 21.500 12 21.500 12 18 18.500 12 18.500 2.500 12 2.500 12z"/><circle cx="12" cy="12" r="3"/>',
    compass: '<circle cx="12" cy="12" r="9"/><path d="m15.500 8.500-2 5-5 2 2-5z"/>',
    why: '<circle cx="12" cy="12" r="9"/><path d="M9.600 9.600a2.500 2.500 0 1 1 3.500 2.300c-.7.4-1.100.9-1.100 1.700"/><path d="M12 16.700v.2"/>',
    chat: '<path d="M4 5h16v11H9.500L5 19.500V16H4z"/><path d="M8 9h8M8 12h5"/>',
    bulb: '<path d="M9.500 18h5M10.500 21h3"/><path d="M12 3.500a6 6 0 0 0-3.500 10.900c.6.500 1 1.200 1 2v.100h5v-.100c0-.8.400-1.500 1-2A6 6 0 0 0 12 3.500z"/>',
    book: '<rect x="5" y="3.500" width="14" height="17" rx="2"/><path d="M9 3.500v17M12.500 8H16M12.500 11.500H16"/>',
    wrench: '<path d="M14.700 6.300a4 4 0 0 0-5.400 5.400L3 18l3 3 6.300-6.300a4 4 0 0 0 5.400-5.400l-2.500 2.500-2.400-.6-.6-2.400z"/>',
    done: '<circle cx="12" cy="12" r="9"/><path d="m8 12.300 2.700 2.700L16 9.500"/>',
    receipt: '<path d="M6 3.500h12v17l-2-1.300-2 1.300-2-1.300-2 1.300-2-1.300-2 1.300z"/><path d="M9 8h6M9 11.500h6M9 15h3.500"/>',
    cases: '<path d="M9 3h6a1 1 0 0 1 1 1v1H8V4a1 1 0 0 1 1-1z"/><path d="M8 5H6a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V6a1 1 0 0 0-1-1h-2"/><path d="m9 13 2 2 4-4"/>',
    pen: '<path d="M4 20l1-4.500L16.500 4 20 7.500 8.500 19z"/><path d="M14 6.500 17.500 10"/>',
    camera: '<path d="M4 8h3.500L9 5.500h6L16.500 8H20v11H4z"/><circle cx="12" cy="13.200" r="3.300"/>',
    image: '<rect x="3.500" y="5" width="17" height="14" rx="2"/><circle cx="9" cy="10" r="1.500"/><path d="m5 17.500 5-4.500 3.500 3 2.500-2 3.500 3.500"/>',
    share: '<path d="M12 15V3.500M7.500 8 12 3.500 16.500 8"/><path d="M5 12.500V20h14v-7.500"/>',
    clock: '<circle cx="12" cy="12" r="8.500"/><path d="M12 7.500V12l3 2"/>',
    flag: '<path d="M5.500 21V4"/><path d="M5.500 4.500h12l-2.500 4 2.500 4h-12"/>',
    bolt: '<path d="M13 2.500 5 13.500h6l-1 8 8-11h-6z"/>',
    tick: '<path d="m5 12.500 4.500 4.500L19 7.500"/>',
    x: '<path d="M6 6l12 12M18 6 6 18"/>',
    library: '<path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v15H6.5A2.5 2.5 0 0 0 4 20.5z"/><path d="M4 20.5A2.5 2.5 0 0 0 6.5 23H20v-5"/><path d="M9 8h7M9 11.5h5"/>',
    mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3M9 21h6"/>',
    people: '<circle cx="9" cy="8" r="3.2"/><path d="M3 20c.6-3.4 3-5.4 6-5.4s5.4 2 6 5.4"/><path d="M16 4.9a3.2 3.2 0 0 1 0 6.2M18.2 14.8c1.6.8 2.6 2.6 2.8 5.2"/>'
  };
  const svg = (k, s = 18) => `<svg class="ic" viewBox="0 0 24 24" width="${s}" height="${s}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${IC[k] || IC.star}</svg>`;
  const num = (n) => Number(n || 0).toLocaleString('en-US');
  const mmss = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const dayText = (d, o = { weekday: 'short', month: 'short', day: 'numeric' }) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-US', { ...o, timeZone: 'UTC' });
  const initials = (name) => String(name || '?').trim().split(/\s+/).slice(0, 2).map((w) => w[0] || '').join('').toUpperCase();
  const ring = (size, stroke, pct, r = (size - stroke) / 2) => { const c = 2 * Math.PI * r;
    return `<svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" aria-hidden="true"><circle class="trk" cx="${size / 2}" cy="${size / 2}" r="${r}"/><circle class="val" cx="${size / 2}" cy="${size / 2}" r="${r}" stroke-dasharray="${c.toFixed(1)}" stroke-dashoffset="${c.toFixed(1)}" data-to="${(c * (1 - Math.max(0, Math.min(100, pct)) / 100)).toFixed(1)}"/></svg>`; };
  // bars and rings start empty and fill once the page is drawn
  const fill = () => requestAnimationFrame(() => requestAnimationFrame(() => {
    document.querySelectorAll('.gm [data-w]').forEach((el) => { el.style.width = el.dataset.w + '%'; });
    document.querySelectorAll('.gm circle[data-to]').forEach((el) => { el.style.strokeDashoffset = el.dataset.to; });
  }));
  const photoUrl = (p) => (p.photo ? `/api/train/photo/${p.id}?v=${p.photo === true ? 1 : p.photo}` : '');

  // A photo from the phone, made smaller in the browser before it is sent (a phone photo is 4 to 10 MB).
  function shrink(file, max, square) {
    return new Promise((ok, no) => {
      if (!file || !/^image\//.test(file.type)) return no(new Error('Choose a photo'));
      const rd = new FileReader(); rd.onerror = () => no(new Error('Could not read the photo'));
      rd.onload = () => { const img = new Image(); img.onerror = () => no(new Error('This photo cannot be opened. Try a JPG or a screenshot.'));
        img.onload = () => {
          let sw = img.naturalWidth, sh = img.naturalHeight, sx = 0, sy = 0;
          if (square) { const s = Math.min(sw, sh); sx = (sw - s) / 2; sy = (sh - s) / 2; sw = sh = s; }
          const k = Math.min(1, max / Math.max(sw, sh)); const c = document.createElement('canvas'); c.width = Math.round(sw * k); c.height = Math.round(sh * k);
          const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, sx, sy, sw, sh, 0, 0, c.width, c.height);
          const url = c.toDataURL('image/jpeg', square ? 0.86 : 0.8); ok({ mime: 'image/jpeg', data: url.slice(url.indexOf(',') + 1), url });
        }; img.src = rd.result; };
      rd.readAsDataURL(file);
    });
  }
  function confetti(n = 90) {
    if (calm()) return; document.getElementById('gmfx')?.remove();
    const box = document.createElement('div'); box.id = 'gmfx'; const col = ['#0A6847', '#E8B321', '#B9C4BE', '#12A06B'];
    for (let i = 0; i < n; i++) { const p = document.createElement('i'); const d = 1.6 + Math.random() * 1.8;
      p.style.cssText = `left:${Math.random() * 100}%;background:${col[i % col.length]};--dx:${(Math.random() * 240 - 120).toFixed(0)}px;--rot:${(Math.random() * 1080 - 540).toFixed(0)}deg;animation:gmfall ${d.toFixed(2)}s cubic-bezier(.2,.6,.4,1) ${(Math.random() * 0.5).toFixed(2)}s forwards`; box.appendChild(p); }
    document.body.appendChild(box); setTimeout(() => box.remove(), 4200);
  }
  function countUp(el, to, ms = 900) {
    if (!el) return; if (calm()) { el.textContent = to; return; }
    const t0 = performance.now(); const step = (t) => { const k = Math.min(1, (t - t0) / ms); el.textContent = Math.round(to * (1 - Math.pow(1 - k, 3))); if (k < 1) requestAnimationFrame(step); }; requestAnimationFrame(step);
  }
  const fbHtml = (f) => (f ? `<div class="gm-fb"><div class="g"><span><b>What you did well</b>${esc(f.good)}</span></div><div class="f"><span><b>Fix this</b>${esc(f.fix)}</span></div><div class="t"><span><b>Tomorrow</b>${esc(f.tomorrow)}</span></div></div><p class="gm-by">${f.by === 'ai' ? 'From the AI coach, after reading your answers.' : 'From the site, by your answers.'}</p>` : '');

  // =====================================================================================================
  // The profile
  // =====================================================================================================
  let P = null; // the profile on screen (for the share card and the dialogs)
  const PARTS = [['eye', 'eye', 'Attention'], ['mem', 'bolt', 'Memory'], ['case', 'cases', 'Case'], ['reflect', 'pen', 'Reflection'], ['voice', 'mic', 'Audio note'], ['grow', 'bulb', 'Improve'], ['note', 'book', 'Notebook']];
  function badgeCard(b) {
    const prev = b.level ? b.need[b.level - 1] : 0; const pc = b.next ? Math.max(3, Math.min(100, ((b.have - prev) / (b.next - prev)) * 100)) : 100;
    return `<li class="gm-b t${b.level}"><span class="med">${svg(b.icon, 22)}</span><div><div class="hd"><b>${esc(b.name)}</b><span class="lvn">${b.level ? TIER[b.level] : 'Locked'}</span></div>
      <p>${esc(b.what)}</p>
      <ol class="gm-lv" aria-label="Levels">${b.need.map((n, i) => `<li class="${i < b.level ? 'on t' + (i + 1) : i === b.level ? 'nxt' : ''}"><b>${num(n)}</b><span>${esc(TIER[i + 1])}</span></li>`).join('')}</ol>
      <div class="pbar"><i data-w="${pc.toFixed(0)}" style="width:0"></i></div><span class="nx">${b.next ? `${num(b.have)} of ${num(b.next)} ${esc(b.unit)} for ${esc(b.nextName)}` : `${num(b.have)} ${esc(b.unit)} · top level`}</span></div></li>`;
  }
  // the badges group by group: the group, its types, and each type's five levels
  function badgeGroups(r) {
    return (r.badgeGroups || []).map((g) => { const list = r.badges.filter((b) => b.group === g.id); if (!list.length) return '';
      const got = list.reduce((a, b) => a + b.level, 0);
      return `<section class="gm-bg"><header><div><b>${esc(g.name)}</b><span>${esc(g.what)}</span></div><small>${got} of ${list.length * 5} levels</small></header><ul class="gm-badges">${list.map(badgeCard).join('')}</ul></section>`; }).join('');
  }
  async function viewMe(params) {
    const live = App.drawing(); const who = params.get('user');
    const r = await api('/api/train/me' + (who ? '?user=' + encodeURIComponent(who) : '')); if (!live()) return;
    const board = r.self ? await api('/api/train/board').catch(() => null) : null; if (!live()) return;
    P = r; const L = r.level, st = r.streak, d = r.day; const admin = S.me.role === 'admin';
    document.title = (r.self ? 'My profile' : r.person.name) + ' · FleetHire';
    const partsDone = PARTS.filter(([k]) => d.parts[k]).length; const pu = photoUrl(r.person);
    const lastFb = r.history.find((h) => h.feedback);
    const badges = [...r.badges].sort((a, b) => b.level - a.level);
    const today = d.done
      ? `<section class="gm-today"><div class="gm-donebox"><div class="gm-ring">${ring(64, 5, d.score)}<b>${d.score}</b></div><div><div class="tt"><b>Today's training is complete</b></div><p>${r.self ? `+${r.xp.today} XP today. Come back tomorrow to keep the streak.` : `${r.xp.today} XP today.`}</p></div></div></section>`
      : `<section class="gm-today todo"><div class="tt"><b>Today's training</b><span>${partsDone} of ${PARTS.length} · about 25 min</span></div>
          <ul class="gm-parts">${PARTS.map(([k, ic, name]) => `<li class="${d.parts[k] ? 'ok' : ''}"><i>${svg(d.parts[k] ? 'tick' : ic, 16)}</i>${name}</li>`).join('')}</ul>
          ${st.atStake ? `<p class="gm-warn">${svg('clock', 15)}<span>${r.self ? 'Your' : 'The'} ${st.current}-day streak ends tonight unless today is finished.</span></p>` : ''}
          ${r.self ? `<a class="gm-go" href="#/daily">${partsDone ? 'Continue' : 'Start'}<small>up to +100 XP</small></a>` : ''}</section>`;
    view.innerHTML = header(r.self ? 'me' : 'training') + `<main><div class="gm">
      ${!r.self && admin ? '<a class="back" href="#/training">← Dispatcher training</a>' : ''}
      <section class="gm-hero">${r.self ? '<button type="button" class="gm-share" data-act="gmShare">' + svg('share', 14) + 'Share</button>' : ''}
        <div class="gm-top"><button type="button" class="gm-ava" data-act="gmPhoto" ${r.self ? 'aria-label="Change your photo"' : 'disabled'}>${ring(84, 3, L.next ? L.pct : 100)}
            <span class="pic">${pu ? `<img src="${pu}" alt="">` : esc(initials(r.person.name))}</span><span class="lv" title="Level ${L.n}">${L.n}</span>${r.self ? '<span class="cam" aria-hidden="true">' + svg('camera', 13) + '</span>' : ''}</button>
          <div class="gm-id"><h1>${esc(r.person.name)}</h1><span class="gm-rank">Level ${L.n} · ${esc(L.name)}</span></div></div>
        <div class="gm-xp"><div class="gm-xpbar"><i data-w="${L.next ? Math.max(2, L.pct) : 100}"></i></div>
          <div class="gm-xpt"><span><b>${num(r.xp.total)}</b> XP</span><span>${L.next ? `${num(L.next - r.xp.total)} XP to ${esc(L.nextName)}` : 'Top level'}</span></div></div>
        <div class="gm-nums"><div class="gm-num ${st.current ? 'fire' : 'cold'}"><b>${st.current ? svg('flame', 18) : ''}${st.current}</b><span>day streak</span></div>
          <div class="gm-num"><b>${num(r.xp.week)}</b><span>XP this week</span></div><div class="gm-num"><b>${r.earned}<small> / ${r.total}</small></b><span>badge levels</span></div></div>
      </section>
      ${today}
      ${board && board.people.length > 1 ? `<h2>Leaderboard <small>XP in the last 7 days</small></h2><ol class="gm-board">${board.people.map((p) => `<li class="${p.me ? 'me' : ''}${p.rank <= 3 ? ' r' + p.rank : ''}"><span class="rk">${p.rank}</span><span class="av">${p.photo ? `<img src="${photoUrl(p)}" alt="">` : esc(initials(p.name))}</span><span class="nm"><b>${esc(p.name)}${p.me ? ' (you)' : ''}</b><small>Level ${p.level} · ${esc(p.levelName)}${p.streak ? ` · ${p.streak}-day streak` : ''}${p.today ? ' · done today' : ''}</small></span><span class="xp">${num(p.week)}<small>XP</small></span></li>`).join('')}</ol>` : ''}
      <h2>Last 14 days <small>best streak ${st.best}</small></h2>
      <ul class="gm-days">${[...Array.from({ length: 14 - st.days.length }, () => ({ s: 'skip', d: '' })), ...st.days].map((x) => `<li class="${x.s}" title="${x.d ? esc(dayText(x.d)) : ''}"><i></i>${x.d ? new Date(x.d + 'T12:00:00Z').getUTCDate() : '&nbsp;'}</li>`).join('')}</ul>
      <ul class="gm-leg"><li><i class="done"></i>Done</li><li><i class="miss"></i>Missed</li><li><i class="frozen"></i>Forgiven (one working day a week)</li><li><i class="skip"></i>Day off</li></ul>
      <h2>Badges <small>${r.earned} of ${r.total} levels</small></h2>
      ${badgeGroups(r)}
      ${lastFb ? `<h2>Coach feedback <small>${esc(dayText(lastFb.day))}</small></h2>${fbHtml(lastFb.feedback)}` : ''}
      ${r.focus && (r.focus.goal || r.focus.tip || r.focus.improve.length) ? `<h2>Your focus <small>from your manager's review</small></h2><div class="gm-fb">
        ${r.focus.goal ? `<div class="n"><span><b>Goal</b>${esc(r.focus.goal)}</span></div>` : ''}${r.focus.improve.map((x) => `<div class="n"><span><b>Work on</b>${esc(x)}</span></div>`).join('')}${r.focus.tip ? `<div class="n"><span><b>Tip</b>${esc(r.focus.tip)}</span></div>` : ''}</div>` : ''}
      ${r.kudos && r.kudos.recent.length ? `<h2>Recognition <small>named by teammates ${r.kudos.count} time${r.kudos.count === 1 ? '' : 's'}</small></h2><ul class="gm-kudos">${r.kudos.recent.map((k) => `<li><p>${esc(k.text)}</p><span>${esc(k.from)} · ${esc(dayText(k.day, { month: 'short', day: 'numeric' }))}</span></li>`).join('')}</ul>` : ''}
      ${r.voices && r.voices.length ? `<h2>Recordings <small>the audio note, and what to improve</small></h2><ul class="gm-voices">${r.voices.map((v) => `<li><span>${esc(dayText(v.day))}<small>${v.kind === 'improve' ? 'What I want to improve' : 'Audio note'} · ${mmss(v.seconds)}</small></span><audio controls preload="none" src="/api/train/voice/${v.id}"></audio>${saidHtml(v)}</li>`).join('')}</ul>` : ''}
      <h2>Knowledge base <small>built by the team</small></h2>
      <div class="gm-trio"><a href="#/know"><b>${r.kb.added}</b><span>entries you wrote</span></a><a href="#/know"><b>${r.kb.approved}</b><span>approved</span></a><a href="#/know"><b>${num(r.kb.xp)}</b><span>XP from them</span></a></div>
      ${r.self ? `<a class="gm-go alt" href="#/know" style="margin-top:10px">Add what you know<small>+10 XP each</small></a>
      <a class="gm-fab" href="#/know" aria-label="Add what you know to the knowledge base, 10 XP each"><i>+10</i><span>Add what you know<small>XP for every entry</small></span></a>` : ''}
      <h2>Shop tickets <small>last 7 days</small></h2>
      <div class="gm-trio"><a href="#/tickets"><b>${r.tickets.opened7}</b><span>opened</span></a><a href="#/tickets"><b>${r.tickets.closed7}</b><span>closed</span></a><a href="#/tickets"><b>${r.tickets.open}</b><span>still open</span></a></div>
      <h2>Numbers</h2>
      <div class="gm-trio"><div><b>${r.stats.sessions}</b><span>trainings done</span></div><div><b>${r.stats.avg7 ?? '–'}</b><span>average, last 7</span></div><div><b>${r.stats.perfect}</b><span>scores of 90+</span></div></div>
      ${r.notes.length ? `<h2>Notebook <small>your pages</small></h2><ul class="gm-notes">${r.notes.map((n) => `<li><button type="button" data-act="gmNote" data-id="${n.id}" data-day="${n.day}"><img src="/api/train/note/${n.id}" alt="Notebook page, ${esc(dayText(n.day))}" loading="lazy"><span>${esc(dayText(n.day, { month: 'short', day: 'numeric' }))}</span></button></li>`).join('')}</ul>` : ''}
      ${r.history.some((h) => h.done) ? `<h2>Past trainings</h2><ul class="gm-hist">${r.history.filter((h) => h.done).map((h) => `<li><button type="button" data-act="gmDay" data-day="${h.day}"><span>${esc(dayText(h.day))}</span><span class="sc${h.score >= 80 ? '' : h.score >= 60 ? ' mid' : ' low'}">${h.score}</span><span aria-hidden="true">›</span></button></li>`).join('')}</ul>` : ''}
      <h2>Levels</h2>
      <ol class="gm-lvls">${r.levels.map((l) => `<li class="${l.n < L.n ? 'got' : l.n === L.n ? 'now' : ''}"><b>${l.n}. ${esc(l.name)}</b>${num(l.at)} XP</li>`).join('')}</ol>
      <input type="file" id="gmfile" accept="image/*" hidden>
    </div></main>`;
    fill();
    const cur = document.querySelector('.gm-lvls .now'); if (cur) cur.parentNode.scrollLeft = cur.offsetLeft - 60;
    document.getElementById('gmfile').onchange = async (e) => {
      const f = e.target.files[0]; if (!f) return;
      try { const p = await shrink(f, 400, true); await api('/api/train/photo', { method: 'POST', body: { mime: p.mime, data: p.data } }); toast('Photo saved'); viewMe(params); } catch (err) { App.fail(err); }
    };
  }
  App.on('gmPhoto', () => {
    if (!P || !P.self) return;
    if (!P.person.photo) return document.getElementById('gmfile').click();
    App.dialog(`<div class="gm-dlg"><h2>Your photo</h2><div class="drow"><button type="button" class="btn primary" data-act="gmPhotoNew">Choose a new photo</button><button type="button" class="btn" data-act="gmPhotoDel">Remove</button><button type="button" class="btn plain" data-act="closeDialog">Cancel</button></div></div>`);
  });
  App.on('gmPhotoNew', () => { document.getElementById('dlg').close(); document.getElementById('gmfile').click(); });
  App.on('gmPhotoDel', async () => { await api('/api/train/photo', { method: 'DELETE' }); document.getElementById('dlg').close(); toast('Photo removed'); App.go('#/me'); });
  App.on('gmNote', (b) => App.dialog(`<div class="gm-dlg"><h2>Notebook, ${esc(dayText(b.dataset.day))}</h2><img class="page" src="/api/train/note/${+b.dataset.id}" alt="Notebook page"><div class="drow"><button type="button" class="btn plain" data-act="closeDialog">Close</button></div></div>`));
  App.on('gmDay', async (b) => {
    const u = P && !P.self ? '&user=' + P.person.id : ''; const r = await api(`/api/train/day?day=${b.dataset.day}${u}`); const c = r.case;
    App.dialog(`<div class="gm-dlg"><h2>${esc(dayText(r.day))} · ${r.score ?? '–'} of 100</h2>${fbHtml(r.feedback)}
      <h3>Attention to detail · ${r.eye.pts} XP</h3><p class="kv"><b>${esc(r.eye.title)}.</b> ${r.eye.right ? `Right on try ${r.eye.tries}.` : 'Not right.'} ${esc(r.eye.explain)}</p>
      ${r.mem ? `<h3>Memory · ${r.mem.pts} XP</h3><p class="kv">${r.mem.right ? `Right on try ${r.mem.tries}.` : 'Not right.'} ${esc(r.mem.explain)}</p>` : ''}
      ${c ? `<h3>Case · ${c.pts} of 40</h3><p class="kv"><b>${esc(c.title)}.</b> ${esc(c.situation)}</p><p class="kv"><b>First move:</b> ${esc(c.first || '–')}${c.firstPts < 10 ? ` <br><b>Best move:</b> ${esc(c.best)}` : ''}</p>
        <p class="kv"><b>The reason:</b> ${c.whyRight ? 'right' : 'not right'}</p><div class="gm-mine"><b>The message sent</b>${esc(c.reply)}</div>${c.ai ? `<p class="kv"><b>Coach, ${c.ai.replyScore} of 5:</b> ${esc(c.ai.note)}</p>` : ''}<div class="gm-model"><b>A strong message</b>${esc(c.model)}</div>` : ''}
      ${r.reflect ? `<h3>Reflection · ${r.reflectPts} XP</h3>${r.reflect.map((x) => `<p class="kv"><b>${esc(x.q)}</b><br>${esc(x.a)}</p>`).join('')}` : ''}
      ${r.kudos ? `<p class="kv"><b>Worked hard today: ${esc(r.kudos.name)}</b><br>${esc(r.kudos.text)}</p>` : ''}
      ${r.voice ? `<h3>Audio note · ${mmss(r.voice.seconds)}</h3><audio class="gm-audio" controls preload="none" src="/api/train/voice/${r.voice.id}"></audio>${saidHtml(r.voice)}` : ''}
      ${r.grow ? `<h3>What I want to improve · ${mmss(r.grow.seconds)}</h3><audio class="gm-audio" controls preload="none" src="/api/train/voice/${r.grow.id}"></audio>${saidHtml(r.grow)}` : ''}
      ${r.note ? `<h3>Notebook</h3><img class="page" src="/api/train/note/${r.note}" alt="Notebook page">` : ''}
      <div class="drow"><button type="button" class="btn plain" data-act="closeDialog">Close</button></div></div>`);
  });

  // ---------- the share card: a picture of the level, the streak and the badges ----------
  const loadImg = (src) => new Promise((ok) => { if (!src) return ok(null); const i = new Image(); i.onload = () => ok(i); i.onerror = () => ok(null); i.src = src; });
  const TCOL = ['#7C8A84', '#D08A4A', '#B4C0C8', '#E8B321', '#3CC0CE', '#9B86FF'];
  const iconImg = (k, color) => loadImg('data:image/svg+xml;charset=utf-8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="96" height="96" fill="none" stroke="' + color + '" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">' + (IC[k] || IC.star) + '</svg>'));
  async function shareCanvas(r) {
    const W = 1080, H = 1350; const c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d');
    const F = (w, s) => w + ' ' + s + 'px Overpass, "Segoe UI", system-ui, sans-serif';
    const rr = (x, y, w, h, rad) => { g.beginPath(); g.moveTo(x + rad, y); g.arcTo(x + w, y, x + w, y + h, rad); g.arcTo(x + w, y + h, x, y + h, rad); g.arcTo(x, y + h, x, y, rad); g.arcTo(x, y, x + w, y, rad); g.closePath(); };
    const sp = (px) => { if ('letterSpacing' in g) g.letterSpacing = px + 'px'; };
    const dim = (a) => 'rgba(255,255,255,' + a + ')'; const GOLD = '#E8B321'; const L = r.level; const cx = W / 2; const M = 96;
    const line = (y) => { g.fillStyle = dim(0.12); g.fillRect(M, y, W - 2 * M, 2); };
    g.fillStyle = '#0F2A22'; g.fillRect(0, 0, W, H); g.fillStyle = GOLD; g.fillRect(0, 0, W, 10);
    g.textBaseline = 'middle';
    // whose card it is, and the day
    sp(4); g.font = F(700, 26); g.fillStyle = dim(0.55); g.textAlign = 'left'; g.fillText('FLEETHIRE DISPATCH', M, 116);
    g.textAlign = 'right'; g.fillText(dayText(r.today, { month: 'short', day: 'numeric', year: 'numeric' }).toUpperCase(), W - M, 116); sp(0);
    g.textAlign = 'center';
    // the photo in its level ring
    const cy = 370, R = 132; const part = Math.max(0.03, (L.next ? L.pct : 100) / 100);
    g.lineWidth = 6; g.strokeStyle = dim(0.14); g.beginPath(); g.arc(cx, cy, R + 18, 0, Math.PI * 2); g.stroke();
    g.strokeStyle = GOLD; g.lineCap = 'round'; g.beginPath(); g.arc(cx, cy, R + 18, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * part); g.stroke();
    const img = await loadImg(photoUrl(r.person));
    g.save(); g.beginPath(); g.arc(cx, cy, R, 0, Math.PI * 2); g.clip();
    if (img) g.drawImage(img, cx - R, cy - R, R * 2, R * 2); else { g.fillStyle = '#1D4A3B'; g.fillRect(cx - R, cy - R, R * 2, R * 2); g.fillStyle = '#fff'; g.font = F(600, 88); g.fillText(initials(r.person.name), cx, cy + 6); }
    g.restore();
    // name and level
    g.fillStyle = '#fff'; g.font = F(700, 68); let name = r.person.name; while (g.measureText(name).width > W - 2 * M && name.length > 4) name = name.slice(0, -2); g.fillText(name === r.person.name ? name : name + '…', cx, 600);
    sp(5); g.fillStyle = GOLD; g.font = F(700, 30); g.fillText(('Level ' + L.n + '  ·  ' + L.name).toUpperCase(), cx, 668); sp(0);
    const bw = 560, bx = cx - bw / 2; g.fillStyle = dim(0.14); rr(bx, 720, bw, 10, 5); g.fill(); g.fillStyle = GOLD; rr(bx, 720, Math.max(14, bw * part), 10, 5); g.fill();
    g.fillStyle = dim(0.6); g.font = F(500, 26); g.fillText(L.next ? num(L.next - r.xp.total) + ' XP to ' + L.nextName : 'Top level', cx, 766);
    // three numbers
    line(832); const third = (W - 2 * M) / 3;
    const col = (i, big, small) => { const x = M + third * (i + 0.5); g.fillStyle = '#fff'; g.font = F(700, 76); g.fillText(big, x, 912); sp(3); g.fillStyle = dim(0.55); g.font = F(700, 22); g.fillText(small, x, 978); sp(0); };
    col(0, String(r.streak.current), 'DAY STREAK'); col(1, num(r.xp.total), 'XP'); col(2, String(r.earned), 'BADGE LEVELS');
    g.fillStyle = dim(0.12); g.fillRect(M + third, 872, 2, 126); g.fillRect(M + third * 2, 872, 2, 126);
    line(1036);
    // the best badges
    const top = [...r.badges].filter((b) => b.level).sort((a, b) => b.level - a.level).slice(0, 4);
    if (top.length) { const icons = await Promise.all(top.map((b) => iconImg(b.icon, '#FFFFFF'))); const gap = 222, x0 = cx - ((top.length - 1) * gap) / 2;
      top.forEach((b, i) => { const x = x0 + i * gap, y = 1142, s = 104; g.fillStyle = dim(0.06); rr(x - s / 2, y - s / 2, s, s, 22); g.fill(); g.lineWidth = 3; g.strokeStyle = TCOL[b.level]; g.stroke();
        if (icons[i]) g.drawImage(icons[i], x - 28, y - 28, 56, 56);
        g.fillStyle = dim(0.9); g.font = F(600, 24); g.fillText(b.name, x, y + 86); sp(3); g.fillStyle = TCOL[b.level]; g.font = F(700, 19); g.fillText(TIER[b.level].toUpperCase(), x, y + 120); sp(0); });
    } else { g.fillStyle = dim(0.55); g.font = F(500, 30); g.fillText('Badges are earned with the daily training', cx, 1170); }
    return c;
  }
  let shareBlob = null;
  App.on('gmShare', async () => {
    if (!P) return; if (document.fonts && document.fonts.ready) await document.fonts.ready;
    const c = await shareCanvas(P); const url = c.toDataURL('image/png'); shareBlob = null; c.toBlob((b) => { shareBlob = b; }, 'image/png');
    const can = !!(navigator.canShare && window.File);
    App.dialog(`<div class="gm-dlg"><h2>Share your level</h2><img class="card" src="${url}" alt="Your level card: level ${P.level.n}, ${P.streak.current} day streak">
      <div class="drow">${can ? '<button type="button" class="btn primary" data-act="gmShareSend">Share</button>' : ''}<a class="btn${can ? '' : ' primary'}" href="${url}" download="my-level.png">Save picture</a><button type="button" class="btn plain" data-act="closeDialog">Close</button></div></div>`);
  });
  App.on('gmShareSend', async () => {
    if (!shareBlob) return; const f = new File([shareBlob], 'my-level.png', { type: 'image/png' });
    try { if (navigator.canShare({ files: [f] })) await navigator.share({ files: [f], title: 'My dispatch level' }); else toast('Use "Save picture" on this device'); } catch (e) { /* closed without sharing */ }
  });

  // =====================================================================================================
  // The daily training
  // =====================================================================================================
  let D = null;                 // today, as the server gave it
  let U = {};                   // what is picked on screen and not sent yet
  let memT = null;
  const ORDER = PARTS.map((p) => p[0]);
  const xpNow = () => (D.eye.state.pts || 0) + (D.mem.state.pts || 0) + (D.voice.pts || 0) + (D.grow.pts || 0) + (D.case.pts || 0) + (D.reflect.pts || 0) + (D.note.pts || 0);
  const nextPart = () => ORDER.find((k) => !D.parts[k]) || 'end';
  const reload = async () => { D = await api('/api/train/today'); };
  async function viewDaily() {
    const live = App.drawing(); clearTimeout(memT); await reload(); if (!live()) return;
    U = { part: D.done ? 'end' : nextPart(), sel: new Set(), quiz: [], n: '' };
    document.title = 'Daily training · FleetHire'; drawDaily();
  }
  function bar() {
    const cur = U.part;
    return `<div class="gm-bar"><a href="#/me" aria-label="Back to my profile">${svg('x', 16)}</a><ol class="gm-segs" aria-label="Progress">${ORDER.map((k) => `<li class="${D.parts[k] ? 'ok' : k === cur ? 'cur' : ''}"></li>`).join('')}</ol><span class="gm-xpnow">${xpNow()} XP</span></div>`;
  }
  const jump = () => `<ul class="gm-jump">${PARTS.map(([k, ic, name]) => `<li><button type="button" data-act="gmJump" data-p="${k}" class="${D.parts[k] ? 'ok' : ''}${k === U.part ? ' cur' : ''}">${D.parts[k] ? svg('tick', 13) : ''}${name}</button></li>`).join('')}</ul>`;
  const kick = (key, name, pts) => `<p class="gm-kick">Part ${ORDER.indexOf(key) + 1} of ${ORDER.length} · ${name}<span>${pts}</span></p>`;
  function drawDaily(keep) {
    const y = window.scrollY; const body = U.part === 'eye' || U.part === 'mem' ? eyeHtml() : U.part === 'case' ? caseHtml() : U.part === 'reflect' ? reflectHtml() : U.part === 'voice' || U.part === 'grow' ? voiceHtml() : U.part === 'note' ? noteHtml() : endHtml();
    view.innerHTML = header('daily') + `<main><div class="gm gm-run">${bar()}${body}${U.part === 'end' || D.done ? '' : jump()}</div></main>`;
    fill(); window.scrollTo(0, keep ? y : 0);
    if (U.part === 'reflect' && !D.reflect.done) draftBack();
    if (U.part === 'end' && U.fin && U.fin.party) { U.fin.party = false; if (U.fin.levelUp || U.fin.score >= 90) confetti(40); countUp(document.getElementById('gmscore'), U.fin.score); }
  }
  App.on('gmJump', (b) => { clearTimeout(memT); recStop(); if (R.url) URL.revokeObjectURL(R.url); R.url = ''; R.blob = null; R.msg = ''; U.part = b.dataset.p; U.hold = null; U.reading = false; drawDaily(); });
  App.on('gmNext', () => { clearTimeout(memT); U.hold = null; U.part = nextPart(); U.sel = new Set(); drawDaily(); });

  // ---------- part 1: attention ----------
  function eyeRows(e, s) {
    const ans = s.done ? new Set((Array.isArray(s.answer) ? s.answer : []).map(String)) : null; const given = Array.isArray(s.given) ? s.given.map(String) : [];
    const mark = (key) => (ans ? (ans.has(String(key)) ? ' hit' : given.includes(String(key)) ? ' err' : '') : U.sel.has(String(key)) ? ' on' : '');
    const tag = s.done ? 'div' : 'button'; const attr = (key) => (s.done ? '' : ` type="button" data-act="gmPick" data-k="${esc(key)}" aria-pressed="${U.sel.has(String(key))}"`);
    if (e.kind === 'scope') return `<ul class="gm-rows">${e.rows.map((r) => `<li><div class="gm-row"><span class="l1">${esc(r.ref)}<span>Truck ${esc(r.truck)} · ${esc(r.company)}</span><span class="st${/cancel/i.test(r.status) ? ' x' : ''}">${esc(r.status)}</span></span><span class="l2">Pickup ${esc(r.pickup)} → Delivery ${esc(r.delivery)}</span></div></li>`).join('')}</ul>`;
    if (e.kind === 'mismatch') return `<div class="gm-cmphead"><span>Rate confirmation</span><span>Our load sheet</span></div><ul class="gm-rows">${e.rows.map((r) => `<li><${tag} class="gm-row${mark(r.key)}"${attr(r.key)}><span class="gm-cmp"><small>${esc(r.label)}</small><b>${esc(r.a)}</b><b>${esc(r.b)}</b></span></${tag}></li>`).join('')}</ul>`;
    return `<ul class="gm-rows">${e.rows.map((r) => `<li><${tag} class="gm-row${mark(r.key)}"${attr(r.key)}><span class="l1">Truck ${esc(r.unit)}<span>in ${esc(r.state)}</span><span class="st">${esc(r.status)}</span></span><span class="l2">${esc(r.hours)} of driving left</span></${tag}></li>`).join('')}</ul>`;
  }
  function eyeHtml() {
    const slot = U.part === 'mem' ? 'mem' : 'eye'; const e = D[slot], s = e.state; const full = D.points[slot]; let mid = '';
    const res = s.done ? `<div class="gm-res ${s.right ? 'ok' : 'no'}"><b>${s.right ? (s.tries === 1 ? `Sharp. +${s.pts} XP` : `Got it on the second try. +${s.pts} XP`) : 'Not this time.'}</b>${esc(s.explain || '')}</div><button type="button" class="gm-next" data-act="gmNext">Continue</button>`
      : (s.tries === 1 ? `<div class="gm-res mid"><b>Not quite. One more try, for ${Math.round(full / 2)} XP.</b>${esc(e.hint)}</div>` : '');
    if (e.kind === 'memory') {
      if (!s.asked && !U.reading) mid = `<p class="gm-tip">${esc(e.hint)}</p><button type="button" class="gm-next" data-act="gmMemGo">Show the update (${e.seconds} seconds)</button>`;
      else if (!s.asked) mid = `<div class="gm-mem">${esc(e.text)}</div><div class="gm-clock"><i style="animation:gmdrain ${e.seconds}s linear forwards"></i></div><button type="button" class="gm-next ghost" data-act="gmMemAsk">I have it. Ask me</button>`;
      else mid = (e.questions || []).map((x, i) => `<p class="gm-q">${i + 1}. ${esc(x.q)}</p><ul class="gm-opts">${x.options.map((o, j) => { const given = s.done ? +(s.given || [])[i] : U.quiz[i]; const good = s.done && s.answer[i] === j;
          return `<li><button type="button" class="gm-opt${good ? ' good' : s.done && given === j ? ' bad' : !s.done && given === j ? ' on' : ''}" data-act="gmQuiz" data-q="${i}" data-o="${j}" ${s.done ? 'disabled' : ''}>${esc(o)}</button></li>`; }).join('')}</ul>`).join('')
          + (s.done ? '' : `${res}<button type="button" class="gm-next" data-act="gmEye" ${(e.questions || []).every((_, i) => U.quiz[i] !== undefined) ? '' : 'disabled'}>Check</button>`);
    } else {
      mid = eyeRows(e, s);
      if (!s.done) mid += (e.input === 'number' ? `<div class="gm-count"><button type="button" data-act="gmCount" data-d="-1" aria-label="One less">−</button><input id="gmn" inputmode="numeric" pattern="[0-9]*" maxlength="2" value="${esc(U.n)}" placeholder="?" aria-label="Your count"><button type="button" data-act="gmCount" data-d="1" aria-label="One more">+</button></div>` : '')
        + `${res}<button type="button" class="gm-next" data-act="gmEye">Check${e.input === 'multi' ? ` (${U.sel.size} picked)` : ''}</button>`;
    }
    return `<section class="gm-part">${kick(slot, slot === 'mem' ? 'Memory' : 'Attention to detail', s.done ? `+${s.pts} XP` : `up to ${full} XP`)}<h1>${esc(e.title)}</h1><p class="gm-ask">${esc(e.instruction)}</p>${s.tries === 0 && e.kind !== 'memory' ? `<p class="gm-tip">You get two tries. The first one is worth double.</p>` : ''}${mid}${s.done ? res : ''}</section>`;
  }
  App.on('gmPick', (b) => { const k = b.dataset.k; if (U.sel.has(k)) U.sel.delete(k); else U.sel.add(k); drawDaily(true); });
  App.on('gmCount', (b) => { const el = document.getElementById('gmn'); const v = Math.max(0, Math.min(99, (parseInt(el.value, 10) || 0) + +b.dataset.d)); el.value = v; U.n = String(v); });
  document.addEventListener('input', (e) => { if (e.target.id === 'gmn') U.n = e.target.value.replace(/\D/g, ''); });
  App.on('gmQuiz', (b) => { U.quiz[+b.dataset.q] = +b.dataset.o; drawDaily(true); });
  App.on('gmMemGo', () => { U.reading = true; drawDaily(); memT = setTimeout(memAsk, D.mem.seconds * 1000); });
  async function memAsk() { clearTimeout(memT); if (!D || U.part !== 'mem' || D.mem.state.asked) return; try { await api('/api/train/eye/ask', { method: 'POST', body: { slot: 'mem' } }); await reload(); U.reading = false; if (location.hash === '#/daily') drawDaily(); } catch (e) { App.fail(e); } }
  App.on('gmMemAsk', memAsk);
  App.on('gmEye', async () => {
    const slot = U.part === 'mem' ? 'mem' : 'eye'; const e = D[slot]; let answer;
    if (e.input === 'number') { if (U.n === '') return toast('Enter your count first', true); answer = +U.n; }
    else if (e.input === 'multi') { if (!U.sel.size) return toast('Tap the lines first', true); answer = [...U.sel]; }
    else answer = U.quiz.slice(0, e.questions.length);
    const r = await api('/api/train/eye', { method: 'POST', body: { slot, answer } }); await reload();
    if (r.done && r.right) toast(`+${r.pts} XP`);
    drawDaily(!r.done);
  });

  // ---------- part 2: the case ----------
  function caseHtml() {
    const c = D.case; const f = c.first, w = c.why, m = c.write; let body;
    const opts = (o, step, chosen, cls) => `<ul class="gm-opts">${o.map((x) => `<li><button type="button" class="gm-opt${chosen === null ? (U.pick === x.i ? ' on' : '') : chosen === x.i ? ' picked ' + cls : ''}" data-act="gmCasePick" data-i="${x.i}" ${chosen === null ? '' : 'disabled'}>${esc(x.t)}</button></li>`).join('')}</ul>${chosen === null ? `<button type="button" class="gm-next" data-act="gmCaseSend" data-step="${step}" ${U.pick === undefined ? 'disabled' : ''}>Confirm</button>` : ''}`;
    if (f.chosen === null || U.hold === 'first') {
      body = `<p class="gm-q">${esc(f.q)}</p>${opts(f.options, 'first', f.chosen, f.pts === 10 ? 'good' : f.pts ? '' : 'bad')}`
        + (f.chosen !== null ? `<div class="gm-res ${f.pts === 10 ? 'ok' : f.pts ? 'mid' : 'no'}"><b>${f.pts === 10 ? 'Best move. +10 XP' : f.pts ? `Not bad. +${f.pts} XP` : 'This one costs you.'}</b>${esc(f.note)}${f.pts < 10 ? `<br><br><b>The best move</b>${esc(f.best)}` : ''}</div><button type="button" class="gm-next" data-act="gmHold">Next: the reason</button>` : '');
    } else if (w.chosen === null || U.hold === 'why') {
      body = `<p class="gm-q">${esc(w.q)}</p>${opts(w.options, 'why', w.chosen, w.right ? 'good' : 'bad')}`
        + (w.chosen !== null ? `<div class="gm-res ${w.right ? 'ok' : 'no'}"><b>${w.right ? 'Right. +10 XP' : 'Not the reason.'}</b>${w.right ? '' : `${esc(w.rightText)}<br><br>`}${esc(w.explain)}</div><button type="button" class="gm-next" data-act="gmHold">Next: write the message</button>` : '');
    } else if (!m.reply) {
      body = `<p class="gm-q">${esc(m.ask)}</p><textarea id="gmreply" maxlength="1500" placeholder="Write it the way you would really send it." aria-label="Your message">${esc(U.reply || '')}</textarea>
        <p class="gm-tip">${D.ai ? 'The AI coach reads this at the end and marks it: clear, complete, respectful.' : 'Write it fully. You compare it with a strong message next.'}</p><button type="button" class="gm-next" data-act="gmReply">Send</button>`;
    } else if (!c.done) {
      body = `<div class="gm-mine"><b>Your message</b>${esc(m.reply)}</div><div class="gm-model"><b>A strong message</b>${esc(m.model)}</div>
        <p class="gm-q">Be honest: did your message have these?</p><ul class="gm-ticks">${m.points.map((p, i) => `<li><label><input type="checkbox" id="gmt${i}"><span>${esc(p)}</span></label></li>`).join('')}</ul>
        <button type="button" class="gm-next" data-act="gmSelf">Done</button>`;
    } else {
      body = `<div class="gm-mine"><b>Your message</b>${esc(m.reply)}</div><div class="gm-model"><b>A strong message</b>${esc(m.model)}</div>${m.ai ? `<div class="gm-res info"><b>Coach: ${m.ai.replyScore} of 5</b>${esc(m.ai.note)}</div>` : ''}
        <div class="gm-res ok"><b>Case done. +${c.pts} XP</b>${D.ai && !D.done ? 'The coach marks your message when you finish today.' : ''}</div><button type="button" class="gm-next" data-act="gmNext">Continue</button>`;
    }
    return `<section class="gm-part">${kick('case', 'Case', c.done ? `+${c.pts} XP` : 'up to 40 XP')}<h1>${esc(c.title)}</h1><p class="gm-sit">${esc(c.situation)}</p>${body}</section>`;
  }
  App.on('gmCasePick', (b) => { U.pick = +b.dataset.i; drawDaily(true); });
  App.on('gmCaseSend', async (b) => { const step = b.dataset.step; if (U.pick === undefined) return; await api('/api/train/case', { method: 'POST', body: { step, value: U.pick } }); await reload(); U.pick = undefined; U.hold = step; drawDaily(true); });
  App.on('gmHold', () => { U.hold = null; drawDaily(); });
  document.addEventListener('input', (e) => { if (e.target.id === 'gmreply') U.reply = e.target.value; });
  App.on('gmReply', async () => { const v = (document.getElementById('gmreply').value || '').trim(); if (v.length < 20) return toast('Write the full message you would send', true);
    await api('/api/train/case', { method: 'POST', body: { step: 'reply', value: v } }); await reload(); U.reply = ''; drawDaily(); });
  App.on('gmSelf', async () => { const value = [0, 1, 2].map((i) => document.getElementById('gmt' + i).checked); const r = await api('/api/train/case', { method: 'POST', body: { step: 'self', value } }); await reload(); toast(`+${r.pts} XP`); drawDaily(); });

  // ---------- part 3: the reflection ----------
  const draftKey = () => `gm-reflect-${S.me.id}-${D.day}`;
  function draftBack() { let d = {}; try { d = JSON.parse(localStorage.getItem(draftKey()) || '{}'); } catch (e) { /* storage off */ } D.reflect.questions.forEach((x) => { const el = document.getElementById('gmr-' + x.key); if (el && d[x.key]) el.value = d[x.key]; }); }
  document.addEventListener('input', (e) => { if (!e.target.id || !e.target.id.startsWith('gmr-') || !D) return; const d = {}; D.reflect.questions.forEach((x) => { d[x.key] = (document.getElementById('gmr-' + x.key) || {}).value || ''; }); try { localStorage.setItem(draftKey(), JSON.stringify(d)); } catch (err) { /* storage off */ } });
  function reflectHtml() {
    const r = D.reflect; const k = r.kudos;
    return `<section class="gm-part">${kick('reflect', 'Reflection', r.done ? `+${r.pts} XP` : `${D.points.reflect} XP`)}<h1>Your day</h1>
      ${r.done ? r.questions.map((x) => `<div class="gm-mine"><b>${esc(x.q)}</b>${esc(r.answers[x.key])}</div>`).join('') + (k ? `<div class="gm-mine"><b>Worked hard today: ${esc(k.name)}</b>${esc(k.text)}</div>` : '') + '<button type="button" class="gm-next" data-act="gmNext">Continue</button>'
        : `<p class="gm-tip">One or two honest sentences each. No load numbers needed: say what happened and what you think about it.</p>${r.questions.map((x) => `<label class="fq" for="gmr-${x.key}">${esc(x.q)}</label><textarea id="gmr-${x.key}" maxlength="800" placeholder="${esc(x.ph)}" style="min-height:84px"></textarea>`).join('')}
          ${D.team.length ? `<label class="fq" for="gmk-who">Who on the team worked hard today?</label><select id="gmk-who" class="gm-sel"><option value="">Choose one person</option>${D.team.map((p) => `<option value="${p.id}">${esc(p.name)}</option>`).join('')}</select>
          <label class="fq" for="gmk-text">What did they do right?</label><textarea id="gmk-text" maxlength="500" placeholder="What you saw them do well today. They will see this." style="min-height:84px"></textarea>` : ''}
          <button type="button" class="gm-next" data-act="gmReflect">Save</button>`}</section>`;
  }
  App.on('gmReflect', async () => {
    const body = {}; for (const x of D.reflect.questions) { const el = document.getElementById('gmr-' + x.key); body[x.key] = el.value.trim(); if (body[x.key].length < 10) { el.focus(); return toast('Write a little more here', true); } }
    if (D.team.length) { const w = document.getElementById('gmk-who'), t = document.getElementById('gmk-text');
      if (!w.value) { w.focus(); return toast('Choose the teammate who worked hard today', true); }
      if (t.value.trim().length < 10) { t.focus(); return toast('Write what they did well', true); }
      body.kudosTo = +w.value; body.kudosText = t.value.trim(); }
    const r = await api('/api/train/reflect', { method: 'POST', body }); try { localStorage.removeItem(draftKey()); } catch (e) { /* storage off */ }
    await reload(); toast(`+${r.pts} XP`); U.part = nextPart(); drawDaily();
  });

  // what was said in a recording: the AI's summary, what needs the manager, and the full text
  const saidHtml = (v) => {
    if (!v || !v.state || v.state === 'off') return '';
    if (v.state === 'wait') return `<div class="gm-sum wait">The text and the summary are being written. Open this page again in a minute.</div>`;
    if (v.state === 'fail') return `<div class="gm-sum bad">The text could not be written${v.error ? ': ' + esc(v.error) : '.'} <button type="button" class="btn plain" data-act="gmVoiceText" data-id="${v.id}">Try again</button></div>`;
    return `<div class="gm-sum">${v.english === false ? `<span class="gm-pill warn">Not in English${v.lang && !/^en/i.test(v.lang) ? ': ' + esc(v.lang.charAt(0).toUpperCase() + v.lang.slice(1)) : ''}</span>` : ''}${v.empty ? '<span class="gm-pill warn">Almost nothing was said</span>' : ''}
      ${v.summary ? `<p>${esc(v.summary)}</p>` : ''}${v.points && v.points.length ? `<ul>${v.points.map((p) => `<li>${esc(p)}</li>`).join('')}</ul>` : ''}
      ${v.attention ? `<p class="att"><b>Needs attention</b>${esc(v.attention)}</p>` : ''}
      ${v.transcript ? `<details><summary>Full text</summary><p>${esc(v.transcript)}</p></details>` : ''}</div>`;
  };
  App.on('gmVoiceText', async (b) => { await api('/api/train/voice/' + b.dataset.id + '/text', { method: 'POST' }); toast('Started. Open this page again in a minute.'); });

  // ---------- parts 5 and 6: the day's audio note, and what I want to improve ----------
  const R = { rec: null, chunks: [], t0: 0, tick: null, state: '', msg: '', url: '', blob: null, seconds: 0, slot: '' };
  const canRecord = () => !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && window.MediaRecorder);
  const SAY = {
    voice: { name: 'Audio note', h: 'Today\'s audio note', tip: (v) => `Talk through your day for at least ${mmss(v.min)} (up to ${mmss(v.max)}). Speak freely, the way you would tell a colleague. You do not need to list loads.`,
      say: ['How the day went, and why', 'The hardest moment, and how you handled it', 'What is still open, and who is waiting for an answer', 'What the next shift should watch', 'Anything you want your manager to know'] },
    grow: { name: 'Improve', h: 'What I want to improve', tip: (v) => `Record ${mmss(v.min)} to ${mmss(v.max)}. Be honest: this one is for you and your manager.`,
      say: ['One thing you want to get better at', 'Why it matters: for you, the drivers or the team', 'What you will try, starting tomorrow'] }
  };
  function voiceHtml() {
    const slot = U.part === 'grow' ? 'grow' : 'voice'; const v = D[slot], S2 = SAY[slot]; let body;
    if (R.state === 'rec') body = `<div class="gm-rec"><i></i><b id="gmsec">0:00</b><span id="gmleft">Keep going: ${mmss(v.min)} at least. It stops by itself at ${mmss(v.max)}.</span></div><button type="button" class="gm-next" data-act="gmRecStop">Stop</button>`;
    else if (R.state === 'up') body = `<div class="gm-wait"><i>${svg('clock', 28)}</i>Saving your recording…</div>`;
    else if (R.blob) body = `<audio class="gm-audio" controls src="${R.url}"></audio><button type="button" class="gm-next" data-act="gmRecSend">Use this recording (${mmss(R.seconds)})</button><button type="button" class="gm-next ghost" data-act="gmRecStart">Record again</button>`;
    else if (v.done) body = `<audio class="gm-audio" controls src="/api/train/voice/${v.id}?v=${v.seconds}"></audio><button type="button" class="gm-next" data-act="gmNext">Continue</button>${D.done ? '' : '<button type="button" class="gm-next ghost" data-act="gmRecStart">Record again</button>'}`;
    else body = `<button type="button" class="gm-next" data-act="gmRecStart">${svg('mic', 18)}Start recording</button>`;
    return `<section class="gm-part">${kick(slot, S2.name, v.done ? `+${v.pts} XP` : `${D.points[slot]} XP`)}<h1>${S2.h}</h1>
      <p class="gm-tip">${S2.tip(v)}</p>
      <p class="gm-en">${svg('chat', 15)}<span><b>Please speak English</b>, so your manager and the whole team can follow it.${D.stt ? ' The site writes down what you say and sums it up.' : ''}</span></p><ul class="gm-say">${S2.say.map((x) => `<li>${x}</li>`).join('')}</ul>
      ${R.msg ? `<div class="gm-res no">${esc(R.msg)}</div>` : ''}${body}</section>`;
  }
  const recStop = () => { if (R.rec && R.rec.state !== 'inactive') R.rec.stop(); };
  App.on('gmRecStop', recStop);
  App.on('gmRecStart', async () => {
    R.msg = ''; if (R.url) URL.revokeObjectURL(R.url); R.url = ''; R.blob = null; const slot = R.slot = U.part === 'grow' ? 'grow' : 'voice'; const v = D[slot];
    if (!canRecord()) { R.msg = 'This browser cannot record. Open the site in Chrome or Safari.'; return drawDaily(true); }
    let stream; try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); } catch (e) { R.msg = 'The microphone is blocked. Allow the microphone for this site and try again.'; return drawDaily(true); }
    R.chunks = []; const rec = R.rec = new MediaRecorder(stream, { audioBitsPerSecond: 32000 });
    rec.ondataavailable = (e) => { if (e.data && e.data.size) R.chunks.push(e.data); };
    rec.onstop = () => { stream.getTracks().forEach((t) => t.stop()); clearInterval(R.tick); R.state = ''; const seconds = Math.round((Date.now() - R.t0) / 1000);
      if (U.part !== slot || location.hash !== '#/daily') return; // left the page while recording: nothing is kept
      if (seconds < v.min) R.msg = `That was ${mmss(seconds)}. This one needs at least ${mmss(v.min)}. Record again and keep talking: the list above helps.`;
      else { R.blob = new Blob(R.chunks, { type: rec.mimeType || 'audio/webm' }); R.seconds = seconds; R.url = URL.createObjectURL(R.blob); }
      drawDaily(true); };
    R.t0 = Date.now(); R.state = 'rec'; rec.start(); drawDaily(true);
    R.tick = setInterval(() => { const sec = Math.round((Date.now() - R.t0) / 1000); const el = document.getElementById('gmsec'); if (el) el.textContent = mmss(sec);
      const left = document.getElementById('gmleft'); if (left && sec >= v.min) left.textContent = `Long enough. Stop when you are done (it stops by itself at ${mmss(v.max)}).`;
      if (sec >= v.max || location.hash !== '#/daily') recStop(); }, 500);
  });
  App.on('gmRecSend', async () => {
    if (!R.blob) return; const slot = R.slot; R.state = 'up'; drawDaily(true);
    try {
      const data = await new Promise((ok, no) => { const fr = new FileReader(); fr.onload = () => ok(String(fr.result).split(',')[1]); fr.onerror = no; fr.readAsDataURL(R.blob); });
      const first = !D[slot].done; const r = await api('/api/train/voice', { method: 'POST', body: { slot, mime: R.blob.type, seconds: R.seconds, data } });
      URL.revokeObjectURL(R.url); R.url = ''; R.blob = null; R.state = ''; await reload(); if (first) toast(`+${r.pts} XP`); U.part = nextPart(); drawDaily();
    } catch (e) { R.state = ''; R.msg = e.message || 'The recording could not be saved. Try again.'; drawDaily(true); }
  });

  // ---------- part 7: the notebook page ----------
  function noteHtml() {
    const n = D.note; const pick = `<div class="two"><label class="pbtn"><i>${svg('camera', 22)}</i>Take a photo<input type="file" accept="image/*" capture="environment" data-ch="gmNoteFile"></label><label class="pbtn"><i>${svg('image', 22)}</i>Choose a photo<input type="file" accept="image/*" data-ch="gmNoteFile"></label></div>`;
    return `<section class="gm-part">${kick('note', 'Notebook', n.done ? `+${n.pts} XP` : `${D.points.note} XP`)}<h1>Today's notebook page</h1>
      <p class="gm-tip">Write today's notes by hand: loads, rates, what you promised to whom, what to check tomorrow. Then take a photo of the page. It stays on your profile.</p>
      <div class="gm-photo">${U.shot ? `<img src="${U.shot.url}" alt="Your photo"><button type="button" class="gm-next" data-act="gmNoteSend">Use this photo</button>${pick}`
        : n.done ? `<img src="/api/train/note/${n.id}?v=${Date.now()}" alt="Today's notebook page"><button type="button" class="gm-next" data-act="gmNext">Continue</button>${D.done ? '' : pick}` : pick}</div></section>`;
  }
  App.onChange('gmNoteFile', async (el) => { const f = el.files[0]; if (!f) return; try { U.shot = await shrink(f, 1600, false); drawDaily(true); } catch (e) { App.fail(e); } });
  App.on('gmNoteSend', async (b) => { if (!U.shot) return; b.disabled = true; b.textContent = 'Uploading…';
    try { const r = await api('/api/train/note', { method: 'POST', body: { mime: U.shot.mime, data: U.shot.data } }); const first = !D.note.done; U.shot = null; await reload(); if (first) toast(`+${r.pts} XP`); U.part = nextPart(); drawDaily(); }
    catch (e) { b.disabled = false; b.textContent = 'Use this photo'; throw e; } });

  // ---------- the end ----------
  const verdict = (s) => (s >= 90 ? 'Outstanding.' : s >= 80 ? 'Strong day.' : s >= 65 ? 'Solid. Keep going.' : s >= 50 ? 'Done. Tomorrow, sharper.' : 'Done. Read the feedback.');
  function endHtml() {
    if (U.busy) return `<section class="gm-part gm-wait"><i>${svg('clock', 28)}</i>${D.ai ? 'The coach is reading your answers…' : 'Adding up your day…'}</section>`;
    if (!D.done) return `<section class="gm-part gm-end"><div class="gm-wait" style="padding:14px 0 6px"><i>${svg('flag', 28)}</i>Every part is in.</div><button type="button" class="gm-next" data-act="gmFinish">Finish and see my score</button></section>`;
    const f = U.fin || { score: D.score, feedback: D.feedback, fresh: [] };
    return `<section class="gm-part gm-end"><div class="big">${ring(140, 8, f.score)}<b id="gmscore">${f.party ? 0 : f.score}</b><small>of 100</small></div><h1>${verdict(f.score)}</h1>
      <div class="pills">${f.xpToday ? `<span>${svg('bolt', 15)}+${f.xpToday} XP today</span>` : ''}${f.streak ? `<span class="fire">${svg('flame', 15)}${f.streak.current} day${f.streak.current === 1 ? '' : 's'} in a row</span>` : ''}</div>
      ${f.levelUp ? `<div class="gm-up"><small>New level reached</small><b>Level ${f.level.n} · ${esc(f.level.name)}</b></div>` : ''}
      ${f.fresh && f.fresh.length ? `<ul class="gm-new">${f.fresh.map((b) => `<li><i>${svg(b.icon, 22)}</i><span>New badge: ${esc(b.name)}<small>${esc(b.levelName)} · ${num(b.have)} ${esc(b.unit)}</small></span></li>`).join('')}</ul>` : ''}
      ${fbHtml(f.feedback)}
      <a class="gm-go" href="#/me" style="margin-top:16px">See my profile</a></section>`;
  }
  App.on('gmFinish', async () => {
    U.busy = true; drawDaily();
    try { const r = await api('/api/train/finish', { method: 'POST', body: {} }); await reload(); U.busy = false; U.fin = { ...r, party: true }; U.part = 'end'; drawDaily(); }
    catch (e) { U.busy = false; drawDaily(); throw e; }
  });

  // =====================================================================================================
  // Shop tickets: every truck's shop visit or problem, who opened it, who closed it, what it cost, is it paid
  // =====================================================================================================
  const KIND = { maintenance: 'Maintenance', repair: 'Repair', tires: 'Tires', inspection: 'Inspection', breakdown: 'Breakdown', damage: 'Damage', warning_light: 'Warning light', other: 'Other', oil_change: 'Oil change' };
  let TK = null;
  async function viewTickets(params) {
    const live = App.drawing(); const all = params.get('state') === 'all';
    const r = await api('/api/fleet/tickets' + (all ? '?state=all' : '')); if (!live()) return; TK = r;
    document.title = 'Shop tickets · FleetHire';
    const mineFirst = [...r.tickets].sort((a, b) => (b.status !== 'fixed') - (a.status !== 'fixed') || b.mine - a.mine);
    const money = (t) => (t.cost === null ? '' : `$${num(t.cost)} · ${t.paid ? '<span class="paid">paid</span>' : '<span class="unpaid">not paid</span>'}`);
    view.innerHTML = header('tickets') + `<main><div class="gm">${App.pageHead('Shop tickets', 'Open a ticket when a truck goes to a shop or has a problem. Close it when it is fixed, with the cost and whether the shop is paid.', '<button type="button" class="btn primary" data-act="tkNew">New ticket</button>')}
      <p><a class="gm-pill${all ? '' : ' ok'}" href="#/tickets">Open and unpaid</a> <a class="gm-pill${all ? ' ok' : ''}" href="#/tickets?state=all">Last 90 days</a></p>
      ${r.by && r.by.length ? `<div class="sheet" style="margin-bottom:14px"><table><thead><tr><th>Last 30 days</th><th class="n">Opened</th><th class="n">Closed</th><th class="n">Paid recorded</th></tr></thead><tbody>${r.by.map((p) => `<tr><th scope="row">${esc(p.name)}</th><td class="n">${p.opened}</td><td class="n">${p.closed}</td><td class="n">${p.paid}</td></tr>`).join('')}</tbody></table></div>` : ''}
      <ul class="tk-list">${mineFirst.map((t) => `<li class="tk ${t.status}"><div class="h"><a href="#/truck/${t.truckId}">Truck ${esc(t.unit)}</a><b>${esc(t.title)}</b><span class="kd">${KIND[t.kind] || 'Other'}</span>${t.mine ? '<span class="gm-pill ok">yours</span>' : ''}</div>
          <div class="a">${t.status !== 'fixed' ? `<button type="button" class="btn sm primary" data-act="tkClose" data-id="${t.id}">Close</button>` : t.cost !== null && !t.paid ? `<button type="button" class="btn sm" data-act="tkPaid" data-id="${t.id}">Mark paid</button>` : ''}</div>
          <div class="m">${[t.status === 'fixed' ? 'Closed' + (t.closedBy ? ' by ' + esc(t.closedBy) : '') : t.status === 'scheduled' ? 'Scheduled' : 'Open', t.shop ? 'at ' + esc(t.shop) : '', money(t), `opened ${esc(new Date(t.at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }))}${t.openedBy ? ' by ' + esc(t.openedBy) : ''}`].filter(Boolean).join(' · ')}${t.details ? `<br>${esc(t.details)}` : ''}</div></li>`).join('')
        || '<li class="gm-card">No tickets here. When a truck goes to a shop, open one.</li>'}</ul></div></main>`;
  }
  const shopList = () => `<datalist id="tkshops">${(TK.shops || []).map((s) => `<option value="${esc(s)}">`).join('')}</datalist>`;
  App.on('tkNew', () => {
    if (!TK.trucks.length) return toast('Add a truck first', true);
    App.dialog(`<form class="dform" id="tkf"><h2>New shop ticket</h2>
      <label class="fld">Truck<select name="truck" required>${TK.trucks.map((t) => `<option value="${t.id}">${esc(t.unit)}</option>`).join('')}</select></label>
      <label class="fld">Kind<select name="kind">${TK.kinds.filter((k) => k !== 'oil_change').map((k) => `<option value="${k}"${k === 'repair' ? ' selected' : ''}>${KIND[k]}</option>`).join('')}</select></label>
      <label class="fld">What is wrong, or what is being done<input name="title" maxlength="120" required placeholder="Like: air leak at the rear axle"></label>
      <label class="fld">Shop<input name="shop" maxlength="120" list="tkshops" placeholder="Shop name, city">${shopList()}</label>
      <label class="fld">Details<textarea name="details" maxlength="800" rows="3" placeholder="What the driver said, what the shop said, what was agreed"></textarea></label>
      <div class="dact"><button type="button" class="btn plain" data-act="closeDialog">Cancel</button><button class="btn primary">Open ticket</button></div></form>`, (d) => {
      d.querySelector('#tkf').onsubmit = async (e) => { e.preventDefault(); const f = new FormData(e.target);
        try { await api(`/api/trucks/${+f.get('truck')}/events`, { method: 'POST', body: { kind: f.get('kind'), title: f.get('title'), shop: f.get('shop'), details: f.get('details'), status: 'open' } }); d.close(); toast('Ticket opened'); App.go(location.hash); } catch (err) { App.fail(err); } };
    });
  });
  App.on('tkClose', (b) => {
    const t = TK.tickets.find((x) => x.id === +b.dataset.id); if (!t) return;
    App.dialog(`<form class="dform" id="tkc"><h2>Close: truck ${esc(t.unit)}, ${esc(t.title)}</h2>
      <label class="fld">Shop<input name="shop" maxlength="120" list="tkshops" value="${esc(t.shop || '')}">${shopList()}</label>
      <label class="fld">Cost, $<input name="cost" inputmode="decimal" value="${t.cost ?? ''}" placeholder="From the invoice"></label>
      <label class="fld">Is the shop paid?<select name="paid"><option value="">Not known yet</option><option value="yes"${t.paid ? ' selected' : ''}>Yes, paid</option><option value="no">No, not paid yet</option></select></label>
      <label class="fld">What was done<textarea name="details" maxlength="800" rows="3">${esc(t.details || '')}</textarea></label>
      <p class="hint">Check the invoice against what was agreed before you record it as paid.</p>
      <div class="dact"><button type="button" class="btn plain" data-act="closeDialog">Cancel</button><button class="btn primary">Close ticket</button></div></form>`, (d) => {
      d.querySelector('#tkc').onsubmit = async (e) => { e.preventDefault(); const f = new FormData(e.target); const cost = String(f.get('cost')).replace(/[$,\s]/g, '');
        if (cost && isNaN(+cost)) return toast('The cost is a number, like 480', true);
        try { await api('/api/truck-events/' + t.id, { method: 'PATCH', body: { status: 'fixed', shop: f.get('shop'), cost: cost === '' ? null : +cost, paid: f.get('paid') === '' ? null : f.get('paid') === 'yes', details: f.get('details') } }); d.close(); toast('Ticket closed'); App.go(location.hash); } catch (err) { App.fail(err); } };
    });
  });
  App.on('tkPaid', async (b) => { await api('/api/truck-events/' + +b.dataset.id, { method: 'PATCH', body: { paid: true } }); toast('Recorded as paid'); App.go(location.hash); });

  // =====================================================================================================
  // An admin: every dispatcher's training
  // =====================================================================================================
  async function viewTeam() {
    const live = App.drawing(); const [r, rules] = await Promise.all([api('/api/train/team'), api('/api/train/rules')]); if (!live()) return;
    document.title = 'Dispatcher training · FleetHire'; const said = []; r.people.forEach((p) => (p.said || []).forEach((v) => said.push([p, v])));
    view.innerHTML = header('training') + `<main>${App.pageHead('Dispatcher training', `Each dispatcher's daily training: about 25 minutes, seven parts. ${r.ai ? 'The AI coach marks the written answers.' : 'No AI key is set: the site marks by the answers, and the written message is self-checked.'}`, '<button type="button" class="btn primary" data-act="gmAddDisp">Add a dispatcher</button> <a class="btn" href="#/daily">Try it yourself</a>')}
      <div class="sheet"><table class="gm-team"><thead><tr><th>Dispatcher</th><th>Level</th><th class="n">XP</th><th class="n">Streak</th><th>Today</th><th class="n">This week</th><th class="n">Average, last 7</th><th class="n">Tickets opened / closed, 7 days</th><th class="n">Named by teammates, 7 days</th><th></th></tr></thead><tbody>
      ${r.people.map((p) => `<tr data-u="${p.id}"><th scope="row"><span class="who">${p.photo ? `<img src="${photoUrl(p)}" alt="">` : `<i>${esc(initials(p.name))}</i>`}<a href="#/me?user=${p.id}">${esc(p.name)}</a></span></th>
        <td>${p.level.n} · ${esc(p.level.name)}</td><td class="n">${num(p.xp)}</td><td class="n">${p.streak}<span class="mut"> (best ${p.best})</span></td>
        <td>${p.today.done ? `<span class="gm-pill ok">Done · ${p.today.score}</span>` : p.today.parts ? `<span class="gm-pill warn">${p.today.parts} of 7</span>` : '<span class="gm-pill">Not started</span>'}</td>
        <td class="n">${p.week} of 7</td><td class="n">${p.avg7 ?? '–'}</td><td class="n">${p.opened7} / ${p.closed7}</td><td class="n">${p.named7}</td><td><a class="btn sm" href="#/me?user=${p.id}">Open profile</a></td></tr>`).join('') || '<tr><td colspan="10" class="hint">No dispatcher has an account yet. Press Add a dispatcher: you give the name, an email and a password, and they sign in with them.</td></tr>'}
      </tbody></table></div><div class="gm" style="max-width:none"><h2>Today's recordings <small>what each dispatcher said</small></h2>
      ${r.stt ? '' : '<p class="gm-tip">Speech to text is not set up, so there is no text or summary yet: add OPENAI_API_KEY on Railway.</p>'}
      ${said.length ? `<ul class="gm-voices">${said.map(([p, v]) => `<li><span>${esc(p.name)}<small>${v.kind === 'improve' ? 'What I want to improve' : 'Audio note'} · ${mmss(v.seconds)}</small></span><audio controls preload="none" src="/api/train/voice/${v.id}"></audio>${saidHtml(v)}</li>`).join('')}</ul>` : '<p class="gm-tip">No recordings yet today.</p>'}
      <h2>Cases that state a company rule</h2>
      <p class="gm-tip">A dispatcher gets one of these cases only after you approve the rule as it is written here. The other ${rules.open} cases teach general habits (ask the missing question, think one step ahead, stay respectful) and state no company rule.</p>
      <ul class="gm-rules">${rules.cases.map((c) => `<li class="${c.approved ? 'ok' : ''}"><div><b>${esc(c.title)}</b><p>${esc(c.rule)}</p><span>${c.approved ? `Approved${c.by ? ' by ' + esc(c.by) : ''}: used in the training` : 'Not approved: not used in the training'}</span></div>
        <button type="button" class="btn ${c.approved ? 'plain' : 'primary'}" data-act="gmRule" data-id="${c.id}" data-on="${c.approved ? 0 : 1}">${c.approved ? 'Remove approval' : 'Approve'}</button></li>`).join('')}</ul></div></main>`;
  }
  // a dispatcher's account: name, email and a password the admin hands over
  App.on('gmAddDisp', () => App.dialog(`<form id="gmDisp" class="dform"><h2>Add a dispatcher</h2>
      <label class="fld">Name<input name="name" type="text" required maxlength="80" autocomplete="off"></label>
      <label class="fld">Email (they sign in with it)<input name="email" type="email" required autocomplete="off"></label>
      <label class="fld">Password<input name="password" type="text" minlength="10" required autocomplete="off" placeholder="At least 10 characters"></label>
      <p class="hint">Give the email and the password to the dispatcher yourself. They open this website on the phone, sign in, and land on their profile with the daily training. They can change the password after signing in.</p>
      <p class="err" id="gmDispErr" role="alert"></p><div class="drow"><button class="btn primary">Create account</button><button type="button" class="btn plain" data-act="closeDialog">Cancel</button></div></form>`, (d) => {
    d.querySelector('#gmDisp').onsubmit = async (e) => { e.preventDefault(); const b = Object.fromEntries(new FormData(e.target)); b.role = 'dispatcher';
      try { await api('/api/users', { method: 'POST', body: b }); d.close(); toast(b.name + ' can now sign in'); App.go('#/training'); App.render && App.render(); } catch (err) { d.querySelector('#gmDispErr').textContent = err.message; } };
  }));
  App.on('gmRule', async (b) => { const on = b.dataset.on === '1'; await api('/api/train/rules', { method: 'POST', body: { id: b.dataset.id, approved: on } }); toast(on ? 'Approved. Dispatchers can get this case now.' : 'Approval removed'); App.go('#/training'); });
  document.addEventListener('click', (e) => { const r = e.target.closest('table.gm-team tr[data-u]'); if (r && !e.target.closest('a')) App.go('#/me?user=' + r.dataset.u); });

  // =====================================================================================================
  // The knowledge base, built by the dispatchers (#/know)
  // =====================================================================================================
  let K = null; let KD = { answer: '', q: '', a: '', dup: null, where: '' };
  const dupHtml = (where) => (KD.dup && KD.where === where ? `<div class="gm-res no"><b>This is already in the knowledge base</b>"${esc(KD.dup.question)}"${KD.dup.by ? `, added by ${esc(KD.dup.by)}` : ''}. Add something that is not there yet: a different situation, or advice the entry does not have.</div>` : '');
  async function viewKnow() {
    const live = App.drawing(); K = await api('/api/train/kb'); if (!live()) return; document.title = 'Build the knowledge base · FleetHire'; drawKnow();
  }
  function drawKnow() {
    const k = K; const left = Math.max(0, k.dayMax - k.today);
    view.innerHTML = header('know') + `<main><div class="gm gm-run">
      <a class="back" href="#/me">← My profile</a>
      <section class="gm-part"><p class="gm-kick">Knowledge base<span>${num(k.xp)} XP earned</span></p><h1>Write down what you know</h1>
        <p class="gm-tip" style="margin:0">Every entry carries your name and helps the next dispatcher. +${k.points.add} XP when you add one${left ? ` (${left} more today)` : ' (today\'s limit is reached, you can still add)'}, +${k.points.approved} XP when an admin approves it. General know-how only: no single loads, no numbers to remember.</p></section>
      <div class="gm-trio" style="margin-top:12px"><div><b>${k.counts.added}</b><span>you wrote</span></div><div><b>${k.counts.approved}</b><span>approved</span></div><div><b>${k.counts.waiting}</b><span>waiting for approval</span></div></div>
      ${k.ask ? `<h2>A question for you <small>${k.ask.by === 'ai' ? 'asked by the AI' : 'from the site'}</small></h2>
      <section class="gm-part"><p class="gm-ask">${esc(k.ask.question)}</p>
        <textarea id="kn-answer" maxlength="1500" placeholder="How you really handle it, in 2 to 5 sentences. Say why." aria-label="Your answer">${esc(KD.answer)}</textarea>${dupHtml('ask')}
        <button type="button" class="gm-next" data-act="knAnswer">Save my answer</button><button type="button" class="gm-next ghost" data-act="knSkip">Give me another question</button></section>` : ''}
      <h2>Add your own <small>a question or a situation</small></h2>
      <section class="gm-part"><label class="fq" for="kn-q" style="margin-top:0">The question, or the situation</label>
        <textarea id="kn-q" maxlength="600" style="min-height:64px" placeholder="Like: A driver cannot find the trailer at the yard. What now?">${esc(KD.q)}</textarea>
        <label class="fq" for="kn-a">What to do, and why</label>
        <textarea id="kn-a" maxlength="1500" placeholder="The steps, in the order you do them, and the reason behind them.">${esc(KD.a)}</textarea>${dupHtml('own')}
        <p class="gm-tip" style="margin:10px 0 0">${k.ai ? 'The AI checks that it is not already there, by meaning, not only by words.' : 'The site checks that it is not already there.'}</p>
        <button type="button" class="gm-next" data-act="knAdd">Add to the knowledge base</button></section>
      <h2>Your entries <small><a href="#/kb">Read the whole knowledge base</a></small></h2>
      ${k.mine.length ? `<ul class="gm-know">${k.mine.map((x) => `<li><div class="hd"><b>${esc(x.question)}</b><span class="gm-pill ${x.state === 'use' ? 'ok' : x.state === 'wait' ? 'warn' : ''}">${x.state === 'use' ? 'Approved' : x.state === 'wait' ? 'Waiting for approval' : 'Turned off'}</span></div><p>${esc(x.answer)}</p></li>`).join('')}</ul>` : '<p class="gm-card gm-tip" style="margin:0">Nothing yet. Answer the question above: that is your first entry.</p>'}
    </div></main>`;
  }
  document.addEventListener('input', (e) => { const m = { 'kn-answer': 'answer', 'kn-q': 'q', 'kn-a': 'a' }[e.target.id]; if (m) KD[m] = e.target.value; });
  async function knSend(body, where, b) {
    b.disabled = true; const old = b.textContent; b.textContent = 'Checking that it is new…';
    try { const r = await api('/api/train/kb', { method: 'POST', body }); KD = where === 'ask' ? { ...KD, answer: '', dup: null } : { ...KD, q: '', a: '', dup: null };
      toast(r.xp ? `Saved. +${r.xp} XP` : 'Saved'); K = await api('/api/train/kb'); drawKnow(); }
    catch (e) { b.disabled = false; b.textContent = old;
      if (e.status === 409 && e.data && e.data.duplicate) { KD.dup = e.data.duplicate; KD.where = where; const y = window.scrollY; drawKnow(); window.scrollTo(0, y); return; }
      toast(e.message || 'Could not save', true); }
  }
  App.on('knAnswer', (b) => { const v = (document.getElementById('kn-answer').value || '').trim(); if (v.length < 40) return toast('Write a fuller answer: what you do, and why', true); return knSend({ askId: K.ask.id, answer: v }, 'ask', b); });
  App.on('knAdd', (b) => { const qv = (document.getElementById('kn-q').value || '').trim(), av = (document.getElementById('kn-a').value || '').trim();
    if (qv.length < 12) return toast('Write the question or the situation in a full sentence', true); if (av.length < 40) return toast('Write a fuller answer: what to do, and why', true); return knSend({ question: qv, answer: av }, 'own', b); });
  App.on('knSkip', async (b) => { b.disabled = true; const r = await api('/api/train/kb/skip', { method: 'POST', body: {} }); K.ask = r.ask; KD.answer = ''; KD.dup = null; drawKnow(); });
  App.route(/^#\/know$/, viewKnow);
  App.route(/^#\/me$/, viewMe);
  App.route(/^#\/daily$/, viewDaily);
  App.route(/^#\/tickets$/, viewTickets);
  App.route(/^#\/training$/, viewTeam);
})();
