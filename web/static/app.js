/* git-review web UI.
 *
 * One page per review. The bottom command bar changes with what you're doing:
 *   browse   Files | ‹ | › | Summary | ⋯
 *   line     Edit | Comment | Claude | ✕        (after tapping a line)
 *   compose  Save | Cancel                      (comment / question text box above the bar)
 *   editor   Save | Cancel                      (CodeMirror)
 *   summary  Back | Reset | Send to Claude
 *   terminal Back | Keyboard | Stop             (interactive Claude session)
 *
 * Heavy pieces (CodeMirror, xterm.js) are loaded on demand from /static/vendor/,
 * built by web/frontend/build.sh.
 */
(() => {
  'use strict';

  const RID = document.body.dataset.rid;
  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const wideQuery = matchMedia('(min-width: 900px)');
  const isWide = () => wideQuery.matches;

  // Material Design icons (Apache 2.0), inlined so nothing is fetched from a CDN
  const ICONS = {
    menu: 'M3 18h18v-2H3v2zm0-5h18v-2H3v2zm0-7v2h18V6H3z',
    home: 'M10 20v-6h4v6h5v-8h3L12 3 2 12h3v8z',
    logout: 'M17 7l-1.41 1.41L18.17 11H8v2h10.17l-2.58 2.58L17 17l5-5-5-5zM4 5h8V3H4c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h8v-2H4V5z',
    folder_open: 'M20 6h-8l-2-2H4c-1.1 0-1.99.9-1.99 2L2 18c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V8c0-1.1-.9-2-2-2zm0 12H4V8h16v10z',
    chevron_left: 'M15.41 7.41L14 6l-6 6 6 6 1.41-1.41L10.83 12z',
    chevron_right: 'M10 6L8.59 7.41 13.17 12l-4.58 4.59L10 18l6-6z',
    assignment: 'M19 3h-4.18C14.4 1.84 13.3 1 12 1c-1.3 0-2.4.84-2.82 2H5c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2zm-7 0c.55 0 1 .45 1 1s-.45 1-1 1-1-.45-1-1 .45-1 1-1zm2 14H7v-2h7v2zm3-4H7v-2h10v2zm0-4H7V7h10v2z',
    more_horiz: 'M6 10c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2zm12 0c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2zm-6 0c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2z',
    edit: 'M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25zM20.71 7.04c.39-.39.39-1.02 0-1.41l-2.34-2.34c-.39-.39-1.02-.39-1.41 0l-1.83 1.83 3.75 3.75 1.83-1.83z',
    comment: 'M21.99 4c0-1.1-.89-2-1.99-2H4c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h14l4 4-.01-18zM18 14H6v-2h12v2zm0-3H6V9h12v2zm0-3H6V6h12v2z',
    auto_awesome: 'M19 9l1.25-2.75L23 5l-2.75-1.25L19 1l-1.25 2.75L15 5l2.75 1.25L19 9zm-7.5.5L9 4 6.5 9.5 1 12l5.5 2.5L9 20l2.5-5.5L17 12l-5.5-2.5zM19 15l-1.25 2.75L15 19l2.75 1.25L19 23l1.25-2.75L23 19l-2.75-1.25L19 15z',
    close: 'M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z',
    check: 'M9 16.17L4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z',
    check_circle: 'M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm-2 15l-5-5 1.41-1.41L10 14.17l7.59-7.59L19 8l-9 9z',
    save: 'M17 3H5c-1.11 0-2 .9-2 2v14c0 1.1.89 2 2 2h14c1.1 0 2-.9 2-2V7l-4-4zm-5 16c-1.66 0-3-1.34-3-3s1.34-3 3-3 3 1.34 3 3-1.34 3-3 3zm3-10H5V5h10v4z',
    send: 'M2.01 21L23 12 2.01 3 2 10l15 2-15 2z',
    arrow_back: 'M20 11H7.83l5.59-5.59L12 4l-8 8 8 8 1.41-1.41L7.83 13H20v-2z',
    keyboard: 'M20 5H4c-1.1 0-1.99.9-1.99 2L2 17c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V7c0-1.1-.9-2-2-2zm-9 3h2v2h-2V8zm0 3h2v2h-2v-2zM8 8h2v2H8V8zm0 3h2v2H8v-2zm-1 2H5v-2h2v2zm0-3H5V8h2v2zm9 7H8v-2h8v2zm0-4h-2v-2h2v2zm0-3h-2V8h2v2zm3 3h-2v-2h2v2zm0-3h-2V8h2v2z',
    stop: 'M6 6h12v12H6z',
    refresh: 'M17.65 6.35C16.2 4.9 14.21 4 12 4c-4.42 0-7.99 3.58-7.99 8s3.57 8 7.99 8c3.73 0 6.84-2.55 7.73-6h-2.08c-.82 2.33-3.04 4-5.65 4-3.31 0-6-2.69-6-6s2.69-6 6-6c1.66 0 3.14.69 4.22 1.78L13 11h7V4l-2.35 2.35z',
    undo: 'M12.5 8c-2.65 0-5.05.99-6.9 2.6L2 7v9h9l-3.62-3.62c1.39-1.16 3.16-1.88 5.12-1.88 3.54 0 6.55 2.31 7.6 5.5l2.37-.78C21.08 11.03 17.15 8 12.5 8z',
    delete: 'M6 19c0 1.1.9 2 2 2h8c1.1 0 2-.9 2-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z',
    wrap_text: 'M4 19h6v-2H4v2zM20 5H4v2h16V5zm-3 6H4v2h13.25c1.1 0 2 .9 2 2s-.9 2-2 2H15v-2l-3 3 3 3v-2h2c2.21 0 4-1.79 4-4s-1.79-4-4-4z',
    code: 'M9.4 16.6L4.8 12l4.6-4.6L8 6l-6 6 6 6 1.4-1.4zm5.2 0l4.6-4.6-4.6-4.6L16 6l6 6-6 6-1.4-1.4z',
    view_column: 'M10 18h5V5h-5v13zm-6 0h5V5H4v13zM16 18h5V5h-5v13z',
    unfold_more: 'M12 5.83L15.17 9l1.41-1.41L12 3 7.41 7.59 8.83 9 12 5.83zm0 12.34L8.83 15l-1.41 1.41L12 21l4.59-4.59L15.17 15 12 18.17z',
    history: 'M13 3c-4.97 0-9 4.03-9 9H1l3.89 3.89.07.14L9 12H6c0-3.87 3.13-7 7-7s7 3.13 7 7-3.13 7-7 7c-1.93 0-3.68-.79-4.94-2.06l-1.42 1.42C8.27 19.99 10.51 21 13 21c4.97 0 9-4.03 9-9s-4.03-9-9-9zm-1 5v5l4.28 2.54.72-1.21-3.5-2.08V8H12z',
    description: 'M14 2H6c-1.1 0-1.99.9-1.99 2L4 20c0 1.1.89 2 1.99 2H18c1.1 0 2-.9 2-2V8l-6-6zm2 16H8v-2h8v2zm0-4H8v-2h8v2zm-3-5V3.5L18.5 9H13z',
    terminal: 'M20 4H4c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V6c0-1.1-.9-2-2-2zm0 14H4V8h16v10zm-2-1h-6v-2h6v2zM7.5 17l-1.41-1.41L8.67 13l-2.59-2.59L7.5 9l4 4-4 4z',
  };
  const ic = (name) => `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONS[name] || ''}"/></svg>`;

  // ---------- Settings (per device) ----------

  const defaults = { wrap: !isWide(), split: false, hl: true, full: false, nav: true };
  const settings = { ...defaults, ...JSON.parse(localStorage.getItem('gr-settings') || '{}') };
  const saveSettings = () => localStorage.setItem('gr-settings', JSON.stringify(settings));
  const applySettings = () => document.body.classList.toggle('wrap', settings.wrap || (settings.split && isWide()));

  // ---------- State ----------

  const S = {
    title: '', command: '', branch: '', files: [], cur: -1,
    path: null, status: '', lines: [], comments: [],
    sel: null,                 // selected line index
    view: 'diff',              // diff | summary | editor | term
    compose: null,             // {type: comment|ask, ...}
    pendingSel: null,          // line to select once the next file loads
    pendingRef: null,          // same, by [kind, old no., new no.], for when the line indexes change (full file <-> diff)
    editor: null, term: null,  // live widgets
    summaryEdited: false,
  };

  // ---------- Helpers ----------

  async function api(method, url, body) {
    const csrf = document.cookie.match(/(?:^|; )csrftoken=([^;]*)/)?.[1] || '';
    const res = await fetch('/api' + url, {
      method,
      headers: { 'X-CSRFToken': csrf, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (res.status === 401) { location.href = '/login/?next=' + encodeURIComponent(location.pathname + location.hash); return new Promise(() => {}); }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || (data.detail && JSON.stringify(data.detail)) || res.statusText);
    return data;
  }
  const rapi = (method, tail, body) => api(method, `/reviews/${RID}${tail}`, body);

  let toastTimer;
  function toast(msg, isError = false) {
    const t = $('#toast');
    t.textContent = msg;
    t.className = isError ? 'err' : '';
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (t.hidden = true), isError ? 5000 : 2200);
  }
  const fail = (e) => toast(e.message || String(e), true);

  // On desktop, show an item's shortcut key by making its letter in the label bold: (N)av
  function keyLabel(it) {
    const i = it.key && isWide() ? it.label.toLowerCase().indexOf(it.key) : -1;
    if (i < 0) return esc(it.label);
    return `${esc(it.label.slice(0, i))}<b>${esc(it.label[i])}</b>${esc(it.label.slice(i + 1))}`;
  }

  // Desktop: the command bar lives at the top right of the header, opposite the filename.
  // Narrow screens: it is the bottom bar.
  const barHome = $('#bar').nextElementSibling;
  function placeBar() {
    if (isWide()) $('#top').append($('#bar'));
    else document.body.insertBefore($('#bar'), barHome);
  }

  function setBar(items) {
    const bar = $('#bar');
    bar.replaceChildren();
    for (const it of items) {
      const b = document.createElement('button');
      b.type = 'button';
      b.innerHTML = (it.icon ? ic(it.icon) : '') + `<span class="lbl">${keyLabel(it)}</span>` + (it.badge ? `<span class="badge">${it.badge}</span>` : '');
      if (isWide()) b.title = it.key ? `${it.label} (${it.key})` : it.label;
      if (it.cls) b.className = it.cls;
      if (it.disabled) b.disabled = true;
      // Keep focus where it is (the terminal keyboard, a text box) when a bar button is pressed
      b.addEventListener('pointerdown', (e) => it.keepFocus && e.preventDefault());
      b.addEventListener('click', it.fn);
      bar.append(b);
    }
  }

  const lineText = (i) => S.lines[i][3];
  const codeKind = (k) => k === 'context' || k === 'added' || k === 'removed';
  const baseName = (p) => p.split('/').pop();

  // ---------- Views and routing ----------

  function setView(v) {
    S.view = v;
    for (const name of ['diff', 'summary', 'editor', 'term']) $('#' + name).hidden = name !== v;
    $('#termkeys').hidden = v !== 'term' || isWide();
    if (v !== 'term') leaveTerm();
    if (v !== 'editor') leaveEditor();
    if (v !== 'diff') closeCompose();
  }

  function parseHash() {
    const h = decodeURIComponent(location.hash.slice(1));
    if (h === 'summary') return { view: 'summary' };
    if (h.startsWith('t=')) return { view: 'term', run: +h.slice(2) };
    if (h.startsWith('f=')) return { view: 'diff', path: h.slice(2) };
    return { view: 'diff' };
  }
  const go = (hash, replace = false) => {
    if (replace) location.replace('#' + hash); else location.hash = hash;
  };
  const goFile = (path, replace = true) => go('f=' + encodeURIComponent(path), replace);

  async function route() {
    if (!isWide()) showDrawer(false);
    showSheet(null);
    const r = parseHash();
    try {
      if (r.view === 'summary') return await showSummary();
      if (r.view === 'term') return await showTerm(r.run);
      if (!S.files.length) {
        setView('diff');
        $('#diff').innerHTML = `<div class="empty">${ic('check_circle')}<p>No changes to review.</p></div>`;
        $('#h-file').textContent = 'Nothing to review';
        return renderBar();
      }
      const path = r.path && S.files.some((f) => f.path === r.path) ? r.path : S.files[0].path;
      await showFile(path);
    } catch (e) { fail(e); }
  }

  // ---------- Loading ----------

  async function loadFiles() {
    const j = await rapi('GET', '/files');
    S.title = j.title; S.command = j.command; S.branch = j.branch; S.files = j.files;
    S.openComments = j.open_comments;
    S.cur = S.files.findIndex((f) => f.path === S.path);
    renderHeading();
    renderDrawer();
    refreshSessions();
  }

  async function showFile(path, { keepScroll = false } = {}) {
    const stage = $('#diff');
    const scroll = keepScroll ? stage.scrollTop : 0;
    const data = await rapi('GET', `/file?path=${encodeURIComponent(path)}&full=${settings.full ? 1 : 0}`);
    const changed = path !== S.path;
    S.path = path; S.status = data.status; S.lines = data.lines; S.comments = data.comments;
    S.cur = S.files.findIndex((f) => f.path === path);
    if (changed) S.sel = null;
    setView('diff');
    if (S.pendingSel != null) { S.sel = S.pendingSel; S.pendingSel = null; }
    if (S.pendingRef) {
      // Line indexes differ between the diff and the full file, so find the line by its numbers
      const [kind, src, dst] = S.pendingRef;
      const at = S.lines.findIndex((l) => (kind === 'removed' ? l[0] === 'removed' && l[1] === src : l[0] !== 'removed' && l[2] === dst && codeKind(l[0])));
      S.sel = at < 0 ? null : at;
      S.pendingRef = null;
    }
    if (S.sel != null && S.sel >= S.lines.length) S.sel = null;
    renderHeading();
    renderDrawer();
    renderDiff();
    stage.scrollTop = scroll;
    if (S.sel != null && !keepScroll) revealSelected();
    renderBar();
  }

  async function reload({ keepScroll = true } = {}) {
    try {
      await loadFiles();
      if (S.path && S.files.some((f) => f.path === S.path)) await showFile(S.path, { keepScroll });
      else await route();
    } catch (e) { fail(e); }
  }

  // ---------- Heading, drawer ----------

  function renderHeading() {
    const f = S.files[S.cur];
    const plain = (title, sub) => { $('#h-file').innerHTML = `<b>${esc(title)}</b>`; $('#h-sub').innerHTML = `<span class="dim">${esc(sub)}</span>`; };
    if (S.view === 'summary') return plain('Review summary', S.command);
    if (S.view === 'term') return plain('Claude', S.command);
    if (!f) return plain(S.title || 'git-review', S.command);
    const slash = f.path.lastIndexOf('/') + 1;
    $('#h-file').innerHTML = `<span class="dir">${esc(f.path.slice(0, slash))}</span><b>${esc(f.path.slice(slash))}</b>`;
    $('#h-sub').innerHTML = `<span class="chip ${f.status}">${f.status}</span><span class="a">+${f.adds}</span><span class="d">−${f.dels}</span>`
      + `<span class="dim">${S.cur + 1} of ${S.files.length}</span>${settings.full ? '<span class="dim">full file</span>' : ''}<span class="dim br">${esc(S.branch)}</span>`;
  }

  function renderDrawer() {
    const d = $('#drawer');
    const letter = { added: 'A', deleted: 'D', renamed: 'R', modified: 'M', untracked: 'U' };
    d.innerHTML = `<h3>${ic('folder_open')}<span>${esc(S.files.length)} files<small>${esc(S.command)}</small></span></h3><div class="list">` + S.files.map((f, i) => {
      const dir = f.path.includes('/') ? f.path.slice(0, f.path.lastIndexOf('/') + 1) : '';
      return `<button class="f ${i === S.cur ? 'cur' : ''}" data-i="${i}">
        <span class="st ${f.status}">${letter[f.status] || '?'}</span>
        <span class="nm"><span>${esc(dir)}</span><b>${esc(baseName(f.path))}</b></span>
        ${f.comments ? `<span class="bdg">${f.comments}</span>` : ''}
        <span class="cnt"><span class="a">+${f.adds}</span> <span class="d">−${f.dels}</span></span>
      </button>`;
    }).join('') + '</div><div class="sessions"></div>';
    renderSessions();
  }
  // Running Claude sessions, pinned to the bottom of the drawer
  function renderSessions() {
    const el = $('#drawer .sessions');
    if (!el) return;
    const runs = S.sessions || [];
    el.hidden = !runs.length;
    el.innerHTML = runs.length ? `<h4>Claude sessions</h4>` + runs.map((r) => `<button class="s ${S.view === 'term' && S.term?.id === r.id ? 'cur' : ''}" data-run="${r.id}">
        ${ic('terminal')}<span class="nm"><b>${r.kind === 'review' ? 'Review' : 'Question'}</b> <span>${new Date(r.created).toLocaleTimeString([], { timeStyle: 'short' })}</span></span><span class="live">running</span></button>`).join('') : '';
  }
  async function refreshSessions() {
    try { S.sessions = (await rapi('GET', '/runs')).filter((r) => r.live); } catch (e) { return; }
    renderSessions();
  }
  // Narrow screens: the file list is an overlay that closes after a choice. Wide screens: it is a
  // sidebar beside the diff that stays open (and the choice is remembered).
  function showDrawer(on) {
    $('#drawer').hidden = !on;
    if (isWide()) { settings.nav = on; saveSettings(); } else $('#backdrop').hidden = !on;
    if (on) { $('#drawer .cur')?.scrollIntoView({ block: 'nearest' }); refreshSessions(); }
    renderBar();
  }
  const toggleDrawer = () => showDrawer($('#drawer').hidden);
  $('#drawer').addEventListener('click', (e) => {
    const sb = e.target.closest('.s');
    if (sb) { if (!isWide()) showDrawer(false); go('t=' + sb.dataset.run); return; }
    const b = e.target.closest('.f');
    if (!b) return;
    if (!isWide()) showDrawer(false);
    goFile(S.files[+b.dataset.i].path, S.view === 'diff');
  });
  $('#backdrop').addEventListener('click', () => { if (!isWide()) showDrawer(false); showSheet(null); });
  $('#btn-files').addEventListener('click', toggleDrawer);

  // ---------- Diff rendering ----------

  function codeHtml(i) {
    const [, , , t, h] = S.lines[i];
    return settings.hl && h != null ? h : esc(t);
  }

  function commentCard(c) {
    const state = c.state === 'moved' ? ' · moved' : c.state === 'detached' ? ' · line changed or gone' : '';
    const where = c.line == null ? 'File' : `${c.side === 'old' ? 'Old line' : 'Line'} ${c.line}`;
    return `<div class="cmt st-${c.status}" data-cid="${c.id}">
      <div class="meta">${ic('comment')}<span>${where}${state}${c.status === 'sent' ? ' · sent to Claude' : ''}</span></div>
      <div class="txt">${esc(c.text)}</div>
      <div class="act">
        <button data-act="edit">${ic('edit')}Edit</button>
        ${c.status === 'sent' ? `<button data-act="reopen">${ic('undo')}Reopen</button>` : `<button data-act="dismiss">${ic('close')}Dismiss</button>`}
        <button data-act="del" class="danger">${ic('delete')}Delete</button>
      </div></div>`;
  }

  function unifiedRow(i, wide) {
    const [k, o, n] = S.lines[i];
    if (k === 'hunk') return `<div class="row k-hunk" data-i="${i}">${esc(lineText(i))}</div>`;
    if (k === 'other') return `<div class="row k-other" data-i="${i}">${esc(lineText(i))}</div>`;
    const mk = k === 'added' ? '+' : k === 'removed' ? '-' : ' ';
    const nums = wide
      ? `<span class="num o">${o ?? ''}</span><span class="num n">${n ?? ''}</span>`
      : `<span class="num ${k === 'removed' ? 'o' : ''}">${n ?? o ?? ''}</span>`;
    return `<div class="row k-${k}" data-i="${i}">${nums}<span class="mk">${mk}</span><span class="code">${codeHtml(i)}</span></div>`;
  }

  function cell(i) {
    if (i == null) return '<div class="cell blank"></div>';
    const [k, o, n] = S.lines[i];
    const mk = k === 'added' ? '+' : k === 'removed' ? '-' : ' ';
    return `<div class="cell k-${k}" data-i="${i}"><span class="num">${(k === 'removed' ? o : n) ?? ''}</span><span class="mk">${mk}</span><span class="code">${codeHtml(i)}</span></div>`;
  }

  // Pair up removed/added runs for the side-by-side view
  function splitRows() {
    const rows = [];
    for (let i = 0; i < S.lines.length; i++) {
      const k = S.lines[i][0];
      if (k === 'removed') {
        const rem = [], add = [];
        while (i < S.lines.length && S.lines[i][0] === 'removed') rem.push(i++);
        while (i < S.lines.length && S.lines[i][0] === 'added') add.push(i++);
        i--;
        for (let j = 0; j < Math.max(rem.length, add.length); j++) rows.push([rem[j] ?? null, add[j] ?? null]);
      } else if (k === 'added') rows.push([null, i]);
      else if (k === 'context') rows.push([i, i]);
      else rows.push(i);
    }
    return rows;
  }

  function renderDiff() {
    const wide = isWide();
    const split = settings.split && wide;
    applySettings();
    const byIdx = new Map();
    const loose = [];
    for (const c of S.comments) {
      if (c.idx == null) loose.push(c);
      else (byIdx.get(c.idx) || byIdx.set(c.idx, []).get(c.idx)).push(c);
    }
    const cards = (i) => (byIdx.get(i) || []).map(commentCard).join('');
    let html = '';
    if (loose.length) html += `<div class="filecmts"><h4>File comments</h4>${loose.map(commentCard).join('')}</div>`;
    if (!S.lines.length) html += `<div class="empty">${ic('description')}<p>No textual changes in this file.</p></div>`;
    html += '<div class="rows">';
    if (split) {
      for (const r of splitRows()) {
        if (typeof r === 'number') { html += unifiedRow(r, true) + cards(r); continue; }
        html += `<div class="row split">${cell(r[0])}${cell(r[1])}</div>` + (r[0] != null ? cards(r[0]) : '') + (r[1] != null && r[1] !== r[0] ? cards(r[1]) : '');
      }
    } else {
      for (let i = 0; i < S.lines.length; i++) html += unifiedRow(i, wide) + cards(i);
    }
    $('#diff').innerHTML = html + '</div>';
    markSelected();
  }

  function markSelected() {
    for (const el of document.querySelectorAll('#diff .sel')) el.classList.remove('sel');
    if (S.sel != null) for (const el of document.querySelectorAll(`#diff [data-i="${S.sel}"]`)) el.classList.add('sel');
  }
  function revealSelected() {
    document.querySelector(`#diff [data-i="${S.sel}"]`)?.scrollIntoView({ block: 'center' });
  }

  function select(i) {
    if (i != null && !codeKind(S.lines[i][0])) return;
    S.sel = S.sel === i ? null : i;
    markSelected();
    if (S.sel != null) document.querySelector(`#diff [data-i="${S.sel}"]`)?.scrollIntoView({ block: 'nearest' });
    renderBar();
  }

  function moveSelection(delta) {
    let i = S.sel == null ? (delta > 0 ? -1 : S.lines.length) : S.sel;
    do { i += delta; } while (i >= 0 && i < S.lines.length && !codeKind(S.lines[i][0]));
    if (i < 0 || i >= S.lines.length) return;
    S.sel = i;
    markSelected();
    document.querySelector(`#diff [data-i="${i}"]`)?.scrollIntoView({ block: 'nearest' });
    renderBar();
  }

  $('#diff').addEventListener('click', async (e) => {
    const card = e.target.closest('.cmt');
    if (card) {
      const act = e.target.closest('[data-act]')?.dataset.act;
      if (!act) { card.classList.toggle('open'); return; }
      return commentAction(+card.dataset.cid, act);
    }
    if (String(getSelection()).trim()) return;   // let people select text to copy
    const row = e.target.closest('[data-i]');
    if (row) select(+row.dataset.i);
  });

  async function commentAction(cid, act) {
    try {
      if (act === 'edit') {
        const c = S.comments.find((x) => x.id === cid);
        return openCompose({ type: 'comment', cid, path: S.path, text: c.text, title: `Edit comment · ${S.path}${c.line != null ? ':' + c.line : ''}` });
      }
      if (act === 'del') {
        if (!confirm('Delete this comment?')) return;
        await api('DELETE', `/comments/${cid}`);
      } else {
        await api('PATCH', `/comments/${cid}`, { status: act === 'dismiss' ? 'dismissed' : 'open' });
      }
      await reload();
    } catch (e) { fail(e); }
  }

  // ---------- Compose (comment / ask Claude) ----------

  function contextFor(i) {
    const out = [];
    for (let j = i; j >= 0 && out.length < 3 && codeKind(S.lines[j][0]); j--) out.unshift(lineText(j));
    return out;
  }
  const lineRef = (i) => {
    const [k, o, n] = S.lines[i];
    return k === 'removed' ? { side: 'old', line: o } : { side: 'new', line: n };
  };

  function openCompose(c) {
    S.compose = c;
    $('#panel-title').textContent = c.title;
    const ta = $('#panel-text');
    ta.value = c.text || '';
    ta.placeholder = c.type === 'ask' ? 'Ask Claude about this…' : 'Your comment…';
    $('#panel').hidden = false;
    renderBar();
    ta.focus();
  }
  function closeCompose() {
    S.compose = null;
    $('#panel').hidden = true;
  }

  function startComment(whole = false) {
    if (S.sel == null && !whole) return;
    if (whole) return openCompose({ type: 'comment', path: S.path, line: null, title: `Comment on ${S.path} (whole file)` });
    const ref = lineRef(S.sel);
    openCompose({
      type: 'comment', path: S.path, ...ref, anchor: lineText(S.sel), context: contextFor(S.sel),
      title: `Comment · ${S.path}:${ref.line}`,
    });
  }

  function startAsk(whole = false) {
    if (whole || S.sel == null) return openCompose({ type: 'ask', path: S.path, line: null, side: null, title: `Ask Claude · ${S.path}` });
    const ref = lineRef(S.sel);
    openCompose({ type: 'ask', path: S.path, ...ref, title: `Ask Claude · ${S.path}:${ref.line}` });
  }

  // `toClaude` sends the text straight to an interactive Claude session about this file/line
  // (nothing is saved); otherwise a comment is saved to the review.
  async function saveCompose(toClaude = false) {
    const c = S.compose;
    const text = $('#panel-text').value.trim();
    if (!c) return;
    if (!text) return toast('Nothing written yet', true);
    try {
      if (c.type === 'ask' || toClaude === true) {
        const j = await rapi('POST', '/ask', { question: text, path: c.path, side: c.side || null, line: c.line, ...termSize() });
        closeCompose();
        return go('t=' + j.run);
      }
      if (c.cid) await api('PATCH', `/comments/${c.cid}`, { text });
      else await rapi('POST', '/comments', { path: c.path, side: c.side || 'new', line: c.line, anchor: c.anchor || '', context: c.context || [], text });
      closeCompose();
      S.sel = null;
      toast('Comment saved');
      await reload();
    } catch (e) { fail(e); }
  }

  $('#panel-text').addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); saveCompose(e.shiftKey); }   // Ctrl+Enter save, Ctrl+Shift+Enter send to Claude
    if (e.key === 'Escape') { closeCompose(); renderBar(); }
  });
  $('#panel-text').addEventListener('input', (e) => {
    e.target.style.height = 'auto';
    e.target.style.height = Math.min(e.target.scrollHeight, innerHeight * 0.4) + 'px';
  });

  // ---------- Editor (CodeMirror) ----------

  async function openEditor() {
    if (S.sel == null) return;
    if (S.status === 'deleted') return toast('This file is deleted, so there is nothing to edit', true);
    // Edit at the new-file line; a removed line has none, so use the next line that has one
    let line = null;
    for (let j = S.sel; j < S.lines.length && line == null; j++) line = S.lines[j][2];
    const path = S.path;
    try {
      const { content } = await rapi('GET', `/source?path=${encodeURIComponent(path)}`);
      setView('editor');
      const host = $('#editor');
      host.replaceChildren();
      let mod;
      try { mod = await import('/static/vendor/editor.js'); }
      catch (e) {
        host.innerHTML = '<div class="missing">The editor isn’t built yet. Run <code>make frontend</code> in <code>web/</code> to build CodeMirror into <code>static/vendor/</code>.</div>';
        S.editor = { path, missing: true };
        return renderBar();
      }
      S.editor = { path, widget: await mod.createEditor(host, { doc: content, filename: path, line: line || 1 }) };
      renderBar();
      S.editor.widget.focus();
    } catch (e) { fail(e); }
  }

  function leaveEditor() {
    if (S.editor?.widget) S.editor.widget.destroy();
    S.editor = null;
    $('#editor').replaceChildren();
  }

  async function saveEditor() {
    if (!S.editor?.widget) return;
    const { path, widget } = S.editor;
    try {
      await rapi('PUT', `/source?path=${encodeURIComponent(path)}`, { content: widget.getValue() });
      toast('Saved');
      S.sel = null;
      await closeEditor();
    } catch (e) { fail(e); }
  }
  async function closeEditor() {
    const path = S.editor?.path || S.path;
    setView('diff');
    await reload();
    renderBar();
    return path;
  }

  // ---------- Summary ----------

  let sumTimer;
  async function showSummary() {
    setView('summary');
    renderHeading();
    const j = await rapi('GET', '/summary');
    S.summaryEdited = j.edited;
    const groups = new Map();
    for (const c of j.comments) (groups.get(c.path) || groups.set(c.path, []).get(c.path)).push(c);
    let html = `<h3>${j.comments.length} comment${j.comments.length === 1 ? '' : 's'}</h3>`;
    if (!j.comments.length) html += '<p class="hint" style="color:var(--dim)">No comments yet. Tap a line in the diff, then Comment.</p>';
    for (const [path, list] of groups) {
      html += `<div class="group">${ic('description')}<span>${esc(path)}</span></div>`;
      for (const c of list) {
        html += `<div class="cmt open st-${c.status}" data-cid="${c.id}" data-path="${esc(c.path)}" data-side="${c.side}" data-line="${c.line ?? ''}">
          <div class="meta"><a class="jump" href="#" data-act="jump">${c.line == null ? 'whole file' : 'line ' + c.line}</a> · ${c.status}</div>
          <div class="txt">${esc(c.text)}</div>
          <div class="act">
            ${c.status === 'open' ? `<button data-act="dismiss">${ic('close')}Dismiss</button>` : `<button data-act="reopen">${ic('undo')}Reopen</button>`}
            <button data-act="del" class="danger">${ic('delete')}Delete</button>
          </div></div>`;
      }
    }
    html += `<h3>Text sent to Claude <span style="text-transform:none;letter-spacing:0">(editable)</span></h3>
      <textarea id="sumtext" spellcheck="false">${esc(j.text)}</textarea>
      <div class="sizeinfo" id="sumsize"></div>`;
    $('#summary').innerHTML = html;
    sizeInfo(j.bytes, j.limit);
    $('#sumtext').addEventListener('input', (e) => {
      S.summaryEdited = true;
      sizeInfo(new Blob([e.target.value]).size, j.limit);
      renderBar();
      clearTimeout(sumTimer);
      sumTimer = setTimeout(saveSummary, 600);
    });
    renderBar();
  }
  function sizeInfo(bytes, limit) {
    const el = $('#sumsize');
    el.textContent = `${(bytes / 1000).toFixed(1)} kB of ${(limit / 1000).toFixed(0)} kB`;
    el.classList.toggle('over', bytes > limit);
  }
  async function saveSummary() {
    clearTimeout(sumTimer);
    const ta = $('#sumtext');
    if (ta) await rapi('PUT', '/summary', { text: ta.value }).catch(fail);
  }

  $('#summary').addEventListener('click', async (e) => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    const card = e.target.closest('.cmt');
    if (!act || !card) return;
    e.preventDefault();
    try {
      if (act === 'jump') {
        const { path, side, line } = card.dataset;
        const data = await rapi('GET', `/file?path=${encodeURIComponent(path)}&full=0`);
        const hit = data.comments.find((c) => c.id === +card.dataset.cid);
        S.pendingSel = hit?.idx ?? null;
        return goFile(path, false);
      }
      if (act === 'del') { if (!confirm('Delete this comment?')) return; await api('DELETE', `/comments/${card.dataset.cid}`); }
      else await api('PATCH', `/comments/${card.dataset.cid}`, { status: act === 'dismiss' ? 'dismissed' : 'open' });
      await loadFiles();
      await showSummary();
    } catch (x) { fail(x); }
  });

  async function sendReview() {
    try {
      await saveSummary();
      const j = await rapi('POST', '/send', termSize());
      await loadFiles();
      go('t=' + j.run);
    } catch (e) { fail(e); }
  }

  // ---------- Terminal (interactive Claude) ----------

  function termSize() {
    // Rough size for the pty before the terminal exists; the real size follows once it is fitted
    return { cols: Math.max(40, Math.floor(innerWidth / 8.4)), rows: Math.max(10, Math.floor((innerHeight - 200) / 17)) };
  }
  const b64bytes = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

  const KEYS = [
    ['Esc', '\x1b'], ['Tab', '\t'], ['⇧Tab', '\x1b[Z'], ['Ctrl', 'ctrl'], ['↑', '\x1b[A'], ['↓', '\x1b[B'], ['←', '\x1b[D'], ['→', '\x1b[C'],
    ['⏎', '\r'], ['^C', '\x03'], ['1', '1'], ['2', '2'], ['3', '3'], ['y', 'y'], ['n', 'n'], ['/', '/'], ['PgUp', '\x1b[5~'], ['PgDn', '\x1b[6~'],
  ];

  async function showTerm(runId) {
    setView('term');
    renderHeading();
    const host = $('#term');
    host.replaceChildren();
    let mod;
    try {
      if (!document.getElementById('xterm-css')) {
        const link = Object.assign(document.createElement('link'), { id: 'xterm-css', rel: 'stylesheet', href: '/static/vendor/xterm.css' });
        document.head.append(link);
      }
      mod = await import('/static/vendor/terminal.js');
    } catch (e) {
      host.innerHTML = '<div class="missing">The terminal isn’t built yet. Run <code>make frontend</code> in <code>web/</code> to build xterm.js into <code>static/vendor/</code>.</div>';
      S.term = { missing: true };
      return renderBar();
    }
    const t = { id: runId, ended: false, ctrl: false, kbOn: false, pending: '', sending: false, widget: mod.createTerminal(host) };
    S.term = t;
    // The pty must be told the terminal's real size before Claude draws anything, or its
    // cursor-movement redraws land on the wrong lines. Wait for layout and fonts, then fit.
    await new Promise((r) => requestAnimationFrame(r));
    await document.fonts?.ready;
    if (S.term !== t) return;
    await api('POST', `/runs/${runId}/resize`, t.widget.fit()).catch(() => {});
    if (S.term !== t) return;

    const flush = async () => {
      t.sending = true;
      while (t.pending) {
        const data = t.pending;
        t.pending = '';
        try { await api('POST', `/runs/${runId}/input`, { data }); } catch (e) { fail(e); }
      }
      t.sending = false;
    };
    t.send = (data) => {
      if (t.ended) return;
      if (t.ctrl && data.length === 1) {
        const code = data.toUpperCase().charCodeAt(0);
        if (code >= 64 && code <= 95) data = String.fromCharCode(code - 64);
      }
      if (t.ctrl) { t.ctrl = false; renderTermKeys(); }
      t.pending += data;
      if (!t.sending) flush();
    };
    t.widget.onData(t.send);
    let resizeTimer;
    t.widget.onResize(({ cols, rows }) => {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => api('POST', `/runs/${runId}/resize`, { cols, rows }).catch(() => {}), 150);
    });

    const es = new EventSource(`/stream/${runId}/`);
    t.es = es;
    es.onmessage = (e) => t.widget.write(b64bytes(e.data));
    es.addEventListener('end', (e) => {
      t.ended = true;
      es.close();
      if (e.data === '0' && S.term === t) {
        // A clean exit: nothing left to read, so close the terminal and go back to the files
        leaveTerm();
        history.replaceState(null, '', S.path ? '#f=' + encodeURIComponent(S.path) : location.pathname + location.search);
        reload({ keepScroll: false });
        return;
      }
      t.widget.write(`\r\n\x1b[2m[session ended, exit code ${e.data}]\x1b[0m\r\n`);
      renderBar();
      loadFiles().catch(() => {});
    });
    es.onerror = () => {
      if (es.readyState === EventSource.CLOSED && !t.ended) {
        fetch('/api/reviews/' + RID + '/runs').catch(() => {});   // a 401 here redirects to the login page
        t.ended = true;
        t.widget.write('\r\n\x1b[31m[connection lost: that session is no longer running on the server]\x1b[0m\r\n');
        renderBar();
      }
    };
    renderTermKeys();
    renderBar();
    refreshSessions();
    if (isWide()) t.widget.focus();   // touch screens: no keyboard until asked for
  }

  function renderTermKeys() {
    const t = S.term;
    const row = $('#termkeys');
    row.replaceChildren();
    for (const [label, seq] of KEYS) {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = label;
      if (seq === 'ctrl' && t?.ctrl) b.classList.add('on');
      b.addEventListener('pointerdown', (e) => e.preventDefault());   // keep the keyboard up
      b.addEventListener('click', () => {
        if (!t) return;
        if (seq === 'ctrl') { t.ctrl = !t.ctrl; renderTermKeys(); } else t.send(seq);
      });
      row.append(b);
    }
  }

  function leaveTerm() {
    const t = S.term;
    if (!t) return;
    t.es?.close();
    t.widget?.dispose();
    S.term = null;
    $('#term').replaceChildren();
  }

  // ---------- Menu sheet ----------

  function showSheet(items) {
    const s = $('#sheet');
    if (!items) { s.hidden = true; if (isWide() || $('#drawer').hidden) $('#backdrop').hidden = true; return; }
    s.replaceChildren();
    for (const it of items) {
      if (it.heading) { const h = document.createElement('h4'); h.textContent = it.heading; s.append(h); continue; }
      const b = document.createElement('button');
      b.type = 'button';
      b.innerHTML = `${it.icon ? ic(it.icon) : ''}<span class="t">${esc(it.label)}</span>${it.value != null ? `<span class="v ${it.on ? 'on' : ''}">${esc(it.value)}</span>` : ''}`;
      b.addEventListener('click', () => { if (!it.keep) showSheet(null); it.fn(); });
      s.append(b);
    }
    s.hidden = false;
    $('#backdrop').hidden = false;
  }

  function toggleSetting(key) {
    settings[key] = !settings[key];
    saveSettings();
    if (key === 'full') {
      // Keep the selected line selected, and (since keepScroll is off) it opens in the middle of the screen
      const l = S.sel != null ? S.lines[S.sel] : null;
      S.pendingRef = l ? [l[0], l[1], l[2]] : null;
      return reload({ keepScroll: false });
    }
    renderDiff();
    renderBar();
    openMenu();
  }

  async function openMenu() {
    const onOff = (v) => (v ? 'on' : 'off');
    const items = isWide() ? [] : [
      { heading: 'File' },
      { icon: 'comment', label: 'Comment on whole file', fn: () => startComment(true) },
      { icon: 'auto_awesome', label: 'Ask Claude about this file', fn: () => startAsk(true) },
      { icon: 'refresh', label: 'Reload diff', fn: () => reload() },
    ];
    items.push(
      { heading: 'View' },
      { icon: 'unfold_more', label: 'Full file', value: onOff(settings.full), on: settings.full, fn: () => toggleSetting('full'), keep: true },
      { icon: 'wrap_text', label: 'Wrap long lines', value: onOff(settings.wrap), on: settings.wrap, fn: () => toggleSetting('wrap'), keep: true },
      { icon: 'code', label: 'Syntax highlighting', value: onOff(settings.hl), on: settings.hl, fn: () => toggleSetting('hl'), keep: true },
    );
    if (isWide()) items.push({ icon: 'view_column', label: 'Side by side', value: onOff(settings.split), on: settings.split, fn: () => toggleSetting('split'), keep: true });
    items.push({ heading: 'Claude sessions' });
    try {
      const runs = await rapi('GET', '/runs');
      if (!runs.length) items.push({ label: 'No sessions yet', fn: () => {} });
      for (const r of runs.slice(0, 6)) {
        items.push({
          icon: 'terminal', label: `${r.kind === 'review' ? 'Review' : 'Question'} · ${new Date(r.created).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })}`,
          value: r.live ? 'running' : r.status, on: r.live, fn: () => go('t=' + r.id),
        });
      }
    } catch (e) { /* menu still works without the list */ }
    items.push({ heading: 'Review' }, { icon: 'logout', label: 'Log out', fn: logout });
    showSheet(items);
  }

  function logout() {
    const f = document.createElement('form');
    f.method = 'post'; f.action = '/logout/';
    const t = document.createElement('input');
    t.type = 'hidden'; t.name = 'csrfmiddlewaretoken'; t.value = document.cookie.match(/(?:^|; )csrftoken=([^;]*)/)?.[1] || '';
    f.append(t); document.body.append(f); f.submit();
  }

  // ---------- Command bar ----------

  function renderBar() {
    if (S.view === 'summary') {
      return setBar([
        { icon: 'arrow_back', label: 'Back', fn: () => history.length > 1 ? history.back() : goFile(S.files[0]?.path || '', false) },
        { icon: 'refresh', label: 'Reset', disabled: !S.summaryEdited, fn: async () => { await rapi('PUT', '/summary', { text: '' }); S.summaryEdited = false; await showSummary(); } },
        { icon: 'send', label: 'Send to Claude', cls: 'primary', disabled: !S.openComments && !S.summaryEdited, fn: sendReview },
      ]);
    }
    if (S.view === 'editor') {
      return setBar([
        { icon: 'save', label: 'Save', cls: 'primary', disabled: !S.editor?.widget, fn: saveEditor },
        { icon: 'close', label: 'Cancel', fn: closeEditor },
      ]);
    }
    if (S.view === 'term') {
      const t = S.term;
      return setBar([
        { icon: 'arrow_back', label: 'Back', fn: () => history.length > 1 ? history.back() : goFile(S.files[0]?.path || '', false) },
        ...(isWide() ? [] : [{ icon: 'keyboard', label: 'Keyboard', cls: t?.kbOn ? 'on' : '', disabled: !t || t.missing || t.ended,
          fn: () => { t.kbOn = !t.kbOn; t.widget.keyboard(t.kbOn); renderBar(); } }]),
        t && !t.missing && !t.ended
          ? { icon: 'stop', label: 'Stop', cls: 'danger', fn: () => { if (confirm('Stop this Claude session?')) api('POST', `/runs/${t.id}/stop`).catch(fail); } }
          : { icon: 'assignment', label: 'Review', cls: 'primary', fn: () => goFile(S.path || S.files[0]?.path || '', false) },
      ]);
    }
    if (S.compose) {
      const ask = S.compose.type === 'ask';
      return setBar(ask ? [
        { icon: 'send', label: 'Send to Claude', cls: 'primary', keepFocus: true, fn: () => saveCompose() },
        { icon: 'close', label: 'Cancel', keepFocus: true, fn: () => { closeCompose(); renderBar(); } },
      ] : [
        { icon: 'check', label: 'Save', cls: 'primary', keepFocus: true, fn: () => saveCompose() },
        { icon: 'send', label: 'Send to Claude', keepFocus: true, fn: () => saveCompose(true) },
        { icon: 'close', label: 'Cancel', keepFocus: true, fn: () => { closeCompose(); renderBar(); } },
      ]);
    }
    if (S.sel != null) {
      return setBar([
        { icon: 'edit', label: 'Edit', key: 'e', fn: openEditor },
        { icon: 'comment', label: 'Comment', key: 'c', cls: 'primary', fn: () => startComment() },
        { icon: 'auto_awesome', label: isWide() ? 'Ask' : 'Claude', key: 'a', fn: () => startAsk() },
        { icon: 'close', label: 'Done', fn: () => select(S.sel) },
      ]);
    }
    // On desktop the file actions sit in the bar (c/a/r); on mobile they're under More
    const fileActions = !isWide() ? [] : [
      { icon: 'comment', label: 'Comment file', key: 'c', fn: () => startComment(true) },
      { icon: 'auto_awesome', label: 'Ask about file', key: 'a', fn: () => startAsk(true) },
      { icon: 'refresh', label: 'Reload', key: 'r', fn: () => reload() },
    ];
    setBar([
      { icon: 'folder_open', label: isWide() ? 'Nav' : 'Files', key: 'n', cls: isWide() && !$('#drawer').hidden ? 'on' : '', fn: toggleDrawer },
      { icon: 'chevron_left', label: 'Prev', disabled: S.cur <= 0, fn: () => step(-1) },
      { icon: 'chevron_right', label: 'Next', disabled: S.cur < 0 || S.cur >= S.files.length - 1, fn: () => step(1) },
      { icon: 'assignment', label: 'Summary', key: 'm', badge: S.openComments || '', fn: () => go('summary') },
      ...fileActions,
      { icon: 'more_horiz', label: 'More', fn: openMenu },
    ]);
  }

  function step(delta) {
    const next = S.files[S.cur + delta];
    if (next) goFile(next.path);
  }

  // ---------- Keyboard (desktop) ----------

  // Ctrl+S saves in the editor (capture phase, so CodeMirror and the browser don't get it first)
  addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 's' && S.view === 'editor') {
      e.preventDefault();
      saveEditor();
    }
  }, true);


  addEventListener('keydown', (e) => {
    const tag = (e.target.tagName || '').toLowerCase();
    if (tag === 'input' || tag === 'textarea' || e.target.closest?.('.cm-editor, #term') || e.ctrlKey || e.metaKey || e.altKey) return;
    if (S.view !== 'diff' || S.compose) return;
    const keys = {
      ArrowLeft: () => step(-1), ArrowRight: () => step(1),
      ArrowDown: () => moveSelection(1), j: () => moveSelection(1),
      ArrowUp: () => moveSelection(-1), k: () => moveSelection(-1),
      c: () => startComment(S.sel == null), e: () => openEditor(), a: () => startAsk(S.sel == null), m: () => go('summary'),
      f: () => toggleSetting('full'), s: () => isWide() && toggleSetting('split'),
      r: () => reload(), n: toggleDrawer,
      Escape: () => { if (!isWide()) showDrawer(false); showSheet(null); if (S.sel != null) select(S.sel); },
    };
    if (keys[e.key]) { e.preventDefault(); keys[e.key](); }
  });

  // ---------- Boot ----------

  wideQuery.addEventListener('change', () => {
    placeBar();
    showDrawer(isWide() && settings.nav);
    if (S.view === 'diff' && S.lines.length) renderDiff();
  });
  addEventListener('hashchange', route);
  (async () => {
    applySettings();
    placeBar();
    $('#btn-files').innerHTML = ic('menu');
    try { await loadFiles(); } catch (e) { fail(e); }
    if (isWide() && settings.nav) showDrawer(true);
    renderBar();
    route();
  })();
})();
