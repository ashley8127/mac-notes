/* MacNotes renderer controller: notebooks/pages sidebar, drawing, text, images,
   PDF annotation, autosave, export. Depends on: window.DrawEngine (draw.js),
   window.PDF (pdf.js), window.Store (storage.js), window.macNotes (preload). */
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const PAGE_W = 794, PAGE_H = 1123;

  const state = {
    bookcases: [], currentBc: null, notebooks: [], currentNb: null, currentPageIdx: 0,
    tool: 'pen', color: '#111111', size: 3, zoom: 1,
    engine: null, pdfDoc: null, pdfData: null, saveTimer: null, dirty: false,
  };

  function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function b64ToBytes(b64) { const bin = atob(b64); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u; }
  function mimeFromName(name) {
    const ext = String(name || '').split('.').pop().toLowerCase();
    return { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif' }[ext] || 'image/png';
  }

  function setStatus(msg) { const s = $('status'); if (s) s.textContent = msg; }
  function markDirty() {
    state.dirty = true; setStatus('Đang lưu…');
    clearTimeout(state.saveTimer);
    state.saveTimer = setTimeout(saveCurrentPage, 800);
  }
  async function saveCurrentPage() {
    if (!state.currentNb) return;
    const page = currentPage(); if (!page) return;
    if (state.engine) page.strokes = state.engine.getStrokes();
    collectOverlayIntoPage(page);
    try { await Store.savePage(state.currentBc, state.currentNb.meta.id, page); state.dirty = false; setStatus('Đã lưu ✓ ' + new Date().toLocaleTimeString('vi-VN')); }
    catch (e) { setStatus('Lỗi lưu: ' + e.message); }
  }

  function currentPage() {
    if (!state.currentNb) return null;
    return state.currentNb.pages[state.currentPageIdx] || null;
  }

  /* ---------- sidebar ---------- */
  async function refreshBookcases() {
    state.bookcases = await Store.listBookcases();
    const sel = $('bc-select'); sel.innerHTML = '';
    for (const bc of state.bookcases) {
      const opt = document.createElement('option');
      opt.value = bc.id; opt.textContent = bc.title + ' (' + bc.notebookCount + ')';
      sel.appendChild(opt);
    }
    if (state.currentBc) sel.value = state.currentBc;
  }

  async function refreshNotebooks() {
    state.notebooks = await Store.listNotebooks(state.currentBc);
    const list = $('nb-list'); list.innerHTML = '';
    for (const nb of state.notebooks) {
      const item = el('div', 'nb-item' + (state.currentNb && state.currentNb.meta.id === nb.id ? ' active' : ''), nb.title);
      item.onclick = () => openNotebook(nb.id);
      list.appendChild(item);
    }
  }

  function renderPageList() {
    const list = $('page-list'); list.innerHTML = '';
    state.currentNb.pages.forEach((p, i) => {
      const item = el('div', 'page-item' + (i === state.currentPageIdx ? ' active' : ''));
      item.textContent = (p.kind === 'pdf' ? '📄 ' : '📝 ') + (p.title || ('Trang ' + (i + 1)));
      item.draggable = true;
      item.onclick = () => selectPage(i);
      item.ondragstart = (e) => e.dataTransfer.setData('text/plain', String(i));
      item.ondragover = (e) => e.preventDefault();
      item.ondrop = async (e) => {
        e.preventDefault();
        const from = parseInt(e.dataTransfer.getData('text/plain'), 10);
        if (from !== i) {
          await Store.movePage(state.currentBc, state.currentNb.meta.id, state.currentNb.pages[from].id, i);
          await reloadNotebookKeepPage(state.currentNb.pages[from].id);
        }
      };
      list.appendChild(item);
    });
  }

  async function openNotebook(id) {
    await saveCurrentPage();
    state.currentNb = await Store.getNotebook(state.currentBc, id);
    state.currentPageIdx = 0;
    $('nb-title').textContent = state.currentNb.meta.title;
    await refreshNotebooks();
    renderPageList();
    await selectPage(0);
  }

  async function reloadNotebookKeepPage(pageId) {
    state.currentNb = await Store.getNotebook(state.currentBc, state.currentNb.meta.id);
    const idx = state.currentNb.pages.findIndex((p) => p.id === pageId);
    state.currentPageIdx = idx === -1 ? 0 : idx;
    renderPageList();
    await selectPage(state.currentPageIdx);
  }

  /* ---------- page rendering ---------- */
  function ensureEngine() {
    if (state.engine) return;
    state.engine = new DrawEngine($('draw-canvas'), { onChange: markDirty });
    state.engine.resize(PAGE_W, PAGE_H);
    state.engine.setTool(state.tool); state.engine.setColor(state.color); state.engine.setSize(state.size);
  }

  async function selectPage(idx) {
    await saveCurrentPage();
    state.currentPageIdx = idx;
    const page = currentPage(); if (!page) return;
    $('page-title').textContent = page.title || ('Trang ' + (idx + 1));
    renderPageList();
    ensureEngine();
    state.engine.loadStrokes(page.strokes || []);
    renderOverlay(page);
    await renderPdfBackground(page);
    applyZoom();
  }

  async function renderPdfBackground(page) {
    const cv = $('pdf-canvas');
    const ctx = cv.getContext('2d');
    ctx.clearRect(0, 0, cv.width, cv.height);
    state.pdfDoc = null; state.pdfData = null;
    if (page.kind !== 'pdf' || !page.pdf) return;
    try {
      const b64 = await window.macNotes.storage.readAsset(state.currentBc, state.currentNb.meta.id, page.pdf.file);
      const data = b64ToBytes(b64);
      state.pdfData = data;
      const doc = await window.PDF.load(data);
      state.pdfDoc = doc;
      const size = await window.PDF.getPageSize(doc, page.pdf.pageIndex || 0);
      await window.PDF.renderPage(doc, page.pdf.pageIndex || 0, cv, PAGE_W / size.width);
    } catch (e) { setStatus('Không mở được PDF: ' + e.message); }
  }

  function renderOverlay(page) {
    const ov = $('overlay'); ov.innerHTML = '';
    (page.texts || []).forEach((t) => ov.appendChild(makeTextBox(t)));
    (page.images || []).forEach((img) => {
      const im = el('div', 'img-box');
      im.style.left = img.x + 'px'; im.style.top = img.y + 'px';
      im.style.width = img.w + 'px'; im.style.height = img.h + 'px';
      im.dataset.id = img.id;
      const tag = document.createElement('img');
      tag.style.width = '100%'; tag.style.height = '100%'; tag.draggable = false;
      window.macNotes.storage.readAsset(state.currentBc, state.currentNb.meta.id, img.src)
        .then((b64) => { tag.src = 'data:' + mimeFromName(img.src) + ';base64,' + b64; })
        .catch(() => {});
      im.appendChild(tag);
      makeDraggable(im, img);
      const del = el('button', 'box-del', '×');
      del.onclick = (e) => { e.stopPropagation(); page.images = page.images.filter((x) => x.id !== img.id); renderOverlay(page); markDirty(); };
      im.appendChild(del);
      ov.appendChild(im);
    });
  }

  function collectOverlayIntoPage(page) {
    const ov = $('overlay');
    (page.texts || []).forEach((t) => {
      const box = ov.querySelector('[data-id="' + t.id + '"]');
      if (box) t.text = box.querySelector('.text-content').innerText;
    });
  }

  function makeTextBox(t) {
    const box = el('div', 'text-box');
    box.style.left = t.x + 'px'; box.style.top = t.y + 'px'; box.style.width = (t.w || 300) + 'px';
    box.dataset.id = t.id;
    const content = el('div', 'text-content');
    content.contentEditable = 'true';
    content.style.fontSize = (t.fontSize || 16) + 'px';
    content.style.color = t.color || '#111111';
    content.innerText = t.text || '';
    content.addEventListener('input', markDirty);
    content.addEventListener('blur', () => { markDirty(); });
    box.appendChild(content);
    const del = el('button', 'box-del', '×');
    del.onclick = (e) => { e.stopPropagation(); const page = currentPage(); page.texts = page.texts.filter((x) => x.id !== t.id); renderOverlay(page); markDirty(); };
    box.appendChild(del);
    makeDraggable(box, t);
    box.addEventListener('dblclick', () => content.focus());
    return box;
  }

  function makeDraggable(boxEl, obj) {
    boxEl.addEventListener('pointerdown', (e) => {
      if (e.target.classList.contains('box-del') || e.target.classList.contains('text-content')) return;
      e.preventDefault();
      const startX = e.clientX, startY = e.clientY, ox = obj.x, oy = obj.y;
      const wrap = $('page-wrap').getBoundingClientRect();
      const scale = wrap.width / PAGE_W;
      const move = (ev) => {
        obj.x = Math.max(0, ox + (ev.clientX - startX) / scale);
        obj.y = Math.max(0, oy + (ev.clientY - startY) / scale);
        boxEl.style.left = obj.x + 'px'; boxEl.style.top = obj.y + 'px';
      };
      const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); markDirty(); };
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', up);
    });
  }

  function applyZoom() {
    const z = state.zoom;
    $('page-wrap').style.transform = 'scale(' + z + ')';
    $('zoom-label').textContent = Math.round(z * 100) + '%';
    if (state.engine) state.engine.setZoom(z);
  }

  /* ---------- toolbar ---------- */
  function setTool(tool) {
    state.tool = tool;
    ['pen', 'highlighter', 'eraser', 'text', 'image'].forEach((t) => {
      const b = $('tool-' + t); if (b) b.classList.toggle('active', t === tool);
    });
    if (state.engine) state.engine.setTool(tool === 'text' || tool === 'image' ? 'pen' : tool);
    $('draw-canvas').style.pointerEvents = (tool === 'text' || tool === 'image') ? 'none' : 'auto';
  }

  function wireToolbar() {
    ['pen', 'highlighter', 'eraser', 'text'].forEach((t) => {
      const b = $('tool-' + t); if (b) b.onclick = () => setTool(t);
    });
    $('tool-image').onclick = async () => {
      const res = await window.macNotes.dialog.openImage();
      if (!res || res.canceled) return;
      const page = currentPage();
      const rel = await Store.saveAsset(state.currentBc, state.currentNb.meta.id, res.name, res.dataBase64);
      page.images.push({ id: crypto.randomUUID(), x: 60, y: 60, w: 300, h: 200, src: rel });
      renderOverlay(page); markDirty();
    };
    $('btn-undo').onclick = () => { state.engine.undo(); markDirty(); };
    $('btn-redo').onclick = () => { state.engine.redo(); markDirty(); };
    document.querySelectorAll('#color-swatches [data-color]').forEach((b) => {
      b.onclick = () => {
        state.color = b.dataset.color;
        if (state.engine) state.engine.setColor(state.color);
        document.querySelectorAll('#color-swatches [data-color]').forEach((x) => x.classList.toggle('active', x === b));
      };
    });
    $('size-range').oninput = (e) => { state.size = parseInt(e.target.value, 10); if (state.engine) state.engine.setSize(state.size); };
    $('tool-zoom-in').onclick = () => { state.zoom = Math.min(2, state.zoom + 0.25); applyZoom(); };
    $('tool-zoom-out').onclick = () => { state.zoom = Math.max(0.5, state.zoom - 0.25); applyZoom(); };
    $('stage').addEventListener('wheel', (e) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      state.zoom = Math.max(0.5, Math.min(2, state.zoom + (e.deltaY < 0 ? 0.1 : -0.1)));
      applyZoom();
    }, { passive: false });
    $('page-wrap').addEventListener('dblclick', (e) => {
      if (state.tool !== 'text') return;
      const r = $('page-wrap').getBoundingClientRect();
      const page = currentPage();
      const t = { id: crypto.randomUUID(), x: (e.clientX - r.left) / state.zoom, y: (e.clientY - r.top) / state.zoom, w: 300, text: '', fontSize: 16, color: state.color };
      page.texts.push(t);
      renderOverlay(page);
      const box = $('overlay').querySelector('[data-id="' + t.id + '"] .text-content');
      if (box) box.focus();
      markDirty();
    });
    document.addEventListener('keydown', (e) => {
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === 'z' && !e.shiftKey) { e.preventDefault(); state.engine.undo(); markDirty(); }
      else if (mod && (e.key.toLowerCase() === 'y' || (e.key.toLowerCase() === 'z' && e.shiftKey))) { e.preventDefault(); state.engine.redo(); markDirty(); }
    });
    $('btn-export-png').onclick = exportCurrentPagePng;
    $('btn-export-pdf').onclick = exportNotebookPdf;
  }

  /* ---------- export ---------- */
  async function compositePageCanvas(page) {
    const out = document.createElement('canvas');
    out.width = PAGE_W; out.height = PAGE_H;
    const ctx = out.getContext('2d');
    ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, PAGE_W, PAGE_H);
    if (page.kind === 'pdf' && state.pdfDoc) {
      const tmp = document.createElement('canvas');
      const psize = await window.PDF.getPageSize(state.pdfDoc, page.pdf.pageIndex || 0);
      await window.PDF.renderPage(state.pdfDoc, page.pdf.pageIndex || 0, tmp, PAGE_W / psize.width);
      ctx.drawImage(tmp, 0, 0, PAGE_W, PAGE_H);
    }
    ctx.drawImage($('draw-canvas'), 0, 0, PAGE_W, PAGE_H);
    for (const t of page.texts || []) {
      ctx.fillStyle = t.color || '#111111';
      ctx.font = (t.fontSize || 16) + 'px sans-serif';
      const words = (t.text || '').split('\n');
      let y = t.y + (t.fontSize || 16);
      for (const line of words) { ctx.fillText(line, t.x, y); y += (t.fontSize || 16) * 1.4; }
    }
    for (const img of page.images || []) {
      try {
        const b64 = await window.macNotes.storage.readAsset(state.currentBc, state.currentNb.meta.id, img.src);
        const im = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = 'data:' + mimeFromName(img.src) + ';base64,' + b64; });
        ctx.drawImage(im, img.x, img.y, img.w, img.h);
      } catch (e) { /* skip missing image */ }
    }
    return out;
  }

  async function exportCurrentPagePng() {
    await saveCurrentPage();
    const page = currentPage();
    const canvas = await compositePageCanvas(page);
    const name = (state.currentNb.meta.title + '-trang-' + (state.currentPageIdx + 1) + '.png').replace(/[\\/:*?"<>|]/g, '_');
    await window.macNotes.export.savePng(canvas.toDataURL('image/png'), name);
  }

  async function exportNotebookPdf() {
    await saveCurrentPage();
    const pages = state.currentNb.pages;
    const imgs = [];
    const keepIdx = state.currentPageIdx;
    for (let i = 0; i < pages.length; i++) {
      await selectPage(i);
      const canvas = await compositePageCanvas(pages[i]);
      imgs.push(canvas.toDataURL('image/png'));
    }
    await selectPage(keepIdx);
    const printRoot = el('div');
    printRoot.id = 'print-root';
    imgs.forEach((src) => {
      const im = document.createElement('img');
      im.src = src; im.style.cssText = 'width:794px;height:1123px;page-break-after:always;display:block;';
      printRoot.appendChild(im);
    });
    document.body.classList.add('printing');
    document.body.appendChild(printRoot);
    try {
      const name = (state.currentNb.meta.title + '.pdf').replace(/[\\/:*?"<>|]/g, '_');
      await window.macNotes.export.notebookPdf(name);
    } finally {
      printRoot.remove();
      document.body.classList.remove('printing');
    }
  }

  /* ---------- notebook/page actions ---------- */
  function wireSidebar() {
    $('btn-new-bookcase').onclick = async () => {
      const title = window.prompt('Tên giá sách mới:', 'Giá sách mới');
      if (title == null) return;
      const bc = await Store.createBookcase(title);
      state.currentBc = bc.id;
      await refreshBookcases();
      await refreshNotebooks();
      if (!state.notebooks.length) {
        const meta = await Store.createNotebook(state.currentBc, 'Notebook đầu tiên');
        await refreshNotebooks();
        await openNotebook(meta.id);
      } else { await openNotebook(state.notebooks[0].id); }
    };
    $('btn-rename-bookcase').onclick = async () => {
      const bc = state.bookcases.find((x) => x.id === state.currentBc);
      if (!bc) return;
      const title = window.prompt('Đổi tên giá sách:', bc.title);
      if (title == null || !title.trim()) return;
      await Store.renameBookcase(bc.id, title.trim());
      await refreshBookcases();
    };
    $('btn-delete-bookcase').onclick = async () => {
      const bc = state.bookcases.find((x) => x.id === state.currentBc);
      if (!bc) return;
      if (!window.confirm('Xóa giá sách "' + bc.title + '" và toàn bộ sổ tay bên trong? Không khôi phục được.')) return;
      await Store.deleteBookcase(bc.id);
      state.currentBc = null; state.currentNb = null;
      await init();
    };
    $('bc-select').onchange = async (e) => {
      await saveCurrentPage();
      state.currentBc = e.target.value;
      await refreshNotebooks();
      if (state.notebooks.length) await openNotebook(state.notebooks[0].id);
      else { state.currentNb = null; renderPageList(); }
    };
    $('btn-new-notebook').onclick = async () => {
      const title = window.prompt('Tên notebook mới:', 'Notebook mới');
      if (title == null) return;
      const meta = await Store.createNotebook(state.currentBc, title);
      await refreshNotebooks();
      await openNotebook(meta.id);
    };
    $('btn-rename-notebook').onclick = async () => {
      if (!state.currentNb) return;
      const title = window.prompt('Đổi tên notebook:', state.currentNb.meta.title);
      if (title == null || !title.trim()) return;
      await Store.renameNotebook(state.currentBc, state.currentNb.meta.id, title.trim());
      state.currentNb.meta.title = title.trim();
      $('nb-title').textContent = title.trim();
      await refreshNotebooks();
    };
    $('btn-delete-notebook').onclick = async () => {
      if (!state.currentNb) return;
      if (!window.confirm('Xóa notebook "' + state.currentNb.meta.title + '"? Không khôi phục được.')) return;
      await Store.deleteNotebook(state.currentBc, state.currentNb.meta.id);
      state.currentNb = null;
      await init();
    };
    $('btn-add-page').onclick = async () => {
      const page = await Store.addPage(state.currentBc, state.currentNb.meta.id, 'blank', null);
      state.currentNb = await Store.getNotebook(state.currentBc, state.currentNb.meta.id);
      renderPageList();
      await selectPage(state.currentNb.pages.length - 1);
    };
    $('btn-add-page-pdf').onclick = async () => {
      const res = await window.macNotes.dialog.openPdf();
      if (!res || res.canceled) return;
      const rel = await Store.saveAsset(state.currentBc, state.currentNb.meta.id, res.name, res.dataBase64);
      const doc = await window.PDF.load(b64ToBytes(res.dataBase64));
      const count = await window.PDF.pageCount(doc);
      const n = Math.min(count, 100);
      for (let i = 0; i < n; i++) await Store.addPage(state.currentBc, state.currentNb.meta.id, 'pdf', { file: rel, pageIndex: i });
      state.currentNb = await Store.getNotebook(state.currentBc, state.currentNb.meta.id);
      renderPageList();
      await selectPage(state.currentNb.pages.length - n);
      setStatus('Đã thêm PDF ' + n + ' trang');
    };
    $('btn-delete-page').onclick = async () => {
      const page = currentPage(); if (!page) return;
      if (!window.confirm('Xóa trang này?')) return;
      try {
        await Store.deletePage(state.currentBc, state.currentNb.meta.id, page.id);
        state.currentNb = await Store.getNotebook(state.currentBc, state.currentNb.meta.id);
        state.currentPageIdx = Math.min(state.currentPageIdx, state.currentNb.pages.length - 1);
        renderPageList();
        await selectPage(state.currentPageIdx);
      } catch (e) { window.alert(e.message); }
    };
  }

  /* ---------- init ---------- */
  async function init() {
    wireToolbar();
    wireSidebar();
    setTool('pen');
    await refreshBookcases();
    if (!state.bookcases.length) {
      const bc = await Store.createBookcase('Giá sách của tôi');
      await refreshBookcases();
      state.currentBc = bc.id;
    } else {
      state.currentBc = state.bookcases[0].id;
    }
    await refreshNotebooks();
    if (!state.notebooks.length) {
      const meta = await Store.createNotebook(state.currentBc, 'Notebook đầu tiên');
      await refreshNotebooks();
      await openNotebook(meta.id);
    } else {
      await openNotebook(state.notebooks[0].id);
    }
    setStatus('Sẵn sàng');
  }

  document.addEventListener('DOMContentLoaded', () => {
    init().catch((e) => setStatus('Lỗi khởi động: ' + e.message));
  });
})();
