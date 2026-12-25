/* CozyInk storage layer (main process, Node).
   Home = library. Layout under baseDir (app.getPath('userData'),
   i.e. ~/Library/Application Support/mac-notes on macOS —
   Electron userData follows the package.json name):
     bookcases/<bcId>/meta.json                         {id, title, createdAt, updatedAt, paletteId, palette[5 hex]}
     bookcases/<bcId>/notebooks/<nbId>/meta.json        {id, title, createdAt, updatedAt, pageOrder,
                                                          cover:{style,color}, paper:{template,pattern},
                                                          kind:'notebook'|'book', pdfFile? (books)}
     bookcases/<bcId>/notebooks/<nbId>/pages/<pageId>.json
     bookcases/<bcId>/notebooks/<nbId>/assets/<file>
   Hierarchy: Library > Bookcase > Notebook > Page.
   All functions are synchronous and throw Errors with clear messages;
   main.js converts those to {error} IPC replies. */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');
const Activity = require('./activity.js');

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

const PAGE_TEMPLATES = ['blank', 'grid', 'line', 'dot', 'cornell', 'timetable', 'todo', 'weekly', 'custom', 'image'];

function validatePageTemplate(template) {
  if (!PAGE_TEMPLATES.includes(template)) {
    throw new Error('Invalid page template (needs ' + PAGE_TEMPLATES.join('|') + '): ' + template);
  }
  return template;
}

/* Notebook pages are always A4 at 96 CSS px/inch (210x297mm):
   794x1123. There is no page-size choice anywhere (round 3). */
const PAGE_W = 794;
const PAGE_H = 1123;

function newPage(id, kind, pdfRef, template) {
  return {
    id, title: '', kind: kind || 'blank',
    width: PAGE_W, height: PAGE_H,
    strokes: [], texts: [], codeBoxes: [], images: [], stickers: [],
    bookmark: null,
    template: template || 'blank',
    pdf: kind === 'pdf' ? (pdfRef || null) : null,
  };
}

/* ---- Custom paper templates ----
   A custom paper spec is a plain object the owner designs in the paper
   picker: {id, name, bg, style:'line'|'grid'|'dot'|'blank', spacing,
   lineColor, marginLeft, marginRight, marginTop, marginBottom}.
   The library of saved specs lives in custom-papers.json; a snapshot of
   the spec is also embedded in notebook paper / page.paperCustom so a
   page keeps its paper even if the saved template is later edited or
   deleted, and so backups restore exactly. */
const CUSTOM_PAPER_STYLES = ['line', 'grid', 'dot', 'blank'];
function clampNum(v, lo, hi, fallback) {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(lo, Math.min(hi, Math.round(n)));
}
function validateCustomPaper(spec) {
  if (!spec || typeof spec !== 'object' || Array.isArray(spec)) {
    throw new Error('Invalid custom paper (needs an object)');
  }
  const hex = (v, fallback, label) => {
    if (v == null) return fallback;
    if (typeof v !== 'string' || !/^#(?:[0-9a-fA-F]{6})$/.test(v)) {
      throw new Error('Invalid custom paper ' + label + ' (needs a #rrggbb color): ' + v);
    }
    return v;
  };
  const style = spec.style == null ? 'line' : spec.style;
  if (!CUSTOM_PAPER_STYLES.includes(style)) {
    throw new Error('Invalid custom paper style (needs line|grid|dot|blank): ' + style);
  }
  return {
    id: typeof spec.id === 'string' && spec.id ? spec.id : null,
    name: (typeof spec.name === 'string' && spec.name.trim() ? spec.name.trim() : 'Custom paper').slice(0, 40),
    bg: hex(spec.bg, '#fffdfb', 'background color'),
    style,
    spacing: clampNum(spec.spacing, 12, 80, 32),
    lineColor: hex(spec.lineColor, '#d696af', 'line color'),
    marginLeft: clampNum(spec.marginLeft, 0, 240, 56),
    marginRight: clampNum(spec.marginRight, 0, 240, 40),
    marginTop: clampNum(spec.marginTop, 0, 240, 48),
    marginBottom: clampNum(spec.marginBottom, 0, 240, 40),
  };
}
/* Read-path version: never throws, returns null for junk. */
function sanitizeCustomPaper(spec) {
  try { return spec ? validateCustomPaper(spec) : null; } catch { return null; }
}

function customPapersFile(baseDir) { return path.join(baseDir, 'custom-papers.json'); }
function listCustomPapers(baseDir) {
  const data = readJson(customPapersFile(baseDir), null);
  const list = data && Array.isArray(data.papers) ? data.papers : [];
  return list.map(sanitizeCustomPaper).filter((x) => x && x.id);
}
function saveCustomPaper(baseDir, spec) {
  const clean = validateCustomPaper(spec);
  const papers = listCustomPapers(baseDir);
  if (clean.id) {
    const i = papers.findIndex((x) => x.id === clean.id);
    if (i === -1) throw new Error('Custom paper not found: ' + clean.id);
    papers[i] = clean;
  } else {
    clean.id = crypto.randomUUID();
    papers.push(clean);
  }
  writeJsonAtomic(customPapersFile(baseDir), { papers });
  return clean;
}
function deleteCustomPaper(baseDir, id) {
  const papers = listCustomPapers(baseDir);
  const next = papers.filter((x) => x.id !== id);
  if (next.length === papers.length) throw new Error('Custom paper not found: ' + id);
  writeJsonAtomic(customPapersFile(baseDir), { papers: next });
  return { ok: true };
}

/* ---- Imported image paper templates ----
   An image paper spec is {id, name, width, height, bg, x, y, w}:
   width/height are the image's original pixels, bg is the paper
   colour left over around the fitted image, and x/y/w is the
   placement on the A4 page (794x1123). Height on the page is
   ALWAYS derived as w * height/width — no stored h anywhere — so
   the original aspect ratio can never be squeezed. Default
   placement fits the whole image inside the page, centred.
   The image bytes live once in paper-templates/<id>.<ext> under
   userData (never in the repo, never duplicated per page); the
   library index is paper-templates/index.json. Notebook paper /
   page.paperImage carry a placement snapshot referencing the id,
   so editing or deleting the library template never moves paper
   already applied. Deleting a template removes it from the picker;
   its file is only removed when no notebook/page references it
   any more, so applied pages keep their paper either way. */
