#!/usr/bin/env node
/* Render room-zones demo screenshots with headless Electron: the real
 * renderer/styles.css + draw.js + pen-settings.js + ai.js over the
 * pixel room, with seeded localStorage (demo flashcard sets + pen
 * settings — no network, no API key).
 * Usage: node tools/render-room-zones-demo.js [outDir]
 * Writes docs/shots/pen-settings.png (desk pen cup dialog) and
 * docs/shots/flashcard-library.png (desk book-stack library).
 * Room light/dark shots come from tools/render-pixel-demo.js.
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

const W = 1280, H = 800;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'room-zones-demo-'));
const page = `<!doctype html>
<html lang="en" data-theme="light"><head><meta charset="utf-8">
<link rel="stylesheet" href="${path.join(repo, 'renderer', 'styles.css')}">
<style>body{overflow:hidden}#room{position:absolute;inset:0;width:100%;height:100%}</style>
</head><body>
<canvas id="room" width="1920" height="1200"></canvas>
<div id="modal-root"></div>
<script>
  // Seeded demo storage (this Electron profile is throwaway).
  localStorage.setItem('macnotes-pen-settings', JSON.stringify(
    { smoothness: 65, pressure: 140, minWidth: 20, maxWidth: 150 }));
  localStorage.setItem('macnotes-flashcard-sets', JSON.stringify([
    { id: 'demo1', title: 'DSA', scope: 'notebook', createdAt: Date.now() - 86400000,
      cards: [
        { front: 'Worst-case quicksort?', back: 'O(n\\u00b2) with bad pivots' },
        { front: 'Stable sort?', back: 'Merge sort' },
        { front: 'Heap sort space?', back: 'O(1) extra' },
        { front: 'Binary search needs?', back: 'Sorted input' },
      ],
      quiz: [
        { question: 'Always O(n log n)?', choices: ['Quicksort', 'Merge sort'],
          answerIndex: 1, explanation: 'Even splits.' },
        { question: 'AVL balance factor?', choices: ['-1..1', '0..2'],
          answerIndex: 0, explanation: 'Height difference at most 1.' },
      ] },
    { id: 'demo2', title: 'Operating Systems', scope: 'page', createdAt: Date.now() - 3 * 86400000,
      cards: [
        { front: 'Deadlock conditions?', back: 'Mutual exclusion, hold-and-wait, no preemption, circular wait' },
        { front: 'TLB purpose?', back: 'Cache page-table entries' },
      ],
      quiz: [] },
    { id: 'demo3', title: 'English for IT', scope: 'notebook', createdAt: Date.now() - 6 * 86400000,
      cards: [{ front: 'Bandwidth?', back: 'Data transferred per second' }],
      quiz: [{ question: 'RAM is…', choices: ['Volatile', 'Permanent'],
        answerIndex: 0, explanation: 'Cleared on power-off.' }] },
  ]));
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
    document.getElementById('modal-root').appendChild(back);
    return { body: body, actions: actions, box: box, close: closeModal };
  }
  window.__deps = {
    el: el, openModal: openModal, closeModal: closeModal,
    toast: function () {},
    getNotebook: function () { return null; },
    getCurrentPage: function () { return null; },
    getPageIndex: function () { return 0; },
    compositePageCanvas: async function () { return document.createElement('canvas'); },
    syncCurrentPage: function () {}, onRecognized: function () {},
    insertTextBox: function () {},
  };
  var sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
  window.demoPenSettings = async function () {
    window.PenSettings.open(window.__deps);
    await sleep(250);
  };
  window.demoFlashcards = async function () {
    window.MacNotesAI.init(window.__deps);
    window.MacNotesAI.openFlashcardLibrary();
    await sleep(250);
  };
</script>
<script src="${path.join(repo, 'renderer', 'draw.js')}"></script>
<script src="${path.join(repo, 'renderer', 'pixel-home.js')}"></script>
<script src="${path.join(repo, 'renderer', 'pen-settings.js')}"></script>
<script src="${path.join(repo, 'renderer', 'ai.js')}"></script>
<script>
  PixelHome._draw(document.getElementById('room').getContext('2d'), {
    data: {
      bookcases: [
        { id: 'bc1', title: 'Study', palette: ['#102B53', '#50698D', '#CEB5D4', '#4E7AB1', '#7D9FC0'] },
        { id: 'bc2', title: 'My Bookshelf', palette: ['#C65D7B', '#EFA8BE', '#F9E8EE', '#F3C6D3', '#E88CA0'] },
        { id: 'bc3', title: 'Ideas', palette: ['#2E7D6B', '#7FC8B5', '#DFF5EE', '#A8DFCF', '#4FA98F'] },
      ],
      notebooksByBc: {
        bc1: [{ id: 'n1', title: 'DSA', pageCount: 24 }, { id: 'n2', title: 'OOP', pageCount: 18 },
              { id: 'n3', title: 'Macro', pageCount: 31 }, { id: 'n4', title: 'English', pageCount: 12 }],
        bc2: [],
        bc3: [{ id: 'n7', title: 'Sketches', pageCount: 9 }, { id: 'n8', title: 'Notes', pageCount: 14 }],
      },
      pinNotes: [{ text: 'Exam Dec 20', color: '#FFE8A3' }, { text: 'Buy pens', color: '#FFC9D6' }],
      remindCount: 3,
      flashcardCount: 3,
    },
    now: 140 * 37,
    date: new Date(2026, 11, 13, 11, 24),
    callbacks: { paletteOf: function (bc) { return bc.palette; } },
  });
</script>
</body></html>`;
fs.writeFileSync(path.join(tmp, 'page.html'), page);
fs.writeFileSync(path.join(tmp, 'main.js'), `
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
app.setPath('userData', path.join(__dirname, 'user-data'));
app.disableHardwareAcceleration();
app.whenReady().then(async () => {
  const win = new BrowserWindow({
    width: ${W}, height: ${H}, show: false,
    webPreferences: { offscreen: true },
  });
  await win.loadFile(path.join(__dirname, 'page.html'));
  const shots = [
    ['demoPenSettings()', 'pen-settings.png'],
    ['demoFlashcards()', 'flashcard-library.png'],
  ];
  for (const [step, name] of shots) {
    await win.webContents.executeJavaScript(step);
    await new Promise((r) => setTimeout(r, 300));
    const img = await win.webContents.capturePage();
    const png = path.join(${JSON.stringify(outDir)}, name);
    fs.writeFileSync(png, img.toPNG());
    console.log(png, img.getSize().width + 'x' + img.getSize().height);
  }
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
const res = spawnSync(cmd, args, { stdio: 'inherit', timeout: 120000 });
fs.rmSync(tmp, { recursive: true, force: true });
process.exit(res.status == null ? 1 : res.status);
