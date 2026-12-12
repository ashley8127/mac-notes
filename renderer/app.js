/* MacNotes renderer controller — round 3 UI.
   Home = interactive library room: bookcase shelves with notebook spines,
   desk calendar, easel whiteboard, cork pinboard and clock reminders. Notebook view: A4 pages, paper templates +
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
    pinNotes: [], settings: { autoBackup: false, backupFolder: '', shortcuts: [] },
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
  function closeModal() { $('modal-root').innerHTML = ''; }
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
    renderShelves();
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

  /* ---------------- home: the library room shelves (SVG) ----------------
     Each bookcase is a wooden shelf unit on the back wall; each notebook is
     a book spine coloured from its cover / the bookcase palette. Clicking a
     spine opens the notebook, the nameplate/frame opens bookcase options,
     the dashed “+” spine creates a notebook, and PDFs can be dropped on a
     shelf (adds a PDF book) or on a spine (adds its pages to that notebook). */
  const SVGNS = 'http://www.w3.org/2000/svg';
  function svgEl(tag, attrs, text) {
    const e = document.createElementNS(SVGNS, tag);
    if (attrs) Object.keys(attrs).forEach((k) => e.setAttribute(k, attrs[k]));
    if (text != null) e.textContent = text;
    return e;
  }
  function seedRand(seed) {
    let h = 2166136261;
    const s = String(seed);
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return () => { h = Math.imul(h ^ (h >>> 15), 2246822519); h ^= h >>> 13; return ((h >>> 0) % 10000) / 10000; };
  }
  function truncate(text, max) {
    const t = String(text || '');
    return t.length > max ? t.slice(0, Math.max(1, max - 1)) + '…' : t;
  }
  const DECOR_COLORS = ['#F3C6D3', '#CEB5D4', '#B7D4EE', '#A8DFCF', '#F5E2AC', '#F8CBA8', '#E9D8C8', '#C9BEE8', '#F2A7BC', '#9CC9CE'];

  function decorBooks(g, x, baseline, width, rowH, rand, palette) {
    // Fill leftover shelf space with quiet decorative books / objects so the
    // room looks lived-in; they carry no title and are not clickable.
    let cx = x;
    const end = x + width;
    while (end - cx > 34) {
      const r = rand();
      if (r < 0.08 && end - cx > 86) {
        // small vase with sprigs
        const vx = cx + 22;
        g.appendChild(svgEl('path', { d: 'M' + (vx - 13) + ' ' + baseline + ' q-3-26 6-36 h14 q9 10 6 36 Z', fill: '#CEB5D4', class: 'decor-book' }));
        g.appendChild(svgEl('path', {
          d: 'M' + vx + ' ' + (baseline - 34) + ' q-14-16-24-18 M' + vx + ' ' + (baseline - 34) + ' q0-22-8-32 M' + vx + ' ' + (baseline - 34) + ' q12-16 24-18',
          stroke: '#5B8A5E', 'stroke-width': 3.4, fill: 'none', 'stroke-linecap': 'round',
        }));
        [[vx - 26, baseline - 54, -36], [vx - 10, baseline - 68, -14], [vx + 26, baseline - 54, 36]].forEach(([lx, ly, rot]) => {
          g.appendChild(svgEl('ellipse', { cx: lx, cy: ly, rx: 11, ry: 6, fill: '#7FB27E', transform: 'rotate(' + rot + ' ' + lx + ' ' + ly + ')' }));
        });
        cx += 58;
      } else if (r < 0.24 && end - cx > 96) {
        // horizontal stack
        const sw = 62 + rand() * 18;
        let sy = baseline;
        for (let i = 0; i < 3; i++) {
          const sh = 13 + rand() * 5;
          sy -= sh;
          g.appendChild(svgEl('rect', {
            x: cx + rand() * 6, y: sy, width: sw - rand() * 10, height: sh - 2, rx: 3,
            fill: palette[Math.floor(rand() * palette.length)] || DECOR_COLORS[0], class: 'decor-book',
          }));
        }
        cx += sw + 14;
      } else {
        const bw = 17 + rand() * 13;
        const bh = rowH * (0.60 + rand() * 0.20);
        const lean = rand() < 0.14 ? (rand() * 7 - 3.5) : 0;
        const book = svgEl('g', { class: 'decor-book', transform: 'rotate(' + lean + ' ' + (cx + bw / 2) + ' ' + baseline + ')' });
        book.appendChild(svgEl('rect', {
          x: cx, y: baseline - bh, width: bw, height: bh, rx: 3,
          fill: rand() < 0.55 ? DECOR_COLORS[Math.floor(rand() * DECOR_COLORS.length)] : palette[Math.floor(rand() * palette.length)],
        }));
        book.appendChild(svgEl('path', {
          d: 'M' + (cx + 3) + ' ' + (baseline - bh + 12) + 'H' + (cx + bw - 3) + 'M' + (cx + 3) + ' ' + (baseline - 12) + 'H' + (cx + bw - 3),
          stroke: 'rgba(255,255,255,.65)', 'stroke-width': 2.2,
        }));
        g.appendChild(book);
        cx += bw + 3.5;
      }
    }
  }

  function spineElement(bc, nb, index, x, baseline, w, h) {
    const palette = paletteOf(bc);
    const cover = nb.cover || {};
    const color = cover.color || palette[(index + 1) % palette.length];
    const g = svgEl('g', {
      class: 'spine', tabindex: '0', role: 'button',
      'aria-label': 'Open notebook ' + nb.title,
      'data-tip': 'Open “' + nb.title + '”' +
        (nb.locked ? ' · locked' : nb.kind === 'book' ? ' · PDF book' : nb.pageCount != null ? ' · ' + nb.pageCount + (nb.pageCount === 1 ? ' page' : ' pages') : '') +
        ' · right-click for options',
    });
    g.appendChild(svgEl('title', null, nb.title));
    g.appendChild(svgEl('rect', { x, y: baseline - h, width: w, height: h, rx: 4.5, fill: color, stroke: 'rgba(70,35,45,.35)', 'stroke-width': 1.4 }));
    g.appendChild(svgEl('rect', { x, y: baseline - h, width: Math.min(7, w * 0.24), height: h, class: 'spine-shade' }));
    g.appendChild(svgEl('path', {
      d: 'M' + (x + 3) + ' ' + (baseline - h + 13) + 'H' + (x + w - 3) +
         'M' + (x + 3) + ' ' + (baseline - h + 19) + 'H' + (x + w - 3) +
         'M' + (x + 3) + ' ' + (baseline - 19) + 'H' + (x + w - 3) +
         'M' + (x + 3) + ' ' + (baseline - 13) + 'H' + (x + w - 3),
      class: 'spine-band',
    }));
    const fontSize = w >= 37 ? 12.5 : w >= 30 ? 11.5 : 10.5;
    const maxChars = Math.max(4, Math.floor((h - 46) / (fontSize * 0.52)));
    const title = svgEl('text', {
      class: 'spine-title' + (luminance(color) > 0.60 ? ' dark-ink' : ''),
      'font-size': fontSize,
      transform: 'translate(' + (x + w / 2 + fontSize * 0.36) + ' ' + (baseline - h / 2 - ((nb.locked || nb.kind === 'book') ? 13 : 0)) + ') rotate(-90)',
    }, truncate(nb.title, maxChars));
    g.appendChild(title);
    if (nb.locked || nb.kind === 'book') {
      g.appendChild(svgEl('circle', { cx: x + w / 2, cy: baseline - 30, r: 10.5, class: 'spine-badge' }));
      g.appendChild(svgEl('text', { x: x + w / 2, y: baseline - 26, class: 'spine-badge-text' }, nb.locked ? '🔒' : 'PDF'));
    }
    const open = () => openNotebook(bc.id, nb.id);
    g.addEventListener('click', (e) => { e.stopPropagation(); open(); });
    g.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } });
    g.addEventListener('contextmenu', (e) => { e.preventDefault(); e.stopPropagation(); bookcaseActionsModal(bc); });
    // Drop a PDF onto the spine -> add its pages to this notebook.
    g.addEventListener('dragover', (e) => { e.preventDefault(); e.stopPropagation(); });
    g.addEventListener('drop', async (e) => {
      e.preventDefault(); e.stopPropagation();
      const file = [...e.dataTransfer.files].find((f) => /\.pdf$/i.test(f.name));
      if (file) {
        await addPdfPagesToNotebook(bc.id, nb.id, file.name, await fileToBase64(file));
        toast('Added PDF pages to “' + nb.title + '”');
        await refreshLibrary();
      }
    });
    return g;
  }

  function plusSpine(x, baseline, w, h, tip, onClick, label) {
    const g = svgEl('g', { class: 'spine-plus', tabindex: '0', role: 'button', 'aria-label': tip, 'data-tip': tip });
    g.appendChild(svgEl('rect', { x, y: baseline - h, width: w, height: h, rx: 4.5 }));
    g.appendChild(svgEl('text', { x: x + w / 2, y: baseline - h / 2 + 9, 'font-size': 27 }, label || '＋'));
    g.addEventListener('click', (e) => { e.stopPropagation(); onClick(); });
    g.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onClick(); } });
    return g;
  }

  function bookcaseUnit(bc, x, y, w, h) {
    const palette = paletteOf(bc);
    const notebooks = state.notebooksByBc[bc.id] || [];
    const g = svgEl('g', { class: 'shelf-unit-svg' });
    g.appendChild(svgEl('ellipse', { cx: x + w / 2, cy: y + h + 14, rx: w * 0.52, ry: 15, class: 'floor-shadow' }));
    g.appendChild(svgEl('rect', { x, y, width: w, height: h, rx: 12, class: 'unit-frame' }));
    g.appendChild(svgEl('rect', { x: x - 7, y: y - 8, width: w + 14, height: 20, rx: 7, class: 'unit-cornice' }));
    const cavity = { x: x + 15, y: y + 46, w: w - 30, h: h - 62 };
    g.appendChild(svgEl('rect', { x: cavity.x, y: cavity.y, width: cavity.w, height: cavity.h, rx: 6, class: 'unit-cavity' }));
    g.appendChild(svgEl('rect', { x: cavity.x, y: cavity.y, width: 13, height: cavity.h, class: 'unit-side-shade' }));
    g.appendChild(svgEl('rect', { x: cavity.x + cavity.w - 13, y: cavity.y, width: 13, height: cavity.h, class: 'unit-side-shade' }));
    // feet
    g.appendChild(svgEl('rect', { x: x + 14, y: y + h - 2, width: 16, height: 15, rx: 3, class: 'unit-cornice' }));
    g.appendChild(svgEl('rect', { x: x + w - 30, y: y + h - 2, width: 16, height: 15, rx: 3, class: 'unit-cornice' }));
    // nameplate + palette dots
    const plateW = Math.min(w - 56, Math.max(120, bc.title.length * 11 + 44));
    g.appendChild(svgEl('rect', { x: x + (w - plateW) / 2, y: y + 13, width: plateW, height: 27, rx: 13.5, class: 'nameplate' }));
    g.appendChild(svgEl('text', {
      x: x + w / 2, y: y + 32, class: 'nameplate-text',
      'font-size': w < 210 ? 14.5 : 16.5,
    }, truncate(bc.title, Math.floor(plateW / 9.5))));
    palette.slice(0, 5).forEach((hex, i) => {
      g.appendChild(svgEl('circle', {
        cx: x + w / 2 + (i - 2) * 16, cy: y + h - 8, r: 4.8, fill: hex,
        stroke: 'rgba(255,249,240,.85)', 'stroke-width': 1.6,
      }));
    });
    // whole-frame click target (spines sit above it and stop propagation)
    const hit = svgEl('rect', {
      x, y, width: w, height: h, class: 'frame-hit',
      'data-tip': '“' + bc.title + '” — bookcase options',
    });
    hit.addEventListener('click', () => bookcaseActionsModal(bc));
    g.appendChild(hit);

    const rows = h > 330 ? 3 : 2;
    const rowH = cavity.h / rows;
    const capPerRow = Math.max(3, Math.floor((cavity.w - 16) / 34));
    const chunks = [];
    for (let i = 0; i < rows; i++) chunks.push(notebooks.slice(i * capPerRow, (i + 1) * capPerRow));
    const overflow = notebooks.length - rows * capPerRow;
    const rand = seedRand(bc.id + ':' + bc.title);

    chunks.forEach((rowNbs, rowIdx) => {
      const baseline = cavity.y + rowH * (rowIdx + 1) - 11;
      const isLastUsed = rowIdx === Math.min(rows - 1, Math.floor(Math.max(0, notebooks.length - 1) / capPerRow));
      const showPlus = notebooks.length === 0 ? rowIdx === 0 : (isLastUsed && overflow <= 0);
      const showOverflow = overflow > 0 && rowIdx === rows - 1;
      const slots = rowNbs.length + (showPlus || showOverflow ? 1 : 0);
      const spineW = slots ? Math.max(24, Math.min(44, (cavity.w - 26) / slots - 6)) : 40;
      let cx = cavity.x + 14;
      rowNbs.forEach((nb, i) => {
        const idx = rowIdx * capPerRow + i;
        const spineH = Math.min(rowH - 18, 104 + ((idx * 37) % 17));
        g.appendChild(spineElement(bc, nb, idx, cx, baseline, spineW, spineH));
        cx += spineW + 6;
      });
      if (showOverflow) {
        g.appendChild(plusSpine(cx, baseline, Math.max(34, spineW), Math.min(rowH - 24, 112),
          overflow + ' more notebooks in “' + bc.title + '” — see all',
          () => bookcaseActionsModal(bc), '+' + overflow));
        cx += Math.max(34, spineW) + 6;
      } else if (showPlus) {
        g.appendChild(plusSpine(cx, baseline, Math.max(32, spineW), Math.min(rowH - 24, 112),
          'New notebook in “' + bc.title + '”', () => notebookModal(bc, null)));
        cx += Math.max(32, spineW) + 8;
        if (!notebooks.length) {
          const hint = svgEl('text', {
            x: cx + 10, y: baseline - (rowH - 24) / 2 - 2, class: 'shelf-hint-text', 'text-anchor': 'start',
          });
          hint.appendChild(svgEl('tspan', { x: cx + 10, dy: 0 }, 'An empty shelf ♡'));
          if (h > 330) hint.appendChild(svgEl('tspan', { x: cx + 10, dy: 20 }, 'tap + to add a notebook'));
          g.appendChild(hint);
          cx = cavity.x + cavity.w - 10;
        }
      }
      // decorative fill for the rest of the row
      const decorWidth = cavity.x + cavity.w - 12 - cx;
      if (decorWidth > 40) decorBooks(g, cx + 4, baseline, decorWidth - 4, rowH, rand, palette);
      // plank
      g.appendChild(svgEl('rect', { x: cavity.x - 4, y: baseline, width: cavity.w + 8, height: 11, rx: 3, class: 'unit-plank' }));
    });

    g.addEventListener('dragover', (e) => { e.preventDefault(); g.classList.add('drop-hl'); });
    g.addEventListener('dragleave', () => g.classList.remove('drop-hl'));
    g.addEventListener('drop', async (e) => {
      e.preventDefault(); g.classList.remove('drop-hl');
      const file = [...e.dataTransfer.files].find((f) => /\.pdf$/i.test(f.name));
      if (file) await importPdfBookData(bc, file.name.replace(/\.pdf$/i, ''), await fileToBase64(file));
    });
    return g;
  }

  function overflowBookcaseUnit(rest, x, y, w, h) {
    const g = svgEl('g', { class: 'shelf-unit-svg' });
    g.appendChild(svgEl('ellipse', { cx: x + w / 2, cy: y + h + 14, rx: w * 0.52, ry: 15, class: 'floor-shadow' }));
    g.appendChild(svgEl('rect', { x, y, width: w, height: h, rx: 12, class: 'unit-frame' }));
    g.appendChild(svgEl('rect', { x: x - 7, y: y - 8, width: w + 14, height: 20, rx: 7, class: 'unit-cornice' }));
    g.appendChild(svgEl('rect', { x: x + 15, y: y + 46, width: w - 30, height: h - 62, rx: 6, class: 'unit-cavity' }));
    const rand = seedRand('overflow');
    const rows = h > 330 ? 3 : 2;
    for (let i = 0; i < rows; i++) {
      const baseline = y + 46 + ((h - 62) / rows) * (i + 1) - 11;
      decorBooks(g, x + 30, baseline, w - 60, (h - 62) / rows, rand, DECOR_COLORS);
      g.appendChild(svgEl('rect', { x: x + 11, y: baseline, width: w - 22, height: 11, rx: 3, class: 'unit-plank' }));
    }
    const sign = svgEl('g', {
      class: 'empty-sign-btn', tabindex: '0', role: 'button',
      'aria-label': 'Show ' + rest.length + ' more bookcases',
      'data-tip': rest.length + ' more bookcases — show all',
    });
    const sw = Math.min(w - 36, 210);
    sign.appendChild(svgEl('rect', { x: x + (w - sw) / 2, y: y + h / 2 - 26, width: sw, height: 52, rx: 26 }));
    sign.appendChild(svgEl('text', { x: x + w / 2, y: y + h / 2 + 6 }, '+' + rest.length + ' more bookcases'));
    const open = () => {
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
    };
    sign.addEventListener('click', open);
    sign.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } });
    g.appendChild(sign);
    return g;
  }

  function emptyShelfUnit() {
    const x = 322, y = 112, w = 500, h = 506;
    const g = svgEl('g', { class: 'shelf-unit-svg' });
    g.appendChild(svgEl('ellipse', { cx: x + w / 2, cy: y + h + 14, rx: w * 0.52, ry: 15, class: 'floor-shadow' }));
    g.appendChild(svgEl('rect', { x, y, width: w, height: h, rx: 12, class: 'unit-frame' }));
    g.appendChild(svgEl('rect', { x: x - 7, y: y - 8, width: w + 14, height: 20, rx: 7, class: 'unit-cornice' }));
    g.appendChild(svgEl('rect', { x: x + 15, y: y + 46, width: w - 30, height: h - 62, rx: 6, class: 'unit-cavity' }));
    const rand = seedRand('empty-library');
    for (let i = 0; i < 3; i++) {
      const baseline = y + 46 + ((h - 62) / 3) * (i + 1) - 11;
      if (i !== 1) decorBooks(g, x + 34, baseline, w - 68, (h - 62) / 3, rand, DECOR_COLORS);
      g.appendChild(svgEl('rect', { x: x + 11, y: baseline, width: w - 22, height: 11, rx: 3, class: 'unit-plank' }));
    }
    const sign = svgEl('g', { filter: 'url(#softShadow)' });
    sign.appendChild(svgEl('rect', { x: x + 62, y: y + 196, width: w - 124, height: 158, rx: 20, class: 'empty-sign' }));
    sign.appendChild(svgEl('text', { x: x + w / 2, y: y + 248, class: 'empty-sign-title' }, 'Your library is waiting'));
    sign.appendChild(svgEl('text', { x: x + w / 2, y: y + 278, class: 'empty-sign-sub' }, 'Create your first bookcase and start'));
    sign.appendChild(svgEl('text', { x: x + w / 2, y: y + 300, class: 'empty-sign-sub' }, 'shelving notebooks on it.'));
    const btn = svgEl('g', {
      class: 'empty-sign-btn', tabindex: '0', role: 'button',
      'aria-label': 'Create your first bookcase', 'data-tip': 'Create your first bookcase',
    });
    btn.appendChild(svgEl('rect', { x: x + w / 2 - 118, y: y + 312, width: 236, height: 46, rx: 23 }));
    btn.appendChild(svgEl('text', { x: x + w / 2, y: y + 341 }, '＋ Create a bookcase'));
    btn.addEventListener('click', () => bookcaseModal(null));
    btn.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); bookcaseModal(null); } });
    sign.appendChild(btn);
    g.appendChild(sign);
    return g;
  }

  function renderShelves() {
    const layer = $('shelf-layer');
    if (!layer) return;
    layer.innerHTML = '';
    if (!state.bookcases.length) { layer.appendChild(emptyShelfUnit()); return; }
    const AREA = { x: 205, y: 112, w: 740, h: 506 };
    const n = state.bookcases.length;
    const shown = n > 8 ? state.bookcases.slice(0, 7) : state.bookcases;
    const cells = shown.length + (n > 8 ? 1 : 0);
    const cols = cells <= 4 ? cells : cells <= 6 ? 3 : 4;
    const rows = Math.ceil(cells / cols);
    const gap = 16;
    const unitW = cells === 1 ? 500 : (AREA.w - gap * (cols - 1)) / cols;
    const unitH = (AREA.h - gap * (rows - 1)) / rows;
    const startX = AREA.x + (AREA.w - (unitW * cols + gap * (cols - 1))) / 2;
    shown.forEach((bc, i) => {
      const cx = startX + (i % cols) * (unitW + gap);
      const cy = AREA.y + Math.floor(i / cols) * (unitH + gap);
      layer.appendChild(bookcaseUnit(bc, cx, cy, unitW, unitH));
    });
    if (n > 8) {
      const i = shown.length;
      layer.appendChild(overflowBookcaseUnit(state.bookcases.slice(7),
        startX + (i % cols) * (unitW + gap), AREA.y + Math.floor(i / cols) * (unitH + gap), unitW, unitH));
    }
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
      'Pick a 5-colour palette — the notebook spines on this shelf will follow it.');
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
    const badge = $('room-remind-badge');
    if (badge) {
      badge.classList.toggle('hidden', openCount === 0);
      $('room-remind-count').textContent = openCount > 9 ? '9+' : String(openCount);
    }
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
  function renderStrokesTo(ctx, strokes, scale) {
    (strokes || []).forEach((s) => {
      if (!s.points || !s.points.length) return;
      ctx.save();
      ctx.strokeStyle = s.color || '#2B2135';
      ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      if (s.tool === 'highlighter') { ctx.globalAlpha = 0.35; ctx.globalCompositeOperation = 'multiply'; }
      ctx.lineWidth = Math.max(0.6, (s.size || 3) * scale * (s.tool === 'highlighter' ? 3 : 1));
      ctx.beginPath();
      s.points.forEach((p, i) => {
        const x = p.x * scale, y = p.y * scale;
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      });
      if (s.points.length === 1) ctx.lineTo(s.points[0].x * scale + 0.1, s.points[0].y * scale);
      ctx.stroke(); ctx.restore();
    });
  }
  async function refreshPinboard() {
    try { state.pinNotes = (await Organizer.getPinboard()).notes || []; }
    catch (e) { state.pinNotes = []; }
    renderPinboard();
    renderRoomPinPreview();
  }
  /* Mini sticky notes on the room's cork pinboard mirror the real notes. */
  function renderRoomPinPreview() {
    const g = $('room-pin-notes');
    if (!g) return;
    g.innerHTML = '';
    const notes = state.pinNotes.length ? state.pinNotes.slice(0, 8)
      : [{ text: 'Pin something lovely here ♡', color: '#FFE8A3' }];
    const rand = seedRand('pin-preview');
    const cols = notes.length <= 4 ? 2 : 4;
    const size = cols === 2 ? 62 : 48;
    notes.forEach((note, i) => {
      const col = i % cols, row = Math.floor(i / cols);
      const x = (cols === 2 ? 1152 : 1128) + col * (cols === 2 ? 104 : 56) + rand() * 6;
      const y = 462 + row * 72 + col * 7 + rand() * 5;
      const noteG = svgEl('g', { transform: 'rotate(' + ((rand() * 10) - 5) + ' ' + (x + size / 2) + ' ' + (y + size / 2) + ')' });
      noteG.appendChild(svgEl('rect', {
        x, y, width: size, height: size, rx: 3,
        fill: note.color || PIN_COLORS[i % PIN_COLORS.length],
        stroke: 'rgba(120,80,20,.3)', 'stroke-width': 1.4,
      }));
      noteG.appendChild(svgEl('circle', { cx: x + size / 2, cy: y + 7, r: 4.4, fill: '#D6455B', stroke: 'rgba(255,255,255,.8)', 'stroke-width': 1.4 }));
      const words = String(note.text || '').trim().split(/\s+/).filter(Boolean);
      let line = '', lines = [];
      words.forEach((word) => {
        if ((line + ' ' + word).trim().length > 9 && line) { lines.push(line); line = word; }
        else line = (line + ' ' + word).trim();
      });
      if (line) lines.push(line);
      lines.slice(0, 3).forEach((text, li) => {
        noteG.appendChild(svgEl('text', {
          x: x + size / 2, y: y + 24 + li * 11, 'text-anchor': 'middle',
          'font-size': 8.6, fill: '#6B4A35', 'font-weight': 700,
        }, truncate(text, 10)));
      });
      if (note.image && note.image.dataUrl) {
        noteG.appendChild(svgEl('text', { x: x + size / 2, y: y + 34, 'text-anchor': 'middle', 'font-size': 17 }, '🖼️'));
      }
      g.appendChild(noteG);
    });
  }
  function renderPinboard() {
    const board = $('pinboard'); board.innerHTML = '';
    state.pinNotes.forEach((note, idx) => {
      const n = el('div', 'pin-note');
      n.style.left = (note.x || 0) + 'px'; n.style.top = (note.y || 0) + 'px';
      n.style.background = note.color || PIN_COLORS[idx % PIN_COLORS.length];
      n.style.transform = 'rotate(' + (((idx * 37) % 5) - 2) + 'deg)';
      if (note.image && note.image.dataUrl) {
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
      drawBtn.onclick = (e) => { e.stopPropagation(); pinDrawModal(note); };
      const del = el('button', null, '×'); del.title = 'Remove note';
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
      const move = (ev) => {
        moved = true;
        note.x = Math.max(0, Math.min(Math.max(0, board.width - node.offsetWidth), ox + ev.clientX - startX));
        note.y = Math.max(0, Math.min(Math.max(0, board.height - node.offsetHeight), oy + ev.clientY - startY));
        node.style.left = note.x + 'px'; node.style.top = note.y + 'px';
      };
      const up = async () => {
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
    wrap.style.background = note.color || '#FFE8A3';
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
        state.pinNotes.push({ id: crypto.randomUUID(), text: '', color: '#FFF9FB', x, y, image: { dataUrl } });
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
    renderStrokesTo(ctx, wb.data.strokes, 1);
    if (wb.drawing) renderStrokesTo(ctx, [wb.drawing], 1);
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
    const radius = 14 / wb.data.camera.zoom + wb.size;
    const before = wb.data.strokes.length;
    wb.data.strokes = wb.data.strokes.filter((s) =>
      !(s.points || []).some((p) => Math.hypot(p.x - pos.x, p.y - pos.y) <= radius));
    if (wb.data.strokes.length !== before) { drawWhiteboard(); wbMarkDirty(); }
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
      if (wb.tool === 'eraser') { wb.erasing = true; wbEraseAt(pos); return; }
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
      if (wb.erasing) { wb.erasing = false; wbSnapshot(); }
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
    renderStrokesTo(ctx, strokes, 1);
    if (state.zoombox.drawing) renderStrokesTo(ctx, [state.zoombox.drawing], 1);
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
        const strokes = state.engine.getStrokes().filter((s) =>
          !(s.points || []).some((p) => Math.hypot(p.x - pos.x, p.y - pos.y) <= 12));
        state.engine.loadStrokes(strokes); markDirty(); drawZoombox(); return;
      }
      const tool = ['pen', 'pencil', 'inkpen', 'highlighter'].includes(state.tool) ? state.tool : 'pen';
      state.zoombox.drawing = { tool, color: state.color, size: state.size,
        points: [{ x: pos.x, y: pos.y, p: e.pressure > 0 ? e.pressure : 0.5 }] };
      drawZoombox();
    });
    cv.addEventListener('pointermove', (e) => {
      if (!state.zoombox.drawing) return;
      const pos = toPage(e);
      state.zoombox.drawing.points.push({ x: pos.x, y: pos.y, p: e.pressure > 0 ? e.pressure : 0.5 });
      drawZoombox();
    });
    const finish = () => {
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
  function settingsModal() {
    const modal = openModal('Settings & backup', 'Export your whole library, set up automatic backups, and map shortcuts for the Deco 640’s 8 hardware keys.', true);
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

  function updateRoomClock() {
    const now = new Date();
    const hour = $('clock-hour'), minute = $('clock-minute');
    if (hour) hour.setAttribute('transform', 'rotate(' + ((now.getHours() % 12) * 30 + now.getMinutes() * 0.5) + ' 986 196)');
    if (minute) minute.setAttribute('transform', 'rotate(' + (now.getMinutes() * 6) + ' 986 196)');
    const day = $('room-cal-day'), month = $('room-cal-month');
    if (day) day.textContent = String(now.getDate());
    if (month) month.textContent = ['January','February','March','April','May','June','July','August','September','October','November','December'][now.getMonth()];
  }

  function wireHome() {
    $('btn-new-bookcase').onclick = () => bookcaseModal(null);
    $('btn-settings').onclick = settingsModal;
    document.querySelectorAll('[data-goto]').forEach((node) => {
      const go = () => {
        const target = node.dataset.goto;
        if (target === 'whiteboard') { closePanels(); showView('whiteboard'); return; }
        openPanel(target);
      };
      node.addEventListener('click', go);
      node.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); }
      });
    });
    document.querySelectorAll('[data-action="new-bookcase"]').forEach((node) => {
      node.addEventListener('click', () => bookcaseModal(null));
      node.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); bookcaseModal(null); }
      });
    });
    document.querySelectorAll('[data-close-panel]').forEach((b) => { b.onclick = closePanels; });
    $('panel-backdrop').addEventListener('click', closePanels);
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && state.view === 'home' && !$('modal-root').firstChild) closePanels();
    });
    // English tooltip following the pointer over room objects / spines.
    const stage = $('room-stage'), tip = $('room-tooltip'), svg = $('room-svg');
    svg.addEventListener('pointermove', (e) => {
      const target = e.target.closest ? e.target.closest('[data-tip]') : null;
      if (!target) { tip.classList.add('hidden'); return; }
      const rect = stage.getBoundingClientRect();
      tip.textContent = target.getAttribute('data-tip');
      tip.classList.remove('hidden');
      const half = tip.offsetWidth / 2 + 8;
      const x = Math.max(half, Math.min(rect.width - half, e.clientX - rect.left));
      tip.style.left = x + 'px';
      tip.style.top = Math.max(48, e.clientY - rect.top) + 'px';
    });
    svg.addEventListener('pointerleave', () => tip.classList.add('hidden'));
    updateRoomClock();
    setInterval(updateRoomClock, 30000);
  }
  async function init() {
    wireTheme();
    wireSearch();
    wireHome();
    wireCalendar();
    wireReminders();
    wirePinboard();
    wireWhiteboard();
    wireToolbar();
    wireZoombox();
    wireKeyboard();
    setTool('pen');
    await loadSettings();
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