const IMAGE_PAPER_ID_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/;
const IMAGE_PAPER_MAX_DATA_URL = 16 * 1024 * 1024; // chars, ~12MB image
const IMAGE_PAPER_MIMES = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif' };
function clampFloat(v, lo, hi, fallback) {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(lo, Math.min(hi, Math.round(n * 10) / 10));
}
function imagePaperFit(width, height) {
  const scale = Math.min(PAGE_W / width, PAGE_H / height);
  const w = width * scale, h = height * scale;
  return { x: (PAGE_W - w) / 2, y: (PAGE_H - h) / 2, w };
}
function validateImagePaper(spec) {
  if (!spec || typeof spec !== 'object' || Array.isArray(spec)) {
    throw new Error('Invalid image paper (needs an object)');
  }
  if (typeof spec.id !== 'string' || !IMAGE_PAPER_ID_RE.test(spec.id)) {
    throw new Error('Invalid image paper id: ' + spec.id);
  }
  const width = Math.round(Number(spec.width));
  const height = Math.round(Number(spec.height));
  if (!(width > 0) || !(height > 0) || width > 20000 || height > 20000) {
    throw new Error('Invalid image paper size (needs original pixel width/height): ' +
      spec.width + 'x' + spec.height);
  }
  if (spec.bg != null && (typeof spec.bg !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(spec.bg))) {
    throw new Error('Invalid image paper background (needs a #rrggbb color): ' + spec.bg);
  }
  const fit = imagePaperFit(width, height);
  return {
    id: spec.id,
    name: (typeof spec.name === 'string' && spec.name.trim() ? spec.name.trim() : 'Image paper').slice(0, 60),
    width, height,
    bg: spec.bg || '#fffdfb',
    x: clampFloat(spec.x, -PAGE_W * 3, PAGE_W * 2, fit.x),
    y: clampFloat(spec.y, -PAGE_H * 3, PAGE_H * 2, fit.y),
    w: clampFloat(spec.w, 40, PAGE_W * 3, fit.w),
  };
}
function sanitizeImagePaper(spec) {
  try { return spec ? validateImagePaper(spec) : null; } catch { return null; }
}
function imagePapersDir(baseDir) { return path.join(baseDir, 'paper-templates'); }
function imagePapersIndex(baseDir) { return path.join(imagePapersDir(baseDir), 'index.json'); }
function listImagePapers(baseDir) {
  const data = readJson(imagePapersIndex(baseDir), null);
  const list = data && Array.isArray(data.papers) ? data.papers : [];
  return list.map(sanitizeImagePaper).filter(Boolean);
}
function writeImagePapersIndex(baseDir, papers) {
  writeJsonAtomic(imagePapersIndex(baseDir), { papers });
}
function imagePaperFile(baseDir, id) {
  if (typeof id !== 'string' || !IMAGE_PAPER_ID_RE.test(id)) return null;
  const dir = imagePapersDir(baseDir);
  if (!fs.existsSync(dir)) return null;
  const hit = fs.readdirSync(dir).find((n) =>
    n.startsWith(id + '.') && IMAGE_PAPER_MIMES[n.slice(id.length + 1)]);
  return hit ? path.join(dir, hit) : null;
}
/* Import image bytes as a reusable template. input:
   {name, dataUrl, width, height, bg?, x?, y?, w?, id?} — id is
   only for share-file import, which preserves the original id so
   page snapshots keep pointing at it; a fresh import gets a UUID.
   Re-importing an existing id keeps the existing file/spec. */
function importImagePaper(baseDir, input) {
  input = input || {};
  const m = /^data:image\/(png|jpeg|webp|gif);base64,([A-Za-z0-9+/=]+)$/
    .exec(typeof input.dataUrl === 'string' ? input.dataUrl : '');
  if (!m) throw new Error('Invalid image paper data (needs a PNG/JPEG/WebP/GIF image)');
  if (input.dataUrl.length > IMAGE_PAPER_MAX_DATA_URL) {
    throw new Error('That image is too large for a paper template');
  }
  const id = typeof input.id === 'string' && IMAGE_PAPER_ID_RE.test(input.id)
    ? input.id : crypto.randomUUID();
  const existing = listImagePapers(baseDir).find((x) => x.id === id);
  if (existing && imagePaperFile(baseDir, id)) return existing;
  const spec = validateImagePaper({ ...input, id });
  const ext = m[1] === 'jpeg' ? 'jpg' : m[1];
  fs.mkdirSync(imagePapersDir(baseDir), { recursive: true });
  // Drop any stale file for this id (different ext) before writing.
  const stale = imagePaperFile(baseDir, id);
  if (stale) fs.rmSync(stale, { force: true });
  fs.writeFileSync(path.join(imagePapersDir(baseDir), id + '.' + ext),
    Buffer.from(m[2], 'base64'));
  const papers = listImagePapers(baseDir).filter((x) => x.id !== id);
  papers.push(spec);
  writeImagePapersIndex(baseDir, papers);
  return spec;
}
/* Edit a saved template's name/bg/default placement. Pages already
   using it keep their own snapshot, exactly like custom papers. */
function updateImagePaper(baseDir, spec) {
  const clean = validateImagePaper(spec);
  const papers = listImagePapers(baseDir);
  const i = papers.findIndex((x) => x.id === clean.id);
  if (i === -1) throw new Error('Image paper not found: ' + clean.id);
  // Original pixels never change on edit.
  clean.width = papers[i].width; clean.height = papers[i].height;
  papers[i] = clean;
  writeImagePapersIndex(baseDir, papers);
  return clean;
}
/* True when any notebook default or page snapshot references id. */
function imagePaperReferenced(baseDir, id) {
  const root = path.join(baseDir, 'bookcases');
  if (!fs.existsSync(root)) return false;
  for (const bc of fs.readdirSync(root)) {
    const nbRoot = path.join(root, bc, 'notebooks');
    if (!fs.existsSync(nbRoot)) continue;
    for (const nb of fs.readdirSync(nbRoot)) {
      const meta = readJson(path.join(nbRoot, nb, 'meta.json'), null);
      if (meta && meta.paper && meta.paper.image && meta.paper.image.id === id) return true;
      const pagesDir = path.join(nbRoot, nb, 'pages');
      if (!fs.existsSync(pagesDir)) continue;
      // Current pages plus version-history snapshots, so restoring
      // an old version never loses its paper either.
      const stack = [pagesDir];
      while (stack.length) {
        const dir = stack.pop();
        for (const name of fs.readdirSync(dir)) {
          const full = path.join(dir, name);
          if (fs.statSync(full).isDirectory()) { stack.push(full); continue; }
          if (!name.endsWith('.json')) continue;
          const page = readJson(full, null);
          if (page && page.paperImage && page.paperImage.id === id) return true;
        }
      }
    }
  }
  return false;
}
function deleteImagePaper(baseDir, id) {
  const papers = listImagePapers(baseDir);
  const next = papers.filter((x) => x.id !== id);
  if (next.length === papers.length) throw new Error('Image paper not found: ' + id);
  writeImagePapersIndex(baseDir, next);
  // Applied pages keep their paper: the file goes only when the
  // last reference is gone (checked again on every delete).
  const keptForPages = imagePaperReferenced(baseDir, id);
  if (!keptForPages) {
    const file = imagePaperFile(baseDir, id);
    if (file) fs.rmSync(file, { force: true });
  }
  return { ok: true, keptForPages };
}
function getImagePaperData(baseDir, id) {
  const file = imagePaperFile(baseDir, id);
  if (!file) throw new Error('Image paper not found: ' + id);
  const ext = path.extname(file).slice(1);
  return 'data:' + IMAGE_PAPER_MIMES[ext] + ';base64,' +
    fs.readFileSync(file).toString('base64');
}

/* Fill round-2 page fields on read (old page JSON lacks them) without
   stripping any unknown fields the frontend stored. Width/height are
   forced to A4: pages have no size choice, so a legacy/corrupt page (or
   a savePage payload) carrying other dims is normalised, never kept. */
function normalizePage(page, notebookMeta) {
  const fallbackTemplate = notebookMeta && notebookMeta.paper ? notebookMeta.paper.template : 'blank';
  return {
    ...page,
    width: PAGE_W, height: PAGE_H,
    stickers: Array.isArray(page.stickers) ? page.stickers : [],
    codeBoxes: Array.isArray(page.codeBoxes) ? page.codeBoxes : [],
    bookmark: typeof page.bookmark === 'string' ? page.bookmark : null,
    template: PAGE_TEMPLATES.includes(page.template) ? page.template : fallbackTemplate,
    paperCustom: sanitizeCustomPaper(page.paperCustom),
    paperImage: sanitizeImagePaper(page.paperImage) ||
      (page.template === 'image' && notebookMeta && notebookMeta.paper
        ? sanitizeImagePaper(notebookMeta.paper.image) : null),
  };
}

