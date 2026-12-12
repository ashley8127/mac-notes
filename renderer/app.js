/* MacNotes renderer controller — round 4 UI.
   Home = pixel-art library room (pixel-home.js): bookcase shelves with
   notebook spines, calendar desk, standing whiteboard, cork pinboard and
   clock reminders. Dialogs/panels/notebook keep the round 3 style. Notebook view: A4 pages, paper templates +
   patterns, all draw tools, stickers/washi, page flip, overview, zoom box.
   Depends on: DrawEngine (draw.js), PDF (pdf.js), Store/Organizer
   (storage.js), MACNOTES_PALETTES (palettes.js), Paper (paper.js). */
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const PAGE_W = 794, PAGE_H = 1123;
  const TOOLS = ['pen', 'pencil', 'inkpen', 'calligraphy', 'highlighter', 'eraser', 'text', 'image',
    'shape-line', 'shape-rect', 'shape-circle', 'shape-triangle', 'lasso', 'ruler'];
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
    '🌙', '🍰', '🧁', '🍮', '🌿', '🍀', '🦋', '🐝', '📚', '✏️', '💡', '🎵', '☕', '🍩', '🌈', '💫', '🫧', '🍑', '🥐', '🎧'];
  const WASHI = [
    { color: '#EFA8BE', pattern: 'dots' }, { color: '#A8DFCF', pattern: 'stripes' },
    { color: '#CEB5D4', pattern: 'stars' }, { color: '#F5E2AC', pattern: 'grid' },
    { color: '#B7D4EE', pattern: 'hearts' }, { color: '#F8CBA8', pattern: 'plain' },
  ];
  const SHORTCUT_ACTIONS = [
    ['undo', 'Undo'], ['redo', 'Redo'], ['pen', 'Pen'], ['pencil', 'Pencil'],
    ['inkpen', 'Ink pen'], ['calligraphy', 'Calligraphy pen'], ['highlighter', 'Highlighter'], ['eraser', 'Eraser'],
    ['lasso', 'Lasso'], ['ruler', 'Ruler'], ['text', 'Text'], ['new-page', 'New page'],
    ['prev-page', 'Previous page'], ['next-page', 'Next page'], ['overview', 'Page overview'],
  ];

  const state = {
    view: 'home', bookcases: [], notebooksByBc: {},
    currentBc: null, currentNb: null, currentNbListItem: null, currentPageIdx: 0,
    tool: 'pen', color: INK_COLORS[0], size: 3, zoom: 0.82,
    nib: (() => { try { return localStorage.getItem('macnotes-nib') || 'flat'; } catch (e) { return 'flat'; } })(),
    customStickers: [],
    reading: { on: false, idx: 0, flipping: false, muted: false, audio: null, wasFullscreen: false },
    engine: null, pdfDoc: null, saveTimer: null, flipping: false,
    calCursor: null, calSelected: null, calNotes: {}, calEvents: [],
    pinNotes: [], settings: { autoBackup: false, backupFolder: '', shortcuts: [] },
    updater: { currentVersion: '', hasToken: false, lastCheck: null, busy: false, installing: false },
    modalLocked: false,
    zoombox: { on: false, region: { x: 90, y: 320, w: 320, h: 95 }, drawing: null },
  };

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

  /* ---------------- modal ---------------- */
  function openModal(title, sub, wide) {
    closeModal();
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
    $('modal-root').innerHTML = '';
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

  /* ---------------- theme ---------------- */
  function applyTheme(theme) {
    document.documentElement.dataset.theme = theme;
    try { localStorage.setItem('macnotes-theme', theme); } catch (e) { /* private mode */ }
    $('theme-toggle').textContent = theme === 'dark' ? '☀️ Day' : '🌙 Evening';
    if (window.PixelHome) window.PixelHome.refresh();
  }
  function wireTheme() {
    let saved = 'light';
    try { saved = localStorage.getItem('macnotes-theme') || 'light'; } catch (e) { /* noop */ }
    applyTheme(saved === 'dark' ? 'dark' : 'light');
    $('theme-toggle').onclick = () =>
      applyTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');
  }

  /* ---------------- views ---------------- */
  function showView(name) {
    state.view = name;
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
          item.appendChild(el('b', null, (r.nbTitle || 'Notebook') + (r.bcTitle ? ' · ' + r.bcTitle : '')));
          item.appendChild(el('span', null, r.snippet || r.match || ''));
          item.onclick = () => { box.classList.add('hidden'); openNotebook(r.bcId, r.nbId, r.pageId); };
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
    if (window.PixelHome) window.PixelHome.setData({ bookcases: state.bookcases, notebooksByBc: state.notebooksByBc });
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
    const badge = el('span', 'cover-badge', nb.locked ? '🔒 Locked' : (nb.kind === 'book' ? '📕 PDF' : (nb.pageCount != null ? nb.pageCount + (nb.pageCount === 1 ? ' page' : ' pages') : 'Notebook')));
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
      mk('📕 Add PDF book', async () => { closeModal(); await importPdfBookFlow(bc); }),
      mk('✎ Rename & palette', () => bookcaseModal(bc)),
      mk('🗑 Delete bookcase', async () => {
        if (!window.confirm('Delete the bookcase “' + bc.title + '” and every notebook in it? This cannot be undone.')) return;
        await Store.deleteBookcase(bc.id);
        closeModal(); await refreshLibrary(); toast('Bookcase deleted');
      }),
    );
    modal.body.appendChild(actions);
    const list = el('div', 'bc-nb-list');
    if (!notebooks.length) list.appendChild(el('p', 'muted', 'No notebooks yet — add your first one above. ♡'));
    notebooks.forEach((nb, i) => {
      const palette = paletteOf(bc);
      const color = (nb.cover && nb.cover.color) || palette[(i + 1) % palette.length];
      const row = el('div', 'bc-nb-row');
      const dot = el('span', 'dot'); dot.style.background = color;
      const grow = el('div', 'grow');
      grow.appendChild(el('b', null, nb.title));
      grow.appendChild(el('small', null,
        nb.locked ? '🔒 Locked' : nb.kind === 'book' ? '📕 PDF book' :
        nb.pageCount != null ? nb.pageCount + (nb.pageCount === 1 ? ' page' : ' pages') : 'Notebook'));
      const open = el('button', null, 'Open');
      open.onclick = () => { closeModal(); openNotebook(bc.id, nb.id); };
      const edit = el('button', null, '✎ Edit');
      edit.title = 'Cover, paper & title';
      edit.onclick = () => notebookModal(bc, nb);
      const lock = el('button', null, nb.locked ? '🔓 Unlock' : '🔒 Lock');
      lock.title = 'Password lock (privacy lock)';
      lock.onclick = () => lockNotebookFlow(bc, nb);
      const del = el('button', null, '🗑 Delete');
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
      closeModal(); await refreshLibrary(); toast(existing ? 'Bookcase saved' : 'Bookcase created 🌸');
    });
    name.focus();
  }

  function paperChoiceRow(kind, selected, onPick) {
    // kind: 'template' | 'pattern'
    const items = kind === 'template' ? window.Paper.TEMPLATES : window.Paper.PATTERNS;
    const wrap = el('div', 'paper-preview-row paper-preview-' + kind);
    items.forEach((item) => {
      const btn = el('button', 'paper-choice' + (item.id === selected ? ' selected' : ''));
      btn.type = 'button';
      const cv = document.createElement('canvas'); cv.width = 296; cv.height = 416;
      window.Paper.drawPreview(cv.getContext('2d'), cv.width, cv.height, kind === 'template'
        ? { template: item.id, pattern: null } : { template: 'blank', pattern: item.id });
      btn.append(cv, el('span', null, item.name));
      btn.onclick = () => {
        wrap.querySelectorAll('.paper-choice').forEach((x) => x.classList.toggle('selected', x === btn));
        onPick(item.id);
      };
      wrap.appendChild(btn);
    });
    return wrap;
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

    let template = (existing && existing.paper && existing.paper.template) || 'grid';
    let pattern = (existing && existing.paper && existing.paper.pattern) || null;
    modal.body.appendChild(field('Paper type', paperChoiceRow('template', template, (id) => { template = id; })));
    modal.body.appendChild(field('Page pattern (subtle, keeps handwriting clear)', paperChoiceRow('pattern', pattern, (id) => { pattern = id; })));

    modalButtons(modal, existing ? 'Save' : 'Create notebook', async () => {
      const title = name.value.trim() || 'New notebook';
      const cover = { style: coverStyle, color: coverColor };
      const paper = { template, pattern };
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
        await openNotebook(bc.id, meta.id); toast('Notebook created 🌸'); return;
      }
      closeModal(); await refreshLibrary(); toast('Notebook saved');
    });
    name.focus();
  }

  async function lockNotebookFlow(bc, nb) {
    if (nb.locked) { unlockModal(bc.id, nb.id, nb.title, async () => { await refreshLibrary(); toast('Unlocked 🔓'); }); return; }
    const modal = openModal(nb.locked ? 'Change / remove notebook lock' : 'Lock notebook with a password',
      'This is an in-app privacy lock (not file encryption). Leave blank and save to remove the lock.');
    const pw = el('input'); pw.type = 'password'; pw.placeholder = 'New password…';
    modal.body.appendChild(field('Password', pw));
    modalButtons(modal, 'Save', async () => {
      await Store.setNotebookPassword(bc.id, nb.id, pw.value || null);
      closeModal(); await refreshLibrary(); toast(pw.value ? 'Notebook locked 🔒' : 'Lock removed');
    });
    pw.focus();
  }

  /* ---------------- PDF book import ---------------- */
  async function importPdfBookFlow(bc) {
    const res = await window.macNotes.dialog.openPdf();
    if (!res || res.canceled) return;
    await importPdfBookData(bc, res.name.replace(/\.pdf$/i, ''), res.dataBase64);
  }
  async function importPdfBookData(bc, title, dataBase64) {
    try {
      const book = await Store.importPdfBook(bc.id, title, dataBase64);
      await refreshLibrary(); toast('Added the book “' + title + '” 📕');
      if (book && book.id) await openNotebook(bc.id, book.id);
    } catch (e) {
      // Fallback (older backend): notebook + PDF pages, same visible result.
      const meta = await Store.createNotebook(bc.id, title, { cover: { style: 'classic', color: paletteOf(bc)[0] } });
      await addPdfPagesToNotebook(bc.id, meta.id, title + '.pdf', dataBase64);
      await refreshLibrary(); await openNotebook(bc.id, meta.id);
      toast('Added the book “' + title + '” 📕');
    }
  }
  async function addPdfPagesToNotebook(bcId, nbId, name, dataBase64) {
    const rel = await Store.saveAsset(bcId, nbId, name, dataBase64);
    const doc = await window.PDF.load(b64ToBytes(dataBase64));
    const count = Math.min(await window.PDF.pageCount(doc), 200);
    for (let i = 0; i < count; i++) await Store.addPage(bcId, nbId, 'pdf', { file: rel, pageIndex: i });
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
      const has = state.calNotes[key] || state.calEvents.some((ev) => ev.date === key);
      if (has) btn.appendChild(el('span', 'dot'));
      btn.onclick = async () => { state.calSelected = key; renderCalendarGrid(); await renderCalDetail(); };
      grid.appendChild(btn);
    }
  }
  async function renderCalDetail() {
    const key = state.calSelected;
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
        $('event-title').value = ''; await refreshCalendar(); toast('Event added 🗓️');
      } catch (e) { toast(e.message); }
    };
    $('btn-add-reminder-from-cal').onclick = async () => {
      const text = $('event-title').value.trim() || $('day-note-input').value.trim();
      if (!text) { toast('Type an event or note first'); return; }
      await Organizer.addReminder(text, state.calSelected + 'T' + ($('event-start').value || '09:00'));
      $('event-title').value = ''; await refreshReminders(); toast('Reminder created 🔔');
    };
  }

  /* ---------------- reminds ---------------- */
  async function refreshReminders() {
    const list = $('remind-list'); list.innerHTML = '';
    let items = [];
    try { items = await Organizer.listReminders(); } catch (e) { /* noop */ }
    const openCount = items.filter((r) => !r.done).length;
    if (window.PixelHome) window.PixelHome.setData({ remindCount: openCount });
    if (!items.length) { list.appendChild(el('li', null, 'No reminders yet — take it easy 🌿')); return; }
    items.forEach((r) => {
      const li = el('li', (r.done ? 'done ' : '') + (!r.done && r.due && new Date(r.due) < new Date() ? 'overdue' : ''));
      const check = el('input'); check.type = 'checkbox'; check.checked = !!r.done;
      check.onchange = async () => { await Organizer.toggleReminder(r.id, check.checked); await refreshReminders(); };
      const body = el('span', 'r-text', r.text);
      if (r.due) body.appendChild(el('span', 'r-due', '⏰ ' + new Date(r.due).toLocaleString('en-GB')));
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
      await refreshReminders(); toast('Reminder added 🔔');
    };
    $('remind-text').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('btn-add-remind').click(); });
  }

  /* ---------------- pinboard ---------------- */
  let pinZTop = 2;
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
    if (s.tool === 'calligraphy') {
      // Per-segment baked width + speed-gradient colour, so thumbnails
      // and the zoom box show the same gradient as the page.
      const baked = (window.DrawEngine && s.points.some((q) => q.w == null || q.c == null))
        ? DrawEngine.computeCalligraphyPoints(s.points, s.size || 3, s.nib, s.color) : null;
      ctx.lineCap = (window.DrawEngine && DrawEngine.calligraphyNib(s.nib).cap) || 'round';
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
    ctx.lineWidth = Math.max(0.6, (s.size || 3) * scale * (s.tool === 'highlighter' ? 3 : 1));
    ctx.beginPath();
    s.points.forEach((p, i) => {
      const x = p.x * scale, y = p.y * scale;
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    });
    if (s.points.length === 1) ctx.lineTo(s.points[0].x * scale + 0.1, s.points[0].y * scale);
    ctx.stroke(); ctx.restore();
  }
  function renderStrokesTo(ctx, strokes, scale) {
    const all = (strokes || []).filter((s) => s.points && s.points.length);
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
    renderPinboard();
    if (window.PixelHome) window.PixelHome.setData({ pinNotes: state.pinNotes });
  }
  function renderPinboard() {
    const board = $('pinboard'); board.innerHTML = '';
    if (!state.pinNotes.length) {
      const empty = el('div', 'pin-empty');
      empty.appendChild(el('div', 'pin-empty-pin', '📌'));
      empty.appendChild(el('div', 'pin-empty-title', 'Pin something lovely'));
      empty.appendChild(el('div', 'pin-empty-sub',
        'Add a sticky note or pin a picture — drag notes around the board, ✎ to draw on one.'));
      board.appendChild(empty);
    }
    state.pinNotes.forEach((note, idx) => {
      const picture = isPinPicture(note);
      const n = el('div', 'pin-note ' + (picture ? 'pin-note-picture' : 'pin-note-text'));
      n.style.left = (note.x || 0) + 'px'; n.style.top = (note.y || 0) + 'px';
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
      const drawBtn = el('button', null, '✎'); drawBtn.title = 'Draw on this note';
      drawBtn.setAttribute('aria-label', 'Draw on this note');
      drawBtn.onclick = (e) => { e.stopPropagation(); pinDrawModal(note); };
      const del = el('button', null, '×'); del.title = 'Remove note';
      del.setAttribute('aria-label', 'Remove note');
      del.onclick = async (e) => { e.stopPropagation(); await Organizer.deletePinNote(note.id); await refreshPinboard(); };
      actions.append(drawBtn, del); n.appendChild(actions);
      n.addEventListener('dblclick', async () => {
        const text = window.prompt('Edit the note text:', note.text || '');
        if (text == null) return;
        await Organizer.updatePinNote(note.id, { text }); await refreshPinboard();
      });
      makePinDraggable(n, note);
      board.appendChild(n);
    });
  }
  function makePinDraggable(node, note) {
    node.addEventListener('pointerdown', (e) => {
      if (e.target.closest('.pin-actions')) return;
      const board = $('pinboard').getBoundingClientRect();
      const startX = e.clientX, startY = e.clientY, ox = note.x || 0, oy = note.y || 0;
      let moved = false;
      node.classList.add('is-dragging');
      node.style.zIndex = String(++pinZTop);
      const move = (ev) => {
        moved = true;
        note.x = Math.max(0, Math.min(Math.max(0, board.width - node.offsetWidth), ox + ev.clientX - startX));
        note.y = Math.max(0, Math.min(Math.max(0, board.height - node.offsetHeight), oy + ev.clientY - startY));
        node.style.left = note.x + 'px'; node.style.top = note.y + 'px';
      };
      const up = async () => {
        node.classList.remove('is-dragging');
        window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up);
        if (moved) { try { await Organizer.updatePinNote(note.id, { x: note.x, y: note.y }); } catch (err) { /* noop */ } }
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
    const engine = new DrawEngine(cv, { onChange: () => {} });
    engine.resize(480, 360); engine.setTool('pen'); engine.setColor(state.color); engine.setSize(3);
    engine.loadStrokes(note.strokes || []);
    /* Row 1: drawing tools + undo. Row 2: the 8 ink colours, labelled.
       (One shared flex row used to spill 2 dots + undo onto a second
       line, because tools + dots + undo are wider than the dialog.) */
    const tools = el('div', 'pin-draw-tools');
    tools.setAttribute('role', 'group'); tools.setAttribute('aria-label', 'Drawing tools');
    [['pen', '✒️ Pen'], ['highlighter', '🖍️ Highlight'], ['eraser', '🧽 Eraser']].forEach(([t, label]) => {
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
    undo.type = 'button'; undo.title = 'Undo the last stroke';
    undo.onclick = () => engine.undo(); tools.appendChild(undo);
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
      closeModal(); await refreshPinboard(); toast('Drawing saved 📌');
    });
  }
  function wirePinboard() {
    $('btn-add-pin').onclick = async () => {
      const text = window.prompt('Text for the sticky note:', '');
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
      await refreshPinboard(); toast('Picture pinned 📌');
    };
  }

  /* ---------------- whiteboard (infinite canvas) ---------------- */
  const wb = {
    data: { strokes: [], texts: [], images: [], camera: { x: 0, y: 0, zoom: 1 } },
    tool: 'pen', color: INK_COLORS[0], size: 4, drawing: null, panning: null,
    history: [], historyIdx: -1, saveTimer: null, imgCache: {},
  };
  function wbSnapshot() {
    wb.history = wb.history.slice(0, wb.historyIdx + 1);
    wb.history.push(JSON.stringify({ strokes: wb.data.strokes, texts: wb.data.texts, images: wb.data.images }));
    if (wb.history.length > 60) wb.history.shift();
    wb.historyIdx = wb.history.length - 1;
  }
  function wbRestore(json) {
    const d = JSON.parse(json);
    wb.data.strokes = d.strokes; wb.data.texts = d.texts; wb.data.images = d.images;
    drawWhiteboard(); wbMarkDirty();
  }
  function wbMarkDirty() {
    $('wb-status').textContent = 'Saving…';
    clearTimeout(wb.saveTimer);
    wb.saveTimer = setTimeout(async () => {
      try {
        await Organizer.saveWhiteboard(wb.data);
        $('wb-status').textContent = 'Saved ✓ ' + new Date().toLocaleTimeString('en-US');
      } catch (e) { $('wb-status').textContent = 'Save failed: ' + e.message; }
    }, 700);
  }
  async function loadWhiteboard() {
    try {
      const d = await Organizer.getWhiteboard();
      wb.data = {
        strokes: d.strokes || [], texts: d.texts || [], images: d.images || [],
        camera: d.camera && isFinite(d.camera.zoom) ? d.camera : { x: 0, y: 0, zoom: 1 },
      };
    } catch (e) { /* keep blank */ }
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
    $('wb-zoom-label').textContent = Math.round(cam.zoom * 100) + '%';
  }
  function wbToWorld(e) {
    const r = $('wb-canvas').getBoundingClientRect();
    const cam = wb.data.camera;
    return { x: (e.clientX - r.left - cam.x) / cam.zoom, y: (e.clientY - r.top - cam.y) / cam.zoom };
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
      drawWhiteboard(); wbMarkDirty();
    }
  }
  function wireWhiteboard() {
    document.querySelectorAll('[data-wb-tool]').forEach((b) => {
      b.onclick = () => {
        wb.tool = b.dataset.wbTool;
        document.querySelectorAll('[data-wb-tool]').forEach((x) => x.classList.toggle('active', x === b));
        $('wb-canvas').style.cursor = wb.tool === 'pan' ? 'grab' : 'crosshair';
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
    $('wb-undo').onclick = () => { if (wb.historyIdx > 0) { wb.historyIdx--; wbRestore(wb.history[wb.historyIdx]); } };
    $('wb-redo').onclick = () => { if (wb.historyIdx < wb.history.length - 1) { wb.historyIdx++; wbRestore(wb.history[wb.historyIdx]); } };
    $('wb-clear').onclick = () => {
      if (!window.confirm('Clear the whole whiteboard?')) return;
      wb.data.strokes = []; wb.data.texts = []; wb.data.images = [];
      wbSnapshot(); drawWhiteboard(); wbMarkDirty();
    };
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
      wb.data.images.push({
        id: crypto.randomUUID(), x: (120 - cam.x) / cam.zoom, y: (100 - cam.y) / cam.zoom,
        w: 340, h: 240, dataUrl: 'data:' + mimeFromName(res.name) + ';base64,' + res.dataBase64,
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
      const cam = wb.data.camera;
      const r = cv.getBoundingClientRect();
      const mx = e.clientX - r.left, my = e.clientY - r.top;
      const before = { x: (mx - cam.x) / cam.zoom, y: (my - cam.y) / cam.zoom };
      cam.zoom = Math.max(0.15, Math.min(4, cam.zoom * (e.deltaY < 0 ? 1.1 : 0.9)));
      cam.x = mx - before.x * cam.zoom; cam.y = my - before.y * cam.zoom;
      drawWhiteboard(); wbMarkDirty();
    }, { passive: false });
    cv.addEventListener('pointerdown', (e) => {
      cv.setPointerCapture(e.pointerId);
      const pos = wbToWorld(e);
      if (wb.tool === 'pan' || spaceDown || e.button === 1) {
        wb.panning = { startX: e.clientX, startY: e.clientY, camX: wb.data.camera.x, camY: wb.data.camera.y };
        return;
      }
      if (wb.tool === 'text') {
        const text = window.prompt('Text for the whiteboard:', '');
        if (text && text.trim()) {
          wb.data.texts.push({ id: crypto.randomUUID(), x: pos.x, y: pos.y, text: text.trim(), color: wb.color, fontSize: 24 });
          wbSnapshot(); drawWhiteboard(); wbMarkDirty();
        }
        return;
      }
      if (wb.tool === 'eraser') { wb.erasing = true; wb.eraseLast = null; wbEraseAt(pos); return; }
      wb.drawing = { tool: wb.tool, color: wb.color, size: wb.size, points: [{ x: pos.x, y: pos.y, p: e.pressure > 0 ? e.pressure : 0.5 }] };
      drawWhiteboard();
    });
    cv.addEventListener('pointermove', (e) => {
      if (wb.panning) {
        wb.data.camera.x = wb.panning.camX + e.clientX - wb.panning.startX;
        wb.data.camera.y = wb.panning.camY + e.clientY - wb.panning.startY;
        drawWhiteboard(); return;
      }
      const pos = wbToWorld(e);
      if (wb.erasing) { wbEraseAt(pos); return; }
      if (!wb.drawing) return;
      wb.drawing.points.push({ x: pos.x, y: pos.y, p: e.pressure > 0 ? e.pressure : 0.5 });
      drawWhiteboard();
    });
    const finish = () => {
      if (wb.panning) { wb.panning = null; wbMarkDirty(); }
      if (wb.erasing) { wb.erasing = false; wb.eraseLast = null; wbSnapshot(); }
      if (wb.drawing) {
        wb.data.strokes.push(wb.drawing); wb.drawing = null;
        wbSnapshot(); drawWhiteboard(); wbMarkDirty();
      }
    };
    cv.addEventListener('pointerup', finish);
    cv.addEventListener('pointercancel', finish);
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
    if (page && page.template) return { template: page.template, pattern: base.pattern };
    return base;
  }
  function markDirty() {
    if (!state.currentNb) return;
    setStatus('Saving…');
    clearTimeout(state.saveTimer);
    state.saveTimer = setTimeout(saveCurrentPage, 800);
  }
  async function saveCurrentPage() {
    if (!state.currentNb || state.view !== 'notebook') return;
    const page = currentPage(); if (!page) return;
    if (state.engine) page.strokes = state.engine.getStrokes();
    collectOverlayIntoPage(page);
    try {
      await Store.savePage(state.currentBc, state.currentNb.meta.id, page);
      setStatus('Saved ✓ ' + new Date().toLocaleTimeString('en-US'));
    } catch (e) { setStatus('Save failed: ' + e.message); }
  }
  function unlockModal(bcId, nbId, title, onUnlocked) {
    const modal = openModal('🔒 Notebook is locked', '“' + (title || 'Notebook') + '” needs a password to open. This is a private in-app lock.');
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
      await Store.addPage(bcId, nbId, 'blank', null, { template: notebookPaper().template });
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
  }
  async function reloadNotebookKeepPage(pageId) {
    state.currentNb = await Store.getNotebook(state.currentBc, state.currentNb.meta.id);
    const idx = state.currentNb.pages.findIndex((p) => p.id === pageId);
    state.currentPageIdx = idx === -1 ? 0 : idx;
    renderPageList();
    await selectPage(state.currentPageIdx, true);
  }
  function ensureEngine() {
    if (state.engine) return;
    state.engine = new DrawEngine($('draw-canvas'), { onChange: () => { markDirty(); drawZoombox(); } });
    state.engine.resize(PAGE_W, PAGE_H);
    state.engine.setColor(state.color); state.engine.setSize(state.size);
    if (state.engine.setCalligraphyNib) state.nib = state.engine.setCalligraphyNib(state.nib);
  }
  async function selectPage(idx, skipSave) {
    if (!skipSave) await saveCurrentPage();
    if (!state.currentNb || !state.currentNb.pages[idx]) return;
    state.currentPageIdx = idx;
    const page = currentPage();
    $('page-title').textContent = (page.kind === 'pdf' ? '📄 ' : '') + (page.title || ('Page ' + (idx + 1))) +
      ' / ' + state.currentNb.pages.length;
    renderPageList();
    ensureEngine();
    state.engine.loadStrokes(page.strokes || []);
    setTool(state.tool);
    renderPaper();
    renderOverlay(page);
    await renderPdfBackground(page);
    applyZoom();
    drawZoombox();
  }
  function renderPaper() {
    const page = currentPage(); if (!page) return;
    const cv = $('paper-canvas');
    if (page.kind === 'pdf') { cv.getContext('2d').clearRect(0, 0, PAGE_W, PAGE_H); return; }
    window.Paper.draw(cv.getContext('2d'), PAGE_W, PAGE_H, pagePaper(page));
  }
  async function renderPdfBackground(page) {
    const cv = $('pdf-canvas');
    const ctx = cv.getContext('2d');
    ctx.clearRect(0, 0, cv.width, cv.height);
    cv.style.display = page.kind === 'pdf' ? 'block' : 'none';
    state.pdfDoc = null;
    if (page.kind !== 'pdf' || !page.pdf) return;
    try {
      const b64 = await Store.readAsset(state.currentBc, state.currentNb.meta.id, page.pdf.file);
      const doc = await window.PDF.load(b64ToBytes(b64));
      state.pdfDoc = doc;
      const size = await window.PDF.getPageSize(doc, page.pdf.pageIndex || 0);
      await window.PDF.renderPage(doc, page.pdf.pageIndex || 0, cv, PAGE_W / size.width);
      cv.style.width = PAGE_W + 'px'; cv.style.height = PAGE_H + 'px';
    } catch (e) { setStatus('Couldn’t open PDF: ' + e.message); }
  }
  function applyZoom() {
    const z = state.zoom;
    $('page-scaler').style.width = PAGE_W * z + 'px';
    $('page-scaler').style.height = PAGE_H * z + 'px';
    const wrap = $('page-wrap');
    if (!state.flipping) wrap.style.transform = 'scale(' + z + ')';
    $('zoom-label').textContent = Math.round(z * 100) + '%';
    if (state.engine) state.engine.setZoom(z);
  }
  /* Page flip: rotate the sheet in 3D, swap the page mid-flip. */
  async function flipTo(idx) {
    if (state.flipping || !state.currentNb) return;
    if (idx < 0 || idx >= state.currentNb.pages.length || idx === state.currentPageIdx) return;
    const dir = idx > state.currentPageIdx ? 1 : -1;
    state.flipping = true;
    await saveCurrentPage();
    const wrap = $('page-wrap'), z = state.zoom;
    const dx = dir > 0 ? 0 : -(PAGE_W - PAGE_W * z);
    const tf = (deg) => 'translateX(' + dx + 'px) scale(' + z + ') rotateY(' + deg + 'deg)';
    wrap.style.transition = 'transform 270ms ease-in';
    wrap.style.transformOrigin = dir > 0 ? 'left top' : 'right top';
    wrap.style.transform = tf(dir > 0 ? -72 : 72);
    await new Promise((r) => setTimeout(r, 280));
    await selectPage(idx, true);
    wrap.style.transition = 'none';
    wrap.style.transform = tf(dir > 0 ? 72 : -72);
    requestAnimationFrame(() => {
      wrap.style.transition = 'transform 300ms ease-out';
      wrap.style.transform = tf(0);
      setTimeout(() => {
        wrap.style.transition = ''; wrap.style.transformOrigin = 'top left';
        state.flipping = false; applyZoom();
      }, 320);
    });
  }

  /* ---------------- page strip / overview / insert ---------------- */
  function pageThumb(page, idx, big) {
    const wrap = el('div', 'page-thumb' + (idx === state.currentPageIdx ? ' active' : ''));
    const cv = document.createElement('canvas');
    cv.width = big ? 236 : 208; cv.height = big ? 334 : 294;
    const ctx = cv.getContext('2d');
    ctx.scale(cv.width / PAGE_W, cv.height / PAGE_H);
    if (page.kind === 'pdf') {
      ctx.fillStyle = '#FFF4E8'; ctx.fillRect(0, 0, PAGE_W, PAGE_H);
      ctx.fillStyle = '#C65D7B'; ctx.font = '120px sans-serif'; ctx.fillText('📄', PAGE_W / 2 - 70, PAGE_H / 2);
    } else {
      window.Paper.draw(ctx, PAGE_W, PAGE_H, pagePaper(page));
    }
    renderStrokesTo(ctx, page.strokes || [], 1);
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
      page = await Store.insertPage(state.currentBc, nbId, index, 'blank', null, { template: notebookPaper().template });
    } catch (e) {
      page = await Store.addPage(state.currentBc, nbId, 'blank', null, { template: notebookPaper().template });
      if (page && page.id) await Store.movePage(state.currentBc, nbId, page.id, index);
    }
    state.currentNb = await Store.getNotebook(state.currentBc, nbId);
    const idx = page && page.id ? state.currentNb.pages.findIndex((p) => p.id === page.id) : index;
    renderPageList();
    await selectPage(idx >= 0 ? idx : index, true);
    toast('New page inserted');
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
      thumb.draggable = true;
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
  function pageTemplateModal() {
    const page = currentPage(); if (!page) return;
    const modal = openModal('This page’s paper', 'Only this page changes — other pages stay the same.');
    let picked = page.template || notebookPaper().template;
    modal.body.appendChild(field('Paper type', paperChoiceRow('template', picked, (id) => { picked = id; })));
    modalButtons(modal, 'Apply', async () => {
      try { await Store.setPageTemplate(state.currentBc, state.currentNb.meta.id, page.id, picked); }
      catch (e) { /* older backend */ }
      page.template = picked;
      closeModal(); renderPaper(); renderPageList(); markDirty();
      toast('Page paper updated');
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
        row.appendChild(el('span', null, '🕘 ' + (isNaN(Date.parse(when)) ? when : new Date(when).toLocaleString('en-US'))));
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
  function renderOverlay(page) {
    const ov = $('overlay'); ov.innerHTML = '';
    (page.texts || []).forEach((t) => ov.appendChild(makeTextBox(t)));
    (page.images || []).forEach((img) => ov.appendChild(makeImageBox(page, img)));
    (page.stickers || []).forEach((st) => ov.appendChild(makeStickerBox(page, st)));
    if (state.zoombox.on) ov.appendChild(makeZoomRegion());
  }
  function collectOverlayIntoPage(page) {
    const ov = $('overlay');
    (page.texts || []).forEach((t) => {
      const box = ov.querySelector('[data-id="' + t.id + '"] .text-content');
      if (box) t.text = box.innerText;
    });
  }
  function makeTextBox(t) {
    const box = el('div', 'text-box');
    box.style.left = t.x + 'px'; box.style.top = t.y + 'px'; box.style.width = (t.w || 300) + 'px';
    box.dataset.id = t.id;
    const content = el('div', 'text-content');
    content.contentEditable = 'true';
    content.style.fontSize = (t.fontSize || 17) + 'px';
    content.style.color = t.color || '#2B2135';
    content.innerText = t.text || '';
    content.addEventListener('input', markDirty);
    box.appendChild(content);
    const del = el('button', 'box-del', '×');
    del.onclick = (e) => {
      e.stopPropagation();
      const page = currentPage();
      page.texts = page.texts.filter((x) => x.id !== t.id);
      renderOverlay(page); markDirty();
    };
    box.appendChild(del);
    makeDraggable(box, t, (e) => e.target.classList.contains('text-content'));
    box.addEventListener('dblclick', () => content.focus());
    return box;
  }
  function makeImageBox(page, img) {
    const box = el('div', 'img-box');
    box.style.left = img.x + 'px'; box.style.top = img.y + 'px';
    box.style.width = img.w + 'px'; box.style.height = img.h + 'px';
    box.dataset.id = img.id;
    const tag = document.createElement('img');
    tag.style.width = '100%'; tag.style.height = '100%'; tag.draggable = false;
    if (img.dataUrl) tag.src = img.dataUrl;
    else if (img.src) {
      Store.readAsset(state.currentBc, state.currentNb.meta.id, img.src)
        .then((b64) => { tag.src = 'data:' + mimeFromName(img.src) + ';base64,' + b64; })
        .catch(() => {});
    }
    box.appendChild(tag);
    const del = el('button', 'box-del', '×');
    del.onclick = (e) => {
      e.stopPropagation();
      page.images = page.images.filter((x) => x.id !== img.id);
      renderOverlay(page); markDirty();
    };
    box.appendChild(del);
    const resize = el('span', 'handle resize', '⤡'); resize.title = 'Drag to resize';
    box.appendChild(resize);
    makeDraggable(box, img, (e) => e.target.closest('.handle,.box-del'));
    resize.addEventListener('pointerdown', (e) => {
      e.preventDefault(); e.stopPropagation();
      const startX = e.clientX, ow = img.w, oh = img.h;
      const move = (ev) => {
        img.w = Math.max(40, Math.min(PAGE_W - img.x, ow + (ev.clientX - startX) / state.zoom));
        img.h = Math.max(24, oh * img.w / ow);
        box.style.width = img.w + 'px'; box.style.height = img.h + 'px';
      };
      const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); markDirty(); };
      window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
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
  function makeStickerBox(page, st) {
    const box = el('div', 'sticker-box');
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
    del.onclick = (e) => {
      e.stopPropagation();
      page.stickers = (page.stickers || []).filter((x) => x.id !== st.id);
      renderOverlay(page); markDirty();
    };
    box.appendChild(del);
    const rotate = el('span', 'handle rotate', '↻'); rotate.title = 'Drag to rotate';
    const resize = el('span', 'handle resize', '⤡'); resize.title = 'Drag to resize';
    box.append(rotate, resize);
    makeDraggable(box, st, (e) => e.target.closest('.handle,.box-del'), place);
    rotate.addEventListener('pointerdown', (e) => {
      e.preventDefault(); e.stopPropagation();
      const r = $('page-wrap').getBoundingClientRect();
      const cx = r.left + (st.x + st.w / 2) * state.zoom;
      const cy = r.top + (st.y + st.h / 2) * state.zoom;
      const move = (ev) => {
        st.rotation = Math.round(Math.atan2(ev.clientY - cy, ev.clientX - cx) * 180 / Math.PI + 90);
        place();
      };
      const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); markDirty(); };
      window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
    });
    resize.addEventListener('pointerdown', (e) => {
      e.preventDefault(); e.stopPropagation();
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
      const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); markDirty(); };
      window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
    });
    return box;
  }
  function makeDraggable(boxEl, obj, ignore, onPlace) {
    boxEl.addEventListener('pointerdown', (e) => {
      if (e.target.classList.contains('box-del') || (ignore && ignore(e))) return;
      e.preventDefault();
      const startX = e.clientX, startY = e.clientY, ox = obj.x, oy = obj.y;
      const move = (ev) => {
        obj.x = Math.max(0, Math.min(PAGE_W - 30, ox + (ev.clientX - startX) / state.zoom));
        obj.y = Math.max(0, Math.min(PAGE_H - 30, oy + (ev.clientY - startY) / state.zoom));
        if (onPlace) onPlace();
        else { boxEl.style.left = obj.x + 'px'; boxEl.style.top = obj.y + 'px'; }
      };
      const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); markDirty(); };
      window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
    });
  }
  function stickerModal() {
    const page = currentPage(); if (!page) return;
    const modal = openModal('Stickers & washi tape', 'Click to stick one on the page — drag to move, ↻ to rotate, ⤡ to resize.');
    const grid = el('div', 'sticker-grid');
    STICKERS.forEach((emoji) => {
      const b = el('button', null, emoji);
      b.onclick = () => {
        page.stickers = page.stickers || [];
        page.stickers.push({ id: crypto.randomUUID(), kind: 'sticker', content: emoji,
          x: PAGE_W / 2 - 40, y: 240, w: 84, h: 84, rotation: 0, color: null });
        closeModal(); renderOverlay(page); markDirty();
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
        page.stickers = page.stickers || [];
        page.stickers.push({ id: crypto.randomUUID(), kind: 'washi', content: w.pattern, pattern: w.pattern,
          x: PAGE_W / 2 - 110, y: 200, w: 220, h: 46, rotation: -4, color: w.color });
        closeModal(); renderOverlay(page); markDirty();
      };
      washiRow.appendChild(b);
    });
    modal.body.appendChild(field('Washi tape', washiRow));

    // Custom sticker library (saved in settings, rides in backups).
    const mineHead = el('div', 'row-gap');
    const createBtn = el('button', 'pill-btn solid', '＋ Create sticker from a picture');
    createBtn.onclick = () => stickerCreatorModal();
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
          stickerModal(); // re-render the library
          toast('Sticker deleted');
        };
        b.appendChild(del);
        b.onclick = () => { closeModal(); placeCustomSticker(sticker); };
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
  function placeCustomSticker(sticker) {
    const page = currentPage(); if (!page) return;
    const img = new Image();
    img.onload = () => {
      const aspect = img.naturalWidth / Math.max(1, img.naturalHeight);
      const fit = window.InkReading
        ? InkReading.fitWithin(img.naturalWidth, img.naturalHeight, 190, 190, { upscale: true })
        : { w: 150, h: 150 };
      page.stickers = page.stickers || [];
      page.stickers.push({ id: crypto.randomUUID(), kind: 'sticker', content: sticker.dataUrl,
        name: sticker.name, custom: true, aspect,
        x: PAGE_W / 2 - fit.w / 2, y: 250, w: fit.w, h: fit.h, rotation: 0, color: null });
      renderOverlay(page); markDirty();
      toast('Sticker placed — drag to move, ↻ rotate, ⤡ resize');
    };
    img.onerror = () => toast('That sticker picture could not be loaded');
    img.src = sticker.dataUrl;
  }
  /* Create a sticker: upload (or paste) a picture, crop with the
     sliders, optionally remove the background (edge flood-fill), then
     save it to the library and/or place it straight away. */
  function stickerCreatorModal() {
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
      toast('Saved to My stickers 🌸');
      if (place) placeCustomSticker(sticker);
      else stickerModal();
    }
    modal.body.appendChild(field('Picture', fileInput));
    modal.body.appendChild(field('Preview', previewWrap));
    modal.body.appendChild(field('Crop', sliders));
    modal.body.appendChild(bgRow);
    modal.body.appendChild(tolWrap);
    modal.body.appendChild(field('Name', nameInput));
    const cancel = el('button', 'pill-btn', 'Cancel');
    cancel.onclick = () => { cleanup(); stickerModal(); };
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
        r.y = Math.max(0, Math.min(PAGE_H - r.h, oy + (ev.clientY - startY) / state.zoom));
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
    if (page && page.kind !== 'pdf') window.Paper.draw(ctx, PAGE_W, PAGE_H, pagePaper(page));
    else { ctx.fillStyle = '#fff'; ctx.fillRect(r.x, r.y, r.w, r.h); }
    const strokes = state.engine ? state.engine.getStrokes() : (page && page.strokes) || [];
    renderStrokesTo(ctx, state.zoombox.drawing ? strokes.concat([state.zoombox.drawing]) : strokes, 1);
    ctx.restore();
  }
  function wireZoombox() {
    const toggle = (on) => {
      state.zoombox.on = on;
      $('zoombox-panel').classList.toggle('hidden', !on);
      $('btn-zoombox').classList.toggle('active', on);
      const page = currentPage(); if (page) renderOverlay(page);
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
      if (!state.engine) return;
      cv.setPointerCapture(e.pointerId);
      const pos = toPage(e);
      if (state.tool === 'eraser') {
        // Area eraser, same disc as the page (Size control + 8px ring);
        // the drag is one undo step, finished in finish() below.
        state.zoombox.erasing = true;
        state.engine.beginEraseGesture(pos.x, pos.y, state.size / 2 + 4);
        drawZoombox(); return;
      }
      const tool = ['pen', 'pencil', 'inkpen', 'calligraphy', 'highlighter'].includes(state.tool) ? state.tool : 'pen';
      state.zoombox.drawing = { tool, color: state.color, size: state.size,
        points: [{ x: pos.x, y: pos.y, p: e.pressure > 0 ? e.pressure : 0.5, t: e.timeStamp || Date.now() }] };
      if (tool === 'calligraphy') state.zoombox.drawing.nib = state.nib;
      drawZoombox();
    });
    cv.addEventListener('pointermove', (e) => {
      if (state.zoombox.erasing && state.engine) {
        const pos = toPage(e);
        state.engine.eraseGestureTo(pos.x, pos.y);
        drawZoombox(); return;
      }
      if (!state.zoombox.drawing) return;
      const pos = toPage(e);
      state.zoombox.drawing.points.push({ x: pos.x, y: pos.y, p: e.pressure > 0 ? e.pressure : 0.5, t: e.timeStamp || Date.now() });
      drawZoombox();
    });
    const finish = () => {
      if (state.zoombox.erasing && state.engine) {
        state.zoombox.erasing = false;
        if (state.engine.endEraseGesture()) markDirty();
        drawZoombox(); return;
      }
      if (!state.zoombox.drawing || !state.engine) return;
      const strokes = state.engine.getStrokes();
      if (state.zoombox.drawing.tool === 'calligraphy' && window.DrawEngine) {
        const baked = DrawEngine.computeCalligraphyPoints(state.zoombox.drawing.points,
          state.zoombox.drawing.size, state.zoombox.drawing.nib, state.zoombox.drawing.color);
        state.zoombox.drawing.points.forEach((q, i) => { q.w = baked[i].w; q.c = baked[i].c; });
      }
      strokes.push(state.zoombox.drawing);
      state.zoombox.drawing = null;
      state.engine.loadStrokes(strokes);
      markDirty(); drawZoombox();
    };
    cv.addEventListener('pointerup', finish);
    cv.addEventListener('pointercancel', finish);
  }

  /* ---------------- toolbar ---------------- */
  function setTool(tool) {
    state.tool = tool;
    const nibGroup = $('nib-group');
    if (nibGroup) nibGroup.classList.toggle('hidden', tool !== 'calligraphy');
    document.querySelectorAll('#tool-buttons [data-tool]').forEach((b) =>
      b.classList.toggle('active', b.dataset.tool === tool));
    if (state.engine) state.engine.setTool(tool === 'text' || tool === 'image' ? 'pen' : tool);
    $('draw-canvas').style.pointerEvents = (tool === 'text' || tool === 'image') ? 'none' : 'auto';
    $('overlay').style.pointerEvents = (tool === 'text' || tool === 'image') ? 'auto' : 'none';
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
  async function insertPastedImage(blob) {
    const page = currentPage(); if (!page) return;
    try {
      const processed = await processImageBlob(blob, { trim: true });
      const fit = window.InkReading
        ? InkReading.fitWithin(processed.srcW, processed.srcH, PAGE_W - 140, PAGE_H - 280, { upscale: true })
        : { w: 420, h: 300 };
      // Small pastes (icons, snippets) should not blow up to full width.
      const w = Math.min(fit.w, Math.max(processed.srcW, 180));
      const h = Math.round(fit.h * w / fit.w);
      const place = window.InkReading
        ? InkReading.centeredPlacement(w, h, PAGE_W, PAGE_H) : { x: 90, y: 160 };
      page.images = page.images || [];
      page.images.push({ id: crypto.randomUUID(), x: place.x, y: place.y, w, h,
        dataUrl: processed.dataUrl, pasted: true });
      renderOverlay(page);
      setTool('image'); // overlay interactive: drag to move, ⤡ to resize
      markDirty();
      toast(processed.trimmed
        ? 'Pasted image — borders trimmed, fitted to the page. Drag to move it.'
        : 'Pasted image — fitted to the page. Drag to move it.');
    } catch (e) {
      toast('Couldn’t paste that image: ' + (e.message || e));
    }
  }
  function wirePaste() {
    document.addEventListener('paste', (e) => {
      const items = (e.clipboardData && e.clipboardData.items) || [];
      let blob = null;
      for (const item of items) {
        if (item.type && item.type.indexOf('image/') === 0) { blob = item.getAsFile(); break; }
      }
      if (!blob) return; // plain text paste: leave it alone
      if (state._stickerCreatorPaste && state._stickerCreatorPaste(blob)) {
        e.preventDefault();
        return;
      }
      if (state.view !== 'notebook' || state.reading.on) return;
      if (e.target.closest && e.target.closest('input,textarea,select,[contenteditable="true"]')) return;
      if ($('modal-root').firstChild) return;
      e.preventDefault();
      insertPastedImage(blob);
    });
  }
  async function insertImageOnPage(name, dataBase64) {
    const page = currentPage(); if (!page) return;
    page.images = page.images || [];
    try {
      const rel = await Store.saveAsset(state.currentBc, state.currentNb.meta.id, name, dataBase64);
      page.images.push({ id: crypto.randomUUID(), x: 80, y: 80, w: 320, h: 220, src: rel });
    } catch (e) {
      page.images.push({ id: crypto.randomUUID(), x: 80, y: 80, w: 320, h: 220,
        dataUrl: 'data:' + mimeFromName(name) + ';base64,' + dataBase64 });
    }
    renderOverlay(page); markDirty();
  }
  function wireToolbar() {
    document.querySelectorAll('#tool-buttons [data-tool]').forEach((b) => {
      b.onclick = async () => {
        const tool = b.dataset.tool;
        if (tool === 'image') {
          setTool('image');
          const res = await window.macNotes.dialog.openImage();
          if (res && !res.canceled) await insertImageOnPage(res.name, res.dataBase64);
          return;
        }
        setTool(tool);
        if (tool === 'text') toast('Double-click the page to add a text box');
      };
    });
    const colors = $('color-swatches');
    INK_COLORS.forEach((hex) => {
      const b = el('button', 'swatch' + (hex === state.color ? ' active' : ''));
      b.style.setProperty('--sw', hex); b.title = hex;
      b.onclick = () => {
        state.color = hex;
        if (state.engine) state.engine.setColor(hex);
        colors.querySelectorAll('.swatch').forEach((x) => x.classList.toggle('active', x === b));
      };
      colors.appendChild(b);
    });
    const custom = el('input', 'swatch-input'); custom.type = 'color'; custom.value = '#C65D7B';
    custom.title = 'Custom colour';
    custom.oninput = () => { state.color = custom.value; if (state.engine) state.engine.setColor(custom.value); };
    colors.appendChild(custom);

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
        if (state.engine && state.engine.setCalligraphyNib) state.engine.setCalligraphyNib(state.nib);
        toast('Nib: ' + DrawEngine.calligraphyNib(state.nib).label + ' — slow = deep ink, fast = light');
      };
    }

    $('btn-undo').onclick = () => { if (state.engine) { state.engine.undo(); markDirty(); } };
    $('btn-redo').onclick = () => { if (state.engine) { state.engine.redo(); markDirty(); } };
    $('size-range').oninput = (e) => {
      state.size = parseInt(e.target.value, 10);
      $('size-label').textContent = state.size;
      if (state.engine) state.engine.setSize(state.size);
    };
    $('tool-zoom-in').onclick = () => { state.zoom = Math.min(2.2, state.zoom + 0.15); applyZoom(); };
    $('tool-zoom-out').onclick = () => { state.zoom = Math.max(0.35, state.zoom - 0.15); applyZoom(); };
    $('stage').addEventListener('wheel', (e) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      state.zoom = Math.max(0.35, Math.min(2.2, state.zoom + (e.deltaY < 0 ? 0.08 : -0.08)));
      applyZoom();
    }, { passive: false });
    $('page-wrap').addEventListener('dblclick', (e) => {
      if (state.tool !== 'text') return;
      const r = $('page-wrap').getBoundingClientRect();
      const page = currentPage(); if (!page) return;
      page.texts = page.texts || [];
      const t = { id: crypto.randomUUID(), x: (e.clientX - r.left) / state.zoom,
        y: (e.clientY - r.top) / state.zoom, w: 300, text: '', fontSize: 17, color: state.color };
      page.texts.push(t);
      renderOverlay(page);
      const box = $('overlay').querySelector('[data-id="' + t.id + '"] .text-content');
      if (box) box.focus();
      markDirty();
    });
    // Click page edges to flip (only with pen-like tools, near the very edge).
    $('stage').addEventListener('pointerdown', (e) => {
      if (state.view !== 'notebook' || !e.altKey) return;
      const r = $('page-wrap').getBoundingClientRect();
      if (e.clientX < r.left + 26) flipTo(state.currentPageIdx - 1);
      else if (e.clientX > r.right - 26) flipTo(state.currentPageIdx + 1);
    });
    $('btn-page-prev').onclick = () => flipTo(state.currentPageIdx - 1);
    $('btn-page-next').onclick = () => flipTo(state.currentPageIdx + 1);
    $('btn-overview').onclick = overviewModal;
    $('btn-sticker').onclick = stickerModal;
    $('btn-page-template').onclick = pageTemplateModal;
    $('btn-versions').onclick = versionsModal;
    $('btn-export-png').onclick = exportCurrentPagePng;
    $('btn-export-pdf').onclick = exportNotebookPdf;
    $('btn-back-library').onclick = async () => {
      await saveCurrentPage();
      showView('home');
      await refreshLibrary();
    };
    $('btn-lock-notebook').onclick = async () => {
      try { await Store.lockNotebook(state.currentBc, state.currentNb.meta.id); } catch (e) { /* noop */ }
      toast('Notebook locked 🔒');
      showView('home'); await refreshLibrary();
    };
    $('btn-add-page').onclick = () => insertPageAt(state.currentNb.pages.length);
    $('btn-add-page-pdf').onclick = async () => {
      const res = await window.macNotes.dialog.openPdf();
      if (!res || res.canceled) return;
      const n = await addPdfPagesToNotebook(state.currentBc, state.currentNb.meta.id, res.name, res.dataBase64);
      state.currentNb = await Store.getNotebook(state.currentBc, state.currentNb.meta.id);
      renderPageList();
      await selectPage(state.currentNb.pages.length - n, true);
      toast('Added PDF — ' + n + (n === 1 ? ' page' : ' pages'));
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
    // Drag & drop onto the page: image -> insert, PDF -> add pages.
    const stage = $('stage');
    stage.addEventListener('dragover', (e) => { e.preventDefault(); stage.classList.add('drop-hl'); });
    stage.addEventListener('dragleave', () => stage.classList.remove('drop-hl'));
    stage.addEventListener('drop', async (e) => {
      e.preventDefault(); stage.classList.remove('drop-hl');
      for (const file of e.dataTransfer.files) {
        if (/\.pdf$/i.test(file.name)) {
          const n = await addPdfPagesToNotebook(state.currentBc, state.currentNb.meta.id, file.name, await fileToBase64(file));
          state.currentNb = await Store.getNotebook(state.currentBc, state.currentNb.meta.id);
          renderPageList(); toast('Added ' + n + ' PDF ' + (n === 1 ? 'page' : 'pages'));
        } else if (/^image\//.test(file.type)) {
          await insertImageOnPage(file.name, await fileToBase64(file));
        }
      }
    });
  }

  /* ---------------- export ---------------- */
  async function compositePageCanvas(page) {
    const out = document.createElement('canvas');
    out.width = PAGE_W; out.height = PAGE_H;
    const ctx = out.getContext('2d');
    if (page.kind === 'pdf' && state.pdfDoc) {
      ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, PAGE_W, PAGE_H);
      const tmp = document.createElement('canvas');
      const psize = await window.PDF.getPageSize(state.pdfDoc, page.pdf.pageIndex || 0);
      await window.PDF.renderPage(state.pdfDoc, page.pdf.pageIndex || 0, tmp, PAGE_W / psize.width);
      ctx.drawImage(tmp, 0, 0, PAGE_W, PAGE_H);
    } else {
      window.Paper.draw(ctx, PAGE_W, PAGE_H, pagePaper(page));
    }
    ctx.drawImage($('draw-canvas'), 0, 0, PAGE_W, PAGE_H);
    for (const img of page.images || []) {
      try {
        const src = img.dataUrl || ('data:' + mimeFromName(img.src) + ';base64,' +
          await Store.readAsset(state.currentBc, state.currentNb.meta.id, img.src));
        const im = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; });
        ctx.drawImage(im, img.x, img.y, img.w, img.h);
      } catch (e) { /* skip missing image */ }
    }
    for (const st of page.stickers || []) {
      ctx.save();
      ctx.translate(st.x + st.w / 2, st.y + st.h / 2);
      ctx.rotate((st.rotation || 0) * Math.PI / 180);
      if (st.kind === 'washi') {
        ctx.globalAlpha = 0.62; ctx.fillStyle = st.color || '#EFA8BE';
        ctx.fillRect(-st.w / 2, -st.h / 2, st.w, st.h);
      } else if (typeof st.content === 'string' && st.content.indexOf('data:image/') === 0) {
        try {
          const im = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = st.content; });
          ctx.drawImage(im, -st.w / 2, -st.h / 2, st.w, st.h);
        } catch (e) { /* skip broken sticker */ }
      } else {
        ctx.font = Math.min(st.w, st.h) * 0.92 + 'px sans-serif';
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(st.content || '🌸', 0, 0);
      }
      ctx.restore();
    }
    for (const t of page.texts || []) {
      ctx.fillStyle = t.color || '#2B2135';
      ctx.font = (t.fontSize || 17) + 'px sans-serif';
      let y = t.y + (t.fontSize || 17);
      for (const line of (t.text || '').split('\n')) { ctx.fillText(line, t.x, y); y += (t.fontSize || 17) * 1.45; }
    }
    return out;
  }
  async function exportCurrentPagePng() {
    await saveCurrentPage();
    const canvas = await compositePageCanvas(currentPage());
    const name = (state.currentNb.meta.title + '-page-' + (state.currentPageIdx + 1) + '.png').replace(/[\\/:*?"<>|]/g, '_');
    await window.macNotes.export.savePng(canvas.toDataURL('image/png'), name);
    toast('PNG exported');
  }
  async function exportNotebookPdf() {
    await saveCurrentPage();
    const pages = state.currentNb.pages;
    const keepIdx = state.currentPageIdx;
    const imgs = [];
    for (let i = 0; i < pages.length; i++) {
      await selectPage(i, true);
      imgs.push((await compositePageCanvas(pages[i])).toDataURL('image/png'));
    }
    await selectPage(keepIdx, true);
    const printRoot = el('div'); printRoot.id = 'print-root';
    imgs.forEach((src, i) => {
      const im = document.createElement('img');
      // A4 at 96dpi; no break after the last page (would add a blank page).
      im.style.cssText = 'width:794px;height:1123px;display:block;' +
        (i < imgs.length - 1 ? 'page-break-after:always;' : '');
      im.src = src;
      printRoot.appendChild(im);
    });
    document.body.classList.add('printing');
    document.body.appendChild(printRoot);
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
    if (btn) btn.textContent = state.reading.muted ? '🔇 Sound off' : '🔊 Sound on';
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

  /* ---------------- settings: backup + shortcuts ---------------- */
  async function loadSettings() {
    try {
      const s = await Store.getSettings();
      if (s && typeof s === 'object') {
        state.settings = {
          autoBackup: !!s.autoBackup,
          backupFolder: s.backupFolder || '',
          shortcuts: Array.isArray(s.shortcuts) ? s.shortcuts : [],
        };
        if (Array.isArray(s.customStickers)) {
          state._stickersFromSettings = true;
          state.customStickers = window.InkReading
            ? InkReading.normalizeCustomStickers(s.customStickers) : s.customStickers;
        }
      }
    } catch (e) { /* older backend: defaults */ }
    if (!state._stickersFromSettings && !state.customStickers.length) {
      try {
        const local = JSON.parse(localStorage.getItem('macnotes-custom-stickers') || '[]');
        if (window.InkReading) state.customStickers = InkReading.normalizeCustomStickers(local);
      } catch (e) { /* no local library */ }
    }
  }
  function comboOf(e) {
    const parts = [];
    if (e.metaKey) parts.push('Cmd');
    if (e.ctrlKey) parts.push('Ctrl');
    if (e.altKey) parts.push('Alt');
    if (e.shiftKey) parts.push('Shift');
    const key = e.key.length === 1 ? e.key.toUpperCase() : e.key;
    if (!['Meta', 'Control', 'Alt', 'Shift'].includes(e.key)) parts.push(key);
    return parts.join('+');
  }
  function runShortcutAction(action) {
    if (TOOLS.includes(action)) { if (state.view === 'notebook') setTool(action); return; }
    switch (action) {
      case 'undo': if (state.view === 'notebook' && state.engine) { state.engine.undo(); markDirty(); } break;
      case 'redo': if (state.view === 'notebook' && state.engine) { state.engine.redo(); markDirty(); } break;
      case 'new-page': if (state.view === 'notebook') insertPageAt(state.currentNb.pages.length); break;
      case 'prev-page': flipTo(state.currentPageIdx - 1); break;
      case 'next-page': flipTo(state.currentPageIdx + 1); break;
      case 'overview': if (state.view === 'notebook') overviewModal(); break;
    }
  }
  function wireKeyboard() {
    document.addEventListener('keydown', (e) => {
      if (state.reading.on) return; // reading mode owns the keyboard
      const typing = e.target.closest('input,textarea,select,[contenteditable="true"]');
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === 'z' && state.view === 'notebook' && state.engine) {
        e.preventDefault();
        if (e.shiftKey) state.engine.redo(); else state.engine.undo();
        markDirty(); return;
      }
      if (typing) return;
      const combo = comboOf(e);
      const hit = (state.settings.shortcuts || []).find((s) => s.key && s.key === combo);
      if (hit) { e.preventDefault(); runShortcutAction(hit.action); return; }
      if (state.view !== 'notebook') return;
      const keyMap = { p: 'pen', c: 'calligraphy', h: 'highlighter', e: 'eraser', t: 'text', l: 'lasso', r: 'ruler' };
      if (!mod && keyMap[e.key.toLowerCase()]) setTool(keyMap[e.key.toLowerCase()]);
      if (e.key === 'ArrowLeft') flipTo(state.currentPageIdx - 1);
      if (e.key === 'ArrowRight') flipTo(state.currentPageIdx + 1);
    });
  }
  /* ---------------- settings: in-app updater ----------------
     The check/download/swap all happen in the main process
     (main/updater.js); this section only renders state. The saved
     GitHub token never comes back to the renderer — only whether
     one exists. A quiet launch check in main puts a dot on the
     Settings button when an update is waiting; no popup. */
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
      ? 'MacNotes ' + check.latestVersion + ' is available — open Settings to update'
      : 'Backup & settings';
  }
  function applyUpdaterState(s) {
    if (!s || typeof s !== 'object') return;
    if (s.currentVersion) state.updater.currentVersion = s.currentVersion;
    if (typeof s.hasToken === 'boolean') state.updater.hasToken = s.hasToken;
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
    const wrap = $('updater-progress');
    if (!wrap || !p) return;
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
        ? 'You are on MacNotes ' + u.currentVersion + '.'
        : 'Checking which version this is…';
    }
    statusBox.innerHTML = '';
    statusBox.classList.remove('is-error');
    let showUpdate = false;
    if (u.installing) {
      statusBox.appendChild(el('b', null, 'Installing the update…'));
      statusBox.appendChild(el('div', null,
        'MacNotes will restart by itself when it is done. Your library is not touched.'));
    } else if (u.busy) {
      statusBox.textContent = 'Checking GitHub for a newer version…';
    } else if (!check) {
      statusBox.textContent = u.hasToken
        ? 'Press “Check for updates” to see whether a newer MacNotes is out.'
        : 'MacNotes releases live in a private GitHub repository, so checking ' +
          'needs a GitHub token (below). Without one, GitHub hides the releases.';
    } else if (check.status === 'up-to-date') {
      statusBox.appendChild(el('b', null, 'You are up to date.'));
      statusBox.appendChild(el('div', null,
        'MacNotes ' + (check.latestVersion || u.currentVersion) + ' is the latest release.'));
    } else if (check.status === 'update-available') {
      statusBox.appendChild(el('b', null, 'MacNotes ' + check.latestVersion + ' is available.'));
      const detail = check.asset
        ? 'Download size: ' + formatBytes(check.asset.size) + '. Installing keeps a backup ' +
          'of this version until the new one has launched successfully.'
        : 'That release has no downloadable macOS zip, so it cannot be installed from here.';
      statusBox.appendChild(el('div', null, detail));
      if (check.notes) statusBox.appendChild(el('div', 'updater-notes', check.notes));
      showUpdate = !!check.asset;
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
        ? '⬆ Update to ' + check.latestVersion : '⬆ Update';
    }
    const tokenInput = $('updater-token-input');
    const clearBtn = $('updater-token-clear');
    if (tokenInput) {
      tokenInput.placeholder = u.hasToken
        ? 'A token is saved on this Mac — paste a new one to replace it'
        : 'Paste a GitHub token (Contents: read-only)';
      tokenInput.disabled = u.busy || u.installing;
    }
    if (clearBtn) {
      clearBtn.classList.toggle('hidden', !u.hasToken);
      clearBtn.disabled = u.busy || u.installing;
    }
    for (const id of ['updater-token-save', 'updater-token-page']) {
      const btn = $(id);
      if (btn) btn.disabled = u.busy || u.installing;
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
    renderUpdaterSection();
    renderUpdaterProgress({ stage: 'downloading', received: 0, total: null, percent: 0 });
    try {
      const res = await bridge.install();
      if (res && res.status === 'restarting') {
        renderUpdaterProgress({ stage: 'restarting', message: 'Update installed. Restarting MacNotes…' });
        return; // main relaunches the app; stay locked
      }
      state.updater.installing = false;
      state.modalLocked = false;
      const progress = $('updater-progress');
      if (progress) progress.classList.add('hidden');
      if (res && res.status === 'up-to-date') {
        state.updater.lastCheck = res;
        toast('You are already on the latest version');
      } else {
        state.updater.lastCheck = {
          status: 'error',
          message: (res && (res.message || res.error)) || 'The update could not be installed.',
        };
      }
      renderSettingsBadge();
      renderUpdaterSection();
    } catch (e) {
      state.updater.installing = false;
      state.modalLocked = false;
      const progress = $('updater-progress');
      if (progress) progress.classList.add('hidden');
      state.updater.lastCheck = { status: 'error', message: e.message };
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
    const updateBtn = el('button', 'pill-btn solid hidden', '⬆ Update');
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

    const tokenRow = el('div', 'updater-token-row');
    const tokenInput = el('input');
    tokenInput.id = 'updater-token-input';
    tokenInput.type = 'password';
    tokenInput.autocomplete = 'off';
    tokenInput.spellcheck = false;
    tokenInput.setAttribute('aria-label', 'GitHub token for update checks');
    const saveBtn = el('button', 'pill-btn', 'Save token');
    saveBtn.id = 'updater-token-save';
    saveBtn.onclick = async () => {
      const bridge = updaterBridge();
      if (!bridge) return;
      try {
        const res = await bridge.setToken(tokenInput.value);
        if (res && res.error) throw new Error(res.error);
        applyUpdaterState(res);
        tokenInput.value = '';
        toast('Token saved on this Mac 🔑');
        await runUpdaterCheck();
      } catch (e) {
        state.updater.lastCheck = { status: 'error', message: e.message || String(e) };
        renderUpdaterSection();
      }
    };
    const clearBtn = el('button', 'pill-btn danger hidden', 'Remove saved token');
    clearBtn.id = 'updater-token-clear';
    clearBtn.onclick = async () => {
      const bridge = updaterBridge();
      if (!bridge) return;
      try {
        const res = await bridge.clearToken();
        if (res && res.error) throw new Error(res.error);
        applyUpdaterState(res);
        toast('Saved token removed');
      } catch (e) { toast(e.message); }
    };
    tokenRow.append(tokenInput, saveBtn, clearBtn);
    section.appendChild(tokenRow);

    const help = el('div', 'muted small updater-help',
      'The token is stored only on this Mac (in the macOS Keychain when available), ' +
      'is never included in library backups, and is only sent to GitHub to read releases. ' +
      'A fine-grained token limited to the ashley8127/mac-notes repository with ' +
      'Contents: read-only is enough.');
    const tokenPageBtn = el('button', 'pill-btn', 'Create a token on GitHub…');
    tokenPageBtn.id = 'updater-token-page';
    tokenPageBtn.onclick = async () => {
      const bridge = updaterBridge();
      if (bridge) { try { await bridge.openTokenPage(); } catch (e) { toast(e.message); } }
    };
    const helpRow = el('div', 'row-gap');
    helpRow.appendChild(tokenPageBtn);
    section.append(help, helpRow);
    return section;
  }

  function settingsModal() {
    const modal = openModal('Settings & backup', 'Check for updates, export your whole library, set up automatic backups, and map shortcuts for the Deco 640’s 8 hardware keys.', true);
    modal.body.appendChild(updaterSection());
    renderUpdaterSection();
    // Refresh version/token/last-check in case the quiet launch
    // check finished after this dialog was opened earlier.
    const bridge = updaterBridge();
    if (bridge) bridge.getState().then(applyUpdaterState).catch(() => {});
    const backupRow = el('div', 'settings-row');
    const backupText = el('div', 'grow');
    backupText.appendChild(el('b', null, 'Export library (.zip)'));
    backupText.appendChild(el('div', 'muted small', 'Packages all bookcases, notebooks, calendar, whiteboard, reminders, and pinboard.'));
    const exportBtn = el('button', 'pill-btn solid', '⬇ Export zip');
    exportBtn.onclick = async () => {
      try {
        const res = await Store.exportLibrary();
        toast(res && res.canceled ? 'Export canceled' : 'Library exported ✓');
      } catch (e) { toast(e.message); }
    };
    backupRow.append(backupText, exportBtn);
    modal.body.appendChild(backupRow);

    const autoRow = el('div', 'settings-row');
    const autoText = el('div', 'grow');
    autoText.appendChild(el('b', null, 'Automatic backup'));
    autoText.appendChild(el('div', 'muted small',
      'Backup folder: ' + (state.settings.backupFolder || '(app default)')));
    const autoCheck = el('input'); autoCheck.type = 'checkbox'; autoCheck.checked = !!state.settings.autoBackup;
    autoCheck.style.cssText = 'width:20px;height:20px;accent-color:var(--accent)';
    autoRow.append(autoText, autoCheck);
    modal.body.appendChild(autoRow);

    // AI status (zero setup for the owner; Mie provisions the key file)
    if (window.MacNotesAI) window.MacNotesAI.renderSettingsSection(modal.body);

    modal.body.appendChild(field('Deco 640 shortcuts (8 hardware keys) — click a key box, then press a key combo',
      el('div', 'muted small', 'Choose an action for each key; combos apply right away while you draw.')));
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
      const keyBtn = el('button', 'shortcut-key', (existing[i] && existing[i].key) || 'Click to assign a key…');
      const slot = { key: (existing[i] && existing[i].key) || '', select };
      keyBtn.onclick = () => {
        keyBtn.textContent = 'Press a key combo… (Esc to clear)';
        keyBtn.classList.add('capturing');
        const capture = (e) => {
          e.preventDefault(); e.stopPropagation();
          document.removeEventListener('keydown', capture, true);
          keyBtn.classList.remove('capturing');
          slot.key = e.key === 'Escape' ? '' : comboOf(e);
          keyBtn.textContent = slot.key || 'Click to assign a key…';
        };
        document.addEventListener('keydown', capture, true);
      };
      slots.push(slot);
      row.append(select, keyBtn);
      modal.body.appendChild(row);
    }
    modalButtons(modal, 'Save settings', async () => {
      state.settings = {
        autoBackup: autoCheck.checked,
        backupFolder: state.settings.backupFolder || '',
        shortcuts: slots.map((s) => ({ key: s.key, action: s.select.value })).filter((s) => s.key),
        customStickers: state.customStickers,
      };
      try { await Store.saveSettings(state.settings); toast('Settings saved ⚙️'); }
      catch (e) { toast('Shortcuts apply for this session; saving them needs a newer backend'); }
      closeModal();
    });
  }

  /* ---------------- init ---------------- */
  /* Zone panels float over the room; room objects open them. */
  function openPanel(name) {
    ['calendar', 'reminds', 'pinboard'].forEach((zone) => {
      $('zone-' + zone).classList.toggle('hidden', zone !== name);
    });
    $('panel-backdrop').classList.toggle('hidden', !name);
  }
  function closePanels() { openPanel(null); }

  function wireHome() {
    $('btn-settings').onclick = settingsModal;
    window.PixelHome.init($('pixel-canvas'), {
      paletteOf,
      onNotebook: (bc, nb) => openNotebook(bc.id, nb.id),
      onBookcase: (bc) => bookcaseActionsModal(bc),
      onNewNotebook: (bc) => notebookModal(bc, null),
      onNewBookcase: () => bookcaseModal(null),
      onOverflow: () => allBookcasesModal(),
      onZone: (zone) => {
        if (zone === 'whiteboard') { closePanels(); showView('whiteboard'); return; }
        openPanel(zone);
      },
      onDropPdf: async (bc, file) => {
        await importPdfBookData(bc, file.name.replace(/\.pdf$/i, ''), await fileToBase64(file));
      },
      onDropPdfOnNotebook: async (bc, nb, file) => {
        await addPdfPagesToNotebook(bc.id, nb.id, file.name, await fileToBase64(file));
        toast('Added PDF pages to “' + nb.title + '”');
        await refreshLibrary();
      },
    }, $('room-tooltip'));
    document.querySelectorAll('[data-close-panel]').forEach((b) => { b.onclick = closePanels; });
    $('panel-backdrop').addEventListener('click', closePanels);
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && state.view === 'home' && !$('modal-root').firstChild) closePanels();
    });
  }
  async function init() {
    if (window.MacNotesAI) {
      window.MacNotesAI.init({
        el, openModal, closeModal, toast,
        getNotebook: () => state.currentNb,
        getCurrentPage: currentPage,
        getPageIndex: () => state.currentPageIdx,
        compositePageCanvas,
        syncCurrentPage: () => {
          const page = currentPage();
          if (!page) return;
          if (state.engine) page.strokes = state.engine.getStrokes();
          collectOverlayIntoPage(page);
        },
        onRecognized: (text) => {
          const page = currentPage();
          if (!page) return;
          page.aiText = text;
          markDirty();
        },
        insertTextBox: (text) => {
          const page = currentPage();
          if (!page) return;
          page.texts = page.texts || [];
          page.texts.push({ id: crypto.randomUUID(), x: 60, y: 60, w: 660,
            text, fontSize: 16, color: '#2B2135' });
          renderOverlay(page);
          markDirty();
        },
      });
    }
    wireTheme();
    wireSearch();
    wireHome();
    wireCalendar();
    wireReminders();
    wirePinboard();
    wireWhiteboard();
    wireToolbar();
    wirePaste();
    wireReading();
    wireZoombox();
    wireKeyboard();
    setTool('pen');
    await loadSettings();
    await loadUpdater();
    await refreshLibrary();
    await refreshCalendar();
    await refreshReminders();
    await refreshPinboard();
    await loadWhiteboard();
    showView('home');
    setStatus('Ready 🌸');
  }
  document.addEventListener('DOMContentLoaded', () => {
    init().catch((e) => { setStatus('Startup error: ' + e.message); toast(e.message); });
  });
})();
