/* MacNotes storage layer (main process, Node).
   Home = library. Layout under baseDir (app.getPath('userData'),
   i.e. ~/Library/Application Support/MacNotes on macOS):
     bookcases/<bcId>/meta.json                         {id, title, createdAt, updatedAt}
     bookcases/<bcId>/notebooks/<nbId>/meta.json        {id, title, createdAt, updatedAt, pageOrder}
     bookcases/<bcId>/notebooks/<nbId>/pages/<pageId>.json
     bookcases/<bcId>/notebooks/<nbId>/assets/<file>
   Hierarchy: Library > Bookcase > Notebook > Page.
   All functions are synchronous and throw Errors with clear messages;
   main.js converts those to {error} IPC replies. */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

function bcDir(baseDir, bcId) { return path.join(baseDir, 'bookcases', bcId); }
function nbDir(baseDir, bcId, nbId) { return path.join(bcDir(baseDir, bcId), 'notebooks', nbId); }
function bcMetaPath(baseDir, bcId) { return path.join(bcDir(baseDir, bcId), 'meta.json'); }
function nbMetaPath(baseDir, bcId, nbId) { return path.join(nbDir(baseDir, bcId, nbId), 'meta.json'); }
function pagePath(baseDir, bcId, nbId, pageId) { return path.join(nbDir(baseDir, bcId, nbId), 'pages', pageId + '.json'); }

function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); }
  catch { return fallback; }
}

/* Atomic-ish write: write temp file in same dir, then rename over target. */
function writeJsonAtomic(file, obj) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + '.tmp-' + process.pid;
  fs.writeFileSync(tmp, JSON.stringify(obj, null, 2), 'utf8');
  fs.renameSync(tmp, file);
}

function touchMeta(metaFile, meta) {
  meta.updatedAt = new Date().toISOString();
  writeJsonAtomic(metaFile, meta);
  return meta;
}

function newPage(id, kind, pdfRef) {
  return {
    id, title: '', kind: kind || 'blank',
    width: 794, height: 1123,
    strokes: [], texts: [], images: [],
    pdf: kind === 'pdf' ? (pdfRef || null) : null,
  };
}

function requireBookcase(baseDir, bcId) {
  const meta = readJson(bcMetaPath(baseDir, bcId), null);
  if (!meta || !meta.id) throw new Error('Bookcase không tồn tại: ' + bcId);
  return meta;
}

function requireNotebook(baseDir, bcId, nbId) {
  requireBookcase(baseDir, bcId);
  const meta = readJson(nbMetaPath(baseDir, bcId, nbId), null);
  if (!meta || !meta.id) throw new Error('Notebook không tồn tại: ' + nbId);
  return meta;
}

/* ---------------- Bookcases ---------------- */

function listBookcases(baseDir) {
  const root = path.join(baseDir, 'bookcases');
  if (!fs.existsSync(root)) return [];
  const out = [];
  for (const name of fs.readdirSync(root)) {
    const meta = readJson(bcMetaPath(baseDir, name), null);
    if (!meta || !meta.id) continue;
    const nbRoot = path.join(bcDir(baseDir, name), 'notebooks');
    let count = 0;
    if (fs.existsSync(nbRoot)) count = fs.readdirSync(nbRoot).filter((n) => readJson(nbMetaPath(baseDir, name, n), null)).length;
    out.push({ id: meta.id, title: meta.title, updatedAt: meta.updatedAt, notebookCount: count });
  }
  out.sort((a, b) => String(a.updatedAt || '').localeCompare(String(b.updatedAt || '')));
  return out;
}

function createBookcase(baseDir, title) {
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const meta = { id, title: (title || '').trim() || 'Bookcase mới', createdAt: now, updatedAt: now };
  fs.mkdirSync(path.join(bcDir(baseDir, id), 'notebooks'), { recursive: true });
  writeJsonAtomic(bcMetaPath(baseDir, id), meta);
  return meta;
}

function renameBookcase(baseDir, id, title) {
  const meta = requireBookcase(baseDir, id);
  meta.title = (title || '').trim() || meta.title;
  return touchMeta(bcMetaPath(baseDir, id), meta);
}

function deleteBookcase(baseDir, id) {
  requireBookcase(baseDir, id);
  fs.rmSync(bcDir(baseDir, id), { recursive: true, force: true });
  return { ok: true };
}

/* ---------------- Notebooks (inside a bookcase) ---------------- */

function listNotebooks(baseDir, bcId) {
  requireBookcase(baseDir, bcId);
  const root = path.join(bcDir(baseDir, bcId), 'notebooks');
  if (!fs.existsSync(root)) return [];
  const out = [];
  for (const name of fs.readdirSync(root)) {
    const meta = readJson(nbMetaPath(baseDir, bcId, name), null);
    if (!meta || !meta.id) continue;
    out.push({ id: meta.id, title: meta.title, updatedAt: meta.updatedAt, pageCount: (meta.pageOrder || []).length });
  }
  out.sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
  return out;
}

