#!/usr/bin/env node
/* Render pixel-home demo screenshots with headless Electron (real
   Chromium canvas, so the semibold-sans room labels render exactly as
   in the app — the old fillRect shim could not draw real text at
   all). Demo seed titles are English, like the app defaults.
   Usage: node tools/render-pixel-demo.js [outDir] [scale]
     scale = CSS px per scene unit; default 4 = the 1920x1200 backing
     store, i.e. a 1:1 screenshot. Electron is taken from
     $ELECTRON_PATH, this repo's node_modules, or the main checkout's
     (~/workspace/mac-notes) — no npm install needed in a worktree. */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync, spawnSync } = require('child_process');

const repo = path.join(__dirname, '..');
const outDir = path.resolve(process.argv[2] || path.join(repo, 'docs', 'shots'));
const scale = parseInt(process.argv[3] || '4', 10);
fs.mkdirSync(outDir, { recursive: true });

const demoData = {
  bookcases: [
    { id: 'bc1', title: 'Study', palette: ['#102B53', '#50698D', '#CEB5D4', '#4E7AB1', '#7D9FC0'] },
    { id: 'bc2', title: 'My Bookshelf', palette: ['#C65D7B', '#EFA8BE', '#F9E8EE', '#F3C6D3', '#E88CA0'] },
    { id: 'bc3', title: 'Ideas', palette: ['#2E7D6B', '#7FC8B5', '#DFF5EE', '#A8DFCF', '#4FA98F'] },
  ],
  notebooksByBc: {
    bc1: [
      { id: 'n1', title: 'DSA', pageCount: 24 }, { id: 'n2', title: 'OOP', pageCount: 18 },
      { id: 'n3', title: 'Macro', pageCount: 31 }, { id: 'n4', title: 'English', pageCount: 12 },
      { id: 'n5', title: 'OS Notes', locked: true }, { id: 'n6', title: 'History', kind: 'book' },
    ],
    bc2: [],
    bc3: [
      { id: 'n7', title: 'Sketches', pageCount: 9 }, { id: 'n8', title: 'Notes', pageCount: 14 },
      { id: 'n9', title: 'Travel', pageCount: 7 }, { id: 'n10', title: 'Poems', pageCount: 5 },
    ],
  },
  pinNotes: [
    { text: 'Exam Dec 20', color: '#FFE8A3' }, { text: 'Buy pens', color: '#FFC9D6' },
    { text: 'Call mum', color: '#C9E8D8' }, { text: 'FITCUP', color: '#C5DBF5' },
    { text: 'Read ch.4', color: '#E3D4F5' },
  ],
  remindCount: 3,
  flashcardCount: 2,
  musicPlaying: true,
};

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

const W = 480, H = 300;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pixel-demo-'));
const page = `<!doctype html><meta charset="utf-8"><base href="file://${path.join(repo, 'renderer')}/">
<body style="margin:0;background:#888">
<canvas id="c" width="${W * 4}" height="${H * 4}"
  style="width:${W * scale}px;height:${H * scale}px;display:block"></canvas>
<script src="${path.join(repo, 'renderer', 'pixel-home.js')}"></script>
<script>
  window.renderTheme = function (theme) {
    document.documentElement.dataset.theme = theme;
    PixelHome._draw(document.getElementById('c').getContext('2d'), {
      data: ${JSON.stringify(demoData)},
      now: 140 * 37,
      date: new Date(2026, 11, 12, 11, 24),
      callbacks: { paletteOf: function (bc) { return bc.palette; } },
    });
  };
</script>`;
fs.writeFileSync(path.join(tmp, 'page.html'), page);
fs.writeFileSync(path.join(tmp, 'main.js'), `
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
app.disableHardwareAcceleration();
app.whenReady().then(async () => {
  const win = new BrowserWindow({
    width: ${W * scale}, height: ${H * scale}, show: false,
    webPreferences: { offscreen: true },
  });
  await win.loadFile(path.join(__dirname, 'page.html'));
  for (const theme of ['light', 'dark']) {
    await win.webContents.executeJavaScript('renderTheme(' + JSON.stringify(theme) + ')');
    await new Promise((r) => setTimeout(r, 900)); await win.webContents.executeJavaScript('renderTheme(' + JSON.stringify(theme) + ')'); await new Promise((r) => setTimeout(r, 120));
    const img = await win.webContents.capturePage();
    const png = path.join(${JSON.stringify(outDir)}, 'pixel-home-' + theme + '.png');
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