/* ---- Round-2 metadata defaults + validation ----
   Old meta.json files lack these fields; the normalize* helpers fill
   defaults on every read so old data loads unchanged (and the defaults
   get persisted the next time that meta is touched). */
const DEFAULT_PALETTE_ID = 'space-cadet';
const DEFAULT_PALETTE = ['#102B53', '#50698D', '#CEB5D4', '#4E7AB1', '#7D9FC0'];
const DEFAULT_COVER = { style: 'classic', color: '#CEB5D4' };
const PAPER_TEMPLATES = ['grid', 'line', 'dot', 'blank', 'cornell', 'timetable', 'todo', 'weekly', 'custom', 'image'];
const DEFAULT_PAPER = { template: 'blank', pattern: null };
const HEX_RE = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;

function isValidPalette(palette) {
  return Array.isArray(palette) && palette.length > 0 &&
    palette.every((c) => typeof c === 'string' && HEX_RE.test(c));
}

function validatePalette(palette) {
  if (!isValidPalette(palette)) throw new Error('Invalid palette (needs an array of hex colors, e.g. ["#102B53", ...])');
  return [...palette];
}

function validatePaletteId(paletteId) {
  if (typeof paletteId !== 'string' || !paletteId.trim()) throw new Error('Invalid paletteId: ' + paletteId);
  return paletteId;
}

/* Merge a (possibly partial) cover over `base`; throws on bad types. */
function validateCover(cover, base) {
  if (cover == null) return { ...(base || DEFAULT_COVER) };
  if (typeof cover !== 'object' || Array.isArray(cover)) throw new Error('Invalid cover (needs {style, color})');
  const out = { ...(base || DEFAULT_COVER) };
  if (cover.style != null) {
    if (typeof cover.style !== 'string' || !cover.style.trim()) throw new Error('Invalid cover style: ' + cover.style);
    out.style = cover.style;
  }
  if (cover.color != null) {
    if (typeof cover.color !== 'string' || !HEX_RE.test(cover.color)) throw new Error('Invalid cover color (needs a hex color): ' + cover.color);
    out.color = cover.color;
  }
  return out;
}

/* Merge a (possibly partial) paper over `base`; pattern may be set to
   null explicitly to clear the decorative motif. */
function validatePaper(paper, base) {
  if (paper == null) return { ...(base || DEFAULT_PAPER) };
  if (typeof paper !== 'object' || Array.isArray(paper)) throw new Error('Invalid paper (needs {template, pattern})');
  const out = { ...(base || DEFAULT_PAPER) };
  if (paper.template != null) {
    if (!PAPER_TEMPLATES.includes(paper.template)) {
      throw new Error('Invalid paper template (needs ' + PAPER_TEMPLATES.join('|') + '): ' + paper.template);
    }
    out.template = paper.template;
  }
  if ('custom' in paper) {
    out.custom = paper.custom == null ? null : validateCustomPaper(paper.custom);
  }
  if (out.template === 'custom' && !out.custom) {
    throw new Error('Invalid paper (template "custom" needs a custom paper spec)');
  }
  if (out.template !== 'custom') out.custom = null;
  if ('image' in paper) {
    out.image = paper.image == null ? null : validateImagePaper(paper.image);
  }
  if (out.template === 'image' && !out.image) {
    throw new Error('Invalid paper (template "image" needs an image paper spec)');
  }
  if (out.template !== 'image') out.image = null;
  if ('pattern' in paper) {
    if (paper.pattern !== null && typeof paper.pattern !== 'string') {
      throw new Error('Invalid paper pattern (needs a string or null): ' + paper.pattern);
    }
    out.pattern = paper.pattern;
  }
  return out;
}

function normalizeBookcaseMeta(meta) {
  return {
    ...meta,
    paletteId: typeof meta.paletteId === 'string' && meta.paletteId ? meta.paletteId : DEFAULT_PALETTE_ID,
    palette: isValidPalette(meta.palette) ? [...meta.palette] : [...DEFAULT_PALETTE],
  };
}

function normalizeNotebookMeta(meta) {
  const cover = meta.cover && typeof meta.cover === 'object' ? meta.cover : {};
  const paper = meta.paper && typeof meta.paper === 'object' ? meta.paper : {};
  return {
    ...meta,
    cover: {
      style: typeof cover.style === 'string' && cover.style ? cover.style : DEFAULT_COVER.style,
      color: typeof cover.color === 'string' && HEX_RE.test(cover.color) ? cover.color : DEFAULT_COVER.color,
    },
    paper: {
      template: PAPER_TEMPLATES.includes(paper.template) &&
        (paper.template !== 'custom' || sanitizeCustomPaper(paper.custom)) &&
        (paper.template !== 'image' || sanitizeImagePaper(paper.image))
        ? paper.template : DEFAULT_PAPER.template,
      pattern: typeof paper.pattern === 'string' ? paper.pattern : null,
      custom: paper.template === 'custom' ? sanitizeCustomPaper(paper.custom) : null,
      image: paper.template === 'image' ? sanitizeImagePaper(paper.image) : null,
    },
    kind: meta.kind === 'book' ? 'book' : 'notebook',
    lock: meta.lock && typeof meta.lock.salt === 'string' && typeof meta.lock.hash === 'string'
      ? { salt: meta.lock.salt, hash: meta.lock.hash } : null,
  };
}

/* Meta as returned to the renderer: lock salt/hash never leave the main
   process; the renderer only sees locked:boolean. */
function publicNotebookMeta(meta) {
  const { lock, ...rest } = normalizeNotebookMeta(meta);
  return { ...rest, locked: !!lock };
}

/* Notebooks unlocked in this app session. Main-process memory only —
   restarting the app re-locks everything. This is a privacy lock,
   not encryption: page files on disk stay plain JSON. */
const unlockedNotebooks = new Set();
function unlockKey(bcId, nbId) { return bcId + '/' + nbId; }
function isUnlocked(bcId, nbId, meta) {
  return !meta.lock || unlockedNotebooks.has(unlockKey(bcId, nbId));
}
function requireUnlocked(bcId, nbId, meta) {
  if (!isUnlocked(bcId, nbId, meta)) throw new Error('Notebook is locked');
}

function requireBookcase(baseDir, bcId) {
  const meta = readJson(bcMetaPath(baseDir, bcId), null);
  if (!meta || !meta.id) throw new Error('Bookcase not found: ' + bcId);
  return normalizeBookcaseMeta(meta);
}

function requireNotebook(baseDir, bcId, nbId) {
  requireBookcase(baseDir, bcId);
  const meta = readJson(nbMetaPath(baseDir, bcId, nbId), null);
  if (!meta || !meta.id) throw new Error('Notebook not found: ' + nbId);
  return normalizeNotebookMeta(meta);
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
    const norm = normalizeBookcaseMeta(meta);
    out.push({ id: meta.id, title: meta.title, updatedAt: meta.updatedAt, notebookCount: count, paletteId: norm.paletteId, palette: norm.palette });
  }
  out.sort((a, b) => String(a.updatedAt || '').localeCompare(String(b.updatedAt || '')));
  return out;
}

function createBookcase(baseDir, title, opts) {
  opts = opts || {};
  const paletteId = opts.paletteId != null ? validatePaletteId(opts.paletteId) : DEFAULT_PALETTE_ID;
  const palette = opts.palette != null ? validatePalette(opts.palette) : [...DEFAULT_PALETTE];
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const meta = { id, title: (title || '').trim() || 'New bookcase', createdAt: now, updatedAt: now, paletteId, palette };
  fs.mkdirSync(path.join(bcDir(baseDir, id), 'notebooks'), { recursive: true });
  writeJsonAtomic(bcMetaPath(baseDir, id), meta);
  return meta;
}

