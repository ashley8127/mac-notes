#!/usr/bin/env node
/* Render Journey (badges + mood diary), room decorations and AI mind
 * map demo screenshots with headless Electron: the real
 * renderer/styles.css + wellness.js + pixel-home.js + ai.js with a
 * MOCKED wellness/AI bridge (no network, no API key, no user data).
 * Usage: node tools/render-achieve-demo.js [outDir]
 * Writes docs/shots/journey-badges.png, mood-diary.png,
 * room-decorations.png and ai-mindmap.png.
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

const Wellness = require(path.join(repo, 'main', 'wellness.js'));
/* Seed a believable mid-journey summary through the real backend logic
   in a temp dir, so the demo can never drift from the badge shape. */
const seedDir = fs.mkdtempSync(path.join(os.tmpdir(), 'achieve-seed-'));
const today = Wellness.todayKey();
for (let i = 6; i >= 0; i--) {
  Wellness.recordActivity(seedDir, 'study', null, { today: Wellness.shiftDate(today, -i) });
}
for (let i = 1; i <= 23; i++) Wellness.recordActivity(seedDir, 'page', 'demo-page-' + i, { today });
Wellness.recordActivity(seedDir, 'flashcard', 41, { today });
Wellness.recordActivity(seedDir, 'timer', 95, { today });
[5, 4, 3, 4, 5, 4, 5].forEach((score, i) => {
  Wellness.setMood(seedDir, Wellness.shiftDate(today, -(6 - i)), score,
    i === 6 ? 'Great revision day' : '', { today });
});
const summary = Wellness.getSummary(seedDir, { today });
const moodMonth = Wellness.getMoodMonth(seedDir, today.slice(0, 7));
fs.rmSync(seedDir, { recursive: true, force: true });

