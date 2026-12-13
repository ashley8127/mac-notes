#!/usr/bin/env node
/* Render the Study corner with the hand-picked study category picker
   (real renderer/index.html + app.js, mocked preload bridge whose
   stats include a by-category breakdown and an old Uncategorized
   session) in headless Electron, like render-coffee-demo.js.
   Usage: node tools/render-study-category-demo.js [outDir]
   Writes <outDir>/study-category.png (the coffee panel, cropped). */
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

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'study-category-demo-'));

fs.writeFileSync(path.join(tmp, 'preload.js'), `
const { contextBridge } = require('electron');
const bookcases = [
  { id: 'bc1', title: 'Study', palette: ['#102B53', '#50698D', '#CEB5D4', '#4E7AB1', '#7D9FC0'] },
];
const notebooks = { bc1: [{ id: 'n1', title: 'Notes', pageCount: 12 }] };
function dateKey(offsetDays) {
  const d = new Date(); d.setDate(d.getDate() + offsetDays);
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') +
    '-' + String(d.getDate()).padStart(2, '0');
}
const minutes = [25, 40, 0, 55, 30, 75, 50];
let prefs = { pomodoro: false, plainMode: 'countdown', focusMin: 25, breakMin: 5,
  countdownMin: 30, category: 'DSA',
  categories: ['DSA', 'Operating Systems', 'English for IT'] };
const stats = {
  notebooks: 1, pages: 12, pagesEditedToday: 2, pagesEditedWeek: 6,
  studySecondsToday: 50 * 60, studySecondsWeek: 275 * 60,
  studySecondsTotal: 5 * 3600 + 30 * 60, sessionsToday: 2, streakDays: 5,
  flashcardSets: 3, flashcardCards: 64,
  last7Days: minutes.map((m, i) => {
    const d = new Date(); d.setDate(d.getDate() - (6 - i));
    return { date: dateKey(i - 6), weekday: d.getDay(),
      studySeconds: m * 60, pagesEdited: [2, 4, 0, 5, 3, 6, 2][i] };
  }),
  byCategory: [
    { category: 'DSA', studySeconds: 150 * 60, sessions: 4 },
    { category: 'Operating Systems', studySeconds: 95 * 60, sessions: 3 },
    { category: 'Uncategorized', studySeconds: 85 * 60, sessions: 2 },
  ],
  categories: prefs.categories.slice(),
  recentSessions: [
    { id: 's3', mode: 'countdown', seconds: 25 * 60, completed: true, category: 'DSA',
      endedAt: new Date(Date.now() - 20 * 60000).toISOString() },
    { id: 's2', mode: 'pomodoro-focus', seconds: 25 * 60, completed: true,
      category: 'Operating Systems',
      endedAt: new Date(Date.now() - 90 * 60000).toISOString() },
    { id: 's1', mode: 'countdown', seconds: 30 * 60, completed: true,
      endedAt: new Date(Date.now() - 26 * 3600000).toISOString() },
  ],
  get prefs() { return prefs; },
};
contextBridge.exposeInMainWorld('macNotes', {
  storage: {
    listBookcases: async () => bookcases,
    listNotebooks: async (bcId) => notebooks[bcId] || [],
    getSettings: async () => ({ autoBackup: false, backupFolder: null, shortcuts: [], profilePromptDismissed: true, morningQuote: false, lastQuoteDate: '2999-01-01' }),
    saveSettings: async (s) => s,
    search: async () => [],
  },
  organizer: {
    listMonthNotes: async () => [],
    listEvents: async () => [],
    listReminders: async () => [],
    getPinboard: async () => ({ notes: [] }),
    getWhiteboard: async () => ({ strokes: [], texts: [], images: [] }),
    listExams: async () => [],
    getStudyStats: async () => stats,
    logStudySession: async (s) => s,
    saveStudyPrefs: async (p) => { prefs = p; return p; },
    notify: async () => ({ ok: true }),
  },
  ai: { status: async () => ({ configured: false }) },
  dialog: {},
  export: {},
  updater: {
    getState: async () => ({ currentVersion: '0.7.5', hasToken: false, lastCheck: null }),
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
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
app.disableHardwareAcceleration();
app.whenReady().then(async () => {
  const win = new BrowserWindow({
    width: 1100, height: 1240, show: false,
    webPreferences: { offscreen: true, preload, contextIsolation: true, nodeIntegration: false },
  });
  await win.loadFile(path.join(repo, 'renderer', 'index.html'));
  await win.webContents.executeJavaScript(
    "localStorage.setItem('macnotes-theme', 'light'); location.reload();");
  await sleep(1200);
  // Click the desk coffee mug (scene 454,194 of 480x300) -> Study corner.
  await win.webContents.executeJavaScript(\`(() => {
    const c = document.getElementById('pixel-canvas');
    const r = c.getBoundingClientRect();
    c.dispatchEvent(new MouseEvent('click', { bubbles: true,
      clientX: r.left + r.width * 454 / 480, clientY: r.top + r.height * 194 / 300 }));
  })()\`);
  await sleep(800);
  const state1 = await win.webContents.executeJavaScript(\`(() => ({
    open: !document.getElementById('zone-coffee').classList.contains('hidden'),
    category: document.getElementById('timer-category').value,
    options: [...document.getElementById('timer-category').options].map((o) => o.value),
    breakdown: document.getElementById('category-list').textContent,
    radius: getComputedStyle(document.getElementById('timer-category')).borderRadius,
  }))()\`);
  if (!state1.open) throw new Error('coffee panel did not open from the mug click');
  if (state1.category !== 'DSA') throw new Error('picker not on DSA: ' + JSON.stringify(state1));
  for (const name of ['', 'DSA', 'Operating Systems', 'English for IT']) {
    if (!state1.options.includes(name)) throw new Error('option missing: ' + name);
  }
  if (!/DSA/.test(state1.breakdown) || !/Uncategorized/.test(state1.breakdown)) {
    throw new Error('by-category breakdown missing: ' + state1.breakdown);
  }
  // Prove adding a category by hand selects it, then pick DSA again
  // for the screenshot.
  await win.webContents.executeJavaScript(\`(() => {
    document.getElementById('timer-category-new').value = 'Macroeconomics';
    document.getElementById('btn-timer-category-add').click();
  })()\`);
  await sleep(400);
  const added = await win.webContents.executeJavaScript(
    "document.getElementById('timer-category').value");
  if (added !== 'Macroeconomics') throw new Error('add-category did not select it: ' + added);
  await win.webContents.executeJavaScript(\`(() => {
    const s = document.getElementById('timer-category');
    s.value = 'DSA';
    s.dispatchEvent(new Event('change', { bubbles: true }));
    document.getElementById('zone-coffee').scrollTop = 0;
    const t = document.getElementById('toast'); if (t) t.classList.add('hidden');
  })()\`);
  await sleep(400);
  const rect = await win.webContents.executeJavaScript(\`(() => {
    const r = document.getElementById('zone-coffee').getBoundingClientRect();
    return { x: Math.max(0, Math.floor(r.x)), y: Math.max(0, Math.floor(r.y)),
      width: Math.ceil(r.width), height: Math.ceil(r.height) };
  })()\`);
  const img = await win.webContents.capturePage(rect);
  const out = path.join(outDir, 'study-category.png');
  fs.writeFileSync(out, img.toPNG());
  console.log(out, img.getSize().width + 'x' + img.getSize().height,
    'category=DSA options=' + state1.options.join('|'),
    'added=Macroeconomics radius=' + state1.radius);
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