function setBookcasePalette(baseDir, bcId, paletteId, palette) {
  const meta = requireBookcase(baseDir, bcId);
  meta.paletteId = validatePaletteId(paletteId);
  meta.palette = validatePalette(palette);
  return touchMeta(bcMetaPath(baseDir, bcId), meta);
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
    const norm = normalizeNotebookMeta(meta);
    out.push({
      id: meta.id, title: meta.title, updatedAt: meta.updatedAt,
      pageCount: (meta.pageOrder || []).length,
      cover: norm.cover, paper: norm.paper, kind: norm.kind,
      pdfFile: meta.pdfFile || null, locked: !!norm.lock,
    });
  }
  out.sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
  return out;
}

function createNotebook(baseDir, bcId, title, opts) {
  requireBookcase(baseDir, bcId);
  opts = opts || {};
  const cover = validateCover(opts.cover);
  const paper = validatePaper(opts.paper);
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const meta = {
    id, title: (title || '').trim() || 'New notebook', createdAt: now, updatedAt: now,
    pageOrder: [], cover, paper, kind: 'notebook', lock: null,
  };
  fs.mkdirSync(path.join(nbDir(baseDir, bcId, id), 'pages'), { recursive: true });
  fs.mkdirSync(path.join(nbDir(baseDir, bcId, id), 'assets'), { recursive: true });
  writeJsonAtomic(nbMetaPath(baseDir, bcId, id), meta);
  const page = addPage(baseDir, bcId, id, 'blank', null);
  return { ...publicNotebookMeta(meta), pageOrder: [page.id] };
}

function setNotebookCover(baseDir, bcId, nbId, cover) {
  const meta = requireNotebook(baseDir, bcId, nbId);
  meta.cover = validateCover(cover, meta.cover);
  return publicNotebookMeta(touchMeta(nbMetaPath(baseDir, bcId, nbId), meta));
}

function setNotebookPaper(baseDir, bcId, nbId, paper) {
  const meta = requireNotebook(baseDir, bcId, nbId);
  meta.paper = validatePaper(paper, meta.paper);
  return publicNotebookMeta(touchMeta(nbMetaPath(baseDir, bcId, nbId), meta));
}

/* Import a PDF as a Book: a notebook with kind:'book', the PDF bytes in
   assets/book.pdf, and no pages yet — the frontend creates pdf pages
   (addPage kind 'pdf') on first open. */
function importPdfBook(baseDir, bcId, title, dataBase64) {
  requireBookcase(baseDir, bcId);
  if (typeof dataBase64 !== 'string' || !dataBase64) throw new Error('Invalid PDF data (needs base64)');
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const meta = {
    id, title: (title || '').trim() || 'New book', createdAt: now, updatedAt: now,
    pageOrder: [], cover: { ...DEFAULT_COVER }, paper: { ...DEFAULT_PAPER },
    kind: 'book', pdfFile: 'assets/book.pdf', lock: null,
  };
  fs.mkdirSync(path.join(nbDir(baseDir, bcId, id), 'pages'), { recursive: true });
  fs.mkdirSync(path.join(nbDir(baseDir, bcId, id), 'assets'), { recursive: true });
  fs.writeFileSync(path.join(nbDir(baseDir, bcId, id), 'assets', 'book.pdf'), Buffer.from(dataBase64, 'base64'));
  writeJsonAtomic(nbMetaPath(baseDir, bcId, id), meta);
  return publicNotebookMeta(meta);
}

function getBookPdf(baseDir, bcId, nbId) {
  const meta = requireNotebook(baseDir, bcId, nbId);
  requireUnlocked(bcId, nbId, meta);
  if (!meta.pdfFile) throw new Error('Notebook is not a PDF book: ' + nbId);
  const rel = String(meta.pdfFile).replace(/^assets\//, '');
  if (!rel || rel.includes('..') || path.isAbsolute(rel)) throw new Error('Invalid PDF path: ' + meta.pdfFile);
  const file = path.join(nbDir(baseDir, bcId, nbId), 'assets', rel);
  if (!fs.existsSync(file)) throw new Error('PDF file not found: ' + meta.pdfFile);
  return { name: path.basename(rel), dataBase64: fs.readFileSync(file).toString('base64') };
}

function renameNotebook(baseDir, bcId, id, title) {
  const meta = requireNotebook(baseDir, bcId, id);
  meta.title = (title || '').trim() || meta.title;
  return publicNotebookMeta(touchMeta(nbMetaPath(baseDir, bcId, id), meta));
}

function deleteNotebook(baseDir, bcId, id) {
  requireNotebook(baseDir, bcId, id);
  unlockedNotebooks.delete(unlockKey(bcId, id));
  fs.rmSync(nbDir(baseDir, bcId, id), { recursive: true, force: true });
  return { ok: true };
}

function getNotebook(baseDir, bcId, id) {
  const meta = requireNotebook(baseDir, bcId, id);
  requireUnlocked(bcId, id, meta);
  const pages = [];
  for (const pid of meta.pageOrder || []) {
    const p = readJson(pagePath(baseDir, bcId, id, pid), null);
    if (p) pages.push(normalizePage(p, meta));
  }
  return { meta: publicNotebookMeta(meta), pages };
}

/* ---- Notebook password lock (privacy lock, NOT encryption) ---- */

function setNotebookPassword(baseDir, bcId, nbId, password) {
  const meta = requireNotebook(baseDir, bcId, nbId);
  requireUnlocked(bcId, nbId, meta); // changing/removing needs current unlock
  if (password == null) {
    meta.lock = null;
    unlockedNotebooks.delete(unlockKey(bcId, nbId));
  } else {
    if (typeof password !== 'string' || !password) throw new Error('Invalid password');
    const salt = crypto.randomBytes(16).toString('hex');
    const hash = crypto.scryptSync(password, salt, 64).toString('hex');
    meta.lock = { salt, hash };
    unlockedNotebooks.add(unlockKey(bcId, nbId)); // setter stays unlocked this session
  }
  touchMeta(nbMetaPath(baseDir, bcId, nbId), meta);
  return { ok: true, locked: !!meta.lock };
}

function unlockNotebook(baseDir, bcId, nbId, password) {
  const meta = requireNotebook(baseDir, bcId, nbId);
  if (!meta.lock) return true;
  if (typeof password !== 'string' || !password) return false;
  const hash = crypto.scryptSync(password, meta.lock.salt, 64);
  const expected = Buffer.from(meta.lock.hash, 'hex');
  const ok = hash.length === expected.length && crypto.timingSafeEqual(hash, expected);
  if (ok) unlockedNotebooks.add(unlockKey(bcId, nbId));
  return ok;
}

/* Extra beyond contract: re-lock within the session (e.g. a lock button). */
function lockNotebook(baseDir, bcId, nbId) {
  const meta = requireNotebook(baseDir, bcId, nbId);
  unlockedNotebooks.delete(unlockKey(bcId, nbId));
  return { ok: true, locked: !!meta.lock };
}

/* ---------------- Pages ---------------- */

/* ---- Page version history: pages/.history/<pageId>/<yyyy-mm-dd>.json,
   one snapshot per day (same-day overwrite), newest 30 kept. ---- */
function todayStr(d) {
  d = d || new Date();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return d.getFullYear() + '-' + mm + '-' + dd;
}

function historyDir(baseDir, bcId, nbId, pageId) {
  return path.join(nbDir(baseDir, bcId, nbId), 'pages', '.history', pageId);
}

function snapshotPage(baseDir, bcId, nbId, pageId) {
  const current = readJson(pagePath(baseDir, bcId, nbId, pageId), null);
  if (!current) return;
  const dir = historyDir(baseDir, bcId, nbId, pageId);
  writeJsonAtomic(path.join(dir, todayStr() + '.json'), current);
  const files = fs.readdirSync(dir)
    .filter((n) => /^\d{4}-\d{2}-\d{2}\.json$/.test(n))
    .sort().reverse(); // newest first
  for (const stale of files.slice(30)) fs.rmSync(path.join(dir, stale), { force: true });
}

function listPageVersions(baseDir, bcId, nbId, pageId) {
  requireNotebook(baseDir, bcId, nbId);
  const dir = historyDir(baseDir, bcId, nbId, pageId);
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir)
    .filter((n) => /^\d{4}-\d{2}-\d{2}\.json$/.test(n))
    .map((n) => ({ date: n.slice(0, 10) }))
    .sort((a, b) => b.date.localeCompare(a.date));
}

