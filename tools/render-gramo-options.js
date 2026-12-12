#!/usr/bin/env node
/* Render vinyl-crate / focus-music demo screenshots with headless
   Electron, loading the real renderer/index.html (room canvas +
   player panel + mini bar) and seeding demo data. No audio plays:
   the player shot shows a seeded, paused track.
   Usage: node tools/render-vinyl-demo.js [outDir]
   Electron is taken from $ELECTRON_PATH, this repo's node_modules,
   or the main checkout's (~/workspace/mac-notes). */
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
  musicPlaying: true,
  flashcardCount: 3,
};

const demoMusic = {
  sources: [
    { id: 'demo1', title: 'My lofi radio', url: 'https://radio.example.com/lofi-stream' },
    { id: 'demo2', title: 'Piano for studying (YouTube)', url: 'https://www.youtube.com/watch?v=demo' },
  ],
  volume: 0.65,
  lastTrackId: 'bundled-fountain',
  loop: 'all',
  shuffle: false,
};

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'vinyl-demo-'));
fs.writeFileSync(path.join(tmp, 'main.js'), `
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
app.disableHardwareAcceleration();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
app.whenReady().then(async () => {
  const win = new BrowserWindow({
    width: 1440, height: 900, show: false,
    webPreferences: { offscreen: true },
  });
  win.webContents.on('console-message', (e, level, message) => {
    if (level >= 2) console.error('renderer:', message);
  });
  await win.loadFile(${JSON.stringify(path.join(repo, 'renderer', 'index.html'))});
  await sleep(600);
  const seed = ${JSON.stringify(JSON.stringify(demoData))};
  const music = ${JSON.stringify(JSON.stringify(demoMusic))};
  async function shot(name, theme, openPlayer) {
    await win.webContents.executeJavaScript(\`
      document.getElementById('toast').classList.add('hidden');
      document.getElementById('status').textContent = 'Ready';
      document.documentElement.dataset.theme = '\${theme}';
      document.getElementById('theme-toggle').textContent =
        '\${theme}' === 'dark' ? 'Day' : 'Evening';
      PixelHome.setData(JSON.parse(\${JSON.stringify(seed)}));
      PixelHome.refresh();
      document.getElementById('zone-music').classList.toggle('hidden', !\${openPlayer});
      document.getElementById('panel-backdrop').classList.toggle('hidden', !\${openPlayer});
      if (\${openPlayer}) MacNotesMusic._seedDemo(JSON.parse(\${JSON.stringify(music)}), 'bundled-fountain');
      else document.getElementById('music-mini').classList.add('hidden');
    \`);
    await sleep(450);
    const img = await win.webContents.capturePage();
    const png = path.join(${JSON.stringify(outDir)}, name);
    fs.writeFileSync(png, img.toPNG());
    console.log(png, img.getSize().width + 'x' + img.getSize().height);
  }
  for (const v of [1, 2, 3]) {
    await win.webContents.executeJavaScript(
      "document.getElementById('toast').classList.add('hidden');" +
      "document.documentElement.dataset.theme='light';" +
      "PixelHome.setData(JSON.parse(" + JSON.stringify(seed) + "));" +
      "PixelHome.setData({gramophoneVariant:" + v + "});" +
      "PixelHome.refresh();" +
      "document.getElementById('music-mini').classList.add('hidden');");
    await sleep(450);
    const im2 = await win.webContents.capturePage();
    fs.writeFileSync(path.join(${JSON.stringify(outDir)}, 'gramo-v' + v + '.png'), im2.toPNG());
    console.log('gramo-v' + v);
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
