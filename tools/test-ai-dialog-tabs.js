#!/usr/bin/env node
/* AI tools dialog tab regression test — headless Electron, REAL mouse
 * clicks (sendInputEvent) on the real renderer/ai.js + styles.css
 * with a mocked Gemini bridge (no network, no key).
 *
 * Bug (owner, 0.5.0): "layout misaligned; cannot select other tabs —
 * Summarize / Ask a question / Flashcards & quiz clicks don't switch,
 * stuck on Recognize handwriting." Root cause: the four tools were
 * action buttons, not tabs. Recognize was permanently highlighted,
 * and on a handwriting-only notebook the other three all replaced
 * the result with the same "Recognize this page first" prompt (and
 * with AI not set up they were disabled outright), so nothing ever
 * appeared to switch.
 *
 * This test drives both states — handwriting-only notebook and AI
 * not configured — clicking every tab and asserting the selected
 * tab + visible panel actually change, results survive switching,
 * and the tab bar is aligned (equal widths/heights, one row, edges
 * flush with the banner). Screenshots land in docs/shots/.
 *
 * Usage: node tools/test-ai-dialog-tabs.js [outDir]
 * Electron: $ELECTRON_PATH, repo node_modules, or ~/workspace/mac-notes. */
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

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ai-tabs-'));
const page = `<!doctype html>
<html lang="en" data-theme="light"><head><meta charset="utf-8">
<link rel="stylesheet" href="${path.join(repo, 'renderer', 'styles.css')}"></head><body>
<div style="padding:20px"><h1>DSA</h1><button id="btn-ai" class="pill-btn">✨ AI</button></div>
<div id="modal-root"></div>
<script>
  window.__configured = true;
  window.macNotes = { ai: {
    status: async () => window.__configured
      ? { configured: true, model: 'gemini-3.5-flash' }
      : { configured: false },
    recognize: async () => ({ text: 'Sorting algorithms\\nQuicksort: pick a pivot, partition, recurse. Merge sort is stable.', model: 'x' }),
    summarize: async () => ({ text: 'This notebook compares **sorting algorithms**.\\n- **Quicksort** — average O(n log n).\\n- **Merge sort** — stable, O(n) extra space.', model: 'x' }),
    chat: async () => ({ text: 'Merge sort is the stable one.', model: 'x' }),
    flashcards: async () => ({ model: 'x',
      cards: [{ front: 'Which sort is stable?', back: 'Merge sort.' },
              { front: 'Quicksort average time?', back: 'O(n log n).' }],
      quiz: [{ question: 'Which is always O(n log n)?', choices: ['Quicksort', 'Merge sort'],
               answerIndex: 1, explanation: 'Even splits.' }] }),
  } };
  // Handwriting-only notebook: strokes, no text boxes, no aiText.
  var notebook = { meta: { id: 'nb1', title: 'DSA' }, pages: [
    { id: 'p1', strokes: [{ points: [1, 2] }], texts: [], aiText: '' } ] };
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function closeModal() { document.getElementById('modal-root').innerHTML = ''; }
  function openModal(title, sub, wide) {
    closeModal();
    var back = el('div', 'modal-backdrop');
    var box = el('div', 'modal' + (wide ? ' wide' : ''));
    box.appendChild(el('h2', null, title));
    if (sub) box.appendChild(el('p', 'modal-sub', sub));
    var body = el('div', 'modal-body'); box.appendChild(body);
    var actions = el('div', 'modal-actions'); box.appendChild(actions);
    back.appendChild(box);
    back.addEventListener('pointerdown', function (e) { if (e.target === back) closeModal(); });
    document.getElementById('modal-root').appendChild(back);
    return { body: body, actions: actions, box: box, close: closeModal };
  }
  window.__deps = {
    el: el, openModal: openModal, closeModal: closeModal, toast: function () {},
    getNotebook: function () { return notebook; },
    getCurrentPage: function () { return notebook.pages[0]; },
    getPageIndex: function () { return 0; },
    compositePageCanvas: async function () {
      var c = document.createElement('canvas'); c.width = 10; c.height = 10; return c;
    },
    syncCurrentPage: function () {},
    onRecognized: function (t) { notebook.pages[0].aiText = t; },
    insertTextBox: function () {},
  };
  window.__state = function () {
    function rect(e) {
      var r = e.getBoundingClientRect();
      return { x: r.left, y: r.top, w: r.width, h: r.height, right: r.right };
    }
    var tabs = {}, panels = {};
    document.querySelectorAll('[data-ai-tab]').forEach(function (t) {
      tabs[t.dataset.aiTab] = { selected: t.classList.contains('selected'),
        aria: t.getAttribute('aria-selected'), disabled: !!t.disabled, rect: rect(t) };
    });
    document.querySelectorAll('[data-ai-panel]').forEach(function (p) {
      var action = p.querySelector('.ai-actions .pill-btn.solid');
      panels[p.dataset.aiPanel] = { hidden: p.classList.contains('hidden'),
        text: p.textContent.replace(/\\s+/g, ' ').trim(),
        actionDisabled: action ? !!action.disabled : null };
    });
    var banner = document.querySelector('.ai-banner');
    return { tabs: tabs, panels: panels, banner: banner ? rect(banner) : null,
      bannerText: banner ? banner.textContent : '' };
  };
  window.__center = function (selector) {
    var e = document.querySelector(selector);
    if (!e) return null;
    var r = e.getBoundingClientRect();
    var hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2),
      hitOk: hit === e || e.contains(hit) };
  };
</script>
<script src="${path.join(repo, 'renderer', 'ai.js')}"></script>
</body></html>`;
fs.writeFileSync(path.join(tmp, 'page.html'), page);

