#!/usr/bin/env node
/* Render MacNotes 1.2 demo screenshots with headless Electron: the real
 * renderer/index.html + app.js over a MOCKED preload bridge (seeded
 * subjects/pinboard/flashcards/notebook — no real user data, no network).
 * Usage: node tools/render-12-demo.js [outDir]
 * Writes 01-goals-tick.png, 02-pinboard-resize.png,
 * 03-flashcard-known.png, 04-pen-settings.png, 05-stroke-test.png.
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
if (!electron) { console.error('No Electron binary found.'); process.exit(1); }

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'macnotes-12-demo-'));

fs.writeFileSync(path.join(tmp, 'preload.js'), `
const { contextBridge } = require('electron');
function pad(n) { return String(n).padStart(2, '0'); }
function mondayKey() {
  const now = new Date();
  const mon = new Date(now.getFullYear(), now.getMonth(),
    now.getDate() - ((now.getDay() + 6) % 7));
  return mon.getFullYear() + '-' + pad(mon.getMonth() + 1) + '-' + pad(mon.getDate());
}
const weekKey = mondayKey();
let prefs = {
  pomodoro: false, plainMode: 'countdown', focusMin: 25, breakMin: 5,
  countdownMin: 30, category: 'DSA',
  categories: ['DSA', 'Operating Systems', 'English for IT'],
  subjects: [
    { name: 'DSA', color: '#F4A7C3', weeklyGoalAchieved: true, weeklyGoalWeekKey: weekKey },
    { name: 'Operating Systems', color: '#A8D8C8', weeklyGoalAchieved: false, weeklyGoalWeekKey: weekKey },
    { name: 'English for IT', color: '#B7C9F2', weeklyGoalAchieved: true, weeklyGoalWeekKey: weekKey },
  ],
};
function dateKey(offsetDays) {
  const d = new Date(); d.setDate(d.getDate() + offsetDays);
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
}
const minutes = [35, 50, 25, 65, 40, 80, 55];
const stats = {
  notebooks: 3, pages: 42, pagesEditedToday: 3, pagesEditedWeek: 9,
  studySecondsToday: 55 * 60, studySecondsWeek: 350 * 60,
  studySecondsTotal: 26 * 3600 + 20 * 60, sessionsToday: 2, streakDays: 6,
  flashcardSets: 2, flashcardCards: 14,
  last7Days: minutes.map((m, i) => {
    const d = new Date(); d.setDate(d.getDate() - (6 - i));
    return { date: dateKey(i - 6), weekday: d.getDay(),
      studySeconds: m * 60, pagesEdited: [2, 4, 1, 5, 3, 6, 3][i] };
  }),
  byCategory: [
    { category: 'DSA', studySeconds: 9 * 3600 + 40 * 60, weekSeconds: 3 * 3600 + 25 * 60,
      sessions: 11, weeklyGoalAchieved: true, weeklyGoalWeekKey: weekKey },
    { category: 'Operating Systems', studySeconds: 6 * 3600 + 5 * 60, weekSeconds: 3600 + 50 * 60,
      sessions: 7, weeklyGoalAchieved: false, weeklyGoalWeekKey: weekKey },
    { category: 'English for IT', studySeconds: 5 * 3600 + 30 * 60, weekSeconds: 2 * 3600 + 10 * 60,
      sessions: 8, weeklyGoalAchieved: true, weeklyGoalWeekKey: weekKey },
  ],
  categories: prefs.categories.slice(),
  recentSessions: [
    { id: 's3', mode: 'countdown', seconds: 30 * 60, completed: true, category: 'DSA',
      endedAt: new Date(Date.now() - 25 * 60000).toISOString() },
    { id: 's2', mode: 'countdown', seconds: 25 * 60, completed: true,
      category: 'Operating Systems',
      endedAt: new Date(Date.now() - 2 * 3600000).toISOString() },
  ],
  sessions: [],
  get prefs() { return prefs; },
};
const pinNotes = [
  { id: 'n1', text: 'OS exam — Sunday 9:00. Bring the formula sheet!',
    color: '#FFE8A3', x: 28, y: 26, w: 300, h: 150, strokes: [], image: null },
  { id: 'n2', text: 'Buy a new pen nib', color: '#FFC9D6',
    x: 368, y: 34, w: 140, h: 104, strokes: [], image: null },
  { id: 'n3', text: 'DSA: redo the graph exercises, then the sorting set one more time before Friday.',
    color: '#C9E8D8', x: 52, y: 214, w: 240, h: 196, strokes: [], image: null },
  { id: 'n4', text: 'Drag my corner to resize me!', color: '#C5DBF5',
    x: 330, y: 196, w: 200, h: 128, strokes: [], image: null },
  { id: 'n5', text: 'Tea + review at 20:00', color: '#E3D4F5',
    x: 548, y: 204, w: 138, h: 110, strokes: [], image: null },
];
const notebook = {
  meta: { id: 'nb1', title: 'Pen test', kind: 'notebook' },
  pages: [{ id: 'p1', kind: 'blank', title: '', strokes: [], images: [],
    stickers: [], texts: [
      { id: 't1', x: 64, y: 54, w: 640, fontSize: 27, color: '#2B2135',
        text: 'Pen test — shape recognition off' },
      { id: 't2', x: 64, y: 104, w: 640, fontSize: 16, color: '#7A6A7E',
        text: 'Handwriting stays exactly as drawn: the o and i do not snap.' },
    ], aiText: '' }],
};
const empty = async () => [];
const ok = async () => ({ ok: true });
contextBridge.exposeInMainWorld('macNotes', {
  storage: {
    listBookcases: async () => [{ id: 'bc1', title: 'Semester 5', paletteId: null }],
    listNotebooks: async () => [{ id: 'nb1', title: 'Pen test', kind: 'notebook', pageCount: 1 }],
    getNotebook: async () => JSON.parse(JSON.stringify(notebook)),
    getSettings: async () => ({ autoBackup: false, backupFolder: '', shortcuts: [],
      profilePromptDismissed: true, morningQuote: false, lastQuoteDate: '2999-01-01' }),
    saveSettings: async (s) => s,
    search: empty, savePage: ok, addPage: ok, deletePage: ok, movePage: ok,
    saveAsset: ok, readAsset: async () => null, listCustomPapers: empty,
    leaderboard: async () => ({ rows: [] }),
    listBackups: async () => ({ count: 0, totalBytes: 0, folder: '', versions: [] }),
  },
  organizer: {
    listMonthNotes: empty, listEvents: empty, listReminders: empty, listExams: empty,
    getPinboard: async () => ({ notes: JSON.parse(JSON.stringify(pinNotes)) }),
    savePinboard: ok, updatePinNote: ok, deletePinNote: ok, addPinNote: ok,
    getWhiteboard: async () => ({ strokes: [], texts: [], images: [], camera: { x: 0, y: 0, zoom: 1 } }),
    saveWhiteboard: ok,
    getStudyStats: async () => stats,
    logStudySession: async (s) => s,
    saveStudyPrefs: async (p) => { prefs = p; return p; },
    updateStudySubject: async (name, patch) => {
      const s = prefs.subjects.find((x) => x.name === name);
      if (s) Object.assign(s, patch);
      return { prefs };
    },
    renameStudyCategory: async () => ({ prefs }),
    deleteStudyCategory: async () => ({ prefs }),
    listGoals: empty, addGoal: ok, updateGoal: ok, deleteGoal: ok,
    getTimetable: async () => ({ blocks: [] }),
    listQuizSets: empty, listExamAttempts: empty,
    notify: ok,
  },
  ai: { status: async () => ({ configured: false }) },
  dialog: {}, export: {},
  updater: {
    getState: async () => ({ currentVersion: '1.2.0', hasToken: false, lastCheck: null }),
    onProgress: () => () => {}, onState: () => () => {},
  },
});
`);

/* Page-side steps, run in order; each returns a check string. */
const steps = [
  ['01-goals-tick.png', `async () => {
    const c = document.getElementById('pixel-canvas');
    const r = c.getBoundingClientRect();
    c.dispatchEvent(new MouseEvent('click', { bubbles: true,
      clientX: r.left + r.width * 454 / 480, clientY: r.top + r.height * 194 / 300 }));
    await new Promise((res) => setTimeout(res, 900));
    const panel = document.getElementById('zone-coffee');
    if (panel.classList.contains('hidden')) throw new Error('coffee panel did not open');
    const list = document.getElementById('subject-list');
    const text = list.textContent;
    if (!/Achieved/.test(text) || !/this week/.test(text)) {
      throw new Error('subject rows missing tick/hours: ' + text);
    }
    if (/target/i.test(text)) throw new Error('target still shown: ' + text);
    const boxes = [...list.querySelectorAll('input[type=checkbox]')];
    if (!boxes.some((b) => b.checked) || !boxes.some((b) => !b.checked)) {
      throw new Error('need both ticked and unticked subjects');
    }
    panel.scrollTop = 0;
    const t = document.getElementById('toast'); if (t) t.classList.add('hidden');
    return 'subjects: ' + text.replace(/\\s+/g, ' ').slice(0, 160);
  }`, `(() => {
    const panel = document.getElementById('zone-coffee').getBoundingClientRect();
    const grid = document.getElementById('stat-grid').getBoundingClientRect();
    return { x: Math.floor(panel.x - 24), y: Math.floor(panel.y - 24),
      width: Math.ceil(panel.width + 48),
      height: Math.ceil(grid.bottom - panel.y + 40) };
  })()`],
  ['02-pinboard-resize.png', `async () => {
    document.querySelector('#zone-coffee [data-close-panel]').click();
    await new Promise((res) => setTimeout(res, 300));
    document.getElementById('zone-pinboard').classList.remove('hidden');
    document.getElementById('panel-backdrop').classList.remove('hidden');
    await window.MacNotesStudyUI.refreshPinboard();
    await new Promise((res) => setTimeout(res, 500));
    const notes = [...document.querySelectorAll('#pinboard .pin-note')];
    const sizes = notes.map((n) => Math.round(n.getBoundingClientRect().width) +
      'x' + Math.round(n.getBoundingClientRect().height));
    if (notes.length < 4) throw new Error('pin notes missing: ' + notes.length);
    if (new Set(sizes).size < 4) throw new Error('notes not different sizes: ' + sizes);
    if (!document.querySelector('.pin-resize-handle')) throw new Error('no resize handle');
    const t = document.getElementById('toast'); if (t) t.classList.add('hidden');
    return 'pin sizes: ' + sizes.join(', ');
  }`],
  ['03-flashcard-known.png', `async () => {
    document.getElementById('zone-pinboard').classList.add('hidden');
    document.getElementById('panel-backdrop').classList.add('hidden');
    window.MacNotesAI.openFlashcardLibrary();
    await new Promise((res) => setTimeout(res, 400));
    const click = (needle) => {
      const btn = [...document.querySelectorAll('.modal-body button')]
        .find((b) => b.textContent.indexOf(needle) >= 0);
      if (!btn) throw new Error('button not found: ' + needle +
        ' in ' + document.querySelector('.modal-body').textContent.slice(0, 300));
      btn.click();
    };
    click('Operating Systems');
    await new Promise((res) => setTimeout(res, 400));
    click('Study');
    await new Promise((res) => setTimeout(res, 500));
    const body = document.querySelector('.modal-body');
    const text = body.textContent;
    for (const needle of ['Know', 'Still learning', '3 / 6 known']) {
      if (text.indexOf(needle) < 0) throw new Error('missing "' + needle + '": ' + text.slice(0, 300));
    }
    body.scrollTop = 0;
    const t = document.getElementById('toast'); if (t) t.classList.add('hidden');
    return 'flashcards: ' + text.replace(/\\s+/g, ' ').slice(0, 160);
  }`, `(() => {
    const modal = document.querySelector('.modal').getBoundingClientRect();
    const rows = document.querySelectorAll('.study-card-row');
    const last = rows[Math.min(3, rows.length - 1)].getBoundingClientRect();
    return { x: Math.floor(modal.x - 24), y: Math.floor(modal.y - 24),
      width: Math.ceil(modal.width + 48),
      height: Math.ceil(last.bottom - modal.y + 18) };
  })()`],
  ['04-pen-settings.png', `async () => {
    document.getElementById('modal-root').innerHTML = '';
    document.getElementById('btn-settings').click();
    await new Promise((res) => setTimeout(res, 700));
    const shape = document.getElementById('settings-shape-recognition');
    const pen = document.getElementById('settings-pen-sensitivity');
    if (!shape || !pen) throw new Error('settings rows missing');
    if (shape.checked) throw new Error('shape recognition must be OFF');
    const body = document.querySelector('.modal-body');
    // Scroll so both rows are in frame if they fit; centre on the pair.
    const sr = shape.closest('.settings-row').getBoundingClientRect();
    const pr = pen.closest('.settings-row').getBoundingClientRect();
    const br = body.getBoundingClientRect();
    body.scrollTop += (sr.top + pr.bottom) / 2 - (br.top + br.bottom) / 2;
    await new Promise((res) => setTimeout(res, 350));
    const sr2 = shape.closest('.settings-row').getBoundingClientRect();
    const pr2 = pen.closest('.settings-row').getBoundingClientRect();
    const br2 = body.getBoundingClientRect();
    const t = document.getElementById('toast'); if (t) t.classList.add('hidden');
    return 'shape off, pen ' + pen.value + '%, shape in view ' +
      (sr2.top >= br2.top - 2 && sr2.bottom <= br2.bottom + 2) +
      ', pen in view ' + (pr2.top >= br2.top - 2 && pr2.bottom <= br2.bottom + 2);
  }`],
  ['05-stroke-test.png', `async () => {
    document.getElementById('modal-root').innerHTML = '';
    await window.MacNotesStudyUI.openNotebook('bc1', 'nb1');
    await new Promise((res) => setTimeout(res, 800));
    const shapeBtn = document.getElementById('btn-beautify');
    if (shapeBtn && shapeBtn.getAttribute('aria-pressed') === 'true') {
      throw new Error('shape recognition must be off for the stroke test');
    }
    const sizeRange = document.getElementById('size-range');
    if (sizeRange) { sizeRange.value = '5';
      sizeRange.dispatchEvent(new Event('input', { bubbles: true }));
      sizeRange.dispatchEvent(new Event('change', { bubbles: true })); }
    const canvas = document.getElementById('draw-canvas');
    const r = canvas.getBoundingClientRect();
    const sx = r.width / 794, sy = r.height / 1123;
    const fire = (type, x, y, pressure) => {
      canvas.dispatchEvent(new PointerEvent(type, { bubbles: true,
        pointerId: 7, pointerType: 'pen', isPrimary: true,
        buttons: type === 'pointerup' ? 0 : 1, button: 0,
        pressure: type === 'pointerup' ? 0 : pressure,
        clientX: r.left + x * sx, clientY: r.top + y * sy }));
    };
    const stroke = async (pts, pressure) => {
      fire('pointerdown', pts[0][0], pts[0][1], pressure);
      for (const p of pts.slice(1)) {
        fire('pointermove', p[0], p[1], pressure);
        await new Promise((res) => setTimeout(res, 12));
      }
      fire('pointerup', pts[pts.length - 1][0], pts[pts.length - 1][1], 0);
      await new Promise((res) => setTimeout(res, 120));
    };
    // Wobbly hand-drawn "o" (uneven radius, ends not quite meeting).
    const o = [];
    for (let i = 0; i <= 26; i++) {
      const a = -0.4 + (i / 26) * Math.PI * 2.05;
      const rad = 62 + Math.sin(i * 1.7) * 4 + (i % 5 === 0 ? 3 : 0);
      o.push([210 + Math.cos(a) * rad * 0.92, 330 + Math.sin(a) * rad * 1.08]);
    }
    await stroke(o, 0.55);
    // "i": wobbly stem + separate dot.
    await stroke([[360, 300], [352, 340], [358, 380], [350, 418], [362, 428]], 0.55);
    await stroke([[352, 250], [364, 242], [374, 252], [366, 264], [354, 262]], 0.6);
    // Fast stroke: a few far-apart samples, interpolated by the engine.
    await stroke([[120, 560], [330, 505], [560, 545], [690, 470]], 0.5);
    await stroke([[130, 640], [360, 600], [620, 635]], 0.45);
    await new Promise((res) => setTimeout(res, 1100));
    const t = document.getElementById('toast'); if (t) t.classList.add('hidden');
    return 'strokes drawn, canvas ' + Math.round(r.width) + 'x' + Math.round(r.height);
  }`],
];

