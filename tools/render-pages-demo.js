#!/usr/bin/env node
/* Render scratch-paper / spread / sidebar demo screenshots with headless
 * Electron: the REAL renderer/index.html + app.js over a stubbed preload
 * bridge (in-memory notebook, no disk, no network). The script drives
 * the actual UI — search-open the notebook, click Scratch paper and
 * scribble on it, toggle Spread and draw on the facing page, flip to
 * the odd last spread, hide the pages sidebar — asserting DOM/state at
 * each step, then writes:
 *   docs/shots/scratch-paper.png, spread-view.png, sidebar-hidden.png
 * Usage: node tools/render-pages-demo.js [outDir]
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

const W = 1600, H = 1024;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pages-demo-'));

/* Preload stub: contextIsolation off, so assigning window.macNotes here
 * is exactly what the real preload exposes. Seed = 5-page notebook
 * (odd count, to exercise the last-spread end sheet). */
fs.writeFileSync(path.join(tmp, 'preload.js'), `
'use strict';
function wave(x0, y0, len, amp, color, size) {
  const points = [];
  for (let i = 0; i <= 40; i++) {
    points.push({ x: x0 + (len * i) / 40, y: y0 + Math.sin(i / 4) * amp, p: 0.5 });
  }
  return { tool: 'pen', color, size, points };
}
function page(id, title, strokes, texts) {
  return { id, kind: 'blank', title, strokes, texts: texts || [],
    images: [], stickers: [], template: 'line' };
}
const notebook = {
  meta: { id: 'nb1', title: 'DSA', paper: { template: 'line', pattern: null } },
  pages: [
    page('p1', 'Sorting', [wave(90, 300, 520, 16, '#2B2135', 3), wave(90, 380, 460, 14, '#C65D7B', 3)],
      [{ id: 't1', x: 80, y: 110, w: 560, text: 'Sorting algorithms', fontSize: 30, color: '#C65D7B' },
       { id: 't2', x: 80, y: 180, w: 620, text: 'Quicksort: pivot, partition, recurse. Average O(n log n).', fontSize: 19, color: '#2B2135' }]),
    page('p2', 'Merge sort', [wave(90, 320, 500, 15, '#1971C2', 3)],
      [{ id: 't3', x: 80, y: 110, w: 560, text: 'Merge sort', fontSize: 30, color: '#1971C2' },
       { id: 't4', x: 80, y: 180, w: 620, text: 'Split, sort halves, merge. Always O(n log n), stable.', fontSize: 19, color: '#2B2135' }]),
    page('p3', 'Heap sort', [wave(90, 320, 480, 15, '#2F9E44', 3)],
      [{ id: 't5', x: 80, y: 110, w: 560, text: 'Heap sort', fontSize: 30, color: '#2F9E44' }]),
    page('p4', 'Hashing', [wave(90, 320, 480, 15, '#7048E8', 3)],
      [{ id: 't6', x: 80, y: 110, w: 560, text: 'Hash tables', fontSize: 30, color: '#7048E8' }]),
    page('p5', 'Graphs', [wave(90, 320, 480, 15, '#F08C00', 3)],
      [{ id: 't7', x: 80, y: 110, w: 560, text: 'Graphs: BFS / DFS', fontSize: 30, color: '#F08C00' }]),
  ],
};
window.__saves = [];
window.macNotes = {
  storage: {
    listBookcases: async () => [{ id: 'bc1', title: 'Study', paletteId: null }],
    listNotebooks: async () => [{ id: 'nb1', title: 'DSA', pageCount: 5 }],
    getNotebook: async () => notebook,
    savePage: async (bcId, nbId, pg) => {
      window.__saves.push({ pageId: pg.id, strokes: (pg.strokes || []).length });
      const i = notebook.pages.findIndex((x) => x.id === pg.id);
      if (i >= 0) notebook.pages[i] = pg;
    },
    search: async () => [{ bcId: 'bc1', bcTitle: 'Study', nbId: 'nb1',
      nbTitle: 'DSA', pageId: null, snippet: 'DSA' }],
    getSettings: async () => ({ shortcuts: [], profile: null, profilePromptDismissed: true }),
    saveSettings: async () => {},
  },
  organizer: {
    getDayNote: async () => ({ text: '' }),
    listMonthNotes: async () => [],
    listEvents: async () => [],
    listReminders: async () => [],
    getPinboard: async () => ({ notes: [] }),
    getWhiteboard: async () => ({ strokes: [], texts: [], images: [] }),
    saveWhiteboard: async () => {},
  },
  dialog: { openImage: async () => ({ canceled: true }), openPdf: async () => ({ canceled: true }) },
  export: { savePng: async () => {}, notebookPdf: async () => {} },
  updater: {
    getState: async () => ({ currentVersion: '0.5.0', hasToken: false, lastCheck: null }),
    onState: () => {}, onProgress: () => {},
  },
  ai: { status: async () => ({ configured: false }) },
};
`);

