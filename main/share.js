/* CozyInk notebook sharing (main process, Node).
   A shared notebook is a single .macnotes file: JSON with
     { format: 'macnotes-share', version: 1, exportedAt,
       notebook: { title, cover, paper, kind, pages: [...] },
       assets: { 'assets/<file>': '<base64>', ... },
       bookPdfBase64?: string,          // PDF books only
       flashcards?: [{front, back}] }   // deck for this notebook, if any
   There is no hosted link (the app is local-first/offline): the share
   dialog shows a QR code encoding macnotes://import?... info plus the
   file itself, which the owner sends however she likes (AirDrop,
   Messenger, email...). Import always creates a NEW notebook with new
   page ids in a chosen bookcase — it never overwrites anything, and a
   locked notebook cannot be shared until unlocked (storage enforces). */
const crypto = require('crypto');
const Store = require('./storage.js');

const FORMAT = 'macnotes-share';
const FORMAT_VERSION = 1;
const MAX_PACKAGE_BYTES = 200 * 1024 * 1024;

function checksum(text) {
  return crypto.createHash('sha256').update(text).digest('hex').slice(0, 12);
}

/* Build the share package object for a notebook. `cards` (optional) is
   the notebook's flashcard deck as [{front, back}] — SRS progress is
   personal and deliberately not shared. */
function buildPackage(baseDir, bcId, nbId, cards) {
  const { meta, pages } = Store.getNotebook(baseDir, bcId, nbId); // throws if locked
  const assets = {};
  for (const page of pages) {
    for (const img of page.images || []) {
      if (img && typeof img.src === 'string' && img.src.startsWith('assets/') && !(img.src in assets)) {
        try { assets[img.src] = Store.readAsset(baseDir, bcId, nbId, img.src); }
        catch { /* missing asset: share the page without that picture */ }
      }
    }
  }
  // Image paper templates referenced by the notebook default or any
  // page travel with the share file (bytes once, keyed by template
  // id); without them the imported pages would lose their paper.
  const paperTemplates = {};
  const collectPaper = (spec) => {
    if (spec && typeof spec.id === 'string' && !(spec.id in paperTemplates)) {
      try { paperTemplates[spec.id] = Store.getImagePaperData(baseDir, spec.id); }
      catch { /* missing template file: share without it */ }
    }
  };
  collectPaper(meta.paper && meta.paper.image);
  for (const page of pages) collectPaper(page.paperImage);
  const pkg = {
    format: FORMAT,
    version: FORMAT_VERSION,
    app: 'CozyInk',
    exportedAt: new Date().toISOString(),
    notebook: {
      title: meta.title,
      cover: meta.cover,
      paper: meta.paper,
      kind: meta.kind,
      pages,
    },
    assets,
    paperTemplates,
  };
  if (meta.kind === 'book') {
    pkg.bookPdfBase64 = Store.getBookPdf(baseDir, bcId, nbId).dataBase64;
  }
  const deck = (Array.isArray(cards) ? cards : [])
    .filter((c) => c && typeof c.front === 'string' && c.front.trim())
    .map((c) => ({ front: c.front, back: typeof c.back === 'string' ? c.back : '' }));
  if (deck.length) pkg.flashcards = deck;
  return pkg;
}

function packageToText(pkg) { return JSON.stringify(pkg); }

/* The short payload the QR code carries: enough for a phone scan to say
   what the file is and for CozyInk to sanity-check the file matches.
   The notebook itself travels as the .macnotes file. */
function importInfoText(pkg, fileName) {
  const text = packageToText(pkg);
  const params = new URLSearchParams({
    v: String(FORMAT_VERSION),
    title: String(pkg.notebook.title || 'Notebook').slice(0, 60),
    pages: String((pkg.notebook.pages || []).length),
    file: String(fileName || 'notebook.macnotes').slice(0, 80),
    sum: checksum(text),
  });
  return 'macnotes://import?' + params.toString();
}

