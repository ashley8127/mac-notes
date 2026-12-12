#!/usr/bin/env node
/* Render study-feature demo screenshots with headless Electron: the real
 * renderer/index.html + app.js over a MOCKED bridge (seeded goals,
 * timetable, quiz set and notebooks — no real user data, no network).
 * Usage: node tools/render-study-demo.js [outDir]
 * Writes docs/shots/goals-pinboard.png, goals-fireworks.png,
 * timetable.png, mock-exam.png, mock-exam-review.png, toc-panel.png.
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

const W = 1400, H = 920;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'study-demo-'));

/* Seeded mock bridge, injected before the renderer scripts. */
const mock = `
<script>
window.confirm = function () { return true; };
window.prompt = function () { return 'Demo'; };
(function () {
  var pages = [
    { id: 'p1', kind: 'blank', title: 'Sorting algorithms', strokes: [], images: [], stickers: [],
      texts: [
        { id: 't1', x: 60, y: 50, w: 500, text: 'Sorting algorithms', fontSize: 28, color: '#2B2135' },
        { id: 't2', x: 60, y: 130, w: 620, text: '## Quicksort\\nPivot, partition, recurse. Average O(n log n).', fontSize: 17, color: '#2B2135' },
        { id: 't3', x: 60, y: 280, w: 620, text: '## Merge sort\\nSplit, sort halves, merge. Stable, O(n) extra space.', fontSize: 17, color: '#2B2135' },
      ], aiText: '' },
    { id: 'p2', kind: 'blank', title: '', strokes: [], images: [], stickers: [],
      texts: [
        { id: 't4', x: 60, y: 50, w: 560, text: 'Binary search trees', fontSize: 26, color: '#2B2135' },
        { id: 't5', x: 60, y: 130, w: 620, text: 'Inorder traversal visits keys in sorted order. AVL rotations keep height balanced.', fontSize: 17, color: '#2B2135' },
      ], aiText: '' },
    { id: 'p3', kind: 'blank', title: '', strokes: [], images: [], stickers: [], texts: [],
      aiText: '# Hashing\\nLoad factor, chaining vs open addressing.' },
    { id: 'p4', kind: 'blank', title: 'Graphs', strokes: [], images: [], stickers: [],
      texts: [{ id: 't6', x: 60, y: 60, w: 620, text: 'BFS uses a queue, DFS uses a stack. Dijkstra needs non-negative weights.', fontSize: 17, color: '#2B2135' }],
      aiText: '' },
  ];
  var notebook = { meta: { id: 'nb-dsa', title: 'DSA', kind: 'notebook' }, pages: pages };
  var goals = [
    { id: 'g1', title: 'Finish DSA exercise sets', target: 20, progress: 14, unit: 'sets', color: '#FFC9D6', x: 30, y: 26, achievedAt: null },
    { id: 'g2', title: 'ESP vocabulary topics', target: 12, progress: 12, unit: 'topics', color: '#C9E8D8', x: 262, y: 40, achievedAt: '2026-12-12T00:00:00.000Z' },
    { id: 'g3', title: 'OOP practice programs', target: 10, progress: 4, unit: 'programs', color: '#C5DBF5', x: 494, y: 24, achievedAt: null },
  ];
  var blocks = [
    { id: 'b1', title: 'DSA revision', day: 0, start: '09:00', end: '10:30', color: '#FFC9D6', reminderId: 'r1' },
    { id: 'b2', title: 'ESP flashcards', day: 1, start: '08:00', end: '09:00', color: '#C9E8D8', reminderId: 'r2' },
    { id: 'b3', title: 'OOP coding', day: 2, start: '14:00', end: '16:00', color: '#C5DBF5', reminderId: 'r3' },
    { id: 'b4', title: 'OS theory', day: 3, start: '10:00', end: '11:30', color: '#E3D4F5', reminderId: 'r4' },
    { id: 'b5', title: 'Mock exam', day: 5, start: '09:00', end: '10:00', color: '#FFD9BE', reminderId: 'r5' },
    { id: 'b6', title: 'DSA revision', day: 4, start: '15:00', end: '16:30', color: '#FFC9D6', reminderId: 'r6' },
  ];
  var sets = [{
    id: 'set1', title: 'DSA sorting quiz', source: 'ai', cards: [],
    quiz: [
      { question: 'Which algorithm is always O(n log n)?', choices: ['Quicksort', 'Merge sort', 'Bubble sort'], answerIndex: 1, explanation: 'Merge sort splits evenly every time.' },
      { question: 'Worst case of quicksort?', choices: ['O(n)', 'O(n log n)', 'O(n^2)'], answerIndex: 2, explanation: 'Bad pivots unbalance the partitions.' },
      { question: 'Which sort is stable?', choices: ['Heap sort', 'Merge sort', 'Selection sort'], answerIndex: 1, explanation: 'Equal elements keep their order.' },
    ],
  }];
  var attempts = [{ id: 'a1', title: 'DSA sorting quiz', correct: 2, total: 3, percent: 67,
    durationSec: 240, autoSubmitted: false, createdAt: new Date().toISOString() }];
  function clone(x) { return JSON.parse(JSON.stringify(x)); }
  window.macNotes = {
    storage: {
      listBookcases: async () => [{ id: 'bc1', title: 'Semester 5', paletteId: null }],
      listNotebooks: async () => [
        { id: 'nb-dsa', title: 'DSA', kind: 'notebook' },
        { id: 'nb-oop', title: 'OOP', kind: 'notebook' },
      ],
      getNotebook: async () => clone(notebook),
      getSettings: async () => ({ autoBackup: false, backupFolder: '', shortcuts: [] }),
      search: async () => [],
      savePage: async () => ({ ok: true }),
    },
    organizer: {
      listMonthNotes: async () => [], listEvents: async () => [],
      listReminders: async () => [],
      getPinboard: async () => ({ notes: [
        { id: 'n1', text: 'Exam week — you can do it!', color: '#FFE8A3', x: 130, y: 238, strokes: [], image: null },
        { id: 'n2', text: 'Print the formula sheet', color: '#FFD9BE', x: 410, y: 252, strokes: [], image: null },
      ] }),
      listGoals: async () => clone(goals),
      addGoal: async (g) => { g.id = 'g' + Date.now(); goals.push(g); return clone(g); },
      updateGoal: async (id, patch) => {
        var g = goals.find(function (x) { return x.id === id; });
        Object.assign(g, patch); return clone(g);
      },
      deleteGoal: async () => ({ ok: true }),
      getTimetable: async () => ({ blocks: clone(blocks) }),
      addTimetableBlock: async (b) => { b.id = 'b' + Date.now(); blocks.push(b); return clone(b); },
      updateTimetableBlock: async (id, patch) => {
        var b = blocks.find(function (x) { return x.id === id; });
        Object.assign(b, patch); return clone(b);
      },
      deleteTimetableBlock: async () => ({ ok: true }),
      listQuizSets: async () => clone(sets),
      saveQuizSet: async (s) => { s.id = 'set' + Date.now(); sets.push(s); return clone(s); },
      deleteQuizSet: async () => ({ ok: true }),
      listExamAttempts: async () => clone(attempts),
      saveExamAttempt: async (a) => { a.id = 'a' + Date.now(); attempts.push(a); return clone(a); },
      getWhiteboard: async () => ({ strokes: [], texts: [], images: [], camera: { x: 0, y: 0, zoom: 1 } }),
    },
    ai: { status: async () => ({ configured: true, model: 'gemini-3.5-flash' }) },
    dialog: {}, export: {}, updater: { getState: async () => ({ currentVersion: '0.5.0' }) },
  };
  var sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
  function clickText(text) {
    var btn = Array.prototype.find.call(document.querySelectorAll('button'),
      function (b) { return b.textContent.indexOf(text) >= 0; });
    if (!btn) throw new Error('button not found: ' + text);
    btn.click();
  }
  window.demoGoals = async function () {
    document.getElementById('zone-pinboard').classList.remove('hidden');
    document.getElementById('panel-backdrop').classList.remove('hidden');
    await sleep(350);
  };
  window.demoFireworks = async function () {
    window.MacNotesStudyUI.fireworks();
    await sleep(850);
  };
  window.demoTimetable = async function () {
    document.querySelector('.fireworks-canvas')?.remove();
    clickText('Timetable');
    await sleep(450);
  };
  window.demoExam = async function () {
    document.getElementById('modal-root').innerHTML = '';
    await window.MacNotesStudyUI.examSetupModal();
    await sleep(250);
    clickText('Start exam');
    await sleep(350);
    var choice = Array.prototype.find.call(document.querySelectorAll('.exam-choice'),
      function (b) { return b.textContent.indexOf('Merge sort') >= 0; }) ||
      document.querySelector('.exam-choice');
    if (choice) choice.click();
    await sleep(200);
  };
  window.demoReview = async function () {
    clickText('Submit exam');
    await sleep(450);
  };
  window.demoToc = async function () {
    document.getElementById('toast').classList.add('hidden');
    document.getElementById('modal-root').innerHTML = '';
    document.getElementById('zone-pinboard').classList.add('hidden');
    document.getElementById('panel-backdrop').classList.add('hidden');
    await window.MacNotesStudyUI.openNotebook('bc1', 'nb-dsa');
    await sleep(350);
    window.MacNotesStudyUI.toggleToc(true);
    await sleep(350);
  };
})();
</script>`;

