#!/usr/bin/env node
/* Render flashcard-folder demo screenshots with headless Electron:
 * the real renderer/styles.css + ai.js, seeded localStorage (folders,
 * manual coloured sets, one old AI set in Loose sets — no network,
 * no API key). Drives the real UI by clicking: shelf -> folder ->
 * + New set (mixed-format guide, live cards-ready count) -> a bad
 * line + Save (inline error beside Save, Save never disabled) ->
 * fix, save, back in the folder with a NEW label -> study flip.
 * Throws if a step's expected text never appears, so it is also a
 * smoke test of the folder library.
 * Usage: node tools/render-flashcard-folders-demo.js [outDir]
 * Writes flashcard-folders.png, flashcard-folder.png,
 * flashcard-new-set.png, flashcard-new-set-error.png,
 * flashcard-draft-restored.png, flashcard-folder-new.png,
 * flashcard-study.png into outDir
 * (default docs/shots). Electron is taken from $ELECTRON_PATH, this
 * repo's node_modules, or the main checkout's (~/workspace/mac-notes). */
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

const W = 1280, H = 900;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'flashcard-folders-demo-'));
const page = `<!doctype html>
<html lang="en" data-theme="light"><head><meta charset="utf-8">
<link rel="stylesheet" href="${path.join(repo, 'renderer', 'styles.css')}"></head><body>
<div id="modal-root"></div>
<script>
  // Seeded demo storage (this Electron profile is throwaway).
  var now = Date.now();
  localStorage.setItem('macnotes-flashcard-folders', JSON.stringify([
    { id: 'f-esp', name: 'English for IT', color: '#E88CA0', createdAt: now - 6 * 86400000 },
    { id: 'f-dsa', name: 'DSA revision', color: '#8FB8DD', createdAt: now - 3 * 86400000 },
  ]));
  function vocab(word, pron, meaning, example) {
    return { word: word, pronunciation: pron, meaning: meaning, example: example,
      front: word + '\\n' + pron, back: meaning + '\\n' + example };
  }
  localStorage.setItem('macnotes-flashcard-sets', JSON.stringify([
    { id: 's-topic1', title: 'Topic 1 — Computer types', scope: 'manual', source: 'manual',
      folderId: 'f-esp', color: '#8FB8DD', createdAt: now - 86400000, quiz: [],
      cards: [vocab('laptop', '/LAP-top/', 'a small portable computer',
                    'She takes her laptop to class.'),
              vocab('server', '/SUR-ver/', 'a computer that provides services to others',
                    'The server is down today.')] },
    { id: 's-topic2', title: 'Topic 2 — Hardware', scope: 'manual', source: 'manual',
      folderId: 'f-esp', color: '#A8DFCF', createdAt: now - 2 * 86400000, quiz: [],
      cards: [vocab('keyboard', '/KEE-bord/', 'keys you type on',
                    'This keyboard is very quiet.')] },
    { id: 's-old-ai', title: 'Operating Systems', scope: 'notebook',
      createdAt: now - 4 * 86400000, quiz: [],
      cards: [{ front: 'Deadlock conditions?', back: 'Mutual exclusion, hold-and-wait, no preemption, circular wait' }] },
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
  window.__toasts = [];
  window.__deps = {
    el: el, openModal: openModal, closeModal: closeModal,
    toast: function (m) { window.__toasts.push(m); },
    getNotebook: function () { return null; },
    getCurrentPage: function () { return null; },
    getPageIndex: function () { return 0; },
    compositePageCanvas: async function () { return document.createElement('canvas'); },
    syncCurrentPage: function () {}, onRecognized: function () {},
    insertTextBox: function () {},
  };
  var sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
  function bodyText() { return document.querySelector('.modal-body').textContent; }
  function expect(needle) {
    if (bodyText().indexOf(needle) < 0) {
      throw new Error('expected "' + needle + '" in: ' + bodyText().slice(0, 400));
    }
  }
  function clickText(text) {
    var btns = document.querySelectorAll('.modal-body button');
    for (var i = 0; i < btns.length; i++) {
      if (btns[i].textContent.indexOf(text) >= 0) { btns[i].click(); return; }
    }
    throw new Error('no button containing "' + text + '"');
  }
  window.stepShelf = async function () {
    window.MacNotesAI.init(window.__deps);
    window.MacNotesAI.openFlashcardLibrary();
    await sleep(200);
    expect('English for IT'); expect('2 / 10 sets');
    expect('DSA revision'); expect('Loose sets'); expect('+ New folder');
  };
  window.stepFolder = async function () {
    clickText('English for IT');
    await sleep(200);
    expect('Topic 1 — Computer types'); expect('+ New set');
    expect('Rename folder'); expect('Delete folder');
  };
  window.stepNewSet = async function () {
    clickText('+ New set');
    await sleep(200);
    expect('Type your cards in any of these formats');
    expect('laptop : a small portable computer');
    expect('3 lines: Word / Meaning / Example');
    expect('4 lines: Word / Pronunciation / Meaning / Example');
    expect('Set colour');
    var title = document.querySelector('.study-set-title');
    title.value = 'Topic 3 — Software';
    title.dispatchEvent(new Event('input', { bubbles: true }));
    document.querySelectorAll('.study-color-row .swatch')[4].click();
    var area = document.querySelector('.study-template-input');
    area.value = 'browser : a program for opening web pages\\n' +
      'database - an organised store of data\\n\\n' +
      'library\\na place where you can borrow books\\n' +
      'The library closes at nine tonight.';
    area.dispatchEvent(new Event('input', { bubbles: true }));
    await sleep(200);
    expect('3 cards ready');
    var save = null;
    document.querySelectorAll('.modal-body button').forEach(function (b) {
      if (b.textContent === 'Save set') save = b;
    });
    if (!save || save.disabled) throw new Error('Save must always be clickable');
    document.querySelector('.study-save-row').scrollIntoView({ block: 'end' });
    await sleep(150);
  };
  window.stepError = async function () {
    var area = document.querySelector('.study-template-input');
    area.value = 'browser : a program for opening web pages\\n' +
      'database an organised store of data\\n' +
      'server : a computer that provides services to others';
    area.dispatchEvent(new Event('input', { bubbles: true }));
    await sleep(150);
    expect('2 cards ready');
    clickText('Save set');
    await sleep(200);
    expect('Not saved yet');
    expect('Line 2 could not be read as a card');
    expect('New set'); // still on the form, not dumped in the room
    var err = document.querySelector('.study-save-error');
    if (!err || err.classList.contains('hidden')) {
      throw new Error('save error must show beside the Save row');
    }
    if (area.selectionStart > area.value.indexOf('database') ||
        area.selectionEnd < area.value.indexOf('database') + 8) {
      throw new Error('first bad line must be selected in the textarea');
    }
    document.querySelector('.study-save-row').scrollIntoView({ block: 'end' });
    await sleep(150);
  };
  window.stepDraftRestore = async function () {
    clickText('Cancel');
    await sleep(200);
    expect('+ New set'); // back in the folder, never the room
    if (!window.__toasts.some(function (t) { return /Draft kept/.test(t); })) {
      throw new Error('cancel with content must say the draft is kept');
    }
    clickText('+ New set');
    await sleep(200);
    expect('Draft restored');
    var title = document.querySelector('.study-set-title');
    var area = document.querySelector('.study-template-input');
    if (title.value !== 'Topic 3 — Software' ||
        area.value.indexOf('database an organised store of data') < 0) {
      throw new Error('draft title/cards must restore: ' +
        title.value + ' / ' + area.value);
    }
  };
  window.stepSaveToFolder = async function () {
    var area = document.querySelector('.study-template-input');
    area.value = 'browser : a program for opening web pages\\n' +
      'database - an organised store of data\\n\\n' +
      'library\\na place where you can borrow books\\n' +
      'The library closes at nine tonight.';
    area.dispatchEvent(new Event('input', { bubbles: true }));
    await sleep(150);
    expect('3 cards ready');
    clickText('Save set');
    await sleep(200);
    expect('Topic 3 — Software'); expect('3 / 10 sets'); expect('NEW');
    if (!window.__toasts.some(function (t) { return /saved in/.test(t); })) {
      throw new Error('save must toast: ' + JSON.stringify(window.__toasts));
    }
    var sets = window.MacNotesAI.listFlashcardSets();
    var saved = sets.filter(function (s) { return s.title === 'Topic 3 — Software'; })[0];
    if (!saved || saved.folderId !== 'f-esp' || saved.color !== '#8FB8DD' ||
        saved.cards.length !== 3 || saved.cards[0].word !== 'browser' ||
        saved.cards[2].word !== 'library' || saved.cards[2].pronunciation !== '') {
      throw new Error('saved set wrong in storage: ' + JSON.stringify(saved));
    }
    if (window.MacNotesAI.loadFlashcardDraft('f-esp')) {
      throw new Error('draft must clear after a successful save');
    }
  };
  window.stepStudy = async function () {
    var rows = document.querySelectorAll('.study-set-row');
    var studied = false;
    rows.forEach(function (row) {
      if (row.textContent.indexOf('Topic 3') >= 0) {
        row.querySelector('.pill-btn.solid').click(); studied = true;
      }
    });
    if (!studied) throw new Error('saved set row not found');
    await sleep(200);
    expect('browser');
    document.querySelector('.ai-flip').click();
    await sleep(700); // flip animation
    expect('a program for opening web pages');
  };
</script>
<script src="${path.join(repo, 'renderer', 'ai.js')}"></script>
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
    ['stepShelf()', 'flashcard-folders.png'],
    ['stepFolder()', 'flashcard-folder.png'],
    ['stepNewSet()', 'flashcard-new-set.png'],
    ['stepError()', 'flashcard-new-set-error.png'],
    ['stepDraftRestore()', 'flashcard-draft-restored.png'],
    ['stepSaveToFolder()', 'flashcard-folder-new.png'],
    ['stepStudy()', 'flashcard-study.png'],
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
