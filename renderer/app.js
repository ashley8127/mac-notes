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
  const TOOLS = ['pen', 'pencil', 'inkpen', 'highlighter', 'eraser', 'text', 'image',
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
    ['inkpen', 'Ink pen'], ['highlighter', 'Highlighter'], ['eraser', 'Eraser'],
    ['lasso', 'Lasso'], ['ruler', 'Ruler'], ['text', 'Text'], ['new-page', 'New page'],
    ['prev-page', 'Previous page'], ['next-page', 'Next page'], ['overview', 'Page overview'],
  ];

  const state = {
    view: 'home', bookcases: [], notebooksByBc: {},
    currentBc: null, currentNb: null, currentNbListItem: null, currentPageIdx: 0,
    tool: 'pen', color: INK_COLORS[0], size: 3, zoom: 0.82,
    engine: null, pdfDoc: null, saveTimer: null, flipping: false,
    calCursor: null, calSelected: null, calNotes: {}, calEvents: [],
    pinNotes: [], goals: [], settings: { autoBackup: false, backupFolder: '', shortcuts: [] },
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
    await refreshGoals();
    renderPinboard();
    if (window.PixelHome) window.PixelHome.setData({ pinNotes: state.pinNotes });
  }
  function renderPinboard() {
    const board = $('pinboard'); board.innerHTML = '';
    if (!state.pinNotes.length && !(state.goals || []).length) {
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
    (state.goals || []).forEach((goal, idx) => board.appendChild(goalCard(goal, idx)));
  }
  function makePinDraggable(node, note, onMoved) {
    node.addEventListener('pointerdown', (e) => {
      if (e.target.closest('.pin-actions') || e.target.closest('button')) return;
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

  /* ---------------- study: goals / timetable / mock exam / TOC ---------------- */
  const Study = window.MacNotesStudy;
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
    card.appendChild(el('div', 'goal-kicker', Study.goalAchieved(goal) ? '🎉 Goal achieved' : '🎯 Semester goal'));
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
    const edit = el('button', 'goal-step goal-edit', '✎'); edit.title = 'Edit goal';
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
    const modal = openModal(existing ? '🎯 Edit semester goal' : '🎯 New semester goal',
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
      else toast('Goal pinned 🎯');
    });
    title.focus();
  }
  function celebrateGoal(goal) {
    toast('🎉 Goal achieved: ' + goal.title);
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
    const modal = openModal('📅 Weekly study timetable',
      'Drag blocks to another day or hour. Every block creates a reminder for its next session — moving or deleting the block moves or deletes that reminder.', true);
    modal.box.classList.add('timetable-modal');
    let blocks = [];
    let editing = null;
    const form = el('div', 'tt-form');
    const title = el('input'); title.type = 'text'; title.placeholder = 'Study block, e.g. DSA revision';
    const day = el('select');
    Study.DAY_NAMES.forEach((name, i) => { const o = el('option', null, name); o.value = i; day.appendChild(o); });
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
    function renderGrid() {
      gridWrap.innerHTML = '';
      const grid = el('div', 'tt-grid');
      grid.appendChild(el('div', 'tt-corner', ''));
      Study.DAY_NAMES.forEach((name) => grid.appendChild(el('div', 'tt-day-head', name)));
      for (let hour = 6; hour <= 23; hour++) {
        grid.appendChild(el('div', 'tt-hour', pad(hour) + ':00'));
        for (let d = 0; d < 7; d++) {
          const cell = el('div', 'tt-cell');
          cell.dataset.day = d; cell.dataset.hour = hour;
          cell.title = 'Click to add a block on ' + Study.DAY_NAMES[d] + ' at ' + pad(hour) + ':00';
          cell.onclick = (e) => {
            if (e.target !== cell) return;
            setEditing(null);
            day.value = d; start.value = pad(hour) + ':00'; end.value = pad(Math.min(23, hour + 1)) + ':00';
            title.focus();
          };
          cell.ondragover = (e) => { e.preventDefault(); cell.classList.add('tt-drop'); };
          cell.ondragleave = () => cell.classList.remove('tt-drop');
          cell.ondrop = async (e) => {
            e.preventDefault(); cell.classList.remove('tt-drop');
            const id = e.dataTransfer.getData('text/plain');
            const block = blocks.find((b) => b.id === id);
            if (!block) return;
            const moved = Study.movedBlock(block, d, pad(hour) + ':' + String(block.start).slice(3, 5));
            try {
              orgResult(await Organizer.updateTimetableBlock(id, moved));
              await refreshReminders(); await reload();
              toast('Moved — reminder updated 🔔');
            } catch (err) { toast(err.message); }
          };
          blocks.filter((b) => b.day === d && Number(String(b.start).slice(0, 2)) === hour)
            .forEach((block) => {
              const node = el('div', 'tt-block');
              node.draggable = true;
              node.style.backgroundColor = block.color || '#C5DBF5';
              node.appendChild(el('b', null, block.title));
              node.appendChild(el('span', null, block.start + '–' + block.end + ' 🔔'));
              node.title = 'Drag to move · click to edit';
              node.ondragstart = (e) => e.dataTransfer.setData('text/plain', block.id);
              node.onclick = (e) => { e.stopPropagation(); setEditing(block); title.focus(); };
              cell.appendChild(node);
            });
          grid.appendChild(cell);
        }
      }
      gridWrap.appendChild(grid);
      if (!blocks.length) {
        gridWrap.appendChild(el('p', 'muted small',
          'No study blocks yet — click any hour cell to add one.'));
      }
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
        toast('Timetable saved — reminder set 🔔');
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

  /* ----- timed mock exam ----- */
  async function examSetupModal() {
    let sets = [];
    try { sets = orgResult(await Organizer.listQuizSets()) || []; } catch (e) { /* older backend */ }
    const modal = openModal('⏱️ Timed mock exam',
      'Pick a saved quiz/flashcard set, or a notebook for blank-answer pages. The timer auto-submits when it runs out.', true);
    const source = el('select'); source.className = 'exam-source';
    sets.forEach((set) => {
      const o = el('option', null, '🃏 ' + set.title + ' (' +
        ((set.quiz || []).length ? set.quiz.length + ' quiz questions' : (set.cards || []).length + ' flashcards') + ')');
      o.value = 'set:' + set.id;
      source.appendChild(o);
    });
    state.bookcases.forEach((bc) => {
      (state.notebooksByBc[bc.id] || []).forEach((nb) => {
        const o = el('option', null, '📓 ' + nb.title + ' — blank answer pages (' + bc.title + ')');
        o.value = 'nb:' + bc.id + ':' + nb.id;
        source.appendChild(o);
      });
    });
    if (state.currentNb) source.value = 'nb:' + state.currentBc + ':' + state.currentNb.meta.id;
    const minutes = el('input'); minutes.type = 'number'; minutes.min = '1'; minutes.max = '180'; minutes.value = 30;
    const shuffleRow = el('label', 'exam-check');
    const shuffle = el('input'); shuffle.type = 'checkbox'; shuffle.checked = true;
    shuffleRow.append(shuffle, document.createTextNode(' Shuffle questions'));
    modal.body.append(field('Exam source', source), field('Time limit (minutes)', minutes), shuffleRow);
    if (!source.options.length) {
      modal.body.appendChild(el('p', 'muted',
        'No notebooks or saved sets yet. Create a quiz set below, or make flashcards with ✨ AI in a notebook and save the set.'));
    }
    const row = el('div', 'row-gap');
    const startBtn = el('button', 'pill-btn solid big', '▶ Start exam');
    startBtn.disabled = !source.options.length;
    const newSet = el('button', 'pill-btn', '＋ New quiz set');
    newSet.onclick = () => quizSetModal();
    const delSet = el('button', 'pill-btn danger', 'Delete selected set');
    delSet.onclick = async () => {
      if (!source.value.startsWith('set:')) { toast('Select a saved set first'); return; }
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
          ' (' + a.percent + '%) · ' + Study.formatClock(a.durationSec) +
          (a.autoSubmitted ? ' · auto-submitted' : '') + ' · ' +
          new Date(a.createdAt).toLocaleDateString('en-GB')));
      });
      modal.body.appendChild(list);
    }
    const close = el('button', 'pill-btn', 'Close'); close.onclick = closeModal;
    modal.actions.appendChild(close);
    startBtn.onclick = async () => {
      try {
        const built = await buildExam(source.value, sets);
        if (!built.questions.length) { toast('That source has no questions yet'); return; }
        if (shuffle.checked) {
          for (let i = built.questions.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [built.questions[i], built.questions[j]] = [built.questions[j], built.questions[i]];
          }
        }
        runExam(built, Math.max(1, Math.min(180, Number(minutes.value) || 30)) * 60);
      } catch (e) { toast(e.message); }
    };
  }
  async function buildExam(value, sets) {
    if (value.startsWith('set:')) {
      const set = sets.find((s) => s.id === value.slice(4));
      if (!set) throw new Error('Quiz set not found');
      const questions = (set.quiz || []).length
        ? Study.questionsFromQuiz(set.quiz) : Study.questionsFromCards(set.cards);
      return { title: set.title, source: 'quiz-set', questions };
    }
    const [, bcId, nbId] = value.split(':');
    let nb;
    if (state.currentNb && state.currentBc === bcId && state.currentNb.meta.id === nbId) {
      const page = currentPage();
      if (page && state.engine) page.strokes = state.engine.getStrokes();
      if (page) collectOverlayIntoPage(page);
      nb = state.currentNb;
    } else {
      nb = await Store.getNotebook(bcId, nbId);
      if (nb && nb.error) throw new Error(nb.error);
    }
    return {
      title: (nb.meta && nb.meta.title) || 'Notebook',
      source: 'notebook', questions: Study.questionsFromNotebook(nb),
    };
  }
  function quizSetModal() {
    const modal = openModal('🃏 New quiz set',
      'Quiz format — Q: question, then A) B) C) choices, Answer: B, optional Why: explanation. Flashcards — one per line: Front :: Back. AI flashcard sets can also be saved from the ✨ AI panel.', true);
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
      toast('Quiz set saved 🃏');
      examSetupModal();
    });
    title.focus();
  }
  function runExam(built, totalSec) {
    const exam = {
      title: built.title, source: built.source, questions: built.questions,
      answers: built.questions.map(() => null), selfMarks: built.questions.map(() => null),
      idx: 0, totalSec, endsAt: Date.now() + totalSec * 1000, timer: null,
      submitted: false, autoSubmitted: false, saved: false,
    };
    const modal = openModal('⏱️ Mock exam — ' + exam.title,
      exam.questions.length + ' questions · ' + Study.formatClock(totalSec) +
      ' · answers auto-submit at time up', true);
    modal.box.classList.add('exam-modal');
    state.modalLocked = true; // backdrop/Esc cannot abandon a running exam
    const head = el('div', 'exam-head');
    const clock = el('span', 'exam-clock', Study.formatClock(totalSec));
    const progress = el('span', 'muted', '');
    head.append(clock, progress);
    const nav = el('div', 'exam-nav');
    const stage = el('div', 'exam-stage');
    modal.body.append(head, nav, stage);
    const abandon = el('button', 'pill-btn danger', 'Abandon exam');
    const submit = el('button', 'pill-btn solid', 'Submit exam');
    modal.actions.append(abandon, submit);

    function answeredCount() {
      return exam.answers.filter((a) => a !== null && String(a).trim() !== '').length;
    }
    function renderNav() {
      nav.innerHTML = '';
      exam.questions.forEach((q, i) => {
        const b = el('button', 'exam-dot' + (i === exam.idx ? ' current' : '') +
          (exam.answers[i] !== null && String(exam.answers[i]).trim() !== '' ? ' answered' : ''), String(i + 1));
        b.onclick = () => { exam.idx = i; renderQuestion(); };
        nav.appendChild(b);
      });
      progress.textContent = answeredCount() + ' / ' + exam.questions.length + ' answered';
    }
    function renderQuestion() {
      renderNav();
      stage.innerHTML = '';
      const q = exam.questions[exam.idx];
      stage.appendChild(el('p', 'muted small', 'Question ' + (exam.idx + 1) + ' / ' + exam.questions.length));
      stage.appendChild(el('p', 'exam-question', q.question));
      if (q.kind === 'choice') {
        const choices = el('div', 'exam-choices');
        q.choices.forEach((choice, i) => {
          const b = el('button', 'choice exam-choice' + (exam.answers[exam.idx] === i ? ' selected' : ''),
            String.fromCharCode(65 + i) + '. ' + choice);
          b.onclick = () => { exam.answers[exam.idx] = i; renderQuestion(); };
          choices.appendChild(b);
        });
        stage.appendChild(choices);
      } else {
        const area = el('textarea'); area.rows = 9; area.className = 'exam-answer';
        area.placeholder = 'Write your answer here (blank answer page)…';
        area.value = exam.answers[exam.idx] || '';
        area.oninput = () => { exam.answers[exam.idx] = area.value; renderNav(); };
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
      clearInterval(exam.timer);
      state.modalLocked = false;
      if (auto) toast('⏰ Time up — exam auto-submitted');
      renderReview(modal, exam);
    }
    exam.timer = setInterval(() => {
      const left = Math.ceil((exam.endsAt - Date.now()) / 1000);
      clock.textContent = Study.formatClock(left);
      clock.classList.toggle('exam-clock-low', left <= 60);
      if (left <= 0) finish(true);
    }, 250);
    abandon.onclick = () => {
      if (!window.confirm('Abandon this exam? Your answers will be lost.')) return;
      clearInterval(exam.timer);
      state.modalLocked = false;
      closeModal();
    };
    submit.onclick = () => {
      const left = exam.questions.length - answeredCount();
      if (left > 0 && !window.confirm(left + ' question(s) unanswered. Submit anyway?')) return;
      finish(false);
    };
    renderQuestion();
  }
  function renderReview(modal, exam) {
    const hasBlank = exam.questions.some((q) => q.kind === 'blank');
    modal.body.innerHTML = '';
    modal.actions.innerHTML = '';
    const scoreBox = el('div', 'exam-score-box');
    const list = el('div', 'exam-review');
    modal.body.append(scoreBox, list);
    function paint() {
      const result = Study.scoreExam(exam.questions, exam.answers, exam.selfMarks);
      scoreBox.innerHTML = '';
      scoreBox.appendChild(el('h3', null,
        (exam.autoSubmitted ? '⏰ Auto-submitted · ' : '🎉 Submitted · ') +
        'Score ' + result.correct + ' / ' + result.total + ' (' + result.percent + '%)'));
      if (hasBlank) {
        scoreBox.appendChild(el('p', 'muted small',
          'Blank-answer questions: compare with the expected answer, then mark yourself right or wrong.'));
      }
      list.innerHTML = '';
      result.review.forEach((r) => {
        const item = el('div', 'exam-review-item ' + (r.correct ? 'ok' : 'bad'));
        item.appendChild(el('p', 'exam-question',
          (r.index + 1) + '. ' + r.question + (r.correct ? ' ✅' : ' ❌')));
        if (r.kind === 'choice') {
          item.appendChild(el('p', 'muted small', 'Your answer: ' +
            (r.answered ? String.fromCharCode(65 + r.answer) + '. ' + r.choices[r.answer] : '(blank)') +
            ' · Correct: ' + String.fromCharCode(65 + r.answerIndex) + '. ' + r.choices[r.answerIndex]));
        } else {
          item.appendChild(el('p', 'muted small', 'Your answer: ' + (r.answer || '(blank)')));
          if (r.expected) item.appendChild(el('p', 'exam-expected', 'Expected: ' + r.expected));
          const row = el('div', 'row-gap');
          const right = el('button', 'pill-btn' + (exam.selfMarks[r.index] === true ? ' solid' : ''), '✅ I got it right');
          right.onclick = () => { exam.selfMarks[r.index] = true; paint(); };
          const wrong = el('button', 'pill-btn' + (exam.selfMarks[r.index] === false ? ' solid' : ''), '❌ I got it wrong');
          wrong.onclick = () => { exam.selfMarks[r.index] = false; paint(); };
          row.append(right, wrong);
          item.appendChild(row);
        }
        if (r.explanation) item.appendChild(el('p', 'muted small', r.explanation));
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
          correct: result.correct, total: result.total,
          durationSec: exam.totalSec - Math.max(0, Math.ceil((exam.endsAt - Date.now()) / 1000)),
          autoSubmitted: exam.autoSubmitted,
          review: result.review.map((r) => ({
            question: r.question, correct: r.correct, answered: r.answered,
          })),
        }));
        exam.saved = true;
        save.textContent = 'Saved ✓';
        toast('Exam result saved ⏱️');
      } catch (e) { toast(e.message); }
    };
    const again = el('button', 'pill-btn', 'New exam');
    again.onclick = () => examSetupModal();
    const close = el('button', 'pill-btn', 'Close'); close.onclick = closeModal;
    modal.actions.append(save, again, close);
    if (!hasBlank) save.click(); // choice exams save their score right away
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
      toast('Contents regenerated 📑 ' + (entries ? entries.length : 0) + ' entries');
    };
  }
  /* Small hook for demo screenshots / QA (no user data exposed). */
  window.MacNotesStudyUI = {
    fireworks, timetableModal, examSetupModal, goalModal, toggleToc, renderToc,
    openNotebook, refreshPinboard,
  };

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
  }
  async function selectPage(idx, skipSave) {
    if (!skipSave) await saveCurrentPage();
    if (!state.currentNb || !state.currentNb.pages[idx]) return;
    state.currentPageIdx = idx;
    const page = currentPage();
    $('page-title').textContent = (page.kind === 'pdf' ? '📄 ' : '') + (page.title || ('Page ' + (idx + 1))) +
      ' / ' + state.currentNb.pages.length;
    renderPageList();
    if (!$('toc-panel').classList.contains('hidden')) renderToc();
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
    makeDraggable(box, img, () => false);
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
        st.h = st.kind === 'washi' ? Math.max(18, oh + (ev.clientY - startY) / state.zoom) : st.w;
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
    const close = el('button', 'pill-btn', 'Close'); close.onclick = closeModal;
    modal.actions.appendChild(close);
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
      const tool = ['pen', 'pencil', 'inkpen', 'highlighter'].includes(state.tool) ? state.tool : 'pen';
      state.zoombox.drawing = { tool, color: state.color, size: state.size,
        points: [{ x: pos.x, y: pos.y, p: e.pressure > 0 ? e.pressure : 0.5 }] };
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
      state.zoombox.drawing.points.push({ x: pos.x, y: pos.y, p: e.pressure > 0 ? e.pressure : 0.5 });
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
    document.querySelectorAll('#tool-buttons [data-tool]').forEach((b) =>
      b.classList.toggle('active', b.dataset.tool === tool));
    if (state.engine) state.engine.setTool(tool === 'text' || tool === 'image' ? 'pen' : tool);
    $('draw-canvas').style.pointerEvents = (tool === 'text' || tool === 'image') ? 'none' : 'auto';
    $('overlay').style.pointerEvents = (tool === 'text' || tool === 'image') ? 'auto' : 'none';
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
      }
    } catch (e) { /* older backend: defaults */ }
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
      const keyMap = { p: 'pen', h: 'highlighter', e: 'eraser', t: 'text', l: 'lasso', r: 'ruler' };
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
    wireStudy();
    wireWhiteboard();
    wireToolbar();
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
