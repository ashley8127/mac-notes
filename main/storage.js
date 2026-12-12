/* MacNotes storage layer (main process, Node).
   Layout under baseDir (app.getPath('userData') + '/notebooks'):
     notebooks/<nbId>/meta.json
     notebooks/<nbId>/pages/<pageId>.json
     notebooks/<nbId>/assets/<file>
   All functions are synchronous and throw Errors with clear messages;
   main.js converts those to {error} IPC replies. */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

function nbDir(baseDir, id) { return path.join(baseDir, id); }
function metaPath(baseDir, id) { return path.join(nbDir(baseDir, id), 'meta.json'); }
function pagePath(baseDir, nbId, pageId) { return path.join(nbDir(baseDir, nbId), 'pages', pageId + '.json'); }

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

function touchMeta(baseDir, meta) {
  meta.updatedAt = new Date().toISOString();
  writeJsonAtomic(metaPath(baseDir, meta.id), meta);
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

function listNotebooks(baseDir) {
  if (!fs.existsSync(baseDir)) return [];
  const out = [];
  for (const name of fs.readdirSync(baseDir)) {
    const meta = readJson(metaPath(baseDir, name), null);
    if (!meta || !meta.id) continue;
    out.push({ id: meta.id, title: meta.title, updatedAt: meta.updatedAt, pageCount: (meta.pageOrder || []).length });
  }
  out.sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
  return out;
}

function createNotebook(baseDir, title) {
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const meta = { id, title: (title || '').trim() || 'Notebook mới', createdAt: now, updatedAt: now, pageOrder: [] };
  fs.mkdirSync(path.join(nbDir(baseDir, id), 'pages'), { recursive: true });
  fs.mkdirSync(path.join(nbDir(baseDir, id), 'assets'), { recursive: true });
  writeJsonAtomic(metaPath(baseDir, id), meta);
  const page = addPage(baseDir, id, 'blank', null);
  return { ...meta, pageOrder: [page.id] };
}

function renameNotebook(baseDir, id, title) {
  const meta = readJson(metaPath(baseDir, id), null);
  if (!meta) throw new Error('Notebook không tồn tại: ' + id);
  meta.title = (title || '').trim() || meta.title;
  return touchMeta(baseDir, meta);
}

function deleteNotebook(baseDir, id) {
  fs.rmSync(nbDir(baseDir, id), { recursive: true, force: true });
  return { ok: true };
}

function getNotebook(baseDir, id) {
  const meta = readJson(metaPath(baseDir, id), null);
  if (!meta) throw new Error('Notebook không tồn tại: ' + id);
  const pages = [];
  for (const pid of meta.pageOrder || []) {
    const p = readJson(pagePath(baseDir, id, pid), null);
    if (p) pages.push(p);
  }
  return { meta, pages };
}

function savePage(baseDir, notebookId, page) {
  if (!page || !page.id) throw new Error('Page không có id');
  const meta = readJson(metaPath(baseDir, notebookId), null);
  if (!meta) throw new Error('Notebook không tồn tại: ' + notebookId);
  writeJsonAtomic(pagePath(baseDir, notebookId, page.id), page);
  if (!(meta.pageOrder || []).includes(page.id)) {
    meta.pageOrder = [...(meta.pageOrder || []), page.id];
  }
  touchMeta(baseDir, meta);
  return { ok: true };
}

function addPage(baseDir, notebookId, kind, pdfRef) {
  const meta = readJson(metaPath(baseDir, notebookId), null);
  if (!meta) throw new Error('Notebook không tồn tại: ' + notebookId);
  const page = newPage(crypto.randomUUID(), kind, pdfRef);
  writeJsonAtomic(pagePath(baseDir, notebookId, page.id), page);
  meta.pageOrder = [...(meta.pageOrder || []), page.id];
  touchMeta(baseDir, meta);
  return page;
}

function deletePage(baseDir, notebookId, pageId) {
  const meta = readJson(metaPath(baseDir, notebookId), null);
  if (!meta) throw new Error('Notebook không tồn tại: ' + notebookId);
  if ((meta.pageOrder || []).length <= 1) throw new Error('Không xóa được trang cuối cùng');
  fs.rmSync(pagePath(baseDir, notebookId, pageId), { force: true });
  meta.pageOrder = (meta.pageOrder || []).filter((x) => x !== pageId);
  touchMeta(baseDir, meta);
  return { ok: true };
}

function movePage(baseDir, notebookId, pageId, newIndex) {
  const meta = readJson(metaPath(baseDir, notebookId), null);
  if (!meta) throw new Error('Notebook không tồn tại: ' + notebookId);
  const order = [...(meta.pageOrder || [])];
  const old = order.indexOf(pageId);
  if (old === -1) throw new Error('Trang không tồn tại: ' + pageId);
  order.splice(old, 1);
  const idx = Math.max(0, Math.min(newIndex | 0, order.length));
  order.splice(idx, 0, pageId);
  meta.pageOrder = order;
  touchMeta(baseDir, meta);
  return meta;
}

function readAsset(baseDir, notebookId, relPath) {
  const rel = String(relPath || '').replace(/^assets\//, '');
  if (!rel || rel.includes('..') || path.isAbsolute(rel)) throw new Error('Asset path không hợp lệ: ' + relPath);
  const file = path.join(nbDir(baseDir, notebookId), 'assets', rel);
  if (!fs.existsSync(file)) throw new Error('Asset không tồn tại: ' + relPath);
  return fs.readFileSync(file).toString('base64');
}

function saveAsset(baseDir, notebookId, name, dataBase64) {
  const meta = readJson(metaPath(baseDir, notebookId), null);
  if (!meta) throw new Error('Notebook không tồn tại: ' + notebookId);
  let safe = String(name || 'asset').replace(/[^A-Za-z0-9._-]/g, '_').replace(/^\.+/, '');
  if (!safe) safe = 'asset';
  const dir = path.join(nbDir(baseDir, notebookId), 'assets');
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

module.exports = { listNotebooks, createNotebook, renameNotebook, deleteNotebook, getNotebook, savePage, addPage, deletePage, movePage, saveAsset, readAsset };
