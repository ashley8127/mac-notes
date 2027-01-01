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
 *   (g) round 3 A4: page constants/defaults (app.js, draw.js, storage,
 *       index.html, styles.css), no page-size choice UI, PNG/PDF export
 *       dimensions (794x1123 CSS px = A4 at 96dpi; printToPDF 'A4')
 *   (i) area eraser: partial erase splits ink/highlighter/shape strokes
 *       (middle gone, ends remain), undo/redo + JSON persistence
 *   (j) pinboard: corner-drag resize (w/h persist + clamp, text scales),
 *       pinned pictures have no washi tape (pin only), text
 *       stickies keep theirs (styles.css); no window.prompt anywhere in
 *       the renderer (Electron throws "prompt() is not supported." —
 *       that silently broke "+ Sticky note"), sticky add/edit and
 *       whiteboard text go through the in-app textPromptModal
 *   (h) round 3 English UI: renderer/index.html + renderer/app.js string
 *       literals must contain no Vietnamese diacritics. EXPECTED TO FAIL
 *       until the round-3 i18n work lands — it lists every offender
 *       (file:line + text) so the translation pass can work from it.
 *       Scope is exactly those two files per the round-3 spec; other
 *       files (paper.js, palettes.js, pdf.js, main/*) are not scanned.
 *   (k) AI (Gemini + Claude + OpenAI-compatible): ai-config.json status/key
 *       handling (0600, key never returned), provisioned-key lookup
 *       across the mac-notes/MacNotes app-data folders (0.5.0 bug),
 *       defensive config parsing (alt field names, BOM, smart
 *       quotes, bare key), provider/endpoint/model settings,
 *       mocked-fetch recognize/summarize/chat/flashcards for BOTH
 *       providers, 404 model fallback, friendly errors with the key
 *       redacted, backup zip excludes ai-config.json, renderer text
 *       collection, AI panel/settings wiring. No real API calls and
 *       no real key anywhere in these checks.
 *   (i) 0.4.4 room polish (static): no zone caption pills (tooltips
 *       stay), no top-bar "+ Bookcase" button (Ready pill + uniform
 *       top-bar sizing stay), no decorative fake spines/stacks and
 *       exactly one lily-vase draw site, hanging sign lowered, sofa
 *       group shifted left.
 *   (l) scratch paper + pages sidebar + two-page spread: spread
 *       pairing/navigation math (renderer/spread.js), toolbar/panel/
 *       toggle wiring, scratch strokes never reach the Store.
 *   (l) room zones + pen settings: reminders board centred on the
 *       window, desk objects are separate zones (calendar / flashcard
 *       stack / pen cup; desk body + mug open nothing), pen-settings
 *       maths (defaults reproduce original widths, pressure curve,
 *       stabilization), engine capture honours settings + snapshots
 *       min/max on the stroke, flashcard sets persist/list/delete,
 *       pen settings persist. localStorage is stubbed; no network.
 *   (l) flashcard folders + manual sets: folder create/rename/delete
 *       (sets move to Loose, never deleted), ~10 sets per folder,
 *       set colour validation, old AI sets stay readable/loose, and
 *       the 4-line template parser (word/pronunciation/meaning/
 *       example, blank-line split, line-numbered errors, duplicate
 *       warnings, CRLF) with front/back derivation.
 *   (l) coffee cup + exam countdown: exams CRUD/nearest/days-until,
 *       study-session log + stats aggregation (library scan, streak,
 *       week, flashcard sets, prefs), pixel-room countdown label +
 *       coffee/exam-badge zones, panel/timer wiring.
 *   (m) flashcards/SRS (main/cards.js), share package (main/share.js),
 *       QR encoder (renderer/qr.js), story export + study/share UI wiring
 *   (l) season + shape beautify (feat/season-cat): freehand
 *       recogniser accepts circle/rect/triangle/line/arrow/star/heart
 *       and rejects scribbles/arcs/diamonds, engine snap + two-step
 *       undo + toggle, room-life season logic (cat care removed:
 *       no pet/feed/treats/meow, no cat zone/panel), seasonal decor
 *       rendering per theme, app wiring.
 *   (l) ink + reading: calligraphy nibs/directional width/speed
 *       gradient (draw.js), clipboard-paste trim + sticker background
 *       removal + library validation (ink-reading.js, storage
 *       settings), reading-mode swipe/step/sound plan, UI wiring.
 *   (l) subject leaderboard (by subject, legacy heartbeat to Uncategorized),
 *       scheduled versioned backups (rotation, restore safety),
 *       morning quote (bundled EN+VI, daily pick + shuffle)
 *   (k) in-app updater (main/updater.js) with mocked fetch/fs only —
 *       no real network: version compare, asset selection, GitHub
 *       error states (private-repo 404, token, rate limit, network),
 *       download progress/size/digest + redirect auth stripping,
 *   (l) study: semester goals (progress/achievedAt), weekly timetable
 *       reminder sync (create/move/delete, next occurrence), quiz sets
 *       + exam attempts, and pure study.js logic (auto TOC, exam
 *       questions/scoring/self-mark, set parsing, fireworks, drag move).
 *       bundle verification, swap + rollback, end-to-end install
 *       from a real zip, token store (0600, encrypted, excluded
 *       from library backups), pending-backup cleanup, UI wiring.
 *   (l) dialog alignment (static): one content column in every modal
 *       (scrollbar gutter outside it), 36px control heights, checkbox
 *       margin reset, single scroller per dialog, palette/paper grids
 *       flush with the content column. Geometry + screenshots for
 *       every dialog type: tools/render-dialog-audit.js.
 *   (l) profile (Create Profile): settings.json round-trip
 *       (create/edit/delete, dismissal remembered, invalid input
 *       refused, other settings preserved both ways), first-launch
 *       prompt + Settings entry wiring, and the exported-page
 *       footer ("This notebook was created by <name>!") requested
 *       by PDF/PNG export only — never by the AI composite.
 *   (l) focus music: vinyl crate zone/tooltip in the pixel room,
 *       player panel + mini bar wiring, source classification
 *       (direct audio vs YouTube/embed/playlist/invalid), and
 *       settings persistence (sources/volume/last track sanitized
 *       round-trip). No real audio or network.
 *   (l) per-tool size memory (1.3): pen/pencil/ink pen/highlighter/
 *       eraser each remember their own Size, persisted in
 *       localStorage, slider + preview follow on switch.
 *   (l) extras: Google Drive backup (main/drive.js, mocked fetch —
 *       OAuth loopback+PKCE, token refresh, folder create, resumable
 *       upload, list/download/restore with safety copy + zip-slip
 *       rejection, offline errors, debounce/watcher filter),
 *       presentation mode wiring, handwriting (aiText) search,
 *       custom paper templates (storage CRUD + snapshots + renderer
 *       draw in vm).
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
      assert(threw && /last page/i.test(threw.message), 'expected last-page refusal, got: ' + (threw && threw.message));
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
      const wb = { strokes: [{ tool: 'pen', color: '#111', size: 2, points: [{ x: 1, y: 2, p: 0.5 }] }], texts: [{ x: 5, y: 5, text: 'hi' }], images: [],
        nodes: [{ id: 'n1', x: 0, y: 0, w: 190, h: 56, text: 'Idea', color: '#C65D7B' },
          { id: 'n2', x: 400, y: 0, w: 190, h: 56, text: 'Branch', color: '#1971C2' }],
        edges: [{ id: 'e1', from: 'n1', to: 'n2' }, { id: 'bad', from: 'n1', to: 'ghost' }] };
      org.saveWhiteboard(baseDir, wb);
      const got = org.getWhiteboard(baseDir);
      // Mind map board (1.5 Issue 8): nodes persist, dangling edges pruned,
      // legacy strokes/texts/images above survive alongside.
      assert(JSON.stringify(got.nodes) === JSON.stringify(wb.nodes), 'mind map nodes mismatch');
      assert(JSON.stringify(got.edges) === JSON.stringify([{ id: 'e1', from: 'n1', to: 'n2' }]),
        'mind map edges mismatch: ' + JSON.stringify(got.edges));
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
    check('organizer: pinned picture defaults to white paper', () => {
      const pic = org.addPinPicture(baseDir, 'data:image/png;base64,iVBORw0KGgo=', 30, 40);
      assert(pic.color === '#FFFFFF', 'addPinPicture colour = ' + pic.color + ', expected #FFFFFF');
      const stored = org.getPinboard(baseDir).notes.find((n) => n.id === pic.id);
      assert(stored && stored.color === '#FFFFFF', 'stored picture colour = ' + (stored && stored.color));
      return 'addPinPicture + stored note are #FFFFFF';
    });
    check('organizer: legacy yellow picture reads white, text keeps colour', () => {
      // Simulate a pre-restyle board file: picture stored yellow (#ffd43b).
      const legacy = { notes: [
        { id: 'old-pic', text: '', color: '#ffd43b', x: 0, y: 0,
          image: { dataUrl: 'data:image/png;base64,iVBORw0KGgo=' }, createdAt: '2026-12-12T00:00:00.000Z' },
        { id: 'old-text', text: 'keep me yellow', color: '#ffd43b', x: 10, y: 10,
          image: null, createdAt: '2026-12-12T00:00:00.000Z' },
      ], updatedAt: '2026-12-12T00:00:00.000Z' };
      const file = path.join(baseDir, 'pinboard.json');
      fs.writeFileSync(file, JSON.stringify(legacy), 'utf8');
      const got = org.getPinboard(baseDir);
      const pic = got.notes.find((n) => n.id === 'old-pic');
      const txt = got.notes.find((n) => n.id === 'old-text');
      assert(pic.color === '#FFFFFF', 'legacy picture colour = ' + pic.color + ', expected #FFFFFF');
      assert(txt.color === '#ffd43b', 'text sticky colour changed to ' + txt.color);
      // Read normalization is non-destructive: file on disk is untouched.
      assert(JSON.parse(fs.readFileSync(file, 'utf8')).notes[0].color === '#ffd43b',
        'getPinboard rewrote the stored file');
      // A whole-board save (renderer fallback path) also lands white.
      const saved = org.savePinboard(baseDir, legacy);
      assert(saved.notes.find((n) => n.id === 'old-pic').color === '#FFFFFF',
        'savePinboard kept legacy picture yellow');
      assert(saved.notes.find((n) => n.id === 'old-text').color === '#ffd43b',
        'savePinboard changed text sticky colour');
      return 'picture #ffd43b -> #FFFFFF on read/save; text sticky untouched';
    });
    check('organizer: pinboard note resize persists + clamps, legacy has no size', () => {
      const n = org.addPinNote(baseDir, 'resize me', '#ffd166', 10, 20);
      assert(!('w' in n) && !('h' in n),
        'new note should start at default size (no w/h): ' + JSON.stringify(n));
      const big = org.updatePinNote(baseDir, n.id, { w: 300, h: 240 });
      assert(big.w === 300 && big.h === 240, 'resize not stored: ' + JSON.stringify(big));
      const stored = org.getPinboard(baseDir).notes.find((x) => x.id === n.id);
      assert(stored.w === 300 && stored.h === 240,
        'resized dims did not persist: ' + JSON.stringify(stored));
      const clamped = org.updatePinNote(baseDir, n.id, { w: 9999, h: 1 });
      assert(clamped.w === org.PIN_NOTE_MAX_W && clamped.h === org.PIN_NOTE_MIN_H,
        'dims not clamped: ' + JSON.stringify(clamped));
      const clamped2 = org.updatePinNote(baseDir, n.id, { w: 1, h: 9999 });
      assert(clamped2.w === org.PIN_NOTE_MIN_W && clamped2.h === org.PIN_NOTE_MAX_H,
        'dims not clamped (other way): ' + JSON.stringify(clamped2));
      // Move/edit still work on a resized note and keep its size.
      const moved = org.updatePinNote(baseDir, n.id, { x: 50, y: 60, text: 'still here' });
      assert(moved.x === 50 && moved.text === 'still here' &&
        moved.w === org.PIN_NOTE_MIN_W && moved.h === org.PIN_NOTE_MAX_H,
        'move/edit lost size: ' + JSON.stringify(moved));
      // Whole-board save round-trips dims and clamps corrupt ones.
      const saved = org.savePinboard(baseDir, { notes: [
        { id: 'sized', text: 'a', color: '#fff', x: 0, y: 0, w: 250, h: 200,
          createdAt: '2026-12-12T00:00:00.000Z' },
        { id: 'corrupt', text: 'b', color: '#fff', x: 0, y: 0, w: null, h: -5,
          createdAt: '2026-12-12T00:00:00.000Z' },
        { id: 'legacy', text: 'c', color: '#fff', x: 0, y: 0,
          createdAt: '2026-12-12T00:00:00.000Z' },
      ] });
      const sized = saved.notes.find((x) => x.id === 'sized');
      const corrupt = saved.notes.find((x) => x.id === 'corrupt');
      const legacy = saved.notes.find((x) => x.id === 'legacy');
      assert(sized.w === 250 && sized.h === 200, 'savePinboard lost dims');
      assert(!('w' in corrupt) && corrupt.h === org.PIN_NOTE_MIN_H,
        'corrupt dims not cleaned: ' + JSON.stringify(corrupt));
      assert(!('w' in legacy) && !('h' in legacy),
        'legacy note gained dims: ' + JSON.stringify(legacy));
      return 'w/h persist, clamp ' + org.PIN_NOTE_MIN_W + '-' + org.PIN_NOTE_MAX_W +
        ' x ' + org.PIN_NOTE_MIN_H + '-' + org.PIN_NOTE_MAX_H + ', legacy untouched';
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
      closePath() {}, ellipse() {}, arc() {}, fill() {}, fillRect() {},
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
  check('pen size: max 40, exact at 9/10/11/40, clamped beyond', () => {
    // 1.3 issue 1: max pen size 20 -> 40 (slider + engine clamp agree).
    for (const n of [1, 9, 10, 11, 20, 40]) {
      engine.setSize(n);
      assert(engine.size === n, `setSize(${n}) gave ${engine.size}`);
    }
    engine.setSize(41);
    assert(engine.size === 40, 'setSize(41) not clamped to 40: ' + engine.size);
    engine.setSize(0);
    assert(engine.size === 1, 'setSize(0) not clamped to 1: ' + engine.size);
    engine.setSize(5);
    const html = readRepo('renderer/index.html');
    for (const id of ['size-range', 'wb-size']) {
      const m = html.match(new RegExp(`<input id="${id}" type="range" min="1" max="(\\d+)"`));
      assert(m && Number(m[1]) === 40, `#${id} max is not 40 in index.html`);
    }
    return 'engine + notebook/whiteboard sliders all cap at 40';
  });
  check('pen size: label reserves fixed width (no flicker at 9 -> 10)', () => {
    // Root cause of the flicker/noise around 10: the number label had
    // no reserved width, so 9 -> 10 widened it and shoved the slider
    // right under the pointer mid-drag; the value fell back to 9 and
    // oscillated. The label must reserve two tabular digits so label
    // + slider geometry is identical at 9, 10, 11 and 40.
    const css = readRepo('renderer/styles.css');
    const rule = css.match(/#size-label\{([^}]*)\}/);
    assert(rule, 'no #size-label rule in styles.css');
    assert(/display:inline-block/.test(rule[1]), '#size-label not inline-block');
    assert(/min-width:2ch/.test(rule[1]), '#size-label does not reserve 2ch');
    assert(/font-variant-numeric:tabular-nums/.test(rule[1]),
      '#size-label digits not tabular (10 vs 11 widths would shift)');
    assert(/\.size-label\{[^}]*white-space:nowrap/.test(css),
      '.size-label can wrap');
    return '#size-label fixed 2ch tabular; slider cannot shift at 9/10/11/40';
  });
  // (i) area eraser: erase the middle of a long stroke — the ends must
  // remain as separate pieces (the old stroke eraser deleted it whole).
  const longStroke = {
    tool: 'pen', color: '#111111', size: 3,
    points: Array.from({ length: 11 }, (_, i) => ({ x: 100 + i * 20, y: 100, p: 0.5 })),
  };
  check('eraser: partial erase splits ink stroke, ends remain', () => {
    engine.loadStrokes([longStroke]);
    engine.setSize(10); // eraser radius = size/2 + 4 = 9 page px
    assert(engine.eraseAt(200, 100) === true, 'eraseAt reported no change');
    const pieces = engine.getStrokes();
    assert(pieces.length === 2, 'expected 2 pieces, got ' + pieces.length);
    const xs = pieces.flatMap((s) => s.points.map((q) => q.x));
    assert(Math.min(...xs) === 100 && Math.max(...xs) === 300,
      'stroke ends did not remain: ' + Math.min(...xs) + '..' + Math.max(...xs));
    assert(xs.every((x) => x < 195 || x > 205),
      'ink remains in the erased middle: ' + xs.filter((x) => x >= 195 && x <= 205));
    // Saved data is plain stroke JSON: a round-trip keeps the gap.
    const saved = JSON.parse(JSON.stringify(pieces));
    assert(saved.length === 2 && saved.every((s) => s.points.length > 1),
      'split pieces did not survive JSON round-trip');
    return 'middle erased, ends at x=100 and x=300 remain, JSON-safe';
  });
  check('eraser: undo restores whole stroke, redo re-splits', () => {
    engine.undo();
    assert(JSON.stringify(engine.getStrokes()) === JSON.stringify([longStroke]),
      'undo did not restore the original stroke');
    engine.redo();
    assert(engine.getStrokes().length === 2, 'redo did not re-apply the split');
  });
  check('eraser: highlighter and shape partially erase', () => {
    const hl = { tool: 'highlighter', color: '#FFE066', size: 3, points: longStroke.points };
    const rect = { tool: 'shape', shape: 'rect', x1: 100, y1: 200, x2: 300, y2: 300, color: '#111111', size: 3 };
    engine.loadStrokes([hl, rect]);
    engine.setSize(10);
    assert(engine.eraseAt(200, 100) === true, 'highlighter erase reported no change');
    assert(engine.eraseAt(200, 200) === true, 'shape erase reported no change');
    const out = engine.getStrokes();
    const hlPieces = out.filter((s) => s.tool === 'highlighter');
    assert(hlPieces.length === 2, 'highlighter pieces = ' + hlPieces.length);
    assert(out.every((s) => s.tool !== 'shape'),
      'touched shape was not converted to split pen pieces');
    const near = out.flatMap((s) => s.points)
      .filter((q) => Math.hypot(q.x - 200, q.y - 200) < 8);
    assert(near.length === 0, 'shape ink remains at the erased spot');
    assert(out.flatMap((s) => s.points).some((q) => q.x === 100 && q.y === 300),
      'shape corner (100,300) did not remain');
    return 'highlighter split in 2; rect outline split, corners remain';
  });
  check('draw: full page writable to all four edges at any zoom (no double zoom)', () => {
    // Regression: the ink canvas CSS size used to shrink/grow with
    // zoom on top of the host sheet transform, so at 82% zoom only
    // the top-left 82% of the paper accepted ink and strokes cut
    // off before the right/bottom edges. The canvas must always
    // cover the whole 794x1123 page; zoom only sets resolution.
    const listeners = {};
    const ctx2 = {
      beginPath() {}, moveTo() {}, lineTo() {}, quadraticCurveTo() {},
      stroke() {}, clearRect() {}, setTransform() {}, save() {}, restore() {},
      closePath() {}, ellipse() {}, arc() {}, fill() {}, fillRect() {},
    };
    let rect = { left: 0, top: 0, width: 794, height: 1123 };
    const canvas2 = {
      style: {}, width: 0, height: 0,
      getContext: () => ctx2,
      addEventListener(name, fn) { listeners[name] = fn; },
      setPointerCapture() {},
      getBoundingClientRect: () => rect,
    };
    const sandbox2 = { window: { devicePixelRatio: 2 }, console, setTimeout, clearTimeout };
    sandbox2.window.window = sandbox2.window;
    vm.createContext(sandbox2);
    vm.runInContext(src, sandbox2, { filename: 'renderer/draw.js' });
    const eng = new sandbox2.window.DrawEngine(canvas2, { beautify: false });
    eng.resize(794, 1123);
    for (const z of [0.35, 0.82, 1, 1.5, 2.5]) {
      eng.setZoom(z);
      assert(canvas2.style.width === '794px' && canvas2.style.height === '1123px',
        'canvas CSS size at zoom ' + z + ' = ' + canvas2.style.width + 'x' + canvas2.style.height);
      assert(canvas2.width === Math.round(794 * z * 2),
        'backing width at zoom ' + z + ' = ' + canvas2.width);
      // Host sheet transform scales the page by z: the canvas rect
      // on screen is 794z x 1123z, and its four corners must map
      // to the four page corners exactly.
      rect = { left: 100, top: 50, width: 794 * z, height: 1123 * z };
      const corners = [
        [100, 50, 0, 0], [100 + 794 * z, 50, 794, 0],
        [100, 50 + 1123 * z, 0, 1123], [100 + 794 * z, 50 + 1123 * z, 794, 1123],
      ];
      for (const [cx, cy, px, py] of corners) {
        const pos = eng._toPageCoords({ clientX: cx, clientY: cy });
        assert(Math.abs(pos.x - px) < 0.01 && Math.abs(pos.y - py) < 0.01,
          'zoom ' + z + ' corner maps to ' + pos.x + ',' + pos.y + ' want ' + px + ',' + py);
      }
    }
    // End to end: a stroke drawn corner to corner at 82% zoom is
    // stored reaching every edge (spread uses a second engine with
    // the same sizing; scratch maps through its content box).
    eng.setZoom(0.82);
    rect = { left: 0, top: 0, width: 794 * 0.82, height: 1123 * 0.82 };
    eng.loadStrokes([]);
    eng.setTool('pen');
    const ev = (x, y) => ({
      clientX: x * 0.82, clientY: y * 0.82, pointerId: 1, pointerType: 'pen',
      button: 0, pressure: 0.6, timeStamp: Date.now(), preventDefault() {},
    });
    listeners.pointerdown(ev(0, 0));
    listeners.pointermove(ev(794, 0));
    listeners.pointermove(ev(794, 1123));
    listeners.pointermove(ev(0, 1123));
    listeners.pointerup(ev(0, 1123));
    const strokes = eng.getStrokes();
    assert(strokes.length === 1, 'edge stroke not stored: ' + JSON.stringify(strokes));
    const pts = strokes[0].points;
    const xs = pts.map((q) => q.x), ys = pts.map((q) => q.y);
    assert(Math.min(...xs) <= 1 && Math.max(...xs) >= 793 &&
      Math.min(...ys) <= 1 && Math.max(...ys) >= 1122,
      'stroke does not reach all edges: x ' + Math.min(...xs) + '..' + Math.max(...xs) +
      ' y ' + Math.min(...ys) + '..' + Math.max(...ys));
    const appJs = readRepo('renderer/app.js');
    assert(appJs.includes('cv.clientWidth') && appJs.includes('borderX'),
      'scratch paper does not map through its content box');
    return 'canvas covers 794x1123 at zoom 0.35-2.5; corner-to-corner stroke stored';
  });
  check('eraser: untouched stroke is not deleted or densified', () => {
    engine.loadStrokes([longStroke]);
    engine.setSize(10);
    assert(engine.eraseAt(200, 400) === false, 'erase far away reported a change');
    assert(JSON.stringify(engine.getStrokes()) === JSON.stringify([longStroke]),
      'untouched stroke changed');
    assert(engine.canUndo() === false, 'no-op erase pushed history');
  });
  check('eraser: drag repaints coalesce to frames, result identical (1.3.1 lag)', () => {
    // Dense page: 200 strokes. A 40-sample erase drag must not repaint
    // the whole page per sample; model updates immediately, repaint
    // batches to animation frames and flushes on gesture end.
    const dense = [];
    for (let i = 0; i < 200; i++) {
      dense.push({ tool: 'pen', color: '#111111', size: 3,
        points: Array.from({ length: 40 }, (_, k) =>
          ({ x: 60 + k * 4, y: 40 + i * 5, p: 0.5 })) });
    }
    engine.loadStrokes(dense);
    engine.setSize(20);
    let paints = 0;
    const origRedraw = engine.redraw.bind(engine);
    engine.redraw = () => { paints++; origRedraw(); };
    engine.beginEraseGesture(100, 100);
    for (let m = 1; m <= 40; m++) engine.eraseGestureTo(100 + m * 3, 100 + m * 4);
    const paintsDuringDrag = paints;
    engine.endEraseGesture();
    engine.redraw = origRedraw;
    assert(paintsDuringDrag <= 1,
      'erase drag repainted ' + paintsDuringDrag + ' times before gesture end');
    assert(paints >= 1, 'final erase state was never painted');
    const left = engine.getStrokes();
    assert(left.length > 200, 'erase did not split crossed strokes: ' + left.length);
    assert(left.every((st) => st.points.every((q) =>
      Math.hypot(q.x - 160, q.y - 180) > 8)), 'ink remains on the erase path');
    return '40 samples -> <=1 repaint during drag, flush on end, ink removed';
  });
  check('eraser undo: gesture is one step, exact restore + redo, no-op is none', () => {
    engine.loadStrokes([longStroke]);
    engine.setSize(10);
    engine.beginEraseGesture(160, 100);
    engine.eraseGestureTo(200, 100);
    engine.eraseGestureTo(240, 100);
    assert(engine.endEraseGesture() === true, 'changed gesture must report change');
    assert(engine.endEraseGesture() === false, 'double end (leave+up) must be a no-op');
    const erased = JSON.stringify(engine.getStrokes());
    assert(engine.getStrokes().length === 2, 'gesture should split the stroke');
    engine.undo();
    assert(JSON.stringify(engine.getStrokes()) === JSON.stringify([longStroke]),
      'one undo must restore the exact pre-erase strokes');
    assert(engine.canUndo() === false, 'erase gesture pushed more than one step');
    engine.redo();
    assert(JSON.stringify(engine.getStrokes()) === erased, 'redo must reapply the erase');
    // No-op erase drag over empty paper pushes nothing.
    engine.loadStrokes([longStroke]);
    engine.beginEraseGesture(200, 400);
    engine.eraseGestureTo(300, 420);
    assert(engine.endEraseGesture() === false, 'no-op gesture reported a change');
    assert(engine.canUndo() === false, 'no-op erase pushed history');
    assert(JSON.stringify(engine.getStrokes()) === JSON.stringify([longStroke]),
      'no-op erase changed strokes');
    return 'one gesture = one step; exact undo/redo; no-op pushes nothing';
  });
  check('eraser undo: lost pointerup / re-entrant begin keeps each step', () => {
    // The real-world bug: erase, pointerup lost (pen out of range),
    // next touch re-began the gesture and reset the changed flag,
    // so the first erase never reached history and Undo did
    // nothing for it.
    engine.loadStrokes([longStroke]);
    engine.setSize(10);
    engine.beginEraseGesture(200, 100); // erases the middle...
    // ...pointerup lost; next contact begins again over empty paper
    engine.beginEraseGesture(200, 400);
    assert(engine.endEraseGesture() === false, 'second touch erased nothing');
    assert(engine.canUndo() === true, 'first erase never reached history');
    engine.undo();
    assert(JSON.stringify(engine.getStrokes()) === JSON.stringify([longStroke]),
      'undo after lost pointerup must restore the erased ink');
    engine.redo();
    assert(engine.getStrokes().length === 2, 'redo must re-split after lost pointerup');
    // Two changed gestures back to back (lost up between) = two steps.
    engine.loadStrokes([longStroke]);
    engine.beginEraseGesture(140, 100);
    engine.beginEraseGesture(260, 100);
    engine.endEraseGesture();
    engine.undo();
    const mid = engine.getStrokes();
    assert(JSON.stringify(mid) !== JSON.stringify([longStroke]) &&
           mid.flatMap((x) => x.points).some((q) => q.x === 300),
      'first undo should restore only the second erase');
    engine.undo();
    assert(JSON.stringify(engine.getStrokes()) === JSON.stringify([longStroke]),
      'second undo should restore the first erase');
    return 're-entrant begin closes previous gesture as its own step';
  });
  check('eraser undo: tool switch and Cmd+Z mid-gesture', () => {
    engine.loadStrokes([longStroke]);
    engine.setSize(10);
    engine.setTool('eraser');
    engine.beginEraseGesture(200, 100);
    engine.setTool('pen'); // switch mid-gesture closes the erase
    assert(engine.canUndo() === true, 'tool switch lost the erase step');
    engine.undo();
    assert(JSON.stringify(engine.getStrokes()) === JSON.stringify([longStroke]),
      'undo after tool switch must restore ink');
    engine.redo();
    assert(engine.getStrokes().length === 2, 'redo after tool switch must re-erase');
    // Undo pressed while the gesture is still open.
    engine.loadStrokes([longStroke]);
    engine.beginEraseGesture(200, 100);
    engine.undo();
    assert(JSON.stringify(engine.getStrokes()) === JSON.stringify([longStroke]),
      'mid-gesture undo must restore ink');
    engine.redo();
    assert(engine.getStrokes().length === 2, 'redo after mid-gesture undo must re-erase');
    return 'tool switch + mid-gesture undo both keep the erase step';
  });
  check('eraser undo: addStroke (zoom box) and history export/import keep steps', () => {
    engine.loadStrokes([longStroke]);
    engine.setSize(10);
    assert(engine.eraseAt(200, 100) === true, 'erase failed');
    const extra = { tool: 'pen', color: '#111111', size: 3,
      points: [{ x: 50, y: 300, p: 0.5 }, { x: 90, y: 300, p: 0.5 }] };
    assert(engine.addStroke(extra) === true, 'addStroke failed');
    engine.undo();
    assert(engine.getStrokes().length === 2, 'undo should remove only the added stroke');
    engine.undo();
    assert(JSON.stringify(engine.getStrokes()) === JSON.stringify([longStroke]),
      'erase before the zoom-box stroke must still be undoable');
    engine.redo(); engine.redo();
    assert(engine.getStrokes().length === 3, 'redo x2 must replay erase + stroke');
    // Column unmount/remount: history survives via export/import.
    engine.loadStrokes([longStroke]);
    engine.eraseAt(200, 100);
    const erased = engine.getStrokes();
    const hist = engine.exportHistory();
    engine.loadStrokes(erased); // remount resets history...
    assert(engine.canUndo() === false, 'loadStrokes should reset history');
    assert(engine.importHistory(hist) === true, 'importHistory refused matching state');
    engine.undo();
    assert(JSON.stringify(engine.getStrokes()) === JSON.stringify([longStroke]),
      'undo after remount must restore erased ink');
    return 'zoom-box stroke + remount both preserve erase undo';
  });
  check('eraser undo: every surface wired to its own history (static)', () => {
    const app = readRepo('renderer/app.js');
    const html = readRepo('renderer/index.html');
    // Notebook undo/redo wired exactly once, on the active page's
    // unified history (1.5: strokes + text/code/sticker/image).
    assert((app.match(/\$\('btn-undo'\)\.onclick/g) || []).length === 1,
      'btn-undo wired more than once (duplicate wiring bug)');
    assert((app.match(/\$\('btn-redo'\)\.onclick/g) || []).length === 1,
      'btn-redo wired more than once');
    assert(app.includes("$('btn-undo').onclick = () => pageUndoRedo('undo')") &&
           app.includes('function pageUndoRedo') &&
           app.includes('onCommit: engineCommit'),
      'undo button must act on the active page unified history');
    assert(!app.includes('state.engine.undo()') && !app.includes('state.engine.redo()'),
      'undo must never hard-code the left sheet engine');
    // Zoom box: captured engine + addStroke, never loadStrokes.
    const zoom = app.slice(app.indexOf('/* ---------------- zoom box'),
      app.indexOf('/* ---------------- toolbar'));
    assert(zoom.includes('state.zoombox.engine = eng') &&
           zoom.includes('eng.addStroke(stroke)') &&
           !zoom.includes('.loadStrokes('),
      'zoom box must capture its engine and keep history');
    // Whiteboard: snapshot only when ink changed.
    assert(app.includes('if (wb.eraseChanged) wbSnapshot()'),
      'whiteboard no-op erase must not push a duplicate snapshot');
    // Scratch: own history + undo/redo buttons.
    assert(app.includes('function scratchUndo') && app.includes('function scratchRedo') &&
           app.includes('scratchSnapshot()'),
      'scratch paper needs its own undo history');
    assert(html.includes('id="btn-scratch-undo"') && html.includes('id="btn-scratch-redo"'),
      'scratch undo/redo buttons missing');
    // Pin modal: redo beside undo.
    assert(app.includes('pin-draw-redo') && app.includes('engine.redo()'),
      'pin draw modal needs redo');
    return 'notebook/zoom/whiteboard/scratch/pin erase undo all wired';
  });
}

// ------------------------------------------------- (j) pinboard tape CSS
function pinboardChecks() {
  const css = fs.readFileSync(path.join(repoRoot, 'renderer', 'styles.css'), 'utf8');
  check('pinboard: pinned picture has no washi tape (pin only)', () => {
    const m = /\.pin-note-picture::after\{([^}]*)\}/.exec(css);
    assert(m, 'no .pin-note-picture::after rule in styles.css');
    assert(/content:\s*none/.test(m[1]) && /display:\s*none/.test(m[1]),
      'picture tape rule does not remove the tape: ' + m[1]);
    return '.pin-note-picture::after { content:none; display:none }';
  });
  check('pinboard: no window.prompt in renderer (Electron does not support it)', () => {
    const rendererDir = path.join(repoRoot, 'renderer');
    const offenders = [];
    for (const f of listJsFiles(rendererDir)) {
      // Strip block comments first: app.js documents the bug by name.
      const src = fs.readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
      src.split('\n').forEach((line, i) => {
        if (/\bwindow\.prompt\s*\(/.test(line) || /[^.\w]prompt\s*\(/.test(line)) {
          offenders.push(path.relative(repoRoot, f) + ':' + (i + 1) + ' ' + line.trim());
        }
      });
    }
    assert(!offenders.length, 'window.prompt call(s) would throw in Electron: ' + offenders.join('; '));
    return 'no prompt() calls in renderer/*.js';
  });
  check('pinboard: sticky add/edit + whiteboard text use in-app textPromptModal', () => {
    const app = fs.readFileSync(path.join(repoRoot, 'renderer', 'app.js'), 'utf8');
    assert(/function textPromptModal\(/.test(app), 'textPromptModal helper missing');
    const calls = (app.match(/textPromptModal\(\{/g) || []).length;
    assert(calls >= 3, 'expected >=3 textPromptModal call sites (add, edit, whiteboard), got ' + calls);
    const addPin = /\$\('btn-add-pin'\)\.onclick[\s\S]{0,400}?textPromptModal/.test(app);
    assert(addPin, '"+ Sticky note" handler does not open textPromptModal');
    return calls + ' textPromptModal call sites; + Sticky note opens the modal';
  });
  check('pinboard: corner-drag resize handle, text scales with note', () => {
    const app = fs.readFileSync(path.join(repoRoot, 'renderer', 'app.js'), 'utf8');
    for (const needle of ['makePinResizable', 'pin-resize-handle', 'applyPinNoteSize',
      'PIN_NOTE_MIN_W', 'PIN_NOTE_MAX_W', 'PIN_NOTE_MIN_H', 'PIN_NOTE_MAX_H',
      'Drag to resize this note']) {
      assert(app.includes(needle), 'resize wiring missing: ' + needle);
    }
    // Font size derives from note width (text scales with the note).
    assert(/node\.style\.fontSize[\s\S]{0,160}PIN_NOTE_DEFAULT_W/.test(app),
      'pin text does not scale with note width');
    // Resize persists through updatePinNote and drag-move ignores the handle.
    assert(app.includes('Organizer.updatePinNote(note.id, { w: note.w, h: note.h })'),
      'resize does not persist w/h');
    assert(app.includes("closest('.pin-resize-handle')"),
      'drag-move does not ignore the resize handle');
    assert(/\.pin-resize-handle\{[^}]*cursor:nwse-resize/.test(css),
      'resize handle CSS missing');
    assert(/\.pin-note \.pin-text\{[^}]*max-height:100%/.test(css),
      'pin text must fill the resized note (max-height:100%)');
    return 'handle + scaled text + persisted w/h wired';
  });
  check('pinboard: text sticky has NO washi tape, pin only (owner 0.6.1)', () => {
    assert(/\.pin-note::after\{content:none/.test(css),
      'sticky washi must be disabled (.pin-note::after content:none)');
    assert(/\.pin-note::before\{[^}]*--pin-head/.test(css),
      'push-pin rule (.pin-note::before) missing');
    return 'no tape on stickies; glossy pin only';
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
  const appSrc = fs.readFileSync(path.join(repoRoot, 'renderer', 'app.js'), 'utf8') +
    '\n' + fs.readFileSync(path.join(repoRoot, 'renderer', 'ai.js'), 'utf8');
  const storeSrc = fs.readFileSync(path.join(repoRoot, 'renderer', 'storage.js'), 'utf8');
  const preloadSrc = fs.readFileSync(path.join(repoRoot, 'preload.js'), 'utf8');
  const mainSrc = fs.readFileSync(path.join(repoRoot, 'main.js'), 'utf8');

  // preload: method name -> channel, grouped by area.
  const exposed = {}; // "area.method" -> channel
  const areaRe = /(\w+):\s*\{([\s\S]*?)\n  \},/g;
  let m;
  while ((m = areaRe.exec(preloadSrc)) !== null) {
    const area = m[1]; const body = m[2];
    const methRe = /(\w+):\s*\([^)]*\)\s*=>\s*(?:ipcRenderer\.invoke|invokeStreaming)\('([^']+)'|(\w+):\s*\([^)]*\)\s*=>\s*\{[\s\S]*?ipcRenderer\.invoke\('([^']+)'/g;
    let mm;
    while ((mm = methRe.exec(body)) !== null) exposed[`${area}.${mm[1] || mm[3]}`] = mm[2] || mm[4];
  }
  const handled = new Set([...mainSrc.matchAll(/ipcMain\.handle\('([^']+)'/g)].map((x) => x[1]));

  const called = new Set();
  for (const x of appSrc.matchAll(/window\.macNotes\.(\w+)\.(\w+)/g)) called.add(`${x[1]}.${x[2]}`);
  for (const x of appSrc.matchAll(/(?<![\w$.])Store\.(\w+)/g)) called.add(`storage.${x[1]}`);
  for (const x of appSrc.matchAll(/(?<![\w$.])Organizer\.(\w+)/g)) called.add(`organizer.${x[1]}`);
  for (const x of storeSrc.matchAll(/bridge\(\)\.(\w+)/g)) called.add(`storage.${x[1]}`);
  for (const x of storeSrc.matchAll(/orgBridge\(\)\.(\w+)/g)) called.add(`organizer.${x[1]}`);
  for (const x of appSrc.matchAll(/callAi(?:Stream)?\('(\w+)'/g)) called.add(`ai.${x[1]}`);

  check('ipc: every renderer call has preload exposure + main handler', () => {
    const bad = [];
    for (const c of [...called].sort()) {
      if (!exposed[c]) bad.push(`${c} (not exposed in preload.js)`);
      else if (!handled.has(exposed[c])) bad.push(`${c} (channel '${exposed[c]}' has no ipcMain.handle)`);
    }
    assert(bad.length === 0, 'mismatches: ' + bad.join('; '));
    return `${called.size} calls verified (${[...called].sort().join(', ')})`;
  });
  check('ipc: no duplicate ipcMain.handle channel', () => {
    const chans = [...mainSrc.matchAll(/ipcMain\.handle\('([^']+)'/g)].map((x) => x[1]);
    const dup = chans.filter((c, i) => chans.indexOf(c) !== i);
    assert(dup.length === 0, 'duplicate channels: ' + [...new Set(dup)].join(', '));
    return chans.length + ' channels, no duplicates';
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
      if (entry.startsWith('!')) continue; // exclusion pattern, nothing to exist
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

// ------------------------------------------------- (g) round 3: A4 pages
// A4 = 210x297mm. At 96 CSS px/inch that is 793.7x1122.5 -> 794x1123 px;
// in PDF points (72/inch) it is 595.3x841.9 -> 595x842pt. Notebook pages
// are always this size; there is no page-size choice in the UI.
const A4_W = 794;
const A4_H = 1123;

function readRepo(rel) {
  return fs.readFileSync(path.join(repoRoot, rel), 'utf8');
}

function a4Checks() {
  const appSrc = readRepo('renderer/app.js');
  const drawSrc = readRepo('renderer/draw.js');
  const htmlSrc = readRepo('renderer/index.html');
  const cssSrc = readRepo('renderer/styles.css');
  const mainSrc = readRepo('main.js');

  check('a4: app.js PAGE_W/PAGE_H are 794x1123', () => {
    const m = appSrc.match(/const PAGE_W = (\d+), PAGE_H = (\d+);/);
    assert(m, 'PAGE_W/PAGE_H declaration not found in renderer/app.js');
    assert(Number(m[1]) === A4_W && Number(m[2]) === A4_H,
      `PAGE_W/PAGE_H = ${m[1]}x${m[2]}, expected ${A4_W}x${A4_H}`);
    const ratio = A4_W / A4_H;
    assert(Math.abs(ratio - 210 / 297) < 0.001, 'ratio ' + ratio + ' is not A4 (210/297)');
    return '794x1123, ratio ' + ratio.toFixed(5) + ' vs A4 ' + (210 / 297).toFixed(5);
  });

  check('a4: draw.js defaults + engine instance are 794x1123', () => {
    const w = drawSrc.match(/var DEFAULT_PAGE_W = (\d+);/);
    const h = drawSrc.match(/var DEFAULT_PAGE_H = (\d+);/);
    assert(w && h, 'DEFAULT_PAGE_W/H not found in renderer/draw.js');
    assert(Number(w[1]) === A4_W && Number(h[1]) === A4_H,
      `DEFAULT_PAGE_W/H = ${w[1]}x${h[1]}, expected ${A4_W}x${A4_H}`);
    // Behavioural: a fresh engine (no resize call) starts A4, and the
    // app's resize(PAGE_W, PAGE_H) keeps it A4 at zoom 1 / DPR 1.
    const ctx = {
      beginPath() {}, moveTo() {}, lineTo() {}, quadraticCurveTo() {},
      stroke() {}, clearRect() {}, setTransform() {}, save() {}, restore() {},
    };
    const canvas = {
      style: {}, width: 0, height: 0,
      getContext: () => ctx, addEventListener() {}, setPointerCapture() {},
      getBoundingClientRect: () => ({ left: 0, top: 0, width: A4_W, height: A4_H }),
    };
    const sandbox = { window: { devicePixelRatio: 1 }, console, setTimeout, clearTimeout };
    sandbox.window.window = sandbox.window;
    vm.createContext(sandbox);
    vm.runInContext(drawSrc, sandbox, { filename: 'renderer/draw.js' });
    const engine = new sandbox.window.DrawEngine(canvas, {});
    assert(engine.pageW === A4_W && engine.pageH === A4_H,
      `engine pageW/pageH = ${engine.pageW}x${engine.pageH} before resize`);
    engine.resize(A4_W, A4_H); // what app.js ensureEngine() does
    assert(canvas.width === A4_W && canvas.height === A4_H,
      `canvas backing store = ${canvas.width}x${canvas.height} at zoom 1, DPR 1`);
    return 'defaults, fresh engine and resized canvas all 794x1123';
  });

  check('a4: storage seeds/adds/inserts only 794x1123 pages (dims forced)', () => {
    const storage = require(path.join(repoRoot, 'main', 'storage.js'));
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'macnotes-qa-a4-'));
    try {
      const bc = storage.createBookcase(tmp, 'QA A4');
      const nb = storage.createNotebook(tmp, bc.id, 'QA A4 Notebook');
      const added = storage.addPage(tmp, bc.id, nb.id, 'blank', null);
      const inserted = storage.insertPage(tmp, bc.id, nb.id, 0, 'blank', null);
      const pdfPage = storage.addPage(tmp, bc.id, nb.id, 'pdf',
        { file: 'assets/book.pdf', pageIndex: 0 });
      for (const [label, page] of [['addPage', added], ['insertPage', inserted], ['pdf page', pdfPage]]) {
        assert(page.width === A4_W && page.height === A4_H,
          `${label} page is ${page.width}x${page.height}, expected ${A4_W}x${A4_H}`);
      }
      // A savePage payload carrying non-A4 dims must not stick: pages have
      // no size choice, so normalizePage forces A4 on save and on read.
      const got = storage.getNotebook(tmp, bc.id, nb.id);
      assert(got.pages.length === 4, 'expected 4 pages, got ' + got.pages.length);
      for (const page of got.pages) {
        assert(page.width === A4_W && page.height === A4_H,
          `stored page ${page.id} is ${page.width}x${page.height}`);
      }
      const victim = { ...got.pages[0], width: 612, height: 792 }; // US Letter
      storage.savePage(tmp, bc.id, nb.id, victim);
      const back = storage.getNotebook(tmp, bc.id, nb.id).pages
        .find((p) => p.id === victim.id);
      assert(back.width === A4_W && back.height === A4_H,
        `savePage kept ${back.width}x${back.height}, expected forced ${A4_W}x${A4_H}`);
      return 'seed + addPage + insertPage + pdf page A4; Letter dims forced back to A4';
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  check('a4: index.html paper canvas + styles.css page box are 794x1123', () => {
    const m = htmlSrc.match(/<canvas id="paper-canvas" width="(\d+)" height="(\d+)"/);
    assert(m, 'paper-canvas with explicit width/height not found in index.html');
    assert(Number(m[1]) === A4_W && Number(m[2]) === A4_H,
      `paper-canvas = ${m[1]}x${m[2]}, expected ${A4_W}x${A4_H}`);
    const mr = htmlSrc.match(/<canvas id="paper-canvas-r" width="(\d+)" height="(\d+)"/);
    assert(mr && Number(mr[1]) === A4_W && Number(mr[2]) === A4_H,
      'spread right paper-canvas-r missing or not 794x1123 in index.html');
    for (const sel of ['#page-wrap,#page-wrap-r',
      '#paper-canvas,#pdf-canvas,#draw-canvas,#paper-canvas-r,#pdf-canvas-r,#draw-canvas-r']) {
      const rule = cssSrc.match(new RegExp(
        sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\{[^}]*width:(\\d+)px;height:(\\d+)px'));
      assert(rule, `no width/height rule for ${sel} in styles.css`);
      assert(Number(rule[1]) === A4_W && Number(rule[2]) === A4_H,
        `${sel} = ${rule[1]}x${rule[2]}px, expected ${A4_W}x${A4_H}px`);
    }
    return 'both spread sheets + stacked canvases all 794x1123';
  });

  check('a4: no page-size choice UI (index.html + app.js)', () => {
    // Pen-size sliders (#size-range) are fine; a page/paper SIZE picker is
    // not. Flag size names, page-size wording, and size-picker ids.
    // \b before page/paper so the PDF.getPageSize() API (reading a source
    // PDF's size to scale it onto the A4 page) is not flagged as a picker.
    // "letter spacing" (text-box formatting) is not the Letter paper size.
    const banned = /\b(A3|A5|Legal|Tabloid)\b|\bletter\b(?![-\s](spacing|range|label)\b)|\bpage[-_ ]?size|\bpaper[-_ ]?size|khổ giấy/i;
    const offenders = [];
    for (const [rel, src] of [['renderer/index.html', htmlSrc], ['renderer/app.js', appSrc]]) {
      src.split('\n').forEach((line, i) => {
        if (banned.test(line)) offenders.push(`${rel}:${i + 1}: ${line.trim().slice(0, 90)}`);
      });
    }
    assert(offenders.length === 0, 'page-size choice found: ' + offenders.join(' | '));
    return 'no A3/A5/Letter/Legal/page-size picker; pages are auto-A4';
  });

  check('a4: Paper.draw called at PAGE_W x page height (A4 normal, ratio PDF)', () => {
    // paper.js itself is size-agnostic (draw(ctx, w, h, paper)); every
    // caller in app.js must pass the A4 page dims (thumbnails scale the
    // ctx first, then still draw in PAGE_W/PAGE_H coordinates).
    // Line-based (args contain nested parens, e.g. cv.getContext('2d')).
    const callLines = appSrc.split('\n')
      .map((line, i) => ({ line: line.trim(), n: i + 1 }))
      .filter(({ line }) => line.includes('Paper.draw('));
    assert(callLines.length > 0, 'no Paper.draw calls found in app.js');
    // Width always PAGE_W; height is PAGE_H or a page-height variable
    // (pageHOf: A4 for normal pages, true ratio for PDF pages).
    const bad = callLines.filter(({ line }) =>
      !/Paper\.draw\(.*,\s*PAGE_W,\s*(PAGE_H|h|pageH|thumbH|pageHOf\([^)]*\))\s*,/.test(line));
    assert(bad.length === 0, 'Paper.draw called with non-page dims: ' +
      bad.map(({ line, n }) => `app.js:${n}: ${line.slice(0, 90)}`).join(' | '));
    return `${callLines.length} Paper.draw call sites, all PAGE_W x page height`;
  });

  check('a4: PNG export composites 794 wide, A4 normal / true ratio PDF', () => {
    const fn = appSrc.match(/async function compositePageLayers\(page, opts\) \{([\s\S]*?)\n  \}/);
    assert(fn, 'compositePageLayers not found in app.js');
    assert(/const k = opts\.scale \|\| 1;/.test(fn[1]) &&
      /bottom\.width = Math\.round\(PAGE_W \* k\); bottom\.height = Math\.round\(pageH \* k\);/.test(fn[1]) &&
      /heightForPdfSize\(psize\.width, psize\.height\)/.test(fn[1]),
      'composite layers are not PAGE_W x pageH (PDF ratio) at scale 1');
    assert(/compositePageCanvas\(page, 2\)/.test(appSrc),
      'presentation mode does not composite at 2x');
    assert(/exportCurrentPagePng[\s\S]*?resolveExportProfileName[\s\S]*?exportPagePngCanvas\(currentPage\(\),\s*\{ footer: true, footerName \}\)/.test(appSrc),
      'exportCurrentPagePng does not export the PNG canvas (with profile footer)');
    // 1.5: only inserted images gain resolution in PNG export — the
    // base layers are nearest-neighbour enlarged, never re-rendered.
    assert(/function exportImageScale\(images, pageH\)/.test(appSrc) &&
      /ctx\.imageSmoothingEnabled = false;/.test(appSrc) &&
      /naturalWidth \/ it\.w/.test(appSrc),
      'PNG export does not keep inserted images at native resolution');
    // 794x1123 px at 96dpi = 210.0x297.0mm; ratio checked in check 1 above.
    return 'PNG base 794 wide (images native-res); normal pages 794x1123, PDF pages keep ratio';
  });

  check('thumbs: overview paints images/stickers/text/code/ink (1.5)', () => {
    assert(/function paintPageThumb\(cv, page, big, fontsReady\)/.test(appSrc) &&
      /renderStrokesTo\(ctx, page\.strokes \|\| \[\], 1\);[\s\S]*?for \(const img of page\.images \|\| \[\]\)/.test(appSrc) &&
      /drawStickerTo\(ctx, st, im\)/.test(appSrc) &&
      /drawTextsAndCodeTo\(ctx, page\);/.test(appSrc),
      'thumbnail does not paint ink + images + stickers + text/code');
    assert(/thumbImageFor\(img, repaint\)/.test(appSrc),
      'thumbnail images do not repaint in layer order once loaded');
    return 'thumbnail layer order paper/ink/images/stickers/text/code';
  });

  check('a4: PDF export A4 sheets, images keep page ratio (no stretch)', () => {
    const m = mainSrc.match(/printToPDF\(\{([\s\S]*?)\}\)/);
    assert(m, 'printToPDF call not found in main.js');
    assert(/pageSize:\s*'A4'/.test(m[1]), "printToPDF pageSize is not 'A4': " + m[1].trim());
    assert(/marginType:\s*'none'/.test(m[1]),
      'printToPDF margins not none — default margins clip the full-bleed A4 image');
    assert(/const mmH = Math\.min\(297, 210 \* sheet\.pageH \/ PAGE_W\);/.test(appSrc) &&
      /const mmW = mmH \* PAGE_W \/ sheet\.pageH;/.test(appSrc) &&
      /layerImg\(it\.src,/.test(appSrc),
      'PDF export images must fit the A4 sheet in mm keeping their ratio ' +
      '(px sizing let print layout crop the footer / clip pages)');
    const css = readRepo('renderer/styles.css');
    assert(/@media print\{[\s\S]*?html,body\{height:auto!important;overflow:visible!important/.test(css),
      'print CSS must un-clip html/body (overflow:hidden clipped the ' +
      'print root to one page and cropped the footer)');
    assert(appSrc.includes('im.decode()'),
      'PDF export must await image decode before printToPDF');
    // A4 in points: 210mm/25.4*72 = 595.3, 297mm/25.4*72 = 841.9.
    // The 794x1123px images at 96dpi are 595.5x842.3pt — A4 within
    // rounding, so they fill the printToPDF A4 page edge to edge.
    const ptW = A4_W / 96 * 72;
    const ptH = A4_H / 96 * 72;
    assert(Math.abs(ptW - 595.3) < 1 && Math.abs(ptH - 841.9) < 1,
      `image size ${ptW}x${ptH}pt is not A4`);
    return `pageSize 'A4' (=595x842pt), margins none, images ratio-fit in mm ` +
      `(normal page =${ptW.toFixed(1)}x${ptH.toFixed(1)}pt @96dpi)`;
  });
}

// ------------------------------------------- (h) round 3: English UI only
// Vietnamese diacritics live in Latin Extended-A/B (ă đ ê ô ơ ư, U+00C0-024F)
// and Latin Extended Additional (toned vowels, U+1E00-1EFF). '×'/'÷' are
// excluded (legit in English UI, e.g. "794 × 1123"). Emoji, curly quotes
// and '·'/'…' are below U+00C0 and never flagged.
function hasVietnameseDiacritics(s) {
  for (const ch of s) {
    const c = ch.codePointAt(0);
    if (c === 0x00d7 || c === 0x00f7) continue; // × ÷
    if ((c >= 0x00c0 && c <= 0x024f) || (c >= 0x1e00 && c <= 0x1eff)) return true;
  }
  return false;
}

// Extract string literals ('...', "...", `...` literal parts) with line
// numbers, skipping comments and regex literals (a regex may contain
// quote characters, e.g. /[\\/:*?"<>|]/g in app.js export naming).
function jsStringLiterals(src) {
  const out = [];
  let i = 0; let line = 1; let lastSig = ''; let lastWord = '';
  const regexAllowed = () => lastSig === '' ||
    '({[,;:=!&|?+-*%<>^~'.includes(lastSig) ||
    ['return', 'typeof', 'case', 'in', 'of', 'new', 'delete', 'void', 'instanceof'].includes(lastWord);
  while (i < src.length) {
    const c = src[i]; const n = src[i + 1] || '';
    if (c === '\n') { line++; i++; continue; }
    if (c === '/' && n === '/') { while (i < src.length && src[i] !== '\n') i++; continue; }
    if (c === '/' && n === '*') {
      i += 2;
      while (i < src.length && !(src[i] === '*' && src[i + 1] === '/')) {
        if (src[i] === '\n') line++;
        i++;
      }
      i += 2; continue;
    }
    if (c === '/' && regexAllowed()) { // regex literal: skip it whole
      i++;
      let inClass = false;
      while (i < src.length && src[i] !== '\n') {
        if (src[i] === '\\') { i += 2; continue; }
        if (src[i] === '[') inClass = true;
        else if (src[i] === ']') inClass = false;
        else if (src[i] === '/' && !inClass) { i++; break; }
        i++;
      }
      while (i < src.length && /[a-z]/i.test(src[i])) i++; // flags
      lastSig = ')'; lastWord = ''; continue;
    }
    if (c === "'" || c === '"' || c === '`') {
      const q = c; const startLine = line; let s = ''; i++;
      while (i < src.length) {
        const ch = src[i];
        if (ch === '\\') { s += src[i + 1] || ''; i += 2; continue; }
        if (q === '`' && ch === '$' && src[i + 1] === '{') {
          // Template interpolation: keep only the literal parts.
          let depth = 1; i += 2;
          while (i < src.length && depth > 0) {
            if (src[i] === '{') depth++;
            else if (src[i] === '}') depth--;
            if (src[i] === '\n') line++;
            i++;
          }
          continue;
        }
        if (ch === q) { i++; break; }
        if (ch === '\n') { line++; if (q !== '`') break; }
        s += ch; i++;
      }
      out.push({ line: startLine, text: s });
      lastSig = ')'; lastWord = ''; continue;
    }
    if (/[A-Za-z_$]/.test(c)) {
      let w = '';
      while (i < src.length && /[\w$]/.test(src[i])) w += src[i++];
      lastWord = w; lastSig = 'x'; continue;
    }
    if (!/\s/.test(c)) { lastSig = c; lastWord = ''; }
    i++;
  }
  return out;
}

// Visible HTML strings: text nodes + attribute values, with line numbers.
function htmlStrings(src) {
  const out = [];
  const stripped = src.replace(/<!--[\s\S]*?-->/g, (m) => m.replace(/[^\n]/g, ' '));
  const lineOf = (idx) => stripped.slice(0, idx).split('\n').length;
  for (const m of stripped.matchAll(/>([^<]+)</g)) {
    const t = m[1].trim();
    if (t) out.push({ line: lineOf(m.index), text: t });
  }
  for (const m of stripped.matchAll(/([\w-]+)="([^"]*)"/g)) {
    out.push({ line: lineOf(m.index), text: `${m[1]}="${m[2]}"` });
  }
  return out.sort((a, b) => a.line - b.line);
}

function englishUiChecks() {
  // Full-English app: UI strings, defaults and demo seeds alike. Scans
  // string literals in every app/demo JS file (user-entered text is
  // data, never a literal, so it cannot false-positive), visible HTML
  // strings, and README lines. Excludes this harness itself (it holds
  // Vietnamese test patterns) and docs/TEST-REPORT.md (historical).
  check('english-ui: no Vietnamese diacritics in UI/default/demo strings + README', () => {
    const offenders = [];
    for (const s of htmlStrings(readRepo('renderer/index.html'))) {
      if (hasVietnameseDiacritics(s.text)) {
        offenders.push(`renderer/index.html:${s.line}: ${JSON.stringify(s.text)}`);
      }
    }
    const jsFiles = [
      'renderer/app.js', 'renderer/pixel-home.js', 'renderer/paper.js',
      'renderer/palettes.js', 'renderer/draw.js', 'renderer/pdf.js',
      'renderer/storage.js', 'renderer/ai.js', 'renderer/music.js',
      'renderer/spread.js', 'main.js', 'main/storage.js',
      'renderer/storage.js', 'renderer/ai.js', 'renderer/study.js', 'main.js', 'main/storage.js',
      'main/organizer.js', 'main/updater.js', 'main/ai.js',
      'tools/render-pixel-demo.js',
    ];
    for (const file of jsFiles) {
      for (const s of jsStringLiterals(readRepo(file))) {
        if (hasVietnameseDiacritics(s.text)) {
          offenders.push(`${file}:${s.line}: ${JSON.stringify(s.text)}`);
        }
      }
    }
    readRepo('README.md').split('\n').forEach((line, i) => {
      if (hasVietnameseDiacritics(line)) {
        offenders.push(`README.md:${i + 1}: ${JSON.stringify(line.trim())}`);
      }
    });
    if (offenders.length > 0) {
      console.log(`  english-ui offenders (${offenders.length}):`);
      for (const o of offenders) console.log('    ' + o);
    }
    assert(offenders.length === 0,
      `${offenders.length} Vietnamese string(s) remain (listed above)`);
    return `all UI/default/demo strings (${jsFiles.length} JS files + index.html) ` +
      'and README are diacritic-free';
  });
}


// ------------------------------------------------------- (k) AI (Gemini)
// Mocked Gemini only: fetchImpl is injected, so no real API call is
// made and the only "key" is a fake test string in a temp dir.
async function aiChecks() {
  const ai = require(path.join(repoRoot, 'main', 'ai.js'));
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'macnotes-qa-ai-'));
  const FAKE_KEY = 'TESTKEY-fake-1234567890';
  const okResponse = (text) => ({
    ok: true, status: 200,
    json: async () => ({ candidates: [{ content: { parts: [{ text }] } }] }),
  });
  try {
    await check('ai: status without config = not set up, primary model, no key leaked', () => {
      const status = ai.getAiStatus(tmp);
      assert(status.configured === false, 'configured should be false: ' + JSON.stringify(status));
      assert(status.model === 'gemini-3.5-flash', 'primary model = ' + status.model);
      assert(!('geminiApiKey' in status) && !('key' in status), 'status must not carry a key field');
      return 'configured:false, model gemini-3.5-flash';
    });
    await check('ai: no key -> friendly "ask Mie" error, no fetch attempted', async () => {
      let fetched = false;
      let threw = null;
      try {
        await ai.summarize(tmp, { text: 'notes' }, { fetchImpl: async () => { fetched = true; } });
      } catch (err) { threw = err; }
      assert(threw && threw.code === 'AI_NOT_CONFIGURED', 'expected AI_NOT_CONFIGURED, got ' + threw);
      assert(/ask Mie to set it up/.test(threw.message), 'message should ask Mie: ' + threw.message);
      assert(!fetched, 'fetch must not run without a key');
      return threw.message;
    });
    await check('ai: setAiKey writes ai-config.json 0600, status hides key, clear works', () => {
      let threw = null;
      try { ai.setAiKey(tmp, 'has spaces in it ok'); } catch (err) { threw = err; }
      assert(threw, 'key with spaces should be rejected');
      const status = ai.setAiKey(tmp, FAKE_KEY);
      assert(status.configured === true, 'configured should be true after setAiKey');
      assert(!JSON.stringify(status).includes(FAKE_KEY), 'status leaked the key');
      const file = path.join(tmp, 'ai-config.json');
      assert(JSON.parse(fs.readFileSync(file, 'utf8')).geminiApiKey === FAKE_KEY, 'config file mismatch');
      if (process.platform !== 'win32') {
        assert((fs.statSync(file).mode & 0o777) === 0o600,
          'ai-config.json mode = ' + (fs.statSync(file).mode & 0o777).toString(8) + ', want 600');
      }
      return 'ai-config.json written owner-only; status shows configured only';
    });
    await check('ai: recognize sends page image + key header to gemini-3.5-flash (mocked)', async () => {
      const calls = [];
      const fetchImpl = async (url, opts) => { calls.push({ url, opts }); return okResponse('transcribed notes'); };
      const out = await ai.recognizeHandwriting(tmp, 'aGVsbG8=', { fetchImpl });
      assert(out.text === 'transcribed notes' && out.model === 'gemini-3.5-flash', JSON.stringify(out));
      assert(calls.length === 1 && calls[0].url.includes('/models/gemini-3.5-flash:generateContent'),
        'url = ' + (calls[0] && calls[0].url));
      assert(!calls[0].url.includes(FAKE_KEY), 'key must not ride in the URL');
      assert(calls[0].opts.headers['x-goog-api-key'] === FAKE_KEY, 'key header missing');
      const body = JSON.parse(calls[0].opts.body);
      const parts = body.contents[0].parts;
      assert(parts.some((part) => part.inline_data && part.inline_data.mime_type === 'image/png' &&
        part.inline_data.data === 'aGVsbG8='), 'image part missing: ' + JSON.stringify(parts));
      assert(/Transcribe ALL handwriting/.test(parts[0].text), 'transcription prompt missing');
      return 'vision request shape verified against mock';
    });
    await check('ai: 404 on primary model falls back down the chain (mocked)', async () => {
      const urls = [];
      const fetchImpl = async (url) => {
        urls.push(url);
        if (url.includes('gemini-3.5-flash')) {
          return { ok: false, status: 404, json: async () => ({ error: { message: 'model not found' } }) };
        }
        return okResponse('fallback answer');
      };
      const out = await ai.summarize(tmp, { scope: 'page', title: 'DSA', text: 'Big-O notes' }, { fetchImpl });
      assert(out.text === 'fallback answer' && out.model === 'gemini-2.5-flash', JSON.stringify(out));
      assert(urls.length === 2, 'expected 2 attempts, got ' + urls.length);
      return 'gemini-3.5-flash 404 -> gemini-2.5-flash answered';
    });
    await check('ai: 429/403 on primary model fall back; total failure names the chain (mocked)', async () => {
      for (const status of [429, 403]) {
        const fetchImpl = async (url) => url.includes('gemini-3.5-flash')
          ? { ok: false, status, json: async () => ({ error: { message: 'unavailable on this key' } }) }
          : okResponse('fallback answer');
        const out = await ai.summarize(tmp, { scope: 'page', title: 'DSA', text: 'Big-O notes' }, { fetchImpl });
        assert(out.model === 'gemini-2.5-flash', status + ' should fall back: ' + JSON.stringify(out));
      }
      let threw = null;
      try {
        await ai.summarize(tmp, { scope: 'page', title: 'DSA', text: 'Big-O notes' }, {
          fetchImpl: async () => ({ ok: false, status: 404,
            json: async () => ({ error: { message: 'model not found' } }) }),
        });
      } catch (e) { threw = e; }
      assert(threw && /gemini-3\.5-flash → gemini-2\.5-flash → gemini-2\.0-flash/.test(threw.message),
        'total failure must name the tried chain: ' + (threw && threw.message));
      return '429/403 fall back to gemini-2.5-flash; all-fail error names every model tried';
    });
    await check('ai: summarize + chat prompts carry notebook text and history (mocked)', async () => {
      const bodies = [];
      const fetchImpl = async (url, opts) => { bodies.push(JSON.parse(opts.body)); return okResponse('ok'); };
      await ai.summarize(tmp, { scope: 'notebook', title: 'OS', text: 'Paging and TLB notes' }, { fetchImpl });
      await ai.chatAboutNotebook(tmp, {
        title: 'OS', text: 'Paging and TLB notes',
        history: [{ role: 'user', text: 'What is paging?' }, { role: 'model', text: 'Earlier answer' }],
        question: 'And the TLB?',
      }, { fetchImpl });
      const sumPrompt = bodies[0].contents[0].parts[0].text;
      const chatPrompt = bodies[1].contents[0].parts[0].text;
      assert(sumPrompt.includes('Paging and TLB notes') && /same language/.test(sumPrompt),
        'summary prompt missing notes/language rule');
      assert(chatPrompt.includes('Paging and TLB notes') && chatPrompt.includes('What is paging?') &&
        chatPrompt.includes('And the TLB?'), 'chat prompt missing text/history/question');
      let threw = null;
      try { await ai.chatAboutNotebook(tmp, { text: '  ', question: 'hi' }, { fetchImpl }); }
      catch (err) { threw = err; }
      assert(threw && /Recognize the handwriting first/.test(threw.message),
        'empty notebook should steer to recognition: ' + (threw && threw.message));
      return 'prompts verified; empty-text guard steers to recognition';
    });
    await check('ai: streaming deltas arrive progressively; fallback when unsupported (mocked)', async () => {
      const sse = (events, delayMs) => {
        const enc = new TextEncoder();
        let i = 0;
        const body = new ReadableStream({
          async pull(controller) {
            if (i >= events.length) { controller.close(); return; }
            await new Promise((r) => setTimeout(r, delayMs));
            const line = 'data: ' + JSON.stringify(events[i++]) + '\n\n';
            controller.enqueue(enc.encode(line.slice(0, 7))); // split mid-event
            controller.enqueue(enc.encode(line.slice(7)));
          },
        });
        return { ok: true, status: 200,
          headers: { get: () => 'text/event-stream' }, body,
          json: async () => null };
      };
      const geminiEvent = (text) => ({ candidates: [{ content: { parts: [{ text }] } }] });
      const chunks = [];
      const t0 = Date.now();
      let ttft = null;
      const urls = [];
      const out = await ai.chatAboutNotebook(tmp,
        { text: 'Paging notes', question: 'What is paging?' }, {
          fetchImpl: async (url) => {
            urls.push(url);
            return sse([geminiEvent('Pag'), geminiEvent('ing is **virtual** memory.')], 25);
          },
          onChunk: (d) => { if (ttft === null) ttft = Date.now() - t0; chunks.push(d); },
        });
      const total = Date.now() - t0;
      assert(urls[0].includes(':streamGenerateContent?alt=sse'), 'stream url = ' + urls[0]);
      assert(chunks.join('') === 'Paging is **virtual** memory.' && chunks.length === 2,
        'chunks wrong: ' + JSON.stringify(chunks));
      assert(out.text === 'Paging is **virtual** memory.' && out.model === 'gemini-3.5-flash',
        'streamed result wrong: ' + JSON.stringify(out));
      assert(ttft !== null && ttft < total, 'first token must precede completion');
      // Summarize streams on the same path.
      const sumChunks = [];
      const sum = await ai.summarize(tmp, { text: 'Paging notes' }, {
        fetchImpl: async () => sse([geminiEvent('- **Paging**')], 1),
        onChunk: (d) => sumChunks.push(d),
      });
      assert(sum.text === '- **Paging**' && sumChunks.length === 1, 'summarize stream wrong');
      // A 400 that is really auth must NOT silently retry
      // non-streaming: Gemini reports a bad key as 400
      // INVALID_ARGUMENT / API_KEY_INVALID. One call, error surfaces
      // (the mock would happily answer a non-streaming retry).
      let authCalls = 0;
      let authThrew = null;
      try {
        await ai.chatAboutNotebook(tmp, { text: 'notes', question: 'q?' }, {
          fetchImpl: async (url) => {
            authCalls++;
            if (url.includes(':streamGenerateContent')) {
              return { ok: false, status: 400,
                headers: { get: () => 'application/json' },
                json: async () => ({ error: { code: 400,
                  message: 'API key not valid. Please pass a valid API key.',
                  status: 'INVALID_ARGUMENT',
                  details: [{ reason: 'API_KEY_INVALID' }] } }) };
            }
            return okResponse('plain answer that must never be requested');
          },
          onChunk: () => {},
        });
      } catch (e) { authThrew = e; }
      assert(authThrew && /API_KEY_INVALID/.test(authThrew.message) &&
        /refused the API key/.test(authThrew.message),
        'gemini auth 400 must surface: ' + (authThrew && authThrew.message));
      assert(authCalls === 1, 'gemini auth 400 retried non-streaming: calls=' + authCalls);
      // OpenAI-compatible server that rejects stream:true -> one
      // plain retry, answer emitted as a single chunk.
      const dir2 = fs.mkdtempSync(path.join(os.tmpdir(), 'macnotes-qa-ai-oai-'));
      try {
        fs.writeFileSync(path.join(dir2, 'ai-config.json'),
          JSON.stringify({ provider: 'openai', apiKey: 'sk-test-1234567890' }));
        let calls = 0;
        const fbChunks = [];
        const fb = await ai.chatAboutNotebook(dir2,
          { text: 'notes', question: 'q?' }, {
            fetchImpl: async (url, opts) => {
              calls++;
              if (JSON.parse(opts.body).stream) {
                return { ok: false, status: 400,
                  headers: { get: () => 'application/json' },
                  json: async () => ({ error: { message: 'stream unsupported' } }) };
              }
              return { ok: true, status: 200,
                headers: { get: () => 'application/json' },
                json: async () => ({ model: 'm',
                  choices: [{ message: { content: 'plain answer' } }] }) };
            },
            onChunk: (d) => fbChunks.push(d),
          });
        assert(calls === 2 && fb.text === 'plain answer' &&
          fbChunks.join('') === 'plain answer',
          'fallback wrong: calls=' + calls + ' ' + JSON.stringify(fb));
        // Same gate on the OpenAI-compatible path: auth reported as
        // 400 invalid_api_key surfaces after one call (no silent
        // non-streaming retry), a generic 400 likewise, while a 400
        // naming the stream parameter still falls back.
        const oai400 = async (payload) => {
          let n = 0; let threw = null; let out = null;
          try {
            out = await ai.chatAboutNotebook(dir2,
              { text: 'notes', question: 'q?' }, {
                fetchImpl: async (url, opts) => {
                  n++;
                  if (JSON.parse(opts.body).stream) {
                    return { ok: false, status: 400,
                      headers: { get: () => 'application/json' },
                      json: async () => payload };
                  }
                  return { ok: true, status: 200,
                    headers: { get: () => 'application/json' },
                    json: async () => ({ model: 'm',
                      choices: [{ message: { content: 'plain answer' } }] }) };
                },
                onChunk: () => {},
              });
          } catch (e) { threw = e; }
          return { n, threw, out };
        };
        const oaiAuth = await oai400({ error: {
          message: 'Incorrect API key provided',
          type: 'invalid_request_error', code: 'invalid_api_key' } });
        assert(oaiAuth.threw && /invalid_api_key/.test(oaiAuth.threw.message) &&
          oaiAuth.n === 1,
          'openai auth-as-400 must surface after 1 call: n=' + oaiAuth.n +
            ' ' + (oaiAuth.threw && oaiAuth.threw.message));
        const generic400 = await oai400({ error: {
          message: 'Invalid request: temperature is too high' } });
        assert(generic400.threw && generic400.n === 1,
          'generic 400 must not fall back: n=' + generic400.n);
        const unknownStream = await oai400({ error: {
          message: "Unknown parameter: 'stream'" } });
        assert(!unknownStream.threw && unknownStream.n === 2 &&
          unknownStream.out.text === 'plain answer',
          'stream-parameter 400 must fall back: n=' + unknownStream.n +
            ' ' + (unknownStream.threw && unknownStream.threw.message));
      } finally {
        fs.rmSync(dir2, { recursive: true, force: true });
      }
      return 'gemini SSE chunks, ttft ' + ttft + 'ms of ' + total +
        'ms total; summarize streams; stream-rejecting endpoint falls back; ' +
        'auth-as-400 (API_KEY_INVALID / invalid_api_key) and generic 400 ' +
        'surface after 1 call, stream-parameter 400 falls back';
    });
    await check('ai: flashcards JSON parsed + validated, quiz shape kept (mocked)', async () => {
      const payload = '```json\n' + JSON.stringify({
        cards: [{ front: 'What is Big-O?', back: 'Growth rate bound' }, { front: '', back: 'dropped' }],
        quiz: [
          { question: 'Worst case of quicksort?', choices: ['O(n)', 'O(n log n)', 'O(n^2)', 'O(1)'], answerIndex: 2, explanation: 'Bad pivots' },
          { question: 'Broken', choices: ['only'], answerIndex: 5 },
        ],
      }) + '\n```';
      let seenBody = null;
      const fetchImpl = async (url, opts) => { seenBody = JSON.parse(opts.body); return okResponse(payload); };
      const out = await ai.makeFlashcards(tmp, { scope: 'notebook', title: 'DSA', text: 'Sorting notes' }, { fetchImpl });
      assert(out.cards.length === 1 && out.cards[0].front === 'What is Big-O?', JSON.stringify(out.cards));
      assert(out.quiz.length === 1 && out.quiz[0].answerIndex === 2 && out.quiz[0].choices.length === 4,
        JSON.stringify(out.quiz));
      assert(seenBody.generationConfig && seenBody.generationConfig.responseMimeType === 'application/json',
        'JSON response mode not requested');
      let threw = null;
      try { ai.parseFlashcards('not json at all'); } catch (err) { threw = err; }
      assert(threw && /unexpected format/.test(threw.message), 'garbage should be rejected: ' + threw);
      return '1 card + 1 quiz kept, malformed entries dropped, garbage rejected';
    });
    await check('ai: 429 + network errors are friendly and never leak the key (mocked)', async () => {
      let threw = null;
      try {
        await ai.summarize(tmp, { text: 'notes' }, {
          fetchImpl: async () => ({
            ok: false, status: 429,
            json: async () => ({ error: { message: 'quota for key ' + FAKE_KEY } }),
          }),
        });
      } catch (err) { threw = err; }
      assert(threw && /rate limit/.test(threw.message), '429 message: ' + (threw && threw.message));
      assert(!threw.message.includes(FAKE_KEY), 'error leaked the key');
      threw = null;
      try {
        await ai.summarize(tmp, { text: 'notes' }, {
          fetchImpl: async () => { throw new Error('getaddrinfo ENOTFOUND'); },
        });
      } catch (err) { threw = err; }
      assert(threw && /check your internet connection/.test(threw.message),
        'network message: ' + (threw && threw.message));
      return 'rate-limit + offline messages verified, key redacted';
    });
    await check('ai: library backup zip excludes ai-config.json', () => {
      const storage = require(path.join(repoRoot, 'main', 'storage.js'));
      storage.createBookcase(tmp, 'QA AI Bookcase');
      const dest = path.join(os.tmpdir(), 'macnotes-qa-ai-backup-' + process.pid + '.zip');
      try {
        storage.exportLibraryZip(tmp, dest);
        const listing = execFileSync('unzip', ['-l', dest], { encoding: 'utf8' });
        assert(!listing.includes('ai-config.json'), 'backup zip contains the API key config!');
        assert(listing.includes('bookcases/'), 'backup zip missing library content');
      } finally {
        fs.rmSync(dest, { force: true });
      }
      return 'ai-config.json kept out of backup zips';
    });
    await check('ai: renderer collects text boxes + recognized text (deduped)', () => {
      const sandbox = { window: {}, console };
      vm.createContext(sandbox);
      vm.runInContext(readRepo('renderer/ai.js'), sandbox, { filename: 'renderer/ai.js' });
      const internals = sandbox.window.MacNotesAI && sandbox.window.MacNotesAI._internals;
      assert(internals, 'MacNotesAI._internals missing');
      const page = {
        texts: [{ text: 'typed box' }, { text: '  ' }],
        aiText: 'recognized handwriting',
      };
      assert(internals.collectPageText(page) === 'typed box\n\nrecognized handwriting',
        'page text = ' + JSON.stringify(internals.collectPageText(page)));
      const inserted = { texts: [{ text: 'recognized handwriting' }], aiText: 'recognized handwriting' };
      assert(internals.collectPageText(inserted) === 'recognized handwriting',
        'inserted recognized text counted twice');
      const nbText = internals.collectNotebookText({ pages: [page, { texts: [], aiText: '' }, inserted] });
      assert(nbText.includes('## Page 1') && nbText.includes('## Page 3') && !nbText.includes('## Page 2'),
        'notebook text page headers wrong: ' + JSON.stringify(nbText));
      return 'text boxes + aiText merged once, empty pages skipped';
    });
    await check('ai: panel/settings wiring, privacy note, no key in repo files', () => {
      const html = readRepo('renderer/index.html');
      const app = readRepo('renderer/app.js');
      const panel = readRepo('renderer/ai.js');
      assert(html.includes('id="btn-ai"'), 'AI button missing from notebook header');
      assert(html.indexOf('src="ai.js"') >= 0 &&
        html.indexOf('src="ai.js"') < html.indexOf('src="app.js"'), 'ai.js must load before app.js');
      assert(app.includes('MacNotesAI.init') && app.includes('renderSettingsSection'),
        'app.js does not wire the AI panel/settings section');
      for (const label of ['Recognize handwriting', 'Summarize', 'Ask a question', 'Flashcards & quiz',
        'Insert as text box', 'ask Mie to set it up',
        'Provider', 'Claude (Anthropic)', 'OpenAI-compatible', 'API endpoint (base URL)', 'Model',
        'Current model', 'claude-sonnet-4-5', 'claude-haiku-4-5',
        'Custom model', 'API key', 'Save AI settings', 'Remove key']) {
        assert(panel.includes(label), 'AI panel/settings missing: ' + label);
      }
      assert(/sent to your AI provider only when you press an AI button/.test(panel),
        'privacy note missing from AI panel/settings');
      assert(panel.includes('ai-current-model') && panel.includes('paintCurrentModel'),
        'prominent current-model card missing from AI settings');
      assert(/Model: ' \+ \(status\.model/.test(panel),
        'AI tools dialog header does not name the model');
      assert(readRepo('.gitignore').includes('ai-config.json'), 'ai-config.json not gitignored');
      for (const file of ['main/ai.js', 'renderer/ai.js', 'renderer/app.js', 'renderer/index.html', 'README.md']) {
        assert(!/AIza[0-9A-Za-z_\-]{20,}/.test(readRepo(file)), 'possible real API key in ' + file);
      }
      return 'button, panel, settings status + privacy wired; no key material in repo';
    });
    await check('ai: clearing the key returns to not-set-up', () => {
      const status = ai.setAiKey(tmp, '');
      assert(status.configured === false, 'configured should be false after clear');
      assert(!fs.existsSync(path.join(tmp, 'ai-config.json')), 'config file should be removed');
      return 'optional Settings remove path works';
    });

    // ---- 0.5.0 bug regression: provisioned key in the sibling folder.
    // Electron userData is .../mac-notes (package.json name), but Mie
    // provisioned .../MacNotes/ai-config.json. Both directions must work.
    const appData = fs.mkdtempSync(path.join(os.tmpdir(), 'macnotes-qa-appdata-'));
    try {
      const baseDir = path.join(appData, 'mac-notes');
      const provisionedDir = path.join(appData, 'MacNotes');
      fs.mkdirSync(baseDir, { recursive: true });
      fs.mkdirSync(provisionedDir, { recursive: true });
      const AQ_KEY = 'AQ.' + 'FakeProvisionedKey0123456789'.repeat(2).slice(0, 50);
      fs.writeFileSync(path.join(provisionedDir, 'ai-config.json'),
        JSON.stringify({ geminiApiKey: AQ_KEY }) + '\n', { mode: 0o600 });
      await check('ai: provisioned key in MacNotes sibling folder is recognized (0.5.0 bug)', async () => {
        const status = ai.getAiStatus(baseDir);
        assert(status.configured === true, 'provisioned sibling key not recognized: ' + JSON.stringify(status));
        assert(status.provider === 'gemini' && status.model === 'gemini-3.5-flash',
          'defaults should be Gemini + gemini-3.5-flash: ' + JSON.stringify(status));
        assert(!JSON.stringify(status).includes(AQ_KEY), 'status leaked the provisioned key');
        let seen = null;
        const out = await ai.recognizeHandwriting(baseDir, 'aGVsbG8=', {
          fetchImpl: async (url, opts) => { seen = { url, opts }; return okResponse('provisioned works'); },
        });
        assert(out.text === 'provisioned works', 'recognize via provisioned key failed');
        assert(seen.opts.headers['x-goog-api-key'] === AQ_KEY, 'provisioned key not sent as header');
        return 'MacNotes/ai-config.json found from mac-notes userData, zero setup';
      });
      await check('ai: saving settings migrates provisioned key into userData; remove scrubs both', () => {
        const status = ai.setAiSettings(baseDir, {
          provider: 'gemini', endpoint: 'https://generativelanguage.googleapis.com/v1beta',
          model: 'gemini-3.5-flash', apiKey: '',
        });
        assert(status.configured === true, 'blank key field must keep provisioned key');
        const migrated = JSON.parse(fs.readFileSync(path.join(baseDir, 'ai-config.json'), 'utf8'));
        assert(migrated.geminiApiKey === AQ_KEY, 'key not migrated into userData config');
        assert((fs.statSync(path.join(baseDir, 'ai-config.json')).mode & 0o777) === 0o600,
          'migrated config not 0600');
        const cleared = ai.setAiSettings(baseDir, {
          provider: 'gemini', endpoint: status.endpoint, model: status.model, clearKey: true,
        });
        assert(cleared.configured === false, 'key resurrected after remove: ' + JSON.stringify(cleared));
        assert(!fs.existsSync(path.join(provisionedDir, 'ai-config.json')) ||
          !fs.readFileSync(path.join(provisionedDir, 'ai-config.json'), 'utf8').includes(AQ_KEY),
          'sibling provisioned file still holds the removed key');
        return 'migration on save; remove key cannot resurrect from sibling';
      });
    } finally {
      fs.rmSync(appData, { recursive: true, force: true });
    }

    await check('ai: defensive config parsing (alt fields, BOM, smart quotes, nested, bare key)', () => {
      const variants = [
        ['apiKey field', JSON.stringify({ apiKey: FAKE_KEY })],
        ['key field', JSON.stringify({ key: FAKE_KEY })],
        ['BOM + whitespace', '\uFEFF  ' + JSON.stringify({ geminiApiKey: '  ' + FAKE_KEY + '\n' })],
        ['smart quotes', '{\u201CgeminiApiKey\u201D: \u201C' + FAKE_KEY + '\u201D}'],
        ['nested ai wrapper', JSON.stringify({ ai: { geminiApiKey: FAKE_KEY } })],
        ['bare key file', FAKE_KEY + '\n'],
        ['trailing comma', '{"geminiApiKey": "' + FAKE_KEY + '",}'],
      ];
      for (const [name, content] of variants) {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'macnotes-qa-cfg-'));
        try {
          fs.writeFileSync(path.join(dir, 'ai-config.json'), content);
          const status = ai.getAiStatus(dir);
          assert(status.configured === true, name + ' not recognized: ' + JSON.stringify(status));
        } finally { fs.rmSync(dir, { recursive: true, force: true }); }
      }
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'macnotes-qa-cfg-'));
      try {
        fs.writeFileSync(path.join(dir, 'ai-config.json'), 'not json, not a key!!');
        const status = ai.getAiStatus(dir);
        assert(status.configured === false && status.configProblem === 'unreadable',
          'unreadable config should be diagnosed, got ' + JSON.stringify(status));
        fs.writeFileSync(path.join(dir, 'ai-config.json'), JSON.stringify({ provider: 'gemini' }));
        assert(ai.getAiStatus(dir).configProblem === 'no-key', 'keyless config should say no-key');
      } finally { fs.rmSync(dir, { recursive: true, force: true }); }
      return variants.length + ' provisioned shapes recognized; broken file diagnosed';
    });

    // ---- OpenAI-compatible provider (mocked fetch only)
    const oaiDir = fs.mkdtempSync(path.join(os.tmpdir(), 'macnotes-qa-openai-'));
    const OAI_KEY = 'sk-fake-openai-key-1234567890';
    const oaiResponse = (text) => ({
      ok: true, status: 200,
      json: async () => ({ model: 'meta-llama/llama-3.2-11b-vision-instruct',
        choices: [{ message: { content: text } }] }),
    });
    try {
      await check('ai: OpenAI-compatible settings persist (endpoint/model/key, 0600, no leak)', () => {
        const status = ai.setAiSettings(oaiDir, {
          provider: 'openai',
          endpoint: 'https://openrouter.ai/api/v1/',
          model: 'meta-llama/llama-3.2-11b-vision-instruct',
          apiKey: OAI_KEY,
        });
        assert(status.configured === true && status.provider === 'openai', JSON.stringify(status));
        assert(status.endpoint === 'https://openrouter.ai/api/v1', 'endpoint not normalized: ' + status.endpoint);
        assert(status.model === 'meta-llama/llama-3.2-11b-vision-instruct', 'custom model not kept');
        assert(!JSON.stringify(status).includes(OAI_KEY), 'status leaked the OpenAI key');
        assert(status.saved.openai.hasKey === true && status.saved.gemini.hasKey === false,
          'per-provider hasKey wrong: ' + JSON.stringify(status.saved));
        assert((fs.statSync(path.join(oaiDir, 'ai-config.json')).mode & 0o777) === 0o600,
          'ai-config.json not 0600');
        return 'custom endpoint + custom model saved owner-only';
      });
      await check('ai: OpenAI-compatible recognize sends image_url data URI + Bearer key (mocked)', async () => {
        let seen = null;
        const out = await ai.recognizeHandwriting(oaiDir, 'aGVsbG8=', {
          fetchImpl: async (url, opts) => { seen = { url, opts }; return oaiResponse('transcribed'); },
        });
        assert(out.text === 'transcribed' && out.provider === 'openai', JSON.stringify(out));
        assert(seen.url === 'https://openrouter.ai/api/v1/chat/completions', 'url = ' + seen.url);
        assert(seen.opts.headers.Authorization === 'Bearer ' + OAI_KEY, 'Bearer header missing');
        assert(!seen.url.includes(OAI_KEY), 'key must not ride in the URL');
        const body = JSON.parse(seen.opts.body);
        assert(body.model === 'meta-llama/llama-3.2-11b-vision-instruct', 'model not sent');
        const content = body.messages[0].content;
        assert(Array.isArray(content) && content.some((c) => c.type === 'image_url' &&
          c.image_url.url === 'data:image/png;base64,aGVsbG8='), 'image_url part missing: ' + JSON.stringify(content));
        assert(content.some((c) => c.type === 'text' && /Transcribe ALL handwriting/.test(c.text)),
          'transcription prompt missing');
        return 'vision chat/completions shape verified against mock';
      });
      await check('ai: OpenAI-compatible summarize/chat/flashcards + response_format retry (mocked)', async () => {
        const bodies = [];
        let calls = 0;
        const fetchImpl = async (url, opts) => {
          calls++;
          const body = JSON.parse(opts.body);
          bodies.push(body);
          if (body.response_format && calls === 3) {
            return { ok: false, status: 400, json: async () => ({ error: { message: 'response_format unsupported' } }) };
          }
          if (body.response_format || (calls === 4 && !body.response_format)) {
            return oaiResponse(JSON.stringify({
              cards: [{ front: 'Q', back: 'A' }],
              quiz: [{ question: 'Q?', choices: ['a', 'b', 'c', 'd'], answerIndex: 1, explanation: 'b' }],
            }));
          }
          return oaiResponse('ok');
        };
        await ai.summarize(oaiDir, { scope: 'notebook', title: 'OS', text: 'Paging notes' }, { fetchImpl });
        await ai.chatAboutNotebook(oaiDir, {
          title: 'OS', text: 'Paging notes', history: [], question: 'What is paging?',
        }, { fetchImpl });
        const cards = await ai.makeFlashcards(oaiDir, { scope: 'page', title: 'OS', text: 'Paging notes' }, { fetchImpl });
        assert(typeof bodies[0].messages[0].content === 'string' &&
          bodies[0].messages[0].content.includes('Paging notes'), 'summary content wrong');
        assert(bodies[1].messages[0].content.includes('What is paging?'), 'chat question missing');
        assert(bodies[2].response_format && bodies[2].response_format.type === 'json_object',
          'JSON mode not requested');
        assert(!bodies[3].response_format, 'retry must drop response_format');
        assert(cards.cards.length === 1 && cards.quiz.length === 1, 'flashcards not parsed: ' + JSON.stringify(cards));
        return 'text features work; 400 on response_format retried without it';
      });
      await check('ai: OpenAI-compatible errors are clear + key redacted (mocked)', async () => {
        let threw = null;
        try {
          await ai.summarize(oaiDir, { text: 'notes' }, {
            fetchImpl: async () => ({ ok: false, status: 401,
              json: async () => ({ error: { message: 'bad key ' + OAI_KEY } }) }),
          });
        } catch (err) { threw = err; }
        assert(threw && /refused the API key for model “[^”]+” \(401\)/.test(threw.message), '401 message: ' + (threw && threw.message));
        assert(!threw.message.includes(OAI_KEY), 'error leaked the key');
        threw = null;
        try {
          await ai.summarize(oaiDir, { text: 'notes' }, {
            fetchImpl: async () => ({ ok: false, status: 404,
              json: async () => ({ error: { message: 'no such model' } }) }),
          });
        } catch (err) { threw = err; }
        assert(threw && /could not find the model/.test(threw.message), '404 message: ' + (threw && threw.message));
        threw = null;
        try {
          await ai.summarize(oaiDir, { text: 'notes' }, {
            fetchImpl: async () => { throw new Error('ECONNREFUSED'); },
          });
        } catch (err) { threw = err; }
        assert(threw && /Could not reach OpenAI-compatible/.test(threw.message) &&
          threw.message.includes('openrouter.ai'), 'network message: ' + (threw && threw.message));
        return '401/404/network messages name provider, model, endpoint; key redacted';
      });
      await check('ai: switching providers keeps both keys; blank key field keeps saved key', async () => {
        ai.setAiKey(oaiDir, FAKE_KEY); // Gemini key alongside the OpenAI one
        let status = ai.setAiSettings(oaiDir, {
          provider: 'gemini', endpoint: '', model: 'gemini-2.5-pro', apiKey: '',
        });
        assert(status.provider === 'gemini' && status.configured === true, JSON.stringify(status));
        assert(status.saved.openai.hasKey === true && status.saved.gemini.hasKey === true,
          'both keys should be remembered: ' + JSON.stringify(status.saved));
        let seen = null;
        const out = await ai.summarize(oaiDir, { text: 'notes' }, {
          fetchImpl: async (url, opts) => { seen = { url, opts }; return okResponse('gemini again'); },
        });
        assert(out.model === 'gemini-2.5-pro' && seen.opts.headers['x-goog-api-key'] === FAKE_KEY,
          'explicit Gemini model/key not used: ' + seen.url);
        status = ai.setAiSettings(oaiDir, {
          provider: 'openai', endpoint: status.saved.openai.endpoint,
          model: status.saved.openai.model, apiKey: '',
        });
        assert(status.provider === 'openai' && status.configured === true,
          'switching back lost the OpenAI key: ' + JSON.stringify(status));
        return 'per-provider key/endpoint/model remembered across switches';
      });
      await check('ai: explicit Gemini model 404 is reported, not silently swapped (mocked)', async () => {
        ai.setAiSettings(oaiDir, { provider: 'gemini', endpoint: '', model: 'gemini-2.5-pro', apiKey: '' });
        let calls = 0;
        let threw = null;
        try {
          await ai.summarize(oaiDir, { text: 'notes' }, {
            fetchImpl: async () => { calls++; return { ok: false, status: 404,
              json: async () => ({ error: { message: 'model not found' } }) }; },
          });
        } catch (err) { threw = err; }
        assert(calls === 1, 'explicit model must not fall back, calls=' + calls);
        assert(threw && /gemini-2.5-pro/.test(threw.message), '404 should name the model: ' + (threw && threw.message));
        return 'one attempt, clear model-not-found error';
      });
      await check('ai: settings validation rejects bad provider/endpoint/model/key', () => {
        const bad = [
          [{ provider: 'nope', endpoint: '', model: 'x', apiKey: '' }, /provider/],
          [{ provider: 'openai', endpoint: 'not a url', model: 'gpt-4o', apiKey: '' }, /endpoint/],
          [{ provider: 'openai', endpoint: 'ftp://example.com/v1', model: 'gpt-4o', apiKey: '' }, /endpoint/],
          [{ provider: 'openai', endpoint: 'https://user:pass@example.com/v1', model: 'gpt-4o', apiKey: '' }, /endpoint/],
          [{ provider: 'openai', endpoint: '', model: 'has spaces', apiKey: '' }, /model/],
          [{ provider: 'openai', endpoint: '', model: 'gpt-4o', apiKey: 'has spaces ok' }, /API key/],
        ];
        for (const [patch, re] of bad) {
          let threw = null;
          try { ai.setAiSettings(oaiDir, patch); } catch (err) { threw = err; }
          assert(threw && re.test(threw.message),
            'patch ' + JSON.stringify(patch) + ' should fail with ' + re + ', got ' + threw);
        }
        // Pasted full request URLs reduce to the base endpoint.
        let status = ai.setAiSettings(oaiDir, {
          provider: 'openai', endpoint: 'https://api.openai.com/v1/chat/completions',
          model: 'gpt-4o-mini', apiKey: '',
        });
        assert(status.endpoint === 'https://api.openai.com/v1', 'chat/completions not stripped: ' + status.endpoint);
        status = ai.setAiSettings(oaiDir, {
          provider: 'gemini',
          endpoint: 'https://generativelanguage.googleapis.com/v1beta/models',
          model: 'gemini-3.5-flash', apiKey: '',
        });
        assert(status.endpoint === 'https://generativelanguage.googleapis.com/v1beta',
          'gemini /models not stripped: ' + status.endpoint);
        return 'invalid settings rejected with clear messages; full URLs normalized';
      });
      await check('ai: local OpenAI-compatible endpoint works with no key (mocked)', async () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'macnotes-qa-ollama-'));
        try {
          const status = ai.setAiSettings(dir, {
            provider: 'openai', endpoint: 'http://localhost:11434/v1',
            model: 'qwen2.5-vl:7b', apiKey: '',
          });
          assert(status.configured === true && status.keyOptional === true,
            'local endpoint should not need a key: ' + JSON.stringify(status));
          let seen = null;
          const out = await ai.recognizeHandwriting(dir, 'aGVsbG8=', {
            fetchImpl: async (url, opts) => { seen = { url, opts }; return oaiResponse('local transcription'); },
          });
          assert(out.text === 'local transcription', 'local recognize failed');
          assert(!seen.opts.headers.Authorization, 'no Authorization header without a key');
          assert(seen.url === 'http://localhost:11434/v1/chat/completions', 'url = ' + seen.url);
          return 'Ollama-style endpoint configured keyless, vision request sent';
        } finally { fs.rmSync(dir, { recursive: true, force: true }); }
      });
    } finally {
      fs.rmSync(oaiDir, { recursive: true, force: true });
    }

    // ---- Claude (Anthropic) provider (mocked fetch only)
    const claudeDir = fs.mkdtempSync(path.join(os.tmpdir(), 'macnotes-qa-claude-'));
    const CLAUDE_KEY = 'sk-ant-api03-FAKEfakeFAKEfake0123456789';
    const claudeResponse = (text, model) => ({
      ok: true, status: 200,
      json: async () => ({ id: 'msg_fake', type: 'message', role: 'assistant',
        model: model || 'claude-sonnet-4-5', stop_reason: 'end_turn',
        content: [{ type: 'text', text }] }),
    });
    try {
      await check('ai: Claude settings persist; status names provider + model, no leak', () => {
        const status = ai.setAiSettings(claudeDir, {
          provider: 'claude',
          endpoint: 'https://api.anthropic.com/v1/messages',
          model: 'claude-sonnet-4-5',
          apiKey: CLAUDE_KEY,
        });
        assert(status.configured === true && status.provider === 'claude', JSON.stringify(status));
        assert(status.providerLabel === 'Claude (Anthropic)', 'label = ' + status.providerLabel);
        assert(status.model === 'claude-sonnet-4-5', 'model = ' + status.model);
        assert(status.endpoint === 'https://api.anthropic.com/v1',
          'pasted /messages URL not reduced to base: ' + status.endpoint);
        assert(!JSON.stringify(status).includes(CLAUDE_KEY), 'status leaked the Claude key');
        assert(status.saved.claude.hasKey === true && status.saved.claude.model === 'claude-sonnet-4-5' &&
          status.saved.gemini.hasKey === false && status.saved.openai.hasKey === false,
          'per-provider saved wrong: ' + JSON.stringify(status.saved));
        assert(status.providers.claude.modelOptions.includes('claude-haiku-4-5'),
          'Claude model dropdown options missing haiku');
        assert((fs.statSync(path.join(claudeDir, 'ai-config.json')).mode & 0o777) === 0o600,
          'ai-config.json not 0600');
        return 'Claude (Anthropic) · claude-sonnet-4-5 saved owner-only, key hidden';
      });
      await check('ai: Claude recognize sends base64 image block + x-api-key/anthropic-version (mocked)', async () => {
        let seen = null;
        const out = await ai.recognizeHandwriting(claudeDir, 'aGVsbG8=', {
          fetchImpl: async (url, opts) => { seen = { url, opts }; return claudeResponse('transcribed by claude'); },
        });
        assert(out.text === 'transcribed by claude' && out.provider === 'claude' &&
          out.model === 'claude-sonnet-4-5', JSON.stringify(out));
        assert(seen.url === 'https://api.anthropic.com/v1/messages', 'url = ' + seen.url);
        assert(seen.opts.headers['x-api-key'] === CLAUDE_KEY, 'x-api-key header missing');
        assert(seen.opts.headers['anthropic-version'] === '2023-06-01',
          'anthropic-version = ' + seen.opts.headers['anthropic-version']);
        assert(!seen.url.includes(CLAUDE_KEY), 'key must not ride in the URL');
        const body = JSON.parse(seen.opts.body);
        assert(body.model === 'claude-sonnet-4-5' && body.max_tokens >= 4096,
          'model/max_tokens wrong: ' + JSON.stringify({ model: body.model, max_tokens: body.max_tokens }));
        const content = body.messages[0].content;
        assert(Array.isArray(content) && content[0].type === 'image' &&
          content[0].source.type === 'base64' && content[0].source.media_type === 'image/png' &&
          content[0].source.data === 'aGVsbG8=', 'image block missing: ' + JSON.stringify(content));
        assert(content.some((c) => c.type === 'text' && /Transcribe ALL handwriting/.test(c.text)),
          'transcription prompt missing');
        return 'Messages API vision shape verified against mock';
      });
      await check('ai: Claude summarize/chat/flashcards + custom model id (mocked)', async () => {
        ai.setAiSettings(claudeDir, {
          provider: 'claude', endpoint: '', model: 'claude-sonnet-4-5-20250929', apiKey: '',
        });
        const bodies = [];
        const fetchImpl = async (url, opts) => {
          const body = JSON.parse(opts.body);
          bodies.push(body);
          const prompt = body.messages[0].content.map((c) => c.text || '').join('');
          if (/flashcards/.test(prompt)) {
            return claudeResponse(JSON.stringify({
              cards: [{ front: 'Q', back: 'A' }],
              quiz: [{ question: 'Q?', choices: ['a', 'b', 'c', 'd'], answerIndex: 1, explanation: 'b' }],
            }), 'claude-sonnet-4-5-20250929');
          }
          return claudeResponse('ok', 'claude-sonnet-4-5-20250929');
        };
        await ai.summarize(claudeDir, { scope: 'notebook', title: 'OS', text: 'Paging notes' }, { fetchImpl });
        await ai.chatAboutNotebook(claudeDir, {
          title: 'OS', text: 'Paging notes', history: [], question: 'What is paging?',
        }, { fetchImpl });
        const cards = await ai.makeFlashcards(claudeDir,
          { scope: 'page', title: 'OS', text: 'Paging notes' }, { fetchImpl });
        assert(bodies.every((b) => b.model === 'claude-sonnet-4-5-20250929'),
          'custom Claude model not sent: ' + bodies.map((b) => b.model));
        assert(bodies[0].messages[0].content[0].text.includes('Paging notes'), 'summary prompt wrong');
        assert(bodies[1].messages[0].content[0].text.includes('What is paging?'), 'chat question missing');
        assert(/ONLY a JSON object/.test(bodies[2].messages[0].content[0].text),
          'flashcards JSON instruction missing');
        assert(cards.cards.length === 1 && cards.quiz.length === 1 && cards.provider === 'claude',
          'flashcards not parsed: ' + JSON.stringify(cards));
        return 'text features work through Claude; custom dated model id respected';
      });
      await check('ai: Claude errors are clear + key redacted, refusal handled (mocked)', async () => {
        const cases = [
          [401, /refused the API key for model “[^”]+” \(401\)/],
          [404, /could not find the model/],
          [429, /rate limit/],
          [529, /overloaded/],
        ];
        for (const [status, re] of cases) {
          let threw = null;
          try {
            await ai.summarize(claudeDir, { text: 'notes' }, {
              fetchImpl: async () => ({ ok: false, status,
                json: async () => ({ type: 'error',
                  error: { type: 'api_error', message: 'bad key ' + CLAUDE_KEY } }) }),
            });
          } catch (err) { threw = err; }
          assert(threw && re.test(threw.message), status + ' message: ' + (threw && threw.message));
          assert(!threw.message.includes(CLAUDE_KEY), status + ' error leaked the key');
        }
        let threw = null;
        try {
          await ai.summarize(claudeDir, { text: 'notes' }, {
            fetchImpl: async () => ({ ok: true, status: 200,
              json: async () => ({ model: 'claude-sonnet-4-5', stop_reason: 'refusal', content: [] }) }),
          });
        } catch (err) { threw = err; }
        assert(threw && /Claude declined/.test(threw.message), 'refusal message: ' + (threw && threw.message));
        threw = null;
        try {
          await ai.summarize(claudeDir, { text: 'notes' }, {
            fetchImpl: async () => { throw new Error('ECONNREFUSED'); },
          });
        } catch (err) { threw = err; }
        assert(threw && /Could not reach Claude \(Anthropic\)/.test(threw.message) &&
          threw.message.includes('api.anthropic.com'), 'network message: ' + (threw && threw.message));
        return '401/404/429/529/refusal/network messages name Claude + model; key redacted';
      });
      await check('ai: switching among Gemini/Claude/OpenAI keeps each key+model; removing Claude key only', async () => {
        ai.setAiKey(claudeDir, FAKE_KEY); // Gemini key alongside Claude
        let status = ai.setAiSettings(claudeDir, {
          provider: 'openai', endpoint: '', model: 'gpt-4o-mini', apiKey: 'sk-fake-openai-key-0123456789',
        });
        assert(status.saved.gemini.hasKey && status.saved.claude.hasKey && status.saved.openai.hasKey,
          'all three keys should be remembered: ' + JSON.stringify(status.saved));
        status = ai.setAiSettings(claudeDir, {
          provider: 'claude', endpoint: status.saved.claude.endpoint,
          model: 'claude-haiku-4-5', apiKey: '',
        });
        assert(status.provider === 'claude' && status.configured === true &&
          status.model === 'claude-haiku-4-5',
          'switching back to Claude lost key/model: ' + JSON.stringify(status));
        let seen = null;
        const out = await ai.summarize(claudeDir, { text: 'notes' }, {
          fetchImpl: async (url, opts) => { seen = { url, opts }; return claudeResponse('haiku answer', 'claude-haiku-4-5'); },
        });
        assert(out.model === 'claude-haiku-4-5' && seen.opts.headers['x-api-key'] === CLAUDE_KEY,
          'saved Claude key/model not used after switches');
        status = ai.setAiSettings(claudeDir, {
          provider: 'claude', endpoint: status.endpoint, model: status.model, clearKey: true,
        });
        assert(status.configured === false && status.saved.claude.hasKey === false &&
          status.saved.gemini.hasKey === true && status.saved.openai.hasKey === true,
          'removing Claude key disturbed other providers: ' + JSON.stringify(status.saved));
        assert(!fs.readFileSync(path.join(claudeDir, 'ai-config.json'), 'utf8').includes(CLAUDE_KEY),
          'removed Claude key still on disk');
        status = ai.setAiSettings(claudeDir, {
          provider: 'gemini', endpoint: '', model: 'gemini-3.5-flash', apiKey: '',
        });
        assert(status.configured === true, 'Gemini should still work after Claude key removal');
        return 'per-provider settings independent across all three providers';
      });
      await check('ai: provisioned anthropicApiKey-only config selects Claude zero-setup', async () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'macnotes-qa-claude-prov-'));
        try {
          fs.writeFileSync(path.join(dir, 'ai-config.json'),
            JSON.stringify({ anthropicApiKey: CLAUDE_KEY }) + '\n', { mode: 0o600 });
          const status = ai.getAiStatus(dir);
          assert(status.configured === true && status.provider === 'claude' &&
            status.model === 'claude-sonnet-4-5',
            'anthropic-only provision not recognized: ' + JSON.stringify(status));
          assert(!JSON.stringify(status).includes(CLAUDE_KEY), 'status leaked provisioned key');
          let seen = null;
          const out = await ai.summarize(dir, { text: 'notes' }, {
            fetchImpl: async (url, opts) => { seen = { url, opts }; return claudeResponse('provisioned claude'); },
          });
          assert(out.text === 'provisioned claude' && seen.opts.headers['x-api-key'] === CLAUDE_KEY,
            'provisioned Claude key not used');
          fs.writeFileSync(path.join(dir, 'ai-config.json'),
            JSON.stringify({ provider: 'anthropic', apiKey: CLAUDE_KEY, model: 'claude-haiku-4-5' }));
          const alias = ai.getAiStatus(dir);
          assert(alias.provider === 'claude' && alias.model === 'claude-haiku-4-5' && alias.configured,
            'provider alias "anthropic" not accepted: ' + JSON.stringify(alias));
          return '{"anthropicApiKey":...} and provider:"anthropic" both work';
        } finally { fs.rmSync(dir, { recursive: true, force: true }); }
      });
      await check('ai: local Anthropic-compatible endpoint works with no key (mocked)', async () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'macnotes-qa-claude-local-'));
        try {
          const status = ai.setAiSettings(dir, {
            provider: 'claude', endpoint: 'http://localhost:8787/v1',
            model: 'claude-sonnet-4-5', apiKey: '',
          });
          assert(status.configured === true && status.keyOptional === true,
            'local Claude endpoint should not need a key: ' + JSON.stringify(status));
          let seen = null;
          const out = await ai.recognizeHandwriting(dir, 'aGVsbG8=', {
            fetchImpl: async (url, opts) => { seen = { url, opts }; return claudeResponse('local claude'); },
          });
          assert(out.text === 'local claude', 'local Claude recognize failed');
          assert(!seen.opts.headers['x-api-key'], 'no x-api-key header without a key');
          assert(seen.url === 'http://localhost:8787/v1/messages', 'url = ' + seen.url);
          return 'local proxy configured keyless, vision request sent';
        } finally { fs.rmSync(dir, { recursive: true, force: true }); }
      });
    } finally {
      fs.rmSync(claudeDir, { recursive: true, force: true });
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

// ------------------------------------------- (i) 0.4.4 room polish (static)
// ------------------------------------------------- (l) focus music
function musicChecks() {
  const pixelSrc = readRepo('renderer/pixel-home.js');
  const htmlSrc = readRepo('renderer/index.html');
  const appSrc = readRepo('renderer/app.js');
  const cssSrc = readRepo('renderer/styles.css');
  const music = require(path.join(repoRoot, 'renderer', 'music.js'));

  check('music: vinyl crate zone + "Focus music" tooltip in the room', () => {
    assert(pixelSrc.includes("id: 'vinyl'") && pixelSrc.includes("tip: 'Focus music'"),
      'vinyl zone / Focus music tooltip missing from pixel-home.js');
    assert(pixelSrc.includes('function drawVinylShelf(') &&
           pixelSrc.includes('drawVinylShelf(P, step, now)'),
      'drawVinylShelf not drawn in drawScene');
    assert(pixelSrc.includes("cb.onZone('vinyl')"), 'vinyl zone does not fire onZone');
    return 'crate drawn under the whiteboard; hover tooltip "Focus music"';
  });

  check('music: player panel + mini bar wired (panel, transport, add/remove)', () => {
    for (const id of ['zone-music', 'music-list', 'music-empty', 'music-play',
      'music-prev', 'music-next', 'music-stop', 'music-volume', 'music-progress',
      'music-add-title', 'music-add-url', 'music-add-btn',
      'music-mini', 'music-mini-play', 'music-mini-next', 'music-mini-stop']) {
      assert(htmlSrc.includes(`id="${id}"`), 'index.html missing #' + id);
    }
    assert(htmlSrc.includes('Add a music link'), 'empty state missing');
    assert(htmlSrc.includes('Add &amp; download'), 'add & download button missing');
    assert(!htmlSrc.includes('music-pack'), 'music pack UI still present');
    assert(htmlSrc.indexOf('music.js') < htmlSrc.indexOf('app.js'),
      'music.js must load before app.js');
    assert(appSrc.includes("zone === 'vinyl'") && appSrc.includes("openPanel('music')"),
      'app.js does not route the vinyl zone to the music panel');
    assert(appSrc.includes('window.MacNotesMusic.init'), 'music player not initialised');
    assert(cssSrc.includes('.zone-panel.zone-music') && cssSrc.includes('.music-mini{'),
      'music panel/mini styles missing');
    return 'panel + body-level mini bar present and routed';
  });

  check('music: link classification (youtube/direct download; embed/playlist/invalid explained)', () => {
    const kind = (u) => music._classifySource(u).kind;
    const msg = (u) => music._classifySource(u).message;
    assert(kind('https://example.com/lofi.mp3') === 'audio' && !msg('https://example.com/lofi.mp3'),
      'mp3 not downloadable audio');
    assert(kind('https://radio.example.com/stream') === 'audio', 'extensionless radio not audio');
    assert(kind('http://example.com/a.ogg?x=1') === 'audio', 'ogg not audio');
    assert(kind('https://www.youtube.com/watch?v=dQw4w9WgXcQ') === 'youtube' &&
      !msg('https://www.youtube.com/watch?v=dQw4w9WgXcQ'), 'youtube video not downloadable');
    assert(kind('https://youtu.be/dQw4w9WgXcQ') === 'youtube' &&
      !msg('https://youtu.be/dQw4w9WgXcQ'), 'youtu.be not downloadable');
    assert(kind('https://music.youtube.com/watch?v=dQw4w9WgXcQ') === 'youtube',
      'music.youtube not youtube');
    assert(music._youtubeVideoId('https://www.youtube.com/shorts/dQw4w9WgXcQ') === 'dQw4w9WgXcQ',
      'shorts id not extracted');
    assert(/single YouTube video/.test(msg('https://www.youtube.com/playlist?list=PLx')),
      'youtube playlist should ask for a single video');
    assert(kind('https://open.spotify.com/playlist/abc') === 'embed', 'spotify not flagged');
    assert(kind('https://example.com/list.m3u8') === 'playlist', 'm3u8 not flagged');
    assert(kind('https://example.com/page.html') === 'embed', 'html page not flagged');
    assert(kind('file:///Users/x/music-user/src-1.webm') === 'audio', 'downloaded file not audio');
    assert(kind('not a url') === 'invalid', 'garbage not invalid');
    assert(kind('ftp://example.com/a.mp3') === 'invalid', 'ftp not invalid');
    return 'youtube + direct audio download; playlist/embed/invalid explained';
  });

  check('music: normalize + formatTime + titleFromUrl helpers', () => {
    const n = music._normalizeMusic({
      sources: [
        { id: 'a', title: ' Lofi ', url: 'https://example.com/lofi-beats.mp3', duration: 213.4 },
        { id: 'b', title: '', url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' },
        { id: 'c', title: 'bad', url: 'javascript:alert(1)' },
        'junk',
      ],
      volume: 1.7, lastTrackId: 'missing',
    });
    assert(n.sources.length === 2, 'bad sources kept: ' + JSON.stringify(n.sources));
    assert(n.sources[0].title === 'Lofi', 'title not trimmed');
    assert(n.sources[0].duration === 213, 'duration not kept: ' + n.sources[0].duration);
    assert(n.sources[1].title === '', 'empty title should wait for the downloaded title');
    assert(music._titleFromUrl(n.sources[1].url) === 'YouTube video', 'youtube fallback title wrong');
    assert(n.volume === 1, 'volume not clamped: ' + n.volume);
    assert(n.lastTrackId === 'missing', 'lastTrackId should pass through');
    assert(n.loop === 'off' && n.shuffle === false, 'loop/shuffle defaults wrong');
    const n2 = music._normalizeMusic({ loop: 'one', shuffle: true });
    assert(n2.loop === 'one' && n2.shuffle === true, 'loop/shuffle not kept');
    assert(music._formatTime(65) === '1:05' && music._formatTime(NaN) === '--:--' &&
           music._formatTime(Infinity) === '--:--', 'formatTime wrong');
    assert(music._titleFromUrl('https://x.example/my_focus_mix.ogg') === 'my focus mix',
      'titleFromUrl wrong');
    return 'sources sanitized, volume clamped, times formatted';
  });

  check('music: settings persist sources/volume/last track (sanitized)', () => {
    const storage = require(path.join(repoRoot, 'main', 'storage.js'));
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'macnotes-qa-music-'));
    try {
      const fresh = storage.getSettings(tmp);
      assert(fresh.music.sources.length === 0 && fresh.music.volume === 0.8 &&
             fresh.music.lastTrackId === null && fresh.music.loop === 'off' &&
             fresh.music.shuffle === false,
        'fresh music defaults wrong: ' + JSON.stringify(fresh.music));
      storage.saveSettings(tmp, { autoBackup: true });
      const saved = storage.saveSettings(tmp, { music: {
        sources: [
          { id: 's1', title: 'Lofi radio', url: 'https://radio.example.com/lofi', duration: 3600 },
          { id: 's2', title: 'YT', url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', duration: 213 },
          { id: 's3', title: 'bad', url: 'file:///etc/passwd' },
        ],
        volume: 0.35, lastTrackId: 's2', loop: 'all', shuffle: true,
      } });
      assert(saved.autoBackup === true, 'music patch clobbered other settings');
      assert(saved.music.sources.length === 2, 'non-http source kept');
      assert(saved.music.volume === 0.35 && saved.music.lastTrackId === 's2' &&
             saved.music.sources[1].duration === 213 &&
             saved.music.loop === 'all' && saved.music.shuffle === true,
        'volume/last track/loop/shuffle not saved: ' + JSON.stringify(saved.music));
      const back = storage.getSettings(tmp);
      assert(JSON.stringify(back.music) === JSON.stringify(saved.music),
        'music settings did not round-trip');
      let threw = null;
      try { storage.saveSettings(tmp, { music: 'nope' }); } catch (err) { threw = err; }
      assert(threw && /Invalid music/.test(threw.message), 'invalid music accepted');
      return 'sources/volume/lastTrackId round-trip; junk dropped; patch merge safe';
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  check('music: no bundled playlist or music pack; user links only', () => {
    assert(!music._bundledTracks, 'renderer still ships a bundled track list');
    assert(!fs.existsSync(path.join(repoRoot, 'renderer', 'music')),
      'renderer/music (packaged playlist) still in the repo');
    assert(!fs.existsSync(path.join(repoRoot, 'main', 'music-pack.js')),
      'main/music-pack.js still in the repo');
    const musicSrc = readRepo('renderer/music.js');
    assert(!musicSrc.includes('BUNDLED_TRACKS') && !musicSrc.includes('downloadPack'),
      'renderer still references the bundled playlist / pack');
    const mainSrc = readRepo('main.js');
    assert(mainSrc.includes("require('./main/user-music.js')") &&
      mainSrc.includes("'music:download'") && mainSrc.includes("'music:remove'") &&
      mainSrc.includes('cleanupOldPack'),
      'main.js does not wire user-music download/remove/cleanup');
    const preloadSrc = readRepo('preload.js');
    assert(preloadSrc.includes("ipcRenderer.invoke('music:download'") &&
      preloadSrc.includes("ipcRenderer.invoke('music:remove'") &&
      !preloadSrc.includes('download-pack'),
      'preload music bridge wrong');
    const buildSrc = readRepo('tools/build-release.js');
    assert(!buildSrc.includes('music-pack') && !buildSrc.includes('MusicPack'),
      'release builder still builds a music pack');
    return 'packaged playlist + pack gone; paste-link download wired end to end';
  });

  check('music: loop/shuffle + spinning vinyl wiring', () => {
    for (const id of ['music-shuffle', 'music-loop', 'music-now-disc', 'music-mini-disc']) {
      assert(htmlSrc.includes(`id="${id}"`), 'index.html missing #' + id);
    }
    const musicSrc = readRepo('renderer/music.js');
    assert(musicSrc.includes("settings.loop === 'one'") && musicSrc.includes('settings.shuffle'),
      'loop/shuffle logic missing');
    assert(musicSrc.includes("classList.toggle('spinning', playing)"),
      'spinning disc toggle missing');
    assert(cssSrc.includes('.music-now-disc.spinning'), 'panel disc spin CSS missing');
    assert(pixelSrc.includes('data.musicPlaying'), 'room playing indicator missing');
    assert(pixelSrc.includes('function spinningPlatter') &&
      pixelSrc.includes('spinningPlatter(dy, now)'),
      'room gramophone platter must visibly spin while playing');
    assert(!pixelSrc.includes('spinningLeaningDisc'),
      'leaning disc in the record stack must stay still (only platter spins)');
    const iconsSrc = readRepo('renderer/icons.js');
    // Owner still saw the old play (bbox 8.8..19.8, centre +2.3
    // right) as off-centre against the centred pause icon; the
    // optically centred triangle is bbox 7.7..18.1 (centre 12.9,
    // +0.9 right). Measured in tools/render-play-center-demo.js.
    assert(iconsSrc.includes('M7.7 5.5v13L18.1 12z'),
      'play icon must be optically centred (ink bbox centre ~12.9)');
    assert(iconsSrc.includes('<rect x="7.2" y="6" width="3.4"') &&
      iconsSrc.includes('<rect x="13.4" y="6" width="3.4"'),
      'pause bars must be symmetric about centre x=12 (7.2..16.8)');
    assert(iconsSrc.includes("prev: '<path d=\"M5.5 5v14\"/><path d=\"M18.5 6l-9 6 9 6z\"/>'") &&
      iconsSrc.includes("next: '<path d=\"M18.5 5v14\"/><path d=\"M5.5 6l9 6-9 6z\"/>'") &&
      iconsSrc.includes('stop: \'<rect x="6" y="6" width="12" height="12"'),
      'prev/next/stop icons must stay symmetric about centre x=12');
    assert(/\.music-btn\{[^}]*padding:0/.test(cssSrc),
      'round music buttons must reset padding so icons centre');
    return 'shuffle, loop off/all/one, spinning disc in panel/mini/room';
  });

  check('music: search + stream + queue wiring (Discord-bot style)', () => {
    for (const id of ['music-search-input', 'music-search-btn',
      'music-search-results', 'music-queue', 'music-queue-empty',
      'music-queue-clear']) {
      assert(htmlSrc.includes(`id="${id}"`), 'index.html missing #' + id);
    }
    assert(htmlSrc.includes('Type a song name or paste a link'),
      'search box must accept a song name or a link');
    assert(htmlSrc.includes('Streams instantly from YouTube'),
      'streaming (no download) copy missing');
    const musicSrc = readRepo('renderer/music.js');
    assert(musicSrc.includes('b.streamUrl') && musicSrc.includes('b.search') &&
      musicSrc.includes('isStreamExpired') && musicSrc.includes('refresh: !!force') &&
      musicSrc.includes('prewarmStream') && musicSrc.includes('attachPrewarm') &&
      musicSrc.includes('enqueue(result, { playNow: true })') &&
      musicSrc.includes('removeFromQueue') && musicSrc.includes('clearQueue'),
      'renderer search/stream/queue logic missing');
    const mainSrc = readRepo('main.js');
    assert(mainSrc.includes("'music:search'") && mainSrc.includes("'music:stream-url'"),
      'main.js does not wire music search/stream IPC');
    const preloadSrc = readRepo('preload.js');
    assert(preloadSrc.includes("invokeStreaming('music:search'") &&
      preloadSrc.includes("invokeStreaming('ai:chat'") &&
      preloadSrc.includes("ipcRenderer.invoke('music:stream-url'"),
      'preload search/stream bridge missing');
    // Search-box classification: names search, links play.
    assert(music._classifySearchInput('lofi beats to study').kind === 'search',
      'song name not classified as search');
    assert(music._classifySearchInput('https://youtu.be/dQw4w9WgXcQ').kind === 'youtube',
      'pasted youtube link not classified');
    assert(music._classifySearchInput('youtube.com/watch?v=dQw4w9WgXcQ').kind === 'youtube',
      'scheme-less youtube link not classified');
    assert(music._classifySearchInput('https://example.com/a.mp3').kind === 'audio',
      'direct audio link not classified');
    // Queue index math: loop/shuffle/auto-end.
    assert(music._queueNextIndex(3, 2, 1, { loop: 'off', auto: true }) === -1,
      'auto end with loop off must finish');
    assert(music._queueNextIndex(3, 2, 1, { loop: 'all', auto: true }) === 0,
      'loop all must wrap');
    assert(music._queueNextIndex(3, 2, 1, { loop: 'off', auto: false }) === 0,
      'manual skip must wrap');
    assert(music._queueNextIndex(3, 0, -1, {}) === 2, 'prev must wrap');
    assert(music._queueNextIndex(3, 1, 1, { shuffle: true, randomValue: 0.4 }) === 2,
      'shuffle must not repeat the current song');
    assert(music._isStreamExpired(Date.now() + 30000) === true &&
      music._isStreamExpired(Date.now() + 3600000) === false &&
      music._isStreamExpired(null) === false, 'stream expiry check wrong');
    // Queue add/remove/clear through the same ops the buttons call.
    const a = music._enqueue({ id: 'yt-aaaaaaaaaaa', title: 'A',
      url: 'https://www.youtube.com/watch?v=aaaaaaaaaaa', duration: 10 });
    const b = music._enqueue({ id: 'yt-bbbbbbbbbbb', title: 'B',
      url: 'https://www.youtube.com/watch?v=bbbbbbbbbbb' });
    music._enqueue({ id: 'yt-ccccccccccc', title: 'C',
      url: 'https://www.youtube.com/watch?v=ccccccccccc' });
    let st = music._queueState();
    assert(st.queue.length === 3 && st.currentId === 'yt-aaaaaaaaaaa',
      'enqueue wrong: ' + JSON.stringify(st));
    music._removeFromQueue(b.queueId);
    st = music._queueState();
    assert(st.queue.map((x) => x.track.title).join() === 'A,C',
      'remove from queue wrong: ' + JSON.stringify(st.queue));
    music._clearQueue();
    st = music._queueState();
    assert(st.queue.length === 1 && st.queue[0].track.title === 'A',
      'clear queue must keep the current song: ' + JSON.stringify(st.queue));
    music._removeFromQueue(a.queueId);
    assert(music._queueState().queue.length === 0, 'queue not emptied');
    return 'search box, stream refresh, queue add/remove/clear, loop/shuffle math';
  });

  check('offline: no web fonts/CDN in the renderer; updater fails silently', () => {
    assert(!/fonts\.googleapis|fonts\.gstatic|cdn\.|unpkg|jsdelivr/.test(htmlSrc + cssSrc),
      'external font/CDN reference remains');
    assert(!/<link[^>]+href="https?:/.test(htmlSrc), 'external stylesheet link remains');
    const mainSrc = readRepo('main.js');
    assert(mainSrc.includes('runUpdateCheck(true).catch'),
      'quiet update check must swallow offline errors');
    return 'renderer loads zero network resources; quiet update check is silent offline';
  });
}

function roomPolishChecks() {
  const pixelSrc = readRepo('renderer/pixel-home.js');
  const htmlSrc = readRepo('renderer/index.html');
  const appSrc = readRepo('renderer/app.js');
  const cssSrc = readRepo('renderer/styles.css');

  check('room: no zone caption pills, hover tooltips remain', () => {
    assert(!/function tag\(/.test(pixelSrc) && !/\btag\(P,/.test(pixelSrc),
      'zone caption pill (tag) still drawn in pixel-home.js');
    for (const tip of ["tip: 'Mind map board'", "tip: 'Reminders", "tip: 'Pinboard",
      "'Calendar — desk calendar'", "'Coffee — study stats & timer'"]) {
      assert(pixelSrc.includes(tip), 'hover tooltip missing: ' + tip);
    }
    return 'Calendar/Mind map board/Pinboard/Reminders pills gone; zone tooltips kept';
  });

  check('room: top bar has no "+ Bookcase" button, Ready pill + uniform size stay', () => {
    assert(!htmlSrc.includes('btn-new-bookcase'), 'btn-new-bookcase still in index.html');
    assert(!appSrc.includes('btn-new-bookcase'), 'btn-new-bookcase still wired in app.js');
    assert(/id="status" class="status room-status">Ready</.test(htmlSrc),
      'Ready status pill missing from top bar');
    assert(cssSrc.includes('.header-actions>*{width:132px;height:38px'),
      'uniform top-bar sizing rule missing from styles.css');
    return 'duplicate button removed; Ready kept; remaining items 132x38 uniform';
  });

  check('room: no decorative fake spines/stacks, exactly one lily vase site', () => {
    assert(!pixelSrc.includes('drawDecor'),
      'drawDecor (fake spines/stacks/vases filler) still present');
    const vaseSites = (pixelSrc.match(/drawLilyVase\(/g) || []).length;
    assert(vaseSites === 2,
      `drawLilyVase definition+call sites = ${vaseSites}, expected 2 (one vase)`);
    assert(pixelSrc.includes('function pickVaseSpot(') &&
           pixelSrc.includes('vaseSpot = pickVaseSpot(cells)'),
      'single-vase spot picker not wired into drawScene');
    return 'spines only for real notebooks; one vase claimed per frame';
  });

  check('room: hanging sign lowered, sofa group shifted left', () => {
    assert(/id: 'new-bookcase', x: 32, y: 24, w: 80, h: 21/.test(pixelSrc),
      'new-bookcase hit zone is not at the lowered sign rect (32,24,80x21)');
    assert(pixelSrc.includes('var x = 32, y = 24 + dy, w = 80, h = 21'),
      'hanging sign not drawn at y=24');
    assert(pixelSrc.includes('var SOFA_DX = -16') &&
           pixelSrc.includes('ctx.translate(SOFA_DX * SS, 0)'),
      'sofa/coffee-table left shift (SOFA_DX=-16) missing');
    return 'sign top y=24 clear of top bar; sofa+table+rug centre 224';
  });
}

// ------------------------------------- (l) room zones + pen settings
function roomZonesChecks() {
  const PixelHome = require(path.join(repoRoot, 'renderer', 'pixel-home.js'));
  const draw = require(path.join(repoRoot, 'renderer', 'draw.js'));

  check('room zones: reminders board vertically centred on the window', () => {
    const g = PixelHome._geometry;
    const winC = g.WINDOW_RECT.y + g.WINDOW_RECT.h / 2;
    const remC = g.REMIND_RECT.y + g.REMIND_RECT.h / 2;
    assert(Math.abs(winC - remC) <= 1,
      `board centre ${remC} vs window centre ${winC}`);
    assert(g.REMIND_RECT.x + g.REMIND_RECT.w < g.WINDOW_RECT.x,
      'reminders board overlaps the window');
    return `board y=${g.REMIND_RECT.y} centre ${remC} = window centre ${winC}`;
  });

  check('room zones: desk objects are separate zones, desk body opens nothing', () => {
    const zones = PixelHome._zones();
    const at = (x, y) => {
      const z = zones.find((q) => x >= q.x && x < q.x + q.w && y >= q.y && y < q.y + q.h);
      return z ? z.id : null;
    };
    const g = PixelHome._geometry;
    const centre = (r) => [r.x + r.w / 2, r.y + r.h / 2];
    assert(at(...centre(g.DESK_CAL_RECT)) === 'calendar', 'desk calendar centre is not Calendar');
    assert(at(...centre(g.DESK_STACK_RECT)) === 'flashcards', 'book stack centre is not Flashcard sets');
    assert(at(...centre(g.DESK_CUP_RECT)) === 'pen-settings', 'pen cup centre is not Pen settings');
    assert(at(...centre(g.REMIND_RECT)) === 'reminds', 'reminders board centre is not Reminders');
    // Desk body / drawers must not open Calendar (the old whole-desk
    // zone); the mug is the Coffee (study stats & timer) zone.
    assert(at(416, 230) === null, 'desk drawers still hit a zone: ' + at(416, 230));
    assert(at(452, 194) === 'coffee', 'mug centre is not Coffee: ' + at(452, 194));
    assert(at(380, 230) === null, 'desk front still hits a zone: ' + at(380, 230));
    for (const tip of ['Calendar — desk calendar', 'Flashcard sets', 'Pen settings']) {
      assert(zones.some((z) => z.tip.includes(tip)), 'hover tooltip missing: ' + tip);
    }
    return 'calendar/flashcards/pen-settings/coffee/reminds hit their objects only';
  });

  check('pen settings: defaults reproduce the original widths exactly', () => {
    assert(draw.penWidth(10, 0) === 4 && draw.penWidth(10, 0.5) === 7 && draw.penWidth(10, 1) === 10,
      'pen width changed at defaults');
    assert(Math.abs(draw.pencilWidth(10, 0) - 2.2) < 1e-9 &&
           Math.abs(draw.pencilWidth(10, 1) - 7.2) < 1e-9,
      'pencil width changed at defaults');
    const inkLo = draw.inkTargetWidth(10, 0, 0.3);
    const inkHi = draw.inkTargetWidth(10, 1, 0.3);
    assert(Math.abs(inkLo - 10 * 0.18 * (1.3 - 0.38 * 0.3)) < 1e-9 &&
           Math.abs(inkHi - 10 * 1.53 * (1.3 - 0.38 * 0.3)) < 1e-9,
      'ink width changed at defaults');
    return 'pen 0.4-1.0x, pencil 0.22-0.72x, ink 0.18-1.53x at defaults';
  });

  check('pen settings: pressure curve, min/max width, normalization', () => {
    // Sensitive curve: light pressure is lifted, midpoint anchored.
    assert(draw.adjustPressure(0.25, { pressure: 100 }) > 0.25,
      '100% must lift light pressure, got ' + draw.adjustPressure(0.25, { pressure: 100 }));
    assert(draw.adjustPressure(0.12, { pressure: 100 }) > 0.18,
      'lightest contact must lay a visible line');
    assert(draw.adjustPressure(0.12, { pressure: 200 }) >
           draw.adjustPressure(0.12, { pressure: 100 }),
      'higher pen sensitivity must lift a light touch further');
    assert(draw.adjustPressure(0.75, { pressure: 200 }) >
           draw.adjustPressure(0.75, { pressure: 100 }),
      'higher pen sensitivity must steepen heavy pressure too');
    assert(draw.adjustPressure(0.5, { pressure: 200 }) === 0.5, 'mouse midpoint must not move');
    assert(draw.adjustPressure(0, { pressure: 200 }) === 0, 'zero pressure stays zero');
    assert(draw.adjustPressure(1, { pressure: 200 }) === 1, 'full pressure stays full');
    assert(draw.adjustPressure(0.9, { pressure: 0 }) === 0.5, '0% must pin pressure to 0.5');
    assert(draw.penWidth(10, 0, { minWidth: 10, maxWidth: 200 }) === 1, 'min width ignored');
    assert(draw.penWidth(10, 1, { minWidth: 10, maxWidth: 200 }) === 20, 'max width ignored');
    const n = draw.normalizePenSettings({ smoothness: 999, pressure: -5, minWidth: 90, maxWidth: 20 });
    assert(n.smoothness === 100 && n.pressure === 0 && n.maxWidth > n.minWidth,
      'normalization failed: ' + JSON.stringify(n));
    assert(draw.normalizePenSettings(null).smoothness === draw.DEFAULT_PEN_SETTINGS.smoothness,
      'null settings must fall back to defaults');
    return 'curve around 0.5, min/max honoured, junk clamped';
  });

  check('pen settings: stabilization smooths jitter, keeps up with travel', () => {
    const prev = { x: 0, y: 0, p: 0.5 };
    const raw = { x: 2, y: 3, p: 0.9 };
    const off = draw.stabilizePoint(prev, raw, { smoothness: 0 });
    assert(off.x === 2 && off.y === 3, 'smoothness 0 must return the raw point');
    const strong = draw.stabilizePoint(prev, raw, { smoothness: 100 });
    assert(Math.hypot(strong.x, strong.y) < Math.hypot(raw.x, raw.y) * 0.4,
      'strong smoothing barely moved the jitter point: ' + JSON.stringify(strong));
    const far = draw.stabilizePoint(prev, { x: 120, y: 0, p: 0.5 }, { smoothness: 100 });
    assert(far.x > 110, 'stabilization lags behind fast travel: x=' + far.x);
    return 'jitter damped, fast stroke keeps up, 0 = raw';
  });

  check('pen settings: engine capture applies smoothing + pressure, snapshots min/max', () => {
    const ctx = {
      beginPath() {}, moveTo() {}, lineTo() {}, quadraticCurveTo() {},
      stroke() {}, clearRect() {}, setTransform() {}, save() {}, restore() {},
      closePath() {}, ellipse() {}, arc() {}, fill() {}, fillRect() {},
    };
    const handlers = {};
    const canvas = {
      style: {}, width: 0, height: 0,
      getContext: () => ctx,
      addEventListener(name, fn) { handlers[name] = fn; },
      setPointerCapture() {},
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 794, height: 1123 }),
    };
    const engine = new draw.DrawEngine(canvas, {
      penSettings: { smoothness: 100, pressure: 200, minWidth: 10, maxWidth: 200 },
    });
    const ev = (x, y, p, t) => ({
      clientX: x, clientY: y, pressure: p, pointerType: 'pen', button: 0,
      timeStamp: t, preventDefault() {},
    });
    handlers.pointerdown(ev(100, 100, 0.75, 0));
    handlers.pointermove(ev(102, 104, 0.75, 16)); // jittery small move
    handlers.pointermove(ev(104, 96, 0.75, 32));
    handlers.pointerup(ev(104, 96, 0.75, 48));
    const strokes = engine.getStrokes();
    assert(strokes.length === 1, 'expected 1 stroke, got ' + strokes.length);
    const st = strokes[0];
    assert(st.pen && st.pen.minWidth === 10 && st.pen.maxWidth === 200,
      'min/max snapshot missing on stroke: ' + JSON.stringify(st.pen));
    assert(st.points[0].p > 0.8, 'pressure 200% not applied at capture: p=' + st.points[0].p);
    const mid = st.points[1];
    assert(Math.abs(mid.y - 100) < 2,
      'stabilization did not damp jitter at capture: y=' + mid.y);
    // Changing settings afterwards must not change this stroke's width.
    const widthBefore = engine._strokeWidth(st, 1);
    engine.setPenSettings({ smoothness: 0, pressure: 100, minWidth: 40, maxWidth: 100 });
    assert(engine._strokeWidth(st, 1) === widthBefore && widthBefore === 6,
      'old stroke width changed with settings: ' + widthBefore);
    return 'capture smoothed + pressure-shaped; snapshot immune to later changes';
  });

  check('pen input: hover never inks, light contact draws (Deco 640)', () => {
    // Hover definition: pen, no tip button, no pressure.
    assert(draw.isPenHover({ pointerType: 'pen', buttons: 0, pressure: 0 }), 'hover not detected');
    assert(!draw.isPenHover({ pointerType: 'pen', buttons: 1, pressure: 0 }), 'tip button = contact');
    assert(!draw.isPenHover({ pointerType: 'pen', buttons: 0, pressure: 0.02 }), 'any pressure = contact');
    assert(draw.isPenHover({ pointerType: 'pen', buttons: 2, pressure: 0 }), 'barrel button alone = hover');
    assert(!draw.isPenHover({ pointerType: 'mouse', buttons: 0, pressure: 0 }), 'mouse must be unchanged');
    assert(draw.contactPressure({ pointerType: 'pen', buttons: 1, pressure: 0 }) ===
      draw.PEN_PRESSURE_FLOOR, 'light contact must get the pressure floor');
    assert(draw.contactPressure({ pointerType: 'mouse', buttons: 1, pressure: 0 }) === 0.5,
      'mouse pressure fallback must stay 0.5');

    const ctx = { beginPath() {}, moveTo() {}, lineTo() {}, quadraticCurveTo() {},
      stroke() {}, clearRect() {}, setTransform() {}, save() {}, restore() {},
      closePath() {}, ellipse() {}, arc() {}, fill() {}, fillRect() {} };
    const handlers = {};
    const canvas = { style: {}, width: 0, height: 0, getContext: () => ctx,
      addEventListener(name, fn) { handlers[name] = fn; },
      setPointerCapture() {},
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 794, height: 1123 }) };
    const engine = new draw.DrawEngine(canvas, {});
    engine.setBeautify(false);
    const hover = (x, y) => ({ clientX: x, clientY: y, pointerType: 'pen',
      button: -1, buttons: 0, pressure: 0, pointerId: 1, preventDefault() {} });
    const touch = (x, y, p) => ({ clientX: x, clientY: y, pointerType: 'pen',
      button: 0, buttons: 1, pressure: p, pointerId: 1, preventDefault() {} });
    // Hover down + hover moves: no stroke at all.
    handlers.pointerdown(hover(100, 100));
    handlers.pointermove(hover(160, 100));
    handlers.pointermove(hover(220, 100));
    assert(engine.getStrokes().length === 0 && !engine._current,
      'hovering pen started ink');
    // Light touch: button down, pressure still 0 -> draws, floored.
    handlers.pointerdown(touch(100, 200, 0));
    handlers.pointermove(touch(140, 200, 0.01));
    const during = engine._current.points.length;
    // Hover mid-stroke adds nothing and does not join across the gap.
    handlers.pointermove(hover(300, 200));
    handlers.pointermove(hover(400, 200));
    assert(engine._current.points.length === during,
      'hover move continued the stroke');
    assert(engine._current.points.every((q) => q.x < 200),
      'hover position leaked into the stroke');
    handlers.pointermove(touch(180, 200, 0.3));
    handlers.pointerup({ clientX: 180, clientY: 200, pointerType: 'pen',
      button: 0, buttons: 0, pressure: 0, pointerId: 1, preventDefault() {} });
    const strokes = engine.getStrokes();
    assert(strokes.length === 1, 'expected 1 stroke, got ' + strokes.length);
    assert(strokes[0].points[0].p > 0.15,
      'light-touch first point too faint: p=' + strokes[0].points[0].p);
    assert(strokes[0].points.every((q) => q.p > 0.1),
      'a contact point fell below the visible floor');
    // Mouse stroke still works exactly as before.
    const mouse = (x, y) => ({ clientX: x, clientY: y, pointerType: 'mouse',
      button: 0, buttons: 1, pressure: 0.5, pointerId: 2, preventDefault() {} });
    handlers.pointerdown(mouse(100, 300));
    handlers.pointermove(mouse(160, 300));
    handlers.pointerup(mouse(160, 300));
    assert(engine.getStrokes().length === 2, 'mouse stroke broke');
    assert(engine.getStrokes()[1].points.every((q) => q.p === 0.5),
      'mouse pressure must stay at the 0.5 midpoint');
    return 'hover=no ink, light touch floored+visible, mouse unchanged';
  });

  check('pen input: barrel/eraser-end down while hovering inks nothing', () => {
    // Hover-down = pen with buttons reported, no tip bit, no pressure.
    // Barrel (button 2/buttons 2) and eraser-end (button 5/buttons 32)
    // pressed above the tablet must not start a stroke (no saved dot).
    assert(draw.isPenHoverDown({ pointerType: 'pen', button: 2, buttons: 2, pressure: 0 }),
      'barrel-button down must be hover');
    assert(draw.isPenHoverDown({ pointerType: 'pen', button: 5, buttons: 32, pressure: 0 }),
      'eraser-end down must be hover');
    assert(draw.isPenHoverDown({ pointerType: 'pen', button: -1, buttons: 0, pressure: 0 }),
      'plain hover down must stay hover');
    assert(!draw.isPenHoverDown({ pointerType: 'pen', button: 0, buttons: 1, pressure: 0 }),
      'tip down is contact');
    assert(!draw.isPenHoverDown({ pointerType: 'pen', button: 2, buttons: 3, pressure: 0 }),
      'tip+barrel down is contact');
    assert(!draw.isPenHoverDown({ pointerType: 'pen', button: 2, buttons: 2, pressure: 0.02 }),
      'any pressure is contact');
    assert(!draw.isPenHoverDown({ pointerType: 'pen', button: 0, pressure: 0 }),
      'legacy down without buttons still starts a stroke');
    assert(!draw.isPenHoverDown({ pointerType: 'mouse', button: 2, buttons: 2, pressure: 0 }),
      'mouse right-click must be unchanged (not pen hover)');

    const ctx = { beginPath() {}, moveTo() {}, lineTo() {}, quadraticCurveTo() {},
      stroke() {}, clearRect() {}, setTransform() {}, save() {}, restore() {},
      closePath() {}, ellipse() {}, arc() {}, fill() {}, fillRect() {} };
    const handlers = {};
    const canvas = { style: {}, width: 0, height: 0, getContext: () => ctx,
      addEventListener(name, fn) { handlers[name] = fn; },
      setPointerCapture() {},
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 794, height: 1123 }) };
    const engine = new draw.DrawEngine(canvas, {});
    engine.setBeautify(false);
    const down = (x, y, button, buttons) => ({ clientX: x, clientY: y,
      pointerType: 'pen', button, buttons, pressure: 0, pointerId: 1,
      preventDefault() {} });
    const up = (x, y, button) => ({ clientX: x, clientY: y, pointerType: 'pen',
      button, buttons: 0, pressure: 0, pointerId: 1, preventDefault() {} });
    // Barrel down + hover move + release: 0 strokes, no open stroke.
    handlers.pointerdown(down(100, 100, 2, 2));
    handlers.pointermove(down(160, 100, -1, 2));
    handlers.pointerup(up(160, 100, 2));
    assert(engine.getStrokes().length === 0 && !engine._current,
      'barrel-button hover down inked a dot');
    // Eraser-end down + hover move + release: still 0 strokes.
    handlers.pointerdown(down(100, 200, 5, 32));
    handlers.pointermove(down(160, 200, -1, 32));
    handlers.pointerup(up(160, 200, 5));
    assert(engine.getStrokes().length === 0 && !engine._current,
      'eraser-end hover down inked a dot');
    // Mouse right-click: unchanged, still no stroke.
    handlers.pointerdown({ clientX: 100, clientY: 300, pointerType: 'mouse',
      button: 2, buttons: 2, pressure: 0.5, pointerId: 2, preventDefault() {} });
    handlers.pointerup({ clientX: 100, clientY: 300, pointerType: 'mouse',
      button: 2, buttons: 0, pressure: 0, pointerId: 2, preventDefault() {} });
    assert(engine.getStrokes().length === 0, 'mouse right-click inked');
    // Engine not wedged: a real tip touch afterwards draws normally.
    handlers.pointerdown(down(100, 400, 0, 1));
    handlers.pointermove({ clientX: 160, clientY: 400, pointerType: 'pen',
      button: -1, buttons: 1, pressure: 0.3, pointerId: 1, preventDefault() {} });
    handlers.pointerup(up(160, 400, 0));
    assert(engine.getStrokes().length === 1, 'tip touch after hover downs broke');
    // Pin resize handle guards hover on both down and move (app.js).
    const appJs = readRepo('renderer/app.js');
    const resizeSrc = appJs.slice(appJs.indexOf('function makePinResizable'),
      appJs.indexOf('function isPinPicture'));
    assert(resizeSrc.includes('penHoverDown(e)'),
      'pin resize pointerdown must guard hover');
    assert(resizeSrc.includes('penHover(ev)'),
      'pin resize pointermove must guard hover');
    return 'barrel+eraser-end hover down = 0 strokes; mouse/tip unchanged; pin resize guarded';
  });

  check('pen input: coalesced samples + fast-stroke interpolation', () => {
    assert(draw.coalescedEvents({}).length === 1, 'coalesced fallback must be [event]');
    assert(draw.coalescedEvents({ getCoalescedEvents: () => [] }).length === 1,
      'empty coalesced list must fall back to [event]');
    const filled = draw.interpolatePoints({ x: 0, y: 0, p: 0.2 },
      { x: 80, y: 0, p: 0.6 }, 8);
    assert(filled.length === 10 && filled[9].x === 80,
      'fast gap not interpolated: ' + filled.length + ' samples');

    const ctx = { beginPath() {}, moveTo() {}, lineTo() {}, quadraticCurveTo() {},
      stroke() {}, clearRect() {}, setTransform() {}, save() {}, restore() {},
      closePath() {}, ellipse() {}, arc() {}, fill() {}, fillRect() {} };
    const handlers = {};
    const canvas = { style: {}, width: 0, height: 0, getContext: () => ctx,
      addEventListener(name, fn) { handlers[name] = fn; },
      setPointerCapture() {},
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 794, height: 1123 }) };
    const engine = new draw.DrawEngine(canvas, { penSettings: { smoothness: 0 } });
    engine.setBeautify(false);
    const touch = (x, y) => ({ clientX: x, clientY: y, pointerType: 'pen',
      button: 0, buttons: 1, pressure: 0.4, pointerId: 1, preventDefault() {} });
    handlers.pointerdown(touch(100, 100));
    // One frame carrying 4 contact samples + 1 hover sample, ending in
    // a fast 160px jump: every contact sample lands, hover is dropped,
    // and the jump is interpolated (no gap wider than ~9px).
    const batch = [touch(120, 100), touch(140, 100),
      { clientX: 500, clientY: 500, pointerType: 'pen', button: -1,
        buttons: 0, pressure: 0, pointerId: 1, preventDefault() {} },
      touch(300, 100)];
    const frame = touch(300, 100);
    frame.getCoalescedEvents = () => batch;
    handlers.pointermove(frame);
    handlers.pointerup(touch(300, 100));
    const pts = engine.getStrokes()[0].points;
    assert(pts.some((q) => Math.abs(q.x - 120) < 1) &&
           pts.some((q) => Math.abs(q.x - 140) < 1),
      'coalesced samples were missed');
    assert(pts.every((q) => q.x <= 301 && q.y < 200),
      'hover sample inside coalesced batch inked');
    let maxGap = 0;
    for (let i = 1; i < pts.length; i++) {
      maxGap = Math.max(maxGap, Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y));
    }
    assert(maxGap <= 9.5, 'fast stroke left a ' + maxGap.toFixed(1) + 'px gap');
    return pts.length + ' points, max gap ' + maxGap.toFixed(1) + 'px, hover sample dropped';
  });

  check('pen input: every ink surface guards hover + Settings slider persists', () => {
    const appJs = readRepo('renderer/app.js');
    const drawJs = readRepo('renderer/draw.js');
    // Notebook + pinboard draw modal share DrawEngine; whiteboard,
    // scratch and zoom box have their own handlers in app.js.
    for (const needle of ['penHoverDown(e)', 'penHover(e)', 'coalesced(e)',
        'contactPressure(', 'pushInkPoint(']) {
      assert(appJs.includes(needle), 'app.js ink surface missing ' + needle);
    }
    assert((appJs.match(/penHover\(e\)/g) || []).length >= 3,
      'whiteboard/scratch/zoombox must each guard hover moves');
    assert(drawJs.includes('isPenHover') && drawJs.includes('getCoalescedEvents'),
      'DrawEngine hover/coalesced handling missing');
    assert(appJs.includes("penSlider.id = 'settings-pen-sensitivity'") &&
           appJs.includes('PenSettings.save(next)'),
      'Settings Pen sensitivity slider must persist via PenSettings');
    const penSettings = readRepo('renderer/pen-settings.js');
    assert(penSettings.includes("label: 'Pen sensitivity'"),
      'pen settings dialog must label the slider Pen sensitivity');
    return 'notebook/pinboard/whiteboard/scratch/zoom guarded; slider persisted';
  });

  check('flashcard sets: save/list/delete persist, corrupt data tolerated', () => {
    const store = new Map();
    const sandbox = {
      console, setTimeout, clearTimeout,
      localStorage: {
        getItem: (k) => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => store.set(k, String(v)),
        removeItem: (k) => store.delete(k),
      },
    };
    sandbox.window = sandbox;
    vm.createContext(sandbox);
    vm.runInContext(readRepo('renderer/ai.js'), sandbox, { filename: 'renderer/ai.js' });
    const ai = sandbox.window.MacNotesAI;
    assert(ai && ai.listFlashcardSets().length === 0, 'library should start empty');
    const saved = ai.saveFlashcardSet({
      title: 'DSA', scope: 'notebook',
      cards: [{ front: 'Big-O?', back: 'Growth bound' }, { front: '', back: '' }],
      quiz: [{ question: 'Pick', choices: ['a', 'b'], answerIndex: 9, explanation: 'b' },
             { question: 'Broken', choices: ['only'], answerIndex: 0 }],
    });
    assert(saved && saved.cards.length === 1 && saved.quiz.length === 1 &&
           saved.quiz[0].answerIndex === 0,
      'set not normalized on save: ' + JSON.stringify(saved));
    assert(ai.listFlashcardSets().length === 1 &&
           ai.listFlashcardSets()[0].title === 'DSA', 'saved set not listed');
    assert(store.has('macnotes-flashcard-sets'), 'set not persisted to storage');
    assert(ai.saveFlashcardSet({ title: 'Empty', cards: [], quiz: [] }) === null,
      'empty set must not be saved');
    store.set('macnotes-flashcard-sets', '{corrupt json');
    assert(ai.listFlashcardSets().length === 0, 'corrupt storage must read as empty');
    store.set('macnotes-flashcard-sets', JSON.stringify([saved]));
    assert(ai.deleteFlashcardSet(saved.id) === true &&
           ai.listFlashcardSets().length === 0, 'delete did not remove the set');
    return 'normalized, persisted, listed, deleted; corrupt reads empty';
  });

  check('flashcard template: 4-line cards parse, blank line splits', () => {
    const store = new Map();
    const sandbox = {
      console, setTimeout, clearTimeout,
      localStorage: {
        getItem: (k) => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => store.set(k, String(v)),
        removeItem: (k) => store.delete(k),
      },
    };
    sandbox.window = sandbox;
    vm.createContext(sandbox);
    vm.runInContext(readRepo('renderer/ai.js'), sandbox, { filename: 'renderer/ai.js' });
    const ai = sandbox.window.MacNotesAI;
    const parsed = ai.parseFlashcardTemplate(
      '\n  apple  \r\n/ˈæp.əl/\nquả táo\nShe eats an apple every morning.\r\n' +
      '\r\n\r\nlibrary\n/ˈlaɪ.brər.i/\nthư viện\nThe library closes at nine.\n\n');
    assert(parsed.ok && parsed.errors.length === 0 && parsed.cards.length === 2,
      'valid template must parse: ' + JSON.stringify(parsed));
    const card = parsed.cards[0];
    assert(card.word === 'apple' && card.pronunciation === '/ˈæp.əl/' &&
           card.meaning === 'quả táo' &&
           card.example === 'She eats an apple every morning.',
      'template fields wrong: ' + JSON.stringify(card));
    assert(card.front === 'apple\n/ˈæp.əl/' &&
           card.back === 'quả táo\nShe eats an apple every morning.',
      'front must be word+pronunciation, back meaning+example: ' +
        JSON.stringify(card));
    return 'CRLF/extra blank lines tolerated, fields + front/back exact';
  });

  check('flashcard template: wrong line counts report their lines', () => {
    const store = new Map();
    const sandbox = {
      console, setTimeout, clearTimeout,
      localStorage: {
        getItem: (k) => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => store.set(k, String(v)),
        removeItem: (k) => store.delete(k),
      },
    };
    sandbox.window = sandbox;
    vm.createContext(sandbox);
    vm.runInContext(readRepo('renderer/ai.js'), sandbox, { filename: 'renderer/ai.js' });
    const ai = sandbox.window.MacNotesAI;
    const bad = ai.parseFlashcardTemplate(
      'only\ntwo\n\na\nb\nc\nd\ne\n\napple\n/x/\nquả táo\nAn apple.');
    assert(!bad.ok && bad.cards.length === 1,
      'bad blocks must block saving, good card still previews: ' +
        JSON.stringify(bad));
    assert(bad.errors.length === 2 && bad.errors[0].line === 1 &&
           bad.errors[0].endLine === 2 && /Lines 1–2 could not be read/.test(bad.errors[0].message) &&
           bad.errors[1].line === 4 && bad.errors[1].endLine === 8 &&
           /Lines 4–8 could not be read/.test(bad.errors[1].message),
      'errors must name the line range: ' + JSON.stringify(bad.errors));
    const empty = ai.parseFlashcardTemplate('  \n\n');
    assert(!empty.ok && empty.errors.length === 1 && empty.errors[0].line === 1,
      'empty input must error at line 1: ' + JSON.stringify(empty));
    const dup = ai.parseFlashcardTemplate(
      'apple\n/x/\nquả táo\nAn apple.\n\nApple\n/y/\nquả táo\nAnother apple.');
    assert(dup.ok && dup.warnings.length === 1 && dup.warnings[0].line === 6 &&
           /already appears on line 1/.test(dup.warnings[0].message),
      'duplicate word must warn with both lines: ' + JSON.stringify(dup));
    const many = Array.from({ length: 101 }, (_, i) =>
      'w' + i + '\n/p/\nm\nex').join('\n\n');
    const capped = ai.parseFlashcardTemplate(many);
    assert(!capped.ok && capped.cards.length === 100 &&
           capped.errors.some((e) => /at most 100 cards/.test(e.message)),
      'over-cap template must error, not truncate silently');
    return '2/5-line blocks, empty, duplicate and >100 all reported by line';
  });

  check('flashcard input: colon/hyphen/tab one-line formats parse', () => {
    const store = new Map();
    const sandbox = {
      console, setTimeout, clearTimeout,
      localStorage: {
        getItem: (k) => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => store.set(k, String(v)),
        removeItem: (k) => store.delete(k),
      },
    };
    sandbox.window = sandbox;
    vm.createContext(sandbox);
    vm.runInContext(readRepo('renderer/ai.js'), sandbox, { filename: 'renderer/ai.js' });
    const ai = sandbox.window.MacNotesAI;
    // Single colon (the owner's format), consecutive lines, no blanks.
    const colon = ai.parseFlashcardTemplate(
      'laptop : máy tính xách tay\nmouse : chuột\nkeyboard : bàn phím');
    assert(colon.ok && colon.cards.length === 3 &&
           colon.cards[0].word === 'laptop' &&
           colon.cards[0].meaning === 'máy tính xách tay' &&
           colon.cards[0].pronunciation === '' && colon.cards[0].example === '' &&
           colon.cards[0].front === 'laptop' &&
           colon.cards[0].back === 'máy tính xách tay',
      'single-colon lines must each be a card: ' + JSON.stringify(colon));
    const doubleColon = ai.parseFlashcardTemplate('laptop :: portable computer');
    assert(doubleColon.ok && doubleColon.cards[0].meaning === 'portable computer',
      '"::" must still be accepted harmlessly: ' + JSON.stringify(doubleColon));
    const hyphen = ai.parseFlashcardTemplate(
      'well-known - famous\nmother-in-law - spouse\'s mother');
    assert(hyphen.ok && hyphen.cards.length === 2 &&
           hyphen.cards[0].word === 'well-known' &&
           hyphen.cards[1].word === 'mother-in-law',
      'spaced hyphen splits, hyphenated words survive: ' + JSON.stringify(hyphen));
    const tab = ai.parseFlashcardTemplate('laptop\tportable computer\nmouse\tchuột');
    assert(tab.ok && tab.cards.length === 2 && tab.cards[1].meaning === 'chuột',
      'tab-separated lines must parse: ' + JSON.stringify(tab));
    // Earliest separator wins inside one line.
    const earliest = ai.parseFlashcardTemplate(
      'laptop : a computer - portable\nwell-known - famous: everyone knows it');
    assert(earliest.ok && earliest.cards[0].meaning === 'a computer - portable' &&
           earliest.cards[1].word === 'well-known' &&
           earliest.cards[1].meaning === 'famous: everyone knows it',
      'earliest separator must win: ' + JSON.stringify(earliest));
    const emptySide = ai.parseFlashcardTemplate('apple :\ncat : animal');
    assert(!emptySide.ok && emptySide.cards.length === 1 &&
           emptySide.errors.length === 1 && emptySide.errors[0].line === 1,
      'empty meaning side must error on its line: ' + JSON.stringify(emptySide));
    return 'single colon, "::", spaced hyphen, tab, earliest-separator, empty side';
  });

  check('flashcard input: 3-line, 4-line and mixed formats, no misreads', () => {
    const store = new Map();
    const sandbox = {
      console, setTimeout, clearTimeout,
      localStorage: {
        getItem: (k) => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => store.set(k, String(v)),
        removeItem: (k) => store.delete(k),
      },
    };
    sandbox.window = sandbox;
    vm.createContext(sandbox);
    vm.runInContext(readRepo('renderer/ai.js'), sandbox, { filename: 'renderer/ai.js' });
    const ai = sandbox.window.MacNotesAI;
    const three = ai.parseFlashcardTemplate(
      'library\na place where you can borrow books\nThe library closes at nine.');
    assert(three.ok && three.cards.length === 1 &&
           three.cards[0].word === 'library' &&
           three.cards[0].pronunciation === '' &&
           three.cards[0].meaning === 'a place where you can borrow books' &&
           three.cards[0].example === 'The library closes at nine.' &&
           three.cards[0].front === 'library' &&
           three.cards[0].back ===
             'a place where you can borrow books\nThe library closes at nine.',
      '3-line block (no pronunciation) must parse: ' + JSON.stringify(three));
    // Separators inside a block's meaning/example must not split it.
    const threeSep = ai.parseFlashcardTemplate(
      'laptop\nmáy tính - xách tay\nNote : I use it every day.');
    assert(threeSep.ok && threeSep.cards.length === 1 &&
           threeSep.cards[0].meaning === 'máy tính - xách tay' &&
           threeSep.cards[0].example === 'Note : I use it every day.',
      'separators inside a 3-line block must not misclassify: ' +
        JSON.stringify(threeSep));
    // Reviewer probe: separators in BOTH meaning and example, and
    // no final punctuation — still one 3-line block card.
    const probe = ai.parseFlashcardTemplate(
      'laptop\nmáy tính - xách tay\nI use it - every day');
    assert(probe.ok && probe.cards.length === 1 && probe.errors.length === 0 &&
           probe.cards[0].word === 'laptop' &&
           probe.cards[0].meaning === 'máy tính - xách tay' &&
           probe.cards[0].example === 'I use it - every day',
      '3-line block with separators in meaning+example must parse as one card: ' +
        JSON.stringify(probe));
    const probeColon = ai.parseFlashcardTemplate(
      'laptop\nmáy tính : xách tay\nNote : I use it every day');
    assert(probeColon.ok && probeColon.cards.length === 1 &&
           probeColon.cards[0].meaning === 'máy tính : xách tay' &&
           probeColon.cards[0].example === 'Note : I use it every day',
      'colon variant of the probe must parse as one card: ' +
        JSON.stringify(probeColon));
    // 3-line block + one-line card with no blank line reads as a
    // 4-line block, but must warn instead of silently swallowing it.
    const swallowed = ai.parseFlashcardTemplate(
      'library\na place to borrow books\nThe library closes at nine\n' +
      'mouse : pointing device');
    assert(swallowed.ok && swallowed.cards.length === 1 &&
           swallowed.warnings.length === 1 && swallowed.warnings[0].line === 4 &&
           /blank line before it/.test(swallowed.warnings[0].message),
      'ambiguous 4-line shape must warn about the blank line: ' +
        JSON.stringify(swallowed));
    const fourSep = ai.parseFlashcardTemplate(
      'apple\n/ˈæp.əl/\nfruit : red or green\nNote - she eats one daily.');
    assert(fourSep.ok && fourSep.cards.length === 1 &&
           fourSep.cards[0].pronunciation === '/ˈæp.əl/' &&
           fourSep.cards[0].meaning === 'fruit : red or green',
      'separators inside a 4-line block must not misclassify: ' +
        JSON.stringify(fourSep));
    const pronThree = ai.parseFlashcardTemplate('apple\n/ˈæp.əl/\nquả táo');
    assert(pronThree.ok && pronThree.cards[0].pronunciation === '/ˈæp.əl/' &&
           pronThree.cards[0].meaning === 'quả táo' &&
           pronThree.cards[0].example === '',
      '3 lines with a pronunciation line read as word/pron/meaning: ' +
        JSON.stringify(pronThree));
    const mixed = ai.parseFlashcardTemplate(
      'laptop : portable computer\nmouse - pointing device\n\n' +
      'library\na place to borrow books\nThe library closes at nine.\n\n' +
      'apple\n/AP-uhl/\na round fruit\nShe eats an apple.\n\n' +
      'server\ta computer that provides services');
    assert(mixed.ok && mixed.cards.length === 5 &&
           mixed.cards.map((c) => c.word).join(',') ===
             'laptop,mouse,library,apple,server',
      'mixed formats in one paste must all parse: ' + JSON.stringify(mixed));
    // A broken one-line card among good ones errors on its own line
    // instead of being swallowed as a block card.
    const broken = ai.parseFlashcardTemplate(
      'apple : fruit\nbanana yellow fruit\ncat : animal');
    assert(!broken.ok && broken.cards.length === 2 &&
           broken.errors.length === 1 && broken.errors[0].line === 2,
      'broken middle line must error by line: ' + JSON.stringify(broken));
    const dup = ai.parseFlashcardTemplate('apple : fruit\nApple - fruit');
    assert(dup.ok && dup.warnings.length === 1 && dup.warnings[0].line === 2,
      'duplicate warning must keep working for one-line cards: ' +
        JSON.stringify(dup));
    return '3-line, 4-line, pronunciation detection, mixed, broken-line errors';
  });

  check('flashcard drafts: per-folder keep/restore/clear, title required', () => {
    const store = new Map();
    const sandbox = {
      console, setTimeout, clearTimeout,
      localStorage: {
        getItem: (k) => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => store.set(k, String(v)),
        removeItem: (k) => store.delete(k),
      },
    };
    sandbox.window = sandbox;
    vm.createContext(sandbox);
    vm.runInContext(readRepo('renderer/ai.js'), sandbox, { filename: 'renderer/ai.js' });
    const ai = sandbox.window.MacNotesAI;
    const folder = ai.createFlashcardFolder('English for IT');
    const other = ai.createFlashcardFolder('DSA');
    assert(ai.loadFlashcardDraft(folder.id) === null, 'no draft at first');
    assert(ai.saveFlashcardDraft(folder.id, {
      title: 'Topic 3', text: 'laptop : portable computer', color: '#8fb8dd',
    }) === true, 'draft save failed');
    const draft = ai.loadFlashcardDraft(folder.id);
    assert(draft && draft.title === 'Topic 3' &&
           draft.text === 'laptop : portable computer' &&
           draft.color === '#8FB8DD',
      'draft must restore title/cards/colour: ' + JSON.stringify(draft));
    assert(ai.loadFlashcardDraft(other.id) === null,
      'drafts are per folder, not shared');
    // Clearing the fields clears the draft.
    ai.saveFlashcardDraft(folder.id, { title: '', text: '  ', color: '#8FB8DD' });
    assert(ai.loadFlashcardDraft(folder.id) === null,
      'empty fields must clear the draft');
    ai.saveFlashcardDraft(folder.id, { title: 'T', text: 'a : b' });
    ai.clearFlashcardDraft(folder.id);
    assert(ai.loadFlashcardDraft(folder.id) === null, 'explicit clear failed');
    store.set('macnotes-flashcard-draft-' + folder.id, '{corrupt');
    assert(ai.loadFlashcardDraft(folder.id) === null,
      'corrupt draft must read as none');
    const noTitle = ai.addManualFlashcardSet({
      title: '  ', folderId: folder.id, text: 'laptop : portable computer',
    });
    assert(!noTitle.set && /title/.test(noTitle.error),
      'missing title must be refused with a message: ' + JSON.stringify(noTitle));
    const saved = ai.addManualFlashcardSet({
      title: 'Topic 3', folderId: folder.id,
      text: 'laptop : portable computer\nmouse - pointing device',
    });
    assert(saved.set && saved.set.cards.length === 2 &&
           saved.set.cards[0].front === 'laptop' &&
           saved.set.cards[1].back === 'pointing device',
      'one-line manual set must save: ' + JSON.stringify(saved));
    const doomed = ai.createFlashcardFolder('Doomed');
    ai.saveFlashcardDraft(doomed.id, { title: 'T', text: 'a : b' });
    ai.deleteFlashcardFolder(doomed.id);
    assert(ai.loadFlashcardDraft(doomed.id) === null,
      'deleting a folder must drop its draft');
    return 'draft keep/restore/clear per folder; title required; one-line save';
  });

  check('flashcard folders: CRUD, manual set + colour, old AI sets loose', () => {
    const store = new Map();
    const sandbox = {
      console, setTimeout, clearTimeout,
      localStorage: {
        getItem: (k) => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => store.set(k, String(v)),
        removeItem: (k) => store.delete(k),
      },
    };
    sandbox.window = sandbox;
    vm.createContext(sandbox);
    // A pre-folder AI set exactly as 0.6.7 stored it.
    store.set('macnotes-flashcard-sets', JSON.stringify([
      { id: 'old1', title: 'DSA', scope: 'notebook', createdAt: 1000,
        cards: [{ front: 'Big-O?', back: 'Growth bound' }], quiz: [] },
    ]));
    vm.runInContext(readRepo('renderer/ai.js'), sandbox, { filename: 'renderer/ai.js' });
    const ai = sandbox.window.MacNotesAI;
    const old = ai.listFlashcardSets()[0];
    assert(old && old.source === 'ai' && old.folderId === null &&
           /^#[0-9A-F]{6}$/.test(old.color) &&
           old.cards[0].front === 'Big-O?',
      'old AI set must normalize loose with a colour: ' + JSON.stringify(old));
    assert(ai.flashcardSetsInFolder(null).length === 1, 'old set must be loose');

    assert(ai.createFlashcardFolder('   ') === null, 'blank folder name refused');
    const folder = ai.createFlashcardFolder('English for IT');
    assert(folder && folder.id && store.has('macnotes-flashcard-folders'),
      'folder not created/persisted');
    const added = ai.addManualFlashcardSet({
      title: 'Topic 1', color: '#8fb8dd', folderId: folder.id,
      text: 'apple\n/ˈæp.əl/\nquả táo\nShe eats an apple.',
    });
    assert(added.set && added.set.source === 'manual' &&
           added.set.scope === 'manual' && added.set.folderId === folder.id &&
           added.set.color === '#8FB8DD' &&
           added.set.cards[0].word === 'apple' &&
           added.set.cards[0].front === 'apple\n/ˈæp.əl/',
      'manual set wrong: ' + JSON.stringify(added));
    assert(ai.flashcardSetsInFolder(folder.id).length === 1 &&
           ai.flashcardSetsInFolder(null).length === 1,
      'folder/loose split wrong');
    const badColor = ai.addManualFlashcardSet({
      title: 'Topic 2', color: 'red; background:url(x)', folderId: folder.id,
      text: 'pear\n/peər/\nquả lê\nA pear.',
    });
    assert(badColor.set && /^#[0-9A-F]{6}$/.test(badColor.set.color),
      'junk colour must fall back to the palette: ' + JSON.stringify(badColor));
    const badText = ai.addManualFlashcardSet({
      title: 'Broken', folderId: folder.id, text: 'only\ntwo',
    });
    assert(!badText.set && badText.errors && badText.errors[0].line === 1,
      'broken template must not save: ' + JSON.stringify(badText));
    assert(ai.addManualFlashcardSet({
      title: 'Ghost', folderId: 'no-such-folder', text: 'a\nb\nc\nd',
    }).error, 'missing folder must error');

    assert(ai.renameFlashcardFolder(folder.id, 'ESP') &&
           ai.listFlashcardFolders()[0].name === 'ESP', 'rename failed');
    assert(ai.renameFlashcardFolder(folder.id, '  ') === null &&
           ai.listFlashcardFolders()[0].name === 'ESP',
      'blank rename must keep the old name');
    const removed = ai.deleteFlashcardFolder(folder.id);
    assert(removed && removed.moved === 2 &&
           ai.listFlashcardFolders().length === 0 &&
           ai.flashcardSetsInFolder(null).length === 3 &&
           ai.listFlashcardSets().every((set) => set.folderId === null),
      'deleting a folder must move sets to Loose, not delete them');
    assert(ai.deleteFlashcardFolder(folder.id) === null,
      'deleting a missing folder must return null');
    store.set('macnotes-flashcard-folders', '{corrupt json');
    assert(ai.listFlashcardFolders().length === 0,
      'corrupt folder storage must read as empty');
    return 'folder CRUD + colour + manual save; old sets loose; delete moves sets';
  });

  check('flashcard folders: a folder holds about 10 sets, then refuses', () => {
    const store = new Map();
    const sandbox = {
      console, setTimeout, clearTimeout,
      localStorage: {
        getItem: (k) => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => store.set(k, String(v)),
        removeItem: (k) => store.delete(k),
      },
    };
    sandbox.window = sandbox;
    vm.createContext(sandbox);
    vm.runInContext(readRepo('renderer/ai.js'), sandbox, { filename: 'renderer/ai.js' });
    const ai = sandbox.window.MacNotesAI;
    const folder = ai.createFlashcardFolder('Cap test');
    for (let i = 0; i < 10; i++) {
      const out = ai.addManualFlashcardSet({
        title: 'Set ' + i, folderId: folder.id,
        text: 'word' + i + '\n/p/\nmeaning\nexample',
      });
      assert(out.set, 'set ' + i + ' should fit: ' + JSON.stringify(out));
    }
    const eleventh = ai.addManualFlashcardSet({
      title: 'Set 10', folderId: folder.id, text: 'word10\n/p/\nmeaning\nexample',
    });
    assert(!eleventh.set && /already holds 10 sets/.test(eleventh.error || ''),
      '11th set must be refused with a reason: ' + JSON.stringify(eleventh));
    assert(ai.flashcardSetsInFolder(folder.id).length === 10 &&
           ai.listFlashcardSets().length === 10,
      'refused set must not be stored anywhere');
    return '10 sets fit, 11th refused and not stored';
  });

  check('flashcard known marks: persist by card index, reset, old sets', () => {
    const store = new Map();
    const sandbox = {
      console, setTimeout, clearTimeout,
      localStorage: {
        getItem: (k) => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => store.set(k, String(v)),
        removeItem: (k) => store.delete(k),
      },
    };
    sandbox.window = sandbox;
    vm.createContext(sandbox);
    // A pre-marks set plus junk known values: only literal true counts.
    store.set('macnotes-flashcard-sets', JSON.stringify([
      { id: 'old1', title: 'Old', scope: 'notebook', createdAt: 1000,
        cards: [{ front: 'a', back: '1' },
                { front: 'b', back: '2', known: 'yes' },
                { front: 'c', back: '3', known: 1 },
                { front: 'd', back: '4', known: true }],
        quiz: [] },
    ]));
    vm.runInContext(readRepo('renderer/ai.js'), sandbox, { filename: 'renderer/ai.js' });
    const ai = sandbox.window.MacNotesAI;
    const old = ai.listFlashcardSets()[0];
    assert(ai.flashcardKnownCount(old) === 1 &&
           old.cards[3].known === true && !('known' in old.cards[1]) &&
           !('known' in old.cards[2]),
      'only literal known:true must survive normalization: ' +
        JSON.stringify(old.cards));
    assert(ai._internals.flashcardSetMeta(old).includes('1/4 known'),
      'set meta must show x/y known: ' + ai._internals.flashcardSetMeta(old));

    const saved = ai.saveFlashcardSet({
      title: 'DSA', scope: 'notebook',
      cards: [{ front: 'Big-O?', back: 'Growth' },
              { front: 'Stack?', back: 'LIFO' },
              { front: 'Queue?', back: 'FIFO' }],
      quiz: [],
    });
    assert(saved && ai.flashcardKnownCount(saved) === 0,
      'a new set starts with nothing known');
    const marked = ai.setFlashcardCardKnown(saved.id, 1, true);
    assert(marked && ai.flashcardKnownCount(marked) === 1,
      'marking card 1 known failed: ' + JSON.stringify(marked));
    const reread = ai.listFlashcardSets()
      .find((s) => s.id === saved.id);
    assert(reread.cards[1].known === true &&
           !reread.cards[0].known && !reread.cards[2].known &&
           store.get('macnotes-flashcard-sets').includes('"known":true'),
      'mark must persist on the stored card at its index: ' +
        JSON.stringify(reread.cards));
    // Re-saving through the existing save path keeps the marks.
    ai.saveFlashcardSet(reread);
    assert(ai.flashcardKnownCount(
      ai.listFlashcardSets().find((s) => s.id === saved.id)) === 1,
      'saveFlashcardSet must not drop known marks');
    // Still learning clears just that card.
    ai.setFlashcardCardKnown(saved.id, 0, true);
    ai.setFlashcardCardKnown(saved.id, 1, false);
    const after = ai.listFlashcardSets().find((s) => s.id === saved.id);
    assert(after.cards[0].known === true && !after.cards[1].known &&
           ai.flashcardKnownCount(after) === 1,
      'still-learning must clear only its own card: ' +
        JSON.stringify(after.cards));
    // Bad targets refuse instead of writing.
    assert(ai.setFlashcardCardKnown('no-such-set', 0, true) === null &&
           ai.setFlashcardCardKnown(saved.id, 99, true) === null &&
           ai.setFlashcardCardKnown(saved.id, -1, true) === null &&
           ai.resetFlashcardKnown('no-such-set') === null,
      'unknown set / out-of-range index must return null');
    // Marks survive their folder being deleted (sets go loose).
    const folder = ai.createFlashcardFolder('English');
    const manual = ai.addManualFlashcardSet({
      title: 'Topic 1', folderId: folder.id,
      text: 'apple : fruit\ncat : animal',
    });
    assert(manual.set && ai.flashcardKnownCount(manual.set) === 0,
      'manual set starts unmarked');
    ai.setFlashcardCardKnown(manual.set.id, 0, true);
    ai.deleteFlashcardFolder(folder.id);
    const loose = ai.listFlashcardSets().find((s) => s.id === manual.set.id);
    assert(loose && loose.folderId === null && loose.cards[0].known === true,
      'folder delete must keep sets and their marks: ' +
        JSON.stringify(loose));
    // Reset clears every mark in the set, and only that set.
    ai.setFlashcardCardKnown(saved.id, 2, true);
    const reset = ai.resetFlashcardKnown(saved.id);
    assert(reset && ai.flashcardKnownCount(reset) === 0 &&
           ai.listFlashcardSets().find((s) => s.id === saved.id)
             .cards.every((c) => !c.known) &&
           ai.flashcardKnownCount(
             ai.listFlashcardSets().find((s) => s.id === manual.set.id)) === 1,
      'reset must clear this set only');
    return 'marks persist by index, junk ignored, folder move + reset safe';
  });

  check('flashcard known marks: study UI wiring (buttons, filter, list)', () => {
    const aiJs = readRepo('renderer/ai.js');
    const css = readRepo('renderer/styles.css');
    for (const label of ['✓ Know', 'Still learning', 'Study unknown',
        'Show all cards', 'Reset marks', 'You know every card',
        'Cards in this set', 'known']) {
      assert(aiJs.includes(label), 'study UI missing "' + label + '"');
    }
    assert(aiJs.includes('setFlashcardCardKnown(opts.setId, orig, known)') &&
           aiJs.includes('resetFlashcardKnown(opts.setId)') &&
           aiJs.includes('unknownOnly'),
      'study view must persist marks and support unknown-only mode');
    // Shuffle moves saved-order indexes, never the cards, so a mark
    // can never land on the wrong card after shuffling.
    assert(aiJs.includes('var tmp = order[i]; order[i] = order[j]') &&
           !aiJs.includes('var tmp = cards[i]; cards[i] = cards[j]'),
      'shuffle must reorder indexes, not cards');
    for (const cls of ['.study-known-bar', '.study-mark-know',
        '.study-known-tick', '.study-card-row.known',
        '.study-set-progress']) {
      assert(css.includes(cls), 'styles missing ' + cls);
    }
    return 'Know/Still learning, unknown filter, reset, tick list wired';
  });

  check('flashcard edit: add/edit/delete cards, marks + fields preserved', () => {
    const store = new Map();
    const sandbox = {
      console, setTimeout, clearTimeout,
      localStorage: {
        getItem: (k) => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => store.set(k, String(v)),
        removeItem: (k) => store.delete(k),
      },
    };
    sandbox.window = sandbox;
    vm.createContext(sandbox);
    vm.runInContext(readRepo('renderer/ai.js'), sandbox, { filename: 'renderer/ai.js' });
    const ai = sandbox.window.MacNotesAI;
    const folder = ai.createFlashcardFolder('English');
    const manual = ai.addManualFlashcardSet({
      title: 'Topic 1', color: '#8FB8DD', folderId: folder.id,
      text: 'apple\n/ˈæp.əl/\nquả táo\nShe eats an apple.\n\n' +
            'cat : con mèo\n\ndog\n/dɒɡ/\ncon chó\nThe dog runs.',
    }).set;
    assert(manual && manual.cards.length === 3, 'manual set setup failed');
    ai.setFlashcardCardKnown(manual.id, 0, true);
    ai.setFlashcardCardKnown(manual.id, 2, true);
    const reread = () => ai.listFlashcardSets().find((s) => s.id === manual.id);

    // Edit the still-learning middle card: all four stored fields
    // change, front/back re-derive, every mark stays put.
    let out = ai.updateFlashcardCard(manual.id, 1, {
      front: 'cat', pronunciation: '/kæt/', back: 'con mèo nhà',
      example: 'The cat sleeps.',
    });
    assert(out.set && out.index === 1, 'edit failed: ' + JSON.stringify(out));
    let set = reread();
    assert(set.cards[1].word === 'cat' &&
           set.cards[1].pronunciation === '/kæt/' &&
           set.cards[1].meaning === 'con mèo nhà' &&
           set.cards[1].example === 'The cat sleeps.' &&
           set.cards[1].front === 'cat\n/kæt/' &&
           set.cards[1].back === 'con mèo nhà\nThe cat sleeps.',
      'vocabulary edit must store fields + derived front/back: ' +
        JSON.stringify(set.cards[1]));
    assert(set.cards[0].known === true && !set.cards[1].known &&
           set.cards[2].known === true &&
           ai.flashcardKnownCount(set) === 2 &&
           ai._internals.flashcardSetMeta(set).includes('3 cards') &&
           ai._internals.flashcardSetMeta(set).includes('2/3 known'),
      'edit must preserve marks + counts: ' + JSON.stringify(set.cards));
    assert(set.title === 'Topic 1' && set.color === '#8FB8DD' &&
           set.folderId === folder.id && set.createdAt === manual.createdAt,
      'edit must not touch set title/colour/folder/createdAt');

    // Editing a known card keeps its own mark; clearing the
    // pronunciation/example re-derives a plain-looking front/back.
    out = ai.updateFlashcardCard(manual.id, 0, {
      front: 'apple', pronunciation: '', back: 'quả táo', example: '',
    });
    set = reread();
    assert(out.set && set.cards[0].known === true &&
           set.cards[0].front === 'apple' && set.cards[0].back === 'quả táo' &&
           ai.flashcardKnownCount(set) === 2,
      'edited known card must keep its mark: ' + JSON.stringify(set.cards[0]));

    // Add: a manual set gains a vocabulary card, still learning,
    // appended without disturbing the others.
    out = ai.addFlashcardCard(manual.id, {
      front: 'bird', back: 'con chim', pronunciation: '', example: '',
    });
    set = reread();
    assert(out.set && out.index === 3 && set.cards.length === 4 &&
           set.cards[3].word === 'bird' && set.cards[3].meaning === 'con chim' &&
           set.cards[3].front === 'bird' && !set.cards[3].known &&
           ai.flashcardKnownCount(set) === 2 &&
           ai._internals.flashcardSetMeta(set).includes('2/4 known'),
      'add must append a still-learning vocabulary card: ' +
        JSON.stringify(set.cards));

    // Delete the known first card: marks travel with their cards.
    out = ai.deleteFlashcardCard(manual.id, 0);
    set = reread();
    assert(out.set && set.cards.length === 3 &&
           set.cards.map((c) => c.word).join(',') === 'cat,dog,bird' &&
           !set.cards[0].known && set.cards[1].known === true &&
           !set.cards[2].known && ai.flashcardKnownCount(set) === 1 &&
           ai._internals.flashcardSetMeta(set).includes('1/3 known'),
      'delete must keep the surviving cards and marks: ' +
        JSON.stringify(set.cards));

    // Plain (AI) cards stay plain; adding pronunciation/example
    // converts to a word card; the quiz is untouched throughout.
    const plain = ai.saveFlashcardSet({
      title: 'DSA', scope: 'notebook',
      cards: [{ front: 'Big-O?', back: 'Growth bound' },
              { front: 'Stack?', back: 'LIFO' }],
      quiz: [{ question: 'Q?', choices: ['a', 'b'], answerIndex: 0,
               explanation: '' }],
    });
    ai.setFlashcardCardKnown(plain.id, 0, true);
    out = ai.updateFlashcardCard(plain.id, 1, {
      front: 'Stack?', back: 'Last in, first out',
      pronunciation: '', example: '',
    });
    let plainSet = ai.listFlashcardSets().find((s) => s.id === plain.id);
    assert(out.set && plainSet.cards[1].front === 'Stack?' &&
           plainSet.cards[1].back === 'Last in, first out' &&
           !('word' in plainSet.cards[1]) &&
           plainSet.cards[0].known === true && plainSet.quiz.length === 1,
      'plain edit must stay front/back and keep quiz: ' +
        JSON.stringify(plainSet));
    out = ai.addFlashcardCard(plain.id, { front: 'Queue?', back: 'FIFO' });
    plainSet = ai.listFlashcardSets().find((s) => s.id === plain.id);
    assert(out.set && plainSet.cards.length === 3 &&
           plainSet.cards[2].front === 'Queue?' &&
           !('word' in plainSet.cards[2]) && !plainSet.cards[2].known,
      'a card added to a plain set without pron/example stays plain: ' +
        JSON.stringify(plainSet.cards[2]));
    out = ai.updateFlashcardCard(plain.id, 0, {
      front: 'Big-O', back: 'Growth bound',
      pronunciation: '/bɪɡ oʊ/', example: 'O(n) grows linearly.',
    });
    plainSet = ai.listFlashcardSets().find((s) => s.id === plain.id);
    assert(out.set && plainSet.cards[0].word === 'Big-O' &&
           plainSet.cards[0].front === 'Big-O\n/bɪɡ oʊ/' &&
           plainSet.cards[0].back === 'Growth bound\nO(n) grows linearly.' &&
           plainSet.cards[0].known === true,
      'pronunciation/example must convert + keep the mark: ' +
        JSON.stringify(plainSet.cards[0]));
    const fields = ai._internals.flashcardCardFields(plainSet.cards[0]);
    assert(fields.vocab && fields.front === 'Big-O' &&
           fields.pronunciation === '/bɪɡ oʊ/' &&
           fields.back === 'Growth bound' &&
           fields.example === 'O(n) grows linearly.',
      'form fields must read back as stored: ' + JSON.stringify(fields));

    // Refusals write nothing: blank sides, bad set/index, last card.
    const before = store.get('macnotes-flashcard-sets');
    assert(/front of the card is empty/.test(
             ai.addFlashcardCard(manual.id, { front: ' ', back: 'x' }).error) &&
           /back of the card is empty/.test(
             ai.updateFlashcardCard(manual.id, 0, { front: 'x', back: '' }).error) &&
           ai.addFlashcardCard('no-such-set', { front: 'x', back: 'y' }).error &&
           ai.updateFlashcardCard(manual.id, 99, { front: 'x', back: 'y' }).error &&
           ai.deleteFlashcardCard(manual.id, -1).error &&
           store.get('macnotes-flashcard-sets') === before,
      'invalid edits must error without writing');
    const single = ai.saveFlashcardSet({
      title: 'One', cards: [{ front: 'a', back: '1' }], quiz: [],
    });
    assert(/at least one card/.test(
             ai.deleteFlashcardCard(single.id, 0).error) &&
           ai.listFlashcardSets().find((s) => s.id === single.id)
             .cards.length === 1,
      'deleting the last card must be refused, set kept');

    // A full set refuses one more card.
    const full = ai.saveFlashcardSet({
      title: 'Full', quiz: [],
      cards: Array.from({ length: ai._internals.FLASHCARD_CARD_CAP },
        (_, i) => ({ front: 'w' + i, back: 'm' + i })),
    });
    assert(full && full.cards.length === ai._internals.FLASHCARD_CARD_CAP &&
           /already holds/.test(
             ai.addFlashcardCard(full.id, { front: 'x', back: 'y' }).error) &&
           ai.listFlashcardSets().find((s) => s.id === full.id)
             .cards.length === ai._internals.FLASHCARD_CARD_CAP,
      'a full set must refuse another card');
    return 'add/edit/delete immediate, marks + quiz + set fields preserved';
  });

  check('flashcard edit: library UI wiring (edit/add/delete, counts)', () => {
    const aiJs = readRepo('renderer/ai.js');
    const css = readRepo('renderer/styles.css');
    for (const label of ['Edit cards', '+ Add card', 'Save card',
        'New card', 'Pronunciation (optional)', 'Example (optional)',
        'Changes save straight away', 'editing keeps that mark']) {
      assert(aiJs.includes(label), 'edit UI missing "' + label + '"');
    }
    assert(aiJs.includes('renderEditSet(set.id, folderId)') &&
           aiJs.includes('{ fromStudy: true, unknownOnly: !!unknownOnly, dueOnly: dueOnly }') &&
           aiJs.includes('updateFlashcardCard(setId, index, input)') &&
           aiJs.includes('addFlashcardCard(setId, input)') &&
           aiJs.includes('deleteFlashcardCard(setId, i)'),
      'edit screen must be reachable from folder + study and save via core');
    // The edit screen and study view re-read the stored set, so
    // counts/progress behind them can never show a stale snapshot.
    assert(aiJs.includes('var set = storedFlashcardSet(setId)') &&
           aiJs.includes('set = storedFlashcardSet(set.id) || set') &&
           aiJs.includes("'Edit cards · ' + flashcardSetMeta(set)"),
      'edit/study views must re-read the stored set for fresh counts');
    for (const cls of ['.study-edit-list', '.study-edit-row',
        '.study-edit-form', '.study-edit-grid', '.study-edit-input']) {
      assert(css.includes(cls), 'styles missing ' + cls);
    }
    return 'Edit cards from folder + study, immediate save, fresh counts';
  });

  check('pen settings: persistence round-trip via localStorage', () => {
    const store = new Map();
    const sandbox = {
      console, setTimeout, clearTimeout,
      localStorage: {
        getItem: (k) => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => store.set(k, String(v)),
        removeItem: (k) => store.delete(k),
      },
    };
    sandbox.window = sandbox;
    sandbox.window.devicePixelRatio = 1;
    vm.createContext(sandbox);
    vm.runInContext(readRepo('renderer/draw.js'), sandbox, { filename: 'renderer/draw.js' });
    vm.runInContext(readRepo('renderer/pen-settings.js'), sandbox,
      { filename: 'renderer/pen-settings.js' });
    const PS = sandbox.window.PenSettings;
    assert(PS.load().smoothness === 12, 'low-lag smoothness default expected before first save');
    PS.save({ smoothness: 80, pressure: 150, minWidth: 20, maxWidth: 160 });
    const back = PS.load();
    assert(back.smoothness === 80 && back.pressure === 150 &&
           back.minWidth === 20 && back.maxWidth === 160,
      'settings did not round-trip: ' + JSON.stringify(back));
    assert(store.has('macnotes-pen-settings'), 'settings not persisted');
    return 'save/load round-trip, defaults before first save';
  });

  check('room zones: UI wiring (desk zones, library, pen dialog)', () => {
    const html = readRepo('renderer/index.html');
    const appJs = readRepo('renderer/app.js');
    const aiJs = readRepo('renderer/ai.js');
    assert(html.includes('pen-settings.js'), 'pen-settings.js not loaded by index.html');
    assert(appJs.includes("zone === 'flashcards'") &&
           appJs.includes('openFlashcardLibrary'), 'flashcard stack zone not wired in app.js');
    assert(appJs.includes("zone === 'pen-settings'") &&
           appJs.includes('PenSettings.open'), 'pen cup zone not wired in app.js');
    assert(aiJs.includes('saveFlashcardSet({') &&
           aiJs.includes('No flashcard sets yet'), 'AI save / empty state missing');
    assert(aiJs.includes('+ New folder') && aiJs.includes('+ New set') &&
           aiJs.includes('Rename folder') && aiJs.includes('Delete folder') &&
           aiJs.includes('Loose sets') && aiJs.includes('Set colour') &&
           aiJs.includes('parseFlashcardTemplate') &&
           aiJs.includes('macnotes-flashcard-folders'),
      'flashcard folder library / manual-set UI missing');
    assert(appJs.includes('flashcardCount: flashcardSetCount()'),
      'desk stack badge count not fed to the room');
    return 'stack -> library, cup -> pen dialog, AI saves sets, badge fed';
  });
}

// ------------------------------------------- (l) coffee cup + exams
function coffeeChecks() {
  const org = require(path.join(repoRoot, 'main', 'organizer.js'));
  const storage = require(path.join(repoRoot, 'main', 'storage.js'));
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'macnotes-qa-coffee-'));
  try {
    check('exams: add/list/delete round-trip, sorted by date', () => {
      org.addExam(tmp, { name: 'OOP', date: '2026-12-16' });
      const esp = org.addExam(tmp, { name: 'ESP', date: '2026-12-13' });
      const list = org.listExams(tmp);
      assert(list.length === 2 && list[0].name === 'ESP' && list[1].name === 'OOP',
        'exams not sorted: ' + JSON.stringify(list));
      org.deleteExam(tmp, esp.id);
      assert(org.listExams(tmp).length === 1, 'deleteExam failed');
      let threw = null;
      try { org.deleteExam(tmp, esp.id); } catch (err) { threw = err; }
      assert(threw, 'deleting a missing exam should throw');
      return 'exams.json round-trip, date-sorted';
    });
    check('exams: validation rejects empty name and impossible dates', () => {
      for (const bad of [{ name: '  ', date: '2026-12-13' },
        { name: 'ESP', date: '2026-02-30' }, { name: 'ESP', date: '13/12/2026' }]) {
        let threw = null;
        try { org.addExam(tmp, bad); } catch (err) { threw = err; }
        assert(threw, 'accepted bad exam ' + JSON.stringify(bad));
      }
      return 'name + real yyyy-mm-dd date enforced';
    });
    check('exams: daysUntil + nearestExam (today/tomorrow/past, multiple)', () => {
      const from = new Date(2026, 11, 13, 23, 30); // Sun Dec 13, late evening
      assert(org.daysUntil('2026-12-13', from) === 0, 'today should be 0');
      assert(org.daysUntil('2026-12-14', from) === 1, 'tomorrow should be 1');
      assert(org.daysUntil('2026-12-25', from) === 12, 'Dec 25 should be 12 days');
      assert(org.daysUntil('2026-12-10', from) === -3, 'past should be negative');
      org.addExam(tmp, { name: 'OS', date: '2026-12-20' });
      org.addExam(tmp, { name: 'DSA', date: '2026-12-10' }); // past: never nearest
      const nearest = org.nearestExam(tmp, from);
      assert(nearest && nearest.name === 'OOP' && nearest.daysLeft === 3,
        'nearest should be OOP in 3 days: ' + JSON.stringify(nearest));
      return 'nearest upcoming wins; past exams skipped';
    });
    check('study: prefs default Pomodoro OFF, save/load + clamping', () => {
      const prefs = org.getStudyPrefs(tmp);
      assert(prefs.pomodoro === false && prefs.focusMin === 25 && prefs.breakMin === 5,
        'defaults wrong: ' + JSON.stringify(prefs));
      const saved = org.saveStudyPrefs(tmp,
        { pomodoro: true, plainMode: 'stopwatch', focusMin: 50, breakMin: 0, countdownMin: 9999 });
      assert(saved.pomodoro === true && saved.plainMode === 'stopwatch' && saved.focusMin === 50,
        'saved prefs wrong: ' + JSON.stringify(saved));
      assert(saved.breakMin === 5 && saved.countdownMin === 30,
        'out-of-range minutes not clamped to defaults: ' + JSON.stringify(saved));
      assert(org.getStudyPrefs(tmp).focusMin === 50, 'prefs did not persist');
      return 'Pomodoro optional (off by default); minutes validated';
    });
    check('study: session log validation (positive, capped, mode kept)', () => {
      for (const bad of [{ mode: 'stopwatch', seconds: 0 },
        { mode: 'stopwatch', seconds: -5 }, { mode: 'stopwatch', seconds: 13 * 3600 }]) {
        let threw = null;
        try { org.logStudySession(tmp, bad); } catch (err) { threw = err; }
        assert(threw, 'accepted bad session ' + JSON.stringify(bad));
      }
      const entry = org.logStudySession(tmp,
        { mode: 'pomodoro-focus', seconds: 1500, completed: true,
          endedAt: new Date(2026, 11, 13, 10, 0).toISOString() });
      assert(entry.mode === 'pomodoro-focus' && entry.seconds === 1500 && entry.completed,
        'bad session entry: ' + JSON.stringify(entry));
      return 'sessions validated; focus segment logged';
    });
    check('study: running timer state persists across restart (1.7.3)', () => {
      const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'macnotes-qa-timer-'));
      const start = Date.now() - 90 * 60 * 1000;
      org.saveTimerState(tmp, { running: true, phase: 'focus',
        elapsedSec: 0, unloggedSec: 0, segmentStartMs: start, cycle: 0,
        done: false, category: 'OOP', savedAt: Date.now() });
      const got = org.getTimerState(tmp);
      assert(got && got.running && got.segmentStartMs === start &&
        got.category === 'OOP', 'timer state lost: ' + JSON.stringify(got));
      // Other study writes must not wipe the live timer.
      org.logStudySession(tmp, { mode: 'stopwatch', seconds: 60 });
      org.saveStudyPrefs(tmp, { category: 'OOP' });
      assert(org.getTimerState(tmp).segmentStartMs === start,
        'study write wiped timer state');
      org.saveTimerState(tmp, null);
      assert(org.getTimerState(tmp) === null, 'timer state not cleared');
      return 'segment start survives restart + study writes, clears on null';
    });
    check('study: stats aggregate library + sessions + streak + flashcards', () => {
      // Library: 1 bookcase, 1 notebook, 2 pages; stamp one page edited
      // today (Sun Dec 13) and one yesterday via savePage updatedAt.
      const bc = storage.createBookcase(tmp, 'Study');
      const nb = storage.createNotebook(tmp, bc.id, 'ESP');
      const page2 = storage.addPage(tmp, bc.id, nb.id, 'blank', null);
      const got = storage.getNotebook(tmp, bc.id, nb.id);
      const p1 = got.pages[0];
      storage.savePage(tmp, bc.id, nb.id, { ...p1, strokes: [] });
      const stamped = storage.getNotebook(tmp, bc.id, nb.id).pages
        .find((pg) => pg.id === p1.id);
      assert(typeof stamped.updatedAt === 'string' && stamped.updatedAt,
        'savePage did not stamp page updatedAt');
      // Pin both pages' edit days on disk (the harness machine's real
      // clock is not Dec 13): page 1 today, page 2 yesterday. The
      // stamp itself carries the day; mtime is only the fallback.
      const p1file = path.join(tmp, 'bookcases', bc.id, 'notebooks', nb.id,
        'pages', p1.id + '.json');
      const p1disk = JSON.parse(fs.readFileSync(p1file, 'utf8'));
      p1disk.updatedAt = new Date(2026, 11, 13, 9, 0).toISOString();
      fs.writeFileSync(p1file, JSON.stringify(p1disk), 'utf8');
      const p2file = path.join(tmp, 'bookcases', bc.id, 'notebooks', nb.id,
        'pages', page2.id + '.json');
      const p2 = JSON.parse(fs.readFileSync(p2file, 'utf8'));
      p2.updatedAt = new Date(2026, 11, 12, 9, 0).toISOString();
      fs.writeFileSync(p2file, JSON.stringify(p2), 'utf8');
      // Sessions: focus today (25m, above) + yesterday (30m) + break today (5m).
      org.logStudySession(tmp, { mode: 'countdown', seconds: 1800, completed: true,
        endedAt: new Date(2026, 11, 12, 11, 0).toISOString() });
      org.logStudySession(tmp, { mode: 'pomodoro-break', seconds: 300, completed: true,
        endedAt: new Date(2026, 11, 13, 10, 5).toISOString() });
      org.recordFlashcardSet(tmp, { title: 'ESP', cards: 12 });
      org.recordFlashcardSet(tmp, { title: 'OOP', cards: 8 });

      const now = new Date(2026, 11, 13, 12, 0); // Sunday: week = Mon Dec 7..Sun 13
      const stats = org.getStudyStats(tmp, now);
      assert(stats.notebooks === 1 && stats.pages === 2,
        `library counts ${stats.notebooks} notebooks / ${stats.pages} pages`);
      assert(stats.pagesEditedToday === 1 && stats.pagesEditedWeek === 2,
        `pages edited today/week = ${stats.pagesEditedToday}/${stats.pagesEditedWeek}`);
      assert(stats.studySecondsToday === 1500,
        'break counted as study or focus missed: ' + stats.studySecondsToday);
      assert(stats.studySecondsWeek === 3300 && stats.studySecondsTotal === 3300,
        `study week/total = ${stats.studySecondsWeek}/${stats.studySecondsTotal}`);
      assert(stats.streakDays === 2, 'streak should be 2 days, got ' + stats.streakDays);
      assert(stats.flashcardSets === 2 && stats.flashcardCards === 20,
        `flashcards ${stats.flashcardSets} sets / ${stats.flashcardCards} cards`);
      assert(stats.last7Days.length === 7 &&
        stats.last7Days[6].studySeconds === 1500 && stats.last7Days[5].studySeconds === 1800,
        'last7Days wrong: ' + JSON.stringify(stats.last7Days));
      assert(stats.recentSessions.length === 3 &&
        stats.recentSessions[0].mode === 'pomodoro-break',
        'recent sessions wrong: ' + JSON.stringify(stats.recentSessions.map((x) => x.mode)));
      return 'counts, week, streak, bars data and session log all aggregate';
    });
    check('study: hand-picked category, old sessions untouched', () => {
      const tmp2 = fs.mkdtempSync(path.join(os.tmpdir(), 'macnotes-qa-category-'));
      try {
        // Pre-category data exactly as older versions wrote it.
        const oldSession = { id: 'old-1', mode: 'countdown', seconds: 1800,
          startedAt: '2026-12-12T10:00:00.000Z', endedAt: '2026-12-12T10:30:00.000Z',
          completed: true };
        fs.writeFileSync(path.join(tmp2, 'study.json'), JSON.stringify({
          sessions: [oldSession], flashcardSets: [],
          prefs: { pomodoro: false, plainMode: 'countdown', focusMin: 25,
            breakMin: 5, countdownMin: 30 },
          sets: [], attempts: [],
        }), 'utf8');
        const before = org.getStudyStats(tmp2, new Date(2026, 11, 13, 12, 0));
        assert(before.studySecondsTotal === 1800 &&
          before.byCategory.length === 1 &&
          before.byCategory[0].category === 'Uncategorized' &&
          before.byCategory[0].studySeconds === 1800,
          'old session not kept as Uncategorized: ' + JSON.stringify(before.byCategory));
        const entry = org.logStudySession(tmp2,
          { mode: 'pomodoro-focus', seconds: 1500, completed: true,
            category: '  DSA  ', endedAt: new Date(2026, 11, 13, 10, 0).toISOString() });
        assert(entry.category === 'DSA', 'category not stored: ' + JSON.stringify(entry));
        org.logStudySession(tmp2,
          { mode: 'pomodoro-break', seconds: 300, completed: true, category: 'DSA',
            endedAt: new Date(2026, 11, 13, 10, 5).toISOString() });
        const stats = org.getStudyStats(tmp2, new Date(2026, 11, 13, 12, 0));
        assert(stats.studySecondsTotal === 3300,
          'total changed by categorising: ' + stats.studySecondsTotal);
        const dsa = stats.byCategory.find((r) => r.category === 'DSA');
        const unc = stats.byCategory.find((r) => r.category === 'Uncategorized');
        assert(dsa && dsa.studySeconds === 1500 && dsa.sessions === 1,
          'DSA breakdown wrong (break must not count): ' + JSON.stringify(stats.byCategory));
        assert(unc && unc.studySeconds === 1800 && unc.sessions === 1,
          'Uncategorized breakdown wrong: ' + JSON.stringify(stats.byCategory));
        assert(stats.categories.includes('DSA') &&
          stats.prefs.category === 'DSA' && stats.prefs.categories.includes('DSA'),
          'category pick not remembered: ' + JSON.stringify(stats.prefs));
        const disk = JSON.parse(fs.readFileSync(path.join(tmp2, 'study.json'), 'utf8'));
        assert(JSON.stringify(disk.sessions[0]) === JSON.stringify(oldSession),
          'old session was rewritten: ' + JSON.stringify(disk.sessions[0]));
        // Picking a category by hand persists through prefs alone too.
        const saved = org.saveStudyPrefs(tmp2,
          { category: 'Operating Systems', categories: ['DSA', 'Operating Systems', 'dsa'] });
        assert(saved.category === 'Operating Systems' &&
          saved.categories.length === 2,
          'prefs category dedupe wrong: ' + JSON.stringify(saved));
        return 'old=Uncategorized 30m untouched; DSA 25m; break excluded; pick remembered';
      } finally {
        fs.rmSync(tmp2, { recursive: true, force: true });
      }
    });
    check('subjects: rename carries sessions, duplicate blocked, delete keeps stats', () => {
      const tmp3 = fs.mkdtempSync(path.join(os.tmpdir(), 'macnotes-qa-subjects-'));
      try {
        // Pre-1.1 prefs shape: categories = array of names only.
        fs.writeFileSync(path.join(tmp3, 'study.json'), JSON.stringify({
          sessions: [
            { mode: 'countdown', seconds: 1800, category: 'DSA',
              endedAt: new Date(2026, 11, 14, 10, 0).toISOString() },
            { mode: 'stopwatch', seconds: 600, category: 'dsa',
              endedAt: new Date(2026, 11, 14, 11, 0).toISOString() },
          ],
          prefs: { category: 'DSA', categories: ['DSA', 'OOP'] },
        }));
        const migrated = org.getStudyPrefs(tmp3);
        assert(migrated.subjects.length === 2 &&
          migrated.subjects.every((x) => /^#[0-9A-F]{6}$/.test(x.color) &&
            x.weeklyGoalAchieved === false && x.weeklyGoalWeekKey === '' &&
            !('weeklyGoalHours' in x)),
          'categories did not migrate to subjects: ' + JSON.stringify(migrated));
        const renamed = org.renameStudyCategory(tmp3, 'DSA', 'Algorithms');
        assert(renamed.renamedSessions === 2 &&
          renamed.prefs.category === 'Algorithms' &&
          renamed.prefs.categories.includes('Algorithms') &&
          !renamed.prefs.categories.includes('DSA'),
          'rename did not carry sessions/selection: ' + JSON.stringify(renamed));
        let threw = false;
        try { org.renameStudyCategory(tmp3, 'OOP', 'algorithms'); } catch { threw = true; }
        assert(threw, 'case-insensitive duplicate rename must be blocked');
        const thisWeek = org.studyWeekKey(new Date());
        const updated = org.updateStudySubject(tmp3, 'Algorithms',
          { color: '#112233', weeklyGoalAchieved: true,
            weeklyGoalWeekKey: thisWeek });
        const algo = updated.prefs.subjects.find((x) => x.name === 'Algorithms');
        assert(algo.color === '#112233' && algo.weeklyGoalAchieved === true &&
          algo.weeklyGoalWeekKey === thisWeek,
          'colour/goal tick not persisted: ' + JSON.stringify(algo));
        const stats = org.getStudyStats(tmp3, new Date(2026, 11, 14, 12, 0));
        const row = stats.byCategory.find((r) => r.category === 'Algorithms');
        assert(row && row.studySeconds === 2400 && row.weekSeconds === 2400 &&
          row.color === '#112233' && row.weeklyGoalAchieved === true &&
          row.weeklyGoalWeekKey === thisWeek,
          'stats row colour/goal/week wrong: ' + JSON.stringify(row));
        // Delete the selected subject: picker drops it, selection falls
        // back to Uncategorized, recorded time stays in stats.
        const deleted = org.deleteStudyCategory(tmp3, 'Algorithms');
        assert(deleted.prefs.category === '' &&
          !deleted.prefs.categories.includes('Algorithms'),
          'delete selected must fall back to Uncategorized: ' +
            JSON.stringify(deleted.prefs));
        const after = org.getStudyStats(tmp3, new Date(2026, 11, 14, 12, 0));
        assert(after.byCategory.some((r) => r.category === 'Algorithms' &&
            r.studySeconds === 2400) &&
          !after.categories.includes('Algorithms') &&
          after.studySecondsTotal === 2400,
          'deleted subject time must stay in stats, out of picker: ' +
            JSON.stringify(after.byCategory));
        return 'migrate ok; rename 2 sessions; dup blocked; colour+goal tick; delete keeps 40m';
      } finally {
        fs.rmSync(tmp3, { recursive: true, force: true });
      }
    });
    check('subjects: weekly goal tick auto-resets, legacy target hours dropped', () => {
      const tmp4 = fs.mkdtempSync(path.join(os.tmpdir(), 'macnotes-qa-weekgoal-'));
      try {
        const thisWeek = org.studyWeekKey(new Date());
        const lastWeekDate = new Date();
        lastWeekDate.setDate(lastWeekDate.getDate() - 7);
        const lastWeek = org.studyWeekKey(lastWeekDate);
        assert(lastWeek !== thisWeek, 'week keys must differ a week apart');
        // Monday boundary: Sunday belongs to the week that started the
        // Monday before; the next day starts a new week.
        const monday = new Date(thisWeek + 'T12:00:00');
        assert(monday.getDay() === 1, 'week key is not a Monday: ' + thisWeek);
        const sunday = new Date(monday); sunday.setDate(sunday.getDate() + 6);
        assert(org.studyWeekKey(sunday) === thisWeek,
          'Sunday must share the Monday week key');
        const nextMonday = new Date(monday); nextMonday.setDate(nextMonday.getDate() + 7);
        assert(org.studyWeekKey(nextMonday) !== thisWeek,
          'next Monday must start a new week');
        // Pre-1.2 data: numeric target + a tick from last week.
        fs.writeFileSync(path.join(tmp4, 'study.json'), JSON.stringify({
          sessions: [],
          prefs: { category: 'DSA', categories: ['DSA', 'OOP'], subjects: [
            { name: 'DSA', color: '#F4A7C3', weeklyGoalHours: 5,
              weeklyGoalAchieved: true, weeklyGoalWeekKey: lastWeek },
            { name: 'OOP', color: '#A8D8C8', weeklyGoalHours: 3 },
          ] },
        }));
        const migrated = org.getStudyPrefs(tmp4);
        const dsa = migrated.subjects.find((x) => x.name === 'DSA');
        assert(dsa.weeklyGoalAchieved === false && dsa.weeklyGoalWeekKey === '' &&
          !('weeklyGoalHours' in dsa),
          'last-week tick must auto-reset, target dropped: ' + JSON.stringify(dsa));
        // Tick this week (no week key sent: backend stamps current Monday).
        const ticked = org.updateStudySubject(tmp4, 'DSA',
          { weeklyGoalAchieved: true });
        const dsa2 = ticked.prefs.subjects.find((x) => x.name === 'DSA');
        assert(dsa2.weeklyGoalAchieved === true &&
          dsa2.weeklyGoalWeekKey === thisWeek,
          'tick not stamped with current week: ' + JSON.stringify(dsa2));
        // It survives a prefs round-trip within the same week...
        const saved = org.saveStudyPrefs(tmp4, ticked.prefs);
        assert(saved.subjects.find((x) => x.name === 'DSA').weeklyGoalAchieved === true,
          'tick lost on prefs save within the week');
        // ...rename keeps it, untick clears it.
        const renamed = org.renameStudyCategory(tmp4, 'DSA', 'Algorithms');
        assert(renamed.prefs.subjects.find((x) => x.name === 'Algorithms')
          .weeklyGoalAchieved === true, 'rename lost the goal tick');
        const unticked = org.updateStudySubject(tmp4, 'Algorithms',
          { weeklyGoalAchieved: false, weeklyGoalWeekKey: thisWeek });
        assert(unticked.prefs.subjects.find((x) => x.name === 'Algorithms')
          .weeklyGoalAchieved === false, 'untick did not clear the goal');
        // A tick stamped with a stale week is dropped, never stored.
        const stale = org.updateStudySubject(tmp4, 'OOP',
          { weeklyGoalAchieved: true, weeklyGoalWeekKey: lastWeek });
        assert(stale.prefs.subjects.find((x) => x.name === 'OOP')
          .weeklyGoalAchieved === false, 'stale-week tick was stored');
        // Old clients sending the numeric target: ignored, harmless.
        const legacy = org.updateStudySubject(tmp4, 'OOP',
          { weeklyGoalHours: 9 });
        const oop = legacy.prefs.subjects.find((x) => x.name === 'OOP');
        assert(!('weeklyGoalHours' in oop) && oop.weeklyGoalAchieved === false,
          'legacy target not dropped: ' + JSON.stringify(oop));
        return 'tick stamps Monday ' + thisWeek + ', resets next week, target dropped';
      } finally {
        fs.rmSync(tmp4, { recursive: true, force: true });
      }
    });
    check('readme: no CollaNote mention, no public music playlist', () => {
      const readme = readRepo('README.md');
      assert(!/collanote/i.test(readme), 'README still mentions CollaNote');
      for (const name of ['Genshin', 'Undertale', 'CORTIS', 'Fountain of Belleau',
        'Playlist nhạc']) {
        assert(!readme.toLowerCase().includes(name.toLowerCase()),
          'README still publishes playlist entry: ' + name);
      }
      return 'README clean of CollaNote + track listing (concise README, 19/12)';
    });
    check('coffee: pixel-room countdown label + zones (coffee before calendar)', () => {
      const PixelHome = require(path.join(repoRoot, 'renderer', 'pixel-home.js'));
      const exams = [{ name: 'ESP', date: '2026-12-25' }, { name: 'OOP', date: '2026-12-16' }];
      const c = PixelHome._countdown(exams, new Date(2026, 11, 13));
      assert(c && c.label === 'OOP · 3 days', 'countdown label: ' + JSON.stringify(c));
      assert(PixelHome._countdown([{ name: 'ESP', date: '2026-12-13' }],
        new Date(2026, 11, 13)).label === 'ESP · today!', 'today label wrong');
      assert(PixelHome._countdown([{ name: 'ESP', date: '2026-12-14' }],
        new Date(2026, 11, 13)).label === 'ESP · tomorrow', 'tomorrow label wrong');
      assert(PixelHome._countdown([{ name: 'Old', date: '2026-12-01' }],
        new Date(2026, 11, 13)) === null, 'past-only exams should give no badge');
      PixelHome.setData({ exams });
      const ids = PixelHome._zones().map((z) => z.id);
      assert(ids.includes('coffee') && ids.includes('exam-badge'),
        'coffee/exam-badge zones missing: ' + ids.join(','));
      assert(ids.indexOf('coffee') < ids.indexOf('calendar') &&
        ids.indexOf('exam-badge') < ids.indexOf('calendar'),
        'coffee/badge zones must win over the desk/calendar zone: ' + ids.join(','));
      const src = readRepo('renderer/pixel-home.js');
      assert(src.includes('data.timerRunning') && src.includes('steam(mx + 3'),
        'mug steam boost while timer runs missing');
      return '"OOP · 3 days" badge; mug + badge clickable inside desk zone';
    });
    check('coffee: panel, exam form and timer wiring present', () => {
      const html = readRepo('renderer/index.html');
      const appJs = readRepo('renderer/app.js');
      const css = readRepo('renderer/styles.css');
      for (const id of ['zone-coffee', 'timer-clock', 'timer-pomodoro', 'btn-timer-toggle',
        'btn-timer-reset', 'timer-category', 'timer-category-new',
        'btn-timer-category-add', 'category-list', 'subject-list',
        'stat-grid', 'stat-bars', 'session-list',
        'exam-list', 'exam-name', 'exam-date', 'btn-add-exam']) {
        assert(html.includes('id="' + id + '"'), 'index.html missing #' + id);
      }
      assert(appJs.includes("zone === 'coffee'") && appJs.includes('refreshCoffeeStats'),
        'coffee zone does not open the stats panel');
      assert(appJs.includes('logStudySession') && appJs.includes('completeTimerPhase') &&
        appJs.includes('Organizer.notify'), 'timer log/complete/notify wiring missing');
      assert(appJs.includes('category: state.studyPrefs.category') &&
        appJs.includes('renderCategoryOptions') && appJs.includes('byCategory'),
        'hand-picked category wiring missing');
      for (const needle of ['renderSubjectList', 'startTimerForSubject',
        'renameStudyCategory', 'deleteStudyCategory', 'updateStudySubject',
        'subject-goal-tick', 'subject-week', 'currentWeekKey',
        'Goal achieved', 'Goal not achieved', 'this week']) {
        assert(appJs.includes(needle) || css.includes(needle),
          'subject management wiring missing: ' + needle);
      }
      assert(!appJs.includes('weeklyGoalHours') && !appJs.includes('Goal h') &&
        !css.includes('subject-goal-bar') && !css.includes('subject-goal-input'),
        'numeric weekly target UI must be gone');
      assert(css.includes('.subject-name{font-weight:400}'),
        'subject names must be regular weight (400)');
      assert(css.includes('.timer-category select{') &&
        css.includes('border-radius:999px'),
        'category picker must keep the rounded pill shape');
      assert(css.includes('.zone-panel.zone-coffee{') && css.includes('.stat-bars{') &&
        css.includes('.exam-box{'), 'coffee/exam CSS missing');
      return 'coffee panel + exam countdown form + timer fully wired';
    });
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}


// ------------------------------------------------- (k) in-app updater
// All network is mocked fetch; all filesystem work happens in temp
// dirs. The end-to-end install uses a real zip of a fake .app.
function mockHeaders(obj) {
  const lower = {};
  for (const [k, v] of Object.entries(obj || {})) lower[k.toLowerCase()] = v;
  return { get: (name) => (name.toLowerCase() in lower ? lower[name.toLowerCase()] : null) };
}
function mockResponse({ status = 200, json = null, headers = {}, chunks = null } = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: mockHeaders(headers),
    json: async () => json,
    body: chunks ? {
      getReader() {
        let i = 0;
        return {
          read: async () => (i < chunks.length
            ? { done: false, value: chunks[i++] }
            : { done: true, value: undefined }),
        };
      },
    } : null,
  };
}
function fakeRelease(tag, assets) {
  return {
    tag_name: tag,
    name: 'MacNotes ' + String(tag).replace(/^v/, ''),
    body: '## What is new\n\n- **Faster** shelves\n- `pinboard` polish\n\nSee [notes](https://example.invalid).',
    published_at: '2026-12-12T00:00:00Z',
    assets: assets || [{
      id: 42, name: 'MacNotes-0.5.0-arm64-mac.zip', size: 12345,
      url: 'https://api.github.com/repos/ashley8127/mac-notes/releases/assets/42',
      browser_download_url: 'https://github.com/ashley8127/mac-notes/releases/download/v0.5.0/MacNotes-0.5.0-arm64-mac.zip',
    }],
  };
}
function writeFakeApp(appPath, version, marker, bundleId) {
  fs.mkdirSync(path.join(appPath, 'Contents', 'MacOS'), { recursive: true });
  fs.writeFileSync(path.join(appPath, 'Contents', 'Info.plist'),
    '<?xml version="1.0" encoding="UTF-8"?>\n<plist version="1.0"><dict>\n' +
    '<key>CFBundleShortVersionString</key><string>' + version + '</string>\n' +
    '<key>CFBundleIdentifier</key><string>' + (bundleId || 'com.ashley8127.macnotes') + '</string>\n' +
    '<key>CFBundleExecutable</key><string>MacNotes</string>\n</dict></plist>\n');
  const exe = path.join(appPath, 'Contents', 'MacOS', 'MacNotes');
  fs.writeFileSync(exe, '#!/bin/sh\necho ' + marker + '\n');
  fs.chmodSync(exe, 0o755);
  fs.writeFileSync(path.join(appPath, 'Contents', 'marker.txt'), marker);
}
async function expectUpdateError(promise, code) {
  let err = null;
  try { await promise; } catch (e) { err = e; }
  assert(err, 'expected UpdateError ' + code + ', but the call succeeded');
  assert(err.code === code, 'expected error code ' + code + ', got ' + err.code + ' (' + err.message + ')');
  return err;
}

async function updaterChecks() {
  const Updater = require(path.join(repoRoot, 'main', 'updater.js'));
  const crypto = require('crypto');

  check('updater: version compare (numeric, v-prefix, prerelease)', () => {
    const cases = [
      ['0.4.5', '0.4.5', 0], ['v0.4.6', '0.4.5', 1], ['0.4.5', '0.4.10', -1],
      ['0.10.0', '0.9.9', 1], ['1.0.0', '0.99.99', 1], ['1.0.0-beta', '1.0.0', -1],
      ['1.0.0-beta.2', '1.0.0-beta.10', -1], ['1.0.0+build5', '1.0.0', 0],
    ];
    for (const [a, b, want] of cases) {
      assert(Updater.compareVersions(a, b) === want,
        `compareVersions(${a}, ${b}) = ${Updater.compareVersions(a, b)}, want ${want}`);
    }
    assert(Updater.isNewerVersion('v0.5.0', '0.4.5') === true, '0.5.0 should be newer');
    assert(Updater.isNewerVersion('0.4.5', '0.4.5') === false, 'same version is not newer');
    return cases.length + ' comparisons';
  });

  check('updater: unparseable versions are rejected, never guessed', () => {
    for (const bad of ['', 'latest', '0.4', 'v1', 'a.b.c', null, undefined, 42]) {
      assert(Updater.parseVersion(bad) === null, 'parseVersion accepted ' + JSON.stringify(bad));
      assert(Updater.compareVersions(bad, '0.4.5') === null, 'compareVersions guessed for ' + JSON.stringify(bad));
      assert(Updater.isNewerVersion(bad, '0.4.5') === false, 'isNewerVersion true for ' + JSON.stringify(bad));
    }
    return 'empty/short/non-numeric tags all null';
  });

  check('updater: asset selection picks the arm64 mac zip among decoys', () => {
    const assets = [
      { id: 1, name: 'MacNotes-0.5.0-arm64-mac.zip.blockmap', size: 100, url: 'https://api.github.com/x/1' },
      { id: 2, name: 'MacNotes-0.5.0-x64-mac.zip', size: 200, url: 'https://api.github.com/x/2' },
      { id: 3, name: 'Source code.zip', size: 300, url: 'https://api.github.com/x/3' },
      { id: 4, name: 'MacNotes-0.5.0-arm64-mac.zip', size: 400, url: 'https://api.github.com/x/4', digest: 'sha256:abc' },
      { id: 5, name: 'notes.txt', size: 10, url: 'https://api.github.com/x/5' },
    ];
    const picked = Updater.selectAsset(assets, { version: '0.5.0', arch: 'arm64' });
    assert(picked && picked.id === 4 && picked.size === 400 && picked.digest === 'sha256:abc',
      'picked ' + JSON.stringify(picked));
    const intel = Updater.selectAsset(assets, { version: '0.5.0', arch: 'x64' });
    assert(intel && intel.id === 2, 'x64 picked ' + JSON.stringify(intel));
    return 'blockmap/intel/source decoys skipped; arch honoured both ways';
  });

  check('updater: CozyInk assets picked per platform (mac zip / win exe)', () => {
    const assets = [
      { name: 'CozyInk-1.4.0-arm64-mac.zip', size: 10, url: 'https://x/mac' },
      { name: 'MacNotes-1.4.0-arm64-mac.zip', size: 10, url: 'https://x/legacy' },
      { name: 'CozyInk-1.4.0-win-x64.exe', size: 20, url: 'https://x/win' },
      { name: 'CozyInk-1.4.0-manifest.json', size: 1, url: 'https://x/m' },
      { name: 'CozyInk-1.4.0-delta-from-1.3.2.zip', size: 1, url: 'https://x/d' },
    ];
    const rel = { tag_name: 'v1.4.0', name: 'CozyInk 1.4', assets };
    const mac = Updater.interpretRelease(rel, '1.3.2', 'arm64', 'darwin');
    assert(mac.asset.name === 'CozyInk-1.4.0-arm64-mac.zip', 'mac asset ' + mac.asset.name);
    assert(mac.delta && mac.delta.delta.name.includes('delta-from-1.3.2'), 'mac delta missing');
    const win = Updater.interpretRelease(rel, '1.3.2', 'x64', 'win32');
    assert(win.asset.name === 'CozyInk-1.4.0-win-x64.exe', 'win asset ' + win.asset.name);
    assert(win.delta === null, 'win delta must be null (full installer)');
    const pkg = JSON.parse(fs.readFileSync(path.join(repoRoot, 'package.json'), 'utf8'));
    assert(pkg.build.productName === 'CozyInk', 'productName');
    assert(pkg.name === 'mac-notes', 'package name must stay mac-notes (userData)');
    assert(pkg.build.appId === 'com.ashley8127.macnotes', 'appId must stay (update continuity)');
    assert(pkg.build.win && pkg.build.nsis && pkg.build.nsis.deleteAppDataOnUninstall === false,
      'win/nsis config');
    for (const [file, globalName] of [['renderer/code-box.js','MacNotesCodeBox'],
        ['renderer/text-box.js','MacNotesTextBox'], ['renderer/qr.js','MacNotesQR']]) {
      assert(readRepo(file).includes('root.' + globalName),
        file + ' must export window.' + globalName + ' (app.js callers)');
    }
    return 'mac zip+delta, win exe, data-continuity ids + renderer globals pinned';
  });

  check('updater: asset selection with no usable zip returns null', () => {
    assert(Updater.selectAsset([], { version: '0.5.0', arch: 'arm64' }) === null, 'empty assets');
    assert(Updater.selectAsset(null, {}) === null, 'null assets');
    assert(Updater.selectAsset([{ name: 'a.zip', size: 0, url: 'u' }], {}) === null, 'zero-size zip');
    assert(Updater.selectAsset([{ name: 'a.dmg', size: 5, url: 'u' }], {}) === null, 'dmg only');
    assert(Updater.selectAsset(
      [{ name: 'a.zip', size: 5, url: 'http://example.invalid/a.zip' }], {}) === null,
      'plain-http asset accepted');
    return 'no zip -> null (UI shows no-asset state, no Update button)';
  });

  await check('updater: check finds newer release, sends token only to api.github.com', async () => {
    const seen = [];
    const fetchImpl = async (url, opts) => {
      seen.push({ url, headers: opts.headers });
      return mockResponse({ json: fakeRelease('v0.5.0') });
    };
    const res = await Updater.checkForUpdates({
      fetchImpl, token: 'github_pat_TESTTOKEN1234567890', currentVersion: '0.4.5', arch: 'arm64',
    });
    assert(res.status === 'update-available' && res.latestVersion === '0.5.0', JSON.stringify(res));
    assert(res.asset && res.asset.name === 'MacNotes-0.5.0-arm64-mac.zip', 'asset missing');
    assert(res.notes.includes('Faster shelves') && !res.notes.includes('**') && !res.notes.includes('##'),
      'notes snippet not cleaned: ' + JSON.stringify(res.notes));
    assert(seen.length === 1 && seen[0].url ===
      'https://api.github.com/repos/ashley8127/mac-notes/releases/latest', 'url = ' + seen[0].url);
    assert(seen[0].headers.Authorization === 'Bearer github_pat_TESTTOKEN1234567890', 'auth header missing');
    assert(/CozyInk\/0\.4\.5/.test(seen[0].headers['User-Agent']), 'user-agent missing version');
    return 'update-available 0.5.0, snippet cleaned, auth + UA sent';
  });

  await check('updater: check reports up-to-date for same and older releases', async () => {
    for (const tag of ['v0.4.5', 'v0.4.4']) {
      const res = await Updater.checkForUpdates({
        fetchImpl: async () => mockResponse({ json: fakeRelease(tag) }),
        token: null, currentVersion: '0.4.5', arch: 'arm64',
      });
      assert(res.status === 'up-to-date' && res.asset === null, tag + ' -> ' + res.status);
    }
    return 'v0.4.5 and v0.4.4 both up-to-date against 0.4.5';
  });

  await check('updater: public repo — unauthenticated check, 404 needs no token', async () => {
    let sentAuth = 'unset';
    const err = await expectUpdateError(Updater.checkForUpdates({
      fetchImpl: async (url, opts) => {
        sentAuth = opts.headers.Authorization;
        return mockResponse({ status: 404, json: { message: 'Not Found' } });
      },
      token: null, currentVersion: '0.4.5',
    }), 'not-found');
    assert(!/token/i.test(err.message),
      '404 message must not ask for a token (public repo): ' + err.message);
    assert(sentAuth === undefined, 'Authorization sent without a token');
    return 'unauthenticated (no Authorization header); 404 -> not-found, no token ask';
  });

  await check('updater: http error states are distinct', async () => {
    const mk = (status, headers) => Updater.checkForUpdates({
      fetchImpl: async () => mockResponse({ status, headers, json: {} }),
      token: 'github_pat_TESTTOKEN1234567890', currentVersion: '0.4.5',
    });
    await expectUpdateError(mk(404), 'not-found');
    await expectUpdateError(mk(401), 'unauthorized');
    await expectUpdateError(mk(403, { 'x-ratelimit-remaining': '0' }), 'rate-limited');
    await expectUpdateError(mk(429), 'rate-limited');
    await expectUpdateError(mk(403, { 'x-ratelimit-remaining': '59' }), 'forbidden');
    await expectUpdateError(mk(500), 'http-500');
    return '404, 401, 403+0, 429, 403, 500 mapped';
  });

  await check('updater: network failure and bad release tag are clear errors', async () => {
    await expectUpdateError(Updater.checkForUpdates({
      fetchImpl: async () => { throw new Error('getaddrinfo ENOTFOUND'); },
      token: null, currentVersion: '0.4.5',
    }), 'network');
    await expectUpdateError(Updater.checkForUpdates({
      fetchImpl: async () => mockResponse({ json: fakeRelease('nightly') }),
      token: null, currentVersion: '0.4.5',
    }), 'bad-release');
    return 'offline -> network; non-version tag -> bad-release';
  });

  await check('updater: download reports progress, verifies size + digest, strips auth on redirect', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'macnotes-qa-upd-'));
    try {
      const payload = Buffer.alloc(3000, 7);
      const digest = 'sha256:' + crypto.createHash('sha256').update(payload).digest('hex');
      const calls = [];
      const fetchImpl = async (url, opts) => {
        calls.push({ url, auth: opts.headers.Authorization });
        if (url.startsWith('https://api.github.com/')) {
          return mockResponse({
            status: 302,
            headers: { location: 'https://release-assets.githubusercontent.com/signed?sig=x' },
          });
        }
        return mockResponse({
          chunks: [payload.subarray(0, 1000), payload.subarray(1000, 2000), payload.subarray(2000)],
        });
      };
      const progress = [];
      const dest = path.join(tmp, 'update.zip');
      const out = await Updater.downloadAsset({
        fetchImpl,
        asset: { name: 'update.zip', size: payload.length, digest, url: 'https://api.github.com/repos/ashley8127/mac-notes/releases/assets/42' },
        token: 'github_pat_TESTTOKEN1234567890',
        destPath: dest,
        currentVersion: '0.4.5',
        onProgress: (p) => progress.push(p),
      });
      assert(out.bytes === 3000 && fs.statSync(dest).size === 3000, 'downloaded bytes wrong');
      assert(progress.length === 3 && progress[2].percent === 100 &&
        progress[0].received === 1000 && progress[1].received === 2000,
        'progress wrong: ' + JSON.stringify(progress));
      assert(calls[0].auth === 'Bearer github_pat_TESTTOKEN1234567890', 'auth missing on API hop');
      assert(calls[1].auth === undefined, 'token leaked to redirect host: ' + calls[1].url);
      return '3 progress events to 100%; size+sha256 verified; auth stripped cross-host';
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  await check('updater: incomplete or corrupt download is deleted, never installed', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'macnotes-qa-upd-'));
    try {
      const dest = path.join(tmp, 'update.zip');
      await expectUpdateError(Updater.downloadAsset({
        fetchImpl: async () => mockResponse({ chunks: [Buffer.alloc(10)] }),
        asset: { name: 'update.zip', size: 9999, url: 'https://api.github.com/x/1' },
        destPath: dest,
      }), 'size-mismatch');
      assert(!fs.existsSync(dest), 'partial download left on disk');
      const payload = Buffer.alloc(100, 3);
      await expectUpdateError(Updater.downloadAsset({
        fetchImpl: async () => mockResponse({ chunks: [payload] }),
        asset: {
          name: 'update.zip', size: 100,
          digest: 'sha256:' + '0'.repeat(64), url: 'https://api.github.com/x/1',
        },
        destPath: dest,
      }), 'digest-mismatch');
      assert(!fs.existsSync(dest), 'corrupt download left on disk');
      return 'size-mismatch + digest-mismatch both clean up';
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  await check('updater: bundle verification (version, bundle id, executable)', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'macnotes-qa-upd-'));
    try {
      const app = path.join(tmp, 'MacNotes.app');
      writeFakeApp(app, '0.5.0', 'new');
      const ok = await Updater.verifyAppBundle(app, { expectedVersion: '0.5.0' });
      assert(ok.version === '0.5.0' && ok.executable === 'MacNotes', JSON.stringify(ok));
      await expectUpdateError(
        Updater.verifyAppBundle(app, { expectedVersion: '0.6.0' }), 'version-mismatch');
      const wrongId = path.join(tmp, 'Other.app');
      writeFakeApp(wrongId, '0.5.0', 'x', 'com.example.other');
      await expectUpdateError(
        Updater.verifyAppBundle(wrongId, { expectedVersion: '0.5.0' }), 'bad-bundle');
      const noExe = path.join(tmp, 'Broken.app');
      writeFakeApp(noExe, '0.5.0', 'x');
      fs.rmSync(path.join(noExe, 'Contents', 'MacOS', 'MacNotes'));
      await expectUpdateError(
        Updater.verifyAppBundle(noExe, { expectedVersion: '0.5.0' }), 'bad-bundle');
      await expectUpdateError(
        Updater.verifyAppBundle(path.join(tmp, 'Missing.app'), { expectedVersion: '0.5.0' }),
        'bad-bundle');
      return 'exact version + bundle id + executable all enforced';
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  await check('updater: swap installs new bundle and keeps old as backup', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'macnotes-qa-upd-'));
    try {
      const apps = path.join(tmp, 'Applications');
      const current = path.join(apps, 'MacNotes.app');
      const fresh = path.join(tmp, 'downloaded', 'MacNotes.app');
      writeFakeApp(current, '0.4.5', 'old');
      writeFakeApp(fresh, '0.5.0', 'new');
      const { installedPath, backupPath } = await Updater.stageAndSwap({
        currentAppPath: current, newAppPath: fresh,
      });
      assert(installedPath === current, 'installed path changed');
      assert(fs.readFileSync(path.join(current, 'Contents', 'marker.txt'), 'utf8') === 'new',
        'new bundle not in place');
      assert(/\.MacNotes-backup-[\w-]+\.app$/.test(backupPath), 'backup name: ' + backupPath);
      assert(fs.readFileSync(path.join(backupPath, 'Contents', 'marker.txt'), 'utf8') === 'old',
        'backup does not hold the old bundle');
      const leftovers = fs.readdirSync(apps).filter((n) => n.includes('update-'));
      assert(leftovers.length === 0, 'staged bundle left behind: ' + leftovers);
      return 'new in place, old preserved as .MacNotes-backup-*.app';
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  await check('updater: failed swap restores the old bundle untouched', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'macnotes-qa-upd-'));
    try {
      const apps = path.join(tmp, 'Applications');
      const current = path.join(apps, 'MacNotes.app');
      const fresh = path.join(tmp, 'downloaded', 'MacNotes.app');
      writeFakeApp(current, '0.4.5', 'old');
      writeFakeApp(fresh, '0.5.0', 'new');
      const renameImpl = async (a, b) => {
        if (a.includes('.MacNotes-update-')) throw new Error('simulated rename failure');
        return fs.promises.rename(a, b);
      };
      await expectUpdateError(Updater.stageAndSwap({
        currentAppPath: current, newAppPath: fresh, renameImpl,
      }), 'install-failed');
      assert(fs.readFileSync(path.join(current, 'Contents', 'marker.txt'), 'utf8') === 'old',
        'old bundle not restored');
      assert(fs.readdirSync(apps).join(',') === 'MacNotes.app',
        'leftovers after rollback: ' + fs.readdirSync(apps));
      return 'rename failure mid-swap -> old app back, no staged/backup litter';
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  await check('updater: end-to-end install from a real zip (mocked download)', async () => {
    let hasZip = true;
    try { execFileSync('which', ['zip'], { stdio: 'pipe' }); } catch (e) { hasZip = false; }
    if (!hasZip) return 'SKIP-NOTE: zip command unavailable';
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'macnotes-qa-upd-'));
    try {
      const apps = path.join(tmp, 'Applications');
      const current = path.join(apps, 'MacNotes.app');
      writeFakeApp(current, '0.4.5', 'old');
      const stage = path.join(tmp, 'stage');
      writeFakeApp(path.join(stage, 'MacNotes.app'), '0.5.0', 'new');
      const zipPath = path.join(tmp, 'MacNotes-0.5.0-arm64-mac.zip');
      execFileSync('zip', ['-r', '-q', zipPath, 'MacNotes.app'], { cwd: stage });
      const zipBytes = fs.readFileSync(zipPath);
      const check = Updater.interpretRelease(fakeRelease('v0.5.0', [{
        id: 42, name: 'MacNotes-0.5.0-arm64-mac.zip', size: zipBytes.length,
        url: 'https://api.github.com/repos/ashley8127/mac-notes/releases/assets/42',
        digest: 'sha256:' + crypto.createHash('sha256').update(zipBytes).digest('hex'),
      }]), '0.4.5', 'arm64');
      const stages = [];
      const result = await Updater.performUpdate({
        check,
        token: 'github_pat_TESTTOKEN1234567890',
        currentAppPath: current,
        tmpRoot: tmp,
        platform: 'linux', // unzip path; ditto is the darwin branch
        fetchImpl: async () => mockResponse({
          chunks: [zipBytes.subarray(0, 500), zipBytes.subarray(500)],
        }),
        onProgress: (p) => stages.push(p.stage),
      });
      assert(result.version === '0.5.0', 'result version ' + result.version);
      assert(fs.readFileSync(path.join(current, 'Contents', 'marker.txt'), 'utf8') === 'new',
        'installed bundle is not the new one');
      assert(fs.readFileSync(path.join(result.backupPath, 'Contents', 'marker.txt'), 'utf8') === 'old',
        'backup does not hold the old bundle');
      for (const stageName of ['downloading', 'extracting', 'verifying', 'installing', 'restarting']) {
        assert(stages.includes(stageName), 'progress stage missing: ' + stageName + ' in ' + stages);
      }
      // Pending marker + first launch of the new version cleans up.
      const userData = path.join(tmp, 'userData');
      Updater.writePending(userData, {
        newVersion: '0.5.0', previousVersion: '0.4.5', backupPath: result.backupPath,
      });
      const wrong = await Updater.cleanupPendingUpdate({
        dir: userData, currentVersion: '0.4.5', currentAppPath: current,
      });
      assert(wrong.cleaned === false && fs.existsSync(result.backupPath),
        'backup cleaned before the new version ever launched');
      const cleaned = await Updater.cleanupPendingUpdate({
        dir: userData, currentVersion: '0.5.0', currentAppPath: current,
      });
      assert(cleaned.cleaned === true && !fs.existsSync(result.backupPath),
        'backup not cleaned after new version launched');
      assert(!fs.existsSync(path.join(userData, 'updater-pending.json')), 'pending marker left');
      return 'download->verify->swap->backup; backup removed on new-version launch';
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  await check('updater: wrong-version zip never touches the installed app', async () => {
    let hasZip = true;
    try { execFileSync('which', ['zip'], { stdio: 'pipe' }); } catch (e) { hasZip = false; }
    if (!hasZip) return 'SKIP-NOTE: zip command unavailable';
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'macnotes-qa-upd-'));
    try {
      const apps = path.join(tmp, 'Applications');
      const current = path.join(apps, 'MacNotes.app');
      writeFakeApp(current, '0.4.5', 'old');
      const stage = path.join(tmp, 'stage');
      writeFakeApp(path.join(stage, 'MacNotes.app'), '9.9.9', 'impostor');
      const zipPath = path.join(tmp, 'MacNotes-0.5.0-arm64-mac.zip');
      execFileSync('zip', ['-r', '-q', zipPath, 'MacNotes.app'], { cwd: stage });
      const zipBytes = fs.readFileSync(zipPath);
      const check = Updater.interpretRelease(fakeRelease('v0.5.0', [{
        id: 42, name: 'MacNotes-0.5.0-arm64-mac.zip', size: zipBytes.length,
        url: 'https://api.github.com/repos/ashley8127/mac-notes/releases/assets/42',
      }]), '0.4.5', 'arm64');
      await expectUpdateError(Updater.performUpdate({
        check, currentAppPath: current, tmpRoot: tmp, platform: 'linux',
        fetchImpl: async () => mockResponse({ chunks: [zipBytes] }),
      }), 'version-mismatch');
      assert(fs.readFileSync(path.join(current, 'Contents', 'marker.txt'), 'utf8') === 'old',
        'installed app changed');
      assert(fs.readdirSync(apps).join(',') === 'MacNotes.app',
        'litter next to installed app: ' + fs.readdirSync(apps));
      return 'plist 9.9.9 vs release 0.5.0 -> refused before swap';
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  check('updater: token store (0600, encrypted, state never exposes it)', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'macnotes-qa-upd-'));
    try {
      const cipher = {
        encrypt: (plain) => Buffer.from('enc:' + plain.split('').reverse().join('')),
        decrypt: (buf) => buf.toString().replace(/^enc:/, '').split('').reverse().join(''),
      };
      const store = Updater.createTokenStore({ dir: tmp, ...cipher });
      assert(store.hasToken() === false && store.load() === null, 'empty store should have no token');
      const secret = 'github_pat_TESTTOKEN1234567890';
      const state = store.save('  ' + secret + '  ');
      assert(state.hasToken === true && !JSON.stringify(state).includes(secret),
        'state leaks the token: ' + JSON.stringify(state));
      assert(store.load() === secret, 'encrypted round-trip failed');
      const onDisk = fs.readFileSync(path.join(tmp, 'updater-token.json'), 'utf8');
      assert(!onDisk.includes(secret), 'token stored in plain text despite cipher');
      if (process.platform !== 'win32') {
        const mode = fs.statSync(path.join(tmp, 'updater-token.json')).mode & 0o777;
        assert(mode === 0o600, 'token file mode = ' + mode.toString(8) + ', want 600');
      }
      for (const bad of ['', 'short', 'has spaces in it ..........', null]) {
        let threw = null;
        try { store.save(bad); } catch (e) { threw = e; }
        assert(threw && threw.code === 'bad-token', 'accepted bad token ' + JSON.stringify(bad));
      }
      store.clear();
      assert(store.hasToken() === false && store.load() === null, 'clear did not remove token');
      return 'save/load/clear, 0600, ciphertext on disk, bad tokens rejected';
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  check('updater: token file is excluded from library backup zip', () => {
    const storage = require(path.join(repoRoot, 'main', 'storage.js'));
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'macnotes-qa-upd-'));
    try {
      const baseDir = path.join(tmp, 'userData');
      fs.mkdirSync(baseDir, { recursive: true });
      fs.writeFileSync(path.join(baseDir, 'settings.json'), '{"autoBackup":false}');
      fs.writeFileSync(path.join(baseDir, 'updater-token.json'), '{"data":"SECRET"}');
      fs.writeFileSync(path.join(baseDir, 'updater-pending.json'), '{}');
      const dest = path.join(tmp, 'backup.zip');
      storage.exportLibraryZip(baseDir, dest);
      const listing = execFileSync('unzip', ['-l', dest], { encoding: 'utf8' });
      assert(listing.includes('settings.json'), 'settings.json missing from backup');
      assert(!listing.includes('updater-token.json'), 'TOKEN LEAKED INTO BACKUP ZIP');
      assert(!listing.includes('updater-pending.json'), 'pending marker leaked into backup');
      return 'backup has settings.json, no updater-token/pending';
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  await check('updater: pending cleanup refuses tampered backup paths', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'macnotes-qa-upd-'));
    try {
      const victim = path.join(tmp, 'Applications', 'Important.app');
      fs.mkdirSync(victim, { recursive: true });
      fs.writeFileSync(path.join(victim, 'keep.txt'), 'keep');
      const userData = path.join(tmp, 'userData');
      Updater.writePending(userData, {
        newVersion: '0.5.0', previousVersion: '0.4.5', backupPath: victim,
      });
      const res = await Updater.cleanupPendingUpdate({
        dir: userData, currentVersion: '0.5.0',
        currentAppPath: path.join(tmp, 'Applications', 'MacNotes.app'),
      });
      assert(res.cleaned === true && res.backupPath === null, JSON.stringify(res));
      assert(fs.existsSync(path.join(victim, 'keep.txt')), 'tampered marker deleted a folder');
      return 'only .MacNotes-backup-*.app siblings are ever removed';
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  check('updater: light zip preferred; delta/music-pack zips never picked as app', () => {
    const assets = [
      { id: 1, name: 'MacNotes-0.7.4-arm64-mac.zip', size: 356000000, url: 'https://api.github.com/x/1' },
      { id: 2, name: 'MacNotes-0.7.4-arm64-mac-light.zip', size: 129000000, url: 'https://api.github.com/x/2' },
      { id: 3, name: 'MacNotes-0.7.4-delta-from-0.7.3.zip', size: 900000, url: 'https://api.github.com/x/3' },
      { id: 4, name: 'MacNotes-music-pack-v1.zip', size: 227000000, url: 'https://api.github.com/x/4' },
      { id: 5, name: 'MacNotes-0.7.4-manifest.json', size: 120000, url: 'https://api.github.com/x/5' },
      { id: 6, name: 'MacNotes-0.7.4-x64-mac-light.zip', size: 129000000, url: 'https://api.github.com/x/6' },
    ];
    const picked = Updater.selectAsset(assets, { version: '0.7.4', arch: 'arm64' });
    assert(picked && picked.id === 2 && picked.light === true, 'picked ' + JSON.stringify(picked));
    const delta = Updater.selectDeltaAssets(assets, { version: '0.7.4', currentVersion: '0.7.3' });
    assert(delta && delta.manifest.id === 5 && delta.delta.id === 3, JSON.stringify(delta));
    assert(Updater.selectDeltaAssets(assets, { version: '0.7.4', currentVersion: '0.7.2' }) === null,
      'delta for a skipped version must not be offered');
    const check = Updater.interpretRelease(fakeRelease('v0.7.4', assets), '0.7.3', 'arm64');
    assert(check.asset.id === 2 && check.delta.delta.id === 3 &&
      !('musicPack' in check), JSON.stringify(check));
    return 'light > full; delta+manifest paired by base version; no music pack';
  });

  await check('updater: delta diff hashes bundle, deletes old bundled music, apply+verify', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'macnotes-qa-delta-'));
    try {
      const app = path.join(tmp, 'MacNotes.app');
      writeFakeApp(app, '0.7.3', 'old');
      const codeDir = path.join(app, 'Contents', 'Resources', 'app');
      fs.mkdirSync(path.join(codeDir, 'renderer', 'music'), { recursive: true });
      fs.writeFileSync(path.join(codeDir, 'main.js'), 'old code');
      fs.writeFileSync(path.join(codeDir, 'gone.js'), 'to delete');
      fs.writeFileSync(path.join(codeDir, 'renderer', 'music', 'track.opus'), 'music bytes');
      fs.symlinkSync('main.js', path.join(codeDir, 'link.js'));
      const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
      const plist = fs.readFileSync(path.join(app, 'Contents', 'Info.plist'), 'utf8')
        .replace('0.7.3', '0.7.4');
      const manifest = Updater.parseManifest(JSON.stringify({
        format: 1, version: '0.7.4',
        files: [
          { path: 'Contents/Info.plist', size: Buffer.byteLength(plist), sha256: sha(plist), mode: 0o644 },
          { path: 'Contents/MacOS/MacNotes', size: fs.statSync(path.join(app, 'Contents', 'MacOS', 'MacNotes')).size,
            sha256: sha(fs.readFileSync(path.join(app, 'Contents', 'MacOS', 'MacNotes'))), mode: 0o755 },
          { path: 'Contents/Resources/app/main.js', size: 8, sha256: sha('new code'), mode: 0o644 },
          { path: 'Contents/Resources/app/added.js', size: 5, sha256: sha('added'), mode: 0o644 },
          { path: 'Contents/Resources/app/link.js', type: 'symlink', target: 'added.js' },
        ],
      }), '0.7.4');
      const current = await Updater.hashBundleFiles(app);
      const diff = Updater.diffManifest(current, manifest);
      const changedPaths = diff.changed.map((f) => f.path).sort();
      assert(JSON.stringify(changedPaths) === JSON.stringify([
        'Contents/Info.plist', 'Contents/Resources/app/added.js',
        'Contents/Resources/app/link.js', 'Contents/Resources/app/main.js',
      ]), 'changed = ' + JSON.stringify(changedPaths));
      assert(diff.deleted.includes('Contents/Resources/app/gone.js') &&
        diff.deleted.includes('Contents/marker.txt'), 'deleted = ' + JSON.stringify(diff.deleted));
      assert(diff.deleted.includes('Contents/Resources/app/renderer/music/track.opus'),
        'old bundled music file must be deleted by the delta');
      const deltaDir = path.join(tmp, 'delta');
      fs.mkdirSync(path.join(deltaDir, 'Contents', 'Resources', 'app'), { recursive: true });
      fs.writeFileSync(path.join(deltaDir, 'Contents', 'Info.plist'), plist);
      fs.writeFileSync(path.join(deltaDir, 'Contents', 'Resources', 'app', 'main.js'), 'new code');
      fs.writeFileSync(path.join(deltaDir, 'Contents', 'Resources', 'app', 'added.js'), 'added');
      const backupDir = path.join(tmp, '.update-backup-test');
      const res = await Updater.applyDelta({
        currentAppPath: app, manifest, diff, deltaDir, backupDir });
      assert(res.changedFiles === 4 && res.deletedFiles === 3, JSON.stringify(res));
      assert(fs.readFileSync(path.join(codeDir, 'main.js'), 'utf8') === 'new code', 'main.js not updated');
      assert(fs.readFileSync(path.join(codeDir, 'added.js'), 'utf8') === 'added', 'added.js missing');
      assert(!fs.existsSync(path.join(codeDir, 'gone.js')), 'gone.js not deleted');
      assert(fs.readlinkSync(path.join(codeDir, 'link.js')) === 'added.js', 'symlink not updated');
      assert(!fs.existsSync(path.join(codeDir, 'renderer', 'music', 'track.opus')),
        'old bundled music file survived the delta');
      assert(fs.readFileSync(path.join(backupDir, 'Contents', 'Resources', 'app', 'main.js'), 'utf8') === 'old code',
        'backup does not hold the old file');
      // Rollback restores the pre-delta bundle exactly.
      await Updater.rollbackDelta({ currentAppPath: app, backupDir });
      assert(fs.readFileSync(path.join(codeDir, 'main.js'), 'utf8') === 'old code', 'rollback main.js');
      assert(!fs.existsSync(path.join(codeDir, 'added.js')), 'rollback kept added.js');
      assert(fs.existsSync(path.join(codeDir, 'gone.js')), 'rollback lost gone.js');
      assert(fs.readlinkSync(path.join(codeDir, 'link.js')) === 'main.js', 'rollback symlink');
      assert(fs.readFileSync(path.join(codeDir, 'renderer', 'music', 'track.opus'), 'utf8') === 'music bytes',
        'rollback did not restore the deleted music file');
      return 'diff/apply/delete/symlink/old-music-delete/verify/rollback all exact';
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  await check('updater: incomplete delta and bad manifest fail before touching the app', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'macnotes-qa-delta2-'));
    try {
      const app = path.join(tmp, 'MacNotes.app');
      writeFakeApp(app, '0.7.3', 'old');
      const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
      const manifest = Updater.parseManifest(JSON.stringify({
        format: 1, version: '0.7.4',
        files: [{ path: 'Contents/Resources/app/main.js', size: 8, sha256: sha('new code') }],
      }), '0.7.4');
      const diff = Updater.diffManifest(await Updater.hashBundleFiles(app), manifest);
      const emptyDelta = path.join(tmp, 'empty');
      fs.mkdirSync(emptyDelta, { recursive: true });
      await expectUpdateError(Updater.applyDelta({
        currentAppPath: app, manifest, diff, deltaDir: emptyDelta,
        backupDir: path.join(tmp, '.update-backup-x'),
      }), 'delta-incomplete');
      assert(fs.readFileSync(path.join(app, 'Contents', 'marker.txt'), 'utf8') === 'old',
        'app touched by incomplete delta');
      for (const bad of ['not json', '{"format":2,"files":[]}',
        JSON.stringify({ format: 1, version: '0.7.4', files: [{ path: '../evil', size: 1, sha256: sha('x') }] }),
        JSON.stringify({ format: 1, version: '0.7.4', files: [{ path: 'a.js', size: 1, sha256: 'nope' }] })]) {
        let err = null;
        try { Updater.parseManifest(bad, '0.7.4'); } catch (e) { err = e; }
        assert(err && err.code === 'bad-manifest', 'bad manifest accepted: ' + bad);
      }
      let err = null;
      try { Updater.parseManifest(JSON.stringify(manifest), '0.7.5'); } catch (e) { err = e; }
      assert(err && err.code === 'bad-manifest', 'version-mismatched manifest accepted');
      return 'delta-incomplete + bad-manifest leave the bundle untouched';
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  await check('user music: youtube + direct download to disk, offline state, remove, old-pack cleanup', async () => {
    const UserMusic = require(path.join(repoRoot, 'main', 'user-music.js'));
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'macnotes-qa-usermusic-'));
    try {
      const userData = path.join(tmp, 'userData');
      // YouTube goes through the bundled yt-dlp: mock spawn writes
      // the audio file and speaks the MACNOTES_* line protocol.
      // Direct links use a fake fetch (plain mp3 response).
      const ytBytes = Buffer.alloc(2500000, 7);
      const mp3Bytes = Buffer.from('fake mp3 bytes for the harness');
      const { EventEmitter } = require('events');
      let spawnCall = null;
      const fakeSpawn = (bin, args) => {
        spawnCall = { bin, args };
        const child = new EventEmitter();
        child.stdout = new EventEmitter();
        child.stdout.setEncoding = () => {};
        child.stderr = new EventEmitter();
        child.stderr.setEncoding = () => {};
        child.kill = () => {};
        const template = args[args.indexOf('-o') + 1];
        const outFile = template.replace('%(ext)s', 'webm');
        setImmediate(() => {
          fs.mkdirSync(path.dirname(outFile), { recursive: true });
          fs.writeFileSync(outFile, ytBytes);
          child.stdout.emit('data',
            'MACNOTES_TITLE "Harness Song"\n' +
            'MACNOTES_DURATION 213\n' +
            'MACNOTES_PROGRESS   0.0% 1024 ' + ytBytes.length + '\n' +
            'MACNOTES_PROGRESS  50.0% ' + (ytBytes.length / 2) + ' ' +
              ytBytes.length + '\n' +
            'MACNOTES_PROGRESS 100.0% ' + ytBytes.length + ' ' +
              ytBytes.length + '\n' +
            'MACNOTES_FILE ' + JSON.stringify(outFile) + '\n');
          child.emit('close', 0);
        });
        return child;
      };
      const fakeFetch = async (url, opts) => {
        if (String(url).includes('song.mp3')) {
          return {
            ok: true, status: 200,
            headers: { get: (h) => (h === 'content-type' ? 'audio/mpeg'
              : h === 'content-length' ? String(mp3Bytes.length) : null) },
            body: (async function* () { yield mp3Bytes; })(),
          };
        }
        if (String(url).includes('page.html')) {
          return {
            ok: true, status: 200,
            headers: { get: (h) => (h === 'content-type' ? 'text/html' : null) },
            body: (async function* () { yield Buffer.from('<html>'); })(),
          };
        }
        throw new Error('unexpected fetch ' + url);
      };
      let lastPercent = null;
      const yt = await UserMusic.downloadTrack(userData,
        { id: 'src-yt', url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' },
        { fetchImpl: fakeFetch, spawnImpl: fakeSpawn,
          ytDlpPath: '/fake/MacNotes.app/Contents/Resources/bin/yt-dlp',
          existsImpl: (f) => f === '/fake/MacNotes.app/Contents/Resources/bin/yt-dlp',
          onProgress: (p) => { lastPercent = p.percent; } });
      assert(yt.title === 'Harness Song' && yt.duration === 213 && yt.size === ytBytes.length,
        'youtube download wrong: ' + JSON.stringify(yt));
      assert(spawnCall && spawnCall.bin ===
        '/fake/MacNotes.app/Contents/Resources/bin/yt-dlp',
        'bundled yt-dlp path not spawned: ' + JSON.stringify(spawnCall));
      assert(spawnCall.args.includes('bestaudio') &&
        spawnCall.args.includes('--no-playlist') &&
        spawnCall.args[spawnCall.args.length - 1] ===
          'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
        'yt-dlp args wrong: ' + spawnCall.args.join(' '));
      assert(lastPercent === 100, 'progress did not reach 100: ' + lastPercent);
      const ytFile = path.join(userData, 'music-user', yt.file);
      assert(fs.readFileSync(ytFile).equals(ytBytes), 'downloaded youtube bytes differ');
      assert(/^file:\/\//.test(yt.url), 'offline file url missing');

      const direct = await UserMusic.downloadTrack(userData,
        { id: 'src-mp3', url: 'https://example.com/song.mp3' },
        { fetchImpl: fakeFetch });
      assert(direct.file === 'src-mp3.mp3' && direct.size === mp3Bytes.length,
        'direct download wrong: ' + JSON.stringify(direct));
      const state = UserMusic.state(userData, {});
      assert(state.tracks['src-yt'] && state.tracks['src-mp3'],
        'downloaded state missing tracks: ' + JSON.stringify(state));

      // Re-adding an already-downloaded track does not re-download.
      const again = await UserMusic.downloadTrack(userData,
        { id: 'src-yt', url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' },
        { fetchImpl: async () => { throw new Error('must not fetch'); },
          spawnImpl: () => { throw new Error('must not spawn'); } });
      assert(again.alreadyDownloaded === true, 'already-downloaded not short-circuited');

      // Bad links are rejected with a plain reason, nothing saved.
      for (const [url, pattern] of [
        ['https://www.youtube.com/playlist?list=PLx', /single YouTube video/],
        ['https://example.com/page.html', /not an audio file/],
        ['ftp://example.com/a.mp3', /http\(s\)/],
      ]) {
        let err = null;
        try {
          await UserMusic.downloadTrack(userData, { id: 'src-bad', url },
            { fetchImpl: fakeFetch });
        } catch (e) { err = e; }
        assert(err && pattern.test(err.message),
          'bad link accepted or wrong error: ' + url + ' -> ' + (err && err.message));
      }
      assert(!UserMusic.state(userData, {}).tracks['src-bad'], 'bad download left a file');

      // Removing a track deletes its downloaded file.
      await UserMusic.removeTrack(userData, 'src-yt');
      assert(!fs.existsSync(ytFile), 'removed track file still on disk');
      assert(!UserMusic.state(userData, {}).tracks['src-yt'], 'removed track still in state');

      // Old packaged soundtrack: cache copies + bundle copies are
      // removed, unrelated files are left alone.
      const cacheDir = path.join(userData, 'music');
      fs.mkdirSync(cacheDir, { recursive: true });
      fs.writeFileSync(path.join(cacheDir, 'calm-genshin-ost.opus'), 'old');
      fs.writeFileSync(path.join(cacheDir, 'keep-me.txt'), 'keep');
      const bundle = path.join(tmp, 'MacNotes.app');
      const bundleMusic = path.join(bundle, 'Contents', 'Resources', 'app',
        'renderer', 'music');
      fs.mkdirSync(bundleMusic, { recursive: true });
      fs.writeFileSync(path.join(bundleMusic, 'undertale-piano-rain.opus'), 'old');
      const cleaned = await UserMusic.cleanupOldPack(userData, bundle);
      assert(cleaned.removed.includes('calm-genshin-ost.opus') &&
        cleaned.removed.includes('bundle/undertale-piano-rain.opus'),
        'old pack not cleaned: ' + JSON.stringify(cleaned));
      assert(fs.existsSync(path.join(cacheDir, 'keep-me.txt')), 'cleanup touched other files');
      assert(fs.existsSync(path.join(userData, 'music-user', 'src-mp3.mp3')),
        'cleanup touched downloaded user music');

      // Backup zips must not swallow downloaded user music.
      const storage = require(path.join(repoRoot, 'main', 'storage.js'));
      fs.mkdirSync(path.join(userData, 'bookcases'), { recursive: true });
      const zipPath = path.join(tmp, 'backup.zip');
      storage.exportLibraryZip(userData, zipPath);
      const listing = require('child_process')
        .execFileSync('unzip', ['-Z1', zipPath], { encoding: 'utf8' });
      assert(!listing.includes('music-user') && !listing.includes('.mp3'),
        'downloaded music leaked into library backup');
      return 'youtube via bundled yt-dlp (mock spawn) + direct download offline; remove + old-pack cleanup exact';
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  await check('user music: yt-dlp resolution order, parsing, friendly errors', async () => {
    const UserMusic = require(path.join(repoRoot, 'main', 'user-music.js'));
    // Resolution: packaged path first, then dev build-resources,
    // then system locations, then PATH.
    const bundled = '/Apps/MacNotes.app/Contents/Resources/bin/yt-dlp';
    const dev = path.join(repoRoot, 'build-resources', 'bin-mac', 'yt-dlp');
    const only = (set) => (f) => set.includes(f);
    assert(UserMusic.resolveYtDlpPath({
      ytDlpPath: bundled, existsImpl: only([bundled, dev]), pathEnv: '',
    }) === bundled, 'packaged yt-dlp not preferred');
    assert(UserMusic.resolveYtDlpPath({
      ytDlpPath: bundled, existsImpl: only([dev]), pathEnv: '',
    }) === dev, 'dev build-resources yt-dlp not used next');
    assert(UserMusic.resolveYtDlpPath({
      ytDlpPath: null, existsImpl: only(['/usr/local/bin/yt-dlp']), pathEnv: '',
    }) === '/usr/local/bin/yt-dlp', 'system yt-dlp not used as fallback');
    assert(UserMusic.resolveYtDlpPath({
      ytDlpPath: null,
      existsImpl: only([path.join('/opt/tools', 'yt-dlp')]),
      pathEnv: '/opt/tools',
    }) === path.join('/opt/tools', 'yt-dlp'), 'PATH yt-dlp not found');
    assert(UserMusic.resolveYtDlpPath({
      ytDlpPath: bundled, existsImpl: () => false, pathEnv: '',
    }) === null, 'missing yt-dlp must resolve to null');
    // Args: audio-only, single video, metadata + progress protocol.
    const args = UserMusic.ytDlpArgs('/data/music-user', 'src-x',
      'https://youtu.be/abc123XYZ_-');
    assert(args[args.indexOf('-f') + 1] === 'bestaudio', 'not bestaudio');
    assert(args.includes('--no-playlist') && args.includes('--progress') &&
      args.some((a) => a.includes('MACNOTES_PROGRESS')) &&
      args.some((a) => a.includes('MACNOTES_TITLE')) &&
      args.some((a) => a.includes('MACNOTES_DURATION')),
      'yt-dlp args missing progress/metadata protocol');
    assert(args[args.indexOf('-o') + 1] ===
      path.join('/data/music-user', 'src-x.%(ext)s'), 'output template wrong');
    // Progress + metadata line parsing.
    assert(JSON.stringify(UserMusic.parseYtDlpProgressLine(
      'MACNOTES_PROGRESS  42.3% 12345 30000')) ===
      JSON.stringify({ percent: 42, received: 12345, total: 30000 }),
      'progress template line misparsed');
    assert(UserMusic.parseYtDlpProgressLine('[download]  7.5% of 10MiB')
      .percent === 8, 'plain [download] line misparsed');
    assert(UserMusic.parseYtDlpProgressLine('MACNOTES_TITLE "x"') === null,
      'meta line parsed as progress');
    const title = UserMusic.parseYtDlpMetaLine(
      'MACNOTES_TITLE "A \\"quoted\\" song"');
    assert(title && title.key === 'title' && title.value === 'A "quoted" song',
      'title meta misparsed: ' + JSON.stringify(title));
    assert(UserMusic.parseYtDlpMetaLine('MACNOTES_DURATION 213').value === 213,
      'duration meta misparsed');
    assert(UserMusic.parseYtDlpMetaLine('MACNOTES_DURATION null').value === null,
      'null duration misparsed');
    // Friendly errors: plain sentences, never raw stderr.
    const raw = 'ERROR: [youtube] abc: Sign in to confirm you\'re not a bot';
    const friendly = UserMusic.friendlyYtDlpError(raw);
    assert(/sign-in check/.test(friendly) && !friendly.includes('ERROR:'),
      'bot-block error not friendly: ' + friendly);
    assert(/private or no longer available/.test(UserMusic.friendlyYtDlpError(
      'ERROR: This video is unavailable')), 'unavailable error wrong');
    assert(/could not reach YouTube/.test(UserMusic.friendlyYtDlpError(
      'ERROR: <urlopen error [Errno 8] nodename nor servname provided>')),
      'network error wrong');
    assert(/would not let CozyInk download/.test(
      UserMusic.friendlyYtDlpError('ERROR: something entirely new')),
      'generic error wrong');
    // A failing yt-dlp surfaces the friendly error, saves nothing.
    const { EventEmitter } = require('events');
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'macnotes-qa-ytdlp-'));
    try {
      const failSpawn = () => {
        const child = new EventEmitter();
        child.stdout = new EventEmitter();
        child.stdout.setEncoding = () => {};
        child.stderr = new EventEmitter();
        child.stderr.setEncoding = () => {};
        child.kill = () => {};
        setImmediate(() => {
          child.stderr.emit('data', raw + '\n');
          child.emit('close', 1);
        });
        return child;
      };
      let err = null;
      try {
        await UserMusic.downloadTrack(path.join(tmp, 'userData'),
          { id: 'src-fail', url: 'https://youtu.be/abc123XYZ_-' },
          { spawnImpl: failSpawn, ytDlpPath: bundled,
            existsImpl: only([bundled]) });
      } catch (e) { err = e; }
      assert(err && /sign-in check/.test(err.message) &&
        !err.message.includes('ERROR:'),
        'download failure not friendly: ' + (err && err.message));
      assert(!UserMusic.state(path.join(tmp, 'userData'), {}).tracks['src-fail'],
        'failed yt-dlp download left a track file');
      // No yt-dlp anywhere: plain reinstall message, no crash.
      err = null;
      try {
        await UserMusic.downloadTrack(path.join(tmp, 'userData'),
          { id: 'src-none', url: 'https://youtu.be/abc123XYZ_-' },
          { spawnImpl: failSpawn, ytDlpPath: bundled,
            existsImpl: () => false, pathEnv: '' });
      } catch (e) { err = e; }
      assert(err && /built-in YouTube downloader is missing/.test(err.message),
        'missing yt-dlp error wrong: ' + (err && err.message));
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
    return 'bundled > dev > system > PATH; bestaudio args; progress/meta parsed; errors friendly';
  });

  await check('user music: ytsearch + stream URL resolution, cache, expiry (mock spawn)', async () => {
    const UserMusic = require(path.join(repoRoot, 'main', 'user-music.js'));
    const { EventEmitter } = require('events');
    const bundled = '/Apps/MacNotes.app/Contents/Resources/bin/yt-dlp';
    const calls = [];
    const fakeSpawn = (bin, args) => {
      calls.push({ bin, args });
      const child = new EventEmitter();
      child.stdout = new EventEmitter();
      child.stdout.setEncoding = () => {};
      child.stderr = new EventEmitter();
      child.stderr.setEncoding = () => {};
      child.kill = () => {};
      setImmediate(() => {
        if (args.some((a) => a.startsWith('ytsearch'))) {
          child.stdout.emit('data',
            JSON.stringify({ id: 'dQw4w9WgXcQ', title: 'Harness Song',
              duration: 213.6, channel: 'Harness Channel' }) + '\n' +
            'not json\n' +
            JSON.stringify({ id: 'abc123XYZ_-', title: 'Second Song',
              duration: 95, uploader: 'Someone' }) + '\n' +
            JSON.stringify({ id: 'dQw4w9WgXcQ', title: 'Duplicate' }) + '\n');
        } else if (args.includes('-g')) {
          child.stdout.emit('data',
            'https://rr1---sn.example.googlevideo.com/videoplayback?expire=1999999999&mime=audio%2Fwebm\n');
        } else {
          child.stdout.emit('data',
            'MACNOTES_TITLE "Pasted Song"\nMACNOTES_DURATION 187\n' +
            'MACNOTES_CHANNEL "Pasted Channel"\n');
        }
        child.emit('close', 0);
      });
      return child;
    };
    const opts = { spawnImpl: fakeSpawn, ytDlpPath: bundled,
      existsImpl: (f) => f === bundled, pathEnv: '' };
    UserMusic.clearStreamCache();
    UserMusic.clearSearchCache();
    const results = await UserMusic.searchYouTube({ query: 'harness song', limit: 99 }, opts);
    assert(results.length === 2 && results[0].id === 'yt-dQw4w9WgXcQ' &&
      results[0].duration === 214 && results[0].channel === 'Harness Channel' &&
      results[0].url === 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      'search results wrong: ' + JSON.stringify(results));
    assert(calls[0].args.at(-1) === 'ytsearch10:harness song' &&
      calls[0].args.includes('--flat-playlist') &&
      calls[0].args.includes('--dump-json'),
      'ytsearch args wrong: ' + calls[0].args.join(' '));
    const meta = await UserMusic.searchYouTube(
      { query: 'https://youtu.be/abc123XYZ_-' }, opts);
    assert(meta.length === 1 && meta[0].title === 'Pasted Song' &&
      meta[0].duration === 187 && meta[0].channel === 'Pasted Channel',
      'pasted-link metadata wrong: ' + JSON.stringify(meta));
    const stream = await UserMusic.resolveStreamUrl(
      { url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' }, opts);
    assert(stream.streamUrl.includes('googlevideo.com') &&
      stream.expiresAt === 1999999999000 && stream.cached === false,
      'stream resolution wrong: ' + JSON.stringify(stream));
    const streamCall = calls.at(-1);
    assert(streamCall.args[streamCall.args.indexOf('-f') + 1] === 'bestaudio' &&
      streamCall.args.includes('-g') && streamCall.args.includes('--no-playlist'),
      'stream args must be -f bestaudio -g: ' + streamCall.args.join(' '));
    // Cached until near expiry: no second spawn; refresh forces one.
    const before = calls.length;
    const cached = await UserMusic.resolveStreamUrl(
      { url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' },
      { ...opts, spawnImpl: () => { throw new Error('must not spawn'); } });
    assert(cached.cached === true && calls.length === before,
      'stream URL not cached');
    const refreshed = await UserMusic.resolveStreamUrl(
      { url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', refresh: true }, opts);
    assert(refreshed.cached === false && calls.length === before + 1,
      'refresh did not re-resolve the stream URL');
    const direct = await UserMusic.resolveStreamUrl(
      { url: 'https://example.com/song.mp3' }, opts);
    assert(direct.direct === true && direct.streamUrl.endsWith('song.mp3'),
      'direct audio must stream as itself');
    let err = null;
    try {
      await UserMusic.resolveStreamUrl(
        { url: 'https://www.youtube.com/playlist?list=PLx' }, opts);
    } catch (e) { err = e; }
    assert(err && /single YouTube video/.test(err.message),
      'playlist stream not rejected: ' + (err && err.message));
    assert(UserMusic.isHlsStreamUrl(
      'https://manifest.googlevideo.com/api/manifest/hls_playlist/expire/1999999999/x') &&
      !UserMusic.isHlsStreamUrl(stream.streamUrl),
      'live HLS stream detection wrong');
    assert(UserMusic.streamExpiry(
      'https://manifest.googlevideo.com/api/manifest/hls_playlist/expire/1999999999/x') ===
      1999999999000, 'HLS path expiry not parsed');
    UserMusic.clearStreamCache();
    return 'ytsearch parse/dedupe, pasted-link meta, -g bestaudio, cache + refresh, expiry parsed';
  });

  await check('user music: search cache, progressive results, resolve dedupe (mock spawn)', async () => {
    const UserMusic = require(path.join(repoRoot, 'main', 'user-music.js'));
    const { EventEmitter } = require('events');
    const bundled = '/Apps/MacNotes.app/Contents/Resources/bin/yt-dlp';
    let searchSpawns = 0;
    let streamSpawns = 0;
    const fakeSpawn = (bin, args) => {
      const child = new EventEmitter();
      child.stdout = new EventEmitter();
      child.stdout.setEncoding = () => {};
      child.stderr = new EventEmitter();
      child.stderr.setEncoding = () => {};
      child.kill = () => {};
      if (args.some((a) => a.startsWith('ytsearch'))) {
        searchSpawns++;
        const entry = (id, title) => JSON.stringify({ id, title, duration: 100 }) + '\n';
        setTimeout(() => child.stdout.emit('data', entry('aaaaaaaaaa1', 'First')), 15);
        setTimeout(() => child.stdout.emit('data', entry('bbbbbbbbbb2', 'Second')), 40);
        setTimeout(() => child.emit('close', 0), 60);
      } else if (args.includes('-g')) {
        streamSpawns++;
        setTimeout(() => {
          child.stdout.emit('data',
            'https://rr.example.googlevideo.com/videoplayback?expire=1999999999\n');
          child.emit('close', 0);
        }, 30);
      } else {
        setImmediate(() => child.emit('close', 0));
      }
      return child;
    };
    const opts = { spawnImpl: fakeSpawn, ytDlpPath: bundled,
      existsImpl: (f) => f === bundled, pathEnv: '' };
    UserMusic.clearStreamCache();
    UserMusic.clearSearchCache();
    const partials = [];
    const t0 = Date.now();
    let firstAt = null;
    const results = await UserMusic.searchYouTube({ query: 'cache song', limit: 8 }, {
      ...opts,
      onResults: (partial) => {
        if (firstAt === null) firstAt = Date.now() - t0;
        partials.push(partial.length);
      },
    });
    const searchMs = Date.now() - t0;
    assert(results.length === 2 && partials.join(',') === '1,2',
      'progressive results wrong: ' + partials.join(','));
    assert(firstAt !== null && firstAt < searchMs,
      'first result must arrive before search completes');
    // Repeat (case/spacing differ): cache hit, no spawn, instant.
    const t1 = Date.now();
    const repeat = await UserMusic.searchYouTube({ query: '  Cache   Song ', limit: 8 }, opts);
    const repeatMs = Date.now() - t1;
    assert(repeat.length === 2 && searchSpawns === 1 && repeatMs < 25,
      'cached repeat wrong: spawns=' + searchSpawns + ' ms=' + repeatMs);
    // Identical concurrent searches share one yt-dlp.
    const [a, b] = await Promise.all([
      UserMusic.searchYouTube({ query: 'other song', limit: 8 }, opts),
      UserMusic.searchYouTube({ query: 'other song', limit: 8 }, opts),
    ]);
    assert(a.length === 2 && b.length === 2 && searchSpawns === 2,
      'concurrent search not deduped: spawns=' + searchSpawns);
    // Hover prewarm + click: concurrent stream resolves share one.
    const [s1, s2] = await Promise.all([
      UserMusic.resolveStreamUrl({ url: 'https://youtu.be/aaaaaaaaaa1' }, opts),
      UserMusic.resolveStreamUrl({ url: 'https://youtu.be/aaaaaaaaaa1' }, opts),
    ]);
    assert(s1.streamUrl === s2.streamUrl && streamSpawns === 1,
      'concurrent stream resolve not deduped: spawns=' + streamSpawns);
    UserMusic.clearStreamCache();
    UserMusic.clearSearchCache();
    return 'progressive 1->2 (first ' + firstAt + 'ms of ' + searchMs +
      'ms), cached repeat ' + repeatMs + 'ms no spawn, search+stream deduped';
  });

  check('music: bundled yt-dlp packaging wiring (0.9)', () => {
    const pkg = JSON.parse(readRepo('package.json'));
    assert(pkg.version === '1.7.4', 'package.json version not 1.7.4: ' + pkg.version);
    const extraMac = (pkg.build && pkg.build.mac && pkg.build.mac.extraResources) || [];
    const extraWin = (pkg.build && pkg.build.win && pkg.build.win.extraResources) || [];
    assert(extraMac.some((e) => e.from === 'build-resources/bin-mac/yt-dlp' &&
      e.to === 'bin/yt-dlp'), 'mac extraResources does not bundle yt-dlp');
    assert(extraWin.some((e) => e.from === 'build-resources/bin-win/yt-dlp.exe' &&
      e.to === 'bin/yt-dlp.exe'), 'win extraResources does not bundle yt-dlp.exe');
    const fetchSrc = readRepo('tools/fetch-ytdlp.js');
    assert(/const VERSION = '\d{4}\.\d{2}\.\d{2}'/.test(fetchSrc) &&
      (fetchSrc.match(/sha256: '[0-9a-f]{64}'/g) || []).length >= 2 &&
      fetchSrc.includes('yt-dlp_macos') && fetchSrc.includes('yt-dlp.exe'),
      'fetch-ytdlp pins (version + sha256 x2 + mac/win assets) missing');
    assert(readRepo('.gitignore').includes('build-resources/'),
      'build-resources/ (yt-dlp binary) not gitignored');
    assert(readRepo('tools/build-release.js').includes('tools/fetch-ytdlp.js'),
      'build-release does not fetch yt-dlp before building');
    const mainSrc = readRepo('main.js');
    assert(mainSrc.includes("process.resourcesPath, 'bin'") &&
      mainSrc.includes("'yt-dlp.exe'") &&
      mainSrc.includes('ytDlpPath: bundledYtDlpPath()'),
      'main.js does not pass the bundled yt-dlp path');
    const userMusicSrc = readRepo('main/user-music.js');
    assert(!userMusicSrc.includes('innertube') &&
      !userMusicSrc.includes('ANDROID_VR'),
      'innertube resolve must be gone (yt-dlp is the YouTube path)');
    return 'extraResources bin/yt-dlp; pinned fetch; gitignored; main passes resourcesPath';
  });

  await check('updater: delta apply preserves executable mode (added bin/yt-dlp)', async () => {
    const Updater = require(path.join(repoRoot, 'main', 'updater.js'));
    const crypto = require('crypto');
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'macnotes-qa-deltamode-'));
    try {
      const app = path.join(tmp, 'MacNotes.app');
      const deltaDir = path.join(tmp, 'delta');
      const backupDir = path.join(tmp, 'backup');
      fs.mkdirSync(path.join(app, 'Contents', 'Resources'), { recursive: true });
      const rel = 'Contents/Resources/bin/yt-dlp';
      const bytes = Buffer.from('#!/bin/sh\necho fake yt-dlp\n');
      const deltaFile = path.join(deltaDir, rel);
      fs.mkdirSync(path.dirname(deltaFile), { recursive: true });
      fs.writeFileSync(deltaFile, bytes);
      fs.chmodSync(deltaFile, 0o644); // zip extraction may drop +x
      const manifest = Updater.parseManifest(JSON.stringify({
        format: 1, version: '0.9.0',
        files: [{
          path: rel, type: 'file', size: bytes.length,
          sha256: crypto.createHash('sha256').update(bytes).digest('hex'),
          mode: 0o755,
        }],
      }), '0.9.0');
      const diff = Updater.diffManifest(new Map(), manifest);
      assert(diff.changed.length === 1, 'added binary not in delta diff');
      await Updater.applyDelta({
        currentAppPath: app, manifest, diff, deltaDir, backupDir,
      });
      const installed = path.join(app, rel);
      assert(fs.readFileSync(installed).equals(bytes), 'delta binary bytes differ');
      assert((fs.statSync(installed).mode & 0o777) === 0o755,
        'delta-added yt-dlp lost executable mode: ' +
        (fs.statSync(installed).mode & 0o777).toString(8));
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
    return 'manifest mode 0755 chmodded on delta-added file';
  });

  check('updater: UI wiring (badge dot, Settings section, quiet check)', () => {
    const html = readRepo('renderer/index.html');
    const appJs = readRepo('renderer/app.js');
    const mainJs = readRepo('main.js');
    const css = readRepo('renderer/styles.css');
    assert(html.includes('id="settings-update-dot"'), 'badge dot missing from Settings button');
    assert(css.includes('.settings-update-dot{'), 'badge dot CSS missing');
    assert(appJs.includes("'Check for updates'") &&
      appJs.includes('renderSettingsBadge'), 'Settings updater section missing');
    assert(!appJs.includes('updater-token-input') && !appJs.includes('Save token'),
      'token UI must be gone (public repo, unauthenticated updates)');
    assert(mainJs.includes('token: null'), 'main must check/download unauthenticated');
    assert(mainJs.includes('scheduleQuietUpdateCheck') &&
      mainJs.includes('runUpdateCheck(true)'), 'quiet launch check missing');
    assert(!/lastCheck:\s*lastUpdateCheck\b/.test(mainJs),
      'main sends the full check (with asset URL) to the renderer');
    assert(mainJs.includes('publicUpdateCheck(lastUpdateCheck)'),
      'renderer state is not the public projection');
    return 'dot + section + quiet check present; renderer gets public state only';
  });

  // Regression pin (0.7.4 shipped performDeltaUpdate with no caller,
  // so installs silently took the light zip): installUpdateInner in
  // main.js must actually try the delta first and fall back to the
  // zip swap with userDataDir on failure.
  check('updater: main.js wires performDeltaUpdate with zip fallback', () => {
    const mainJs = readRepo('main.js');
    const start = mainJs.indexOf('async function installUpdateInner()');
    assert(start >= 0, 'installUpdateInner missing from main.js');
    const body = mainJs.slice(start, mainJs.indexOf('\n}\n', start));
    const deltaCall = body.indexOf('Updater.performDeltaUpdate({');
    const zipCall = body.indexOf('Updater.performUpdate({');
    assert(deltaCall >= 0,
      'main.js never calls Updater.performDeltaUpdate (delta engine unwired)');
    assert(/if \(lastUpdateCheck\.delta\)/.test(body),
      'delta attempt is not guarded on lastUpdateCheck.delta');
    assert(body.slice(deltaCall, deltaCall + 300).includes('userDataDir: getBaseDir()'),
      'performDeltaUpdate call lacks userDataDir: getBaseDir()');
    assert(zipCall > deltaCall,
      'performUpdate fallback must come after the delta attempt');
    assert(body.slice(zipCall, zipCall + 400).includes('userDataDir: getBaseDir()'),
      'performUpdate fallback lacks userDataDir: getBaseDir()');
    return 'delta tried first when offered; zip fallback wired';
  });
}


// ------------------------------------------- (l) dialog alignment
// Owner report: Settings Export zip / Save key / Save settings, inputs
// and checkboxes misaligned, scrollbar issues. Root cause was the
// modal-body content column ending 10px short of the title/footer
// column (padding + scrollbar gutter inside the column), footer
// buttons inset a further 2px, and the checkbox carrying its UA
// margin. These static checks pin the geometry; the measured audit
// lives in tools/render-dialog-audit.js.
function dialogAlignmentChecks() {
  const css = readRepo('renderer/styles.css');
  const appJs = readRepo('renderer/app.js');
  const rule = (sel) => {
    const m = new RegExp(sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') +
      '\\{([^}]*)\\}').exec(css);
    assert(m, 'no CSS rule for ' + sel);
    return m[1];
  };
  check('dialog: modal content column shared by title/body/footer', () => {
    const body = rule('.modal-body');
    assert(/scrollbar-gutter:\s*stable/.test(body),
      'modal-body must reserve the scrollbar gutter (stable)');
    assert(/margin:\s*-6px -17px 0 -6px/.test(body) &&
      /padding:\s*6px 9px 6px 6px/.test(body),
      'modal-body bleed changed: gutter+gap must sit in the right padding ' +
      'so body content right edge = footer right edge: ' + body.trim());
    const actions = rule('.modal-actions');
    assert(/padding:\s*14px 0 2px/.test(actions),
      'modal-actions must have no horizontal padding (footer buttons ' +
      'flush with the content column): ' + actions.trim());
    return 'body bleed -17px + padding 9px + 8px gutter; footer padding 0';
  });
  check('dialog: 36px control heights (pill/input/select/choice/key)', () => {
    for (const sel of ['.pill-btn', '.choice', '.shortcut-key']) {
      assert(/min-height:\s*36px/.test(rule(sel)), sel + ' min-height is not 36px');
    }
    assert(/input,textarea,select\{[^}]*min-height:36px/.test(css),
      'input/textarea/select min-height is not 36px');
    assert(/height:\s*28px/.test(rule('.bc-nb-row button')),
      'bookcase row buttons must be a fixed 28px (emoji heights vary)');
    return 'pill/input/select/choice/shortcut-key 36px; row buttons 28px';
  });
  check('dialog: checkbox margin reset + themed native controls', () => {
    const box = rule('.settings-check');
    assert(/margin:\s*0/.test(box) && /width:\s*22px/.test(box),
      'settings checkbox must reset its UA margin: ' + box.trim());
    assert(appJs.includes("'settings-check'"),
      'app.js must use the settings-check class (no inline checkbox style)');
    assert(/color-scheme:\s*dark/.test(css) && /color-scheme:\s*light/.test(css),
      'color-scheme must follow the theme (dark checkbox/select/time)');
    assert(!/\*\{scrollbar-width/.test(css),
      'standard scrollbar-width overrides the webkit thumb (thick bar)');
    return 'checkbox flush right; color-scheme light/dark; webkit scrollbar';
  });
  check('dialog: single scroller per dialog (no nested list scrollbar)', () => {
    const list = rule('.bc-nb-list');
    assert(!/overflow/.test(list) && !/max-height/.test(list),
      'bc-nb-list must not scroll itself (double scrollbar): ' + list.trim());
    assert(/scrollbar-gutter:\s*stable/.test(rule('.zone-panel')),
      'zone panels must reserve the gutter so content does not shift');
    return 'modal body / zone panel is the only scroller';
  });
  check('dialog: palette/paper/colour grids flush with content column', () => {
    assert(/flex:\s*0 0 96px/.test(rule('.palette-option b')),
      'palette name column must be fixed so swatch strips line up');
    assert(!/max-width:\s*680px/.test(css),
      'paper template grid must fill the content column, not centre inset');
    assert(/padding:\s*3px 0/.test(rule('.color-row')),
      'colour row must be flush left with the field label');
    assert(/padding:\s*2px 0/.test(rule('.modal-body .row-gap')),
      'row-gap buttons must be flush left with the content column');
    return 'palette strips equal; paper/colour/row-gap flush';
  });
}

// ------------------------------------------------------------- (l) profile
function profileChecks() {
  const storage = require(path.join(repoRoot, 'main', 'storage.js'));
  const avatar = 'data:image/jpeg;base64,' + Buffer.from('fake-jpeg-bytes').toString('base64');

  check('profile: defaults are no profile, prompt not dismissed', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'macnotes-qa-profile-'));
    try {
      const s = storage.getSettings(tmp);
      assert(s.profile === null, 'profile should start null: ' + JSON.stringify(s.profile));
      assert(s.profilePromptDismissed === false, 'dismissal should start false');
      return 'fresh settings: profile null, prompt armed';
    } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
  });

  check('profile: create/edit/delete round-trip in settings.json', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'macnotes-qa-profile-'));
    try {
      storage.saveSettings(tmp, { autoBackup: true });
      let s = storage.saveSettings(tmp, {
        profile: { name: '  Ngoc Anh  ', avatarDataUrl: avatar, accent: '#9B5FA6' },
        profilePromptDismissed: true,
      });
      assert(s.profile.name === 'Ngoc Anh', 'name not trimmed: ' + s.profile.name);
      assert(s.profile.avatarDataUrl === avatar, 'avatar did not round-trip');
      assert(s.profile.accent === '#9B5FA6', 'accent did not round-trip');
      assert(s.autoBackup === true, 'profile patch clobbered autoBackup');
      // Edit: initial avatar (no photo) + new accent.
      s = storage.saveSettings(tmp, {
        profile: { name: 'Anh', avatarDataUrl: null, accent: '#1971C2' },
      });
      assert(s.profile.name === 'Anh' && s.profile.avatarDataUrl === null &&
        s.profile.accent === '#1971C2', 'edit failed: ' + JSON.stringify(s.profile));
      assert(s.profilePromptDismissed === true, 'edit reset the dismissal flag');
      // Saving unrelated settings must not drop the profile.
      s = storage.saveSettings(tmp, { autoBackup: false });
      assert(s.profile && s.profile.name === 'Anh', 'unrelated patch dropped the profile');
      assert(storage.getSettings(tmp).profile.name === 'Anh', 'profile not persisted to disk');
      // Delete.
      s = storage.saveSettings(tmp, { profile: null, profilePromptDismissed: true });
      assert(s.profile === null && storage.getSettings(tmp).profile === null,
        'delete did not clear the profile');
      return 'create (photo) -> edit (initial) -> unrelated patch -> delete, all persisted';
    } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
  });

  check('profile: "Later" dismissal is remembered', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'macnotes-qa-profile-'));
    try {
      storage.saveSettings(tmp, { profile: null, profilePromptDismissed: true });
      const s = storage.getSettings(tmp);
      assert(s.profile === null && s.profilePromptDismissed === true,
        'dismissal not persisted: ' + JSON.stringify(s));
      return 'no profile + dismissed survives reload (no nagging)';
    } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
  });

  check('profile: invalid input refused, junk on disk sanitized', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'macnotes-qa-profile-'));
    try {
      for (const bad of [{ name: '   ' }, { name: 42 }, 'Anh', []]) {
        let threw = false;
        try { storage.saveSettings(tmp, { profile: bad }); } catch (e) { threw = true; }
        assert(threw, 'accepted bad profile ' + JSON.stringify(bad));
      }
      for (const badAvatar of ['data:text/html;base64,PHNjcmlwdD4=',
        'data:image/jpeg;base64,' + 'A'.repeat(700001), 42]) {
        let threw = false;
        try {
          storage.saveSettings(tmp, { profile: { name: 'Anh', avatarDataUrl: badAvatar } });
        } catch (e) { threw = true; }
        assert(threw, 'accepted bad avatar ' + String(badAvatar).slice(0, 40));
      }
      // A hand-edited settings.json with junk must read back safely.
      fs.writeFileSync(path.join(tmp, 'settings.json'), JSON.stringify({
        profile: { name: 'Anh', accent: 'red; } evil', avatarDataUrl: 'javascript:alert(1)' },
      }));
      const s = storage.getSettings(tmp);
      assert(s.profile.name === 'Anh', 'valid name lost during sanitize');
      assert(/^#[0-9a-f]{6}$/i.test(s.profile.accent), 'junk accent kept: ' + s.profile.accent);
      assert(s.profile.avatarDataUrl === null, 'junk avatar kept');
      fs.writeFileSync(path.join(tmp, 'settings.json'),
        JSON.stringify({ profile: { name: '  ' } }));
      assert(storage.getSettings(tmp).profile === null, 'blank-name profile kept');
      return 'blank/non-string names + bad/oversized avatars throw; junk sanitized on read';
    } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
  });

  check('profile: UI wiring (prompt, Settings entry, chip, footer)', () => {
    const appJs = readRepo('renderer/app.js');
    const html = readRepo('renderer/index.html');
    const css = readRepo('renderer/styles.css');
    assert(appJs.includes("'Create your profile'") && appJs.includes("'Later'") &&
      appJs.includes('maybePromptProfile') && appJs.includes('profilePromptDismissed'),
      'first-launch create-profile prompt missing');
    assert(appJs.includes('profileSettingsSection') &&
      appJs.includes("'Edit profile'") && appJs.includes("Delete profile'"),
      'Settings profile section (create/edit/delete) missing');
    assert(html.includes('id="profile-chip"') && css.includes('.profile-avatar{'),
      'profile chip/avatar missing from home header');
    assert(appJs.includes("'This notebook was created by ' + clean + '!'"),
      'export footer text missing');
    assert(!appJs.includes('created by you'),
      'placeholder "created by you" must never be presented as the signature');
    assert(/exportNotebookPdf[\s\S]*?resolveExportProfileName[\s\S]*?compositePageLayers\(pages\[i\],\s*\{ footer: true, footerName, scale: 1 \}\)/.test(appJs),
      'PDF export does not request the footer (fresh profile name) on every page');
    assert(/if \(opts\.footer\) drawExportFooter\(tctx, opts\.footerName, pageH\);/.test(appJs),
      'footer is not opt-in per composite (AI recognition would get it too)');
    assert(appJs.includes('async function resolveExportProfileName') &&
      appJs.includes('Store.getSettings()'),
      'export must resolve the profile name fresh from settings');
    return 'prompt + Settings CRUD + chip + opt-in export footer wired';
  });
}

// ------------------------------------------------- (l) scratch/spread/sidebar
function pagesChecks() {
  const SpreadView = require(path.join(repoRoot, 'renderer', 'spread.js'));

  check('spread: pairing is (1,2),(3,4),… with odd last page alone', () => {
    const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    assert(eq(SpreadView.spreadPages(0, 5), [0, 1]), 'first spread of 5');
    assert(eq(SpreadView.spreadPages(1, 5), [0, 1]), 'right page maps to its spread');
    assert(eq(SpreadView.spreadPages(3, 5), [2, 3]), 'second spread of 5');
    assert(eq(SpreadView.spreadPages(4, 5), [4, null]), 'odd last page has no facing page');
    assert(eq(SpreadView.spreadPages(0, 1), [0, null]), 'single-page notebook');
    assert(eq(SpreadView.spreadPages(5, 6), [4, 5]), 'even last spread is full');
    assert(SpreadView.spreadCount(5) === 3 && SpreadView.spreadCount(6) === 3 &&
      SpreadView.spreadCount(1) === 1 && SpreadView.spreadCount(0) === 0, 'spreadCount');
    return 'pairs (0,1)(2,3)(4,–) for 5 pages; 1-page and even counts ok';
  });

  check('pdf ratio: height follows original aspect, normal pages stay A4', () => {
    const PG = require(path.join(repoRoot, 'renderer', 'page-geometry.js'));
    assert(PG.heightForPdfSize(210, 297) === 1123, 'A4 pdf -> 1123');
    assert(PG.heightForPdfSize(297, 210) === 561, 'landscape pdf -> short page');
    assert(PG.heightForPdfSize(400, 1600) === 3176, 'long pdf -> tall page');
    assert(PG.heightForPdfSize(0, 0) === 1123 && PG.heightForPdfSize(null, 'x') === 1123,
      'bad size falls back to A4');
    assert(PG.pageHeight({ kind: 'blank' }) === 1123, 'normal page A4');
    assert(PG.pageHeight({ kind: 'pdf', pdf: { width: 297, height: 210 } }) === 561,
      'stored pdf size drives height');
    assert(PG.pageHeight({ kind: 'pdf', pdf: { file: 'a.pdf' } }) === 1123,
      'legacy pdf page A4 until size derived');
    return 'landscape 561, long 3176, A4 unchanged';
  });

  check('pdf ratio: legacy page migrates annotations once, no data loss', () => {
    const PG = require(path.join(repoRoot, 'renderer', 'page-geometry.js'));
    const page = { kind: 'pdf', pdf: { file: 'a.pdf', pageIndex: 0 },
      strokes: [{ points: [{ x: 100, y: 1123 }] }],
      texts: [{ x: 10, y: 561.5, fontSize: 20 }],
      stickers: [{ x: 0, y: 1123, w: 84, h: 84 }] };
    assert(PG.isLegacyPdfPage(page), 'legacy detected');
    const h = PG.migrateLegacyPdfPage(page, { width: 297, height: 210 });
    assert(h === 561 && page.pdf.width === 297, 'size stored, height by ratio');
    assert(Math.abs(page.strokes[0].points[0].y - 561) < 1, 'ink y rescaled to page bottom');
    assert(Math.abs(page.texts[0].y - 280.5) < 1 && page.texts[0].fontSize === 10,
      'text rescaled with page');
    assert(Math.abs(page.stickers[0].h - 42) < 1, 'sticker height rescaled');
    assert(!PG.isLegacyPdfPage(page) &&
      PG.migrateLegacyPdfPage(page, { width: 297, height: 210 }) === null,
      'migration runs exactly once');
    return 'annotations keep relative alignment; second open is a no-op';
  });

  check('flip: leaf angle/shadow/curl and corner-drag release rules', () => {
    const PG = require(path.join(repoRoot, 'renderer', 'page-geometry.js'));
    assert(PG.FLIP_MS === 450, 'flip duration ~450ms');
    assert(PG.flipAngle(0, 1) === 0 && PG.flipAngle(1, 1) === -180 &&
      PG.flipAngle(1, -1) === 180 && PG.flipAngle(0.5, 1) === -90, 'spine rotation');
    assert(PG.flipShadow(0) === 0 && PG.flipShadow(1) < 1e-9 &&
      Math.abs(PG.flipShadow(0.5) - 1) < 1e-9, 'shadow peaks mid-turn');
    assert(PG.flipEase(0) === 0 && PG.flipEase(1) === 1 &&
      PG.flipEase(0.25) < 0.25 && PG.flipEase(0.75) > 0.75, 'natural ease');
    // Forward drag: spine x=100, free edge x=900 (800 wide sheet).
    assert(PG.dragProgress(900, 100, 900) === 0, 'at rest');
    assert(PG.dragProgress(100, 100, 900) === 0.5, 'pointer at spine = halfway');
    assert(PG.dragProgress(-700, 100, 900) === 1, 'fully turned');
    assert(PG.dragProgress(900, 900, 100) === 0.5 && PG.dragProgress(100, 900, 100) === 0, 'backward drag mirrors');
    assert(PG.shouldComplete(0.5, 0) && !PG.shouldComplete(0.49, 0) &&
      PG.shouldComplete(0.3, 2.5) && !PG.shouldComplete(0.1, 3),
      'past half or flick completes, else falls back');
    const appJs = readRepo('renderer/app.js');
    const html = readRepo('renderer/index.html');
    assert(html.includes('page-geometry.js') && html.includes('corner-l-next') &&
      html.includes('corner-r-next'), 'geometry module + corner folds wired');
    assert(appJs.includes('buildFlipLeaf') && appJs.includes('wireCornerDrag') &&
      appJs.includes('ensurePdfGeometry'), 'leaf flip + drag + legacy migration in app');
    return 'angle 0->180 around spine, drag past half completes';
  });

  check('scroll: wheel pager turns one page per gesture, no momentum skips', () => {
    const PG = require(path.join(repoRoot, 'renderer', 'page-geometry.js'));
    // 1.3.1: 90px/650ms felt too sensitive — deliberate scroll only.
    assert(PG.WHEEL_FLIP_THRESHOLD === 200 && PG.WHEEL_COOLDOWN_MS === 900,
      'threshold/cooldown constants');
    assert(PG.normalizeWheelDelta(40, 0) === 40, 'pixel delta');
    assert(PG.normalizeWheelDelta(3, 1) === 99, 'line delta x33');
    assert(PG.normalizeWheelDelta(1, 2) === 240, 'page delta clamped');
    assert(PG.normalizeWheelDelta(-9999, 0) === -240, 'huge delta clamped');
    // Small scrolls / one mouse notch (~110px) do NOT turn a page.
    let pager = PG.createWheelPager();
    assert(pager.feed(110, 0, 0) === 0, 'single notch must not turn');
    assert(pager.feed(60, 0, 40) === 0, 'small scroll must not turn');
    // One deliberate scroll turns exactly one page.
    assert(pager.feed(60, 0, 80) === 1, 'deliberate accumulated scroll turns');
    // Momentum tail during cooldown is discarded and extends the
    // ignore window: still no turn just after the base cooldown.
    assert(pager.feed(150, 0, 300) === 0 && pager.feed(150, 0, 800) === 0,
      'momentum tail cannot skip pages');
    assert(pager.feed(220, 0, 1000) === 0,
      'tail-extended cooldown still ignores at 1000ms');
    assert(pager.feed(110, 0, 1600) === 0 && pager.feed(110, 0, 1650) === 1,
      'fresh deliberate gesture after tail turns again');
    // Slow drift with pauses never adds up.
    pager = PG.createWheelPager();
    assert(pager.feed(150, 0, 0) === 0 && pager.feed(150, 0, 1000) === 0,
      'gap resets accumulator');
    // Reversing direction resets instead of netting out.
    pager = PG.createWheelPager();
    assert(pager.feed(180, 0, 0) === 0 && pager.feed(-180, 0, 50) === 0 &&
      pager.feed(-30, 0, 90) === -1, 'direction change resets, then turns back');
    // hold() (flip/page-creation in progress) discards the tail.
    pager = PG.createWheelPager();
    assert(pager.feed(220, 0, 0) === 1, 'turn triggers');
    pager.hold(800, 500);
    assert(pager.feed(220, 0, 1200) === 0, 'held pager ignores tail');
    assert(pager.feed(220, 0, 2000) === 1, 'turns again after hold expires');
    return 'small scrolls ignored, deliberate turns once, tail discarded';
  });

  check('scroll+corner: ink tool frees the corner, wheel wiring guarded', () => {
    const appJs = readRepo('renderer/app.js');
    const css = readRepo('renderer/styles.css');
    // Corner folds pass ink through while a drawing tool is active;
    // corner-drag flip stays for text/code/image tools.
    assert(css.includes('#stage.ink-tool .page-corner{pointer-events:none}'),
      'corner fold must not block ink with a drawing tool active');
    assert(appJs.includes('function isInkTool') &&
      appJs.includes('window.DrawEngine.TOOLS') &&
      appJs.includes("classList.toggle('ink-tool', isInkTool(tool))") &&
      appJs.includes('if (isInkTool(state.tool)) return; // ink wins the corner'),
      'ink-tool detection + stage class + corner-drag guard wired');
    assert(appJs.includes("'Scroll to turn the page'"), 'corner hint is English scroll hint');
    // Wheel: zoom kept, native pan until the edge, panels/modals/
    // reading/presenting/mid-stroke never hijacked.
    for (const frag of ['createWheelPager()', 'function wheelTurn',
      'function addPageAndFlip', "toast('New page added')",
      "state.reading.on || state.presenting",
      "$('modal-root').firstChild",
      '.zoombox-panel,.scratch-panel,.code-box',
      'stage.scrollTop < maxScroll - 2', 'stage.scrollTop > 2',
      'eng._drawing || eng._erasing']) {
      assert(appJs.includes(frag), `wheel wiring missing: ${frag}`);
    }
    // Past-the-end auto-add goes through the same store path as the
    // Add-page button and lands via the book flip (or right slot).
    assert(appJs.includes('Store.insertPage(state.currentBc, nbId, index') &&
      appJs.includes('await flipTo(idx)') &&
      appJs.includes('await selectPage(idx, true)'),
      'auto-add inserts at end and turns to the new page');
    return 'corner frees ink, scroll turns/adds, guards intact';
  });

  check('continuous scroll: joined column layout across page boundaries', () => {
    const PG = require(path.join(repoRoot, 'renderer', 'page-geometry.js'));
    // A4, short landscape PDF, A4 at 82% zoom, 18px gap.
    const layout = PG.columnLayout([1123, 562, 1123], 0.82);
    assert(layout.offsets[0] === 0, 'first page at column top');
    assert(Math.abs(layout.offsets[1] - (1123 * 0.82 + 18)) < 0.01,
      'second page joins below first + gap: ' + layout.offsets[1]);
    assert(Math.abs(layout.offsets[2] -
      (1123 * 0.82 + 18 + 562 * 0.82 + 18)) < 0.01,
      'PDF page height must join correctly: ' + layout.offsets[2]);
    assert(Math.abs(layout.total - (layout.offsets[2] + 1123 * 0.82)) < 0.01,
      'total is last page bottom, no trailing gap');
    // Boundary: centre in page, gap midpoint flips the indicator.
    const bottom0 = layout.heightsPx[0];
    assert(PG.pageAtOffset(layout, bottom0 - 1) === 0, 'centre in page 1');
    assert(PG.pageAtOffset(layout, bottom0 + 4) === 0, 'gap near page 1 stays page 1');
    assert(PG.pageAtOffset(layout, bottom0 + 14) === 1, 'gap near page 2 flips to page 2');
    assert(PG.pageAtOffset(layout, layout.offsets[1] + 10) === 1, 'centre in PDF page');
    assert(PG.pageAtOffset(layout, -50) === 0, 'above column clamps to first');
    assert(PG.pageAtOffset(layout, layout.total + 500) === 2, 'below clamps to last');
    // Visible window straddling a boundary mounts both pages.
    const range = PG.visibleRange(layout, bottom0 - 200, 800, 300);
    assert(range.start === 0 && range.end === 2,
      'window across boundary: ' + JSON.stringify(range));
    const topRange = PG.visibleRange(layout, 0, 800, 0);
    assert(topRange.start === 0 && topRange.end === 0, 'top window is page 1 only');
    return 'mixed heights join, gap-midpoint indicator, straddling window';
  });

  check('continuous scroll: page under pen, indicator, zoom anchor, end rule', () => {
    const PG = require(path.join(repoRoot, 'renderer', 'page-geometry.js'));
    const layout = PG.columnLayout([1123, 562, 1123], 0.82);
    // Pen 82 column-px into page 3 = 100 page-px down that page.
    const under = PG.pageUnderPoint(layout, layout.offsets[2] + 82);
    assert(under.idx === 2 && Math.abs(under.pageY - 100) < 0.01,
      'pen mapping wrong: ' + JSON.stringify(under));
    const underPdf = PG.pageUnderPoint(layout, layout.offsets[1] + 41);
    assert(underPdf.idx === 1 && Math.abs(underPdf.pageY - 50) < 0.01,
      'pen mapping on short PDF page wrong: ' + JSON.stringify(underPdf));
    // Indicator follows scroll centre as it crosses the boundary.
    const vh = 800;
    const before = PG.pageAtOffset(layout, layout.offsets[1] - vh / 2 - 30 + vh / 2);
    const after = PG.pageAtOffset(layout, layout.offsets[1] - vh / 2 + 30 + vh / 2);
    assert(before === 0 && after === 1, 'centre crossing must flip indicator');
    // Zoom anchor: centre page + fraction survive a zoom change.
    const scrollTop = layout.offsets[1] + 100;
    const anchor = PG.columnAnchor(layout, scrollTop, vh);
    const zoomed = PG.columnLayout([1123, 562, 1123], 1.4);
    const restored = PG.scrollTopForAnchor(zoomed, anchor, vh);
    const anchor2 = PG.columnAnchor(zoomed, restored, vh);
    assert(anchor2.idx === anchor.idx &&
           Math.abs(anchor2.fraction - anchor.fraction) < 0.02,
      'zoom anchor drifted: ' + JSON.stringify([anchor, anchor2]));
    // End rule: only at the very bottom may scroll add a page.
    assert(!PG.atColumnEnd(layout, 0, vh), 'top is not the end');
    assert(!PG.atColumnEnd(layout, layout.total - vh - 50, vh),
      '50px above the end is not the end');
    assert(PG.atColumnEnd(layout, layout.total - vh, vh), 'bottom is the end');
    assert(PG.scrollTopForPage(layout, 2, 8) === layout.offsets[2] - 8,
      'jump scrolls to page top');
    return 'pen maps per page, centre indicator, anchored zoom, end-only add';
  });

  check('continuous scroll: single scrolls, spread flips, end adds (wiring)', () => {
    const app = readRepo('renderer/app.js');
    const html = readRepo('renderer/index.html');
    const css = readRepo('renderer/styles.css');
    assert(html.includes('id="page-column"'), 'page column missing from stage');
    assert(css.includes('.page-column{') && css.includes('.column-sheet{') &&
           css.includes('#stage.continuous .scratch-panel'),
      'column CSS missing');
    for (const frag of ['function mountColumnWindow', 'function onStageScroll',
        'function scrollColumnToPage', 'columnLayout(heights, state.zoom)',
        'pageAtOffset(column.layout, centreY)',
        'visibleRange(column.layout', 'state.pageHistories',
        'seedPageHistory(page, sh.key)',
        'state.dirtyPages', 'function addPageAtColumnEnd',
        'atColumnEnd(', 'createColumnEndGate()', 'columnEndGate.feed(']) {
      assert(app.includes(frag), 'continuous wiring missing: ' + frag);
    }
    // Single view navigation scrolls, never flips; spread flips.
    assert(app.includes('if (!state.spread) { await selectPage(idx); return; }'),
      'flipTo must scroll in single view');
    assert(app.includes('buildFlipLeaf') && app.includes('animateFlip(built, plan, 0, 1'),
      'spread flip animation must remain');
    assert(app.includes('if (wheelBusy || !state.currentNb || !state.spread) return;'),
      'wheelTurn must be spread-only');
    // Corner folds hidden in single view, spread-only drag.
    assert(app.includes('if (!state.currentNb || !state.spread)') &&
           app.includes('if (!state.spread) return; // single view scrolls; no fold'),
      'corner folds must be spread-only');
    // Native scroll in single view: wheel handler returns without
    // preventDefault on the column path (end-add aside).
    const wheel = app.slice(app.indexOf("$('stage').addEventListener('wheel'"),
      app.indexOf('wireTextFormat();'));
    const singleBranch = wheel.slice(wheel.indexOf('if (!state.spread)'),
      wheel.indexOf('const maxScroll'));
    assert(singleBranch.includes('addPageAtColumnEnd()') &&
           !singleBranch.includes('preventDefault'),
      'single-view wheel must scroll natively, add only at the end');
    return 'column mounted/scrolled natively; spread flip + end-add intact';
  });

  check('continuous scroll: end gate — flick tail adds none, rested push adds one', () => {
    const PG = require(path.join(repoRoot, 'renderer', 'page-geometry.js'));
    assert(PG.END_ADD_QUIET_MS === 900 && PG.END_ADD_THRESHOLD === 200 &&
           PG.END_ADD_ACCUM_GAP_MS >= 900, 'gate constants');
    // Flick: approach events, then a long-lived momentum tail at
    // the end (15-95px/frame for 3s, far over 200px total).
    let gate = PG.createColumnEndGate();
    let t = 0, adds = 0;
    for (let i = 0; i < 20; i++) { if (gate.feed(60, 0, t, false)) adds++; t += 16; }
    for (let i = 0; i < 188; i++) {
      if (gate.feed(15 + (i * 37) % 81, 0, t, true)) adds++;
      t += 16;
    }
    assert(adds === 0, 'momentum tail added ' + adds + ' page(s)');
    // Tail dies, user rests past the quiet period, then pushes:
    // exactly one add, and the push's own tail adds no second.
    t += PG.END_ADD_QUIET_MS + 100;
    for (let i = 0; i < 90; i++) {
      if (gate.feed(50, 0, t, true)) adds++;
      t += 16;
    }
    assert(adds === 1, 'rested deliberate push added ' + adds + ', want 1');
    // Spaced mouse notches after rest: 120px, 550ms apart, count.
    gate = PG.createColumnEndGate();
    t = 10000;
    gate.notePosition(t, true);
    t += PG.END_ADD_QUIET_MS + 100;
    assert(gate.feed(120, 0, t, true) === false, 'first notch alone must not add');
    t += 550;
    assert(gate.feed(120, 0, t, true) === true, 'second spaced notch must add');
    // Notches without a preceding quiet period (arriving at the
    // end) never arm, however many arrive.
    gate = PG.createColumnEndGate();
    t = 0; adds = 0;
    if (gate.feed(120, 0, t, false)) adds++;
    for (let i = 0; i < 6; i++) { t += 550; if (gate.feed(120, 0, t, true)) adds++; }
    assert(adds === 0, 'unrested notches added ' + adds);
    // Tail with no approach events (jumped to the end, tail
    // frames start at once) still adds none.
    gate = PG.createColumnEndGate();
    t = 30000; adds = 0;
    gate.notePosition(t, true);
    for (let i = 0; i < 120; i++) {
      if (gate.feed(15 + (i * 53) % 81, 0, t, true)) adds++;
      t += 16;
    }
    assert(adds === 0, 'immediate tail added ' + adds);
    // Scrolling up / leaving the end resets a partial gesture.
    gate = PG.createColumnEndGate();
    t = 50000;
    gate.notePosition(t, true);
    t += PG.END_ADD_QUIET_MS + 100;
    gate.feed(150, 0, t, true); t += 100;
    gate.feed(-40, 0, t, true); t += 100;
    assert(gate.feed(150, 0, t, true) === false,
      'partial gesture survived a scroll-up reset');
    // Stale partial gesture expires instead of banking forever.
    gate = PG.createColumnEndGate();
    t = 90000;
    gate.notePosition(t, true);
    t += PG.END_ADD_QUIET_MS + 100;
    gate.feed(150, 0, t, true);
    t += PG.END_ADD_ACCUM_GAP_MS + 500;
    assert(gate.feed(150, 0, t, true) === false,
      'stale partial gesture banked across a long pause');
    t += 300;
    assert(gate.feed(80, 0, t, true) === true,
      'fresh accumulation after expiry must still add');
    return 'tail 0, rested push exactly 1, spaced notches count';
  });

  check('continuous scroll: legacy PDF sheet non-interactive until geometry resolves', () => {
    const app = readRepo('renderer/app.js');
    const mount = app.slice(app.indexOf('function mountColumnSheet'),
      app.indexOf('function unmountColumnSheet'));
    assert(mount.includes('isLegacyPdfPage(page)'), 'legacy branch missing');
    assert(mount.indexOf('sh.pending = true') <
           mount.indexOf('ensurePdfGeometry(page).then(finishMount'),
      'sheet must be pending before geometry resolves');
    assert(mount.includes("sh.scaler.classList.add('hidden')") &&
           mount.includes("sh.draw.style.pointerEvents = 'none'"),
      'pending sheet must be hidden and non-interactive');
    // loadStrokes happens only inside finishMount (after geometry),
    // never in a late callback that could discard interim edits.
    assert((mount.match(/\.loadStrokes\(/g) || []).length === 2,
      'expected loadStrokes in finishMount + pending engine clear only');
    assert(mount.indexOf('const finishMount') < mount.indexOf('sh.engine.loadStrokes(page.strokes'),
      'page strokes must load inside finishMount');
    assert(!mount.includes('hBefore'), 'old late-reload path still present');
    // Pending sheets: layout must not unhide them, sync/unmount
    // must not write their cleared engine over the page.
    assert(app.includes('if (sh.idx < 0 || sh.pending)'),
      'layoutColumn must keep pending sheets hidden');
    assert(app.includes('if (sheet && sheet.pending) return;'),
      'syncVisibleIntoPages must skip pending sheets');
    const unmount = app.slice(app.indexOf('function unmountColumnSheet'),
      app.indexOf('function unmountAllColumn'));
    assert(unmount.includes('if (sh.pending)') &&
           unmount.indexOf('if (sh.pending)') < unmount.indexOf('page.strokes ='),
      'unmount must not sync a pending sheet');
    return 'legacy sheet hidden until migration, no edit-loss reload';
  });

  check('spread: next/prev navigation stops at first/last spread', () => {
    assert(SpreadView.nextSpreadStart(0, 5) === 2, 'next from first');
    assert(SpreadView.nextSpreadStart(3, 5) === 4, 'next into odd last spread');
    assert(SpreadView.nextSpreadStart(4, 5) === null, 'no spread after the last');
    assert(SpreadView.prevSpreadStart(4, 5) === 2, 'prev from odd last');
    assert(SpreadView.prevSpreadStart(1, 5) === null, 'no spread before the first');
    assert(SpreadView.nextSpreadStart(0, 1) === null &&
      SpreadView.prevSpreadStart(0, 1) === null, 'single page: nowhere to flip');
    assert(SpreadView.clampIdx(99, 5) === 4 && SpreadView.clampIdx(-3, 5) === 0,
      'clampIdx bounds');
    assert(SpreadView.spreadIndex(4, 5) === 2, 'spreadIndex of last spread');
    return 'next/prev walk whole spreads and stop cleanly at both ends';
  });

  check('scratch+sidebar+spread: UI wiring present', () => {
    const html = readRepo('renderer/index.html');
    const appJs = readRepo('renderer/app.js');
    const css = readRepo('renderer/styles.css');
    // Scratch paper sits in the Sticker/Paper/Zoom box/History group.
    const group = html.slice(html.indexOf('id="btn-sticker"'),
      html.indexOf('id="tool-zoom-out"'));
    for (const id of ['btn-sticker', 'btn-page-template', 'btn-zoombox',
      'btn-versions', 'btn-scratch']) {
      assert(group.includes(`id="${id}"`), `${id} missing from the toolbar group`);
    }
    assert(group.indexOf('btn-scratch') > group.indexOf('btn-versions'),
      'Scratch paper should sit next to History');
    assert(html.includes('Scratch paper') && html.includes('id="scratch-panel"') &&
      html.includes('id="scratch-canvas"') && html.includes('id="btn-scratch-clear"') &&
      html.includes('id="btn-scratch-close"') && html.includes('not saved'),
      'scratch panel/canvas/clear/close missing');
    assert(html.includes('id="btn-toggle-sidebar"') && html.includes('id="page-strip"') &&
      html.includes('id="btn-spread"') && html.includes('id="page-wrap-r"') &&
      html.includes('id="draw-canvas-r"') && html.includes('id="overlay-r"') &&
      html.includes('id="spread-end"'), 'sidebar/spread DOM missing');
    assert(html.includes('<script src="spread.js"></script>'), 'spread.js not loaded');
    for (const fn of ['wireScratch', 'setScratch', 'drawScratch', 'setSidebar',
      'setSpread', 'navPage', 'visiblePages', 'activeEngine']) {
      assert(appJs.includes(`function ${fn}`), `${fn} missing from app.js`);
    }
    assert(appJs.includes("sessionSet('macnotes-pages-sidebar'") &&
      appJs.includes("sessionGet('macnotes-pages-sidebar')"),
      'sidebar state must persist per session');
    assert(appJs.includes("e.key === '\\\\'"), 'Cmd+\\ sidebar shortcut missing');
    assert(css.includes('.scratch-panel{') && css.includes('#stage.spread #page-wrap-r{'),
      'scratch/spread CSS missing');
    return 'toolbar item, panel, toggles, right sheet, session state, shortcut';
  });

  check('scratch: strokes are session-only, never saved to the notebook', () => {
    const appJs = readRepo('renderer/app.js');
    const start = appJs.indexOf('/* ---------------- scratch paper');
    const end = appJs.indexOf('/* ---------------- page strip', start);
    assert(start > 0 && end > start, 'scratch section not found');
    const section = appJs.slice(start, end);
    assert(!section.includes('Store.'), 'scratch code must not touch the Store');
    assert(!section.includes('markDirty'), 'scratch drawing must not dirty the page');
    assert(section.includes('state.scratch.strokes'), 'scratch strokes live in state only');
    assert(section.includes('eraseFromStrokes'), 'scratch eraser reuses the area eraser');
    return 'no Store/markDirty in the scratch section; eraser shared with pages';
  });
}

// ------------------------------------------- (m) 0.6.0 integration glue
// Settings shortcuts shape (renderer array vs storage object bug) and
// cross-branch wiring that only exists after the 0.6.0 merge: spread
// engines + pen settings, scratch/zoombox pressure, room zones for
// vinyl + flashcards + pen cup coexisting, AI tabs + providers.
function integrationChecks() {
  const storage = require(path.join(repoRoot, 'main', 'storage.js'));

  check('settings: shortcuts array saved by the UI round-trips', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'macnotes-qa-shortcuts-'));
    try {
      assert(Array.isArray(storage.getSettings(tmp).shortcuts),
        'fresh shortcuts must be an array (renderer shape)');
      const slots = [{ key: 'ctrl+z', action: 'undo' }, { key: 'ctrl+shift+z', action: 'redo' }];
      const saved = storage.saveSettings(tmp, { autoBackup: true, shortcuts: slots });
      assert(JSON.stringify(saved.shortcuts) === JSON.stringify(slots),
        'saveSettings must keep the array: ' + JSON.stringify(saved.shortcuts));
      assert(JSON.stringify(storage.getSettings(tmp).shortcuts) === JSON.stringify(slots),
        'shortcuts must survive reload (getSettings must not drop arrays)');
      // a later unrelated patch preserves them
      storage.saveSettings(tmp, { autoBackup: false });
      assert(storage.getSettings(tmp).shortcuts.length === 2, 'unrelated patch lost shortcuts');
      return 'array save -> reload -> unrelated patch all preserve slots';
    } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
  });

  check('settings: legacy/junk shortcuts sanitized, bad type refused', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'macnotes-qa-shortcuts2-'));
    try {
      fs.writeFileSync(path.join(tmp, 'settings.json'),
        JSON.stringify({ shortcuts: { 'ctrl+z': 'undo', '': 'redo', junk: 42 } }));
      const migrated = storage.getSettings(tmp).shortcuts;
      assert(JSON.stringify(migrated) === JSON.stringify([{ key: 'ctrl+z', action: 'undo' }]),
        'legacy object form must migrate: ' + JSON.stringify(migrated));
      const saved = storage.saveSettings(tmp, { shortcuts: [
        { key: ' a ', action: 'pen' }, { key: '', action: 'pen' }, null, 'x',
        { key: 'b' }, { key: 'c', action: 'eraser', extra: 1 }] });
      assert(JSON.stringify(saved.shortcuts) === JSON.stringify(
        [{ key: 'a', action: 'pen' }, { key: 'c', action: 'eraser' }]),
        'junk entries must be dropped: ' + JSON.stringify(saved.shortcuts));
      let threw = false;
      try { storage.saveSettings(tmp, { shortcuts: 'ctrl+z' }); } catch (e) { threw = true; }
      assert(threw, 'non-object shortcuts must throw');
      return 'legacy object migrated; junk dropped; string refused';
    } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
  });

  check('settings: Deco combo capture waits for a real key', () => {
    const appJs = readRepo('renderer/app.js');
    assert(appJs.includes('function comboOf') &&
      appJs.includes('function canonicalCombo') &&
      appJs.includes('isModifierEvent(e)'),
      'combo helpers missing');
    assert(appJs.includes('keep holding, press a key'),
      'capture must keep listening through modifier keydowns ' +
      '(old capture saved just "Shift")');
    assert(appJs.includes("canonicalCombo(s.key) === combo"),
      'apply must canonicalise saved combos before matching');
    assert(!/slot\.key = e\.key === 'Escape' \? '' : comboOf\(e\);/.test(appJs),
      'old first-keydown capture still present');
    return 'modifier-first capture, e.code naming, canonical matching';
  });

  check('integration: spread engines, scratch/zoombox honour pen settings', () => {
    const appJs = readRepo('renderer/app.js');
    assert((appJs.match(/penSettings: currentPenSettings\(\)/g) || []).length >= 2,
      'both spread engines must be created with pen settings');
    assert(appJs.includes('allEngines().forEach((eng) => eng.setPenSettings(settings))'),
      'pen-settings change must apply to spread + column engines');
    const scratch = appJs.slice(appJs.indexOf('/* ---------------- scratch paper'),
      appJs.indexOf('/* ---------------- page strip'));
    assert(scratch.includes('adjustPressure') && scratch.includes('stabilizePoint'),
      'scratch pen must use the pressure curve + stabilization');
    const zoom = appJs.slice(appJs.indexOf('/* ---------------- zoom box'),
      appJs.indexOf('/* ---------------- toolbar'));
    assert(zoom.includes('adjustPressure') && zoom.includes('stabilizePoint'),
      'zoombox pen must use the pressure curve + stabilization');
    return 'engine+engineR, scratch, zoombox all pen-aware';
  });

  check('integration: room zones + AI tools/providers coexist', () => {
    const pixel = readRepo('renderer/pixel-home.js');
    for (const id of ['vinyl', 'flashcards', 'pen-settings', 'calendar', 'reminds', 'coffee', 'exam-badge']) {
      assert(pixel.includes("id: '" + id + "'"), 'room zone missing: ' + id);
    }
    assert((pixel.match(/id: 'reminds'/g) || []).length === 1, 'duplicate reminds zone');
    const html = readRepo('renderer/index.html');
    assert(html.includes('music.js') && html.includes('pen-settings.js') &&
      html.includes('spread.js'), 'index.html must load music + pen-settings + spread');
    assert(!html.includes('room-hint') && !html.includes('Click a spine to open it'),
      'bottom hint bar must stay removed (owner request, 0.6.0)');
    assert(!readRepo('renderer/styles.css').includes('.room-hint'),
      'room-hint CSS must stay removed');
    const ai = readRepo('renderer/ai.js');
    assert(ai.includes('openFlashcardLibrary'), 'flashcard library missing from ai.js');
    assert(!ai.includes('data-ai-tab') && ai.includes('ai-tools'),
      'AI tools panel must be de-duplicated (1.5): one tool row, no tabs');
    assert(ai.includes('Current model') && ai.includes('ai-banner-model'),
      'AI provider/model display missing');
    assert(ai.includes('configured = true') && ai.includes('configured = false'),
      'AI dialog configured flag (tab actions) missing');
    return 'vinyl/flashcards/pen zones; AI tools + providers + library in ai.js';
  });
}

// ------------------------------------------------- (l) extras: Drive,
// presentation, handwriting search, custom paper. Drive network is
// fully mocked; the only real HTTP is the OAuth loopback callback on
// 127.0.0.1, driven exactly like the system browser would.
function driveMockResponse({ status = 200, json = null, headers = {}, bytes = null } = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: mockHeaders(headers),
    json: async () => json,
    arrayBuffer: async () => (bytes
      ? bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
      : new ArrayBuffer(0)),
  };
}

async function extrasChecks() {
  const storage = require(path.join(repoRoot, 'main', 'storage.js'));
  const Drive = require(path.join(repoRoot, 'main', 'drive.js'));

  // ---- handwriting search ----
  check('search: recognized handwriting (aiText) found with page + context', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'macnotes-qa-search-'));
    try {
      const bc = storage.createBookcase(tmp, 'Study');
      const nb = storage.createNotebook(tmp, bc.id, 'DSA');
      const got = storage.getNotebook(tmp, bc.id, nb.id);
      const page = got.pages[0];
      page.texts = [{ id: 't1', x: 1, y: 1, text: 'typed note about sorting' }];
      page.aiText = 'Today we covered ' + 'recursion and '.repeat(12) +
        'the QUICKSORT partition step in detail, then heaps.';
      storage.savePage(tmp, bc.id, nb.id, page);
      const hits = storage.searchLibrary(tmp, 'quicksort');
      assert(hits.length === 1 && hits[0].match === 'handwriting',
        'expected one handwriting hit: ' + JSON.stringify(hits));
      assert(hits[0].pageId === page.id && hits[0].pageNumber === 1 &&
        hits[0].nbTitle === 'DSA' && hits[0].bcTitle === 'Study',
        'hit does not jump to the page: ' + JSON.stringify(hits[0]));
      assert(/QUICKSORT/.test(hits[0].snippet) && hits[0].snippet.length <= 124 &&
        hits[0].snippet.startsWith('…'), 'snippet lacks context: ' + hits[0].snippet);
      const typed = storage.searchLibrary(tmp, 'sorting');
      assert(typed.some((h) => h.match === 'text' && h.pageNumber === 1),
        'text-box search regressed: ' + JSON.stringify(typed));
      return 'aiText hit labelled handwriting, page 1, centred snippet; text search intact';
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  check('search: locked notebook handwriting never leaks', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'macnotes-qa-search-'));
    try {
      const bc = storage.createBookcase(tmp, 'Private');
      const nb = storage.createNotebook(tmp, bc.id, 'Diary');
      const page = storage.getNotebook(tmp, bc.id, nb.id).pages[0];
      page.aiText = 'secretword in handwriting';
      storage.savePage(tmp, bc.id, nb.id, page);
      storage.setNotebookPassword(tmp, bc.id, nb.id, 'hunter2');
      storage.lockNotebook(tmp, bc.id, nb.id);
      const hits = storage.searchLibrary(tmp, 'secretword');
      assert(hits.length === 0, 'locked aiText leaked: ' + JSON.stringify(hits));
      return 'locked notebook contributes no page content to search';
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  check('search: no-diacritics query finds Vietnamese handwriting', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'macnotes-qa-search-'));
    try {
      const bc = storage.createBookcase(tmp, 'Study');
      const nb = storage.createNotebook(tmp, bc.id, 'DSA');
      const page = storage.getNotebook(tmp, bc.id, nb.id).pages[0];
      page.aiText = 'Cấu trúc dữ liệu: ' +
        'đệ quy và cây nhị phân, '.repeat(8) + 'hàng đợi ưu tiên.';
      storage.savePage(tmp, bc.id, nb.id, page);
      for (const q of ['de quy', 'cau truc', 'hang doi', 'ĐỆ QUY']) {
        const hits = storage.searchLibrary(tmp, q);
        assert(hits.some((h) => h.match === 'handwriting' && h.pageNumber === 1),
          'query ' + q + ' missed handwriting: ' + JSON.stringify(hits));
      }
      const hit = storage.searchLibrary(tmp, 'hang doi')
        .find((h) => h.match === 'handwriting');
      assert(/hàng đợi/.test(hit.snippet),
        'snippet not centred on the folded hit: ' + hit.snippet);
      return 'de quy/cau truc/hang doi find đệ quy/cấu trúc/hàng đợi, snippet centred';
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  // ---- custom paper ----
  check('custom paper: save/list/update/delete + validation', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'macnotes-qa-paper-'));
    try {
      const saved = storage.saveCustomPaper(tmp, {
        name: '  Pink lines ', bg: '#fff7fa', style: 'line', spacing: 500,
        lineColor: '#d696af', marginLeft: 64, marginRight: -5,
        marginTop: 48, marginBottom: 40,
      });
      assert(saved.id && saved.name === 'Pink lines', 'name not trimmed: ' + JSON.stringify(saved));
      assert(saved.spacing === 80 && saved.marginRight === 0,
        'spacing/margins not clamped: ' + JSON.stringify(saved));
      assert(storage.listCustomPapers(tmp).length === 1, 'saved paper not listed');
      const updated = storage.saveCustomPaper(tmp, { ...saved, style: 'dot', spacing: 28 });
      assert(updated.style === 'dot' && storage.listCustomPapers(tmp).length === 1,
        'update duplicated the paper');
      for (const bad of [{ bg: 'pink' }, { style: 'zigzag' }, { lineColor: '#12' }, null]) {
        let threw = null;
        try { storage.saveCustomPaper(tmp, bad); } catch (err) { threw = err; }
        assert(threw, 'accepted bad custom paper: ' + JSON.stringify(bad));
      }
      storage.deleteCustomPaper(tmp, saved.id);
      assert(storage.listCustomPapers(tmp).length === 0, 'delete did not remove');
      return 'CRUD round-trip, clamps applied, bad colours/styles rejected';
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  check('custom paper: notebook + page snapshots survive template deletion', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'macnotes-qa-paper-'));
    try {
      const spec = storage.saveCustomPaper(tmp, {
        name: 'Mint grid', bg: '#f2fbf6', style: 'grid', spacing: 26,
        lineColor: '#7fb69e', marginLeft: 36, marginRight: 36,
        marginTop: 36, marginBottom: 36,
      });
      const bc = storage.createBookcase(tmp, 'Study');
      const nb = storage.createNotebook(tmp, bc.id, 'Bio', {
        paper: { template: 'custom', pattern: null, custom: spec },
      });
      let got = storage.getNotebook(tmp, bc.id, nb.id);
      assert(got.meta.paper.template === 'custom' &&
        got.meta.paper.custom.name === 'Mint grid',
        'notebook paper snapshot lost: ' + JSON.stringify(got.meta.paper));
      assert(got.pages[0].template === 'custom' &&
        got.pages[0].paperCustom && got.pages[0].paperCustom.bg === '#f2fbf6',
        'seed page has no custom snapshot: ' + JSON.stringify(got.pages[0]));
      const page2 = storage.addPage(tmp, bc.id, nb.id, 'blank', null);
      assert(page2.template === 'custom' && page2.paperCustom.name === 'Mint grid',
        'new page did not inherit custom paper');
      storage.setPageTemplate(tmp, bc.id, nb.id, page2.id, 'line');
      got = storage.getNotebook(tmp, bc.id, nb.id);
      const back = got.pages.find((x) => x.id === page2.id);
      assert(back.template === 'line' && back.paperCustom === null,
        'switching back to a built-in kept a stale snapshot');
      storage.deleteCustomPaper(tmp, spec.id);
      got = storage.getNotebook(tmp, bc.id, nb.id);
      assert(got.meta.paper.custom.name === 'Mint grid' &&
        got.pages[0].paperCustom.name === 'Mint grid',
        'deleting the template broke pages using it');
      // Built-in planner templates are valid notebook paper too.
      const nb2 = storage.createNotebook(tmp, bc.id, 'Planner', {
        paper: { template: 'cornell', pattern: null },
      });
      assert(storage.getNotebook(tmp, bc.id, nb2.id).meta.paper.template === 'cornell',
        'cornell notebook paper rejected');
      return 'snapshots embedded; deletion safe; cornell notebook paper ok';
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  check('custom paper: renderer normalize + draw + preview (vm)', () => {
    const src = fs.readFileSync(path.join(repoRoot, 'renderer', 'paper.js'), 'utf8');
    const sandbox = { window: {}, console };
    sandbox.window.window = sandbox.window;
    vm.createContext(sandbox);
    vm.runInContext(src, sandbox, { filename: 'renderer/paper.js' });
    const Paper = sandbox.window.Paper;
    const spec = {
      id: 'x', name: 'Dots', bg: '#fff7fa', style: 'dot', spacing: 30,
      lineColor: '#c65d7b', marginLeft: 50, marginRight: 40,
      marginTop: 40, marginBottom: 40,
    };
    const norm = Paper.normalize({ template: 'custom', pattern: 'stars', custom: spec });
    assert(norm.template === 'custom' && norm.custom.bg === '#fff7fa' &&
      norm.pattern === 'stars', 'normalize dropped custom: ' + JSON.stringify(norm));
    assert(Paper.normalize({ template: 'custom', custom: null }).template === 'grid',
      'custom without spec should fall back to grid');
    const calls = { fillRect: [], arc: 0, scale: [] };
    const ctx = {
      save() {}, restore() {}, beginPath() {}, moveTo() {}, lineTo() {},
      stroke() {}, fill() {}, closePath() {}, bezierCurveTo() {},
      quadraticCurveTo() {}, fillText() {},
      fillRect(x, y, w, h) { calls.fillRect.push([this.fillStyle, x, y, w, h]); },
      arc() { calls.arc += 1; },
      scale(x, y) { calls.scale.push([x, y]); },
    };
    Paper.draw(ctx, 794, 1123, { template: 'custom', pattern: null, custom: spec });
    assert(calls.fillRect.some((c) => c[0] === '#fff7fa' && c[3] === 794 && c[4] === 1123),
      'custom background not painted: ' + JSON.stringify(calls.fillRect));
    assert(calls.arc > 100, 'dot ruling not painted, arcs=' + calls.arc);
    Paper.drawPreview(ctx, 296, 416, { template: 'custom', pattern: null, custom: spec });
    assert(calls.scale.length === 1, 'preview did not scale from A4');
    return 'normalize/draw/preview handle custom paper; junk falls back';
  });

  // ---- Drive config / status ----
  check('drive: config + status hide the secret, files are 0600', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'macnotes-qa-drive-'));
    try {
      let status = Drive.getDriveStatus(tmp);
      assert(status.configured === false && status.connected === false, 'fresh status wrong');
      status = Drive.setDriveConfig(tmp, {
        clientId: ' abc.apps.googleusercontent.com ',
        clientSecret: 'GOCSPX-TESTSECRET',
        folderName: 'MacNotes Backups',
        autoBackup: true,
      });
      assert(status.configured && status.hasClientSecret &&
        status.clientId === 'abc.apps.googleusercontent.com' && status.autoBackup,
        'status wrong: ' + JSON.stringify(status));
      assert(!JSON.stringify(status).includes('GOCSPX-TESTSECRET'),
        'client secret leaked into status');
      // Empty secret on re-save keeps the saved one (renderer never sees it).
      status = Drive.setDriveConfig(tmp, { clientId: 'abc.apps.googleusercontent.com', clientSecret: '' });
      assert(status.hasClientSecret, 'empty secret wiped the saved secret');
      if (process.platform !== 'win32') {
        const mode = fs.statSync(path.join(tmp, 'drive-config.json')).mode & 0o777;
        assert(mode === 0o600, 'drive-config.json mode = ' + mode.toString(8) + ', want 600');
      }
      let threw = null;
      try { Drive.setDriveConfig(tmp, { folderName: 'a/b' }); } catch (err) { threw = err; }
      assert(threw && threw.code === 'bad-config', 'slash folder name accepted');
      return 'configured without exposing secret; keep-on-empty; 0600';
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  check('drive: auth URL carries drive.file scope, state and PKCE', () => {
    const url = new URL(Drive.buildAuthUrl({
      clientId: 'cid', redirectUri: 'http://127.0.0.1:9999/oauth2callback',
      state: 'STATE', codeChallenge: 'CHALLENGE',
    }));
    assert(url.origin + url.pathname === 'https://accounts.google.com/o/oauth2/v2/auth', url.href);
    assert(url.searchParams.get('scope').includes('auth/drive.file'), 'scope missing drive.file');
    assert(!url.searchParams.get('scope').includes('auth/drive '), 'scope broader than drive.file');
    assert(url.searchParams.get('state') === 'STATE' &&
      url.searchParams.get('code_challenge') === 'CHALLENGE' &&
      url.searchParams.get('code_challenge_method') === 'S256' &&
      url.searchParams.get('access_type') === 'offline' &&
      url.searchParams.get('prompt') === 'consent', 'auth params incomplete');
    return 'least-privilege scope + PKCE + offline refresh token';
  });

  await check('drive: OAuth loopback connect stores tokens 0600 (mocked Google)', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'macnotes-qa-drive-'));
    try {
      Drive.setDriveConfig(tmp, {
        clientId: 'cid.apps.googleusercontent.com', clientSecret: 'GOCSPX-TESTSECRET',
      });
      const tokenForms = [];
      const fetchImpl = async (url, opts) => {
        if (url === 'https://oauth2.googleapis.com/token') {
          tokenForms.push(new URLSearchParams(opts.body));
          return driveMockResponse({
            json: {
              access_token: 'ACCESS1', refresh_token: 'REFRESH1',
              expires_in: 3600, scope: 'drive.file',
            },
          });
        }
        if (url.includes('userinfo')) {
          assert(opts.headers.Authorization === 'Bearer ACCESS1', 'userinfo auth missing');
          return driveMockResponse({ json: { email: 'owner@example.com' } });
        }
        throw new Error('unexpected fetch: ' + url);
      };
      const status = await Drive.connectDrive(tmp, {
        fetchImpl,
        openExternal: async (authUrl) => {
          const u = new URL(authUrl);
          const redirect = u.searchParams.get('redirect_uri');
          const state = u.searchParams.get('state');
          assert(/^http:\/\/127\.0\.0\.1:\d+\/oauth2callback$/.test(redirect),
            'redirect is not loopback: ' + redirect);
          const res = await fetch(redirect + '?code=AUTHCODE&state=' +
            encodeURIComponent(state));
          assert(res.ok && (await res.text()).includes('Connected'),
            'callback page did not confirm');
        },
      });
      assert(status.connected && status.accountEmail === 'owner@example.com',
        'not connected: ' + JSON.stringify(status));
      assert(!JSON.stringify(status).includes('ACCESS1') &&
        !JSON.stringify(status).includes('REFRESH1'), 'tokens leaked into status');
      const form = tokenForms[0];
      assert(form.get('code') === 'AUTHCODE' &&
        form.get('grant_type') === 'authorization_code' &&
        form.get('code_verifier') && form.get('client_secret') === 'GOCSPX-TESTSECRET',
        'token exchange form wrong');
      if (process.platform !== 'win32') {
        const mode = fs.statSync(path.join(tmp, 'drive-tokens.json')).mode & 0o777;
        assert(mode === 0o600, 'drive-tokens.json mode = ' + mode.toString(8) + ', want 600');
      }
      return 'browser consent -> loopback -> tokens saved, email labelled';
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  await check('drive: connect rejects a forged state and a denied consent', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'macnotes-qa-drive-'));
    try {
      Drive.setDriveConfig(tmp, { clientId: 'cid', clientSecret: 'secret' });
      const attempt = (query) => Drive.connectDrive(tmp, {
        fetchImpl: async () => { throw new Error('token endpoint must not be called'); },
        openExternal: async (authUrl) => {
          const redirect = new URL(authUrl).searchParams.get('redirect_uri');
          await fetch(redirect + query);
        },
      });
      let err = null;
      try { await attempt('?code=X&state=FORGED'); } catch (e) { err = e; }
      assert(err && err.code === 'bad-state', 'forged state accepted: ' + err);
      err = null;
      try { await attempt('?error=access_denied&state=whatever'); } catch (e) { err = e; }
      assert(err && err.code === 'consent-denied', 'denied consent mishandled: ' + err);
      assert(!fs.existsSync(path.join(tmp, 'drive-tokens.json')), 'tokens written on failure');
      return 'state checked before exchange; denial is a clear error';
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  // Helper: a connected tmp library.
  const connectedTmp = () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'macnotes-qa-drive-'));
    Drive.setDriveConfig(tmp, {
      clientId: 'cid', clientSecret: 'GOCSPX-TESTSECRET', autoBackup: true,
    });
    fs.writeFileSync(path.join(tmp, 'drive-tokens.json'), JSON.stringify({
      accessToken: 'ACCESS1', refreshToken: 'REFRESH1',
      expiresAt: Date.now() + 3600 * 1000, accountEmail: 'owner@example.com',
    }), { mode: 0o600 });
    return tmp;
  };

  await check('drive: backup creates folder + resumable upload (mocked)', async () => {
    const tmp = connectedTmp();
    try {
      const calls = [];
      const fetchImpl = async (url, opts) => {
        calls.push({ url, method: (opts && opts.method) || 'GET', opts });
        assert(!url.includes('GOCSPX'), 'secret in URL');
        if (url.includes('/drive/v3/files?q=')) {
          return driveMockResponse({ json: { files: [] } }); // folder missing
        }
        if (url.endsWith('/drive/v3/files?fields=id,name')) {
          const body = JSON.parse(opts.body);
          assert(body.name === 'MacNotes Backups' &&
            body.mimeType === 'application/vnd.google-apps.folder', 'folder create body wrong');
          assert(opts.headers.Authorization === 'Bearer ACCESS1', 'auth missing');
          return driveMockResponse({ json: { id: 'FOLDER1', name: body.name } });
        }
        if (url.includes('uploadType=resumable')) {
          const body = JSON.parse(opts.body);
          assert(/^macnotes-backup-\d{4}-\d{2}-\d{2}-\d{6}\.zip$/.test(body.name),
            'backup name wrong: ' + body.name);
          assert(body.parents[0] === 'FOLDER1', 'upload not into the folder');
          assert(opts.headers['X-Upload-Content-Length'] === '5', 'length header wrong');
          return driveMockResponse({ headers: { location: 'https://upload.example/session1' } });
        }
        if (url === 'https://upload.example/session1') {
          assert(Buffer.from(opts.body).toString() === 'ZIPBY', 'zip bytes not uploaded');
          return driveMockResponse({
            json: { id: 'FILE1', name: 'macnotes-backup-x.zip', size: '5', createdTime: '2026-12-13T00:00:00Z' },
          });
        }
        throw new Error('unexpected fetch: ' + url);
      };
      const result = await Drive.backupNow(tmp, {
        fetchImpl, createZip: async () => Buffer.from('ZIPBY'),
      });
      assert(result.id === 'FILE1' && result.folderName === 'MacNotes Backups',
        'upload result wrong: ' + JSON.stringify(result));
      const status = Drive.getDriveStatus(tmp);
      assert(status.lastBackupAt && status.lastError === null, 'last backup not recorded');
      assert(calls.length === 4, 'expected find+create+session+put, got ' + calls.length);
      return 'folder auto-created, resumable session, bytes PUT, status recorded';
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  await check('drive: real backup zip excludes Drive credentials', async () => {
    const tmp = connectedTmp();
    try {
      const bc = storage.createBookcase(tmp, 'Study');
      storage.createNotebook(tmp, bc.id, 'DSA');
      storage.saveCustomPaper(tmp, { name: 'Pink', bg: '#fff7fa', style: 'line' });
      let uploaded = null;
      const fetchImpl = async (url, opts) => {
        if (url.includes('/drive/v3/files?q=')) {
          return driveMockResponse({ json: { files: [{ id: 'F1', name: 'MacNotes Backups' }] } });
        }
        if (url.includes('uploadType=resumable')) {
          return driveMockResponse({ headers: { location: 'https://upload.example/s' } });
        }
        uploaded = Buffer.from(opts.body);
        return driveMockResponse({ json: { id: 'F2', name: 'b.zip', size: String(uploaded.length) } });
      };
      await Drive.backupNow(tmp, { fetchImpl });
      const zipPath = path.join(tmp, 'check.zip');
      fs.writeFileSync(zipPath, uploaded);
      const listing = execFileSync('unzip', ['-l', zipPath], { encoding: 'utf8' });
      assert(listing.includes('bookcases/'), 'library missing from Drive backup');
      assert(listing.includes('custom-papers.json'), 'custom papers missing from backup');
      assert(!listing.includes('drive-config.json'), 'DRIVE CONFIG LEAKED INTO BACKUP');
      assert(!listing.includes('drive-tokens.json'), 'DRIVE TOKENS LEAKED INTO BACKUP');
      return 'uploaded zip has library + custom papers, no credentials';
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  await check('drive: expired access token refreshes; invalid_grant disconnects', async () => {
    const tmp = connectedTmp();
    try {
      const expire = () => {
        const f = path.join(tmp, 'drive-tokens.json');
        const t = JSON.parse(fs.readFileSync(f, 'utf8'));
        t.expiresAt = Date.now() - 1000;
        fs.writeFileSync(f, JSON.stringify(t));
      };
      expire();
      const token = await Drive.ensureAccessToken(tmp, async (url, opts) => {
        const form = new URLSearchParams(opts.body);
        assert(form.get('grant_type') === 'refresh_token' &&
          form.get('refresh_token') === 'REFRESH1', 'refresh form wrong');
        return driveMockResponse({ json: { access_token: 'ACCESS2', expires_in: 3600 } });
      });
      assert(token === 'ACCESS2', 'refresh did not return the new token');
      const saved = JSON.parse(fs.readFileSync(path.join(tmp, 'drive-tokens.json'), 'utf8'));
      assert(saved.accessToken === 'ACCESS2' && saved.refreshToken === 'REFRESH1',
        'refresh token not preserved');
      expire();
      let err = null;
      try {
        await Drive.ensureAccessToken(tmp, async () => driveMockResponse({
          status: 400, json: { error: 'invalid_grant' },
        }));
      } catch (e) { err = e; }
      assert(err && err.code === 'not-connected', 'invalid_grant mishandled: ' + err);
      assert(!fs.existsSync(path.join(tmp, 'drive-tokens.json')),
        'dead tokens kept after invalid_grant');
      return 'refresh persists + keeps refresh token; revoked grant clears tokens';
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  await check('drive: offline backup fails gracefully and records lastError', async () => {
    const tmp = connectedTmp();
    try {
      let err = null;
      try {
        await Drive.backupNow(tmp, {
          fetchImpl: async () => { throw new Error('getaddrinfo ENOTFOUND'); },
          createZip: async () => Buffer.from('x'),
        });
      } catch (e) { err = e; }
      assert(err && err.code === 'network' && /internet connection/.test(err.message),
        'offline error unclear: ' + err);
      assert(/internet connection/.test(Drive.getDriveStatus(tmp).lastError || ''),
        'lastError not recorded for Settings');
      return 'network error is friendly + visible in status, nothing crashes';
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  await check('drive: list + restore swaps library, keeps secrets + safety copy', async () => {
    const src = fs.mkdtempSync(path.join(os.tmpdir(), 'macnotes-qa-drive-src-'));
    const tmp = connectedTmp();
    try {
      const bc = storage.createBookcase(src, 'Restored Shelf');
      storage.createNotebook(src, bc.id, 'From Drive');
      const zipPath = path.join(src, 'backup.zip');
      storage.exportLibraryZip(src, zipPath);
      const zipBytes = fs.readFileSync(zipPath);

      const oldBc = storage.createBookcase(tmp, 'Old Shelf');
      storage.createNotebook(tmp, oldBc.id, 'Will Be Replaced');
      fs.writeFileSync(path.join(tmp, 'ai-config.json'), '{"geminiApiKey":"KEEPME"}');

      const fetchImpl = async (url) => {
        if (url.includes('/drive/v3/files?q=') && url.includes('in%20parents')) {
          return driveMockResponse({
            json: {
              files: [
                { id: 'FILE9', name: 'macnotes-backup-2026-12-13-010203.zip', size: String(zipBytes.length), createdTime: '2026-12-13T01:02:03Z' },
                { id: 'FILE8', name: 'notes.txt', size: '3', createdTime: '2026-12-12T00:00:00Z' },
              ],
            },
          });
        }
        if (url.includes('/drive/v3/files?q=')) {
          return driveMockResponse({ json: { files: [{ id: 'F1', name: 'MacNotes Backups' }] } });
        }
        if (url.includes('/files/FILE9?alt=media')) {
          return driveMockResponse({ bytes: zipBytes });
        }
        throw new Error('unexpected fetch: ' + url);
      };
      const list = await Drive.listBackups(tmp, { fetchImpl });
      assert(list.length === 1 && list[0].id === 'FILE9',
        'list should show zips only: ' + JSON.stringify(list));
      const result = await Drive.restoreBackup(tmp, 'FILE9', { fetchImpl });
      const shelves = storage.listBookcases(tmp).map((b) => b.title);
      assert(JSON.stringify(shelves) === JSON.stringify(['Restored Shelf']),
        'library not swapped: ' + shelves);
      assert(fs.readFileSync(path.join(tmp, 'ai-config.json'), 'utf8').includes('KEEPME'),
        'restore clobbered the AI key');
      assert(fs.existsSync(path.join(tmp, 'drive-tokens.json')),
        'restore clobbered Drive tokens');
      assert(/^before-restore-.*\.zip$/.test(result.safetyBackup) &&
        fs.existsSync(path.join(tmp, result.safetyBackup)),
        'safety copy missing: ' + result.safetyBackup);
      const nextZip = path.join(tmp, 'next.zip');
      storage.exportLibraryZip(tmp, nextZip);
      const listing = execFileSync('unzip', ['-l', nextZip], { encoding: 'utf8' });
      assert(!listing.includes('before-restore-'), 'safety copy nested into next backup');
      return 'restore swaps library only; secrets + safety copy preserved';
    } finally {
      fs.rmSync(src, { recursive: true, force: true });
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  check('drive: restore rejects zip-slip and non-MacNotes zips', () => {
    const tmp = connectedTmp();
    try {
      const mkZip = (entries) => {
        const zipPath = path.join(tmp, 'crafted.zip');
        const script = 'import zipfile,sys\n' +
          'z=zipfile.ZipFile(sys.argv[1],"w")\n' +
          'for name in sys.argv[2:]: z.writestr(name,"x")\n' +
          'z.close()\n';
        execFileSync('python3', ['-c', script, zipPath, ...entries]);
        return fs.readFileSync(zipPath);
      };
      let err = null;
      try {
        Drive.restoreFromZipBytes(tmp, mkZip(['bookcases/a/meta.json', '../evil.txt']));
      } catch (e) { err = e; }
      assert(err && err.code === 'bad-zip', 'zip-slip accepted: ' + err);
      assert(!fs.existsSync(path.join(path.dirname(tmp), 'evil.txt')), 'evil.txt escaped');
      err = null;
      try {
        Drive.restoreFromZipBytes(tmp, mkZip(['random/file.txt']));
      } catch (e) { err = e; }
      assert(err && err.code === 'bad-zip' && /does not look like/.test(err.message),
        'non-MacNotes zip accepted: ' + err);
      err = null;
      try {
        Drive.restoreFromZipBytes(tmp, Buffer.from('not a zip at all'));
      } catch (e) { err = e; }
      assert(err && err.code === 'bad-zip', 'garbage accepted: ' + err);
      return 'traversal, foreign and corrupt zips all refused before touching the library';
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  check('drive: debounce collapses changes; watcher filter stops loops', () => {
    let scheduled = null;
    const timers = {
      setTimeout: (fn, ms) => { scheduled = { fn, ms }; return { unref() {} }; },
      clearTimeout: () => { scheduled = null; },
    };
    let runs = 0;
    const debouncer = Drive.createDebouncer(() => { runs += 1; }, 45000, timers);
    debouncer.schedule();
    const first = scheduled;
    debouncer.schedule();
    debouncer.schedule();
    assert(scheduled !== first && scheduled.ms === 45000, 'debounce did not reset');
    scheduled.fn();
    assert(runs === 1, 'burst should collapse to one backup, ran ' + runs);
    debouncer.schedule();
    debouncer.cancel();
    assert(!debouncer.pending(), 'cancel did not clear the timer');
    for (const rel of ['drive-config.json', 'drive-tokens.json', 'ai-config.json',
      'updater-token.json', 'before-restore-2026-01-01-000000.zip',
      'bookcases/x/meta.json.tmp-123',
      // Machine-local folders excluded from the backup zip must not
      // trigger an upload by themselves (hourly local backup, music
      // cache download, update/restore staging).
      'backups/macnotes-backup-20261213-010000.zip', 'backups',
      'music/track.mp3', 'music-user/track.mp3', '.update-backup-2026/renderer/app.js',
      '.restore-staging-x/bookcases/a.json']) {
      assert(Drive.isLibraryChange(rel) === false, rel + ' would retrigger backup');
    }
    for (const rel of ['bookcases/x/notebooks/y/pages/z.json', 'settings.json',
      'custom-papers.json', 'pinboard.json']) {
      assert(Drive.isLibraryChange(rel) === true, rel + ' should trigger backup');
    }
    return 'one upload per burst; credential/status writes never loop';
  });

  check('drive: needsBackup tracks changes since last upload', () => {
    const tmp = connectedTmp();
    try {
      assert(Drive.needsBackup(tmp) === true, 'never backed up should need backup');
      Drive.setDriveConfig(tmp, { autoBackup: false });
      assert(Drive.needsBackup(tmp) === false, 'auto off should not need backup');
      Drive.setDriveConfig(tmp, { autoBackup: true });
      const cfgFile = path.join(tmp, 'drive-config.json');
      const cfg = JSON.parse(fs.readFileSync(cfgFile, 'utf8'));
      cfg.lastBackupAt = new Date(Date.now() + 60000).toISOString();
      fs.writeFileSync(cfgFile, JSON.stringify(cfg));
      assert(Drive.needsBackup(tmp) === false, 'fresh backup should be enough');
      // A local scheduled backup / music cache write is not a library
      // edit and must not make the next launch upload again.
      const future0 = new Date(Date.now() + 120000);
      for (const rel of ['backups/macnotes-backup-x.zip', 'music/track.mp3', 'music-user/track.mp3']) {
        const f = path.join(tmp, rel);
        fs.mkdirSync(path.dirname(f), { recursive: true });
        fs.writeFileSync(f, 'x');
        fs.utimesSync(f, future0, future0);
      }
      assert(Drive.needsBackup(tmp) === false,
        'local backup/music write alone demanded a Drive upload');
      const pageFile = path.join(tmp, 'pinboard.json');
      fs.writeFileSync(pageFile, '{}');
      const future = new Date(Date.now() + 120000);
      fs.utimesSync(pageFile, future, future);
      assert(Drive.needsBackup(tmp) === true, 'newer library change missed');
      return 'launch catch-up only when the library actually changed';
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  await check('drive: disconnect revokes and forgets tokens', async () => {
    const tmp = connectedTmp();
    try {
      let revoked = null;
      const status = await Drive.disconnectDrive(tmp, {
        fetchImpl: async (url, opts) => {
          revoked = { url, body: new URLSearchParams(opts.body).get('token') };
          return driveMockResponse({ json: {} });
        },
      });
      assert(status.connected === false, 'still connected after disconnect');
      assert(revoked && revoked.url.includes('/revoke') && revoked.body === 'REFRESH1',
        'refresh token not revoked');
      assert(!fs.existsSync(path.join(tmp, 'drive-tokens.json')), 'tokens file kept');
      return 'revoke called, local tokens removed';
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  // ---- UI wiring (static) ----
  check('extras: presentation + Drive + custom paper UI wiring', () => {
    const html = readRepo('renderer/index.html');
    const appJs = readRepo('renderer/app.js');
    const mainJs = readRepo('main.js');
    const css = readRepo('renderer/styles.css');
    for (const id of ['btn-present', 'present-overlay', 'present-page',
      'present-prev', 'present-next', 'present-exit', 'present-counter']) {
      assert(html.includes('id="' + id + '"'), 'presentation element missing: ' + id);
    }
    assert(appJs.includes('requestFullscreen') && appJs.includes('stopPresentation') &&
      appJs.includes("e.key === 'Escape'") && appJs.includes('presentStep'),
      'presentation navigation/exit missing');
    // Rapid stepping: render captures its target page and refuses to
    // paint if the user already stepped on / exited mid-composite.
    assert(appJs.includes('const target = Math.max(0, Math.min(idx,') &&
      appJs.includes('state.presenting !== pres || pres.idx !== target'),
      'presentation rapid-step race guard missing');
    assert(css.includes('.present-overlay{'), 'presentation CSS missing');
    assert(appJs.includes('driveSection') && appJs.includes('drive-connect-btn') &&
      appJs.includes('Back up now') && appJs.includes('Restore from Drive'),
      'Drive Settings section missing');
    assert(mainJs.includes('startDriveWatcher') && mainJs.includes('DRIVE_DEBOUNCE_MS') &&
      mainJs.includes("shell.openExternal(url)"),
      'Drive watcher/debounce/browser wiring missing in main');
    assert(appJs.includes('customPaperEditorModal') &&
      appJs.includes('New custom paper') && appJs.includes('paper-choice-edit'),
      'custom paper picker/editor missing');
    assert(appJs.includes('Handwriting'),
      'handwriting search label missing');
    return 'present button/overlay/keys, Drive section, paper editor, search label';
  });
}

// ------------------------------------------------- (m) cards/share/qr/story
function cardsShareChecks() {
  const Cards = require(path.join(repoRoot, 'main', 'cards.js'));
  const Share = require(path.join(repoRoot, 'main', 'share.js'));
  const storage = require(path.join(repoRoot, 'main', 'storage.js'));
  const QR = require(path.join(repoRoot, 'renderer', 'qr.js'));
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'macnotes-cards-'));
  const DAY = 24 * 60 * 60 * 1000;
  const t0 = Date.parse('2026-12-13T09:00:00');

  check('cards: SM-2-lite intervals 1d -> 6d -> interval x ease, easy bonus, hard cut', () => {
    let srs = { ease: 2.5, intervalDays: 0, reps: 0, lapses: 0, dueAt: new Date(t0).toISOString(), reviews: 0 };
    srs = Cards.gradeSrs(srs, 'good', t0);
    assert(srs.intervalDays === 1 && srs.reps === 1, 'first good should be 1d: ' + JSON.stringify(srs));
    assert(Date.parse(srs.dueAt) === t0 + DAY, 'due should be +1d');
    srs = Cards.gradeSrs(srs, 'know', t0 + DAY); // Know == good
    assert(srs.intervalDays === 6 && srs.reps === 2, 'second know should be 6d');
    const easeBefore = srs.ease;
    srs = Cards.gradeSrs(srs, 'good', t0 + 7 * DAY);
    assert(srs.intervalDays === Math.round(6 * srs.ease), 'third interval should be 6 x ease');
    assert(Math.abs(srs.ease - easeBefore) < 0.001, 'good keeps ease ~stable');
    const easy = Cards.gradeSrs({ ease: 2.5, intervalDays: 10, reps: 3, lapses: 0, dueAt: new Date(t0).toISOString(), reviews: 3 }, 'easy', t0);
    assert(easy.intervalDays > 25 && easy.ease > 2.5, 'easy should stretch interval + raise ease: ' + JSON.stringify(easy));
    const hard = Cards.gradeSrs({ ease: 2.5, intervalDays: 10, reps: 3, lapses: 0, dueAt: new Date(t0).toISOString(), reviews: 3 }, 'hard', t0);
    assert(hard.intervalDays < 25 && hard.ease < 2.5, 'hard should shorten interval + lower ease');
    return '1d, 6d, x-ease, easy/hard modifiers';
  });

  check('cards: again/dont-know lapses to 10-minute relearn, ease floored at 1.3', () => {
    let srs = { ease: 1.4, intervalDays: 30, reps: 5, lapses: 0, dueAt: new Date(t0).toISOString(), reviews: 5 };
    srs = Cards.gradeSrs(srs, 'dont-know', t0);
    assert(srs.reps === 0 && srs.lapses === 1 && srs.intervalDays === 0, 'lapse should reset reps');
    assert(Date.parse(srs.dueAt) === t0 + 10 * 60 * 1000, 'relearn due in 10 min');
    assert(srs.ease === 1.3, 'ease floored at 1.3, got ' + srs.ease);
    let threw = false;
    try { Cards.gradeSrs(srs, 'meh', t0); } catch { threw = true; }
    assert(threw, 'invalid grade must throw');
    return 'lapse + relearn + ease floor';
  });

  let bc; let nb; let cardIds = [];
  check('cards: addCards dedupes, persists, due summary + queue order', () => {
    bc = storage.createBookcase(tmp, 'Study shelf');
    nb = storage.createNotebook(tmp, bc.id, 'DSA');
    const res = Cards.addCards(tmp, {
      bcId: bc.id, nbId: nb.id, notebookTitle: 'DSA', source: 'ai',
      cards: [
        { front: 'Big-O of binary search?', back: 'O(log n)' },
        { front: 'big-o of binary search?', back: 'dupe' },
        { front: 'Stack LIFO?', back: 'Yes' },
        { front: '   ', back: 'blank front skipped' },
      ],
    });
    assert(res.added.length === 2 && res.skipped === 2, 'expected 2 added 2 skipped: ' + JSON.stringify(res));
    cardIds = res.added.map((c) => c.id);
    const state = Cards.getState(tmp);
    assert(state.summary.total === 2 && state.summary.due === 2 && state.summary.fresh === 2,
      'new cards due immediately: ' + JSON.stringify(state.summary));
    assert(state.summary.decks.length === 1 && state.summary.decks[0].due === 2, 'deck due count');
    const queue = Cards.reviewQueue(state.cards, { nbId: nb.id });
    assert(queue.length === 2, 'queue holds both due cards');
    assert(fs.existsSync(path.join(tmp, 'flashcards.json')), 'flashcards.json persisted');
    return 'dedupe + persist + due counts';
  });

  check('cards: gradeCard reschedules out of due; update/delete/deck delete', () => {
    const res = Cards.gradeCard(tmp, cardIds[0], 'good');
    assert(res.summary.due === 1, 'graded card leaves the due set');
    assert(res.card.srs.intervalDays === 1, 'first good = 1 day');
    const upd = Cards.updateCard(tmp, cardIds[1], { front: 'Stack: LIFO or FIFO?', back: 'LIFO' });
    assert(upd.card.front.includes('LIFO or FIFO'), 'updateCard edits front');
    Cards.deleteCard(tmp, cardIds[1]);
    assert(Cards.getState(tmp).summary.total === 1, 'deleteCard removes one');
    const deck = Cards.deleteDeck(tmp, nb.id);
    assert(deck.removed === 1 && Cards.getState(tmp).summary.total === 0, 'deleteDeck clears the deck');
    return 'grade/update/delete round-trip';
  });

  check('cards: quiet hours wrap midnight; reminder once a day, never quiet', () => {
    const settings = { remindersEnabled: true, quietStart: '22:00', quietEnd: '08:00' };
    assert(Cards.inQuietHours(settings, new Date(2026, 11, 13, 23, 30)), '23:30 is quiet');
    assert(Cards.inQuietHours(settings, new Date(2026, 11, 13, 7, 59)), '07:59 is quiet');
    assert(!Cards.inQuietHours(settings, new Date(2026, 11, 13, 9, 0)), '09:00 is not quiet');
    assert(!Cards.inQuietHours({ quietStart: '08:00', quietEnd: '08:00' }, new Date(2026, 11, 13, 8, 0)),
      'equal start/end = never quiet');
    Cards.addCards(tmp, { bcId: bc.id, nbId: nb.id, notebookTitle: 'DSA', cards: [{ front: 'Q', back: 'A' }] });
    Cards.saveSettings(tmp, settings);
    const quiet = Cards.checkDueReminder(tmp, new Date(2026, 11, 13, 23, 30));
    assert(!quiet.notify && quiet.due === 1, 'no notification in quiet hours');
    const morning = Cards.checkDueReminder(tmp, new Date(2026, 11, 14, 9, 0));
    assert(morning.notify && morning.due === 1, 'morning reminder fires');
    const again = Cards.checkDueReminder(tmp, new Date(2026, 11, 14, 10, 0));
    assert(!again.notify, 'only once per day');
    Cards.saveSettings(tmp, { remindersEnabled: false });
    const off = Cards.checkDueReminder(tmp, new Date(2026, 11, 15, 9, 0));
    assert(!off.notify, 'reminders off = silent');
    Cards.saveSettings(tmp, { remindersEnabled: true });
    return 'quiet gate + once-a-day + opt-out';
  });

  check('share: package round-trip (pages, assets, cover, flashcards), new ids, no overwrite', () => {
    const page = storage.getNotebook(tmp, bc.id, nb.id).pages[0];
    const assetRel = storage.saveAsset(tmp, bc.id, nb.id, 'diagram.png',
      Buffer.from([0x89, 0x50, 0x4e, 0x47]).toString('base64'));
    page.texts = [{ id: 't1', x: 10, y: 10, w: 200, text: 'AVL rotations', fontSize: 17, color: '#2B2135' }];
    page.images = [{ id: 'i1', src: assetRel, x: 0, y: 0, w: 100, h: 80 }];
    storage.savePage(tmp, bc.id, nb.id, page);
    storage.setNotebookCover(tmp, bc.id, nb.id, { style: 'floral', color: '#CEB5D4' });
    const deck = Cards.getState(tmp).cards.filter((c) => c.nbId === nb.id)
      .map((c) => ({ front: c.front, back: c.back }));
    const pkg = Share.buildPackage(tmp, bc.id, nb.id, deck);
    const text = Share.packageToText(pkg);
    const info = Share.importInfoText(pkg, 'DSA.macnotes');
    assert(info.startsWith('macnotes://import?'), 'import info scheme');
    assert(info.includes('sum=' + Share.checksum(text)), 'QR payload carries the file checksum');
    assert(info.length <= 213, 'QR payload fits version 10-M: ' + info.length);
    const bc2 = storage.createBookcase(tmp, 'Friend shelf');
    const res = Share.importPackage(tmp, bc2.id, text);
    assert(res.title === 'DSA' && res.pageCount === 1, 'imported title/pages: ' + JSON.stringify(res));
    assert(res.nbId !== nb.id, 'import mints a new notebook id');
    const imported = storage.getNotebook(tmp, bc2.id, res.nbId);
    assert(imported.meta.cover.color === '#CEB5D4', 'cover travels');
    assert(imported.pages[0].id !== page.id, 'import mints new page ids');
    assert(imported.pages[0].texts[0].text === 'AVL rotations', 'page content travels');
    const imgSrc = imported.pages[0].images[0].src;
    assert(storage.readAsset(tmp, bc2.id, res.nbId, imgSrc) ===
      Buffer.from([0x89, 0x50, 0x4e, 0x47]).toString('base64'), 'asset bytes travel');
    assert(res.flashcards.length === deck.length && deck.length >= 1, 'flashcard deck travels (no SRS)');
    assert(storage.listNotebooks(tmp, bc.id).length === 1, 'original notebook untouched');
    return 'round-trip with assets + deck, fresh ids';
  });

  check('share: locked notebook cannot be shared; damaged files rejected clearly', () => {
    storage.setNotebookPassword(tmp, bc.id, nb.id, 'secret-pw');
    storage.lockNotebook(tmp, bc.id, nb.id);
    let lockedThrew = false;
    try { Share.buildPackage(tmp, bc.id, nb.id, []); } catch { lockedThrew = true; }
    assert(lockedThrew, 'locked notebook must refuse to share');
    storage.unlockNotebook(tmp, bc.id, nb.id, 'secret-pw');
    for (const bad of ['not json', '{"format":"other"}',
      JSON.stringify({ format: 'macnotes-share', version: 99, notebook: { title: 'x', pages: [] } }),
      JSON.stringify({ format: 'macnotes-share', version: 1, notebook: { title: 'x', pages: [] },
        assets: { '../evil.png': 'AA==' } })]) {
      let threw = false;
      try { Share.parsePackage(bad); } catch { threw = true; }
      assert(threw, 'damaged package must throw: ' + bad.slice(0, 40));
    }
    return 'lock respected, bad files rejected';
  });

  check('qr: structure (finders, timing, dark module, format BCH) + RS syndromes zero', () => {
    const payload = 'macnotes://import?v=1&title=DSA&pages=12&file=DSA.macnotes&sum=abc123def456';
    const qr = QR.encode(payload);
    assert(qr.size === qr.version * 4 + 17, 'size matches version');
    const m = qr.modules;
    // finder centers + corners dark, separator light
    assert(m[3][3] && m[0][0] && m[3][qr.size - 4] && m[qr.size - 4][3], 'finder patterns present');
    assert(!m[7][0] && !m[0][7], 'separators light');
    assert(m[6][8] === true && m[6][9] === false, 'timing alternates');
    assert(m[qr.size - 8][8] === true, 'dark module set');
    // format info: unmask, BCH remainder must be zero, EC indicator M=00
    let bits = 0;
    for (let i = 0; i <= 5; i++) if (m[i][8]) bits |= (1 << i);
    if (m[7][8]) bits |= (1 << 6);
    if (m[8][8]) bits |= (1 << 7);
    if (m[8][7]) bits |= (1 << 8);
    for (let i = 9; i < 15; i++) if (m[8][14 - i]) bits |= (1 << i);
    const unmasked = bits ^ 0x5412;
    assert((unmasked >>> 13) === 0, 'EC level indicator is M (00)');
    assert(((unmasked >>> 10) & 7) === qr.mask, 'format mask matches chosen mask');
    let rem = unmasked >>> 10;
    for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
    assert((rem & 0x3FF) === (unmasked & 0x3FF), 'format BCH check bits valid');
    // Reed-Solomon: data+ec of every block has zero remainder
    const bytes = Array.from(new TextEncoder().encode(payload));
    const codewords = QR._internals.buildCodewords(bytes, qr.version);
    assert(codewords.length === QR._internals.TOTAL_CW[qr.version], 'codeword count = total');
    const I = QR._internals;
    const nb = I.NUM_BLOCKS[qr.version]; const ec = I.EC_PER_BLOCK[qr.version];
    const total = I.TOTAL_CW[qr.version];
    const numShort = nb - (total % nb);
    const shortLen = Math.floor(total / nb) - ec;
    const blocks = Array.from({ length: nb }, (_, b) =>
      ({ data: [], ec: [], len: shortLen + (b >= numShort ? 1 : 0) }));
    let ci = 0;
    const maxLen = Math.max(...blocks.map((b) => b.len));
    for (let d = 0; d < maxLen; d++) for (const b of blocks) if (d < b.len) b.data.push(codewords[ci++]);
    for (let e = 0; e < ec; e++) for (const b of blocks) b.ec.push(codewords[ci++]);
    const divisor = I.rsDivisor(ec);
    for (const b of blocks) {
      const syndrome = I.rsRemainder([...b.data, ...b.ec], divisor);
      assert(syndrome.every((x) => x === 0), 'RS syndrome must be zero for every block');
    }
    return 'version ' + qr.version + ', mask ' + qr.mask + ', format BCH valid';
  });

  check('qr: version picks smallest fit, unicode bytes, oversize rejected', () => {
    assert(QR.encode('hi').version === 1, 'tiny payload = v1');
    const v10 = QR.encode('x'.repeat(213));
    assert(v10.version === 10 && v10.size === 57, '213 bytes = v10');
    let threw = false;
    try { QR.encode('x'.repeat(214)); } catch { threw = true; }
    assert(threw, '214 bytes rejected with clear error');
    const uni = QR.encode('Ôn tập DSA 🌸');
    assert(uni.version >= 1 && uni.modules.length === uni.size, 'UTF-8 payload encodes');
    return 'v1..v10 byte mode, UTF-8 safe';
  });

  check('study/share/story UI wiring (buttons, scripts, flip+swipe+keys, 9:16)', () => {
    const html = fs.readFileSync(path.join(repoRoot, 'renderer', 'index.html'), 'utf8');
    for (const id of ['btn-study', 'btn-share', 'btn-story']) {
      assert(html.includes('id="' + id + '"'), 'missing header button ' + id);
    }
    for (const src of ['qr.js', 'study.js', 'share-story.js']) {
      assert(html.includes('src="' + src + '"'), 'missing script ' + src);
    }
    const study = fs.readFileSync(path.join(repoRoot, 'renderer', 'study.js'), 'utf8');
    for (const needle of ['pointerdown', 'pointermove', 'ArrowRight', 'ArrowLeft',
      "'1'", 'gradeCard', 'Review queue', 'quietStart']) {
      assert(study.includes(needle), 'study.js missing ' + needle);
    }
    const shareStory = fs.readFileSync(path.join(repoRoot, 'renderer', 'share-story.js'), 'utf8');
    assert(shareStory.includes('STORY_W = 1080') && shareStory.includes('STORY_H = 1920'),
      'story canvas is 1080x1920 (9:16)');
    assert(shareStory.includes('drawToCanvas'), 'share dialog draws the QR');
    const ai = fs.readFileSync(path.join(repoRoot, 'renderer', 'ai.js'), 'utf8');
    assert(ai.includes('Save deck for review'), 'AI flashcards can save the deck');
    const css = fs.readFileSync(path.join(repoRoot, 'renderer', 'styles.css'), 'utf8');
    assert(css.includes('.study-flip') && css.includes('.share-qr-canvas') &&
      css.includes('.story-preview'), 'study/share/story styles present');
    const main = fs.readFileSync(path.join(repoRoot, 'main.js'), 'utf8');
    assert(main.includes('checkCardsDue') && main.includes('cards:open-study'),
      'due notification wired in main');
    return 'header buttons, swipe/keys, QR, 1080x1920 story';
  });
}


// ------------------------------------------- (l) season + beautify
function seasonChecks() {
  const Draw = require(path.join(repoRoot, 'renderer', 'draw.js'));
  const RoomLife = require(path.join(repoRoot, 'renderer', 'room-life.js'));
  // Deterministic jitter so the synthetic traces are stable run to run.
  let seed = 42;
  const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  const jitter = (pts, amt) => pts.map((q) => ({
    x: q.x + (rnd() - 0.5) * 2 * (amt == null ? 4 : amt),
    y: q.y + (rnd() - 0.5) * 2 * (amt == null ? 4 : amt), p: 0.5,
  }));
  const densify = (verts, per) => {
    const out = [];
    for (let i = 1; i < verts.length; i++) {
      for (let k = 0; k < (per || 14); k++) {
        out.push({ x: verts[i - 1].x + (verts[i].x - verts[i - 1].x) * k / (per || 14),
          y: verts[i - 1].y + (verts[i].y - verts[i - 1].y) * k / (per || 14) });
      }
    }
    out.push(verts[verts.length - 1]);
    return out;
  };
  const traces = {
    circle: jitter(Array.from({ length: 70 }, (_, i) => {
      const a = i / 69 * Math.PI * 2 + 0.7;
      return { x: 300 + Math.cos(a) * 90, y: 300 + Math.sin(a) * 78 };
    })),
    rect: jitter(densify([{ x: 200, y: 220 }, { x: 410, y: 215 }, { x: 415, y: 360 },
      { x: 205, y: 365 }, { x: 202, y: 222 }])),
    triangle: jitter(densify([{ x: 300, y: 200 }, { x: 190, y: 380 },
      { x: 420, y: 375 }, { x: 302, y: 205 }])),
    line: jitter(densify([{ x: 150, y: 420 }, { x: 460, y: 250 }], 40), 2.5),
    arrow: jitter(densify([{ x: 160, y: 360 }, { x: 440, y: 240 }, { x: 385, y: 225 },
      { x: 440, y: 240 }, { x: 420, y: 300 }], 16), 3),
    star: jitter(densify(Array.from({ length: 11 }, (_, i) => {
      const r = i % 2 ? 42 : 100; const a = -Math.PI / 2 + i / 10 * Math.PI * 2;
      return { x: 300 + Math.cos(a) * r, y: 300 + Math.sin(a) * r };
    }), 8), 3.5),
    heart: jitter(Array.from({ length: 80 }, (_, i) => {
      const t = i / 79 * Math.PI * 2;
      return { x: 300 + 16 * Math.pow(Math.sin(t), 3) * 5.6,
        y: 300 - ((13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) -
          Math.cos(4 * t)) + 2.5) * 6.2 };
    }), 3.5),
  };
  check('beautify: rough circle/rect/triangle/line/arrow/star/heart snap clean', () => {
    const got = {};
    for (const [kind, pts] of Object.entries(traces)) {
      const hit = Draw.recognizeFreehandShape(pts, '#C65D7B', 3);
      assert(hit, kind + ' trace not recognised');
      assert(hit.kind === kind, kind + ' trace recognised as ' + hit.kind);
      assert(hit.stroke.tool === 'shape' && hit.stroke.shape === kind &&
        hit.stroke.color === '#C65D7B' && hit.stroke.size === 3,
        kind + ' stroke malformed: ' + JSON.stringify(hit.stroke));
      got[kind] = hit.score.toFixed(3);
    }
    return 'scores ' + Object.entries(got).map(([k, v]) => k + '=' + v).join(' ');
  });
  check('beautify: scribble/arc/zigzag/diamond/house/tiny stay freehand', () => {
    const negatives = {
      scribble: jitter(Array.from({ length: 90 }, (_, i) => (
        { x: 150 + i * 3.4, y: 300 + Math.sin(i / 4.5) * 55 + Math.sin(i / 1.7) * 14 })), 2),
      arc: jitter(Array.from({ length: 50 }, (_, i) => {
        const a = i / 49 * Math.PI * 1.1;
        return { x: 300 + Math.cos(a) * 100, y: 300 + Math.sin(a) * 90 };
      }), 3),
      zigzag: jitter(densify([{ x: 150, y: 350 }, { x: 220, y: 240 }, { x: 290, y: 350 },
        { x: 360, y: 240 }, { x: 430, y: 350 }], 12), 3),
      diamond: jitter(densify([{ x: 300, y: 190 }, { x: 410, y: 300 }, { x: 300, y: 410 },
        { x: 190, y: 300 }, { x: 300, y: 190 }])),
      house: jitter(densify([{ x: 210, y: 400 }, { x: 210, y: 270 }, { x: 300, y: 190 },
        { x: 390, y: 270 }, { x: 390, y: 400 }, { x: 210, y: 400 }])),
      tiny: jitter(Array.from({ length: 40 }, (_, i) => {
        const a = i / 39 * Math.PI * 2;
        return { x: 300 + Math.cos(a) * 7, y: 300 + Math.sin(a) * 7 };
      }), 1),
    };
    for (const [name, pts] of Object.entries(negatives)) {
      const hit = Draw.recognizeFreehandShape(pts, '#111111', 3);
      assert(!hit, name + ' wrongly beautified to ' + (hit && hit.kind));
    }
    return '6 negative traces rejected';
  });
  check('shape recognition: default OFF (o stays handwriting), on snaps, undo=rough, undo=gone, toggle off', () => {
    const handlers = {};
    const ctx = { beginPath() {}, moveTo() {}, lineTo() {}, quadraticCurveTo() {},
      stroke() {}, clearRect() {}, setTransform() {}, save() {}, restore() {},
      closePath() {}, ellipse() {}, arc() {}, fill() {}, fillRect() {} };
    const canvas = { style: {}, width: 0, height: 0, getContext: () => ctx,
      addEventListener: (name, fn) => { handlers[name] = fn; },
      setPointerCapture() {},
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 794, height: 1123 }) };
    const engine = new Draw.DrawEngine(canvas, {});
    const drawTrace = (pts) => {
      const ev = (q) => ({ pointerId: 1, pointerType: 'pen', button: 0,
        pressure: 0.5, clientX: q.x, clientY: q.y, preventDefault() {} });
      handlers.pointerdown(ev(pts[0]));
      pts.slice(1).forEach((q) => handlers.pointermove(ev(q)));
      handlers.pointerup(ev(pts[pts.length - 1]));
    };
    assert(engine.isBeautify() === false,
      'shape recognition must default OFF so handwriting is never auto-corrected');
    // Default off: an o-like closed trace stays exactly the pen stroke drawn.
    drawTrace(traces.circle);
    let offStrokes = engine.getStrokes();
    assert(offStrokes.length === 1 && offStrokes[0].tool === 'pen' &&
      offStrokes[0].points.length > 20,
      'default-off o-like stroke was snapped: ' + JSON.stringify(offStrokes[0]));
    engine.loadStrokes([]);
    engine.setBeautify(true);
    assert(engine.isBeautify() === true, 'toggle on failed');
    drawTrace(traces.circle);
    let strokes = engine.getStrokes();
    assert(strokes.length === 1 && strokes[0].tool === 'shape' &&
      strokes[0].shape === 'circle', 'circle did not snap: ' + JSON.stringify(strokes[0]));
    engine.undo();
    strokes = engine.getStrokes();
    assert(strokes.length === 1 && strokes[0].tool === 'pen' && strokes[0].points.length > 20,
      'first undo did not restore the rough stroke');
    engine.undo();
    assert(engine.getStrokes().length === 0, 'second undo did not remove the stroke');
    engine.redo(); engine.redo();
    strokes = engine.getStrokes();
    assert(strokes.length === 1 && strokes[0].shape === 'circle', 'redo did not replay to clean shape');
    engine.setBeautify(false);
    assert(engine.isBeautify() === false, 'toggle off failed');
    engine.loadStrokes([]);
    drawTrace(traces.circle);
    strokes = engine.getStrokes();
    assert(strokes.length === 1 && strokes[0].tool === 'pen',
      'beautify off still snapped the stroke');
    // Off: an i-like straight trace is not straightened into a line shape.
    engine.loadStrokes([]);
    drawTrace(traces.line);
    strokes = engine.getStrokes();
    assert(strokes.length === 1 && strokes[0].tool === 'pen',
      'shape recognition off straightened an i-like stroke');
    return 'default-off o/i unsnapped + on snaps + two-step undo/redo + toggle off verified via pointer events';
  });
  check('beautify: arrow/star/heart shapes render, erase and persist as JSON', () => {
    for (const kind of ['arrow', 'star', 'heart']) {
      const shape = { tool: 'shape', shape: kind, x1: 100, y1: 100, x2: 300, y2: 280,
        color: '#111111', size: 3 };
      const verts = Draw.shapeVertices(shape);
      assert(verts.length >= 5, kind + ' vertices = ' + verts.length);
      const pts = Draw.shapeToPoints(shape);
      assert(pts.length > verts.length, kind + ' outline not densified');
      const round = JSON.parse(JSON.stringify(shape));
      assert(JSON.stringify(Draw.shapeVertices(round)) === JSON.stringify(verts),
        kind + ' vertices changed after JSON round-trip');
      const erased = Draw.eraseFromStrokes([shape], 200, 100, 200, 280, 12);
      assert(erased.changed && erased.strokes.every((s) => s.tool === 'pen'),
        kind + ' did not split into pen pieces under the eraser');
    }
    return 'vertices + densified outline + eraser split + JSON round-trip';
  });
  check('season: list, normalize garbage + legacy cat fields dropped', () => {
    assert(RoomLife.SEASONS.map((s) => s.id).join(',') ===
      'default,tet,christmas,halloween', 'season list wrong');
    assert(RoomLife.isSeason('tet') && !RoomLife.isSeason('nope'),
      'isSeason wrong');
    const st = RoomLife.normalize({ season: 'christmas', fullness: 10,
      treats: 99, muted: true });
    assert(st.season === 'christmas' && Object.keys(st).join(',') === 'season',
      'normalize kept legacy cat fields: ' + JSON.stringify(st));
    assert(RoomLife.normalize({ season: 'nope' }).season === 'default' &&
      RoomLife.normalize(null).season === 'default' &&
      RoomLife.normalize('junk').season === 'default',
      'normalize did not sanitise garbage');
    return '4 seasons; garbage sanitised; legacy cat state dropped';
  });
  check('cat care removed: no pet/feed/treats/meow API anywhere', () => {
    for (const gone of ['pet', 'feed', 'creditStudy', 'creditPage',
      'playMeow', 'mood', 'applyDecay', 'CAT_NAME']) {
      assert(!(gone in RoomLife), 'RoomLife.' + gone + ' still exists');
    }
    const pixel = readRepo('renderer/pixel-home.js');
    const app = readRepo('renderer/app.js');
    const html = readRepo('renderer/index.html');
    for (const needle of ['petCat', 'feedCat', 'onCat', 'Mochi']) {
      assert(!pixel.includes(needle) && !app.includes(needle) &&
        !html.includes(needle), needle + ' still wired');
    }
    for (const id of ['btn-cat', 'zone-cat', 'btn-cat-feed', 'btn-cat-pet']) {
      assert(!html.includes('id="' + id + '"'), id + ' still in index.html');
    }
    // the decorative sleeping cat is still drawn on the sofa
    assert(pixel.includes('function drawCat') && pixel.includes("drawText('z'"),
      'decorative cat drawing missing');
    return 'care API/UI gone; sleeping-cat decoration kept';
  });
  check('season: pixel room renders decor per theme, no cat hit zone', () => {
    const PixelHome = require(path.join(repoRoot, 'renderer', 'pixel-home.js'));
    const demo = { bookcases: [{ id: 'bc1', title: 'Study',
        palette: ['#102B53', '#50698D', '#CEB5D4', '#4E7AB1', '#7D9FC0'] }],
      notebooksByBc: { bc1: [{ id: 'n1', title: 'DSA', pageCount: 24 }] },
      pinNotes: [], remindCount: 0 };
    const render = (season) => {
      const colors = new Set();
      const ctx = { fillStyle: '', strokeStyle: '', globalAlpha: 1, font: '',
        textAlign: '', textBaseline: '',
        fillRect() { colors.add(String(this.fillStyle)); },
        fillText() {}, measureText: (t) => ({ width: String(t).length * 24 }),
        beginPath() {}, moveTo() {}, arcTo() {}, closePath() {},
        fill() { colors.add(String(this.fillStyle)); },
        stroke() { colors.add(String(this.strokeStyle)); },
        save() {}, restore() {}, translate() {}, rotate() {} };
      PixelHome._draw(ctx, { data: JSON.parse(JSON.stringify(demo)),
        season, now: 140 * 37, date: new Date(2026, 11, 12, 11, 24),
        callbacks: { paletteOf: (bc) => bc.palette } });
      return colors;
    };
    const tet = render('tet');
    assert(tet.has('#D6455B') && (tet.has('#F2A7BC') || tet.has('#FBDCE6')),
      'Tet lantern red / peach-blossom pink missing');
    const xmas = render('christmas');
    assert(xmas.has('#FFFFFF') && xmas.has('#2E7D4F'),
      'Christmas snow white / pine green missing');
    const halloween = render('halloween');
    assert(halloween.has('#F08C00') && halloween.has('#2B2135'),
      'Halloween pumpkin orange / bat black missing');
    const zones = PixelHome._zones();
    assert(!zones.some((z) => z.id === 'cat'), 'cat hit zone still present');
    assert(typeof PixelHome.setSeason === 'function' &&
      !('petCat' in PixelHome) && !('feedCat' in PixelHome),
      'season API / cat-care API state wrong');
    // home shading (owner reference demo): cast shadows, wood grain,
    // bevels and deep cavities are drawn by the room renderer
    const pixel = readRepo('renderer/pixel-home.js');
    for (const needle of ['function wallShadow', 'function woodGrain',
      'function bevel', 'function cavityDepth', 'function contactShadow']) {
      assert(pixel.includes(needle), 'shading helper missing: ' + needle);
    }
    return 'tet/christmas/halloween decor drawn; no cat zone; shading helpers present';
  });
  check('season: app wiring (picker, shape-recognition toggles, persistence, default off)', () => {
    const html = readRepo('renderer/index.html');
    const app = readRepo('renderer/app.js');
    for (const id of ['season-select', 'btn-beautify', 'btn-wb-beautify']) {
      assert(html.includes('id="' + id + '"'), id + ' missing from index.html');
    }
    assert(html.includes('room-life.js'), 'room-life.js not loaded by index.html');
    for (const needle of ['RoomLife.normalize', 'RoomLife.isSeason',
      'recognizeFreehandShape', "s.tool === 'shape'",
      'macnotes-room-life-v1', 'macnotes-beautify',
      // default off: only an explicit saved 'on' enables it
      "localStorage.getItem(BEAUTIFY_KEY) === 'on'",
      // Settings toggle + both notebook engines (incl. spread page)
      'settings-shape-recognition', 'Shape recognition',
      '[state.engine, state.engineR]']) {
      assert(app.includes(needle), 'app.js wiring missing: ' + needle);
    }
    assert((html.match(/<span>Shape recognition<\/span>/g) || []).length === 2,
      'notebook + whiteboard quick toggles must be labelled Shape recognition');
    assert(!html.includes('id="btn-beautify" class="tool-btn active"') &&
      !html.includes('id="btn-wb-beautify" class="tool-btn active"'),
      'quick toggles must not render active by default');
    return 'picker + Shape recognition toggles (Settings + toolbars) + persistence + default off wired';
  });
}

// ------------------------------------- (l) study: goals/exam/TOC/timetable
function studyChecks() {
  const org = require(path.join(repoRoot, 'main', 'organizer.js'));
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'macnotes-qa-study-'));
  try {
    check('goals: create/list/update progress, achievedAt stamps + clears', () => {
      const g = org.addGoal(tmp, { title: 'Finish DSA sets', target: 20, progress: 5, unit: 'sets', x: 10, y: 20 });
      assert(g.id && g.achievedAt === null, 'bad goal: ' + JSON.stringify(g));
      assert(org.listGoals(tmp).length === 1, 'goal not listed');
      const done = org.updateGoal(tmp, g.id, { progress: 20 });
      assert(done.achievedAt, 'achievedAt not stamped at target');
      const back = org.updateGoal(tmp, g.id, { progress: 19 });
      assert(back.achievedAt === null, 'achievedAt not cleared below target');
      const moved = org.updateGoal(tmp, g.id, { x: 99, y: 88 });
      assert(moved.x === 99 && moved.y === 88, 'goal pin position not saved');
      let threw = null;
      try { org.addGoal(tmp, { title: 'x', target: 0 }); } catch (e) { threw = e; }
      assert(threw, 'zero target accepted');
      org.deleteGoal(tmp, g.id);
      assert(org.listGoals(tmp).length === 0, 'goal not deleted');
      return 'progress + achieved stamp/clear + pin position persist';
    });
    check('timetable: block creates reminder, move re-syncs, delete removes both', () => {
      const b = org.addTimetableBlock(tmp, { title: 'DSA revision', day: 0, start: '09:00', end: '10:30' });
      assert(b.reminderId, 'block has no reminderId');
      let reminders = org.listReminders(tmp);
      assert(reminders.length === 1 && reminders[0].id === b.reminderId &&
        /DSA revision/.test(reminders[0].text) && /Mon 09:00-10:30/.test(reminders[0].text),
        'reminder mismatch: ' + JSON.stringify(reminders));
      assert(/^\d{4}-\d{2}-\d{2}T09:00$/.test(reminders[0].due), 'due = ' + reminders[0].due);
      const moved = org.updateTimetableBlock(tmp, b.id, { day: 2, start: '14:00', end: '15:30' });
      reminders = org.listReminders(tmp);
      assert(reminders.length === 1 && reminders[0].id === moved.reminderId &&
        reminders[0].id !== b.reminderId && /Wed 14:00-15:30/.test(reminders[0].text) &&
        /T14:00$/.test(reminders[0].due),
        'moved reminder not re-synced: ' + JSON.stringify(reminders));
      assert(org.getTimetable(tmp).blocks.length === 1, 'block not persisted');
      let threw = null;
      try { org.addTimetableBlock(tmp, { title: 'x', day: 7, start: '09:00', end: '10:00' }); } catch (e) { threw = e; }
      assert(threw, 'day 7 accepted');
      threw = null;
      try { org.addTimetableBlock(tmp, { title: 'x', day: 1, start: '10:00', end: '09:00' }); } catch (e) { threw = e; }
      assert(threw, 'end-before-start accepted');
      org.deleteTimetableBlock(tmp, b.id);
      assert(org.getTimetable(tmp).blocks.length === 0, 'block not deleted');
      assert(org.listReminders(tmp).length === 0, 'reminder orphaned after block delete');
      return 'reminder created/moved/deleted with its block, never orphaned';
    });
    check('timetable: next occurrence is today if ahead, else next week', () => {
      // 2026-12-14 is a Monday.
      assert(org.nextTimetableDue(0, '09:00', '2026-12-14T08:00:00') === '2026-12-14T09:00',
        'later today should be today');
      assert(org.nextTimetableDue(0, '09:00', '2026-12-14T10:00:00') === '2026-12-21T09:00',
        'past today should roll to next week');
      assert(org.nextTimetableDue(6, '20:00', '2026-12-14T08:00:00') === '2026-12-20T20:00',
        'Sunday block from Monday');
      return 'Mon/Sun next-occurrence math verified';
    });
    check('study sets + attempts: save/list/delete, score validation', () => {
      const set = org.saveQuizSet(tmp, {
        title: 'Sorting', source: 'manual',
        cards: [{ front: 'Merge sort stable?', back: 'Yes' }, { front: '', back: 'dropped' }],
        quiz: [
          { question: 'Quicksort average?', choices: ['O(n)', 'O(n log n)'], answerIndex: 1, explanation: 'balanced' },
          { question: 'bad', choices: ['only'], answerIndex: 0 },
        ],
      });
      assert(set.cards.length === 1 && set.quiz.length === 1, 'invalid entries not dropped');
      assert(org.listQuizSets(tmp).length === 1, 'set not listed');
      const attempt = org.saveExamAttempt(tmp, {
        title: 'Sorting', source: 'quiz-set', correct: 1, total: 2,
        durationSec: 95, autoSubmitted: true, review: [{ question: 'q', correct: true }],
      });
      assert(attempt.percent === 50 && attempt.autoSubmitted === true, 'attempt mismatch');
      assert(org.listExamAttempts(tmp).length === 1, 'attempt not listed');
      let threw = null;
      try { org.saveExamAttempt(tmp, { correct: 3, total: 2 }); } catch (e) { threw = e; }
      assert(threw, 'score above total accepted');
      threw = null;
      try { org.saveQuizSet(tmp, { title: 'empty', cards: [], quiz: [] }); } catch (e) { threw = e; }
      assert(threw, 'empty set accepted');
      org.deleteQuizSet(tmp, set.id);
      assert(org.listQuizSets(tmp).length === 0, 'set not deleted');
      return 'sets/attempts persist; invalid entries dropped, bad scores refused';
    });
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }

  // Pure renderer logic (study.js) in a vm, like the draw engine.
  const src = readRepo('renderer/study-helpers.js');
  const sandbox = { window: {}, console };
  sandbox.window.window = sandbox.window;
  vm.createContext(sandbox);
  vm.runInContext(src, sandbox, { filename: 'renderer/study-helpers.js' });
  const S = sandbox.window.MacNotesStudyHelpers;
  check('toc: titles/headings/text boxes, levels, page fallback, dedupe', () => {
    assert(S && typeof S.buildToc === 'function', 'MacNotesStudyHelpers.buildToc missing');
    const toc = S.buildToc([
      { id: 'p1', title: 'Sorting', texts: [
        { x: 0, y: 200, text: '## Quicksort', fontSize: 17 },
        { x: 0, y: 40, text: 'Sorting', fontSize: 28 },
        { x: 0, y: 300, text: 'body text that is not a heading', fontSize: 16 },
      ] },
      { id: 'p2', texts: [{ x: 0, y: 10, text: 'Binary search trees', fontSize: 17 }] },
      { id: 'p3', texts: [], aiText: '# Hashing\nnotes' },
      { id: 'p4', texts: [] },
    ]);
    const texts = toc.map((e) => e.text + '@' + e.pageNumber + 'L' + e.level);
    assert(JSON.stringify(texts) === JSON.stringify([
      'Sorting@1L1', 'Quicksort@1L2', 'Binary search trees@2L1', 'Hashing@3L1', 'Page 4@4L1',
    ]), 'toc = ' + JSON.stringify(texts));
    return texts.join(' · ');
  });
  check('exam: notebook/cards/quiz questions + scoring incl. self-mark', () => {
    const nbQs = S.questionsFromNotebook({ pages: [
      { id: 'p1', title: 'Trees', texts: [{ x: 0, y: 0, text: 'BST inorder is sorted', fontSize: 16 }] },
    ] });
    assert(nbQs.length === 1 && nbQs[0].kind === 'blank' && /Trees/.test(nbQs[0].question) &&
      /inorder/.test(nbQs[0].expected), 'notebook question wrong: ' + JSON.stringify(nbQs));
    const quizQs = S.questionsFromQuiz([
      { question: '2+2?', choices: ['3', '4'], answerIndex: 1 },
      { question: 'bad', choices: ['x'], answerIndex: 0 },
    ]);
    const cardQs = S.questionsFromCards([{ front: 'Capital?', back: 'Hanoi' }]);
    const all = [...quizQs, ...cardQs, ...nbQs];
    const scored = S.scoreExam(all, [1, 'Hanoi', ''], [null, true, false]);
    assert(scored.correct === 2 && scored.total === 3 && scored.percent === 67 &&
      scored.answered === 2, 'score = ' + JSON.stringify(scored));
    assert(scored.review[0].correct && scored.review[1].correct && !scored.review[2].correct,
      'review correctness wrong');
    const unmarked = S.scoreExam(cardQs, ['Hanoi'], [null]);
    assert(unmarked.correct === 0, 'blank counted correct before self-mark');
    return 'choice auto-scored; blank needs self-mark; 2/3 = 67%';
  });
  check('exam: manual set parsing (Q/A/Answer/Why + Front :: Back)', () => {
    const parsed = S.parseQuizSetText([
      'Q: Average quicksort?', 'A) O(n)', 'B) O(n log n)', 'Answer: B', 'Why: balanced',
      '', 'Merge sort stable? :: Yes', 'Q: incomplete (no answer)', 'A) x', 'B) y',
    ].join('\n'));
    assert(parsed.quiz.length === 1 && parsed.quiz[0].answerIndex === 1 &&
      parsed.quiz[0].explanation === 'balanced', 'quiz parse: ' + JSON.stringify(parsed.quiz));
    assert(parsed.cards.length === 1 && parsed.cards[0].back === 'Yes', 'card parse wrong');
    assert(S.formatClock(65) === '01:05' && S.formatClock(3661) === '1:01:01', 'clock format');
    return 'incomplete question dropped; clock mm:ss / h:mm:ss';
  });
  check('goals/timetable pure helpers: percent, fireworks, drag move keeps duration', () => {
    assert(S.goalPercent({ target: 20, progress: 5 }) === 25, 'percent');
    assert(S.goalPercent({ target: 20, progress: 25 }) === 100, 'percent cap');
    assert(S.goalAchieved({ target: 20, progress: 20 }) === true, 'achieved at target');
    let seed = 42;
    const rand = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
    const parts = S.fireworkParticles(100, 100, 90, rand);
    assert(parts.length === 90 && parts.every((p) => p.life === 1 && p.color && isFinite(p.vx)),
      'firework particles malformed');
    const moved = S.movedBlock({ start: '09:00', end: '10:30' }, 3, '14:00');
    assert(moved.day === 3 && moved.start === '14:00' && moved.end === '15:30',
      'moved = ' + JSON.stringify(moved));
    return '25%/100% cap, 90 particles, 90-min block stays 90 min when dragged';
  });
  check('timetable proportional: geometry, lanes, bottom-edge resize', () => {
    // 09:30–12:00 on a 06:00 timeline at 64px/hour spans 2.5 hours.
    const geo = S.blockGeometry({ start: '09:30', end: '12:00' }, 360, 64);
    assert(geo.top === 224 && geo.height === 160 && geo.duration === 150,
      'geometry = ' + JSON.stringify(geo));
    const short = S.blockGeometry({ start: '12:30', end: '13:00' }, 360, 64);
    assert(short.top === 416 && short.height === 32, 'short geometry = ' + JSON.stringify(short));
    // Resize only moves the end, snapped to 5 min, 15-min floor.
    assert(S.resizedBlock({ start: '09:30', end: '12:00' }, 13 * 60 + 2).end === '13:00',
      'resize snap');
    assert(S.resizedBlock({ start: '09:30', end: '12:00' }, 9 * 60).end === '09:45',
      'resize floor');
    assert(S.resizedBlock({ start: '22:00', end: '23:00' }, 26 * 60).end === '23:59',
      'resize day clamp');
    // A dragged block keeps its duration and stays inside the day.
    const late = S.movedBlock({ start: '09:30', end: '12:00' }, 4, '23:00');
    assert(late.start === '21:29' && late.end === '23:59', 'moved clamp = ' + JSON.stringify(late));
    // Overlapping blocks split the column; a later solo block is full width.
    const lanes = S.timetableLanes([
      { id: 'a', start: '09:00', end: '11:00' },
      { id: 'b', start: '10:00', end: '12:00' },
      { id: 'c', start: '11:00', end: '12:30' },
      { id: 'd', start: '14:00', end: '15:00' },
    ]);
    assert(lanes.a.lanes === 2 && lanes.b.lanes === 2 && lanes.c.lanes === 2 &&
      lanes.a.lane !== lanes.b.lane && lanes.c.lane === lanes.a.lane,
      'lanes = ' + JSON.stringify(lanes));
    assert(lanes.d.lane === 0 && lanes.d.lanes === 1, 'solo lane = ' + JSON.stringify(lanes.d));
    // UI wiring for the proportional timeline + resize handle.
    const appJs = readRepo('renderer/app.js');
    const css = readRepo('renderer/styles.css');
    for (const needle of ['blockGeometry', 'timetableLanes', 'resizedBlock', 'tt-resize',
      'startBlockDrag', 'drag the bottom edge to resize']) {
      assert(appJs.includes(needle), needle + ' missing from app.js');
    }
    for (const sel of ['.tt-day-col{', '.tt-block{', '.tt-block-short{', '.tt-resize{']) {
      assert(css.includes(sel), sel + ' missing from styles.css');
    }
    return '09:30–12:00 = 160px at 64px/h, 30-min = 32px, resize/lanes/clamps ok';
  });
  check('study UI wiring: pinboard goals, exam, timetable, TOC entry points', () => {
    const html = readRepo('renderer/index.html');
    const appJs = readRepo('renderer/app.js');
    const css = readRepo('renderer/styles.css');
    for (const id of ['btn-add-goal', 'btn-timetable', 'btn-mock-exam', 'btn-toc',
      'btn-nb-exam', 'toc-panel', 'btn-toc-regen']) {
      assert(html.includes('id="' + id + '"'), id + ' missing from index.html');
    }
    assert(html.includes('src="study.js"'), 'study.js not loaded');
    for (const needle of ['goalCard', 'fireworks', 'timetableModal', 'examSetupModal',
      'renderToc', 'auto-submitted', 'Organizer.addTimetableBlock',
      'Organizer.saveExamAttempt', 'Organizer.updateGoal']) {
      assert(appJs.includes(needle), needle + ' missing from app.js');
    }
    for (const sel of ['.goal-card{', '.tt-grid{', '.exam-clock{', '.toc-panel{', '.fireworks-canvas{']) {
      assert(css.includes(sel), sel + ' missing from styles.css');
    }
    return 'buttons/panel + modals + CSS all present';
  });
}


// ------------------------------------------------------- (l) ink + reading
function inkReadingChecks() {
  const draw = require(path.join(repoRoot, 'renderer', 'draw.js'));
  const ink = require(path.join(repoRoot, 'renderer', 'ink-reading.js'));

  check('calligraphy: multiple nib styles with distinct characters', () => {
    const nibs = draw.CALLIGRAPHY_NIBS;
    assert(nibs.length >= 4, 'only ' + nibs.length + ' nibs');
    const ids = nibs.map((n) => n.id);
    assert(new Set(ids).size === ids.length, 'duplicate nib ids');
    for (const id of ['flat', 'brush', 'pointed']) assert(ids.includes(id), 'missing nib ' + id);
    assert(draw.calligraphyNib('nope').id === nibs[0].id, 'unknown nib should fall back');
    assert(draw.TOOLS.includes('calligraphy'), 'calligraphy not in TOOLS');
    return nibs.map((n) => n.label).join(' / ');
  });

  check('calligraphy: flat nib is directional, brush is pressure-led', () => {
    const across = draw.calligraphyWidth(3, 0.6, 0.2, (35 + 90) * Math.PI / 180, 'flat');
    const along = draw.calligraphyWidth(3, 0.6, 0.2, 35 * Math.PI / 180, 'flat');
    assert(across > along * 3, `flat across ${across.toFixed(1)} vs along ${along.toFixed(1)}`);
    const light = draw.calligraphyWidth(3, 0.1, 0.2, 0, 'brush');
    const heavy = draw.calligraphyWidth(3, 1, 0.2, 0, 'brush');
    assert(heavy > light * 3, `brush pressure ${light.toFixed(1)} -> ${heavy.toFixed(1)}`);
    const slowW = draw.calligraphyWidth(3, 0.6, 0, 1, 'flat');
    const fastW = draw.calligraphyWidth(3, 0.6, 2.5, 1, 'flat');
    assert(fastW < slowW, 'fast writing should thin the line');
    return `flat ${along.toFixed(1)}..${across.toFixed(1)}px by direction; brush ${light.toFixed(1)}..${heavy.toFixed(1)}px by pressure`;
  });

  check('calligraphy: ink colour shifts with writing speed', () => {
    const slow = draw.calligraphyInkColor('#7048E8', 0, 0.8, 'flat');
    const mid = draw.calligraphyInkColor('#7048E8', 0.7, 0.5, 'flat');
    const fast = draw.calligraphyInkColor('#7048E8', 2.2, 0.3, 'flat');
    assert(slow !== mid && mid !== fast && slow !== fast, 'no gradient: ' + [slow, mid, fast]);
    const lSlow = draw.hexToHsl(slow).l, lFast = draw.hexToHsl(fast).l;
    assert(lFast > lSlow + 0.08, `fast ink should be lighter (${lSlow.toFixed(2)} -> ${lFast.toFixed(2)})`);
    assert(Math.abs(draw.hexToHsl(fast).h - draw.hexToHsl(slow).h) > 8, 'hue should travel');
    // A stroke that starts slow and ends fast bakes a multi-colour gradient.
    const pts = Array.from({ length: 24 }, (_, i) => ({
      x: 60 + i * 12, y: 200, p: 0.65, t: i < 12 ? i * 90 : 1080 + (i - 12) * 7,
    }));
    const baked = draw.computeCalligraphyPoints(pts, 3, 'brush', '#C65D7B');
    const colours = new Set(baked.map((q) => q.c));
    assert(colours.size >= 3, 'baked gradient has only ' + colours.size + ' colours');
    assert(baked[0].w < baked[10].w, 'entry should taper');
    assert(baked[baked.length - 1].w < baked[14].w, 'exit should taper');
    return `slow ${slow} -> fast ${fast}; ${colours.size} colours baked along one stroke`;
  });

  check('calligraphy: engine stroke bakes nib/width/colour, eraser splits it', () => {
    const handlers = {};
    const ctx = {
      beginPath() {}, moveTo() {}, lineTo() {}, quadraticCurveTo() {},
      stroke() {}, clearRect() {}, setTransform() {}, save() {}, restore() {},
      closePath() {}, ellipse() {}, arc() {}, fill() {}, fillRect() {},
    };
    const canvas = {
      style: {}, width: 0, height: 0, offsetLeft: 0, offsetTop: 0,
      getContext: () => ctx,
      addEventListener: (name, fn) => { handlers[name] = fn; },
      setPointerCapture() {},
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 794, height: 1123 }),
    };
    const engine = new draw.DrawEngine(canvas, {});
    engine.setTool('calligraphy');
    assert(engine.setCalligraphyNib('brush') === 'brush', 'nib setter failed');
    const ev = (x, y, t, p) => ({
      clientX: x, clientY: y, pressure: p, timeStamp: t, pointerId: 1,
      pointerType: 'pen', button: 0, preventDefault() {},
    });
    handlers.pointerdown(ev(80, 200, 0, 0.4));
    for (let i = 1; i <= 10; i++) handlers.pointermove(ev(80 + i * 22, 200, i * 90, 0.7));
    for (let i = 1; i <= 10; i++) handlers.pointermove(ev(300 + i * 22, 200, 900 + i * 7, 0.4));
    handlers.pointerup(ev(520, 200, 980, 0.4));
    const strokes = engine.getStrokes();
    assert(strokes.length === 1 && strokes[0].tool === 'calligraphy' && strokes[0].nib === 'brush',
      'stroke not stored as calligraphy/brush: ' + JSON.stringify(strokes[0] || {}).slice(0, 120));
    assert(strokes[0].points.every((q) => q.w > 0 && /^#[0-9A-F]{6}$/i.test(q.c)),
      'points missing baked w/c');
    assert(new Set(strokes[0].points.map((q) => q.c)).size >= 2, 'no colour gradient on stroke');
    assert(!('_smoothVel' in strokes[0]), 'transient velocity leaked into saved stroke');
    const saved = JSON.parse(JSON.stringify(strokes));
    engine.loadStrokes(saved);
    assert(JSON.stringify(engine.getStrokes()) === JSON.stringify(saved), 'JSON round-trip changed stroke');
    engine.setSize(10);
    assert(engine.eraseAt(300, 200) === true, 'eraser did not touch calligraphy stroke');
    const pieces = engine.getStrokes();
    assert(pieces.length === 2 && pieces.every((q) => q.tool === 'calligraphy' && q.nib === 'brush'),
      'erased pieces lost calligraphy identity: ' + pieces.length);
    return 'pointer stroke stored with gradient; eraser split keeps nib + colours';
  });

  check('paste: auto-trim removes whitespace/borders, keeps content', () => {
    const W = 60, H = 44;
    const data = new Uint8ClampedArray(W * H * 4);
    for (let i = 0; i < W * H; i++) data.set([252, 250, 248, 255], i * 4);
    for (let y = 12; y < 30; y++) for (let x = 15; x < 45; x++) data.set([190, 40, 60, 255], (y * W + x) * 4);
    const bounds = ink.findTrimBounds(data, W, H, { pad: 2 });
    assert(bounds.x === 13 && bounds.y === 10 && bounds.w === 34 && bounds.h === 22,
      'trim bounds wrong: ' + JSON.stringify(bounds));
    // Transparent margin trims too; an all-background image is null.
    const clear = new Uint8ClampedArray(W * H * 4);
    assert(ink.findTrimBounds(clear, W, H) === null, 'empty image should trim to null');
    const fit = ink.fitWithin(2400, 1200, 654, 843, { upscale: true });
    assert(fit.w === 654 && fit.h === 327, 'fitWithin wrong: ' + JSON.stringify(fit));
    const place = ink.centeredPlacement(fit.w, fit.h, 794, 1123);
    assert(place.x >= 0 && place.x + fit.w <= 794 && place.y >= 0, 'placement off page');
    return 'border trimmed to content+pad; fitted + centred on A4 page';
  });

  check('insert image: aspect + natural size kept (wide/tall/square), fitted if huge', () => {
    // Page is 794x1123; insert must behave like paste, never the old
    // fixed 320x220 squeeze.
    const wide = ink.insertedImageSize(1600, 400, 794, 1123);
    assert(wide.w === 654 && wide.h === 164, 'wide insert wrong: ' + JSON.stringify(wide));
    const tall = ink.insertedImageSize(400, 1600, 794, 1123);
    assert(tall.h === 843 && tall.w === 211, 'tall insert wrong: ' + JSON.stringify(tall));
    const square = ink.insertedImageSize(500, 500, 794, 1123);
    assert(square.w === 500 && square.h === 500, 'square insert should stay natural: ' + JSON.stringify(square));
    const natural = ink.insertedImageSize(320, 200, 794, 1123);
    assert(natural.w === 320 && natural.h === 200, 'natural size not kept: ' + JSON.stringify(natural));
    const small = ink.insertedImageSize(60, 30, 794, 1123);
    assert(small.w === 180 && small.h === 90, 'small insert should lift to 180 wide, same ratio: ' + JSON.stringify(small));
    const huge = ink.insertedImageSize(8000, 6000, 794, 1123);
    assert(huge.w <= 654 && huge.h <= 843, 'huge insert overflows page: ' + JSON.stringify(huge));
    for (const [sw, sh, s] of [[1600, 400, wide], [400, 1600, tall], [500, 500, square],
      [320, 200, natural], [60, 30, small], [8000, 6000, huge]]) {
      assert(Math.abs(s.w / s.h - sw / sh) < 0.02,
        `aspect changed ${sw}x${sh} -> ${s.w}x${s.h}`);
      assert(!(s.w === 320 && s.h === 220), 'old fixed squeeze size returned');
    }
    // Corner resize keeps the ratio exactly, even shrinking a very
    // wide image (old 24px height floor stretched it) or growing a
    // tall one past the page bottom.
    const shrunk = ink.resizedImageSize(654, 65.4, 40, 714, 1043);
    assert(shrunk.w === 40 && Math.abs(shrunk.h - 4) < 0.01,
      'wide shrink stretched: ' + JSON.stringify(shrunk));
    const grown = ink.resizedImageSize(211, 843, 900, 714, 1043);
    assert(grown.h <= 1043 && Math.abs(grown.w / grown.h - 211 / 843) < 0.001,
      'tall grow stretched/overflowed: ' + JSON.stringify(grown));
    const mid = ink.resizedImageSize(320, 200, 480, 714, 1043);
    assert(mid.w === 480 && mid.h === 300, 'plain resize wrong: ' + JSON.stringify(mid));
    // Wiring: insert-from-file (page + whiteboard) sizes from the
    // decoded picture, and no fixed squeeze size remains in app.js.
    const appJs = fs.readFileSync(path.join(repoRoot, 'renderer', 'app.js'), 'utf8');
    for (const needle of ['insertedSizeFor', 'InkReading.insertedImageSize',
      'InkReading.resizedImageSize', 'naturalWidth']) {
      assert(appJs.includes(needle), 'app.js missing ' + needle);
    }
    assert(!/x: 80, y: 80, w: 320/.test(appJs) && !/w: 340, h: 240/.test(appJs),
      'fixed insert size still in app.js');
    return 'wide 654x164, tall 211x843, square/natural untouched, huge fitted; resize ratio locked';
  });

  check('stickers: background removal clears edges, keeps interior', () => {
    const W = 40, H = 40;
    const data = new Uint8ClampedArray(W * H * 4);
    for (let i = 0; i < W * H; i++) data.set([255, 255, 255, 255], i * 4);
    // Red ring with a white centre: centre shares the bg colour but
    // is not edge-connected, so it must survive.
    for (let y = 10; y < 30; y++) for (let x = 10; x < 30; x++) {
      if (x < 14 || x >= 26 || y < 14 || y >= 26) data.set([200, 30, 30, 255], (y * W + x) * 4);
    }
    const out = ink.removeBackgroundEdges(data, W, H, { tolerance: 42 });
    assert(out.removed > 800, 'removed only ' + out.removed);
    assert(data[3] === 0, 'corner not cleared');
    assert(data[(20 * W + 20) * 4 + 3] === 255, 'interior white was eaten');
    assert(data[(12 * W + 20) * 4 + 3] === 255, 'subject was eaten');
    const crop = ink.cropRectFromFractions(200, 100, { left: 0.1, right: 0.2, top: 0.25, bottom: 0.25 });
    assert(crop.x === 20 && crop.w === 140 && crop.y === 25 && crop.h === 50,
      'crop rect wrong: ' + JSON.stringify(crop));
    return 'edge flood-fill only; crop fractions map to pixels';
  });

  check('stickers: library validation + settings persistence', () => {
    const good = 'data:image/png;base64,iVBORw0KGgo=';
    const clean = ink.normalizeCustomStickers([
      { id: 'a', name: ' Cat ', dataUrl: good, createdAt: 5 },
      { id: 'b', dataUrl: 'https://example.com/x.png' },
      { id: 'c', dataUrl: 'data:text/html;base64,PHNjcmlwdD4=' },
      null, 'junk',
    ]);
    assert(clean.length === 1 && clean[0].name === 'Cat', 'junk not filtered: ' + JSON.stringify(clean));
    const storage = require(path.join(repoRoot, 'main', 'storage.js'));
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'macnotes-qa-ink-'));
    try {
      storage.saveSettings(tmp, { customStickers: clean });
      assert(storage.getSettings(tmp).customStickers.length === 1, 'library not persisted');
      const after = storage.saveSettings(tmp, { autoBackup: true });
      assert(after.customStickers.length === 1, 'unrelated settings patch dropped the library');
      const bad = storage.saveSettings(tmp, { customStickers: [{ dataUrl: 'javascript:alert(1)' }] });
      assert(bad.customStickers.length === 0, 'non-image sticker accepted by storage');
    } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
    return 'only image data URLs saved; library survives other settings patches';
  });

  check('reading: swipe/step/sound plan', () => {
    assert(ink.swipeDirection(-90, 12) === 1, 'swipe left should be next');
    assert(ink.swipeDirection(90, 12) === -1, 'swipe right should be prev');
    assert(ink.swipeDirection(-20, 4) === 0, 'nudge should not flip');
    assert(ink.swipeDirection(-90, 120) === 0, 'vertical drag should not flip');
    assert(ink.readingStep(0, -1, 5) === 0 && ink.readingStep(4, 1, 5) === 4 &&
      ink.readingStep(2, 1, 5) === 3, 'readingStep clamp wrong');
    const plan = ink.paperSoundPlan();
    assert(plan.duration > 0.2 && plan.duration < 1, 'sound duration odd');
    assert(plan.gain[0].v === 0 && plan.gain[plan.gain.length - 1].v === 0,
      'sound envelope must start/end silent (no click)');
    assert(Math.max(...plan.filterHz.map((k) => k.v)) > plan.filterHz[0].v,
      'filter should sweep up as the leaf lifts');
    return 'swipe left/right flip, scrolls do not; paper sound is click-free';
  });

  check('ink + reading: UI wiring present', () => {
    const html = fs.readFileSync(path.join(repoRoot, 'renderer', 'index.html'), 'utf8');
    const appJs = fs.readFileSync(path.join(repoRoot, 'renderer', 'app.js'), 'utf8');
    const css = fs.readFileSync(path.join(repoRoot, 'renderer', 'styles.css'), 'utf8');
    for (const needle of ['data-tool="calligraphy"', 'id="nib-select"', 'id="btn-reading"',
      'id="reading-mode"', 'id="btn-reading-sound"', 'ink-reading.js']) {
      assert(html.includes(needle), 'index.html missing ' + needle);
    }
    for (const needle of ['insertPastedImage', "addEventListener('paste'",
      'stickerCreatorModal', 'placeCustomSticker', 'saveCustomStickers',
      'openReading', 'turnReading', 'playPaperSound', 'requestFullscreen']) {
      assert(appJs.includes(needle), 'app.js missing ' + needle);
    }
    assert(css.includes('.reading-leaf.next') && css.includes('@keyframes reading-flip-next'),
      'reading flip CSS missing');
    assert(css.includes('.custom-sticker-grid'), 'sticker library CSS missing');
    return 'calligraphy + nib picker, paste, sticker library, reading overlay wired';
  });
}

async function wellnessChecks() {
  const wellness = require(path.join(repoRoot, 'main', 'wellness.js'));
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'macnotes-qa-wellness-'));
  try {
    await check('wellness: fresh summary = zero stats, all badges locked with progress', () => {
      const out = wellness.getSummary(tmp, { today: '2026-12-13' });
      assert(out.stats.studyDays === 0 && out.stats.currentStreak === 0, JSON.stringify(out.stats));
      assert(out.badges.length === wellness.BADGES.length && out.badges.length >= 12,
        'badge count = ' + out.badges.length);
      assert(out.badges.every((b) => !b.unlocked && b.progress === 0), 'fresh badges must be locked');
      assert(out.decorations.length === 0 && out.moodToday === null, 'fresh room/prompt state wrong');
      const metrics = new Set(out.badges.map((b) => b.metric));
      for (const m of ['studyDays', 'longestStreak', 'pages', 'flashcards', 'timerMinutes', 'moodDays']) {
        assert(metrics.has(m), 'no badge for metric ' + m);
      }
      const decors = new Set(out.badges.map((b) => b.decor));
      assert(decors.size === out.badges.length, 'each badge must unlock its own decoration');
      return out.badges.length + ' badges across days/streak/pages/cards/timer/mood';
    });
    await check('wellness: study streaks (current tolerates not-yet-studied today)', () => {
      for (const day of ['2026-12-08', '2026-12-09', '2026-12-10', '2026-12-12']) {
        wellness.recordActivity(tmp, 'study', null, { today: day });
      }
      let out = wellness.getSummary(tmp, { today: '2026-12-13' });
      assert(out.stats.studyDays === 4 && out.stats.longestStreak === 3, JSON.stringify(out.stats));
      assert(out.stats.currentStreak === 1, 'current streak from yesterday = ' + out.stats.currentStreak);
      out = wellness.recordActivity(tmp, 'study', null, { today: '2026-12-13' });
      assert(out.stats.currentStreak === 2, 'current streak after today = ' + out.stats.currentStreak);
      const streak3 = out.badges.find((b) => b.id === 'streak-3');
      assert(streak3.unlocked && out.decorations.includes('star-rug'), 'streak-3 badge/decor missing');
      return 'longest 3, current 1 -> 2, star rug unlocked';
    });
    await check('wellness: page activity dedupes by page id, unlocks at milestones', () => {
      let out = wellness.recordActivity(tmp, 'page', 'page-1', { today: '2026-12-13' });
      out = wellness.recordActivity(tmp, 'page', 'page-1', { today: '2026-12-13' });
      assert(out.stats.pages === 1, 'same page counted twice: ' + out.stats.pages);
      for (let i = 2; i <= 10; i++) {
        out = wellness.recordActivity(tmp, 'page', 'page-' + i, { today: '2026-12-13' });
      }
      assert(out.stats.pages === 10, 'pages = ' + out.stats.pages);
      assert(out.newlyUnlocked.includes('pages-10'), 'pages-10 not newly unlocked: ' + out.newlyUnlocked);
      assert(out.decorations.includes('wall-art'), 'wall art decoration missing');
      const again = wellness.getSummary(tmp, { today: '2026-12-13' });
      assert(again.newlyUnlocked.length === 0, 'unlock must only be announced once');
      assert(again.badges.find((b) => b.id === 'pages-10').unlockedAt, 'unlockedAt not stamped');
      return '10 unique pages, wall art unlocked once';
    });
    await check('wellness: flashcard + timer activity, bad input rejected', () => {
      let out = wellness.recordActivity(tmp, 'flashcard', 25, { today: '2026-12-13' });
      assert(out.stats.flashcards === 25 && out.decorations.includes('cat-toy'), JSON.stringify(out.stats));
      out = wellness.recordActivity(tmp, 'timer', 25, { today: '2026-12-13' });
      out = wellness.recordActivity(tmp, 'timer', 35, { today: '2026-12-13' });
      assert(out.stats.timerMinutes === 60 && out.stats.timerHours === 1, JSON.stringify(out.stats));
      assert(out.decorations.includes('pink-lamp-shade'), 'lamp shade decoration missing');
      for (const [kind, value] of [['timer', 0], ['timer', 99999], ['flashcard', -1], ['page', ''], ['nope', 1]]) {
        let threw = null;
        try { wellness.recordActivity(tmp, kind, value, { today: '2026-12-13' }); } catch (e) { threw = e; }
        assert(threw, kind + '/' + value + ' should be rejected');
      }
      const timer5 = out.badges.find((b) => b.id === 'timer-5h');
      assert(!timer5.unlocked && timer5.value === 60 && timer5.target === 300, 'timer-5h progress wrong');
      return '25 cards -> cat toy; 60 focus minutes -> pink lamp shade';
    });
    await check('wellness: mood diary set/month/average/clear + prompt dismissal', () => {
      let out = wellness.setMood(tmp, '2026-12-13', 5, 'Great revision day', { today: '2026-12-13' });
      assert(out.moodToday && out.moodToday.score === 5, 'moodToday missing');
      wellness.setMood(tmp, '2026-12-11', 3, '', { today: '2026-12-13' });
      wellness.setMood(tmp, '2026-12-12', 4, 'Okay-ish', { today: '2026-12-13' });
      wellness.setMood(tmp, '2026-11-30', 2, '', { today: '2026-12-13' });
      const month = wellness.getMoodMonth(tmp, '2026-12');
      assert(month.entries.length === 3, 'December entries = ' + month.entries.length);
      assert(month.average === 4, 'average = ' + month.average);
      assert(month.counts[5] === 1 && month.counts[3] === 1, JSON.stringify(month.counts));
      assert(month.moods.length === 5 && month.moods[4].face, 'smiley scale missing');
      let threw = null;
      try { wellness.setMood(tmp, '2026-12-13', 9, ''); } catch (e) { threw = e; }
      assert(threw, 'score 9 should be rejected');
      threw = null;
      try { wellness.setMood(tmp, '13-12-2026', 3, ''); } catch (e) { threw = e; }
      assert(threw, 'bad date should be rejected');
      out = wellness.dismissMoodPrompt(tmp, { today: '2026-12-14' });
      assert(out.moodPromptDismissed === true, 'dismissal not recorded');
      const next = wellness.getSummary(tmp, { today: '2026-12-14' });
      assert(next.moodPromptDismissed === true && next.moodToday === null,
        'prompt state for the dismissed day wrong');
      const dayAfter = wellness.getSummary(tmp, { today: '2026-12-15' });
      assert(dayAfter.moodPromptDismissed === false, 'dismissal must only last one day');
      wellness.setMood(tmp, '2026-12-13', 0, '', { today: '2026-12-13' });
      assert(wellness.getMoodMonth(tmp, '2026-12').entries.length === 2, 'clear did not remove the day');
      return 'month view data, average, one-day dismissal, clear all verified';
    });
    await check('wellness: UI wiring (Journey button/panel, prompt, room items, hooks)', () => {
      const html = readRepo('renderer/index.html');
      const app = readRepo('renderer/app.js');
      const panel = readRepo('renderer/wellness.js');
      const pixel = readRepo('renderer/pixel-home.js');
      assert(html.includes('id="btn-journey"') && html.includes('id="zone-journey"') &&
        html.includes('id="mood-prompt"'), 'Journey button/panel/prompt missing from index.html');
      assert(html.indexOf('src="wellness.js"') > html.indexOf('src="ai.js"') &&
        html.indexOf('src="wellness.js"') < html.indexOf('src="app.js"'),
        'wellness.js must load after ai.js, before app.js');
      assert(app.includes('MacNotesWellness.init') && app.includes("record('study')") &&
        app.includes("record('page'"), 'app.js activity hooks missing');
      for (const label of ['Badges', 'Mood diary', 'Focus timer', 'How are you feeling today']) {
        assert(panel.includes(label), 'Journey panel missing: ' + label);
      }
      for (const badge of wellness.BADGES) {
        assert(pixel.includes("hasItem('" + badge.decor + "')"),
          'pixel room does not draw decoration: ' + badge.decor);
      }
      assert(pixel.includes('d.decorations'), 'PixelHome.setData ignores decorations');
      return 'button, panel, prompt, hooks and all ' + wellness.BADGES.length + ' room items wired';
    });
    await check('wellness: decor place/store, glow, watering, wall-art photo persist', () => {
      // wall-art + sprout + pink-lamp-shade are unlocked by earlier checks
      let out = wellness.setDecorStored(tmp, 'wall-art', true, { today: '2026-12-13' });
      assert(!out.decorations.includes('wall-art'), 'stored decor still in room list');
      const badge = out.badges.find((b) => b.decor === 'wall-art');
      assert(badge.unlocked && badge.stored, 'storing must keep the badge unlocked');
      out = wellness.getSummary(tmp, { today: '2026-12-14' }); // restart re-read
      assert(!out.decorations.includes('wall-art') &&
        out.decorState.stored.includes('wall-art'), 'stored state did not persist');
      out = wellness.setDecorStored(tmp, 'wall-art', false, { today: '2026-12-14' });
      assert(out.decorations.includes('wall-art'), 'placed decor missing from room list');
      let threw = null;
      try { wellness.setDecorStored(tmp, 'trophy', true, { today: '2026-12-14' }); } catch (e) { threw = e; }
      assert(threw && /not unlocked/.test(threw.message), 'storing a locked decor must fail');
      threw = null;
      try { wellness.setDecorStored(tmp, 'nope', true); } catch (e) { threw = e; }
      assert(threw && /Unknown decoration/.test(threw.message), 'unknown decor must fail');
      // glow: defaults keep the old look, toggle persists
      assert(out.decorState.glow['pink-lamp-shade'] === true &&
        out.decorState.glow['sun-catcher'] === false, 'glow defaults wrong');
      out = wellness.toggleDecorGlow(tmp, 'pink-lamp-shade', { today: '2026-12-14' });
      assert(out.glowOn === false && out.decorState.glow['pink-lamp-shade'] === false,
        'glow toggle off failed');
      out = wellness.getSummary(tmp, { today: '2026-12-15' });
      assert(out.decorState.glow['pink-lamp-shade'] === false, 'glow state did not persist');
      wellness.toggleDecorGlow(tmp, 'pink-lamp-shade', { today: '2026-12-15' });
      // watering: growth counts distinct days only
      out = wellness.waterPlant(tmp, 'sprout', { today: '2026-12-15' });
      assert(out.watered.growth === 1 && out.watered.stage === 1 && !out.watered.alreadyToday,
        'first watering wrong: ' + JSON.stringify(out.watered));
      out = wellness.waterPlant(tmp, 'sprout', { today: '2026-12-15' });
      assert(out.watered.growth === 1 && out.watered.alreadyToday,
        'same-day watering must not grow');
      out = wellness.waterPlant(tmp, 'sprout', { today: '2026-12-16' });
      assert(out.watered.growth === 2 &&
        out.decorState.plants.sprout.lastWatered === '2026-12-16', 'next-day growth wrong');
      out = wellness.getSummary(tmp, { today: '2026-12-17' });
      assert(out.decorState.plants.sprout.growth === 2, 'plant growth did not persist');
      // wall-art photo: file under userData, dataUrl handed back, clear removes
      const png1px = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8Xw8AAwMCAO+ip1sAAAAASUVORK5CYII=';
      out = wellness.setWallArt(tmp, png1px, { today: '2026-12-17' });
      assert(out.decorState.wallArt === png1px, 'wall-art photo not returned');
      assert(fs.existsSync(path.join(tmp, 'decor', 'wall-art.png')), 'wall-art file missing');
      out = wellness.getSummary(tmp, { today: '2026-12-18' });
      assert(out.decorState.wallArt === png1px, 'wall-art photo did not persist');
      threw = null;
      try { wellness.setWallArt(tmp, 'data:text/plain;base64,aGk='); } catch (e) { threw = e; }
      assert(threw, 'non-image wall art must fail');
      out = wellness.clearWallArt(tmp, { today: '2026-12-18' });
      assert(out.decorState.wallArt === null &&
        !fs.existsSync(path.join(tmp, 'decor', 'wall-art.png')), 'wall-art clear failed');
      // decor state survives unrelated writes (mood/activity read-modify-write)
      wellness.setDecorStored(tmp, 'sprout', true, { today: '2026-12-18' });
      wellness.setMood(tmp, '2026-12-18', 4, '', { today: '2026-12-18' });
      out = wellness.getSummary(tmp, { today: '2026-12-18' });
      assert(out.decorState.stored.includes('sprout') &&
        out.decorState.plants.sprout.growth === 2,
        'decor state wiped by an unrelated wellness write');
      wellness.setDecorStored(tmp, 'sprout', false, { today: '2026-12-18' });
      return 'store/place + badge kept, glow, watering growth, photo file all persist';
    });
    await check('ai: mind map JSON parsed, capped and validated (mocked)', async () => {
      const ai = require(path.join(repoRoot, 'main', 'ai.js'));
      const aiTmp = fs.mkdtempSync(path.join(os.tmpdir(), 'macnotes-qa-mindmap-'));
      try {
        ai.setAiKey(aiTmp, 'TESTKEY-fake-1234567890');
        const payload = '```json\n' + JSON.stringify({
          title: 'Sorting',
          children: [
            { label: 'Quicksort', detail: 'pivot + partition', children: [
              { label: 'Average O(n log n)' }, { label: 'Worst O(n^2)' }, { label: '' }] },
            { label: 'Merge sort', children: [{ label: 'Stable' }, { label: 'O(n) space' }] },
          ],
        }) + '\n```';
        let seenBody = null;
        const fetchImpl = async (url, opts) => {
          seenBody = JSON.parse(opts.body);
          return { ok: true, status: 200,
            json: async () => ({ candidates: [{ content: { parts: [{ text: payload }] } }] }) };
        };
        const out = await ai.makeMindMap(aiTmp,
          { scope: 'notebook', title: 'DSA', text: 'Sorting notes' }, { fetchImpl });
        assert(out.map.title === 'Sorting' && out.map.children.length === 2, JSON.stringify(out.map));
        assert(out.map.children[0].children.length === 2, 'empty-label node not dropped');
        assert(seenBody.generationConfig.responseMimeType === 'application/json',
          'JSON response mode not requested');
        assert(/mind map/.test(seenBody.contents[0].parts[0].text), 'mind map prompt missing');
        let threw = null;
        try { ai.parseMindMap('{"title":"x","children":[]}'); } catch (e) { threw = e; }
        assert(threw, 'branchless map should be rejected');
        threw = null;
        try { ai.parseMindMap('not json'); } catch (e) { threw = e; }
        assert(threw && /unexpected format/.test(threw.message), 'garbage should be rejected');
        let deep = { label: 'leaf' };
        for (let i = 0; i < 12; i++) deep = { label: 'level ' + i, children: [deep, deep] };
        const capped = ai.parseMindMap(JSON.stringify({ title: 'Deep', children: [deep] }));
        let depth = 0; let node = capped.children[0];
        while (node && node.children) { depth++; node = node.children[0]; }
        assert(depth <= 3, 'depth cap failed: ' + depth);
        return 'tree validated, empty nodes dropped, depth capped, garbage rejected';
      } finally {
        fs.rmSync(aiTmp, { recursive: true, force: true });
      }
    });
    await check('ai: mind map layout (radial + tree + collapse) and panel wiring', () => {
      const sandbox = { window: {}, console };
      vm.createContext(sandbox);
      vm.runInContext(readRepo('renderer/ai.js'), sandbox, { filename: 'renderer/ai.js' });
      const layoutMindMap = sandbox.window.MacNotesAI._internals.layoutMindMap;
      assert(typeof layoutMindMap === 'function', 'layoutMindMap not exported');
      const map = { title: 'Sorting', children: [
        { label: 'Quicksort', children: [{ label: 'Pivot' }, { label: 'Partition' }] },
        { label: 'Merge sort', children: [{ label: 'Stable' }] },
        { label: 'Heap sort', children: [] },
      ] };
      const radial = layoutMindMap(map, 'radial', new Set());
      assert(radial.nodes.length === 7 && radial.edges.length === 6,
        `radial ${radial.nodes.length} nodes / ${radial.edges.length} edges`);
      assert(radial.nodes[0].x === 0 && radial.nodes[0].y === 0, 'root not centred');
      const branchAngles = radial.nodes.filter((n) => n.depth === 1)
        .map((n) => Math.atan2(n.y / 0.82, n.x));
      assert(new Set(branchAngles.map((a) => a.toFixed(2))).size === 3, 'branches not spread radially');
      const tree = layoutMindMap(map, 'tree', new Set());
      assert(tree.nodes.length === 7, 'tree node count wrong');
      assert(tree.nodes.filter((n) => n.depth === 2).every((n) => n.x === 460),
        'tree depth columns wrong');
      const collapsed = layoutMindMap(map, 'radial', new Set([map.children[0]]));
      assert(collapsed.nodes.length === 5, 'collapse did not fold the branch: ' + collapsed.nodes.length);
      const panel = readRepo('renderer/ai.js');
      for (const label of ['Mind map', 'Export PNG', 'Save into notebook', 'Radial', 'Tree']) {
        assert(panel.includes(label), 'AI panel missing mind map control: ' + label);
      }
      assert(panel.includes("callAi('mindmap'"), 'mind map does not call the AI bridge');
      return 'radial sectors, tree columns, collapse and controls verified';
    });
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

// ------------------------------------------------- (k) in-app updater
// All network is mocked fetch; all filesystem work happens in temp
// dirs. The end-to-end install uses a real zip of a fake .app.

/* (l) subject leaderboard + scheduled versioned backups + morning
   quote: activity aggregation (month vs all-time, page-edit dedupe,
   heartbeat clamp, deleted notebooks drop off), backup naming /
   rotation policy (keep 24 recent + 7 daily) / due check / restore
   with safety copy + secret preservation / unsafe-zip refusal, quote
   determinism + shuffle, and UI wiring. */
function rankBackupQuoteChecks() {
  const storage = require(path.join(repoRoot, 'main', 'storage.js'));
  const activity = require(path.join(repoRoot, 'main', 'activity.js'));
  const backup = require(path.join(repoRoot, 'main', 'backup.js'));
  const quotes = require(path.join(repoRoot, 'renderer', 'quotes.js'));
  const baseDir = fs.mkdtempSync(path.join(os.tmpdir(), 'macnotes-rank-'));
  const bc = storage.createBookcase(baseDir, 'Study');
  const dsa = storage.createNotebook(baseDir, bc.id, 'DSA');
  const oop = storage.createNotebook(baseDir, bc.id, 'OOP');
  const now = new Date();

  check('rank: leaderboard ranks subjects, legacy heartbeat lumped to Uncategorized', () => {
    const org = require(path.join(repoRoot, 'main', 'organizer.js'));
    // Legacy per-notebook heartbeat time (pre-1.1 activity.json).
    assert(activity.recordStudy(baseDir, bc.id, dsa.id, 3600, now).credited === 300,
      'a single heartbeat must credit at most 300s');
    for (let i = 0; i < 11; i++) activity.recordStudy(baseDir, bc.id, dsa.id, 300, now);
    activity.recordStudy(baseDir, bc.id, oop.id, 300, now);
    // New time: hand-picked subject timer sessions only.
    org.logStudySession(baseDir, { mode: 'countdown', seconds: 3600,
      completed: true, category: 'DSA', endedAt: now.toISOString() });
    org.logStudySession(baseDir, { mode: 'stopwatch', seconds: 1800,
      completed: false, category: 'OOP', endedAt: now.toISOString() });
    const board = storage.getLeaderboard(baseDir, 'month');
    assert(board.rows.length === 3 && board.rows[0].category === 'Uncategorized' &&
      board.rows[0].studyMinutes === 65,
      'legacy 65m must lump into Uncategorized: ' + JSON.stringify(board.rows));
    assert(board.rows[1].category === 'DSA' && board.rows[1].studyMinutes === 60 &&
      board.rows[2].category === 'OOP' && board.rows[2].studyMinutes === 30,
      'subject rows wrong: ' + JSON.stringify(board.rows));
    assert(board.rows.every((r) => r.pagesEdited === undefined && r.score === undefined &&
      r.title === r.category),
      'notebook rows / page points must be gone: ' + JSON.stringify(board.rows));
    assert(board.totals.studyMinutes === 155, 'total minutes = ' + board.totals.studyMinutes);
    return 'Uncategorized 65m legacy; DSA 60m; OOP 30m; no notebook/page points';
  });

  check('rank: pages edited no longer affect the leaderboard', () => {
    const page = storage.getNotebook(baseDir, bc.id, dsa.id).pages[0];
    storage.savePage(baseDir, bc.id, dsa.id, { ...page, texts: [{ id: 't1', text: 'a' }] });
    const p2 = storage.addPage(baseDir, bc.id, dsa.id, 'blank', null);
    storage.savePage(baseDir, bc.id, dsa.id, { ...p2, texts: [{ id: 't2', text: 'c' }] });
    const board = storage.getLeaderboard(baseDir, 'month');
    assert(board.totals.studyMinutes === 155 &&
      board.rows.find((r) => r.category === 'DSA').studyMinutes === 60,
      'page edits leaked into subject leaderboard: ' + JSON.stringify(board.rows));
    return 'page edits recorded for stats, zero leaderboard effect';
  });

  check('rank: month filter excludes old subject time, all-time keeps it', () => {
    const org = require(path.join(repoRoot, 'main', 'organizer.js'));
    const old = new Date(now.getFullYear(), now.getMonth() - 2, 15, 10, 0, 0);
    org.logStudySession(baseDir, { mode: 'countdown', seconds: 600,
      completed: true, category: 'OOP', endedAt: old.toISOString() });
    activity.recordStudy(baseDir, bc.id, oop.id, 300, old);
    const month = storage.getLeaderboard(baseDir, 'month');
    const all = storage.getLeaderboard(baseDir, 'all');
    assert(month.rows.find((r) => r.category === 'OOP').studyMinutes === 30 &&
      month.rows.find((r) => r.category === 'Uncategorized').studyMinutes === 65,
      'month leaked old time: ' + JSON.stringify(month.rows));
    assert(all.rows.find((r) => r.category === 'OOP').studyMinutes === 40 &&
      all.rows.find((r) => r.category === 'Uncategorized').studyMinutes === 70,
      'all-time missing old time: ' + JSON.stringify(all.rows));
    return 'this-month vs all-time subject toggle verified';
  });

  check('rank: deleting a notebook does not change subject time', () => {
    const tmp = storage.createNotebook(baseDir, bc.id, 'Ephemeral');
    activity.recordStudy(baseDir, bc.id, tmp.id, 300, now);
    storage.deleteNotebook(baseDir, bc.id, tmp.id);
    const board = storage.getLeaderboard(baseDir, 'month');
    assert(!board.rows.some((r) => r.category === 'Ephemeral') &&
      board.rows.find((r) => r.category === 'Uncategorized').studyMinutes === 70,
      'legacy time must survive notebook deletion under Uncategorized: ' +
        JSON.stringify(board.rows));
    return 'no notebook rows; legacy minutes survive deletion';
  });

  check('backup: settings defaults + validation (hourly, keep 24+7, quote on)', () => {
    const s = storage.getSettings(baseDir);
    assert(s.backupIntervalHours === 1 && s.backupKeepRecent === 24 && s.backupKeepDaily === 7,
      'defaults wrong: ' + JSON.stringify(s));
    assert(s.morningQuote === true && s.lastQuoteDate === null, 'quote defaults wrong');
    let threw = false;
    try { storage.saveSettings(baseDir, { backupIntervalHours: 2 }); } catch { threw = true; }
    assert(threw, 'interval 2h should be rejected (only 1/3/6/12/24)');
    const saved = storage.saveSettings(baseDir, {
      autoBackup: true, backupIntervalHours: 3, morningQuote: false,
      lastQuoteDate: '2026-12-13', shortcuts: [{ key: 'Cmd+1', action: 'pen' }],
    });
    assert(saved.backupIntervalHours === 3 && saved.morningQuote === false, 'save did not stick');
    assert(Array.isArray(saved.shortcuts) && saved.shortcuts[0].key === 'Cmd+1',
      'renderer shortcut array must round-trip');
    storage.saveSettings(baseDir, { backupIntervalHours: 1, morningQuote: true });
    return 'defaults 1h/24/7; bad interval rejected; shortcuts array round-trips';
  });

  let firstBackup = null;
  check('backup: versioned create + list with sizes, due check follows interval', () => {
    assert(backup.isDue(baseDir, now) === true, 'no versions yet: should be due');
    const t0 = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 8, 0, 0);
    firstBackup = backup.createBackup(baseDir, { now: t0 });
    assert(/^macnotes-backup-\d{8}-080000\.zip$/.test(firstBackup.name), 'name: ' + firstBackup.name);
    const list = backup.listBackups(baseDir);
    assert(list.count === 1 && list.totalBytes === firstBackup.bytes && list.versions[0].bytes > 0,
      'list/sizes wrong: ' + JSON.stringify(list));
    assert(backup.isDue(baseDir, new Date(t0.getTime() + 30 * 60000)) === false, 'due too early');
    assert(backup.isDue(baseDir, new Date(t0.getTime() + 61 * 60000)) === true, 'not due after 1h');
    storage.saveSettings(baseDir, { autoBackup: false });
    assert(backup.isDue(baseDir, new Date(t0.getTime() + 99 * 3600000)) === false, 'due while off');
    storage.saveSettings(baseDir, { autoBackup: true });
    return 'named versions, total size, hourly due window, off means never due';
  });

  check('backup: rotation keeps last 24 + newest of 7 more days, newest never pruned', () => {
    const versions = [];
    // 30 hourly versions today/yesterday + 10 daily versions before that.
    for (let i = 0; i < 40; i++) {
      const d = new Date(2026, 11, 13, 12, 0, 0);
      d.setHours(d.getHours() - i * (i < 30 ? 1 : 24));
      const day = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') +
        '-' + String(d.getDate()).padStart(2, '0');
      versions.push({ name: 'v' + i, createdAt: d.toISOString(), day });
    }
    const doomed = backup.prunePlan(versions, 24, 7);
    assert(!doomed.includes('v0'), 'newest version must never be pruned');
    assert(versions.length - doomed.length <= 24 + 7,
      'kept ' + (versions.length - doomed.length) + ' > 31');
    assert(doomed.length > 0, 'nothing pruned from 40 versions');
    return '40 versions -> keep ' + (versions.length - doomed.length) + ' (24 recent + daily), newest safe';
  });

  check('backup: prune/delete only touch our own files; newest is undeletable', () => {
    const folder = backup.backupDir(baseDir);
    fs.writeFileSync(path.join(folder, 'keep-me.txt'), 'not a backup');
    fs.writeFileSync(path.join(folder, 'macnotes-backup-20200101-000000.zip'), 'old');
    const res = backup.pruneBackups(baseDir);
    assert(fs.existsSync(path.join(folder, 'keep-me.txt')), 'foreign file was pruned');
    let threw = false;
    try { backup.deleteBackup(baseDir, backup.listBackups(baseDir).versions[0].name); } catch { threw = true; }
    assert(threw, 'deleting the newest backup should be refused');
    threw = false;
    try { backup.deleteBackup(baseDir, '../settings.json'); } catch { threw = true; }
    assert(threw, 'path traversal delete should be refused');
    return 'foreign files untouched (' + res.pruned.length + ' pruned); newest + traversal protected';
  });

  check('backup: restore swaps library, keeps safety copy + secrets + backups', () => {
    fs.writeFileSync(path.join(baseDir, 'ai-config.json'), '{"secret":true}');
    storage.renameNotebook(baseDir, bc.id, dsa.id, 'RENAMED AFTER BACKUP');
    const res = backup.restoreBackup(baseDir, firstBackup.name);
    assert(res.ok && /pre-restore/.test(res.safetyBackup), 'no safety backup: ' + JSON.stringify(res));
    const titles = storage.listNotebooks(baseDir, bc.id).map((n) => n.title);
    assert(titles.includes('DSA') && !titles.includes('RENAMED AFTER BACKUP'),
      'restore did not roll back titles: ' + titles.join(','));
    assert(fs.readFileSync(path.join(baseDir, 'ai-config.json'), 'utf8').includes('secret'),
      'ai-config.json was overwritten by restore');
    const names = backup.listBackups(baseDir).versions.map((v) => v.name);
    assert(names.includes(firstBackup.name) && names.includes(res.safetyBackup),
      'backups folder lost versions during restore');
    return 'rolled back, safety copy kept, secrets + backups preserved';
  });

  check('backup: restore refuses unsafe / non-library zips', () => {
    const folder = backup.backupDir(baseDir);
    const evil = path.join(folder, 'macnotes-backup-20200102-000000.zip');
    const staging = fs.mkdtempSync(path.join(os.tmpdir(), 'macnotes-evil-'));
    fs.writeFileSync(path.join(staging, 'random.txt'), 'hello');
    execFileSync('zip', ['-q', '-r', evil, '.'], { cwd: staging });
    let threw = false;
    try { backup.restoreBackup(baseDir, path.basename(evil)); } catch { threw = true; }
    assert(threw, 'non-library zip should be refused');
    assert(storage.listNotebooks(baseDir, bc.id).length === 2, 'library damaged by refused restore');
    fs.rmSync(evil, { force: true });
    return 'non-library zip refused, live library untouched';
  });

  check('quote: bundled set, deterministic daily pick, shuffle differs', () => {
    assert(quotes.QUOTES.length >= 30, 'only ' + quotes.QUOTES.length + ' quotes bundled');
    assert(quotes.QUOTES.some((q) => /[àáâãèéêìíòóôõùúýăđơưạảấầẩẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỵỷỹ]/i.test(q.text)),
      'no Vietnamese quotes in the mix');
    const a = quotes.quoteOfDay('2026-12-13');
    const b = quotes.quoteOfDay('2026-12-13');
    assert(a.index === b.index && a.text === b.text, 'daily quote not deterministic');
    const shuffled = quotes.randomQuote(a.index, () => a.index / quotes.QUOTES.length);
    assert(shuffled.index !== a.index, 'shuffle returned the same quote');
    return quotes.QUOTES.length + ' quotes (EN+VI), same all day, shuffle changes it';
  });

  check('rank/backup/quote: UI wiring (button, podium, settings, quote card)', () => {
    const html = readRepo('renderer/index.html');
    const app = readRepo('renderer/app.js');
    const css = readRepo('renderer/styles.css');
    assert(html.includes('id="btn-leaderboard"') && html.includes('quotes.js'),
      'leaderboard button / quotes script missing from index.html');
    assert(html.includes('id="cal-quote"') && html.includes('id="btn-copy-quote"') &&
      html.includes('Copy quote'),
      'calendar quote block / Copy quote button missing from index.html');
    for (const needle of ['leaderboardModal', 'rank-podium', 'This month', 'All time',
      'maybeShowMorningQuote', 'New quote', 'renderCalQuote', 'quoteOfDay(key)',
      'Quote of the day', 'Quote copied',
      'Backup versions', 'Back up now', 'Prune old', 'Morning quote', 'backupIntervalHours']) {
      assert(app.includes(needle), 'app.js missing: ' + needle);
    }
    assert(!app.includes('startStudyHeartbeat') && !app.includes('Store.logStudy'),
      'notebook heartbeat crediting must be gone');
    assert(readRepo('main/organizer.js').includes('subjectLeaderboard'),
      'organizer subjectLeaderboard missing');
    for (const needle of ['.rank-podium', '.rank-stand', '.quote-card', '.cal-quote', '.backup-versions']) {
      assert(css.includes(needle), 'styles.css missing: ' + needle);
    }
    const main = readRepo('main.js');
    assert(main.includes('Backup.isDue') && main.includes('storage:restore-backup'),
      'main.js scheduler/IPC missing');
    return 'Ranking button, podium/list, backup settings, morning quote wired';
  });
}


// ------------------------------------------------- text boxes (1.0)
function textBoxChecks() {
  const TB = require(path.join(repoRoot, 'renderer', 'text-box.js'));
  check('text box: old boxes default gracefully, values clamp', () => {
    const old = TB.normalize({ id: 'a', x: 80, y: 110, w: 560,
      text: 'Sorting', fontSize: 30, color: '#C65D7B' });
    assert(old.font === 'sans' && old.align === 'left' &&
      old.lineSpacing === 1.45 && old.letterSpacing === 0 &&
      old.fontSize === 30 && old.w === 560, 'old box defaults wrong');
    const wild = TB.normalize({ font: 'nope', fontSize: 999, align: 'x',
      lineSpacing: 9, letterSpacing: 99, w: 1 });
    assert(wild.font === 'sans' && wild.fontSize === 72 &&
      wild.align === 'left' && wild.lineSpacing === 2.2 &&
      wild.letterSpacing === 8 && wild.w === TB.WIDTH_MIN, 'clamps wrong');
    const d = TB.defaults(100, 120, '#1971C2');
    assert(d.font === 'sans' && d.fontSize === 17 && d.color === '#1971C2' &&
      d.w === 300 && d.text === '', 'new box defaults wrong');
    // Round-trip through JSON (page persistence) keeps every field.
    const saved = JSON.parse(JSON.stringify(TB.normalize({
      id: 'b', x: 10, y: 20, w: 240, text: 'hi', fontSize: 26,
      color: '#2F9E44', font: 'great-vibes', align: 'center',
      lineSpacing: 1.75, letterSpacing: 1.8 })));
    const back = TB.normalize(saved);
    assert(back.font === 'great-vibes' && back.align === 'center' &&
      back.lineSpacing === 1.75 && back.letterSpacing === 1.8 &&
      back.w === 240 && back.fontSize === 26, 'persistence round-trip wrong');
    return 'defaults, clamps and JSON round-trip keep font/size/align/spacing/width';
  });
  check('text box: wrapping honours width, newlines, letter-spacing', () => {
    const m = (s) => s.length * 10;
    assert(JSON.stringify(TB.wrapLines(m, 'hello world foo bar', 110, 0)) ===
      JSON.stringify(['hello world', 'foo bar']), 'word wrap wrong');
    assert(JSON.stringify(TB.wrapLines(m, 'abcdefghijklmnop', 50, 0)) ===
      JSON.stringify(['abcde', 'fghij', 'klmno', 'p']), 'long-word break wrong');
    assert(JSON.stringify(TB.wrapLines(m, 'a b\n\nc', 100, 0)) ===
      JSON.stringify(['a b', '', 'c']), 'explicit newlines wrong');
    // Letter-spacing widens lines, so fewer words fit.
    assert(TB.wrapLines(m, 'aa bb', 50, 0).length === 1 &&
      TB.wrapLines(m, 'aa bb', 50, 4).length === 2, 'letter-spacing wrap wrong');
    return 'greedy wrap + anywhere-break + blank lines + spacing-aware width';
  });
  check('text box: canvas draw applies font/align/spacing (export path)', () => {
    const calls = [];
    const ctx = { save() {}, restore() {},
      measureText: (s) => ({ width: s.length * 10 }),
      fillText: (t, x, y) => calls.push([t, x, y]) };
    // No ctx.letterSpacing here: manual per-char placement must
    // still apply the spacing (never silently dropped).
    TB.drawTextBox(ctx, { x: 100, y: 50, w: 114, text: 'hi there you',
      fontSize: 20, align: 'center', lineSpacing: 1.5, letterSpacing: 2,
      color: '#000', font: 'mali' });
    assert(ctx.font.includes('Mali'), 'bundled font family not set: ' + ctx.font);
    assert(calls.length === 11, 'expected per-char draw, got ' + calls.length);
    assert(calls[0][1] === 110 && calls[1][1] === 122,
      'centred start / letter-spacing advance wrong: ' + JSON.stringify(calls.slice(0, 2)));
    assert(calls[8][2] - calls[0][2] === 30, 'line spacing not applied');
    // Native letterSpacing path draws whole lines with it set.
    const calls2 = [];
    const ctx2 = { save() {}, restore() {}, letterSpacing: '0px',
      measureText: (s) => ({ width: s.length * 10 }),
      fillText(t, x, y) { calls2.push([t, x, y, this.letterSpacing]); } };
    TB.drawTextBox(ctx2, { x: 0, y: 0, w: 300, text: 'abc', fontSize: 17,
      align: 'right', lineSpacing: 1.45, letterSpacing: 1.8,
      color: '#000', font: 'dancing-script' });
    assert(calls2.length === 1 && calls2[0][3] === '1.8px',
      'native letterSpacing not used: ' + JSON.stringify(calls2));
    assert(ctx2.font.includes('Dancing Script'), 'script font not set');
    return 'font family, centred/right alignment, line + letter spacing drawn';
  });
  check('text box: bundled OFL fonts present, wired, packaged', () => {
    const dir = path.join(repoRoot, 'renderer', 'assets', 'fonts');
    const files = ['PatrickHand-Regular.ttf', 'Mali-Regular.ttf', 'Mali-Bold.ttf',
      'Itim-Regular.ttf', 'FuzzyBubbles-Regular.ttf', 'FuzzyBubbles-Bold.ttf',
      'GreatVibes-Regular.ttf', 'DancingScript.ttf',
      'PatrickHand-OFL.txt', 'Mali-OFL.txt', 'Itim-OFL.txt',
      'FuzzyBubbles-OFL.txt', 'GreatVibes-OFL.txt', 'DancingScript-OFL.txt'];
    for (const f of files) {
      const full = path.join(dir, f);
      assert(fs.existsSync(full) && fs.statSync(full).size > 1000,
        'missing/small font file: ' + f);
      if (f.endsWith('.ttf')) {
        const head = fs.readFileSync(full).subarray(0, 4);
        assert(head.readUInt32BE(0) === 0x00010000,
          f + ' is not a TrueType font (HTML error page?)');
      } else {
        assert(fs.readFileSync(full, 'utf8').includes('SIL OPEN FONT LICENSE'),
          f + ' is not the OFL licence text');
      }
    }
    const css = fs.readFileSync(path.join(repoRoot, 'renderer', 'styles.css'), 'utf8');
    for (const fam of ['Patrick Hand', 'Mali', 'Itim', 'Fuzzy Bubbles',
      'Great Vibes', 'Dancing Script']) {
      assert(css.includes("@font-face{font-family:'" + fam + "'"),
        'styles.css missing @font-face for ' + fam);
    }
    const html = fs.readFileSync(path.join(repoRoot, 'renderer', 'index.html'), 'utf8');
    assert(html.includes('text-box.js') && html.includes('id="text-format-group"') &&
      html.includes('id="page-tools-group"') && html.includes('Spacing'),
      'index.html text-format cluster missing');
    assert(TB.FONTS.length === 10, 'expected 10 text fonts');
    // electron-builder ships renderer/**/*, so the fonts (and the
    // delta updater, which diffs the whole bundle) carry them.
    const pkg = JSON.parse(fs.readFileSync(path.join(repoRoot, 'package.json'), 'utf8'));
    assert(pkg.build.files.includes('renderer/**/*'),
      'package.json build.files must include renderer/**/* for bundled fonts');
    const app = fs.readFileSync(path.join(repoRoot, 'renderer', 'app.js'), 'utf8');
    assert(app.includes('ensureFontsLoaded') && app.includes('drawTextBox'),
      'export must load bundled fonts and draw text boxes via text-box.js');
    assert(!app.includes("toast('Double-click the page to add a text box')"),
      'double-click creation must be replaced by one click');
    return '8 TTFs + 6 OFL licences, @font-face, cluster HTML, packaged via renderer/**/*';
  });
  check('text box: duplicate/paste clone keeps format, offsets, clamps (1.1)', () => {
    const src = { id: 'orig', x: 100, y: 120, w: 260, text: 'Heading',
      fontSize: 28, color: '#C65D7B', font: 'mali', align: 'center',
      lineSpacing: 1.8, letterSpacing: 1.5 };
    const copy = TB.duplicateBox(src, 'copy-1');
    assert(copy.id === 'copy-1' && copy.x === 116 && copy.y === 136,
      'duplicate id/offset wrong: ' + JSON.stringify(copy));
    for (const k of ['w', 'text', 'fontSize', 'color', 'font', 'align',
      'lineSpacing', 'letterSpacing']) {
      assert(copy[k] === src[k], 'duplicate lost ' + k);
    }
    assert(src.id === 'orig' && src.x === 100 && src.y === 120,
      'duplicate mutated the source box');
    // Clamped on page at the right/bottom edges.
    const edge = TB.duplicateBox(Object.assign({}, src, { x: 700, y: 1100 }), 'copy-2');
    assert(edge.x === 794 - 260 && edge.y === 1123 - 40,
      'duplicate not clamped on page: ' + JSON.stringify(edge));
    // Wiring: Duplicate button in the zoom-row cluster, Cmd+D, and
    // box copy/paste guarded so editable text keeps normal Cmd+C/V.
    const html = fs.readFileSync(path.join(repoRoot, 'renderer', 'index.html'), 'utf8');
    assert(html.includes('id="text-duplicate-btn"') && html.includes('>Duplicate<'),
      'Duplicate button missing from text-format cluster');
    const app = fs.readFileSync(path.join(repoRoot, 'renderer', 'app.js'), 'utf8');
    for (const needle of ['duplicateSelectedText', 'copySelectedText',
      'pasteTextBox', 'textClipboard', 'focusInEditableText',
      '!focusInEditableText(e)', "key === 'd'", "key === 'c'", "key === 'v'",
      "$('text-duplicate-btn').onclick"]) {
      assert(app.includes(needle), 'app.js missing duplicate/paste wiring: ' + needle);
    }
    return 'clone keeps text/font/size/colour/align/spacing/width, +16 offset clamped, button + Cmd+D/C/V guarded';
  });
}



// --------------------------------- floating insert + cross-page objects (1.7)
function objectTransferChecks() {
  const OT = require(path.join(repoRoot, 'renderer', 'object-transfer.js'));
  const PH = require(path.join(repoRoot, 'renderer', 'page-history.js'));
  const empty = (id) => ({ id, strokes: [], texts: [], codeBoxes: [],
    images: [], stickers: [] });
  check('1.7 insert/move: placement clamps, aspect locked, kinds cross pages', () => {
    const img = { id: 'i1', x: 0, y: 0, w: 600, h: 600 };
    const at = OT.centeredPlacement('image', img, 790, 400, 794, 420);
    assert(img.w === 420 && img.h === 420, 'huge image not fitted');
    assert(at.x + img.w <= 794 && at.y + img.h <= 420, 'drop not clamped');
    const pages = [empty('p1'), empty('p2')];
    pages[0].texts.push({ id: 't1', x: 0, y: 0, w: 300, text: 'hi' });
    pages[0].codeBoxes.push({ id: 'c1', x: 0, y: 0, w: 440, code: 'x=1' });
    pages[0].stickers.push({ id: 's1', x: 0, y: 0, w: 84, h: 84 });
    for (const [kind, id] of [['text', 't1'], ['code', 'c1'],
        ['sticker', 's1']]) {
      const res = OT.moveObject(pages, 0, 1, kind, id, 100, 900, 794,
        [1123, 1123]);
      assert(res && res.changed && OT.findObject(pages[1], kind, id),
        kind + ' did not cross pages');
      assert(!OT.findObject(pages[0], kind, id), kind + ' left behind');
    }
    assert(OT.autoscrollVelocity(500, 100, 900) === 0 &&
      OT.autoscrollVelocity(120, 100, 900) < 0 &&
      OT.autoscrollVelocity(880, 100, 900) > 0, 'autoscroll edges wrong');
    return 'centred/clamped placement, fitted aspect, text/code/sticker move, edge autoscroll';
  });
  check('1.7 undo: move + cut/paste transaction restores both pages', () => {
    const pages = [empty('p1'), empty('p2')];
    pages[0].images.push({ id: 'i1', x: 80, y: 80, w: 200, h: 100 });
    const histories = pages.map((pg) =>
      new PH.PageHistory(PH.snapshotPage(pg)));
    const meta = { txId: 'tx', phase: 'move', kind: 'image',
      objectId: 'i1', pageIds: ['p1', 'p2'],
      fromPageId: 'p1', toPageId: 'p2' };
    OT.moveObject(pages, 0, 1, 'image', 'i1', 300, 900, 794, [1123, 1123]);
    histories.forEach((hist, i) =>
      hist.push(PH.snapshotPage(pages[i]), { meta }));
    histories.forEach((hist, i) =>
      PH.applySnapshot(pages[i], hist.undo()));
    assert(pages[0].images.length === 1 && pages[1].images.length === 0,
      'undo did not restore both pages');
    histories.forEach((hist, i) =>
      PH.applySnapshot(pages[i], hist.redo()));
    assert(pages[0].images.length === 0 && pages[1].images.length === 1,
      'redo did not re-move');
    const clip = OT.clipboardSnapshot('image', pages[1].images[0], 'cut',
      { idx: 1, pageId: 'p2' });
    const pasted = OT.pasteSnapshot(pages[0], clip, 397, 400, 'new', 794, 1123);
    assert(pasted.id === 'i1', 'cut paste must keep the object id');
    return 'linked histories undo/redo the pair; cut paste keeps id';
  });
  check('1.7 wiring: floating bar + visible/drop targets + drag + Cmd+X/V', () => {
    const html = readRepo('renderer/index.html');
    const app = readRepo('renderer/app.js');
    const css = readRepo('renderer/styles.css');
    for (const needle of ['id="floating-insert"', 'id="float-insert-text"',
        'id="float-insert-code"', 'id="float-insert-image"',
        'id="float-insert-sticker"', 'src="object-transfer.js"']) {
      assert(html.includes(needle), 'index.html missing: ' + needle);
    }
    for (const needle of ['wireFloatingInsert', 'visibleInsertTarget',
        'targetFromClientPoint(e.clientX, e.clientY)',
        'insertPastedImage(blob, visibleInsertTarget())',
        'startObjectDrag', 'autoscrollVelocity',
        'copyOrCutSelectedObject', 'pasteObjectClipboard',
        'commitCrossPageHistory', 'focusInEditableText(e)']) {
      assert(app.includes(needle), 'app.js missing: ' + needle);
    }
    assert(css.includes('.floating-insert{position:absolute') &&
      css.includes('.object-drag-ghost') &&
      css.includes('.object-drop-target'), 'styles.css missing 1.7 rules');
    return 'floating insert, drop/paste at view, ghost drag, cut/paste wired';
  });
  check('1.7.4 update banner: launch summary + Update now + Later', () => {
    const html = readRepo('renderer/index.html');
    const app = readRepo('renderer/app.js');
    const main = readRepo('main.js');
    for (const needle of ['id="update-banner"', 'id="update-banner-btn"',
        'Update now', 'id="update-banner-later"']) {
      assert(html.includes(needle), 'index.html missing: ' + needle);
    }
    for (const needle of ['renderUpdateBanner', 'updateSummary(check)',
        'cozyink-update-dismissed', 'btn.onclick = () => runUpdaterInstall()']) {
      assert(app.includes(needle), 'app.js missing: ' + needle);
    }
    assert(main.includes('notifyUpdateAvailable(check)') &&
      main.includes('scheduleQuietUpdateCheck'),
      'main.js missing launch check + notification');
    return 'banner, summary, Update now/Later, launch notification wired';
  });
}

// ------------------------------------------------- code boxes (1.1)
async function codeBoxChecks() {
  const CB = require(path.join(repoRoot, 'renderer', 'code-box.js'));
  check('code box: tokenizer colours every language, round-trips source', () => {
    const samples = {
      cpp: '#include <bits/stdc++.h>\nint main() { std::cout << "hi"; // note\n  return 0; }',
      python: 'def f(x):\n    return x + 1  # inc\nprint(f(2))',
      java: 'public class Main { // note\n public static void main(String[] a) { System.out.println(1); } }',
      javascript: 'const a = [1, 2]; // note\nconsole.log(a.map(x => x * 2));',
      html: '<div class="box">Hi</div><!-- note -->',
      css: '.box { color: #fff; margin: 0; } /* note */',
      sql: "SELECT name FROM t WHERE note = 'it''s' GROUP BY name; -- note",
    };
    assert(CB.LANGUAGES.length === 7, 'expected 7 languages');
    for (const [lang, code] of Object.entries(samples)) {
      const toks = CB.tokenize(code, lang);
      assert(toks.map((t) => t.text).join('') === code,
        lang + ' tokens do not round-trip');
      const types = new Set(toks.map((t) => t.type));
      assert(types.has('keyword') || types.has('tag') || types.has('property'),
        lang + ' has no keyword/tag/property token: ' + [...types].join(','));
      assert(types.has('comment'), lang + ' comment not tokenized');
    }
    const cpp = CB.tokenize(samples.cpp, 'cpp');
    assert(cpp[0].type === 'preproc', 'cpp #include must be preproc');
    assert(CB.highlightHtml('<b>&', 'html').includes('&lt;'),
      'highlight HTML must escape markup');
    // Editor helpers: Tab indent/outdent, auto-close, Enter indent.
    assert(CB.editTab('a\nb', 0, 3, false).value === '  a\n  b', 'tab indent wrong');
    assert(CB.editTab('  a', 3, 3, true).value === 'a', 'shift-tab outdent wrong');
    assert(CB.editAutoClose('f', 1, 1, '(').value === 'f()', 'auto-close wrong');
    assert(CB.editAutoClose('f()', 2, 2, ')').start === 3, 'closer step-over wrong');
    assert(CB.editBackspace('f()', 2, 2).value === 'f', 'pair backspace wrong');
    assert(CB.editEnter('if (x) {', 8, 8).value === 'if (x) {\n  ',
      'enter auto-indent wrong');
    return '7 languages tokenized + escaped highlight + Tab/auto-close/Enter helpers';
  });
  check('code box: defaults/clamps, persistence shape, canvas draw (export)', () => {
    const d = CB.defaults(80, 90);
    assert(d.language === 'cpp' && d.fontSize === 13 && d.w === 440 &&
      d.code === '', 'defaults wrong: ' + JSON.stringify(d));
    const wild = CB.normalize({ language: 'rust', fontSize: 99, w: 1 });
    assert(wild.language === 'cpp' && wild.fontSize === CB.SIZE_MAX &&
      wild.w === CB.WIDTH_MIN, 'clamps wrong');
    const saved = JSON.parse(JSON.stringify(CB.normalize({
      id: 'c1', x: 40, y: 50, w: 520, code: 'print(1)', language: 'python',
      fontSize: 15, output: '1', outputKind: 'ok' })));
    const back = CB.normalize(saved);
    assert(back.code === 'print(1)' && back.language === 'python' &&
      back.fontSize === 15 && back.w === 520 && back.x === 40 &&
      back.output === '1', 'persistence round-trip wrong');
    const calls = [];
    const ctx = { save() {}, restore() {}, beginPath() {}, moveTo() {},
      arcTo() {}, closePath() {}, fill() {}, clip() {},
      measureText: (s) => ({ width: s.length * 8 }),
      fillText: (t, x, y) => calls.push([t, x, y]) };
    CB.drawCodeBox(ctx, { x: 10, y: 20, w: 440, language: 'python',
      fontSize: 13, code: 'print(1)\nprint(2)' });
    const drawn = calls.map((c) => c[0]).join('|');
    assert(drawn.includes('1') && drawn.includes('2') &&
      drawn.includes('print'), 'line numbers/code not drawn: ' + drawn);
    assert(ctx.font.includes('monospace'), 'mono font not set: ' + ctx.font);
    return 'defaults, clamps, JSON round-trip, gutter + highlighted canvas draw';
  });
  await check('code box: JavaScript runs sandboxed with console + timeout', async () => {
    const ok = await CB.runJavaScript('console.log(1 + 2); return 42;', 2000);
    assert(ok.ok && ok.output === '3\n42', 'JS output wrong: ' + JSON.stringify(ok));
    const bad = await CB.runJavaScript('throw new Error("boom")', 2000);
    assert(!bad.ok && bad.error.includes('boom'), 'JS error not reported');
    const loop = await CB.runJavaScript('while (true) {}', 300);
    assert(!loop.ok && loop.timedOut, 'endless loop must time out');
    return 'console capture, return value, error and endless-loop timeout';
  });
  await check('code box: main runner (python/cpp/sql) + wiring', async () => {
    const Runner = require(path.join(repoRoot, 'main', 'code-runner.js'));
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'macnotes-code-'));
    if (Runner.findTool(['python3', 'python'])) {
      const py = await Runner.runCode(tmp,
        { language: 'python', code: 'print(6 * 7)' });
      assert(py.ok && py.output === '42', 'python run wrong: ' + JSON.stringify(py));
      const pyErr = await Runner.runCode(tmp,
        { language: 'python', code: 'raise ValueError("nope")' });
      assert(!pyErr.ok && (pyErr.output + pyErr.error).includes('nope'),
        'python error not shown');
    }
    if (Runner.findTool(['clang++', 'g++', 'c++'])) {
      const cpp = await Runner.runCode(tmp, { language: 'cpp',
        code: '#include <iostream>\nint main() { std::cout << 42; }' });
      assert(cpp.ok && cpp.output === '42', 'cpp run wrong: ' + JSON.stringify(cpp));
    }
    if (Runner.findTool(['sqlite3'])) {
      const sql = await Runner.runCode(tmp, { language: 'sql',
        code: 'CREATE TABLE t (a); INSERT INTO t VALUES (7); SELECT * FROM t;' });
      assert(sql.ok && sql.output.includes('7'), 'sql run wrong: ' + JSON.stringify(sql));
    }
    assert(Runner.javaSource('System.out.println(1);').className === 'Main',
      'java snippet wrap wrong');
    assert(Runner.javaSource('public class Foo {}').className === 'Foo',
      'java public class detect wrong');
    const src = readRepo('main/code-runner.js');
    assert(src.includes('shell: false') && src.includes('spawn(cmd, args') && !/child_process.*exec/.test(src),
      'runner must spawn with an args array, never a shell');
    const html = readRepo('renderer/index.html');
    for (const needle of ['data-tool="code"', 'id="code-format-group"',
        'id="code-language-select"', 'id="code-copy-btn"', 'id="code-run-btn"',
        'code-box.js', '>Copy<', '▶ Run']) {
      assert(html.includes(needle), 'index.html missing: ' + needle);
    }
    const app = readRepo('renderer/app.js');
    for (const needle of ['makeCodeBox', 'selectCodeBox', 'deselectCodeBox',
        'wireCodeFormat', 'runSelectedCode', 'copySelectedCode',
        'page.codeBoxes', 'drawCodeBox', 'editTab', 'editAutoClose']) {
      assert(app.includes(needle), 'app.js missing: ' + needle);
    }
    assert(readRepo('preload.js').includes("ipcRenderer.invoke('code:run'"),
      'preload code bridge missing');
    assert(readRepo('main.js').includes("ipcMain.handle('code:run'"),
      'main code:run handler missing');
    assert(readRepo('main/storage.js').includes('codeBoxes'),
      'storage page shape missing codeBoxes');
    assert(readRepo('renderer/styles.css').includes('.code-box'),
      'styles.css code box styles missing');
    // 1.5: picker + Run ON the box, always visible; friendly errors.
    for (const needle of ['code-head', 'code-lang-select', 'code-box-run',
        'langPick.value = c.language', 'c.language = langPick.value']) {
      assert(app.includes(needle), 'app.js on-box picker missing: ' + needle);
    }
    const css = readRepo('renderer/styles.css');
    assert(css.includes('.code-head') && css.includes('.code-lang-select') &&
      !/\.code-head\{[^}]*display:none/.test(css),
      'on-box language picker must always be visible');
    const cppErr = await Runner.runCode(tmp, { language: 'cpp',
      code: 'int main() { return missing_name; }' });
    if (Runner.findTool(['clang++', 'g++', 'c++'])) {
      assert(!cppErr.ok && cppErr.error.includes("didn't compile") &&
        !cppErr.error.includes(tmp) && !cppErr.output.includes('error:'),
        'cpp compile error must be friendly, no raw dump: ' +
        JSON.stringify(cppErr));
    }
    const unknown = await Runner.runCode(tmp,
      { language: 'rust', code: 'fn main() {}' });
    assert(!unknown.ok && unknown.error.includes('picker on the code box'),
      'unknown language must point at the picker');
    // 1.7.1: interactive stdin — input()/cin/prompt() receive lines.
    async function interactive(language, code, lines) {
      return new Promise(async (resolve) => {
        let out = '';
        const id = 'harness-' + language;
        const queue = lines.slice();
        const started = await Runner.startSession(tmp,
          { language, code, sessionId: id }, (ev) => {
            if (ev.type === 'output') {
              out += ev.text;
              if (queue.length && /[:?]\s*$/.test(out)) {
                const line = queue.shift();
                out += line + '\n';
                Runner.writeSession(id, line + '\n');
              }
            } else if (ev.type === 'done') resolve({ out, result: ev.result });
          });
        if (!started.ok) resolve({ out, result: started });
      });
    }
    if (Runner.findTool(['python3', 'python'])) {
      const py = await interactive('python',
        'name = input("Your name: ")\nage = int(input("Age: "))\nprint(f"Hi {name}, {age + 1}")',
        ['An', '20']);
      assert(py.result.ok && py.out.includes('Your name: An') &&
        py.out.includes('Hi An, 21'),
        'python input() session wrong: ' + JSON.stringify(py));
    }
    if (Runner.findTool(['clang++', 'g++', 'c++'])) {
      const cpp = await interactive('cpp',
        '#include <iostream>\n#include <string>\nint main() { std::string n; int a;' +
        ' std::cout << "Name: "; std::cin >> n; std::cout << "Age: ";' +
        ' std::cin >> a; std::cout << "Hi " << n << " " << a + 1; }',
        ['An', '20']);
      assert(cpp.result.ok && cpp.out.includes('Hi An 21'),
        'cpp cin session wrong: ' + JSON.stringify(cpp));
    }
    const js = await interactive('javascript',
      'const n = prompt("Name: "); const a = Number(input("Age: "));' +
      ' console.log("Hi " + n + " " + (a + 1));', ['An', '20']);
    assert(js.result.ok && js.out.includes('Hi An 21'),
      'js prompt() session wrong: ' + JSON.stringify(js));
    assert(app.includes('code-term-input') && app.includes('sendCodeInput') &&
      app.includes('Type input here, press Enter') &&
      readRepo('preload.js').includes("ipcRenderer.invoke('code:start'") &&
      readRepo('main.js').includes("ipcMain.handle('code:start'") &&
      readRepo('main.js').includes("ipcMain.handle('code:input'"),
      'interactive terminal wiring missing');
    const switched = CB.normalize(JSON.parse(JSON.stringify(
      Object.assign(CB.defaults(10, 10), { language: 'python',
        code: 'print(1)' }))));
    assert(switched.language === 'python',
      'switched language must persist through save/load');
    return 'spawn-args runner runs python/cpp/sql, java wrap, on-box picker, friendly errors';
  });
}


// ------------------------------------------- (l) per-tool size memory (1.3)
function toolSizeChecks() {
  function loadToolSizes(store) {
    const sandbox = {
      console, setTimeout, clearTimeout,
      localStorage: {
        getItem: (k) => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => store.set(k, String(v)),
        removeItem: (k) => store.delete(k),
      },
    };
    sandbox.window = sandbox;
    vm.createContext(sandbox);
    vm.runInContext(readRepo('renderer/tool-sizes.js'), sandbox,
      { filename: 'renderer/tool-sizes.js' });
    return sandbox.window.ToolSizes;
  }

  check('tool sizes: each tool remembers its own size (pen 10 / eraser 20 / pen 10)', () => {
    const TS = loadToolSizes(new Map());
    let sizes = TS.defaults();
    assert(TS.TOOLS.join(',') === 'pen,pencil,inkpen,highlighter,eraser,shape-line',
      'sized tools wrong: ' + TS.TOOLS);
    sizes = TS.withSize(sizes, 'pen', 10);
    sizes = TS.withSize(sizes, 'eraser', 20);
    sizes = TS.withSize(sizes, 'pencil', 2);
    sizes = TS.withSize(sizes, 'inkpen', 6);
    sizes = TS.withSize(sizes, 'highlighter', 14);
    assert(TS.sizeFor(sizes, 'pen', 99) === 10, 'pen must come back as 10');
    assert(TS.sizeFor(sizes, 'eraser', 99) === 20, 'eraser must stay 20');
    assert(TS.sizeFor(sizes, 'pencil', 99) === 2, 'pencil must stay 2');
    assert(TS.sizeFor(sizes, 'inkpen', 99) === 6, 'ink pen must stay 6');
    assert(TS.sizeFor(sizes, 'highlighter', 99) === 14, 'highlighter must stay 14');
    // Line tool (1.3.2): pen 10 -> line 20 -> pen 10 -> line 20.
    sizes = TS.withSize(sizes, 'shape-line', 20);
    assert(TS.sizeFor(sizes, 'pen', 99) === 10, 'pen must come back as 10 after line');
    assert(TS.sizeFor(sizes, 'shape-line', 99) === 20, 'line must come back as 20');
    assert(TS.DEFAULTS['shape-line'] === 3, 'line default must be 3');
    // Non-sized tools keep the current size and never overwrite memory.
    assert(TS.sizeFor(sizes, 'calligraphy', 7) === 7, 'calligraphy keeps current size');
    assert(TS.sizeFor(sizes, 'shape-rect', 7) === 7, 'shapes keep current size');
    const after = TS.withSize(sizes, 'calligraphy', 18);
    assert(after.pen === 10 && after.eraser === 20,
      'editing a non-sized tool overwrote a remembered size');
    return 'pen/pencil/ink/highlighter/eraser independent, others untouched';
  });

  check('tool sizes: persist across restarts via localStorage + defensive load', () => {
    const store = new Map();
    const TS = loadToolSizes(store);
    assert(TS.load().pen === 3 && TS.load().eraser === 3 &&
           TS.load()['shape-line'] === 3,
      'defaults must reproduce the old shared size 3');
    TS.save(TS.withSize(TS.withSize(TS.withSize(TS.defaults(),
      'pen', 10), 'eraser', 20), 'shape-line', 20));
    assert(store.has('macnotes-tool-sizes'), 'sizes not persisted');
    // Fresh module instance over the same store = app restart.
    const back = loadToolSizes(store).load();
    assert(back.pen === 10 && back.eraser === 20 && back.pencil === 3 &&
           back['shape-line'] === 20,
      'sizes did not survive restart: ' + JSON.stringify(back));
    // Pre-1.3.2 stored map (no shape-line): migrates with default 3,
    // every remembered size preserved.
    store.set('macnotes-tool-sizes', JSON.stringify(
      { pen: 10, pencil: 2, inkpen: 6, highlighter: 14, eraser: 20 }));
    const migrated = loadToolSizes(store).load();
    assert(migrated['shape-line'] === 3 && migrated.pen === 10 &&
           migrated.eraser === 20 && migrated.highlighter === 14,
      'old stored sizes did not migrate: ' + JSON.stringify(migrated));
    // Corrupt / out-of-range stored values clamp to the slider range.
    store.set('macnotes-tool-sizes', JSON.stringify(
      { pen: 999, eraser: 0, pencil: 'x', inkpen: 6.6, highlighter: null, bogus: 5 }));
    const clean = loadToolSizes(store).load();
    assert(clean.pen === 40 && clean.eraser === 1 && clean.pencil === 3 &&
           clean.inkpen === 7 && clean.highlighter === 3 && !('bogus' in clean),
      'stored sizes not normalized: ' + JSON.stringify(clean));
    store.set('macnotes-tool-sizes', '{not json');
    assert(loadToolSizes(store).load().pen === 3, 'corrupt storage must fall back to defaults');
    return 'save/load round-trip, restart restore, clamp + corrupt fallback';
  });

  check('tool sizes: slider + preview follow the current tool (wiring)', () => {
    const html = readRepo('renderer/index.html');
    const app = readRepo('renderer/app.js');
    const css = readRepo('renderer/styles.css');
    assert(html.includes('tool-sizes.js'), 'tool-sizes.js not loaded by index.html');
    assert(html.indexOf('tool-sizes.js') < html.indexOf('app.js'),
      'tool-sizes.js must load before app.js');
    for (const needle of ['id="size-range"', 'id="size-label"', 'id="size-preview"',
        'each tool remembers its own']) {
      assert(html.includes(needle), 'index.html missing: ' + needle);
    }
    for (const needle of ['window.ToolSizes.load()', 'applyToolSize(tool)',
        'setCurrentSize(e.target.value)', 'syncSizeControls()',
        "preview.style.width = state.size + 'px'",
        "preview.classList.toggle('eraser', state.tool === 'eraser')",
        'window.ToolSizes.save(', "'shape-line': 'Line'"]) {
      assert(app.includes(needle), 'app.js missing: ' + needle);
    }
    assert(css.includes('.size-preview') && css.includes('.size-preview.eraser'),
      'styles.css size preview styles missing');
    return 'switch restores size into slider/label/preview/engines, slider saves per tool';
  });
}

// ------------------------------------------------------------------- main
async function main() {
  console.log(`MacNotes QA harness — repo: ${repoRoot}`);
  syntaxChecks();
  storageChecks();
  organizerChecks();
  drawChecks();
  pinboardChecks();
  await pdfChecks();
  ipcChecks();
  packageChecks();
  a4Checks();
  englishUiChecks();
  await aiChecks();
  roomPolishChecks();
  dialogAlignmentChecks();
  musicChecks();
  pagesChecks();
  roomZonesChecks();
  coffeeChecks();
  seasonChecks();
  inkReadingChecks();
  await wellnessChecks();
  await updaterChecks();
  profileChecks();
  integrationChecks();
  await extrasChecks();
  cardsShareChecks();
  studyChecks();
  rankBackupQuoteChecks();
  textBoxChecks();
  objectTransferChecks();
  await codeBoxChecks();
  toolSizeChecks();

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
