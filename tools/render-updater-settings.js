#!/usr/bin/env node
/* Render the Settings dialog with the in-app updater section (real
   renderer/index.html + app.js + styles.css, mocked preload bridge
   reporting "MacNotes 0.5.0 is available" with a saved token), in
   light and dark. Headless Electron, like render-pixel-demo.js.
   Usage: node tools/render-updater-settings.js [outDir] */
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

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'updater-settings-'));

// Mock bridge: just enough storage/organizer for the home room to
// render, plus an updater state with an update waiting.
fs.writeFileSync(path.join(tmp, 'preload.js'), `
const { contextBridge } = require('electron');
const bookcases = [
  { id: 'bc1', title: 'Study', palette: ['#102B53', '#50698D', '#CEB5D4', '#4E7AB1', '#7D9FC0'] },
  { id: 'bc2', title: 'My Bookshelf', palette: ['#C65D7B', '#EFA8BE', '#F9E8EE', '#F3C6D3', '#E88CA0'] },
];
const notebooks = {
  bc1: [{ id: 'n1', title: 'DSA', pageCount: 24 }, { id: 'n2', title: 'OOP', pageCount: 18 },
        { id: 'n3', title: 'Macro', pageCount: 31 }],
  bc2: [{ id: 'n4', title: 'Sketches', pageCount: 9 }, { id: 'n5', title: 'Poems', pageCount: 5 }],
};
const updaterState = {
  currentVersion: '0.4.5', hasToken: true, packaged: true,
  platform: 'darwin', installing: false,
  lastCheck: {
    status: 'update-available', currentVersion: '0.4.5', latestVersion: '0.5.0',
    releaseName: 'MacNotes 0.5.0',
    notes: 'In-app updates from Settings, with a private-repo token, ' +
      'verified downloads and a backup of the previous version. ' +
      'Plus small pinboard and room polish.',
    publishedAt: '2026-12-12T00:00:00Z', checkedAt: '2026-12-12T00:00:00Z',
    asset: { name: 'MacNotes-0.5.0-arm64-mac.zip', size: 117849600 },
  },
};
contextBridge.exposeInMainWorld('macNotes', {
  storage: {
    listBookcases: async () => bookcases,
    listNotebooks: async (bcId) => notebooks[bcId] || [],
    getSettings: async () => ({ autoBackup: false, backupFolder: null, shortcuts: [], profilePromptDismissed: true }),
    saveSettings: async (s) => s,
    search: async () => [],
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
    getState: async () => updaterState,
    check: async () => updaterState.lastCheck,
    install: async () => ({ status: 'error', message: 'Demo only' }),
    setToken: async () => updaterState,
    clearToken: async () => updaterState,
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
app.whenReady().then(async () => {
  const win = new BrowserWindow({
    width: 1280, height: 900, show: false,
    webPreferences: { offscreen: true, preload, contextIsolation: true, nodeIntegration: false },
  });
  for (const theme of ['light', 'dark']) {
    await win.loadFile(path.join(repo, 'renderer', 'index.html'));
    await win.webContents.executeJavaScript(
      "localStorage.setItem('macnotes-theme', " + JSON.stringify(theme) + "); location.reload();");
    await new Promise((r) => setTimeout(r, 900));
    await win.webContents.executeJavaScript("document.getElementById('btn-settings').click()");
    await new Promise((r) => setTimeout(r, 500));
    const status = await win.webContents.executeJavaScript(
      "document.getElementById('updater-status').textContent");
    const dot = await win.webContents.executeJavaScript(
      "!document.getElementById('settings-update-dot').classList.contains('hidden')");
    if (!/0\\.5\\.0 is available/.test(status)) {
      throw new Error(theme + ': updater section did not render update state: ' + status);
    }
    if (!dot) throw new Error(theme + ': settings badge dot not shown');
    const img = await win.webContents.capturePage();
    const out = path.join(outDir, 'updater-settings-' + theme + '.png');
    fs.writeFileSync(out, img.toPNG());
    console.log(out, img.getSize().width + 'x' + img.getSize().height, 'badge-dot=shown');
  }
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