let html = fs.readFileSync(path.join(repo, 'renderer', 'index.html'), 'utf8');
html = html
  .replace(/<link rel="preconnect"[^>]*>/, '')
  .replace(/<link href="https:\/\/fonts\.googleapis[^>]*>/, '')
  .replace('href="styles.css"', 'href="' + path.join(repo, 'renderer', 'styles.css') + '"')
  .replace(/<script type="module">[\s\S]*?<\/script>/, '')
  .replace(/src="([\w.-]+\.js)"/g, (m, f) => 'src="' + path.join(repo, 'renderer', f) + '"')
  .replace('<script src="' + path.join(repo, 'renderer', 'palettes.js') + '"></script>',
    mock + '\n<script src="' + path.join(repo, 'renderer', 'palettes.js') + '"></script>');
fs.writeFileSync(path.join(tmp, 'page.html'), html);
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
    if (level >= 2) console.error('[page]', message);
  });
  await win.loadFile(path.join(__dirname, 'page.html'));
  await new Promise((r) => setTimeout(r, 900));
  const shots = [
    ['demoGoals()', 'goals-pinboard.png'],
    ['demoFireworks()', 'goals-fireworks.png'],
    ['demoTimetable()', 'timetable.png'],
    ['demoExam()', 'mock-exam.png'],
    ['demoReview()', 'mock-exam-review.png'],
    ['demoToc()', 'toc-panel.png'],
  ];
  for (const [step, name] of shots) {
    await win.webContents.executeJavaScript(step);
    await new Promise((r) => setTimeout(r, 250));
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
