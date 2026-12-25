#!/usr/bin/env node
/* Render mind map board demo with headless Electron: the REAL
 * renderer/index.html + app.js over a stubbed preload bridge seeded
 * with LEGACY whiteboard ink/text (no nodes). Drives the actual UI —
 * Add idea + edit modal, double-click add, handle-drag connect,
 * node drag, wheel zoom-to-cursor, pen ink — asserting the saved
 * payload keeps the legacy strokes while gaining nodes/edges, then
 * writes mindmap-board.png. Usage: node tools/render-mindmap-demo.js [outDir]
 * Electron from $ELECTRON_PATH, this repo, or ~/workspace/mac-notes. */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const repo = path.join(__dirname, '..');
const outDir = path.resolve(process.argv[2] || path.join(repo, 'docs', 'shots'));
fs.mkdirSync(outDir, { recursive: true });

function findElectron() {
  const candidates = [
    process.env.ELECTRON_PATH,
    path.join(repo, 'node_modules', 'electron', 'dist', 'electron'),
    path.join(os.homedir(), 'workspace', 'mac-notes', 'node_modules',
      'electron', 'dist', 'electron'),
  ].filter(Boolean);
  return candidates.find((c) => fs.existsSync(c)) || null;
}
const electron = findElectron();
if (!electron) {
  console.error('No Electron binary found (set ELECTRON_PATH).');
  process.exit(1);
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mindmap-demo-'));
fs.writeFileSync(path.join(tmp, 'preload.js'), `
'use strict';
window.__wbSaves = [];
window.macNotes = {
  storage: {
    listBookcases: async () => [{ id: 'bc1', title: 'Study', paletteId: null }],
    listNotebooks: async () => [],
    getSettings: async () => ({ shortcuts: [], profile: null,
      profilePromptDismissed: true, morningQuote: false,
      lastQuoteDate: '2999-01-01' }),
    saveSettings: async () => {},
  },
  organizer: {
    getDayNote: async () => ({ text: '' }),
    listMonthNotes: async () => [],
    listEvents: async () => [],
    listReminders: async () => [],
    getPinboard: async () => ({ notes: [] }),
    // Legacy whiteboard: ink + text, no nodes/edges/camera zoom 1.
    getWhiteboard: async () => ({
      strokes: [{ tool: 'pen', color: '#7048E8', size: 4, points: [
        { x: 90, y: 470, p: 0.6 }, { x: 180, y: 420, p: 0.6 },
        { x: 270, y: 475, p: 0.6 }, { x: 360, y: 425, p: 0.6 }] }],
      texts: [{ id: 't1', x: 90, y: 530, text: 'old whiteboard ink stays',
        color: '#7048E8', fontSize: 22 }],
      images: [], camera: { x: 0, y: 0, zoom: 1 },
    }),
    saveWhiteboard: async (data) => {
      window.__wbSaves.push(JSON.parse(JSON.stringify(data)));
    },
  },
  dialog: { openImage: async () => ({ canceled: true }),
    openPdf: async () => ({ canceled: true }) },
  export: { savePng: async () => {}, notebookPdf: async () => {} },
  updater: { getState: async () => ({ currentVersion: '1.5.0',
    hasToken: false, lastCheck: null }), onState: () => {}, onProgress: () => {} },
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
    width: 1440, height: 960, show: false,
    webPreferences: { offscreen: true, contextIsolation: false,
      nodeIntegration: false, preload: path.join(__dirname, 'preload.js') },
  });
  const run = (code) => win.webContents.executeJavaScript(code);
  await win.loadFile(${JSON.stringify(path.join(repo, 'renderer', 'index.html'))});
  await sleep(1200);

  const result = await run(\`(async () => {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    HTMLCanvasElement.prototype.setPointerCapture = function () {};
    // Open the board view (pixel-room zone click is canvas art; the
    // board itself is what is under test).
    document.getElementById('view-home').classList.add('hidden');
    document.getElementById('view-whiteboard').classList.remove('hidden');
    const cv = document.getElementById('wb-canvas');
    const stage = document.getElementById('wb-stage');
    const r0 = stage.getBoundingClientRect();
    cv.width = Math.round(r0.width); cv.height = Math.round(r0.height);
    const rect = () => cv.getBoundingClientRect();
    const ptr = (type, x, y) => cv.dispatchEvent(new PointerEvent(type,
      { bubbles: true, pointerId: 1, isPrimary: true, button: 0,
        clientX: rect().left + x, clientY: rect().top + y }));
    const editModal = async (text) => {
      await sleep(250);
      const input = document.querySelector('.text-prompt-input');
      if (!input) throw new Error('edit idea modal did not open');
      input.value = text;
      const ok = [...document.querySelectorAll('.modal-actions button')]
        .find((b) => b.textContent === 'Save idea');
      ok.click();
      await sleep(250);
    };
    const W = rect().width, H = rect().height;
    // 1) Add idea button -> node at centre -> edit its text.
    document.getElementById('btn-wb-add-node').click();
    await editModal('Photosynthesis');
    // 2) Double-click empty space -> second idea, edited.
    cv.dispatchEvent(new MouseEvent('dblclick', { bubbles: true,
      clientX: rect().left + W / 2 + 380, clientY: rect().top + H / 2 - 160 }));
    await editModal('Sunlight');
    // 3) Drag centre node's right handle onto the second node.
    ptr('pointerdown', W / 2 + 95, H / 2);
    ptr('pointermove', W / 2 + 240, H / 2 - 80);
    ptr('pointerup', W / 2 + 380, H / 2 - 160);
    await sleep(200);
    // 4) Drag the second node; branch must follow (asserted via save).
    ptr('pointerdown', W / 2 + 380, H / 2 - 160);
    ptr('pointermove', W / 2 + 440, H / 2 - 100);
    ptr('pointerup', W / 2 + 440, H / 2 - 100);
    await sleep(200);
    // 5) Wheel zoom to cursor.
    cv.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true,
      deltaY: -100, clientX: rect().left + W / 2, clientY: rect().top + H / 2 }));
    await sleep(150);
    const zoomLabel = document.getElementById('wb-zoom-label').textContent;
    // 6) Pen ink on empty space (world coords shift with zoom; any
    //    stroke appended proves ink still works beside nodes).
    document.querySelector('[data-wb-tool="pen"]').click();
    ptr('pointerdown', 140, 140);
    ptr('pointermove', 220, 180);
    ptr('pointerup', 300, 150);
    await sleep(1100); // save debounce 700ms
    const saves = window.__wbSaves;
    const last = saves[saves.length - 1] || {};
    return {
      title: document.querySelector('#view-whiteboard h1').textContent.trim(),
      zoomLabel,
      nodes: (last.nodes || []).map((n) => n.text),
      edges: (last.edges || []).length,
      strokes: (last.strokes || []).length,
      legacyText: (last.texts || []).map((t) => t.text),
      node2: (last.nodes || [])[1] || null,
      W, H,
    };
  })()\`);
  console.log('result:', JSON.stringify(result));
  const ok = result.title.includes('Mind map board') &&
    result.nodes.join('|') === 'Photosynthesis|Sunlight' &&
    result.edges === 1 && result.strokes === 2 &&
    result.legacyText.includes('old whiteboard ink stays') &&
    result.zoomLabel === '110%';
  if (!ok) throw new Error('mind map board UI flow broken');
  await sleep(400);
  const img = await win.webContents.capturePage();
  const png = path.join(${JSON.stringify(outDir)}, 'mindmap-board.png');
  fs.writeFileSync(png, img.toPNG());
  console.log(png, img.getSize().width + 'x' + img.getSize().height);
  app.quit();
}).catch((e) => { console.error(e); app.exit(1); });
`);

const res = spawnSync(electron, ['--no-sandbox', path.join(tmp, 'main.js')],
  { stdio: 'inherit', timeout: 120000 });
process.exit(res.status == null ? 1 : res.status);