const W = 1280, H = 900;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'achieve-demo-'));
const page = `<!doctype html>
<html lang="en" data-theme="light"><head><meta charset="utf-8">
<link rel="stylesheet" href="${path.join(repo, 'renderer', 'styles.css')}">
<style>
  body{overflow:hidden}
  .demo-room{position:relative;height:100vh;background:radial-gradient(120% 90% at 50% 0%,#FDEEF3 0%,#F9DFE9 55%,#EFC9D8 100%)}
  #pixel-canvas{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%)}
  .demo-notebook{padding:20px 26px}
  .demo-notebook h1{color:var(--accent-strong);font-size:25px}
</style></head><body>
<div class="demo-room" id="demo-room">
  <canvas id="pixel-canvas" width="1920" height="1200"></canvas>
  <div id="mood-prompt" class="mood-prompt hidden"></div>
  <section class="card zone-panel zone-journey hidden" id="zone-journey">
    <div class="card-head"><h2>&#127942; Journey</h2>
      <button class="pill-btn panel-close">&larr; Back to room</button></div>
    <div id="journey-body"></div>
  </section>
</div>
<div class="demo-notebook hidden" id="demo-notebook">
  <h1>DSA</h1><p class="muted">Sorting algorithms &mdash; revision notes</p>
</div>
<div id="modal-root"></div>
<div id="toast" class="toast hidden"></div>
<script>
  var SUMMARY = ${JSON.stringify(summary)};
  var MOOD_MONTH = ${JSON.stringify(moodMonth)};
  window.macNotes = {
    wellness: {
      summary: async function () { return JSON.parse(JSON.stringify(SUMMARY)); },
      record: async function () { return JSON.parse(JSON.stringify(SUMMARY)); },
      setMood: async function () { return JSON.parse(JSON.stringify(SUMMARY)); },
      moodMonth: async function () { return JSON.parse(JSON.stringify(MOOD_MONTH)); },
      dismissMoodPrompt: async function () { return { ok: true }; },
    },
    ai: {
      status: async function () { return { configured: true, model: 'gemini-3.5-flash' }; },
      setKey: async function () { return { configured: true, model: 'gemini-3.5-flash' }; },
      recognize: async function () { return { text: 'Sorting', model: 'gemini-3.5-flash' }; },
      summarize: async function () { return { text: 'Summary', model: 'gemini-3.5-flash' }; },
      chat: async function () { return { text: 'Answer', model: 'gemini-3.5-flash' }; },
      flashcards: async function () { return { cards: [], quiz: [], model: 'gemini-3.5-flash' }; },
      mindmap: async function () { return { model: 'gemini-3.5-flash', map: {
        title: 'Sorting algorithms',
        children: [
          { label: 'Quicksort', detail: 'pivot + partition', children: [
            { label: 'Average O(n log n)' }, { label: 'Worst O(n\\u00b2)', detail: 'bad pivots' },
            { label: 'In place' }] },
          { label: 'Merge sort', detail: 'split, sort, merge', children: [
            { label: 'Always O(n log n)' }, { label: 'Stable' }, { label: 'O(n) extra space' }] },
          { label: 'Heap sort', detail: 'max-heap', children: [
            { label: 'O(n log n)' }, { label: 'In place' }, { label: 'Not stable' }] },
          { label: 'Choosing one', children: [
            { label: 'Need stability?' }, { label: 'Memory tight?' }, { label: 'Nearly sorted?' }] },
        ] } }; },
    },
  };
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function closeModal() { document.getElementById('modal-root').innerHTML = ''; }
  function openModal(title, sub, wide) {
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
  var notebook = { meta: { id: 'nb1', title: 'DSA' }, pages: [
    { id: 'p1', strokes: [{}], texts: [{ text: 'Sorting: quicksort, merge sort, heap sort.' }], aiText: '' },
  ] };
  var sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
  function clickByText(text) {
    var btn = Array.prototype.find.call(document.querySelectorAll('button'),
      function (b) { return b.textContent.indexOf(text) >= 0; });
    if (!btn) throw new Error('button not found: ' + text);
    btn.click();
  }
  window.demoBadges = async function () {
    window.PixelHome.init(document.getElementById('pixel-canvas'), {
      paletteOf: function () { return ['#C65D7B', '#EFA8BE', '#CEB5D4', '#A8DFCF', '#B7D4EE']; },
    }, null);
    window.PixelHome.setData({
      bookcases: [{ id: 'bc1', title: 'Study' }, { id: 'bc2', title: 'Languages' }],
      notebooksByBc: {
        bc1: [{ id: 'n1', title: 'DSA' }, { id: 'n2', title: 'OOP' }, { id: 'n3', title: 'OS' }],
        bc2: [{ id: 'n4', title: 'English for IT' }, { id: 'n5', title: 'Macro' }],
      },
      decorations: SUMMARY.decorations,
    });
    window.MacNotesWellness.init({
      el: el, toast: function () {},
      onDecorations: function (d) { window.PixelHome.setData({ decorations: d }); },
      openJourney: function () {},
    });
    await sleep(250);
    document.getElementById('zone-journey').classList.remove('hidden');
    await window.MacNotesWellness.openPanel('badges');
    await sleep(250);
  };
  window.demoMood = async function () {
    await window.MacNotesWellness.openPanel('mood');
    await sleep(250);
  };
  window.demoRoom = async function () {
    document.getElementById('zone-journey').classList.add('hidden');
    /* show every decoration at once for the room shot */
    window.PixelHome.setData({ decorations: [
      'sprout', 'star-rug', 'monstera', 'window-garland', 'wall-art', 'book-stack',
      'trophy', 'cat-toy', 'star-cushion', 'pink-lamp-shade', 'hanging-plant',
      'fairy-lights', 'sun-catcher'] });
    await sleep(350);
  };
  window.demoMindMap = async function () {
    document.getElementById('demo-room').classList.add('hidden');
    document.getElementById('demo-notebook').classList.remove('hidden');
    window.MacNotesAI.init({
      el: el, openModal: openModal, closeModal: closeModal, toast: function () {},
      getNotebook: function () { return notebook; },
      getCurrentPage: function () { return notebook.pages[0]; },
      getPageIndex: function () { return 0; },
      compositePageCanvas: async function () { return document.createElement('canvas'); },
      syncCurrentPage: function () {}, onRecognized: function () {},
      insertTextBox: function () {}, insertImage: async function () {},
      exportPng: async function () { return true; },
      onActivity: function () {},
    });
    await window.MacNotesAI.openPanel();
    await sleep(150);
    clickByText('Mind map');
    await sleep(500);
  };
</script>
<script src="${path.join(repo, 'renderer', 'pixel-home.js')}"></script>
<script src="${path.join(repo, 'renderer', 'ai.js')}"></script>
<script src="${path.join(repo, 'renderer', 'wellness.js')}"></script>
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
    ['demoBadges()', 'journey-badges.png'],
    ['demoMood()', 'mood-diary.png'],
    ['demoRoom()', 'room-decorations.png'],
    ['demoMindMap()', 'ai-mindmap.png'],
  ];
  for (const [step, name] of shots) {
    await win.webContents.executeJavaScript(step);
    await new Promise((r) => setTimeout(r, 350));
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