function createNotebook(baseDir, bcId, title) {
  requireBookcase(baseDir, bcId);
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const meta = { id, title: (title || '').trim() || 'Notebook mới', createdAt: now, updatedAt: now, pageOrder: [] };
  fs.mkdirSync(path.join(nbDir(baseDir, bcId, id), 'pages'), { recursive: true });
  fs.mkdirSync(path.join(nbDir(baseDir, bcId, id), 'assets'), { recursive: true });
  writeJsonAtomic(nbMetaPath(baseDir, bcId, id), meta);
  const page = addPage(baseDir, bcId, id, 'blank', null);
  return { ...meta, pageOrder: [page.id] };
}

function renameNotebook(baseDir, bcId, id, title) {
  const meta = requireNotebook(baseDir, bcId, id);
  meta.title = (title || '').trim() || meta.title;
  return touchMeta(nbMetaPath(baseDir, bcId, id), meta);
}

function deleteNotebook(baseDir, bcId, id) {
  requireNotebook(baseDir, bcId, id);
  fs.rmSync(nbDir(baseDir, bcId, id), { recursive: true, force: true });
  return { ok: true };
}

function getNotebook(baseDir, bcId, id) {
  const meta = requireNotebook(baseDir, bcId, id);
  const pages = [];
  for (const pid of meta.pageOrder || []) {
    const p = readJson(pagePath(baseDir, bcId, id, pid), null);
    if (p) pages.push(p);
  }
  return { meta, pages };
}

/* ---------------- Pages ---------------- */

function savePage(baseDir, bcId, notebookId, page) {
  if (!page || !page.id) throw new Error('Page không có id');
  const meta = requireNotebook(baseDir, bcId, notebookId);
  writeJsonAtomic(pagePath(baseDir, bcId, notebookId, page.id), page);
  if (!(meta.pageOrder || []).includes(page.id)) {
    meta.pageOrder = [...(meta.pageOrder || []), page.id];
  }
  touchMeta(nbMetaPath(baseDir, bcId, notebookId), meta);
  return { ok: true };
}

function addPage(baseDir, bcId, notebookId, kind, pdfRef) {
  const meta = requireNotebook(baseDir, bcId, notebookId);
  const page = newPage(crypto.randomUUID(), kind, pdfRef);
  writeJsonAtomic(pagePath(baseDir, bcId, notebookId, page.id), page);
  meta.pageOrder = [...(meta.pageOrder || []), page.id];
  touchMeta(nbMetaPath(baseDir, bcId, notebookId), meta);
  return page;
}

function deletePage(baseDir, bcId, notebookId, pageId) {
  const meta = requireNotebook(baseDir, bcId, notebookId);
  if ((meta.pageOrder || []).length <= 1) throw new Error('Không xóa được trang cuối cùng');
  fs.rmSync(pagePath(baseDir, bcId, notebookId, pageId), { force: true });
  meta.pageOrder = (meta.pageOrder || []).filter((x) => x !== pageId);
  touchMeta(nbMetaPath(baseDir, bcId, notebookId), meta);
  return { ok: true };
}

function movePage(baseDir, bcId, notebookId, pageId, newIndex) {
  const meta = requireNotebook(baseDir, bcId, notebookId);
  const order = [...(meta.pageOrder || [])];
  const old = order.indexOf(pageId);
  if (old === -1) throw new Error('Trang không tồn tại: ' + pageId);
  order.splice(old, 1);
  const idx = Math.max(0, Math.min(newIndex | 0, order.length));
  order.splice(idx, 0, pageId);
  meta.pageOrder = order;
  touchMeta(nbMetaPath(baseDir, bcId, notebookId), meta);
  return meta;
}

/* ---------------- Assets ---------------- */

function saveAsset(baseDir, bcId, notebookId, name, dataBase64) {
  requireNotebook(baseDir, bcId, notebookId);
  let safe = String(name || 'asset').replace(/[^A-Za-z0-9._-]/g, '_').replace(/^\.+/, '');
  if (!safe) safe = 'asset';
  const dir = path.join(nbDir(baseDir, bcId, notebookId), 'assets');
  fs.mkdirSync(dir, { recursive: true });
  let target = path.join(dir, safe);
  if (fs.existsSync(target)) {
    const ext = path.extname(safe);
    const stem = path.basename(safe, ext);
    safe = stem + '-' + Date.now() + ext;
    target = path.join(dir, safe);
  }
  fs.writeFileSync(target, Buffer.from(dataBase64 || '', 'base64'));
  return 'assets/' + safe;
}

function readAsset(baseDir, bcId, notebookId, relPath) {
  requireNotebook(baseDir, bcId, notebookId);
  const rel = String(relPath || '').replace(/^assets\//, '');
  if (!rel || rel.includes('..') || path.isAbsolute(rel)) throw new Error('Asset path không hợp lệ: ' + relPath);
  const file = path.join(nbDir(baseDir, bcId, notebookId), 'assets', rel);
  if (!fs.existsSync(file)) throw new Error('Asset không tồn tại: ' + relPath);
  return fs.readFileSync(file).toString('base64');
}

module.exports = {
  listBookcases, createBookcase, renameBookcase, deleteBookcase,
  listNotebooks, createNotebook, renameNotebook, deleteNotebook, getNotebook,
  savePage, addPage, deletePage, movePage, saveAsset, readAsset,
};
