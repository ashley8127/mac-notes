#!/usr/bin/env node
/* Render MacNotes 1.3 demo screenshots with headless Electron: the real
 * renderer/index.html + app.js over a MOCKED preload bridge (seeded
 * notebook/flashcards — no real user data, no network).
 * Usage: node tools/render-13-demo.js [outDir]
 * Writes 01-size-40.png, 02-tool-sizes.png,
 * 03-bottom-corner-scroll.png, 04-image-aspect.png,
 * 05-flashcard-edit.png. Shots 02 and 03 stack two real captures of
 * the same window (labelled) because each shows a before/after state.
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

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'macnotes-13-demo-'));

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
const stats = {
  notebooks: 1, pages: 2, pagesEditedToday: 1, pagesEditedWeek: 3,
  studySecondsToday: 1800, studySecondsWeek: 7200,
  studySecondsTotal: 36000, sessionsToday: 1, streakDays: 4,
  flashcardSets: 1, flashcardCards: 6,
  last7Days: [0, 1, 2, 3, 4, 5, 6].map((i) => {
    const d = new Date(); d.setDate(d.getDate() - (6 - i));
    return { date: dateKey(i - 6), weekday: d.getDay(),
      studySeconds: 1800, pagesEdited: 1 };
  }),
  byCategory: [], categories: prefs.categories.slice(),
  recentSessions: [], sessions: [],
  get prefs() { return prefs; },
};
/* Stateful notebook so scroll-past-the-end really adds a page and
 * image assets round-trip through saveAsset/readAsset. */
