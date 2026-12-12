#!/usr/bin/env node
/* Render the morning quote card, subject leaderboard and Settings
   backup versions (real renderer/index.html + app.js + styles.css,
   mocked preload bridge with sample ranking/backup data).
   Headless Electron, like render-updater-settings.js.
   Usage: node tools/render-rank-backup.js [outDir] */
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
if (!electron) { console.error('No Electron binary found.'); process.exit(1); }

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rank-backup-'));

fs.writeFileSync(path.join(tmp, 'preload.js'), `
const { contextBridge } = require('electron');
const bookcases = [
  { id: 'bc1', title: 'Study', palette: ['#102B53', '#50698D', '#CEB5D4', '#4E7AB1', '#7D9FC0'] },
  { id: 'bc2', title: 'My Bookshelf', palette: ['#C65D7B', '#EFA8BE', '#F9E8EE', '#F3C6D3', '#E88CA0'] },
];
const notebooks = {
  bc1: [{ id: 'n1', title: 'DSA', pageCount: 24 }, { id: 'n2', title: 'OOP', pageCount: 18 },
        { id: 'n3', title: 'Macroeconomics', pageCount: 31 }],
  bc2: [{ id: 'n4', title: 'Operating Systems', pageCount: 9 }, { id: 'n5', title: 'English for IT', pageCount: 5 }],
};
const rows = [
  { rank: 1, bcId: 'bc1', nbId: 'n1', title: 'DSA', bookcaseTitle: 'Study', coverColor: '#4E7AB1', studyMinutes: 425, pagesEdited: 18, score: 515 },
  { rank: 2, bcId: 'bc1', nbId: 'n3', title: 'Macroeconomics', bookcaseTitle: 'Study', coverColor: '#C65D7B', studyMinutes: 310, pagesEdited: 12, score: 370 },
  { rank: 3, bcId: 'bc1', nbId: 'n2', title: 'OOP', bookcaseTitle: 'Study', coverColor: '#9B7BC0', studyMinutes: 185, pagesEdited: 9, score: 230 },
  { rank: 4, bcId: 'bc2', nbId: 'n4', title: 'Operating Systems', bookcaseTitle: 'My Bookshelf', coverColor: '#7D9FC0', studyMinutes: 95, pagesEdited: 4, score: 115 },
  { rank: 5, bcId: 'bc2', nbId: 'n5', title: 'English for IT', bookcaseTitle: 'My Bookshelf', coverColor: '#EFA8BE', studyMinutes: 60, pagesEdited: 6, score: 90 },
];
const now = Date.now();
const versions = [0, 1, 2, 5, 26, 50].map((h, i) => ({
  name: 'macnotes-backup-demo-' + i + '.zip',
  bytes: 12400000 - i * 180000,
  kind: i === 3 ? 'pre-restore' : 'auto',
  createdAt: new Date(now - h * 3600000).toISOString(),
}));
contextBridge.exposeInMainWorld('macNotes', {
  storage: {
    listBookcases: async () => bookcases,
    listNotebooks: async (bcId) => notebooks[bcId] || [],
    getSettings: async () => ({ autoBackup: true, backupFolder: null, backupIntervalHours: 1,
      backupKeepRecent: 24, backupKeepDaily: 7, morningQuote: true, lastQuoteDate: null, shortcuts: [] }),
    saveSettings: async (s) => s,
    search: async () => [],
    leaderboard: async (period) => ({ period, month: '2026-12', rows,
      totals: { studyMinutes: 1075, pagesEdited: 49 } }),
    logStudy: async () => ({ ok: true }),
    listBackups: async () => ({ folder: '~/Library/Application Support/MacNotes/backups',
      versions, count: versions.length,
      totalBytes: versions.reduce((s, v) => s + v.bytes, 0) }),
    createBackup: async () => ({ bytes: 12400000, pruned: [] }),
    pruneBackups: async () => ({ pruned: [], freedBytes: 0 }),
    deleteBackup: async () => ({ ok: true }),
    restoreBackup: async () => ({ ok: true }),
  },
  organizer: {
    listMonthNotes: async () => [],
    listEvents: async () => [],
    listReminders: async () => [],
    getPinboard: async () => ({ notes: [] }),
    getWhiteboard: async () => ({ strokes: [], texts: [], images: [] }),
  },
  dialog: {},
  export: {},
  updater: {
    getState: async () => ({ currentVersion: '0.5.0', hasToken: false, packaged: true,
      platform: 'darwin', installing: false, lastCheck: null }),
    check: async () => null,
    install: async () => ({ status: 'error', message: 'Demo only' }),
    setToken: async () => ({}),
    clearToken: async () => ({}),
    openTokenPage: async () => ({ ok: true }),
    onProgress: () => () => {},
    onState: () => () => {},
  },
});
`);