function restorePageVersion(baseDir, bcId, nbId, pageId, date) {
  const meta = requireNotebook(baseDir, bcId, nbId);
  requireUnlocked(bcId, nbId, meta);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date || ''))) throw new Error('Invalid version date: ' + date);
  const snapshot = readJson(path.join(historyDir(baseDir, bcId, nbId, pageId), date + '.json'), null);
  if (!snapshot) throw new Error('No version dated ' + date + ' for page ' + pageId);
  snapshotPage(baseDir, bcId, nbId, pageId); // current becomes today's snapshot (undo path)
  const restored = normalizePage({ ...snapshot, id: pageId }, meta);
  writeJsonAtomic(pagePath(baseDir, bcId, nbId, pageId), restored);
  if (!(meta.pageOrder || []).includes(pageId)) {
    meta.pageOrder = [...(meta.pageOrder || []), pageId];
  }
  touchMeta(nbMetaPath(baseDir, bcId, nbId), meta);
  return restored;
}

function savePage(baseDir, bcId, notebookId, page) {
  if (!page || !page.id) throw new Error('Page has no id');
  const meta = requireNotebook(baseDir, bcId, notebookId);
  requireUnlocked(bcId, notebookId, meta);
  if (page.template != null) validatePageTemplate(page.template);
  if (page.bookmark != null && (typeof page.bookmark !== 'string' || !HEX_RE.test(page.bookmark))) {
    throw new Error('Invalid bookmark color (needs a hex color or null): ' + page.bookmark);
  }
  if (page.stickers != null && !Array.isArray(page.stickers)) throw new Error('Invalid stickers (needs an array)');
  if (page.paperCustom != null) validateCustomPaper(page.paperCustom);
  if (page.paperImage != null) validateImagePaper(page.paperImage);
  /* Whole page object is written as-is (no field whitelist): stickers,
     bookmark, template and any unknown fields round-trip. Missing
     round-2 fields get defaults. */
  const clean = normalizePage(page, meta);
  clean.updatedAt = new Date().toISOString(); // page-edit day for study stats
  snapshotPage(baseDir, bcId, notebookId, page.id); // version history, before overwrite
  writeJsonAtomic(pagePath(baseDir, bcId, notebookId, page.id), clean);
  try { Activity.recordPageEdit(baseDir, bcId, notebookId, page.id); } catch { /* stats never block a save */ }
  if (!(meta.pageOrder || []).includes(page.id)) {
    meta.pageOrder = [...(meta.pageOrder || []), page.id];
  }
  touchMeta(nbMetaPath(baseDir, bcId, notebookId), meta);
  return { ok: true };
}

function createPageAt(baseDir, bcId, notebookId, index, kind, pdfRef, opts) {
  const meta = requireNotebook(baseDir, bcId, notebookId);
  requireUnlocked(bcId, notebookId, meta);
  opts = opts || {};
  const template = opts.template != null
    ? validatePageTemplate(opts.template)
    : (meta.paper ? meta.paper.template : 'blank');
  const page = newPage(crypto.randomUUID(), kind, pdfRef, template);
  if (template === 'custom') {
    page.paperCustom = sanitizeCustomPaper(
      opts.custom || (meta.paper && meta.paper.custom));
  }
  if (template === 'image') {
    page.paperImage = sanitizeImagePaper(
      opts.image || (meta.paper && meta.paper.image));
  }
  writeJsonAtomic(pagePath(baseDir, bcId, notebookId, page.id), page);
  const order = [...(meta.pageOrder || [])];
  const idx = index == null ? order.length
    : Math.max(0, Math.min(Math.trunc(Number(index)) || 0, order.length));
  order.splice(idx, 0, page.id);
  meta.pageOrder = order;
  touchMeta(nbMetaPath(baseDir, bcId, notebookId), meta);
  return page;
}

function addPage(baseDir, bcId, notebookId, kind, pdfRef, opts) {
  return createPageAt(baseDir, bcId, notebookId, null, kind, pdfRef, opts);
}

function insertPage(baseDir, bcId, nbId, index, kind, pdfRef, opts) {
  return createPageAt(baseDir, bcId, nbId, index, kind, pdfRef, opts);
}

function requirePage(baseDir, bcId, nbId, pageId) {
  const meta = requireNotebook(baseDir, bcId, nbId);
  requireUnlocked(bcId, nbId, meta);
  const page = readJson(pagePath(baseDir, bcId, nbId, pageId), null);
  if (!page) throw new Error('Page not found: ' + pageId);
  return { meta, page: normalizePage(page, meta) };
}

function setPageBookmark(baseDir, bcId, nbId, pageId, color) {
  if (color != null && (typeof color !== 'string' || !HEX_RE.test(color))) {
    throw new Error('Invalid bookmark color (needs a hex color or null): ' + color);
  }
  const { meta, page } = requirePage(baseDir, bcId, nbId, pageId);
  page.bookmark = color == null ? null : color;
  writeJsonAtomic(pagePath(baseDir, bcId, nbId, pageId), page);
  touchMeta(nbMetaPath(baseDir, bcId, nbId), meta);
  return page;
}

function setPageTemplate(baseDir, bcId, nbId, pageId, template, custom, image) {
  validatePageTemplate(template);
  const { meta, page } = requirePage(baseDir, bcId, nbId, pageId);
  page.template = template;
  page.paperCustom = template === 'custom'
    ? validateCustomPaper(custom || page.paperCustom || (meta.paper && meta.paper.custom))
    : null;
  page.paperImage = template === 'image'
    ? validateImagePaper(image || page.paperImage || (meta.paper && meta.paper.image))
    : null;
  writeJsonAtomic(pagePath(baseDir, bcId, nbId, pageId), page);
  touchMeta(nbMetaPath(baseDir, bcId, nbId), meta);
  return page;
}

/* Apply a paper at one of three scopes (Issue 9):
   'page'  — only pageId changes; notebook default untouched.
   'new'   — notebook default only: pages created from now on get
             it, existing pages keep theirs.
   'whole' — every existing (non-PDF) page AND the notebook
             default, so new pages match too.
   paper is a full {template, pattern, custom, image} spec. */