const notebook = {
  meta: { id: 'nb1', title: "What's new in 1.3", kind: 'notebook' },
  pages: [{ id: 'p1', kind: 'blank', title: '', strokes: [], images: [],
    stickers: [], texts: [
      { id: 't1', x: 64, y: 54, w: 660, fontSize: 30, color: '#2B2135',
        text: "What's new in 1.3" },
      { id: 't2', x: 64, y: 108, w: 660, fontSize: 17, color: '#7A6A7E',
        text: 'Bigger sizes, per-tool memory, scroll to turn pages,' },
      { id: 't3', x: 64, y: 136, w: 660, fontSize: 17, color: '#7A6A7E',
        text: 'true-aspect images and editable flashcards.' },
    ], aiText: '' }],
};
const assets = {};
let pageSeq = 1;
function blankPage() {
  pageSeq += 1;
  return { id: 'p' + pageSeq, kind: 'blank', title: '', strokes: [],
    images: [], stickers: [], texts: [], aiText: '' };
}
const clone = (v) => JSON.parse(JSON.stringify(v));
const empty = async () => [];
const ok = async () => ({ ok: true });
contextBridge.exposeInMainWorld('macNotes', {
  storage: {
    listBookcases: async () => [{ id: 'bc1', title: 'Semester 5', paletteId: null }],
    listNotebooks: async () => [{ id: 'nb1', title: notebook.meta.title,
      kind: 'notebook', pageCount: notebook.pages.length }],
    getNotebook: async () => clone(notebook),
    getSettings: async () => ({ autoBackup: false, backupFolder: '', shortcuts: [],
      profilePromptDismissed: true, morningQuote: false, lastQuoteDate: '2999-01-01' }),
    saveSettings: async (s) => s,
    search: empty,
    savePage: async (bcId, nbId, page) => {
      const i = notebook.pages.findIndex((p) => p.id === page.id);
      if (i >= 0) notebook.pages[i] = clone(page);
      return { ok: true };
    },
    insertPage: async (bcId, nbId, index) => {
      const page = blankPage();
      notebook.pages.splice(index, 0, page);
      return clone(page);
    },
    addPage: async () => {
      const page = blankPage();
      notebook.pages.push(page);
      return clone(page);
    },
    deletePage: ok, movePage: ok,
    saveAsset: async (bcId, nbId, name, dataBase64) => {
      assets[name] = dataBase64;
      return name;
    },
    readAsset: async (bcId, nbId, rel) => assets[rel] || null,
    listCustomPapers: empty,
    leaderboard: async () => ({ rows: [] }),
    listBackups: async () => ({ count: 0, totalBytes: 0, folder: '', versions: [] }),
  },
  organizer: {
    listMonthNotes: empty, listEvents: empty, listReminders: empty, listExams: empty,
    getPinboard: async () => ({ notes: [] }),
    savePinboard: ok, updatePinNote: ok, deletePinNote: ok, addPinNote: ok,
    getWhiteboard: async () => ({ strokes: [], texts: [], images: [], camera: { x: 0, y: 0, zoom: 1 } }),
    saveWhiteboard: ok,
    getStudyStats: async () => stats,
    logStudySession: async (s) => s,
    saveStudyPrefs: async (p) => { prefs = p; return p; },
    updateStudySubject: async () => ({ prefs }),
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
    getState: async () => ({ currentVersion: '1.3.0', hasToken: false, lastCheck: null }),
    onProgress: () => () => {}, onState: () => () => {},
  },
});
`);

/* Shared page-side helpers, interpolated into step code. */
const helpers = `
  const sleep = (ms) => new Promise((res) => setTimeout(res, ms));
  const hideToast = () => {
    const t = document.getElementById('toast');
    if (t) t.classList.add('hidden');
  };
  const setSize = (n) => {
    const range = document.getElementById('size-range');
    range.value = String(n);
    range.dispatchEvent(new Event('input', { bubbles: true }));
    range.dispatchEvent(new Event('change', { bubbles: true }));
  };
  const sizeState = () => ({
    label: document.getElementById('size-label').textContent,
    value: document.getElementById('size-range').value,
    max: document.getElementById('size-range').max,
    dot: Math.round(document.getElementById('size-preview')
      .getBoundingClientRect().width),
    dotEraser: document.getElementById('size-preview')
      .classList.contains('eraser'),
    activeTool: (document.querySelector('#tool-buttons .tool-btn.active') || {})
      .dataset?.tool,
  });
  const stroke = async (pts, pressure) => {
    const canvas = document.getElementById('draw-canvas');
    const r = canvas.getBoundingClientRect();
    const sx = r.width / 794, sy = r.height / 1123;
    const fire = (type, x, y) => {
      canvas.dispatchEvent(new PointerEvent(type, { bubbles: true,
        pointerId: 7, pointerType: 'pen', isPrimary: true,
        buttons: type === 'pointerup' ? 0 : 1, button: 0,
        pressure: type === 'pointerup' ? 0 : (pressure || 0.55),
        clientX: r.left + x * sx, clientY: r.top + y * sy }));
    };
    fire('pointerdown', pts[0][0], pts[0][1]);
    for (const p of pts.slice(1)) { fire('pointermove', p[0], p[1]); await sleep(14); }
    fire('pointerup', pts[pts.length - 1][0], pts[pts.length - 1][1]);
    await sleep(160);
  };
  const wavy = (x0, x1, y, amp) => {
    const pts = [];
    for (let x = x0; x <= x1; x += 28) {
      pts.push([x, y + Math.sin((x - x0) / 55) * amp]);
    }
    return pts;
  };
