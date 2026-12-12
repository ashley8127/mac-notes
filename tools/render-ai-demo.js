#!/usr/bin/env node
/* Render AI panel demo screenshots with headless Electron: the real
 * renderer/styles.css + renderer/ai.js over a notebook-ish backdrop,
 * with a MOCKED Gemini bridge (no network, no API key).
 * Usage: node tools/render-ai-demo.js [outDir]
 * Writes docs/shots/ai-panel.png (summary result),
 * docs/shots/ai-advisor.png (study advisor plan) and
 * docs/shots/ai-flashcards.png (flip-card viewer).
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

const W = 1280, H = 860;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ai-demo-'));
const page = `<!doctype html>
<html lang="en" data-theme="light"><head><meta charset="utf-8">
<link rel="stylesheet" href="${path.join(repo, 'renderer', 'styles.css')}">
<style>
  body{overflow:hidden}
  .demo-header{display:flex;align-items:center;gap:11px;padding:14px 22px 8px}
  .demo-header h1{font-size:25px;color:var(--accent-strong);flex:1}
  .demo-stage{display:flex;justify-content:center;padding:8px 22px}
  .demo-sheet{width:560px;height:700px;background:#FFFDFB;border-radius:10px;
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
  <button id="btn-ai" class="pill-btn" title="AI tools">&#10024; AI</button>
  <button class="pill-btn">Export PNG</button>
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
  // Mocked Gemini bridge — demo only, no network, no key.
  window.macNotes = { ai: {
    status: async () => ({ configured: true, model: 'gemini-3.5-flash', configFile: 'ai-config.json' }),
    setKey: async () => ({ configured: true, model: 'gemini-3.5-flash' }),
    recognize: async () => ({ text: 'Sorting algorithms\\nQuicksort: pick a pivot...', model: 'gemini-3.5-flash' }),
    summarize: async () => ({ model: 'gemini-3.5-flash', text:
      'This notebook compares the classic **sorting algorithms** and when each one wins.\\n' +
      '- **Quicksort** — pivot + partition + recurse; average O(n log n), worst O(n\\u00b2) with bad pivots.\\n' +
      '- **Merge sort** — split, sort, merge; always O(n log n) and **stable**, but needs O(n) extra space.\\n' +
      '- **Heap sort** — build a max-heap and extract; O(n log n), in place, not stable.\\n' +
      '- Exam tip: stability matters when sorting records by several keys.' }),
    chat: async () => ({ text: 'Merge sort is the stable one.', model: 'gemini-3.5-flash' }),
    advisor: async () => ({ model: 'gemini-3.5-flash', text:
      '## Your 7-day revision plan\\n' +
      'Your **DSA final exam** is in 7 days, and **AVL rotations** are your weakest area, so they come first.\\n' +
      '- **Day 1 (today)** — AVL rotations + BST: 2 x 40 min, then clear your 12 due flashcards.\\n' +
      '- **Day 2** — Sorting trade-offs (stability, space): one comparison table from memory.\\n' +
      '- **Day 3** — Recursion + Big-O drills; redo every card you missed on Day 1.\\n' +
      '- **Day 4** — Timed mock exam (60 min), then mark it and list the gaps.\\n' +
      '- **Day 5** — Fix mock-exam gaps; flashcards for anything still shaky.\\n' +
      '- **Day 6** — Light pass over your summary + cheat sheet. Early night.\\n' +
      '- **Day 7** — Exam day: skim key formulas only. You have got this! \\uD83C\\uDF38' }),
    flashcards: async () => ({ model: 'gemini-3.5-flash',
      cards: [
        { front: 'What is the worst-case time of quicksort, and when does it happen?',
          back: 'O(n\\u00b2) — when pivots are consistently the smallest or largest element (e.g. already-sorted input with first-element pivot).' },
        { front: 'Which sort is stable: merge sort or heap sort?',
          back: 'Merge sort — equal elements keep their original order.' },
        { front: 'Extra space needed by merge sort?', back: 'O(n) for the merge step.' },
        { front: 'Heap sort: time and space?', back: 'O(n log n) time, O(1) extra space (in place).' },
      ],
      quiz: [
        { question: 'Which algorithm is always O(n log n)?',
          choices: ['Quicksort', 'Merge sort', 'Bubble sort', 'Insertion sort'],
          answerIndex: 1, explanation: 'Merge sort splits evenly every time.' },
        { question: 'Quicksort worst case?', choices: ['O(n)', 'O(n log n)', 'O(n\\u00b2)', 'O(log n)'],
          answerIndex: 2, explanation: 'Bad pivots unbalance the partitions.' },
      ] }),
  } };
  function dateKey(offset) {
    var d = new Date(); d.setDate(d.getDate() + offset);
    function pad(n) { return (n < 10 ? '0' : '') + n; }
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }
  window.Organizer = {
    listEvents: async () => [{ id: 'ev1', title: 'DSA final exam', date: dateKey(7), start: '09:00' }],
    listMonthNotes: async () => [],
    listReminders: async () => [],
    addPinNote: async () => ({}),
  };
  var notebook = { meta: { id: 'nb1', title: 'DSA' },
    flashcards: Array.from({ length: 40 }, function (_, i) {
      return { front: 'Card ' + i, topic: i < 3 ? 'AVL rotations' : 'Sorting',
        dueAt: dateKey(i < 12 ? -1 : 5), lapses: i < 3 ? 3 : 0 };
    }),
    pages: [
    { id: 'p1', strokes: [{}], texts: [{ text: 'Big-O basics' }], aiText: '' },
    { id: 'p2', strokes: [{}], texts: [], aiText: 'Recursion: base case + smaller subproblem.' },
    { id: 'p3', strokes: [{}], texts: [], aiText: 'Sorting: quicksort, merge sort, heap sort.' },
  ] };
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
  window.__demoDeps = {
    el: el, openModal: openModal, closeModal: closeModal,
    toast: function () {},
    getNotebook: function () { return notebook; },
    getCurrentPage: function () { return notebook.pages[2]; },
    getPageIndex: function () { return 2; },
    compositePageCanvas: async function () { return document.createElement('canvas'); },
    syncCurrentPage: function () {},
    onRecognized: function () {},
    insertTextBox: function () {},
  };
  function clickByText(text) {
    var btn = Array.prototype.find.call(document.querySelectorAll('button'),
      function (b) { return b.textContent.indexOf(text) >= 0; });
    if (!btn) throw new Error('button not found: ' + text);
    btn.click();
  }
  var sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
  // Tabs switch panels; the action button inside the panel runs it.
  function clickTab(id) {
    var tab = document.querySelector('[data-ai-tab="' + id + '"]');
    if (!tab) throw new Error('tab not found: ' + id);
    tab.click();
  }
  function clickAction() {
    var btn = document.querySelector('.ai-panel:not(.hidden) .ai-actions .pill-btn.solid');
    if (!btn) throw new Error('action button not found in visible panel');
    btn.click();
  }
  window.demoPanel = async function () {
    window.MacNotesAI.init(window.__demoDeps);
    await window.MacNotesAI.openPanel();
    await sleep(150);
    clickTab('summarize');
    await sleep(100);
    clickAction();
    await sleep(350);
  };
  window.demoAdvisor = async function () {
    clickByText('Study advisor');
    await sleep(350);
    clickByText('Make me a 7-day revision plan');
    await sleep(450);
  };
  window.demoCards = async function () {
    clickTab('flashcards');
    await sleep(100);
    clickAction();
    await sleep(400);
  };
</script>
<script src="${path.join(repo, 'renderer', 'ai.js')}"></script>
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
  win.webContents.on('console-message', (e, level, message) => {
    if (level >= 2) console.error('renderer:', message);
  });
  await win.loadFile(path.join(__dirname, 'page.html'));
  const shots = [
    ['demoPanel()', 'ai-panel.png'],
    ['demoAdvisor()', 'ai-advisor.png'],
    ['demoCards()', 'ai-flashcards.png'],
  ];
  for (const [step, name] of shots) {
    await win.webContents.executeJavaScript(step);
    await new Promise((r) => setTimeout(r, 300));
    const img = await win.webContents.capturePage();
    const png = path.join(${JSON.stringify(outDir)}, name);
    fs.writeFileSync(png, img.toPNG());
    console.log(png, img.getSize().width + 'x' + img.getSize().height);
  }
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
