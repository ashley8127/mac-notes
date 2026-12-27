#!/usr/bin/env node
/* Render + smoke-test the CozyInk 1.6 Flashcard sets FULL PAGE with
 * headless Electron: the real renderer/styles.css + ai.js in dark
 * theme, seeded localStorage (a Daily Knowledge folder holding the
 * demo's Set 1 of 10 vocab cards, plus a small quiz set — no
 * network, no API key). Screenshots the study page at 1600x1000 and
 * 1280x800, asserts no control is clipped at either size and the
 * card list scrolls in its own column, then clicks through every
 * control: flip, Know / Still learning, Prev / Next / Shuffle,
 * card-list jump, Study unknown, Reset marks, Save deck for review,
 * Save set for mock exam (stacked dialog, returns to the page),
 * Edit cards and back, Flashcards / Quiz tabs, folder navigation
 * and Back to room. Throws if a step's expected state never shows.
 * Usage: node tools/render-flashcard-page-demo.js [outDir]
 * Writes flashcard-page.png (1600x1000) and
 * flashcard-page-1280.png (1280x800) into outDir (default
 * docs/shots). Electron is taken from $ELECTRON_PATH, this repo's
 * node_modules, or the main checkout's (~/workspace/mac-notes). */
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

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'flashcard-page-demo-'));
const page = `<!doctype html>
<html lang="en" data-theme="dark"><head><meta charset="utf-8">
<link rel="stylesheet" href="${path.join(repo, 'renderer', 'styles.css')}"></head><body>
<div id="modal-root"></div>
<script>
  var now = Date.now();
  localStorage.setItem('macnotes-flashcard-folders', JSON.stringify([
    { id: 'f-dk', name: 'Daily Knowledge', color: '#EFA8BE', createdAt: now },
  ]));
  function vocab(word, pron, meaning, example) {
    return { word: word, pronunciation: pron, meaning: meaning, example: example,
      front: word + '\\n' + pron, back: meaning + '\\n' + example };
  }
  localStorage.setItem('macnotes-flashcard-sets', JSON.stringify([
    { id: 's-set1', title: 'Set 1', scope: 'manual', source: 'manual',
      folderId: 'f-dk', color: '#EFA8BE', createdAt: now, quiz: [],
      cards: [
        vocab('cache', '/kæʃ/', 'a hidden store of supplies', 'The cache held food for winter.'),
        vocab('algorithm', '/ˈælɡərɪðəm/', 'a step-by-step procedure', 'Sort with a fast algorithm.'),
        vocab('variable', '/ˈveəriəbl/', 'a named storage location', 'Name the variable clearly.'),
        vocab('compile', '/kəmˈpaɪl/', 'translate code to machine form', 'Compile before you run it.'),
        vocab('debug', '/diːˈbʌɡ/', 'find and fix errors', 'Debug one error at a time.'),
        vocab('function', '/ˈfʌŋkʃn/', 'a reusable block of code', 'Call the function twice.'),
        vocab('database', '/ˈdeɪtəbeɪs/', 'organized collection of data', 'Query the database.'),
        vocab('network', '/ˈnetwɜːk/', 'connected computers', 'The network is down.'),
        vocab('browser', '/ˈbraʊzə/', 'a program for opening web pages', 'Open it in your browser.'),
        vocab('server', '/ˈsɜːvə/', 'a computer that provides services', 'The server replied.'),
      ] },
    { id: 's-quiz', title: 'Quiz check', scope: 'manual', source: 'manual',
      folderId: 'f-dk', color: '#8FB8DD', createdAt: now,
      cards: [vocab('laptop', '/LAP-top/', 'a small portable computer', 'She takes her laptop.')],
      quiz: [
        { question: 'Which word means a hidden store of supplies?',
          choices: ['cache', 'debug'], answerIndex: 0, explanation: 'Cache is the store.' },
        { question: 'Which word means find and fix errors?',
          choices: ['compile', 'debug'], answerIndex: 1, explanation: 'Debug fixes errors.' },
      ] },
  ]));
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  /* Same modal semantics as renderer/app.js: default replaces,
     {stack:true} layers and closeModal pops just the top. */
  function closeModal() {
    var root = document.getElementById('modal-root');
    if (root.lastChild) root.removeChild(root.lastChild);
  }
  function openModal(title, sub, wide, opts) {
    if (!(opts && opts.stack)) document.getElementById('modal-root').innerHTML = '';
    var back = el('div', 'modal-backdrop');
    var box = el('div', 'modal' + (wide ? ' wide' : ''));
    box.appendChild(el('h2', null, title));
    if (sub) box.appendChild(el('p', 'modal-sub', sub));
    var body = el('div', 'modal-body'); box.appendChild(body);
    var actions = el('div', 'modal-actions'); box.appendChild(actions);
    back.appendChild(box);
    back.addEventListener('pointerdown', function (e) {
      if (e.target === back) closeModal();
    });
    document.getElementById('modal-root').appendChild(back);
    return { body: body, actions: actions, box: box, close: closeModal };
  }
  window.__toasts = [];
  window.__savedDeck = null;
  window.__savedQuizSet = null;
  window.MacNotesStudy = {
    saveAiCards: async function (cards) {
      window.__savedDeck = cards.length;
      return { added: cards, skipped: 0 };
    },
  };
  window.Organizer = {
    saveQuizSet: async function (set) { window.__savedQuizSet = set; return { id: 'q1' }; },
  };
  window.confirm = function () { return true; };
  window.__deps = {
    el: el, openModal: openModal, closeModal: closeModal,
    toast: function (m) { window.__toasts.push(m); },
    getNotebook: function () { return null; },
    getCurrentPage: function () { return null; },
    getPageIndex: function () { return 0; },
    compositePageCanvas: async function () { return document.createElement('canvas'); },
    syncCurrentPage: function () {}, onRecognized: function () {},
    insertTextBox: function () {}, onFlashcardSetsChanged: function () {},
  };
  var sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
  function pageText() { return document.querySelector('.flashcard-page').textContent; }
  function expect(needle) {
    if (pageText().indexOf(needle) < 0) {
      throw new Error('expected "' + needle + '" in: ' + pageText().slice(0, 500));
    }
  }
  function clickText(text, root) {
    var btns = (root || document).querySelectorAll('button');
    for (var i = 0; i < btns.length; i++) {
      if (btns[i].textContent.trim() === text) { btns[i].click(); return btns[i]; }
    }
    for (var j = 0; j < btns.length; j++) {
      if (btns[j].textContent.indexOf(text) >= 0) { btns[j].click(); return btns[j]; }
    }
    throw new Error('no button containing "' + text + '"');
  }
  function cardWord() {
    var w = document.querySelector('.ai-card-word');
    return w ? w.textContent : '';
  }
  window.checkLayout = function (label) {
    var W = window.innerWidth, H = window.innerHeight;
    var box = document.querySelector('.modal.flashcard-page');
    if (!box) throw new Error(label + ': flashcard page missing');
    var br = box.getBoundingClientRect();
    if (Math.abs(br.width - W) > 1 || Math.abs(br.height - H) > 1) {
      throw new Error(label + ': page is ' + br.width + 'x' + br.height +
        ', window is ' + W + 'x' + H);
    }
    /* Every control outside the scrolling list must sit fully in
       the window — nothing clipped at this size. */
    var clipped = [];
    box.querySelectorAll('button').forEach(function (b) {
      if (b.closest('.study-card-list')) return; // scrolls in its column
      var r = b.getBoundingClientRect();
      if (!r.width) return;
      if (r.left < -1 || r.top < -1 || r.right > W + 1 || r.bottom > H + 1) {
        clipped.push(b.textContent.trim() + ' @' + Math.round(r.left) + ',' +
          Math.round(r.top) + '-' + Math.round(r.right) + ',' + Math.round(r.bottom));
      }
    });
    if (clipped.length) {
      throw new Error(label + ': clipped controls: ' + clipped.join('; '));
    }
    var flip = document.querySelector('.ai-flip').getBoundingClientRect();
    var list = document.querySelector('.study-card-list');
    var wrap = document.querySelector('.study-card-list-wrap').getBoundingClientRect();
    if (flip.width < 560) throw new Error(label + ': card too narrow: ' + flip.width);
    if (wrap.left < flip.right) throw new Error(label + ': list is not right of the card');
    if (getComputedStyle(list).overflowY !== 'auto') {
      throw new Error(label + ': card list does not scroll on its own');
    }
    var body = document.querySelector('.flashcard-study-body');
    if (body.scrollHeight > body.clientHeight + 1) {
      throw new Error(label + ': study page itself scrolls (' +
        body.scrollHeight + ' > ' + body.clientHeight + ')');
    }
    return label + ' ok: window ' + W + 'x' + H + ', card ' +
      Math.round(flip.width) + 'x' + Math.round(flip.height) +
      ', list scroll ' + list.scrollHeight + '/' + list.clientHeight;
  };
  window.stepOpen = async function () {
    window.MacNotesAI.init(window.__deps);
    window.MacNotesAI.openFlashcardLibrary();
    await sleep(200);
    expect('Daily Knowledge');
    clickText('Daily Knowledge');
    await sleep(200);
    expect('Set 1'); expect('Quiz check');
    var rows = document.querySelectorAll('.study-set-row');
    rows[0].querySelector('.pill-btn.solid').click(); // Study Set 1
    await sleep(250);
    expect('Flashcard sets'); expect('Back to room'); expect('Edit cards');
    expect('Save deck for review'); expect('Flashcards (10)');
    expect('Quiz (0)'); expect('Save set for mock exam');
    expect('0 / 10 known'); expect('Study unknown (10)'); expect('Reset marks');
    expect('Still learning'); expect('Know'); expect('Prev'); expect('Next');
    expect('Shuffle'); expect('Cards in this set');
    if (cardWord() !== 'cache') throw new Error('first card: ' + cardWord());
    return window.checkLayout('1600x1000');
  };
  window.stepControls = async function () {
    var log = [window.checkLayout('1280x800')];
    /* flip */
    document.querySelector('.ai-flip').click();
    await sleep(650);
    if (!document.querySelector('.ai-flip.flipped')) throw new Error('flip did not flip');
    expect('a hidden store of supplies');
    /* Know: marks cache, advances, list + bar follow */
    clickText('✓ Know'); await sleep(150);
    expect('1 / 10 known');
    if (cardWord() !== 'algorithm') throw new Error('after Know: ' + cardWord());
    if (!document.querySelector('.study-card-row.known')) {
      throw new Error('known row not ticked in list');
    }
    /* Still learning advances without a mark */
    clickText('Still learning'); await sleep(150);
    if (cardWord() !== 'variable') throw new Error('after Still: ' + cardWord());
    expect('1 / 10 known');
    /* Prev / Next / Shuffle */
    clickText('‹ Prev'); await sleep(120);
    if (cardWord() !== 'algorithm') throw new Error('after Prev: ' + cardWord());
    clickText('Next ›'); await sleep(120);
    if (cardWord() !== 'variable') throw new Error('after Next: ' + cardWord());
    clickText('Shuffle'); await sleep(120);
    expect('1 / 10');
    /* card-list jump */
    var rows = document.querySelectorAll('.study-card-row');
    var jumped = false;
    rows.forEach(function (r) {
      if (r.textContent.indexOf('debug') >= 0) { r.click(); jumped = true; }
    });
    if (!jumped) throw new Error('debug row missing');
    await sleep(120);
    if (cardWord() !== 'debug') throw new Error('after list jump: ' + cardWord());
    /* Study unknown, then back to all */
    clickText('Study unknown (9)'); await sleep(120);
    expect('Show all cards'); expect('unknown');
    clickText('Show all cards'); await sleep(120);
    expect('Study unknown (9)');
    /* Reset marks */
    clickText('Reset marks'); await sleep(150);
    expect('0 / 10 known'); expect('Study unknown (10)');
    /* Save deck for review */
    clickText('Save deck for review'); await sleep(200);
    if (window.__savedDeck !== 10) throw new Error('deck not saved: ' + window.__savedDeck);
    expect('Deck saved');
    /* Save set for mock exam: stacked dialog over the page */
    clickText('Save set for mock exam'); await sleep(200);
    if (document.querySelectorAll('.modal-backdrop').length !== 2) {
      throw new Error('mock-exam dialog did not stack over the page');
    }
    expect('cache'); // page still underneath
    clickText('Save set', document.querySelectorAll('.modal')[1]);
    await sleep(200);
    if (!window.__savedQuizSet || window.__savedQuizSet.cards.length !== 10) {
      throw new Error('mock-exam set not saved');
    }
    if (document.querySelectorAll('.modal-backdrop').length !== 1) {
      throw new Error('did not return to the flashcard page');
    }
    /* Edit cards and back to study */
    clickText('Edit cards'); await sleep(200);
    expect('Back to study'); expect('+ Add card');
    clickText('‹ Back to study'); await sleep(200);
    expect('Cards in this set');
    /* folder navigation + Quiz tab on the quiz set */
    clickText('‹ Daily Knowledge'); await sleep(200);
    expect('Quiz check');
    var setRows = document.querySelectorAll('.study-set-row');
    setRows[1].querySelector('.pill-btn.solid').click();
    await sleep(200);
    expect('Flashcards (1)'); expect('Quiz (2)');
    clickText('Quiz (2)'); await sleep(150);
    expect('Which word means a hidden store of supplies?');
    clickText('A. cache'); await sleep(150);
    expect('Correct!');
    clickText('Next question ›'); await sleep(150);
    expect('Which word means find and fix errors?');
    clickText('Flashcards (1)'); await sleep(150);
    if (cardWord() !== 'laptop') throw new Error('back on cards: ' + cardWord());
    /* All folders, then Back to room closes the page */
    clickText('‹ Daily Knowledge'); await sleep(150);
    clickText('‹ All folders'); await sleep(150);
    expect('+ New folder');
    clickText('← Back to room'); await sleep(150);
    if (document.getElementById('modal-root').children.length) {
      throw new Error('Back to room did not close the page');
    }
    log.push('controls ok: flip/know/still/prev/next/shuffle/list-jump/' +
      'study-unknown/reset/save-deck/save-set/edit/quiz/folders/back');
    return log.join('\\n');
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
    width: 1600, height: 1000, show: false,
    webPreferences: { offscreen: true },
  });
  await win.loadFile(path.join(__dirname, 'page.html'));
  console.log(await win.webContents.executeJavaScript('stepOpen()'));
  await new Promise((r) => setTimeout(r, 300));
  let img = await win.webContents.capturePage();
  let png = path.join(${JSON.stringify(outDir)}, 'flashcard-page.png');
  fs.writeFileSync(png, img.toPNG());
  console.log(png, img.getSize().width + 'x' + img.getSize().height);
  win.setContentSize(1280, 800);
  await new Promise((r) => setTimeout(r, 400));
  img = await win.webContents.capturePage();
  png = path.join(${JSON.stringify(outDir)}, 'flashcard-page-1280.png');
  fs.writeFileSync(png, img.toPNG());
  console.log(png, img.getSize().width + 'x' + img.getSize().height);
  console.log(await win.webContents.executeJavaScript('stepControls()'));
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
