/* CozyInk renderer controller — round 4 UI.
   Home = pixel-art library room (pixel-home.js): bookcase shelves with
   notebook spines, desk objects (calendar / flashcard stack / pen cup),
   standing whiteboard, cork pinboard and clock reminders. Dialogs/panels/notebook keep the round 3 style. Notebook view: A4 pages, paper templates +
   patterns, all draw tools, stickers/washi, page flip, overview, zoom box.
   Depends on: DrawEngine (draw.js), PDF (pdf.js), Store/Organizer
   (storage.js), MACNOTES_PALETTES (palettes.js), Paper (paper.js). */
(function () {
 'use strict';
  const $ = (id) => document.getElementById(id);
  const PAGE_W = 794, PAGE_H = 1123;
  const TOOLS = ['pen', 'pencil', 'inkpen', 'calligraphy', 'highlighter', 'eraser', 'text', 'code', 'image',
    'shape-line', 'shape-rect', 'shape-circle', 'shape-triangle',
    'shape-arrow', 'shape-star', 'shape-heart', 'lasso', 'ruler'];
  const INK_COLORS = ['#2B2135', '#C65D7B', '#E03131', '#F08C00', '#E9C46A', '#2F9E44',
   '#1971C2', '#4E7AB1', '#7048E8', '#9B5FA6', '#8A6D4B', '#FFFFFF'];
  const PIN_COLORS = ['#FFE8A3', '#FFC9D6', '#C9E8D8', '#C5DBF5', '#E3D4F5', '#FFD9BE'];
  /* Pinned pictures always sit on white polaroid paper (older boards stored
     them yellow — normalize at render; text stickies keep their colour). */
  const PIN_PICTURE_COLOR = '#FFFFFF';
  const COVER_STYLES = [
    { id: 'classic', name: 'Classic' }, { id: 'minimal', name: 'Minimal' },
    { id: 'floral', name: 'Floral' }, { id: 'stripes', name: 'Stripes' },
    { id: 'dots', name: 'Dots' }, { id: 'plain', name: 'Plain' },
  ];
  const BOOKMARK_COLORS = ['#E03131', '#F08C00', '#E9C46A', '#2F9E44', '#1971C2', '#9B5FA6', '#EFA8BE'];
  const STICKERS = ['🌸', '🌷', '🌻', '🍒', '🍓', '🧸', '🐰', '🐱', '⭐', '💖', '🎀', '☁️',
   '🍰', '🍩', '🍦', '🍎', '🍋', '🍇', '🦋', '🐝', '🌙', '☀️', '🌈', '❄️',
   '🎵', '📚', '✏️', '💡', '🔖', '📌', '🧁', '🍪'];
  const WASHI = [
    { color: '#EFA8BE', pattern: 'dots' }, { color: '#A8DFCF', pattern: 'stripes' },
    { color: '#CEB5D4', pattern: 'stars' }, { color: '#F5E2AC', pattern: 'grid' },
    { color: '#B7D4EE', pattern: 'hearts' }, { color: '#F8CBA8', pattern: 'plain' },
  ];
  const PROFILE_ACCENTS = ['#C65D7B', '#E88CA0', '#9B5FA6', '#7048E8', '#4E7AB1',
   '#1971C2', '#2F9E44', '#E9A13B', '#F08C00', '#8A6D4B'];
  const SHORTCUT_ACTIONS = [
    ['undo', 'Undo'], ['redo', 'Redo'], ['pen', 'Pen'], ['pencil', 'Pencil'],
    ['inkpen', 'Ink pen'], ['calligraphy', 'Calligraphy pen'], ['highlighter', 'Highlighter'], ['eraser', 'Eraser'],
    ['lasso', 'Lasso'], ['ruler', 'Ruler'], ['text', 'Text'], ['new-page', 'New page'],
    ['prev-page', 'Previous page'], ['next-page', 'Next page'], ['overview', 'Page overview'],
  ];

  const state = {
    view: 'home', bookcases: [], notebooksByBc: {},
    currentBc: null, currentNb: null, currentNbListItem: null, currentPageIdx: 0,
    tool: 'pen', color: INK_COLORS[0],
    /* Per-tool size memory (tool-sizes.js): pen/pencil/ink pen/
       highlighter/eraser/line each keep their own size, persisted
       across restarts; state.size is the current tool's size. */
    toolSizes: (typeof window !== 'undefined' && window.ToolSizes)
      ? window.ToolSizes.load()
      : { pen: 3, pencil: 3, inkpen: 3, highlighter: 3, eraser: 3,
          'shape-line': 3 },
    size: 3, zoom: 0.82,
    engine: null, engineR: null, pdfDoc: null, pdfDocR: null,
    saveTimer: null, flipping: false,
    spread: false, sidebar: true,
    scratch: { on: false, strokes: [], drawing: null, erasing: null,
      eraseChanged: false, history: [[]], historyIdx: 0 },
    calCursor: null, calSelected: null, calNotes: {}, calEvents: [], exams: [],
    studyPrefs: { pomodoro: false, plainMode: 'countdown', focusMin: 25, breakMin: 5, countdownMin: 30, category: '', categories: [], subjects: [] },
    timer: { running: false, phase: 'focus', elapsedSec: 0, unloggedSec: 0,
      segmentStartMs: null, cycle: 0, interval: null, done: false },
    pinNotes: [], settings: { autoBackup: false, backupFolder: '', shortcuts: [] },
    profile: null, profilePromptDismissed: false, settingsLoaded: false,
    updater: { currentVersion: '', lastCheck: null, busy: false, installing: false },
    customPapers: [], imagePapers: [],
    drive: { configured: false, clientId: '', hasClientSecret: false, folderName: 'MacNotes Backups',
      autoBackup: false, connected: false, accountEmail: null, lastBackupAt: null,
      lastBackupName: null, lastError: null, busy: false },
    presenting: null, // {idx, cache:Map} while presentation mode is on
    modalLocked: false, penSettings: null,
    nib: (() => { try { return localStorage.getItem('macnotes-nib') || 'flat'; } catch (e) { return 'flat'; } })(),
    customStickers: [],
    reading: { on: false, idx: 0, flipping: false, muted: false, audio: null, wasFullscreen: false },
    engine: null, pdfDoc: null, saveTimer: null, flipping: false,
    calCursor: null, calSelected: null, calNotes: {}, calEvents: [],
    pinNotes: [], goals: [], settings: { autoBackup: false, backupFolder: '', shortcuts: [] },
    pinNotes: [], settings: { autoBackup: false, backupFolder: '', backupIntervalHours: 1,
      backupKeepRecent: 24, backupKeepDaily: 7, morningQuote: true, lastQuoteDate: null, shortcuts: [] },
    updater: { currentVersion: '', hasToken: false, lastCheck: null, busy: false, installing: false },
    modalLocked: false,
    zoombox: { on: false, region: { x: 90, y: 320, w: 320, h: 95 }, drawing: null,
      erasing: false, engine: null },
    dirtyPages: new Set(), // page indexes edited since last save (column-safe)
    lastInkSurface: 'page', // 'page' | 'scratch': Cmd+Z target
    selectedText: null, // {t, page, slot} while a text box is selected
    textEditing: false, // frame + format bar show only while editing (1.5)
    selectedCode: null, // {c, page, slot} while a code box is selected
    codeSession: null, // interactive run {id,c,page,slot,transcript,draft}
    pageHistories: new Map(), // unified undo per page id (page-history.js)
    textClipboard: null, // copied text-box snapshot for Cmd+V paste
    /* 1.7 Issues 5-6: selected image/sticker (text/code keep their
       own selection above) and the internal object clipboard for
       Cmd+X/C/V across pages. objectClipboard claims the system
       clipboard with a marker (see claimObjectClipboard) so a later
       external copy/paste-image wins over the stale object. */
    selectedObject: null, // {kind:'image'|'sticker', obj, page, slot}
    objectClipboard: null, // ObjectTransfer snapshot + marker fields
    objectDragging: null, // {kind, id, sourceIdx} during a cross-page drag
  };

  /* Page sheets: 'l'/'r' are the fixed spread sheets; in single-page
     view a pool of column sheets ('c0', 'c1', ...) is mounted into
     the joined page column (continuous scroll). Every sheet is
     {key, scaler, wrap, paper, pdf, draw, overlay, engine, idx};
     slotEls/engineForSlot/slotIdx resolve through this registry so
     overlay boxes, undo and saving work on whichever sheet shows a
     page. Spread view uses only 'l'/'r', exactly as before. */
  const sheetBySlot = {};
  const columnSheets = []; // pooled single-view sheets
  const column = {
    layout: null, // PageGeometry.columnLayout for current notebook
    nbKey: null, // notebook id + pages-array identity last laid out
    pagesRef: null,
    scrollRaf: 0,
    endAddBusy: false,
  };
  let zoomFinishGesture = () => {}; // wired in wireZoombox
  let scratchFinishGesture = () => {}; // wired in wireScratch
  function allEngines() {
    const out = [state.engine, state.engineR];
    columnSheets.forEach((sh) => { if (sh.engine) out.push(sh.engine); });
    return out.filter(Boolean);
  }

  /* ---------------- helpers ---------------- */
  function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function b64ToBytes(b64) { const bin = atob(b64); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u; }
  function mimeFromName(name) {
    const ext = String(name || '').split('.').pop().toLowerCase();
    return { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif' }[ext] || 'image/png';
  }
  function fileToBase64(file) {
    return new Promise((res, rej) => {
      const r = new FileReader();
      r.onload = () => res(String(r.result).split(',')[1] || '');
      r.onerror = rej; r.readAsDataURL(file);
    });
  }
  function setStatus(msg) { ['status', 'nb-status'].forEach((id) => { const s = $(id); if (s) s.textContent = msg; }); }
  let toastTimer = null;
  function toast(msg) {
    const t = $('toast'); t.textContent = msg; t.classList.remove('hidden');
    clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.add('hidden'), 3400);
  }
  function paletteOf(bc) {
    if (bc && Array.isArray(bc.palette) && bc.palette.length) return bc.palette;
    return window.MACNOTES_PALETTE_BY_ID(bc && bc.paletteId).colors;
  }
  function luminance(hex) {
    const m = /^#?([0-9a-f]{6})$/i.exec(hex || ''); if (!m) return 0.5;
    const n = parseInt(m[1], 16);
    return (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
  }
  function pad(n) { return String(n).padStart(2, '0'); }
  function dateKey(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function currentPenSettings() {
    if (!state.penSettings) {
      state.penSettings = window.PenSettings ? window.PenSettings.load()
        : { smoothness: 12, pressure: 100, minWidth: 40, maxWidth: 100 };
    }
    return state.penSettings;
  }
  /* Pen contact vs hover, shared by every ink surface that does not go
     through DrawEngine (whiteboard, scratch, zoom box, pin drag).
     Hover (pen above the tablet: no tip button, no pressure) only
     moves the cursor and never starts or continues ink. The maths
     lives in draw.js; these wrappers keep a safe fallback. */
  function penHover(e) {
    return window.DrawEngine ? window.DrawEngine.isPenHover(e)
      : !!(e && e.pointerType === 'pen' && !(e.buttons & 1) && !(e.pressure > 0));
  }
  function penHoverDown(e) {
    return window.DrawEngine ? window.DrawEngine.isPenHoverDown(e)
      : !!(e && e.pointerType === 'pen' && e.buttons != null &&
          !(e.buttons & 1) && !(e.pressure > 0));
  }
  function coalesced(e) {
    return window.DrawEngine ? window.DrawEngine.coalescedEvents(e) : [e];
  }
  function contactPressure(e) {
    return window.DrawEngine ? window.DrawEngine.contactPressure(e)
      : (e && e.pressure > 0 ? e.pressure : 0.5);
  }
  /* Append a point, interpolating fast movement so no samples are
     missed between frames. */
  function pushInkPoint(points, point, maxStep) {
    const prev = points[points.length - 1];
    const samples = window.DrawEngine
      ? window.DrawEngine.interpolatePoints(prev, point, maxStep || 8)
      : [point];
    samples.forEach((q) => points.push(q));
  }
  function flashcardSetCount() {
    try {
      return window.MacNotesAI ? window.MacNotesAI.listFlashcardSets().length : 0;
    } catch (e) { return 0; }
  }
  /* Once-a-day desktop reminder when flashcard-set cards are due
     (the in-library due banner covers the rest). Reuses the same
     Organizer.notify bridge as the study timer. */
  async function checkFlashcardDueReminder() {
    try {
      if (!window.MacNotesAI || !window.MacNotesAI.flashcardDueSummary) return;
      const summary = window.MacNotesAI.flashcardDueSummary();
      if (!summary.due) return;
      const today = dateKey(new Date());
      if (localStorage.getItem('macnotes-flashcard-due-notified') === today) return;
      localStorage.setItem('macnotes-flashcard-due-notified', today);
      await Organizer.notify('CozyInk flashcards',
        summary.due + (summary.due === 1 ? ' card is' : ' cards are') +
        ' due for review — open Flashcard sets and tap Study due.');
    } catch (e) { /* older backend: banner in the library still shows */ }
  }

  /* ---------------- modal ---------------- */
  function openModal(title, sub, wide, opts) {
    // Default replaces any open dialog; {stack:true} layers a second
    // dialog on top (custom-paper editor over the paper picker), and
    // closeModal() then pops just the top one.
    if (state.modalLocked && !(opts && opts.stack)) return { body: el('div'), actions: el('div'), box: el('div'), close: closeModal };
    if (!(opts && opts.stack)) $('modal-root').innerHTML = '';
    const back = el('div', 'modal-backdrop');
    const box = el('div', 'modal' + (wide ? ' wide' : ''));
    box.appendChild(el('h2', null, title));
    if (sub) box.appendChild(el('p', 'modal-sub', sub));
    const body = el('div', 'modal-body'); box.appendChild(body);
    const actions = el('div', 'modal-actions'); box.appendChild(actions);
    back.appendChild(box);
    back.addEventListener('pointerdown', (e) => { if (e.target === back) closeModal(); });
    $('modal-root').appendChild(back);
    return { body, actions, box, close: closeModal };
  }
  function closeModal() {
    if (state.modalLocked) return; // an update install is in progress
    const root = $('modal-root');
    if (root.lastChild) root.removeChild(root.lastChild);
  }
  function modalButtons(modal, okLabel, onOk) {
    const cancel = el('button', 'pill-btn', 'Cancel'); cancel.onclick = closeModal;
    const ok = el('button', 'pill-btn solid', okLabel);
    ok.onclick = async () => { try { await onOk(); } catch (e) { toast(e.message); } };
    modal.actions.append(cancel, ok);
    return ok;
  }
  function field(label, input) {
    const f = el('div', 'field'); f.appendChild(el('label', null, label)); f.appendChild(input); return f;
  }
  /* In-app replacement for window.prompt(), which Electron does not
     support — it throws "prompt() is not supported." inside the click
     handler, so the button silently did nothing (the "+ Sticky note"
     bug). Resolves the entered text, or null when cancelled (Cancel,
     backdrop click or Escape). Empty text is refused with a toast
     unless allowEmpty is set. */
  function textPromptModal(opts) {
    return new Promise((resolve) => {
      const modal = openModal(opts.title, opts.sub || '');
      const input = opts.multiline ? el('textarea', 'text-prompt-input') : el('input', 'text-prompt-input');
      if (!opts.multiline) input.type = 'text';
      else input.rows = 4;
      input.value = opts.initial || '';
      input.placeholder = opts.placeholder || '';
      input.setAttribute('aria-label', opts.label || opts.title);
      modal.body.appendChild(field(opts.label || 'Text', input));
      if (opts.multiline) {
        modal.body.appendChild(el('p', 'muted small', 'Tip: ⌘/Ctrl + Enter to save.'));
      }
      let settled = false;
      const settle = (value) => {
        if (settled) return;
        settled = true;
        document.removeEventListener('keydown', onKey, true);
        closeModal();
        resolve(value);
      };
      const submit = () => {
        const text = input.value;
        if (!opts.allowEmpty && !text.trim()) {
          toast('Write something first ');
          input.focus();
          return;
        }
        settle(text);
      };
      const onKey = (e) => {
        /* stopPropagation: the home Escape handler would otherwise see
           the just-closed modal and close the panel underneath too. */
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); settle(null); }
        else if (e.key === 'Enter' && (!opts.multiline || e.metaKey || e.ctrlKey)) {
          e.preventDefault(); e.stopPropagation(); submit();
        }
      };
      document.addEventListener('keydown', onKey, true);
      /* Backdrop click: openModal's own handler closes the dialog;
         settle(null) here too so the promise never dangles. */
      modal.box.parentElement.addEventListener('pointerdown', (e) => {
        if (e.target === modal.box.parentElement) settle(null);
      });
      const cancel = el('button', 'pill-btn', 'Cancel');
      cancel.type = 'button';
      cancel.onclick = () => settle(null);
      const ok = el('button', 'pill-btn solid', opts.okLabel || 'Save');
      ok.type = 'button';
      ok.onclick = submit;
      modal.actions.append(cancel, ok);
      input.focus();
      input.select();
    });
  }

  /* ---------------- theme ---------------- */
  function applyTheme(theme) {
    document.documentElement.dataset.theme = theme;
    try { localStorage.setItem('macnotes-theme', theme); } catch (e) { /* private mode */ }
    $('theme-toggle').innerHTML = window.MNIcon(theme === 'dark' ? 'sun' : 'moon') + (theme === 'dark' ? ' Day' : ' Evening');
    if (window.PixelHome) window.PixelHome.refresh();
  }
  function wireTheme() {
    let saved = 'light';
    try { saved = localStorage.getItem('macnotes-theme') || 'light'; } catch (e) { /* noop */ }
    applyTheme(saved === 'dark' ? 'dark' : 'light');
    $('theme-toggle').onclick = () =>
      applyTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');
  }

  /* ---------------- room life: seasonal decor ----------------
     Season choice lives in room-life.js (pure, unit-tested); here we
     persist it to localStorage (same pattern as the day/evening
     theme) and feed it to the pixel room. The sofa cat is room
     decoration only — no petting/feeding interaction. */
  const ROOM_LIFE_KEY = 'macnotes-room-life-v1';
  const BEAUTIFY_KEY = 'macnotes-beautify';
  let roomLife = null;
  /* Shape recognition is OFF by default so handwriting ("o", "i", ...)
     is never auto-corrected into a circle/straight line. Only an
     explicit saved 'on' (the user turned it on) enables it; the
     choice is then remembered. */
  let beautifyOn = false;
  try { beautifyOn = localStorage.getItem(BEAUTIFY_KEY) === 'on'; } catch (e) { /* noop */ }
  function loadRoomLife() {
    let raw = null;
    try { raw = JSON.parse(localStorage.getItem(ROOM_LIFE_KEY) || 'null'); } catch (e) { /* noop */ }
    roomLife = window.RoomLife.normalize(raw);
    saveRoomLife();
    return roomLife;
  }
  function saveRoomLife() {
    try { localStorage.setItem(ROOM_LIFE_KEY, JSON.stringify(roomLife)); } catch (e) { /* noop */ }
  }
  function syncRoomLife() {
    if (!roomLife) return;
    if (window.PixelHome) window.PixelHome.setData({ season: roomLife.season });
    const sel = $('season-select');
    if (sel && sel.value !== roomLife.season) sel.value = roomLife.season;
  }
  function wireRoomLife() {
    loadRoomLife();
    $('season-select').onchange = (e) => {
      roomLife.season = window.RoomLife.isSeason(e.target.value)
        ? e.target.value : 'default';
      saveRoomLife();
      syncRoomLife();
      const label = window.RoomLife.SEASONS.find((x) => x.id === roomLife.season);
      toast('Room decor: ' + (label ? label.icon + ' ' + label.label : roomLife.season));
    };
    syncRoomLife();
  }
  /* Shape recognition toggle, shared by notebook + whiteboard +
     Settings. One setter so every surface stays in sync and the
     choice persists. */
  function syncBeautifyButtons() {
    ['btn-beautify', 'btn-wb-beautify'].forEach((id) => {
      const b = $(id);
      if (!b) return;
      b.classList.toggle('active', beautifyOn);
      b.setAttribute('aria-pressed', beautifyOn ? 'true' : 'false');
    });
    const check = $('settings-shape-recognition');
    if (check) check.checked = beautifyOn;
    allEngines().forEach((eng) => eng.setBeautify(beautifyOn));
  }
  function setBeautify(on, announce) {
    beautifyOn = !!on;
    try { localStorage.setItem(BEAUTIFY_KEY, beautifyOn ? 'on' : 'off'); } catch (e) { /* noop */ }
    syncBeautifyButtons();
    if (announce) {
      toast(beautifyOn
        ? 'Shape recognition on — rough shapes snap clean (undo restores the rough stroke)'
        : 'Shape recognition off — handwriting stays exactly as drawn');
    }
  }
  function wireBeautify() {
    const toggle = () => setBeautify(!beautifyOn, true);
    $('btn-beautify').onclick = toggle;
    $('btn-wb-beautify').onclick = toggle;
    syncBeautifyButtons();
  }

  /* ---------------- per-tool size memory ----------------
     Pen/pencil/ink pen/highlighter/eraser/line each remember their
     own Size (tool-sizes.js, persisted in localStorage). Switching
     tools restores that tool's size into the slider, the preview
     dot and every page engine (spread + column sheets); moving the
     slider updates only the current tool's memory. Other tools
     (calligraphy, other shapes, lasso, ...) keep the current size
     as before and never overwrite a remembered one. Scratch paper
     and the zoom box read state.size, so they follow the current
     tool automatically. */
  const TOOL_SIZE_LABELS = { pen: 'Pen', pencil: 'Pencil', inkpen: 'Ink pen',
    highlighter: 'Highlighter', eraser: 'Eraser', 'shape-line': 'Line' };
  function syncSizeControls() {
    const range = $('size-range'), label = $('size-label'), preview = $('size-preview');
    if (range) range.value = state.size;
    if (label) label.textContent = state.size;
    if (preview) {
      preview.style.width = state.size + 'px';
      preview.style.height = state.size + 'px';
      preview.classList.toggle('eraser', state.tool === 'eraser');
      const name = TOOL_SIZE_LABELS[state.tool];
      preview.title = (name ? name + ' size ' : 'Size ') + state.size;
    }
    allEngines().forEach((eng) => eng.setSize(state.size));
  }
  function applyToolSize(tool) {
    if (window.ToolSizes) {
      state.size = window.ToolSizes.sizeFor(state.toolSizes, tool, state.size);
    }
    syncSizeControls();
  }
  function setCurrentSize(value) {
    const n = parseInt(value, 10);
    if (!isFinite(n)) return;
    state.size = Math.max(1, Math.min(40, n));
    if (window.ToolSizes && window.ToolSizes.isSizedTool(state.tool)) {
      state.toolSizes = window.ToolSizes.save(
        window.ToolSizes.withSize(state.toolSizes, state.tool, state.size));
    }
    syncSizeControls();
  }

  /* ---------------- views ---------------- */
  function showView(name) {
    state.view = name;
    syncFloatingInsertBar();
    $('view-home').classList.toggle('hidden', name !== 'home');
    $('view-notebook').classList.toggle('hidden', name !== 'notebook');
    $('view-whiteboard').classList.toggle('hidden', name !== 'whiteboard');
    if (name === 'whiteboard') requestAnimationFrame(() => { resizeWhiteboard(); drawWhiteboard(); });
    if (window.PixelHome) window.PixelHome.setVisible(name === 'home');
  }

  /* ---------------- search ---------------- */
  function wireSearch() {
    const input = $('search-input'), box = $('search-results');
    let timer = null;
    input.addEventListener('input', () => {
      clearTimeout(timer);
      const q = input.value.trim();
      if (!q) { box.classList.add('hidden'); return; }
      timer = setTimeout(async () => {
        let results = [];
        try { results = await Store.search(q); }
        catch (e) { results = localTitleSearch(q); }
        box.innerHTML = '';
        if (!results.length) box.appendChild(el('div', 'search-item', 'No matches for “' + q + '”'));
        results.slice(0, 30).forEach((r) => {
          const item = el('div', 'search-item');
          const where = r.match === 'handwriting'
            ? ' Handwriting' + (r.pageNumber ? ' · Page ' + r.pageNumber : '')
            : r.match === 'text'
              ? ' Text' + (r.pageNumber ? ' · Page ' + r.pageNumber : '')
              : r.match === 'bookcase' ? ' Bookcase' : ' Notebook';
          item.appendChild(el('b', null,
            (r.nbTitle || r.bcTitle || 'Notebook') +
            (r.nbTitle && r.bcTitle ? ' · ' + r.bcTitle : '')));
          item.appendChild(el('small', 'search-where', where));
          item.appendChild(el('span', null, r.snippet || ''));
          item.onclick = () => {
            box.classList.add('hidden');
            if (r.nbId) openNotebook(r.bcId, r.nbId, r.pageId);
            else {
              const bc = state.bookcases.find((x) => x.id === r.bcId);
              if (bc) bookcaseActionsModal(bc);
            }
          };
          box.appendChild(item);
        });
        box.classList.remove('hidden');
      }, 260);
    });
    document.addEventListener('pointerdown', (e) => {
      if (!e.target.closest('.search-box')) box.classList.add('hidden');
    });
  }
  function localTitleSearch(q) {
    const out = [], needle = q.toLowerCase();
    state.bookcases.forEach((bc) => {
      (state.notebooksByBc[bc.id] || []).forEach((nb) => {
        if (nb.title.toLowerCase().includes(needle)) {
          out.push({ bcId: bc.id, bcTitle: bc.title, nbId: nb.id, nbTitle: nb.title, pageId: null, snippet: nb.title });
        }
      });
    });
    return out;
  }

  /* ---------------- home: bookcase shelves ---------------- */
  async function refreshLibrary() {
    state.bookcases = await Store.listBookcases();
    state.notebooksByBc = {};
    for (const bc of state.bookcases) {
      try { state.notebooksByBc[bc.id] = await Store.listNotebooks(bc.id); }
      catch (e) { state.notebooksByBc[bc.id] = []; }
    }
    if (window.PixelHome) window.PixelHome.setData({
      bookcases: state.bookcases, notebooksByBc: state.notebooksByBc,
      flashcardCount: flashcardSetCount(),
    });
    if (window.PixelHome) window.PixelHome.setData({ bookcases: state.bookcases, notebooksByBc: state.notebooksByBc });
    if (window.MacNotesStudy) window.MacNotesStudy.refreshBadge();
  }

  /* Notebook cover preview (used by the cover picker in notebookModal). */
  function coverElement(bc, nb, index) {
    const palette = paletteOf(bc);
    const cover = nb.cover || {};
    const color = cover.color || palette[(index + 1) % palette.length];
    const style = COVER_STYLES.some((s) => s.id === cover.style) ? cover.style : 'classic';
    const c = el('div', 'cover style-' + style);
    c.style.backgroundColor = color;
    c.title = nb.title + (nb.kind === 'book' ? ' (PDF book)' : '');
    const title = el('div', 'cover-title', nb.title);
    if (luminance(color) > 0.72) title.style.color = '#5A3A4A';
    c.appendChild(title);
    const badge = el('span', 'cover-badge', nb.locked ? ' Locked' : (nb.kind === 'book' ? ' PDF' : (nb.pageCount != null ? nb.pageCount + (nb.pageCount === 1 ? ' page' : ' pages') : 'Notebook')));
    c.appendChild(badge);
    return c;
  }

  /* ---------------- home: pixel room (pixel-home.js) ----------------
     The room itself is drawn by PixelHome; app.js only feeds it data and
     handles its callbacks (see wireHome). Overflow bookcases list here. */
  function allBookcasesModal() {
    const modal = openModal('All bookcases', 'Pick a bookcase to open its options.');
    const list = el('div', 'bc-nb-list');
    state.bookcases.forEach((bc) => {
      const row = el('div', 'bc-nb-row');
      const grow = el('div', 'grow');
      grow.appendChild(el('b', null, bc.title));
      grow.appendChild(el('small', null, (state.notebooksByBc[bc.id] || []).length + ' notebooks'));
      const btn = el('button', null, 'Options');
      btn.onclick = () => bookcaseActionsModal(bc);
      row.append(grow, btn);
      list.appendChild(row);
    });
    modal.body.appendChild(list);
    const close = el('button', 'pill-btn', 'Close'); close.onclick = closeModal;
    modal.actions.appendChild(close);
  }

  /* Bookcase options: opened from a shelf nameplate/frame or a spine
     right-click. Reuses the existing create/edit/lock/delete flows. */
  function bookcaseActionsModal(bc) {
    const notebooks = state.notebooksByBc[bc.id] || [];
    const modal = openModal(bc.title,
      notebooks.length + (notebooks.length === 1 ? ' notebook' : ' notebooks') +
     ' on this shelf. Drop a PDF onto the shelf to add it as a book.', true);
    const actions = el('div', 'row-gap');
    const mk = (label, fn, solid) => {
      const b = el('button', 'pill-btn' + (solid ? ' solid' : ''), label);
      b.onclick = fn; return b;
    };
    actions.append(
      mk('＋ New notebook', () => notebookModal(bc, null), true),
      mk(' Add PDF book', async () => { closeModal(); await importPdfBookFlow(bc); }),
      mk(' Import shared', () => { if (window.MacNotesShare) window.MacNotesShare.importFlow(bc); }),
      mk(' Rename & palette', () => bookcaseModal(bc)),
      mk(' Delete bookcase', async () => {
        if (!window.confirm('Delete the bookcase “' + bc.title + '” and every notebook in it? This cannot be undone.')) return;
        await Store.deleteBookcase(bc.id);
        closeModal(); await refreshLibrary(); toast('Bookcase deleted');
      }),
    );
    modal.body.appendChild(actions);
    const list = el('div', 'bc-nb-list');
    if (!notebooks.length) list.appendChild(el('p', 'muted', 'No notebooks yet — add your first one above. '));
    notebooks.forEach((nb, i) => {
      const palette = paletteOf(bc);
      const color = (nb.cover && nb.cover.color) || palette[(i + 1) % palette.length];
      const row = el('div', 'bc-nb-row');
      const dot = el('span', 'dot'); dot.style.background = color;
      const grow = el('div', 'grow');
      grow.appendChild(el('b', null, nb.title));
      grow.appendChild(el('small', null,
        nb.locked ? ' Locked' : nb.kind === 'book' ? ' PDF book' :
        nb.pageCount != null ? nb.pageCount + (nb.pageCount === 1 ? ' page' : ' pages') : 'Notebook'));
      const open = el('button', null, 'Open');
      open.onclick = () => { closeModal(); openNotebook(bc.id, nb.id); };
      const edit = el('button', null, ' Edit');
      edit.title = 'Cover, paper & title';
      edit.onclick = () => notebookModal(bc, nb);
      const lock = el('button', null, nb.locked ? ' Unlock' : ' Lock');
      lock.title = 'Password lock (privacy lock)';
      lock.onclick = () => lockNotebookFlow(bc, nb);
      const del = el('button', null, ' Delete');
      del.onclick = async () => {
        if (!window.confirm('Delete “' + nb.title + '”? This cannot be undone.')) return;
        await Store.deleteNotebook(bc.id, nb.id);
        await refreshLibrary(); toast('Notebook deleted'); bookcaseActionsModal(bc);
      };
      row.append(dot, grow, open, edit, lock, del);
      list.appendChild(row);
    });
    modal.body.appendChild(list);
    const close = el('button', 'pill-btn', 'Close'); close.onclick = closeModal;
    modal.actions.appendChild(close);
  }

  /* ---------------- create / edit modals ---------------- */
  function palettePicker(selectedId, onPick) {
    const wrap = el('div', 'palette-list');
    window.MACNOTES_PALETTES.forEach((p) => {
      const btn = el('button', 'palette-option' + (p.id === selectedId ? ' selected' : ''));
      btn.type = 'button';
      const sw = el('span', 'swatches');
      p.colors.forEach((hex) => { const i = el('i'); i.style.background = hex; sw.appendChild(i); });
      btn.append(sw, el('b', null, p.name));
      btn.onclick = () => {
        wrap.querySelectorAll('.palette-option').forEach((x) => x.classList.toggle('selected', x === btn));
        onPick(p);
      };
      wrap.appendChild(btn);
    });
    const selected = wrap.querySelector('.palette-option.selected');
    if (selected) requestAnimationFrame(() => selected.scrollIntoView({ block: 'nearest' }));
    return wrap;
  }

  function bookcaseModal(existing) {
    const modal = openModal(existing ? 'Edit bookcase' : 'New bookcase',
     'Pick a palette — the notebook spines on this shelf will follow it.');
    const name = el('input'); name.type = 'text';
    name.value = existing ? existing.title : ''; name.placeholder = 'Bookcase name…';
    modal.body.appendChild(field('Bookcase name', name));
    let picked = existing
      ? (window.MACNOTES_PALETTES.find((p) => p.id === existing.paletteId) || { id: null, colors: paletteOf(existing) })
      : window.MACNOTES_PALETTES[1];
    modal.body.appendChild(field('Palette', palettePicker(picked.id, (p) => { picked = p; })));
    modalButtons(modal, existing ? 'Save' : 'Create bookcase', async () => {
      const title = name.value.trim() || 'New bookcase';
      if (existing) {
        if (title !== existing.title) await Store.renameBookcase(existing.id, title);
        try { await Store.setBookcasePalette(existing.id, picked.id, picked.colors); }
        catch (e) { toast('Renamed; saving the palette needs a newer backend'); }
      } else {
        await Store.createBookcase(title, { paletteId: picked.id, palette: picked.colors });
      }
      closeModal(); await refreshLibrary(); toast(existing ? 'Bookcase saved' : 'Bookcase created ');
    });
    name.focus();
  }

  async function loadCustomPapers() {
    try {
      const list = await Store.listCustomPapers();
      state.customPapers = Array.isArray(list) ? list : [];
    } catch (e) { state.customPapers = []; }
    return state.customPapers;
  }

  async function loadImagePapers() {
    try {
      const list = await Store.listImagePapers();
      state.imagePapers = Array.isArray(list) ? list : [];
    } catch (e) { state.imagePapers = []; }
    return state.imagePapers;
  }
  /* Image paper bitmaps load lazily through Paper's cache: the
     loader fetches bytes from userData via IPC, and when one lands
     every visible sheet + thumbnail repaints (draw() itself is
     synchronous and paints just the bg colour until then). */
  let paperImageWired = false;
  function wirePaperImages() {
    if (paperImageWired || !window.Paper) return;
    paperImageWired = true;
    window.Paper.setImageLoader((id) => Store.getImagePaperData(id));
    let repaintTimer = null;
    window.Paper.onImageReady(() => {
      clearTimeout(repaintTimer);
      repaintTimer = setTimeout(() => {
        if (state.view !== 'notebook' || !state.currentNb) return;
        Object.keys(sheetBySlot).forEach((key) => {
          if (sheetBySlot[key].idx >= 0) renderPaper(key);
        });
        renderPageList();
        drawZoombox();
      }, 30);
    });
  }

  /* Paper picker row. For kind 'template' the tiles are the built-in
     templates plus the owner's saved custom papers (value
    'custom:<id>') and imported image papers (value 'image:<id>') —
    onPick also receives the spec — plus "＋ New custom paper" and
    "＋ Import image" tiles. Saved tiles get a ✎ to edit/delete that
     template (pages already using it keep their snapshot either way). */
  function paperChoiceRow(kind, selected, onPick) {
    const wrap = el('div', 'paper-preview-row paper-preview-' + kind);
    const tile = (value, name, paper, spec) => {
      const btn = el('button', 'paper-choice' + (value === selected ? ' selected' : ''));
      btn.type = 'button';
      const cv = document.createElement('canvas'); cv.width = 296; cv.height = 416;
      const paintTile = () =>
        window.Paper.drawPreview(cv.getContext('2d'), cv.width, cv.height, paper);
      paintTile();
      if (paper.template === 'image' && paper.image) {
        // Bitmap may still be loading: repaint the tile when it lands.
        window.Paper.ensureImage(paper.image).then((ok) => { if (ok) paintTile(); });
      }
      btn.append(cv, el('span', null, name));
      btn.onclick = () => {
        wrap.querySelectorAll('.paper-choice').forEach((x) => x.classList.toggle('selected', x === btn));
        onPick(value, spec || null);
      };
      if (spec) {
        const isImage = value.indexOf('image:') === 0;
        const edit = el('span', 'paper-choice-edit'); edit.innerHTML = window.MNIcon('edit');
        edit.title = 'Edit or delete “' + name + '”';
        edit.onclick = (e) => {
          e.stopPropagation();
          const editor = isImage ? imagePaperEditorModal : customPaperEditorModal;
          editor(spec, async (saved) => {
            if (isImage) await loadImagePapers(); else await loadCustomPapers();
            const prefix = isImage ? 'image:' : 'custom:';
            const fresh = paperChoiceRow(kind,
              saved ? prefix + saved.id : selected, onPick);
            wrap.replaceWith(fresh);
            if (saved) onPick(prefix + saved.id, saved);
          });
        };
        btn.appendChild(edit);
      }
      wrap.appendChild(btn);
      return btn;
    };
    if (kind === 'pattern') {
      window.Paper.PATTERNS.forEach((item) =>
        tile(item.id, item.name, { template: 'blank', pattern: item.id }));
      return wrap;
    }
    window.Paper.TEMPLATES.forEach((item) =>
      tile(item.id, item.name, { template: item.id, pattern: null }));
    state.customPapers.forEach((spec) =>
      tile('custom:' + spec.id, spec.name,
        { template: 'custom', pattern: null, custom: spec }, spec));
    state.imagePapers.forEach((spec) =>
      tile('image:' + spec.id, spec.name,
        { template: 'image', pattern: null, image: spec }, spec));
    const add = el('button', 'paper-choice paper-choice-new');
    add.type = 'button';
    add.append(el('span', 'paper-choice-plus', '＋'), el('span', null, 'New custom paper'));
    add.onclick = () => {
      customPaperEditorModal(null, async (saved) => {
        if (!saved) return;
        await loadCustomPapers();
        wrap.replaceWith(paperChoiceRow(kind, 'custom:' + saved.id, onPick));
        onPick('custom:' + saved.id, saved);
      });
    };
    wrap.appendChild(add);
    const imp = el('button', 'paper-choice paper-choice-new');
    imp.type = 'button';
    imp.append(el('span', 'paper-choice-plus', '＋'), el('span', null, 'Import image'));
    imp.title = 'Use a picture as notebook paper — saved as a reusable template';
    imp.onclick = async () => {
      const saved = await importImagePaperFlow();
      if (!saved) return;
      wrap.replaceWith(paperChoiceRow(kind, 'image:' + saved.id, onPick));
      onPick('image:' + saved.id, saved);
    };
    wrap.appendChild(imp);
    return wrap;
  }

  /* Custom paper editor: name, background, ruling style, spacing,
     line colour and margins, with a live preview. Saved templates
     appear in every paper picker. onDone(savedSpec|null) fires after
     save/delete (null = deleted or cancelled). */
  function customPaperEditorModal(existing, onDone) {
    const spec = window.Paper.normalizeCustom(existing) || {
      id: null, name: 'My paper', bg: '#fff7fa', style: 'line', spacing: 34,
      lineColor: '#d696af', marginLeft: 64, marginRight: 40,
      marginTop: 48, marginBottom: 40,
    };
    const modal = openModal(existing ? 'Edit custom paper' : 'New custom paper',
     'Design your own paper — it will appear in every paper picker. ' +
     'Pages already using a template keep their copy if you edit or delete it.',
      false, { stack: true });
    const layout = el('div', 'custom-paper-layout');
    const form = el('div', 'custom-paper-form');
    const previewWrap = el('div', 'custom-paper-preview');
    const preview = document.createElement('canvas');
    preview.width = 296; preview.height = 416;
    previewWrap.appendChild(preview);
    const redraw = () => window.Paper.drawPreview(
      preview.getContext('2d'), preview.width, preview.height,
      { template: 'custom', pattern: null, custom: spec });
    const name = el('input'); name.type = 'text'; name.value = spec.name;
    name.maxLength = 40; name.placeholder = 'Paper name…';
    name.oninput = () => { spec.name = name.value; };
    form.appendChild(field('Name', name));
    const colorField = (label, key) => {
      const row = el('div', 'row-gap');
      const input = el('input', 'swatch-input'); input.type = 'color';
      input.value = spec[key]; input.title = label;
      const hex = el('span', 'muted small', spec[key]);
      input.oninput = () => { spec[key] = input.value; hex.textContent = input.value; redraw(); };
      row.append(input, hex);
      return field(label, row);
    };
    form.appendChild(colorField('Background colour', 'bg'));
    const style = el('select');
    [['line', 'Lined'], ['grid', 'Grid'], ['dot', 'Dotted'], ['blank', 'Blank']]
      .forEach(([value, label]) => {
        const opt = el('option', null, label); opt.value = value; style.appendChild(opt);
      });
    style.value = spec.style;
    style.onchange = () => { spec.style = style.value; redraw(); };
    form.appendChild(field('Ruling', style));
    const spacing = el('input'); spacing.type = 'range';
    spacing.min = '14'; spacing.max = '72'; spacing.step = '2'; spacing.value = spec.spacing;
    const spacingLabel = el('span', 'muted small', spec.spacing + ' px');
    spacing.oninput = () => {
      spec.spacing = parseInt(spacing.value, 10);
      spacingLabel.textContent = spec.spacing + ' px'; redraw();
    };
    const spacingRow = el('div', 'row-gap'); spacingRow.append(spacing, spacingLabel);
    form.appendChild(field('Line / grid / dot spacing', spacingRow));
    form.appendChild(colorField('Line colour', 'lineColor'));
    const marginGrid = el('div', 'margin-grid');
    [['marginLeft', 'Left'], ['marginRight', 'Right'],
     ['marginTop', 'Top'], ['marginBottom', 'Bottom']].forEach(([key, label]) => {
      const input = el('input'); input.type = 'number';
      input.min = '0'; input.max = '240'; input.step = '4'; input.value = spec[key];
      input.oninput = () => {
        spec[key] = Math.max(0, Math.min(240, parseInt(input.value, 10) || 0));
        redraw();
      };
      marginGrid.appendChild(field(label + ' margin', input));
    });
    form.appendChild(marginGrid);
    layout.append(form, previewWrap);
    modal.body.appendChild(layout);
    redraw();
    if (existing && existing.id) {
      const del = el('button', 'pill-btn danger', ' Delete template');
      del.onclick = async () => {
        if (!window.confirm('Delete the custom paper “' + spec.name +
         '”? Pages already using it keep their copy.')) return;
        try {
          await Store.deleteCustomPaper(existing.id);
          closeModal(); toast('Custom paper deleted');
          if (onDone) onDone(null);
        } catch (e) { toast(e.message); }
      };
      modal.actions.appendChild(del);
    }
    modalButtons(modal, existing ? 'Save paper' : 'Create paper', async () => {
      spec.name = name.value.trim() || 'Custom paper';
      const saved = await Store.saveCustomPaper({ ...spec, id: existing ? existing.id : null });
      closeModal();
      toast('Custom paper saved ');
      if (onDone) onDone(saved);
    });
    name.focus();
    name.select();
  }


  /* ---- imported image paper (Issue 9) ---- */
  /* Decode a picked image, cap it at 1800px on the long side
     (presentation renders pages at 2x = 1588px wide, so this keeps
     full quality on screen and in export without storing a 12MP
     photo per template), sample the edge colour for the leftover
     paper background, and save it as a reusable template. The
     original aspect ratio is preserved exactly: the stored
     width/height are the capped bitmap's, and placement only ever
     stores x/y/w (height derived). Returns the saved spec or null. */
  async function importImagePaperFlow() {
    if (!window.macNotes || !window.macNotes.dialog) {
      toast('Importing images needs the desktop app'); return null;
    }
    const res = await window.macNotes.dialog.openImage();
    if (!res || res.canceled) return null;
    if (res.error) { toast('Couldn’t import image: ' + res.error); return null; }
    try {
      const srcUrl = 'data:' + mimeFromName(res.name) + ';base64,' + res.dataBase64;
      const img = await loadImageSrc(srcUrl);
      const iw = img.naturalWidth, ih = img.naturalHeight;
      if (!iw || !ih) throw new Error('That image could not be read');
      const scale = Math.min(1, 1800 / Math.max(iw, ih));
      const w = Math.max(1, Math.round(iw * scale));
      const h = Math.max(1, Math.round(ih * scale));
      const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
      const ctx = cv.getContext('2d');
      ctx.drawImage(img, 0, 0, w, h);
      // Edge colour (corners averaged) becomes the paper background,
      // so the leftover around a fitted image blends with the image.
      // Any real transparency keeps PNG; opaque photos save as JPEG.
      let bg = '#fffdfb', hasAlpha = false;
      try {
        const px = ctx.getImageData(0, 0, w, h).data;
        const at = (x, y) => { const i = (y * w + x) * 4; return [px[i], px[i + 1], px[i + 2], px[i + 3]]; };
        const corners = [at(0, 0), at(w - 1, 0), at(0, h - 1), at(w - 1, h - 1)]
          .filter((c) => c[3] > 200);
        if (corners.length) {
          const avg = [0, 1, 2].map((k) =>
            Math.round(corners.reduce((a, c) => a + c[k], 0) / corners.length));
          bg = '#' + avg.map((v) => v.toString(16).padStart(2, '0')).join('');
        }
        for (let i = 3; i < px.length; i += 4 * 7) {
          if (px[i] < 250) { hasAlpha = true; break; }
        }
      } catch (e) { /* sampling is best-effort */ }
      const dataUrl = hasAlpha ? cv.toDataURL('image/png')
        : cv.toDataURL('image/jpeg', 0.9);
      const name = String(res.name || 'Image paper').replace(/\.[^.]+$/, '').slice(0, 60) || 'Image paper';
      const fit = window.Paper.fitRect(w, h, PAGE_W, PAGE_H);
      const saved = await Store.importImagePaper({
        name, dataUrl, width: w, height: h, bg,
        x: fit.x, y: fit.y, w: fit.w,
      });
      await loadImagePapers();
      // Bytes are already here: register so previews paint instantly.
      window.Paper.registerImageData(saved.id, dataUrl);
      toast('Image paper saved — drag to position it, scale keeps its shape');
      return saved;
    } catch (e) {
      toast('Couldn’t import image: ' + (e.message || e));
      return null;
    }
  }

  /* Placement editor for an image-paper spec (mutates spec in
     place): drag the preview to move the image on the page, slider
     scales it around its centre. Ratio is locked by construction —
     only x/y/w change, height is always derived. */
  function imagePlacementEditor(spec) {
    const wrap = el('div', 'image-paper-editor');
    const cv = document.createElement('canvas');
    cv.width = 296; cv.height = 416; cv.className = 'image-paper-preview';
    cv.title = 'Drag to position the image on the page';
    const redraw = () => window.Paper.drawPreview(
      cv.getContext('2d'), cv.width, cv.height,
      { template: 'image', pattern: null, image: spec });
    redraw();
    window.Paper.ensureImage(spec).then((ok) => { if (ok) redraw(); });
    const clampPos = () => {
      const r = window.Paper.imageRect(spec);
      spec.x = Math.max(-(r.w - 40), Math.min(PAGE_W - 40, spec.x));
      spec.y = Math.max(-(r.h - 40), Math.min(PAGE_H - 40, spec.y));
    };
    cv.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      cv.setPointerCapture(e.pointerId);
      const rect = cv.getBoundingClientRect();
      const startX = e.clientX, startY = e.clientY, ox = spec.x, oy = spec.y;
      const move = (ev) => {
        spec.x = ox + (ev.clientX - startX) / rect.width * PAGE_W;
        spec.y = oy + (ev.clientY - startY) / rect.height * PAGE_H;
        clampPos(); redraw();
      };
      const up = () => {
        cv.removeEventListener('pointermove', move);
        cv.removeEventListener('pointerup', up);
        cv.removeEventListener('pointercancel', up);
      };
      cv.addEventListener('pointermove', move);
      cv.addEventListener('pointerup', up);
      cv.addEventListener('pointercancel', up);
    });
    const fit = window.Paper.fitRect(spec.width, spec.height, PAGE_W, PAGE_H);
    const scaleRow = el('div', 'row-gap');
    const slider = el('input'); slider.type = 'range';
    slider.min = '10'; slider.max = '300'; slider.step = '1';
    slider.value = String(Math.round(spec.w / fit.w * 100));
    slider.setAttribute('aria-label', 'Image size (aspect ratio locked)');
    const scaleLabel = el('span', 'muted small', slider.value + '%');
    slider.oninput = () => {
      const r = window.Paper.imageRect(spec);
      const cx = spec.x + r.w / 2, cy = spec.y + r.h / 2;
      spec.w = Math.max(40, Math.min(PAGE_W * 3, fit.w * Number(slider.value) / 100));
      const nr = window.Paper.imageRect(spec);
      spec.x = cx - nr.w / 2; spec.y = cy - nr.h / 2;
      clampPos();
      scaleLabel.textContent = slider.value + '%';
      redraw();
    };
    const fitBtn = el('button', 'pill-btn', 'Fit to page');
    fitBtn.type = 'button';
    fitBtn.onclick = () => {
      spec.x = fit.x; spec.y = fit.y; spec.w = fit.w;
      slider.value = '100'; scaleLabel.textContent = '100%';
      redraw();
    };
    scaleRow.append(el('span', 'muted small', 'Size'), slider, scaleLabel, fitBtn);
    const bgRow = el('div', 'row-gap');
    const bgInput = el('input', 'swatch-input'); bgInput.type = 'color';
    bgInput.value = spec.bg; bgInput.title = 'Paper background colour';
    const bgHex = el('span', 'muted small', spec.bg);
    bgInput.oninput = () => { spec.bg = bgInput.value; bgHex.textContent = bgInput.value; redraw(); };
    bgRow.append(el('span', 'muted small', 'Paper background'), bgInput, bgHex);
    wrap.append(cv, scaleRow, bgRow,
      el('div', 'muted small',
        'Drag the image to position it. Scaling always keeps the original shape — ' +
        'the area around it stays paper, the image is never stretched.'));
    return wrap;
  }

  /* Edit/delete a saved image template (name, background, default
     placement). Pages already using it keep their snapshot. */
  function imagePaperEditorModal(existing, onDone) {
    const spec = { ...window.Paper.normalizeImage(existing) };
    const modal = openModal('Edit image paper',
      'This template appears in every paper picker. Pages already using it ' +
      'keep their own position and size if you edit or delete it.',
      false, { stack: true });
    const name = el('input'); name.type = 'text'; name.value = spec.name;
    name.maxLength = 60; name.placeholder = 'Paper name…';
    modal.body.appendChild(field('Name', name));
    modal.body.appendChild(imagePlacementEditor(spec));
    const del = el('button', 'pill-btn danger', 'Delete template');
    del.onclick = async () => {
      if (!window.confirm('Delete the image paper “' + spec.name +
       '”? Pages already using it keep their paper.')) return;
      try {
        await Store.deleteImagePaper(existing.id);
        closeModal(); toast('Image paper deleted');
        if (onDone) onDone(null);
      } catch (e) { toast(e.message); }
    };
    modal.actions.appendChild(del);
    modalButtons(modal, 'Save paper', async () => {
      spec.name = name.value.trim() || 'Image paper';
      const saved = await Store.updateImagePaper(spec);
      closeModal();
      toast('Image paper saved');
      if (onDone) onDone(saved);
    });
    name.focus();
  }

  function notebookModal(bc, existing) {
    const palette = paletteOf(bc);
    const modal = openModal(existing ? 'Edit notebook' : 'New notebook',
     'Cover, colour and paper for a notebook on the “' + bc.title + '” shelf.', true);
    const name = el('input'); name.type = 'text';
    name.value = existing ? existing.title : ''; name.placeholder = 'Notebook title…';
    modal.body.appendChild(field('Notebook title', name));

    let coverStyle = (existing && existing.cover && existing.cover.style) || 'classic';
    let coverColor = (existing && existing.cover && existing.cover.color) || palette[1] || palette[0];
    const previewRow = el('div', 'cover-preview-row');
    const renderPreviews = () => {
      previewRow.innerHTML = '';
      COVER_STYLES.forEach((s) => {
        const btn = el('button', 'cover-choice' + (s.id === coverStyle ? ' selected' : ''));
        btn.type = 'button'; btn.title = s.name;
        const fake = { title: name.value.trim() || 'Notebook', cover: { style: s.id, color: coverColor }, kind: 'notebook', pageCount: 1 };
        const preview = coverElement(bc, fake, 0);
        preview.onclick = null; preview.style.pointerEvents = 'none';
        btn.append(preview, el('span', 'cover-choice-name', s.name));
        btn.onclick = () => { coverStyle = s.id; renderPreviews(); };
        previewRow.appendChild(btn);
      });
    };
    name.addEventListener('input', renderPreviews);
    modal.body.appendChild(field('Cover style', previewRow));
    renderPreviews();

    const colorRow = el('div', 'color-row');
    const renderColors = () => {
      colorRow.innerHTML = '';
      [...palette, '#F3C6D3', '#CEB5D4', '#102B53', '#FFFFFF'].forEach((hex) => {
        const b = el('button', 'swatch' + (hex === coverColor ? ' active' : ''));
        b.type = 'button'; b.style.setProperty('--sw', hex); b.title = hex;
        b.onclick = () => { coverColor = hex; renderColors(); renderPreviews(); };
        colorRow.appendChild(b);
      });
      const custom = el('input', 'swatch-input'); custom.type = 'color'; custom.value = coverColor;
      custom.title = 'Custom colour';
      custom.oninput = () => { coverColor = custom.value; renderPreviews(); };
      colorRow.appendChild(custom);
    };
    modal.body.appendChild(field('Cover colour (from the shelf palette)', colorRow));
    renderColors();

    let customSpec = (existing && existing.paper && existing.paper.custom) || null;
    let imageSpec = (existing && existing.paper && existing.paper.image) || null;
    let template = customSpec ? 'custom:' + (customSpec.id || '')
      : imageSpec ? 'image:' + (imageSpec.id || '')
      : (existing && existing.paper && existing.paper.template) || 'grid';
    let pattern = (existing && existing.paper && existing.paper.pattern) || null;
    modal.body.appendChild(field('Paper type', paperChoiceRow('template', template,
      (id, spec) => {
        template = id;
        customSpec = id.indexOf('custom:') === 0 ? spec : null;
        imageSpec = id.indexOf('image:') === 0 ? spec : null;
      })));
    modal.body.appendChild(field('Page pattern (subtle, keeps handwriting clear)', paperChoiceRow('pattern', pattern, (id) => { pattern = id; })));

    modalButtons(modal, existing ? 'Save' : 'Create notebook', async () => {
      const title = name.value.trim() || 'New notebook';
      const cover = { style: coverStyle, color: coverColor };
      const paper = customSpec
        ? { template: 'custom', pattern, custom: customSpec }
        : imageSpec
          ? { template: 'image', pattern, image: imageSpec }
          : { template, pattern };
      if (existing) {
        if (title !== existing.title) await Store.renameNotebook(bc.id, existing.id, title);
        let warned = false;
        try { await Store.setNotebookCover(bc.id, existing.id, cover); } catch (e) { warned = true; }
        try { await Store.setNotebookPaper(bc.id, existing.id, paper); } catch (e) { warned = true; }
        if (warned) toast('Renamed; saving cover/paper needs a newer backend');
        if (state.currentNb && state.currentNb.meta.id === existing.id) {
          state.currentNb.meta.cover = cover; state.currentNb.meta.paper = paper;
          state.currentNb.meta.title = title; $('nb-title').textContent = title; renderPaper();
        }
      } else {
        const meta = await Store.createNotebook(bc.id, title, { cover, paper });
        closeModal(); await refreshLibrary();
        await openNotebook(bc.id, meta.id); toast('Notebook created '); return;
      }
      closeModal(); await refreshLibrary(); toast('Notebook saved');
    });
    name.focus();
  }

  async function lockNotebookFlow(bc, nb) {
    if (nb.locked) { unlockModal(bc.id, nb.id, nb.title, async () => { await refreshLibrary(); toast('Unlocked '); }); return; }
    const modal = openModal(nb.locked ? 'Change / remove notebook lock' : 'Lock notebook with a password',
     'This is an in-app privacy lock (not file encryption). Leave blank and save to remove the lock.');
    const pw = el('input'); pw.type = 'password'; pw.placeholder = 'New password…';
    modal.body.appendChild(field('Password', pw));
    modalButtons(modal, 'Save', async () => {
      await Store.setNotebookPassword(bc.id, nb.id, pw.value || null);
      closeModal(); await refreshLibrary(); toast(pw.value ? 'Notebook locked ' : 'Lock removed');
    });
    pw.focus();
  }

  /* ---------------- PDF book import ---------------- */
  async function importPdfBookFlow(bc) {
    const res = await window.macNotes.dialog.openPdf();
    if (!res || res.canceled) return;
    if (res.error) { toast('Couldn’t import PDF: ' + res.error); return; }
    try { await importPdfBookData(bc, res.name.replace(/\.pdf$/i, ''), res.dataBase64); }
    catch (e) { toast('Couldn’t import PDF: ' + e.message); }
  }
  async function importPdfBookData(bc, title, dataBase64) {
    await window.PDF.load(b64ToBytes(dataBase64)); // readable? fail loudly
    try {
      const book = await Store.importPdfBook(bc.id, title, dataBase64);
      if (book && book.error) throw new Error(book.error);
      await refreshLibrary(); toast('Added the book “' + title + '” ');
      if (book && book.id) await openNotebook(bc.id, book.id);
    } catch (e) {
      // Fallback (older backend): notebook + PDF pages, same visible result.
      const meta = await Store.createNotebook(bc.id, title, { cover: { style: 'classic', color: paletteOf(bc)[0] } });
      await addPdfPagesToNotebook(bc.id, meta.id, title + '.pdf', dataBase64);
      await refreshLibrary(); await openNotebook(bc.id, meta.id);
      toast('Added the book “' + title + '” ');
    }
  }
  async function addPdfPagesToNotebook(bcId, nbId, name, dataBase64) {
    // Validate first: a PDF the app cannot read must fail loudly here,
    // not silently after saving an orphan asset.
    const doc = await window.PDF.load(b64ToBytes(dataBase64));
    const count = Math.min(await window.PDF.pageCount(doc), 200);
    if (!count) throw new Error('That PDF has no pages.');
    const rel = await Store.saveAsset(bcId, nbId, name, dataBase64);
    if (rel && rel.error) throw new Error(rel.error);
    for (let i = 0; i < count; i++) {
      const size = await window.PDF.getPageSize(doc, i).catch(() => null);
      await Store.addPage(bcId, nbId, 'pdf', {
        file: rel, pageIndex: i,
        width: size ? size.width : null, height: size ? size.height : null,
      });
    }
    return count;
  }

  /* ---------------- calendar ---------------- */
  async function refreshCalendar() {
    const cursor = state.calCursor;
    const yyyyMm = cursor.getFullYear() + '-' + pad(cursor.getMonth() + 1);
    $('cal-title').textContent = ['January','February','March','April','May','June','July','August','September','October','November','December'][cursor.getMonth()] + ' ' + cursor.getFullYear();
    state.calNotes = {};
    try {
      (await Organizer.listMonthNotes(yyyyMm)).forEach((n) => { state.calNotes[n.date] = n.text; });
    } catch (e) { /* keep empty */ }
    state.calEvents = [];
    try { state.calEvents = await Organizer.listEvents(yyyyMm); } catch (e) { /* older backend */ }
    renderCalendarGrid();
    await renderCalDetail();
  }
  function renderCalendarGrid() {
    const grid = $('cal-grid'); grid.innerHTML = '';
    const cursor = state.calCursor;
    const first = new Date(cursor.getFullYear(), cursor.getMonth(), 1);
    const startOffset = (first.getDay() + 6) % 7; // Monday first
    const todayKey = dateKey(new Date());
    for (let i = 0; i < 42; i++) {
      const d = new Date(cursor.getFullYear(), cursor.getMonth(), 1 - startOffset + i);
      const key = dateKey(d);
      const btn = el('button', 'cal-day' +
        (d.getMonth() !== cursor.getMonth() ? ' other' : '') +
        (key === todayKey ? ' today' : '') +
        (key === state.calSelected ? ' selected' : ''), String(d.getDate()));
      const has = state.calNotes[key] || state.calEvents.some((ev) => ev.date === key) ||
        state.exams.some((ex) => ex.date === key);
      if (has) btn.appendChild(el('span', 'dot'));
      btn.onclick = async () => { state.calSelected = key; renderCalendarGrid(); await renderCalDetail(); };
      grid.appendChild(btn);
    }
  }
  /* Quote for the selected calendar day (same deterministic pick as the
     morning card, so any past/future day can be browsed and copied). */
  function renderCalQuote(key) {
    const box = $('cal-quote');
    if (!box) return;
    if (!window.MacNotesQuotes) { box.classList.add('hidden'); return; }
    box.classList.remove('hidden');
    const quote = window.MacNotesQuotes.quoteOfDay(key);
    $('cal-quote-label').textContent =
      key === dateKey(new Date()) ? 'Quote of the day' : 'Quote for this day';
    $('cal-quote-text').textContent = '“' + quote.text + '”';
    const author = $('cal-quote-author');
    author.textContent = quote.author ? '— ' + quote.author : '';
    author.classList.toggle('hidden', !quote.author);
    $('btn-copy-quote').onclick = async () => {
      const text = quote.text + (quote.author ? ' — ' + quote.author : '');
      try {
        await navigator.clipboard.writeText(text);
        toast('Quote copied');
      } catch (e) {
        const ta = document.createElement('textarea');
        ta.value = text; document.body.appendChild(ta);
        ta.select();
        try { document.execCommand('copy'); toast('Quote copied'); }
        catch (e2) { toast('Copy failed — select the quote and press Cmd+C'); }
        ta.remove();
      }
    };
  }
  async function renderCalDetail() {
    const key = state.calSelected;
    renderCalQuote(key);
    const d = new Date(key + 'T00:00:00');
    $('cal-selected-label').textContent =
      ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][d.getDay()] +
     ', ' + d.getDate() + ' ' +
      ['January','February','March','April','May','June','July','August','September','October','November','December'][d.getMonth()] +
     ' ' + d.getFullYear();
    let note = state.calNotes[key] || '';
    try { note = (await Organizer.getDayNote(key)).text || ''; } catch (e) { /* noop */ }
    $('day-note-input').value = note;
    const list = $('event-list'); list.innerHTML = '';
    state.calEvents.filter((ev) => ev.date === key)
      .sort((a, b) => String(a.start || '').localeCompare(String(b.start || '')))
      .forEach((ev) => {
        const li = el('li');
        li.appendChild(el('b', null, (ev.start || '') + (ev.end ? '–' + ev.end : '')));
        li.appendChild(el('span', null, ev.title));
        const del = el('button', null, '×'); del.title = 'Delete event';
        del.onclick = async () => { await Organizer.deleteEvent(ev.id); await refreshCalendar(); };
        li.appendChild(del); list.appendChild(li);
      });
  }
  function wireCalendar() {
    const now = new Date();
    state.calCursor = new Date(now.getFullYear(), now.getMonth(), 1);
    state.calSelected = dateKey(now);
    $('cal-prev').onclick = async () => { state.calCursor.setMonth(state.calCursor.getMonth() - 1); await refreshCalendar(); };
    $('cal-next').onclick = async () => { state.calCursor.setMonth(state.calCursor.getMonth() + 1); await refreshCalendar(); };
    $('btn-save-day-note').onclick = async () => {
      await Organizer.saveDayNote(state.calSelected, $('day-note-input').value);
      toast('Day note saved'); await refreshCalendar();
    };
    $('btn-add-event').onclick = async () => {
      const title = $('event-title').value.trim();
      if (!title) { toast('Type an event name first'); return; }
      try {
        await Organizer.addEvent({ title, date: state.calSelected, start: $('event-start').value, end: $('event-end').value });
        $('event-title').value = ''; await refreshCalendar(); toast('Event added ');
      } catch (e) { toast(e.message); }
    };
    $('btn-add-reminder-from-cal').onclick = async () => {
      const text = $('event-title').value.trim() || $('day-note-input').value.trim();
      if (!text) { toast('Type an event or note first'); return; }
      await Organizer.addReminder(text, state.calSelected + 'T' + ($('event-start').value || '09:00'));
      $('event-title').value = ''; await refreshReminders(); toast('Reminder created ');
    };
  }

  /* ---------------- exam countdown ---------------- */
  function examDaysLeft(dateKeyStr) {
    const now = new Date();
    const a = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
    const parts = String(dateKeyStr).split('-').map(Number);
    return Math.round((Date.UTC(parts[0], parts[1] - 1, parts[2]) - a) / 86400000);
  }
  function examDaysLabel(days) {
    if (days === 0) return 'today!';
    if (days === 1) return 'tomorrow';
    if (days > 1) return days + ' days left';
    return days === -1 ? 'yesterday' : (-days) + ' days ago';
  }
  async function refreshExams() {
    try { state.exams = await Organizer.listExams(); }
    catch (e) { state.exams = []; /* older backend: no countdown */ }
    if (window.PixelHome) window.PixelHome.setData({ exams: state.exams });
    renderExams();
  }
  function renderExams() {
    const list = $('exam-list'); if (!list) return;
    list.innerHTML = '';
    if (!state.exams.length) {
      list.appendChild(el('li', null, 'No exams yet — add one and it counts down on the desk '));
      return;
    }
    state.exams.forEach((ex) => {
      const days = examDaysLeft(ex.date);
      const li = el('li', days < 0 ? 'past' : null);
      li.appendChild(el('b', null, ex.name));
      li.appendChild(el('span', 'muted', ex.date));
      li.appendChild(el('span', 'exam-days', examDaysLabel(days)));
      const del = el('button', null, '×'); del.title = 'Delete exam';
      del.onclick = async () => {
        try { await Organizer.deleteExam(ex.id); await refreshExams(); renderCalendarGrid(); }
        catch (e) { toast(e.message); }
      };
      li.appendChild(del); list.appendChild(li);
    });
  }
  function wireExams() {
    $('btn-add-exam').onclick = async () => {
      const name = $('exam-name').value.trim();
      const date = $('exam-date').value || state.calSelected;
      if (!name) { toast('Type the exam name first'); return; }
      if (!date) { toast('Pick the exam date first'); return; }
      try {
        await Organizer.addExam({ name, date });
        $('exam-name').value = '';
        await refreshExams(); renderCalendarGrid();
        toast('Exam added — watch the desk calendar ');
      } catch (e) { toast(e.message); }
    };
    $('exam-name').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') $('btn-add-exam').click();
    });
  }

  /* ---------------- coffee cup: study stats + timer ----------------
     Pomodoro is an optional toggle: on = focus/break cycles, off =
     a plain stopwatch or countdown. Finished/paused/reset segments
     of 10s+ are logged and feed the stats; breaks never count as
     study time. The timer keeps running with the panel closed (the
     desk mug steams harder), and completion sends a gentle toast +
     system notification. */
  function fmtDuration(sec) {
    sec = Math.round(sec || 0);
    if (sec < 60) return sec + ' sec';
    const min = Math.round(sec / 60);
    if (min < 60) return min + ' min';
    return Math.floor(min / 60) + ' h ' + pad(min % 60);
  }
  function fmtClock(sec) {
    sec = Math.max(0, Math.ceil(sec));
    const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s2 = sec % 60;
    return (h ? h + ':' + pad(m) : pad(m)) + ':' + pad(s2);
  }
  function timerTargetSec() {
    const p = state.studyPrefs;
    if (p.pomodoro) return (state.timer.phase === 'break' ? p.breakMin : p.focusMin) * 60;
    return p.plainMode === 'countdown' ? p.countdownMin * 60 : null; // stopwatch
  }
  function timerMode() {
    if (state.studyPrefs.pomodoro) {
      return state.timer.phase === 'break' ? 'pomodoro-break' : 'pomodoro-focus';
    }
    return state.studyPrefs.plainMode;
  }
  function timerElapsedSec() {
    const t = state.timer;
    return t.elapsedSec + (t.running && t.segmentStartMs
      ? (Date.now() - t.segmentStartMs) / 1000 : 0);
  }
  function foldTimerSegment() {
    const t = state.timer;
    if (t.running && t.segmentStartMs) {
      const seg = (Date.now() - t.segmentStartMs) / 1000;
      t.elapsedSec += seg; t.unloggedSec += seg; t.segmentStartMs = null;
    }
  }
  /* Persist the live timer (1.7.3) so update/restart/crash never
     loses an unlogged segment: wall-clock segment start + folded
     elapsed/unlogged + category, with a heartbeat while running. */
  let lastTimerPersistMs = 0;
  function persistTimer() {
    lastTimerPersistMs = Date.now();
    const t = state.timer;
    const snapshot = (t.running || t.elapsedSec > 0 || t.unloggedSec > 0)
      ? { running: t.running, phase: t.phase, elapsedSec: t.elapsedSec,
          unloggedSec: t.unloggedSec, segmentStartMs: t.segmentStartMs,
          cycle: t.cycle, done: t.done,
          category: state.studyPrefs.category || '',
          savedAt: lastTimerPersistMs }
      : null;
    try {
      return Promise.resolve(Organizer.saveTimerState(snapshot))
        .catch(() => {});
    } catch (e) { return Promise.resolve(); }
  }
  async function restoreTimer() {
    let saved = null;
    try { saved = await Organizer.getTimerState(); } catch (e) { return; }
    if (!saved) return;
    const t = state.timer, now = Date.now();
    t.phase = saved.phase === 'break' ? 'break' : 'focus';
    t.elapsedSec = Number(saved.elapsedSec) || 0;
    t.unloggedSec = Number(saved.unloggedSec) || 0;
    t.cycle = Number(saved.cycle) || 0;
    t.done = !!saved.done;
    if (saved.category) {
      state.studyPrefs.category = saved.category;
      renderCategoryOptions();
    }
    if (saved.running && saved.segmentStartMs) {
      const gapMs = now - (Number(saved.savedAt) || saved.segmentStartMs);
      if (gapMs <= 30 * 60 * 1000) {
        // Quick relaunch (update/restart): keep counting, downtime
        // included, exactly as if the app had stayed open.
        t.segmentStartMs = saved.segmentStartMs;
        setTimerRunning(true);
        toast('Timer restored — still counting');
      } else {
        // Long absence: credit only up to the last heartbeat, pause.
        const seg = Math.max(0,
          ((Number(saved.savedAt) || saved.segmentStartMs) -
            saved.segmentStartMs) / 1000);
        t.elapsedSec += seg; t.unloggedSec += seg;
        t.segmentStartMs = null;
        setTimerRunning(false);
        toast('Timer restored — paused where it left off');
      }
    } else {
      t.segmentStartMs = null;
      setTimerRunning(false);
      if (t.elapsedSec > 0) toast('Timer restored — paused where it left off');
    }
    persistTimer();
    renderTimer();
  }
  async function logTimerSegment(completed) {
    const t = state.timer;
    const sec = Math.round(t.unloggedSec);
    t.unloggedSec = 0;
    if (sec < 10) return;
    try {
      await Organizer.logStudySession({ mode: timerMode(), seconds: sec,
        completed: !!completed, category: state.studyPrefs.category || '' });
    } catch (e) { /* older backend: timer still works, stats just miss it */ }
  }
  function renderTimer() {
    const t = state.timer, p = state.studyPrefs;
    const target = timerTargetSec();
    const elapsed = timerElapsedSec();
    $('timer-clock').textContent = fmtClock(target == null ? elapsed : target - elapsed);
    $('timer-phase').textContent = t.done ? 'Done — nice work '
      : p.pomodoro ? (t.phase === 'break' ? ' Break time' : ' Focus time')
      : p.plainMode === 'stopwatch' ? 'Stopwatch' : 'Countdown';
    $('timer-cycle').textContent = p.pomodoro
      ? 'Cycle ' + (t.cycle + 1) + ' · ' + p.focusMin + ' min focus / ' + p.breakMin + ' min break'
      : '';
    $('btn-timer-toggle').innerHTML = window.MNIcon(t.running ? 'pause' : 'play') + (t.running ? ' Pause' : (elapsed > 0 && !t.done ? ' Resume' : ' Start'));
    $('timer-settings-pomodoro').classList.toggle('hidden', !p.pomodoro);
    $('timer-settings-plain').classList.toggle('hidden', p.pomodoro);
    $('timer-countdown-wrap').classList.toggle('hidden', p.plainMode !== 'countdown');
  }
  function setTimerRunning(running) {
    const t = state.timer;
    t.running = running;
    if (window.PixelHome) window.PixelHome.setData({ timerRunning: running });
    clearInterval(t.interval); t.interval = null;
    if (running) t.interval = setInterval(tickTimer, 250);
    renderTimer();
  }
  function tickTimer() {
    if (Date.now() - lastTimerPersistMs >= 10000) persistTimer();
    const target = timerTargetSec();
    if (target != null && timerElapsedSec() >= target) { completeTimerPhase(); return; }
    renderTimer();
  }
  async function completeTimerPhase() {
    const t = state.timer, p = state.studyPrefs;
    if (t.completing) return; // tick keeps firing while the log writes
    t.completing = true;
    foldTimerSegment();
    const wasBreak = p.pomodoro && t.phase === 'break';
    await logTimerSegment(true);
    t.elapsedSec = 0;
    if (p.pomodoro) {
      if (!wasBreak) t.cycle++;
      t.phase = wasBreak ? 'focus' : 'break';
      t.segmentStartMs = Date.now(); // next phase starts right away
      const msg = wasBreak ? 'Break over — back to focus ' : 'Focus done — take a break ';
      toast(msg);
      try { await Organizer.notify('CozyInk study timer', msg); } catch (e) { /* toast already shown */ }
      renderTimer();
    } else {
      t.done = true;
      setTimerRunning(false);
      toast('Time is up — nice work ');
      try { await Organizer.notify('CozyInk study timer', 'Time is up — nice work!'); }
      catch (e) { /* toast already shown */ }
    }
    await persistTimer();
    t.completing = false;
    if (!$('zone-coffee').classList.contains('hidden')) refreshCoffeeStats();
  }
  async function toggleTimer() {
    const t = state.timer;
    if (t.running) {
      foldTimerSegment();
      setTimerRunning(false);
      await persistTimer();
      await logTimerSegment(false);
      await persistTimer();
      if (!$('zone-coffee').classList.contains('hidden')) refreshCoffeeStats();
      return;
    }
    if (t.done) { t.done = false; t.elapsedSec = 0; t.cycle = 0; t.phase = 'focus'; }
    t.segmentStartMs = Date.now();
    setTimerRunning(true);
    persistTimer();
  }
  async function resetTimer() {
    const t = state.timer;
    foldTimerSegment();
    setTimerRunning(false);
    await logTimerSegment(false);
    t.elapsedSec = 0; t.cycle = 0; t.phase = 'focus'; t.done = false;
    await persistTimer();
    renderTimer();
    if (!$('zone-coffee').classList.contains('hidden')) refreshCoffeeStats();
  }
  /* Study category is picked by hand here; it never follows the
     open notebook. The list is the user's own names, remembered in
     study prefs; '' means Uncategorized. */
  function cleanCategoryName(value) {
    return String(value == null ? '' : value).replace(/\s+/g, ' ').trim().slice(0, 60);
  }
  function renderCategoryOptions() {
    const select = $('timer-category');
    if (!select) return;
    const p = state.studyPrefs;
    const names = [];
    [...(Array.isArray(p.categories) ? p.categories : []), p.category].forEach((item) => {
      const name = cleanCategoryName(item);
      if (name && !names.some((x) => x.toLowerCase() === name.toLowerCase())) names.push(name);
    });
    select.innerHTML = '';
    const none = el('option', null, 'Uncategorized'); none.value = '';
    select.appendChild(none);
    names.forEach((name) => {
      const opt = el('option', null, name); opt.value = name;
      select.appendChild(opt);
    });
    select.value = cleanCategoryName(p.category);
    renderSubjectList();
  }

  /* Subjects: per-subject colour + weekly goal tick, rename/delete
     right in the timer panel. Tapping a subject starts the timer
     with it immediately. Names render at regular weight. The weekly
     goal (1.2) is a manual achieved / not-achieved tick stamped with
     the Monday of its week (Mon-Sun, same week as the stats); a tick
     from an earlier week reads as not achieved, so it auto-resets
     each new week. Weekly study hours still show beside the subject. */
  const SUBJECT_COLORS = [
    '#F4A7C3', '#A8D8C8', '#B7C9F2', '#F7D6A0',
    '#D3B8E8', '#F2B8A0', '#9FD8D2', '#F6E3A1',
    '#F9C6D8', '#F2C4CE', '#E8B8D8', '#C3B2E8',
    '#C9D6F2', '#A9D3E8', '#B8E0D2', '#CDEAC0',
    '#D8E6B8', '#EAF2A0', '#EFC3A0', '#F7B7C8',
  ];
  /* 1.1 default colours: subjects still carrying one migrate to the
     pastel slot of the same index; custom-picked colours stay. */
  const LEGACY_SUBJECT_COLORS = ['#E56B9F', '#7C6BD9', '#3FA7A3', '#E8A13D',
    '#5B8DEF', '#D95F5F', '#6BAE5F', '#B45FD9'];
  function migrateSubjectColor(color) {
    const i = LEGACY_SUBJECT_COLORS.indexOf(String(color || '').toUpperCase());
    return i >= 0 ? SUBJECT_COLORS[i] : color;
  }
  function studySubjects() {
    const p = state.studyPrefs;
    if (Array.isArray(p.subjects) && p.subjects.length) return p.subjects.map((x) =>
      ({ ...x, color: migrateSubjectColor(x.color) }));
    return (Array.isArray(p.categories) ? p.categories : []).map((name, i) => ({
      name, color: SUBJECT_COLORS[i % SUBJECT_COLORS.length],
      weeklyGoalAchieved: false, weeklyGoalWeekKey: '',
    }));
  }
  function subjectColor(name) {
    const clean = cleanCategoryName(name);
    if (!clean) return '#B9A8B8'; // Uncategorized
    const subj = studySubjects().find(
      (x) => x.name.toLowerCase() === clean.toLowerCase());
    return (subj && subj.color) || '#B9A8B8';
  }
  function subjectWeekSeconds(name) {
    const rows = coffeeStats && Array.isArray(coffeeStats.byCategory)
      ? coffeeStats.byCategory : [];
    const row = rows.find((r) => (r.category || '').toLowerCase() ===
      String(name || '').toLowerCase());
    return row ? (Number(row.weekSeconds) || 0) : 0;
  }
  /* Local Monday (YYYY-MM-DD) of the current Mon-Sun week — the same
     week boundary getStudyStats uses for weekSeconds. */
  function currentWeekKey(now) {
    const at = now instanceof Date ? now : new Date();
    const monday = new Date(at.getFullYear(), at.getMonth(),
      at.getDate() - ((at.getDay() + 6) % 7));
    return monday.getFullYear() + '-' + pad(monday.getMonth() + 1) +
      '-' + pad(monday.getDate());
  }
  function subjectGoalAchieved(subj) {
    return !!(subj && subj.weeklyGoalAchieved &&
      subj.weeklyGoalWeekKey === currentWeekKey());
  }
  /* Weekly study hours beside the subject (reference only — the goal
     itself is the manual tick, not an hours target). */
  function subjectWeekEl(subj) {
    const wrap = el('span', 'subject-week');
    wrap.appendChild(el('span', 'muted small',
      fmtDuration(subjectWeekSeconds(subj.name)) + ' this week'));
    return wrap;
  }
  async function startTimerForSubject(name) {
    const t = state.timer;
    if (t.running) { // credit the running segment to the old subject first
      foldTimerSegment();
      setTimerRunning(false);
      await logTimerSegment(false);
    }
    state.studyPrefs.category = name;
    renderCategoryOptions();
    await saveStudyPrefsFromInputs();
    if (t.done) { t.done = false; t.elapsedSec = 0; t.cycle = 0; t.phase = 'focus'; }
    t.segmentStartMs = Date.now();
    setTimerRunning(true);
    persistTimer();
    toast('Timer started — ' + (name || 'Uncategorized'));
  }
  function renderSubjectList() {
    const list = $('subject-list');
    if (!list) return;
    list.innerHTML = '';
    const subjects = studySubjects();
    if (!subjects.length) {
      list.appendChild(el('li', 'muted small subject-empty',
        'No subjects yet — add one above.'));
      return;
    }
    subjects.forEach((subj) => {
      const li = el('li', 'subject-row' +
        (cleanCategoryName(state.studyPrefs.category).toLowerCase() ===
          subj.name.toLowerCase() ? ' selected' : ''));
      /* Colour dot opens the 20-swatch Pastel macaron picker; the
         chosen colour persists on the subject and shows everywhere
         subjectColor() is used (stats, calendar, leaderboard). */
      const dotBtn = el('button', 'subject-dot-btn');
      dotBtn.type = 'button';
      dotBtn.title = 'Pick a colour for ' + subj.name;
      dotBtn.setAttribute('aria-label', 'Pick a colour for ' + subj.name);
      const dot = el('span', 'subject-dot');
      dot.style.background = subj.color || SUBJECT_COLORS[0];
      dotBtn.appendChild(dot);
      dotBtn.onclick = (e) => {
        e.stopPropagation();
        const existing = li.querySelector('.subject-picker');
        list.querySelectorAll('.subject-picker').forEach((x) => x.remove());
        if (existing) return;
        const picker = el('div', 'subject-picker');
        picker.setAttribute('role', 'listbox');
        picker.setAttribute('aria-label', 'Pastel colours for ' + subj.name);
        SUBJECT_COLORS.forEach((hex) => {
          const sw = el('button', 'subject-swatch' +
            (String(subj.color || '').toUpperCase() === hex ? ' selected' : ''));
          sw.type = 'button';
          sw.style.background = hex;
          sw.title = hex;
          sw.setAttribute('aria-label', 'Colour ' + hex);
          sw.onclick = async (ev) => {
            ev.stopPropagation();
            try {
              const res = await Organizer.updateStudySubject(subj.name,
                { color: hex });
              if (res && res.prefs) state.studyPrefs = res.prefs;
            } catch (err) { toast(err.message); }
            renderCategoryOptions();
            if (!$('zone-coffee').classList.contains('hidden')) refreshCoffeeStats();
          };
          picker.appendChild(sw);
        });
        li.appendChild(picker);
      };
      const main = el('button', 'subject-main');
      main.type = 'button';
      main.title = 'Start timer — ' + subj.name;
      main.append(el('span', 'subject-name', subj.name), subjectWeekEl(subj));
      main.onclick = () => startTimerForSubject(subj.name);
      /* Weekly goal tick: tick when achieved, untick for not achieved.
         Stamped with this week's Monday; next week it starts unticked. */
      const goalTick = el('label', 'subject-goal-tick' +
        (subjectGoalAchieved(subj) ? ' achieved' : ''));
      const goalBox = el('input');
      goalBox.type = 'checkbox';
      goalBox.checked = subjectGoalAchieved(subj);
      goalBox.title = 'Weekly goal for ' + subj.name +
        ' — tick when achieved; it resets next week';
      goalBox.setAttribute('aria-label',
        'Weekly goal achieved for ' + subj.name);
      goalTick.append(goalBox, el('span', null,
        goalBox.checked ? 'Achieved' : 'Not achieved'));
      goalBox.onchange = async () => {
        const achieved = goalBox.checked;
        try {
          const res = await Organizer.updateStudySubject(subj.name,
            { weeklyGoalAchieved: achieved,
              weeklyGoalWeekKey: currentWeekKey() });
          if (res && res.prefs) state.studyPrefs = res.prefs;
          toast(achieved ? 'Weekly goal achieved — ' + subj.name
            : 'Weekly goal not achieved — ' + subj.name);
        } catch (e) { toast(e.message); }
        renderCategoryOptions();
        if (!$('zone-coffee').classList.contains('hidden')) refreshCoffeeStats();
      };
      const renameBtn = el('button', 'pill-btn subject-action', 'Rename');
      renameBtn.type = 'button';
      renameBtn.onclick = () => {
        li.innerHTML = '';
        const input = el('input', 'subject-rename-input');
        input.type = 'text'; input.maxLength = 60; input.value = subj.name;
        input.setAttribute('aria-label', 'New name for ' + subj.name);
        const save = el('button', 'pill-btn solid subject-action', 'Save');
        save.type = 'button';
        const cancel = el('button', 'pill-btn subject-action', 'Cancel');
        cancel.type = 'button';
        cancel.onclick = renderSubjectList;
        const doRename = async () => {
          const next = cleanCategoryName(input.value);
          if (!next) { toast('Subject needs a name'); input.focus(); return; }
          if (next.toLowerCase() !== subj.name.toLowerCase() &&
              studySubjects().some((x) => x.name.toLowerCase() === next.toLowerCase())) {
            toast('A subject called “' + next + '” already exists');
            input.focus(); return;
          }
          try {
            const res = await Organizer.renameStudyCategory(subj.name, next);
            if (res && res.prefs) state.studyPrefs = res.prefs;
            toast('Renamed to ' + next + ' — past sessions follow');
          } catch (e) { toast(e.message); }
          renderCategoryOptions();
          if (!$('zone-coffee').classList.contains('hidden')) refreshCoffeeStats();
        };
        save.onclick = doRename;
        input.addEventListener('keydown', (e) => {
          if (e.key === 'Enter') { e.preventDefault(); doRename(); }
          if (e.key === 'Escape') renderSubjectList();
        });
        li.append(input, save, cancel);
        input.focus(); input.select();
      };
      const deleteBtn = el('button', 'pill-btn subject-action', 'Delete');
      deleteBtn.type = 'button';
      deleteBtn.onclick = async () => {
        if (!window.confirm('Remove “' + subj.name + '” from the subject list? ' +
          'Study time already recorded stays in your stats.')) return;
        try {
          const res = await Organizer.deleteStudyCategory(subj.name);
          if (res && res.prefs) state.studyPrefs = res.prefs;
          toast('Removed ' + subj.name + ' — recorded time kept');
        } catch (e) { toast(e.message); }
        renderCategoryOptions();
        if (!$('zone-coffee').classList.contains('hidden')) refreshCoffeeStats();
      };
      li.append(dotBtn, main, goalTick, renameBtn, deleteBtn);
      list.appendChild(li);
    });
  }
  function applyStudyPrefsToInputs() {
    const p = state.studyPrefs;
    $('timer-pomodoro').checked = !!p.pomodoro;
    $('timer-focus-min').value = p.focusMin;
    $('timer-break-min').value = p.breakMin;
    $('timer-plain-mode').value = p.plainMode;
    $('timer-countdown-min').value = p.countdownMin;
    renderCategoryOptions();
  }
  async function saveStudyPrefsFromInputs() {
    const num = (id, fallback) => {
      const n = Math.round(Number($(id).value));
      return isFinite(n) && n >= 1 ? n : fallback;
    };
    state.studyPrefs = {
      pomodoro: $('timer-pomodoro').checked,
      plainMode: $('timer-plain-mode').value === 'stopwatch' ? 'stopwatch' : 'countdown',
      focusMin: num('timer-focus-min', 25),
      breakMin: num('timer-break-min', 5),
      countdownMin: num('timer-countdown-min', 30),
      category: cleanCategoryName($('timer-category').value),
      categories: Array.isArray(state.studyPrefs.categories)
        ? state.studyPrefs.categories : [],
      subjects: Array.isArray(state.studyPrefs.subjects)
        ? state.studyPrefs.subjects : [],
    };
    /* New settings apply to the next phase; an idle timer re-reads
       its target right away. */
    if (!state.timer.running && state.timer.elapsedSec === 0) {
      state.timer.phase = 'focus'; state.timer.done = false;
    }
    renderTimer();
    try { state.studyPrefs = await Organizer.saveStudyPrefs(state.studyPrefs); }
    catch (e) { /* older backend: prefs apply for this session */ }
    applyStudyPrefsToInputs(); renderTimer();
  }
  function wireCoffee() {
    $('btn-timer-toggle').onclick = toggleTimer;
    $('btn-timer-reset').onclick = resetTimer;
    ['timer-pomodoro', 'timer-focus-min', 'timer-break-min',
     'timer-plain-mode', 'timer-countdown-min', 'timer-category'].forEach((id) => {
      $(id).addEventListener('change', saveStudyPrefsFromInputs);
    });
    const addCategory = async () => {
      const name = cleanCategoryName($('timer-category-new').value);
      if (!name) { toast('Type a category name first'); $('timer-category-new').focus(); return; }
      const names = Array.isArray(state.studyPrefs.categories)
        ? state.studyPrefs.categories.slice() : [];
      if (names.some((x) => x.toLowerCase() === name.toLowerCase()) ||
          name.toLowerCase() === 'uncategorized') {
        toast('A subject called “' + name + '” already exists');
        $('timer-category-new').focus(); return;
      }
      names.push(name);
      state.studyPrefs.categories = names;
      const subjects = studySubjects().slice();
      subjects.push({ name,
        color: SUBJECT_COLORS[subjects.length % SUBJECT_COLORS.length],
        weeklyGoalAchieved: false, weeklyGoalWeekKey: '' });
      state.studyPrefs.subjects = subjects;
      state.studyPrefs.category = name;
      $('timer-category-new').value = '';
      renderCategoryOptions();
      await saveStudyPrefsFromInputs();
      toast('Study category: ' + name);
    };
    $('btn-timer-category-add').onclick = addCategory;
    $('timer-category-new').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); addCategory(); }
    });
    renderCategoryOptions();
    renderTimer();
  }

  /* ---- Study-time chart (Day/Week/Month/Year) + monthly calendar ----
     Buckets the session history from getStudyStats by local endedAt
     (the same attribution the totals use); pomodoro breaks never
     count as study time. View state survives stats refreshes. */
  let coffeeStats = null;
  let statRange = 'week';
  let studyCalCursor = null;   // Date pinned to the 1st of shown month
  let studySelectedDay = null; // local date key 'YYYY-MM-DD'
  const STUDY_MODE_LABELS = {
    'pomodoro-focus': '🍅 Focus', 'pomodoro-break': '☕ Break',
    stopwatch: 'Stopwatch', countdown: 'Countdown',
  };
  function studyDateKey(d) {
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }
  function fmtHM(sec) {
    const min = Math.round((sec || 0) / 60);
    return Math.floor(min / 60) + ':' + pad(min % 60);
  }
  function studySessions() {
    const all = coffeeStats && Array.isArray(coffeeStats.sessions)
      ? coffeeStats.sessions
      : (coffeeStats && Array.isArray(coffeeStats.recentSessions) ? coffeeStats.recentSessions : []);
    return all.filter((sess) => sess && !isNaN(Date.parse(sess.endedAt)));
  }
  function studySecondsByDay() {
    const byDay = {};
    studySessions().forEach((sess) => {
      if (sess.mode === 'pomodoro-break') return;
      const key = studyDateKey(new Date(sess.endedAt));
      byDay[key] = (byDay[key] || 0) + (Number(sess.seconds) || 0);
    });
    /* Older backend without the session list: last7Days still fills
       the Week chart + current calendar week. */
    if (coffeeStats && !Array.isArray(coffeeStats.sessions) &&
        Array.isArray(coffeeStats.last7Days)) {
      coffeeStats.last7Days.forEach((d) => { byDay[d.date] = d.studySeconds || 0; });
    }
    return byDay;
  }
  function renderStudyChart() {
    const bars = $('stat-bars'), title = $('stat-chart-title');
    if (!bars || !coffeeStats) return;
    document.querySelectorAll('[data-stat-range]').forEach((btn) => {
      const on = btn.dataset.statRange === statRange;
      btn.classList.toggle('active', on);
      btn.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    const now = new Date(), todayKey = studyDateKey(now);
    const byDay = studySecondsByDay();
    const buckets = []; // {label, seconds, title, current}
    if (statRange === 'day') {
      const byHour = new Array(24).fill(0);
      studySessions().forEach((sess) => {
        if (sess.mode === 'pomodoro-break') return;
        const end = new Date(sess.endedAt);
        if (studyDateKey(end) === todayKey) byHour[end.getHours()] += Number(sess.seconds) || 0;
      });
      byHour.forEach((sec, h) => buckets.push({
        label: h % 3 === 0 ? pad(h) : '', seconds: sec, current: h === now.getHours(),
        title: pad(h) + ':00–' + pad((h + 1) % 24) + ':00 · ' + fmtDuration(sec),
      }));
      title.textContent = 'Today by hour · study minutes';
    } else if (statRange === 'month') {
      const days = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
      for (let d = 1; d <= days; d++) {
        const date = new Date(now.getFullYear(), now.getMonth(), d);
        const sec = byDay[studyDateKey(date)] || 0;
        buckets.push({
          label: (d === 1 || d % 5 === 0 || d === now.getDate()) ? String(d) : '',
          seconds: sec, current: d === now.getDate(),
          title: date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) +
            ' · ' + fmtDuration(sec),
        });
      }
      title.textContent = now.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' }) +
        ' · study minutes';
    } else if (statRange === 'year') {
      const byMonth = new Array(12).fill(0);
      Object.keys(byDay).forEach((key) => {
        if (Number(key.slice(0, 4)) === now.getFullYear()) {
          byMonth[Number(key.slice(5, 7)) - 1] += byDay[key];
        }
      });
      byMonth.forEach((sec, m) => buckets.push({
        label: new Date(now.getFullYear(), m, 1)
          .toLocaleDateString('en-GB', { month: 'short' }),
        seconds: sec, current: m === now.getMonth(),
        title: new Date(now.getFullYear(), m, 1)
          .toLocaleDateString('en-GB', { month: 'long', year: 'numeric' }) +
          ' · ' + fmtDuration(sec),
      }));
      title.textContent = now.getFullYear() + ' by month · study minutes';
    } else { // week: last 7 days ending today
      const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
      for (let i = 6; i >= 0; i--) {
        const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
        const sec = byDay[studyDateKey(date)] || 0;
        buckets.push({
          label: i === 0 ? 'Today' : dayNames[date.getDay()],
          seconds: sec, current: i === 0,
          title: studyDateKey(date) + ' · ' + fmtDuration(sec),
        });
      }
      title.textContent = 'Last 7 days · study minutes';
    }
    bars.innerHTML = '';
    bars.classList.toggle('dense', buckets.length > 14);
    const maxMin = Math.max(1, ...buckets.map((b) => b.seconds / 60));
    buckets.forEach((b) => {
      const mins = Math.round(b.seconds / 60);
      const wrap = el('div', 'stat-bar' + (b.current ? ' today' : ''));
      /* Empty buckets read 0 sitting on the baseline — never a blank
         or a floating dash. */
      wrap.appendChild(el('span', 'bar-val', String(mins)));
      const track = el('div', 'bar-track');
      const bar = el('div', 'bar' + (mins ? '' : ' empty'));
      bar.style.height = mins
        ? Math.max(6, Math.round((b.seconds / 60) / maxMin * 100)) + '%'
        : '3px';
      bar.title = b.title;
      track.appendChild(bar);
      wrap.appendChild(track);
      wrap.appendChild(el('span', 'bar-day', b.label));
      bars.appendChild(wrap);
    });
  }
  function studyCalLevel(sec) {
    if (!sec) return 0;
    if (sec < 3600) return 1;
    if (sec < 3 * 3600) return 2;
    if (sec < 5 * 3600) return 3;
    return 4;
  }
  function renderStudyCalendar() {
    const grid = $('study-cal-grid');
    if (!grid || !coffeeStats) return;
    const now = new Date(), todayKey = studyDateKey(now);
    if (!studyCalCursor) studyCalCursor = new Date(now.getFullYear(), now.getMonth(), 1);
    if (!studySelectedDay) studySelectedDay = todayKey;
    const year = studyCalCursor.getFullYear(), month = studyCalCursor.getMonth();
    $('study-cal-title').textContent = studyCalCursor
      .toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
    const byDay = studySecondsByDay();
    grid.innerHTML = '';
    const lead = (new Date(year, month, 1).getDay() + 6) % 7; // Mon-first
    for (let i = 0; i < lead; i++) grid.appendChild(el('span', 'study-cal-blank'));
    const days = new Date(year, month + 1, 0).getDate();
    let monthSec = 0;
    for (let d = 1; d <= days; d++) {
      const date = new Date(year, month, d), key = studyDateKey(date);
      const sec = byDay[key] || 0;
      monthSec += sec;
      const cell = el('button', 'study-cal-day lvl' + studyCalLevel(sec) +
        (key === todayKey ? ' today' : '') +
        (key === studySelectedDay ? ' selected' : ''));
      cell.type = 'button';
      cell.setAttribute('aria-label', date.toLocaleDateString('en-GB',
        { weekday: 'long', day: 'numeric', month: 'long' }) + ' · ' + fmtHM(sec) + ' studied');
      cell.appendChild(el('b', null, String(d)));
      cell.appendChild(el('span', null, fmtHM(sec)));
      if (sec > 0) {
        const bySubject = {};
        studySessions().forEach((sess) => {
          if (sess.mode === 'pomodoro-break') return;
          if (studyDateKey(new Date(sess.endedAt)) !== key) return;
          const name = cleanCategoryName(sess.category);
          bySubject[name] = (bySubject[name] || 0) + (Number(sess.seconds) || 0);
        });
        const top = Object.keys(bySubject)
          .sort((a, b) => bySubject[b] - bySubject[a])[0];
        if (top !== undefined) {
          const dot = el('span', 'study-cal-dot');
          dot.style.background = subjectColor(top);
          dot.title = top || 'Uncategorized';
          cell.appendChild(dot);
        }
      }
      cell.onclick = () => { studySelectedDay = key; renderStudyCalendar(); };
      grid.appendChild(cell);
    }
    $('study-cal-total').textContent = 'Month total ' + fmtHM(monthSec);
    renderStudyDayDetail(byDay);
  }
  function renderStudyDayDetail(byDay) {
    const box = $('study-day-detail');
    if (!box) return;
    box.innerHTML = '';
    const key = studySelectedDay;
    const date = new Date(Number(key.slice(0, 4)), Number(key.slice(5, 7)) - 1,
      Number(key.slice(8, 10)));
    const head = el('h4', 'coffee-subhead small',
      date.toLocaleDateString('en-GB',
        { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }) +
      ' · ' + fmtHM(byDay[key] || 0) + ' studied');
    box.appendChild(head);
    const sessions = studySessions()
      .filter((sess) => studyDateKey(new Date(sess.endedAt)) === key)
      .sort((a, b) => Date.parse(a.endedAt) - Date.parse(b.endedAt));
    if (!sessions.length) {
      box.appendChild(el('p', 'muted small study-day-empty', 'No sessions this day.'));
      return;
    }
    const list = el('ul', 'session-list');
    sessions.forEach((sess) => {
      const end = new Date(sess.endedAt);
      const start = sess.startedAt && !isNaN(Date.parse(sess.startedAt))
        ? new Date(sess.startedAt)
        : new Date(end.getTime() - (Number(sess.seconds) || 0) * 1000);
      const li = el('li');
      li.appendChild(el('b', null, STUDY_MODE_LABELS[sess.mode] || sess.mode));
      if (sess.mode !== 'pomodoro-break') {
        const dot = el('span', 'subject-dot');
        dot.style.background = subjectColor(sess.category);
        li.appendChild(dot);
        li.appendChild(el('span', 'subject-name',
          cleanCategoryName(sess.category) || 'Uncategorized'));
      }
      li.appendChild(el('span', null, fmtDuration(sess.seconds)));
      li.appendChild(el('span', 's-when',
        pad(start.getHours()) + ':' + pad(start.getMinutes()) + '–' +
        pad(end.getHours()) + ':' + pad(end.getMinutes())));
      list.appendChild(li);
    });
    box.appendChild(list);
  }
  function wireStudyStats() {
    document.querySelectorAll('[data-stat-range]').forEach((btn) => {
      if (btn.dataset.wired) return;
      btn.dataset.wired = '1';
      btn.onclick = () => { statRange = btn.dataset.statRange; renderStudyChart(); };
    });
    [['study-cal-prev', -1], ['study-cal-next', 1]].forEach(([id, delta]) => {
      const btn = $(id);
      if (!btn || btn.dataset.wired) return;
      btn.dataset.wired = '1';
      btn.onclick = () => {
        const now = new Date();
        const base = studyCalCursor || new Date(now.getFullYear(), now.getMonth(), 1);
        studyCalCursor = new Date(base.getFullYear(), base.getMonth() + delta, 1);
        renderStudyCalendar();
      };
    });
  }
  async function refreshCoffeeStats() {
    let stats = null;
    try { stats = await Organizer.getStudyStats(); } catch (e) { /* older backend */ }
    const grid = $('stat-grid'), bars = $('stat-bars'), list = $('session-list');
    grid.innerHTML = ''; bars.innerHTML = ''; list.innerHTML = '';
    if (!stats) {
      grid.appendChild(el('div', 'stat-card', 'Stats need a newer backend'));
      return;
    }
    if (stats.prefs) {
      state.studyPrefs = stats.prefs;
      if (Array.isArray(stats.categories)) {
        const merged = [];
        [...(state.studyPrefs.categories || []), ...stats.categories].forEach((item) => {
          const name = cleanCategoryName(item);
          if (name && !merged.some((x) => x.toLowerCase() === name.toLowerCase())) merged.push(name);
        });
        state.studyPrefs.categories = merged;
      }
      applyStudyPrefsToInputs(); renderTimer();
    }
    const cards = [
      [stats.notebooks, 'Notebooks'], [stats.pages, 'Pages'],
      [' ' + stats.streakDays, stats.streakDays === 1 ? 'Day streak' : 'Days streak'],
      [stats.pagesEditedToday, 'Pages edited today'],
      [stats.pagesEditedWeek, 'Pages edited this week'],
      [stats.flashcardSets, 'Flashcard sets made'],
      [fmtDuration(stats.studySecondsToday), 'Study today'],
      [fmtDuration(stats.studySecondsWeek), 'Study this week'],
      [fmtDuration(stats.studySecondsTotal), 'Study all time'],
    ];
    cards.forEach(([value, label]) => {
      const card = el('div', 'stat-card');
      card.appendChild(el('b', null, String(value)));
      card.appendChild(el('span', null, label));
      grid.appendChild(card);
    });
    coffeeStats = stats;
    wireStudyStats();
    renderStudyChart();
    renderStudyCalendar();
    const categoryList = $('category-list');
    if (categoryList) {
      categoryList.innerHTML = '';
      const rows = Array.isArray(stats.byCategory) ? stats.byCategory : [];
      if (!rows.length) {
        categoryList.appendChild(el('li', null, 'No study time yet — pick a category and start the timer '));
      }
      rows.forEach((row) => {
        const li = el('li', 'category-stat-row');
        const dot = el('span', 'subject-dot');
        dot.style.background = row.color || subjectColor(row.category);
        li.appendChild(dot);
        li.appendChild(el('span', 'subject-name', row.category || 'Uncategorized'));
        li.appendChild(el('span', null, fmtDuration(row.studySeconds)));
        if (row.weeklyGoalAchieved != null) {
          li.appendChild(el('span', 'muted small subject-goal-state',
            subjectGoalAchieved(row) ? '✓ Goal achieved'
              : '○ Goal not achieved'));
        }
        li.appendChild(el('span', 's-when',
          row.sessions + (row.sessions === 1 ? ' session' : ' sessions')));
        categoryList.appendChild(li);
      });
    }
    renderSubjectList();
    if (!stats.recentSessions.length) {
      list.appendChild(el('li', null, 'No sessions yet — start the timer above '));
    }
    const modeLabels = {
     'pomodoro-focus': ' Focus', 'pomodoro-break': ' Break',
      stopwatch: 'Stopwatch', countdown: 'Countdown',
    };
    stats.recentSessions.forEach((sess) => {
      const li = el('li');
      li.appendChild(el('b', null, modeLabels[sess.mode] || sess.mode));
      if (sess.mode !== 'pomodoro-break') {
        const dot = el('span', 'subject-dot');
        dot.style.background = subjectColor(sess.category);
        li.appendChild(dot);
        li.appendChild(el('span', 'subject-name',
          cleanCategoryName(sess.category) || 'Uncategorized'));
      }
      li.appendChild(el('span', null, fmtDuration(sess.seconds) + (sess.completed ? ' ' : '')));
      li.appendChild(el('span', 's-when',
        new Date(sess.endedAt).toLocaleString('en-GB',
          { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })));
      list.appendChild(li);
    });
  }


  /* ---------------- reminds ---------------- */
  async function refreshReminders() {
    const list = $('remind-list'); list.innerHTML = '';
    let items = [];
    try { items = await Organizer.listReminders(); } catch (e) { /* noop */ }
    const openCount = items.filter((r) => !r.done).length;
    if (window.PixelHome) window.PixelHome.setData({ remindCount: openCount });
    if (!items.length) { list.appendChild(el('li', null, 'No reminders yet — take it easy ')); return; }
    items.forEach((r) => {
      const li = el('li', (r.done ? 'done ' : '') + (!r.done && r.due && new Date(r.due) < new Date() ? 'overdue' : ''));
      const check = el('input'); check.type = 'checkbox'; check.checked = !!r.done;
      check.onchange = async () => { await Organizer.toggleReminder(r.id, check.checked); await refreshReminders(); };
      const body = el('span', 'r-text', r.text);
      if (r.due) body.appendChild(el('span', 'r-due', '' + new Date(r.due).toLocaleString('en-GB')));
      const del = el('button', null, '×'); del.title = 'Delete';
      del.onclick = async () => { await Organizer.deleteReminder(r.id); await refreshReminders(); };
      li.append(check, body, del); list.appendChild(li);
    });
  }
  function wireReminders() {
    $('btn-add-remind').onclick = async () => {
      const text = $('remind-text').value.trim();
      if (!text) { toast('Type something to remember first'); return; }
      await Organizer.addReminder(text, $('remind-due').value || null);
      $('remind-text').value = ''; $('remind-due').value = '';
      await refreshReminders(); toast('Reminder added ');
    };
    $('remind-text').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('btn-add-remind').click(); });
  }

  /* ---------------- pinboard ---------------- */
  let pinZTop = 2;
  /* Resizable notes (1.2): drag the bottom-right corner handle.
     w/h persist on the note (pinboard.json); notes never resized have
     no w/h and keep the default CSS size. Text scales with the width.
     Keep the clamps in sync with main/organizer.js. */
  const PIN_NOTE_MIN_W = 110, PIN_NOTE_MAX_W = 420;
  const PIN_NOTE_MIN_H = 90, PIN_NOTE_MAX_H = 380;
  const PIN_NOTE_DEFAULT_W = 176;
  function clampPinSize(value, min, max) {
    return Math.max(min, Math.min(Math.max(min, max), Math.round(value)));
  }
  function applyPinNoteSize(node, note) {
    const w = Number(note && note.w), h = Number(note && note.h);
    if (isFinite(w) && w > 0) {
      node.style.width = clampPinSize(w, PIN_NOTE_MIN_W, PIN_NOTE_MAX_W) + 'px';
      /* Text scales with the note: 13.5px at the default 176px wide. */
      node.style.fontSize =
        (13.5 * clampPinSize(w, PIN_NOTE_MIN_W, PIN_NOTE_MAX_W) /
          PIN_NOTE_DEFAULT_W).toFixed(1) + 'px';
    }
    if (isFinite(h) && h > 0) {
      node.style.height = clampPinSize(h, PIN_NOTE_MIN_H, PIN_NOTE_MAX_H) + 'px';
    }
  }
  function makePinResizable(node, note) {
    const handle = el('div', 'pin-resize-handle');
    handle.title = 'Drag to resize this note';
    handle.setAttribute('aria-label', 'Resize note — drag the corner, or focus and use arrow keys');
    handle.tabIndex = 0;
    handle.addEventListener('dblclick', (e) => e.stopPropagation());
    const persist = async () => {
      try {
        const res = await Organizer.updatePinNote(note.id, { w: note.w, h: note.h });
        if (res && res.error) throw new Error(res.error);
      } catch (err) { toast('Could not save the note size'); }
    };
    handle.addEventListener('pointerdown', (e) => {
      if (penHoverDown(e)) return; // hovering pen (barrel/eraser-end) never resizes
      e.stopPropagation();
      e.preventDefault();
      const board = $('pinboard').getBoundingClientRect();
      const startX = e.clientX, startY = e.clientY;
      const ow = node.offsetWidth, oh = node.offsetHeight;
      /* Never grow past the board edge or the sane max. */
      const maxW = Math.min(PIN_NOTE_MAX_W, board.width - (note.x || 0) - 4);
      const maxH = Math.min(PIN_NOTE_MAX_H, board.height - (note.y || 0) - 4);
      let resized = false;
      node.classList.add('is-resizing');
      node.style.zIndex = String(++pinZTop);
      const move = (ev) => {
        if (penHover(ev)) return; // hover moves never resize
        resized = true;
        note.w = clampPinSize(ow + ev.clientX - startX, PIN_NOTE_MIN_W, maxW);
        note.h = clampPinSize(oh + ev.clientY - startY, PIN_NOTE_MIN_H, maxH);
        applyPinNoteSize(node, note);
      };
      const up = async () => {
        node.classList.remove('is-resizing');
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', up);
        window.removeEventListener('pointercancel', up);
        if (resized) await persist();
      };
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', up);
      window.addEventListener('pointercancel', up);
    });
    handle.addEventListener('keydown', async (e) => {
      const step = e.shiftKey ? 24 : 10;
      let dw = 0, dh = 0;
      if (e.key === 'ArrowRight') dw = step;
      else if (e.key === 'ArrowLeft') dw = -step;
      else if (e.key === 'ArrowDown') dh = step;
      else if (e.key === 'ArrowUp') dh = -step;
      else return;
      e.preventDefault();
      e.stopPropagation();
      note.w = clampPinSize((Number(note.w) || node.offsetWidth) + dw,
        PIN_NOTE_MIN_W, PIN_NOTE_MAX_W);
      note.h = clampPinSize((Number(note.h) || node.offsetHeight) + dh,
        PIN_NOTE_MIN_H, PIN_NOTE_MAX_H);
      applyPinNoteSize(node, note);
      await persist();
    });
    node.appendChild(handle);
  }
  function isPinPicture(note) { return !!(note && note.image && note.image.dataUrl); }
  function pinPaperColor(note, idx) {
    if (isPinPicture(note)) return PIN_PICTURE_COLOR;
    return (note && note.color) || PIN_COLORS[(idx || 0) % PIN_COLORS.length];
  }
  const HIGHLIGHT_ALPHA = 0.22; // keep in sync with draw.js
  function strokePathTo(ctx, s, scale) {
    ctx.save();
    ctx.strokeStyle = s.color || '#2B2135';
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    if (s.tool === 'calligraphy' && window.DrawEngine) {
      // Per-segment baked width + speed-gradient colour, so thumbnails
      // and the zoom box show the same gradient as the page.
      const baked = s.points.some((q) => q.w == null || q.c == null)
        ? DrawEngine.computeCalligraphyPoints(s.points, s.size || 3, s.nib, s.color) : null;
      ctx.lineCap = (DrawEngine.calligraphyNib(s.nib).cap) || 'round';
      for (let i = 1; i < s.points.length; i++) {
        const a = s.points[i - 1], b = s.points[i];
        ctx.strokeStyle = b.c || (baked && baked[i].c) || s.color || '#2B2135';
        ctx.lineWidth = Math.max(0.5, (b.w != null ? b.w : (baked ? baked[i].w : (s.size || 3) * 2)) * scale);
        ctx.beginPath();
        ctx.moveTo(a.x * scale, a.y * scale);
        ctx.lineTo(b.x * scale, b.y * scale);
        ctx.stroke();
      }
      if (s.points.length === 1) {
        const q = s.points[0];
        ctx.strokeStyle = q.c || s.color || '#2B2135';
        ctx.lineWidth = Math.max(0.5, (q.w || (s.size || 3) * 2) * scale);
        ctx.beginPath(); ctx.moveTo(q.x * scale, q.y * scale);
        ctx.lineTo(q.x * scale + 0.1, q.y * scale); ctx.stroke();
      }
      ctx.restore();
      return;
    }
    // Pen strokes drawn with pen settings carry a min/max snapshot:
    // render their pressure-shaped width segment by segment. Older
    // strokes (no snapshot) keep the original constant width.
    if (s.pen && window.DrawEngine && s.tool !== 'highlighter') {
      for (let i = 1; i < s.points.length; i++) {
        const a = s.points[i - 1], b = s.points[i];
        ctx.lineWidth = Math.max(0.6,
          window.DrawEngine.penWidth(s.size || 3, b.p != null ? b.p : 0.5, s.pen) * scale);
        ctx.beginPath();
        ctx.moveTo(a.x * scale, a.y * scale);
        ctx.lineTo(b.x * scale, b.y * scale);
        ctx.stroke();
      }
      if (s.points.length === 1) {
        const q = s.points[0];
        ctx.lineWidth = Math.max(0.6,
          window.DrawEngine.penWidth(s.size || 3, q.p != null ? q.p : 0.5, s.pen) * scale);
        ctx.beginPath();
        ctx.moveTo(q.x * scale, q.y * scale);
        ctx.lineTo(q.x * scale + 0.1, q.y * scale);
        ctx.stroke();
      }
      ctx.restore();
      return;
    }
    ctx.lineWidth = Math.max(0.6, (s.size || 3) * scale * (s.tool === 'highlighter' ? 3 : 1));
    ctx.beginPath();
    // Clean shapes (shape tools + beautified freehand) render from
    // their outline vertices, so thumbnails/whiteboard/pin previews
    // match the page exactly.
    const pts = s.tool === 'shape'
      ? window.DrawEngine.shapeVertices(s) : (s.points || []);
    pts.forEach((p, i) => {
      const x = p.x * scale, y = p.y * scale;
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    });
    if (pts.length === 1) ctx.lineTo(pts[0].x * scale + 0.1, pts[0].y * scale);
    ctx.stroke(); ctx.restore();
  }
  function renderStrokesTo(ctx, strokes, scale) {
    const all = (strokes || []).filter((s) => s.tool === 'shape' || (s.points && s.points.length));
    all.filter((s) => s.tool !== 'highlighter')
      .forEach((s) => strokePathTo(ctx, s, scale));
    // Highlighter: opaque per-colour layer, composited ONCE at fixed
    // alpha (multiply) — overlaps never darken, text stays readable.
    const byColor = new Map();
    all.filter((s) => s.tool === 'highlighter').forEach((s) => {
      const c = s.color || '#FFE066';
      if (!byColor.has(c)) byColor.set(c, []);
      byColor.get(c).push(s);
    });
    byColor.forEach((list) => {
      const base = ctx.canvas;
      if (!base || !ctx.getTransform || !ctx.drawImage) {
        ctx.save();
        ctx.globalAlpha = HIGHLIGHT_ALPHA;
        ctx.globalCompositeOperation = 'multiply';
        list.forEach((s) => strokePathTo(ctx, s, scale));
        ctx.restore();
        return;
      }
      const layer = document.createElement('canvas');
      layer.width = base.width; layer.height = base.height;
      const lctx = layer.getContext('2d');
      lctx.setTransform(ctx.getTransform());
      list.forEach((s) => strokePathTo(lctx, s, scale));
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalAlpha = HIGHLIGHT_ALPHA;
      ctx.globalCompositeOperation = 'multiply';
      ctx.drawImage(layer, 0, 0);
      ctx.restore();
    });
  }
  async function refreshPinboard() {
    try { state.pinNotes = (await Organizer.getPinboard()).notes || []; }
    catch (e) { state.pinNotes = []; }
    await refreshGoals();
    renderPinboard();
    if (window.PixelHome) window.PixelHome.setData({ pinNotes: state.pinNotes });
  }
  function renderPinboard() {
    const board = $('pinboard'); board.innerHTML = '';
    if (!state.pinNotes.length && !(state.goals || []).length) {
      const empty = el('div', 'pin-empty');
      var pinIc = el('div', 'pin-empty-pin'); pinIc.innerHTML = window.MNIcon('pin'); empty.appendChild(pinIc);
      empty.appendChild(el('div', 'pin-empty-title', 'Pin something lovely'));
      empty.appendChild(el('div', 'pin-empty-sub',
       'Add a sticky note or pin a picture — drag notes around the board, drag a corner to resize, double-click to edit.'));
      board.appendChild(empty);
    }
    state.pinNotes.forEach((note, idx) => {
      const picture = isPinPicture(note);
      const n = el('div', 'pin-note ' + (picture ? 'pin-note-picture' : 'pin-note-text'));
      n.style.left = (note.x || 0) + 'px'; n.style.top = (note.y || 0) + 'px';
      applyPinNoteSize(n, note);
      n.style.backgroundColor = pinPaperColor(note, idx);
      n.style.setProperty('--pin-rot', (((idx * 37) % 5) - 2) + 'deg');
      if (picture) {
        const img = document.createElement('img'); img.src = note.image.dataUrl; img.alt = 'Pinned picture';
        n.appendChild(img);
      }
      if (note.text) n.appendChild(el('div', 'pin-text', note.text));
      if (note.strokes && note.strokes.length) {
        const cv = document.createElement('canvas'); cv.width = 328; cv.height = 252;
        renderStrokesTo(cv.getContext('2d'), note.strokes, 328 / 480);
        n.appendChild(cv);
      }
      const actions = el('div', 'pin-actions');
      const drawBtn = el('button', null); drawBtn.innerHTML = window.MNIcon('pen'); drawBtn.title = 'Draw on this note';
      drawBtn.setAttribute('aria-label', 'Draw on this note');
      drawBtn.onclick = (e) => { e.stopPropagation(); pinDrawModal(note); };
      const del = el('button', null, '×'); del.title = 'Remove note';
      del.setAttribute('aria-label', 'Remove note');
      del.onclick = async (e) => { e.stopPropagation(); await Organizer.deletePinNote(note.id); await refreshPinboard(); };
      actions.append(drawBtn, del); n.appendChild(actions);
      n.addEventListener('dblclick', async () => {
        const text = await textPromptModal({
          title: 'Edit the note text', label: 'Note text', multiline: true,
          initial: note.text || '', okLabel: 'Save note', allowEmpty: true,
          placeholder: 'Write on the sticky note…',
        });
        if (text == null) return;
        await Organizer.updatePinNote(note.id, { text: text.trim() }); await refreshPinboard();
      });
      makePinDraggable(n, note);
      makePinResizable(n, note);
      board.appendChild(n);
    });
    (state.goals || []).forEach((goal, idx) => board.appendChild(goalCard(goal, idx)));
  }
  function makePinDraggable(node, note, onMoved) {
    node.addEventListener('pointerdown', (e) => {
      if (penHoverDown(e)) return; // hovering pen only moves the cursor
      if (e.target.closest('.pin-actions') || e.target.closest('button') ||
          e.target.closest('.pin-resize-handle')) return;
      const board = $('pinboard').getBoundingClientRect();
      const startX = e.clientX, startY = e.clientY, ox = note.x || 0, oy = note.y || 0;
      let moved = false;
      node.classList.add('is-dragging');
      node.style.zIndex = String(++pinZTop);
      const move = (ev) => {
        if (penHover(ev)) return;
        moved = true;
        note.x = Math.max(0, Math.min(Math.max(0, board.width - node.offsetWidth), ox + ev.clientX - startX));
        note.y = Math.max(0, Math.min(Math.max(0, board.height - node.offsetHeight), oy + ev.clientY - startY));
        node.style.left = note.x + 'px'; node.style.top = note.y + 'px';
      };
      const up = async () => {
        node.classList.remove('is-dragging');
        window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up);
        if (moved) {
          if (onMoved) await onMoved(note);
          else { try { await Organizer.updatePinNote(note.id, { x: note.x, y: note.y }); } catch (err) { /* noop */ } }
        }
      };
      window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
    });
  }
  function pinDrawModal(note) {
    const modal = openModal('Draw on the sticky note', 'Draw freely — your strokes are saved right on the pinned note.');
    /* Narrower than the default modal so the 480px canvas, its toolbar
       and the footer all share the same left/right edges. */
    modal.box.classList.add('pin-draw-modal');
    const root = el('div', 'pin-draw');
    const wrap = el('div', 'pin-draw-canvas');
    wrap.style.background = pinPaperColor(note);
    if (note.image && note.image.dataUrl) {
      const img = document.createElement('img'); img.src = note.image.dataUrl; img.alt = '';
      wrap.appendChild(img);
    }
    const cv = document.createElement('canvas');
    wrap.appendChild(cv);
    root.appendChild(wrap);
    const engine = new DrawEngine(cv, { beautify: false, onChange: () => {} });
    engine.resize(480, 360); engine.setTool('pen'); engine.setColor(state.color); engine.setSize(3);
    if (window.PenSettings) window.PenSettings.applyToEngine(engine, currentPenSettings());
    engine.loadStrokes(note.strokes || []);
    /* Row 1: drawing tools + undo. Row 2: the 8 ink colours, labelled.
       (One shared flex row used to spill 2 dots + undo onto a second
       line, because tools + dots + undo are wider than the dialog.) */
    const tools = el('div', 'pin-draw-tools');
    tools.setAttribute('role', 'group'); tools.setAttribute('aria-label', 'Drawing tools');
    [['pen', ' Pen'], ['highlighter', ' Highlight'], ['eraser', ' Eraser']].forEach(([t, label]) => {
      const b = el('button', 'pill-btn' + (t === 'pen' ? ' active' : ''), label);
      b.type = 'button';
      b.onclick = () => {
        engine.setTool(t);
        // No size control in this dialog: the area eraser gets a wider
        // disc than the pen nib so it feels like a normal eraser.
        engine.setSize(t === 'eraser' ? 10 : 3);
        tools.querySelectorAll('.pill-btn[data-tool]').forEach((x) => x.classList.toggle('active', x === b));
      };
      b.dataset.tool = t;
      tools.appendChild(b);
    });
    const undo = el('button', 'pill-btn pin-draw-undo', '↩ Undo');
    undo.type = 'button'; undo.title = 'Undo the last stroke or erase';
    undo.onclick = () => engine.undo(); tools.appendChild(undo);
    const redo = el('button', 'pill-btn pin-draw-redo', '↪ Redo');
    redo.type = 'button'; redo.title = 'Redo the last undone stroke or erase';
    redo.onclick = () => engine.redo(); tools.appendChild(redo);
    // Cmd/Ctrl+Z inside the dialog undoes on this note's engine
    // (the notebook shortcut must not fire behind the modal).
    const pinKeys = (e) => {
      if (!modal.box.isConnected) {
        document.removeEventListener('keydown', pinKeys, true);
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault(); e.stopPropagation();
        if (e.shiftKey) engine.redo(); else engine.undo();
      }
    };
    document.addEventListener('keydown', pinKeys, true);
    root.appendChild(tools);
    const colors = el('div', 'pin-draw-colors');
    colors.appendChild(el('span', 'pin-draw-colors-label', 'Ink'));
    const dots = el('div', 'pin-draw-dots');
    dots.setAttribute('role', 'group'); dots.setAttribute('aria-label', 'Ink colour');
    INK_COLORS.slice(0, 8).forEach((hex) => {
      const b = el('button', 'swatch' + (hex === state.color ? ' active' : ''));
      b.type = 'button'; b.style.setProperty('--sw', hex);
      b.title = hex; b.setAttribute('aria-label', 'Ink colour ' + hex);
      b.onclick = () => {
        engine.setColor(hex);
        dots.querySelectorAll('.swatch').forEach((x) => x.classList.toggle('active', x === b));
      };
      dots.appendChild(b);
    });
    colors.appendChild(dots);
    root.appendChild(colors);
    modal.body.appendChild(root);
    modalButtons(modal, 'Save drawing', async () => {
      await Organizer.updatePinNote(note.id, { strokes: engine.getStrokes() });
      closeModal(); await refreshPinboard(); toast('Drawing saved ');
    });
  }
  function wirePinboard() {
    $('btn-add-pin').onclick = async () => {
      const text = await textPromptModal({
        title: 'New sticky note', label: 'Note text', multiline: true,
        okLabel: 'Pin it ', placeholder: 'Write on the sticky note…',
        sub: 'It lands on the corkboard — drag it anywhere, drag a corner to resize it.',
      });
      if (text == null || !text.trim()) return;
      const i = state.pinNotes.length;
      await Organizer.addPinNote(text.trim(), PIN_COLORS[i % PIN_COLORS.length],
        24 + (i % 5) * 42, 24 + (i % 4) * 38);
      await refreshPinboard();
    };
    $('btn-pin-picture').onclick = async () => {
      const res = await window.macNotes.dialog.openImage();
      if (!res || res.canceled) return;
      const dataUrl = 'data:' + mimeFromName(res.name) + ';base64,' + res.dataBase64;
      const i = state.pinNotes.length;
      const x = 30 + (i % 5) * 46, y = 26 + (i % 4) * 40;
      try { await Organizer.addPinPicture(dataUrl, x, y); }
      catch (e) {
        state.pinNotes.push({ id: crypto.randomUUID(), text: '', color: PIN_PICTURE_COLOR, x, y, image: { dataUrl } });
        await Organizer.savePinboard({ notes: state.pinNotes });
      }
      await refreshPinboard(); toast('Picture pinned ');
    };
  }

  /* ---------------- study: goals / timetable / mock exam / TOC ---------------- */
  const Study = window.MacNotesStudyHelpers;
  function orgResult(r) {
    if (r && typeof r === 'object' && r.error) throw new Error(r.error);
    return r;
  }

  /* ----- semester goals pinned on the pinboard ----- */
  async function refreshGoals() {
    try { state.goals = orgResult(await Organizer.listGoals()) || []; }
    catch (e) { state.goals = state.goals || []; }
  }
  function goalCard(goal, idx) {
    const card = el('div', 'pin-note goal-card' + (Study.goalAchieved(goal) ? ' goal-done' : ''));
    card.style.left = (goal.x || 0) + 'px'; card.style.top = (goal.y || 0) + 'px';
    card.style.backgroundColor = goal.color || PIN_COLORS[idx % PIN_COLORS.length];
    card.style.setProperty('--pin-rot', (((idx * 29) % 5) - 2) + 'deg');
 card.appendChild(el('div','goal-kicker', Study.goalAchieved(goal) ?'Goal achieved':'Semester goal'));
    card.appendChild(el('div', 'goal-title', goal.title));
    const pct = Study.goalPercent(goal);
    const bar = el('div', 'goal-bar');
    const fill = el('div', 'goal-fill'); fill.style.width = pct + '%';
    bar.appendChild(fill); card.appendChild(bar);
    card.appendChild(el('div', 'goal-meta',
      goal.progress + ' / ' + goal.target + (goal.unit ? ' ' + goal.unit : '') + ' · ' + pct + '%'));
    const row = el('div', 'goal-row');
    const step = Math.max(1, Math.round((Number(goal.target) || 1) / 20));
    const minus = el('button', 'goal-step', '−'); minus.title = 'Progress -' + step;
    minus.onclick = (e) => { e.stopPropagation(); bumpGoal(goal, -step); };
    const plus = el('button', 'goal-step', '＋'); plus.title = 'Progress +' + step;
    plus.onclick = (e) => { e.stopPropagation(); bumpGoal(goal, step); };
 const edit = el('button','goal-step goal-edit'); edit.innerHTML = window.MNIcon('edit'); edit.title = 'Edit goal';
    edit.onclick = (e) => { e.stopPropagation(); goalModal(goal); };
    const del = el('button', 'goal-step', '×'); del.title = 'Remove goal';
    del.onclick = async (e) => {
      e.stopPropagation();
      if (!window.confirm('Remove the goal “' + goal.title + '”?')) return;
      try { orgResult(await Organizer.deleteGoal(goal.id)); await refreshPinboard(); }
      catch (err) { toast(err.message); }
    };
    row.append(minus, plus, edit, del);
    card.appendChild(row);
    makePinDraggable(card, goal, async (g) => {
      try { orgResult(await Organizer.updateGoal(g.id, { x: g.x, y: g.y })); } catch (err) { /* noop */ }
    });
    return card;
  }
  async function bumpGoal(goal, delta) {
    const was = Study.goalAchieved(goal);
    try {
      const updated = orgResult(await Organizer.updateGoal(goal.id,
        { progress: Math.max(0, (Number(goal.progress) || 0) + delta) }));
      await refreshPinboard();
      if (!was && Study.goalAchieved(updated)) celebrateGoal(updated);
    } catch (e) { toast(e.message); }
  }
  function goalModal(existing) {
 const modal = openModal(existing ?'Edit semester goal':'New semester goal',
      'Pinned on the pinboard — update progress as you go and celebrate at 100%.');
    const title = el('input'); title.type = 'text'; title.placeholder = 'e.g. Finish DSA exercises';
    title.value = existing ? existing.title : '';
    const target = el('input'); target.type = 'number'; target.min = '1'; target.step = 'any';
    target.value = existing ? existing.target : 20;
    const progress = el('input'); progress.type = 'number'; progress.min = '0'; progress.step = 'any';
    progress.value = existing ? existing.progress : 0;
    const unit = el('input'); unit.type = 'text'; unit.placeholder = 'pages, sets, hours… (optional)';
    unit.value = existing ? (existing.unit || '') : '';
    modal.body.append(field('Goal title', title), field('Target', target),
      field('Progress so far', progress), field('Unit', unit));
    modalButtons(modal, existing ? 'Save goal' : 'Pin goal', async () => {
      const data = {
        title: title.value.trim(), target: Number(target.value),
        progress: Number(progress.value) || 0, unit: unit.value.trim(),
      };
      if (!data.title) throw new Error('Give the goal a title first');
      if (!(data.target > 0)) throw new Error('Target must be above 0');
      const was = existing ? Study.goalAchieved(existing) : false;
      let saved;
      if (existing) saved = orgResult(await Organizer.updateGoal(existing.id, data));
      else {
        const i = (state.goals || []).length + state.pinNotes.length;
        saved = orgResult(await Organizer.addGoal({
          ...data, color: PIN_COLORS[i % PIN_COLORS.length],
          x: 36 + (i % 4) * 52, y: 36 + (i % 3) * 48,
        }));
      }
      closeModal();
      await refreshPinboard();
      if (!was && Study.goalAchieved(saved)) celebrateGoal(saved);
 else toast('Goal pinned');
    });
    title.focus();
  }
  function celebrateGoal(goal) {
 toast('Goal achieved:'+ goal.title);
    fireworks();
  }
  /* Canvas fireworks over everything; particles from study.js. */
  function fireworks() {
    const cv = document.createElement('canvas');
    cv.className = 'fireworks-canvas';
    cv.width = window.innerWidth; cv.height = window.innerHeight;
    document.body.appendChild(cv);
    const ctx = cv.getContext('2d');
    let particles = [];
    const bursts = [
      [cv.width * 0.28, cv.height * 0.34], [cv.width * 0.55, cv.height * 0.24],
      [cv.width * 0.78, cv.height * 0.4], [cv.width * 0.45, cv.height * 0.5],
    ];
    bursts.forEach(([x, y], i) => {
      setTimeout(() => { particles = particles.concat(Study.fireworkParticles(x, y, 90)); }, i * 260);
    });
    const started = performance.now();
    let last = started;
    (function frame(now) {
      const step = Math.max(0.2, Math.min(4, (now - last) / 16.7)); // frame-rate independent
      last = now;
      ctx.clearRect(0, 0, cv.width, cv.height);
      particles = particles.filter((p) => p.life > 0);
      particles.forEach((p) => {
        p.x += p.vx * step; p.y += p.vy * step;
        p.vy += 0.045 * step; p.vx *= Math.pow(0.99, step); p.life -= p.decay * step;
        ctx.save();
        ctx.globalAlpha = Math.max(0, p.life);
        ctx.fillStyle = p.color;
        ctx.beginPath(); ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
      });
      if (now - started < 2600) requestAnimationFrame(frame);
      else cv.remove();
    })(started);
  }

  /* ----- weekly study timetable (drag-and-drop, reminder sync) ----- */
  async function timetableModal() {
 const modal = openModal('Weekly study timetable',
      'Drag blocks to another day or hour. Block height matches its duration — drag the bottom edge to resize. Every block creates a reminder for its next session — moving or deleting the block moves or deletes that reminder.', true);
    modal.box.classList.add('timetable-modal');
    let blocks = [];
    let editing = null;
    const form = el('div', 'tt-form');
    const title = el('input'); title.type = 'text'; title.placeholder = 'Study block, e.g. DSA revision';
    const day = el('select');
    Study.DAY_NAMES.forEach((name, i) => { const o = el('option', null, name); o.value = i; day.appendChild(o); });
    day.value = (new Date().getDay() + 6) % 7; // default to today
    const start = el('input'); start.type = 'time'; start.value = '09:00';
    const end = el('input'); end.type = 'time'; end.value = '10:00';
    const save = el('button', 'pill-btn solid', '＋ Add block');
    const del = el('button', 'pill-btn danger hidden', 'Delete');
    const cancel = el('button', 'pill-btn hidden', 'Cancel edit');
    form.append(title, day, start, end, save, del, cancel);
    modal.body.appendChild(form);
    const gridWrap = el('div', 'tt-grid-wrap');
    modal.body.appendChild(gridWrap);
    const close = el('button', 'pill-btn solid', 'Done'); close.onclick = closeModal;
    modal.actions.appendChild(close);

    function setEditing(block) {
      editing = block;
      title.value = block ? block.title : '';
      day.value = block ? block.day : day.value;
      start.value = block ? block.start : start.value;
      end.value = block ? block.end : end.value;
      save.textContent = block ? 'Save block' : '＋ Add block';
      del.classList.toggle('hidden', !block);
      cancel.classList.toggle('hidden', !block);
    }
    async function reload() {
      try { blocks = orgResult(await Organizer.getTimetable()).blocks || []; }
      catch (e) { blocks = []; toast(e.message); }
      renderGrid();
    }
    /* Proportional calendar: one column per day on a continuous
       timeline, so a block's top and height match its start and
       duration (09:30–12:00 really spans 2.5 hours; a 30-minute block
       stays compact). Drag a block to another day/hour, or drag its
       bottom edge to change the end time; both go through
       updateTimetableBlock, which re-syncs the block's reminder. */
    const TT_HOUR_PX = 64;       // px per hour on the timeline
    const TT_MIN_BLOCK_PX = 34;  // floor so short labels stay readable
    let ttScrolled = false;
    let suppressClickUntil = 0;
    function renderGrid() {
      const keepScroll = gridWrap.scrollTop;
      gridWrap.innerHTML = '';
      /* Timeline is 06:00–24:00, stretching earlier only if a block
         starts before 06:00 so nothing is ever hidden. */
      let rangeStart = 6 * 60;
      blocks.forEach((b) => {
        const s = Study.timeToMinutes(b.start);
        if (s != null) rangeStart = Math.min(rangeStart, Math.floor(s / 60) * 60);
      });
      const rangeEnd = 24 * 60;
      const bodyH = (rangeEnd - rangeStart) / 60 * TT_HOUR_PX;
      const grid = el('div', 'tt-grid');
      grid.appendChild(el('div', 'tt-corner', ''));
      const todayIdx = (new Date().getDay() + 6) % 7;
      Study.DAY_NAMES.forEach((name, i) => {
        const head = el('div', 'tt-day-head' + (i === todayIdx ? ' tt-today' : ''), name);
        if (i === todayIdx) head.appendChild(el('span', 'tt-today-dot'));
        grid.appendChild(head);
      });
      const gutter = el('div', 'tt-gutter');
      gutter.style.height = bodyH + 'px';
      for (let m = rangeStart; m <= rangeEnd; m += 60) {
        const lab = el('div', 'tt-hour', pad(Math.floor(m / 60)) + ':00');
        lab.style.top = ((m - rangeStart) / 60 * TT_HOUR_PX) + 'px';
        gutter.appendChild(lab);
      }
      grid.appendChild(gutter);
      for (let d = 0; d < 7; d++) {
        const col = el('div', 'tt-day-col');
        col.dataset.day = d;
        col.style.height = bodyH + 'px';
        col.style.backgroundSize = '100% ' + TT_HOUR_PX + 'px, 100% ' + TT_HOUR_PX + 'px';
        col.style.backgroundPosition = '0 0, 0 ' + (TT_HOUR_PX / 2) + 'px';
        col.title = 'Click to add a block on ' + Study.DAY_NAMES[d];
        col.onclick = (e) => {
          if (e.target !== col) return;
          const rect = col.getBoundingClientRect();
          const mins = Study.snapMinutes(rangeStart + (e.clientY - rect.top) / TT_HOUR_PX * 60, 15);
          setEditing(null);
          day.value = d;
          start.value = Study.minutesToTime(mins);
          end.value = Study.minutesToTime(Math.min(23 * 60 + 59, mins + 60));
          title.focus();
        };
        const dayBlocks = blocks.filter((b) => b.day === d);
        const lanes = Study.timetableLanes(dayBlocks);
        dayBlocks.forEach((block) =>
          col.appendChild(blockNode(block, lanes[block.id] || { lane: 0, lanes: 1 }, rangeStart)));
        grid.appendChild(col);
      }
      gridWrap.appendChild(grid);
      if (!blocks.length) {
        gridWrap.appendChild(el('p', 'muted small',
          'No study blocks yet — click anywhere on the timetable to add one.'));
      }
      /* First open lands on 06:00; later re-renders keep the scroll
         position so drag/resize saves don't jump the view. */
      gridWrap.scrollTop = ttScrolled ? keepScroll : (6 * 60 - rangeStart) / 60 * TT_HOUR_PX;
      ttScrolled = true;
    }
    function blockNode(block, laneInfo, rangeStart) {
      const geo = Study.blockGeometry(block, rangeStart, TT_HOUR_PX);
      const node = el('div', 'tt-block' + (geo.duration <= 45 ? ' tt-block-short' : ''));
      node.dataset.blockId = block.id;
      node.style.backgroundColor = block.color || '#C5DBF5';
      node.style.top = geo.top + 'px';
      node.style.height = Math.max(TT_MIN_BLOCK_PX, geo.height) + 'px';
      const w = 100 / laneInfo.lanes;
      node.style.left = 'calc(' + (laneInfo.lane * w) + '% + 3px)';
      node.style.width = 'calc(' + w + '% - 6px)';
      const timeEl = el('span', 'tt-block-time', block.start + '–' + block.end);
      const handle = el('div', 'tt-resize');
      handle.title = 'Drag to change the end time';
      node.append(el('b', null, block.title), timeEl, handle);
      node.title = 'Drag to move · drag the bottom edge to resize · click to edit';
      node.onclick = (e) => {
        e.stopPropagation();
        if (Date.now() < suppressClickUntil) return;
        setEditing(block); title.focus();
      };
      node.onpointerdown = (e) => startBlockDrag(e, block, node, false);
      handle.onpointerdown = (e) => { e.stopPropagation(); startBlockDrag(e, block, node, true); };
      return node;
    }
    function startBlockDrag(e, block, node, resizing) {
      if (e.button !== undefined && e.button !== 0) return;
      e.preventDefault();
      const startX = e.clientX, startY = e.clientY;
      const startScroll = gridWrap.scrollTop;
      const startMins = Study.timeToMinutes(block.start);
      const dur = Study.timeToMinutes(block.end) - startMins;
      const timeEl = node.querySelector('.tt-block-time');
      let moved = false;
      let lastEvent = e;
      try { node.setPointerCapture(e.pointerId); } catch (err) { /* mouse still works via window */ }
      const columns = () => Array.from(gridWrap.querySelectorAll('.tt-day-col'));
      function targetDay(ev) {
        const cols = columns();
        for (let i = 0; i < cols.length; i++) {
          const r = cols[i].getBoundingClientRect();
          if (ev.clientX >= r.left && ev.clientX < r.right) return i;
        }
        if (!cols.length) return block.day;
        return ev.clientX < cols[0].getBoundingClientRect().left ? 0 : 6;
      }
      function dragStartMins(ev) {
        const dy = (ev.clientY - startY) + (gridWrap.scrollTop - startScroll);
        const mins = Study.snapMinutes(startMins + dy / TT_HOUR_PX * 60);
        return Math.max(0, Math.min(23 * 60 + 59 - dur, mins));
      }
      function apply(ev) {
        const dx = ev.clientX - startX;
        const dy = (ev.clientY - startY) + (gridWrap.scrollTop - startScroll);
        if (!moved && Math.hypot(dx, dy) < 4) return;
        moved = true;
        node.classList.add('tt-dragging');
        if (resizing) {
          const res = Study.resizedBlock(block, startMins + dur + dy / TT_HOUR_PX * 60);
          const newDur = Study.timeToMinutes(res.end) - startMins;
          node.style.height = Math.max(TT_MIN_BLOCK_PX, newDur / 60 * TT_HOUR_PX) + 'px';
          node.classList.toggle('tt-block-short', newDur <= 45);
          node.dataset.pendingEnd = res.end;
          timeEl.textContent = block.start + '–' + res.end;
        } else {
          node.style.transform = 'translate(' + dx + 'px,' + dy + 'px)';
          const target = targetDay(ev);
          columns().forEach((col, i) => col.classList.toggle('tt-drop', i === target));
          const mins = dragStartMins(ev);
          timeEl.textContent = Study.minutesToTime(mins) + '–' + Study.minutesToTime(mins + dur);
        }
      }
      /* Auto-scroll the timetable when dragging near its top/bottom
         edge so far-away hours are reachable in one drag. */
      const scroller = setInterval(() => {
        if (!moved) return;
        const r = gridWrap.getBoundingClientRect();
        if (lastEvent.clientY < r.top + 36) gridWrap.scrollTop -= 14;
        else if (lastEvent.clientY > r.bottom - 36) gridWrap.scrollTop += 14;
        else return;
        apply(lastEvent);
      }, 50);
      function onMove(ev) { lastEvent = ev; apply(ev); }
      function cleanup() {
        clearInterval(scroller);
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onCancel);
        node.classList.remove('tt-dragging');
        node.style.transform = '';
        columns().forEach((col) => col.classList.remove('tt-drop'));
      }
      async function onUp(ev) {
        cleanup();
        if (!moved) return; // plain click: onclick edits the block
        suppressClickUntil = Date.now() + 250;
        try {
          if (resizing) {
            const end = node.dataset.pendingEnd;
            if (end && end !== block.end) {
              orgResult(await Organizer.updateTimetableBlock(block.id, { end }));
              await refreshReminders();
              toast('Resized — reminder updated');
            }
          } else {
            const patch = Study.movedBlock(block, targetDay(ev),
              Study.minutesToTime(dragStartMins(ev)));
            if (patch.day !== block.day || patch.start !== block.start) {
              orgResult(await Organizer.updateTimetableBlock(block.id, patch));
              await refreshReminders();
              toast('Moved — reminder updated');
            }
          }
        } catch (err) { toast(err.message); }
        await reload();
      }
      function onCancel() { cleanup(); if (moved) reload(); }
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onCancel);
    }
    save.onclick = async () => {
      const data = {
        title: title.value.trim(), day: Number(day.value),
        start: start.value, end: end.value,
        color: PIN_COLORS[blocks.length % PIN_COLORS.length],
      };
      if (!data.title) { toast('Name the study block first'); return; }
      try {
        if (editing) orgResult(await Organizer.updateTimetableBlock(editing.id, data));
        else orgResult(await Organizer.addTimetableBlock(data));
        setEditing(null); title.value = '';
        await refreshReminders(); await reload();
 toast('Timetable saved — reminder set');
      } catch (e) { toast(e.message); }
    };
    del.onclick = async () => {
      if (!editing) return;
      try {
        orgResult(await Organizer.deleteTimetableBlock(editing.id));
        setEditing(null); title.value = '';
        await refreshReminders(); await reload();
        toast('Block and its reminder deleted');
      } catch (e) { toast(e.message); }
    };
    cancel.onclick = () => { setEditing(null); title.value = ''; };
    await reload();
  }

  /* ----- Quizlet-style mock test (written mock exam included) ----- */
  const MOCK_MODE_LABELS = {
    multiple: 'Multiple choice', truefalse: 'True / False',
    matching: 'Matching', written: 'Written', mixed: 'Mixed',
  };
  async function examSetupModal() {
    let sets = [];
    try { sets = orgResult(await Organizer.listQuizSets()) || []; } catch (e) { /* older backend */ }
    let fcSets = [];
    try {
      fcSets = window.MacNotesAI ? window.MacNotesAI.listFlashcardSets() : [];
    } catch (e) { fcSets = []; }
    const modal = openModal('Mock test',
      'Pick a flashcard set, a saved quiz set, or a notebook for written blank-answer pages. ' +
      'Choose the question type, how many, the direction and the time limit.', true);
    const source = el('select'); source.className = 'exam-source';
    fcSets.forEach((set) => {
      const due = window.MacNotesAI.flashcardDueCount(set);
      const o = el('option', null, set.title + ' — flashcards (' +
        ((set.cards || []).length
          ? (set.cards || []).length + ' cards' + (due ? ' · ' + due + ' due' : '')
          : (set.quiz || []).length + ' quiz questions') + ')');
      o.value = 'fc:' + set.id;
      source.appendChild(o);
    });
    sets.forEach((set) => {
      const o = el('option', null, set.title + ' — quiz set (' +
        ((set.cards || []).length
          ? (set.cards || []).length + ' flashcards'
          : (set.quiz || []).length + ' quiz questions') + ')');
      o.value = 'set:' + set.id;
      source.appendChild(o);
    });
    state.bookcases.forEach((bc) => {
      (state.notebooksByBc[bc.id] || []).forEach((nb) => {
        const o = el('option', null, nb.title + ' — blank answer pages (' + bc.title + ')');
        o.value = 'nb:' + bc.id + ':' + nb.id;
        source.appendChild(o);
      });
    });
    if (!fcSets.length && !sets.length && state.currentNb) {
      source.value = 'nb:' + state.currentBc + ':' + state.currentNb.meta.id;
    }
    const mode = el('select'); mode.className = 'exam-mode';
    Object.keys(MOCK_MODE_LABELS).forEach((id) => {
      const o = el('option', null, MOCK_MODE_LABELS[id]);
      o.value = id;
      mode.appendChild(o);
    });
    mode.value = 'mixed';
    const direction = el('select'); direction.className = 'exam-direction';
    [['term-meaning', 'Term → meaning'], ['meaning-term', 'Meaning → term']]
      .forEach(([value, label]) => {
        const o = el('option', null, label);
        o.value = value;
        direction.appendChild(o);
      });
    const count = el('input');
    count.type = 'number'; count.min = '1'; count.step = '1';
    const minutes = el('input');
    minutes.type = 'number'; minutes.min = '1'; minutes.max = '180'; minutes.value = 15;
    const noLimitRow = el('label', 'exam-check');
    const noLimit = el('input'); noLimit.type = 'checkbox';
    noLimitRow.append(noLimit, document.createTextNode(' No time limit'));
    const shuffleRow = el('label', 'exam-check');
    const shuffle = el('input'); shuffle.type = 'checkbox'; shuffle.checked = true;
    shuffleRow.append(shuffle, document.createTextNode(' Shuffle questions'));
    const hint = el('p', 'muted small exam-setup-hint');
    const grid = el('div', 'exam-setup-grid');
    grid.append(
      field('Question type', mode),
      field('Direction', direction),
      field('Questions', count),
      field('Time limit (minutes)', minutes));
    modal.body.append(field('Test source', source), grid, hint, noLimitRow, shuffleRow);
    if (!source.options.length) {
      modal.body.appendChild(el('p', 'muted',
        'No notebooks or saved sets yet. Create a quiz set below, or make flashcards with AI in a notebook and save the set.'));
    }
    function sourceInfo() {
      const value = source.value || '';
      if (value.startsWith('fc:')) {
        const set = fcSets.find((s) => s.id === value.slice(3));
        if (set && (set.cards || []).length) {
          return { kind: 'cards', available: set.cards.length };
        }
        return { kind: 'quiz', available: set ? (set.quiz || []).length : 0 };
      }
      if (value.startsWith('set:')) {
        const set = sets.find((s) => s.id === value.slice(4));
        if (set && (set.cards || []).length) {
          return { kind: 'cards', available: set.cards.length };
        }
        return { kind: 'quiz', available: set ? (set.quiz || []).length : 0 };
      }
      return { kind: 'notebook', available: 0 };
    }
    function refreshSetup(resetCount) {
      const info = sourceInfo();
      const isNotebook = info.kind === 'notebook';
      const isQuizOnly = info.kind === 'quiz';
      mode.disabled = isNotebook;
      direction.disabled = isNotebook || isQuizOnly;
      [...mode.options].forEach((o) => {
        o.disabled = isQuizOnly && (o.value === 'truefalse' || o.value === 'matching');
      });
      if (isQuizOnly && (mode.value === 'truefalse' || mode.value === 'matching')) {
        mode.value = 'mixed';
      }
      minutes.disabled = noLimit.checked;
      if (info.available > 0) {
        count.max = String(info.available);
        if (resetCount || !Number(count.value)) {
          count.value = String(Math.min(20, info.available));
        } else {
          count.value = String(Math.max(1, Math.min(info.available, Number(count.value) || 1)));
        }
      } else {
        count.removeAttribute('max');
        if (resetCount || !Number(count.value)) count.value = '10';
      }
      if (isNotebook) {
        hint.textContent = 'Notebook source: written blank-answer pages, one per page — ' +
          'compare with the expected answer and mark yourself in the review.';
      } else if (isQuizOnly) {
        hint.textContent = info.available + ' saved quiz questions. Multiple choice, ' +
          'Written and Mixed use them as authored (True / False and Matching need flashcards).';
      } else if (info.available < 2) {
        hint.textContent = 'This set has ' + info.available + ' card, so every question ' +
          'becomes Written — choice questions need other cards for wrong answers.';
      } else if (info.available < 4) {
        hint.textContent = info.available + ' cards in this set. Multiple choice will ' +
          'offer ' + info.available + ' options (wrong answers come from the other cards).';
      } else {
        hint.textContent = info.available + ' cards in this set. Wrong answers are ' +
          'picked from the other cards; Matching groups up to 5 pairs at a time.';
      }
    }
    source.onchange = () => refreshSetup(true);
    mode.onchange = () => refreshSetup(false);
    noLimit.onchange = () => refreshSetup(false);
    refreshSetup(true);
    const row = el('div', 'row-gap');
    const startBtn = el('button', 'pill-btn solid big', 'Start test');
    startBtn.disabled = !source.options.length;
    const newSet = el('button', 'pill-btn', '＋ New quiz set');
    newSet.onclick = () => quizSetModal();
    const delSet = el('button', 'pill-btn danger', 'Delete selected quiz set');
    delSet.onclick = async () => {
      if (!source.value.startsWith('set:')) { toast('Select a saved quiz set first'); return; }
      if (!window.confirm('Delete this quiz set?')) return;
      try {
        orgResult(await Organizer.deleteQuizSet(source.value.slice(4)));
        toast('Quiz set deleted'); examSetupModal();
      } catch (e) { toast(e.message); }
    };
    row.append(startBtn, newSet, delSet);
    modal.body.appendChild(row);
    let attempts = [];
    try { attempts = orgResult(await Organizer.listExamAttempts()) || []; } catch (e) { /* noop */ }
    if (attempts.length) {
      modal.body.appendChild(el('h3', 'exam-history-title', 'Recent attempts'));
      const list = el('ul', 'exam-history');
      attempts.slice(0, 6).forEach((a) => {
        list.appendChild(el('li', null, a.title + ' — ' + a.correct + '/' + a.total +
          ' (' + a.percent + '%)' +
          (a.mode ? ' · ' + (MOCK_MODE_LABELS[a.mode] || a.mode) : '') +
          ' · ' + Study.formatClock(a.durationSec) +
          (a.autoSubmitted ? ' · auto-submitted' : '') + ' · ' +
          new Date(a.createdAt).toLocaleDateString('en-GB')));
      });
      modal.body.appendChild(list);
    }
    const close = el('button', 'pill-btn', 'Close'); close.onclick = closeModal;
    modal.actions.appendChild(close);
    startBtn.onclick = async () => {
      try {
        const opts = {
          mode: mode.value, direction: direction.value,
          count: Math.max(1, Math.floor(Number(count.value) || 1)),
          shuffle: shuffle.checked,
        };
        const built = await buildExam(source.value, sets, fcSets, opts);
        if (!built.questions.length) { toast('That source has no questions yet'); return; }
        const totalSec = noLimit.checked
          ? null
          : Math.max(1, Math.min(180, Number(minutes.value) || 15)) * 60;
        runExam(built, totalSec);
      } catch (e) { toast(e.message); }
    };
  }
  async function buildExam(value, sets, fcSets, opts) {
    opts = opts || {};
    if (value.startsWith('fc:')) {
      const set = (fcSets || []).find((s) => s.id === value.slice(3));
      if (!set) throw new Error('Flashcard set not found');
      return {
        title: set.title, source: 'flashcard-set',
        mode: opts.mode, direction: opts.direction,
        questions: (set.cards || []).length
          ? Study.buildMockTest(set.cards, opts)
          : Study.buildMockTestFromQuiz(set.quiz, opts),
      };
    }
    if (value.startsWith('set:')) {
      const set = sets.find((s) => s.id === value.slice(4));
      if (!set) throw new Error('Quiz set not found');
      const questions = (set.cards || []).length
        ? Study.buildMockTest(set.cards, opts)
        : Study.buildMockTestFromQuiz(set.quiz, opts);
      return {
        title: set.title, source: 'quiz-set',
        mode: opts.mode, direction: opts.direction, questions,
      };
    }
    const [, bcId, nbId] = value.split(':');
    let nb;
    if (state.currentNb && state.currentBc === bcId && state.currentNb.meta.id === nbId) {
      syncVisibleIntoPages();
      nb = state.currentNb;
    } else {
      nb = await Store.getNotebook(bcId, nbId);
      if (nb && nb.error) throw new Error(nb.error);
    }
    let questions = Study.questionsFromNotebook(nb);
    if (opts.shuffle) {
      for (let i = questions.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [questions[i], questions[j]] = [questions[j], questions[i]];
      }
    }
    if (opts.count) questions = questions.slice(0, opts.count);
    return {
      title: (nb.meta && nb.meta.title) || 'Notebook',
      source: 'notebook', mode: 'written', direction: opts.direction, questions,
    };
  }
  function quizSetModal() {
 const modal = openModal('New quiz set',
'Quiz format — Q: question, then A) B) C) choices, Answer: B, optional Why: explanation. Flashcards — one per line: Front :: Back. AI flashcard sets can also be saved from the AI panel.', true);
    const title = el('input'); title.type = 'text'; title.placeholder = 'e.g. DSA sorting quiz';
    const text = el('textarea'); text.rows = 14; text.className = 'exam-set-text';
    text.placeholder = 'Q: Average time of quicksort?\nA) O(n)\nB) O(n log n)\nC) O(n^2)\nAnswer: B\nWhy: balanced partitions halve the problem.\n\nMerge sort stable? :: Yes';
    modal.body.append(field('Set title', title), field('Questions / flashcards', text));
    modalButtons(modal, 'Save set', async () => {
      const parsed = Study.parseQuizSetText(text.value);
      if (!title.value.trim()) throw new Error('Give the set a title first');
      if (!parsed.quiz.length && !parsed.cards.length) {
        throw new Error('No questions found — check the format above');
      }
      orgResult(await Organizer.saveQuizSet({
        title: title.value.trim(), source: 'manual', cards: parsed.cards, quiz: parsed.quiz,
      }));
 toast('Quiz set saved');
      examSetupModal();
    });
    title.focus();
  }
  function runExam(built, totalSec) {
    const exam = {
      title: built.title, source: built.source, questions: built.questions,
      mode: built.mode || 'mixed', direction: built.direction || 'term-meaning',
      answers: built.questions.map((q) => (q.kind === 'matching'
        ? q.pairs.map(() => null) : null)),
      selfMarks: built.questions.map(() => null),
      idx: 0, totalSec: totalSec || null, startedAt: Date.now(),
      endsAt: totalSec ? Date.now() + totalSec * 1000 : null, timer: null,
      submitted: false, autoSubmitted: false, saved: false,
    };
    const itemTotal = Study.examItemCount(exam.questions);
    const modal = openModal('Mock test — ' + exam.title,
      itemTotal + ' questions · ' + (MOCK_MODE_LABELS[exam.mode] || exam.mode) +
      ' · ' + (totalSec
        ? Study.formatClock(totalSec) + ' · auto-submits at time up'
        : 'no time limit'), true);
    modal.box.classList.add('exam-modal');
    state.modalLocked = true; // backdrop/Esc cannot abandon a running test
    const head = el('div', 'exam-head');
    const clock = el('span', 'exam-clock',
      Study.formatClock(totalSec || 0));
    clock.title = totalSec ? 'Time left' : 'Time spent (no limit)';
    const progress = el('span', 'muted', '');
    head.append(clock, progress);
    const nav = el('div', 'exam-nav');
    const stage = el('div', 'exam-stage');
    modal.body.append(head, nav, stage);
    const abandon = el('button', 'pill-btn danger', 'Abandon test');
    const submit = el('button', 'pill-btn solid', 'Submit test');
    modal.actions.append(abandon, submit);

    function questionAnswered(q, answer) {
      if (q.kind === 'matching') {
        return Array.isArray(answer) && answer.every((a) => a !== null);
      }
      return answer !== null && String(answer).trim() !== '';
    }
    function answeredCount() {
      return exam.questions.reduce((n, q, i) => {
        if (q.kind === 'matching') {
          return n + (exam.answers[i] || []).filter((a) => a !== null).length;
        }
        return n + (questionAnswered(q, exam.answers[i]) ? 1 : 0);
      }, 0);
    }
    function renderNav() {
      nav.innerHTML = '';
      exam.questions.forEach((q, i) => {
        const b = el('button', 'exam-dot' + (i === exam.idx ? ' current' : '') +
          (questionAnswered(q, exam.answers[i]) ? ' answered' : ''), String(i + 1));
        b.title = (MOCK_MODE_LABELS[q.mode] || q.mode || 'Question') +
          (q.kind === 'matching' ? ' · ' + q.pairs.length + ' pairs' : '');
        b.onclick = () => { exam.idx = i; renderQuestion(); };
        nav.appendChild(b);
      });
      progress.textContent = answeredCount() + ' / ' + itemTotal + ' answered';
    }
    function renderQuestion() {
      renderNav();
      stage.innerHTML = '';
      const q = exam.questions[exam.idx];
      stage.appendChild(el('p', 'muted small',
        'Question ' + (exam.idx + 1) + ' / ' + exam.questions.length +
        ' · ' + (MOCK_MODE_LABELS[q.mode] || 'Written')));
      if (q.kind === 'choice') {
        stage.appendChild(el('p', 'muted small exam-instruction',
          q.mode === 'truefalse'
            ? 'Is this pairing true or false?'
            : 'Choose the correct answer.'));
        stage.appendChild(el('p', 'exam-question', q.question));
        const choices = el('div', 'exam-choices');
        q.choices.forEach((choice, i) => {
          const b = el('button', 'choice exam-choice' + (exam.answers[exam.idx] === i ? ' selected' : ''),
            String.fromCharCode(65 + i) + '. ' + choice);
          b.onclick = () => { exam.answers[exam.idx] = i; renderQuestion(); };
          choices.appendChild(b);
        });
        stage.appendChild(choices);
      } else if (q.kind === 'matching') {
        stage.appendChild(el('p', 'exam-question', q.question));
        stage.appendChild(el('p', 'muted small exam-instruction',
          'Pick the matching answer for each prompt — each answer is used once.'));
        const list = el('div', 'exam-matching');
        const selects = [];
        q.pairs.forEach((pair, j) => {
          const rowEl = el('div', 'exam-matching-row');
          rowEl.appendChild(el('span', 'exam-matching-prompt', pair.prompt));
          const select = el('select', 'exam-matching-select');
          select.setAttribute('aria-label', 'Answer for ' + pair.prompt);
          const blank = el('option', null, 'Choose…');
          blank.value = '';
          select.appendChild(blank);
          q.choices.forEach((choice, i) => {
            const o = el('option', null, String.fromCharCode(65 + i) + '. ' + choice);
            o.value = String(i);
            select.appendChild(o);
          });
          select.value = exam.answers[exam.idx][j] === null
            ? '' : String(exam.answers[exam.idx][j]);
          select.onchange = () => {
            exam.answers[exam.idx][j] = select.value === ''
              ? null : Number(select.value);
            refreshMatchingOptions();
            renderNav();
          };
          selects.push(select);
          rowEl.appendChild(select);
          list.appendChild(rowEl);
        });
        function refreshMatchingOptions() {
          const used = new Set(exam.answers[exam.idx].filter((a) => a !== null));
          selects.forEach((select, j) => {
            [...select.options].forEach((o) => {
              o.disabled = o.value !== '' && used.has(Number(o.value)) &&
                exam.answers[exam.idx][j] !== Number(o.value);
            });
          });
        }
        refreshMatchingOptions();
        stage.appendChild(list);
      } else {
        stage.appendChild(el('p', 'muted small exam-instruction',
          q.kind === 'blank'
            ? 'Write what you remember.'
            : 'Type the answer.'));
        stage.appendChild(el('p', 'exam-question', q.question));
        const area = el(q.kind === 'blank' ? 'textarea' : 'input',
          'exam-answer' + (q.kind === 'written' ? ' exam-written-input' : ''));
        if (q.kind === 'blank') area.rows = 9;
        else area.type = 'text';
        area.placeholder = q.kind === 'blank'
          ? 'Write your answer here (blank answer page)…'
          : 'Type your answer…';
        area.setAttribute('aria-label', 'Your answer');
        area.value = exam.answers[exam.idx] || '';
        area.oninput = () => { exam.answers[exam.idx] = area.value; renderNav(); };
        if (q.kind === 'written') {
          area.addEventListener('keydown', (e) => {
            if (e.key !== 'Enter') return;
            e.preventDefault();
            if (exam.idx < exam.questions.length - 1) {
              exam.idx++; renderQuestion();
            }
          });
        }
        stage.appendChild(area);
      }
      const row = el('div', 'row-gap exam-pager');
      const prev = el('button', 'pill-btn', '‹ Prev'); prev.disabled = exam.idx === 0;
      prev.onclick = () => { exam.idx--; renderQuestion(); };
      const next = el('button', 'pill-btn', 'Next ›');
      next.disabled = exam.idx >= exam.questions.length - 1;
      next.onclick = () => { exam.idx++; renderQuestion(); };
      row.append(prev, next);
      stage.appendChild(row);
    }
    function finish(auto) {
      if (exam.submitted) return;
      exam.submitted = true;
      exam.autoSubmitted = !!auto;
      exam.durationSec = Math.max(0, Math.round((Date.now() - exam.startedAt) / 1000));
      clearInterval(exam.timer);
      state.modalLocked = false;
      if (auto) toast('Time up — test auto-submitted');
      renderReview(modal, exam);
    }
    exam.timer = setInterval(() => {
      if (exam.endsAt) {
        const left = Math.ceil((exam.endsAt - Date.now()) / 1000);
        clock.textContent = Study.formatClock(left);
        clock.classList.toggle('exam-clock-low', left <= 60);
        if (left <= 0) finish(true);
      } else {
        clock.textContent = Study.formatClock((Date.now() - exam.startedAt) / 1000);
      }
    }, 250);
    abandon.onclick = () => {
      if (!window.confirm('Abandon this test? Your answers will be lost.')) return;
      clearInterval(exam.timer);
      state.modalLocked = false;
      closeModal();
    };
    submit.onclick = () => {
      const left = itemTotal - answeredCount();
      if (left > 0 && !window.confirm(left + ' question(s) unanswered. Submit anyway?')) return;
      finish(false);
    };
    renderQuestion();
  }
  function renderReview(modal, exam) {
    const hasBlank = exam.questions.some((q) => q.kind === 'blank');
    const hasWritten = exam.questions.some((q) => q.kind === 'written');
    let wrongOnly = true;
    modal.body.innerHTML = '';
    modal.actions.innerHTML = '';
    const scoreBox = el('div', 'exam-score-box');
    const filterRow = el('div', 'row-gap exam-review-filter');
    const list = el('div', 'exam-review');
    modal.body.append(scoreBox, filterRow, list);
    function answerText(r) {
      if (!r.answered) return '(blank)';
      if (r.kind === 'choice') {
        return String.fromCharCode(65 + r.answer) + '. ' + r.choices[r.answer];
      }
      return String(r.answer);
    }
    function correctText(r) {
      if (r.kind === 'choice') {
        return String.fromCharCode(65 + r.answerIndex) + '. ' + r.choices[r.answerIndex];
      }
      return r.expected || '';
    }
    function paint() {
      const result = Study.scoreExam(exam.questions, exam.answers, exam.selfMarks);
      const wrong = result.review.filter((r) => !r.correct);
      scoreBox.innerHTML = '';
      scoreBox.appendChild(el('h3', null,
        (exam.autoSubmitted ? 'Auto-submitted · ' : 'Submitted · ') +
        'Score ' + result.correct + ' / ' + result.total + ' (' + result.percent + '%)'));
      const byMode = {};
      result.review.forEach((r) => {
        const key = r.mode || 'written';
        byMode[key] = byMode[key] || { correct: 0, total: 0 };
        byMode[key].total++;
        if (r.correct) byMode[key].correct++;
      });
      const modeKeys = Object.keys(byMode);
      if (modeKeys.length > 1 || exam.mode === 'mixed') {
        scoreBox.appendChild(el('p', 'muted small', modeKeys.map((key) =>
          (MOCK_MODE_LABELS[key] || key) + ' ' + byMode[key].correct + '/' + byMode[key].total
        ).join(' · ')));
      }
      if (hasBlank || hasWritten) {
        scoreBox.appendChild(el('p', 'muted small',
          hasBlank
            ? 'Blank-answer questions: compare with the expected answer, then mark yourself right or wrong.'
            : 'Written answers are checked automatically — if yours means the same, mark it right yourself.'));
      }
      filterRow.innerHTML = '';
      const wrongBtn = el('button', 'pill-btn' + (wrongOnly ? ' solid' : ''),
        'Wrong answers (' + wrong.length + ')');
      wrongBtn.onclick = () => { wrongOnly = true; paint(); };
      const allBtn = el('button', 'pill-btn' + (!wrongOnly ? ' solid' : ''),
        'All questions (' + result.total + ')');
      allBtn.onclick = () => { wrongOnly = false; paint(); };
      filterRow.append(wrongBtn, allBtn);
      list.innerHTML = '';
      const shown = wrongOnly ? wrong : result.review;
      if (!shown.length) {
        list.appendChild(el('p', 'exam-all-correct',
          '✓ Nothing wrong — every answer was correct.'));
      }
      shown.forEach((r) => {
        const item = el('div', 'exam-review-item ' + (r.correct ? 'ok' : 'bad'));
        item.appendChild(el('p', 'muted small exam-review-mode',
          (MOCK_MODE_LABELS[r.mode] || r.mode || '') +
          (r.correct ? ' · ✓ Correct' : ' · ✗ Wrong')));
        item.appendChild(el('p', 'exam-question', r.question));
        item.appendChild(el('p', 'muted small', 'Your answer: ' + answerText(r)));
        if (correctText(r)) {
          item.appendChild(el('p', 'exam-expected', 'Correct answer: ' + correctText(r)));
        }
        if (r.explanation) item.appendChild(el('p', 'muted small', r.explanation));
        if (r.kind === 'blank' || r.kind === 'written') {
          const row = el('div', 'row-gap');
          const right = el('button', 'pill-btn' + (exam.selfMarks[r.index] === true ? ' solid' : ''), 'I got it right');
          right.onclick = () => { exam.selfMarks[r.index] = true; paint(); };
          const wrongMark = el('button', 'pill-btn' + (exam.selfMarks[r.index] === false ? ' solid' : ''), 'I got it wrong');
          wrongMark.onclick = () => { exam.selfMarks[r.index] = false; paint(); };
          row.append(right, wrongMark);
          item.appendChild(row);
        }
        list.appendChild(item);
      });
      return result;
    }
    let result = paint();
    const save = el('button', 'pill-btn solid', 'Save result');
    save.onclick = async () => {
      if (exam.saved) { toast('Result already saved'); return; }
      result = paint();
      try {
        orgResult(await Organizer.saveExamAttempt({
          title: exam.title, source: exam.source,
          mode: exam.mode, direction: exam.direction,
          timeLimitSec: exam.totalSec,
          correct: result.correct, total: result.total,
          durationSec: exam.durationSec || 0,
          autoSubmitted: exam.autoSubmitted,
          review: result.review.map((r) => ({
            question: r.question, correct: r.correct, answered: r.answered,
            mode: r.mode, expected: correctText(r), answer: answerText(r),
          })),
        }));
        exam.saved = true;
        save.textContent = 'Saved';
        toast('Test result saved');
      } catch (e) { toast(e.message); }
    };
    const again = el('button', 'pill-btn', 'New test');
    again.onclick = () => examSetupModal();
    const close = el('button', 'pill-btn', 'Close'); close.onclick = closeModal;
    modal.actions.append(save, again, close);
    if (!hasBlank && !hasWritten) save.click(); // auto-graded tests save right away
  }

  /* ----- auto table of contents ----- */
  function renderToc() {
    const list = $('toc-list');
    if (!list || !state.currentNb) return;
    const page = currentPage();
    if (page) collectOverlayIntoPage(page);
    const entries = Study.buildToc(state.currentNb.pages);
    list.innerHTML = '';
    entries.forEach((entry) => {
      const b = el('button', 'toc-entry level-' + entry.level +
        (entry.pageIdx === state.currentPageIdx ? ' active' : ''));
      b.appendChild(el('span', 'toc-text', entry.text));
      b.appendChild(el('span', 'toc-page', String(entry.pageNumber)));
      b.title = entry.source === 'page'
        ? 'Page ' + entry.pageNumber
        : entry.text + ' — page ' + entry.pageNumber;
      b.onclick = () => flipTo(entry.pageIdx);
      list.appendChild(b);
    });
    return entries;
  }
  function toggleToc(force) {
    const panel = $('toc-panel');
    const show = typeof force === 'boolean' ? force : panel.classList.contains('hidden');
    panel.classList.toggle('hidden', !show);
    if (show) renderToc();
  }
  function wireStudy() {
    $('btn-add-goal').onclick = () => goalModal(null);
    $('btn-timetable').onclick = () => timetableModal();
    $('btn-mock-exam').onclick = () => examSetupModal();
    $('btn-nb-exam').onclick = () => examSetupModal();
    $('btn-toc').onclick = () => toggleToc();
    $('btn-toc-close').onclick = () => toggleToc(false);
    $('btn-toc-regen').onclick = () => {
      const entries = renderToc();
 toast('Contents regenerated'+ (entries ? entries.length : 0) +'entries');
    };
  }
  /* Small hook for demo screenshots / QA (no user data exposed). */
  window.MacNotesStudyUI = {
    fireworks, timetableModal, examSetupModal, goalModal, toggleToc, renderToc,
    openNotebook, refreshPinboard,
  };

  /* ---------------- mind map board (ex-whiteboard) ----------------
     Infinite pan/zoom canvas: idea nodes + branch edges
     (renderer/mindmap-board.js) over the old whiteboard's freehand
     ink / texts / images, which load and persist untouched in the
     same whiteboard.json — upgrading deletes nothing. Internal ids
     keep the wb/whiteboard names for data compatibility; the UI
     says "Mind map board" (the AI tool keeps plain "Mind map"). */
  const MM = window.MindMapBoard;
  const wb = {
    data: { strokes: [], texts: [], images: [], nodes: [], edges: [],
      camera: { x: 0, y: 0, zoom: 1 } },
    tool: 'select', color: INK_COLORS[0], size: 4, drawing: null, panning: null,
    erasing: false, eraseLast: null, eraseChanged: false,
    selectedNodeId: null, selectedEdgeId: null,
    draggingNode: null, connecting: null, // {fromId, x, y} draft branch
    history: [], historyIdx: -1, saveTimer: null, imgCache: {},
  };
  function wbSnapshot() {
    wb.history = wb.history.slice(0, wb.historyIdx + 1);
    wb.history.push(JSON.stringify({ strokes: wb.data.strokes, texts: wb.data.texts,
      images: wb.data.images, nodes: wb.data.nodes, edges: wb.data.edges }));
    if (wb.history.length > 60) wb.history.shift();
    wb.historyIdx = wb.history.length - 1;
  }
  function wbRestore(json) {
    const d = JSON.parse(json);
    wb.data.strokes = d.strokes; wb.data.texts = d.texts; wb.data.images = d.images;
    wb.data.nodes = d.nodes || []; wb.data.edges = d.edges || [];
    if (!MM.findNode(wb.data, wb.selectedNodeId)) wb.selectedNodeId = null;
    if (!wb.data.edges.some((e) => e.id === wb.selectedEdgeId)) wb.selectedEdgeId = null;
    wbSyncDeleteBtn();
    drawWhiteboard(); wbMarkDirty();
  }
  function wbSyncDeleteBtn() {
    const b = $('btn-wb-delete-node');
    if (b) b.disabled = !(wb.selectedNodeId || wb.selectedEdgeId);
  }
  function wbSelect(nodeId, edgeId) {
    wb.selectedNodeId = nodeId || null;
    wb.selectedEdgeId = edgeId || null;
    wbSyncDeleteBtn();
  }
  function wbDeleteSelected() {
    let changed = false;
    if (wb.selectedNodeId) changed = MM.deleteNode(wb.data, wb.selectedNodeId);
    else if (wb.selectedEdgeId) changed = MM.deleteEdge(wb.data, wb.selectedEdgeId);
    if (!changed) return;
    wbSelect(null, null);
    wbSnapshot(); drawWhiteboard(); wbMarkDirty();
  }
  async function wbEditNode(node) {
    const text = await textPromptModal({
      title: 'Edit idea', label: 'Idea', okLabel: 'Save idea',
      placeholder: 'Type your idea…', initial: node.text, multiline: true,
    });
    if (text == null || text.trim() === node.text) return;
    MM.setNodeText(wb.data, node.id, text.trim());
    wbSnapshot(); drawWhiteboard(); wbMarkDirty();
  }
  /* Create an idea centred on a world point, select it, open its
     editor. Cancelling the editor keeps the "New idea" node. */
  function wbAddNodeAt(cx, cy) {
    const node = MM.addNode(wb.data,
      MM.createNode(cx, cy, 'New idea', wb.color === '#FFFFFF' ? INK_COLORS[1] : wb.color));
    wbSelect(node.id, null);
    wbSnapshot(); drawWhiteboard(); wbMarkDirty();
    wbEditNode(node);
    return node;
  }
  let wbFinishGesture = () => {}; // wired in wireWhiteboard
  function wbUndo() {
    wbFinishGesture(); // close a lost-pointerup erase first
    if (wb.historyIdx > 0) { wb.historyIdx--; wbRestore(wb.history[wb.historyIdx]); }
  }
  function wbRedo() {
    wbFinishGesture();
    if (wb.historyIdx < wb.history.length - 1) {
      wb.historyIdx++; wbRestore(wb.history[wb.historyIdx]);
    }
  }
  function wbMarkDirty() {
    $('wb-status').textContent = 'Saving…';
    clearTimeout(wb.saveTimer);
    wb.saveTimer = setTimeout(async () => {
      try {
        await Organizer.saveWhiteboard(wb.data);
        $('wb-status').textContent = 'Saved ' + new Date().toLocaleTimeString('en-US');
      } catch (e) { $('wb-status').textContent = 'Save failed: ' + e.message; }
    }, 700);
  }
  async function loadWhiteboard() {
    try {
      const d = await Organizer.getWhiteboard();
      // Legacy whiteboard data (strokes/texts/images/camera, plus any
      // unknown fields) is preserved verbatim; nodes/edges default
      // to empty on a pre-1.5 board.
      wb.data = MM.normalizeBoard(d);
    } catch (e) { /* keep blank */ }
    wbSelect(null, null);
    wb.history = []; wb.historyIdx = -1; wbSnapshot();
  }
  function resizeWhiteboard() {
    const stage = $('wb-stage'), cv = $('wb-canvas');
    const r = stage.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    cv.width = Math.max(1, Math.round(r.width * dpr));
    cv.height = Math.max(1, Math.round(r.height * dpr));
  }
  function drawWhiteboard() {
    const cv = $('wb-canvas'); if (!cv.width) return;
    const ctx = cv.getContext('2d');
    const dpr = window.devicePixelRatio || 1;
    const cam = wb.data.camera;
    // Dot grid pans/zooms with the board so the canvas reads infinite.
    const stage = $('wb-stage');
    if (stage) {
      const gap = Math.max(8, 26 * cam.zoom);
      stage.style.backgroundSize = gap + 'px ' + gap + 'px, auto';
      stage.style.backgroundPosition =
        (cam.x % gap) + 'px ' + (cam.y % gap) + 'px, 0 0';
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cv.width / dpr, cv.height / dpr);
    ctx.translate(cam.x, cam.y); ctx.scale(cam.zoom, cam.zoom);
    (wb.data.images || []).forEach((img) => {
      const src = img.dataUrl || (img.image && img.image.dataUrl);
      if (!src) return;
      if (!wb.imgCache[src]) {
        const im = new Image(); im.onload = drawWhiteboard; im.src = src; wb.imgCache[src] = im;
      }
      const im = wb.imgCache[src];
      if (im.complete && im.naturalWidth) ctx.drawImage(im, img.x, img.y, img.w || 320, img.h || 220);
    });
    renderStrokesTo(ctx, wb.drawing ? wb.data.strokes.concat([wb.drawing]) : wb.data.strokes, 1);
    (wb.data.texts || []).forEach((t) => {
      ctx.fillStyle = t.color || '#2B2135';
      ctx.font = (t.fontSize || 22) + 'px sans-serif';
      String(t.text || '').split('\n').forEach((line, i) => ctx.fillText(line, t.x, t.y + i * (t.fontSize || 22) * 1.35));
    });
    // Branches under the nodes, curves recomputed from live node
    // positions so they follow every drag.
    const drawCurve = (c, style, width, dashed) => {
      ctx.beginPath();
      ctx.moveTo(c.p0.x, c.p0.y);
      ctx.bezierCurveTo(c.p1.x, c.p1.y, c.p2.x, c.p2.y, c.p3.x, c.p3.y);
      ctx.strokeStyle = style; ctx.lineWidth = width;
      ctx.lineCap = 'round';
      ctx.setLineDash(dashed || []);
      ctx.stroke();
      ctx.setLineDash([]);
    };
    (wb.data.edges || []).forEach((edge) => {
      const a = MM.findNode(wb.data, edge.from);
      const b = MM.findNode(wb.data, edge.to);
      if (!a || !b) return;
      const selected = edge.id === wb.selectedEdgeId;
      drawCurve(MM.edgeCurve(a, b), selected ? '#C65D7B' : 'rgba(198,93,123,.55)',
        selected ? 4 : 3);
    });
    if (wb.connecting) {
      const from = MM.findNode(wb.data, wb.connecting.fromId);
      if (from) {
        const target = MM.nodeAt(wb.data, wb.connecting.x, wb.connecting.y);
        const ghost = target && target.id !== from.id ? target
          : { x: wb.connecting.x, y: wb.connecting.y, w: 0, h: 0 };
        drawCurve(MM.edgeCurve(from, ghost), '#C65D7B', 3, [7, 6]);
      }
    }
    (wb.data.nodes || []).forEach((node) => {
      const selected = node.id === wb.selectedNodeId;
      const isTarget = wb.connecting && wb.connecting.fromId !== node.id &&
        MM.nodeAt(wb.data, wb.connecting.x, wb.connecting.y) === node;
      ctx.save();
      ctx.shadowColor = 'rgba(74,43,58,.18)';
      ctx.shadowBlur = selected ? 16 : 8;
      ctx.shadowOffsetY = 3;
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(node.x, node.y, node.w, node.h, 16);
      else ctx.rect(node.x, node.y, node.w, node.h);
      ctx.fillStyle = '#FFFDF8';
      ctx.fill();
      ctx.shadowColor = 'transparent';
      ctx.lineWidth = selected || isTarget ? 3.5 : 2;
      ctx.strokeStyle = selected || isTarget ? '#C65D7B' : (node.color || '#C65D7B');
      ctx.stroke();
      // Wrapped, centred label.
      ctx.fillStyle = '#2B2135';
      ctx.font = '600 16px sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      const lines = [];
      String(node.text || '').split('\n').forEach((part) => {
        let line = '';
        part.split(/\s+/).filter(Boolean).forEach((word) => {
          const trial = line ? line + ' ' + word : word;
          if (ctx.measureText(trial).width > node.w - 28 && line) {
            lines.push(line); line = word;
          } else line = trial;
        });
        lines.push(line);
      });
      const shown = lines.slice(0, Math.max(1, Math.floor((node.h - 14) / 21)));
      shown.forEach((line, i) => {
        ctx.fillText(line, node.x + node.w / 2,
          node.y + node.h / 2 + (i - (shown.length - 1) / 2) * 21);
      });
      ctx.restore();
      // Connect handles (drag a dot onto another idea).
      MM.handlesOf(node).forEach((h) => {
        ctx.beginPath();
        ctx.arc(h.x, h.y, selected ? 8 : 6, 0, Math.PI * 2);
        ctx.fillStyle = '#C65D7B'; ctx.fill();
        ctx.lineWidth = 2; ctx.strokeStyle = '#FFFDF8'; ctx.stroke();
      });
    });
    $('wb-zoom-label').textContent = Math.round(cam.zoom * 100) + '%';
  }
  function wbToWorld(e) {
    const r = $('wb-canvas').getBoundingClientRect();
    return MM.screenToWorld(wb.data.camera, e.clientX - r.left, e.clientY - r.top);
  }
  function wbEraseAt(pos) {
    // Normal area eraser: split strokes where the disc passes (shared
    // DrawEngine helper), sweeping a capsule from the last position so
    // fast drags leave no gaps. Radius follows the whiteboard size
    // slider, as before.
    const radius = 14 / wb.data.camera.zoom + wb.size;
    const last = wb.eraseLast || pos;
    const result = window.DrawEngine.eraseFromStrokes(
      wb.data.strokes, last.x, last.y, pos.x, pos.y, radius);
    wb.eraseLast = { x: pos.x, y: pos.y };
    if (result.changed) {
      wb.data.strokes = result.strokes;
      wb.eraseChanged = true;
      drawWhiteboard(); wbMarkDirty();
    }
  }
  function wireWhiteboard() {
    document.querySelectorAll('[data-wb-tool]').forEach((b) => {
      b.onclick = () => {
        wbFinishGesture(); // tool switch closes any open erase/stroke
        wb.tool = b.dataset.wbTool;
        document.querySelectorAll('[data-wb-tool]').forEach((x) => x.classList.toggle('active', x === b));
        $('wb-canvas').style.cursor = wb.tool === 'pan' ? 'grab'
          : wb.tool === 'select' ? 'default' : 'crosshair';
      };
    });
    const colors = $('wb-colors');
    INK_COLORS.forEach((hex) => {
      const b = el('button', 'swatch' + (hex === wb.color ? ' active' : ''));
      b.style.setProperty('--sw', hex);
      b.onclick = () => { wb.color = hex; colors.querySelectorAll('.swatch').forEach((x) => x.classList.toggle('active', x === b)); };
      colors.appendChild(b);
    });
    $('wb-size').oninput = (e) => { wb.size = parseInt(e.target.value, 10); };
    $('wb-undo').onclick = wbUndo;
    $('wb-redo').onclick = wbRedo;
    $('wb-clear').onclick = () => {
      if (!window.confirm('Clear the whole mind map board (ideas, branches, ink, text and images)?')) return;
      wb.data.strokes = []; wb.data.texts = []; wb.data.images = [];
      wb.data.nodes = []; wb.data.edges = [];
      wbSelect(null, null);
      wbSnapshot(); drawWhiteboard(); wbMarkDirty();
    };
    $('btn-wb-add-node').onclick = () => {
      const r = $('wb-canvas').getBoundingClientRect();
      const centre = MM.screenToWorld(wb.data.camera, r.width / 2, r.height / 2);
      // Cascade slightly so repeated adds do not stack invisibly.
      const n = wb.data.nodes.length % 5;
      wbAddNodeAt(centre.x + n * 28, centre.y + n * 28);
    };
    $('btn-wb-delete-node').onclick = wbDeleteSelected;
    const zoomBy = (f) => {
      const cam = wb.data.camera;
      cam.zoom = Math.max(0.15, Math.min(4, cam.zoom * f));
      drawWhiteboard(); wbMarkDirty();
    };
    $('wb-zoom-in').onclick = () => zoomBy(1.25);
    $('wb-zoom-out').onclick = () => zoomBy(0.8);
    $('wb-reset').onclick = () => { wb.data.camera = { x: 0, y: 0, zoom: 1 }; drawWhiteboard(); wbMarkDirty(); };
    $('btn-wb-image').onclick = async () => {
      const res = await window.macNotes.dialog.openImage();
      if (!res || res.canceled) return;
      const cam = wb.data.camera;
      const dataUrl = 'data:' + mimeFromName(res.name) + ';base64,' + res.dataBase64;
      // Same rule as page insert/paste: original aspect + natural
      // size, fitted inside an A4 box — never squeezed.
      const size = await insertedSizeFor(dataUrl, PAGE_W, PAGE_H);
      wb.data.images.push({
        id: crypto.randomUUID(), x: (120 - cam.x) / cam.zoom, y: (100 - cam.y) / cam.zoom,
        w: size.w, h: size.h, dataUrl,
      });
      wbSnapshot(); drawWhiteboard(); wbMarkDirty();
    };
    $('btn-wb-back').onclick = () => showView('home');
    window.addEventListener('resize', () => { if (state.view === 'whiteboard') { resizeWhiteboard(); drawWhiteboard(); } });

    const cv = $('wb-canvas');
    let spaceDown = false;
    document.addEventListener('keydown', (e) => { if (e.code === 'Space' && state.view === 'whiteboard') spaceDown = true; });
    document.addEventListener('keyup', (e) => { if (e.code === 'Space') spaceDown = false; });
    cv.addEventListener('wheel', (e) => {
      e.preventDefault();
      const r = cv.getBoundingClientRect();
      // Zoom to cursor: the world point under the pointer stays put.
      wb.data.camera = MM.zoomAt(wb.data.camera,
        e.clientX - r.left, e.clientY - r.top, e.deltaY < 0 ? 1.1 : 0.9);
      drawWhiteboard(); wbMarkDirty();
    }, { passive: false });
    cv.addEventListener('dblclick', (e) => {
      if (wb.tool === 'eraser' || wb.tool === 'highlighter') return;
      const pos = wbToWorld(e);
      const node = MM.nodeAt(wb.data, pos.x, pos.y);
      if (node) { wbSelect(node.id, null); drawWhiteboard(); wbEditNode(node); return; }
      // Double-click empty space adds an idea there (pen dots from the
      // two clicks are under the new node; Select is the clean path).
      wbAddNodeAt(pos.x, pos.y);
    });
    cv.addEventListener('pointerdown', (e) => {
      if (penHoverDown(e)) return; // hovering pen: cursor only, no ink/pan/text
      // Lost pointerup: close the old stroke/erase/pan first, so an
      // erase is snapshotted as its own undo step instead of being
      // merged into (or lost under) the next gesture.
      if (wb.drawing || wb.erasing || wb.panning ||
          wb.draggingNode || wb.connecting) finish();
      cv.setPointerCapture(e.pointerId);
      const pos = wbToWorld(e);
      if (wb.tool === 'pan' || spaceDown || e.button === 1) {
        wb.panning = { startX: e.clientX, startY: e.clientY, camX: wb.data.camera.x, camY: wb.data.camera.y };
        return;
      }
      const zoom = wb.data.camera.zoom;
      // Idea nodes sit on top of the ink: a handle dot starts a
      // branch drag, the body drags the node (Select/Pen/Highlight),
      // Text edits it. Eraser still only erases ink.
      if (wb.tool !== 'eraser') {
        const handle = MM.handleAt(wb.data, pos.x, pos.y, 13 / zoom);
        if (handle) {
          wbSelect(handle.node.id, null);
          wb.connecting = { fromId: handle.node.id, x: pos.x, y: pos.y };
          drawWhiteboard();
          return;
        }
        const node = MM.nodeAt(wb.data, pos.x, pos.y);
        if (node) {
          wbSelect(node.id, null);
          if (wb.tool === 'text') { drawWhiteboard(); wbEditNode(node); return; }
          wb.draggingNode = { id: node.id, dx: pos.x - node.x, dy: pos.y - node.y,
            startX: node.x, startY: node.y, moved: false };
          drawWhiteboard();
          return;
        }
      }
      if (wb.tool === 'select') {
        const edge = MM.edgeAt(wb.data, pos.x, pos.y, 9 / zoom);
        if (edge) { wbSelect(null, edge.id); drawWhiteboard(); return; }
        // Empty space with Select: deselect and pan the infinite canvas.
        wbSelect(null, null);
        wb.panning = { startX: e.clientX, startY: e.clientY, camX: wb.data.camera.x, camY: wb.data.camera.y };
        drawWhiteboard();
        return;
      }
      if (wb.tool === 'text') {
        const at = { x: pos.x, y: pos.y };
        textPromptModal({
          title: 'Text for the mind map board', label: 'Text', okLabel: 'Add text',
          placeholder: 'Type something…',
        }).then((text) => {
          if (text && text.trim()) {
            wb.data.texts.push({ id: crypto.randomUUID(), x: at.x, y: at.y, text: text.trim(), color: wb.color, fontSize: 24 });
            wbSnapshot(); drawWhiteboard(); wbMarkDirty();
          }
        });
        return;
      }
      if (wb.tool === 'eraser') { wb.erasing = true; wb.eraseLast = null; wb.eraseChanged = false; wbEraseAt(pos); return; }
      const pen = currentPenSettings();
      wb.drawing = { tool: wb.tool, color: wb.color, size: wb.size,
        points: [{ x: pos.x, y: pos.y,
          p: wb.tool === 'pen' && window.DrawEngine
            ? window.DrawEngine.adjustPressure(contactPressure(e), pen)
            : contactPressure(e) }] };
      if (wb.tool === 'pen') {
        wb.drawing.pen = { minWidth: pen.minWidth, maxWidth: pen.maxWidth };
      }
      drawWhiteboard();
    });
    cv.addEventListener('pointermove', (e) => {
      if (penHover(e)) return; // hover never pans, erases or continues ink
      if (wb.connecting) {
        const pos = wbToWorld(e);
        wb.connecting.x = pos.x; wb.connecting.y = pos.y;
        drawWhiteboard(); return;
      }
      if (wb.draggingNode) {
        const pos = wbToWorld(e);
        const node = MM.moveNode(wb.data, wb.draggingNode.id,
          pos.x - wb.draggingNode.dx, pos.y - wb.draggingNode.dy);
        if (node && (node.x !== wb.draggingNode.startX ||
            node.y !== wb.draggingNode.startY)) wb.draggingNode.moved = true;
        drawWhiteboard(); return;
      }
      if (wb.panning) {
        wb.data.camera.x = wb.panning.camX + e.clientX - wb.panning.startX;
        wb.data.camera.y = wb.panning.camY + e.clientY - wb.panning.startY;
        drawWhiteboard(); return;
      }
      if (wb.erasing) {
        coalesced(e).forEach((ce) => { if (!penHover(ce)) wbEraseAt(wbToWorld(ce)); });
        return;
      }
      if (!wb.drawing) {
        if (wb.tool === 'select' && e.pointerType !== 'pen') {
          const pos = wbToWorld(e);
          const zoom = wb.data.camera.zoom;
          cv.style.cursor = MM.handleAt(wb.data, pos.x, pos.y, 13 / zoom)
            ? 'crosshair'
            : MM.nodeAt(wb.data, pos.x, pos.y) ? 'move' : 'default';
        }
        return;
      }
      // Full-rate coalesced samples + interpolation: fast strokes and
      // light touches are not missed.
      coalesced(e).forEach((ce) => {
        if (penHover(ce)) return;
        const pos = wbToWorld(ce);
        const step = 8 / Math.max(0.15, wb.data.camera.zoom);
        if (wb.drawing.tool === 'pen' && window.DrawEngine) {
          const pen = currentPenSettings();
          const raw = { x: pos.x, y: pos.y,
            p: window.DrawEngine.adjustPressure(contactPressure(ce), pen) };
          const prev = wb.drawing.points[wb.drawing.points.length - 1];
          pushInkPoint(wb.drawing.points,
            window.DrawEngine.stabilizePoint(prev, raw, pen), step);
        } else {
          pushInkPoint(wb.drawing.points,
            { x: pos.x, y: pos.y, p: contactPressure(ce) }, step);
        }
      });
      drawWhiteboard();
    });
    const finish = (e) => {
      if (wb.connecting) {
        const draft = wb.connecting; wb.connecting = null;
        // Drop on another idea to branch to it; empty space cancels.
        // No event (lost pointerup / tool switch) also cancels.
        const target = e && e.clientX != null
          ? MM.nodeAt(wb.data, wbToWorld(e).x, wbToWorld(e).y) : null;
        if (target && MM.connect(wb.data, draft.fromId, target.id)) {
          wbSelect(target.id, null);
          wbSnapshot(); wbMarkDirty();
        }
        drawWhiteboard();
      }
      if (wb.draggingNode) {
        const drag = wb.draggingNode; wb.draggingNode = null;
        // One undo step per drag, only if the node actually moved.
        if (drag.moved) { wbSnapshot(); wbMarkDirty(); }
        drawWhiteboard();
      }
      if (wb.panning) { wb.panning = null; wbMarkDirty(); }
      if (wb.erasing) {
        wb.erasing = false; wb.eraseLast = null;
        // Only an erase that removed ink is an undo step; a no-op
        // drag must not push a duplicate snapshot (Undo would then
        // appear to do nothing).
        if (wb.eraseChanged) wbSnapshot();
        wb.eraseChanged = false;
      }
      if (wb.drawing) {
        const rough = wb.drawing; wb.drawing = null;
        wb.data.strokes.push(rough);
        wbSnapshot(); // rough stroke = its own undo step
        if (beautifyOn && rough.tool === 'pen') {
          const hit = window.DrawEngine.recognizeFreehandShape(
            rough.points, rough.color, rough.size);
          if (hit) {
            wb.data.strokes[wb.data.strokes.length - 1] = hit.stroke;
            wbSnapshot(); // clean shape: undo once -> rough, again -> gone
          }
        }
        drawWhiteboard(); wbMarkDirty();
      }
    };
    cv.addEventListener('pointerup', finish);
    cv.addEventListener('pointercancel', () => finish());
    cv.addEventListener('pointerleave', finish); // double-end is a no-op
    wbFinishGesture = finish;
    document.addEventListener('keydown', (e) => {
      if (state.view !== 'whiteboard' || $('modal-root').firstChild) return;
      if (e.target.closest && e.target.closest('input,textarea,select,[contenteditable="true"]')) return;
      if ((e.key === 'Delete' || e.key === 'Backspace') &&
          (wb.selectedNodeId || wb.selectedEdgeId)) {
        e.preventDefault();
        wbDeleteSelected();
      }
    });
  }

  /* ---------------- notebook: open / pages ---------------- */
  function currentPage() {
    if (!state.currentNb) return null;
    return state.currentNb.pages[state.currentPageIdx] || null;
  }
  function notebookPaper() {
    const meta = state.currentNb && state.currentNb.meta;
    const listPaper = state.currentNbListItem && state.currentNbListItem.paper;
    return window.Paper.normalize((meta && meta.paper) || listPaper || { template: 'grid', pattern: null });
  }
  function pagePaper(page) {
    const base = notebookPaper();
    if (page && page.template === 'custom') {
      return { template: 'custom', pattern: base.pattern,
        custom: page.paperCustom || base.custom };
    }
    if (page && page.template === 'image') {
      return { template: 'image', pattern: base.pattern,
        image: page.paperImage || base.image };
    }
    if (page && page.template) return { template: page.template, pattern: base.pattern };
    return base;
  }
  /* Options for a new page in the current notebook (custom snapshot
     included so the page keeps its paper on its own). */
  function newPageOpts() {
    const paper = notebookPaper();
    if (paper.template === 'custom') return { template: 'custom', custom: paper.custom };
    if (paper.template === 'image') return { template: 'image', image: paper.image };
    return { template: paper.template };
  }
  function markDirty(pageIdx) {
    if (!state.currentNb) return;
    // Remember which pages changed: in the column a page can be
    // edited, scrolled away (unmounted) and still owe a save.
    state.dirtyPages.add(
      typeof pageIdx === 'number' ? pageIdx : state.currentPageIdx);
    state.lastInkSurface = 'page';
    setStatus('Saving…');
    clearTimeout(state.saveTimer);
    state.saveTimer = setTimeout(saveCurrentPage, 800);
  }
  /* ---- unified per-page undo/redo (1.5 Issue 2) ----
     One snapshot history per page (renderer/page-history.js)
     covering strokes + texts + codeBoxes + images + stickers, so
     Cmd/Ctrl+Z undoes EVERYTHING on the page in the order it
     happened — not just ink, as the old engine-only history did.
     Histories live in state.pageHistories keyed by page id, so
     they survive continuous-scroll sheet recycling and spread <->
     column switches; they are dropped when another notebook opens.
     Every mutation site calls commitPageHistory(page, slot) after
     the change (ink arrives via the engine's onCommit); identical
     snapshots push nothing, so no-ops never eat an undo press or
     truncate redo. */
  const pageHistoryFallbackKeys = new WeakMap();
  let pageHistoryFallbackSeq = 0;
  function pageHistoryKey(page) {
    if (page && page.id) {
      const nbId = state.currentNb && state.currentNb.meta
        ? state.currentNb.meta.id : '';
      return nbId + '/' + page.id;
    }
    if (!pageHistoryFallbackKeys.has(page)) {
      pageHistoryFallbackKeys.set(page, 'anon-' + (++pageHistoryFallbackSeq));
    }
    return pageHistoryFallbackKeys.get(page);
  }
  function capturePageSnapshot(page, slot) {
    if (!page) return null;
    const idx = state.currentNb ? state.currentNb.pages.indexOf(page) : -1;
    if (idx >= 0) {
      // Only a sheet really showing this page may supply strokes /
      // overlay text; a stale or fallback slot reads another page.
      const mounted = mountedSlotForIdx(idx);
      if (slot !== mounted) slot = mounted;
    }
    let strokes;
    if (slot) {
      const eng = engineForSlot(slot);
      // Only trust the engine when its sheet really shows this page
      // (a pooled sheet may already have been recycled).
      if (eng && slotIdx(slot) === idx) strokes = eng.getStrokes();
      if (slotIdx(slot) === idx) collectOverlayIntoPage(page, slot);
    }
    (page.texts || []).forEach((t) => tbNormalize(t, page));
    (page.codeBoxes || []).forEach((c) => cbNormalize(c, page));
    return window.PageHistory
      ? window.PageHistory.snapshotPage(page, strokes)
      : null;
  }
  /* Seed a page's history from its loaded state (mount/select), or
     sync an existing one if the page changed behind our back
     (version-history restore, reload): that change becomes one
     undoable step instead of silently desyncing history. */
  function seedPageHistory(page, slot) {
    if (!page || !window.PageHistory) return null;
    const snap = capturePageSnapshot(page, slot);
    const key = pageHistoryKey(page);
    let hist = state.pageHistories.get(key);
    if (!hist) {
      hist = new window.PageHistory.PageHistory(snap);
      state.pageHistories.set(key, hist);
    } else if (!window.PageHistory.snapshotsEqual(snap, hist.current())) {
      hist.push(snap);
    }
    return hist;
  }
  function commitPageHistory(page, slot, opts) {
    if (!page || !window.PageHistory) return false;
    let hist = state.pageHistories.get(pageHistoryKey(page));
    if (!hist) {
      // Mutation before any mount-seed (should not happen): the
      // pre-mutation state is unknowable, so start from here rather
      // than inventing a step.
      seedPageHistory(page, slot);
      return false;
    }
    return hist.push(capturePageSnapshot(page, slot), opts);
  }
  function amendPageHistory(page, slot) {
    const hist = page && state.pageHistories.get(pageHistoryKey(page));
    if (hist) hist.amendCurrent(capturePageSnapshot(page, slot));
  }
  /* Cross-page transaction tag (1.7 Issue 6): a drag-move or a
     cut+paste pushes the SAME meta into both pages' histories, so
     undo/redo from either page restores both pages as one step —
     the object is never duplicated on one page and missing from
     the other. Entries must be seeded BEFORE the mutation. */
  function crossPageMeta(phase, kind, objectId, fromPage, toPage) {
    return {
      txId: crypto.randomUUID(), phase, kind, objectId,
      pageIds: Array.from(new Set(
        [fromPage && fromPage.id, toPage && toPage.id].filter(Boolean))),
      fromPageId: fromPage && fromPage.id,
      toPageId: toPage && toPage.id,
    };
  }
  function commitCrossPageHistory(entries, meta) {
    entries.forEach(({ page, slot }) =>
      commitPageHistory(page, slot, { meta }));
  }
  function historyEntryForPage(page) {
    const idx = state.currentNb ? state.currentNb.pages.indexOf(page) : -1;
    if (idx < 0 || !page) return null;
    const slot = mountedSlotForIdx(idx); // null when unmounted
    return { idx, page, slot, hist: seedPageHistory(page, slot) };
  }
  /* Focus an editor without scrolling the page (1.5 Issue 6). */
  function focusEditorNoScroll(el) {
    if (!el) return;
    const scrollers = [$('stage'), document.scrollingElement];
    if (window.MacNotesTextBox && window.MacNotesTextBox.focusNoScroll) {
      window.MacNotesTextBox.focusNoScroll(el, scrollers);
    } else {
      try { el.focus({ preventScroll: true }); } catch (e) { el.focus(); }
    }
  }
  function restorePageSnapshot(page, idx, slot, snap) {
    // Remember the box being edited so undo while typing keeps the
    // caret in the restored box instead of dropping the edit session.
    const editTextId = state.selectedText && state.selectedText.page === page
      ? state.selectedText.t.id : null;
    const editCodeId = state.selectedCode && state.selectedCode.page === page
      ? state.selectedCode.c.id : null;
    state.selectedText = null; state.textEditing = false;
    state.selectedCode = null;
    if (state.selectedObject && state.selectedObject.page === page) {
      state.selectedObject = null;
    }
    window.PageHistory.applySnapshot(page, snap);
    // Render/select only when a sheet really shows this page; an
    // unmounted page is restored in data only and painted on mount.
    slot = mountedSlotForIdx(idx);
    const eng = slot ? engineForSlot(slot) : null;
    if (eng) eng.loadStrokes(page.strokes || []);
    if (slot) renderOverlay(page, slot);
    syncTextFormatBar(); syncCodeFormatBar();
    if (editTextId) {
      const t = (page.texts || []).find((x) => x.id === editTextId);
      if (t && slot) {
        selectTextBox(t, page, slot);
        state.textEditing = true;
        const { box, content } = selectedTextEls();
        if (box) box.classList.add('editing');
        if (content) {
          focusEditorNoScroll(content);
          placeCaretAtEnd(content);
        }
        syncTextFormatBar();
      }
    } else if (editCodeId) {
      const c = (page.codeBoxes || []).find((x) => x.id === editCodeId);
      if (c && slot) {
        selectCodeBox(c, page, slot);
        const { input } = selectedCodeEls();
        if (input) {
          focusEditorNoScroll(input);
          input.selectionStart = input.selectionEnd = input.value.length;
        }
      }
    }
    markDirty(idx);
    drawZoombox();
  }
  function placeCaretAtEnd(content) {
    try {
      const range = document.createRange();
      range.selectNodeContents(content);
      range.collapse(false);
      const sel = window.getSelection();
      sel.removeAllRanges(); sel.addRange(range);
    } catch (e) { /* caret placement is best-effort */ }
  }
  /* Undo/redo the ACTIVE page (spread right page and column pages
     included). Open gestures are closed first so they become their
     own step, then exactly that step is undone. A cross-page
     transaction (drag-move / cut+paste, tagged in both histories)
     undoes/redoes BOTH pages together from either side; if the
     other page has a newer edit on top, that edit must be undone
     first — restoring the pair over it would silently revert it. */
  function pageUndoRedo(action) {
    if (state.view !== 'notebook' || !state.currentNb ||
        !window.PageHistory) return false;
    zoomFinishGesture();
    const idx = state.currentPageIdx;
    const page = state.currentNb.pages[idx];
    if (!page) return false;
    const slot = mountedSlotForIdx(idx);
    const eng = slot ? engineForSlot(slot) : null;
    if (eng && eng._erasing) eng.endEraseGesture(); // commits via onCommit
    const hist = seedPageHistory(page, slot); // syncs any uncommitted edit
    if (!hist) return false;
    const meta = action === 'redo' ? hist.nextMeta() : hist.currentMeta();
    if (meta && meta.txId && Array.isArray(meta.pageIds) &&
        meta.pageIds.length > 1) {
      const entries = meta.pageIds.map((id) => {
        const pg = state.currentNb.pages.find((x) => x.id === id);
        return pg ? historyEntryForPage(pg) : null;
      });
      if (entries.every(Boolean)) {
        const aligned = entries.every((entry) => {
          const m = action === 'redo'
            ? entry.hist.nextMeta() : entry.hist.currentMeta();
          return m && m.txId === meta.txId;
        });
        if (!aligned) {
          const other = entries.find((entry) => entry.idx !== idx);
          toast((action === 'redo' ? 'Redo' : 'Undo') +
            ' the newer change on page ' +
            ((other ? other.idx : idx) + 1) + ' first, then this move.');
          return false;
        }
        const snaps = entries.map((entry) =>
          action === 'redo' ? entry.hist.redo() : entry.hist.undo());
        if (snaps.some((snap) => !snap)) return false;
        entries.forEach((entry, i) =>
          restorePageSnapshot(entry.page, entry.idx, entry.slot, snaps[i]));
        entries.forEach((entry) => refreshThumb(entry.idx));
        // Reselect the moved object where it landed (source on
        // undo, target on redo) so the result is visible.
        const landId = action === 'redo' ? meta.toPageId : meta.fromPageId;
        const land = entries.find((entry) => entry.page.id === landId);
        if (land && meta.kind && meta.objectId && window.ObjectTransfer) {
          const obj = window.ObjectTransfer.findObject(
            land.page, meta.kind, meta.objectId);
          if (obj && land.slot) {
            selectTransferredObject(meta.kind, obj, land.page, land.slot);
          }
        }
        return true;
      }
    }
    const snap = action === 'redo' ? hist.redo() : hist.undo();
    if (!snap) return false;
    restorePageSnapshot(page, idx, slot, snap);
    return true;
  }
  function engineCommit(slotOfEngine) {
    return (eng) => {
      const slot = slotOfEngine();
      if (!slot || !state.currentNb) return;
      const idx = slotIdx(slot);
      const page = state.currentNb.pages[idx];
      if (page && engineForSlot(slot) === eng) {
        commitPageHistory(page, slot);
      }
    };
  }

  /* ---- page sheets/slots: spread view uses the fixed 'l'/'r'
     sheets; single-page view mounts pooled column sheets ('c0'...)
     into the joined page column. state.currentPageIdx is always
     the ACTIVE page (paper/sticker/history/export/AI/undo act on
     it); clicking, drawing on, or scrolling a page to the centre
     makes it active. ---- */
  function fixedSheet(slot) {
    if (!sheetBySlot[slot]) {
      sheetBySlot[slot] = slot === 'r'
        ? { key: 'r', scaler: $('page-scaler-r'), wrap: $('page-wrap-r'),
            paper: $('paper-canvas-r'), pdf: $('pdf-canvas-r'),
            draw: $('draw-canvas-r'), overlay: $('overlay-r'),
            engine: null, idx: -1 }
        : { key: 'l', scaler: $('page-scaler'), wrap: $('page-wrap'),
            paper: $('paper-canvas'), pdf: $('pdf-canvas'),
            draw: $('draw-canvas'), overlay: $('overlay'),
            engine: null, idx: -1 };
    }
    sheetBySlot[slot].overlay.dataset.slot = slot;
    return sheetBySlot[slot];
  }
  function slotEls(slot) {
    return sheetBySlot[slot] || fixedSheet(slot === 'r' ? 'r' : 'l');
  }
  function engineForSlot(slot) {
    const sh = sheetBySlot[slot];
    if (sh && sh.engine) return sh.engine;
    return slot === 'r' ? state.engineR : state.engine;
  }
  function visibleLeftIdx() {
    if (!state.currentNb) return state.currentPageIdx;
    return state.spread
      ? window.SpreadView.spreadStart(state.currentPageIdx, state.currentNb.pages.length)
      : state.currentPageIdx;
  }
  function slotIdx(slot) {
    const sh = sheetBySlot[slot];
    if (sh && sh.idx >= 0 && (state.spread || slot[0] === 'c')) return sh.idx;
    return slot === 'r' ? visibleLeftIdx() + 1 : visibleLeftIdx();
  }
  function sheetForIdx(idx) {
    if (state.spread) return fixedSheet(slotOfIdx(idx));
    return columnSheets.find((sh) => sh.idx === idx) || null;
  }
  /* Slot whose sheet actually shows page idx, or null when that
     page is not mounted (column: scrolled away/recycled; spread:
     not one of the two visible pages). Unlike slotOfIdx this never
     falls back to the active sheet, so history restore / render /
     select for an unmounted page cannot paint onto the wrong page. */
  function mountedSlotForIdx(idx) {
    if (!state.currentNb || idx < 0) return null;
    if (state.spread) {
      const hit = visiblePages().find((v) => v.idx === idx);
      return hit ? hit.slot : null;
    }
    const sh = columnSheets.find((x) => x.idx === idx);
    return sh ? sh.key : null;
  }
  function slotOfIdx(idx) {
    if (!state.currentNb) return 'l';
    if (state.spread) return idx === visibleLeftIdx() + 1 ? 'r' : 'l';
    const sh = sheetForIdx(idx);
    if (sh) return sh.key;
    const active = sheetForIdx(state.currentPageIdx);
    return active ? active.key : 'l';
  }
  function visiblePages() {
    if (!state.currentNb) return [];
    if (!state.spread) {
      return columnSheets
        .filter((sh) => sh.idx >= 0 && sh.idx < state.currentNb.pages.length)
        .map((sh) => ({ idx: sh.idx, slot: sh.key }))
        .sort((a, b) => a.idx - b.idx);
    }
    const out = [{ idx: visibleLeftIdx(), slot: 'l' }];
    if (visibleLeftIdx() + 1 < state.currentNb.pages.length) {
      out.push({ idx: visibleLeftIdx() + 1, slot: 'r' });
    }
    return out;
  }
  function activeEngine() { return engineForSlot(slotOfIdx(state.currentPageIdx)); }
  /* Page geometry: normal pages A4 (794x1123); PDF pages keep their
     original aspect ratio — width normalised, height by ratio
     (renderer/page-geometry.js). All annotation coordinates live in
     794 x pageHOf(page) space. */
  function pageHOf(page) {
    return window.PageGeometry ? window.PageGeometry.pageHeight(page) : PAGE_H;
  }
  function slotPageH(slot) {
    const page = state.currentNb && state.currentNb.pages[slotIdx(slot)];
    return pageHOf(page);
  }
  function applySlotGeometry(slot, page) {
    const els = slotEls(slot);
    const h = pageHOf(page);
    els.wrap.style.height = h + 'px';
    [els.paper, els.pdf, els.draw].forEach((cv) => { cv.style.height = h + 'px'; });
    els.overlay.style.height = h + 'px';
    if (els.paper.height !== h) { els.paper.width = PAGE_W; els.paper.height = h; }
    const eng = engineForSlot(slot);
    if (eng && eng.pageH !== h) eng.resize(PAGE_W, h);
    els.scaler.style.width = PAGE_W * state.zoom + 'px';
    els.scaler.style.height = h * state.zoom + 'px';
    return h;
  }
  /* Legacy PDF pages (no stored point size) were annotated against
     the old stretched-A4 view. Derive the true size from the PDF,
     rescale annotations once so they stay aligned, and persist —
     reopening then uses the stored size directly. */
  async function ensurePdfGeometry(page) {
    if (!window.PageGeometry || !window.PageGeometry.isLegacyPdfPage(page)) return;
    try {
      const doc = await pdfDocByFile(page);
      if (!doc) return;
      const size = await window.PDF.getPageSize(doc, page.pdf.pageIndex || 0);
      if (window.PageGeometry.migrateLegacyPdfPage(page, size) != null) {
        await Store.savePage(state.currentBc, state.currentNb.meta.id, page);
      }
    } catch (e) { /* keep A4 geometry; renderPdfBackground reports */ }
  }
  async function pdfDocByFile(page) {
    if (!page.pdf || !page.pdf.file) return null;
    if (!pdfDocCache.has(page.pdf.file)) {
      const b64 = await Store.readAsset(state.currentBc, state.currentNb.meta.id, page.pdf.file);
      pdfDocCache.set(page.pdf.file, await window.PDF.load(b64ToBytes(b64)));
    }
    return pdfDocCache.get(page.pdf.file);
  }
  /* Drawing tools = every DrawEngine tool (pen/pencil/ink/
     calligraphy/highlighter/eraser/shapes/lasso/ruler). The overlay
     tools (text/code/image) are not drawing tools. */
  function isInkTool(tool) {
    const tools = window.DrawEngine && window.DrawEngine.TOOLS;
    return tools ? tools.includes(tool)
      : !['text', 'code', 'image'].includes(tool);
  }
  /* Corner fold handles: drag to turn the page — spread view only.
     Single-page view is a joined column you scroll through, so the
     folds are hidden there (column sheets have none) and ink owns
     every corner. In spread, folds show only where a turn exists
     (outer corners); while a drawing tool is active they are
     visual only (#stage.ink-tool .page-corner{pointer-events:none})
     so writing into the bottom corner inks instead of grabbing
     the fold. */
  function updateCornerHandles() {
    const ink = isInkTool(state.tool);
    [['corner-l-prev', -1], ['corner-l-next', 1],
     ['corner-r-prev', -1], ['corner-r-next', 1]].forEach(([id, dir]) => {
      const n = $(id);
      if (n) n.title = ink ? 'Scroll to turn the page'
        : (dir > 0 ? 'Drag to turn the page' : 'Drag to turn back');
    });
    const set = (id, show) => { const n = $(id); if (n) n.classList.toggle('hidden', !show); };
    if (!state.currentNb || !state.spread) {
      ['corner-l-prev', 'corner-l-next', 'corner-r-prev', 'corner-r-next']
        .forEach((id) => set(id, false));
      return;
    }
    const count = state.currentNb.pages.length;
    const left = visibleLeftIdx();
    set('corner-l-prev', left > 0); set('corner-l-next', false);
    set('corner-r-prev', false); set('corner-r-next', left + 2 < count);
  }
  function syncVisibleIntoPages() {
    visiblePages().forEach(({ idx, slot }) => {
      const sheet = sheetBySlot[slot];
      if (sheet && sheet.pending) return; // nothing loaded yet
      const page = state.currentNb.pages[idx]; if (!page) return;
      const eng = engineForSlot(slot);
      if (eng) page.strokes = eng.getStrokes();
      collectOverlayIntoPage(page, slot);
    });
  }
  async function saveCurrentPage() {
    if (!state.currentNb || state.view !== 'notebook') return;
    if (!currentPage()) return;
    syncVisibleIntoPages();
    // Save every mounted page plus any page edited earlier and
    // since unmounted by scrolling (dirtyPages), so ink is never
    // stranded in memory only.
    const slotByIdx = {};
    visiblePages().forEach(({ idx, slot }) => { slotByIdx[idx] = slot; });
    const toSaveIdx = Array.from(new Set(
      Object.keys(slotByIdx).map(Number).concat(Array.from(state.dirtyPages))))
      .filter((idx) => state.currentNb.pages[idx])
      .sort((a, b) => a - b);
    const savedIdx = [];
    try {
      for (const idx of toSaveIdx) {
        const slot = slotByIdx[idx] || slotOfIdx(idx);
        const page = state.currentNb.pages[idx];
        const isSelected = (t) => state.selectedText && state.selectedText.t === t;
        const kept = (page.texts || []).filter((t) =>
          String(t.text || '').trim() || isSelected(t));
        const isSelectedCode = (c) =>
          state.selectedCode && state.selectedCode.c === c;
        const keptCode = (page.codeBoxes || []).filter((c) =>
          String(c.code || '').trim() || isSelectedCode(c));
        // Empty boxes are excluded from disk only (toSave below),
        // never removed from the in-memory page here: deselecting
        // already removes a never-typed box as its own undoable
        // step, and an empty box restored by undo must survive the
        // save it triggers or redo/undo would desync (1.5).
        // A selected-but-still-empty box is kept in memory, so
        // typing into it still saves on the next pass.
        const toSave = Object.assign({}, page, {
          texts: kept.filter((t) => String(t.text || '').trim()),
          codeBoxes: keptCode.filter((c) => String(c.code || '').trim()),
        });
        await Store.savePage(state.currentBc, state.currentNb.meta.id, toSave);
        savedIdx.push(idx);
      }
      savedIdx.forEach((idx) => state.dirtyPages.delete(idx));
      setStatus('Saved ' + new Date().toLocaleTimeString('en-US'));
      const cp = currentPage();
      if (window.MacNotesWellness && cp && cp.id) window.MacNotesWellness.record('page', cp.id);
    } catch (e) { setStatus('Save failed: ' + e.message); }
  }
  function pageTitleText() {
    const page = currentPage(); if (!page) return '';
    const total = state.currentNb.pages.length;
    const icon = page.kind === 'pdf' ? ' ' : '';
    if (state.spread) {
      const [l, r] = window.SpreadView.spreadPages(state.currentPageIdx, total);
      return icon + (r == null
        ? 'Page ' + (l + 1) + ' / ' + total
        : 'Pages ' + (l + 1) + '–' + (r + 1) + ' / ' + total);
    }
    return icon + (page.title || ('Page ' + (state.currentPageIdx + 1))) + ' / ' + total;
  }
  /* Move the zoom-box region element onto the active sheet without
     re-rendering overlays (which would replace the text/code box
     being clicked or dragged). */
  function moveZoomRegion() {
    if (!state.zoombox.on) return;
    const region = document.querySelector('.zoom-region');
    const sh = sheetForIdx(state.currentPageIdx);
    if (!sh) return;
    if (region) {
      if (region.parentNode !== sh.overlay) sh.overlay.appendChild(region);
    } else {
      sh.overlay.appendChild(makeZoomRegion());
    }
  }
  function setActivePage(idx) {
    if (!state.currentNb || idx === state.currentPageIdx) return;
    if (idx < 0 || idx >= state.currentNb.pages.length) return;
    const prev = state.currentPageIdx;
    syncVisibleIntoPages();
    state.currentPageIdx = idx;
    $('page-title').textContent = pageTitleText();
    refreshThumb(prev);
    refreshThumb(idx);
    updateThumbActive();
    moveZoomRegion();
    drawZoombox();
  }
  function updateThumbActive() {
    const list = $('page-list'); if (!list) return;
    list.querySelectorAll('.page-thumb').forEach((thumb, i) => {
      thumb.classList.toggle('active', i === state.currentPageIdx);
      const inSpread = state.spread && i !== state.currentPageIdx &&
        visiblePages().some((v) => v.idx === i);
      thumb.classList.toggle('in-spread', inSpread);
    });
    const active = list.querySelector('.page-thumb.active');
    if (active) active.scrollIntoView({ block: 'nearest' });
  }
  function refreshThumb(idx) {
    const list = $('page-list');
    if (!list || !state.currentNb) return;
    const page = state.currentNb.pages[idx]; if (!page) return;
    const old = list.querySelectorAll('.page-thumb')[idx];
    if (!old) return;
    const thumb = pageThumb(page, idx, false);
    wireThumb(thumb, idx);
    old.replaceWith(thumb);
  }
  function unlockModal(bcId, nbId, title, onUnlocked) {
    const modal = openModal(' Notebook is locked', '“' + (title || 'Notebook') + '” needs a password to open. This is a private in-app lock.');
    const pw = el('input'); pw.type = 'password'; pw.placeholder = 'Password…';
    modal.body.appendChild(field('Password', pw));
    modalButtons(modal, 'Unlock', async () => {
      const ok = await Store.unlockNotebook(bcId, nbId, pw.value);
      if (ok === false) throw new Error('Incorrect password');
      closeModal(); await onUnlocked();
    });
    pw.addEventListener('keydown', (e) => { if (e.key === 'Enter') modal.actions.lastChild.click(); });
    pw.focus();
  }
  async function openNotebook(bcId, nbId, pageId) {
    await saveCurrentPage();
    const listItem = (state.notebooksByBc[bcId] || []).find((n) => n.id === nbId) || null;
    let nb;
    try {
      nb = await Store.getNotebook(bcId, nbId);
    } catch (e) {
      if (/locked/i.test(e.message) || (listItem && listItem.locked)) {
        unlockModal(bcId, nbId, listItem && listItem.title, () => openNotebook(bcId, nbId, pageId));
        return;
      }
      toast('Couldn’t open notebook: ' + e.message); return;
    }
    state.currentBc = bcId; state.currentNb = nb; state.currentNbListItem = listItem;
    pdfDocCache.clear();
    // Book (PDF) with no pages yet: materialise one annotated page per PDF page.
    const kind = (nb.meta && nb.meta.kind) || (listItem && listItem.kind);
    if (kind === 'book' && (!nb.pages || !nb.pages.length)) {
      try {
        setStatus('Opening PDF book…');
        const book = await Store.getBookPdf(bcId, nbId);
        await addPdfPagesToNotebook(bcId, nbId, book.name || (nb.meta.title + '.pdf'), book.dataBase64);
        state.currentNb = await Store.getNotebook(bcId, nbId);
      } catch (e) { toast('Couldn’t read PDF book: ' + e.message); }
    }
    if (!state.currentNb.pages.length) {
      await Store.addPage(bcId, nbId, 'blank', null, newPageOpts());
      state.currentNb = await Store.getNotebook(bcId, nbId);
    }
    $('nb-title').textContent = state.currentNb.meta.title;
    $('btn-lock-notebook').classList.toggle('hidden', !(state.currentNb.meta.locked || (listItem && listItem.locked)));
    showView('notebook');
    const idx = pageId ? state.currentNb.pages.findIndex((p) => p.id === pageId) : 0;
    state.currentPageIdx = idx >= 0 ? idx : 0;
    renderPageList();
    await selectPage(state.currentPageIdx, true);
    setStatus('Ready');
    if (window.MacNotesWellness) window.MacNotesWellness.record('study');
  }
  async function reloadNotebookKeepPage(pageId) {
    state.currentNb = await Store.getNotebook(state.currentBc, state.currentNb.meta.id);
    const idx = state.currentNb.pages.findIndex((p) => p.id === pageId);
    state.currentPageIdx = idx === -1 ? 0 : idx;
    renderPageList();
    await selectPage(state.currentPageIdx, true);
  }
  function configureEngine(eng) {
    eng.setColor(state.color); eng.setSize(state.size); eng.setZoom(state.zoom);
    eng.setPenSettings(currentPenSettings());
    eng.setBeautify(beautifyOn);
    if (eng.setCalligraphyNib) eng.setCalligraphyNib(state.nib);
    eng.setTool(state.tool === 'text' || state.tool === 'code' ||
      state.tool === 'image' ? 'pen' : state.tool);
  }
  function ensureEngine() {
    if (!state.engine) {
      state.engine = new DrawEngine($('draw-canvas'), {
        beautify: beautifyOn,
        onChange: () => { markDirty(slotIdx('l')); drawZoombox(); },
        onCommit: engineCommit(() => 'l'),
        penSettings: currentPenSettings(),
      });
      state.engine.resize(PAGE_W, PAGE_H);
    }
    if (!state.engineR) {
      state.engineR = new DrawEngine($('draw-canvas-r'), {
        beautify: beautifyOn,
        onChange: () => { markDirty(slotIdx('r')); drawZoombox(); },
        onCommit: engineCommit(() => 'r'),
        penSettings: currentPenSettings(),
      });
      state.engineR.resize(PAGE_W, PAGE_H);
    }
    fixedSheet('l').engine = state.engine;
    fixedSheet('r').engine = state.engineR;
    [state.engine, state.engineR].forEach(configureEngine);
  }

  /* ---- continuous-scroll column (single-page view) ----
     Every page is joined into one tall column inside the stage, so
     plain scrolling moves smoothly through the notebook like a
     PDF: no snap, no flip. Only pages near the viewport are
     mounted, each on a pooled sheet with its own DrawEngine and
     overlay, so ink/text/code/stickers land on the page under the
     pen exactly as in spread view. The page at the viewport
     centre is the active page (title, thumbnail, undo, zoom box
     follow it). Spread view hides the column and keeps the book
     flip on the fixed 'l'/'r' sheets, unchanged. */
  function columnEl() { return $('page-column'); }
  function columnTop() {
    // Column top in stage scroll-content coordinates.
    const col = columnEl(), row = $('page-row');
    return (col ? col.offsetTop : 0) + (row ? row.offsetTop : 0);
  }
  function createColumnSheet() {
    const key = 'c' + columnSheets.length;
    const scaler = el('div', 'page-scaler column-sheet');
    const wrap = el('div', 'page-wrap');
    const paper = document.createElement('canvas');
    paper.className = 'sheet-paper'; paper.width = PAGE_W; paper.height = PAGE_H;
    const pdf = document.createElement('canvas'); pdf.className = 'sheet-pdf';
    const draw = document.createElement('canvas'); draw.className = 'sheet-draw';
    const overlay = el('div', 'sheet-overlay');
    overlay.dataset.slot = key;
    wrap.append(paper, pdf, draw, overlay);
    scaler.appendChild(wrap);
    columnEl().appendChild(scaler);
    const sh = { key, scaler, wrap, paper, pdf, draw, overlay,
      engine: null, idx: -1, token: 0 };
    sh.engine = new DrawEngine(draw, {
      beautify: beautifyOn,
      onChange: () => { if (sh.idx >= 0) markDirty(sh.idx); drawZoombox(); },
      onCommit: engineCommit(() => (sh.idx >= 0 ? sh.key : null)),
      penSettings: currentPenSettings(),
    });
    sh.engine.resize(PAGE_W, PAGE_H);
    configureEngine(sh.engine);
    sheetBySlot[key] = sh;
    columnSheets.push(sh);
    // Clicking/drawing on a sheet makes its page active (undo,
    // zoom box and the indicator follow the pen).
    wrap.addEventListener('pointerdown', (e) => {
      if (penHoverDown(e)) return;
      if (sh.idx >= 0) setActivePage(sh.idx);
    }, true);
    wrap.addEventListener('pointerdown', (e) => onSheetWrapPointerDown(key, e));
    return sh;
  }
  function layoutColumn(preserveAnchor) {
    if (!state.currentNb || !window.PageGeometry) return;
    const stage = $('stage');
    const anchor = preserveAnchor && column.layout
      ? window.PageGeometry.columnAnchor(column.layout,
          stage.scrollTop - columnTop(), stage.clientHeight)
      : null;
    const heights = state.currentNb.pages.map((pg) => pageHOf(pg));
    column.layout = window.PageGeometry.columnLayout(heights, state.zoom);
    const col = columnEl();
    col.style.width = PAGE_W * state.zoom + 'px';
    col.style.height = column.layout.total + 'px';
    columnSheets.forEach((sh) => {
      if (sh.idx < 0 || sh.pending) { sh.scaler.classList.add('hidden'); return; }
      sh.scaler.classList.remove('hidden');
      sh.scaler.style.top = column.layout.offsets[sh.idx] + 'px';
      sh.scaler.style.width = PAGE_W * state.zoom + 'px';
      sh.scaler.style.height = column.layout.heightsPx[sh.idx] + 'px';
      sh.wrap.style.transform = 'scale(' + state.zoom + ')';
    });
    if (anchor) {
      stage.scrollTop = columnTop() + window.PageGeometry
        .scrollTopForAnchor(column.layout, anchor, stage.clientHeight);
    }
  }
  function mountColumnSheet(sh, idx) {
    const page = state.currentNb.pages[idx]; if (!page) return;
    const token = ++sh.token;
    sh.idx = idx;
    const finishMount = () => {
      if (sh.token !== token || sh.idx !== idx) return;
      sh.pending = false;
      // Migration may have changed this page's height: re-lay out
      // the column (scroll anchored) before showing the sheet.
      if (column.layout &&
          Math.abs(column.layout.heightsPx[idx] / state.zoom - pageHOf(page)) > 1) {
        layoutColumn(true);
      }
      applySlotGeometry(sh.key, page);
      configureEngine(sh.engine);
      const overlayTool = state.tool === 'text' || state.tool === 'code' ||
        state.tool === 'image';
      sh.draw.style.pointerEvents = overlayTool ? 'none' : 'auto';
      sh.overlay.style.pointerEvents = overlayTool ? 'auto' : 'none';
      sh.engine.loadStrokes(page.strokes || []);
      renderPaper(sh.key);
      renderOverlay(page, sh.key);
      // Unified history is keyed by page id and survives recycling;
      // seeding here (after load + overlay normalisation) is what
      // makes the first edit on this mount undoable.
      seedPageHistory(page, sh.key);
      if (column.layout) {
        sh.scaler.style.top = column.layout.offsets[idx] + 'px';
        sh.scaler.classList.remove('hidden');
      }
      renderPdfBackground(page, sh.key,
        () => sh.token === token && sh.idx === idx)
        .catch(() => { /* renderPdfBackground reports */ });
    };
    if (window.PageGeometry && window.PageGeometry.isLegacyPdfPage(page)) {
      // Legacy PDF page: its true height (and the one-time
      // annotation rescale) resolves async. The sheet stays
      // hidden and non-interactive until then — like spread view,
      // which awaits geometry before loadStrokes — so no ink,
      // erase or overlay edit can land on it and then be discarded
      // by a late reload. The engine is cleared so undo/zoom-box
      // cannot act on the previous page's strokes meanwhile.
      sh.pending = true;
      sh.scaler.classList.add('hidden');
      sh.draw.style.pointerEvents = 'none';
      sh.overlay.style.pointerEvents = 'none';
      sh.overlay.innerHTML = '';
      sh.engine.loadStrokes([]);
      ensurePdfGeometry(page).then(finishMount, finishMount);
      return;
    }
    sh.pending = false;
    finishMount();
  }
  function unmountColumnSheet(sh, sync) {
    if (sh.idx < 0) return;
    const idx = sh.idx;
    const page = state.currentNb && state.currentNb.pages[idx];
    if (sh.pending) {
      // Geometry never resolved: nothing was loaded or editable,
      // so there is nothing to sync (the engine is empty and must
      // not overwrite the page). Token bump cancels finishMount.
      sh.pending = false;
      sh.token++;
      sh.idx = -1;
      sh.scaler.classList.add('hidden');
      sh.overlay.innerHTML = '';
      return;
    }
    if (sync && page) {
      const hadSelection =
        (state.selectedText && state.selectedText.slot === sh.key) ||
        (state.selectedCode && state.selectedCode.slot === sh.key);
      if (state.selectedText && state.selectedText.slot === sh.key) deselectTextBox();
      if (state.selectedCode && state.selectedCode.slot === sh.key) deselectCodeBox();
      if (hadSelection) state.dirtyPages.add(idx);
      // Close an open erase first: it commits to unified history
      // while this sheet still shows the page.
      if (sh.engine._erasing) sh.engine.endEraseGesture();
      page.strokes = sh.engine.getStrokes();
      collectOverlayIntoPage(page, sh.key);
    }
    sh.token++;
    sh.idx = -1;
    sh.scaler.classList.add('hidden');
    sh.overlay.innerHTML = '';
  }
  function unmountAllColumn(sync) {
    columnSheets.forEach((sh) => unmountColumnSheet(sh, sync));
  }
  /* Mount exactly the pages near the viewport (plus margin),
     recycling pooled sheets; pages leaving the window sync their
     ink/overlay back into the notebook first. */
  function mountColumnWindow() {
    if (state.spread || !state.currentNb || !column.layout) return;
    const stage = $('stage');
    // Tell the end gate where the scroll rests: the quiet period
    // before an auto-add must be spent at the column end.
    if (columnEndGate) {
      columnEndGate.notePosition(performance.now(),
        window.PageGeometry.atColumnEnd(column.layout,
          stage.scrollTop - columnTop(), stage.clientHeight, 2));
    }
    const margin = Math.min(700, Math.max(300, stage.clientHeight * 0.75));
    let range = window.PageGeometry.visibleRange(column.layout,
      stage.scrollTop - columnTop(), stage.clientHeight, margin);
    // Cap pooled sheets (tiny zoom / short PDF pages): shrink the
    // window around the active page rather than mounting dozens.
    while (range.end - range.start + 1 > 12) {
      if (range.start < state.currentPageIdx) range.start++;
      if (range.end - range.start + 1 > 12 &&
          range.end > state.currentPageIdx) range.end--;
      if (range.start >= state.currentPageIdx &&
          range.end <= state.currentPageIdx) break;
    }
    const needed = new Set([state.currentPageIdx]);
    for (let i = range.start; i <= range.end; i++) needed.add(i);
    // Never recycle the sheet an object is being dragged from: its
    // overlay (and selection) must survive the autoscroll.
    if (state.objectDragging) needed.add(state.objectDragging.sourceIdx);
    columnSheets.forEach((sh) => {
      if (sh.idx < 0 || needed.has(sh.idx)) return;
      // Never recycle a sheet mid-gesture: its ink is still landing.
      const eng = sh.engine;
      if (eng && (eng._drawing || eng._erasing || eng._shapeDrag ||
          eng._lassoLoop || eng._selectionMove)) return;
      unmountColumnSheet(sh, true);
    });
    needed.forEach((idx) => {
      if (sheetForIdx(idx)) return;
      const free = columnSheets.find((sh) => sh.idx < 0) ||
        (columnSheets.length < 12 ? createColumnSheet() : null);
      if (free) mountColumnSheet(free, idx);
    });
    layoutColumn(false);
  }
  function scrollColumnToPage(idx) {
    if (!column.layout) return;
    const stage = $('stage');
    stage.scrollTop = columnTop() + window.PageGeometry
      .scrollTopForPage(column.layout, idx, 8);
    mountColumnWindow();
  }
  function onStageScroll() {
    if (state.spread || state.view !== 'notebook' || !state.currentNb ||
        !column.layout || column.scrollRaf) return;
    column.scrollRaf = requestAnimationFrame(() => {
      column.scrollRaf = 0;
      if (state.spread || state.view !== 'notebook' || !state.currentNb ||
          !column.layout) return;
      mountColumnWindow();
      // The indicator follows the page at the viewport centre.
      const stage = $('stage');
      const centreY = stage.scrollTop - columnTop() + stage.clientHeight / 2;
      const idx = window.PageGeometry.pageAtOffset(column.layout, centreY);
      if (idx >= 0 && idx !== state.currentPageIdx) setActivePage(idx);
    });
  }
  function wireColumnScroll() {
    $('stage').addEventListener('scroll', onStageScroll, { passive: true });
    window.addEventListener('resize', () => {
      if (!state.spread && state.view === 'notebook' && state.currentNb) {
        mountColumnWindow();
      }
    });
  }
  async function selectPage(idx, skipSave) {
    if (state.selectedText) deselectTextBox();
    if (state.selectedCode) deselectCodeBox();
    if (!skipSave) await saveCurrentPage();
    if (!state.currentNb || !state.currentNb.pages.length) return;
    state.currentPageIdx = window.SpreadView.clampIdx(idx, state.currentNb.pages.length);
    $('page-title').textContent = pageTitleText();
    renderPageList();
    if (!$('toc-panel').classList.contains('hidden')) renderToc();
    ensureEngine();
    const stage = $('stage');
    stage.classList.toggle('spread', state.spread);
    stage.classList.toggle('continuous', !state.spread);
    syncFloatingInsertBar();
    // A replaced notebook/pages array (open, insert, delete,
    // reload) invalidates mounted column sheets: drop them without
    // syncing old ink into the new pages.
    const nbKey = state.currentBc + '/' + state.currentNb.meta.id;
    const pagesReplaced = column.nbKey !== nbKey ||
      column.pagesRef !== state.currentNb.pages;
    if (pagesReplaced) {
      unmountAllColumn(false);
      if (column.nbKey !== nbKey) state.pageHistories.clear();
      state.dirtyPages.clear();
      column.nbKey = nbKey;
      column.pagesRef = state.currentNb.pages;
    }
    if (!state.spread) {
      // Single-page view: joined column, scroll to the page.
      columnEl().classList.remove('hidden');
      $('page-scaler').classList.add('hidden');
      $('page-scaler-r').classList.add('hidden');
      fixedSheet('l').idx = -1;
      fixedSheet('r').idx = -1;
      layoutColumn(false);
      setTool(state.tool);
      applyZoom();
      scrollColumnToPage(state.currentPageIdx);
      updateCornerHandles();
      drawZoombox();
      return;
    }
    // Spread view: book flip on the fixed sheets, as before.
    if (!state.flipping) stage.scrollTop = 0;
    unmountAllColumn(!pagesReplaced);
    columnEl().classList.add('hidden');
    $('page-scaler').classList.remove('hidden');
    $('page-scaler-r').classList.remove('hidden');
    const vis = visiblePages();
    for (const slot of ['l', 'r']) {
      const hit = vis.find((v) => v.slot === slot);
      const els = slotEls(slot);
      if (!hit) {
        // Empty right slot: odd page count, last spread. Show the
        // end-of-notebook sheet; nothing there is editable.
        els.idx = -1;
        applySlotGeometry(slot, null);
        if (state.engineR) state.engineR.loadStrokes([]);
        els.paper.getContext('2d').clearRect(0, 0, PAGE_W, PAGE_H);
        els.pdf.style.display = 'none';
        els.overlay.innerHTML = '';
        if (slot === 'r') $('spread-end').classList.remove('hidden');
        continue;
      }
      if (slot === 'r') $('spread-end').classList.add('hidden');
      els.idx = hit.idx;
      const page = state.currentNb.pages[hit.idx];
      await ensurePdfGeometry(page);
      applySlotGeometry(slot, page);
      engineForSlot(slot).loadStrokes(page.strokes || []);
      renderPaper(slot);
      renderOverlay(page, slot);
      seedPageHistory(page, slot);
      await renderPdfBackground(page, slot);
    }
    setTool(state.tool);
    applyZoom();
    updateCornerHandles();
    drawZoombox();
  }
  function renderPaper(slot) {
    slot = slot || slotOfIdx(state.currentPageIdx);
    const page = state.currentNb && state.currentNb.pages[slotIdx(slot)];
    if (!page) return;
    const cv = slotEls(slot).paper;
    const h = pageHOf(page);
    if (page.kind === 'pdf') { cv.getContext('2d').clearRect(0, 0, PAGE_W, h); return; }
    window.Paper.draw(cv.getContext('2d'), PAGE_W, h, pagePaper(page));
  }
  async function renderPdfBackground(page, slot, stillCurrent) {
    slot = slot || slotOfIdx(state.currentPageIdx);
    const cv = slotEls(slot).pdf;
    const ctx = cv.getContext('2d');
    ctx.clearRect(0, 0, cv.width, cv.height);
    cv.style.display = page.kind === 'pdf' ? 'block' : 'none';
    if (slot === 'r') state.pdfDocR = null;
    else if (slot === 'l') state.pdfDoc = null;
    if (page.kind !== 'pdf' || !page.pdf) return;
    try {
      const doc = await pdfDocByFile(page);
      if (stillCurrent && !stillCurrent()) return;
      if (slot === 'r') state.pdfDocR = doc;
      else if (slot === 'l') state.pdfDoc = doc;
      const size = await window.PDF.getPageSize(doc, page.pdf.pageIndex || 0);
      if (stillCurrent && !stillCurrent()) return;
      await window.PDF.renderPage(doc, page.pdf.pageIndex || 0, cv, PAGE_W / size.width);
      // True aspect ratio: height follows the PDF page, not A4.
      cv.style.width = PAGE_W + 'px';
      cv.style.height = pageHOf(page) + 'px';
    } catch (e) { setStatus('Couldn’t open PDF: ' + e.message); }
  }
  function applyZoom() {
    const z = state.zoom;
    ['l', 'r'].forEach((slot) => {
      const els = slotEls(slot);
      els.scaler.style.width = PAGE_W * z + 'px';
      els.scaler.style.height = slotPageH(slot) * z + 'px';
      els.wrap.style.transform = 'scale(' + z + ')';
    });
    $('zoom-label').textContent = Math.round(z * 100) + '%';
    allEngines().forEach((eng) => eng.setZoom(z));
    // Column: re-lay out at the new zoom, keeping the page at the
    // viewport centre anchored, then mount whatever is now visible.
    if (!state.spread && state.currentNb && column.layout) {
      layoutColumn(true);
      mountColumnWindow();
    }
  }
  /* Shrink-only fit so spread / scratch opening never pushes the page
     off-screen; the user can zoom back in afterwards. */
  function fitZoomToRow() {
    const stage = $('stage'); if (!stage || !stage.clientWidth) return;
    const sheets = state.spread ? 2 : 1;
    const scratchW = state.scratch.on ? 500 : 0;
    const fit = (stage.clientWidth - 70 - scratchW) / (sheets * PAGE_W);
    if (fit < state.zoom) { state.zoom = Math.max(0.35, fit); applyZoom(); }
  }
  /* Page flip: one leaf turning around the spine, like a real book.
     The leaf's front is the page being left, its back is the page
     that lands facing the reader (single view: the target page;
     spread forward: the next spread's left page, landing on the
     left sheet; spread backward mirrors). The target spread/page is
     selected underneath first, a moving shadow sweeps the page
     beneath, the leaf shades and curls slightly, ~450ms. Dragging a
     corner fold drives the same leaf by hand: release past halfway
     (or flick) completes, otherwise it falls back. Arrows/keys and
     thumbnail jumps go through flipTo unchanged. */
  function flipPlan(idx) {
    const pages = state.currentNb.pages;
    const dir = idx > state.currentPageIdx ? 1 : -1;
    if (!state.spread) {
      return { dir, slot: 'l', frontIdx: state.currentPageIdx, backIdx: idx };
    }
    const left = visibleLeftIdx();
    if (dir > 0) {
      // Right leaf turns to the left; its back is the next left page.
      const backIdx = Math.min(window.SpreadView.spreadStart(idx, pages.length), pages.length - 1);
      return { dir, slot: 'r', frontIdx: Math.min(left + 1, pages.length - 1), backIdx };
    }
    // Left leaf turns to the right; its back is the previous right page.
    const backIdx = Math.min(window.SpreadView.spreadStart(idx, pages.length) + 1, pages.length - 1);
    return { dir, slot: 'l', frontIdx: left, backIdx };
  }
  async function buildFlipLeaf(plan) {
    const pages = state.currentNb.pages;
    const k = state.zoom > 1 ? 2 : 1;
    const frontPage = pages[plan.frontIdx];
    const backPage = pages[plan.backIdx];
    const [frontCv, backCv] = await Promise.all([
      compositePageCanvas(frontPage, k),
      compositePageCanvas(backPage, k),
    ]);
    const row = $('page-row');
    const scaler = slotEls(plan.slot).scaler;
    const leafH = Math.max(pageHOf(frontPage), pageHOf(backPage));
    const leaf = el('div', 'flip-leaf');
    leaf.style.left = scaler.offsetLeft + 'px';
    leaf.style.top = scaler.offsetTop + 'px';
    leaf.style.width = PAGE_W + 'px';
    leaf.style.height = leafH + 'px';
    leaf.style.transformOrigin = plan.dir > 0 ? 'left top' : 'right top';
    const mkFace = (cv, page, isBack) => {
      const face = el('div', 'flip-face' + (isBack ? ' flip-back' : ''));
      face.style.height = pageHOf(page) + 'px';
      cv.style.width = PAGE_W + 'px';
      cv.style.height = pageHOf(page) + 'px';
      face.appendChild(cv);
      face.appendChild(el('div', 'flip-shade'));
      return face;
    };
    leaf.appendChild(mkFace(frontCv, frontPage, false));
    leaf.appendChild(mkFace(backCv, backPage, true));
    // Shadow the leaf casts on the page beneath, sweeping with it.
    const shadow = el('div', 'flip-shadow');
    const destLeft = plan.dir > 0
      ? scaler.offsetLeft - PAGE_W * state.zoom
      : scaler.offsetLeft + PAGE_W * state.zoom;
    shadow.style.left = (state.spread ? destLeft : scaler.offsetLeft) + 'px';
    shadow.style.top = scaler.offsetTop + 'px';
    shadow.style.width = PAGE_W * state.zoom + 'px';
    shadow.style.height = leafH * state.zoom + 'px';
    shadow.style.background = 'linear-gradient(' +
      (plan.dir > 0 ? 'to left' : 'to right') +
      ', rgba(70,35,55,.5), rgba(70,35,55,0) 70%)';
    row.appendChild(shadow);
    row.appendChild(leaf);
    return { leaf, shadow, leafH };
  }
  function paintFlipLeaf(built, plan, progress) {
    const PG = window.PageGeometry;
    const angle = PG.flipAngle(progress, plan.dir);
    const curl = PG.flipCurl(progress, plan.dir);
    built.leaf.style.transform = 'scale(' + state.zoom + ') rotateY(' + angle +
      'deg) skewY(' + curl.skewY + 'deg) scaleX(' + curl.scaleX + ')';
    const sh = PG.flipShadow(progress);
    built.shadow.style.opacity = String(0.55 * sh);
    const shades = built.leaf.querySelectorAll('.flip-shade');
    // Front darkens as it turns away; back starts dark, lands lit.
    shades[0].style.opacity = String(0.38 * Math.min(1, progress * 2));
    shades[1].style.opacity = String(0.38 * Math.min(1, (1 - progress) * 2));
  }
  function animateFlip(built, plan, from, to, ms) {
    return new Promise((resolve) => {
      const t0 = performance.now();
      const step = (now) => {
        const t = ms <= 0 ? 1 : Math.min(1, (now - t0) / ms);
        const eased = window.PageGeometry.flipEase(t);
        paintFlipLeaf(built, plan, from + (to - from) * eased);
        if (t < 1) requestAnimationFrame(step);
        else resolve();
      };
      requestAnimationFrame(step);
    });
  }
  /* Go to a page: single view scrolls the joined column to it
     (no flip animation); spread view turns the leaf. Name kept
     for every existing caller (thumbnails, TOC, shortcuts). */
  async function flipTo(idx) {
    if (state.flipping || !state.currentNb) return;
    const count = state.currentNb.pages.length;
    if (idx < 0 || idx >= count) return;
    if (!state.spread) { await selectPage(idx); return; }
    if (window.SpreadView.spreadStart(idx, count) === visibleLeftIdx()) {
      setActivePage(idx); return;
    }
    const plan = flipPlan(idx);
    state.flipping = true;
    $('stage').classList.add('flipping');
    try {
      await saveCurrentPage();
      const built = await buildFlipLeaf(plan);
      // Target goes underneath; the leaf covers the transition.
      await selectPage(idx, true);
      paintFlipLeaf(built, plan, 0);
      await animateFlip(built, plan, 0, 1, window.PageGeometry.FLIP_MS);
      built.leaf.remove(); built.shadow.remove();
    } finally {
      state.flipping = false;
      $('stage').classList.remove('flipping');
      applyZoom();
      updateCornerHandles();
    }
  }
  /* Corner-fold drag: grab a bottom corner, the leaf follows the
     pointer; release past halfway (or flick) to complete. */
  function wireCornerDrag() {
    const corners = [
      ['corner-l-prev', -1], ['corner-l-next', 1],
      ['corner-r-prev', -1], ['corner-r-next', 1],
    ];
    corners.forEach(([id, dir]) => {
      const handle = $(id);
      if (!handle) return;
      handle.addEventListener('pointerdown', async (e) => {
        if (isInkTool(state.tool)) return; // ink wins the corner
        if (!state.spread) return; // single view scrolls; no fold
        if (state.flipping || !state.currentNb || state.view !== 'notebook') return;
        e.preventDefault(); e.stopPropagation();
        const count = state.currentNb.pages.length;
        const fromIdx = state.currentPageIdx;
        const target = dir > 0
          ? window.SpreadView.nextSpreadStart(fromIdx, count)
          : window.SpreadView.prevSpreadStart(fromIdx, count);
        if (target == null || target < 0 || target >= count) return;
        const plan = flipPlan(target);
        state.flipping = true;
        $('stage').classList.add('flipping');
        let built = null;
        try {
          await saveCurrentPage();
          built = await buildFlipLeaf(plan);
          await selectPage(target, true);
          const scaler = slotEls(plan.slot).scaler;
          const rect = scaler.getBoundingClientRect();
          const spineX = dir > 0 ? rect.left : rect.right;
          const freeX = dir > 0 ? rect.right : rect.left;
          let progress = 0;
          let lastT = performance.now(); let lastP = 0; let velocity = 0;
          paintFlipLeaf(built, plan, 0);
          await new Promise((resolve) => {
            const move = (ev) => {
              const now = performance.now();
              const p = window.PageGeometry.dragProgress(ev.clientX, spineX, freeX);
              if (now > lastT) velocity = (p - lastP) / ((now - lastT) / 1000);
              lastT = now; lastP = p; progress = p;
              paintFlipLeaf(built, plan, p);
            };
            const up = () => {
              window.removeEventListener('pointermove', move);
              window.removeEventListener('pointerup', up);
              window.removeEventListener('pointercancel', up);
              resolve();
            };
            window.addEventListener('pointermove', move);
            window.addEventListener('pointerup', up);
            window.addEventListener('pointercancel', up);
          });
          const complete = window.PageGeometry.shouldComplete(progress, velocity);
          if (complete) {
            await animateFlip(built, plan, progress, 1,
              Math.max(140, window.PageGeometry.FLIP_MS * (1 - progress)));
          } else {
            await animateFlip(built, plan, progress, 0, 260);
            built.leaf.remove(); built.shadow.remove(); built = null;
            await selectPage(fromIdx, true);
          }
        } finally {
          if (built) { built.leaf.remove(); built.shadow.remove(); }
          state.flipping = false;
          $('stage').classList.remove('flipping');
          applyZoom();
          updateCornerHandles();
        }
      });
    });
  }
  /* Prev/Next: scroll one page in single view, flip one whole
     spread in spread view. */
  function navPage(dir) {
    if (!state.currentNb) return;
    if (!state.spread) { flipTo(state.currentPageIdx + dir); return; }
    const count = state.currentNb.pages.length;
    const target = dir > 0
      ? window.SpreadView.nextSpreadStart(state.currentPageIdx, count)
      : window.SpreadView.prevSpreadStart(state.currentPageIdx, count);
    if (target != null) flipTo(target);
  }

  /* Wheel over the stage. Ctrl/Cmd+wheel zooms. Single-page view
     scrolls the joined column natively (smooth, PDF-style); only
     a deliberate push after resting at the very end adds a fresh
     page (column end gate: 900ms with no wheel events before a
     gesture may arm, so a momentum tail — however long-lived —
     never adds one; spaced mouse notches still accumulate).
     Spread view keeps the 1.3 behaviour: native pan until the
     edge, then one deliberate gesture flips exactly one spread,
     and scrolling past the end adds a page and flips to it. */
  const wheelPager = window.PageGeometry
    ? window.PageGeometry.createWheelPager() : null;
  const columnEndGate = window.PageGeometry
    ? window.PageGeometry.createColumnEndGate() : null;
  let wheelBusy = false;
  async function addPageAndFlip() {
    await saveCurrentPage();
    const nbId = state.currentNb.meta.id;
    const index = state.currentNb.pages.length;
    let page = null;
    try {
      page = await Store.insertPage(state.currentBc, nbId, index, 'blank', null, newPageOpts());
    } catch (e) {
      page = await Store.addPage(state.currentBc, nbId, 'blank', null, newPageOpts());
      if (page && page.id) await Store.movePage(state.currentBc, nbId, page.id, index);
    }
    state.currentNb = await Store.getNotebook(state.currentBc, nbId);
    renderPageList();
    const found = page && page.id
      ? state.currentNb.pages.findIndex((pg) => pg.id === page.id) : -1;
    const idx = found >= 0 ? found : index;
    if (!state.spread) {
      // Column grows by one page; scroll to the fresh page.
      await selectPage(idx, true);
    } else if (window.SpreadView.spreadStart(idx, state.currentNb.pages.length) === visibleLeftIdx()) {
      // Odd last spread: the new page fills the empty right slot of
      // the spread already on screen — render it, no leaf to turn.
      await selectPage(idx, true);
    } else {
      await flipTo(idx);
    }
    toast('New page added');
  }
  /* Deliberate scroll past the column end (single view): add one
     page and scroll to it. Guarded so momentum cannot add several. */
  async function addPageAtColumnEnd() {
    if (column.endAddBusy || wheelBusy || !state.currentNb) return;
    column.endAddBusy = true;
    wheelBusy = true;
    try {
      await addPageAndFlip();
    } catch (e) {
      toast('Couldn’t add a page: ' + e.message);
    } finally {
      column.endAddBusy = false;
      wheelBusy = false;
      // Gate already disarmed on trigger; its tail is discarded
      // until the next quiet period.
    }
  }
  async function wheelTurn(dir) {
    // Spread view only; single view scrolls natively.
    if (wheelBusy || !state.currentNb || !state.spread) return;
    const count = state.currentNb.pages.length;
    const atStart = dir < 0 &&
      window.SpreadView.prevSpreadStart(state.currentPageIdx, count) == null;
    if (atStart) { if (wheelPager) wheelPager.reset(); return; }
    const atEnd = dir > 0 &&
      window.SpreadView.nextSpreadStart(state.currentPageIdx, count) == null;
    wheelBusy = true;
    try {
      if (atEnd) {
        await addPageAndFlip();
      } else {
        const target = dir > 0
          ? window.SpreadView.nextSpreadStart(state.currentPageIdx, count)
          : window.SpreadView.prevSpreadStart(state.currentPageIdx, count);
        if (target != null) await flipTo(target);
      }
      // Land on the reading edge: top going forward, bottom going
      // back, so the next scroll pans then turns seamlessly.
      const stage = $('stage');
      stage.scrollTop = dir > 0 ? 0 : stage.scrollHeight;
    } catch (e) {
      toast('Couldn’t turn the page: ' + e.message);
    } finally {
      wheelBusy = false;
      // Discard the momentum tail of the gesture that just turned.
      if (wheelPager) wheelPager.hold(performance.now(), 500);
    }
  }

  /* ---------------- spread / sidebar toggles ---------------- */
  function sessionGet(key) {
    try { return window.sessionStorage.getItem(key); } catch (e) { return null; }
  }
  function sessionSet(key, value) {
    try { window.sessionStorage.setItem(key, value); } catch (e) { /* private mode */ }
  }
  async function setSpread(on) {
    if (state.spread === on) return;
    await saveCurrentPage();
    state.spread = on;
    sessionSet('macnotes-spread', on ? '1' : '0');
    const btn = $('btn-spread');
    btn.classList.toggle('active', on);
    btn.setAttribute('aria-pressed', String(on));
    btn.title = on ? 'Back to single-page continuous scroll' : 'Two-page spread view, like an open book';
    if (on) fitZoomToRow();
    if (state.currentNb) await selectPage(state.currentPageIdx, true);
  }
  function setSidebar(on) {
    state.sidebar = on;
    sessionSet('macnotes-pages-sidebar', on ? '1' : '0');
    $('page-strip').classList.toggle('hidden', !on);
    const btn = $('btn-toggle-sidebar');
    btn.classList.toggle('active', on);
    btn.setAttribute('aria-pressed', String(on));
    btn.title = (on ? 'Hide' : 'Show') + ' the pages sidebar (⌘\\)';
  }
  function wireSpreadSidebar() {
    state.spread = sessionGet('macnotes-spread') === '1';
    const spreadBtn = $('btn-spread');
    spreadBtn.classList.toggle('active', state.spread);
    spreadBtn.setAttribute('aria-pressed', String(state.spread));
    spreadBtn.onclick = () => setSpread(!state.spread);
    setSidebar(sessionGet('macnotes-pages-sidebar') !== '0');
    $('btn-toggle-sidebar').onclick = () => setSidebar(!state.sidebar);
    // Clicking/drawing on a sheet makes it the active page.
    ['l', 'r'].forEach((slot) => {
      slotEls(slot).wrap.addEventListener('pointerdown', (e) => {
        if (penHoverDown(e)) return;
        if (state.spread) setActivePage(slotIdx(slot));
      }, true);
    });
  }

  /* ---------------- scratch paper (session-only) ----------------
     Rough-work sheet right of the page. Strokes live only in
     state.scratch: never written to the notebook, gone on reload.
     It has its own undo history: each stroke, each erase drag that
     removed ink, and Clear are one step; a no-op erase is none. */
  function scratchSnapshot() {
    const sc = state.scratch;
    sc.history = sc.history.slice(0, sc.historyIdx + 1);
    sc.history.push(JSON.parse(JSON.stringify(sc.strokes)));
    if (sc.history.length > 60) sc.history.shift();
    sc.historyIdx = sc.history.length - 1;
    state.lastInkSurface = 'scratch';
  }
  function scratchUndo() {
    scratchFinishGesture();
    const sc = state.scratch;
    if (sc.historyIdx <= 0) return;
    sc.historyIdx--;
    sc.strokes = JSON.parse(JSON.stringify(sc.history[sc.historyIdx]));
    state.lastInkSurface = 'scratch';
    drawScratch();
  }
  function scratchRedo() {
    scratchFinishGesture();
    const sc = state.scratch;
    if (sc.historyIdx >= sc.history.length - 1) return;
    sc.historyIdx++;
    sc.strokes = JSON.parse(JSON.stringify(sc.history[sc.historyIdx]));
    state.lastInkSurface = 'scratch';
    drawScratch();
  }
  function drawScratch() {
    const cv = $('scratch-canvas'); if (!cv) return;
    const ctx = cv.getContext('2d');
    ctx.clearRect(0, 0, cv.width, cv.height);
    const strokes = state.scratch.drawing
      ? state.scratch.strokes.concat([state.scratch.drawing])
      : state.scratch.strokes;
    renderStrokesTo(ctx, strokes, 1);
  }
  function setScratch(on) {
    state.scratch.on = on;
    $('scratch-panel').classList.toggle('hidden', !on);
    const btn = $('btn-scratch');
    btn.classList.toggle('active', on);
    btn.setAttribute('aria-pressed', String(on));
    if (on) { fitZoomToRow(); drawScratch(); }
  }
  function wireScratch() {
    $('btn-scratch').onclick = () => setScratch(!state.scratch.on);
    $('btn-scratch-close').onclick = () => setScratch(false);
    $('btn-scratch-clear').onclick = () => {
      scratchFinishGesture();
      if (!state.scratch.strokes.length) return;
      state.scratch.strokes = []; state.scratch.drawing = null;
      scratchSnapshot(); drawScratch();
    };
    $('btn-scratch-undo').onclick = scratchUndo;
    $('btn-scratch-redo').onclick = scratchRedo;
    const cv = $('scratch-canvas');
    const pos = (e) => {
      // Map through the content box, not the border box, so the
      // pen reaches all four edges of the scratch sheet exactly.
      const r = cv.getBoundingClientRect();
      const borderX = (r.width - cv.clientWidth) / 2;
      const borderY = (r.height - cv.clientHeight) / 2;
      return {
        x: (e.clientX - r.left - borderX) / cv.clientWidth * cv.width,
        y: (e.clientY - r.top - borderY) / cv.clientHeight * cv.height,
        p: contactPressure(e),
      };
    };
    cv.addEventListener('pointerdown', (e) => {
      if (penHoverDown(e)) return;
      // Lost pointerup: close the old stroke/erase first so it is
      // its own undo step, never merged into the next gesture.
      if (state.scratch.drawing || state.scratch.erasing) finish();
      cv.setPointerCapture(e.pointerId);
      const at = pos(e);
      if (state.tool === 'eraser') {
        state.scratch.erasing = at;
        state.scratch.eraseChanged = false;
        eraseScratchSegment(at, at);
        return;
      }
      const tool = ['pen', 'pencil', 'inkpen', 'highlighter'].includes(state.tool)
        ? state.tool : 'pen';
      const pen = currentPenSettings();
      if (tool === 'pen' && window.DrawEngine) at.p = window.DrawEngine.adjustPressure(at.p, pen);
      state.scratch.drawing = { tool, color: state.color, size: state.size, points: [at] };
      if (tool === 'pen') state.scratch.drawing.pen = { minWidth: pen.minWidth, maxWidth: pen.maxWidth };
      drawScratch();
    });
    cv.addEventListener('pointermove', (e) => {
      if (penHover(e)) return; // hover never erases or continues ink
      if (state.scratch.erasing) {
        coalesced(e).forEach((ce) => {
          if (penHover(ce)) return;
          const at = pos(ce);
          eraseScratchSegment(state.scratch.erasing, at);
          state.scratch.erasing = at;
        });
        return;
      }
      if (!state.scratch.drawing) return;
      coalesced(e).forEach((ce) => {
        if (penHover(ce)) return;
        const at = pos(ce);
        if (state.scratch.drawing.tool === 'pen' && window.DrawEngine) {
          const pen = currentPenSettings();
          at.p = window.DrawEngine.adjustPressure(at.p, pen);
          const pts = state.scratch.drawing.points;
          pushInkPoint(pts, window.DrawEngine.stabilizePoint(pts[pts.length - 1], at, pen), 8);
        } else {
          pushInkPoint(state.scratch.drawing.points, at, 8);
        }
      });
      drawScratch();
    });
    const finish = () => {
      if (state.scratch.erasing) {
        state.scratch.erasing = null;
        if (state.scratch.eraseChanged) scratchSnapshot();
        state.scratch.eraseChanged = false;
        drawScratch();
      }
      if (state.scratch.drawing) {
        state.scratch.strokes.push(state.scratch.drawing);
        state.scratch.drawing = null;
        scratchSnapshot();
        drawScratch();
      }
    };
    cv.addEventListener('pointerup', finish);
    cv.addEventListener('pointercancel', finish);
    cv.addEventListener('pointerleave', finish); // double-end is a no-op
    scratchFinishGesture = finish;
  }
  function eraseScratchSegment(a, b) {
    const radius = state.size / 2 + 4;
    if (window.DrawEngine && window.DrawEngine.eraseFromStrokes) {
      const result = window.DrawEngine
        .eraseFromStrokes(state.scratch.strokes, a.x, a.y, b.x, b.y, radius);
      state.scratch.strokes = result.strokes;
      if (result.changed) state.scratch.eraseChanged = true;
    } else {
      const before = state.scratch.strokes.length;
      state.scratch.strokes = state.scratch.strokes.filter((s) =>
        !(s.points || []).some((pt) => Math.hypot(pt.x - b.x, pt.y - b.y) < radius));
      if (state.scratch.strokes.length !== before) {
        state.scratch.eraseChanged = true;
      }
    }
    drawScratch();
  }

  /* ---------------- page strip / overview / insert ---------------- */
  /* Decoded inserted/custom-sticker images for thumbnails, keyed by
     data URL (or asset path). Thumbnails paint synchronously with
     whatever is already decoded; a miss starts one load and repaints
     that thumbnail in full layer order once the picture arrives, so
     images never cover stickers/text/code that sit above them. */
  const thumbImageCache = new Map();
  function thumbCacheEntry(key, startLoad, onReady) {
    let entry = thumbImageCache.get(key);
    if (entry && entry.im) return entry.im;
    if (!entry) {
      entry = { im: null, failed: false, waiters: [] };
      thumbImageCache.set(key, entry);
      Promise.resolve().then(startLoad).then((im) => {
        entry.im = im;
        entry.waiters.splice(0).forEach((fn) => { try { fn(); } catch (e) {} });
      }).catch(() => { entry.failed = true; entry.waiters.length = 0; });
    }
    if (!entry.failed && onReady) entry.waiters.push(onReady);
    return null;
  }
  function thumbImageFor(img, onReady) {
    if (img.dataUrl) {
      return thumbCacheEntry(img.dataUrl, () => loadImageSrc(img.dataUrl), onReady);
    }
    if (img.src && state.currentNb && state.currentNb.meta) {
      const bc = state.currentBc, nbId = state.currentNb.meta.id, src = img.src;
      return thumbCacheEntry('asset:' + nbId + ':' + src, async () => {
        const b64 = await Store.readAsset(bc, nbId, src);
        return loadImageSrc('data:' + mimeFromName(src) + ';base64,' + b64);
      }, onReady);
    }
    return null;
  }
  function drawStickerTo(ctx, st, im) {
    ctx.save();
    ctx.translate(st.x + st.w / 2, st.y + st.h / 2);
    ctx.rotate((st.rotation || 0) * Math.PI / 180);
    if (st.kind === 'washi') {
      ctx.globalAlpha = 0.62; ctx.fillStyle = st.color || '#EFA8BE';
      ctx.fillRect(-st.w / 2, -st.h / 2, st.w, st.h);
    } else if (typeof st.content === 'string' && st.content.indexOf('data:image/') === 0) {
      if (im) ctx.drawImage(im, -st.w / 2, -st.h / 2, st.w, st.h);
    } else {
      ctx.font = Math.min(st.w, st.h) * 0.92 + 'px sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(st.content || '\u{1F338}', 0, 0);
    }
    ctx.restore();
  }
  function drawTextsAndCodeTo(ctx, page) {
    if (window.MacNotesTextBox) {
      for (const t of page.texts || []) window.MacNotesTextBox.drawTextBox(ctx, t);
    }
    if (window.MacNotesCodeBox) {
      for (const c of page.codeBoxes || []) window.MacNotesCodeBox.drawCodeBox(ctx, c);
    }
  }
  /* Paint one thumbnail canvas in page layer order: paper, ink,
     inserted images, stickers, text boxes, code boxes — all at
     their page coordinates. Async image/font loads repaint the
     whole thumbnail (never just the late layer) to keep that order. */
  function paintPageThumb(cv, page, big, fontsReady) {
    const thumbH = pageHOf(page);
    cv.width = big ? 236 : 208;
    cv.height = Math.round(cv.width * thumbH / PAGE_W);
    const ctx = cv.getContext('2d');
    ctx.scale(cv.width / PAGE_W, cv.width / PAGE_W);
    if (page.kind === 'pdf') {
      ctx.fillStyle = '#FFF4E8'; ctx.fillRect(0, 0, PAGE_W, thumbH);
    } else {
      const pp = pagePaper(page);
      window.Paper.draw(ctx, PAGE_W, thumbH, pp);
      if (pp.template === 'image' && pp.image && !window.Paper.isImageReady(pp.image)) {
        window.Paper.ensureImage(pp.image)
          .then((ok) => { if (ok) paintPageThumb(cv, page, big, fontsReady); });
      }
    }
    renderStrokesTo(ctx, page.strokes || [], 1);
    const repaint = () => paintPageThumb(cv, page, big, fontsReady);
    for (const img of page.images || []) {
      const im = thumbImageFor(img, repaint);
      if (im) ctx.drawImage(im, img.x, img.y, img.w, img.h);
    }
    for (const st of page.stickers || []) {
      let im = null;
      if (st.kind !== 'washi' && typeof st.content === 'string' &&
          st.content.indexOf('data:image/') === 0) {
        im = thumbCacheEntry(st.content, () => loadImageSrc(st.content), repaint);
      }
      drawStickerTo(ctx, st, im);
    }
    drawTextsAndCodeTo(ctx, page);
    if (!fontsReady && (page.texts || []).length && window.MacNotesTextBox &&
        window.MacNotesTextBox.ensureFontsLoaded) {
      window.MacNotesTextBox.ensureFontsLoaded(page.texts || [])
        .then(() => paintPageThumb(cv, page, big, true)).catch(() => {});
    }
    return cv;
  }
  function pageThumb(page, idx, big) {
    const inSpread = state.spread && idx !== state.currentPageIdx &&
      visiblePages().some((v) => v.idx === idx);
    const wrap = el('div', 'page-thumb' + (idx === state.currentPageIdx ? ' active' : '') +
      (inSpread ? ' in-spread' : ''));
    const cv = document.createElement('canvas');
    paintPageThumb(cv, page, big, false);
    wrap.appendChild(cv);
    if (page.bookmark) {
      const tab = el('span', 'bookmark-tab'); tab.style.background = page.bookmark;
      wrap.appendChild(tab);
    }
    wrap.appendChild(el('div', 'thumb-label', 'Page ' + (idx + 1)));
    return wrap;
  }
  async function insertPageAt(index) {
    await saveCurrentPage();
    const nbId = state.currentNb.meta.id;
    let page = null;
    try {
      page = await Store.insertPage(state.currentBc, nbId, index, 'blank', null, newPageOpts());
    } catch (e) {
      page = await Store.addPage(state.currentBc, nbId, 'blank', null, newPageOpts());
      if (page && page.id) await Store.movePage(state.currentBc, nbId, page.id, index);
    }
    state.currentNb = await Store.getNotebook(state.currentBc, nbId);
    const idx = page && page.id ? state.currentNb.pages.findIndex((p) => p.id === page.id) : index;
    renderPageList();
    await selectPage(idx >= 0 ? idx : index, true);
    toast('New page inserted');
  }
  function wireThumb(thumb, i) {
    thumb.draggable = true;
    // Single view: scrolls the column to the page. Spread: flips.
    thumb.onclick = () => flipTo(i);
    thumb.ondragstart = (e) => e.dataTransfer.setData('text/plain', String(i));
    thumb.ondragover = (e) => e.preventDefault();
    thumb.ondrop = async (e) => {
      e.preventDefault();
      const from = parseInt(e.dataTransfer.getData('text/plain'), 10);
      if (from !== i && !Number.isNaN(from)) {
        await saveCurrentPage();
        await Store.movePage(state.currentBc, state.currentNb.meta.id, state.currentNb.pages[from].id, i);
        await reloadNotebookKeepPage(state.currentNb.pages[from].id);
      }
    };
  }
  function renderPageList() {
    const list = $('page-list'); if (!list || !state.currentNb) return;
    list.innerHTML = '';
    const mkInsert = (index) => {
      const b = el('button', 'insert-between', '＋ insert page');
      b.title = 'Insert page here';
      b.onclick = () => insertPageAt(index);
      return b;
    };
    list.appendChild(mkInsert(0));
    state.currentNb.pages.forEach((page, i) => {
      const thumb = pageThumb(page, i, false);
      wireThumb(thumb, i);
      list.appendChild(thumb);
      list.appendChild(mkInsert(i + 1));
    });
    const active = list.querySelector('.page-thumb.active');
    if (active) active.scrollIntoView({ block: 'nearest' });
  }
  function overviewModal() {
    const modal = openModal('Page overview', 'Click to jump to a page · drag to reorder · pick a bookmark tab color · ＋ to insert a page.', true);
    const grid = el('div', 'overview-grid');
    const render = () => {
      grid.innerHTML = '';
      state.currentNb.pages.forEach((page, i) => {
        const cell = el('div', 'overview-cell');
        const thumb = pageThumb(page, i, true);
        thumb.draggable = true;
        thumb.onclick = async () => { closeModal(); await flipTo(i); };
        thumb.ondragstart = (e) => e.dataTransfer.setData('text/plain', String(i));
        thumb.ondragover = (e) => e.preventDefault();
        thumb.ondrop = async (e) => {
          e.preventDefault();
          const from = parseInt(e.dataTransfer.getData('text/plain'), 10);
          if (from !== i && !Number.isNaN(from)) {
            await saveCurrentPage();
            await Store.movePage(state.currentBc, state.currentNb.meta.id, state.currentNb.pages[from].id, i);
            state.currentNb = await Store.getNotebook(state.currentBc, state.currentNb.meta.id);
            renderPageList(); render();
          }
        };
        cell.appendChild(thumb);
        const bookmarks = el('div', 'bookmark-row');
        BOOKMARK_COLORS.forEach((hex) => {
          const b = el('button', page.bookmark === hex ? 'selected' : '');
          b.style.background = hex; b.title = 'Bookmark tab ' + hex;
          b.onclick = async () => {
            const next = page.bookmark === hex ? null : hex;
            try { await Store.setPageBookmark(state.currentBc, state.currentNb.meta.id, page.id, next); }
            catch (e) { /* older backend: keep local */ }
            page.bookmark = next; renderPageList(); render();
          };
          bookmarks.appendChild(b);
        });
        cell.appendChild(bookmarks);
        const ins = el('button', 'overview-insert', '＋');
        ins.title = 'Insert page after this one';
        ins.onclick = async () => { closeModal(); await insertPageAt(i + 1); };
        cell.appendChild(ins);
        grid.appendChild(cell);
      });
    };
    render();
    modal.body.appendChild(grid);
    const close = el('button', 'pill-btn solid', 'Close'); close.onclick = closeModal;
    modal.actions.appendChild(close);
  }
  /* Paper picker for the open notebook: pick a template (built-in,
     custom, or imported image), position/scale image paper, then
     choose the scope — this page only, the whole notebook (every
     page + new pages), or new pages only (notebook default). */
  function pageTemplateModal() {
    const page = currentPage(); if (!page) return;
    const modal = openModal('Notebook paper',
      'Pick a paper, then choose where it applies. Image paper keeps its ' +
      'original shape — drag to position it, scale never stretches it.');
    let customSpec = page.template === 'custom'
      ? (page.paperCustom || notebookPaper().custom) : null;
    let imageSpec = page.template === 'image'
      ? { ...(page.paperImage || notebookPaper().image) } : null;
    let picked = customSpec ? 'custom:' + (customSpec.id || '')
      : imageSpec && imageSpec.id ? 'image:' + imageSpec.id
      : page.template || notebookPaper().template;
    if (picked === 'image') { imageSpec = null; picked = 'grid'; }
    let scope = 'page';
    const placementHost = el('div');
    const renderPlacement = () => {
      placementHost.innerHTML = '';
      if (imageSpec) {
        placementHost.appendChild(field('Image position & size',
          imagePlacementEditor(imageSpec)));
      }
    };
    modal.body.appendChild(field('Paper type', paperChoiceRow('template', picked,
      (id, spec) => {
        picked = id;
        customSpec = id.indexOf('custom:') === 0 ? spec : null;
        // Work on a copy: dragging here must not move the saved
        // template's default placement.
        imageSpec = id.indexOf('image:') === 0 && spec ? { ...spec } : null;
        renderPlacement();
      })));
    renderPlacement();
    modal.body.appendChild(placementHost);
    const scopeRow = el('div', 'paper-scope-row');
    [['page', 'This page only'],
     ['whole', 'Whole notebook'],
     ['new', 'New pages only']].forEach(([value, label]) => {
      const lab = el('label', 'paper-scope');
      const radio = el('input'); radio.type = 'radio';
      radio.name = 'paper-scope'; radio.value = value;
      radio.checked = value === scope;
      radio.onchange = () => { scope = value; };
      lab.append(radio, el('span', null, label));
      scopeRow.appendChild(lab);
    });
    modal.body.appendChild(field('Apply to', scopeRow));
    modal.body.appendChild(el('div', 'muted small',
      'Whole notebook changes every page and becomes the default for new ' +
      'pages. New pages only leaves existing pages as they are.'));
    modalButtons(modal, 'Apply', async () => {
      const template = customSpec ? 'custom' : imageSpec ? 'image' : picked;
      const paper = {
        template,
        pattern: notebookPaper().pattern,
        custom: customSpec || null,
        image: imageSpec || null,
      };
      await saveCurrentPage();
      let result;
      try {
        result = await Store.applyPaperScope(state.currentBc,
          state.currentNb.meta.id, paper, scope, page.id);
      } catch (e) { toast(e.message); return; }
      closeModal();
      await reloadNotebookKeepPage(page.id);
      toast(scope === 'page' ? 'Page paper updated'
        : scope === 'whole'
          ? 'Paper applied to the whole notebook (' + result.changed + ' pages)'
          : 'New pages will use this paper');
    });
  }
  async function versionsModal() {
    const page = currentPage(); if (!page) return;
    const modal = openModal('Version history', 'Page ' + (state.currentPageIdx + 1) + ' — restore an older version if something went wrong.');
    const list = el('div', 'version-list');
    modal.body.appendChild(list);
    try {
      const versions = await Store.listPageVersions(state.currentBc, state.currentNb.meta.id, page.id);
      if (!versions || !versions.length) list.appendChild(el('p', 'muted', 'No saved versions yet.'));
      (versions || []).forEach((v) => {
        const row = el('div', 'v-row');
        const when = v.createdAt || v.savedAt || v.updatedAt || v.id;
        row.appendChild(el('span', null, ' ' + (isNaN(Date.parse(when)) ? when : new Date(when).toLocaleString('en-US'))));
        const btn = el('button', 'pill-btn', 'Restore');
        btn.style.marginLeft = 'auto';
        btn.onclick = async () => {
          if (!window.confirm('Restore this version? The current one will be replaced.')) return;
          await Store.restorePageVersion(state.currentBc, state.currentNb.meta.id, page.id, v.id || v.versionId);
          closeModal();
          await reloadNotebookKeepPage(page.id);
          toast('Version restored');
        };
        row.appendChild(btn); list.appendChild(row);
      });
    } catch (e) {
      list.appendChild(el('p', 'muted', 'Version history isn’t available: ' + e.message));
    }
    const close = el('button', 'pill-btn solid', 'Close'); close.onclick = closeModal;
    modal.actions.appendChild(close);
  }

  /* ---------------- overlay: text / images / stickers ---------------- */
  function renderOverlay(page, slot) {
    if (!page) return;
    const pageIdx = state.currentNb ? state.currentNb.pages.indexOf(page) : -1;
    if (pageIdx >= 0) {
      // An unmounted page has no overlay yet; it is rendered when
      // its sheet mounts. Never paint it onto another page's sheet,
      // whatever slot the caller guessed.
      slot = mountedSlotForIdx(pageIdx);
      if (!slot) return;
    } else if (!slot) {
      slot = slotOfIdx(state.currentPageIdx);
    }
    const ov = slotEls(slot).overlay; ov.innerHTML = '';
    (page.texts || []).forEach((t) => ov.appendChild(makeTextBox(t, page, slot)));
    (page.codeBoxes || []).forEach((c) => ov.appendChild(makeCodeBox(c, page, slot)));
    (page.images || []).forEach((img) => ov.appendChild(makeImageBox(page, img, slot)));
    (page.stickers || []).forEach((st) => ov.appendChild(makeStickerBox(page, st, slot)));
    if (state.zoombox.on && slot === slotOfIdx(state.currentPageIdx)) {
      const existing = document.querySelector('.zoom-region');
      ov.appendChild(existing || makeZoomRegion());
    }
  }
  function collectOverlayIntoPage(page, slot) {
    const pageIdx = state.currentNb ? state.currentNb.pages.indexOf(page) : -1;
    if (pageIdx >= 0) {
      slot = mountedSlotForIdx(pageIdx);
      if (!slot) return;
    } else if (!slot) {
      slot = slotOfIdx(state.currentPageIdx);
    }
    const ov = slotEls(slot).overlay;
    (page.texts || []).forEach((t) => {
      const box = ov.querySelector('[data-id="' + t.id + '"] .text-content');
      if (box) t.text = box.innerText;
    });
    (page.codeBoxes || []).forEach((c) => {
      const input = ov.querySelector('.code-box[data-id="' + c.id + '"] .code-input');
      if (input) c.code = input.value;
    });
  }
  /* ---- 1.7 Issues 5-6: insert at the visible view, move objects
     across pages ----
     The floating insert bar, clipboard image paste, Finder
     drag-drop and object cut/paste all aim at a *target*
     {idx, x, y}: the page and page-coordinate point currently in
     the viewport (or under the drop pointer). Objects (text, code,
     image, sticker) drag as a body-level ghost with stage
     autoscroll near the viewport edge, and land on whichever page
     is under the pointer — data only moves on drop, so a cancelled
     drag or a sheet recycled mid-drag can never strand an object
     between pages. Pure placement/move maths: object-transfer.js. */
  function syncFloatingInsertBar() {
    const bar = $('floating-insert');
    if (!bar) return;
    const show = state.view === 'notebook' && !state.spread &&
      !!state.currentNb && !state.reading.on && !state.presenting;
    bar.classList.toggle('hidden', !show);
  }
  /* Page + point at the centre of what the user is looking at. In
     the column that is the viewport centre mapped through the
     column layout (not merely the active page's middle), so an
     insert lands where the eye is even mid-page. */
  function visibleInsertTarget() {
    if (!state.currentNb || !state.currentNb.pages.length) return null;
    if (state.spread || !column.layout || !window.PageGeometry) {
      const page = currentPage();
      return { idx: state.currentPageIdx, x: PAGE_W / 2,
        y: pageHOf(page) / 2 };
    }
    const stage = $('stage');
    const centreY = stage.scrollTop - columnTop() + stage.clientHeight / 2;
    const under = window.PageGeometry.pageUnderPoint(column.layout, centreY);
    if (!under) {
      const page = currentPage();
      return { idx: state.currentPageIdx, x: PAGE_W / 2,
        y: pageHOf(page) / 2 };
    }
    return { idx: under.idx, x: PAGE_W / 2, y: under.pageY };
  }
  function normalizeInsertTarget(target) {
    if (target && state.currentNb &&
        state.currentNb.pages[target.idx] &&
        isFinite(target.x) && isFinite(target.y)) {
      return { idx: target.idx, x: target.x, y: target.y };
    }
    return visibleInsertTarget();
  }
  /* Page + point under a client-space pointer (drop point, drag
     pointer). Column: x from the column's left edge, y through the
     layout (a pointer in the gap between pages clamps to the nearer
     page edge). Spread: the nearer of the two sheets. */
  function targetFromClientPoint(clientX, clientY) {
    if (!state.currentNb || !state.currentNb.pages.length) return null;
    if (!state.spread && column.layout && window.PageGeometry) {
      const colRect = columnEl().getBoundingClientRect();
      const under = window.PageGeometry.pageUnderPoint(
        column.layout, clientY - colRect.top);
      if (under) {
        return { idx: under.idx,
          x: (clientX - colRect.left) / state.zoom, y: under.pageY };
      }
    }
    let best = null;
    visiblePages().forEach(({ idx, slot }) => {
      const rect = slotEls(slot).wrap.getBoundingClientRect();
      const dx = clientX < rect.left ? rect.left - clientX
        : clientX > rect.right ? clientX - rect.right : 0;
      const dy = clientY < rect.top ? rect.top - clientY
        : clientY > rect.bottom ? clientY - rect.bottom : 0;
      const dist = dx * dx + dy * dy;
      if (!best || dist < best.dist) {
        best = { dist, idx,
          x: (clientX - rect.left) / state.zoom,
          y: (clientY - rect.top) / state.zoom };
      }
    });
    return best ? { idx: best.idx, x: best.x, y: best.y } : visibleInsertTarget();
  }
  /* Centre an object on a target point, clamped fully onto the
     target page (aspect locked for image/sticker). */
  function placementAtTarget(kind, obj, target, page) {
    if (window.ObjectTransfer) {
      return window.ObjectTransfer.centeredPlacement(
        kind, obj, target.x, target.y, PAGE_W, pageHOf(page));
    }
    return { x: Math.max(0, Math.min(PAGE_W - (obj.w || 300),
        target.x - (obj.w || 300) / 2)),
      y: Math.max(0, Math.min(pageHOf(page) - 40, target.y - 40)) };
  }
  function objectKindLabel(kind) {
    return window.ObjectTransfer && window.ObjectTransfer.KINDS[kind]
      ? window.ObjectTransfer.KINDS[kind].label : 'Object';
  }
  function clearSelectedObject() {
    if (!state.selectedObject) return;
    state.selectedObject = null;
    document.querySelectorAll('.img-box.selected,.sticker-box.selected')
      .forEach((b) => b.classList.remove('selected'));
  }
  function selectObject(kind, obj, page, slot) {
    if (state.selectedText) deselectTextBox();
    if (state.selectedCode) deselectCodeBox();
    clearSelectedObject();
    const idx = state.currentNb ? state.currentNb.pages.indexOf(page) : -1;
    if (idx >= 0 && idx !== state.currentPageIdx) setActivePage(idx);
    if (idx >= 0) slot = mountedSlotForIdx(idx);
    state.selectedObject = { kind, obj, page, slot };
    const overlay = slot ? slotEls(slot).overlay : null;
    const box = overlay
      ? overlay.querySelector('[data-id="' + obj.id + '"]') : null;
    if (box) box.classList.add('selected');
  }
  function selectTransferredObject(kind, obj, page, slot, focus) {
    if (kind === 'text') {
      clearSelectedObject();
      selectTextBox(obj, page, slot);
      if (focus) {
        state.textEditing = true;
        const { box, content } = selectedTextEls();
        if (box) box.classList.add('editing');
        if (content) focusEditorNoScroll(content);
        syncTextFormatBar();
      }
    } else if (kind === 'code') {
      clearSelectedObject();
      selectCodeBox(obj, page, slot);
      if (focus) {
        const { input } = selectedCodeEls();
        if (input) focusEditorNoScroll(input);
      }
    } else {
      selectObject(kind, obj, page, slot);
    }
  }
  function currentSelectedObject() {
    if (state.selectedText) {
      return { kind: 'text', obj: state.selectedText.t,
        page: state.selectedText.page, slot: state.selectedText.slot };
    }
    if (state.selectedCode) {
      return { kind: 'code', obj: state.selectedCode.c,
        page: state.selectedCode.page, slot: state.selectedCode.slot };
    }
    return state.selectedObject;
  }
  /* Claim the system clipboard for the internal object clipboard
     with a marker string. That is what lets paste tell "the object
     I cut" apart from a newer external copy: if the clipboard no
     longer holds the marker, the external content (image or text)
     wins and the stale object clipboard is dropped. */
  function claimObjectClipboard(clip) {
    const marker = 'CozyInk object:' + clip.markerId;
    const write = window.macNotes && window.macNotes.share &&
        window.macNotes.share.copyText
      ? window.macNotes.share.copyText(marker)
      : (navigator.clipboard && navigator.clipboard.writeText
        ? navigator.clipboard.writeText(marker) : null);
    if (write && write.then) {
      write.then(() => {
        if (state.objectClipboard === clip) clip.markerClaimed = true;
      }).catch(() => { /* unclaimed: keydown paste still works */ });
    }
  }
  function setObjectClipboard(snapshot) {
    snapshot.markerId = crypto.randomUUID();
    snapshot.markerClaimed = false;
    state.objectClipboard = snapshot;
    if (snapshot.kind === 'text') {
      state.textClipboard = Object.assign({}, snapshot.object);
    }
    claimObjectClipboard(snapshot);
    return snapshot;
  }
  /* Cmd+X / Cmd+C on the selected object (any kind). Cut removes
     it as one undoable step tagged with a transaction id, so the
     matching paste can later link both pages into one undo. */
  function copyOrCutSelectedObject(mode) {
    const sel = currentSelectedObject();
    if (!sel || state.view !== 'notebook' || !window.ObjectTransfer) {
      return false;
    }
    const { kind, obj, page, slot } = sel;
    const idx = state.currentNb.pages.indexOf(page);
    if (idx < 0) return false;
    collectOverlayIntoPage(page, slot); // sync in-progress typing
    const snapshot = window.ObjectTransfer.clipboardSnapshot(
      kind, obj, mode, { idx, pageId: page.id });
    if (!snapshot) return false;
    if (mode === 'cut') {
      seedPageHistory(page, slot); // pre-cut state, before removal
      window.ObjectTransfer.removeObject(page, kind, obj.id);
      if (kind === 'text') {
        state.selectedText = null; state.textEditing = false;
        syncTextFormatBar();
      } else if (kind === 'code') {
        state.selectedCode = null;
        syncCodeFormatBar(); syncTextFormatBar();
      } else {
        clearSelectedObject();
      }
      renderOverlay(page);
      const meta = crossPageMeta('cut', kind, obj.id, page, page);
      snapshot.txId = meta.txId;
      commitPageHistory(page, slot, { meta });
      markDirty(idx);
      refreshThumb(idx);
    }
    setObjectClipboard(snapshot);
    toast(objectKindLabel(kind) + (mode === 'cut' ? ' cut' : ' copied') +
      ' — paste it on any page with ' +
      (window.macNotes && window.macNotes.platform === 'win32'
        ? 'Ctrl+V' : 'Cmd+V'));
    return true;
  }
  /* Cmd+V: paste the cut/copied object centred on the current
     visible page/position. A cut+paste pair links into one
     cross-page undo transaction; repeat pastes cascade as copies. */
  function pasteObjectClipboard(target) {
    const clip = state.objectClipboard;
    if (!clip || state.view !== 'notebook' || !window.ObjectTransfer) {
      return null;
    }
    target = normalizeInsertTarget(target);
    if (!target) return null;
    const page = state.currentNb.pages[target.idx];
    const cascade = (clip.pasteCount || 0) * 18;
    // Link to the cut only while the source page's newest history
    // step is still that cut; a newer edit there keeps the two
    // steps separate instead of reverting the edit on undo.
    let meta = null;
    let sourceEntry = null;
    if (clip.mode === 'cut' && clip.txId && clip.sourcePageId) {
      const sourcePage = state.currentNb.pages
        .find((pg) => pg.id === clip.sourcePageId);
      if (sourcePage && sourcePage !== page) {
        sourceEntry = historyEntryForPage(sourcePage);
        const cutMeta = sourceEntry && sourceEntry.hist
          ? sourceEntry.hist.currentMeta() : null;
        if (cutMeta && cutMeta.txId === clip.txId) {
          meta = Object.assign({}, cutMeta, {
            phase: 'cut-paste',
            pageIds: [sourcePage.id, page.id],
            toPageId: page.id,
          });
        } else {
          sourceEntry = null;
        }
      }
    }
    // Cut undone (or otherwise no longer current): the source
    // object exists again, so this paste is a copy — fresh id,
    // never a duplicate of the restored original.
    if (clip.mode === 'cut' && !meta) {
      const sourcePage = clip.sourcePageId
        ? state.currentNb.pages.find((pg) => pg.id === clip.sourcePageId)
        : null;
      const restored = sourcePage && window.ObjectTransfer.findObject(
        sourcePage, clip.kind, clip.object.id);
      const cutCurrent = sourcePage && !restored &&
        clip.txId && (() => {
          const e = historyEntryForPage(sourcePage);
          const m = e && e.hist ? e.hist.currentMeta() : null;
          return m && m.txId === clip.txId;
        })();
      if (!cutCurrent) { clip.mode = 'copy'; clip.txId = null; }
    }
    seedPageHistory(page); // pre-paste state
    const obj = window.ObjectTransfer.pasteSnapshot(page, clip,
      target.x + cascade, target.y + cascade,
      crypto.randomUUID(), PAGE_W, pageHOf(page),
      state.currentNb.pages);
    if (!obj) return null;
    setActivePage(target.idx);
    setTool(clip.kind === 'text' ? 'text'
      : clip.kind === 'code' ? 'code' : 'image');
    renderOverlay(page);
    const slot = mountedSlotForIdx(target.idx);
    if (slot) selectTransferredObject(clip.kind, obj, page, slot, true);
    commitPageHistory(page, slot || undefined,
      meta ? { meta } : undefined);
    if (meta && sourceEntry) {
      sourceEntry.hist.setCurrentMeta(meta);
      markDirty(sourceEntry.idx);
      refreshThumb(sourceEntry.idx);
    }
    markDirty(target.idx);
    refreshThumb(target.idx);
    clip.pasteCount = (clip.pasteCount || 0) + 1;
    clip.mode = 'copy'; // further pastes are copies, not the move
    clip.txId = null;
    clip.object = window.ObjectTransfer.cloneObject(obj);
    if (clip.kind === 'text') {
      state.textClipboard = Object.assign({}, obj);
    }
    toast(objectKindLabel(clip.kind) + ' pasted on page ' +
      (target.idx + 1));
    return obj;
  }
  /* Insert a text/code box at a target. anchor 'point' treats the
     target as the top-left (page click); otherwise the box is
     centred on the target (floating bar / paste position). */
  function insertTextBoxAt(target, opts) {
    opts = opts || {};
    target = normalizeInsertTarget(target);
    if (!target) return null;
    const page = state.currentNb.pages[target.idx];
    if (state.selectedText) deselectTextBox();
    if (state.selectedCode) deselectCodeBox();
    clearSelectedObject();
    setTool('text');
    const w = Math.round(Math.min(opts.width || 300, PAGE_W - 16));
    const provisional = { w, text: '', fontSize: 17, lineSpacing: 1.45 };
    const at = window.ObjectTransfer
      ? window.ObjectTransfer.clampPlacement('text', provisional,
          opts.anchor === 'point' ? target.x : target.x - w / 2,
          opts.anchor === 'point' ? target.y : target.y - 24,
          PAGE_W, pageHOf(page))
      : { x: Math.max(8, target.x - w / 2), y: Math.max(8, target.y - 24) };
    page.texts = page.texts || [];
    const t = window.MacNotesTextBox
      ? window.MacNotesTextBox.defaults(at.x, at.y, state.color, pageHOf(page))
      : { x: at.x, y: at.y, w, text: '', fontSize: 17, color: state.color };
    t.id = crypto.randomUUID();
    t.w = w;
    page.texts.push(t);
    setActivePage(target.idx);
    renderOverlay(page);
    const sh = sheetForIdx(target.idx);
    const slot = sh ? sh.key : slotOfIdx(target.idx);
    state.textEditing = true;
    selectTextBox(t, page, slot);
    const { content } = selectedTextEls();
    if (content) focusEditorNoScroll(content);
    commitPageHistory(page, slot);
    markDirty(target.idx);
    return t;
  }
  function insertCodeBoxAt(target, opts) {
    opts = opts || {};
    target = normalizeInsertTarget(target);
    if (!target) return null;
    const page = state.currentNb.pages[target.idx];
    if (state.selectedText) deselectTextBox();
    if (state.selectedCode) deselectCodeBox();
    clearSelectedObject();
    setTool('code');
    const w = Math.round(Math.min(opts.width || 440, PAGE_W - 16));
    const provisional = { w, code: '', fontSize: 13 };
    const at = window.ObjectTransfer
      ? window.ObjectTransfer.clampPlacement('code', provisional,
          opts.anchor === 'point' ? target.x : target.x - w / 2,
          opts.anchor === 'point' ? target.y : target.y - 50,
          PAGE_W, pageHOf(page))
      : { x: Math.max(8, target.x - w / 2), y: Math.max(8, target.y - 50) };
    page.codeBoxes = page.codeBoxes || [];
    const c = window.MacNotesCodeBox
      ? window.MacNotesCodeBox.defaults(at.x, at.y, pageHOf(page))
      : { x: at.x, y: at.y, w, code: '', language: 'cpp', fontSize: 13 };
    c.id = crypto.randomUUID();
    c.w = w;
    page.codeBoxes.push(c);
    setActivePage(target.idx);
    renderOverlay(page);
    const sh = sheetForIdx(target.idx);
    const slot = sh ? sh.key : slotOfIdx(target.idx);
    selectCodeBox(c, page, slot);
    const { input } = selectedCodeEls();
    if (input) focusEditorNoScroll(input);
    commitPageHistory(page, slot);
    markDirty(target.idx);
    return c;
  }
  /* Floating insert bar: every button inserts at the page/position
     in view right now (captured before any dialog opens, so
     scrolling behind a picker cannot retarget the insert). */
  function wireFloatingInsert() {
    const bar = $('floating-insert');
    if (!bar) return;
    bar.addEventListener('pointerdown', (e) => {
      if (e.target.closest('button')) e.preventDefault();
    });
    $('float-insert-text').onclick = () =>
      insertTextBoxAt(visibleInsertTarget());
    $('float-insert-code').onclick = () =>
      insertCodeBoxAt(visibleInsertTarget());
    $('float-insert-image').onclick = async () => {
      const target = visibleInsertTarget();
      setTool('image');
      const res = await window.macNotes.dialog.openImage();
      if (res && !res.canceled) {
        await insertImageOnPage(res.name, res.dataBase64, target);
      }
    };
    $('float-insert-sticker').onclick = () =>
      stickerModal(visibleInsertTarget());
    syncFloatingInsertBar();
  }
  /* Drag one overlay object, across pages if the pointer crosses
     into another page. The stage autoscrolls while the pointer is
     held near its top/bottom (or side) edge, so a page several
     screens away is reachable in one drag. Data moves only on
     drop; Escape / pointercancel / dropping outside the stage
     cancels and leaves both pages untouched. */
  function startObjectDrag(e, kind, obj, page, slot, boxEl, opts) {
    opts = opts || {};
    if (!window.ObjectTransfer || !state.currentNb) return false;
    if (e.pointerType === 'mouse' && e.button !== 0) return false;
    if (penHoverDown(e)) return false;
    e.preventDefault();
    e.stopPropagation();
    const sourceIdx = state.currentNb.pages.indexOf(page);
    if (sourceIdx < 0) return false;
    slot = mountedSlotForIdx(sourceIdx) || slot;
    collectOverlayIntoPage(page, slot);
    if (kind === 'image' || kind === 'sticker') {
      selectObject(kind, obj, page, slot);
    }
    // Grab offset from page geometry + obj.x/y, NOT the box's
    // bounding rect: a rotated sticker's rect is its rotated
    // bounding box, so rect-derived offsets/size make it jump.
    const wrapRect = slotEls(slot).wrap.getBoundingClientRect();
    const grabDX = (e.clientX - wrapRect.left) / state.zoom - (obj.x || 0);
    const grabDY = (e.clientY - wrapRect.top) / state.zoom - (obj.y || 0);
    const ghostW = obj.w || boxEl.offsetWidth;
    const ghostH = obj.h || boxEl.offsetHeight;
    const ghost = boxEl.cloneNode(true);
    ghost.classList.remove('selected', 'editing');
    ghost.classList.add('object-drag-ghost');
    ghost.style.width = ghostW + 'px';
    ghost.style.height = ghostH + 'px';
    ghost.style.margin = '0';
    // Match the source box: stickers rotate about their centre.
    // Origin centre + scale/rotate keeps the ghost centred on the
    // grabbed point exactly where the original sits.
    ghost.style.transformOrigin = 'center';
    const rotate = kind === 'sticker' && obj.rotation
      ? ' rotate(' + obj.rotation + 'deg)' : '';
    ghost.style.transform = 'scale(' + state.zoom + ')' + rotate;
    ghost.style.display = 'none'; // shown once the drag threshold passes
    const ghostInput = ghost.querySelector('.code-input');
    const liveInput = boxEl.querySelector('.code-input');
    if (ghostInput && liveInput) ghostInput.value = liveInput.value;
    document.body.appendChild(ghost);
    try { boxEl.setPointerCapture(e.pointerId); } catch (err) { /* noop */ }
    state.objectDragging = { kind, id: obj.id, sourceIdx };
    const stage = $('stage');
    const startPt = { x: e.clientX, y: e.clientY };
    let moved = false; // past the drag threshold: a real drag
    let last = { x: e.clientX, y: e.clientY };
    let finished = false;
    let raf = 0;
    const clearHighlight = () => {
      document.querySelectorAll('.object-drop-target')
        .forEach((n) => n.classList.remove('object-drop-target'));
    };
    const update = (clientX, clientY) => {
      last = { x: clientX, y: clientY };
      if (!moved) {
        if (!window.ObjectTransfer.isDragMoved(
            clientX - startPt.x, clientY - startPt.y)) return null;
        moved = true;
        ghost.style.display = '';
        boxEl.classList.add('object-drag-source');
      }
      const at = window.ObjectTransfer.ghostPlacement(
        ghostW, ghostH, clientX, clientY, grabDX, grabDY, state.zoom);
      ghost.style.left = at.left + 'px';
      ghost.style.top = at.top + 'px';
      const target = targetFromClientPoint(clientX, clientY);
      clearHighlight();
      if (target && target.idx !== sourceIdx) {
        const sh = sheetForIdx(target.idx);
        if (sh) sh.wrap.classList.add('object-drop-target');
      }
      return target;
    };
    const autoscroll = () => {
      if (finished) return;
      if (!moved) { raf = requestAnimationFrame(autoscroll); return; }
      const r = stage.getBoundingClientRect();
      const vy = window.ObjectTransfer.autoscrollVelocity(
        last.y, r.top, r.bottom);
      const vx = window.ObjectTransfer.autoscrollVelocityX(
        last.x, r.left, r.right);
      if (vy) stage.scrollTop += vy;
      if (vx) stage.scrollLeft += vx;
      if (vy || vx) update(last.x, last.y);
      raf = requestAnimationFrame(autoscroll);
    };
    const finish = (commitDrop) => {
      if (finished) return;
      finished = true;
      cancelAnimationFrame(raf);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', cancel);
      window.removeEventListener('keydown', keydown, true);
      ghost.remove();
      boxEl.classList.remove('object-drag-source');
      state.objectDragging = null;
      clearHighlight();
      if (opts.onFinish) opts.onFinish();
      // No-move click (or cancel): selection only — no fit/clamp,
      // no reposition, no history commit, object untouched.
      if (!commitDrop || !moved) return;
      const r = stage.getBoundingClientRect();
      if (last.x < r.left || last.x > r.right ||
          last.y < r.top || last.y > r.bottom) return; // dropped outside
      const target = targetFromClientPoint(last.x, last.y);
      if (!target) return;
      const sourcePage = state.currentNb.pages[sourceIdx];
      const targetPage = state.currentNb.pages[target.idx];
      if (!sourcePage || !targetPage) return;
      // Seed both histories and sync mounted overlays BEFORE the
      // move, so each page's undo step starts from its true state.
      seedPageHistory(sourcePage);
      if (target.idx !== sourceIdx) seedPageHistory(targetPage);
      const heights = state.currentNb.pages.map((pg) => pageHOf(pg));
      const result = window.ObjectTransfer.moveObject(
        state.currentNb.pages, sourceIdx, target.idx, kind, obj.id,
        target.x - grabDX, target.y - grabDY, PAGE_W, heights);
      if (!result || !result.changed) return; // no-op drop: untouched
      renderOverlay(sourcePage);
      if (target.idx !== sourceIdx) renderOverlay(targetPage);
      setActivePage(target.idx);
      const targetSlot = mountedSlotForIdx(target.idx);
      if (targetSlot) {
        selectTransferredObject(kind, result.object, targetPage,
          targetSlot, false);
      }
      if (target.idx !== sourceIdx) {
        const meta = crossPageMeta('move', kind, obj.id,
          sourcePage, targetPage);
        commitCrossPageHistory([
          { page: sourcePage, slot: mountedSlotForIdx(sourceIdx) || undefined },
          { page: targetPage, slot: targetSlot || undefined },
        ], meta);
        markDirty(sourceIdx);
        markDirty(target.idx);
        refreshThumb(sourceIdx);
        refreshThumb(target.idx);
        toast(objectKindLabel(kind) + ' moved to page ' +
          (target.idx + 1));
      } else {
        commitPageHistory(sourcePage, targetSlot || undefined);
        markDirty(sourceIdx);
        refreshThumb(sourceIdx);
      }
    };
    const move = (ev) => { ev.preventDefault(); update(ev.clientX, ev.clientY); };
    const up = (ev) => { update(ev.clientX, ev.clientY); finish(true); };
    const cancel = () => finish(false);
    const keydown = (ev) => {
      if (ev.key === 'Escape') { ev.preventDefault(); finish(false); }
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', cancel);
    window.addEventListener('keydown', keydown, true);
    update(e.clientX, e.clientY);
    raf = requestAnimationFrame(autoscroll);
    return true;
  }

  /* ---- text boxes: selection + zoom-row formatting cluster ---- */
  function tbNormalize(t, page) {
    return window.MacNotesTextBox
      ? window.MacNotesTextBox.normalize(t, pageHOf(page || currentPage())) : t;
  }
  function applyTextStyle(content, t) {
    tbNormalize(t);
    content.style.fontFamily = window.MacNotesTextBox
      ? window.MacNotesTextBox.fontOf(t.font).family : '';
    content.style.fontSize = t.fontSize + 'px';
    content.style.color = t.color;
    content.style.textAlign = t.align;
    content.style.lineHeight = String(t.lineSpacing);
    content.style.letterSpacing = t.letterSpacing ? t.letterSpacing + 'px' : '';
  }
  function selectedTextEls() {
    const sel = state.selectedText;
    if (!sel) return {};
    const box = slotEls(sel.slot).overlay
      .querySelector('.text-box[data-id="' + sel.t.id + '"]');
    return { box, content: box ? box.querySelector('.text-content') : null };
  }
  /* Palette reflects the selected text colour while a box is
     selected, and the pen colour otherwise. */
  function syncSwatches(color) {
    const colors = $('color-swatches');
    if (!colors) return;
    colors.querySelectorAll('.swatch').forEach((x) =>
      x.classList.toggle('active',
        x.title.toLowerCase() === String(color).toLowerCase()));
    const custom = colors.querySelector('.swatch-input');
    if (custom && /^#[0-9a-f]{6}$/i.test(String(color))) custom.value = color;
  }
  function syncTextFormatBar() {
    const sel = state.selectedText;
    // Frame + format bar only while typing/editing (1.5 Issue 6):
    // a merely-selected (blurred) box shows neither.
    const editing = !!sel && state.textEditing;
    const group = $('text-format-group'), middle = $('page-tools-group');
    if (group) group.classList.toggle('hidden', !editing);
    if (middle) middle.classList.toggle('hidden', editing || !!state.selectedCode);
    if (!sel) { closeTextSpacing(); syncSwatches(state.color); return; }
    const t = tbNormalize(sel.t);
    const fontSel = $('text-font-select');
    if (fontSel) {
      fontSel.value = t.font;
      fontSel.style.fontFamily = window.MacNotesTextBox
        ? window.MacNotesTextBox.fontOf(t.font).family : '';
    }
    $('text-size-label').textContent = t.fontSize;
    $('text-size-range').value = t.fontSize;
    document.querySelectorAll('.text-align-btn').forEach((b) =>
      b.classList.toggle('active', b.dataset.align === t.align));
    $('text-line-range').value = t.lineSpacing;
    $('text-line-label').textContent = t.lineSpacing.toFixed(2);
    $('text-letter-range').value = t.letterSpacing;
    $('text-letter-label').textContent =
      (Math.round(t.letterSpacing * 10) / 10).toString();
    syncSwatches(t.color);
  }
  function closeTextSpacing() {
    const pop = $('text-spacing-popover'), btn = $('text-spacing-btn');
    if (pop) pop.classList.add('hidden');
    if (btn) { btn.classList.remove('active'); btn.setAttribute('aria-expanded', 'false'); }
  }
  function selectTextBox(t, page, slot) {
    clearSelectedObject();
    if (state.selectedCode) deselectCodeBox();
    if (state.selectedText && state.selectedText.t !== t) deselectTextBox();
    const idx = state.currentNb ? state.currentNb.pages.indexOf(page) : -1;
    if (idx >= 0 && idx !== state.currentPageIdx) setActivePage(idx);
    state.selectedText = { t, page, slot };
    document.querySelectorAll('.text-box.selected')
      .forEach((b) => b.classList.remove('selected', 'editing'));
    const { box, content } = selectedTextEls();
    if (box) {
      box.classList.add('selected');
      if (state.textEditing) box.classList.add('editing');
    }
    // Deselecting an empty box re-renders the overlay, replacing the
    // element that was just clicked — restore focus so typing works,
    // without scrolling the page to it (1.5 Issue 6).
    if (content && document.activeElement === document.body) {
      focusEditorNoScroll(content);
    }
    syncTextFormatBar();
  }
  function deselectTextBox() {
    const sel = state.selectedText;
    if (!sel) { state.textEditing = false; syncTextFormatBar(); return; }
    state.selectedText = null;
    state.textEditing = false;
    document.querySelectorAll('.text-box.selected')
      .forEach((b) => b.classList.remove('selected', 'editing'));
    // An empty box left behind (clicked, never typed in) is removed
    // rather than persisted as an invisible box.
    const box = slotEls(sel.slot).overlay
      .querySelector('.text-box[data-id="' + sel.t.id + '"] .text-content');
    if (box) sel.t.text = box.innerText;
    if (!String(sel.t.text || '').trim() &&
        (sel.page.texts || []).some((x) => x.id === sel.t.id)) {
      sel.page.texts = sel.page.texts.filter((x) => x.id !== sel.t.id);
      renderOverlay(sel.page, sel.slot);
      commitPageHistory(sel.page, sel.slot);
      markDirty();
    }
    syncTextFormatBar();
  }
  function updateSelectedText(patch, coalesceKey) {
    const sel = state.selectedText;
    if (!sel) return;
    patch(sel.t);
    tbNormalize(sel.t);
    const { content } = selectedTextEls();
    if (content) applyTextStyle(content, sel.t);
    syncTextFormatBar();
    commitPageHistory(sel.page, sel.slot,
      coalesceKey ? { coalesceKey: coalesceKey + ':' + sel.t.id } : undefined);
    markDirty();
  }
  /* ---- duplicate / copy / paste text boxes (1.1) ---- */
  function cloneTextBox(src) {
    // Sync any in-progress typing first, so the copy matches the page.
    const sel = state.selectedText;
    if (sel && sel.t === src) {
      const { content } = selectedTextEls();
      if (content) src.text = content.innerText;
    }
    if (window.MacNotesTextBox && window.MacNotesTextBox.duplicateBox) {
      return window.MacNotesTextBox.duplicateBox(src, crypto.randomUUID(), 16, 16, pageHOf(currentPage()));
    }
    const t = tbNormalize(Object.assign({}, src, { id: crypto.randomUUID() }));
    t.x = Math.max(0, Math.min(PAGE_W - t.w, t.x + 16));
    t.y = Math.max(0, Math.min(pageHOf(currentPage()) - 40, t.y + 16));
    return t;
  }
  function placeTextBoxCopy(copy, page, slot) {
    page.texts = page.texts || [];
    page.texts.push(copy);
    renderOverlay(page, slot);
    state.textEditing = true;
    selectTextBox(copy, page, slot);
    // Selected immediately for editing: focus the new box even though
    // focus was in the source box / on the Duplicate button.
    const { content } = selectedTextEls();
    if (content) focusEditorNoScroll(content);
    commitPageHistory(page, slot);
    markDirty();
    return copy;
  }
  function duplicateSelectedText() {
    const sel = state.selectedText;
    if (!sel || state.view !== 'notebook') return null;
    return placeTextBoxCopy(cloneTextBox(sel.t), sel.page, sel.slot);
  }
  function copySelectedText() {
    if (!state.selectedText) return false;
    return copyOrCutSelectedObject('copy');
  }
  function pasteTextBox() {
    if (state.objectClipboard) {
      return pasteObjectClipboard(visibleInsertTarget());
    }
    const page = currentPage();
    if (!page || !state.textClipboard || state.view !== 'notebook') return null;
    const copy = cloneTextBox(state.textClipboard);
    // Cascade repeated pastes instead of stacking them in one spot.
    state.textClipboard = Object.assign({}, copy);
    return placeTextBoxCopy(copy, page, slotOfIdx(state.currentPageIdx));
  }
  /* True while the caret is in editable text (a text box being typed
     in, an input/textarea/select, any contentEditable) — Cmd+C/Cmd+V
     must keep doing normal text copy/paste there. */
  function focusInEditableText(e) {
    const nodes = [e && e.target, document.activeElement];
    return nodes.some((n) => n && n.closest &&
      (n.isContentEditable ||
        n.closest('input,textarea,select,[contenteditable="true"],[contenteditable=""]')));
  }
  function wireTextFormat() {
    const fontSel = $('text-font-select');
    if (fontSel && window.MacNotesTextBox) {
      window.MacNotesTextBox.FONTS.forEach((f) => {
        const opt = el('option', null, f.label);
        opt.value = f.id; opt.style.fontFamily = f.family;
        fontSel.appendChild(opt);
      });
      fontSel.onchange = () => {
        updateSelectedText((t) => { t.font = fontSel.value; });
        const { content } = selectedTextEls();
        if (content) focusEditorNoScroll(content);
      };
    }
    const stepSize = (d) => updateSelectedText((t) => { t.fontSize += d; });
    $('text-size-down').onclick = () => stepSize(-1);
    $('text-size-up').onclick = () => stepSize(1);
    $('text-size-range').oninput = (e) =>
      updateSelectedText((t) => { t.fontSize = parseInt(e.target.value, 10); },
        'text-size');
    document.querySelectorAll('.text-align-btn').forEach((b) => {
      b.onclick = () => updateSelectedText((t) => { t.align = b.dataset.align; });
    });
    $('text-spacing-btn').onclick = () => {
      const pop = $('text-spacing-popover');
      const open = pop.classList.contains('hidden');
      pop.classList.toggle('hidden', !open);
      $('text-spacing-btn').classList.toggle('active', open);
      $('text-spacing-btn').setAttribute('aria-expanded', String(open));
    };
    $('text-line-range').oninput = (e) =>
      updateSelectedText((t) => { t.lineSpacing = parseFloat(e.target.value); },
        'text-line-spacing');
    $('text-letter-range').oninput = (e) =>
      updateSelectedText((t) => { t.letterSpacing = parseFloat(e.target.value); },
        'text-letter-spacing');
    ['text-size-range', 'text-line-range', 'text-letter-range'].forEach((id) => {
      $(id).addEventListener('change', () => {
        const { content } = selectedTextEls();
        if (content) focusEditorNoScroll(content);
      });
    });
    $('text-duplicate-btn').onclick = () => duplicateSelectedText();
    // Buttons must not steal the caret from the text being edited.
    $('text-format-group').addEventListener('pointerdown', (e) => {
      if (e.target.closest('button')) e.preventDefault();
    });
    document.addEventListener('pointerdown', (e) => {
      if (!state.selectedText || state.view !== 'notebook') return;
      if (!e.target.closest('#text-format-group')) closeTextSpacing();
      if (e.target.closest('#text-format-group,#color-swatches,' +
          '#page-zoom-group,#tool-buttons,#floating-insert,.text-box,#stage')) return;
      deselectTextBox();
    });
    document.addEventListener('keydown', (e) => {
      if (state.view !== 'notebook' || $('modal-root').children.length) return;
      const mod = e.metaKey || e.ctrlKey;
      const key = String(e.key || '').toLowerCase();
      if (mod && !e.altKey && !e.shiftKey && key === 'd' && state.selectedText) {
        // Duplicate works while typing in the box too (no text conflict).
        e.preventDefault();
        duplicateSelectedText();
        return;
      }
      if (mod && !e.altKey && !e.shiftKey &&
          (key === 'x' || key === 'c' || key === 'v') &&
          !focusInEditableText(e)) {
        // Object-level cut/copy/paste (text, code, image, sticker)
        // only outside editable text, so normal text cut/copy/paste
        // inside a box or field is never hijacked. Paste lands
        // centred on the current visible page/position. When the
        // object clipboard claimed the system clipboard with its
        // marker, the paste *event* decides instead (a newer
        // external image/text copy must win), so keydown only
        // handles paste for an unclaimed clipboard.
        if (key === 'x' && copyOrCutSelectedObject('cut')) {
          e.preventDefault();
        } else if (key === 'c' && copyOrCutSelectedObject('copy')) {
          e.preventDefault();
        } else if (key === 'v' && state.objectClipboard &&
            !state.objectClipboard.markerClaimed &&
            pasteObjectClipboard(visibleInsertTarget())) {
          e.preventDefault();
        } else if (key === 'v' && !state.objectClipboard &&
            state.textClipboard && pasteTextBox()) {
          e.preventDefault();
        }
        return;
      }
      if (e.key === 'Escape' && state.selectedObject &&
          !state.selectedText) { clearSelectedObject(); return; }
      if (e.key !== 'Escape' || !state.selectedText) return;
      if (!$('text-spacing-popover').classList.contains('hidden')) { closeTextSpacing(); return; }
      const { content } = selectedTextEls();
      deselectTextBox();
      if (content) content.blur();
    });
  }
  function makeTextBox(t, page, slot) {
    tbNormalize(t, page);
    const box = el('div', 'text-box');
    box.style.left = t.x + 'px'; box.style.top = t.y + 'px'; box.style.width = t.w + 'px';
    box.dataset.id = t.id;
    if (state.selectedText && state.selectedText.t === t) {
      box.classList.add('selected');
      if (state.textEditing) box.classList.add('editing');
    }
    const content = el('div', 'text-content');
    content.contentEditable = 'true';
    applyTextStyle(content, t);
    content.innerText = t.text || '';
    // Click-to-edit must not jump/scroll the page (1.5 Issue 6):
    // remember the stage scroll, enter editing, then undo any
    // scroll-into-view the browser's focus default action performs.
    let clickScroll = null;
    content.addEventListener('pointerdown', () => {
      const stage = $('stage');
      clickScroll = { top: stage.scrollTop, left: stage.scrollLeft };
      state.textEditing = true;
      selectTextBox(t, page, slot);
      requestAnimationFrame(() => {
        if (!clickScroll) return;
        if (stage.scrollTop !== clickScroll.top) {
          stage.scrollTop = clickScroll.top;
        }
        if (stage.scrollLeft !== clickScroll.left) {
          stage.scrollLeft = clickScroll.left;
        }
      });
    });
    content.addEventListener('focus', () => {
      state.textEditing = true;
      if (!state.selectedText || state.selectedText.t !== t) {
        selectTextBox(t, page, slot);
      }
      box.classList.add('selected', 'editing');
      if (clickScroll) {
        const stage = $('stage');
        stage.scrollTop = clickScroll.top;
        stage.scrollLeft = clickScroll.left;
      }
      syncTextFormatBar();
    });
    content.addEventListener('blur', (e) => {
      // Focus moving into the format bar / palette / this box's own
      // handles is still editing; anything else ends the edit
      // session visually (frame + bar hide, selection is kept so
      // the palette still recolours this box).
      const next = e.relatedTarget;
      if (next && next.closest &&
          (next.closest('#text-format-group,#color-swatches') ||
           box.contains(next))) return;
      if (state.selectedText && state.selectedText.t === t) {
        state.textEditing = false;
        box.classList.remove('editing');
        syncTextFormatBar();
      }
    });
    content.addEventListener('input', () => {
      t.text = content.innerText;
      commitPageHistory(page, slot, { coalesceKey: 'text-type:' + t.id });
      markDirty();
    });
    content.addEventListener('paste', (e) => {
      // Plain text only, so pasted formatting never overrides the box font.
      e.preventDefault();
      const text = (e.clipboardData || window.clipboardData).getData('text/plain');
      document.execCommand('insertText', false, text);
    });
    box.appendChild(content);
    const drag = el('span', 'text-drag', '⠿');
    drag.title = 'Drag to move — drag to another page to move it there';
    drag.addEventListener('pointerdown', (e) => {
      selectTextBox(t, page, slot);
      // Focus out of the editor: the drag handle selects the BOX,
      // so Cmd+X/C after grabbing it act on the box, not its text.
      if (document.activeElement === content) content.blur();
      state.textEditing = true; // frame shows while dragging
      box.classList.add('editing');
      syncTextFormatBar();
      startObjectDrag(e, 'text', t, page, slot, box, {
        onFinish: () => {
          state.textEditing = false;
          box.classList.remove('editing');
          syncTextFormatBar();
        },
      });
    });
    box.appendChild(drag);
    const resize = el('span', 'text-resize', '⤡');
    resize.title = 'Drag to change width';
    resize.addEventListener('pointerdown', (e) => {
      e.preventDefault(); e.stopPropagation();
      if (document.activeElement === content) content.blur();
      state.textEditing = true; // frame shows while resizing
      selectTextBox(t, page, slot);
      const startX = e.clientX, ow = t.w;
      const minW = window.MacNotesTextBox ? window.MacNotesTextBox.WIDTH_MIN : 60;
      const move = (ev) => {
        t.w = Math.round(Math.max(minW,
          Math.min(PAGE_W - t.x, ow + (ev.clientX - startX) / state.zoom)));
        box.style.width = t.w + 'px';
      };
      const up = () => {
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', up);
        window.removeEventListener('pointercancel', up);
        state.textEditing = false;
        box.classList.remove('editing');
        syncTextFormatBar();
        commitPageHistory(page, slot);
        markDirty();
      };
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', up);
      window.addEventListener('pointercancel', up);
    });
    box.appendChild(resize);
    const del = el('button', 'box-del', '×');
    del.title = 'Delete text box';
    del.onclick = (e) => {
      e.stopPropagation();
      if (state.selectedText && state.selectedText.t === t) {
        state.selectedText = null; state.textEditing = false;
        syncTextFormatBar();
      }
      page.texts = page.texts.filter((x) => x.id !== t.id);
      renderOverlay(page, slot);
      commitPageHistory(page, slot);
      markDirty();
    };
    box.appendChild(del);
    return box;
  }
  /* ---- code boxes (1.1): selection + zoom-row cluster, mirroring
     the text box (icon-only drag handle, corner resize, cluster on
     the zoom row while selected, persisted per page) ---- */
  function cbNormalize(c, page) {
    return window.MacNotesCodeBox
      ? window.MacNotesCodeBox.normalize(c, pageHOf(page || currentPage())) : c;
  }
  function selectedCodeEls() {
    const sel = state.selectedCode;
    if (!sel) return {};
    const box = slotEls(sel.slot).overlay
      .querySelector('.code-box[data-id="' + sel.c.id + '"]');
    return { box, input: box ? box.querySelector('.code-input') : null };
  }
  function syncCodeFormatBar() {
    const sel = state.selectedCode;
    const group = $('code-format-group'), middle = $('page-tools-group');
    if (group) group.classList.toggle('hidden', !sel);
    if (middle) middle.classList.toggle('hidden',
      !!sel || (!!state.selectedText && state.textEditing));
    if (!sel) return;
    const c = cbNormalize(sel.c);
    const langSel = $('code-language-select');
    if (langSel) langSel.value = c.language;
    $('code-size-label').textContent = c.fontSize;
  }
  function selectCodeBox(c, page, slot) {
    clearSelectedObject();
    if (state.selectedText) deselectTextBox();
    if (state.selectedCode && state.selectedCode.c !== c) deselectCodeBox();
    const idx = state.currentNb ? state.currentNb.pages.indexOf(page) : -1;
    if (idx >= 0 && idx !== state.currentPageIdx) setActivePage(idx);
    state.selectedCode = { c, page, slot };
    document.querySelectorAll('.code-box.selected')
      .forEach((b) => b.classList.remove('selected'));
    const { box, input } = selectedCodeEls();
    if (box) box.classList.add('selected');
    if (input && document.activeElement === document.body) {
      focusEditorNoScroll(input);
    }
    syncCodeFormatBar();
  }
  function deselectCodeBox() {
    const sel = state.selectedCode;
    if (!sel) { syncCodeFormatBar(); return; }
    state.selectedCode = null;
    document.querySelectorAll('.code-box.selected')
      .forEach((b) => b.classList.remove('selected'));
    // An empty box left behind is removed, like an empty text box.
    const input = slotEls(sel.slot).overlay
      .querySelector('.code-box[data-id="' + sel.c.id + '"] .code-input');
    if (input) sel.c.code = input.value;
    if (!String(sel.c.code || '').trim() &&
        (sel.page.codeBoxes || []).some((x) => x.id === sel.c.id)) {
      sel.page.codeBoxes = sel.page.codeBoxes.filter((x) => x.id !== sel.c.id);
      renderOverlay(sel.page, sel.slot);
      commitPageHistory(sel.page, sel.slot);
      markDirty();
    }
    syncCodeFormatBar();
    syncTextFormatBar();
  }
  function updateSelectedCode(patch, coalesceKey) {
    const sel = state.selectedCode;
    if (!sel) return;
    patch(sel.c);
    cbNormalize(sel.c);
    renderOverlay(sel.page, sel.slot);
    const { box, input } = selectedCodeEls();
    if (box) box.classList.add('selected');
    if (input) focusEditorNoScroll(input);
    syncCodeFormatBar();
    commitPageHistory(sel.page, sel.slot,
      coalesceKey ? { coalesceKey: coalesceKey + ':' + sel.c.id } : undefined);
    markDirty();
  }
  function setCodeOutput(c, page, slot, kind, text, commit) {
    c.outputKind = kind;
    c.output = text || '';
    renderOverlay(page, slot);
    if (state.selectedCode && state.selectedCode.c === c) {
      const { box } = selectedCodeEls();
      if (box) box.classList.add('selected');
      syncCodeFormatBar();
    }
    // The transient "Running…" state is not an undo step; the
    // finished output is (one step per run).
    if (commit !== false) commitPageHistory(page, slot);
    markDirty();
    const toolbarRun = $('code-run-btn');
    if (toolbarRun) {
      toolbarRun.textContent = state.codeSession ? '■ Stop' : '▶ Run';
    }
  }
  /* Interactive run (1.7.1): the Output area is a small terminal.
     Program output streams in as printed (prompts included); when
     the program waits for input() / cin / Scanner / prompt(), the
     user types a line under the output and presses Enter. */
  function codeSessionEls(sess) {
    const box = document.querySelector(
      '.code-box[data-id="' + sess.c.id + '"]');
    return { box,
      body: box && box.querySelector('.code-output-body'),
      term: box && box.querySelector('.code-term-input') };
  }
  function paintCodeTranscript(sess) {
    const { body } = codeSessionEls(sess);
    if (body) {
      body.textContent = sess.transcript;
      body.scrollTop = body.scrollHeight;
    }
    sess.c.output = sess.transcript;
  }
  function appendCodeTranscript(sess, text) {
    sess.transcript += text;
    paintCodeTranscript(sess);
  }
  async function sendCodeInput(sess, line) {
    appendCodeTranscript(sess, line + '\n');
    sess.draft = '';
    try { await window.macNotes.code.input(sess.id, line + '\n'); } catch (e) { /* done */ }
    const { term } = codeSessionEls(sess);
    if (term) focusEditorNoScroll(term);
  }
  async function stopCodeSession() {
    const sess = state.codeSession;
    if (!sess) return;
    try { await window.macNotes.code.stop(sess.id); } catch (e) { /* done */ }
  }
  async function runSelectedCode() {
    const sel = state.selectedCode;
    if (!sel || !window.MacNotesCodeBox) return;
    if (state.codeSession) { stopCodeSession(); return; }
    const { c, page, slot } = sel;
    const { input } = selectedCodeEls();
    if (input) c.code = input.value;
    cbNormalize(c);
    if (c.language === 'html' || c.language === 'css') {
      setCodeOutput(c, page, slot,
        c.language === 'html' ? 'preview-html' : 'preview-css', '');
      return;
    }
    if (!window.macNotes || !window.macNotes.code ||
        !window.macNotes.code.start) {
      setCodeOutput(c, page, slot, 'error',
        'Running ' + window.MacNotesCodeBox.languageOf(c.language).label +
        ' needs the CozyInk app.');
      return;
    }
    const sess = { id: 'code-' + Date.now().toString(36) + '-' +
        Math.random().toString(36).slice(2, 8),
      c, page, slot, transcript: '', draft: '', finished: false };
    state.codeSession = sess;
    state.codeRunning = true;
    setCodeOutput(c, page, slot, 'ok', '', false);
    const finish = (res) => {
      if (sess.finished) return;
      sess.finished = true;
      state.codeSession = null;
      state.codeRunning = false;
      const text = sess.transcript.replace(/\n$/, '');
      const err = res && res.error && !res.stopped ? res.error : '';
      const stopped = res && res.stopped;
      const finalText = [text, stopped ? 'Stopped.' : err]
        .filter(Boolean).join('\n') ||
        (res && res.ok ? '(no output)' : 'Something went wrong.');
      setCodeOutput(c, page, slot,
        res && res.ok ? 'ok' : (stopped ? 'ok' : 'error'), finalText);
      const els = selectedCodeEls();
      if (els.input && state.selectedCode && state.selectedCode.c === c) {
        focusEditorNoScroll(els.input);
      }
    };
    sess.finish = finish;
    try {
      const started = await window.macNotes.code.start(
        { language: c.language, code: c.code, sessionId: sess.id },
        (event) => {
          if (!event || event.sessionId !== sess.id) return;
          if (event.type === 'output') appendCodeTranscript(sess, event.text);
          else if (event.type === 'done') finish(event.result);
        });
      if (!started || !started.ok) { finish(started); return; }
      const { term } = codeSessionEls(sess);
      if (term) focusEditorNoScroll(term);
    } catch (e) {
      finish({ ok: false, error: 'Could not run this ' +
        window.MacNotesCodeBox.languageOf(c.language).label +
        ' code. Check the language picker on the code box, then try again.' });
    }
  }
  async function copySelectedCode() {
    const sel = state.selectedCode;
    if (!sel) return;
    const { input } = selectedCodeEls();
    if (input) sel.c.code = input.value;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(sel.c.code);
      } else if (window.macNotes && window.macNotes.share) {
        await window.macNotes.share.copyText(sel.c.code);
      }
      toast('Code copied');
    } catch (e) {
      toast('Could not copy the code: ' + (e.message || e));
    }
    if (input) focusEditorNoScroll(input);
  }
  function wireCodeFormat() {
    const langSel = $('code-language-select');
    if (langSel && window.MacNotesCodeBox) {
      window.MacNotesCodeBox.LANGUAGES.forEach((l) => {
        const opt = el('option', null, l.label);
        opt.value = l.id;
        langSel.appendChild(opt);
      });
      langSel.onchange = () =>
        updateSelectedCode((c) => { c.language = langSel.value; });
    }
    const stepSize = (d) => updateSelectedCode((c) => { c.fontSize += d; });
    $('code-size-down').onclick = () => stepSize(-1);
    $('code-size-up').onclick = () => stepSize(1);
    $('code-copy-btn').onclick = () => copySelectedCode();
    $('code-run-btn').onclick = () => runSelectedCode();
    // Buttons must not steal the caret from the code being edited.
    $('code-format-group').addEventListener('pointerdown', (e) => {
      if (e.target.closest('button')) e.preventDefault();
    });
    document.addEventListener('pointerdown', (e) => {
      if (!state.selectedCode || state.view !== 'notebook') return;
      if (e.target.closest('#code-format-group,#page-zoom-group,' +
          '#tool-buttons,#floating-insert,.code-box,#stage')) return;
      deselectCodeBox();
    });
    document.addEventListener('keydown', (e) => {
      if (state.view !== 'notebook' || $('modal-root').children.length) return;
      if (e.key !== 'Escape' || !state.selectedCode) return;
      const { input } = selectedCodeEls();
      deselectCodeBox();
      if (input) input.blur();
    });
  }
  function makeCodeBox(c, page, slot) {
    cbNormalize(c, page);
    const CB = window.MacNotesCodeBox;
    const box = el('div', 'code-box');
    box.style.left = c.x + 'px'; box.style.top = c.y + 'px';
    box.style.width = c.w + 'px';
    box.dataset.id = c.id;
    if (state.selectedCode && state.selectedCode.c === c) {
      box.classList.add('selected');
    }
    const editor = el('div', 'code-editor');
    const gutter = el('div', 'code-gutter');
    gutter.style.fontSize = c.fontSize + 'px';
    const scroll = el('div', 'code-scroll');
    const highlight = el('pre', 'code-highlight');
    highlight.style.fontSize = c.fontSize + 'px';
    highlight.setAttribute('aria-hidden', 'true');
    const input = el('textarea', 'code-input');
    input.style.fontSize = c.fontSize + 'px';
    input.value = c.code || '';
    input.spellcheck = false;
    input.setAttribute('aria-label',
      'Code box (' + (CB ? CB.languageOf(c.language).label : c.language) + ')');
    input.placeholder = 'Write ' +
      (CB ? CB.languageOf(c.language).label : '') + ' code here…';
    const paint = () => {
      const lines = CB ? CB.lineCount(input.value) : 1;
      gutter.textContent = Array.from({ length: lines },
        (_, i) => i + 1).join('\n');
      highlight.innerHTML = CB
        ? CB.highlightHtml(input.value, c.language)
        : '';
      const h = CB ? CB.boxHeight(Object.assign({}, c, { code: input.value }))
        : 60;
      editor.style.height = h + 'px';
      scroll.style.height = h + 'px';
      highlight.style.transform =
        'translateX(' + (-input.scrollLeft) + 'px)';
    };
    paint();
    let clickScroll = null;
    input.addEventListener('pointerdown', () => {
      const stage = $('stage');
      clickScroll = { top: stage.scrollTop, left: stage.scrollLeft };
      selectCodeBox(c, page, slot);
      requestAnimationFrame(() => {
        if (!clickScroll) return;
        stage.scrollTop = clickScroll.top;
        stage.scrollLeft = clickScroll.left;
      });
    });
    input.addEventListener('focus', () => {
      if (!state.selectedCode || state.selectedCode.c !== c) {
        selectCodeBox(c, page, slot);
      }
      if (clickScroll) {
        const stage = $('stage');
        stage.scrollTop = clickScroll.top;
        stage.scrollLeft = clickScroll.left;
      }
    });
    input.addEventListener('input', () => {
      c.code = input.value;
      paint();
      commitPageHistory(page, slot, { coalesceKey: 'code-type:' + c.id });
      markDirty();
    });
    input.addEventListener('scroll', paint);
    input.addEventListener('keydown', (e) => {
      if (!CB) return;
      const start = input.selectionStart, end = input.selectionEnd;
      let edit = null;
      if (e.key === 'Tab') edit = CB.editTab(input.value, start, end, e.shiftKey);
      else if (e.key === 'Enter') edit = CB.editEnter(input.value, start, end);
      else if (e.key === 'Backspace') edit = CB.editBackspace(input.value, start, end);
      else if (e.key.length === 1 && !e.metaKey && !e.ctrlKey) {
        edit = CB.editAutoClose(input.value, start, end, e.key);
      }
      if (!edit) return;
      e.preventDefault();
      input.value = edit.value;
      input.selectionStart = edit.start;
      input.selectionEnd = edit.end;
      c.code = input.value;
      paint();
      commitPageHistory(page, slot, { coalesceKey: 'code-type:' + c.id });
      markDirty();
    });
    scroll.appendChild(highlight);
    scroll.appendChild(input);
    editor.appendChild(gutter);
    editor.appendChild(scroll);
    /* Header ON the box (1.5): the language picker and Run live here,
       always visible — not only in the top toolbar, which was too
       easy to miss. Changing it persists on the box (page.codeBoxes)
       and Run below uses exactly this selected language. */
    const head = el('div', 'code-head');
    const langPick = el('select', 'code-lang-select');
    langPick.title = 'Code language';
    langPick.setAttribute('aria-label', 'Code language');
    (CB ? CB.LANGUAGES : [{ id: c.language, label: c.language }])
      .forEach((l) => {
        const opt = el('option', null, l.label);
        opt.value = l.id;
        langPick.appendChild(opt);
      });
    langPick.value = c.language;
    langPick.addEventListener('pointerdown', (e) => e.stopPropagation());
    langPick.addEventListener('change', () => {
      selectCodeBox(c, page, slot);
      c.code = input.value;
      c.language = langPick.value;
      cbNormalize(c, page);
      langPick.value = c.language;
      input.setAttribute('aria-label', 'Code box (' +
        (CB ? CB.languageOf(c.language).label : c.language) + ')');
      input.placeholder = 'Write ' +
        (CB ? CB.languageOf(c.language).label : '') + ' code here…';
      paint();
      syncCodeFormatBar();
      commitPageHistory(page, slot);
      markDirty();
    });
    const boxRun = el('button', 'code-box-run', '▶ Run');
    boxRun.type = 'button';
    boxRun.title = 'Run this code';
    boxRun.setAttribute('aria-label', 'Run this code');
    const thisRunning = state.codeSession && state.codeSession.c === c;
    if (thisRunning) {
      boxRun.textContent = '■ Stop';
      boxRun.title = 'Stop this program';
      boxRun.setAttribute('aria-label', 'Stop this program');
    } else if (state.codeRunning) {
      boxRun.disabled = true;
      boxRun.textContent = 'Running…';
    }
    boxRun.addEventListener('pointerdown', (e) => e.stopPropagation());
    boxRun.addEventListener('click', (e) => {
      e.stopPropagation();
      if (state.codeSession && state.codeSession.c === c) {
        stopCodeSession();
        return;
      }
      c.code = input.value;
      selectCodeBox(c, page, slot);
      runSelectedCode();
    });
    head.appendChild(langPick);
    head.appendChild(boxRun);
    box.appendChild(head);
    box.appendChild(editor);
    if (c.outputKind) {
      const out = el('div', 'code-output' +
        (c.outputKind === 'error' ? ' error' : ''));
      out.appendChild(el('div', 'code-output-head',
        ((state.codeSession && state.codeSession.c === c) ? 'Output · Running…' : 'Output') +
        (CB ? ' · ' + CB.languageOf(c.language).label : '')));
      if (c.outputKind === 'preview-html' || c.outputKind === 'preview-css') {
        const frame = document.createElement('iframe');
        frame.className = 'code-preview';
        frame.setAttribute('sandbox', '');
        frame.title = 'Code preview';
        frame.srcdoc = c.outputKind === 'preview-html' ? c.code
          : '<style>' + c.code.replace(/<\/style/gi, '<\\/style') + '</style>' +
            '<h1>Heading</h1><p>Paragraph text with a <a href="#">link</a>.</p>' +
            '<button>Button</button><ul><li>One</li><li>Two</li></ul>';
        out.appendChild(frame);
      } else {
        const sess = state.codeSession && state.codeSession.c === c
          ? state.codeSession : null;
        out.appendChild(el('pre', 'code-output-body',
          sess ? sess.transcript : (c.output || '')));
        if (sess) {
          const row = el('div', 'code-term-row');
          row.appendChild(el('span', 'code-term-prompt', '›'));
          const term = el('input', 'code-term-input');
          term.type = 'text';
          term.value = sess.draft || '';
          term.placeholder = 'Type input here, press Enter';
          term.setAttribute('aria-label', 'Program input');
          term.spellcheck = false;
          term.addEventListener('pointerdown', (e) => e.stopPropagation());
          term.addEventListener('input', () => { sess.draft = term.value; });
          term.addEventListener('keydown', (e) => {
            e.stopPropagation();
            if (e.key === 'Enter') {
              e.preventDefault();
              const line = term.value;
              term.value = '';
              sendCodeInput(sess, line);
            } else if ((e.ctrlKey || e.metaKey) &&
                (e.key === 'd' || e.key === 'D')) {
              e.preventDefault();
              if (window.macNotes && window.macNotes.code) {
                window.macNotes.code.endInput(sess.id);
              }
            }
          });
          const endBtn = el('button', 'code-term-end', 'End input');
          endBtn.type = 'button';
          endBtn.title = 'Tell the program there is no more input (Ctrl+D)';
          endBtn.addEventListener('pointerdown', (e) => e.stopPropagation());
          endBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            if (window.macNotes && window.macNotes.code) {
              window.macNotes.code.endInput(sess.id);
            }
            focusEditorNoScroll(term);
          });
          row.appendChild(term);
          row.appendChild(endBtn);
          out.appendChild(row);
        }
      }
      box.appendChild(out);
    }
    const drag = el('span', 'code-drag', '⠿');
    drag.title = 'Drag to move — drag to another page to move it there';
    drag.addEventListener('pointerdown', (e) => {
      selectCodeBox(c, page, slot);
      if (document.activeElement === input) input.blur();
      startObjectDrag(e, 'code', c, page, slot, box);
    });
    box.appendChild(drag);
    const resize = el('span', 'code-resize', '⤡');
    resize.title = 'Drag to change width';
    resize.addEventListener('pointerdown', (e) => {
      e.preventDefault(); e.stopPropagation();
      selectCodeBox(c, page, slot);
      if (document.activeElement === input) input.blur();
      const startX = e.clientX, ow = c.w;
      const minW = CB ? CB.WIDTH_MIN : 220;
      const move = (ev) => {
        c.w = Math.round(Math.max(minW,
          Math.min(PAGE_W - c.x, ow + (ev.clientX - startX) / state.zoom)));
        box.style.width = c.w + 'px';
      };
      const up = () => {
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', up);
        window.removeEventListener('pointercancel', up);
        commitPageHistory(page, slot);
        markDirty();
      };
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', up);
      window.addEventListener('pointercancel', up);
    });
    box.appendChild(resize);
    const del = el('button', 'box-del', '×');
    del.title = 'Delete code box';
    del.onclick = (e) => {
      e.stopPropagation();
      if (state.selectedCode && state.selectedCode.c === c) {
        state.selectedCode = null; syncCodeFormatBar(); syncTextFormatBar();
      }
      page.codeBoxes = page.codeBoxes.filter((x) => x.id !== c.id);
      renderOverlay(page, slot);
      commitPageHistory(page, slot);
      markDirty();
    };
    box.appendChild(del);
    return box;
  }
  function makeImageBox(page, img, slot) {
    const box = el('div', 'img-box');
    if (state.selectedObject && state.selectedObject.obj === img) {
      box.classList.add('selected');
    }
    box.style.left = img.x + 'px'; box.style.top = img.y + 'px';
    box.style.width = img.w + 'px'; box.style.height = img.h + 'px';
    box.dataset.id = img.id;
    const tag = document.createElement('img');
    tag.style.width = '100%'; tag.style.height = '100%'; tag.draggable = false;
    /* Self-heal boxes saved by the old fixed-size insert (320x220
       whatever the picture): once the real picture loads, restore
       its aspect ratio at the current width. Corner resize has
       always preserved aspect, so a mismatched box can only be a
       squeezed insert — there is no deliberate stretch to undo. */
    tag.onload = () => {
      if (!tag.naturalWidth || !tag.naturalHeight || !(img.w > 0)) return;
      let h = img.w * tag.naturalHeight / tag.naturalWidth;
      if (Math.abs(h - img.h) <= 1) return;
      // A tall picture squeezed into 220px would heal taller than
      // the page: scale the whole box down to fit instead.
      const availH = slotPageH(slot) - img.y;
      if (h > availH && availH > 40) { img.w *= availH / h; h = availH; }
      img.h = h;
      box.style.width = img.w + 'px'; box.style.height = h + 'px';
      amendPageHistory(page, slot); // automatic fix, not an undo step
      markDirty();
    };
    if (img.dataUrl) tag.src = img.dataUrl;
    else if (img.src) {
      Store.readAsset(state.currentBc, state.currentNb.meta.id, img.src)
        .then((b64) => { tag.src = 'data:' + mimeFromName(img.src) + ';base64,' + b64; })
        .catch(() => {});
    }
    box.appendChild(tag);
    const del = el('button', 'box-del', '×');
    del.title = 'Delete image';
    del.onclick = (e) => {
      e.stopPropagation();
      if (state.selectedObject && state.selectedObject.obj === img) {
        clearSelectedObject();
      }
      page.images = page.images.filter((x) => x.id !== img.id);
      renderOverlay(page, slot);
      commitPageHistory(page, slot);
      markDirty();
    };
    box.appendChild(del);
    const resize = el('span', 'handle resize', '⤡'); resize.title = 'Drag to resize';
    box.appendChild(resize);
    makeDraggable(box, img, (e) => e.target.closest('.handle,.box-del'),
      null, page, slot, 'image');
    resize.addEventListener('pointerdown', (e) => {
      e.preventDefault(); e.stopPropagation();
      selectObject('image', img, page, slot);
      const startX = e.clientX, ow = img.w, oh = img.h;
      const move = (ev) => {
        // Aspect ratio locked: h always follows w at ow:oh (the old
        // independent 24px height floor stretched very wide images).
        const targetW = ow + (ev.clientX - startX) / state.zoom;
        const size = window.InkReading
          ? InkReading.resizedImageSize(ow, oh, targetW,
            PAGE_W - img.x, slotPageH(slot) - img.y)
          : { w: Math.max(40, targetW), h: oh * Math.max(40, targetW) / ow };
        img.w = size.w; img.h = size.h;
        box.style.width = img.w + 'px'; box.style.height = img.h + 'px';
      };
      const up = () => {
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', up);
        window.removeEventListener('pointercancel', up);
        commitPageHistory(page, slot);
        markDirty();
      };
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', up);
      window.addEventListener('pointercancel', up);
    });
    return box;
  }
  function washiBackground(st) {
    const c = st.color || '#EFA8BE';
    switch (st.pattern) {
      case 'dots': return 'radial-gradient(rgba(255,255,255,.85) 3px,transparent 4px) 0 0/18px 18px,' + c;
      case 'stripes': return 'repeating-linear-gradient(45deg,rgba(255,255,255,.55) 0 7px,transparent 7px 15px),' + c;
      case 'stars': return 'radial-gradient(rgba(255,255,255,.9) 2px,transparent 3px) 4px 4px/22px 22px,' + c;
      case 'grid': return 'repeating-linear-gradient(0deg,rgba(255,255,255,.5) 0 2px,transparent 2px 13px),repeating-linear-gradient(90deg,rgba(255,255,255,.5) 0 2px,transparent 2px 13px),' + c;
      case 'hearts': return 'radial-gradient(rgba(255,255,255,.8) 3.5px,transparent 4.5px) 0 0/24px 20px,' + c;
      default: return c;
    }
  }
  function makeStickerBox(page, st, slot) {
    const box = el('div', 'sticker-box');
    if (state.selectedObject && state.selectedObject.obj === st) {
      box.classList.add('selected');
    }
    box.dataset.id = st.id;
    const place = () => {
      box.style.left = st.x + 'px'; box.style.top = st.y + 'px';
      box.style.width = st.w + 'px'; box.style.height = st.h + 'px';
      box.style.transform = 'rotate(' + (st.rotation || 0) + 'deg)';
    };
    place();
    if (st.kind === 'washi') {
      const tape = el('div', 'washi'); tape.style.background = washiBackground(st);
      box.appendChild(tape);
    } else if (typeof st.content === 'string' && st.content.indexOf('data:image/') === 0) {
      const img = document.createElement('img');
      img.className = 'sticker-img'; img.src = st.content; img.alt = st.name || 'Custom sticker';
      img.draggable = false;
      box.appendChild(img);
    } else {
      const emoji = el('span', 'sticker-emoji', st.content || '🌸');
      emoji.style.fontSize = Math.min(st.w, st.h) * 0.92 + 'px';
      box.appendChild(emoji);
    }
    const del = el('button', 'box-del', '×');
    del.title = 'Delete sticker';
    del.onclick = (e) => {
      e.stopPropagation();
      if (state.selectedObject && state.selectedObject.obj === st) {
        clearSelectedObject();
      }
      page.stickers = (page.stickers || []).filter((x) => x.id !== st.id);
      renderOverlay(page, slot);
      commitPageHistory(page, slot);
      markDirty();
    };
    box.appendChild(del);
    const rotate = el('span', 'handle rotate', '↻'); rotate.title = 'Drag to rotate';
    const resize = el('span', 'handle resize', '⤡'); resize.title = 'Drag to resize';
    box.append(rotate, resize);
    makeDraggable(box, st, (e) => e.target.closest('.handle,.box-del'),
      place, page, slot, 'sticker');
    rotate.addEventListener('pointerdown', (e) => {
      e.preventDefault(); e.stopPropagation();
      selectObject('sticker', st, page, slot);
      const r = slotEls(slot || 'l').wrap.getBoundingClientRect();
      const cx = r.left + (st.x + st.w / 2) * state.zoom;
      const cy = r.top + (st.y + st.h / 2) * state.zoom;
      const move = (ev) => {
        st.rotation = Math.round(Math.atan2(ev.clientY - cy, ev.clientX - cx) * 180 / Math.PI + 90);
        place();
      };
      const up = () => {
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', up);
        window.removeEventListener('pointercancel', up);
        commitPageHistory(page, slot);
        markDirty();
      };
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', up);
      window.addEventListener('pointercancel', up);
    });
    resize.addEventListener('pointerdown', (e) => {
      e.preventDefault(); e.stopPropagation();
      selectObject('sticker', st, page, slot);
      const startX = e.clientX, startY = e.clientY, ow = st.w, oh = st.h;
      const move = (ev) => {
        st.w = Math.max(28, ow + (ev.clientX - startX) / state.zoom);
        st.h = st.kind === 'washi'
          ? Math.max(18, oh + (ev.clientY - startY) / state.zoom)
          : (st.aspect ? Math.max(20, st.w / st.aspect) : st.w);
        place();
        const emoji = box.querySelector('.sticker-emoji');
        if (emoji) emoji.style.fontSize = Math.min(st.w, st.h) * 0.92 + 'px';
      };
      const up = () => {
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', up);
        window.removeEventListener('pointercancel', up);
        commitPageHistory(page, slot);
        markDirty();
      };
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', up);
      window.addEventListener('pointercancel', up);
    });
    return box;
  }
  function makeDraggable(boxEl, obj, ignore, onPlace, page, slot, kind) {
    boxEl.addEventListener('pointerdown', (e) => {
      if (e.target.classList.contains('box-del') || (ignore && ignore(e))) return;
      startObjectDrag(e, kind || 'image', obj, page, slot, boxEl);
    });
  }
  /* Place a sticker/washi centred on an insert target (the visible
     view when the picker opened), selected for drag/cut. */
  function placeStickerAt(sticker, target) {
    target = normalizeInsertTarget(target);
    if (!target) return null;
    const page = state.currentNb.pages[target.idx];
    const at = placementAtTarget('sticker', sticker, target, page);
    sticker.x = at.x; sticker.y = at.y;
    page.stickers = page.stickers || [];
    page.stickers.push(sticker);
    setActivePage(target.idx);
    setTool('image'); // overlay interactive: drag to move
    renderOverlay(page);
    const sh = sheetForIdx(target.idx);
    selectObject('sticker', sticker, page, sh ? sh.key : slotOfIdx(target.idx));
    commitPageHistory(page, sh ? sh.key : undefined);
    markDirty(target.idx);
    refreshThumb(target.idx);
    return sticker;
  }
  function stickerModal(target) {
    target = normalizeInsertTarget(target);
    if (!target) return;
    const modal = openModal('Stickers & washi tape', 'Click to stick one on the page at your current view — drag to move, ↻ to rotate, ⤡ to resize.');
    const grid = el('div', 'sticker-grid');
    STICKERS.forEach((emoji) => {
      const b = el('button', null, emoji);
      b.onclick = () => {
        closeModal();
        placeStickerAt({ id: crypto.randomUUID(), kind: 'sticker', content: emoji,
          x: 0, y: 0, w: 84, h: 84, rotation: 0, color: null }, target);
      };
      grid.appendChild(b);
    });
    modal.body.appendChild(field('Stickers', grid));
    const washiRow = el('div', 'washi-row');
    WASHI.forEach((w) => {
      const b = el('button', 'washi-choice');
      b.style.background = washiBackground(w);
      b.title = 'Washi tape ' + w.pattern;
      b.onclick = () => {
        closeModal();
        placeStickerAt({ id: crypto.randomUUID(), kind: 'washi', content: w.pattern, pattern: w.pattern,
          x: 0, y: 0, w: 220, h: 46, rotation: -4, color: w.color }, target);
      };
      washiRow.appendChild(b);
    });
    modal.body.appendChild(field('Washi tape', washiRow));

    // Custom sticker library (saved in settings, rides in backups).
    const mineHead = el('div', 'row-gap');
    const createBtn = el('button', 'pill-btn solid', '＋ Create sticker from a picture');
    createBtn.onclick = () => stickerCreatorModal(target);
    mineHead.appendChild(createBtn);
    modal.body.appendChild(field('My stickers', mineHead));
    if (!state.customStickers.length) {
      modal.body.appendChild(el('p', 'muted small',
        'No custom stickers yet — create one from a picture (crop it, remove its background), then reuse it on any page.'));
    } else {
      const mine = el('div', 'custom-sticker-grid');
      state.customStickers.forEach((sticker) => {
        const b = el('button', 'custom-sticker');
        b.title = 'Stick “' + sticker.name + '” on the page';
        const img = document.createElement('img'); img.src = sticker.dataUrl; img.alt = sticker.name;
        b.appendChild(img);
        b.appendChild(el('span', 'cs-name', sticker.name));
        const del = el('span', 'cs-del', '×');
        del.title = 'Delete from my stickers';
        del.onclick = async (e) => {
          e.stopPropagation();
          state.customStickers = state.customStickers.filter((x) => x.id !== sticker.id);
          await saveCustomStickers();
          stickerModal(target); // re-render the library
          toast('Sticker deleted');
        };
        b.appendChild(del);
        b.onclick = () => { closeModal(); placeCustomSticker(sticker, target); };
        mine.appendChild(b);
      });
      modal.body.appendChild(mine);
    }
    const close = el('button', 'pill-btn', 'Close'); close.onclick = closeModal;
    modal.actions.appendChild(close);
  }
  async function saveCustomStickers() {
    if (window.InkReading) {
      state.customStickers = InkReading.normalizeCustomStickers(state.customStickers);
    }
    try {
      const res = await Store.saveSettings({ customStickers: state.customStickers });
      if (res && !Array.isArray(res.customStickers)) throw new Error('older backend');
      state._stickersFromSettings = true;
    } catch (e) {
      // Older backend: keep the library in localStorage instead.
      try { localStorage.setItem('macnotes-custom-stickers', JSON.stringify(state.customStickers)); }
      catch (err) { toast('Couldn’t save the sticker library (storage full?)'); }
    }
  }
  function placeCustomSticker(sticker, target) {
    target = normalizeInsertTarget(target);
    if (!target) return;
    const img = new Image();
    img.onload = () => {
      const aspect = img.naturalWidth / Math.max(1, img.naturalHeight);
      const fit = window.InkReading
        ? InkReading.fitWithin(img.naturalWidth, img.naturalHeight, 190, 190, { upscale: true })
        : { w: 150, h: 150 };
      placeStickerAt({ id: crypto.randomUUID(), kind: 'sticker', content: sticker.dataUrl,
        name: sticker.name, custom: true, aspect,
        x: 0, y: 0, w: fit.w, h: fit.h, rotation: 0, color: null }, target);
      toast('Sticker placed — drag to move, ↻ rotate, ⤡ resize');
    };
    img.onerror = () => toast('That sticker picture could not be loaded');
    img.src = sticker.dataUrl;
  }
  /* Create a sticker: upload (or paste) a picture, crop with the
     sliders, optionally remove the background (edge flood-fill), then
     save it to the library and/or place it straight away. */
  function stickerCreatorModal(target) {
    const modal = openModal('Create a sticker',
      'Pick a picture — or press Cmd+V to paste one. Crop it, remove the background if you like, then save it to My stickers.', true);
    let source = null; // canvas with the decoded picture
    let finalCanvas = null;
    const previewWrap = el('div', 'sticker-create-preview');
    const preview = document.createElement('canvas');
    preview.width = 420; preview.height = 240;
    previewWrap.appendChild(preview);
    const nameInput = el('input'); nameInput.type = 'text'; nameInput.placeholder = 'Sticker name (e.g. sleepy cat)';
    const fileInput = el('input'); fileInput.type = 'file'; fileInput.accept = 'image/*';
    const crop = { left: 0, top: 0, right: 0, bottom: 0 };
    const sliders = el('div', 'crop-sliders');
    [['left', 'Crop left'], ['right', 'Crop right'], ['top', 'Crop top'], ['bottom', 'Crop bottom']]
      .forEach(([key, label]) => {
        const lab = el('label', null, label);
        const range = el('input'); range.type = 'range'; range.min = '0'; range.max = '45'; range.value = '0';
        range.oninput = () => { crop[key] = parseInt(range.value, 10) / 100; renderPreview(); };
        lab.appendChild(range);
        sliders.appendChild(lab);
      });
    const bgRow = el('label', 'check-row');
    const bgCheck = el('input'); bgCheck.type = 'checkbox'; bgCheck.checked = true;
    bgRow.append(bgCheck, document.createTextNode('Remove background (works best on a plain backdrop)'));
    const tolLab = el('label', null, 'Background strength');
    const tol = el('input'); tol.type = 'range'; tol.min = '12'; tol.max = '95'; tol.value = '42';
    tolLab.appendChild(tol);
    const tolWrap = el('div', 'crop-sliders'); tolWrap.appendChild(tolLab);
    bgCheck.onchange = renderPreview;
    tol.oninput = renderPreview;

    function renderPreview() {
      const ctx = preview.getContext('2d');
      ctx.clearRect(0, 0, preview.width, preview.height);
      finalCanvas = null;
      if (!source) {
        ctx.fillStyle = '#9A7386'; ctx.font = '700 15px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('Your sticker preview will appear here', preview.width / 2, preview.height / 2);
        return;
      }
      const rect = window.InkReading
        ? InkReading.cropRectFromFractions(source.width, source.height, crop)
        : { x: 0, y: 0, w: source.width, h: source.height };
      let work = document.createElement('canvas');
      work.width = rect.w; work.height = rect.h;
      const wctx = work.getContext('2d');
      wctx.drawImage(source, rect.x, rect.y, rect.w, rect.h, 0, 0, rect.w, rect.h);
      if (bgCheck.checked && window.InkReading) {
        try {
          const imageData = wctx.getImageData(0, 0, work.width, work.height);
          InkReading.removeBackgroundEdges(imageData.data, work.width, work.height,
            { tolerance: parseInt(tol.value, 10) });
          wctx.putImageData(imageData, 0, 0);
          const bounds = InkReading.findTrimBounds(imageData.data, work.width, work.height, { pad: 3 });
          if (bounds && (bounds.w < work.width || bounds.h < work.height)) {
            const trimmed = document.createElement('canvas');
            trimmed.width = bounds.w; trimmed.height = bounds.h;
            trimmed.getContext('2d').drawImage(work, bounds.x, bounds.y, bounds.w, bounds.h, 0, 0, bounds.w, bounds.h);
            work = trimmed;
          }
        } catch (e) { /* keep the cropped picture as-is */ }
      }
      // Cap the saved sticker at 512px so the library stays light.
      const fit = window.InkReading
        ? InkReading.fitWithin(work.width, work.height, 512, 512) : { w: work.width, h: work.height };
      finalCanvas = document.createElement('canvas');
      finalCanvas.width = fit.w; finalCanvas.height = fit.h;
      finalCanvas.getContext('2d').drawImage(work, 0, 0, fit.w, fit.h);
      const pFit = window.InkReading
        ? InkReading.fitWithin(work.width, work.height, 420, 280, { upscale: true })
        : { w: 320, h: 220 };
      preview.width = pFit.w; preview.height = pFit.h;
      preview.getContext('2d').drawImage(work, 0, 0, pFit.w, pFit.h);
    }
    async function loadBlob(blob, suggestedName) {
      try {
        const img = await loadImageBlob(blob);
        const fit = window.InkReading
          ? InkReading.fitWithin(img.naturalWidth, img.naturalHeight, 1000, 1000)
          : { w: img.naturalWidth, h: img.naturalHeight };
        source = document.createElement('canvas');
        source.width = fit.w; source.height = fit.h;
        source.getContext('2d').drawImage(img, 0, 0, fit.w, fit.h);
        if (suggestedName && !nameInput.value) {
          nameInput.value = suggestedName.replace(/\.[a-z0-9]+$/i, '').replace(/[-_]+/g, ' ').slice(0, 60);
        }
        renderPreview();
      } catch (e) { toast('Couldn’t load that picture'); }
    }
    fileInput.onchange = () => {
      const file = fileInput.files && fileInput.files[0];
      if (file) loadBlob(file, file.name);
    };
    state._stickerCreatorPaste = (blob) => {
      if (!document.body.contains(preview)) { state._stickerCreatorPaste = null; return false; }
      loadBlob(blob, 'Pasted sticker');
      return true;
    };
    const cleanup = () => { state._stickerCreatorPaste = null; };
    async function save(place) {
      if (!finalCanvas) { toast('Pick a picture first'); return; }
      const sticker = {
        id: crypto.randomUUID(),
        name: nameInput.value.trim() || 'My sticker',
        dataUrl: finalCanvas.toDataURL('image/png'),
        createdAt: Date.now(),
      };
      state.customStickers.unshift(sticker);
      await saveCustomStickers();
      cleanup(); closeModal();
 toast('Saved to My stickers');
      if (place) placeCustomSticker(sticker, target);
      else stickerModal(target);
    }
    modal.body.appendChild(field('Picture', fileInput));
    modal.body.appendChild(field('Preview', previewWrap));
    modal.body.appendChild(field('Crop', sliders));
    modal.body.appendChild(bgRow);
    modal.body.appendChild(tolWrap);
    modal.body.appendChild(field('Name', nameInput));
    const cancel = el('button', 'pill-btn', 'Cancel');
    cancel.onclick = () => { cleanup(); stickerModal(target); };
    const saveBtn = el('button', 'pill-btn', 'Save to My stickers');
    saveBtn.onclick = () => save(false);
    const savePlace = el('button', 'pill-btn solid', 'Save & place on page');
    savePlace.onclick = () => save(true);
    modal.actions.append(cancel, saveBtn, savePlace);
    renderPreview();
  }

  /* ---------------- zoom box ---------------- */
  function makeZoomRegion() {
    const r = state.zoombox.region;
    const box = el('div', 'zoom-region');
    const place = () => {
      box.style.left = r.x + 'px'; box.style.top = r.y + 'px';
      box.style.width = r.w + 'px'; box.style.height = r.h + 'px';
    };
    place();
    box.title = 'Zoomed area — drag to move';
    box.addEventListener('pointerdown', (e) => {
      e.preventDefault(); e.stopPropagation();
      const startX = e.clientX, startY = e.clientY, ox = r.x, oy = r.y;
      const move = (ev) => {
        r.x = Math.max(0, Math.min(PAGE_W - r.w, ox + (ev.clientX - startX) / state.zoom));
        r.y = Math.max(0, Math.min(pageHOf(currentPage()) - r.h, oy + (ev.clientY - startY) / state.zoom));
        place(); drawZoombox();
      };
      const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
      window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
    });
    return box;
  }
  function drawZoombox() {
    if (!state.zoombox.on || state.view !== 'notebook') return;
    const cv = $('zoombox-canvas'); if (!cv) return;
    const ctx = cv.getContext('2d');
    const r = state.zoombox.region;
    const scale = cv.width / r.w;
    ctx.save();
    ctx.clearRect(0, 0, cv.width, cv.height);
    ctx.scale(scale, scale); ctx.translate(-r.x, -r.y);
    const page = currentPage();
    if (page && page.kind !== 'pdf') window.Paper.draw(ctx, PAGE_W, pageHOf(page), pagePaper(page));
    else { ctx.fillStyle = '#fff'; ctx.fillRect(r.x, r.y, r.w, r.h); }
    const eng = activeEngine();
    const strokes = eng ? eng.getStrokes() : (page && page.strokes) || [];
    renderStrokesTo(ctx, state.zoombox.drawing ? strokes.concat([state.zoombox.drawing]) : strokes, 1);
    ctx.restore();
  }
  function wireZoombox() {
    const toggle = (on) => {
      if (!on) zoomFinishGesture();
      state.zoombox.on = on;
      $('zoombox-panel').classList.toggle('hidden', !on);
      $('btn-zoombox').classList.toggle('active', on);
      if (on) moveZoomRegion();
      else {
        const region = document.querySelector('.zoom-region');
        if (region) region.remove();
      }
      drawZoombox();
    };
    $('btn-zoombox').onclick = () => toggle(!state.zoombox.on);
    $('btn-zoombox-close').onclick = () => toggle(false);
    const cv = $('zoombox-canvas');
    const toPage = (e) => {
      const rect = cv.getBoundingClientRect();
      const r = state.zoombox.region;
      return {
        x: r.x + (e.clientX - rect.left) / rect.width * r.w,
        y: r.y + (e.clientY - rect.top) / rect.height * r.h,
      };
    };
    cv.addEventListener('pointerdown', (e) => {
      const eng = activeEngine(); if (!eng) return;
      const activeSheet = sheetForIdx(state.currentPageIdx);
      if (activeSheet && activeSheet.pending) return; // geometry loading
      if (penHoverDown(e)) return;
      // Lost pointerup: close the old stroke/erase first so each
      // is its own undo step on the engine it started on.
      if (state.zoombox.drawing || state.zoombox.erasing) finish();
      cv.setPointerCapture(e.pointerId);
      const pos = toPage(e);
      // Capture the engine: scrolling the column mid-gesture must
      // not move the erase/stroke onto another page.
      state.zoombox.engine = eng;
      if (state.tool === 'eraser') {
        // Area eraser, same disc as the page (Size control + 8px ring);
        // the drag is one undo step, finished in finish() below.
        state.zoombox.erasing = true;
        eng.beginEraseGesture(pos.x, pos.y, state.size / 2 + 4);
        drawZoombox(); return;
      }
      const tool = ['pen', 'pencil', 'inkpen', 'calligraphy', 'highlighter'].includes(state.tool) ? state.tool : 'pen';
      const pen = currentPenSettings();
      const p0 = contactPressure(e);
      state.zoombox.drawing = { tool, color: state.color, size: state.size,
        points: [{ x: pos.x, y: pos.y, t: e.timeStamp || Date.now(),
          p: tool === 'pen' && window.DrawEngine ? window.DrawEngine.adjustPressure(p0, pen) : p0 }] };
      if (tool === 'pen') state.zoombox.drawing.pen = { minWidth: pen.minWidth, maxWidth: pen.maxWidth };
      if (tool === 'calligraphy') state.zoombox.drawing.nib = state.nib;
      drawZoombox();
    });
    cv.addEventListener('pointermove', (e) => {
      if (penHover(e)) return; // hover never erases or continues ink
      if (state.zoombox.erasing && state.zoombox.engine) {
        coalesced(e).forEach((ce) => {
          if (penHover(ce)) return;
          const pos = toPage(ce);
          state.zoombox.engine.eraseGestureTo(pos.x, pos.y);
        });
        drawZoombox(); return;
      }
      if (!state.zoombox.drawing) return;
      coalesced(e).forEach((ce) => {
        if (penHover(ce)) return;
        const pos = toPage(ce);
        const raw = { x: pos.x, y: pos.y, p: contactPressure(ce) };
        if (['inkpen', 'calligraphy'].includes(state.zoombox.drawing.tool)) {
          raw.t = ce.timeStamp || Date.now();
        }
        if (state.zoombox.drawing.tool === 'pen' && window.DrawEngine) {
          const pen = currentPenSettings();
          raw.p = window.DrawEngine.adjustPressure(raw.p, pen);
          const pts = state.zoombox.drawing.points;
          const smoothed = window.DrawEngine.stabilizePoint(pts[pts.length - 1], raw, pen);
          if (raw.t != null) smoothed.t = raw.t;
          pushInkPoint(pts, smoothed, 6);
        } else {
          pushInkPoint(state.zoombox.drawing.points, raw, 6);
        }
      });
      drawZoombox();
    });
    const finish = () => {
      const eng = state.zoombox.engine || activeEngine();
      let changed = false;
      if (state.zoombox.erasing) {
        state.zoombox.erasing = false;
        if (eng && eng.endEraseGesture()) changed = true;
      }
      if (state.zoombox.drawing && eng) {
        if (state.zoombox.drawing.tool === 'calligraphy' && window.DrawEngine) {
          const baked = DrawEngine.computeCalligraphyPoints(state.zoombox.drawing.points,
            state.zoombox.drawing.size, state.zoombox.drawing.nib, state.zoombox.drawing.color);
          state.zoombox.drawing.points.forEach((q, i) => { q.w = baked[i].w; q.c = baked[i].c; });
        }
        const stroke = state.zoombox.drawing;
        state.zoombox.drawing = null;
        // addStroke keeps history: loadStrokes here used to wipe
        // it, making every earlier erase un-undoable.
        if (eng.addStroke(stroke)) changed = true;
      } else {
        state.zoombox.drawing = null;
      }
      state.zoombox.engine = null;
      if (changed) {
        const sh = columnSheets.find((x) => x.engine === eng);
        markDirty(sh ? sh.idx : state.currentPageIdx);
      }
      drawZoombox();
    };
    cv.addEventListener('pointerup', finish);
    cv.addEventListener('pointercancel', finish);
    cv.addEventListener('pointerleave', finish); // double-end is a no-op
    zoomFinishGesture = finish;
  }

  /* ---------------- toolbar ---------------- */
  function setTool(tool) {
    if (tool !== state.tool) {
      // Tool switch mid-gesture closes open zoom-box/scratch
      // erases (page engines close theirs in engine.setTool), so
      // each erase stays exactly one undo step.
      zoomFinishGesture();
      scratchFinishGesture();
    }
    if (tool !== 'text' && state.selectedText) deselectTextBox();
    if (tool !== 'code' && state.selectedCode) deselectCodeBox();
    state.tool = tool;
    applyToolSize(tool); // restore this tool's remembered size (slider + preview + engines)
    const nibGroup = $('nib-group');
    if (nibGroup) nibGroup.classList.toggle('hidden', tool !== 'calligraphy');
    document.querySelectorAll('#tool-buttons [data-tool]').forEach((b) =>
      b.classList.toggle('active', b.dataset.tool === tool));
    allEngines().forEach((eng) => {
      eng.setTool(tool === 'text' || tool === 'code' || tool === 'image' ? 'pen' : tool);
    });
    const overlayTool = tool === 'text' || tool === 'code' || tool === 'image';
    [fixedSheet('l'), fixedSheet('r')].concat(columnSheets).forEach((sh) => {
      sh.draw.style.pointerEvents = overlayTool ? 'none' : 'auto';
      sh.overlay.style.pointerEvents = overlayTool ? 'auto' : 'none';
    });
    // Corner folds must not block ink while a drawing tool is active.
    $('stage').classList.toggle('ink-tool', isInkTool(tool));
    updateCornerHandles();
  }
  /* ---------------- clipboard paste ----------------
     Cmd+V with an image on the clipboard drops it on the page:
     whitespace/screenshot borders are auto-trimmed, the image is
     resized to fit the page, and it lands movable (drag) and
     resizable (⤡). Text paste into text boxes is untouched. */
  function loadImageBlob(blob) {
    return new Promise((res, rej) => {
      const url = URL.createObjectURL(blob);
      const img = new Image();
      img.onload = () => { URL.revokeObjectURL(url); res(img); };
      img.onerror = (e) => { URL.revokeObjectURL(url); rej(e); };
      img.src = url;
    });
  }
  function loadImageSrc(src) {
    return new Promise((res, rej) => {
      const img = new Image();
      img.onload = () => res(img);
      img.onerror = rej;
      img.src = src;
    });
  }
  /* Display size for an image being inserted from a file: decode it
     first so the box keeps the original aspect ratio and natural
     size (fitted inside the page when huge), exactly like a
     clipboard paste — never squeezed into one fixed box. Only an
     undecodable file falls back to the old fixed size. */
  async function insertedSizeFor(dataUrl, pageW, pageH) {
    try {
      const img = await loadImageSrc(dataUrl);
      if (img.naturalWidth && img.naturalHeight && window.InkReading) {
        return InkReading.insertedImageSize(img.naturalWidth, img.naturalHeight, pageW, pageH);
      }
    } catch (e) { /* undecodable: fall through */ }
    return { w: 320, h: 220 };
  }
  // Decode + (optionally) trim borders + cap resolution.
  // -> { dataUrl, srcW, srcH, trimmed }
  async function processImageBlob(blob, opts) {
    opts = opts || {};
    const img = await loadImageBlob(blob);
    const cap = window.InkReading
      ? InkReading.fitWithin(img.naturalWidth, img.naturalHeight, 2400, 2400)
      : { w: img.naturalWidth, h: img.naturalHeight };
    const full = document.createElement('canvas');
    full.width = cap.w; full.height = cap.h;
    const fctx = full.getContext('2d');
    fctx.drawImage(img, 0, 0, cap.w, cap.h);
    let rect = { x: 0, y: 0, w: cap.w, h: cap.h };
    let trimmed = false;
    if (opts.trim !== false && window.InkReading) {
      try {
        const bounds = InkReading.findTrimBounds(
          fctx.getImageData(0, 0, cap.w, cap.h).data, cap.w, cap.h, { pad: 2 });
        if (bounds && (bounds.w < cap.w * 0.985 || bounds.h < cap.h * 0.985)) {
          rect = bounds; trimmed = true;
        }
      } catch (e) { /* tainted/oversized: keep the full image */ }
    }
    const outFit = window.InkReading
      ? InkReading.fitWithin(rect.w, rect.h, opts.maxPx || 1400, opts.maxPx || 1400)
      : { w: rect.w, h: rect.h };
    const out = document.createElement('canvas');
    out.width = outFit.w; out.height = outFit.h;
    out.getContext('2d').drawImage(full, rect.x, rect.y, rect.w, rect.h, 0, 0, outFit.w, outFit.h);
    return { dataUrl: out.toDataURL('image/png'), srcW: rect.w, srcH: rect.h, trimmed };
  }
  async function insertPastedImage(blob, target) {
    target = normalizeInsertTarget(target);
    if (!target) return;
    const page = state.currentNb.pages[target.idx];
    try {
      const processed = await processImageBlob(blob, { trim: true });
      // Natural size + original aspect, fitted to the page; small
      // pastes (icons, snippets) do not blow up to full width.
      // Insert-from-file uses this exact helper, so both agree.
      // Centred on the visible position captured at paste time and
      // clamped fully onto that page.
      const size = window.InkReading
        ? InkReading.insertedImageSize(processed.srcW, processed.srcH, PAGE_W, pageHOf(page))
        : { w: 420, h: 300 };
      const img = { id: crypto.randomUUID(), x: 0, y: 0,
        w: size.w, h: size.h, dataUrl: processed.dataUrl, pasted: true };
      const place = placementAtTarget('image', img, target, page);
      img.x = place.x; img.y = place.y;
      page.images = page.images || [];
      page.images.push(img);
      setActivePage(target.idx);
      setTool('image'); // overlay interactive: drag to move, ⤡ to resize
      renderOverlay(page);
      const sh = sheetForIdx(target.idx);
      selectObject('image', img, page, sh ? sh.key : slotOfIdx(target.idx));
      commitPageHistory(page, sh ? sh.key : undefined);
      markDirty(target.idx);
      refreshThumb(target.idx);
      toast(processed.trimmed
        ? 'Pasted image — borders trimmed, fitted to the page. Drag to move it.'
        : 'Pasted image — fitted to the page. Drag to move it.');
    } catch (e) {
      toast('Couldn’t paste that image: ' + (e.message || e));
    }
  }
  function wirePaste() {
    // Capture phase: the object-clipboard marker and pasted images
    // must be claimed before a text/code box's own paste handler
    // can insert the marker (or nothing) as plain text. Plain-text
    // paste into editable text is left completely alone.
    document.addEventListener('paste', (e) => {
      const data = e.clipboardData || window.clipboardData;
      const text = data && data.getData ? data.getData('text/plain') : '';
      const items = (data && data.items) || [];
      let blob = null;
      for (const item of items) {
        if (item.type && item.type.indexOf('image/') === 0) { blob = item.getAsFile(); break; }
      }
      const clip = state.objectClipboard;
      if (clip && text === 'CozyInk object:' + clip.markerId) {
        e.preventDefault();
        e.stopPropagation();
        if (state.view === 'notebook' && !state.reading.on &&
            !$('modal-root').firstChild) {
          pasteObjectClipboard(visibleInsertTarget());
        }
        return;
      }
      if (blob) {
        if (state._stickerCreatorPaste && state._stickerCreatorPaste(blob)) {
          e.preventDefault();
          e.stopPropagation();
          return;
        }
        if (state.view !== 'notebook' || state.reading.on) return;
        if (e.target.closest && e.target.closest('input,textarea,select,[contenteditable="true"]')) return;
        if ($('modal-root').firstChild) return;
        e.preventDefault();
        e.stopPropagation();
        insertPastedImage(blob, visibleInsertTarget());
        return;
      }
      if (clip && clip.markerClaimed) {
        // The system clipboard changed since the cut/copy: whatever
        // was copied externally wins, the object is stale.
        state.objectClipboard = null;
        if (clip.kind === 'text') state.textClipboard = null;
        return;
      }
      if (clip && state.view === 'notebook' && !state.reading.on &&
          !$('modal-root').firstChild &&
          !(e.target.closest &&
            e.target.closest('input,textarea,select,[contenteditable="true"]'))) {
        e.preventDefault();
        e.stopPropagation();
        pasteObjectClipboard(visibleInsertTarget());
      }
      // Plain text paste: leave it alone.
    }, true);
  }
  async function insertImageOnPage(name, dataBase64, target) {
    target = normalizeInsertTarget(target);
    if (!target) return null;
    const page = state.currentNb.pages[target.idx];
    page.images = page.images || [];
    const dataUrl = 'data:' + mimeFromName(name) + ';base64,' + dataBase64;
    // Original aspect ratio at natural size, fitted inside the
    // target page when huge — never squeezed (insertedSizeFor).
    const size = await insertedSizeFor(dataUrl, PAGE_W, pageHOf(page));
    const img = { id: crypto.randomUUID(), x: 0, y: 0,
      w: size.w, h: size.h };
    const place = placementAtTarget('image', img, target, page);
    img.x = place.x; img.y = place.y;
    try {
      img.src = await Store.saveAsset(state.currentBc, state.currentNb.meta.id, name, dataBase64);
    } catch (e) {
      img.dataUrl = dataUrl;
    }
    page.images.push(img);
    setActivePage(target.idx);
    setTool('image');
    renderOverlay(page);
    const sh = sheetForIdx(target.idx);
    selectObject('image', img, page, sh ? sh.key : slotOfIdx(target.idx));
    commitPageHistory(page, sh ? sh.key : undefined);
    markDirty(target.idx);
    refreshThumb(target.idx);
    return img;
  }
  /* One click with the Text/Code tool places a box on the sheet
     under the pointer and starts typing; clicking an existing box
     edits it (handled there). Shared by spread + column sheets. */
  function onSheetWrapPointerDown(slot, e) {
    const els = slotEls(slot);
    if (!state.currentNb) return;
    if (e.target.closest('.text-box,.code-box')) return;
    if (!e.target.closest('.img-box,.sticker-box')) clearSelectedObject();
    // Clicking the page outside a selected box deselects it
    // (zoom row returns to normal); the next click places a
    // new box.
    if (state.selectedText) { deselectTextBox(); return; }
    if (state.selectedCode) { deselectCodeBox(); return; }
    if (state.tool !== 'text' && state.tool !== 'code') return;
    if (e.target.closest('.img-box,.sticker-box,.zoom-region')) {
      deselectTextBox(); deselectCodeBox(); return;
    }
    const idx = slotIdx(slot);
    const page = state.currentNb.pages[idx]; if (!page) return;
    e.preventDefault();
    const r = els.wrap.getBoundingClientRect();
    let x = Math.max(8, (e.clientX - r.left) / state.zoom);
    const y = Math.max(8, Math.min(slotPageH(slot) - 60, (e.clientY - r.top) / state.zoom));
    if (state.tool === 'code') {
      let cw = Math.min(440, PAGE_W - 8 - x);
      if (cw < 220) { x = PAGE_W - 228; cw = 220; }
      insertCodeBoxAt({ idx, x, y }, { anchor: 'point', width: cw });
      return;
    }
    let w = Math.min(300, PAGE_W - 8 - x);
    if (w < 140) { x = PAGE_W - 148; w = 140; }
    insertTextBoxAt({ idx, x, y }, { anchor: 'point', width: w });
  }
  function wireToolbar() {
    wireFloatingInsert();
    document.querySelectorAll('#tool-buttons [data-tool]').forEach((b) => {
      b.onclick = async () => {
        const tool = b.dataset.tool;
        if (tool === 'image') {
          const target = visibleInsertTarget();
          setTool('image');
          const res = await window.macNotes.dialog.openImage();
          if (res && !res.canceled) {
            await insertImageOnPage(res.name, res.dataBase64, target);
          }
          return;
        }
        setTool(tool);
        if (tool === 'text') toast('Click the page to add a text box');
        if (tool === 'code') toast('Click the page to add a code box');
      };
    });
    const colors = $('color-swatches');
    INK_COLORS.forEach((hex) => {
      const b = el('button', 'swatch' + (hex === state.color ? ' active' : ''));
      b.style.setProperty('--sw', hex); b.title = hex;
      b.onclick = () => {
        // While a text box is selected the palette recolours the
        // text only — the pen colour/engines stay untouched.
        if (state.selectedText) { updateSelectedText((t) => { t.color = hex; }); return; }
        state.color = hex;
        allEngines().forEach((eng) => eng.setColor(hex));
        colors.querySelectorAll('.swatch').forEach((x) => x.classList.toggle('active', x === b));
      };
      colors.appendChild(b);
    });
    const custom = el('input', 'swatch-input'); custom.type = 'color'; custom.value = '#C65D7B';
    custom.title = 'Custom colour';
    custom.oninput = () => {
      if (state.selectedText) {
        updateSelectedText((t) => { t.color = custom.value; }, 'text-color');
        return;
      }
      state.color = custom.value;
      allEngines().forEach((eng) => eng.setColor(custom.value));
    };
    colors.appendChild(custom);

    // Undo/redo act on the ACTIVE page's unified history (spread
    // right page and column pages included) — wired exactly once.
    $('btn-undo').onclick = () => pageUndoRedo('undo');
    $('btn-redo').onclick = () => pageUndoRedo('redo');
    const nibSelect = $('nib-select');
    if (nibSelect && window.DrawEngine && DrawEngine.CALLIGRAPHY_NIBS) {
      DrawEngine.CALLIGRAPHY_NIBS.forEach((nib) => {
        const opt = el('option', null, nib.label); opt.value = nib.id;
        nibSelect.appendChild(opt);
      });
      nibSelect.value = DrawEngine.calligraphyNib(state.nib).id;
      state.nib = nibSelect.value;
      nibSelect.onchange = () => {
        state.nib = nibSelect.value;
        try { localStorage.setItem('macnotes-nib', state.nib); } catch (e) { /* noop */ }
        allEngines().forEach((eng) => { if (eng.setCalligraphyNib) eng.setCalligraphyNib(state.nib); });
        toast('Nib: ' + DrawEngine.calligraphyNib(state.nib).label + ' — slow = deep ink, fast = light');
      };
    }

    $('size-range').oninput = (e) => setCurrentSize(e.target.value);
    syncSizeControls(); // show the restored pen size on startup
    $('tool-zoom-in').onclick = () => { state.zoom = Math.min(2.2, state.zoom + 0.15); applyZoom(); };
    $('tool-zoom-out').onclick = () => { state.zoom = Math.max(0.35, state.zoom - 0.15); applyZoom(); };
    $('stage').addEventListener('wheel', (e) => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        state.zoom = Math.max(0.35, Math.min(2.2, state.zoom + (e.deltaY < 0 ? 0.08 : -0.08)));
        applyZoom();
        return;
      }
      // Never hijack scroll inside panels/modals/editors, and
      // never while reading/presenting.
      if (!wheelPager || state.view !== 'notebook' || !state.currentNb ||
          state.reading.on || state.presenting) return;
      if ($('modal-root').firstChild) return;
      if (e.target.closest && e.target.closest(
        '.zoombox-panel,.scratch-panel,.code-box,button,input,textarea,select,[contenteditable="true"]')) return;
      if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) return; // horizontal pan stays native
      const stage = $('stage');
      if (!state.spread) {
        // Single view: the joined column scrolls natively, smooth
        // and unsnapped. Every wheel event feeds the end gate
        // (atEnd=false off the end / scrolling up / mid-stroke /
        // while an add is in flight resets it), so a momentum
        // tail at the end keeps extending the quiet period and
        // can never arm; only a push after ~900ms of no wheel
        // events accumulates toward adding exactly one page.
        const atEnd = !!(column.layout && window.PageGeometry.atColumnEnd(
          column.layout, stage.scrollTop - columnTop(), stage.clientHeight, 2));
        const busy = wheelBusy || column.endAddBusy ||
          allEngines().some((eng) =>
            eng._drawing || eng._erasing || eng._shapeDrag || eng._lassoLoop);
        if (columnEndGate && columnEndGate.feed(
            e.deltaY, e.deltaMode, performance.now(), atEnd && !busy)) {
          addPageAtColumnEnd();
        }
        return;
      }
      const maxScroll = stage.scrollHeight - stage.clientHeight;
      if (maxScroll > 2) {
        // Zoomed/tall page: pan natively until the edge, then turn.
        if (e.deltaY > 0 && stage.scrollTop < maxScroll - 2) return;
        if (e.deltaY < 0 && stage.scrollTop > 2) return;
      }
      e.preventDefault();
      if (wheelBusy || state.flipping) {
        wheelPager.hold(performance.now(), 250);
        return;
      }
      // Never turn mid-stroke (pen still down on either sheet).
      if (allEngines().some((eng) =>
          eng._drawing || eng._erasing || eng._shapeDrag || eng._lassoLoop)) return;
      const dir = wheelPager.feed(e.deltaY, e.deltaMode, performance.now());
      if (dir) wheelTurn(dir);
    }, { passive: false });
    wireTextFormat();
    wireCodeFormat();
    ['l', 'r'].forEach((slot) => {
      slotEls(slot).wrap.addEventListener('pointerdown',
        (e) => onSheetWrapPointerDown(slot, e));
    });
    $('stage').addEventListener('pointerdown', (e) => {
      if (e.target === $('stage') || e.target === $('page-row')) {
        deselectTextBox(); deselectCodeBox(); clearSelectedObject();
      }
    });
    // Click page edges to flip (only with pen-like tools, near the very edge).
    $('stage').addEventListener('pointerdown', (e) => {
      if (state.view !== 'notebook' || !e.altKey) return;
      const r = $('page-row').getBoundingClientRect();
      if (e.clientX < r.left + 26) navPage(-1);
      else if (e.clientX > r.right - 26) navPage(1);
    });
    $('btn-page-prev').onclick = () => navPage(-1);
    $('btn-page-next').onclick = () => navPage(1);
    $('btn-overview').onclick = overviewModal;
    $('btn-sticker').onclick = () => stickerModal(visibleInsertTarget());
    $('btn-page-template').onclick = pageTemplateModal;
    $('btn-versions').onclick = versionsModal;
    $('btn-export-png').onclick = exportCurrentPagePng;
    $('btn-export-pdf').onclick = exportNotebookPdf;
    // Export ▾ menu: the PNG/PDF buttons keep their handlers above;
    // this only opens/closes the small menu around them.
    const exportBtn = $('btn-export');
    const exportMenu = $('nb-export-menu');
    const setExportMenu = (open) => {
      exportMenu.classList.toggle('hidden', !open);
      exportBtn.setAttribute('aria-expanded', String(open));
    };
    exportBtn.onclick = (e) => {
      e.stopPropagation();
      setExportMenu(exportMenu.classList.contains('hidden'));
    };
    exportMenu.addEventListener('click', () => setExportMenu(false));
    document.addEventListener('click', (e) => {
      if (!exportMenu.classList.contains('hidden') && !exportMenu.contains(e.target)) setExportMenu(false);
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !exportMenu.classList.contains('hidden')) {
        setExportMenu(false);
        exportBtn.focus();
      }
    });
    $('btn-back-library').onclick = async () => {
      await saveCurrentPage();
      showView('home');
      await refreshLibrary();
    };
    $('btn-lock-notebook').onclick = async () => {
      await saveCurrentPage();
      try { await Store.lockNotebook(state.currentBc, state.currentNb.meta.id); } catch (e) { /* noop */ }
      toast('Notebook locked ');
      showView('home'); await refreshLibrary();
    };
    $('btn-add-page').onclick = () => insertPageAt(state.currentNb.pages.length);
    $('btn-add-page-pdf').onclick = async () => {
      const res = await window.macNotes.dialog.openPdf();
      if (!res || res.canceled) return;
      if (res.error) { toast('Couldn’t import PDF: ' + res.error); return; }
      try {
        const n = await addPdfPagesToNotebook(state.currentBc, state.currentNb.meta.id, res.name, res.dataBase64);
        state.currentNb = await Store.getNotebook(state.currentBc, state.currentNb.meta.id);
        renderPageList();
        await selectPage(state.currentNb.pages.length - n, true);
        toast('Added PDF — ' + n + (n === 1 ? ' page' : ' pages'));
      } catch (e) { toast('Couldn’t import PDF: ' + e.message); }
    };
    $('btn-delete-page').onclick = async () => {
      const page = currentPage(); if (!page) return;
      if (!window.confirm('Delete this page?')) return;
      try {
        await Store.deletePage(state.currentBc, state.currentNb.meta.id, page.id);
        state.currentNb = await Store.getNotebook(state.currentBc, state.currentNb.meta.id);
        state.currentPageIdx = Math.min(state.currentPageIdx, state.currentNb.pages.length - 1);
        renderPageList();
        await selectPage(state.currentPageIdx, true);
      } catch (e) { toast(e.message); }
    };
    // Drag & drop from Finder onto the page (or the floating bar):
    // image files insert centred on the drop point, on the page
    // under it; PDFs add pages as before. The target is captured
    // at drop time, before any async file reading.
    const stage = $('stage');
    const onDragOver = (e) => {
      if (!e.dataTransfer || !Array.from(e.dataTransfer.types || [])
          .includes('Files')) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
      stage.classList.add('drop-hl');
    };
    const onDrop = async (e) => {
      e.preventDefault(); stage.classList.remove('drop-hl');
      if (state.view !== 'notebook' || !state.currentNb) return;
      const dropTarget = targetFromClientPoint(e.clientX, e.clientY) ||
        visibleInsertTarget();
      let imageCount = 0;
      for (const file of e.dataTransfer.files) {
        if (/\.pdf$/i.test(file.name) || file.type === 'application/pdf') {
          try {
            const n = await addPdfPagesToNotebook(state.currentBc, state.currentNb.meta.id, file.name, await fileToBase64(file));
            state.currentNb = await Store.getNotebook(state.currentBc, state.currentNb.meta.id);
            renderPageList(); toast('Added ' + n + ' PDF ' + (n === 1 ? 'page' : 'pages'));
          } catch (err) { toast('Couldn’t import PDF: ' + err.message); }
        } else if (/^image\//.test(file.type) ||
            /\.(png|jpe?g|webp|gif)$/i.test(file.name)) {
          const cascade = imageCount * 24;
          imageCount++;
          await insertImageOnPage(file.name, await fileToBase64(file), {
            idx: dropTarget.idx,
            x: dropTarget.x + cascade,
            y: dropTarget.y + cascade,
          });
        }
      }
      if (imageCount) {
        toast(imageCount === 1 ? 'Image inserted at the drop point'
          : imageCount + ' images inserted at the drop point');
      }
    };
    [stage, $('floating-insert')].forEach((node) => {
      if (!node) return;
      node.addEventListener('dragover', onDragOver);
      node.addEventListener('dragleave', () =>
        stage.classList.remove('drop-hl'));
      node.addEventListener('drop', onDrop);
    });
  }

  /* ---------------- export ---------------- */
  /* Subtle credit line for exported pages, from the local profile.
     Drawn last (over paper/ink) on a soft white pill at the very
     bottom so it stays readable without hiding handwriting. No
     profile / no name -> no footer at all. Only exports ask for it;
     the AI tools composite without it so recognition stays clean.
     The name is resolved fresh from settings at export time (see
     resolveExportProfileName) and passed in explicitly, so the
     signature is always the real saved profile name — never a
     stale in-memory copy and never the placeholder word "you". */
  function exportFooterText(name) {
    const clean = String(name || '').trim();
    return clean ? 'This notebook was created by ' + clean + '!' : '';
  }
  function drawExportFooter(ctx, name, pageH) {
    if (name === undefined) {
      name = state.profile && state.profile.name;
    }
    let text = exportFooterText(name);
    if (!text) return false;
    ctx.save();
    ctx.font = 'italic 500 13.5px Georgia, "Times New Roman", serif';
    const maxW = PAGE_W - 96;
    while (ctx.measureText(text).width > maxW && text.length > 24) {
      text = text.slice(0, -2).trimEnd() + '…!';
    }
    const w = ctx.measureText(text).width;
    const padX = 12, h = 23, x = (PAGE_W - w) / 2 - padX, y = (pageH || PAGE_H) - h - 14;
    ctx.fillStyle = 'rgba(255, 251, 252, 0.88)';
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(x, y, w + padX * 2, h, h / 2);
    else ctx.rect(x, y, w + padX * 2, h);
    ctx.fill();
    ctx.fillStyle = 'rgba(122, 74, 94, 0.95)';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(text, PAGE_W / 2, y + h / 2 + 0.5);
    ctx.restore();
    return true;
  }
  /* Fresh profile name for an export: re-read settings.json (the
     same source Settings displays) instead of trusting whatever
     state.profile happened to hold, and refresh the in-memory
     profile + chip from it. Falls back to the in-memory profile
     only when the settings read itself fails. */
  async function resolveExportProfileName() {
    try {
      const s = await Store.getSettings();
      if (s && typeof s === 'object' && 'profile' in s) {
        state.profile = (s.profile && s.profile.name) ? s.profile : null;
        renderProfileChip();
        return state.profile ? state.profile.name.trim() : '';
      }
    } catch (e) { /* fall through to the in-memory profile */ }
    return state.profile && state.profile.name
      ? state.profile.name.trim() : '';
  }
  /* PDF docs by asset path, so presentation/export can render a PDF
     page that is not the one on screen. Cleared per notebook open. */
  const pdfDocCache = new Map();
  async function pdfDocFor(page) {
    if (!page.pdf || !page.pdf.file) return null;
    const idx = state.currentNb ? state.currentNb.pages.indexOf(page) : -1;
    if (idx >= 0 && slotOfIdx(idx) === 'r' && state.pdfDocR) return state.pdfDocR;
    if (page === currentPage() && state.pdfDoc) return state.pdfDoc;
    if (!pdfDocCache.has(page.pdf.file)) {
      const b64 = await Store.readAsset(state.currentBc, state.currentNb.meta.id, page.pdf.file);
      pdfDocCache.set(page.pdf.file, await window.PDF.load(b64ToBytes(b64)));
    }
    return pdfDocCache.get(page.pdf.file);
  }

  /* Load every inserted image on a page at its stored (original)
     resolution, keeping the exact source data URL so PDF export can
     embed that data unchanged instead of a downscaled flattening.
     Missing/broken images are skipped, as before. */
  async function loadInsertedImages(page) {
    const out = [];
    for (const img of page.images || []) {
      try {
        const src = img.dataUrl || ('data:' + mimeFromName(img.src) + ';base64,' +
          await Store.readAsset(state.currentBc, state.currentNb.meta.id, img.src));
        const im = await loadImageSrc(src);
        out.push({ img, src, im, x: img.x, y: img.y, w: img.w, h: img.h,
          naturalWidth: im.naturalWidth, naturalHeight: im.naturalHeight });
      } catch (e) { /* skip missing image */ }
    }
    return out;
  }

  /* Composite one page in layers at opts.scale (default 1 = 794px
     wide): `bottom` is paper/PDF + ink, `images` are the inserted
     pictures (original data + natural size + page rect), `top` is
     stickers + text + code (+ the opt-in export footer) on
     transparency. Keeping inserted images out of the flattened
     layers is what lets export give ONLY them their original
     resolution while ink/everything else stays exactly as rendered
     at scale 1. Visible spread sheets are synced from their engines
     first, so any page can be composited. */
  async function compositePageLayers(page, opts) {
    if (typeof opts === 'number') opts = { scale: opts };
    opts = opts || {};
    const k = opts.scale || 1;
    if (state.currentNb && state.view === 'notebook') syncVisibleIntoPages();
    // PDF pages composite at their true aspect ratio (width 794,
    // height by ratio); normal pages stay A4.
    let pageH = pageHOf(page);
    let legacyScaleY = 1;
    let pdfTmp = null;
    if (page.kind === 'pdf') {
      try {
        const doc = await pdfDocFor(page);
        if (doc) {
          const psize = await window.PDF.getPageSize(doc, page.pdf.pageIndex || 0);
          pageH = window.PageGeometry
            ? window.PageGeometry.heightForPdfSize(psize.width, psize.height)
            : PAGE_H;
          // Not-yet-migrated legacy page: annotations are still in
          // stretched-A4 space; rescale them onto the true ratio.
          if (window.PageGeometry && window.PageGeometry.isLegacyPdfPage(page)) {
            legacyScaleY = pageH / PAGE_H;
          }
          pdfTmp = document.createElement('canvas');
          await window.PDF.renderPage(doc, page.pdf.pageIndex || 0, pdfTmp, PAGE_W * k / psize.width);
        }
      } catch (e) { pdfTmp = null; /* fall through to paper */ }
    }
    const bottom = document.createElement('canvas');
    bottom.width = Math.round(PAGE_W * k); bottom.height = Math.round(pageH * k);
    const bctx = bottom.getContext('2d');
    bctx.scale(k, k);
    let drewPdf = false;
    if (pdfTmp) {
      bctx.fillStyle = '#ffffff'; bctx.fillRect(0, 0, PAGE_W, pageH);
      bctx.drawImage(pdfTmp, 0, 0, PAGE_W, pageH);
      drewPdf = true;
    }
    if (!drewPdf) {
      const pp = pagePaper(page);
      if (pp.template === 'image' && pp.image) await window.Paper.ensureImage(pp.image);
      window.Paper.draw(bctx, PAGE_W, pageH, pp);
    }
    bctx.save();
    if (legacyScaleY !== 1) bctx.scale(1, legacyScaleY);
    renderStrokesTo(bctx, page.strokes || [], 1);
    bctx.restore();

    const images = await loadInsertedImages(page);
    if (legacyScaleY !== 1) {
      images.forEach((it) => { it.y *= legacyScaleY; it.h *= legacyScaleY; });
    }

    const top = document.createElement('canvas');
    top.width = bottom.width; top.height = bottom.height;
    const tctx = top.getContext('2d');
    tctx.scale(k, k);
    tctx.save();
    if (legacyScaleY !== 1) tctx.scale(1, legacyScaleY);
    for (const st of page.stickers || []) {
      let im = null;
      if (st.kind !== 'washi' && typeof st.content === 'string' &&
          st.content.indexOf('data:image/') === 0) {
        try { im = await loadImageSrc(st.content); } catch (e) { im = null; }
      }
      drawStickerTo(tctx, st, im);
    }
    if (window.MacNotesTextBox) {
      await window.MacNotesTextBox.ensureFontsLoaded(page.texts || []);
    }
    drawTextsAndCodeTo(tctx, page);
    tctx.restore();
    if (opts.footer) drawExportFooter(tctx, opts.footerName, pageH);
    return { bottom, top, images, pageH, scale: k };
  }

  /* Flatten layers onto one canvas. `baseScale` is how much the
     bottom/top layers are enlarged from their rendered size: 1 for
     the normal composite, >1 only for hi-res-image PNG export,
     where the base layers are nearest-neighbour enlarged (their
     pixels replicated, never re-rendered or smoothed) and inserted
     images are drawn from their original data at that scale. */
  function flattenPageLayers(layers, baseScale) {
    const k = layers.scale * baseScale;
    const out = document.createElement('canvas');
    out.width = Math.round(PAGE_W * k);
    out.height = Math.round(layers.pageH * k);
    const ctx = out.getContext('2d');
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(layers.bottom, 0, 0, out.width, out.height);
    ctx.imageSmoothingEnabled = true;
    if (ctx.imageSmoothingQuality) ctx.imageSmoothingQuality = 'high';
    for (const it of layers.images) {
      ctx.drawImage(it.im, it.x * k, it.y * k, it.w * k, it.h * k);
    }
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(layers.top, 0, 0, out.width, out.height);
    return out;
  }

  /* Composite one page onto a fresh canvas. opts: {footer, scale}
     or a bare scale number; scale 1 = 794x1123, presentation
     renders at 2. The profile footer is opt-in (exports only,
     never AI/presentation). */
  async function compositePageCanvas(page, opts) {
    const layers = await compositePageLayers(page, opts);
    return flattenPageLayers(layers, 1);
  }

  /* Scale at which every inserted image is drawn at (at least) its
     natural pixel size. Capped so a tiny-placed huge photo cannot
     allocate an unbounded canvas: at most 16384px on a side and
     ~64M pixels total (still >=8x on A4, far beyond the old 1x). */
  function exportImageScale(images, pageH) {
    let k = 1;
    for (const it of images || []) {
      if (it.w > 0 && it.naturalWidth) k = Math.max(k, it.naturalWidth / it.w);
      if (it.h > 0 && it.naturalHeight) k = Math.max(k, it.naturalHeight / it.h);
    }
    k = Math.min(k, 16384 / PAGE_W, 16384 / Math.max(1, pageH || PAGE_H),
      Math.sqrt(64e6 / (PAGE_W * Math.max(1, pageH || PAGE_H))));
    return Math.max(1, k);
  }

  /* PNG export canvas: paper/ink/stickers/text/code/footer are the
     exact scale-1 render (nearest-neighbour enlarged only), while
     inserted images are drawn from their original data at native
     resolution — no pixelation when zooming into them, and ink is
     unchanged. Pages without a hi-res inserted image export at the
     same 794px width as before. */
  async function exportPagePngCanvas(page, opts) {
    const layers = await compositePageLayers(page,
      Object.assign({}, opts, { scale: 1 }));
    const k = exportImageScale(layers.images, layers.pageH);
    const out = flattenPageLayers(layers, k);
    out._exportScale = k;
    out._exportImages = layers.images.map((it) => ({
      x: it.x, y: it.y, w: it.w, h: it.h,
      naturalWidth: it.naturalWidth, naturalHeight: it.naturalHeight,
    }));
    return out;
  }

  /* ---------------- presentation mode ----------------
     Fullscreen, one page at a time. Click the right/left side (or
     use →/Space and ←) to move; Esc exits and lands back on the
     last page shown. Pages are composited at 2x and cached, with
     the next page pre-rendered. */
  async function presentRender(idx) {
    const pres = state.presenting;
    if (!pres || !state.currentNb) return;
    // Capture the target: compositing is async, and stepping again
    // (or exiting) while it runs must not paint this page over the
    // newer one, nor append a not-yet-cached canvas.
    const target = Math.max(0, Math.min(idx, state.currentNb.pages.length - 1));
    pres.idx = target;
    const page = state.currentNb.pages[target];
    if (!pres.cache.has(target)) {
      pres.cache.set(target, await compositePageCanvas(page, 2));
    }
    if (state.presenting !== pres || pres.idx !== target) return;
    const holder = $('present-page');
    holder.innerHTML = '';
    holder.appendChild(pres.cache.get(target));
    $('present-counter').textContent =
      state.currentNb.meta.title + ' · Page ' + (target + 1) +
     ' / ' + state.currentNb.pages.length;
    $('present-prev').disabled = target === 0;
    $('present-next').disabled = target === state.currentNb.pages.length - 1;
    const next = target + 1;
    if (next < state.currentNb.pages.length && !pres.cache.has(next)) {
      compositePageCanvas(state.currentNb.pages[next], 2)
        .then((cv) => { if (state.presenting === pres) pres.cache.set(next, cv); })
        .catch(() => {});
    }
  }
  async function startPresentation() {
    if (!state.currentNb || state.presenting) return;
    // Claim the mode before the async save, so a double-click on
    // Present cannot start two presentations.
    const pres = { idx: state.currentPageIdx, cache: new Map() };
    state.presenting = pres;
    try { await saveCurrentPage(); } catch (e) {
      if (state.presenting === pres) state.presenting = null;
      throw e;
    }
    if (state.presenting !== pres) return; // exited while saving
    $('present-overlay').classList.remove('hidden');
    await presentRender(state.currentPageIdx);
    const overlay = $('present-overlay');
    if (overlay.requestFullscreen) {
      try { await overlay.requestFullscreen(); } catch (e) { /* overlay alone still presents */ }
    }
  }
  async function stopPresentation() {
    const pres = state.presenting;
    if (!pres) return;
    state.presenting = null;
    $('present-overlay').classList.add('hidden');
    if (document.fullscreenElement) {
      try { await document.exitFullscreen(); } catch (e) { /* noop */ }
    }
    if (pres.idx !== state.currentPageIdx) await selectPage(pres.idx);
  }
  function presentStep(dir) {
    if (!state.presenting) return;
    presentRender(state.presenting.idx + dir);
  }
  function wirePresentation() {
    $('btn-present').onclick = startPresentation;
    $('present-prev').onclick = (e) => { e.stopPropagation(); presentStep(-1); };
    $('present-next').onclick = (e) => { e.stopPropagation(); presentStep(1); };
    $('present-exit').onclick = (e) => { e.stopPropagation(); stopPresentation(); };
    $('present-overlay').addEventListener('click', (e) => {
      if (e.target.closest('.present-hud')) return;
      presentStep(e.clientX > window.innerWidth / 2 ? 1 : -1);
    });
    // Esc in fullscreen leaves fullscreen natively; treat that as
    // leaving the presentation too.
    document.addEventListener('fullscreenchange', () => {
      if (state.presenting && !document.fullscreenElement &&
          !$('present-overlay').classList.contains('hidden') &&
          state.presenting.wasFullscreen) {
        stopPresentation();
      }
      if (state.presenting && document.fullscreenElement) {
        state.presenting.wasFullscreen = true;
      }
    });
  }

  async function exportCurrentPagePng() {
    await saveCurrentPage();
    const footerName = await resolveExportProfileName();
    const canvas = await exportPagePngCanvas(currentPage(),
      { footer: true, footerName });
    const name = (state.currentNb.meta.title + '-page-' + (state.currentPageIdx + 1) + '.png').replace(/[\\/:*?"<>|]/g, '_');
    await window.macNotes.export.savePng(canvas.toDataURL('image/png'), name);
    toast('PNG exported');
  }
  /* Print DOM for PDF export: one layered A4 sheet per page
     (bottom paper/ink, inserted images at original data, top
     stickers/text/code/footer). See exportNotebookPdf. */
  function buildExportPrintRoot(sheets) {
    const printRoot = el('div'); printRoot.id = 'print-root';
    sheets.forEach((sheet, i) => {
      /* One A4 sheet per page, sized in mm (px sizing let
         Chromium's print layout scale/crop the sheet). The sheet
         keeps its own aspect ratio — PDF pages are not stretched
         to A4; a long page fits the sheet height instead. No break
         after the last page (would add a blank page). */
      const mmH = Math.min(297, 210 * sheet.pageH / PAGE_W);
      const mmW = mmH * PAGE_W / sheet.pageH;
      const pageEl = el('div', 'print-page');
      pageEl.style.cssText = 'position:relative;overflow:hidden;' +
        'width:' + mmW + 'mm;height:' + mmH + 'mm;' +
        (i < sheets.length - 1 ? 'page-break-after:always;' : '');
      const layerImg = (src, css) => {
        const im = document.createElement('img');
        im.style.cssText = 'position:absolute;display:block;' + css;
        im.src = src;
        pageEl.appendChild(im);
        return im;
      };
      layerImg(sheet.bottom, 'left:0;top:0;width:100%;height:100%;');
      for (const it of sheet.images) {
        layerImg(it.src,
          'left:' + (it.x / PAGE_W * 100) + '%;' +
          'top:' + (it.y / sheet.pageH * 100) + '%;' +
          'width:' + (it.w / PAGE_W * 100) + '%;' +
          'height:' + (it.h / sheet.pageH * 100) + '%;');
      }
      layerImg(sheet.top, 'left:0;top:0;width:100%;height:100%;');
      printRoot.appendChild(pageEl);
    });
    return printRoot;
  }
  async function exportNotebookPdf() {
    await saveCurrentPage();
    const pages = state.currentNb.pages;
    const keepIdx = state.currentPageIdx;
    const wasSpread = state.spread;
    if (wasSpread) await setSpread(false);
    const footerName = await resolveExportProfileName();
    if (!footerName) {
      toast('No profile yet — this PDF will not be signed. ' +
        'Create a profile in Settings to sign exported notebooks.');
    }
    /* Layered sheets: bottom (paper/ink) and top (stickers/text/
       code/footer) are the exact scale-1 renders, while each
       inserted image is placed as its own <img> carrying its
       ORIGINAL data at its page rect — Chromium embeds it at
       native pixel size in the PDF, so zooming into it does not
       pixelate, and ink/everything else is unchanged. */
    const sheets = [];
    for (let i = 0; i < pages.length; i++) {
      await selectPage(i, true);
      const layers = await compositePageLayers(pages[i],
        { footer: true, footerName, scale: 1 });
      sheets.push({
        bottom: layers.bottom.toDataURL('image/png'),
        top: layers.top.toDataURL('image/png'),
        images: layers.images, pageH: layers.pageH,
      });
    }
    await selectPage(keepIdx, true);
    if (wasSpread) await setSpread(true);
    const printRoot = buildExportPrintRoot(sheets);
    document.body.classList.add('printing');
    document.body.appendChild(printRoot);
    /* printToPDF must not race image decoding, or a page can print
       blank / without its footer. */
    await Promise.all([...printRoot.querySelectorAll('img')]
      .map((im) => im.decode().catch(() => {})));
    try {
      const name = (state.currentNb.meta.title + '.pdf').replace(/[\\/:*?"<>|]/g, '_');
      await window.macNotes.export.notebookPdf(name);
      toast('PDF exported');
    } finally {
      printRoot.remove();
      document.body.classList.remove('printing');
    }
  }


  /* ---------------- reading mode ----------------
     Flip through the notebook like a book: fullscreen-ish overlay,
     3D leaf turn, synthesized paper sound (WebAudio noise, no audio
     asset, mutable), keyboard / swipe / page-edge click. The page
     image is the same composite used for PNG export, so paper,
     ink (incl. calligraphy gradients), images, stickers and text
     all show exactly as written. */
  function readingMuted() {
    try { return localStorage.getItem('macnotes-reading-muted') === '1'; } catch (e) { return false; }
  }
  function updateReadingSoundBtn() {
    const btn = $('btn-reading-sound');
 if (btn) btn.innerHTML = '<span class="mn-ic">' + window.MNIcon(state.reading.muted ? 'mute' : 'volume') + '</span> ' + (state.reading.muted ? 'Sound off' : 'Sound on');
  }
  function playPaperSound() {
    if (state.reading.muted) return;
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      if (!state.reading.audio) state.reading.audio = new Ctx();
      const ctx = state.reading.audio;
      if (ctx.state === 'suspended') ctx.resume();
      const plan = window.InkReading ? InkReading.paperSoundPlan()
        : { duration: 0.42, gain: [{ t: 0, v: 0 }, { t: 0.2, v: 0.85 }, { t: 0.42, v: 0 }],
            filterHz: [{ t: 0, v: 500 }, { t: 0.2, v: 1700 }, { t: 0.42, v: 650 }],
            filterQ: 0.9, peakGain: 0.16 };
      const len = Math.max(1, Math.floor(ctx.sampleRate * plan.duration));
      const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      let last = 0;
      for (let i = 0; i < len; i++) {
        // Slightly pink-ish noise reads as paper, white noise as hiss.
        const white = Math.random() * 2 - 1;
        last = last * 0.72 + white * 0.28;
        data[i] = last * 2.4;
      }
      const src = ctx.createBufferSource(); src.buffer = buffer;
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass'; filter.Q.value = plan.filterQ;
      const gain = ctx.createGain();
      const t0 = ctx.currentTime;
      plan.filterHz.forEach((k, i) => {
        if (i === 0) filter.frequency.setValueAtTime(k.v, t0 + k.t);
        else filter.frequency.linearRampToValueAtTime(k.v, t0 + k.t);
      });
      plan.gain.forEach((k, i) => {
        if (i === 0) gain.gain.setValueAtTime(k.v * plan.peakGain, t0 + k.t);
        else gain.gain.linearRampToValueAtTime(k.v * plan.peakGain, t0 + k.t);
      });
      src.connect(filter); filter.connect(gain); gain.connect(ctx.destination);
      src.start(t0); src.stop(t0 + plan.duration + 0.05);
    } catch (e) { /* sound is decoration; never break the flip */ }
  }
  async function readingPageImage(idx) {
    if (idx !== state.currentPageIdx) await selectPage(idx, true);
    const page = currentPage();
    const canvas = await compositePageCanvas(page);
    return canvas.toDataURL('image/png');
  }
  function updateReadingChrome() {
    const count = state.currentNb ? state.currentNb.pages.length : 0;
    $('reading-title').textContent = state.currentNb ? state.currentNb.meta.title : 'Reading';
    $('reading-page-label').textContent = 'Page ' + (state.reading.idx + 1) + ' of ' + count;
    $('btn-reading-prev').disabled = state.reading.idx <= 0;
    $('btn-reading-next').disabled = state.reading.idx >= count - 1;
  }
  async function openReading() {
    if (!state.currentNb || state.reading.on) return;
    await saveCurrentPage();
    state.reading.on = true;
    syncFloatingInsertBar();
    state.reading.idx = state.currentPageIdx;
    state.reading.muted = readingMuted();
    state.reading.wasFullscreen = false;
    updateReadingSoundBtn();
    $('reading-mode').classList.remove('hidden');
    $('reading-leaf').classList.add('hidden');
    updateReadingChrome();
    try {
      $('reading-page-img').src = await readingPageImage(state.reading.idx);
    } catch (e) {
      state.reading.on = false;
      $('reading-mode').classList.add('hidden');
      toast('Couldn’t open reading mode: ' + e.message);
      return;
    }
    const overlay = $('reading-mode');
    if (overlay.requestFullscreen) {
      try { await overlay.requestFullscreen(); } catch (e) { /* overlay alone is fullscreen-ish */ }
    }
  }
  async function closeReading() {
    if (!state.reading.on) return;
    state.reading.on = false;
    syncFloatingInsertBar();
    state.reading.flipping = false;
    $('reading-mode').classList.add('hidden');
    $('reading-leaf').classList.add('hidden');
    if (document.fullscreenElement && document.exitFullscreen) {
      try { await document.exitFullscreen(); } catch (e) { /* noop */ }
    }
    // Land back in the notebook on the page you stopped reading.
    if (state.currentNb) {
      await selectPage(state.reading.idx, true);
      renderPageList();
    }
  }
  async function turnReading(delta) {
    if (!state.reading.on || state.reading.flipping || !state.currentNb) return;
    const count = state.currentNb.pages.length;
    const target = window.InkReading
      ? InkReading.readingStep(state.reading.idx, delta, count)
      : Math.max(0, Math.min(count - 1, state.reading.idx + delta));
    if (target === state.reading.idx) return;
    state.reading.flipping = true;
    const oldSrc = $('reading-page-img').src;
    try {
      const newSrc = await readingPageImage(target);
      state.reading.idx = target;
      $('reading-page-img').src = newSrc;
      const leaf = $('reading-leaf');
      $('reading-leaf-img').src = oldSrc;
      leaf.className = 'reading-leaf ' + (delta > 0 ? 'next' : 'prev');
      updateReadingChrome();
      playPaperSound();
      setTimeout(() => {
        leaf.classList.add('hidden');
        state.reading.flipping = false;
      }, 660);
    } catch (e) {
      state.reading.flipping = false;
      toast('Couldn’t turn the page: ' + e.message);
    }
  }
  function wireReading() {
    $('btn-reading').onclick = openReading;
    $('btn-reading-exit').onclick = closeReading;
    $('btn-reading-prev').onclick = () => turnReading(-1);
    $('btn-reading-next').onclick = () => turnReading(1);
    $('btn-reading-sound').onclick = () => {
      state.reading.muted = !state.reading.muted;
      try { localStorage.setItem('macnotes-reading-muted', state.reading.muted ? '1' : '0'); } catch (e) { /* noop */ }
      updateReadingSoundBtn();
      if (!state.reading.muted) playPaperSound();
    };
    document.addEventListener('keydown', (e) => {
      if (!state.reading.on) return;
      if (e.key === 'Escape') { e.preventDefault(); closeReading(); }
      else if (e.key === 'ArrowRight' || e.key === 'PageDown' || e.key === ' ') {
        e.preventDefault(); turnReading(1);
      } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
        e.preventDefault(); turnReading(-1);
      } else if (e.key === 'Home') { e.preventDefault(); turnReading(-state.reading.idx); }
      else if (e.key === 'End' && state.currentNb) {
        e.preventDefault();
        turnReading(state.currentNb.pages.length - 1 - state.reading.idx);
      }
    });
    const book = $('reading-book');
    const readPager = window.PageGeometry
      ? window.PageGeometry.createWheelPager() : null;
    book.addEventListener('wheel', (e) => {
      if (!state.reading.on || !readPager) return;
      if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
      e.preventDefault();
      if (state.reading.flipping) { readPager.hold(performance.now(), 250); return; }
      const dir = readPager.feed(e.deltaY, e.deltaMode, performance.now());
      if (dir) {
        turnReading(dir); // clamps at both ends; reading never adds pages
        readPager.hold(performance.now(), 900);
      }
    }, { passive: false });
    let down = null;
    book.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY }; });
    book.addEventListener('pointerup', (e) => {
      if (!down || !state.reading.on) return;
      const dx = e.clientX - down.x, dy = e.clientY - down.y;
      down = null;
      const dir = window.InkReading ? InkReading.swipeDirection(dx, dy) : 0;
      if (dir) { turnReading(dir); return; }
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) {
        // Click a page edge to turn, like tapping a book corner.
        const r = book.getBoundingClientRect();
        const rel = (e.clientX - r.left) / Math.max(1, r.width);
        if (rel > 0.78) turnReading(1);
        else if (rel < 0.22) turnReading(-1);
      }
    });
    document.addEventListener('fullscreenchange', () => {
      if (document.fullscreenElement === $('reading-mode')) {
        state.reading.wasFullscreen = true;
      } else if (state.reading.on && state.reading.wasFullscreen && !document.fullscreenElement) {
        // Esc left fullscreen: treat it as leaving reading mode.
        state.reading.wasFullscreen = false;
        closeReading();
      }
    });
  }
  /* ---------------- subject leaderboard ----------------
     Ranked by hand-picked subject study time only (timer sessions);
     study time is no longer credited per open notebook. Legacy
     heartbeat time shows under 'Uncategorized' (backend). */
  function formatStudy(minutes) {
    if (!minutes) return '0 min';
    if (minutes < 60) return minutes + ' min';
    const h = Math.floor(minutes / 60);
    const m = minutes % 60;
    return h + 'h' + (m ? ' ' + m + 'm' : '');
  }

  async function leaderboardModal() {
 const modal = openModal('Subject leaderboard',
      'Ranked by study time per subject, from your timer sessions. Just you against you.', true);
    const toggle = el('div', 'row-gap rank-toggle');
    const monthBtn = el('button', 'pill-btn solid', 'This month');
    const allBtn = el('button', 'pill-btn', 'All time');
    toggle.append(monthBtn, allBtn);
    const body = el('div', 'rank-body');
    modal.body.append(toggle, body);
    const closeBtn = el('button', 'pill-btn solid', 'Close');
    closeBtn.onclick = closeModal;
    modal.actions.appendChild(closeBtn);

    async function render(period) {
      monthBtn.classList.toggle('solid', period === 'month');
      allBtn.classList.toggle('solid', period === 'all');
      body.innerHTML = '';
      body.appendChild(el('p', 'muted', 'Counting your study time…'));
      let data;
      try { data = await Store.leaderboard(period); }
      catch (e) {
        body.innerHTML = '';
        body.appendChild(el('p', 'muted', 'Leaderboard needs a newer backend: ' + e.message));
        return;
      }
      body.innerHTML = '';
      const rows = (data && data.rows) || [];
      if (!rows.length) {
        body.appendChild(el('div', 'rank-empty',
          period === 'month'
 ?'No study time logged this month yet — pick a subject and start the timer.'
 :'No study time logged yet — pick a subject and start the timer.'));
        return;
      }
      body.appendChild(el('p', 'muted small rank-totals',
        'Total: ' + formatStudy(data.totals.studyMinutes) + ' studied'));
      // Podium: 2nd, 1st, 3rd (visual order), then the rest as a list.
 const medals = ['','',''];
      const podium = el('div', 'rank-podium');
      [rows[1], rows[0], rows[2]].forEach((row) => {
        if (!row) { podium.appendChild(el('div', 'rank-pod rank-pod-empty')); return; }
        const pod = el('div', 'rank-pod rank-pod-' + row.rank);
        const cover = el('div', 'rank-cover');
        if (row.color) cover.style.background = row.color;
        cover.textContent = (row.category || '?').slice(0, 1).toUpperCase();
        pod.append(
          el('div', 'rank-medal', medals[row.rank - 1]),
          cover,
          el('span', 'rank-pod-title subject-name', row.category),
          el('span', 'muted small', formatStudy(row.studyMinutes)),
          el('div', 'rank-stand', String(row.rank)),
        );
        podium.appendChild(pod);
      });
      body.appendChild(podium);
      const max = rows[0].studySeconds || 1;
      const list = el('div', 'rank-list');
      rows.forEach((row) => {
        const item = el('div', 'rank-row');
        const dot = el('span', 'rank-dot');
        if (row.color) dot.style.background = row.color;
        const main = el('div', 'grow');
        const titleLine = el('div', 'rank-title-line');
        titleLine.appendChild(el('span', 'subject-name',
          row.rank + '. ' + row.category));
        const bar = el('div', 'rank-bar');
        const fill = el('div', 'rank-bar-fill');
        fill.style.width = Math.max(3, Math.round((row.studySeconds / max) * 100)) + '%';
        if (row.color) fill.style.background = row.color;
        bar.appendChild(fill);
        main.append(titleLine, bar);
        item.append(dot, main, el('span', 'rank-meta',
          formatStudy(row.studyMinutes) + ' · ' + row.sessions +
          (row.sessions === 1 ? ' session' : ' sessions')));
        list.appendChild(item);
      });
      body.appendChild(list);
    }
    monthBtn.onclick = () => render('month');
    allBtn.onclick = () => render('all');
    render('month');
  }

  /* ---------------- morning quote card ----------------
     Shown once on the first open of each day (settings.lastQuoteDate),
     unless turned off in Settings. Quotes are bundled (quotes.js). */
  function showQuoteCard() {
    if (!window.MacNotesQuotes) return;
    let quote = window.MacNotesQuotes.quoteOfDay(dateKey(new Date()));
    const back = el('div', 'modal-backdrop quote-backdrop');
    const card = el('div', 'quote-card');
    const hour = new Date().getHours();
 const greeting = hour < 12 ?'Good morning': (hour < 18 ?'Good afternoon':'Good evening');
    const text = el('p', 'quote-text');
    const author = el('p', 'quote-author');
    function paint() {
      text.textContent = '“' + quote.text + '”';
      author.textContent = quote.author ? '— ' + quote.author : '';
      author.classList.toggle('hidden', !quote.author);
    }
    paint();
 const shuffleBtn = el('button','pill-btn','New quote');
    shuffleBtn.onclick = () => { quote = window.MacNotesQuotes.randomQuote(quote.index); paint(); };
 const startBtn = el('button','pill-btn solid','Start studying');
    const dismiss = () => back.remove();
    startBtn.onclick = dismiss;
    const offBtn = el('button', 'quote-off', 'Don’t show these again');
    offBtn.onclick = async () => {
      state.settings.morningQuote = false;
      try { await Store.saveSettings({ morningQuote: false }); } catch (e) { /* session only */ }
      dismiss();
      toast('Morning quotes off — turn them back on in Settings');
    };
    const actions = el('div', 'quote-actions');
    actions.append(shuffleBtn, startBtn);
    card.append(el('div', 'quote-greeting', greeting), text, author, actions, offBtn);
    back.appendChild(card);
    back.addEventListener('pointerdown', (e) => { if (e.target === back) dismiss(); });
    $('modal-root').appendChild(back);
    startBtn.focus();
  }

  async function maybeShowMorningQuote() {
    if (state.settings.morningQuote === false) return;
    const today = dateKey(new Date());
    if (state.settings.lastQuoteDate === today) return;
    state.settings.lastQuoteDate = today;
    try { await Store.saveSettings({ lastQuoteDate: today }); } catch (e) { /* older backend */ }
    showQuoteCard();
  }

  /* ---------------- settings: backup + shortcuts ---------------- */
  async function loadSettings() {
    try {
      const s = await Store.getSettings();
      if (s && typeof s === 'object') {
        state.settings = {
          autoBackup: !!s.autoBackup,
          backupFolder: s.backupFolder || '',
          backupIntervalHours: [1, 3, 6, 12, 24].includes(s.backupIntervalHours) ? s.backupIntervalHours : 1,
          backupKeepRecent: s.backupKeepRecent || 24,
          backupKeepDaily: s.backupKeepDaily == null ? 7 : s.backupKeepDaily,
          morningQuote: s.morningQuote !== false,
          lastQuoteDate: s.lastQuoteDate || null,
          shortcuts: Array.isArray(s.shortcuts) ? s.shortcuts : [],
        };
        state.profile = (s.profile && s.profile.name) ? s.profile : null;
        state.profilePromptDismissed = !!s.profilePromptDismissed;
        state.settingsLoaded = true;
      }
    } catch (e) { /* older backend: defaults, and no profile prompt */ }
    applyProfileAccent();
    renderProfileChip();
  }

  /* ---------------- profile (Create Profile) ----------------
     Local only, stored in settings.json via saveSettings patches
     ({profile, profilePromptDismissed}); other settings keys are
     untouched by those patches. First launch with no profile shows
     a friendly, skippable prompt; "Later" is remembered so it never
     nags, and Settings always keeps a Create/Edit entry. */
  function profileInitial(name) {
    const clean = String(name || '').trim();
    return clean ? clean[0].toUpperCase() : '?';
  }
  function avatarElement(profile, cls) {
    const a = el('span', 'profile-avatar' + (cls ? ' ' + cls : ''));
    const accent = (profile && profile.accent) || PROFILE_ACCENTS[0];
    a.style.backgroundColor = accent;
    if (profile && profile.avatarDataUrl) {
      const img = document.createElement('img');
      img.src = profile.avatarDataUrl; img.alt = '';
      a.appendChild(img);
    } else {
      a.textContent = profileInitial(profile && profile.name);
      a.style.color = luminance(accent) > 0.62 ? '#5A3A4A' : '#FFFFFF';
    }
    return a;
  }
  function applyProfileAccent() {
    const root = document.documentElement;
    if (state.profile && /^#[0-9a-f]{6}$/i.test(state.profile.accent || '')) {
      root.style.setProperty('--accent', state.profile.accent);
    } else {
      root.style.removeProperty('--accent');
    }
  }
  function renderProfileChip() {
    const chip = $('profile-chip');
    if (!chip) return;
    chip.innerHTML = '';
    if (!state.profile) { chip.classList.add('hidden'); return; }
    chip.appendChild(avatarElement(state.profile, 'small'));
    chip.appendChild(el('span', 'profile-chip-name', state.profile.name));
    chip.title = 'Your profile — click to edit';
    chip.classList.remove('hidden');
  }
  async function persistProfile(profile, dismissed) {
    const saved = await Store.saveSettings({
      profile: profile || null,
      profilePromptDismissed: !!dismissed,
    });
    state.profile = (saved && saved.profile && saved.profile.name)
      ? saved.profile : (profile || null);
    state.profilePromptDismissed = saved && 'profilePromptDismissed' in saved
      ? !!saved.profilePromptDismissed : !!dismissed;
    applyProfileAccent();
    renderProfileChip();
  }
  /* Downscale a picked photo to a 256px centre-cropped square so
     settings.json stays small; returns a JPEG data URL. */
  function avatarDataUrlFromImage(name, dataBase64) {
    const src = 'data:' + mimeFromName(name) + ';base64,' + dataBase64;
    return new Promise((resolve, reject) => {
      const im = new Image();
      im.onload = () => {
        const side = Math.min(im.naturalWidth, im.naturalHeight);
        if (!side) { reject(new Error('That image could not be read')); return; }
        const cv = document.createElement('canvas');
        cv.width = 256; cv.height = 256;
        const ctx = cv.getContext('2d');
        ctx.fillStyle = '#FFFFFF'; ctx.fillRect(0, 0, 256, 256);
        ctx.drawImage(im, (im.naturalWidth - side) / 2, (im.naturalHeight - side) / 2,
          side, side, 0, 0, 256, 256);
        resolve(cv.toDataURL('image/jpeg', 0.85));
      };
      im.onerror = () => reject(new Error('That image could not be read'));
      im.src = src;
    });
  }
  function profileModal(opts) {
    const firstRun = !!(opts && opts.firstRun);
    const onDone = (opts && opts.onDone) || null;
    const existing = state.profile;
    const modal = openModal(
      existing ? 'Your profile' : 'Create your profile',
      firstRun
        ? 'Welcome to your library  Add your name and it will sign your exported notebooks — “This notebook was created by <your name>!” You can skip this and set it up later in Settings.'
        : 'Your name signs exported notebooks — “This notebook was created by <your name>!” — and your accent colour tints the app. Stored only on this computer.',
      false);
    modal.box.classList.add('profile-modal');
    let name = existing ? existing.name : '';
    let accent = (existing && existing.accent) || PROFILE_ACCENTS[0];
    let avatarDataUrl = (existing && existing.avatarDataUrl) || null;

    const preview = el('div', 'profile-preview');
    const renderPreview = () => {
      preview.innerHTML = '';
      preview.appendChild(avatarElement({ name, accent, avatarDataUrl }, 'large'));
      const text = el('div', 'grow');
      text.appendChild(el('b', null, name.trim() || 'Your name'));
      text.appendChild(el('div', 'muted small',
        avatarDataUrl ? 'Photo avatar' : 'Initial avatar — or pick a photo'));
      preview.appendChild(text);
    };
    modal.body.appendChild(preview);
    renderPreview();

    const nameInput = el('input'); nameInput.type = 'text';
    nameInput.value = name; nameInput.maxLength = 60;
    nameInput.placeholder = 'Your name…';
    nameInput.setAttribute('aria-label', 'Profile name');
    nameInput.addEventListener('input', () => { name = nameInput.value; renderPreview(); });
    modal.body.appendChild(field('Name', nameInput));

    const photoRow = el('div', 'row-gap');
    const pickBtn = el('button', 'pill-btn', ' Choose photo…');
    pickBtn.type = 'button';
    pickBtn.onclick = async () => {
      try {
        const res = await window.macNotes.dialog.openImage();
        if (!res || res.canceled) return;
        avatarDataUrl = await avatarDataUrlFromImage(res.name, res.dataBase64);
        renderPreview(); syncPhotoButtons();
      } catch (e) { toast(e.message); }
    };
    const removeBtn = el('button', 'pill-btn', 'Remove photo');
    removeBtn.type = 'button';
    removeBtn.onclick = () => { avatarDataUrl = null; renderPreview(); syncPhotoButtons(); };
    const syncPhotoButtons = () => removeBtn.classList.toggle('hidden', !avatarDataUrl);
    syncPhotoButtons();
    photoRow.append(pickBtn, removeBtn);
    modal.body.appendChild(field('Avatar (optional)', photoRow));

    const colorRow = el('div', 'color-row');
    const renderColors = () => {
      colorRow.innerHTML = '';
      PROFILE_ACCENTS.forEach((hex) => {
        const b = el('button', 'swatch' + (hex.toLowerCase() === accent.toLowerCase() ? ' active' : ''));
        b.type = 'button'; b.style.setProperty('--sw', hex); b.title = hex;
        b.setAttribute('aria-label', 'Accent colour ' + hex);
        b.onclick = () => { accent = hex; renderColors(); renderPreview(); };
        colorRow.appendChild(b);
      });
      const custom = el('input', 'swatch-input'); custom.type = 'color'; custom.value = accent;
      custom.title = 'Custom accent colour';
      custom.oninput = () => { accent = custom.value; renderPreview(); };
      colorRow.appendChild(custom);
    };
    modal.body.appendChild(field('Accent colour', colorRow));
    renderColors();

    if (existing) {
      const del = el('button', 'pill-btn danger', ' Delete profile');
      del.type = 'button';
      del.onclick = async () => {
        if (!window.confirm('Delete your profile? Exported notebooks will no longer carry your name.')) return;
        try {
          // Remember the choice: deleting is not a reason to nag.
          await persistProfile(null, true);
          closeModal(); toast('Profile deleted');
          if (onDone) onDone();
        } catch (e) { toast(e.message); }
      };
      modal.actions.appendChild(del);
    }
    const later = el('button', 'pill-btn', firstRun ? 'Later' : 'Cancel');
    later.type = 'button';
    later.onclick = async () => {
      if (firstRun) {
        try { await persistProfile(null, true); } catch (e) { /* still close */ }
      }
      closeModal();
      if (onDone) onDone();
    };
    const save = el('button', 'pill-btn solid', existing ? 'Save profile' : 'Create profile');
    save.type = 'button';
    save.onclick = async () => {
      if (!name.trim()) { toast('Type your name first '); nameInput.focus(); return; }
      try {
        await persistProfile({ name: name.trim(), avatarDataUrl, accent }, true);
        closeModal();
        toast(existing ? 'Profile saved ' : 'Welcome, ' + state.profile.name + ' ');
        if (onDone) onDone();
      } catch (e) { toast(e.message); }
    };
    modal.actions.append(later, save);
    if (firstRun && modal.box.parentElement) {
      // Clicking outside the welcome dialog is also "Later": remember
      // it so the prompt does not come back next launch.
      modal.box.parentElement.addEventListener('pointerdown', (e) => {
        if (e.target === modal.box.parentElement) {
          persistProfile(null, true).catch(() => { /* closing anyway */ });
        }
      });
    }
    nameInput.focus();
  }
  function profileSettingsSection() {
    const row = el('div', 'settings-row profile-settings-row');
    row.appendChild(avatarElement(state.profile, 'medium'));
    const text = el('div', 'grow');
    text.appendChild(el('b', null, state.profile ? state.profile.name : 'No profile yet'));
    text.appendChild(el('div', 'muted small', state.profile
      ? 'Your profile signs exported notebooks: “This notebook was created by ' + state.profile.name + '!”'
      : 'Create a profile and exported notebooks will be signed with your name: “This notebook was created by <your name>!”'));
    const btn = el('button', 'pill-btn' + (state.profile ? '' : ' solid'),
      state.profile ? 'Edit profile' : 'Create profile');
    btn.id = 'profile-settings-btn';
    btn.onclick = () => profileModal({ onDone: settingsModal });
    row.append(text, btn);
    return row;
  }
  function maybePromptProfile() {
    if (!state.settingsLoaded || state.profile || state.profilePromptDismissed) return;
    profileModal({ firstRun: true });
  }
  async function loadCustomStickers() {
    try {
      const s = await Store.getSettings();
      if (s && Array.isArray(s.customStickers)) {
        state._stickersFromSettings = true;
        state.customStickers = window.InkReading
          ? InkReading.normalizeCustomStickers(s.customStickers) : s.customStickers;
      }
    } catch (e) { /* older backend: defaults */ }
    if (!state._stickersFromSettings && !state.customStickers.length) {
      try {
        const local = JSON.parse(localStorage.getItem('macnotes-custom-stickers') || '[]');
        if (window.InkReading) state.customStickers = InkReading.normalizeCustomStickers(local);
      } catch (e) { /* no local library */ }
    }
  }
  /* Deco 640 shortcut combos. A combo is modifiers + ONE real key,
     e.g. "Cmd+Shift+Z". The real key is named from e.code (physical
     key) when available, so Shift+1 is "Shift+1" (not "Shift+!") and
     Alt+B on macOS is "Alt+B" (not the composed character) — capture
     and apply therefore always agree. A modifier-only press is NOT
     a combo: comboOf returns '' for it, and the Settings capture
     keeps listening until a real key arrives (the old capture
     finished on the first keydown, which is the modifier itself,
     so every slot ended up as just "Shift"). */
  const MODIFIER_KEYS = ['Meta', 'Control', 'Alt', 'Shift'];
  const CODE_KEY_NAMES = {
    Space: 'Space', Enter: 'Enter', NumpadEnter: 'Enter', Tab: 'Tab',
    Backspace: 'Backspace', Delete: 'Delete', Escape: 'Escape',
    ArrowLeft: 'ArrowLeft', ArrowRight: 'ArrowRight',
    ArrowUp: 'ArrowUp', ArrowDown: 'ArrowDown',
    Home: 'Home', End: 'End', PageUp: 'PageUp', PageDown: 'PageDown',
    Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']',
    Backslash: '\\', IntlBackslash: '\\', Semicolon: ';', Quote: "'",
    Comma: ',', Period: '.', Slash: '/', Backquote: '`',
  };
  function isModifierEvent(e) {
    return MODIFIER_KEYS.includes(e.key) ||
      /^(Shift|Control|Alt|Meta)(Left|Right)$/.test(e.code || '');
  }
  function realKeyName(e) {
    if (isModifierEvent(e)) return null;
    const code = e.code || '';
    let m = /^Key([A-Z])$/.exec(code) || /^Digit([0-9])$/.exec(code);
    if (m) return m[1];
    m = /^Numpad([0-9])$/.exec(code);
    if (m) return 'Num' + m[1];
    if (/^F([1-9]|1[0-9]|2[0-4])$/.test(code)) return code;
    if (CODE_KEY_NAMES[code]) return CODE_KEY_NAMES[code];
    if (!e.key || e.key === 'Dead' || e.key === 'Unidentified') return null;
    if (e.key === ' ') return 'Space';
    return e.key.length === 1 ? e.key.toUpperCase() : e.key;
  }
  function comboOf(e) {
    const key = realKeyName(e);
    if (!key) return ''; // modifiers alone are not a combo
    const parts = [];
    if (e.metaKey) parts.push('Cmd');
    if (e.ctrlKey) parts.push('Ctrl');
    if (e.altKey) parts.push('Alt');
    if (e.shiftKey) parts.push('Shift');
    parts.push(key);
    return parts.join('+');
  }
  /* Canonicalise a saved combo so legacy spellings still match:
     "shift+!" -> "Shift+1", "Command+z" -> "Cmd+Z", "Cmd+ " ->
     "Cmd+Space". Modifier-only legacy slots ("Shift") canonicalise
     to '' and simply never fire. */
  function canonicalCombo(raw) {
    const shifted = { '!': '1', '@': '2', '#': '3', '$': '4', '%': '5',
      '^': '6', '&': '7', '*': '8', '(': '9', ')': '0', '_': '-',
      '+': '=', '{': '[', '}': ']', '|': '\\', ':': ';', '"': "'",
      '<': ',', '>': '.', '?': '/', '~': '`' };
    const modNames = { cmd: 'Cmd', command: 'Cmd', meta: 'Cmd',
      ctrl: 'Ctrl', control: 'Ctrl', alt: 'Alt', option: 'Alt',
      shift: 'Shift' };
    const keyNames = { '': 'Space', ' ': 'Space', spacebar: 'Space',
      esc: 'Escape', return: 'Enter', del: 'Delete' };
    const mods = [];
    let key = null;
    String(raw || '').split('+').forEach((part, i, all) => {
      // a trailing '+' means the key itself is '+' (e.g. "Cmd++")
      const p = part.trim();
      if (modNames[p.toLowerCase()]) { mods.push(modNames[p.toLowerCase()]); return; }
      if (p === '' && i < all.length - 1) return;
      key = keyNames[p.toLowerCase()] || shifted[p] ||
        (p.length === 1 ? p.toUpperCase() : p);
    });
    if (key === 'Space' && /\+\+$/.test(String(raw || '').trim())) key = '=';
    if (!key || MODIFIER_KEYS.includes(key)) return '';
    const order = ['Cmd', 'Ctrl', 'Alt', 'Shift'];
    return order.filter((m) => mods.includes(m)).concat([key]).join('+');
  }
  function runShortcutAction(action) {
    if (TOOLS.includes(action)) { if (state.view === 'notebook') setTool(action); return; }
    switch (action) {
      case 'undo':
        if (state.view === 'whiteboard') wbUndo();
        else if (state.view === 'notebook' && state.scratch.on &&
            state.lastInkSurface === 'scratch') scratchUndo();
        else pageUndoRedo('undo');
        break;
      case 'redo':
        if (state.view === 'whiteboard') wbRedo();
        else if (state.view === 'notebook' && state.scratch.on &&
            state.lastInkSurface === 'scratch') scratchRedo();
        else pageUndoRedo('redo');
        break;
      case 'new-page': if (state.view === 'notebook') insertPageAt(state.currentNb.pages.length); break;
      case 'prev-page': navPage(-1); break;
      case 'next-page': navPage(1); break;
      case 'overview': if (state.view === 'notebook') overviewModal(); break;
    }
  }
  function wireKeyboard() {
    document.addEventListener('keydown', (e) => {
      if (state.presenting) {
        if (e.key === 'Escape') { e.preventDefault(); stopPresentation(); }
        else if (['ArrowRight', 'ArrowDown', 'PageDown', ' '].includes(e.key)) {
          e.preventDefault(); presentStep(1);
        } else if (['ArrowLeft', 'ArrowUp', 'PageUp'].includes(e.key)) {
          e.preventDefault(); presentStep(-1);
        } else if (e.key === 'Home') { e.preventDefault(); presentRender(0); }
        else if (e.key === 'End') {
          e.preventDefault(); presentRender(state.currentNb.pages.length - 1);
        }
        return;
      }
      if (state.reading.on) return; // reading mode owns the keyboard
      const typing = e.target.closest('input,textarea,select,[contenteditable="true"]');
      const mod = e.ctrlKey || e.metaKey;
      // Unified undo (1.5): Cmd/Ctrl+Z (+Shift, Ctrl+Y) inside a
      // page text/code box undoes the PAGE, not just the native
      // text edit — otherwise text/code edits could never be undone
      // from the keyboard while editing them. Other fields (search,
      // dialogs, settings) keep native text undo.
      const undoAction = window.PageHistory
        ? window.PageHistory.undoActionForKey(e) : null;
      if (undoAction && state.view === 'notebook' &&
          !$('modal-root').firstChild &&
          e.target.closest && e.target.closest('.text-box,.code-box')) {
        e.preventDefault();
        pageUndoRedo(undoAction);
        return;
      }
      if (typing) return;
      /* Assigned Deco combos win over the built-in keys below, so a
         hardware key mapped to e.g. Cmd+Z or a tool key does
         exactly what Settings says. Never while a dialog is open
         (assigning combos in Settings must not fire actions). */
      if (!$('modal-root').firstChild) {
        const combo = comboOf(e);
        if (combo) {
          const hit = (state.settings.shortcuts || [])
            .find((s) => s.key && canonicalCombo(s.key) === combo);
          if (hit) { e.preventDefault(); runShortcutAction(hit.action); return; }
        }
      }
      if (undoAction && !$('modal-root').firstChild) {
        if (state.view === 'whiteboard') {
          e.preventDefault();
          if (undoAction === 'redo') wbRedo(); else wbUndo();
          return;
        }
        if (state.view === 'notebook' && state.scratch.on &&
            state.lastInkSurface === 'scratch') {
          e.preventDefault();
          if (undoAction === 'redo') scratchRedo(); else scratchUndo();
          return;
        }
        if (state.view === 'notebook') {
          e.preventDefault();
          pageUndoRedo(undoAction);
          return;
        }
      }
      if (mod && e.key === '\\' && state.view === 'notebook') {
        e.preventDefault(); setSidebar(!state.sidebar); return;
      }
      if (state.view !== 'notebook') return;
      const keyMap = { p: 'pen', c: 'calligraphy', h: 'highlighter', e: 'eraser', t: 'text', l: 'lasso', r: 'ruler' };
      if (!mod && keyMap[e.key.toLowerCase()]) setTool(keyMap[e.key.toLowerCase()]);
      if (e.key === 'ArrowLeft') navPage(-1);
      if (e.key === 'ArrowRight') navPage(1);
    });
  }
  /* ---------------- settings: in-app updater ----------------
     The check/download/swap all happen in the main process
     (main/updater.js); this section only renders state. The repo
     is public, so no GitHub token is needed. A quiet launch check
     in main shows an update banner (version summary + Update now)
     plus a dot on the Settings button when an update is waiting. */
  function updaterBridge() {
    return (window.macNotes && window.macNotes.updater) || null;
  }
  function formatBytes(n) {
    if (!n && n !== 0) return '';
    if (n < 1024) return n + ' B';
    if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
    return (n / (1024 * 1024)).toFixed(1) + ' MB';
  }
  function renderSettingsBadge() {
    const dot = $('settings-update-dot');
    const btn = $('btn-settings');
    if (!dot || !btn) return;
    const check = state.updater.lastCheck;
    const available = !!(check && check.status === 'update-available');
    dot.classList.toggle('hidden', !available);
    btn.title = available
      ? 'CozyInk ' + displayVersion(check.latestVersion) + ' is available — open Settings to update'
      : 'Backup & settings';
    renderUpdateBanner();
  }
  function updateSummary(check) {
    const notes = String((check && check.notes) || '')
      .replace(/[#>*`]/g, '').split('\n').map((l) => l.trim()).filter(Boolean);
    const first = notes.find((l) => !/^cozyink\b/i.test(l)) || notes[0] || '';
    return first.length > 140 ? first.slice(0, 137) + '…' : first;
  }
  function renderUpdateBanner() {
    const banner = $('update-banner');
    if (!banner) return;
    const check = state.updater.lastCheck;
    const available = !!(check && check.status === 'update-available' &&
      (check.asset || check.delta));
    let dismissed = null;
    try { dismissed = localStorage.getItem('cozyink-update-dismissed'); } catch (e) {}
    const show = available && (state.updater.installing ||
      dismissed !== check.latestVersion);
    banner.classList.toggle('hidden', !show);
    if (!show) return;
    $('update-banner-title').textContent =
      'CozyInk ' + displayVersion(check.latestVersion) + ' is available';
    const size = check.delta
      ? formatBytes(check.delta.size + check.delta.manifestSize)
      : formatBytes(check.asset.size);
    const summary = updateSummary(check);
    $('update-banner-summary').textContent =
      (summary ? summary + ' · ' : '') + 'Download ' + size +
      ' — your notebooks, settings and music are kept.';
    const btn = $('update-banner-btn');
    const later = $('update-banner-later');
    btn.disabled = state.updater.installing;
    btn.textContent = state.updater.installing ? 'Updating…' : 'Update now';
    later.disabled = state.updater.installing;
    btn.onclick = () => runUpdaterInstall();
    later.onclick = () => {
      try { localStorage.setItem('cozyink-update-dismissed', check.latestVersion); } catch (e) {}
      renderUpdateBanner();
    };
  }
  function applyUpdaterState(s) {
    if (!s || typeof s !== 'object') return;
    if (s.currentVersion) state.updater.currentVersion = s.currentVersion;
    if ('lastCheck' in s) state.updater.lastCheck = s.lastCheck;
    renderSettingsBadge();
    renderUpdaterSection();
  }
  async function loadUpdater() {
    const bridge = updaterBridge();
    if (!bridge) return;
    try { applyUpdaterState(await bridge.getState()); } catch (e) { /* older backend */ }
    if (typeof bridge.onState === 'function') bridge.onState(applyUpdaterState);
    if (typeof bridge.onProgress === 'function') bridge.onProgress(renderUpdaterProgress);
  }
  function renderUpdaterProgress(p) {
    if (!p) return;
    const bannerProgress = $('update-banner-progress');
    if (bannerProgress) {
      bannerProgress.classList.remove('hidden');
      bannerProgress.textContent = p.stage === 'downloading'
        ? 'Downloading… ' + (typeof p.percent === 'number' ? p.percent : 0) + '%'
        : (p.message || 'Working…');
    }
    const wrap = $('updater-progress');
    if (!wrap) return;
    const bar = $('updater-progress-bar');
    const label = $('updater-progress-label');
    wrap.classList.remove('hidden');
    if (p.stage === 'downloading') {
      const pct = typeof p.percent === 'number' ? p.percent : 0;
      if (bar) bar.style.width = pct + '%';
      if (label) {
        label.textContent = 'Downloading… ' + pct + '%' +
          (p.total ? ' (' + formatBytes(p.received) + ' of ' + formatBytes(p.total) + ')' : '');
      }
    } else {
      if (bar) bar.style.width = p.stage === 'restarting' ? '100%' : '92%';
      if (label) label.textContent = p.message || 'Working…';
    }
  }
  function displayVersion(v) {
    // User-facing versions have one number after the dot (0.8, 0.9, 1.0);
    // semver x.y.z stays internal where the updater/builder requires it
    // (a folded fix like 1.1.1 still displays as 1.1).
    return typeof v === 'string' ? v.replace(/^(\d+\.\d+)\.\d+$/, '$1') : v;
  }
  function renderUpdaterSection() {
    const statusBox = $('updater-status');
    if (!statusBox) return; // Settings dialog not open
    const u = state.updater;
    const check = u.lastCheck;
    const checkBtn = $('updater-check-btn');
    const updateBtn = $('updater-update-btn');
    const versionLine = $('updater-version-line');
    if (versionLine) {
      versionLine.textContent = u.currentVersion
        ? 'You are on CozyInk ' + displayVersion(u.currentVersion) + '.'
        : 'Checking which version this is…';
    }
    statusBox.innerHTML = '';
    statusBox.classList.remove('is-error');
    let showUpdate = false;
    if (u.installing) {
      statusBox.appendChild(el('b', null, 'Installing the update…'));
      statusBox.appendChild(el('div', null,
       'CozyInk will restart by itself when it is done. Your library is not touched.'));
    } else if (u.busy) {
      statusBox.textContent = 'Checking GitHub for a newer version…';
    } else if (!check) {
      statusBox.textContent =
       'Press “Check for updates” to see whether a newer CozyInk is out.';
    } else if (check.status === 'up-to-date') {
      statusBox.appendChild(el('b', null, 'You are up to date.'));
      statusBox.appendChild(el('div', null,
       'CozyInk ' + displayVersion(check.latestVersion || u.currentVersion) + ' is the latest release.'));
    } else if (check.status === 'update-available') {
      statusBox.appendChild(el('b', null, 'CozyInk ' + displayVersion(check.latestVersion) + ' is available.'));
      const detail = check.delta
        ? 'Delta update: only the files that changed are downloaded (' +
         formatBytes(check.delta.size + check.delta.manifestSize) +
         '), verified by hash; if the delta cannot be applied, CozyInk ' +
         'falls back to the light package. Your focus music stays on ' +
         'this computer — it is never re-downloaded for an update.'
        : check.asset
        ? 'Download size: ' + formatBytes(check.asset.size) +
         (check.asset.light
           ? ' (light package — your focus music stays on this computer and is not re-downloaded). '
           : '. ') +
         'Installing keeps a backup of this version until the new one has launched successfully.'
        : 'That release has no downloadable macOS zip, so it cannot be installed from here.';
      statusBox.appendChild(el('div', null, detail));
      if (check.notes) statusBox.appendChild(el('div', 'updater-notes', check.notes));
      showUpdate = !!(check.asset || check.delta);
    } else if (check.status === 'error') {
      statusBox.classList.add('is-error');
      statusBox.appendChild(el('b', null, 'Update check failed.'));
      statusBox.appendChild(el('div', null, check.message || 'Something went wrong. Try again.'));
    }
    if (checkBtn) checkBtn.disabled = u.busy || u.installing;
    if (updateBtn) {
      updateBtn.classList.toggle('hidden', !showUpdate && !u.installing);
      updateBtn.disabled = u.busy || u.installing;
      updateBtn.textContent = check && check.latestVersion
        ? ' Update to ' + displayVersion(check.latestVersion) : ' Update';
    }
    // While installing, the dialog footer is inert too (the modal
    // itself is locked open so progress stays on screen).
    document.querySelectorAll('.modal-actions .pill-btn').forEach((btn) => {
      btn.disabled = u.installing;
    });
  }
  async function runUpdaterCheck() {
    const bridge = updaterBridge();
    if (!bridge || state.updater.busy || state.updater.installing) return;
    state.updater.busy = true;
    renderUpdaterSection();
    try {
      const check = await bridge.check();
      state.updater.lastCheck = check;
      if (check && check.error) {
        state.updater.lastCheck = { status: 'error', message: check.error };
      }
    } catch (e) {
      state.updater.lastCheck = { status: 'error', message: e.message };
    } finally {
      state.updater.busy = false;
      renderSettingsBadge();
      renderUpdaterSection();
    }
  }
  async function runUpdaterInstall() {
    const bridge = updaterBridge();
    if (!bridge || state.updater.installing) return;
    state.updater.installing = true;
    state.modalLocked = true; // keep the progress dialog on screen
    renderUpdateBanner();
    renderUpdaterSection();
    renderUpdaterProgress({ stage: 'downloading', received: 0, total: null, percent: 0 });
    try {
      const res = await bridge.install();
      if (res && res.status === 'restarting') {
        renderUpdaterProgress({ stage: 'restarting', message: 'Update installed. Restarting CozyInk…' });
        return; // main relaunches the app; stay locked
      }
      state.updater.installing = false;
      state.modalLocked = false;
      const progress = $('updater-progress');
      if (progress) progress.classList.add('hidden');
      const bannerProgress = $('update-banner-progress');
      if (bannerProgress) bannerProgress.classList.add('hidden');
      if (res && res.status === 'up-to-date') {
        state.updater.lastCheck = res;
        toast('You are already on the latest version');
      } else {
        state.updater.lastCheck = {
          status: 'error',
          message: (res && (res.message || res.error)) || 'The update could not be installed.',
        };
        toast(state.updater.lastCheck.message);
      }
      renderSettingsBadge();
      renderUpdaterSection();
    } catch (e) {
      state.updater.installing = false;
      state.modalLocked = false;
      const progress = $('updater-progress');
      if (progress) progress.classList.add('hidden');
      const bannerProgress = $('update-banner-progress');
      if (bannerProgress) bannerProgress.classList.add('hidden');
      state.updater.lastCheck = { status: 'error', message: e.message };
      toast(e.message || 'The update could not be installed.');
      renderSettingsBadge();
      renderUpdaterSection();
    }
  }
  function updaterSection() {
    const section = el('div', 'updater-section');
    const row = el('div', 'settings-row');
    const text = el('div', 'grow');
    text.appendChild(el('b', null, 'Check for updates'));
    const versionLine = el('div', 'muted small', '');
    versionLine.id = 'updater-version-line';
    text.appendChild(versionLine);
    const checkBtn = el('button', 'pill-btn', 'Check for updates');
    checkBtn.id = 'updater-check-btn';
    checkBtn.onclick = runUpdaterCheck;
    const updateBtn = el('button', 'pill-btn solid hidden', ' Update');
    updateBtn.id = 'updater-update-btn';
    updateBtn.onclick = runUpdaterInstall;
    row.append(text, checkBtn, updateBtn);
    section.appendChild(row);

    const statusBox = el('div', 'updater-status');
    statusBox.id = 'updater-status';
    statusBox.setAttribute('aria-live', 'polite');
    section.appendChild(statusBox);

    const progress = el('div', 'updater-progress hidden');
    progress.id = 'updater-progress';
    const track = el('div', 'updater-progress-track');
    const bar = el('div', 'updater-progress-bar');
    bar.id = 'updater-progress-bar';
    track.appendChild(bar);
    const label = el('div', 'updater-progress-label', '');
    label.id = 'updater-progress-label';
    progress.append(track, label);
    section.appendChild(progress);

    return section;
  }


  /* ---------------- settings: Google Drive backup ----------------
     OAuth + uploads happen in the main process (main/drive.js); the
     client secret and tokens never come back here — only status. */
  function driveBridge() {
    return (window.macNotes && window.macNotes.drive) || null;
  }
  function applyDriveState(s) {
    if (!s || typeof s !== 'object' || s.error) return;
    Object.assign(state.drive, s);
    renderDriveSection();
  }
  async function loadDrive() {
    const bridge = driveBridge();
    if (!bridge) return;
    try { applyDriveState(await bridge.getStatus()); } catch (e) { /* older backend */ }
    if (typeof bridge.onState === 'function') bridge.onState(applyDriveState);
  }
  function renderDriveSection() {
    const statusBox = $('drive-status');
    if (!statusBox) return; // Settings dialog not open
    const d = state.drive;
    statusBox.classList.toggle('is-error', !!d.lastError && !d.busy);
    statusBox.innerHTML = '';
    if (d.busy) {
      statusBox.textContent = d.busyMessage || 'Working…';
    } else if (!d.configured) {
      statusBox.textContent = 'Not set up yet. Create a Google OAuth client (Desktop app) ' +
       'and paste its ID and secret below — the README has the step-by-step. ' +
       'CozyInk only ever sees the backup folder it creates (drive.file scope).';
    } else if (!d.connected) {
      statusBox.textContent = 'Ready to connect. “Connect Google Drive” opens your browser ' +
       'for Google sign-in; you only do this once.';
    } else {
      const head = el('b', null, 'Connected' + (d.accountEmail ? ' as ' + d.accountEmail : '') + ' ');
      statusBox.appendChild(head);
      const detail = d.lastBackupAt
        ? ' Last backup: ' + (d.lastBackupName || 'library zip') + ' · ' +
          new Date(d.lastBackupAt).toLocaleString('en-US') + ' → Drive folder “' + d.folderName + '”.'
        : ' No backup uploaded yet — press “Back up now”, or turn on auto-backup.';
      statusBox.appendChild(el('span', null, detail));
      if (d.lastError) {
        statusBox.appendChild(el('div', null, 'Last attempt failed: ' + d.lastError));
      }
    }
    const show = (id, on) => { const b = $(id); if (b) b.classList.toggle('hidden', !on); };
    show('drive-connect-btn', !d.connected);
    show('drive-disconnect-btn', d.connected);
    show('drive-backup-btn', d.connected);
    show('drive-list-btn', d.connected);
    for (const id of ['drive-save-btn', 'drive-connect-btn', 'drive-disconnect-btn',
     'drive-backup-btn', 'drive-list-btn']) {
      const b = $(id); if (b) b.disabled = !!d.busy;
    }
    const secret = $('drive-client-secret');
    if (secret) {
      secret.placeholder = d.hasClientSecret
        ? 'A secret is saved on this computer — paste a new one to replace it'
        : 'Google OAuth client secret';
    }
  }
  async function refreshAfterRestore() {
    state.currentNb = null; state.currentBc = null; state.currentNbListItem = null;
    state.currentPageIdx = 0;
    await loadSettings();
    await loadCustomPapers();
    await refreshLibrary();
    await refreshCalendar();
    await refreshReminders();
    await refreshPinboard();
    await loadWhiteboard();
    showView('home');
  }
  function driveSection() {
    const section = el('div', 'drive-section');
    const head = el('div', 'settings-row');
    const headText = el('div', 'grow');
    headText.appendChild(el('b', null, ' Google Drive backup'));
    headText.appendChild(el('div', 'muted small',
     'Auto-upload your library zip to a Drive folder, and restore from it. ' +
     'Credentials stay on this computer and are never included in backups.'));
    head.appendChild(headText);
    section.appendChild(head);
    const statusBox = el('div', 'drive-status');
    statusBox.id = 'drive-status';
    statusBox.setAttribute('aria-live', 'polite');
    section.appendChild(statusBox);

    const grid = el('div', 'drive-grid');
    const clientId = el('input'); clientId.id = 'drive-client-id'; clientId.type = 'text';
    clientId.value = state.drive.clientId || '';
    clientId.placeholder = '…apps.googleusercontent.com';
    clientId.autocomplete = 'off'; clientId.spellcheck = false;
    grid.appendChild(field('Google OAuth client ID', clientId));
    const secret = el('input'); secret.id = 'drive-client-secret'; secret.type = 'password';
    secret.autocomplete = 'off'; secret.spellcheck = false;
    grid.appendChild(field('Client secret', secret));
    const folder = el('input'); folder.id = 'drive-folder'; folder.type = 'text';
    folder.value = state.drive.folderName || 'MacNotes Backups';
    grid.appendChild(field('Drive folder name', folder));
    const autoRow = el('div', 'row-gap');
    const autoCheck = el('input'); autoCheck.id = 'drive-auto'; autoCheck.type = 'checkbox';
    autoCheck.checked = !!state.drive.autoBackup;
    autoCheck.style.cssText = 'width:20px;height:20px;accent-color:var(--accent)';
    autoRow.append(autoCheck, el('span', 'muted small',
     'Auto-backup to Drive shortly after changes'));
    grid.appendChild(field('Automatic Drive backup', autoRow));
    section.appendChild(grid);

    const listBox = el('div', 'drive-backup-list hidden');
    listBox.id = 'drive-backup-list';
    const setBusy = (busy, message) => {
      state.drive.busy = busy;
      state.drive.busyMessage = message || '';
      renderDriveSection();
    };
    const saveConfig = async () => {
      const bridge = driveBridge();
      const res = await bridge.setConfig({
        clientId: clientId.value,
        clientSecret: secret.value,
        folderName: folder.value,
        autoBackup: autoCheck.checked,
      });
      if (res && res.error) throw new Error(res.error);
      secret.value = '';
      applyDriveState(res);
      return res;
    };
    const actions = el('div', 'row-gap');
    const mkBtn = (id, label, solid, fn) => {
      const b = el('button', 'pill-btn' + (solid ? ' solid' : ''), label);
      b.id = id; b.onclick = fn; actions.appendChild(b); return b;
    };
    mkBtn('drive-save-btn', 'Save Drive settings', false, async () => {
      try { await saveConfig(); toast('Drive settings saved '); }
      catch (e) { toast(e.message); }
    });
    mkBtn('drive-connect-btn', 'Connect Google Drive', true, async () => {
      const bridge = driveBridge(); if (!bridge) return;
      try {
        await saveConfig();
        setBusy(true, 'Waiting for Google sign-in in your browser…');
        const res = await bridge.connect();
        if (res && res.error) throw new Error(res.error);
        applyDriveState(res);
        toast('Google Drive connected ');
      } catch (e) { toast(e.message); }
      finally { setBusy(false); }
    });
    mkBtn('drive-backup-btn', ' Back up now', true, async () => {
      const bridge = driveBridge(); if (!bridge) return;
      try {
        setBusy(true, 'Uploading your library backup to Google Drive…');
        const res = await bridge.backupNow();
        if (res && res.error) throw new Error(res.error);
        toast('Backed up to Drive ' + (res.name || ''));
        try { applyDriveState(await bridge.getStatus()); } catch (e) { /* noop */ }
      } catch (e) { toast(e.message); }
      finally { setBusy(false); }
    });
    mkBtn('drive-list-btn', 'Restore from Drive…', false, async () => {
      const bridge = driveBridge(); if (!bridge) return;
      try {
        setBusy(true, 'Loading your Drive backups…');
        const backups = await bridge.listBackups();
        if (backups && backups.error) throw new Error(backups.error);
        listBox.innerHTML = '';
        listBox.classList.remove('hidden');
        if (!backups.length) {
          listBox.appendChild(el('p', 'muted small',
           'No backups in the Drive folder yet. Press “Back up now” first.'));
        }
        backups.forEach((b) => {
          const row = el('div', 'drive-backup-row');
          const grow = el('div', 'grow');
          grow.appendChild(el('b', null, b.name));
          grow.appendChild(el('small', null,
            (b.createdTime ? new Date(b.createdTime).toLocaleString('en-US') : '') +
            (b.size ? ' · ' + formatBytes(b.size) : '')));
          const restore = el('button', 'pill-btn', 'Restore');
          restore.onclick = async () => {
            if (!window.confirm('Restore “' + b.name + '”? Your current library will be ' +
             'replaced, and a safety copy (before-restore-….zip) is kept on this computer.')) return;
            try {
              setBusy(true, 'Downloading and restoring your library…');
              const res = await bridge.restore(b.id);
              if (res && res.error) throw new Error(res.error);
              closeModal();
              await refreshAfterRestore();
              toast('Library restored from Drive  Safety copy: ' + res.safetyBackup);
            } catch (e) { toast(e.message); }
            finally { setBusy(false); }
          };
          row.append(grow, restore);
          listBox.appendChild(row);
        });
      } catch (e) { toast(e.message); }
      finally { setBusy(false); }
    });
    mkBtn('drive-disconnect-btn', 'Disconnect', false, async () => {
      const bridge = driveBridge(); if (!bridge) return;
      if (!window.confirm('Disconnect Google Drive? Backups already in Drive stay there; ' +
       'CozyInk just forgets the sign-in on this computer.')) return;
      try {
        const res = await bridge.disconnect();
        if (res && res.error) throw new Error(res.error);
        listBox.classList.add('hidden');
        applyDriveState(res);
        toast('Google Drive disconnected');
      } catch (e) { toast(e.message); }
    });
    // The auto-backup toggle saves right away, so it works even if
    // the dialog is closed with the main "Save settings" button.
    autoCheck.onchange = async () => {
      try {
        await saveConfig();
        toast(autoCheck.checked ? 'Drive auto-backup on ' : 'Drive auto-backup off');
      } catch (e) { toast(e.message); }
    };
    section.append(actions, listBox);
    return section;
  }

  function settingsModal() {
    const modal = openModal('Settings & backup', 'Your profile, updates, library export, automatic backups, and shortcuts for the Deco 640’s 8 hardware keys.', true);
    modal.body.appendChild(profileSettingsSection());
    modal.body.appendChild(updaterSection());
    renderUpdaterSection();
    // Refresh version/last-check in case the quiet launch
    // check finished after this dialog was opened earlier.
    const bridge = updaterBridge();
    if (bridge) bridge.getState().then(applyUpdaterState).catch(() => {});
    const backupRow = el('div', 'settings-row');
    const backupText = el('div', 'grow');
    backupText.appendChild(el('b', null, 'Export library (.zip)'));
    backupText.appendChild(el('div', 'muted small', 'Packages all bookcases, notebooks, calendar, mind map board, reminders, and pinboard.'));
    const exportBtn = el('button', 'pill-btn solid', ' Export zip');
    exportBtn.onclick = async () => {
      try {
        const res = await Store.exportLibrary();
        toast(res && res.canceled ? 'Export canceled' : 'Library exported ');
      } catch (e) { toast(e.message); }
    };
    backupRow.append(backupText, exportBtn);
    modal.body.appendChild(backupRow);

    const autoRow = el('div', 'settings-row');
    const autoText = el('div', 'grow');
    autoText.appendChild(el('b', null, 'Automatic backup'));
    autoText.appendChild(el('div', 'muted small',
     'Backup folder: ' + (state.settings.backupFolder || '(app default)')));
    const autoCheck = el('input', 'settings-check'); autoCheck.type = 'checkbox';
    autoCheck.checked = !!state.settings.autoBackup;
    autoCheck.setAttribute('aria-label', 'Automatic backup');
    autoRow.append(autoText, autoCheck);
    modal.body.appendChild(autoRow);

    modal.body.appendChild(driveSection());
    renderDriveSection();
    const driveBridgeNow = driveBridge();
    if (driveBridgeNow) driveBridgeNow.getStatus().then(applyDriveState).catch(() => {});

    const paperRow = el('div', 'settings-row');
    const paperText = el('div', 'grow');
    paperText.appendChild(el('b', null, 'Custom & image paper templates'));
    const savedNames = [...state.customPapers, ...state.imagePapers]
      .map((x) => x.name);
    paperText.appendChild(el('div', 'muted small',
      savedNames.length
        ? savedNames.length + ' saved (' + savedNames.join(', ') +
         ') — they appear in every paper picker.'
        : 'Design your own paper or import a picture as paper; ' +
         'templates appear in every paper picker.'));
    const paperBtn = el('button', 'pill-btn', '＋ New custom paper');
    paperBtn.onclick = () => customPaperEditorModal(null, async () => {
      await loadCustomPapers();
    });
    const importBtn = el('button', 'pill-btn', '＋ Import image');
    importBtn.onclick = async () => { await importImagePaperFlow(); };
    paperRow.append(paperText, paperBtn, importBtn);
    modal.body.appendChild(paperRow);

    const intervalRow = el('div', 'settings-row');
    const intervalText = el('div', 'grow');
    intervalText.appendChild(el('b', null, 'Backup every'));
    intervalText.appendChild(el('div', 'muted small', 'How often a new backup version is made while CozyInk is open.'));
    const intervalSelect = el('select');
    [[1, '1 hour'], [3, '3 hours'], [6, '6 hours'], [12, '12 hours'], [24, '24 hours']].forEach(([v, label]) => {
      const opt = el('option', null, label); opt.value = String(v); intervalSelect.appendChild(opt);
    });
    intervalSelect.value = String(state.settings.backupIntervalHours || 1);
    intervalRow.append(intervalText, intervalSelect);
    modal.body.appendChild(intervalRow);

    // Backup versions: storage size, back up now, prune, restore/delete.
    const versionsBox = el('div', 'backup-versions');
    modal.body.appendChild(versionsBox);
    async function renderBackupVersions() {
      versionsBox.innerHTML = '';
      let data;
      try { data = await Store.listBackups(); }
      catch (e) {
        versionsBox.appendChild(el('p', 'muted small', 'Backup versions need a newer backend.'));
        return;
      }
      const head = el('div', 'backup-head');
      head.appendChild(el('b', null, 'Backup versions'));
      head.appendChild(el('span', 'muted small',
        data.count + (data.count === 1 ? ' version' : ' versions') + ' · ' +
        formatBytes(data.totalBytes) + ' total'));
 const nowBtn = el('button','pill-btn','Back up now');
      nowBtn.onclick = async () => {
        nowBtn.disabled = true;
        try {
          const res = await Store.createBackup();
          toast('Backup saved (' + formatBytes(res.bytes) + ')' +
            (res.pruned && res.pruned.length ? ' · pruned ' + res.pruned.length + ' old' : ''));
        } catch (e) { toast('Backup failed: ' + e.message); }
        renderBackupVersions();
      };
 const pruneBtn = el('button','pill-btn','Prune old');
      pruneBtn.onclick = async () => {
        try {
          const res = await Store.pruneBackups();
          toast(res.pruned.length
            ? 'Pruned ' + res.pruned.length + ' old version(s), freed ' + formatBytes(res.freedBytes)
            : 'Nothing to prune — already within the keep limit');
        } catch (e) { toast('Prune failed: ' + e.message); }
        renderBackupVersions();
      };
      const headActions = el('div', 'row-gap');
      headActions.append(nowBtn, pruneBtn);
      head.appendChild(headActions);
      versionsBox.appendChild(head);
      versionsBox.appendChild(el('div', 'muted small backup-folder', data.folder));
      if (!data.versions.length) {
        versionsBox.appendChild(el('p', 'muted small',
          'No backup versions yet. Turn on automatic backup above, or press “Back up now”.'));
        return;
      }
      const list = el('div', 'version-list');
      data.versions.forEach((v, i) => {
        const row = el('div', 'v-row');
        const when = new Date(v.createdAt);
        const label = when.toLocaleDateString('en-GB') + ' ' +
          when.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
        const kind = v.kind === 'pre-restore' ? ' · safety copy before a restore'
          : (v.kind === 'legacy' ? ' · daily backup' : '');
 row.appendChild(el('span','grow', (i === 0 ?'':'') + label + kind));
        row.appendChild(el('span', 'muted small', formatBytes(v.bytes)));
        const restoreBtn = el('button', 'pill-btn', 'Restore');
        restoreBtn.onclick = async () => {
          if (!window.confirm('Restore the backup from ' + label +
            '? Your current library will be replaced (a safety backup of it is made first).')) return;
          restoreBtn.disabled = true;
          try {
            await Store.restoreBackup(v.name);
            toast('Library restored — reloading…');
            setTimeout(() => location.reload(), 600);
          } catch (e) {
            toast('Restore failed: ' + e.message);
            restoreBtn.disabled = false;
          }
        };
        row.appendChild(restoreBtn);
        if (i > 0) { // the newest version is never deletable from here
          const delBtn = el('button', 'pill-btn danger', 'Delete');
          delBtn.onclick = async () => {
            if (!window.confirm('Delete the backup from ' + label + '?')) return;
            try { await Store.deleteBackup(v.name); } catch (e) { toast(e.message); }
            renderBackupVersions();
          };
          row.appendChild(delBtn);
        }
        list.appendChild(row);
      });
      versionsBox.appendChild(list);
    }
    renderBackupVersions();

    const quoteRow = el('div', 'settings-row');
    const quoteText = el('div', 'grow');
    quoteText.appendChild(el('b', null, 'Morning quote'));
    quoteText.appendChild(el('div', 'muted small',
      'A motivational quote card the first time you open CozyInk each day.'));
    const quoteCheck = el('input'); quoteCheck.type = 'checkbox';
    quoteCheck.checked = state.settings.morningQuote !== false;
    quoteCheck.style.cssText = 'width:20px;height:20px;accent-color:var(--accent)';
    quoteRow.append(quoteText, quoteCheck);
    modal.body.appendChild(quoteRow);

    const shapeRow = el('div', 'settings-row');
    const shapeText = el('div', 'grow');
    shapeText.appendChild(el('b', null, 'Shape recognition'));
    shapeText.appendChild(el('div', 'muted small',
      'When on, a rough circle, line, rectangle, triangle, arrow, star or heart drawn with the pen snaps to a clean shape. Off by default so handwriting like “o” and “i” stays exactly as drawn. Applies right away; also in the notebook and mind map board toolbars.'));
    const shapeCheck = el('input'); shapeCheck.type = 'checkbox';
    shapeCheck.id = 'settings-shape-recognition';
    shapeCheck.checked = beautifyOn;
    shapeCheck.style.cssText = 'width:20px;height:20px;accent-color:var(--accent)';
    shapeCheck.onchange = () => setBeautify(shapeCheck.checked, true);
    shapeRow.append(shapeText, shapeCheck);
    modal.body.appendChild(shapeRow);

    // AI status (zero setup for the owner; Mie provisions the key file)
    if (window.MacNotesAI) window.MacNotesAI.renderSettingsSection(modal.body);
    if (window.MacNotesStudy) window.MacNotesStudy.renderSettingsSection(modal.body);
    if (window.MacNotesShare) window.MacNotesShare.renderSettingsSection(modal.body);

    // Pen sensitivity: same persisted pen settings as the pen cup
    // dialog; saves immediately and applies to the notebook engines
    // (whiteboard/scratch/zoom box read it on every stroke).
    const penRow = el('div', 'settings-row');
    const penText = el('div', 'grow');
    penText.appendChild(el('b', null, 'Pen sensitivity'));
    penText.appendChild(el('div', 'muted small',
      'For the Deco 640 pen: higher makes a lighter touch lay a fuller line, so faint strokes are not missed. Hovering the pen never draws — only touching the tablet does. More pen options are in the pen cup on the desk.'));
    const penSlider = el('input');
    penSlider.type = 'range';
    penSlider.id = 'settings-pen-sensitivity';
    penSlider.min = '0'; penSlider.max = '200'; penSlider.step = '5';
    penSlider.value = String(currentPenSettings().pressure);
    penSlider.setAttribute('aria-label', 'Pen sensitivity');
    penSlider.style.cssText = 'flex:0 0 180px;accent-color:var(--accent)';
    const penValue = el('span', 'muted small', Math.round(currentPenSettings().pressure) + '%');
    penSlider.addEventListener('input', () => {
      const next = { ...currentPenSettings(), pressure: Number(penSlider.value) };
      state.penSettings = window.PenSettings ? window.PenSettings.save(next) : next;
      penValue.textContent = Math.round(state.penSettings.pressure) + '%';
      allEngines().forEach((eng) => eng.setPenSettings(state.penSettings));
    });
    penRow.append(penText, penSlider, penValue);
    modal.body.appendChild(penRow);

    const shortcutsHead = field('Deco 640 shortcuts (8 hardware keys) — click a key box, then press a key combo',
      el('div', 'muted small', 'Choose an action for each key; combos apply right away while you draw.'));
    shortcutsHead.classList.add('settings-shortcuts-head');
    modal.body.appendChild(shortcutsHead);
    const slots = [];
    const existing = state.settings.shortcuts || [];
    for (let i = 0; i < 8; i++) {
      const row = el('div', 'shortcut-slot');
      row.appendChild(el('b', null, 'Key ' + (i + 1)));
      const select = el('select');
      SHORTCUT_ACTIONS.forEach(([value, label]) => {
        const opt = el('option', null, label); opt.value = value; select.appendChild(opt);
      });
      select.value = (existing[i] && existing[i].action) || SHORTCUT_ACTIONS[i % SHORTCUT_ACTIONS.length][0];
      /* Canonicalise on the way in: legacy "shift+!" shows as
         "Shift+1", and a broken modifier-only slot ("Shift", from
         the old capture bug) shows as unassigned. */
      const savedKey = canonicalCombo(existing[i] && existing[i].key);
      const keyBtn = el('button', 'shortcut-key', savedKey || 'Click to assign a key…');
      const slot = { key: savedKey, select };
      keyBtn.onclick = () => {
        const previous = slot.key;
        keyBtn.textContent = 'Press a key combo… (Esc to clear)';
        keyBtn.classList.add('capturing');
        keyBtn.focus();
        const finish = (combo) => {
          document.removeEventListener('keydown', capture, true);
          document.removeEventListener('keyup', release, true);
          keyBtn.classList.remove('capturing');
          slot.key = combo;
          /* One combo, one key: stealing a combo clears the slot
             that had it, so two hardware keys never fight. */
          if (combo) {
            slots.forEach((other) => {
              if (other !== slot && canonicalCombo(other.key) === combo) {
                other.key = '';
                if (other.keyBtn) other.keyBtn.textContent = 'Click to assign a key…';
              }
            });
          }
          keyBtn.textContent = slot.key || 'Click to assign a key…';
        };
        const capture = (e) => {
          e.preventDefault(); e.stopPropagation();
          if (e.key === 'Escape') { finish(''); return; }
          if (isModifierEvent(e)) {
            /* Modifier pressed first (Shift, then the real key):
               keep listening and show what is held so far. The old
               capture finished here, saving just "Shift". */
            const held = [];
            if (e.metaKey) held.push('Cmd');
            if (e.ctrlKey) held.push('Ctrl');
            if (e.altKey) held.push('Alt');
            if (e.shiftKey) held.push('Shift');
            keyBtn.textContent = held.join('+') + '+… keep holding, press a key';
            return;
          }
          const combo = comboOf(e);
          if (combo) finish(combo);
        };
        const release = (e) => {
          /* All modifiers let go without a real key: cancel and
             keep the previous assignment. */
          if (isModifierEvent(e) && !e.metaKey && !e.ctrlKey &&
              !e.altKey && !e.shiftKey) finish(previous);
        };
        document.addEventListener('keydown', capture, true);
        document.addEventListener('keyup', release, true);
      };
      slot.keyBtn = keyBtn;
      slots.push(slot);
      row.append(select, keyBtn);
      modal.body.appendChild(row);
    }
    const support = el('div', 'support-creator');
    support.appendChild(el('b', null, 'Support the little creator'));
    support.appendChild(el('div', 'muted small',
      'CozyInk is made with love by a tiny one-person studio. If it makes your study days cozier, a little MoMo treat keeps the gramophone spinning. Thank you!'));
    const qr = el('img', 'support-qr');
    qr.src = 'assets/momo-qr.png';
    qr.alt = 'MoMo QR code to support the creator';
    support.appendChild(qr);
    support.appendChild(el('div', 'muted small', 'NGUYEN NGOC ANH · MoMo / VietQR'));
    modal.body.appendChild(support);

    modalButtons(modal, 'Save settings', async () => {
      state.settings = {
        ...state.settings,
        autoBackup: autoCheck.checked,
        backupFolder: state.settings.backupFolder || '',
        backupIntervalHours: Number(intervalSelect.value) || 1,
        morningQuote: quoteCheck.checked,
        shortcuts: slots.map((s) => ({ key: s.key, action: s.select.value })).filter((s) => s.key),
        customStickers: state.customStickers,
      };
      try { await Store.saveSettings(state.settings); toast('Settings saved '); }
      catch (e) { toast('Could not save settings — shortcuts apply for this session only'); }
      closeModal();
    });
  }

  /* ---------------- init ---------------- */
  /* Zone panels float over the room; room objects open them. */
  function openPanel(name) {
    ['calendar', 'reminds', 'pinboard', 'music', 'coffee', 'journey', 'weather'].forEach((zone) => {
      $('zone-' + zone).classList.toggle('hidden', zone !== name);
    });
    $('panel-backdrop').classList.toggle('hidden', !name);
  }
  function closePanels() { openPanel(null); }

  function wireHome() {
    $('btn-settings').onclick = settingsModal;
    const chip = $('profile-chip');
    if (chip) chip.onclick = () => profileModal({});
    const journeyBtn = $('btn-journey');
    if (journeyBtn) journeyBtn.onclick = () => {
      openPanel('journey');
      if (window.MacNotesWellness) window.MacNotesWellness.openPanel('badges');
    };
    const rankBtn = $('btn-leaderboard');
    if (rankBtn) rankBtn.onclick = leaderboardModal;
    window.PixelHome.init($('pixel-canvas'), {
      paletteOf,
      onNotebook: (bc, nb) => openNotebook(bc.id, nb.id),
      onBookcase: (bc) => bookcaseActionsModal(bc),
      onNewNotebook: (bc) => notebookModal(bc, null),
      onNewBookcase: () => bookcaseModal(null),
      onOverflow: () => allBookcasesModal(),
      onDecor: (decor) => {
        if (window.MacNotesWellness) window.MacNotesWellness.decorClicked(decor);
      },
      onZone: (zone) => {
        if (zone === 'whiteboard') { closePanels(); showView('whiteboard'); return; }
        if (zone === 'vinyl') { openPanel('music'); return; }
        if (zone === 'flashcards') {
          closePanels();
          if (window.MacNotesAI) window.MacNotesAI.openFlashcardLibrary();
          return;
        }
        if (zone === 'pen-settings') {
          closePanels();
          if (window.PenSettings) {
            window.PenSettings.open({
              el, openModal, closeModal, toast,
              onChange: (settings) => {
                state.penSettings = settings;
                allEngines().forEach((eng) => eng.setPenSettings(settings));
              },
            });
          }
          return;
        }
        openPanel(zone);
        if (zone === 'weather' && window.MacNotesWeather) window.MacNotesWeather.open();
        if (zone === 'coffee') refreshCoffeeStats();
        if (zone === 'calendar') { renderExams(); $('exam-date').value = state.calSelected || ''; }
      },
      onDropPdf: async (bc, file) => {
        try { await importPdfBookData(bc, file.name.replace(/\.pdf$/i, ''), await fileToBase64(file)); }
        catch (e) { toast('Couldn’t import PDF: ' + e.message); }
      },
      onDropPdfOnNotebook: async (bc, nb, file) => {
        try {
          await addPdfPagesToNotebook(bc.id, nb.id, file.name, await fileToBase64(file));
          toast('Added PDF pages to “' + nb.title + '”');
          await refreshLibrary();
        } catch (e) { toast('Couldn’t import PDF: ' + e.message); }
      },
    }, $('room-tooltip'));
    document.querySelectorAll('[data-close-panel]').forEach((b) => { b.onclick = closePanels; });
    $('panel-backdrop').addEventListener('click', closePanels);
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && state.view === 'home' && !$('modal-root').firstChild) closePanels();
    });
  }
  async function init() {
    // Windows shortcut labels: Ctrl instead of the Command symbol.
    if (window.macNotes && window.macNotes.platform === 'win32') {
      document.querySelectorAll('[title]').forEach((n) => {
        n.title = n.title.replace(/⌘⇧/g, 'Ctrl+Shift+').replace(/⌘/g, 'Ctrl+');
      });
    }
    if (window.MacNotesAI) {
      window.MacNotesAI.init({
        el, openModal, closeModal, toast,
        getNotebook: () => state.currentNb,
        getCurrentPage: currentPage,
        getPageIndex: () => state.currentPageIdx,
        compositePageCanvas,
        syncCurrentPage: () => { if (state.currentNb) syncVisibleIntoPages(); },
        onRecognized: (text) => {
          const page = currentPage();
          if (!page) return;
          page.aiText = text;
          markDirty();
        },
        onFlashcardSetsChanged: (count) => {
          if (window.PixelHome) window.PixelHome.setData({ flashcardCount: count });
        },
        onActivity: (kind, value) => {
          if (window.MacNotesWellness) window.MacNotesWellness.record(kind, value);
        },
        insertImage: async (name, dataUrl) => {
          const base64 = String(dataUrl).split(',')[1] || '';
          await insertImageOnPage(name, base64);
        },
        exportPng: async (dataUrl, name) => {
          if (window.macNotes && window.macNotes.export) {
            const res = await window.macNotes.export.savePng(dataUrl, name);
            return !(res && res.canceled);
          }
          return false;
        },
        insertTextBox: (text) => {
          const page = currentPage();
          if (!page) return;
          page.texts = page.texts || [];
          page.texts.push({ id: crypto.randomUUID(), x: 60, y: 60, w: 660,
            text, fontSize: 16, color: '#2B2135', font: 'sans', align: 'left',
            lineSpacing: 1.45, letterSpacing: 0 });
          renderOverlay(page);
          commitPageHistory(page);
          markDirty();
        },
      });
    }
    if (window.MacNotesMusic) {
      window.MacNotesMusic.init({
        toast,
        onPlayingChange: (playing) => {
          if (window.PixelHome) window.PixelHome.setData({ musicPlaying: playing });
        },
        onOpenPanel: () => { showView('home'); openPanel('music'); },
      });
    }
    const notebookContext = () => (state.currentNb && state.currentBc)
      ? { bcId: state.currentBc, nbId: state.currentNb.meta.id, title: state.currentNb.meta.title }
      : null;
    if (window.MacNotesStudy) {
      window.MacNotesStudy.init({ el, openModal, closeModal, toast, getContext: notebookContext });
    }
    if (window.MacNotesShare) {
      window.MacNotesShare.init({
        el, openModal, closeModal, toast, field,
        getContext: notebookContext,
        listBookcases: () => Store.listBookcases(),
        refreshLibrary,
        compositeStoryPage: async () => {
          await saveCurrentPage();
          return compositePageCanvas(currentPage());
        },
      });
    }
    if (window.MacNotesWellness) {
      window.MacNotesWellness.init({
        el, toast, openModal, closeModal,
        onDecorations: (decorations, decorState) => {
          if (window.PixelHome) window.PixelHome.setData({ decorations, decorState });
        },
        onOpenRecentNotebook: () => {
          let best = null;
          state.bookcases.forEach((bc) => {
            (state.notebooksByBc[bc.id] || []).forEach((nb) => {
              if (!best || String(nb.updatedAt || '') > String(best.nb.updatedAt || '')) {
                best = { bc, nb };
              }
            });
          });
          if (!best) return null;
          openNotebook(best.bc.id, best.nb.id);
          return best.nb.title;
        },
        openJourney: (tab) => {
          openPanel('journey');
          window.MacNotesWellness.openPanel(tab || 'mood');
        },
        onViewDecor: (decor) => {
          showView('home');
          closePanels();
          if (window.PixelHome && window.PixelHome.highlightDecor) {
            window.PixelHome.highlightDecor(decor);
          }
        },
      });
    }
    wireTheme();
    wireSearch();
    wireHome();
    wireRoomLife();
    wireBeautify();
    wireCalendar();
    wireExams();
    wireCoffee();
    wireReminders();
    wirePinboard();
    wireStudy();
    wireWhiteboard();
    wireToolbar();
    wirePresentation();
    wirePaste();
    wireReading();
    wireZoombox();
    wireColumnScroll();
    wireSpreadSidebar();
    wireCornerDrag();
    wireScratch();
    wireKeyboard();
    setTool('pen');
    await loadSettings();
    wirePaperImages();
    await loadCustomPapers();
    await loadImagePapers();
    await loadDrive();
    await loadUpdater();
    await refreshLibrary();
    await refreshExams();
    await refreshCalendar();
    await refreshReminders();
    await refreshPinboard();
    await loadWhiteboard();
    try {
      const stats = await Organizer.getStudyStats();
      if (stats && stats.prefs) {
        state.studyPrefs = stats.prefs;
        applyStudyPrefsToInputs(); renderTimer();
      }
    } catch (e) { /* older backend: default timer settings */ }
    await restoreTimer();
    showView('home');
    setStatus('Ready');
    checkFlashcardDueReminder();
    maybePromptProfile();
    maybeShowMorningQuote();
  }
  /* Test/demo hooks (tools/test-pdf-footer.js, harness): the pure
     combo + footer helpers, exercised without driving the whole UI. */
  window.MacNotesApp = {
    _comboOf: comboOf,
    _canonicalCombo: canonicalCombo,
    _isModifierEvent: isModifierEvent,
    _exportFooterText: exportFooterText,
    _drawExportFooter: drawExportFooter,
    _resolveExportProfileName: resolveExportProfileName,
    _paintPageThumb: paintPageThumb,
    _compositePageCanvas: compositePageCanvas,
    _compositePageLayers: compositePageLayers,
    _exportPagePngCanvas: exportPagePngCanvas,
    _exportImageScale: exportImageScale,
    _buildExportPrintRoot: buildExportPrintRoot,
    _pagePaper: pagePaper,
    _paperChoiceRow: paperChoiceRow,
  };
  document.addEventListener('DOMContentLoaded', () => {
    init().catch((e) => { setStatus('Startup error: ' + e.message); toast(e.message); });
  });
})();
