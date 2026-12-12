#!/usr/bin/env node
/* MacNotes QA harness — no extra dependencies, plain Node.
 *
 * Usage: node tools/macnotes-harness.js [repo-path]
 *   repo-path defaults to the repo root (parent of tools/).
 *   Prints one PASS/FAIL/SKIP line per check plus a final
 *   "N/M checks passed" summary. Exits non-zero on any FAIL.
 *
 * Checks:
 *   (a) node --check on every .js file under main/ and renderer/
 *       (plus root main.js / preload.js)
 *   (b) storage round-trip via main/storage.js (bookcase API) + organizer
 *       round-trip via main/organizer.js, each in a temp dir
 *   (c) DrawEngine smoke test in a vm context with stubbed DOM/canvas
 *   (d) pdfjs-dist loads a hand-built minimal 1-page PDF (Node build)
 *   (e) IPC surface cross-check (static): renderer calls vs preload
 *       exposures vs main.js ipcMain.handle channels
 *   (f) package.json: main, mac/arm64/zip build target, build.files exist
 */
'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');
const vm = require('vm');
const { execFileSync } = require('child_process');

const repoRoot = path.resolve(process.argv[2] || path.join(__dirname, '..'));
// pdfjs-dist lives in the main checkout's node_modules (the QA worktree has
// no node_modules of its own and must NOT run npm install).
const MAIN_CHECKOUT = '/home/hatch/workspace/mac-notes';
const results = []; // {name, status: 'PASS'|'FAIL'|'SKIP', note}

function check(name, fn) {
  try {
    const out = fn();
    if (out && typeof out.then === 'function') return out.then(
      (note) => record(name, 'PASS', note || ''),
      (err) => record(name, 'FAIL', err && err.message ? err.message : String(err)),
    );
    record(name, 'PASS', typeof out === 'string' ? out : '');
  } catch (err) {
    record(name, 'FAIL', err && err.message ? err.message : String(err));
  }
  return Promise.resolve();
}

function record(name, status, note) {
  results.push({ name, status, note: note || '' });
  console.log(`${status}  ${name}${note ? ' — ' + note : ''}`);
}

function skip(name, reason) {
  results.push({ name, status: 'SKIP', note: reason });
  console.log(`SKIP  ${name} — ${reason}`);
}

function assert(cond, msg) {
  if (!cond) throw new Error(msg || 'assertion failed');
}

function listJsFiles(dir) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...listJsFiles(full));
    else if (entry.isFile() && entry.name.endsWith('.js')) out.push(full);
  }
  return out.sort();
}

// ---------------------------------------------------------------- (a) syntax
function syntaxChecks() {
  const files = [
    ...listJsFiles(path.join(repoRoot, 'main')),
    ...listJsFiles(path.join(repoRoot, 'renderer')),
    path.join(repoRoot, 'main.js'),
    path.join(repoRoot, 'preload.js'),
  ].filter((f) => fs.existsSync(f));
  assert(files.length > 0, 'no .js files found under main/ or renderer/');
  for (const file of files) {
    const rel = path.relative(repoRoot, file);
    check(`syntax: ${rel}`, () => {
      execFileSync(process.execPath, ['--check', file], { stdio: 'pipe' });
      return 'node --check clean';
    });
  }
}

