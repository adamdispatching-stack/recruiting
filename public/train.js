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
  // how light a photo is, and how much it changes across the picture: a covered lens is black, a blank wall is flat
  function lookOf(url) {
    return new Promise((ok) => { const img = new Image(); img.onerror = () => ok(null);
      img.onload = () => { const c = document.createElement('canvas'); c.width = 64; c.height = 64; const g = c.getContext('2d'); g.drawImage(img, 0, 0, 64, 64);
        const d = g.getImageData(0, 0, 64, 64).data; let sum = 0, sq = 0; const n = d.length / 4;
        for (let i = 0; i < d.length; i += 4) { const y = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]; sum += y; sq += y * y; }
        const mean = sum / n; ok({ mean: Math.round(mean), spread: Math.round(Math.sqrt(Math.max(0, sq / n - mean * mean))) }); };
      img.src = url; });
  }
  const NOTE_DARK = 35, NOTE_FLAT = 8; // the same limits as on the server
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
  // badges that have their own pictures: public/img/badges/<id>-<level 1 to 5>.webp (made with tools/badge-art.py)
  const ART = new Set(['d_streak', 'd_sessions', 'd_perfect', 'd_eye', 'd_ask', 'd_why', 'd_voice', 'd_reflect', 'd_notes', 'd_opened', 'd_closed', 'd_paid', 'd_mem', 'd_updates', 'd_kudos', 'd_kb']);
  const RARE_ART = new Set(['early', 'owl', 'heart', 'comeback', 'sharp', 'duelist', 'teacher', 'magnet']);
  const artSrc = (id, lv) => `/img/badges/${id}-${lv}.webp`;
  // the drawn pictures (public/img/art): level emblems, the parts of the day, coin, flame, medals, shop
  const pic = (name, size, cls) => `<img${cls ? ` class="${cls}"` : ''} src="/img/art/${name}.webp" alt="" width="${size}" height="${size}" loading="lazy">`;
  const lvlPic = (n, size, cls) => pic('level-' + Math.max(1, Math.min(10, n)), size, cls);
  const PART_ART = { eye: 'attention', mem: 'memory', case: 'case', reflect: 'reflect', voice: 'voice', grow: 'why', note: 'reply' };
  // a reward's picture, from the words in its name
  const rewardPic = (name) => { const t = String(name || '').toLowerCase(); const hit = [['giftcard', /gift|card|voucher|certificate/], ['coffee', /coffee|tea|drink/], ['lunch', /lunch|dinner|pizza|food|meal|burger/], ['dayoff', /day off|days off|vacation|holiday|later start|late start|leave early|weekend/], ['headphones', /headphone|headset|earbud|airpod/], ['cash', /bonus|cash|money|\$|usd/], ['mystery', /mystery|surprise|secret/]].find((x) => x[1].test(t)); return pic('shop-' + (hit ? hit[0] : 'giftcard'), 48); };
  function badgeCard(b) {
    const prev = b.level ? b.need[b.level - 1] : 0; const pc = b.next ? Math.max(3, Math.min(100, ((b.have - prev) / (b.next - prev)) * 100)) : 100;
    return `<li class="gm-b t${b.level}${ART.has(b.id) ? ' art' : ''}">${ART.has(b.id) ? `<button type="button" class="med pic${b.level ? '' : ' off'}" data-act="gmArt" data-id="${esc(b.id)}" aria-label="See the five levels of ${esc(b.name)}"><img src="${artSrc(b.id, b.level || 1)}" alt="" loading="lazy" width="64" height="64"></button>` : `<span class="med">${svg(b.icon, 22)}</span>`}<div><div class="hd"><b>${esc(b.name)}</b><span class="lvn">${b.level ? TIER[b.level] : 'Locked'}</span></div>
      <p>${esc(b.what)}</p>
      <ol class="gm-lv" aria-label="Levels">${b.need.map((n, i) => `<li class="${i < b.level ? 'on t' + (i + 1) : i === b.level ? 'nxt' : ''}"><b>${num(n)}</b><span>${esc(TIER[i + 1])}</span></li>`).join('')}</ol>
      <div class="pbar"><i data-w="${pc.toFixed(0)}" style="width:0"></i></div><span class="nx">${b.next ? `${num(b.have)} of ${num(b.next)} ${esc(b.unit)} for ${esc(b.nextName)}` : `${num(b.have)} ${esc(b.unit)} · top level`}</span></div></li>`;
  }
  // the badges group by group: the group, its types, and each type's five levels
  function badgeGroups(r) {
    return (r.badgeGroups || []).map((g) => { const list = r.badges.filter((b) => b.group === g.id); if (!list.length) return '';
      const got = list.reduce((a, b) => a + b.level, 0);
      return `<section class="gm-bg"><header role="button" tabindex="0" aria-expanded="false" data-act="gmGrp"><div><b>${esc(g.name)}</b><span>${esc(g.what)}</span></div><small>${got} of ${list.length * 5} levels</small><i aria-hidden="true"></i></header><ul class="gm-badges">${list.map(badgeCard).join('')}</ul></section>`; }).join('');
  }
  // ---------- the feedback box: what is new on top, with "I read it", and what was read before folded away ----------
  const FB_NAME = { coach: 'Coach feedback', grow: 'The coach\'s answer to what you want to improve', review: 'From your manager\'s review' };
  function fbItem(it, self) {
    const body = it.kind === 'coach' ? fbHtml(it.feedback)
      : it.kind === 'grow' ? `${it.said ? `<div class="gm-mine"><b>${self ? 'You said' : 'What was said'}</b>${esc(it.said)}</div>` : ''}<div class="gm-fb"><div class="t"><span><b>The coach's answer</b>${esc(it.coach.advice)}</span></div>${(it.coach.steps || []).map((x) => `<div class="n"><span><b>Try this</b>${esc(x)}</span></div>`).join('')}</div>`
      : `<div class="gm-fb">${it.review.strengths.map((x) => `<div class="g"><span><b>You do well</b>${esc(x)}</span></div>`).join('')}${it.review.improve.map((x) => `<div class="f"><span><b>Work on</b>${esc(x)}</span></div>`).join('')}${it.review.goal ? `<div class="n"><span><b>Goal</b>${esc(it.review.goal)}</span></div>` : ''}${it.review.tip ? `<div class="t"><span><b>Tip</b>${esc(it.review.tip)}</span></div>` : ''}</div>`;
    const when = `${esc(dayText(it.day))}${it.kind === 'coach' && it.score !== null && it.score !== undefined ? ` · ${it.score} of 100` : ''}`;
    const mark = it.readAt ? `<span class="gm-pill ok">Read ${esc(new Date(it.readAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }))}</span>` : it.fresh ? '<span class="gm-pill new">New</span>' : '<span class="gm-pill">Not marked as read</span>';
    return `<article class="gm-fbi${it.fresh ? ' fresh' : ''}" data-fb="${esc(it.kind)}|${esc(it.ref)}"><header><b>${FB_NAME[it.kind]}</b><small>${when}</small>${mark}</header>${body}
      ${self && !it.readAt ? `<button type="button" class="btn ${it.fresh ? 'primary' : 'plain'} sm" data-act="gmFbRead" data-kind="${esc(it.kind)}" data-ref="${esc(it.ref)}">I read it and understand</button>` : ''}</article>`;
  }
  function fbBox(r) {
    const fb = r.feedback; if (!fb || !fb.items.length) return '';
    const fresh = fb.items.filter((x) => x.fresh), old = fb.items.filter((x) => !x.fresh);
    return `<section class="gm-fbbox" id="gmFb"><h2>${r.self ? 'Your feedback' : 'Feedback'} <small>${fresh.length ? `${fresh.length} new` : r.self ? 'nothing new' : 'all read or older'}</small>${r.self && fresh.length > 1 ? '<button type="button" class="linkbtn" data-act="gmFbAll">Mark all as read</button>' : ''}</h2>
      ${fresh.map((x) => fbItem(x, r.self)).join('')}
      ${old.length ? `<details class="gm-past"${fresh.length ? '' : ''}><summary>${fresh.length ? 'Earlier feedback' : 'Earlier feedback'} <small>${old.length}</small></summary>${old.map((x) => fbItem(x, r.self)).join('')}</details>` : ''}</section>`;
  }
  App.on('gmFbRead', async (b) => { b.disabled = true; try { await api('/api/train/feedback/read', { method: 'POST', body: { kind: b.dataset.kind, ref: b.dataset.ref } }); toast('Marked as read'); nudgeAt = 0; App.render(); } catch (e) { b.disabled = false; App.fail(e); } });
  App.on('gmFbAll', async (b) => { b.disabled = true; try { await api('/api/train/feedback/read', { method: 'POST', body: { all: true } }); toast('All marked as read'); nudgeAt = 0; App.render(); } catch (e) { b.disabled = false; App.fail(e); } });

  async function viewMe(params) {
    const live = App.drawing(); const who = params.get('user');
    const r = await api('/api/train/me' + (who ? '?user=' + encodeURIComponent(who) : '')); if (!live()) return;
    if (r.mate) { P = r; return drawMate(r); }
    const board = r.self ? await api('/api/train/board').catch(() => null) : null; if (!live()) return;
    const duel = r.self && S.me.role === 'dispatcher' ? await api('/api/train/duel').catch(() => null) : null; if (!live()) return;
    P = r; const L = r.level, st = r.streak, d = r.day; const admin = S.me.role === 'admin';
    document.title = (r.self ? 'My profile' : r.person.name) + ' · FleetHire';
    const partsDone = PARTS.filter(([k]) => d.parts[k]).length; const pu = photoUrl(r.person);

    const badges = [...r.badges].sort((a, b) => b.level - a.level);
    const nextPart = PARTS.find(([k]) => !d.parts[k]) || [];
    const today = d.done
      ? `<section class="gm-today"><div class="gm-donebox"><div class="gm-ring">${ring(64, 5, d.score)}<b>${d.score}</b></div><div><div class="tt"><b>Today's training is complete</b></div><p>${r.self ? `+${r.xp.today} XP today. Come back tomorrow to keep the streak.` : `${r.xp.today} XP today.`}</p></div>${pic('empty-training-done', 76, 'gm-donepic')}</div></section>`
      : `<section class="gm-today todo"><div class="tt"><b>Today's training</b><span>${partsDone} of ${PARTS.length} · about 25 min</span></div>
          <ul class="gm-parts">${PARTS.map(([k, ic, name]) => `<li class="art ${d.parts[k] ? 'ok' : k === nextPart[0] ? 'nx' : ''}"><i>${pic('part-' + PART_ART[k], 40)}${d.parts[k] ? `<u>${svg('tick', 11)}</u>` : ''}</i><span>${name}</span></li>`).join('')}</ul>
          ${nextPart[0] ? `<p class="gm-nextp">Next: <b>${nextPart[2]}</b></p>` : ''}
          ${st.atStake ? `<p class="gm-warn">${svg('clock', 15)}<span>${r.self ? 'Your' : 'The'} ${st.current}-day streak ends tonight unless today is finished.</span></p>` : ''}
          ${r.self ? `<a class="gm-go" href="#/daily">${partsDone ? 'Continue' : 'Start'}<small>up to +100 XP</small></a>` : ''}</section>`;
    // beside the page on a wide screen, under Today on a phone: the reward shop and the leaderboard
    const bRow = (p) => `<li class="${p.me ? 'me' : ''}"><span class="rk">${p.rank}</span><span class="av">${p.photo ? `<img src="${photoUrl(p)}" alt="">` : esc(initials(p.name))}</span><span class="nm"><b>${p.me ? esc(p.name) + ' (you)' : `<a href="#/me?user=${p.id}">${esc(p.name)}</a>`}</b><small>Level ${p.level} · ${esc(p.levelName)}${p.streak ? ` · ${p.streak}-day streak` : ''}${p.today ? ' · done today' : ''}</small></span><span class="xp">${num(p.week)}<small>XP</small></span></li>`;
    const bPod = (p) => p ? `<${p.me ? 'div' : `a href="#/me?user=${p.id}"`} class="p${p.rank}${p.me ? ' me' : ''}"><span class="av">${p.photo ? `<img src="${photoUrl(p)}" alt="">` : esc(initials(p.name))}<i>${p.rank}</i></span><b>${esc(firstName(p.name))}${p.me ? ' (you)' : ''}</b><small>${num(p.week)} XP</small><u aria-hidden="true"></u></${p.me ? 'div' : 'a'}>` : '';
    const bTop = board && board.people.length >= 3 ? board.people.slice(0, 3) : []; const bRest = board ? board.people.slice(bTop.length) : [];
    const boardHtml = board && board.people.length > 1 ? `<h2>Leaderboard <small>XP in the last 7 days</small></h2>${board.best ? `<div class="gm-best"><i aria-hidden="true">★</i><span><b>Dispatcher of the week: ${esc(board.best.name)}${board.best.me ? ' (you)' : ''}</b><small>${esc(board.best.why)}</small></span></div>` : ''}<div class="gm-board gm-lb">${bTop.length ? `<div class="gm-pod">${bPod(bTop[1])}${bPod(bTop[0])}${bPod(bTop[2])}</div>` : ''}${bRest.length ? `<ol class="gm-rest${bRest.length > 4 ? ' short' : ''}">${bRest.map(bRow).join('')}</ol>` : ''}</div>${bRest.length > 4 ? `<button type="button" class="gm-all" data-act="gmBoardAll">Show all ${board.people.length}</button>` : ''}` : '';
    const side = (r.self && S.me.role === 'dispatcher' ? `<a class="gm-duel gm-shopc" href="#/shop"><i aria-hidden="true"></i><span><b>Reward shop</b><small>${num(r.coins)} XP to spend on real rewards</small></span></a>` : '') + boardHtml;
    view.innerHTML = header(r.self ? 'me' : 'training') + `<main><div class="gm${side ? ' gm-wide' : ''}" data-tab="${homeTab}">
      ${!r.self && admin ? '<a class="back" href="#/training">← Dispatcher training</a>' + ((id, on) => `<nav class="teamtabs ptabs" aria-label="This dispatcher"><a href="#/me?user=${id}" class="${on === 'train' ? 'on' : ''}" ${on === 'train' ? 'aria-current="page"' : ''}>Training</a><a href="#/team/${id}" class="${on === 'work' ? 'on' : ''}" ${on === 'work' ? 'aria-current="page"' : ''}>Activity and access</a></nav>`)(r.person.id, 'train') : ''}
      <section class="gm-hero">${r.self && S.me.role === 'dispatcher' ? `<a class="gm-coins" href="#/shop" aria-label="${num(r.coins)} XP to spend in the reward shop"><i></i>${num(r.coins)} <small>to spend</small></a>` : ''}${r.self ? '<button type="button" class="gm-share" data-act="gmShare">' + svg('share', 14) + 'Share</button>' : ''}
        <div class="gm-top"><button type="button" class="gm-ava" data-act="gmPhoto" ${r.self ? 'aria-label="Change your photo"' : 'disabled'}>${ring(84, 3, L.next ? L.pct : 100)}
            <span class="pic">${pu ? `<img src="${pu}" alt="">` : esc(initials(r.person.name))}</span><span class="lv" title="Level ${L.n}">${L.n}</span>${r.self ? '<span class="cam" aria-hidden="true">' + svg('camera', 13) + '</span>' : ''}</button>
          <div class="gm-id"><h1>${esc(r.person.name)}</h1><span class="gm-rank">Level ${L.n} · ${esc(L.name)}</span></div>${lvlPic(L.n, 64, 'gm-emb')}</div>
        <div class="gm-xp"><div class="gm-xpbar"><i data-w="${L.next ? Math.max(2, L.pct) : 100}"></i></div>
          <div class="gm-xpt"><span><b>${num(r.xp.total)}</b> XP</span><span>${L.next ? `${num(L.next - r.xp.total)} XP to ${esc(L.nextName)}` : 'Top level'}</span></div></div>
        <div class="gm-nums"><div class="gm-num ${st.current ? 'fire' : 'cold'}"><b>${pic(st.current ? 'streak-flame' : 'streak-frozen', 24, 'gm-fl')}${st.current}</b><span>day streak</span></div>
          <div class="gm-num"><b>${num(r.xp.week)}</b><span>XP this week</span></div><div class="gm-num"><b>${r.earned}<small> / ${r.total}</small></b><span>badge levels</span></div></div>
      </section>
      <div class="gm-seg" role="tablist" aria-label="Sections">${[['today', 'Today'], ['progress', 'Progress'], ['badges', 'Badges'], ['more', 'Activity']].map(([k, t]) => `<button type="button" role="tab" data-act="gmTab" data-tab="${k}" aria-selected="${homeTab === k}">${t}</button>`).join('')}</div>
      <div class="gm-pane" data-pane="today">
      ${r.self ? '<p class="gm-live" id="gmLive" hidden></p>' : ''}
      ${r.self && !r.xp.total && !d.done ? `<section class="gm-card gm-welcome">${pic('moment-welcome', 92)}<div><b>Welcome, ${esc(firstName(r.person.name))}</b><p>Your first training takes about 25 minutes: seven short parts, up to 100 XP. Do it every working day and your level, badges and rewards grow from there.</p></div></section>` : ''}
      ${r.story ? `<a class="gm-duel gm-storyc art" href="#/story"><i>${pic('moment-month', 46)}</i><span><b>Your ${esc(monthName(r.story.month))} is ready</b><small>Your month in a few screens</small></span></a>` : ''}
      ${today}
      ${fbBox(r)}
      ${duel && duel.duel ? `<a class="gm-duel${duel.duel.mine ? '' : ' todo'}" href="#/duel"><i class="sw">VS</i><span><b>This week's duel with ${esc(firstName(duel.duel.with.name))}</b><small>${duelLine(duel)}</small></span></a>` : ''}
      ${r.skillWeek ? `<section class="gm-focusw"><div class="tt"><b>This week's focus: ${esc(r.skillWeek.name)}</b><span>+${r.skillWeek.xp} XP</span></div>
        <div class="gm-fbars"><div><span>Last 30 days</span><i><u data-w="${r.skillWeek.before}"></u></i><b>${r.skillWeek.before}%</b></div><div><span>This week</span><i><u class="now" data-w="${r.skillWeek.now ?? 0}"></u></i><b>${r.skillWeek.now === null ? '–' : r.skillWeek.now + '%'}</b></div></div>
        <p>Reach ${r.skillWeek.goal}% in at least ${r.skillWeek.needDays} trainings this week (${r.skillWeek.days} done so far). ${esc(r.skillWeek.tip)}</p></section>` : ''}
      ${r.replay && r.replay.waiting ? `<p class="gm-back">${svg('clock', 15)}<span>${r.replay.waiting} case${r.replay.waiting === 1 ? '' : 's'} you missed will come back${r.replay.next ? ', the next on ' + esc(dayText(r.replay.next, { month: 'short', day: 'numeric' })) : ''}. Get it right then and it is off the list (+10 XP).</span></p>` : ''}
      ${r.lookBack ? `<section class="gm-then"><p class="k">A month ago you said you wanted to improve</p><blockquote>${esc(r.lookBack.said)}</blockquote>
        ${r.lookBack.then !== null ? `<p class="n">Your average then <b>${r.lookBack.then}</b>, now <b class="${r.lookBack.now >= r.lookBack.then ? 'up' : ''}">${r.lookBack.now}</b>${r.lookBack.skill ? `. ${esc(r.lookBack.skill.name)} went from ${r.lookBack.skill.from}% to ${r.lookBack.skill.to}%` : ''}.</p>` : ''}<small>${esc(dayText(r.lookBack.day))}</small></section>` : ''}
      ${r.self ? installHtml() : ''}
      </div>
      ${side ? `<aside class="gm-side">${side}</aside>` : ''}
      <div class="gm-pane" data-pane="progress">
      <h2>Last 14 days <small>best streak ${st.best}</small></h2>
      <ul class="gm-days">${[...Array.from({ length: 14 - st.days.length }, () => ({ s: 'skip', d: '' })), ...st.days].map((x) => `<li class="${x.s}" title="${x.d ? esc(dayText(x.d)) : ''}"><i></i>${x.d ? new Date(x.d + 'T12:00:00Z').getUTCDate() : '&nbsp;'}</li>`).join('')}</ul>
      <ul class="gm-leg"><li><i class="done"></i>Done</li><li><i class="miss"></i>Missed</li><li><i class="frozen"></i>Forgiven (one working day a week)</li><li><i class="saved"></i>Saved day</li><li><i class="skip"></i>Day off</li></ul>
      ${r.self && st.saved !== undefined ? `<p class="gm-save"><b>${st.saved}</b> saved day${st.saved === 1 ? '' : 's'} (3 at most). ${st.saved < 3 ? `You earn one for every 7 trainings in a row: ${st.toSave} to go.` : 'A saved day covers a missed day, so the streak goes on.'}</p>` : ''}
      </div>
      <div class="gm-pane" data-pane="badges">
      ${secretsHtml(r.secrets, r.self)}
      <h2>Badges <small>${r.earned} of ${r.total} levels</small></h2>
      ${badgeGroups(r)}
      </div>
      <div class="gm-pane" data-pane="progress">
      </div>
      <div class="gm-pane" data-pane="more">
      ${!(r.kudos && r.kudos.recent.length) && !(r.voices && r.voices.length) && !r.notes.length ? `<div class="gm-card gm-nothing">${pic('empty-no-activity', 120)}<b>Nothing here yet</b><p>Thanks from teammates, your recordings and your notebook pages show up here.</p></div>` : ''}
      ${r.kudos && r.kudos.recent.length ? `<h2>Recognition <small>named by teammates ${r.kudos.count} time${r.kudos.count === 1 ? '' : 's'}</small></h2><ul class="gm-kudos">${r.kudos.recent.map((k) => `<li><p>${esc(k.text)}</p><span>${esc(k.from)} · ${esc(dayText(k.day, { month: 'short', day: 'numeric' }))}</span></li>`).join('')}</ul>` : ''}
      ${r.voices && r.voices.length ? `<h2>Recordings <small>the audio note, and what to improve</small></h2><ul class="gm-voices">${r.voices.map((v) => `<li><span>${esc(dayText(v.day))}<small>${v.kind === 'improve' ? 'What I want to improve' : 'Audio note'} · ${mmss(v.seconds)}</small></span>${player(v)}${saidHtml(v)}</li>`).join('')}</ul>` : ''}
      <h2>Knowledge base <small>built by the team</small></h2>
      <div class="gm-trio"><a href="#/know"><b>${r.kb.added}</b><span>entries you wrote</span></a><a href="#/know"><b>${r.kb.approved}</b><span>approved</span></a><a href="#/know"><b>${num(r.kb.xp)}</b><span>XP from them</span></a></div>
      ${r.self ? `<a class="gm-go alt" href="#/know" style="margin-top:10px">Add what you know<small>+10 XP each</small></a>` : ''}</div>
      ${r.self ? `<a class="gm-fab" href="#/know" aria-label="Add what you know to the knowledge base, 10 XP each"><i>+10</i><span>Add what you know<small>XP for every entry</small></span></a>` : ''}
      <div class="gm-pane" data-pane="more">
      <h2>Shop tickets <small>last 7 days</small></h2>
      <div class="gm-trio"><a href="#/tickets"><b>${r.tickets.opened7}</b><span>opened</span></a><a href="#/tickets"><b>${r.tickets.closed7}</b><span>closed</span></a><a href="#/tickets"><b>${r.tickets.open}</b><span>still open</span></a></div>
      </div>
      <div class="gm-pane" data-pane="progress">
      ${r.skills ? `<h2>Game levels <small>they go up as you get them right</small></h2><div class="gm-skl">${[['eye', 'Attention'], ['mem', 'Memory']].map(([k, n]) => { const x = r.skills[k]; return `<div><b>${n}</b><span class="gm-dots" aria-label="Level ${x.level} of 5">${[1, 2, 3, 4, 5].map((i) => `<i class="${i <= x.level ? 'on' : ''}"></i>`).join('')}</span><small>Level ${x.level} of 5${x.toNext ? ` · ${x.toNext} more right at the first try for level ${x.level + 1}` : ' · the top level'}</small></div>`; }).join('')}</div>` : ''}
      <h2>Numbers</h2>
      <div class="gm-trio"><div><b>${r.stats.sessions}</b><span>trainings done</span></div><div><b>${r.stats.avg7 ?? '–'}</b><span>average, last 7</span></div><div><b>${r.stats.perfect}</b><span>scores of 90+</span></div></div>
      </div>
      <div class="gm-pane" data-pane="more">
      ${r.notes.length ? `<h2>Notebook <small>your pages</small></h2><ul class="gm-notes">${r.notes.map((n) => `<li><button type="button" data-act="gmNote" data-id="${n.id}" data-day="${n.day}"><img src="/api/train/note/${n.id}" alt="Notebook page, ${esc(dayText(n.day))}" loading="lazy"><span>${esc(dayText(n.day, { month: 'short', day: 'numeric' }))}</span></button></li>`).join('')}</ul>` : ''}
      </div>
      <div class="gm-pane" data-pane="progress">
      ${r.history.some((h) => h.done) ? `<h2>Past trainings</h2><ul class="gm-hist">${r.history.filter((h) => h.done).map((h) => `<li><button type="button" data-act="gmDay" data-day="${h.day}"><span>${esc(dayText(h.day))}</span><span class="sc${h.score >= 80 ? '' : h.score >= 60 ? ' mid' : ' low'}">${h.score}</span><span aria-hidden="true">›</span></button></li>`).join('')}</ul>` : ''}
      <h2>Levels</h2>
      ${L.next ? `<div class="gm-nextlv">${pic('moment-levelup', 64)}<div><b>${num(L.next - r.xp.total)} XP to ${esc(L.nextName)}</b><small>Level ${L.n + 1} starts at ${num(L.next)} XP. You have ${num(r.xp.total)}.</small></div></div>` : ''}<ol class="gm-lvls">${r.levels.map((l) => `<li class="art ${l.n < L.n ? 'got' : l.n === L.n ? 'now' : ''}">${lvlPic(l.n, 56)}<b>${l.n}. ${esc(l.name)}</b>${num(l.at)} XP</li>`).join('')}</ol>
      </div>
      <input type="file" id="gmfile" accept="image/*" hidden>
    </div></main>`;
    fill();
    const cur = document.querySelector('.gm-lvls .now'); if (cur) cur.parentNode.scrollLeft = cur.offsetLeft - 60;
    if (r.self) { levelCheck(r); liveLine(); }
    document.getElementById('gmfile').onchange = async (e) => {
      const f = e.target.files[0]; if (!f) return;
      try { const p = await shrink(f, 400, true); await api('/api/train/photo', { method: 'POST', body: { mime: p.mime, data: p.data } }); toast('Photo saved'); viewMe(params); } catch (err) { App.fail(err); }
    };
  }
  // a teammate's profile, as another dispatcher sees it: the level, the badges, the thanks, the approved knowledge
  const firstName = (n) => String(n || '').split(' ')[0];
  function drawMate(r) {
    const L = r.level; const pu = photoUrl(r.person); const fn = esc(firstName(r.person.name)); document.title = r.person.name + ' · FleetHire';
    view.innerHTML = header('me') + `<main><div class="gm gm-mate" data-tab="today">
      <a class="back" href="#/me">← My profile</a>
      <section class="gm-hero"><div class="gm-top"><button type="button" class="gm-ava" disabled>${ring(84, 3, L.next ? L.pct : 100)}
            <span class="pic">${pu ? `<img src="${pu}" alt="">` : esc(initials(r.person.name))}</span><span class="lv" title="Level ${L.n}">${L.n}</span></button>
          <div class="gm-id"><h1>${esc(r.person.name)}</h1><span class="gm-rank">Level ${L.n} · ${esc(L.name)}</span></div>${lvlPic(L.n, 64, 'gm-emb')}</div>
        <div class="gm-nums"><div class="gm-num ${r.streak.current ? 'fire' : 'cold'}"><b>${r.streak.current ? svg('flame', 18) : ''}${r.streak.current}</b><span>day streak</span></div>
          <div class="gm-num"><b>${num(r.xp.week)}</b><span>XP this week</span></div><div class="gm-num"><b>${r.earned}<small> / ${r.total}</small></b><span>badge levels</span></div></div>
      </section>
      <div class="gm-thank">${r.thanks.given ? `<p class="gm-tip">You thanked ${fn} today. It is on this page with your name.</p>`
        : r.thanks.left ? `<button type="button" class="gm-go" data-act="gmThank">Say thanks to ${fn}<small>+${r.thanks.xp} XP for ${fn}</small></button>`
        : `<p class="gm-tip">You thanked ${r.thanks.dayMax} teammates today. More tomorrow.</p>`}</div>
      <div class="gm-seg three" role="tablist" aria-label="Sections">${[['today', 'Thanks'], ['badges', 'Badges'], ['more', 'Knowledge']].map(([k, t], i) => `<button type="button" role="tab" data-act="gmTab" data-tab="${k}" aria-selected="${!i}">${t}</button>`).join('')}</div>
      <div class="gm-pane" data-pane="today">
      <h2>Thanks and recognition <small>${r.kudos.count} time${r.kudos.count === 1 ? '' : 's'}</small></h2>
      ${r.kudos.recent.length ? `<ul class="gm-kudos">${r.kudos.recent.map((k) => `<li><p>${esc(k.text)}</p><span>${esc(k.from)} · ${esc(dayText(k.day, { month: 'short', day: 'numeric' }))}</span></li>`).join('')}</ul>` : `<p class="gm-card gm-tip" style="margin:0">Nobody has thanked ${fn} yet. Be the first.</p>`}
      </div><div class="gm-pane" data-pane="badges">
      ${secretsHtml(r.secrets, false)}
      <h2>Badges <small>${r.earned} of ${r.total} levels</small></h2>
      ${badgeGroups(r)}
      </div><div class="gm-pane" data-pane="more">
      <h2>Knowledge ${fn} wrote <small>${r.kb.approved} approved</small></h2>
      ${r.kb.entries.length ? `<ul class="gm-know">${r.kb.entries.map((x) => `<li><div class="hd"><b>${esc(x.question)}</b></div><p>${esc(x.answer)}</p></li>`).join('')}</ul>` : `<div class="gm-card gm-nothing">${pic('empty-knowledge', 110)}<b>No approved entry yet</b></div>`}
      </div>
    </div></main>`;
    fill();
  }
  App.on('gmThank', () => { if (!P || !P.mate) return;
    App.dialog(`<form class="dform" id="gmThankF"><h2>Thank ${esc(P.person.name)}</h2><label class="fld">What did they do?<textarea name="text" maxlength="300" rows="4" required placeholder="Like: covered my load at night so the driver was not left waiting"></textarea></label>
      <p class="hint">It shows on their profile with your name, and they get +${P.thanks.xp} XP.</p><div class="drow"><button class="btn primary">Send thanks</button><button type="button" class="btn plain" data-act="closeDialog">Cancel</button></div></form>`); });
  const shut = () => { const d = document.getElementById('dlg'); if (d && d.open) d.close(); };
  document.addEventListener('submit', async (e) => {
    const f = e.target; if (!f || !['gmThankF', 'knNoteF', 'knEditF'].includes(f.id)) return; e.preventDefault(); const b = f.querySelector('button.primary'); if (b) b.disabled = true;
    try {
      if (f.id === 'gmThankF') { await api('/api/train/thanks', { method: 'POST', body: { to: P.person.id, text: f.text.value } }); shut(); toast('Thanks sent'); return App.render(); }
      if (f.id === 'knNoteF') { await api('/api/train/kb/' + f.dataset.id + '/comment', { method: 'POST', body: { text: f.text.value } }); shut(); toast('Comment added'); }
      if (f.id === 'knEditF') { const r = await api('/api/train/kb/' + f.dataset.id + '/edit', { method: 'POST', body: { answer: f.text.value } }); shut(); toast(r.cleared ? 'Saved. The approvals start again, because the text changed.' : 'Saved'); }
      const y = window.scrollY; K = await api('/api/train/kb'); drawKnow(); window.scrollTo(0, y);
    } catch (err) { if (b) b.disabled = false; toast(err.message || 'Could not save', true); }
  });

  // =====================================================================================================
  // The weekly duel (#/duel): one case for two dispatchers; each sees the other's answer after sending his own
  // =====================================================================================================
  const duelLine = (D) => { const d = D.duel, fn = esc(firstName(d.with.name)); return !d.mine ? `One case, two answers. Write yours: +${D.xp} XP` : d.theirs ? (d.result ? (d.result.state === 'won' ? `You won. +${d.result.xp} XP. Read why` : d.result.state === 'draw' ? `A draw. Read why` : `${fn} won this one. Read why`) : `Both answered. Read how ${fn} handled it`) : `Your answer is in. Waiting for ${fn}`; };
  // what the AI decided: who answered better, why, and one tip for my answer
  const duelResult = (d) => { const x = d.result; if (!x) return d.judging ? `<div class="gm-res info gm-judge">${pic('duel-draw', 44)}<span><b>The coach is reading both answers</b>The stronger one gets more XP. You get a notice.</span></div>` : '';
    const fn = esc(firstName(d.with.name)); const head = x.state === 'won' ? `You won this duel. +${x.xp} XP` : x.state === 'draw' ? `A draw. +${x.xp} XP each` : `${fn} won this duel`;
    return `<div class="gm-verdict ${x.state}">${pic(x.state === 'won' ? 'duel-win' : x.state === 'draw' ? 'duel-draw' : 'duel-swords', 64)}<div><b>${head}</b><p>${esc(x.why)}</p><div class="sc"><span>Your answer <b>${x.myScore} of 5</b></span><span>${fn}'s answer <b>${x.theirScore} of 5</b></span></div>${x.tip ? `<p class="how"><b>To make yours stronger</b>${esc(x.tip)}</p>` : ''}</div></div>`; };
  const duelBody = (d) => `${duelResult(d)}<div class="gm-mine"><b>Your answer</b>${esc(d.mine)}</div><div class="gm-mine gm-their"><b>${esc(d.with.name)}'s answer</b>${esc(d.theirs)}</div>${d.best ? `<div class="gm-res ok"><b>What the case teaches</b>${esc(d.best.move)} ${esc(d.best.note)}</div>` : ''}`;
  async function viewDuel() {
    const live = App.drawing(); const r = await api('/api/train/duel'); if (!live()) return; document.title = 'Weekly duel · FleetHire'; const d = r.duel; const fn = d ? esc(firstName(d.with.name)) : '';
    view.innerHTML = header('duel') + `<main><div class="gm gm-run">
      <a class="back" href="#/me">← My profile</a>
      <section class="gm-part gm-vsb"><p class="gm-kick">Weekly duel<span>+${r.xp} XP</span></p>${d ? `<div class="vs" aria-hidden="true"><span>${esc(initials(S.me.name || 'You'))}</span><i class="${d.result ? (d.result.state === 'won' ? 'both' : d.result.state === 'draw' ? 'wait' : '') : d.theirs ? (r.judge ? 'wait' : 'both') : d.mine ? 'wait' : ''}">VS</i><span>${esc(initials(d.with.name))}</span></div>` : ''}<h1>${d ? `You and ${esc(d.with.name)}` : 'No duel this week'}</h1>
        <p class="gm-tip" style="margin:0">${d ? 'The same case for both of you. You see the other answer after you send yours. ' + (r.judge || d.result ? `The coach reads both and names the stronger one: +${r.winXp} XP for the winner.` : 'Nobody is ranked: the point is to see how someone else thinks.') : 'Pairs are made on Monday. This week the number of dispatchers was odd, or your account is new. You are first in line next Monday.'}</p></section>
      ${d ? `<h2>${esc(d.title)}</h2><section class="gm-part"><p class="gm-ask">${esc(d.situation)}</p>
        ${d.mine && d.theirs ? duelBody(d) + `<a class="gm-go alt" style="margin-top:12px" href="#/me?user=${d.with.id}">Say thanks to ${fn}<small>on the profile</small></a>`
        : d.mine ? `<div class="gm-mine"><b>Your answer</b>${esc(d.mine)}</div><p class="gm-tip" style="margin:12px 0 0">Waiting for ${fn}. You get a notice when both answers are open.</p>`
        : `<label class="fq" for="du-a">What do you do first, and what exactly do you write or say? Add why.</label>
          <textarea id="du-a" maxlength="1200" placeholder="Your first move, the words you would use, and the reason."></textarea>
          ${d.theirDone ? `<p class="gm-tip" style="margin:10px 0 0">${fn} has already answered.</p>` : ''}<button type="button" class="gm-next" data-act="duSend">Send my answer</button>`}</section>` : ''}
      ${r.past.length ? `<h2>Earlier duels</h2>${r.past.map((p) => `<details class="gm-past"><summary>${esc(p.title)} <small>with ${esc(p.with.name)}${p.result ? ` · ${p.result.state === 'won' ? 'you won' : p.result.state === 'draw' ? 'a draw' : 'lost'}` : ''}</small></summary>${duelBody(p)}</details>`).join('')}` : ''}
    </div></main>`;
  }
  App.on('duSend', async (b) => { const v = (document.getElementById('du-a').value || '').trim(); if (v.length < 60) return toast('Write a fuller answer: what you do first, the words you use, and why', true);
    b.disabled = true; try { const r = await api('/api/train/duel', { method: 'POST', body: { text: v } }); toast(`Sent. +${r.xp} XP`); App.render(); } catch (e) { b.disabled = false; toast(e.message || 'Could not send', true); } });
  App.route(/^#[/]duel$/, viewDuel);
  // the profile in four tabs, so the first screen is what matters today
  let homeTab = 'today';
  App.on('gmTab', (b) => { const g = b.closest('.gm'); if (!g.classList.contains('gm-mate')) homeTab = b.dataset.tab; g.dataset.tab = b.dataset.tab; g.querySelectorAll('.gm-seg button').forEach((x) => x.setAttribute('aria-selected', String(x === b)));
    fill(); const cur = g.querySelector('.gm-lvls .now'); if (cur) cur.parentNode.scrollLeft = cur.offsetLeft - 60; });
  App.on('gmGrp', (b) => { const open = b.parentNode.classList.toggle('open'); b.setAttribute('aria-expanded', String(open)); if (open) { fill(); const cur = b.parentNode.querySelector('.gm-lvls .now'); if (cur) cur.parentNode.scrollLeft = cur.offsetLeft - 60; } });
  document.addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target.matches && e.target.matches('header[data-act=gmGrp]')) { e.preventDefault(); e.target.click(); } });
  App.on('gmArt', (el) => { const b = ((P && P.badges) || []).find((x) => x.id === el.dataset.id); if (!b) return;
    App.dialog(`<div class="gm-dlg gm-art"><h2>${esc(b.name)}</h2><p class="small mut" style="margin:0 0 10px">${esc(b.what)}</p>
      <img class="big${b.level ? '' : ' off'}" src="${artSrc(b.id, b.level || 1)}" alt="" width="200" height="200">
      <ol>${b.need.map((n, i) => `<li class="${i < b.level ? 'on' : ''}"><img src="${artSrc(b.id, i + 1)}" alt="" width="52" height="52"><b>${esc(TIER[i + 1])}</b><span>${num(n)}</span></li>`).join('')}</ol>
      <div class="drow"><button type="button" class="btn plain" data-act="closeDialog">Close</button></div></div>`); });
  App.on('gmBoardAll', (b) => { const o = b.previousElementSibling; if (o) { o.classList.remove('short'); o.querySelectorAll('.short').forEach((x) => x.classList.remove('short')); } b.remove(); });
  App.on('gmPhoto', () => {
    if (!P || !P.self) return;
    if (!P.person.photo) return document.getElementById('gmfile').click();
    App.dialog(`<div class="gm-dlg"><h2>Your photo</h2><div class="drow"><button type="button" class="btn primary" data-act="gmPhotoNew">Choose a new photo</button><button type="button" class="btn" data-act="gmPhotoDel">Remove</button><button type="button" class="btn plain" data-act="closeDialog">Cancel</button></div></div>`);
  });
  App.on('gmPhotoNew', () => { document.getElementById('dlg').close(); document.getElementById('gmfile').click(); });
  App.on('gmPhotoDel', async () => { await api('/api/train/photo', { method: 'DELETE' }); document.getElementById('dlg').close(); toast('Photo removed'); App.go('#/me'); });
  App.on('gmNote', (b) => App.dialog(`<div class="gm-dlg"><h2>Notebook, ${esc(dayText(b.dataset.day))}</h2><img class="page" src="/api/train/note/${+b.dataset.id}" alt="Notebook page"><div class="drow">${S.me.role === 'admin' && P && !P.self ? `<button type="button" class="btn plain danger" data-act="gmNoteBad" data-id="${+b.dataset.id}">Not a notebook page</button>` : ''}<button type="button" class="btn plain" data-act="closeDialog">Close</button></div></div>`));
  App.on('gmNoteBad', async (b) => { if (!window.confirm('Remove this photo and its points? The dispatcher is told it was not a notebook page.')) return;
    b.disabled = true; try { const r = await api(`/api/train/note/${+b.dataset.id}/reject`, { method: 'POST' }); shut(); toast(r.pts ? `Photo removed, ${r.pts} XP taken back` : 'Photo removed'); App.render(); } catch (e) { b.disabled = false; App.fail(e); } });
  App.on('gmDay', async (b) => {
    const u = P && !P.self ? '&user=' + P.person.id : ''; const r = await api(`/api/train/day?day=${b.dataset.day}${u}`); const c = r.case;
    App.dialog(`<div class="gm-dlg"><h2>${esc(dayText(r.day))} · ${r.score ?? '–'} of 100</h2>${fbHtml(r.feedback)}
      <h3>Attention to detail · ${r.eye.pts} XP</h3><p class="kv"><b>${esc(r.eye.title)}.</b> ${r.eye.right ? `Right on try ${r.eye.tries}.` : 'Not right.'} ${esc(r.eye.explain)}</p>
      ${r.mem ? `<h3>Memory · ${r.mem.pts} XP</h3><p class="kv">${r.mem.right ? `Right on try ${r.mem.tries}.` : 'Not right.'} ${esc(r.mem.explain)}</p>` : ''}
      ${c ? `<h3>Case · ${c.pts} of 40</h3><p class="kv"><b>${esc(c.title)}.</b> ${esc(c.situation)}</p><p class="kv"><b>First move:</b> ${esc(c.first || '–')}${c.firstPts < 10 ? ` <br><b>Best move:</b> ${esc(c.best)}` : ''}</p>
        <p class="kv"><b>The reason:</b> ${c.whyRight ? 'right' : 'not right'}</p><div class="gm-mine"><b>The message sent</b>${esc(c.reply)}</div>${c.ai ? `<p class="kv"><b>Coach, ${c.ai.replyScore} of 5:</b> ${esc(c.ai.note)}</p>` : ''}<div class="gm-model"><b>A strong message</b>${esc(c.model)}</div>` : ''}
      ${r.reflect ? `<h3>Reflection · ${r.reflectPts} XP</h3>${r.reflect.map((x) => `<p class="kv"><b>${esc(x.q)}</b><br>${esc(x.a)}</p>`).join('')}` : ''}
      ${r.kudos ? `<p class="kv"><b>Worked hard today: ${esc(r.kudos.name)}</b><br>${esc(r.kudos.text)}</p>` : ''}
      ${r.voice ? `<h3>Audio note · ${mmss(r.voice.seconds)}</h3>${player(r.voice, 'gm-audio')}${saidHtml(r.voice)}` : ''}
      ${r.grow ? `<h3>What I want to improve · ${mmss(r.grow.seconds)}</h3>${player(r.grow, 'gm-audio')}${saidHtml(r.grow)}` : ''}
      ${r.note ? `<h3>Notebook</h3><img class="page" src="/api/train/note/${r.note}" alt="Notebook page">${S.me.role === 'admin' && P && !P.self ? `<button type="button" class="btn plain danger" data-act="gmNoteBad" data-id="${r.note}">Not a notebook page</button>` : ''}` : ''}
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
  // after the seven parts: the questions from Truck school that are due today, if there are any (they can be skipped)
  const nextPart = () => ORDER.find((k) => !D.parts[k]) || (D.truck && !D.truck.done && !(U && U.skipTruck) ? 'truck' : 'end');
  const reload = async () => { D = await api('/api/train/today'); };
  async function viewDaily() {
    const live = App.drawing(); clearTimeout(memT); await reload(); if (!live()) return;
    U = { part: D.done ? 'end' : nextPart(), sel: new Set(), quiz: [], txt: [], n: '' };
    document.title = 'Daily training · FleetHire'; drawDaily();
  }
  function bar() {
    const cur = U.part;
    return `<div class="gm-bar"><a href="#/me" aria-label="Back to my profile">${svg('x', 16)}</a><ol class="gm-segs" aria-label="Progress">${ORDER.map((k) => `<li class="${D.parts[k] ? 'ok' : k === cur ? 'cur' : ''}"></li>`).join('')}</ol><span class="gm-xpnow">${xpNow()} XP</span></div>`;
  }
  const jump = () => `<ul class="gm-jump">${PARTS.map(([k, ic, name]) => `<li><button type="button" data-act="gmJump" data-p="${k}" class="${D.parts[k] ? 'ok' : ''}${k === U.part ? ' cur' : ''}">${D.parts[k] ? svg('tick', 13) : ''}${name}</button></li>`).join('')}</ul>`;
  const kick = (key, name, pts) => `<p class="gm-kick">Part ${ORDER.indexOf(key) + 1} of ${ORDER.length} · ${name}<span>${pts}</span></p>`;
  function drawDaily(keep) {
    const y = window.scrollY; const body = U.part === 'eye' || U.part === 'mem' ? eyeHtml() : U.part === 'case' ? caseHtml() : U.part === 'reflect' ? reflectHtml() : U.part === 'voice' || U.part === 'grow' ? voiceHtml() : U.part === 'note' ? noteHtml() : U.part === 'truck' ? truckHtml() : endHtml();
    view.innerHTML = header('daily') + `<main><div class="gm gm-run">${bar()}${body}${U.part === 'end' || D.done ? '' : jump()}</div></main>`;
    fill(); window.scrollTo(0, keep ? y : 0);
    if (U.part === 'reflect' && !D.reflect.done) draftBack();
    if (U.part === 'end' && U.fin && U.fin.party) { U.fin.party = false; if (U.fin.levelUp || U.fin.score >= 90) confetti(40); countUp(document.getElementById('gmscore'), U.fin.score); }
  }
  App.on('gmJump', (b) => { clearTimeout(memT); recStop(); if (R.url) URL.revokeObjectURL(R.url); R.url = ''; R.blob = null; R.msg = ''; U.part = b.dataset.p; U.hold = null; U.reading = false; drawDaily(); });
  function truckHtml() {
    App.truck.redraw = () => drawDaily(true); App.truck.onReview = (review) => { D.truck = review; drawDaily(true); };
    return `<section class="gm-part"><p class="gm-kick">Extra · Truck school<span>${D.truck.done ? `+${D.truck.pts} XP` : `up to ${D.truck.questions.length * D.truck.each} XP`}</span></p>${App.truck.reviewHtml(D.truck, 'daily')}
      <div class="ts-nav">${D.truck.done ? '<button type="button" class="gm-next" data-act="gmNext">Continue</button>' : '<button type="button" class="gm-next ghost" data-act="gmTruckSkip">Skip for today</button>'}</div></section>`;
  }
  App.on('gmTruckSkip', () => { U.skipTruck = true; U.part = nextPart(); drawDaily(); });
  App.on('gmNext', () => { clearTimeout(memT); U.hold = null; U.part = nextPart(); U.sel = new Set(); drawDaily(); });

  // ---------- parts 1 and 2: attention and memory. The games rotate, and each has five levels. ----------
  function eyeRows(e, s) {
    const ans = s.done ? new Set((Array.isArray(s.answer) ? s.answer : []).map(String)) : null; const given = Array.isArray(s.given) ? s.given.map(String) : [];
    const mark = (key) => (ans ? (ans.has(String(key)) ? ' hit' : given.includes(String(key)) ? ' err' : '') : U.sel.has(String(key)) ? ' on' : '');
    const tag = s.done ? 'div' : 'button'; const attr = (key) => (s.done ? '' : ` type="button" data-act="gmPick" data-k="${esc(key)}" aria-pressed="${U.sel.has(String(key))}"`);
    if (e.kind === 'scope') return `<ul class="gm-rows">${e.rows.map((r) => `<li><div class="gm-row"><span class="l1">${esc(r.ref)}<span>Truck ${esc(r.truck)} · ${esc(r.company)}</span><span class="st${/cancel/i.test(r.status) ? ' x' : ''}">${esc(r.status)}</span></span><span class="l2">Pickup ${esc(r.pickup)} → Delivery ${esc(r.delivery)}</span></div></li>`).join('')}</ul>`;
    if (e.kind === 'mismatch') return `<div class="gm-cmphead"><span>Rate confirmation</span><span>Our load sheet</span></div><ul class="gm-rows">${e.rows.map((r) => `<li><${tag} class="gm-row${mark(r.key)}"${attr(r.key)}><span class="gm-cmp"><small>${esc(r.label)}</small><b>${esc(r.a)}</b><b>${esc(r.b)}</b></span></${tag}></li>`).join('')}</ul>`;
    if (e.kind === 'zones') return `<ul class="gm-rows">${e.rows.map((r) => `<li><${tag} class="gm-row${mark(r.key)}"${attr(r.key)}><span class="l1">Truck ${esc(r.truck)}<span>to ${esc(r.to)}</span></span><span class="gm-two"><span><small>Driver's ETA</small><b>${esc(r.eta)}</b></span><span><small>Appointment</small><b>${esc(r.appt)}</b></span></span></${tag}></li>`).join('')}</ul>`;
    if (e.kind === 'wrongdriver') return `<h2 class="gm-sub">The board</h2><ul class="gm-rows gm-asg">${e.assignments.map((r) => `<li><div class="gm-row"><span class="l1">${esc(r.driver)}<span>Truck ${esc(r.truck)}</span><span class="st">${esc(r.time)}</span></span><span class="l2">${esc(r.load)} · pick up at ${esc(r.site)} · trailer ${esc(r.trailer)}</span></div></li>`).join('')}</ul>
      <h2 class="gm-sub">Messages ready to send</h2><ul class="gm-rows">${e.messages.map((m) => `<li><${tag} class="gm-row${mark(m.key)}"${attr(m.key)}><span class="gm-msg">${esc(m.text)}</span></${tag}></li>`).join('')}</ul>`;
    return `<ul class="gm-rows">${e.rows.map((r) => `<li><${tag} class="gm-row${mark(r.key)}"${attr(r.key)}><span class="l1">Truck ${esc(r.unit)}<span>in ${esc(r.state)}</span><span class="st">${esc(r.status)}</span></span><span class="l2">${esc(r.hours)} of driving left</span></${tag}></li>`).join('')}</ul>`;
  }
  // the load board of "What changed": first to study, then to tap
  const boardHtml = (list, s, pick) => { const ans = s.done ? new Set((s.answer || []).map(String)) : null; const given = Array.isArray(s.given) ? s.given.map(String) : [];
    return `<ul class="gm-rows">${list.map((r) => { const cls = !pick ? '' : ans ? (ans.has(r.key) ? ' hit' : given.includes(r.key) ? ' err' : '') : U.sel.has(r.key) ? ' on' : ''; const btn = pick && !s.done;
      return `<li><${btn ? 'button' : 'div'} class="gm-row${cls}"${btn ? ` type="button" data-act="gmPick" data-k="${esc(r.key)}" aria-pressed="${U.sel.has(r.key)}"` : ''}><span class="l1">Truck ${esc(r.truck)}<span>${esc(r.driver)}</span><span class="st">${esc(r.status)}</span></span><span class="l2">to ${esc(r.to)} · ETA ${esc(r.eta)}</span></${btn ? 'button' : 'div'}></li>`; }).join('')}</ul>`; };
  const lvlChip = (s) => (s.lvl ? `<span class="gm-lvl" title="Three right at the first try in a row: one level up. Two misses in a row: one level down.">Level ${s.lvl} of 5</span>` : '');
  function eyeHtml() {
    const slot = U.part === 'mem' ? 'mem' : 'eye'; const e = D[slot], s = e.state; const full = D.points[slot]; let mid = '';
    const moved = U.lvlNote && U.lvlNote.slot === slot ? U.lvlNote : null;
    const lvlLine = !s.done || !s.lvl ? '' : moved && moved.now > moved.was ? `<div class="gm-res ok gm-lvlup"><b>Level up: ${slot === 'mem' ? 'Memory' : 'Attention'} is now level ${moved.now} of 5.</b>The next games are harder, and worth a little more.</div>`
      : moved && moved.now < moved.was ? `<div class="gm-res info"><b>${slot === 'mem' ? 'Memory' : 'Attention'} goes back to level ${moved.now}.</b>Two misses in a row. Three right at the first try bring the level back.</div>` : '';
    const res = s.done ? `<div class="gm-res ${s.right ? 'ok' : 'no'}"><b>${s.right ? (s.tries === 1 ? `Sharp. +${s.pts} XP${moved && moved.bonus ? ` and +${moved.bonus} for level ${s.lvl}` : ''}` : `Got it on the second try. +${s.pts} XP`) : 'Not this time.'}</b>${s.note && !s.right ? esc(s.note) + ' ' : ''}${esc(s.explain || '')}</div>${lvlLine}<button type="button" class="gm-next" data-act="gmNext">Continue</button>`
      : (s.tries === 1 ? `<div class="gm-res mid"><b>Not quite. One more try, for ${Math.round(full / 2)} XP.</b>${esc(s.note || e.hint)}</div>` : '');
    if (false) {
    } else if (e.input === 'dual' && U.dual && U.dual.i < U.dual.steps.length) {
      // two things at once, the run: one step at a time, each with its clock
      const d = U.dual, st = d.steps[d.i];
      mid = `<div class="gm-dual"><small>Step ${d.i + 1} of ${d.steps.length}</small><b class="gm-devent">${esc(st.event)}</b><p class="gm-q">${esc(st.q)}</p>
        <div class="gm-yn"><button type="button" class="gm-opt" data-act="gmDualAns" data-v="1">Yes</button><button type="button" class="gm-opt" data-act="gmDualAns" data-v="0">No</button></div></div>
        <div class="gm-clock"><i style="animation:gmdrain ${e.seconds}s linear forwards"></i></div>`;
    } else if (e.input === 'dual' && !s.asked) {
      mid = `<div class="gm-held">${(e.start || []).map((x) => `<div><small>Truck ${esc(x.truck)} starts with</small><b>${x.n} pallets</b></div>`).join('')}</div><p class="gm-tip">${esc(e.hint)}</p><button type="button" class="gm-next" data-act="gmDualGo">${esc(e.go || 'Start')}</button>`;
    } else if (e.input === 'dual') {
      mid = (!s.done && !U.dual && !s.tries ? '<p class="gm-tip">The run was interrupted, so the quick questions count as missed.</p>' : '')
        + (e.fields || []).map((l, i) => `<label class="gm-typed">${esc(l)}<input type="text" class="gm-txt" data-i="${i}" inputmode="numeric" autocomplete="off" maxlength="3" value="${esc(s.done ? (s.given || [])[i] || '' : U.txt[i] || '')}" ${s.done ? 'disabled' : ''}></label>`).join('')
        + (s.done ? '' : `${res}<button type="button" class="gm-next" data-act="gmEye">Check</button>`);
    } else if (e.input === 'line') {
      const mine = s.done ? String(s.given || '') : U.line || ''; const n = mine.trim().split(/\s+/).filter(Boolean).length;
      mid = `<div class="gm-mem">${esc(e.text)}</div><label class="gm-typed">Your one sentence<textarea class="gm-line" rows="3" maxlength="400" ${s.done ? 'disabled' : ''}>${esc(mine)}</textarea></label>
        <p class="gm-words${n > e.words ? ' over' : ''}"><span id="gm-wn">${n}</span> of ${e.words} words</p>`
        + (s.done ? '' : `${res}<button type="button" class="gm-next" data-act="gmEye">Check</button>`);
    } else if (e.timed && !s.asked) {
      // first what there is to remember, with the clock
      const shown = e.kind === 'changed' ? boardHtml(e.board || [], s, false) : e.kind === 'number' ? `<div class="gm-held">${(e.items || []).map((x) => `<div><small>${esc(x.label)}</small><b>${esc(x.value)}</b></div>`).join('')}</div>` : `<div class="gm-mem">${esc(e.text)}</div>`;
      mid = !U.reading ? `<p class="gm-tip">${esc(e.hint)}</p><button type="button" class="gm-next" data-act="gmMemGo">${esc(e.go || 'Show it')} (${e.seconds} seconds)</button>`
        : `${shown}<div class="gm-clock"><i style="animation:gmdrain ${e.seconds}s linear forwards"></i></div><button type="button" class="gm-next ghost" data-act="gmMemAsk">I have it. Ask me</button>`;
    } else if (e.input === 'quiz') {
      const cardHtml = (c) => (c ? `<div class="gm-bcard">${[['Load', c.load], ['Truck', c.truck]].map(([t, rows]) => `<dl><dt class="h">${t}</dt>${rows.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>`).join('')}</div>` : '');
      mid = (e.questions || []).map((x, i) => `<p class="gm-q">${x.card ? '' : `${i + 1}. `}${esc(x.q)}</p>${cardHtml(x.card)}<ul class="gm-opts${x.card ? ' gm-bopts' : ''}">${x.options.map((o, j) => { const given = s.done ? +(s.given || [])[i] : U.quiz[i]; const good = s.done && s.answer[i] === j;
          return `<li><button type="button" class="gm-opt${good ? ' good' : s.done && given === j ? ' bad' : !s.done && given === j ? ' on' : ''}" data-act="gmQuiz" data-q="${i}" data-o="${j}" ${s.done ? 'disabled' : ''}>${esc(o)}</button></li>`; }).join('')}</ul>`).join('')
          + (s.done ? '' : `${res}<button type="button" class="gm-next" data-act="gmEye" ${(e.questions || []).every((_, i) => U.quiz[i] !== undefined) ? '' : 'disabled'}>Check</button>`);
    } else if (e.kind === 'number') {
      mid = (e.fields || []).map((l, i) => `<label class="gm-typed">${esc(l)}<input type="text" class="gm-txt" data-i="${i}" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="24" value="${esc(s.done ? (s.given || [])[i] || '' : U.txt[i] || '')}" ${s.done ? 'disabled' : ''}></label>`).join('')
        + (s.done ? '' : `${res}<button type="button" class="gm-next" data-act="gmEye">Check</button>`);
    } else {
      mid = e.kind === 'changed' ? boardHtml(e.boardAfter || [], s, true) : eyeRows(e, s);
      if (!s.done) mid += (e.input === 'number' ? `<div class="gm-count"><button type="button" data-act="gmCount" data-d="-1" aria-label="One less">−</button><input id="gmn" inputmode="numeric" pattern="[0-9]*" maxlength="2" value="${esc(U.n)}" placeholder="?" aria-label="Your count"><button type="button" data-act="gmCount" data-d="1" aria-label="One more">+</button></div>` : '')
        + `${res}<button type="button" class="gm-next" data-act="gmEye">Check${e.input === 'multi' ? ` (${U.sel.size} picked)` : ''}</button>`;
    }
    return `<section class="gm-part">${kick(slot, (e.area || (slot === 'mem' ? 'Memory' : 'Attention to detail')) + (e.game ? ' · ' + e.game : ''), s.done ? `+${s.pts} XP` : `up to ${full} XP`)}<h1>${esc(e.title)} ${lvlChip(s)}</h1><p class="gm-ask">${esc(e.instruction)}</p>${s.tries === 0 && !e.timed ? `<p class="gm-tip">You get two tries. The first one is worth double.</p>` : ''}${mid}${s.done ? res : ''}</section>`;
  }
  App.on('gmPick', (b) => { const k = b.dataset.k; if (U.sel.has(k)) U.sel.delete(k); else U.sel.add(k); drawDaily(true); });
  App.on('gmCount', (b) => { const el = document.getElementById('gmn'); const v = Math.max(0, Math.min(99, (parseInt(el.value, 10) || 0) + +b.dataset.d)); el.value = v; U.n = String(v); });
  document.addEventListener('input', (e) => { if (e.target.id === 'gmn') U.n = e.target.value.replace(/\D/g, ''); else if (e.target.classList && e.target.classList.contains('gm-txt')) U.txt[+e.target.dataset.i] = e.target.value;
    else if (e.target.classList && e.target.classList.contains('gm-line')) { U.line = e.target.value; const n = U.line.trim().split(/\s+/).filter(Boolean).length, w = document.getElementById('gm-wn'); if (w) { w.textContent = n; w.parentNode.classList.toggle('over', n > ((D && D.eye && D.eye.words) || 99)); } } });
  // two things at once: the steps are kept here once the run starts (the server does not send them again)
  const dualStep = (v) => { clearTimeout(memT); const d = U.dual; if (!d || d.i >= d.steps.length) return; d.quick.push(v); d.i += 1; if (location.hash !== '#/daily') return; drawDaily(); if (d.i < d.steps.length) memT = setTimeout(() => dualStep(null), d.seconds * 1000); else { const i = document.querySelector('.gm-txt'); if (i) i.focus(); } };
  App.on('gmDualGo', async () => { const e = D.mem; if (!e || e.input !== 'dual' || !e.steps) return; const d = { steps: e.steps.slice(), seconds: e.seconds, i: 0, quick: [] };
    try { await api('/api/train/eye/ask', { method: 'POST', body: { slot: 'mem' } }); await reload(); } catch (err) { return App.fail(err); }
    U.dual = d; U.txt = []; drawDaily(); memT = setTimeout(() => dualStep(null), d.seconds * 1000); });
  App.on('gmDualAns', (b) => dualStep(+b.dataset.v));
  App.on('gmQuiz', (b) => { U.quiz[+b.dataset.q] = +b.dataset.o; drawDaily(true); });
  App.on('gmMemGo', () => { U.reading = true; drawDaily(); memT = setTimeout(memAsk, D.mem.seconds * 1000); });
  async function memAsk() { clearTimeout(memT); if (!D || U.part !== 'mem' || D.mem.state.asked) return; try { await api('/api/train/eye/ask', { method: 'POST', body: { slot: 'mem' } }); await reload(); U.reading = false; U.sel = new Set(); if (location.hash === '#/daily') { drawDaily(); const i = document.querySelector('.gm-txt'); if (i) i.focus(); } } catch (e) { App.fail(e); } }
  App.on('gmMemAsk', memAsk);
  App.on('gmEye', async () => {
    const slot = U.part === 'mem' ? 'mem' : 'eye'; const e = D[slot]; let answer;
    if (e.input === 'number') { if (U.n === '') return toast('Enter your count first', true); answer = +U.n; }
    else if (e.input === 'multi') { if (!U.sel.size) return toast('Tap the lines first', true); answer = [...U.sel]; }
    else if (e.input === 'text') { answer = (e.fields || []).map((_, i) => String(U.txt[i] || '').trim()); if (answer.some((x) => !x)) return toast('Type it first', true); }
    else if (e.input === 'line') { answer = String(U.line || '').trim(); if (!answer) return toast('Write your sentence first', true); }
    else if (e.input === 'dual') { const totals = (e.fields || []).map((_, i) => String(U.txt[i] || '').trim()); if (totals.some((x) => !/^\d+$/.test(x))) return toast('Type each count first', true); answer = { quick: U.dual ? U.dual.quick : [], totals }; }
    else answer = U.quiz.slice(0, e.questions.length);
    const r = await api('/api/train/eye', { method: 'POST', body: { slot, answer } }); await reload();
    if (r.done) U.lvlNote = r.level ? { slot, was: r.level.was, now: r.level.now, bonus: r.bonus || 0 } : null;
    if (r.done && r.right) toast(`+${r.pts + (r.bonus || 0)} XP`);
    if (r.done && r.level && r.level.now > r.level.was) confetti(40);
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
    return `<section class="gm-part">${kick('case', 'Case', c.done ? `+${c.pts} XP` : 'up to 40 XP')}<h1>${esc(c.title)}</h1>${c.replay ? '<p class="gm-back" style="margin:0 0 10px"><span><b>This case is back.</b> You missed part of it before. Get the first move and the reason right and it is off your list.</span></p>' : ''}<p class="gm-sit">${esc(c.situation)}</p>${body}</section>`;
  }
  App.on('gmCasePick', (b) => { U.pick = +b.dataset.i; drawDaily(true); });
  App.on('gmCaseSend', async (b) => { const step = b.dataset.step; if (U.pick === undefined) return; await api('/api/train/case', { method: 'POST', body: { step, value: U.pick } }); await reload(); U.pick = undefined; U.hold = step; drawDaily(true); });
  App.on('gmHold', () => { U.hold = null; drawDaily(); });
  document.addEventListener('input', (e) => { if (e.target.id === 'gmreply') U.reply = e.target.value; });
  App.on('gmReply', async () => { const v = (document.getElementById('gmreply').value || '').trim(); if (v.length < 20) return toast('Write the full message you would send', true);
    await api('/api/train/case', { method: 'POST', body: { step: 'reply', value: v } }); await reload(); U.reply = ''; drawDaily(); });
  App.on('gmSelf', async () => { const value = [0, 1, 2].map((i) => document.getElementById('gmt' + i).checked); const r = await api('/api/train/case', { method: 'POST', body: { step: 'self', value } }); await reload(); toast(r.replay && r.replay.state === 'fixed' ? `Fixed this time. +${r.pts + r.replay.xp} XP` : r.replay ? `+${r.pts} XP. This case comes back in ${r.replay.days} days` : `+${r.pts} XP`); drawDaily(); });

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

  // the player, or a line when the audio is gone (kept 15 days; the text stays)
  const player = (v, cls) => (v.audio === false ? '<p class="gm-gone">The audio was deleted after 15 days. The text is kept.</p>' : `<audio${cls ? ` class="${cls}"` : ''} controls preload="none" src="/api/train/voice/${v.id}"></audio>`);
  // points held back because almost nothing was said: the admin decides, the dispatcher sees that it waits
  const heldHtml = (v) => (v.held === 'wait' ? (S.me.role === 'admin' ? `<div class="gm-held"><span>Almost nothing was said, so the points wait for you. Listen, then decide.</span><button type="button" class="btn sm primary" data-act="gmHeld" data-id="${v.id}" data-give="1">Give the points</button><button type="button" class="btn sm plain" data-act="gmHeld" data-id="${v.id}" data-give="0">No points</button></div>`
    : '<span class="gm-pill warn">The points wait for your manager</span>') : v.held === 'no' ? '<span class="gm-pill warn">No points for this recording</span>' : '');
  App.on('gmHeld', async (b) => { const give = b.dataset.give === '1'; await api('/api/train/voice/' + b.dataset.id + '/points', { method: 'POST', body: { give } }); toast(give ? 'Points given' : 'No points for this one'); App.render(); });
  // what was said in a recording: the AI's summary, what needs the manager, and the full text
  const saidHtml = (v) => {
    if (!v || !v.state || v.state === 'off') return '';
    if (v.state === 'wait') return `<div class="gm-sum wait">The text and the summary are being written. Open this page again in a minute.</div>`;
    if (v.state === 'fail') return `<div class="gm-sum bad">The text could not be written${v.error ? ': ' + esc(v.error) : '.'} <button type="button" class="btn plain" data-act="gmVoiceText" data-id="${v.id}">Try again</button></div>`;
    return `<div class="gm-sum">${heldHtml(v)}${v.english === false ? `<span class="gm-pill warn">Not in English${v.lang && !/^en/i.test(v.lang) ? ': ' + esc(v.lang.charAt(0).toUpperCase() + v.lang.slice(1)) : ''}</span>` : ''}${v.empty ? '<span class="gm-pill warn">Almost nothing was said</span>' : ''}
      ${v.summary ? `<p>${esc(v.summary)}</p>` : ''}${v.points && v.points.length ? `<ul>${v.points.map((p) => `<li>${esc(p)}</li>`).join('')}</ul>` : ''}
      ${v.attention ? `<p class="att"><b>Needs attention</b>${esc(v.attention)}</p>` : ''}
      ${v.coach ? `<div class="gm-coach"><b>The coach's answer</b><p>${esc(v.coach.advice)}</p>${(v.coach.steps || []).length ? `<ul>${v.coach.steps.map((p) => `<li>${esc(p)}</li>`).join('')}</ul>` : ''}</div>` : ''}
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
  App.onChange('gmNoteFile', async (el) => { const f = el.files[0]; if (!f) return; el.value = '';
    try { const shot = await shrink(f, 1600, false); const look = await lookOf(shot.url);
      if (look && look.mean < NOTE_DARK) { U.shot = null; drawDaily(true); return toast('This photo is almost black. Turn on the light and take a photo of your notebook page.', true); }
      if (look && look.spread < NOTE_FLAT) { U.shot = null; drawDaily(true); return toast('Nothing can be seen in this photo. Take a photo of the page you wrote today.', true); }
      U.shot = { ...shot, look }; drawDaily(true); } catch (e) { App.fail(e); } });
  App.on('gmNoteSend', async (b) => { if (!U.shot) return; b.disabled = true; b.textContent = 'Uploading…';
    try { const r = await api('/api/train/note', { method: 'POST', body: { mime: U.shot.mime, data: U.shot.data, look: U.shot.look } }); const first = !D.note.done; U.shot = null; await reload(); if (first) toast(`+${r.pts} XP`); U.part = nextPart(); drawDaily(); }
    catch (e) { b.disabled = false; b.textContent = 'Use this photo'; throw e; } });

  // ---------- the end ----------
  const verdict = (s) => (s >= 90 ? 'Outstanding.' : s >= 80 ? 'Strong day.' : s >= 65 ? 'Solid. Keep going.' : s >= 50 ? 'Done. Tomorrow, sharper.' : 'Done. Read the feedback.');
  function endHtml() {
    if (U.busy) return `<section class="gm-part gm-wait"><i>${svg('clock', 28)}</i>${D.ai ? 'The coach is reading your answers…' : 'Adding up your day…'}</section>`;
    if (!D.done) return `<section class="gm-part gm-end"><div class="gm-wait" style="padding:14px 0 6px"><i>${svg('flag', 28)}</i>Every part is in.</div><button type="button" class="gm-next" data-act="gmFinish">Finish and see my score</button></section>`;
    const f = U.fin || { score: D.score, feedback: D.feedback, fresh: [] };
    return `<section class="gm-part gm-end"><div class="big">${ring(140, 8, f.score)}<b id="gmscore">${f.party ? 0 : f.score}</b><small>of 100</small></div><h1>${verdict(f.score)}</h1>
      <div class="pills">${f.xpToday ? `<span class="art">${pic('coin-stack', 26)}+${f.xpToday} XP today</span>` : ''}${f.streak ? `<span class="fire art">${pic('streak-flame', 24)}${f.streak.current} day${f.streak.current === 1 ? '' : 's'} in a row</span>` : ''}</div>
      ${f.levelUp ? `<div class="gm-up art">${lvlPic(f.level.n, 60)}<div><small>New level reached</small><b>Level ${f.level.n} · ${esc(f.level.name)}</b></div></div>` : ''}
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
  // the page in tabs: each tab loads only what it shows, so the team list opens fast
  const TEAM_TABS = [['team', 'Dispatchers'], ['trend', 'Last 30 days'], ['praise', 'Most praised'], ['school', 'Truck school'], ['said', 'Recordings'], ['duels', 'Duels'], ['shop', 'Rewards'], ['rules', 'Company rules'], ['setup', 'Set-up']];
  const TEAM_SHOW = [['all', 'All'], ['notyet', 'Not done today'], ['never', 'Never signed in'], ['none', 'No login']];
  let teamShow = 'all';
  const PRAISE_SPANS = [['week', 'Last 7 days'], ['month', 'Last 30 days'], ['all', 'All time']];
  let praiseSpan = 'month', praiseOpen = 0;
  const teamRow = (p) => `<tr data-u="${p.id}"><th scope="row"><span class="who">${p.photo ? `<img src="${photoUrl(p)}" alt="">` : `<i>${esc(initials(p.name))}</i>`}<span><a href="#/me?user=${p.id}">${esc(p.name)}</a>${accState(p)}</span></span></th>
        <td>${p.today.done ? `<span class="gm-pill ok">Done · ${p.today.score}</span>` : p.today.parts ? `<span class="gm-pill warn">${p.today.parts} of 7</span>` : '<span class="gm-pill">Not started</span>'}</td>
        <td class="n">${p.week} of 7</td><td class="n">${p.avg7 ?? '–'}</td><td class="n">${p.streak}<span class="mut"> / ${p.best}</span></td><td class="lv">${p.level.n} · ${esc(p.level.name)}<small>${num(p.xp)} XP</small></td>
        <td class="n">${p.opened7} / ${p.closed7}</td><td class="n">${p.named7}</td><td class="acts"><button type="button" class="linkbtn" data-act="gmNotDisp" data-id="${p.id}" data-name="${esc(p.name)}">Not a dispatcher</button></td></tr>`;
  async function viewTeam(params) {
    const live = App.drawing(); const tab = TEAM_TABS.some(([k]) => k === (params && params.get('tab'))) ? params.get('tab') : 'team';
    const need = { team: ['team', 'off'], trend: ['trends'], praise: ['praise'], school: ['school'], said: ['team'], duels: ['duels'], shop: ['shop'], rules: ['rules'], setup: ['setup'] }[tab];
    const URL = { team: '/api/train/team', off: '/api/train/off', trends: '/api/train/trends', praise: '/api/train/praise', school: '/api/truck/team', duels: '/api/train/duels', shop: '/api/train/shop/admin', rules: '/api/train/rules', setup: '/api/train/setup' };
    const got = await Promise.all(need.map((k) => api(URL[k]).catch((e) => (k === 'off' ? { people: [] } : Promise.reject(e))))); if (!live()) return;
    const D = Object.fromEntries(need.map((k, i) => [k, got[i]])); const r = D.team, off = D.off, trends = D.trends, praise = D.praise, school = D.school, duels = D.duels, shop = D.shop, rules = D.rules, setup = D.setup;
    document.title = 'Dispatcher training · FleetHire';
    const nav = `<nav class="teamtabs gm-ttabs" aria-label="Dispatcher training">${TEAM_TABS.map(([k, l]) => `<a href="#/training${k === 'team' ? '' : '?tab=' + k}" class="${k === tab ? 'on' : ''}"${k === tab ? ' aria-current="page"' : ''}>${l}</a>`).join('')}</nav>`;
    let body = '';
    if (tab === 'team') {
      const test = { all: () => true, notyet: (p) => !p.today.done, never: (p) => accKind(p) === 'never', none: (p) => accKind(p) === 'none' };
      if (!test[teamShow]) teamShow = 'all'; const list = r.people.filter(test[teamShow]);
      const done = r.people.filter((p) => p.today.done).length;
      body = `<p class="gm-today"><b>${done} of ${r.people.length}</b> finished today's training${r.ai ? '' : ' · No AI key is set: the written message is self-checked'}</p>
      <div class="seg gm-tshow" role="group" aria-label="Show">${TEAM_SHOW.map(([k, l]) => { const n = r.people.filter(test[k]).length; return k !== 'all' && !n ? '' : `<button type="button" data-act="gmTShow" data-k="${k}" class="${teamShow === k ? 'on' : ''}">${l} <span>${n}</span></button>`; }).join('')}</div>
      <div class="sheet"><table class="gm-team gm-tlist"><thead><tr><th>Dispatcher</th><th>Today</th><th class="n">This week</th><th class="n" title="Average score of the last 7 trainings">Avg., last 7</th><th class="n" title="Days in a row, and the best run">Streak</th><th>Level</th><th class="n" title="Shop tickets opened / closed in 7 days">Tickets, 7 d</th><th class="n" title="Named by teammates for good work in 7 days">Named, 7 d</th><th></th></tr></thead><tbody>
      ${list.map(teamRow).join('') || `<tr><td colspan="9" class="hint">${r.people.length ? 'Nobody here.' : 'No dispatcher has an account yet. Press Add a dispatcher: you give the name, an email and a password, and they sign in with them.'}</td></tr>`}
      </tbody></table></div>
      ${off.people.length ? `<details class="gm-off"><summary>Switched off: ${off.people.length} <small>not dispatchers, or no longer with us</small></summary><ul>${off.people.map((p) => `<li><span>${esc(p.name)}${p.fromBot ? ' <small class="mut">· the bot made this account</small>' : ''}</span><button type="button" class="btn sm" data-act="gmDispOn" data-id="${p.id}" data-name="${esc(p.name)}">Dispatcher again</button></li>`).join('')}</ul></details>` : ''}
`;
    } else if (tab === 'trend') {
      body = `<p class="gm-tip">How much each one trained, and where each one is weak.</p>
      <div class="sheet"><table class="gm-team gm-trend"><thead><tr><th>Dispatcher</th><th class="n">Days</th><th class="n">Average</th><th class="n">Last 7 / the 7 before</th>${trends.skills.map(([, n]) => `<th class="n">${n}</th>`).join('')}<th>Weakest</th></tr></thead><tbody>
      ${trends.people.map((p) => `<tr><th scope="row"><a href="#/me?user=${p.id}">${esc(p.name)}</a></th><td class="n">${p.days}</td><td class="n">${p.avg ?? '–'}</td><td class="n">${p.last7 ?? '–'} / ${p.prev7 ?? '–'}${p.last7 !== null && p.prev7 !== null && p.last7 !== p.prev7 ? `<span class="${p.last7 > p.prev7 ? 'up' : 'dn'}">${p.last7 > p.prev7 ? '▲' : '▼'}</span>` : ''}</td>
        ${trends.skills.map(([k]) => { const v = p.skills[k]; return `<td class="n"><span class="sk ${v === null ? '' : v < 50 ? 'lo' : v < 75 ? 'mid' : 'hi'}">${v === null ? '–' : v + '%'}</span></td>`; }).join('')}
        <td>${p.weakest ? esc((trends.skills.find(([k]) => k === p.weakest) || [])[1] || '') : p.days >= 3 ? 'None under 75%' : 'Too few days'}</td></tr>`).join('') || '<tr><td colspan="11" class="hint">No dispatchers yet.</td></tr>'}
      </tbody></table></div>
`;
    } else if (tab === 'praise') {
      const sp = praiseSpan; const list = praise.people.slice().sort((a, b) => b[sp].n - a[sp].n || b[sp].from - a[sp].from || a.name.localeCompare(b.name));
      const any = list.some((p) => p[sp].n); let rank = 0, last = null, shown = 0;
      body = `<p class="gm-tip">How often each dispatcher was named by the others: in "Who on the team worked hard today?" at the end of the training, and in thanks on a profile. A dispatcher can name one person a day.</p>
      <div class="seg gm-tshow" role="group" aria-label="Period">${PRAISE_SPANS.map(([k, l]) => `<button type="button" data-act="gmPSpan" data-k="${k}" class="${k === sp ? 'on' : ''}" aria-pressed="${k === sp}">${l}</button>`).join('')}</div>
      <div class="sheet"><table class="gm-team gm-trend gm-praise"><thead><tr><th class="n">#</th><th>Dispatcher</th><th class="n">Times named</th><th class="n">Worked hard</th><th class="n">Thanks</th><th class="n">By different people</th><th class="n">Praise given</th><th></th></tr></thead><tbody>
      ${list.map((p) => { const s = p[sp]; shown += 1; if (s.n && (last === null || s.n !== last)) { rank = shown; last = s.n; }
        const notes = p.notes.filter((x) => x.day >= praise.from[sp]); const open = praiseOpen === p.id;
        return `<tr class="${s.n ? '' : 'none'}"><td class="n">${s.n ? rank : ''}</td><th scope="row"><a href="#/me?user=${p.id}">${esc(p.name)}</a>${s.n >= 4 && s.top * 2 > s.n ? `<small class="gm-pone">${s.top} of ${s.n} from one person</small>` : ''}</th>
        <td class="n"><b>${s.n}</b></td><td class="n">${s.day}</td><td class="n">${s.thanks}</td><td class="n">${s.from}</td><td class="n">${s.gave}</td>
        <td class="acts">${notes.length ? `<button type="button" class="linkbtn" data-act="gmPOpen" data-id="${p.id}" aria-expanded="${open}">${open ? 'Hide' : 'What they wrote'}</button>` : ''}</td></tr>
        ${open && notes.length ? `<tr class="gm-pnotes"><td></td><td colspan="7"><ul class="gm-kudos">${notes.map((k) => `<li><p>${esc(k.text)}</p><span>${esc(k.from)} · ${esc(dayText(k.day, { month: 'short', day: 'numeric' }))} · ${k.kind === 'day' ? 'Worked hard today' : 'Thanks'}</span></li>`).join('')}</ul>${s.n > notes.length ? `<p class="gm-tip">The latest ${notes.length} of ${s.n}.</p>` : ''}</td></tr>` : ''}`; }).join('') || '<tr><td colspan="8" class="hint">No dispatchers yet.</td></tr>'}
      </tbody></table></div>
      ${any ? '' : '<p class="gm-tip">Nobody was named in this period.</p>'}
`;
    } else if (tab === 'school') {
      body = `<p class="gm-tip">Truck school is open to everyone and is voluntary: ${school.total} short lessons in ${school.units.length} units. <a href="#/school">Open Truck school</a> · <a href="#/school/photos">Photos to approve</a></p>
      <div class="sheet"><table class="gm-team gm-trend ts-team"><thead><tr><th>Name</th><th>Lessons passed</th><th class="n">Units finished</th><th>Working on</th><th class="n">Reminders right</th><th>Last lesson</th></tr></thead><tbody>
      ${school.people.map((p) => `<tr class="${p.done ? '' : 'none'}"><th scope="row"><a href="#/me?user=${p.id}">${esc(p.name)}</a>${p.role === 'dispatcher' ? '' : ` <small class="mut">${esc(p.role)}</small>`}</th><td><span class="bar"><i style="width:${school.total ? Math.round((p.done / school.total) * 100) : 0}%"></i></span>${p.done} of ${school.total}</td><td class="n">${p.units}</td><td>${esc(p.at || (p.done ? 'Between units' : 'Not started'))}</td><td class="n">${p.seen ? `${p.seen - p.wrong} of ${p.seen}` : '–'}</td><td>${p.last ? esc(dayText(String(p.last).slice(0, 10), { month: 'short', day: 'numeric' })) : '–'}</td></tr>`).join('') || '<tr><td colspan="6" class="hint">Nobody yet.</td></tr>'}
      </tbody></table></div>
`;
    } else if (tab === 'said') {
      const said = []; r.people.forEach((p) => (p.said || []).forEach((v) => said.push([p, v])));
      body = `<p class="gm-tip">What each dispatcher said today.</p>
      ${r.stt ? '' : '<p class="gm-tip">Speech to text is not set up, so there is no text or summary yet: add OPENAI_API_KEY on Railway.</p>'}
      ${said.length ? `<ul class="gm-voices">${said.map(([p, v]) => `<li><span>${esc(p.name)}<small>${v.kind === 'improve' ? 'What I want to improve' : 'Audio note'} · ${mmss(v.seconds)}</small></span>${player(v)}${saidHtml(v)}</li>`).join('')}</ul>` : '<p class="gm-tip">No recordings yet today.</p>'}
`;
    } else if (tab === 'duels') {
      body = duels.duels.length ? `      ${duels.duels.length ? `<p class="gm-tip">Two dispatchers, one case, both answers.</p>${duels.duels.map((d) => `<details class="gm-past"><summary>${esc(d.a.name)} and ${esc(d.b.name)}: ${esc(d.title)} <small>${d.week === duels.week ? 'this week' : esc(dayText(d.week, { month: 'short', day: 'numeric' }))} · ${d.verdict ? (d.verdict.winner === 'Draw' ? 'a draw' : `won by ${esc(d.verdict.winner)}`) : d.a.text && d.b.text ? 'both answered' : d.a.text || d.b.text ? 'one answered' : 'no answer yet'}</small></summary>${d.verdict ? `<div class="gm-res info"><b>The coach: ${d.verdict.winner === 'Draw' ? 'a draw' : esc(d.verdict.winner) + ' answered better'} (${d.verdict.a} of 5 and ${d.verdict.b} of 5)</b>${esc(d.verdict.why)}</div>` : ''}
        ${[d.a, d.b].map((p) => `<div class="gm-mine"><b>${esc(p.name)}</b>${p.text ? esc(p.text) : 'No answer yet.'}</div>`).join('')}</details>`).join('')}` : ''}
` : '<p class="gm-tip">No duels yet.</p>';
    } else if (tab === 'shop') {
      body = shopAdminHtml(shop);
    } else if (tab === 'rules') {
      body = `      <p class="gm-tip">A dispatcher gets one of these cases only after you approve the rule as it is written here. The other ${rules.open} cases teach general habits (ask the missing question, think one step ahead, stay respectful) and state no company rule.</p>
      <ul class="gm-rules">${rules.cases.map((c) => `<li class="${c.approved ? 'ok' : ''}"><div><b>${esc(c.title)}</b><p>${esc(c.rule)}</p><span>${c.approved ? `Approved${c.by ? ' by ' + esc(c.by) : ''}: used in the training` : 'Not approved: not used in the training'}</span></div>
        <button type="button" class="btn ${c.approved ? 'plain' : 'primary'}" data-act="gmRule" data-id="${c.id}" data-on="${c.approved ? 0 : 1}">${c.approved ? 'Remove approval' : 'Approve'}</button></li>`).join('')}</ul>`;
    } else {
      body = `<p class="gm-tip">Accounts, reminders, the weekly digest and the knowledge base.</p>
      <form id="gmSetup" class="gm-setup">
        <div class="blk gm-botblk">${pic('bot-avatar', 56)}<b>Dispatchers make their own account</b>
          ${setup.link ? `<p>Send this link to a dispatcher. The bot asks the name and the email, makes the account and sends the password in the private chat.</p>
            <div class="lnk"><input type="text" readonly value="${esc(setup.link)}" id="gmJoinLink" aria-label="Invitation link"><button type="button" class="btn sm primary" data-act="gmCopyLink">Copy</button></div>`
          : `<p>${setup.botOn ? 'The bot is starting. Open this page again in a minute for the link.' : 'The Telegram bot is not running here, so there is no link. Use Add a dispatcher above.'}</p>`}</div>
        <div class="blk"><b>Reminders</b><label class="chk"><input type="checkbox" name="remind" ${setup.remind ? 'checked' : ''}> The bot reminds a dispatcher who has not finished today's training (working days only)</label>
          <div class="gm-tm">${[0, 1].map((i) => `<label>${i ? 'and at' : 'At'} <input type="time" name="t${i}" value="${esc(setup.remindAt[i] || '')}"></label>`).join('')}<span>team time</span></div></div>
        <div class="blk"><b>Weekly digest</b><label class="chk"><input type="checkbox" name="digest" ${setup.digest ? 'checked' : ''}> Every Monday at 09:00 the admins get last week in one message, from the bot and on the website</label>
          <button type="button" class="btn sm plain" data-act="gmDigest">Show last week's digest</button></div>
        <div class="blk"><b>Knowledge base</b><p>Dispatchers approve each other's entries. When this many say an entry is right, it goes into use without you. You can still approve or turn off any entry yourself.</p>
          <div class="gm-tm"><label>Approvals needed <input type="number" name="kbVotes" min="1" max="200" step="1" value="${setup.kbVotes}" style="width:76px"></label><span>${setup.dispatchers} dispatcher${setup.dispatchers === 1 ? ' has' : 's have'} an account${setup.kbVotes > setup.dispatchers - 1 ? '. With this number no entry can be approved by the team yet: the writer does not count' : ''}</span></div></div>
        <div class="blk"><b>Recordings</b><p>The audio is deleted after ${setup.keepDays} days. The text and the summary stay.</p></div>
        <div class="drow"><button class="btn primary">Save</button></div>
      </form>
`;
    }
    view.innerHTML = header('training') + `<main>${App.pageHead('Dispatcher training', 'Each dispatcher\'s daily training: about 25 minutes, seven parts.', '<button type="button" class="btn primary" data-act="gmAddDisp">Add a dispatcher</button> <a class="btn" href="#/daily">Try it yourself</a>')}
      ${nav}<div class="gm gm-tbody" style="max-width:none">${body}</div></main>`;
  }
  App.on('gmTShow', (b) => { teamShow = b.dataset.k; App.render(); });
  App.on('gmPSpan', (b) => { praiseSpan = b.dataset.k; App.render(); });
  App.on('gmPOpen', (b) => { praiseOpen = praiseOpen === +b.dataset.id ? 0 : +b.dataset.id; App.render(); });
  // a dispatcher's account: name, email and a password the admin hands over
  // who has his own sign-in, and who has used it
  const seenText = (at) => { const m = Math.max(0, Math.round((Date.now() - new Date(at).getTime()) / 60000)); return m < 2 ? 'now' : m < 60 ? m + ' min ago' : m < 1440 ? Math.round(m / 60) + ' h ago' : Math.round(m / 1440) + ' d ago'; };
  const accKind = (p) => p.noLogin ? 'none' : p.seenAt ? 'in' : 'never';
  const accState = (p) => { const k = accKind(p);
    return k === 'in' ? `<span class="gm-acc in" title="Has a sign-in and has used it">Signed in<small> · last seen ${seenText(p.seenAt)}${p.viaBot ? ' · account made through the bot' : ''}</small></span>`
      : k === 'never' ? `<span class="gm-acc never" title="Has an email and a password but has never opened the site">Has a login, never signed in${p.viaBot ? '<small> · made through the bot</small>' : ''}</span>`
      : '<span class="gm-acc none" title="The bot made this account from the driver groups. Nobody can sign in with it yet.">No login yet<small> · from Telegram</small></span>'; };
  const accSummary = (people) => { if (!people.length) return ''; const n = { in: 0, never: 0, none: 0 }; people.forEach((p) => { n[accKind(p)]++; });
    return `<p class="gm-accsum"><span class="gm-acc in">${n.in} signed in</span><span class="gm-acc never">${n.never} never signed in</span><span class="gm-acc none">${n.none} without a login</span><small>of ${people.length} dispatchers</small></p>`; };
  App.on('gmNotDisp', (b) => App.dialog(`<div class="gm-dlg"><h2>${esc(b.dataset.name)} is not a dispatcher?</h2>
      <p>Use this for a driver or a fleet owner the bot took for a dispatcher. The account is switched off: no sign-in, no place in the leaderboard, duels or team lists, and the bot stops reading this Telegram account as a dispatcher. Nothing is deleted, and you can undo it under "Switched off" on this page.</p>
      <div class="drow"><button type="button" class="btn primary" data-act="gmNotDispYes" data-id="${+b.dataset.id}">Switch off</button><button type="button" class="btn plain" data-act="closeDialog">Cancel</button></div></div>`));
  const dispSwitch = async (b, on) => { b.disabled = true; try { await api('/api/train/off', { method: 'POST', body: { id: +b.dataset.id, on } }); document.getElementById('dlg')?.close(); toast(on ? 'A dispatcher again' : 'Switched off'); App.render(); } catch (e) { b.disabled = false; toast(e.message || 'Could not save', true); } };
  App.on('gmNotDispYes', (b) => dispSwitch(b, false));
  App.on('gmDispOn', (b) => dispSwitch(b, true));
  App.on('gmAddDisp', () => App.dialog(`<form id="gmDisp" class="dform"><h2>Add a dispatcher</h2>
      <label class="fld">Name<input name="name" type="text" required maxlength="80" autocomplete="off"></label>
      <label class="fld">Email (they sign in with it)<input name="email" type="email" required autocomplete="off"></label>
      <label class="fld">Password<input name="password" type="text" minlength="10" required autocomplete="off" placeholder="At least 10 characters"></label>
      <p class="hint">Give the email and the password to the dispatcher yourself. They open this website on the phone, sign in, and land on their profile with the daily training. They can change the password after signing in.</p>
      <p class="err" id="gmDispErr" role="alert"></p><div class="drow"><button class="btn primary">Create account</button><button type="button" class="btn plain" data-act="closeDialog">Cancel</button></div></form>`, (d) => {
    d.querySelector('#gmDisp').onsubmit = async (e) => { e.preventDefault(); const b = Object.fromEntries(new FormData(e.target)); b.role = 'dispatcher';
      try { await api('/api/users', { method: 'POST', body: b }); d.close(); toast(b.name + ' can now sign in'); App.go('#/training'); App.render && App.render(); } catch (err) { d.querySelector('#gmDispErr').textContent = err.message; } };
  }));
  // the set-up card on the Dispatcher training page
  document.addEventListener('submit', async (e) => {
    const f = e.target.closest && e.target.closest('#gmSetup'); if (!f) return; e.preventDefault();
    try { await api('/api/train/setup', { method: 'POST', body: { remind: f.remind.checked, digest: f.digest.checked, remindAt: [f.t0.value, f.t1.value].filter(Boolean), kbVotes: +f.kbVotes.value } }); toast('Saved'); App.render(); } catch (err) { toast(err.message, true); }
  });
  App.on('gmCopyLink', async () => { const i = document.getElementById('gmJoinLink'); if (!i) return; try { await navigator.clipboard.writeText(i.value); toast('Link copied'); } catch (e) { i.select(); toast('Select the link and copy it', true); } });
  App.on('gmDigest', async () => { const r = await api('/api/train/digest'); const d = document.createElement('div'); d.innerHTML = String(r.html || 'Nothing to show yet.').replace(/\n/g, '<br>');
    d.querySelectorAll('*').forEach((n) => { if (!['B', 'BR'].includes(n.tagName)) n.replaceWith(document.createTextNode(n.textContent)); });
    App.dialog(`<div class="dform"><h2>Last week's digest</h2><div class="gm-digest">${d.innerHTML}</div><div class="drow"><button type="button" class="btn plain" data-act="closeDialog">Close</button></div></div>`); });
  App.on('gmRule', async (b) => { const on = b.dataset.on === '1'; await api('/api/train/rules', { method: 'POST', body: { id: b.dataset.id, approved: on } }); toast(on ? 'Approved. Dispatchers can get this case now.' : 'Approval removed'); App.go('#/training'); });
  document.addEventListener('click', (e) => { const r = e.target.closest('table.gm-team tr[data-u]'); if (r && !e.target.closest('a, button')) App.go('#/me?user=' + r.dataset.u); });

  // =====================================================================================================
  // The knowledge base, built by the dispatchers (#/know)
  // =====================================================================================================
  let K = null; let KD = { answer: '', q: '', a: '', dup: null, where: '' };
  const dupHtml = (where) => (KD.dup && KD.where === where ? `<div class="gm-res no"><b>This is already in the knowledge base</b>"${esc(KD.dup.question)}"${KD.dup.by ? `, added by ${esc(KD.dup.by)}` : ''}. Add something that is not there yet: a different situation, or advice the entry does not have.</div>` : '');
  // the comments; a full one can be voted the answer, and with enough votes it replaces the entry's answer
  const notesHtml = (n) => (n && n.length ? `<ul class="gm-cm">${n.map((c) => `<li><b>${esc(c.by)}${c.mine ? ' (you)' : ''}</b>${esc(c.text)}${c.answer && K ? `<div class="gm-cmv">${c.votes ? `<span class="gm-pill${c.voted ? ' ok' : ''}">${c.votes} of ${K.need}</span>` : '<span></span>'}${K.canVote && !c.mine ? (c.voted ? `<button type="button" class="btn sm plain" data-act="knCVote" data-id="${c.id}" data-on="0">You chose this · take it back</button>` : `<button type="button" class="btn sm plain" data-act="knCVote" data-id="${c.id}" data-on="1">This is the right answer</button>`) : ''}</div>` : ''}</li>`).join('')}</ul>` : '');
  App.on('knNote', (b) => App.dialog(`<form class="dform" id="knNoteF" data-id="${+b.dataset.id}"><h2>Comment on this entry</h2><p class="hint">If you would do it differently, write your whole answer. Teammates can vote for it, and with ${K ? K.need : 'enough'} votes it becomes the answer.</p><label class="fld">What would you add, or do differently?<textarea name="text" maxlength="500" rows="4" required placeholder="Like: I call the yard first, because the photo often does not show the row number"></textarea></label>
    <p class="hint">The writer and the team see it with your name. The writer can improve the entry.</p><div class="drow"><button class="btn primary">Add the comment</button><button type="button" class="btn plain" data-act="closeDialog">Cancel</button></div></form>`));
  App.on('knEdit', (b) => { const x = K.mine.find((y) => y.id === +b.dataset.id); if (!x) return;
    App.dialog(`<form class="dform wide" id="knEditF" data-id="${x.id}"><h2>Improve your answer</h2><p class="hint">${esc(x.question)}</p><label class="fld">What to do, and why<textarea name="text" maxlength="1500" rows="8" required>${esc(x.answer)}</textarea></label>
      <p class="hint">${x.votes ? `The ${x.votes} approval${x.votes === 1 ? '' : 's'} so far start again, because teammates approved the old text.` : 'You can change it until it is approved.'}</p><div class="drow"><button class="btn primary">Save</button><button type="button" class="btn plain" data-act="closeDialog">Cancel</button></div></form>`); });
  async function viewKnow() {
    const live = App.drawing(); K = await api('/api/train/kb'); if (!live()) return; document.title = 'Build the knowledge base · FleetHire'; drawKnow();
  }
  function drawKnow() {
    const k = K; const left = Math.max(0, k.dayMax - k.today);
    view.innerHTML = header('know') + `<main><div class="gm gm-run">
      <a class="back" href="#/me">← My profile</a>
      <section class="gm-part"><p class="gm-kick">Knowledge base<span>${num(k.xp)} XP earned</span></p><h1>Write down what you know</h1>
        <p class="gm-tip" style="margin:0">Every entry carries your name and helps the next dispatcher. +${k.points.add} XP when you add one${left ? ` (${left} more today)` : ' (today\'s limit is reached, you can still add)'}, +${k.points.approved} XP when it is approved: by ${k.need} dispatchers, or by an admin. General know-how only: no single loads, no numbers to remember.</p></section>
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
      ${k.review.length ? `<h2>Approve what teammates wrote <small>${k.need} approvals put an entry into use</small></h2>
      <ul class="gm-know">${k.review.map((x) => `<li><div class="hd"><b>${esc(x.question)}</b><span class="gm-pill ${x.voted ? 'ok' : 'warn'}">${x.votes} of ${k.need}</span></div><p>${esc(x.answer)}</p>
        <div class="gm-vt"><span>${x.by ? `By <a href="#/me?user=${x.byId}">${esc(x.by)}</a>` : ''}</span>${k.canVote ? (x.voted ? `<button type="button" class="btn sm plain" data-act="knVote" data-id="${x.id}" data-on="0">You approved · take it back</button>` : `<button type="button" class="btn sm primary" data-act="knVote" data-id="${x.id}" data-on="1">This is right</button>`) : ''}</div>
        ${notesHtml(x.notes)}<button type="button" class="linkbtn gm-cmb" data-act="knNote" data-id="${x.id}">${x.notes.length ? 'Add a comment' : 'I do it differently: comment'}</button></li>`).join('')}</ul>
      <p class="gm-tip" style="margin:8px 0 0">Approve only what you would tell a new dispatcher yourself. If a comment has it better, choose the comment instead: you have one vote per question, and the answer or comment that gets ${k.need} votes first goes into the knowledge base. If none is right, write your own answer as a comment.</p>` : ''}
      <h2>Your entries <small><a href="#/kb">Read the whole knowledge base</a></small></h2>
      ${k.mine.length ? `<ul class="gm-know">${k.mine.map((x) => `<li><div class="hd"><b>${esc(x.question)}</b><span class="gm-pill ${x.state === 'use' ? 'ok' : x.state === 'wait' ? 'warn' : ''}">${x.state === 'use' ? 'Approved' : x.state === 'wait' ? `Waiting · ${x.votes} of ${k.need}` : 'Turned off'}</span></div><p>${esc(x.answer)}</p>${x.state === 'wait' ? notesHtml(x.notes) + `<div class="gm-vt"><span>${x.notes.length ? 'Teammates commented. You can improve the answer.' : ''}</span><button type="button" class="btn sm plain" data-act="knEdit" data-id="${x.id}">Improve the answer</button></div>` : ''}</li>`).join('')}</ul>` : `<div class="gm-card gm-nothing">${pic('empty-knowledge', 120)}<b>Nothing yet</b><p>Answer the question above: that is your first entry.</p></div>`}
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
  App.on('knVote', async (b) => { b.disabled = true;
    try { const r = await api('/api/train/kb/' + b.dataset.id + '/vote', { method: 'POST', body: { on: b.dataset.on === '1' } }); toast(r.approved ? 'Approved by the team. It is in the knowledge base now.' : b.dataset.on === '1' ? `Counted: ${r.votes} of ${r.need}` : 'Taken back'); }
    catch (e) { toast(e.message || 'Could not save', true); }
    const y = window.scrollY; K = await api('/api/train/kb'); drawKnow(); window.scrollTo(0, y); });
  App.on('knCVote', async (b) => { b.disabled = true;
    try { const r = await api('/api/train/kb/comments/' + b.dataset.id + '/vote', { method: 'POST', body: { on: b.dataset.on === '1' } }); toast(r.approved ? 'Chosen by the team. This answer is in the knowledge base now.' : b.dataset.on === '1' ? `Counted: ${r.votes} of ${r.need}` : 'Taken back'); }
    catch (e) { toast(e.message || 'Could not save', true); }
    const y = window.scrollY; K = await api('/api/train/kb'); drawKnow(); window.scrollTo(0, y); });
  App.on('knSkip', async (b) => { b.disabled = true; const r = await api('/api/train/kb/skip', { method: 'POST', body: {} }); K.ask = r.ask; KD.answer = ''; KD.dup = null; drawKnow(); });
  // =====================================================================================================
  // The app shell for dispatchers on a phone: a bottom bar, the home-screen install, small animations
  // =====================================================================================================
  const TABS = [['#/me', 'Home', 'M3 11l9-8 9 8M5 10v10h5v-6h4v6h5V10', 'feedback'], ['#/daily', 'Training', 'M13 2L4 14h7l-1 8 9-12h-7z', 'training,duel'], ['#/know', 'Knowledge', 'M4 5a2 2 0 012-2h13v16H6a2 2 0 00-2 2zM19 19v2H6', 'know'], ['#/school', 'School', 'M2 9l10-5 10 5-10 5zM6 11.5V16c0 1.4 2.7 2.8 6 2.8s6-1.4 6-2.8v-4.5M22 9v6', 'school']];
  let nudgeAt = 0, nudge = {};
  const inApp = () => !!(S.me && S.me.role === 'dispatcher');
  function tabs() {
    let n = document.getElementById('gmTabs'); const on = inApp(); document.body.classList.toggle('gm-app', on);
    if (!on) { if (n) n.remove(); return; }
    if (!n) { n = document.createElement('nav'); n.id = 'gmTabs'; n.className = 'gm-tabs'; n.setAttribute('aria-label', 'Main');
      n.innerHTML = TABS.map(([h, t, p, k]) => `<a href="${h}" data-k="${k}"><span><svg viewBox="0 0 24 24" width="23" height="23" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${p}"/></svg><i hidden></i></span>${t}</a>`).join('')
        + '<button type="button" id="gmMore"><span><svg viewBox="0 0 24 24" width="23" height="23" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"/></svg></span>More</button>';
      document.body.appendChild(n);
      n.querySelector('#gmMore').addEventListener('click', () => { const b = document.querySelector('.navbtn'); if (b) { window.scrollTo({ top: 0 }); b.click(); } }); }
    const path = location.hash.split('?')[0]; const mate = location.hash.includes('?user=');
    n.querySelectorAll('a').forEach((a) => { const h = a.getAttribute('href'); const here = (h === path || (h === '#/school' && path.startsWith('#/school/')) || (h === '#/daily' && path === '#/duel')) && !(mate && path === '#/me'); a.classList.toggle('on', here); if (here) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
      const dot = a.querySelector('i'), k = a.dataset.k; dot.hidden = !(k && k.split(',').some((x) => nudge[x])) || here; });
    if (Date.now() - nudgeAt > 60000) { nudgeAt = Date.now(); api('/api/train/nudge').then((r) => { nudge = r || {}; tabs(); }).catch(() => {}); }
  }
  window.addEventListener('hashchange', () => setTimeout(tabs, 0));
  new MutationObserver(() => { tabs(); }).observe(document.getElementById('app'), { childList: true });
  // XP earned: a small burst of colour from the message
  function burst(el) { if (calm()) return; const r = el.getBoundingClientRect(); const box = document.createElement('div'); box.className = 'gm-burst'; box.style.left = (r.left + r.width / 2) + 'px'; box.style.top = r.top + 'px';
    for (let i = 0; i < 16; i++) { const s = document.createElement('i'); const a = (Math.PI * 2 * i) / 16 + Math.random() * 0.4, d = 46 + Math.random() * 54; s.style.setProperty('--x', Math.cos(a) * d + 'px'); s.style.setProperty('--y', (Math.sin(a) * d - 34) + 'px'); s.style.background = ['#E8B321', '#19A974', '#fff', '#5B8DEF'][i % 4]; box.appendChild(s); }
    document.body.appendChild(box); setTimeout(() => box.remove(), 950); }
  const toastEl = document.getElementById('toast');
  if (toastEl) new MutationObserver(() => { if (!toastEl.hidden && !toastEl.classList.contains('bad') && /[+][0-9]+ XP/.test(toastEl.textContent)) { toastEl.classList.remove('pop'); void toastEl.offsetWidth; toastEl.classList.add('pop'); burst(toastEl); } }).observe(toastEl, { childList: true, attributes: true, attributeFilter: ['hidden'] });
  // the home screen: Android offers the install itself, an iPhone needs two taps that we explain once
  let installEvt = null; window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEvt = e; const c = document.getElementById('gmInstall'); if (c) c.outerHTML = installHtml(); });
  const standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  function installHtml() {
    let off = false; try { off = localStorage.getItem('gmInstallOff') === '1'; } catch (e) { /* storage off */ }
    if (!inApp() || standalone() || off || innerWidth > 900) return '';
    const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
    if (!installEvt && !ios) return '';
    return `<section class="gm-install" id="gmInstall"><b>Put FleetHire on your home screen</b><p>${installEvt ? 'It opens like an app, full screen, with one tap.' : 'Tap the Share button below, then "Add to Home Screen". It opens like an app, full screen.'}</p>
      <div>${installEvt ? '<button type="button" class="btn sm primary" data-act="gmInstall">Add to home screen</button>' : ''}<button type="button" class="btn sm plain" data-act="gmInstallOff">Not now</button></div></section>`;
  }
  App.on('gmInstall', async () => { if (!installEvt) return; installEvt.prompt(); try { await installEvt.userChoice; } catch (e) { /* closed */ } installEvt = null; const c = document.getElementById('gmInstall'); if (c) c.remove(); });
  App.on('gmInstallOff', () => { try { localStorage.setItem('gmInstallOff', '1'); } catch (e) { /* storage off */ } const c = document.getElementById('gmInstall'); if (c) c.remove(); });
  // =====================================================================================================
  // Wow: the level-up screen, rare badges, the live line, the month as a story, the reward shop
  // =====================================================================================================
  const monthName = (ym) => new Date(ym + '-15T12:00:00Z').toLocaleDateString('en-US', { month: 'long', timeZone: 'UTC' });
  const partyQ = [];
  function celebrate(o) { partyQ.push(o); if (partyQ.length === 1) showParty(); }
  function showParty() {
    const o = partyQ[0]; if (!o) return; const d = document.createElement('div'); d.className = 'gm-party'; d.setAttribute('role', 'dialog'); d.setAttribute('aria-label', o.kicker + ': ' + o.title);
    d.innerHTML = `<div class="in"><p class="k">${esc(o.kicker)}</p>${o.img ? `<div class="orb art"><img src="${esc(o.img)}" alt="" width="190" height="190"></div>` : `<div class="orb"><b>${esc(o.big)}</b></div>`}<h2>${esc(o.title)}</h2><p>${esc(o.sub)}</p><button type="button" class="gm-go">Continue</button></div>`;
    document.body.appendChild(d); const orb = d.querySelector('.orb'); setTimeout(() => { if (d.isConnected) burst(orb); }, 350); setTimeout(() => { if (d.isConnected) burst(orb); }, 900);
    const b = d.querySelector('button'); b.focus(); b.addEventListener('click', () => { d.remove(); partyQ.shift(); showParty(); });
  }
  // a new level since the last visit on this phone, and any rare badge just found
  function levelCheck(r) {
    const k = 'gmLvl' + r.person.id; let was = 0; try { was = +localStorage.getItem(k) || 0; localStorage.setItem(k, String(r.level.n)); } catch (e) { was = 0; }
    if (was && r.level.n > was) celebrate({ kicker: 'Level up', big: String(r.level.n), img: `/img/art/level-${Math.max(1, Math.min(10, r.level.n))}.webp`, title: r.level.name, sub: r.level.next ? `${num(r.level.next - r.xp.total)} XP to ${r.level.nextName}.` : 'The top level. Nobody is above you.' });
    const kb = 'gmBest' + r.person.id, cur = r.streak ? r.streak.current : 0; let had = 0; try { had = +localStorage.getItem(kb) || 0; if (r.streak) localStorage.setItem(kb, String(Math.max(had, r.streak.best))); } catch (e) { had = 0; }
    if (had && cur >= 3 && cur > had) celebrate({ kicker: 'New record', big: String(cur), img: '/img/art/moment-streak-record.webp', title: `${cur} days in a row`, sub: 'Your longest streak so far. Come back tomorrow to make it longer.' });
    for (const s of (r.secrets ? r.secrets.earned : [])) if (s.fresh) celebrate({ kicker: 'Rare badge found', big: '◆', img: RARE_ART.has(s.id) ? `/img/badges/rare-${s.id}.webp` : '', title: s.name, sub: `${s.what}. ${s.holders} of ${r.secrets.team} dispatchers have it. +${r.secrets.xp} XP.` });
  }
  function secretsHtml(s, mine) {
    if (!s || (!mine && !s.earned.length)) return '';
    return `<h2>Rare badges <small>${s.earned.length} found${mine ? ` · ${s.hidden} still hidden` : ''}</small></h2><ul class="gm-rare">${s.earned.map((x) => `<li class="got${RARE_ART.has(x.id) ? ' art' : ''}">${RARE_ART.has(x.id) ? `<img src="/img/badges/rare-${esc(x.id)}.webp" alt="" loading="lazy" width="60" height="60">` : '<i aria-hidden="true">◆</i>'}<span><b>${esc(x.name)}</b>${esc(x.what)}<small>${x.holders} of ${s.team} dispatchers have it</small></span></li>`).join('')}
      ${mine && s.hidden ? `<li><i aria-hidden="true">?</i><span><b>${s.hidden} hidden badge${s.hidden === 1 ? '' : 's'}</b>Nobody is told how to earn them. You find out when you do.</span></li>` : ''}</ul>`;
  }
  // what teammates just did, one line at a time
  let liveT = null;
  async function liveLine() {
    clearInterval(liveT); const el = document.getElementById('gmLive'); if (!el) return; let ev = [];
    try { ev = (await api('/api/train/live')).events || []; } catch (e) { return; } if (!ev.length || !el.isConnected) return;
    const ago = (t) => { const m = Math.max(1, Math.round((Date.now() - new Date(t)) / 60000)); return m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : 'yesterday'; };
    let i = 0; const show = () => { if (!el.isConnected) return clearInterval(liveT); const e = ev[i % ev.length]; i++; el.classList.remove('in'); void el.offsetWidth; el.innerHTML = `<i></i><span>${esc(e.text)}</span><small>${ago(e.at)}</small>`; el.classList.add('in'); };
    el.hidden = false; show(); if (ev.length > 1) liveT = setInterval(show, 4200);
  }
  // ----- the month as a story (#/story): a few full screens, tap to go on -----
  function storyClose() { const o = document.getElementById('gmStory'); if (o) o.remove(); document.body.classList.remove('gm-story-on'); }
  window.addEventListener('hashchange', () => { if (!location.hash.startsWith('#/story')) storyClose(); });
  async function viewStory(params) {
    const live = App.drawing(); const m = params.get('month'); const r = await api('/api/train/story' + (m ? '?month=' + encodeURIComponent(m) + (params.get('now') ? '&now=1' : '') : '')); if (!live()) return; const s = r.story;
    document.title = 'Your month · FleetHire'; storyClose();
    view.innerHTML = header('me') + `<main><div class="gm gm-run"><a class="back" href="#/me">← My profile</a><section class="gm-part"><h1>${s ? 'Your ' + esc(monthName(s.month)) : 'No story yet'}</h1>
      <p class="gm-tip" style="margin:0">${s ? 'Your month in a few screens.' : 'It appears at the start of a month, when the month before has at least one finished training.'}</p>${s ? '<button type="button" class="gm-next" data-act="stAgain">Play it</button>' : ''}</section></div></main>`;
    if (!s) return; const M = monthName(s.month); const S2 = [];
    S2.push(['Your ' + M, String(s.days), s.days === 1 ? 'training finished' : 'trainings finished', `${num(s.xp)} XP in one month, ${firstName(s.name)}.`]);
    S2.push(['Your best day', String(s.best.score), 'out of 100', `${dayText(s.best.day, { weekday: 'long', month: 'long', day: 'numeric' })}. Your average for the month was ${s.avg}.`]);
    if (s.strongest) S2.push(['Your strongest skill', s.strongest.pct + '%', s.strongest.name, 'This is where teammates can learn from you.']);
    if (s.grew) S2.push(['What grew most', '+' + s.grew.up, s.grew.name, `From ${s.grew.from}% the month before to ${s.grew.to}%.`]);
    if (s.thanks.count) S2.push(['Your team noticed', String(s.thanks.count), s.thanks.count === 1 ? 'time a teammate thanked you' : 'times teammates thanked you', `"${s.thanks.text}" (${s.thanks.from})`]);
    if (s.kb || s.duels) S2.push(['You gave back', String(s.kb + s.duels), 'things for the team', [s.kb ? `${s.kb} knowledge entr${s.kb === 1 ? 'y' : 'ies'} approved` : '', s.duels ? `${s.duels} duel${s.duels === 1 ? '' : 's'} answered` : ''].filter(Boolean).join(', ') + '.']);
    if (s.said) S2.push(['In your own words', '"', 'from your audio notes', s.said]);
    S2.push(['Where you stand', String(s.level.n), 'Level ' + s.level.n + ' · ' + s.level.name, s.level.next ? `${num(s.level.next - s.level.xp)} XP to ${s.level.nextName}. See you next month.` : 'The top level. See you next month.']);
    storySlides = S2; storyPlay();
  }
  let storySlides = [];
  function storyPlay() {
    storyClose(); if (!storySlides.length) return; let i = 0; const o = document.createElement('div'); o.id = 'gmStory'; o.className = 'gm-story'; document.body.appendChild(o); document.body.classList.add('gm-story-on');
    const draw = () => { const [k, big, unit, line] = storySlides[i];
      o.innerHTML = `<ol class="sbars">${storySlides.map((_, j) => `<li class="${j < i ? 'done' : j === i ? 'cur' : ''}"><i></i></li>`).join('')}</ol><button type="button" class="x" aria-label="Close">×</button>
        <div class="sl c${i % 4}"><p class="k">${esc(k)}</p><b class="big">${esc(big)}</b><p class="u">${esc(unit)}</p><p class="l">${esc(line)}</p></div><p class="hint">${i + 1 < storySlides.length ? 'Tap to go on' : 'Tap to close'}</p>`;
      o.querySelector('.x').addEventListener('click', (e) => { e.stopPropagation(); storyClose(); });
      const cur = o.querySelector('.sbars .cur i'); if (cur) cur.addEventListener('animationend', next); };
    const next = () => { if (i + 1 >= storySlides.length) return storyClose(); i++; draw(); };
    o.addEventListener('click', (e) => { if (e.clientX < innerWidth * 0.28 && i > 0) { i--; draw(); } else next(); });
    draw();
  }
  App.on('stAgain', storyPlay);
  App.route(/^#[/]story$/, viewStory);
  // ----- the reward shop (#/shop) -----
  async function viewShop() {
    const live = App.drawing(); const r = await api('/api/train/shop'); if (!live()) return; document.title = 'Reward shop · FleetHire';
    const pill = { wait: ['warn', 'Waiting for approval'], given: ['ok', 'Yours'], refused: ['', 'Not approved, XP returned'] };
    view.innerHTML = header('shop') + `<main><div class="gm gm-run">
      <a class="back" href="#/me">← My profile</a>
      <section class="gm-part gm-wallet"><p class="gm-kick">Reward shop<span>${num(r.earned)} XP earned in all</span></p><h1><i aria-hidden="true"></i>${num(r.balance)}<small>XP to spend</small></h1>
        <p class="gm-tip" style="margin:0">Spending does not lower your level: the level counts everything you ever earned. Your manager approves each request.</p></section>
      <h2>Rewards</h2>
      ${r.rewards.length ? `<ul class="gm-shop">${r.rewards.map((x) => { const short = x.cost - r.balance; return `<li class="${!x.left ? 'taken' : short > 0 ? 'far' : 'can'}"><i class="ic art" aria-hidden="true">${rewardPic(x.name)}</i><div><b>${esc(x.name)}</b>${x.note ? `<p>${esc(x.note)}</p>` : ''}<small>${x.perMonth === 1 ? 'Once a month' : x.perMonth + ' times a month'}</small>${x.left && short > 0 ? `<span class="bar"><u style="width:${Math.max(4, Math.min(100, Math.round((r.balance / x.cost) * 100)))}%"></u></span>` : ''}</div>
        <div class="buy"><span>${num(x.cost)} XP</span>${!x.left ? '<em>Taken this month</em>' : short > 0 ? `<em>${num(short)} XP to go</em>` : `<button type="button" class="btn sm primary" data-act="shBuy" data-id="${x.id}" data-name="${esc(x.name)}" data-cost="${x.cost}">Get it</button>`}</div></li>`; }).join('')}</ul>`
        : `<div class="gm-card gm-nothing">${pic('shop-empty', 120)}<b>Nothing is offered yet</b><p>Your manager adds the rewards. Your XP keeps adding up until then.</p></div>`}
      ${r.orders.length ? `<h2>Your requests</h2><ul class="gm-know">${r.orders.map((o) => `<li><div class="hd"><b>${esc(o.name)} <small style="font-weight:500">· ${num(o.cost)} XP</small></b><span class="gm-pill ${pill[o.state][0]}">${pill[o.state][1]}</span></div></li>`).join('')}</ul>` : ''}
    </div></main>`;
  }
  App.on('shBuy', (b) => App.dialog(`<div class="gm-dlg"><h2>${esc(b.dataset.name)}</h2><p>This takes <b>${num(+b.dataset.cost)} XP</b> from what you can spend. Your level stays. Your manager approves the request.</p>
      <div class="drow"><button type="button" class="btn primary" data-act="shBuyYes" data-id="${+b.dataset.id}">Ask for it</button><button type="button" class="btn plain" data-act="closeDialog">Cancel</button></div></div>`));
  App.on('shBuyYes', async (b) => { b.disabled = true;
    try { await api('/api/train/shop/buy', { method: 'POST', body: { id: +b.dataset.id } }); document.getElementById('dlg')?.close(); toast('Asked. Your manager approves it.'); App.render(); } catch (e) { b.disabled = false; toast(e.message || 'Could not ask', true); } });
  App.route(/^#[/]shop$/, viewShop);
  // the admin's side of the shop, on the Dispatcher training page
  let SHOP = null;
  const shopAdminHtml = (shop) => { SHOP = shop; const wait = shop.orders.filter((o) => o.state === 'wait'), done = shop.orders.filter((o) => o.state !== 'wait').slice(0, 8);
    return `<h2>Reward shop <small>what dispatchers get for their XP</small></h2>
      ${wait.length ? `<ul class="gm-know" style="margin-bottom:10px">${wait.map((o) => `<li><div class="hd"><b>${esc(o.who)} asks for: ${esc(o.name)} <small style="font-weight:500">· ${num(o.cost)} XP</small></b></div>
        <div class="gm-vt"><span>${esc(dayText(String(o.at).slice(0, 10)))}</span><span><button type="button" class="btn sm primary" data-act="shDecide" data-id="${o.id}" data-give="1">Given</button> <button type="button" class="btn sm plain" data-act="shDecide" data-id="${o.id}" data-give="0">Refuse</button></span></div></li>`).join('')}</ul>` : ''}
      <div class="gm-card" style="overflow-x:auto"><table class="gm-team gm-trend"><thead><tr><th>Reward</th><th class="n">Price</th><th class="n">A month, each</th><th>Offered</th><th></th></tr></thead><tbody>
        ${shop.rewards.map((x) => `<tr><td><b>${esc(x.name)}</b>${x.note ? `<br><span class="small mut">${esc(x.note)}</span>` : ''}</td><td class="n">${num(x.cost)} XP</td><td class="n">${x.perMonth}</td><td>${x.active ? '<span class="gm-pill ok">Yes</span>' : '<span class="gm-pill">No</span>'}</td><td><button type="button" class="btn sm" data-act="shEdit" data-id="${x.id}">Edit</button></td></tr>`).join('') || '<tr><td colspan="5" class="hint">No reward yet. Add what you are ready to give: a later start, first pick of a day off, lunch, a bonus.</td></tr>'}
      </tbody></table></div><button type="button" class="btn sm primary" style="margin-top:8px" data-act="shEdit" data-id="0">Add a reward</button>
      ${done.length ? `<p class="small mut" style="margin:10px 2px 0">Lately: ${done.map((o) => `${esc(o.who)}, ${esc(o.name)} (${o.state === 'given' ? 'given' : 'refused'})`).join(' · ')}</p>` : ''}`; };
  App.on('shDecide', async (b) => { b.disabled = true; try { await api('/api/train/shop/order/' + b.dataset.id, { method: 'POST', body: { give: b.dataset.give === '1' } }); toast(b.dataset.give === '1' ? 'Marked as given. The dispatcher is told.' : 'Refused. The XP went back.'); App.render(); } catch (e) { toast(e.message, true); } });
  App.on('shEdit', (b) => { const x = (SHOP ? SHOP.rewards : []).find((y) => y.id === +b.dataset.id) || { id: 0, name: '', note: '', cost: 500, perMonth: 1, active: true };
    App.dialog(`<form class="dform" id="shRewardF" data-id="${x.id}"><h2>${x.id ? 'Edit the reward' : 'Add a reward'}</h2>
      <label class="fld">What they get<input type="text" name="name" maxlength="80" required value="${esc(x.name)}" placeholder="Like: start one hour later on a day you choose"></label>
      <label class="fld">Details (optional)<input type="text" name="note" maxlength="300" value="${esc(x.note)}" placeholder="Like: agree the day with your manager first"></label>
      <label class="fld">Price in XP<input type="number" name="cost" min="10" step="10" required value="${x.cost}"></label>
      <label class="fld">How many times a month one dispatcher can take it<input type="number" name="per" min="1" max="31" required value="${x.perMonth}"></label>
      <label class="chk"><input type="checkbox" name="active" ${x.active ? 'checked' : ''}> Offered in the shop now</label>
      <p class="hint">A full training day gives up to 100 XP, so 500 XP is about a week of full trainings.</p>
      <div class="drow"><button class="btn primary">Save</button><button type="button" class="btn plain" data-act="closeDialog">Cancel</button></div></form>`); });
  document.addEventListener('submit', async (e) => { const f = e.target; if (!f || f.id !== 'shRewardF') return; e.preventDefault();
    try { await api('/api/train/shop/reward', { method: 'POST', body: { id: +f.dataset.id || undefined, name: f.name.value, note: f.note.value, cost: +f.cost.value, perMonth: +f.per.value, active: f.active.checked } }); const d = document.getElementById('dlg'); if (d && d.open) d.close(); toast('Saved'); App.render(); } catch (err) { toast(err.message, true); } });
  App.route(/^#\/know$/, viewKnow);
  App.route(/^#\/me$/, viewMe);
  App.route(/^#\/daily$/, viewDaily);
  App.route(/^#\/tickets$/, viewTickets);
  App.route(/^#\/training$/, viewTeam);
})();
