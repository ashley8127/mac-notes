#!/usr/bin/env node
/* Render the exam-countdown room + coffee-cup study panel (real
   renderer/index.html + app.js + pixel-home.js, mocked preload bridge
   with an ESP exam 12 days out and a week of study stats) in headless
   Electron, like render-updater-settings.js.
   Usage: node tools/render-coffee-demo.js [outDir] */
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

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'coffee-demo-'));

// Mock bridge: a small library, ESP exam in 12 days (+ OS later), and
// a week of study sessions so the stats/bars render populated.
fs.writeFileSync(path.join(tmp, 'preload.js'), `
const { contextBridge } = require('electron');
const bookcases = [
  { id: 'bc1', title: 'Study', palette: ['#102B53', '#50698D', '#CEB5D4', '#4E7AB1', '#7D9FC0'] },
  { id: 'bc2', title: 'My Bookshelf', palette: ['#C65D7B', '#EFA8BE', '#F9E8EE', '#F3C6D3', '#E88CA0'] },
  { id: 'bc3', title: 'Ideas', palette: ['#2E7D6B', '#7FC8B5', '#DFF5EE', '#A8DFCF', '#4FA98F'] },
];
const notebooks = {
  bc1: [{ id: 'n1', title: 'DSA', pageCount: 24 }, { id: 'n2', title: 'OOP', pageCount: 18 },
        { id: 'n3', title: 'Macro', pageCount: 31 }, { id: 'n4', title: 'English', pageCount: 12 },
        { id: 'n5', title: 'OS Notes', pageCount: 16 }],
  bc2: [],
  bc3: [{ id: 'n7', title: 'Sketches', pageCount: 9 }, { id: 'n8', title: 'Notes', pageCount: 14 }],
};
function dateKey(offsetDays) {
  const d = new Date(); d.setDate(d.getDate() + offsetDays);
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') +
    '-' + String(d.getDate()).padStart(2, '0');
}
const exams = [
  { id: 'ex1', name: 'ESP', date: dateKey(12), createdAt: new Date().toISOString() },
  { id: 'ex2', name: 'OS', date: dateKey(19), createdAt: new Date().toISOString() },
];
const minutes = [25, 40, 0, 55, 30, 75, 50];
const stats = {
  notebooks: 7, pages: 124, pagesEditedToday: 6, pagesEditedWeek: 23,
  studySecondsToday: 50 * 60, studySecondsWeek: 275 * 60,
  studySecondsTotal: 14 * 3600 + 20 * 60, sessionsToday: 2, streakDays: 5,
  flashcardSets: 12, flashcardCards: 214,
  last7Days: minutes.map((m, i) => {
    const d = new Date(); d.setDate(d.getDate() - (6 - i));
    return { date: dateKey(i - 6), weekday: d.getDay(),
      studySeconds: m * 60, pagesEdited: [2, 4, 0, 5, 3, 6, 6][i] };
  }),
  recentSessions: [
    { id: 's3', mode: 'pomodoro-focus', seconds: 25 * 60, completed: true,
      endedAt: new Date(Date.now() - 20 * 60000).toISOString() },
    { id: 's2', mode: 'pomodoro-break', seconds: 5 * 60, completed: true,
      endedAt: new Date(Date.now() - 50 * 60000).toISOString() },
    { id: 's1', mode: 'countdown', seconds: 25 * 60, completed: true,
      endedAt: new Date(Date.now() - 90 * 60000).toISOString() },
  ],
  prefs: { pomodoro: true, plainMode: 'countdown', focusMin: 25, breakMin: 5, countdownMin: 30 },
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
    getPinboard: async () => ({ notes: [
      { text: 'Exam soon', color: '#FFE8A3' }, { text: 'Buy pens', color: '#FFC9D6' },
      { text: 'Read ch.4', color: '#C9E8D8' }] }),
    getWhiteboard: async () => ({ strokes: [], texts: [], images: [] }),
    listExams: async () => exams,
    addExam: async (e) => e,
    deleteExam: async () => ({ ok: true }),
    getStudyStats: async () => stats,
    logStudySession: async (s) => s,
    saveStudyPrefs: async (p) => p,
    notify: async () => ({ ok: true }),
  },
  ai: { status: async () => ({ configured: false }) },
  dialog: {},
  export: {},
  updater: {
    getState: async () => ({ currentVersion: '0.5.0', hasToken: false, lastCheck: null }),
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
    width: 1440, height: 900, show: false,
    webPreferences: { offscreen: true, preload, contextIsolation: true, nodeIntegration: false },
  });
  await win.loadFile(path.join(repo, 'renderer', 'index.html'));
  await win.webContents.executeJavaScript(
    "localStorage.setItem('macnotes-theme', 'light'); location.reload();");
  await sleep(1200);
  // 1) Room with the ESP countdown badge on the desk.
  let img = await win.webContents.capturePage();
  let out = path.join(outDir, 'exam-countdown-room.png');
  fs.writeFileSync(out, img.toPNG());
  console.log(out, img.getSize().width + 'x' + img.getSize().height);
  // 2) Click the desk coffee mug (scene 454,194 of 480x300) -> panel,
  //    then start the Pomodoro timer so the shot shows it running.
  await win.webContents.executeJavaScript(\`(() => {
    const c = document.getElementById('pixel-canvas');
    const r = c.getBoundingClientRect();
    c.dispatchEvent(new MouseEvent('click', { bubbles: true,
      clientX: r.left + r.width * 454 / 480, clientY: r.top + r.height * 194 / 300 }));
  })()\`);
  await sleep(700);
  const open = await win.webContents.executeJavaScript(
    "!document.getElementById('zone-coffee').classList.contains('hidden')");
  if (!open) throw new Error('coffee panel did not open from the mug click');
  await win.webContents.executeJavaScript(
    "document.getElementById('btn-timer-toggle').click()");
  await sleep(1600);
  const clock = await win.webContents.executeJavaScript(
    "document.getElementById('timer-clock').textContent");
  const cards = await win.webContents.executeJavaScript(
    "document.querySelectorAll('#stat-grid .stat-card').length");
  if (clock.indexOf('24:5') !== 0) throw new Error('timer not running from 25:00, clock=' + clock);
  if (cards !== 9) throw new Error('expected 9 stat cards, got ' + cards);
  img = await win.webContents.capturePage();
  out = path.join(outDir, 'coffee-study-panel.png');
  fs.writeFileSync(out, img.toPNG());
  console.log(out, img.getSize().width + 'x' + img.getSize().height, 'clock=' + clock);
  // 3) Calendar panel with the exam countdown form/list.
  await win.webContents.executeJavaScript(
    "document.querySelector('#zone-coffee [data-close-panel]').click()");
  await sleep(300);
  await win.webContents.executeJavaScript(\`(() => {
    const c = document.getElementById('pixel-canvas');
    const r = c.getBoundingClientRect();
    c.dispatchEvent(new MouseEvent('click', { bubbles: true,
      clientX: r.left + r.width * 416 / 480, clientY: r.top + r.height * 231 / 300 }));
  })()\`);
  await sleep(700);
  const examText = await win.webContents.executeJavaScript(
    "document.getElementById('exam-list').textContent");
  if (!/ESP/.test(examText) || !/12 days left/.test(examText)) {
    throw new Error('exam list did not render countdown: ' + examText);
  }
  img = await win.webContents.capturePage();
  out = path.join(outDir, 'exam-countdown-calendar.png');
  fs.writeFileSync(out, img.toPNG());
  console.log(out, img.getSize().width + 'x' + img.getSize().height, 'badge-click=calendar');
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
