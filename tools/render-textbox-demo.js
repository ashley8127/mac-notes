#!/usr/bin/env node
/* Render text-box demo screenshots with headless Electron: the REAL
 * renderer/index.html + app.js over a stubbed preload bridge
 * (in-memory notebook, no disk, no network). Drives the actual UI —
 * one-click placement, typing, zoom-row formatting cluster, Spacing
 * popover, drag/resize, deselect/reselect, colour swatch — asserting
 * DOM/state/persistence at each step, then writes:
 *   01-textbox-zoomrow.png, 02-spacing-popover.png, 03-fonts-on-page.png
 * Usage: node tools/render-textbox-demo.js [outDir]
 * Electron is taken from $ELECTRON_PATH, this repo's node_modules, or
 * the main checkout's (~/workspace/mac-notes). */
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

const W = 1440, H = 960;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'textbox-demo-'));

fs.writeFileSync(path.join(tmp, 'preload.js'), `
'use strict';
function textBox(id, x, y, w, text, extra) {
  return Object.assign({ id, x, y, w, text, fontSize: 19, color: '#2B2135',
    font: 'sans', align: 'left', lineSpacing: 1.45, letterSpacing: 0 }, extra || {});
}
const notebook = {
  meta: { id: 'nb1', title: 'DSA', paper: { template: 'line', pattern: null } },
  pages: [{ id: 'p1', kind: 'blank', title: 'Recursion', strokes: [],
    images: [], stickers: [], template: 'line',
    texts: [
      textBox('head', 110, 120, 560, 'Recursion', { fontSize: 30, color: '#C65D7B' }),
      textBox('main', 110, 250, 340,
        'Recursion is when a function calls itself.\\nEach call makes the problem smaller,\\nuntil the base case.'),
      textBox('f1', 110, 510, 620, 'Patrick Hand — đệ quy, tự gọi chính nó', { font: 'patrick-hand', fontSize: 26 }),
      textBox('f2', 110, 565, 620, 'Mali — mỗi lần gọi bài toán nhỏ dần', { font: 'mali', fontSize: 26 }),
      textBox('f3', 110, 620, 620, 'Itim — cho tới trường hợp cơ sở', { font: 'itim', fontSize: 26 }),
      textBox('f4', 110, 675, 620, 'Fuzzy Bubbles — đệ quy là hàm tự gọi', { font: 'fuzzy-bubbles', fontSize: 24 }),
      textBox('f5', 110, 730, 620, 'Great Vibes — đệ quy tự gọi chính nó', { font: 'great-vibes', fontSize: 36, color: '#A63D57' }),
      textBox('f6', 110, 795, 620, 'Dancing Script — bài toán nhỏ dần', { font: 'dancing-script', fontSize: 34, color: '#A63D57' }),
    ] }],
};
window.__saves = [];
window.__notebook = notebook;
window.macNotes = {
  storage: {
    listBookcases: async () => [{ id: 'bc1', title: 'Study', paletteId: null }],
    listNotebooks: async () => [{ id: 'nb1', title: 'DSA', pageCount: 1 }],
    getNotebook: async () => notebook,
    savePage: async (bcId, nbId, pg) => {
      window.__saves.push(JSON.parse(JSON.stringify(pg)));
      const i = notebook.pages.findIndex((x) => x.id === pg.id);
      if (i >= 0) notebook.pages[i] = pg;
    },
    search: async () => [{ bcId: 'bc1', bcTitle: 'Study', nbId: 'nb1',
      nbTitle: 'DSA', pageId: null, snippet: 'DSA' }],
    getSettings: async () => ({ shortcuts: [], profile: null, profilePromptDismissed: true, morningQuote: false, lastQuoteDate: '2999-01-01' }),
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
    getState: async () => ({ currentVersion: '0.9.0', hasToken: false, lastCheck: null }),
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
    await sleep(400);
    const img = await win.webContents.capturePage();
    const png = path.join(${JSON.stringify(outDir)}, name);
    fs.writeFileSync(png, img.toPNG());
    console.log(png, img.getSize().width + 'x' + img.getSize().height);
  };
  await win.loadFile(${JSON.stringify(path.join(repo, 'renderer', 'index.html'))});
  await sleep(900);
  await run(\`(async () => {
    const input = document.getElementById('search-input');
    input.value = 'DSA';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 600));
    const item = document.querySelector('.search-item');
    if (!item) throw new Error('search result missing');
    item.click();
    await new Promise((r) => setTimeout(r, 1600));
    if (document.getElementById('view-notebook').classList.contains('hidden')) {
      throw new Error('notebook view did not open');
    }
    await document.fonts.ready;
    return true;
  })()\`);

  // 1) One click with the Text tool places a box; typing + Enter work;
  //    the formatting cluster replaces the middle zoom-row group.
  const created = await run(\`(async () => {
    document.querySelector('[data-tool="text"]').click();
    const wrap = document.getElementById('page-wrap');
    const r = wrap.getBoundingClientRect();
    const zoom = r.width / 794;
    wrap.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true,
      pointerId: 1, isPrimary: true,
      clientX: r.left + 560 * zoom, clientY: r.top + 150 * zoom }));
    await new Promise((res) => setTimeout(res, 200));
    const boxes = document.querySelectorAll('.text-box');
    const sel = document.querySelector('.text-box.selected .text-content');
    const cluster = !document.getElementById('text-format-group').classList.contains('hidden');
    const middleHidden = document.getElementById('page-tools-group').classList.contains('hidden');
    const focused = document.activeElement === sel;
    document.execCommand('insertText', false, 'New box');
    document.execCommand('insertText', false, '\\\\nsecond line');
    await new Promise((res) => setTimeout(res, 200));
    const text = sel ? sel.innerText : '';
    // Delete it again via its delete button.
    document.querySelector('.text-box.selected .box-del').click();
    await new Promise((res) => setTimeout(res, 200));
    return { count: boxes.length, cluster, middleHidden, focused, text,
      afterDelete: document.querySelectorAll('.text-box').length,
      clusterAfterDelete: !document.getElementById('text-format-group').classList.contains('hidden'),
      middleBack: !document.getElementById('page-tools-group').classList.contains('hidden') };
  })()\`);
  console.log('created:', JSON.stringify(created));
  if (!created.cluster || !created.middleHidden || !created.focused ||
      created.text.indexOf('New box') < 0 || created.text.indexOf('second line') < 0 ||
      created.afterDelete !== created.count - 1 || created.clusterAfterDelete ||
      !created.middleBack) {
    throw new Error('one-click creation / cluster swap / delete broken');
  }

  // 2) Click the seeded box, set Serif + size 26 through the cluster.
  const formatted = await run(\`(async () => {
    const main = document.querySelector('.text-box[data-id="main"] .text-content');
    main.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 1 }));
    main.focus();
    await new Promise((r) => setTimeout(r, 200));
    const fontSel = document.getElementById('text-font-select');
    fontSel.value = 'serif';
    fontSel.dispatchEvent(new Event('change', { bubbles: true }));
    const size = document.getElementById('text-size-range');
    size.value = '26';
    size.dispatchEvent(new Event('input', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 200));
    return { font: fontSel.value,
      sizeLabel: document.getElementById('text-size-label').textContent,
      contentFont: main.style.fontFamily, contentSize: main.style.fontSize,
      handle: !!document.querySelector('.text-box.selected .text-drag'),
      handleText: document.querySelector('.text-box.selected .text-drag').textContent };
  })()\`);
  console.log('formatted:', JSON.stringify(formatted));
  if (formatted.font !== 'serif' || formatted.sizeLabel !== '26' ||
      formatted.contentSize !== '26px' || !formatted.handle ||
      formatted.handleText !== '⠿') {
    throw new Error('font/size cluster controls broken');
  }
  await run("document.getElementById('toast').classList.add('hidden')");
  await shot('01-textbox-zoomrow.png');

  // 3) Spacing popover: line 1.75, letter 1.8.
  const spacing = await run(\`(async () => {
    document.getElementById('text-spacing-btn').click();
    await new Promise((r) => setTimeout(r, 200));
    const line = document.getElementById('text-line-range');
    line.value = '1.75'; line.dispatchEvent(new Event('input', { bubbles: true }));
    const letter = document.getElementById('text-letter-range');
    letter.value = '1.8'; letter.dispatchEvent(new Event('input', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 250));
    const main = document.querySelector('.text-box[data-id="main"] .text-content');
    return { popover: !document.getElementById('text-spacing-popover').classList.contains('hidden'),
      lineLabel: document.getElementById('text-line-label').textContent,
      letterLabel: document.getElementById('text-letter-label').textContent,
      lineHeight: main.style.lineHeight, letterSpacing: main.style.letterSpacing };
  })()\`);
  console.log('spacing:', JSON.stringify(spacing));
  if (!spacing.popover || spacing.lineLabel !== '1.75' ||
      spacing.letterLabel !== '1.8' || spacing.lineHeight !== '1.75') {
    throw new Error('spacing popover broken');
  }
  await shot('02-spacing-popover.png');

  // 4) Drag handle moves, corner resizes width, align + colour apply
  //    (text only — pen colour untouched), PAGE click outside the box
  //    deselects without placing a new box, next page click places
  //    one in the pen colour, clicking the text reselects, and the
  //    autosaved page carries every field.
  const moved = await run(\`(async () => {
    document.getElementById('text-spacing-btn').click(); // close popover
    const box = document.querySelector('.text-box[data-id="main"]');
    const before = { left: box.style.left, top: box.style.top, width: box.style.width };
    const drag = box.querySelector('.text-drag');
    const dr = drag.getBoundingClientRect();
    drag.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 2,
      clientX: dr.left + 5, clientY: dr.top + 5 }));
    window.dispatchEvent(new PointerEvent('pointermove', { pointerId: 2,
      clientX: dr.left + 45, clientY: dr.top + 25 }));
    window.dispatchEvent(new PointerEvent('pointerup', { pointerId: 2 }));
    const afterDrag = { left: box.style.left, top: box.style.top };
    const resize = box.querySelector('.text-resize');
    const rr = resize.getBoundingClientRect();
    resize.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 3,
      clientX: rr.left + 5, clientY: rr.top + 5 }));
    window.dispatchEvent(new PointerEvent('pointermove', { pointerId: 3,
      clientX: rr.left + 65, clientY: rr.top + 5 }));
    window.dispatchEvent(new PointerEvent('pointerup', { pointerId: 3 }));
    document.querySelector('.text-align-btn[data-align="center"]').click();
    const main = box.querySelector('.text-content');
    const align = main.style.textAlign;
    document.querySelector('.text-align-btn[data-align="left"]').click();
    // Palette recolours the selected TEXT only: custom colour first,
    // then the green swatch. Pen colour must stay the default ink.
    const swatches = document.querySelectorAll('#color-swatches .swatch');
    const penSwatch = document.querySelector('#color-swatches .swatch.active').title;
    const custom = document.querySelector('#color-swatches .swatch-input');
    custom.value = '#123456';
    custom.dispatchEvent(new Event('input', { bubbles: true }));
    const customColor = main.style.color;
    swatches[5].click();
    const color = main.style.color;
    const activeWhileSelected =
      document.querySelector('#color-swatches .swatch.active').title;
    await new Promise((r) => setTimeout(r, 1300)); // autosave debounce
    const saved = window.__saves[window.__saves.length - 1];
    const savedMain = saved.texts.find((t) => t.id === 'main');
    // PAGE click outside the selected box (Text tool still active)
    // deselects ONLY: zoom row returns to normal, no new box.
    const wrap = document.getElementById('page-wrap');
    const wr = wrap.getBoundingClientRect();
    const zoom = wr.width / 794;
    const pageClick = (px, py, id) => wrap.dispatchEvent(
      new PointerEvent('pointerdown', { bubbles: true, pointerId: id,
        isPrimary: true, clientX: wr.left + px * zoom,
        clientY: wr.top + py * zoom }));
    const countBefore = document.querySelectorAll('.text-box').length;
    pageClick(650, 950, 4);
    await new Promise((r) => setTimeout(r, 200));
    const deselected = document.getElementById('text-format-group').classList.contains('hidden') &&
      !document.getElementById('page-tools-group').classList.contains('hidden') &&
      !document.querySelector('.text-box.selected');
    const countAfterDeselect = document.querySelectorAll('.text-box').length;
    // Palette re-syncs to the pen colour after deselect.
    const activeAfterDeselect =
      document.querySelector('#color-swatches .swatch.active').title;
    const customAfterDeselect = custom.value;
    // Next page click places a new box — in the PEN colour, proving
    // recolouring the text never touched state.color/pen engines.
    pageClick(560, 950, 6);
    await new Promise((r) => setTimeout(r, 200));
    const newBox = document.querySelector('.text-box.selected .text-content');
    const newBoxColor = newBox ? newBox.style.color : null;
    const countAfterPlace = document.querySelectorAll('.text-box').length;
    // Page click again: deselects and cleans up the empty box.
    pageClick(650, 950, 7);
    await new Promise((r) => setTimeout(r, 200));
    const countAfterCleanup = document.querySelectorAll('.text-box').length;
    // Clicking the text brings box + cluster back.
    main.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 5 }));
    await new Promise((r) => setTimeout(r, 200));
    const reselected = !!document.querySelector('.text-box.selected') &&
      !document.getElementById('text-format-group').classList.contains('hidden');
    return { before, afterDrag, widthAfter: box.style.width, align, color,
      penSwatch, customColor, activeWhileSelected, savedMain, deselected,
      countBefore, countAfterDeselect, activeAfterDeselect,
      customAfterDeselect, newBoxColor, countAfterPlace,
      countAfterCleanup, reselected };
  })()\`);
  console.log('moved:', JSON.stringify(moved));
  if (moved.afterDrag.left === moved.before.left ||
      moved.widthAfter === moved.before.width || moved.align !== 'center' ||
      moved.customColor !== 'rgb(18, 52, 86)' ||
      moved.activeWhileSelected !== '#2F9E44' ||
      !moved.deselected || moved.countAfterDeselect !== moved.countBefore ||
      moved.activeAfterDeselect !== moved.penSwatch ||
      moved.customAfterDeselect.toLowerCase() !== moved.penSwatch.toLowerCase() ||
      moved.countAfterPlace !== moved.countBefore + 1 ||
      moved.newBoxColor !== 'rgb(43, 33, 53)' ||
      moved.countAfterCleanup !== moved.countBefore ||
      !moved.reselected ||
      !moved.savedMain || moved.savedMain.font !== 'serif' ||
      moved.savedMain.fontSize !== 26 || moved.savedMain.lineSpacing !== 1.75 ||
      moved.savedMain.letterSpacing !== 1.8 || moved.savedMain.align !== 'left' ||
      moved.savedMain.color !== '#2F9E44' || !(moved.savedMain.w > 340)) {
    throw new Error('drag/resize/align/colour/persistence/deselect broken');
  }

  // 5) Export-path draw: bundled fonts load and paint ink on canvas.
  const exported = await run(\`(async () => {
    const texts = window.__notebook.pages[0].texts;
    await window.MacNotesTextBox.ensureFontsLoaded(texts);
    const cv = document.createElement('canvas');
    cv.width = 794; cv.height = 1123;
    const ctx = cv.getContext('2d');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, 794, 1123);
    texts.forEach((t) => window.MacNotesTextBox.drawTextBox(ctx, t));
    const data = ctx.getImageData(0, 0, 794, 1123).data;
    let ink = 0;
    for (let i = 0; i < data.length; i += 16) {
      if (data[i] < 200 || data[i + 1] < 200 || data[i + 2] < 200) ink++;
    }
    return { ink, fonts: document.fonts.check('26px "Patrick Hand"') &&
      document.fonts.check('36px "Great Vibes"') &&
      document.fonts.check('34px "Dancing Script"') };
  })()\`);
  console.log('exported:', JSON.stringify(exported));
  if (exported.ink < 500 || !exported.fonts) {
    throw new Error('export canvas draw / bundled font load broken');
  }

  // 6) Fonts on the page, deselected (text sits like ink).
  await run(\`(async () => {
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    const stage = document.getElementById('stage');
    stage.scrollTop = 260;
    await new Promise((r) => setTimeout(r, 350));
    return true;
  })()\`);
  await shot('03-fonts-on-page.png');
  console.log('ALL DEMO ASSERTIONS PASSED');
  app.quit();
}).catch((e) => { console.error(e); app.exit(1); });
`);

const res = spawnSync(electron, [path.join(tmp, 'main.js')],
  { stdio: 'inherit', env: { ...process.env, ELECTRON_DISABLE_SANDBOX: '1' } });
process.exit(res.status == null ? 1 : res.status);