`;

const toolbarCrop = `(() => {
  const bar = document.getElementById('toolbar').getBoundingClientRect();
  return { x: 0, y: Math.max(0, Math.floor(bar.y - 4)),
    width: Math.floor(window.innerWidth),
    height: Math.ceil(bar.height + 4) };
})()`;

/* Each shot: parts run in order; >1 part stacks the captures with
 * labels. Each part returns a check string (throws on failure). */
const shots = [
  ['01-size-40.png', [{
    code: `async () => { ${helpers}
      await window.MacNotesStudyUI.openNotebook('bc1', 'nb1');
      await sleep(900);
      document.querySelector('[data-tool="pen"]').click();
      setSize(40);
      await stroke(wavy(90, 700, 300, 26), 0.6);
      await stroke(wavy(90, 520, 392, 18), 0.6);
      await sleep(500);
      hideToast();
      const s = sizeState();
      if (s.label !== '40' || s.value !== '40' || s.max !== '40' || s.dot !== 40) {
        throw new Error('size 40 state wrong: ' + JSON.stringify(s));
      }
      document.getElementById('stage').scrollTop = 0;
      return 'pen size ' + s.label + '/' + s.max + ', preview dot ' + s.dot + 'px';
    }`,
    crop: `(() => {
      const bar = document.getElementById('toolbar').getBoundingClientRect();
      const page = document.getElementById('page-wrap').getBoundingClientRect();
      const top = Math.max(0, Math.floor(bar.y - 6));
      return { x: 0, y: top, width: Math.floor(window.innerWidth),
        height: Math.min(Math.floor(window.innerHeight) - top,
          Math.ceil(page.y + page.height * 470 / 1123 - top)) };
    })()`,
  }]],
  ['02-tool-sizes.png', [
    {
      label: 'Pen — size 10 (remembered)',
      code: `async () => { ${helpers}
        document.querySelector('[data-tool="pen"]').click();
        setSize(10);
        await sleep(250);
        hideToast();
        const s = sizeState();
        if (s.activeTool !== 'pen' || s.label !== '10' || s.dot !== 10 || s.dotEraser) {
          throw new Error('pen 10 state wrong: ' + JSON.stringify(s));
        }
        return 'pen size ' + s.label + ', filled dot ' + s.dot + 'px';
      }`,
      crop: toolbarCrop,
    },
    {
      label: 'Eraser — size 20 (remembered), pen still 10',
      code: `async () => { ${helpers}
        document.querySelector('[data-tool="eraser"]').click();
        setSize(20);
        await sleep(200);
        // Switch away and back: each tool must restore its own size.
        document.querySelector('[data-tool="pen"]').click();
        await sleep(150);
        const pen = sizeState();
        document.querySelector('[data-tool="eraser"]').click();
        await sleep(250);
        hideToast();
        const s = sizeState();
        if (pen.label !== '10') throw new Error('pen forgot 10: ' + JSON.stringify(pen));
        if (s.activeTool !== 'eraser' || s.label !== '20' || s.dot !== 20 || !s.dotEraser) {
          throw new Error('eraser 20 state wrong: ' + JSON.stringify(s));
        }
        return 'eraser size ' + s.label + ', hollow ring ' + s.dot +
          'px; pen restored to ' + pen.label;
      }`,
      crop: toolbarCrop,
    },
  ]],
  ['03-bottom-corner-scroll.png', [
    {
      label: 'Ink writes right into the bottom corner',
      code: `async () => { ${helpers}
        document.querySelector('[data-tool="pen"]').click();
        setSize(6);
        const stage = document.getElementById('stage');
        stage.scrollTop = stage.scrollHeight;
        await sleep(350);
        await stroke(wavy(90, 690, 920, 9), 0.55);
        await stroke(wavy(90, 720, 978, 9), 0.55);
        await stroke(wavy(90, 755, 1036, 9), 0.55);
        await stroke([[560, 1082], [660, 1096], [735, 1106], [778, 1112]], 0.6);
        stage.scrollTop = stage.scrollHeight;
        await sleep(450);
        hideToast();
        const corner = document.getElementById('corner-l-next');
        return 'ink into corner, stage scrollTop ' + Math.round(stage.scrollTop) +
          ', corner fold ' + (corner.classList.contains('hidden') ? 'hidden' : 'shown');
      }`,
      crop: `(() => {
        const page = document.getElementById('page-wrap').getBoundingClientRect();
        const stage = document.getElementById('stage').getBoundingClientRect();
        const y = Math.max(Math.floor(stage.y),
          Math.floor(page.bottom - page.height * 400 / 1123));
        return { x: 0, y, width: Math.floor(window.innerWidth),
          height: Math.min(Math.floor(window.innerHeight) - y,
            Math.ceil(page.bottom - y + 18)) };
      })()`,
    },
    {
      label: 'Scroll past the end — a new page is added',
      wait: 60,
      code: `async () => { ${helpers}
        const stage = document.getElementById('stage');
        stage.scrollTop = stage.scrollHeight;
        await sleep(200);
        stage.dispatchEvent(new WheelEvent('wheel',
          { bubbles: true, cancelable: true, deltaY: 140, deltaMode: 0 }));
        const toast = document.getElementById('toast');
        for (let i = 0; i < 50; i++) {
          if (!toast.classList.contains('hidden') &&
              /New page added/.test(toast.textContent)) break;
          await sleep(100);
        }
        if (!/New page added/.test(toast.textContent) ||
            toast.classList.contains('hidden')) {
          throw new Error('toast missing, got: "' + toast.textContent + '"');
        }
        await sleep(800); // let "Saving..." settle; toast lives 3.4s
        const thumbs = document.querySelectorAll('#page-list > *').length;
        return 'toast "' + toast.textContent + '", page list entries ' + thumbs;
      }`,
      crop: null,
    },
  ]],
  ['04-image-aspect.png', [{
    code: `async () => { ${helpers}
      const stage = document.getElementById('stage');
      stage.scrollTop = 0;
      // Zoom out until the whole page fits the stage.
      for (let i = 0; i < 6; i++) {
        const page = document.getElementById('page-wrap').getBoundingClientRect();
        if (page.height <= stage.clientHeight - 16) break;
        document.getElementById('tool-zoom-out').click();
        await sleep(200);
      }
      stage.scrollTop = 0;
      const makeImage = async (w, h, draw, name) => {
        const c = document.createElement('canvas');
        c.width = w; c.height = h;
        draw(c.getContext('2d'), w, h);
        const blob = await new Promise((res) => c.toBlob(res, 'image/png'));
        return new File([blob], name, { type: 'image/png' });
      };
      const wide = await makeImage(1600, 400, (g, w, h) => {
        const sky = g.createLinearGradient(0, 0, 0, h);
        sky.addColorStop(0, '#8EC9E8'); sky.addColorStop(1, '#FDEBD2');
        g.fillStyle = sky; g.fillRect(0, 0, w, h);
        g.fillStyle = '#FFD66E';
        g.beginPath(); g.arc(1330, 110, 62, 0, Math.PI * 2); g.fill();
        g.fillStyle = '#5B8C7B';
        g.beginPath(); g.moveTo(0, h); g.lineTo(420, 150);
        g.lineTo(760, h); g.closePath(); g.fill();
        g.fillStyle = '#3E6B5C';
        g.beginPath(); g.moveTo(520, h); g.lineTo(980, 110);
        g.lineTo(1420, h); g.closePath(); g.fill();
        g.fillStyle = '#FFFFFF';
        g.beginPath(); g.moveTo(980, 110); g.lineTo(920, 185);
        g.lineTo(1040, 185); g.closePath(); g.fill();
        g.fillStyle = '#23404F';
        g.font = 'bold 74px system-ui, sans-serif';
        g.fillText('WIDE PICTURE  1600 x 400', 56, 108);
      }, 'wide.png');
      const tall = await makeImage(400, 1600, (g, w, h) => {
        const bg = g.createLinearGradient(0, 0, 0, h);
        bg.addColorStop(0, '#2E2A5E'); bg.addColorStop(1, '#7A4E8C');
        g.fillStyle = bg; g.fillRect(0, 0, w, h);
        g.fillStyle = '#FFE9A8';
        for (let i = 0; i < 70; i++) {
          g.beginPath();
          g.arc((i * 137) % w, (i * 211) % h, 3 + (i % 3), 0, Math.PI * 2);
          g.fill();
        }
        g.beginPath(); g.arc(200, 330, 86, 0, Math.PI * 2); g.fill();
        g.fillStyle = '#2E2A5E';
        g.beginPath(); g.arc(248, 300, 78, 0, Math.PI * 2); g.fill();
        g.fillStyle = '#FFFFFF';
        g.font = 'bold 62px system-ui, sans-serif';
        g.textAlign = 'center';
        g.fillText('TALL', 200, 92);
        g.fillText('PICTURE', 200, 166);
        g.font = 'bold 54px system-ui, sans-serif';
        g.fillText('400 x 1600', 200, 1500);
      }, 'tall.png');
      const drop = async (file, wantBoxes) => {
        const dt = new DataTransfer();
        dt.items.add(file);
        stage.dispatchEvent(new DragEvent('drop',
          { bubbles: true, cancelable: true, dataTransfer: dt }));
        for (let i = 0; i < 40; i++) {
          if (document.querySelectorAll('#overlay .img-box').length >= wantBoxes) break;
          await sleep(100);
        }
        if (document.querySelectorAll('#overlay .img-box').length < wantBoxes) {
          throw new Error('image did not insert: ' + file.name);
        }
        await sleep(350);
      };
      await drop(wide, 1);
      await drop(tall, 2);
      // Drag the tall picture (inserted on top) below the wide one.
      const boxes = [...document.querySelectorAll('#overlay .img-box')];
      const tallBox = boxes[boxes.length - 1];
      const page = document.getElementById('page-wrap').getBoundingClientRect();
      const zoom = page.width / 794;
      const r = tallBox.getBoundingClientRect();
      const cx = r.left + r.width / 2, cy = r.top + 120 * zoom;
      tallBox.dispatchEvent(new PointerEvent('pointerdown',
        { bubbles: true, pointerId: 9, pointerType: 'mouse',
          button: 0, buttons: 1, clientX: cx, clientY: cy }));
      for (let i = 1; i <= 6; i++) {
        window.dispatchEvent(new PointerEvent('pointermove',
          { bubbles: true, pointerId: 9, pointerType: 'mouse',
            buttons: 1, clientX: cx, clientY: cy + (186 * zoom * i) / 6 }));
        await sleep(40);
      }
      window.dispatchEvent(new PointerEvent('pointerup',
        { bubbles: true, pointerId: 9, pointerType: 'mouse',
          button: 0, buttons: 0, clientX: cx, clientY: cy + 186 * zoom }));
      await sleep(500);
      hideToast();
      stage.scrollTop = 0;
      const ratios = [...document.querySelectorAll('#overlay .img-box')]
        .map((b) => {
          const br = b.getBoundingClientRect();
          return Math.round(br.width) + 'x' + Math.round(br.height) +
            ' (' + (br.width / br.height).toFixed(2) + ')';
        });
      const wideRatio = parseFloat(ratios[0].match(/\\(([0-9.]+)\\)/)[1]);
      const tallRatio = parseFloat(ratios[1].match(/\\(([0-9.]+)\\)/)[1]);
      if (Math.abs(wideRatio - 4) > 0.08 || Math.abs(tallRatio - 0.25) > 0.02) {
        throw new Error('aspect wrong: ' + ratios.join(', '));
      }
      return 'inserted boxes ' + ratios.join(', ');
    }`,
    crop: `(() => {
      const page = document.getElementById('page-wrap').getBoundingClientRect();
      const x = Math.max(0, Math.floor(page.x - 20));
      const y = Math.max(0, Math.floor(page.y - 14));
      return { x, y,
        width: Math.min(Math.floor(window.innerWidth) - x,
          Math.ceil(page.width + 40)),
        height: Math.min(Math.floor(window.innerHeight) - y,
          Math.ceil(page.height + 28)) };
    })()`,
  }]],
  ['05-flashcard-edit.png', [{
    code: `async () => { ${helpers}
      window.MacNotesAI.openFlashcardLibrary();
      await sleep(450);
      const clickBtn = (needle, scope) => {
        const btn = [...(scope || document).querySelectorAll('button')]
          .find((b) => b.textContent.indexOf(needle) >= 0);
        if (!btn) throw new Error('button not found: ' + needle + ' in ' +
          document.querySelector('.modal-body').textContent.slice(0, 300));
        btn.click();
      };
      clickBtn('Operating Systems', document.querySelector('.modal-body'));
      await sleep(400);
      clickBtn('Edit cards', document.querySelector('.modal-body'));
      await sleep(450);
      const row = document.querySelector('.study-edit-row');
      if (!row) throw new Error('edit rows missing');
      clickBtn('Edit', row);
      await sleep(450);
      const body = document.querySelector('.modal-body');
      body.scrollTop = 0;
      await sleep(250);
      hideToast();
      const text = body.textContent;
      for (const needle of ['Edit cards', '+ Add card', 'Save card',
          'Delete', 'Changes save straight away']) {
        if (text.indexOf(needle) < 0) {
          throw new Error('missing "' + needle + '": ' + text.slice(0, 300));
        }
      }
      const rows = document.querySelectorAll('.study-edit-row').length;
      return 'edit screen, ' + rows + ' card rows, form open: ' +
        text.replace(/\\s+/g, ' ').slice(0, 140);
    }`,
    crop: `(() => {
      const modal = document.querySelector('.modal').getBoundingClientRect();
      const x = Math.max(0, Math.floor(modal.x - 24));
      const y = Math.max(0, Math.floor(modal.y - 24));
      return { x, y,
        width: Math.min(Math.floor(window.innerWidth) - x,
          Math.ceil(modal.width + 48)),
        height: Math.min(Math.floor(window.innerHeight) - y,
          Math.ceil(modal.height + 48)) };
    })()`,
  }]],
];

fs.writeFileSync(path.join(tmp, 'main.js'), `
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const repo = ${JSON.stringify(repo)};
const outDir = ${JSON.stringify(outDir)};
const preload = ${JSON.stringify(path.join(tmp, 'preload.js'))};
const shots = ${JSON.stringify(shots)};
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
  // Seed localStorage (light theme, one flashcard folder/set with
  // known marks, no remembered tool sizes), then reload.
  await win.webContents.executeJavaScript(\`(() => {
    localStorage.setItem('macnotes-theme', 'light');
    localStorage.removeItem('macnotes-beautify');
    localStorage.removeItem('macnotes-tool-sizes');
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
  for (const [name, parts] of shots) {
    const captures = [];
    const checks = [];
    for (const part of parts) {
      const check = await win.webContents.executeJavaScript('(' + part.code + ')()');
      checks.push(check);
      await sleep(part.wait == null ? 300 : part.wait);
      const rect = part.crop
        ? await win.webContents.executeJavaScript(part.crop) : undefined;
      const img = await win.webContents.capturePage(rect);
      captures.push({ label: part.label || '', img });
    }
    const out = path.join(outDir, name);
    if (captures.length === 1) {
      fs.writeFileSync(out, captures[0].img.toPNG());
      const size = captures[0].img.getSize();
      console.log(out, size.width + 'x' + size.height, checks.join(' | '));
    } else {
      // Stack the captures with label bars on a canvas in the page.
      const payload = captures.map((c) => ({
        label: c.label, dataUrl: c.img.toDataURL(),
        width: c.img.getSize().width, height: c.img.getSize().height,
      }));
      const base64 = await win.webContents.executeJavaScript(\`(async () => {
        const parts = \${JSON.stringify(payload)};
        const width = Math.max(...parts.map((p) => p.width));
        const labelH = 46, gap = 14;
        const scaled = parts.map((p) => ({
          ...p, dw: width, dh: Math.round(p.height * width / p.width),
        }));
        const height = scaled.reduce((sum, p) => sum + labelH + p.dh, gap) +
          gap * parts.length;
        const canvas = document.createElement('canvas');
        canvas.width = width; canvas.height = height;
        const g = canvas.getContext('2d');
        g.fillStyle = '#FAF3F6'; g.fillRect(0, 0, width, height);
        let y = gap;
        for (const p of scaled) {
          g.fillStyle = '#2B2135';
          g.font = 'bold 25px system-ui, sans-serif';
          g.fillText(p.label, 22, y + 32);
          y += labelH;
          const img = new Image();
          await new Promise((res, rej) => {
            img.onload = res; img.onerror = rej; img.src = p.dataUrl;
          });
          g.drawImage(img, 0, y, p.dw, p.dh);
          y += p.dh + gap;
        }
        return canvas.toDataURL('image/png').split(',')[1];
      })()\`);
      fs.writeFileSync(out, Buffer.from(base64, 'base64'));
      console.log(out, 'stacked ' + captures.length, checks.join(' | '));
    }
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