fs.writeFileSync(path.join(tmp, 'main.js'), `
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
app.disableHardwareAcceleration();
app.whenReady().then(async () => {
  const win = new BrowserWindow({
    width: ${W}, height: ${H}, show: false,
    webPreferences: {
      offscreen: true, contextIsolation: false, nodeIntegration: false,
      preload: path.join(__dirname, 'preload.js'),
    },
  });
  const run = (code) => win.webContents.executeJavaScript(code);
  const shot = async (name) => {
    await sleep(350);
    const img = await win.webContents.capturePage();
    const png = path.join(${JSON.stringify(outDir)}, name);
    fs.writeFileSync(png, img.toPNG());
    console.log(png, img.getSize().width + 'x' + img.getSize().height);
  };
  await win.loadFile(${JSON.stringify(path.join(repo, 'renderer', 'index.html'))});
  await sleep(900);

  // Open the seeded notebook through the real search UI.
  await run(\`(async () => {
    const input = document.getElementById('search-input');
    input.value = 'DSA';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 600));
    const item = document.querySelector('.search-item');
    if (!item) throw new Error('search result missing');
    item.click();
    // Settle past the open-notebook autosave debounce (800ms) so the
    // scratch no-save assertion starts from a clean baseline.
    await new Promise((r) => setTimeout(r, 1600));
    if (document.getElementById('view-notebook').classList.contains('hidden')) {
      throw new Error('notebook view did not open');
    }
    return document.getElementById('page-title').textContent;
  })()\`).then((t) => console.log('opened notebook, title:', t));

  // 1) Scratch paper: open, scribble, prove nothing was saved.
  const scratch = await run(\`(async () => {
    const savesBefore = window.__saves.length;
    document.getElementById('btn-scratch').click();
    await new Promise((r) => setTimeout(r, 250));
    const panel = document.getElementById('scratch-panel');
    const cv = document.getElementById('scratch-canvas');
    const r = cv.getBoundingClientRect();
    const fire = (type, x, y) => cv.dispatchEvent(new PointerEvent(type, {
      bubbles: true, pointerId: 1, isPrimary: true, pressure: 0.5,
      clientX: r.left + x, clientY: r.top + y }));
    fire('pointerdown', 60, 120);
    for (let i = 1; i <= 24; i++) fire('pointermove', 60 + i * 13, 120 + Math.sin(i / 3) * 42);
    fire('pointerup', 372, 120);
    fire('pointerdown', 70, 300);
    for (let i = 1; i <= 20; i++) fire('pointermove', 70 + i * 14, 300 + Math.cos(i / 3) * 36);
    fire('pointerup', 350, 300);
    await new Promise((r2) => setTimeout(r2, 1200)); // past autosave debounce
    const data = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data;
    let ink = 0; for (let i = 3; i < data.length; i += 4) if (data[i] > 0) ink++;
    return { visible: !panel.classList.contains('hidden'), ink,
      savesBefore, savesAfter: window.__saves.length, saves: window.__saves,
      rightOfPage: panel.getBoundingClientRect().left >=
        document.getElementById('page-wrap').getBoundingClientRect().right - 4 };
  })()\`);
  console.log('scratch:', JSON.stringify(scratch));
  if (!scratch.visible || scratch.ink < 200 || !scratch.rightOfPage) {
    throw new Error('scratch paper did not open/draw right of the page');
  }
  if (scratch.savesAfter !== scratch.savesBefore) {
    throw new Error('scratch drawing triggered a notebook save');
  }
  await shot('scratch-paper.png');

  // 2) Spread view: facing pages, draw on the RIGHT sheet, autosave p2.
  const spread = await run(\`(async () => {
    document.getElementById('btn-scratch-close').click();
    document.getElementById('btn-spread').click();
    await new Promise((r) => setTimeout(r, 500));
    const title = document.getElementById('page-title').textContent;
    const scalerR = document.getElementById('page-scaler-r');
    const cv = document.getElementById('draw-canvas-r');
    const r = cv.getBoundingClientRect();
    const fire = (type, x, y) => cv.dispatchEvent(new PointerEvent(type, {
      bubbles: true, pointerId: 2, isPrimary: true, pressure: 0.5,
      clientX: r.left + x, clientY: r.top + y }));
    fire('pointerdown', r.width * 0.18, r.height * 0.52);
    for (let i = 1; i <= 24; i++) {
      fire('pointermove', r.width * (0.18 + i * 0.024), r.height * 0.52 + Math.sin(i / 3) * 26);
    }
    fire('pointerup', r.width * 0.75, r.height * 0.52);
    await new Promise((r2) => setTimeout(r2, 1400)); // autosave debounce
    return { title, rightVisible: !scalerR.classList.contains('hidden'),
      saves: window.__saves.slice(-4) };
  })()\`);
  console.log('spread:', JSON.stringify(spread));
  if (!/Pages 1/.test(spread.title) || !spread.rightVisible) {
    throw new Error('spread view did not show pages 1-2');
  }
  if (!spread.saves.some((s) => s.pageId === 'p2' && s.strokes >= 2)) {
    throw new Error('drawing on the right sheet did not autosave page p2');
  }
  await shot('spread-view.png');

  // 3) Flip spreads: 3-4, then odd last page alone + end sheet, back.
  const flips = await run(\`(async () => {
    const title = () => document.getElementById('page-title').textContent;
    const next = document.getElementById('btn-page-next');
    const prev = document.getElementById('btn-page-prev');
    next.click(); await new Promise((r) => setTimeout(r, 950));
    const t34 = title();
    next.click(); await new Promise((r) => setTimeout(r, 950));
    const t5 = title();
    const endVisible = !document.getElementById('spread-end').classList.contains('hidden');
    next.click(); await new Promise((r) => setTimeout(r, 400));
    const tStill5 = title();
    prev.click(); await new Promise((r) => setTimeout(r, 950));
    return { t34, t5, endVisible, tStill5, tBack: title() };
  })()\`);
  console.log('flips:', JSON.stringify(flips));
  if (!/Pages 3/.test(flips.t34) || !/Page 5/.test(flips.t5) || !flips.endVisible ||
      flips.tStill5 !== flips.t5 || !/Pages 3/.test(flips.tBack)) {
    throw new Error('spread flipping / odd last page handling broken');
  }

  // 4) Sidebar hide/show + session persistence.
  const sidebar = await run(\`(async () => {
    document.getElementById('btn-toggle-sidebar').click();
    await new Promise((r) => setTimeout(r, 250));
    return { hidden: document.getElementById('page-strip').classList.contains('hidden'),
      stored: sessionStorage.getItem('macnotes-pages-sidebar') };
  })()\`);
  console.log('sidebar:', JSON.stringify(sidebar));
  if (!sidebar.hidden || sidebar.stored !== '0') {
    throw new Error('sidebar did not hide / persist for the session');
  }
  await shot('sidebar-hidden.png');
  const reshown = await run(\`(() => {
    document.getElementById('btn-toggle-sidebar').click();
    return !document.getElementById('page-strip').classList.contains('hidden') &&
      sessionStorage.getItem('macnotes-pages-sidebar') === '1';
  })()\`);
  if (!reshown) throw new Error('sidebar did not come back');
  console.log('ALL DEMO ASSERTIONS PASSED');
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
const res = spawnSync(cmd, args, { stdio: 'inherit', timeout: 180000 });
fs.rmSync(tmp, { recursive: true, force: true });
process.exit(res.status == null ? 1 : res.status);