const main = `
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
function assert(cond, label) {
  console.log((cond ? 'PASS' : 'FAIL') + '  ' + label);
  if (!cond) failures++;
}
app.disableHardwareAcceleration();
app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: 1280, height: 860, show: false,
    webPreferences: { offscreen: true } });
  await win.loadFile(path.join(__dirname, 'page.html'));
  const js = (s) => win.webContents.executeJavaScript(s);
  const state = () => js('window.__state()');
  async function click(selector, label) {
    const c = await js('window.__center(' + JSON.stringify(selector) + ')');
    assert(!!c && c.hitOk, 'hit-test ' + label);
    if (!c) return;
    win.webContents.sendInputEvent({ type: 'mouseDown', x: c.x, y: c.y, button: 'left', clickCount: 1 });
    win.webContents.sendInputEvent({ type: 'mouseUp', x: c.x, y: c.y, button: 'left', clickCount: 1 });
    await sleep(450);
  }
  async function shot(name) {
    await sleep(200);
    const img = await win.webContents.capturePage();
    fs.writeFileSync(path.join(${JSON.stringify(outDir)}, name), img.toPNG());
    console.log('SHOT ' + name);
  }
  function onlyVisible(s, id, label) {
    const vis = Object.keys(s.panels).filter((k) => !s.panels[k].hidden);
    assert(vis.length === 1 && vis[0] === id, label + ': only ' + id + ' panel visible (got ' + vis.join(',') + ')');
    assert(s.tabs[id].selected && s.tabs[id].aria === 'true', label + ': ' + id + ' tab selected');
    assert(Object.keys(s.tabs).every((k) => k === id || !s.tabs[k].selected),
      label + ': no other tab selected');
  }

  await js('window.MacNotesAI.init(window.__deps); window.MacNotesAI.openPanel()');
  await sleep(600);
  let s = await state();
  onlyVisible(s, 'recognize', 'open');
  // Alignment: one row, equal size, flush with banner edges.
  const rects = ['recognize', 'summarize', 'ask', 'flashcards'].map((k) => s.tabs[k].rect);
  assert(rects.every((r) => Math.abs(r.y - rects[0].y) <= 1), 'tabs share one row (same y)');
  assert(rects.every((r) => Math.abs(r.w - rects[0].w) <= 1 && Math.abs(r.h - rects[0].h) <= 1),
    'tabs equal width/height (' + rects.map((r) => Math.round(r.w) + 'x' + Math.round(r.h)).join(' ') + ')');
  assert(Math.abs(rects[0].x - s.banner.x) <= 1, 'tab bar left edge flush with banner');
  assert(Math.abs(rects[3].right - s.banner.right) <= 1, 'tab bar right edge flush with banner');

  // Handwriting-only: every tab must still switch; the no-text state
  // is explained inside the tab and the tab stays selected.
  await click('[data-ai-tab="summarize"]', 'Summarize tab');
  s = await state(); onlyVisible(s, 'summarize', 'click Summarize (no text)');
  await click('[data-ai-panel="summarize"] .ai-actions .pill-btn.solid', 'Summarize action');
  s = await state(); onlyVisible(s, 'summarize', 'summarize action (no text)');
  assert(/no text to work with yet/.test(s.panels.summarize.text), 'summarize shows no-text notice in its own tab');
  await shot('ai-tab-summarize-notext.png');

  await click('[data-ai-tab="ask"]', 'Ask tab');
  s = await state(); onlyVisible(s, 'ask', 'click Ask (no text)');
  assert(/no text to work with yet/.test(s.panels.ask.text), 'ask shows no-text notice in its own tab');

  await click('[data-ai-tab="flashcards"]', 'Flashcards tab');
  s = await state(); onlyVisible(s, 'flashcards', 'click Flashcards (no text)');
  await click('[data-ai-panel="flashcards"] .ai-actions .pill-btn.solid', 'Flashcards action');
  s = await state(); onlyVisible(s, 'flashcards', 'flashcards action (no text)');
  assert(/no text to work with yet/.test(s.panels.flashcards.text), 'flashcards shows no-text notice in its own tab');

  // Recognize, then the other tools have text to work with.
  await click('[data-ai-tab="recognize"]', 'Recognize tab');
  s = await state(); onlyVisible(s, 'recognize', 'click Recognize');
  await click('[data-ai-panel="recognize"] .ai-actions .pill-btn.solid', 'Recognize action');
  s = await state();
  assert(/Recognized text/.test(s.panels.recognize.text), 'recognize result shown');
  await shot('ai-tab-recognize.png');

  await click('[data-ai-tab="summarize"]', 'Summarize tab again');
  await click('[data-ai-panel="summarize"] .ai-actions .pill-btn.solid', 'Summarize action again');
  s = await state(); onlyVisible(s, 'summarize', 'summarize with text');
  assert(/Summary — whole notebook/.test(s.panels.summarize.text), 'summary result shown');
  await shot('ai-tab-summarize.png');

  await click('[data-ai-tab="ask"]', 'Ask tab again');
  s = await state(); onlyVisible(s, 'ask', 'ask with text');
  assert(/Ask about/.test(s.panels.ask.text), 'chat UI shown (unblocked by recognize, no reopen)');
  await shot('ai-tab-ask.png');

  await click('[data-ai-tab="flashcards"]', 'Flashcards tab again');
  await click('[data-ai-panel="flashcards"] .ai-actions .pill-btn.solid', 'Flashcards action again');
  s = await state(); onlyVisible(s, 'flashcards', 'flashcards with text');
  assert(/Flashcards \\(2\\)/.test(s.panels.flashcards.text), 'flashcards result shown');
  await shot('ai-tab-flashcards.png');

  // Results survive switching away and back.
  await click('[data-ai-tab="summarize"]', 'back to Summarize');
  s = await state();
  assert(/Summary — whole notebook/.test(s.panels.summarize.text), 'summary kept after switching away/back');
  await click('[data-ai-tab="recognize"]', 'back to Recognize');
  s = await state();
  assert(/Recognized text/.test(s.panels.recognize.text), 'recognized text kept after switching away/back');

  // Narrow window (app minWidth 900): tabs stay in one aligned row.
  win.setSize(900, 640);
  await sleep(400);
  s = await state();
  const nr = ['recognize', 'summarize', 'ask', 'flashcards'].map((k) => s.tabs[k].rect);
  assert(nr.every((r) => Math.abs(r.y - nr[0].y) <= 1), 'narrow 900px: tabs still one row');
  assert(Math.abs(nr[0].x - s.banner.x) <= 1 && Math.abs(nr[3].right - s.banner.right) <= 1,
    'narrow 900px: tab bar flush with banner');
  await shot('ai-dialog-narrow.png');
  win.setSize(1280, 860);
  await sleep(300);

  // AI not set up: tabs still switch, only actions are disabled.
  await js('window.__configured = false; window.MacNotesAI.openPanel()');
  await sleep(600);
  s = await state();
  assert(/isn.t set up yet/.test(s.bannerText), 'not-configured banner shown');
  for (const id of ['summarize', 'ask', 'flashcards', 'recognize']) {
    await click('[data-ai-tab="' + id + '"]', id + ' tab (not configured)');
    s = await state();
    onlyVisible(s, id, 'not-configured click ' + id);
    assert(!s.tabs[id].disabled, 'not-configured: ' + id + ' tab not disabled');
    if (s.panels[id].actionDisabled !== null) {
      assert(s.panels[id].actionDisabled, 'not-configured: ' + id + ' action disabled');
    }
  }
  await click('[data-ai-tab="ask"]', 'Ask tab (not configured) for shot');
  await shot('ai-tab-ask-notsetup.png');

  console.log(failures ? failures + ' FAILURES' : 'ALL AI DIALOG TAB CHECKS PASSED');
  app.exit(failures ? 1 : 0);
}).catch((e) => { console.error(e); app.exit(1); });`;
fs.writeFileSync(path.join(tmp, 'main.js'), main);

let cmd = electron;
let args = ['--no-sandbox', path.join(tmp, 'main.js')];
if (process.platform === 'linux' && !process.env.DISPLAY) {
  try {
    execFileSync('which', ['xvfb-run'], { stdio: 'pipe' });
    args = ['-a', electron, ...args];
    cmd = 'xvfb-run';
  } catch (e) { /* Electron will report the missing display */ }
}
const res = spawnSync(cmd, args, { stdio: 'inherit', timeout: 180000 });
fs.rmSync(tmp, { recursive: true, force: true });
process.exit(res.status == null ? 1 : res.status);
