#!/usr/bin/env node
/* Render + smoke-test the proportional weekly timetable with headless
 * Electron: the real renderer/index.html + app.js in dark theme over a
 * MOCKED bridge (seeded blocks mirroring the approved 1.6 demo times,
 * English titles — no real user data, no network).
 * Asserts block top/height are duration-proportional, a 30-minute block
 * is compact with no clipped label, then simulates pointer drags:
 * move a block to another day/hour, drag a bottom edge to resize, and
 * click-to-edit — checking updateTimetableBlock receives the patches
 * (the main process re-syncs the reminder on every update; that sync
 * itself is covered by tools/macnotes-harness.js).
 * Usage: node tools/render-timetable-demo.js [outPng]
 * Default outPng: docs/shots/timetable-proportional.png */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const repo = path.join(__dirname, '..');
const outPng = path.resolve(process.argv[2] || path.join(repo, 'docs', 'shots', 'timetable-proportional.png'));
fs.mkdirSync(path.dirname(outPng), { recursive: true });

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

const W = 1400, H = 1000;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'timetable-demo-'));

const mock = `
<script>
window.confirm = function () { return true; };
window.prompt = function () { return 'Demo'; };
document.documentElement.dataset.theme = 'dark';
(function () {
  function clone(x) { return JSON.parse(JSON.stringify(x)); }
  var blocks = [
    { id: 'b-java', title: 'Java programming', day: 2, start: '06:45', end: '09:30', color: '#C9E8D8', reminderId: 'r1' },
    { id: 'b-sa', title: 'Systems analysis & design', day: 3, start: '07:00', end: '09:30', color: '#E3D4F5', reminderId: 'r2' },
    { id: 'b-pm', title: 'IT project management', day: 1, start: '09:35', end: '12:00', color: '#FFE8A3', reminderId: 'r3' },
    { id: 'b-db', title: 'Database management', day: 2, start: '09:30', end: '12:00', color: '#C5DBF5', reminderId: 'r4' },
    { id: 'b-py', title: 'Python programming', day: 3, start: '09:30', end: '12:00', color: '#FFD9BE', reminderId: 'r5' },
    { id: 'b-vocab', title: 'Vocab review', day: 4, start: '12:30', end: '13:00', color: '#FFC9D6', reminderId: 'r6' },
  ];
  window.__ttCalls = [];
  window.macNotes = {
    storage: {
      listBookcases: async () => [{ id: 'bc1', title: 'Semester 5', paletteId: null }],
      listNotebooks: async () => [],
      getNotebook: async () => null,
      getSettings: async () => ({ autoBackup: false, backupFolder: '', shortcuts: [] }),
      search: async () => [],
      savePage: async () => ({ ok: true }),
    },
    organizer: {
      listMonthNotes: async () => [], listEvents: async () => [],
      listReminders: async () => [],
      getPinboard: async () => ({ notes: [] }),
      listGoals: async () => [],
      getTimetable: async () => ({ blocks: clone(blocks) }),
      addTimetableBlock: async (b) => { b.id = 'b' + Date.now(); blocks.push(b); return clone(b); },
      updateTimetableBlock: async (id, patch) => {
        window.__ttCalls.push({ id: id, patch: clone(patch) });
        var b = blocks.find(function (x) { return x.id === id; });
        Object.assign(b, patch); return clone(b);
      },
      deleteTimetableBlock: async (id) => {
        window.__ttCalls.push({ id: id, deleted: true });
        blocks = blocks.filter(function (x) { return x.id !== id; });
        return { ok: true };
      },
      listQuizSets: async () => [],
      listExamAttempts: async () => [],
      getWhiteboard: async () => ({ strokes: [], texts: [], images: [], camera: { x: 0, y: 0, zoom: 1 } }),
    },
    ai: { status: async () => ({ configured: true, model: 'gemini-3.5-flash' }) },
    dialog: {}, export: {}, updater: { getState: async () => ({ currentVersion: '1.6.0' }) },
  };
  var sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
  window.__ttSleep = sleep;
  window.demoTimetable = async function () {
    var btn = Array.prototype.find.call(document.querySelectorAll('button'),
      function (b) { return b.textContent.indexOf('Timetable') >= 0; });
    if (!btn) throw new Error('Timetable button not found');
    btn.click();
    await sleep(500);
    // Stage the add-block form like the approved demo (Wed 09:30-12:00).
    var form = document.querySelector('.tt-form');
    form.querySelector('select').value = '2';
    var times = form.querySelectorAll('input[type=time]');
    times[0].value = '09:30'; times[1].value = '12:00';
    await sleep(150);
  };
  window.ttCheck = async function () {
    function block(id) { return document.querySelector('[data-block-id="' + id + '"]'); }
    function fire(type, target, x, y) {
      target.dispatchEvent(new PointerEvent(type, {
        bubbles: true, cancelable: true, clientX: x, clientY: y,
        button: 0, pointerId: 7, pointerType: 'mouse',
      }));
    }
    var out = {};
    var db = block('b-db'), vocab = block('b-vocab'), java = block('b-java');
    out.dbHeight = db.offsetHeight;       // 2.5h at 64px/h = 160
    out.dbTop = db.offsetTop;             // (09:30-06:00) = 224
    out.vocabHeight = vocab.offsetHeight; // 30min = 32 -> 34px floor
    out.vocabTop = vocab.offsetTop;       // (12:30-06:00) = 416
    out.vocabClipped = vocab.scrollHeight > vocab.clientHeight + 1 ||
      vocab.querySelector('b').scrollWidth > vocab.clientWidth;
    out.javaHeight = java.offsetHeight;   // 2.75h = 176
    // 1) Drag Vocab review one day right (Fri -> Sat) and 1h down.
    var colW = document.querySelector('.tt-day-col').getBoundingClientRect().width;
    var r = vocab.getBoundingClientRect();
    var x = r.left + r.width / 2, y = r.top + 10;
    fire('pointerdown', vocab, x, y);
    fire('pointermove', window, x + colW, y + 64);
    fire('pointerup', window, x + colW, y + 64);
    await sleep(400);
    // 2) Drag Java's bottom edge 32px down = +30min end (09:30 -> 10:00).
    java = block('b-java');
    var handle = java.querySelector('.tt-resize');
    var hr = handle.getBoundingClientRect();
    var hx = hr.left + hr.width / 2, hy = hr.top + hr.height / 2;
    fire('pointerdown', handle, hx, hy);
    fire('pointermove', window, hx, hy + 32);
    fire('pointerup', window, hx, hy + 32);
    await sleep(400);
    // 3) Click Database block -> edit form fills, Delete shows.
    block('b-db').click();
    await sleep(150);
    var form = document.querySelector('.tt-form');
    out.editTitle = form.querySelector('input[type=text]').value;
    out.deleteVisible = Array.prototype.some.call(form.querySelectorAll('button'),
      function (b) { return b.textContent === 'Delete' && !b.classList.contains('hidden'); });
    out.calls = window.__ttCalls;
    return out;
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
  await win.webContents.executeJavaScript('demoTimetable()');
  await new Promise((r) => setTimeout(r, 250));
  const img = await win.webContents.capturePage();
  fs.writeFileSync(${JSON.stringify(outPng)}, img.toPNG());
  console.log('shot', ${JSON.stringify(outPng)}, img.getSize().width + 'x' + img.getSize().height);
  const check = await win.webContents.executeJavaScript('ttCheck()');
  console.log('TTCHECK ' + JSON.stringify(check));
  app.quit();
}).catch((e) => { console.error(e); app.exit(1); });
`);

let cmd = electron;
let args = ['--no-sandbox', path.join(tmp, 'main.js')];
if (process.platform === 'linux' && !process.env.DISPLAY) {
  cmd = 'xvfb-run';
  args = ['-a', electron, ...args];
}
const res = spawnSync(cmd, args, { stdio: 'inherit', timeout: 120000 });
if (res.status !== 0) process.exit(res.status || 1);