fs.writeFileSync(path.join(tmp, 'main.js'), `
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const repo = ${JSON.stringify(repo)};
const outDir = ${JSON.stringify(outDir)};
const preload = ${JSON.stringify(path.join(tmp, 'preload.js'))};
app.disableHardwareAcceleration();
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
app.whenReady().then(async () => {
  const win = new BrowserWindow({
    width: 1280, height: 900, show: false,
    webPreferences: { offscreen: true, preload, contextIsolation: true, nodeIntegration: false },
  });
  async function shot(name) {
    const img = await win.webContents.capturePage();
    const out = path.join(outDir, name);
    fs.writeFileSync(out, img.toPNG());
    console.log(out, img.getSize().width + 'x' + img.getSize().height);
  }
  await win.loadFile(path.join(repo, 'renderer', 'index.html'));
  await wait(1200);
  // 1. Morning quote (first open of the day: lastQuoteDate is null)
  const quote = await win.webContents.executeJavaScript(
    "document.querySelector('.quote-text') ? document.querySelector('.quote-text').textContent : ''");
  if (!quote) throw new Error('morning quote card did not appear');
  console.log('quote:', quote);
  await shot('morning-quote.png');
  await win.webContents.executeJavaScript(
    "[...document.querySelectorAll('.quote-actions button')].pop().click()");
  await wait(300);
  // 2. Leaderboard podium + list
  await win.webContents.executeJavaScript("document.getElementById('btn-leaderboard').click()");
  await wait(600);
  const podium = await win.webContents.executeJavaScript(
    "document.querySelectorAll('.rank-pod').length + '/' + document.querySelectorAll('.rank-row').length");
  if (podium !== '3/5') throw new Error('leaderboard podium/list wrong: ' + podium);
  console.log('leaderboard podium/list:', podium);
  await shot('leaderboard.png');
  await win.webContents.executeJavaScript(
    "[...document.querySelectorAll('.modal-actions button')].pop().click()");
  await wait(300);
  // 3. Settings backup versions (scroll the modal body to them)
  await win.webContents.executeJavaScript("document.getElementById('btn-settings').click()");
  await wait(700);
  const backupHead = await win.webContents.executeJavaScript(
    "document.querySelector('.backup-head') ? document.querySelector('.backup-head').textContent : ''");
  if (!/Backup versions/.test(backupHead)) throw new Error('backup versions section missing: ' + backupHead);
  console.log('backup head:', backupHead.replace(/\\s+/g, ' '));
  await win.webContents.executeJavaScript(
    "document.querySelector('.backup-versions').scrollIntoView({ block: 'start' })");
  await wait(400);
  await shot('backup-settings.png');
  app.quit();
}).catch((e) => { console.error(e); app.exit(1); });
`);

let cmd = electron;
let args = ['--no-sandbox', path.join(tmp, 'main.js')];
if (process.platform === 'linux' && !process.env.DISPLAY) {
  try { execFileSync('which', ['xvfb-run'], { stdio: 'pipe' }); args = ['-a', electron, ...args]; cmd = 'xvfb-run'; } catch (e) { /* try direct */ }
}
const res = spawnSync(cmd, args, { stdio: 'inherit', timeout: 120000 });
fs.rmSync(tmp, { recursive: true, force: true });
process.exit(res.status == null ? 1 : res.status);