function applyPaperScope(baseDir, bcId, nbId, paper, scope, pageId) {
  if (!['page', 'new', 'whole'].includes(scope)) {
    throw new Error('Invalid paper scope (needs page|new|whole): ' + scope);
  }
  const meta = requireNotebook(baseDir, bcId, nbId);
  requireUnlocked(bcId, nbId, meta);
  const clean = validatePaper(paper, meta.paper);
  const applyToPage = (page) => {
    page.template = clean.template;
    page.paperCustom = clean.template === 'custom' ? clean.custom : null;
    page.paperImage = clean.template === 'image' ? clean.image : null;
    writeJsonAtomic(pagePath(baseDir, bcId, nbId, page.id), page);
  };
  let changed = 0;
  if (scope === 'page') {
    if (!pageId) throw new Error('Applying paper to one page needs a page id');
    const { page } = requirePage(baseDir, bcId, nbId, pageId);
    applyToPage(page);
    changed = 1;
  } else {
    meta.paper = clean;
    if (scope === 'whole') {
      for (const pid of meta.pageOrder || []) {
        const raw = readJson(pagePath(baseDir, bcId, nbId, pid), null);
        if (!raw || raw.kind === 'pdf') continue; // PDF pages keep their PDF
        applyToPage(normalizePage(raw, meta));
        changed++;
      }
    }
  }
  touchMeta(nbMetaPath(baseDir, bcId, nbId), meta);
  return { ok: true, scope, changed, meta: publicNotebookMeta(meta) };
}

function deletePage(baseDir, bcId, notebookId, pageId) {
  const meta = requireNotebook(baseDir, bcId, notebookId);
  requireUnlocked(bcId, notebookId, meta);
  if ((meta.pageOrder || []).length <= 1) throw new Error('Can’t delete the last page');
  fs.rmSync(pagePath(baseDir, bcId, notebookId, pageId), { force: true });
  fs.rmSync(historyDir(baseDir, bcId, notebookId, pageId), { recursive: true, force: true });
  meta.pageOrder = (meta.pageOrder || []).filter((x) => x !== pageId);
  touchMeta(nbMetaPath(baseDir, bcId, notebookId), meta);
  return { ok: true };
}

function movePage(baseDir, bcId, notebookId, pageId, newIndex) {
  const meta = requireNotebook(baseDir, bcId, notebookId);
  requireUnlocked(bcId, notebookId, meta);
  const order = [...(meta.pageOrder || [])];
  const old = order.indexOf(pageId);
  if (old === -1) throw new Error('Page not found: ' + pageId);
  order.splice(old, 1);
  const idx = Math.max(0, Math.min(newIndex | 0, order.length));
  order.splice(idx, 0, pageId);
  meta.pageOrder = order;
  touchMeta(nbMetaPath(baseDir, bcId, notebookId), meta);
  return publicNotebookMeta(meta);
}

/* ---------------- Search ---------------- */

/* Fold for matching: lowercase + strip diacritics (d-with-stroke
   -> d), so a no-diacritics query ("de quy") finds recognized
   Vietnamese handwriting and vice versa. `map` sends each folded
   character back to its index in the original text, for snippets. */
function foldSearchText(text) {
  const src = String(text || '');
  let folded = '';
  const map = [];
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    const f = (ch === '\u0111' || ch === '\u0110')
      ? 'd'
      : ch.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    for (const c of f) { folded += c; map.push(i); }
  }
  return { folded, map };
}
function searchIncludes(text, q) {
  return foldSearchText(text).folded.includes(q);
}

/* Snippet with match context: whitespace collapsed, ~120 chars centred
   on the first hit, ellipses where trimmed. `q` is already folded. */
function searchSnippet(text, q) {
  const flat = String(text || '').replace(/\s+/g, ' ').trim();
  if (flat.length <= 120) return flat;
  const { folded, map } = foldSearchText(flat);
  const hit = folded.indexOf(q);
  const at = hit === -1 ? -1 : map[hit];
  const from = Math.max(0, (at === -1 ? 0 : at) - 40);
  return (from > 0 ? '…' : '') + flat.slice(from, from + 120) +
    (from + 120 < flat.length ? '…' : '');
}

/* Case- and diacritic-insensitive substring search over bookcase
   titles, notebook titles, page text-box contents, and recognized
   handwriting (page.aiText, saved by the AI recognize tool). One
   result per matching title, per page with a matching text box, and
   per page with matching handwriting; capped at 100. Locked
   notebooks only contribute their title, never page content. */
function searchLibrary(baseDir, query) {
  const q = foldSearchText(String(query == null ? '' : query).trim()).folded;
  if (!q) return [];
  const out = [];
  for (const bc of listBookcases(baseDir)) {
    if (out.length >= 100) break;
    if (searchIncludes(bc.title || '', q)) {
      out.push({ bcId: bc.id, bcTitle: bc.title, nbId: null, nbTitle: null, pageId: null, match: 'bookcase', snippet: bc.title });
    }
    let notebooks;
    try { notebooks = listNotebooks(baseDir, bc.id); } catch { continue; }
    for (const nb of notebooks) {
      if (out.length >= 100) break;
      if (searchIncludes(nb.title || '', q)) {
        out.push({ bcId: bc.id, bcTitle: bc.title, nbId: nb.id, nbTitle: nb.title, pageId: null, match: 'notebook', snippet: nb.title });
        if (out.length >= 100) break;
      }
      const rawMeta = readJson(nbMetaPath(baseDir, bc.id, nb.id), null);
      const meta = rawMeta ? normalizeNotebookMeta(rawMeta) : null;
      if (meta && !isUnlocked(bc.id, nb.id, meta)) continue; // locked: no text leaks
      const order = (meta && meta.pageOrder) || [];
      for (let pageIdx = 0; pageIdx < order.length; pageIdx++) {
        if (out.length >= 100) break;
        const pid = order[pageIdx];
        const page = readJson(pagePath(baseDir, bc.id, nb.id, pid), null);
        if (!page) continue;
        if (Array.isArray(page.texts)) {
          for (const t of page.texts) {
            const text = String((t && t.text) || '');
            if (!searchIncludes(text, q)) continue;
            out.push({
              bcId: bc.id, bcTitle: bc.title, nbId: nb.id, nbTitle: nb.title,
              pageId: pid, pageNumber: pageIdx + 1, match: 'text',
              snippet: searchSnippet(text, q),
            });
            break; // one text result per page
          }
        }
        const aiText = typeof page.aiText === 'string' ? page.aiText : '';
        if (aiText && searchIncludes(aiText, q) && out.length < 100) {
          out.push({
            bcId: bc.id, bcTitle: bc.title, nbId: nb.id, nbTitle: nb.title,
            pageId: pid, pageNumber: pageIdx + 1, match: 'handwriting',
            snippet: searchSnippet(aiText, q),
          });
        }
      }
    }
  }
  return out.slice(0, 100);
}

/* ---------------- Assets ---------------- */