fs.writeFileSync(path.join(tmp, 'main.js'), `
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const repo = ${JSON.stringify(repo)};
const outDir = ${JSON.stringify(outDir)};
const preload = ${JSON.stringify(path.join(tmp, 'preload.js'))};
const steps = ${JSON.stringify(steps)};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
app.setPath('userData', path.join(__dirname, 'user-data'));
app.disableHardwareAcceleration();
app.whenReady().then(async () => {
  const win = new BrowserWindow({
    width: 1440, height: 1280, show: false,
    webPreferences: { offscreen: true, preload, contextIsolation: true, nodeIntegration: false },
  });
  win.webContents.on('console-message', (e, level, message) => {
    if (level >= 2) console.error('[page]', message);
  });
  await win.loadFile(path.join(repo, 'renderer', 'index.html'));
  await sleep(600);
  // Seed localStorage (light theme, flashcards with known marks, shape
  // recognition left at its default OFF, pen sensitivity 130%), reload.
  await win.webContents.executeJavaScript(\`(() => {
    localStorage.setItem('macnotes-theme', 'light');
    localStorage.removeItem('macnotes-beautify');
    localStorage.setItem('macnotes-pen-settings', JSON.stringify(
      { pressure: 130, smoothness: 12, minWidth: 40, maxWidth: 120 }));
    const now = Date.now();
    localStorage.setItem('macnotes-flashcard-folders', JSON.stringify([
      { id: 'f-os', name: 'Operating Systems', color: '#A8D8C8', createdAt: now - 3 * 86400000 },
    ]));
    const card = (front, back, known) => known
      ? { front, back, known: true } : { front, back };
    localStorage.setItem('macnotes-flashcard-sets', JSON.stringify([
      { id: 's-os', title: 'OS — scheduling & deadlock', scope: 'manual',
        source: 'manual', folderId: 'f-os', color: '#A8D8C8',
        createdAt: now - 86400000, quiz: [], cards: [
          card('What does FCFS stand for?', 'First come, first served', true),
          card('The Banker algorithm avoids what?', 'Deadlock, by checking for a safe state', true),
          card('Round robin quantum too large becomes…?', 'First come, first served', true),
          card('Four deadlock conditions?', 'Mutual exclusion, hold and wait, no preemption, circular wait'),
          card('SJF minimises…?', 'Average waiting time'),
          card('Aging prevents…?', 'Starvation'),
        ] },
    ]));
    location.reload();
  })()\`);
  await sleep(1600);
  for (const [name, code, crop] of steps) {
    const check = await win.webContents.executeJavaScript('(' + code + ')()');
    await sleep(300);
    const rect = crop ? await win.webContents.executeJavaScript(crop) : undefined;
    const img = await win.webContents.capturePage(rect);
    const out = path.join(outDir, name);
    fs.writeFileSync(out, img.toPNG());
    console.log(out, img.getSize().width + 'x' + img.getSize().height, check);
  }
  app.quit();
}).catch((e) => { console.error(e); app.exit(1); });
`);

let cmd = electron;
let args = ['--no-sandbox', path.join(tmp, 'main.js')];
if (process.platform === 'linux' && !process.env.DISPLAY) {
  try { execFileSync('which', ['xvfb-run'], { stdio: 'pipe' }); args = ['-a', electron, ...args]; cmd = 'xvfb-run'; } catch (e) { /* try direct */ }
}
const res = spawnSync(cmd, args, { stdio: 'inherit', timeout: 180000 });
fs.rmSync(tmp, { recursive: true, force: true });
process.exit(res.status == null ? 1 : res.status);
