// The list on the left, the opened driver on the right (Leads and Onboarding), so moving from one driver to the
// next is one click. Each page registers itself with App.wl.add(name, {...}):
//   side()  the left side as HTML      bind()  its handlers      sync(keep)  loads and draws the rows
//   ids()   the drivers in the list, in order      more()  loads the next part, true if there was one
//   home()  what the right side says while nobody is open      hash  the page's own address
(() => {
  const { $, $$, view, header, go, on, toast } = App;
  const modes = {}; let y = 0; // y: where the list was on a phone, where the driver covers it
  const W = App.wl = { id: null, add(name, m) { modes[name] = m; } };
  const pref = (name) => 'wlTable:' + name;
  W.table = (name) => { try { return localStorage.getItem(pref(name)) === '1'; } catch (e) { return false; } };
  on('wlTable', (b) => { try { localStorage.setItem(pref(b.dataset.mode), b.dataset.v); } catch (e) { /* storage blocked: the list stays */ } go(modes[b.dataset.mode].hash); });
  W.toggle = (name, toTable) => `<button type="button" class="btn plain${toTable ? ' sm' : ' lg'}" data-act="wlTable" data-mode="${name}" data-v="${toTable ? 1 : 0}" title="${toTable ? 'Every column in one wide table' : 'The list on the left, the driver on the right'}">${toTable ? 'Table' : 'List view'}</button>`;
  W.mode = () => { const el = $('#wl'); return el ? el.dataset.mode : ''; };
  const small = () => matchMedia('(max-width:900px)').matches;

  // Draws the two sides, or keeps them when they are already there (the list does not move). True when it drew them.
  W.show = (name) => {
    if (W.mode() === name) return false;
    const m = modes[name]; y = 0; W.id = null;
    view.innerHTML = header(name) + `<main class="wl" id="wl" data-mode="${name}"><aside class="wlside" aria-label="${m.label}">${m.side()}</aside><section class="wlpane" id="wlpane" aria-live="off"></section></main>`;
    m.bind(); W.ready = Promise.resolve(m.sync(false));
    return true;
  };
  W.isOpen = (id) => !!W.mode() && W.id === +id;
  W.sync = () => { const m = modes[W.mode()]; return m ? m.sync(true) : null; };
  // Nobody open: the right side is a start page; on a phone the list comes back where it was
  W.home = () => {
    const was = $('#wl').classList.contains('open'); W.id = null; $('#wl').classList.remove('open');
    W.drawHome(); W.mark(); if (was) window.scrollTo(0, small() ? y : 0);
  };
  W.drawHome = () => { if (W.id === null && $('#wlpane')) $('#wlpane').innerHTML = `<div class="wlhome">${modes[W.mode()].home()}</div>`; };
  W.open = (id) => {
    const el = $('#wl'); if (!el.classList.contains('open')) { y = window.scrollY; el.classList.add('open'); }
    W.id = id; W.mark();
  };
  // Shows who is open: the row in the list, "3 of 40", and whether there is somebody before and after
  W.mark = () => {
    const m = modes[W.mode()]; if (!m) return; const ids = m.ids(), i = ids.indexOf(W.id);
    $$('#wl .wlrow').forEach((a) => { const is = +a.dataset.id === W.id; a.classList.toggle('on', is); if (is) a.setAttribute('aria-current', 'true'); else a.removeAttribute('aria-current'); });
    const on1 = $('#wl .wlrow.on'), box = $('#wl .wllist');
    if (on1 && box && !small()) { const a = on1.getBoundingClientRect(), b = box.getBoundingClientRect(); if (a.top < b.top) box.scrollTop -= b.top - a.top; else if (a.bottom > b.bottom) box.scrollTop += a.bottom - b.bottom; }
    const p = $('#wlpos'); if (p) p.textContent = i < 0 ? '' : `${i + 1} of ${m.total ? m.total() : ids.length}`;
    $$('#wl [data-act=wlStep]').forEach((b) => { b.disabled = +b.dataset.d < 0 ? i <= 0 : !ids.length || (i === ids.length - 1 && !(m.hasMore && m.hasMore())); });
  };
  W.steps = () => `<span class="wlsteps"><button type="button" class="wlst" data-act="wlStep" data-d="-1" title="Previous in the list" aria-label="Previous driver in the list"><svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M10 3.5 5.5 8l4.5 4.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg></button><button type="button" class="wlst" data-act="wlStep" data-d="1" title="Next in the list" aria-label="Next driver in the list"><svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M6 3.5 10.5 8 6 12.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg></button><span id="wlpos"></span></span>`;
  W.back = () => modes[W.mode()].hash;
  async function step(dir) {
    const m = modes[W.mode()]; if (!m) return; let ids = m.ids(); const i = ids.indexOf(W.id); const to = i < 0 ? 0 : i + dir;
    if (to >= ids.length && m.more && await m.more()) ids = m.ids();
    if (ids[to] === undefined) return toast(dir > 0 ? 'That was the last one in this list' : 'That is the first one in this list');
    go('#/driver/' + ids[to]);
  }
  on('wlStep', (b) => step(+b.dataset.d));
  // This driver is done with (Red zone, dropped out, deleted): on to the next one in the list
  W.leave = () => {
    const m = modes[W.mode()]; if (!m) return go('#/leads');
    const ids = m.ids(), i = ids.indexOf(W.id); const to = i < 0 ? undefined : ids[i + 1] !== undefined ? ids[i + 1] : ids[i - 1];
    W.id = to === undefined ? null : to; m.sync(true); go(to === undefined ? m.hash : '#/driver/' + to);
  };
  // Arrow keys in the list: the next row at once, the driver when the person stops on it (passing by does not open anyone)
  let t = null;
  document.addEventListener('keydown', (e) => {
    const a = e.target.closest && e.target.closest('#wl .wlrow'); if (!a || !/^Arrow(Up|Down)$/.test(e.key) || e.altKey || e.ctrlKey || e.metaKey) return;
    const all = $$('#wl .wlrow'); const to = all[all.indexOf(a) + (e.key === 'ArrowDown' ? 1 : -1)]; e.preventDefault(); if (!to) return;
    to.focus(); clearTimeout(t); t = setTimeout(() => { if (document.activeElement === to) go(to.getAttribute('href')); }, 350);
  });
  // Redraws the rows without the list jumping, and keeps the keyboard where it was
  W.fill = (box, html) => {
    const top = box.scrollTop; const a = document.activeElement; const id = a && box.contains(a) && a.dataset ? a.dataset.id : '';
    box.innerHTML = html; box.scrollTop = top;
    if (id) { const el = box.querySelector(`.wlrow[data-id="${id}"]`); if (el) el.focus({ preventScroll: true }); }
  };
})();
