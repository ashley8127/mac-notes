#!/usr/bin/env node
/* Render flashcards/share/story demo screenshots with headless Electron:
 * the real renderer/styles.css + qr.js + study.js + share-story.js over
 * a notebook-ish backdrop, with MOCKED cards/share bridges (in-memory
 * deck, no files touched). Also writes the actual 1080x1920 story PNG
 * and, when Chromium exposes BarcodeDetector, verifies the QR decodes.
 * Usage: node tools/render-cards-demo.js [outDir]
 * Writes docs/shots/study-home.png, study-session.png, share-qr.png,
 * story-export.png, story-sample.png.
 * Electron is taken from $ELECTRON_PATH, this repo's node_modules, or
 * the main checkout's (~/workspace/mac-notes). */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync, spawnSync } = require('child_process');

const repo = path.join(__dirname, '..');
const outDir = path.resolve(process.argv[2] || path.join(repo, 'docs', 'shots'));
fs.mkdirSync(outDir, { recursive: true });

function findElectron() {
  const candidates = [
    process.env.ELECTRON_PATH,
    path.join(repo, 'node_modules', 'electron', 'dist', 'electron'),
    path.join(repo, 'node_modules', 'electron', 'dist', 'Electron.app', 'Contents', 'MacOS', 'Electron'),
    path.join(os.homedir(), 'workspace', 'mac-notes', 'node_modules', 'electron', 'dist', 'electron'),
    path.join(os.homedir(), 'workspace', 'mac-notes', 'node_modules', 'electron', 'dist',
      'Electron.app', 'Contents', 'MacOS', 'Electron'),
  ].filter(Boolean);
  return candidates.find((c) => fs.existsSync(c)) || null;
}

const electron = findElectron();
if (!electron) {
  console.error('No Electron binary found (set ELECTRON_PATH or install deps in ~/workspace/mac-notes).');
  process.exit(1);
}