function parsePackage(text) {
  if (typeof text !== 'string' || !text.trim()) throw new Error('That file is empty');
  if (text.length > MAX_PACKAGE_BYTES) throw new Error('That .macnotes file is too large to import');
  let pkg;
  try { pkg = JSON.parse(text); }
  catch { throw new Error('That is not a CozyInk share file (.macnotes)'); }
  if (!pkg || pkg.format !== FORMAT) {
    throw new Error('That is not a CozyInk share file (.macnotes)');
  }
  if (pkg.version !== FORMAT_VERSION) {
    throw new Error('This share file is version ' + pkg.version +
      ' — update CozyInk to import it');
  }
  const nb = pkg.notebook;
  if (!nb || typeof nb.title !== 'string' || !Array.isArray(nb.pages)) {
    throw new Error('This share file is damaged (notebook data missing)');
  }
  if (pkg.assets != null && (typeof pkg.assets !== 'object' || Array.isArray(pkg.assets))) {
    throw new Error('This share file is damaged (assets)');
  }
  for (const rel of Object.keys(pkg.assets || {})) {
    if (!/^assets\/[A-Za-z0-9._-]+$/.test(rel) || rel.includes('..')) {
      throw new Error('This share file is damaged (asset path: ' + rel + ')');
    }
  }
  return pkg;
}

/* Import into a bookcase as a brand-new notebook. Returns
   {bcId, nbId, title, pageCount, flashcards:[{front,back}]} — the
   caller (main.js) saves flashcards into the deck store. */
function importPackage(baseDir, bcId, text) {
  const pkg = parsePackage(text);
  const src = pkg.notebook;
  // Register shared image paper templates first (original ids kept,
  // so notebook/page snapshots resolve). Specs come from the
  // notebook/page snapshots themselves; bytes from paperTemplates.
  const templateSpecs = {};
  const noteSpec = (spec) => {
    if (spec && typeof spec.id === 'string') templateSpecs[spec.id] = spec;
  };
  noteSpec(src.paper && src.paper.image);
  for (const page of src.pages) if (page) noteSpec(page.paperImage);
  for (const [id, dataUrl] of Object.entries(pkg.paperTemplates || {})) {
    const spec = templateSpecs[id];
    if (!spec || typeof dataUrl !== 'string') continue;
    try { Store.importImagePaper(baseDir, { ...spec, dataUrl }); }
    catch { /* damaged template entry: pages fall back to plain paper */ }
  }
  let meta;
  if (src.kind === 'book' && typeof pkg.bookPdfBase64 === 'string' && pkg.bookPdfBase64) {
    meta = Store.importPdfBook(baseDir, bcId, src.title, pkg.bookPdfBase64);
    if (src.cover) Store.setNotebookCover(baseDir, bcId, meta.id, src.cover);
    if (src.paper) Store.setNotebookPaper(baseDir, bcId, meta.id, src.paper);
  } else {
    meta = Store.createNotebook(baseDir, bcId, src.title, { cover: src.cover, paper: src.paper });
  }
  const nbId = meta.id;
  // Assets first, remembering any rename saveAsset had to make.
  const assetRename = {};
  for (const [rel, base64] of Object.entries(pkg.assets || {})) {
    const name = rel.replace(/^assets\//, '');
    assetRename[rel] = Store.saveAsset(baseDir, bcId, nbId, name, base64);
  }
  // Pages: createNotebook/importPdfBook leave 0-1 starter pages; write
  // shared pages with fresh ids, then drop a leftover starter page.
  const starter = Store.getNotebook(baseDir, bcId, nbId).pages.map((p) => p.id);
  let imported = 0;
  for (const rawPage of src.pages) {
    if (!rawPage || typeof rawPage !== 'object') continue;
    const page = JSON.parse(JSON.stringify(rawPage));
    page.id = crypto.randomUUID();
    for (const img of page.images || []) {
      if (img && assetRename[img.src]) img.src = assetRename[img.src];
    }
    Store.savePage(baseDir, bcId, nbId, page); // appends to pageOrder
    imported++;
  }
  if (imported > 0) {
    for (const starterId of starter) {
      try { Store.deletePage(baseDir, bcId, nbId, starterId); } catch { /* last page stays */ }
    }
  }
  const after = Store.getNotebook(baseDir, bcId, nbId);
  return {
    bcId, nbId, title: after.meta.title,
    pageCount: after.pages.length,
    flashcards: Array.isArray(pkg.flashcards) ? pkg.flashcards : [],
  };
}

module.exports = {
  buildPackage, packageToText, importInfoText, parsePackage, importPackage,
  checksum, FORMAT, FORMAT_VERSION,
};
