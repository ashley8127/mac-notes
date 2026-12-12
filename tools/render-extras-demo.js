#!/usr/bin/env node
/* Render extras demo screenshots (real renderer/index.html + app.js +
   styles.css, mocked preload bridge — no network, no Google account):
     docs/shots/handwriting-search.png  search hitting page.aiText
     docs/shots/drive-settings.png      Settings Drive section, connected
     docs/shots/custom-paper-editor.png custom paper editor + preview
     docs/shots/custom-paper-picker.png paper picker with custom tiles
     docs/shots/presentation.png        presentation mode, page 2
   Headless Electron, like render-updater-settings.js.
   Usage: node tools/render-extras-demo.js [outDir] */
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

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'extras-demo-'));

fs.writeFileSync(path.join(tmp, 'preload.js'), `
const { contextBridge } = require('electron');
const bookcases = [
  { id: 'bc1', title: 'Study', palette: ['#102B53', '#50698D', '#CEB5D4', '#4E7AB1', '#7D9FC0'] },
  { id: 'bc2', title: 'My Bookshelf', palette: ['#C65D7B', '#EFA8BE', '#F9E8EE', '#F3C6D3', '#E88CA0'] },
];
const pinkLines = { id: 'cp1', name: 'Pink lines', bg: '#fff7fa', style: 'line',
  spacing: 36, lineColor: '#e5a9bf', marginLeft: 72, marginRight: 44,
  marginTop: 56, marginBottom: 44 };
const mintGrid = { id: 'cp2', name: 'Mint grid', bg: '#f2fbf6', style: 'grid',
  spacing: 28, lineColor: '#9fd0b8', marginLeft: 40, marginRight: 40,
  marginTop: 44, marginBottom: 40 };
const notebooks = {
  bc1: [{ id: 'n1', title: 'DSA', pageCount: 3, kind: 'notebook',
          cover: { style: 'classic', color: '#CEB5D4' },
          paper: { template: 'custom', pattern: null, custom: pinkLines } },
        { id: 'n2', title: 'OOP', pageCount: 18, kind: 'notebook' }],
  bc2: [{ id: 'n4', title: 'Sketches', pageCount: 9, kind: 'notebook' }],
};
// Wavy ink lines that read as handwriting at screenshot distance.
function inkLines(y0, rows, color) {
  const strokes = [];
  for (let r = 0; r < rows; r++) {
    const points = [];
    const width = 430 + ((r * 137) % 190);
    for (let x = 0; x <= width; x += 14) {
      points.push({ x: 120 + x, y: y0 + r * 72 + Math.sin(x / 26 + r) * 7, p: 0.6 });
    }
    strokes.push({ tool: 'pen', color: color || '#2B2135', size: 3, points });
  }
  return strokes;
}
const notebook = {
  meta: { id: 'n1', title: 'DSA', kind: 'notebook', locked: false,
    cover: { style: 'classic', color: '#CEB5D4' },
    paper: { template: 'custom', pattern: null, custom: pinkLines },
    pageOrder: ['p1', 'p2', 'p3'] },
  pages: [
    { id: 'p1', kind: 'blank', template: 'custom', paperCustom: pinkLines,
      strokes: inkLines(230, 8), images: [], stickers: [{ id: 's1', kind: 'sticker',
        content: '🌸', x: 640, y: 90, w: 70, h: 70, rotation: 8 }],
      texts: [{ id: 't1', x: 110, y: 110, w: 560, text: 'Sorting algorithms',
        fontSize: 34, color: '#C65D7B' }],
      aiText: 'Sorting algorithms. Quicksort: pick a pivot, partition, recurse.' },
    { id: 'p2', kind: 'blank', template: 'custom', paperCustom: mintGrid,
      strokes: inkLines(240, 7, '#33526e'), images: [], stickers: [],
      texts: [{ id: 't2', x: 90, y: 110, w: 560, text: 'Trees & heaps',
        fontSize: 34, color: '#2F7D5B' }],
      aiText: 'Trees and heaps. A heap is a complete binary tree.' },
    { id: 'p3', kind: 'blank', template: 'line', paperCustom: null,
      strokes: inkLines(230, 6), images: [], stickers: [],
      texts: [{ id: 't3', x: 110, y: 110, w: 560, text: 'Graphs',
        fontSize: 34, color: '#4E7AB1' }],
      aiText: 'Graphs: BFS uses a queue, DFS uses a stack.' },
  ],
};
const driveStatus = {
  configured: true, clientId: '1234567890-demo.apps.googleusercontent.com',
  hasClientSecret: true, folderName: 'MacNotes Backups', autoBackup: true,
  connected: true, accountEmail: 'owner@example.com',
  lastBackupAt: '2026-12-13T01:30:00.000Z',
  lastBackupName: 'macnotes-backup-2026-12-13-013000.zip', lastError: null,
};
contextBridge.exposeInMainWorld('macNotes', {
  storage: {
    listBookcases: async () => bookcases,
    listNotebooks: async (bcId) => notebooks[bcId] || [],
    getNotebook: async () => JSON.parse(JSON.stringify(notebook)),
    savePage: async () => ({ ok: true }),
    getSettings: async () => ({ autoBackup: false, backupFolder: null, shortcuts: [], profilePromptDismissed: true }),
    saveSettings: async (s) => s,
    listCustomPapers: async () => [pinkLines, mintGrid],
    saveCustomPaper: async (spec) => ({ ...spec, id: spec.id || 'cp-new' }),
    deleteCustomPaper: async () => ({ ok: true }),
    search: async () => [
      { bcId: 'bc1', bcTitle: 'Study', nbId: 'n1', nbTitle: 'DSA', pageId: 'p1',
        pageNumber: 1, match: 'handwriting',
        snippet: 'Sorting algorithms. Quicksort: pick a pivot, partition, recurse.' },
      { bcId: 'bc1', bcTitle: 'Study', nbId: 'n1', nbTitle: 'DSA', pageId: 'p1',
        pageNumber: 1, match: 'text', snippet: 'Sorting algorithms' },
      { bcId: 'bc1', bcTitle: 'Study', nbId: null, nbTitle: null, pageId: null,
        match: 'bookcase', snippet: 'Study' },
    ],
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
  ai: {
    status: async () => ({ configured: true, model: 'gemini-3.5-flash' }),
    setKey: async () => ({ configured: true, model: 'gemini-3.5-flash' }),
  },
  updater: {
    getState: async () => ({ currentVersion: '0.5.0', hasToken: false,
      packaged: true, platform: 'darwin', installing: false, lastCheck: null }),
    check: async () => null,
    install: async () => ({ status: 'error', message: 'Demo only' }),
    setToken: async () => ({}),
    clearToken: async () => ({}),
    openTokenPage: async () => ({ ok: true }),
    onProgress: () => () => {},
    onState: () => () => {},
  },
  drive: {
    getStatus: async () => driveStatus,
    setConfig: async () => driveStatus,
    connect: async () => driveStatus,
    disconnect: async () => ({ ...driveStatus, connected: false }),
    backupNow: async () => ({ name: driveStatus.lastBackupName, size: 1234567 }),
    listBackups: async () => [
      { id: 'f1', name: 'macnotes-backup-2026-12-13-013000.zip', size: 1234567,
        createdTime: '2026-12-13T01:30:00.000Z' },
      { id: 'f2', name: 'macnotes-backup-2026-12-12-233000.zip', size: 1180000,
        createdTime: '2026-12-12T23:30:00.000Z' },
    ],
    restore: async () => ({ ok: true, safetyBackup: 'before-restore-demo.zip' }),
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
  const js = (code) => win.webContents.executeJavaScript(code);
  const shot = async (name) => {
    const img = await win.webContents.capturePage();
    const out = path.join(outDir, name);
    fs.writeFileSync(out, img.toPNG());
    console.log(out, img.getSize().width + 'x' + img.getSize().height);
  };
  const clickText = (text) => js(
    "Array.prototype.find.call(document.querySelectorAll('button')," +
    "function(b){return b.textContent.indexOf(" + JSON.stringify(text) + ")>=0}).click()");

  await win.loadFile(path.join(repo, 'renderer', 'index.html'));
  await wait(1200);

  // 1. Handwriting search results.
  await js("var i=document.getElementById('search-input'); i.value='quicksort';" +
    "i.dispatchEvent(new Event('input',{bubbles:true}))");
  await wait(700);
  const searchText = await js("document.getElementById('search-results').textContent");
  if (!/Handwriting/.test(searchText) || !/Quicksort/.test(searchText)) {
    throw new Error('handwriting search did not render: ' + searchText);
  }
  await shot('handwriting-search.png');

  // 2. Settings, Drive section.
  await js("document.getElementById('btn-settings').click()");
  await wait(600);
  await js("document.querySelector('.drive-section').scrollIntoView({block:'start'})");
  await wait(300);
  const driveText = await js("document.getElementById('drive-status').textContent");
  if (!/Connected/.test(driveText)) throw new Error('drive section not connected: ' + driveText);
  await shot('drive-settings.png');

  // 3. Custom paper editor stacked over Settings.
  await clickText('New custom paper');
  await wait(500);
  const editorOk = await js(
    "!!document.querySelector('.custom-paper-preview canvas') && " +
    "document.querySelectorAll('.modal-backdrop').length === 2");
  if (!editorOk) throw new Error('custom paper editor did not stack over Settings');
  await shot('custom-paper-editor.png');
  await js("document.querySelectorAll('.modal-backdrop')[1]" +
    ".querySelector('.modal-actions .pill-btn').click()"); // Cancel editor
  await wait(300);
  await js("document.querySelector('.modal-actions .pill-btn').click()"); // Cancel settings
  await wait(300);

  // 4. Open the notebook via the handwriting result, then paper picker.
  await js("var i=document.getElementById('search-input'); i.value='quicksort';" +
    "i.dispatchEvent(new Event('input',{bubbles:true}))");
  await wait(700);
  await js("document.querySelector('.search-item').click()");
  await wait(900);
  const nbVisible = await js(
    "!document.getElementById('view-notebook').classList.contains('hidden')");
  if (!nbVisible) throw new Error('notebook did not open from search result');
  await js("document.getElementById('btn-page-template').click()");
  await wait(500);
  const pickerText = await js("document.querySelector('.modal').textContent");
  if (!/Pink lines/.test(pickerText) || !/New custom paper/.test(pickerText)) {
    throw new Error('paper picker missing custom tiles: ' + pickerText.slice(0, 200));
  }
  await shot('custom-paper-picker.png');
  await js("document.querySelector('.modal-actions .pill-btn').click()"); // Cancel
  await wait(300);

  // 5. Presentation mode, advance to page 2, then Esc out.
  await js("document.getElementById('btn-present').click()");
  await wait(900);
  let counter = await js("document.getElementById('present-counter').textContent");
  if (!/Page 1 \\/ 3/.test(counter)) throw new Error('presentation page 1 wrong: ' + counter);
  await js("document.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true}))");
  await wait(700);
  counter = await js("document.getElementById('present-counter').textContent");
  if (!/Page 2 \\/ 3/.test(counter)) throw new Error('presentation did not advance: ' + counter);
  await shot('presentation.png');
  await js("document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))");
  await wait(500);
  const hidden = await js(
    "document.getElementById('present-overlay').classList.contains('hidden')");
  if (!hidden) throw new Error('Esc did not exit presentation');
  console.log('presentation Esc exit ok; landed on page 2');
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