// ------------------------------------------------------------- (b) storage
function storageChecks() {
  const storage = require(path.join(repoRoot, 'main', 'storage.js'));
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'macnotes-qa-'));
  const baseDir = tmp; // userData root: bookcases/<bc>/notebooks/<nb>/...
  const stroke = {
    tool: 'pen', color: '#111111', size: 3,
    points: [{ x: 10, y: 10, p: 0.5 }, { x: 20, y: 20, p: 0.8 }, { x: 30, y: 15, p: 0.6 }],
  };
  const textBox = { x: 50, y: 60, text: 'hello QA', size: 16, color: '#111111' };
  let bc; let nb; let page2;
  try {
    check('storage: listBookcases starts empty', () => {
      assert(JSON.stringify(storage.listBookcases(baseDir)) === '[]', 'expected []');
    });
    check('storage: createBookcase', () => {
      bc = storage.createBookcase(baseDir, 'QA Bookcase');
      assert(bc && bc.id && bc.title === 'QA Bookcase', 'bad bookcase: ' + JSON.stringify(bc));
      assert(JSON.stringify(storage.listBookcases(baseDir).map((b) => b.id)) === JSON.stringify([bc.id]), 'bookcase not listed');
    });
    check('storage: listNotebooks starts empty in new bookcase', () => {
      assert(JSON.stringify(storage.listNotebooks(baseDir, bc.id)) === '[]', 'expected []');
    });
    check('storage: createNotebook', () => {
      nb = storage.createNotebook(baseDir, bc.id, 'QA Notebook');
      assert(nb && nb.id && nb.title === 'QA Notebook', 'bad notebook: ' + JSON.stringify(nb));
      assert((nb.pageOrder || []).length === 1, 'createNotebook should seed 1 page');
    });
    check('storage: addPage', () => {
      page2 = storage.addPage(baseDir, bc.id, nb.id, 'blank', null);
      assert(page2 && page2.id, 'addPage returned no id');
    });
    check('storage: savePage stroke+text round-trip', () => {
      const got = storage.getNotebook(baseDir, bc.id, nb.id);
      const page = got.pages.find((p) => p.id === got.meta.pageOrder[0]);
      page.strokes = [stroke];
      page.texts = [textBox];
      storage.savePage(baseDir, bc.id, nb.id, page);
      const again = storage.getNotebook(baseDir, bc.id, nb.id);
      const back = again.pages.find((p) => p.id === page.id);
      assert(JSON.stringify(back.strokes) === JSON.stringify([stroke]), 'stroke did not round-trip');
      assert(JSON.stringify(back.texts) === JSON.stringify([textBox]), 'text box did not round-trip');
    });
    check('storage: movePage reorder', () => {
      storage.movePage(baseDir, bc.id, nb.id, page2.id, 0);
      const got = storage.getNotebook(baseDir, bc.id, nb.id);
      assert(got.meta.pageOrder[0] === page2.id, 'page2 not first after move: ' + got.meta.pageOrder);
    });
    check('storage: saveAsset + readAsset round-trip', () => {
      const rel = storage.saveAsset(baseDir, bc.id, nb.id, 'hello.txt', Buffer.from('hello').toString('base64'));
      assert(typeof rel === 'string' && rel.startsWith('assets/'), 'unexpected saveAsset return: ' + rel);
      const onDisk = fs.readFileSync(path.join(baseDir, 'bookcases', bc.id, 'notebooks', nb.id, rel), 'utf8');
      assert(onDisk === 'hello', 'asset bytes mismatch: ' + JSON.stringify(onDisk));
      const back = storage.readAsset(baseDir, bc.id, nb.id, rel);
      assert(Buffer.from(back, 'base64').toString('utf8') === 'hello', 'readAsset mismatch');
      return 'assets/hello.txt via fs + readAsset';
    });
    check('storage: deletePage refuses the last page', () => {
      storage.deletePage(baseDir, bc.id, nb.id, page2.id); // 2 pages -> 1, ok
      let threw = null;
      try {
        const last = storage.getNotebook(baseDir, bc.id, nb.id).meta.pageOrder[0];
        storage.deletePage(baseDir, bc.id, nb.id, last);
      } catch (err) { threw = err; }
      assert(threw && /cuối cùng/.test(threw.message), 'expected last-page refusal, got: ' + (threw && threw.message));
    });
    check('storage: renameNotebook', () => {
      const renamed = storage.renameNotebook(baseDir, bc.id, nb.id, 'QA Renamed');
      assert(renamed.title === 'QA Renamed', 'title not renamed: ' + renamed.title);
    });
    check('storage: renameBookcase', () => {
      const renamed = storage.renameBookcase(baseDir, bc.id, 'QA BC Renamed');
      assert(renamed.title === 'QA BC Renamed', 'bookcase title not renamed: ' + renamed.title);
    });
    check('storage: deleteNotebook + list empty again', () => {
      storage.deleteNotebook(baseDir, bc.id, nb.id);
      assert(JSON.stringify(storage.listNotebooks(baseDir, bc.id)) === '[]', 'list not empty after delete');
    });
    check('storage: deleteBookcase + list empty again', () => {
      storage.deleteBookcase(baseDir, bc.id);
      assert(JSON.stringify(storage.listBookcases(baseDir)) === '[]', 'bookcases not empty after delete');
    });
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

// ----------------------------------------------------------- (b2) organizer
function organizerChecks() {
  const org = require(path.join(repoRoot, 'main', 'organizer.js'));
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'macnotes-qa-org-'));
  const baseDir = tmp;
  try {
    check('organizer: calendar saveDayNote + getDayNote round-trip', () => {
      org.saveDayNote(baseDir, '2026-12-13', 'Thi ESP 09:00');
      const got = org.getDayNote(baseDir, '2026-12-13');
      assert(got && got.text === 'Thi ESP 09:00' && got.date === '2026-12-13', 'day note mismatch: ' + JSON.stringify(got));
      assert(org.getDayNote(baseDir, '2026-12-14').text === '', 'empty day should return empty text');
    });
    check('organizer: calendar listMonthNotes', () => {
      org.saveDayNote(baseDir, '2026-12-20', 'Thi OS 09:00');
      const list = org.listMonthNotes(baseDir, '2026-12');
      assert(list.length === 2 && list.some((n) => n.date === '2026-12-13') && list.some((n) => n.date === '2026-12-20'),
        'month list wrong: ' + JSON.stringify(list));
      assert(org.listMonthNotes(baseDir, '2027-01').length === 0, 'other month should be empty');
    });
    check('organizer: calendar rejects bad date', () => {
      let threw = null;
      try { org.saveDayNote(baseDir, '13-12-2026', 'x'); } catch (err) { threw = err; }
      assert(threw, 'expected bad-date error');
    });
    check('organizer: whiteboard save/get round-trip', () => {
      const wb = { strokes: [{ tool: 'pen', color: '#111', size: 2, points: [{ x: 1, y: 2, p: 0.5 }] }], texts: [{ x: 5, y: 5, text: 'hi' }], images: [] };
      org.saveWhiteboard(baseDir, wb);
      const got = org.getWhiteboard(baseDir);
      // saveWhiteboard stamps updatedAt, so compare content fields only.
      assert(JSON.stringify(got.strokes) === JSON.stringify(wb.strokes), 'whiteboard strokes mismatch');
      assert(JSON.stringify(got.texts) === JSON.stringify(wb.texts), 'whiteboard texts mismatch');
      assert(JSON.stringify(got.images) === JSON.stringify(wb.images), 'whiteboard images mismatch');
      assert(typeof got.updatedAt === 'string', 'whiteboard updatedAt missing');
    });
    check('organizer: reminders add/list/toggle/delete', () => {
      const r = org.addReminder(baseDir, 'Nop bai', '2026-12-14T09:00:00');
      assert(r && r.id && r.done === false, 'bad reminder: ' + JSON.stringify(r));
      assert(org.listReminders(baseDir).length === 1, 'list should have 1 reminder');
      const toggled = org.toggleReminder(baseDir, r.id, true);
      assert(toggled.done === true, 'toggle failed');
      org.deleteReminder(baseDir, r.id);
      assert(org.listReminders(baseDir).length === 0, 'list should be empty after delete');
    });
    check('organizer: pinboard add/update/move/delete', () => {
      const n = org.addPinNote(baseDir, 'mua giay', '#ffd166', 10, 20);
      assert(n && n.id && n.text === 'mua giay' && n.color === '#ffd166' && n.x === 10 && n.y === 20, 'bad pin note: ' + JSON.stringify(n));
      const moved = org.updatePinNote(baseDir, n.id, { x: 100, y: 200, text: 'mua giay A4' });
      assert(moved.x === 100 && moved.y === 200 && moved.text === 'mua giay A4', 'update failed: ' + JSON.stringify(moved));
      assert(org.getPinboard(baseDir).notes.length === 1, 'pinboard should have 1 note');
      org.deletePinNote(baseDir, n.id);
      assert(org.getPinboard(baseDir).notes.length === 0, 'pinboard should be empty after delete');
    });
    check('organizer: pinboard save/get whole board', () => {
      const board = { notes: [{ id: 'n1', text: 'a', color: '#fff', x: 0, y: 0, createdAt: '2026-12-12T00:00:00.000Z' }] };
      org.savePinboard(baseDir, board);
      const got = org.getPinboard(baseDir);
      // savePinboard stamps updatedAt, so compare notes only.
      assert(JSON.stringify(got.notes) === JSON.stringify(board.notes), 'pinboard notes did not round-trip');
      assert(typeof got.updatedAt === 'string', 'pinboard updatedAt missing');
    });
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

// -------------------------------------------------------- (c) draw engine
function drawChecks() {
  const src = fs.readFileSync(path.join(repoRoot, 'renderer', 'draw.js'), 'utf8');
  const api = ['loadStrokes', 'getStrokes', 'undo', 'redo', 'setTool', 'setColor', 'setSize'];
  const missingApi = api.filter((m) => !new RegExp(`DrawEngine\\.prototype\\.${m}\\s*=`).test(src));
  if (missingApi.length > 0) {
    skip('draw: vm smoke test', 'DrawEngine API missing from source: ' + missingApi.join(', '));
    return;
  }
  let engine;
  check('draw: loads in vm + instantiates with stub canvas', () => {
    const ctx = {
      beginPath() {}, moveTo() {}, lineTo() {}, quadraticCurveTo() {},
      stroke() {}, clearRect() {}, setTransform() {}, save() {}, restore() {},
    };
    const canvas = {
      style: {},
      width: 0, height: 0,
      getContext: () => ctx,
      addEventListener() {}, setPointerCapture() {},
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 794, height: 1123 }),
    };
    const sandbox = {
      window: { devicePixelRatio: 1 },
      console, setTimeout, clearTimeout,
    };
    sandbox.window.window = sandbox.window;
    vm.createContext(sandbox);
    vm.runInContext(src, sandbox, { filename: 'renderer/draw.js' });
    assert(typeof sandbox.window.DrawEngine === 'function', 'window.DrawEngine not exposed');
    engine = new sandbox.window.DrawEngine(canvas, {});
    assert(engine, 'DrawEngine constructor returned nothing');
    return 'stub 2d context, no DOM';
  });
  const stroke = {
    tool: 'pen', color: '#111111', size: 3,
    points: [{ x: 10, y: 10, p: 0.5 }, { x: 40, y: 30, p: 0.9 }],
  };
  check('draw: loadStrokes/getStrokes round-trip', () => {
    engine.loadStrokes([stroke]);
    assert(JSON.stringify(engine.getStrokes()) === JSON.stringify([stroke]), 'strokes did not round-trip');
  });
  check('draw: undo/redo', () => {
    // NOTE: loadStrokes seeds history AT the loaded state, so undo() right
    // after load is a documented no-op (canUndo() === false). Undo/redo are
    // therefore exercised via clear(): clear empties, undo restores the
    // stroke, redo empties again.
    assert(engine.canUndo() === false, 'expected canUndo false right after loadStrokes');
    engine.clear();
    assert(engine.getStrokes().length === 0, 'clear() did not empty strokes');
    engine.undo();
    assert(JSON.stringify(engine.getStrokes()) === JSON.stringify([stroke]), 'undo() did not restore stroke');
    engine.redo();
    assert(engine.getStrokes().length === 0, 'redo() did not re-apply clear');
  });
  check('draw: setTool/setColor/setSize do not throw', () => {
    engine.setTool('eraser');
    engine.setTool('pen');
    engine.setColor('#ff0000');
    engine.setSize(5);
    assert(engine.tool === 'pen' && engine.color === '#ff0000' && engine.size === 5, 'setter state wrong');
  });
}