function saveAsset(baseDir, bcId, notebookId, name, dataBase64) {
  requireUnlocked(bcId, notebookId, requireNotebook(baseDir, bcId, notebookId));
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
  requireUnlocked(bcId, notebookId, requireNotebook(baseDir, bcId, notebookId));
  const rel = String(relPath || '').replace(/^assets\//, '');
  if (!rel || rel.includes('..') || path.isAbsolute(rel)) throw new Error('Invalid asset path: ' + relPath);
  const file = path.join(nbDir(baseDir, bcId, notebookId), 'assets', rel);
  if (!fs.existsSync(file)) throw new Error('Asset not found: ' + relPath);
  return fs.readFileSync(file).toString('base64');
}

/* ---------------- Settings + library backup ---------------- */

function settingsFile(baseDir) { return path.join(baseDir, 'settings.json'); }

/* Local profile (Create Profile): { name, avatarDataUrl|null, accent }
   kept in settings.json, so it travels with library backups and needs
   no new IPC. The renderer downscales avatars to 256px before saving;
   the size cap here keeps settings.json small even if a caller skips
   that step. sanitizeProfile returns null for anything unusable
   (no/blank name); saveSettings is stricter and throws on bad input
   so the UI can show why a save was refused. */
const PROFILE_DEFAULT_ACCENT = '#C65D7B';
const PROFILE_AVATAR_MAX_CHARS = 700000; // ~512KB of base64
const PROFILE_AVATAR_RE = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;

function sanitizeProfile(profile) {
  if (!profile || typeof profile !== 'object' || Array.isArray(profile)) return null;
  const name = typeof profile.name === 'string' ? profile.name.trim().slice(0, 60) : '';
  if (!name) return null;
  const accent = typeof profile.accent === 'string' && /^#[0-9a-f]{6}$/i.test(profile.accent)
    ? profile.accent : PROFILE_DEFAULT_ACCENT;
  const avatarDataUrl = typeof profile.avatarDataUrl === 'string' &&
    profile.avatarDataUrl.length <= PROFILE_AVATAR_MAX_CHARS &&
    PROFILE_AVATAR_RE.test(profile.avatarDataUrl)
    ? profile.avatarDataUrl : null;
  return { name, avatarDataUrl, accent };
}

/* Focus-music player settings: the owner's pasted music links
   (YouTube / direct audio; the downloaded files live in
   <userData>/music-user, keyed by source id), the volume and
   the last selected track. Sanitized on every read/write so a hand-
   edited settings.json can never break the player: at most 100
   sources, http(s) URLs only, volume clamped to 0..1. */
function sanitizeMusic(raw) {
  const music = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const sources = [];
  if (Array.isArray(music.sources)) {
    for (const s of music.sources.slice(0, 100)) {
      if (!s || typeof s !== 'object') continue;
      const duration = typeof s.duration === 'number' && Number.isFinite(s.duration) && s.duration > 0
        ? Math.round(s.duration) : null;
      // Imported files: no URL — the copy lives in music-user,
      // keyed by a safe-slug id (see main/user-music.js importFiles).
      if (s.kind === 'imported') {
        if (typeof s.id !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/.test(s.id)) continue;
        sources.push({
          id: s.id,
          title: typeof s.title === 'string' ? s.title.trim().slice(0, 200) : '',
          url: '',
          kind: 'imported',
          duration,
        });
        continue;
      }
      const url = typeof s.url === 'string' ? s.url.trim().slice(0, 2048) : '';
      if (!/^https?:\/\//i.test(url)) continue;
      sources.push({
        id: typeof s.id === 'string' && s.id ? s.id.slice(0, 80) : 'src-' + (sources.length + 1),
        title: typeof s.title === 'string' ? s.title.trim().slice(0, 200) : '',
        url,
        duration,
        // YouTube channel for tracks saved from search (display only).
        channel: typeof s.channel === 'string' ? s.channel.trim().slice(0, 200) : '',
      });
    }
  }
  const volume = typeof music.volume === 'number' && Number.isFinite(music.volume)
    ? Math.min(1, Math.max(0, music.volume)) : 0.8;
  // lastTrackId names a source id; the renderer falls back to the
  // first track when it no longer exists (e.g. an old bundled id).
  const lastTrackId = typeof music.lastTrackId === 'string' && music.lastTrackId
    ? music.lastTrackId.slice(0, 80) : null;
  const loop = ['off', 'all', 'one'].includes(music.loop) ? music.loop : 'off';
  return { sources, volume, lastTrackId, loop, shuffle: !!music.shuffle };
}

/* Deco 640 shortcuts: the renderer owns an ordered array of
   {key, action} slots (8 hardware keys) and saves that array.
   Storage used to require an object here, so every Settings save
   from the UI threw and fell into the "session only" toast, and
   getSettings dropped arrays on read. Canonical form is now the
   renderer's array, sanitized; a legacy object form ({combo:
   action} or {0: {key, action}}) is migrated on read/write. */
function sanitizeShortcuts(raw) {
  let entries = [];
  if (Array.isArray(raw)) entries = raw;
  else if (raw && typeof raw === 'object') {
    entries = Object.entries(raw).map(([k, v]) =>
      v && typeof v === 'object' ? v : { key: k, action: v });
  }
  const out = [];
  for (const e of entries.slice(0, 32)) {
    if (!e || typeof e !== 'object') continue;
    const key = typeof e.key === 'string' ? e.key.trim().slice(0, 80) : '';
    const action = typeof e.action === 'string' ? e.action.trim().slice(0, 80) : '';
    if (key && action) out.push({ key, action });
  }
  return out;
}
/* Custom sticker library: user-made stickers (PNG data URLs) saved in
   settings.json so they ride along in library backups. Validated and
   capped here — the renderer is not trusted with unbounded blobs. */
const MAX_CUSTOM_STICKERS = 80;
const MAX_STICKER_DATA_URL = 1600000; // chars, ~1.2MB of PNG
function sanitizeCustomStickers(list) {
  if (!Array.isArray(list)) return null;
  const out = [];
  for (const item of list) {
    if (out.length >= MAX_CUSTOM_STICKERS) break;
    if (!item || typeof item !== 'object') continue;
    if (typeof item.dataUrl !== 'string' || item.dataUrl.length > MAX_STICKER_DATA_URL ||
        !/^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(item.dataUrl)) continue;
    out.push({
      id: typeof item.id === 'string' && item.id ? item.id.slice(0, 80) : 'sticker-' + out.length,
      name: (typeof item.name === 'string' && item.name.trim() ? item.name.trim() : 'My sticker').slice(0, 60),
      dataUrl: item.dataUrl,
      createdAt: typeof item.createdAt === 'number' && Number.isFinite(item.createdAt) ? item.createdAt : 0,
    });
  }
  return out;
}
/* Weather window: the user's chosen area for the Open-Meteo forecast
   (renderer/weather.js). Only the place identity + coordinates are
   kept; the forecast itself is cached renderer-side. Null (the
   default, and what older settings.json files yield) = no area
   chosen yet, so the window keeps its plain day/night scene. */
function sanitizeWeather(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const lat = raw.latitude, lon = raw.longitude;
  if (typeof lat !== 'number' || !Number.isFinite(lat) || lat < -90 || lat > 90) return null;
  if (typeof lon !== 'number' || !Number.isFinite(lon) || lon < -180 || lon > 180) return null;
  const name = typeof raw.name === 'string' ? raw.name.trim().slice(0, 120) : '';
  if (!name) return null;
  const text = (v) => (typeof v === 'string' ? v.trim().slice(0, 120) : '');
  return { name, admin1: text(raw.admin1), country: text(raw.country),
    latitude: lat, longitude: lon, timezone: text(raw.timezone) };
}
const BACKUP_INTERVALS = [1, 3, 6, 12, 24];

function getSettings(baseDir) {
  const data = readJson(settingsFile(baseDir), null) || {};
  return {
    backupFolder: typeof data.backupFolder === 'string' && data.backupFolder ? data.backupFolder : null,
    autoBackup: !!data.autoBackup,
    shortcuts: sanitizeShortcuts(data.shortcuts),
    profile: sanitizeProfile(data.profile),
    profilePromptDismissed: !!data.profilePromptDismissed,
    music: sanitizeMusic(data.music),
    customStickers: sanitizeCustomStickers(data.customStickers) || [],
    // Scheduled versioned backups (main/backup.js): hourly by default,
    // keep the last 24 versions + one per day for 7 more days.
    backupIntervalHours: BACKUP_INTERVALS.includes(data.backupIntervalHours)
      ? data.backupIntervalHours : 1,
    backupKeepRecent: Number.isInteger(data.backupKeepRecent) && data.backupKeepRecent >= 1
      ? Math.min(data.backupKeepRecent, 200) : 24,
    backupKeepDaily: Number.isInteger(data.backupKeepDaily) && data.backupKeepDaily >= 0
      ? Math.min(data.backupKeepDaily, 60) : 7,
    // Morning quote card (renderer/quotes.js): on unless turned off;
    // lastQuoteDate is the yyyy-mm-dd it was last shown.
    weather: sanitizeWeather(data.weather),
    morningQuote: data.morningQuote !== false,
    lastQuoteDate: typeof data.lastQuoteDate === 'string' ? data.lastQuoteDate : null,
  };
}

function saveSettings(baseDir, patch) {
  patch = patch || {};
  const settings = getSettings(baseDir);
  if ('backupFolder' in patch) {
    if (patch.backupFolder !== null && typeof patch.backupFolder !== 'string') {
      throw new Error('Invalid backupFolder (needs a string or null)');
    }
    settings.backupFolder = patch.backupFolder || null;
  }
  if ('autoBackup' in patch) settings.autoBackup = !!patch.autoBackup;
  if ('backupIntervalHours' in patch) {
    if (!BACKUP_INTERVALS.includes(patch.backupIntervalHours)) {
      throw new Error('Invalid backupIntervalHours (needs one of ' + BACKUP_INTERVALS.join('|') + ')');
    }
    settings.backupIntervalHours = patch.backupIntervalHours;
  }
  if ('backupKeepRecent' in patch) {
    if (!Number.isInteger(patch.backupKeepRecent) || patch.backupKeepRecent < 1 || patch.backupKeepRecent > 200) {
      throw new Error('Invalid backupKeepRecent (needs an integer 1-200)');
    }
    settings.backupKeepRecent = patch.backupKeepRecent;
  }
  if ('backupKeepDaily' in patch) {
    if (!Number.isInteger(patch.backupKeepDaily) || patch.backupKeepDaily < 0 || patch.backupKeepDaily > 60) {
      throw new Error('Invalid backupKeepDaily (needs an integer 0-60)');
    }
    settings.backupKeepDaily = patch.backupKeepDaily;
  }
  if ('weather' in patch) {
    if (patch.weather === null) settings.weather = null;
    else {
      settings.weather = sanitizeWeather(patch.weather);
      if (!settings.weather) throw new Error('Invalid weather area (needs name + latitude/longitude)');
    }
  }
  if ('morningQuote' in patch) settings.morningQuote = !!patch.morningQuote;
  if ('lastQuoteDate' in patch) {
    if (patch.lastQuoteDate !== null && !/^\d{4}-\d{2}-\d{2}$/.test(String(patch.lastQuoteDate))) {
      throw new Error('Invalid lastQuoteDate (needs yyyy-mm-dd or null)');
    }
    settings.lastQuoteDate = patch.lastQuoteDate;
  }
  if ('shortcuts' in patch) {
    if (!patch.shortcuts || typeof patch.shortcuts !== 'object') {
      throw new Error('Invalid shortcuts (needs an array of {key, action})');
    }
    settings.shortcuts = sanitizeShortcuts(patch.shortcuts);
  }
  if ('profile' in patch) {
    if (patch.profile === null) {
      settings.profile = null; // delete profile
    } else {
      const raw = patch.profile;
      if (!raw || typeof raw !== 'object' || Array.isArray(raw) ||
          typeof raw.name !== 'string' || !raw.name.trim()) {
        throw new Error('Invalid profile (needs a name)');
      }
      if (raw.avatarDataUrl != null &&
          (typeof raw.avatarDataUrl !== 'string' ||
           raw.avatarDataUrl.length > PROFILE_AVATAR_MAX_CHARS ||
           !PROFILE_AVATAR_RE.test(raw.avatarDataUrl))) {
        throw new Error('Invalid profile avatar (needs a small PNG/JPEG/WebP image)');
      }
      settings.profile = sanitizeProfile(raw);
    }
  }
  if ('profilePromptDismissed' in patch) {
    settings.profilePromptDismissed = !!patch.profilePromptDismissed;
  }
  if ('music' in patch) {
    if (!patch.music || typeof patch.music !== 'object' || Array.isArray(patch.music)) {
      throw new Error('Invalid music settings (needs an object)');
    }
    settings.music = sanitizeMusic(patch.music);
  }
  if ('customStickers' in patch) {
    const clean = sanitizeCustomStickers(patch.customStickers);
    if (!clean) throw new Error('Invalid customStickers (needs an array)');
    settings.customStickers = clean;
  }
  writeJsonAtomic(settingsFile(baseDir), settings);
  return settings;
}

/* Zip the entire userData dir to destPath with the system `zip`
   (present on macOS/Linux). Synchronous, like the rest of this layer.
   An existing destPath is replaced so deleted files don't linger in
   the archive; a destPath inside baseDir is excluded from itself. */
function exportLibraryZip(baseDir, destPath) {
  if (typeof destPath !== 'string' || !destPath) throw new Error('Invalid backup path');
  fs.mkdirSync(baseDir, { recursive: true });
  fs.mkdirSync(path.dirname(path.resolve(destPath)), { recursive: true });
  fs.rmSync(destPath, { force: true });
  // The updater's GitHub token, pending-update marker, the Gemini API
  // key config, and the Google Drive client secret + OAuth tokens are
  // local machine state / secrets, never library data: keep them out
  // of every backup (a backup uploaded to Drive must not carry the
  // credentials that unlock Drive). Restore safety copies stay local
  // too, or every backup would nest the previous one.
  const excludes = ['*.tmp-*', 'updater-token.json', 'updater-pending.json', 'ai-config.json',
    'drive-config.json', 'drive-tokens.json', 'before-restore-*.zip',
    'backups/*', '.restore-staging-*/*',
    // Downloaded user music and delta-update file backups are
    // re-downloadable machine state, never library data.
    'music/*', 'music-user/*', '.update-backup-*/*'];
  const rel = path.relative(path.resolve(baseDir), path.resolve(destPath));
  if (rel && !rel.startsWith('..') && !path.isAbsolute(rel)) excludes.push(rel);
  const args = ['-r', '-q', path.resolve(destPath), '.', '-x', ...excludes];
  try {
    execFileSync('zip', args, { cwd: baseDir, stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (err) {
    if (err.code === 'ENOENT') throw new Error('Couldn’t find the zip command on this machine — can’t create a backup');
    const detail = err.stderr ? String(err.stderr).trim() : err.message;
    throw new Error('Backup zip failed: ' + detail);
  }
  return { path: destPath, bytes: fs.statSync(destPath).size };
}

/* Subject leaderboard (1.1): ranked by hand-picked subject study
   time only (main/organizer.js); legacy notebook-heartbeat time is
   lumped into 'Uncategorized'. No notebook rows, no page points. */
function getLeaderboard(baseDir, period) {
  return require('./organizer.js').subjectLeaderboard(
    baseDir, period === 'all' ? 'all' : 'month');
}

module.exports = {
  getLeaderboard,
  listBookcases, createBookcase, renameBookcase, deleteBookcase, setBookcasePalette,
  listNotebooks, createNotebook, renameNotebook, deleteNotebook, getNotebook,
  setNotebookCover, setNotebookPaper, importPdfBook, getBookPdf,
  savePage, addPage, insertPage, deletePage, movePage, saveAsset, readAsset,
  setPageBookmark, setPageTemplate, listPageVersions, restorePageVersion,
  setNotebookPassword, unlockNotebook, lockNotebook,
  getSettings, saveSettings, sanitizeProfile, exportLibraryZip,
  searchLibrary, listCustomPapers, saveCustomPaper, deleteCustomPaper,
  validateCustomPaper, applyPaperScope,
  listImagePapers, importImagePaper, updateImagePaper, deleteImagePaper,
  getImagePaperData, validateImagePaper,
  getSettings, saveSettings, exportLibraryZip, sanitizeCustomStickers, sanitizeWeather,
  searchLibrary,
};