const W = 1280, H = 900;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cards-demo-'));
const page = `<!doctype html>
<html lang="en" data-theme="light"><head><meta charset="utf-8">
<link rel="stylesheet" href="${path.join(repo, 'renderer', 'styles.css')}">
<style>
  body{overflow:hidden}
  .demo-header{display:flex;align-items:center;gap:11px;padding:14px 22px 8px}
  .demo-header h1{font-size:25px;color:var(--accent-strong);flex:1}
  .demo-stage{display:flex;justify-content:center;padding:8px 22px}
  .demo-sheet{width:560px;height:720px;background:#FFFDFB;border-radius:10px;
    box-shadow:var(--shadow);padding:44px 52px;
    background-image:repeating-linear-gradient(0deg,transparent 0 33px,rgba(198,93,123,.16) 33px 34px)}
  .demo-sheet h2{font-family:var(--serif);color:var(--accent-strong);margin-bottom:14px}
  .demo-sheet p{font-family:'Segoe Print','Bradley Hand',cursive;font-size:19px;
    line-height:34px;color:#2B2135;margin:0}
</style></head><body>
<header class="demo-header">
  <button class="pill-btn">&larr; Library</button>
  <h1>DSA</h1>
  <span class="muted">Page 3 / 24</span>
  <button id="btn-study" class="pill-btn">&#x1F0CF; Study</button>
  <button id="btn-share" class="pill-btn">&#x1F517; Share</button>
  <button id="btn-story" class="pill-btn">&#x1F4F1; Story</button>
  <button class="pill-btn solid">Export PDF</button>
</header>
<div class="demo-stage"><div class="demo-sheet">
  <h2>Sorting algorithms</h2>
  <p>Quicksort: pick a pivot, partition smaller / larger, recurse.<br>
  Average O(n log n), worst O(n&sup2;) with bad pivots.<br>
  Merge sort: split, sort halves, merge. Always O(n log n),<br>
  but needs O(n) extra space. Stable!<br>
  Heap sort: build max-heap, repeatedly extract max.<br>
  O(n log n), in place, not stable.</p>
</div></div>
<div id="modal-root"></div>
<script>
  // Mocked bridges — demo only, in-memory deck.
  var now = Date.now();
  function card(id, nbId, title, front, back, dueOffsetMs, reviews) {
    return { id: id, bcId: 'bc1', nbId: nbId, notebookTitle: title, front: front, back: back,
      source: 'ai', srs: { ease: 2.5, intervalDays: reviews ? 6 : 0, reps: reviews ? 2 : 0,
        lapses: 0, dueAt: new Date(now + dueOffsetMs).toISOString(),
        lastGrade: reviews ? 'good' : null, lastReviewedAt: null, reviews: reviews } };
  }
  var deck = [
    card('c1', 'nb1', 'DSA', 'What is the worst-case time of quicksort, and when does it happen?',
      'O(n\\u00b2) — when pivots are consistently the smallest or largest element.', -3600000, 2),
    card('c2', 'nb1', 'DSA', 'Which sort is stable: merge sort or heap sort?',
      'Merge sort — equal elements keep their original order.', -1800000, 1),
    card('c3', 'nb1', 'DSA', 'Extra space needed by merge sort?', 'O(n) for the merge step.', 0, 0),
    card('c4', 'nb1', 'DSA', 'Heap sort: time and space?', 'O(n log n) time, O(1) extra space.', 2 * 86400000, 3),
    card('c5', 'nb2', 'Macroeconomics', 'If the price level rises, what happens to the interest rate?',
      'Money demand rises, so r rises; investment falls and AD shifts left.', -7200000, 2),
    card('c6', 'nb2', 'Macroeconomics', 'MPC = 0.75: spending multiplier?', '1 / (1 - 0.75) = 4.', 86400000, 1),
  ];
  function summary() {
    var due = deck.filter(function (c) { return Date.parse(c.srs.dueAt) <= Date.now(); });
    var byNb = {};
    deck.forEach(function (c) {
      byNb[c.nbId] = byNb[c.nbId] || { nbId: c.nbId, bcId: c.bcId, notebookTitle: c.notebookTitle, total: 0, due: 0 };
      byNb[c.nbId].total++;
      if (Date.parse(c.srs.dueAt) <= Date.now()) byNb[c.nbId].due++;
    });
    var upcoming = deck.map(function (c) { return Date.parse(c.srs.dueAt); })
      .filter(function (t) { return t > Date.now(); }).sort(function (a, b) { return a - b; })[0];
    return { total: deck.length, due: due.length,
      fresh: deck.filter(function (c) { return c.srs.reviews === 0; }).length,
      decks: Object.values(byNb), nextDueAt: upcoming ? new Date(upcoming).toISOString() : null };
  }
  window.macNotes = {
    cards: {
      getState: async function () {
        return { cards: deck, settings: { remindersEnabled: true, quietStart: '22:00', quietEnd: '08:00' },
          summary: summary() };
      },
      addCards: async function () { return { added: [], skipped: 0, summary: summary() }; },
      gradeCard: async function (id, grade) {
        var c = deck.find(function (x) { return x.id === id; });
        c.srs.reviews++; c.srs.lastGrade = grade;
        c.srs.dueAt = new Date(Date.now() + (grade === 'again' ? 600000 : 86400000)).toISOString();
        return { card: c, summary: summary() };
      },
      updateCard: async function (id, patch) {
        var c = deck.find(function (x) { return x.id === id; });
        c.front = patch.front; c.back = patch.back;
        return { card: c, summary: summary() };
      },
      deleteCard: async function () { return { ok: true, summary: summary() }; },
      deleteDeck: async function () { return { ok: true, removed: 0, summary: summary() }; },
      saveSettings: async function (patch) { return patch; },
      onOpenStudy: function () { return function () {}; },
    },
    share: {
      prepare: async function () {
        return { title: 'DSA', pageCount: 24, cardCount: 4, fileName: 'DSA.macnotes', bytes: 184320,
          importInfo: 'macnotes://import?v=1&title=DSA&pages=24&file=DSA.macnotes&sum=9f2ac41bd807' };
      },
      exportNotebook: async function () { return { canceled: true }; },
      importNotebook: async function () { return { canceled: true }; },
      reveal: async function () { return { ok: true }; },
      copyText: async function () { return { ok: true }; },
    },
    export: { savePng: async function () { return { canceled: true }; } },
  };
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function closeModal() { document.getElementById('modal-root').innerHTML = ''; }
  function openModal(title, sub, wide) {
    closeModal();
    var back = el('div', 'modal-backdrop');
    var box = el('div', 'modal' + (wide ? ' wide' : ''));
    box.appendChild(el('h2', null, title));
    if (sub) box.appendChild(el('p', 'modal-sub', sub));
    var body = el('div', 'modal-body'); box.appendChild(body);
    var actions = el('div', 'modal-actions'); box.appendChild(actions);
    back.appendChild(box);
    document.getElementById('modal-root').appendChild(back);
    return { body: body, actions: actions, box: box, close: closeModal };
  }
  function field(label, input) {
    var f = el('div', 'field'); f.appendChild(el('label', null, label)); f.appendChild(input); return f;
  }
  function fakePageCanvas() {
    var c = document.createElement('canvas'); c.width = 794; c.height = 1123;
    var ctx = c.getContext('2d');
    ctx.fillStyle = '#FFFDFB'; ctx.fillRect(0, 0, 794, 1123);
    ctx.strokeStyle = 'rgba(198,93,123,.18)'; ctx.lineWidth = 1;
    for (var y = 90; y < 1123; y += 42) { ctx.beginPath(); ctx.moveTo(40, y); ctx.lineTo(754, y); ctx.stroke(); }
    ctx.fillStyle = '#A63D57'; ctx.font = '700 44px Georgia, serif';
    ctx.fillText('Sorting algorithms', 56, 84);
    ctx.fillStyle = '#2B2135'; ctx.font = '30px "Segoe Print", cursive';
    var lines = ['Quicksort: pick a pivot, partition, recurse.',
      'Average O(n log n), worst O(n\\u00b2).', '',
      'Merge sort: split, sort, merge. Stable!',
      'Always O(n log n), needs O(n) space.', '',
      'Heap sort: max-heap, extract max.',
      'O(n log n), in place, not stable.', '',
      'Exam tip: stability matters when',
      'sorting records by several keys. \\u2661'];
    lines.forEach(function (line, i) { ctx.fillText(line, 56, 168 + i * 52); });
    ctx.font = '54px sans-serif'; ctx.fillText('\\uD83C\\uDF38', 660, 140);
    return c;
  }
  var ctx = { bcId: 'bc1', nbId: 'nb1', title: 'DSA' };
  window.__deps = {
    el: el, openModal: openModal, closeModal: closeModal, field: field,
    toast: function () {},
    getContext: function () { return ctx; },
    listBookcases: async function () { return [{ id: 'bc1', title: 'Study shelf' }]; },
    refreshLibrary: async function () {},
    compositeStoryPage: async function () { return fakePageCanvas(); },
  };
  function clickByText(text) {
    var btn = Array.prototype.find.call(document.querySelectorAll('button'),
      function (b) { return b.textContent.indexOf(text) >= 0; });
    if (!btn) throw new Error('button not found: ' + text);
    btn.click();
  }
  var sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
  window.demoStudyHome = async function () {
    window.MacNotesStudy.init(window.__deps);
    window.MacNotesShare.init(window.__deps);
    await window.MacNotesStudy.openStudy();
    await sleep(250);
  };
  window.demoSession = async function () {
    clickByText('Review 4 due');
    await sleep(250);
    document.querySelector('.study-flip').click(); // flip to the answer
    await sleep(750); // let the 3D flip finish
  };
  window.demoShare = async function () {
    await window.MacNotesShare.openShare();
    await sleep(250);
    // Verify the QR actually decodes when Chromium supports it.
    if (window.BarcodeDetector) {
      try {
        var detector = new BarcodeDetector({ formats: ['qr_code'] });
        var codes = await detector.detect(document.querySelector('.share-qr-canvas'));
        return codes.length ? 'QR decoded: ' + codes[0].rawValue : 'QR NOT decoded';
      } catch (e) { return 'BarcodeDetector error: ' + e.message; }
    }
    return 'BarcodeDetector unavailable in this Chromium';
  };
  window.demoStory = async function () {
    await window.MacNotesShare.openStory();
    await sleep(250);
    var caption = document.querySelector('.story-wrap input');
    caption.value = 'today\\u2019s study notes \\u2661';
    caption.dispatchEvent(new Event('input'));
    await sleep(150);
  };
  window.demoStoryPng = function () {
    return document.querySelector('.story-preview').toDataURL('image/png');
  };
</script>
<script src="${path.join(repo, 'renderer', 'qr.js')}"></script>
<script src="${path.join(repo, 'renderer', 'study.js')}"></script>
<script src="${path.join(repo, 'renderer', 'share-story.js')}"></script>
</body></html>`;
fs.writeFileSync(path.join(tmp, 'page.html'), page);
fs.writeFileSync(path.join(tmp, 'main.js'), `
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
app.disableHardwareAcceleration();
app.whenReady().then(async () => {
  const win = new BrowserWindow({
    width: ${W}, height: ${H}, show: false,
    webPreferences: { offscreen: true },
  });
  await win.loadFile(path.join(__dirname, 'page.html'));
  const shots = [
    ['demoStudyHome()', 'study-home.png'],
    ['demoSession()', 'study-session.png'],
    ['demoShare()', 'share-qr.png'],
    ['demoStory()', 'story-export.png'],
  ];
  for (const [step, name] of shots) {
    const note = await win.webContents.executeJavaScript(step);
    if (note) console.log(step, '->', note);
    await new Promise((r) => setTimeout(r, 300));
    const img = await win.webContents.capturePage();
    const png = path.join(${JSON.stringify(outDir)}, name);
    fs.writeFileSync(png, img.toPNG());
    console.log(png, img.getSize().width + 'x' + img.getSize().height);
  }
  const dataUrl = await win.webContents.executeJavaScript('demoStoryPng()');
  const storyPng = path.join(${JSON.stringify(outDir)}, 'story-sample.png');
  fs.writeFileSync(storyPng, Buffer.from(dataUrl.split(',')[1], 'base64'));
  console.log(storyPng, '1080x1920 story PNG');
  app.quit();
}).catch((e) => { console.error(e); app.exit(1); });
`);

let cmd = electron;
let args = ['--no-sandbox', path.join(tmp, 'main.js')];
if (process.platform === 'linux' && !process.env.DISPLAY) {
  try {
    execFileSync('which', ['xvfb-run'], { stdio: 'pipe' });
    args = ['-a', electron, ...args];
    cmd = 'xvfb-run';
  } catch (e) { /* fall through: Electron will report the missing display */ }
}
const res = spawnSync(cmd, args, { stdio: 'inherit', timeout: 120000 });
fs.rmSync(tmp, { recursive: true, force: true });
process.exit(res.status == null ? 1 : res.status);