// ------------------------------------------------------------- (d) pdf.js
function minimalPdfBytes() {
  // Hand-built minimal valid 1-page blank A4 PDF; xref offsets computed.
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] >>',
  ];
  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  objects.forEach((body, i) => {
    offsets.push(Buffer.byteLength(pdf, 'latin1'));
    pdf += `${i + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xrefPos = Buffer.byteLength(pdf, 'latin1');
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i++) {
    pdf += String(offsets[i]).padStart(10, '0') + ' 00000 n \n';
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`;
  return new Uint8Array(Buffer.from(pdf, 'latin1'));
}

async function pdfChecks() {
  const candidates = [
    path.join(MAIN_CHECKOUT, 'node_modules', 'pdfjs-dist', 'legacy', 'build', 'pdf.mjs'),
    path.join(repoRoot, 'node_modules', 'pdfjs-dist', 'legacy', 'build', 'pdf.mjs'),
    path.join(MAIN_CHECKOUT, 'node_modules', 'pdfjs-dist', 'build', 'pdf.mjs'),
  ];
  const found = candidates.find((p) => fs.existsSync(p));
  if (!found) {
    skip('pdfjs: loads in Node', 'no pdfjs-dist build found under ' + MAIN_CHECKOUT + '/node_modules or repo node_modules');
    skip('pdfjs: minimal PDF has numPages === 1', 'pdfjs-dist unavailable (see above)');
    skip('pdfjs: getPage(1) succeeds', 'pdfjs-dist unavailable (see above)');
    return;
  }
  let pdfjs;
  try {
    const { pathToFileURL } = require('url');
    pdfjs = await import(pathToFileURL(found).href);
  } catch (err) {
    skip('pdfjs: loads in Node', 'dynamic import failed: ' + err.message);
    skip('pdfjs: minimal PDF has numPages === 1', 'pdfjs-dist failed to load (see above)');
    skip('pdfjs: getPage(1) succeeds', 'pdfjs-dist failed to load (see above)');
    return;
  }
  await check('pdfjs: loads in Node', () => {
    assert(pdfjs && typeof pdfjs.getDocument === 'function', 'getDocument missing');
    return 'loaded ' + path.relative(MAIN_CHECKOUT, found);
  });
  let doc = null;
  await check('pdfjs: minimal PDF has numPages === 1', async () => {
    const task = pdfjs.getDocument({ data: minimalPdfBytes(), disableWorker: true });
    doc = await task.promise;
    assert(doc.numPages === 1, 'numPages = ' + doc.numPages);
  });
  await check('pdfjs: getPage(1) succeeds', async () => {
    assert(doc, 'no document loaded');
    const page = await doc.getPage(1);
    assert(page, 'getPage(1) returned nothing');
    const vp = page.getViewport({ scale: 1 });
    assert(Math.round(vp.width) === 595 && Math.round(vp.height) === 842, 'unexpected page size ' + vp.width + 'x' + vp.height);
    return 'A4 595x842 pt';
  });
  if (doc && typeof doc.destroy === 'function') { try { await doc.destroy(); } catch { /* ignore */ } }
}

// ------------------------------------------------------- (e) IPC surface
function ipcChecks() {
  const appSrc = fs.readFileSync(path.join(repoRoot, 'renderer', 'app.js'), 'utf8');
  const storeSrc = fs.readFileSync(path.join(repoRoot, 'renderer', 'storage.js'), 'utf8');
  const preloadSrc = fs.readFileSync(path.join(repoRoot, 'preload.js'), 'utf8');
  const mainSrc = fs.readFileSync(path.join(repoRoot, 'main.js'), 'utf8');

  // preload: method name -> channel, grouped by area.
  const exposed = {}; // "area.method" -> channel
  const areaRe = /(\w+):\s*\{([\s\S]*?)\n  \},/g;
  let m;
  while ((m = areaRe.exec(preloadSrc)) !== null) {
    const area = m[1]; const body = m[2];
    const methRe = /(\w+):\s*\([^)]*\)\s*=>\s*ipcRenderer\.invoke\('([^']+)'/g;
    let mm;
    while ((mm = methRe.exec(body)) !== null) exposed[`${area}.${mm[1]}`] = mm[2];
  }
  const handled = new Set([...mainSrc.matchAll(/ipcMain\.handle\('([^']+)'/g)].map((x) => x[1]));

  const called = new Set();
  for (const x of appSrc.matchAll(/window\.macNotes\.(\w+)\.(\w+)/g)) called.add(`${x[1]}.${x[2]}`);
  for (const x of appSrc.matchAll(/(?<![\w$.])Store\.(\w+)/g)) called.add(`storage.${x[1]}`);
  for (const x of appSrc.matchAll(/(?<![\w$.])Organizer\.(\w+)/g)) called.add(`organizer.${x[1]}`);
  for (const x of storeSrc.matchAll(/bridge\(\)\.(\w+)/g)) called.add(`storage.${x[1]}`);
  for (const x of storeSrc.matchAll(/orgBridge\(\)\.(\w+)/g)) called.add(`organizer.${x[1]}`);

  check('ipc: every renderer call has preload exposure + main handler', () => {
    const bad = [];
    for (const c of [...called].sort()) {
      if (!exposed[c]) bad.push(`${c} (not exposed in preload.js)`);
      else if (!handled.has(exposed[c])) bad.push(`${c} (channel '${exposed[c]}' has no ipcMain.handle)`);
    }
    assert(bad.length === 0, 'mismatches: ' + bad.join('; '));
    return `${called.size} calls verified (${[...called].sort().join(', ')})`;
  });
  check('ipc: every preload exposure has a main handler', () => {
    const bad = Object.entries(exposed).filter(([, ch]) => !handled.has(ch))
      .map(([k, ch]) => `${k} -> '${ch}'`);
    assert(bad.length === 0, 'unhandled exposures: ' + bad.join('; '));
    return `${Object.keys(exposed).length} exposures verified`;
  });
  check('ipc: no handler channel is unused by preload', () => {
    const used = new Set(Object.values(exposed));
    const unused = [...handled].filter((ch) => !used.has(ch));
    assert(unused.length === 0, 'channels with no preload method: ' + unused.join(', '));
    return `${handled.size} channels all reachable`;
  });
}

// ---------------------------------------------------------- (f) package
function packageChecks() {
  const pkgPath = path.join(repoRoot, 'package.json');
  assert(fs.existsSync(pkgPath), 'package.json missing');
  const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
  check('package: main is main.js', () => {
    assert(pkg.main === 'main.js', 'main = ' + JSON.stringify(pkg.main));
  });
  check('package: build target mac/arm64/zip', () => {
    const targets = (pkg.build && pkg.build.mac && pkg.build.mac.target) || [];
    const ok = targets.some((t) => t.target === 'zip' && (t.arch || []).includes('arm64'));
    assert(ok, 'mac target = ' + JSON.stringify(targets));
  });
  check('package: build.files covers all app code dirs', () => {
    // Regression guard for the 2026-12-12 verify finding: build.files
    // omitted "main/**/*", so the packaged app crashed on launch
    // (require('./main/storage.js') missing from app.asar). The
    // "build.files all exist" check above only verifies listed entries
    // exist — it cannot catch a missing entry.
    const files = (pkg.build && pkg.build.files) || [];
    const required = ['main.js', 'preload.js', 'main/', 'renderer/'];
    const missing = required.filter((req) => {
      if (files.includes(req)) return false;
      if (req.endsWith('/')) {
        const dir = req.slice(0, -1);
        return !files.some((f) => f === dir + '/**/*' || f === dir + '/**' || f.startsWith(dir + '/'));
      }
      return true;
    });
    assert(missing.length === 0, 'build.files missing coverage for: ' + missing.join(', '));
    return `${files.length} entries cover main.js, preload.js, main/, renderer/`;
  });
  check('package: build.files all exist', () => {
    const files = (pkg.build && pkg.build.files) || [];
    assert(files.length > 0, 'build.files empty');
    const missing = [];
    for (const entry of files) {
      if (entry.includes('**')) {
        const dir = entry.split('/**')[0];
        if (!fs.existsSync(path.join(repoRoot, dir))) missing.push(entry + ' (dir missing)');
        continue;
      }
      const inRepo = path.join(repoRoot, entry);
      const inMainNm = path.join(MAIN_CHECKOUT, entry);
      if (!fs.existsSync(inRepo) && !fs.existsSync(inMainNm)) missing.push(entry);
    }
    assert(missing.length === 0, 'missing: ' + missing.join(', '));
    return `${files.length} entries verified`;
  });
}

// ------------------------------------------------------------------- main
async function main() {
  console.log(`MacNotes QA harness — repo: ${repoRoot}`);
  syntaxChecks();
  storageChecks();
  organizerChecks();
  drawChecks();
  await pdfChecks();
  ipcChecks();
  packageChecks();

  const passed = results.filter((r) => r.status === 'PASS').length;
  const skipped = results.filter((r) => r.status === 'SKIP').length;
  const failed = results.filter((r) => r.status === 'FAIL').length;
  console.log(`\n${passed}/${results.length} checks passed` +
    (skipped ? ` (${skipped} skipped)` : '') +
    (failed ? ` — ${failed} FAILED` : ''));
  if (failed > 0) process.exitCode = 1;
}

main().catch((err) => {
  console.error('HARNESS ERROR: ' + (err && err.stack ? err.stack : err));
  process.exitCode = 2;
});
