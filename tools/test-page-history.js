#!/usr/bin/env node
/* CozyInk 1.5 Issues 2+6 headless tests — plain Node, no deps.
 * Usage: node tools/test-page-history.js
 *
 * Issue 2: unified per-page undo/redo (renderer/page-history.js)
 *   for every object type — pen/erase/line/shape strokes, text,
 *   code, sticker/washi, image — create/edit/move/resize/recolour/
 *   delete, interleaved order, no-op pushes, typing coalesce,
 *   export/import (sheet recycle), Cmd/Ctrl shortcut spelling, and
 *   DrawEngine onCommit firing synchronously per finished gesture.
 * Issue 6: text box click-to-edit must not scroll the page
 *   (text-box.js focusNoScroll), hover shows no frame, frame +
 *   handles only while .editing (styles.css), and app.js wiring
 *   (preventScroll focus, click scroll restore, blur hides bar).
 */
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const PH = require(path.join(root, 'renderer', 'page-history.js'));
const TB = require(path.join(root, 'renderer', 'text-box.js'));
const { DrawEngine } = require(path.join(root, 'renderer', 'draw.js'));

let passed = 0, failed = 0;
function check(name, fn) {
  try { fn(); passed++; console.log('PASS ' + name); }
  catch (e) { failed++; console.log('FAIL ' + name + ' — ' + e.message); }
}
const clone = (v) => JSON.parse(JSON.stringify(v));
function emptyPage() {
  return { strokes: [], texts: [], codeBoxes: [], images: [], stickers: [] };
}
/* Drive a page through mutations, committing after each like app.js,
   then undo all the way down and redo all the way up, asserting the
   exact snapshot at every step. */
function roundTrip(name, page, mutations) {
  check(name, () => {
    const hist = new PH.PageHistory(PH.snapshotPage(page));
    const states = [clone(page)];
    mutations.forEach((mutate) => {
      mutate(page);
      assert.strictEqual(hist.push(PH.snapshotPage(page)), true,
        'mutation should push a step');
      states.push(clone(page));
    });
    for (let i = states.length - 2; i >= 0; i--) {
      const snap = hist.undo();
      assert(snap, 'undo to state ' + i);
      PH.applySnapshot(page, snap);
      assert.deepStrictEqual(clone(page), states[i], 'undo state ' + i);
    }
    assert.strictEqual(hist.undo(), null, 'undo past start is null');
    for (let i = 1; i < states.length; i++) {
      const snap = hist.redo();
      assert(snap, 'redo to state ' + i);
      PH.applySnapshot(page, snap);
      assert.deepStrictEqual(clone(page), states[i], 'redo state ' + i);
    }
    assert.strictEqual(hist.redo(), null, 'redo past tip is null');
  });
}

const pen = { tool: 'pen', color: '#111111', size: 3,
  points: [{ x: 10, y: 10, p: 0.5 }, { x: 90, y: 40, p: 0.8 }] };
const line = { tool: 'shape', shape: 'line', x1: 0, y1: 0, x2: 100, y2: 50,
  color: '#C65D7B', size: 3 };
const rect = { tool: 'shape', shape: 'rect', x1: 20, y1: 20, x2: 200, y2: 120,
  color: '#1971C2', size: 2 };

roundTrip('ink: pen + line + shape, erase, lasso move, delete', emptyPage(), [
  (p) => p.strokes.push(clone(pen)),
  (p) => p.strokes.push(clone(line)),
  (p) => p.strokes.push(clone(rect)),
  (p) => { p.strokes = p.strokes.slice(1); }, // erase removed pen
  (p) => { p.strokes[0].x1 += 16; p.strokes[0].x2 += 16; }, // lasso move
  (p) => { p.strokes[0].color = '#2F9E44'; }, // recolour
  (p) => { p.strokes = []; }, // delete selection / clear
]);

roundTrip('text: create, type, move, resize, recolour, format, delete',
  emptyPage(), [
    (p) => p.texts.push({ id: 't1', x: 60, y: 60, w: 300, text: '',
      fontSize: 17, color: '#2B2135', font: 'sans', align: 'left',
      lineSpacing: 1.45, letterSpacing: 0 }),
    (p) => { p.texts[0].text = 'hello'; },
    (p) => { p.texts[0].x = 120; p.texts[0].y = 200; },
    (p) => { p.texts[0].w = 180; },
    (p) => { p.texts[0].color = '#E03131'; },
    (p) => { p.texts[0].fontSize = 24; p.texts[0].align = 'center'; },
    (p) => p.texts.push({ id: 't2', x: 76, y: 216, w: 180, text: 'hello',
      fontSize: 24, color: '#E03131', font: 'sans', align: 'center',
      lineSpacing: 1.45, letterSpacing: 0 }), // duplicate
    (p) => { p.texts = p.texts.filter((t) => t.id !== 't1'); },
  ]);

roundTrip('code: create, type, move, resize, language, output, delete',
  emptyPage(), [
    (p) => p.codeBoxes.push({ id: 'c1', x: 60, y: 60, w: 440, code: '',
      language: 'cpp', fontSize: 13, output: '', outputKind: '' }),
    (p) => { p.codeBoxes[0].code = 'print(1)'; },
    (p) => { p.codeBoxes[0].x = 90; p.codeBoxes[0].y = 300; },
    (p) => { p.codeBoxes[0].w = 300; },
    (p) => { p.codeBoxes[0].language = 'python'; p.codeBoxes[0].fontSize = 15; },
    (p) => { p.codeBoxes[0].output = '1'; p.codeBoxes[0].outputKind = 'ok'; },
    (p) => { p.codeBoxes = []; },
  ]);

roundTrip('sticker/washi: create, move, rotate, resize, delete', emptyPage(), [
  (p) => p.stickers.push({ id: 's1', kind: 'sticker', content: '🌸',
    x: 357, y: 240, w: 84, h: 84, rotation: 0, color: null }),
  (p) => p.stickers.push({ id: 's2', kind: 'washi', content: 'dots',
    pattern: 'dots', x: 287, y: 200, w: 220, h: 46, rotation: -4,
    color: '#EFA8BE' }),
  (p) => { p.stickers[0].x = 100; p.stickers[0].y = 400; },
  (p) => { p.stickers[0].rotation = 35; },
  (p) => { p.stickers[0].w = 140; p.stickers[0].h = 140; },
  (p) => { p.stickers[1].color = '#A8DFCF'; },
  (p) => { p.stickers = p.stickers.filter((s) => s.id !== 's1'); },
]);

roundTrip('image: insert, move, resize, delete', emptyPage(), [
  (p) => p.images.push({ id: 'i1', x: 80, y: 80, w: 320, h: 220,
    src: 'assets/a.png' }),
  (p) => { p.images[0].x = 200; p.images[0].y = 500; },
  (p) => { p.images[0].w = 160; p.images[0].h = 110; },
  (p) => { p.images = []; },
]);

roundTrip('interleaved: stroke -> text -> sticker -> code -> image',
  emptyPage(), [
    (p) => p.strokes.push(clone(pen)),
    (p) => p.texts.push({ id: 't1', x: 1, y: 2, w: 300, text: 'a' }),
    (p) => p.stickers.push({ id: 's1', kind: 'sticker', content: '⭐',
      x: 3, y: 4, w: 84, h: 84, rotation: 0 }),
    (p) => p.codeBoxes.push({ id: 'c1', x: 5, y: 6, w: 440, code: 'x' }),
    (p) => p.images.push({ id: 'i1', x: 7, y: 8, w: 100, h: 80 }),
    (p) => { p.strokes = []; }, // erase after overlay edits
  ]);

check('no-op push: nothing added, redo tail preserved', () => {
  const page = emptyPage();
  const hist = new PH.PageHistory(PH.snapshotPage(page));
  page.texts.push({ id: 't1', x: 0, y: 0, w: 300, text: 'a' });
  hist.push(PH.snapshotPage(page));
  PH.applySnapshot(page, hist.undo());
  assert.strictEqual(hist.canRedo(), true);
  // Clicking the box / a drag ending where it started / a debounced
  // duplicate notice all re-push the identical snapshot.
  assert.strictEqual(hist.push(PH.snapshotPage(page)), false);
  assert.strictEqual(hist.size, 2);
  assert.strictEqual(hist.canRedo(), true, 'redo must survive a no-op');
  assert.strictEqual(hist.redo().texts.length, 1);
});

check('new edit after undo truncates redo', () => {
  const hist = new PH.PageHistory(emptyPage());
  const a = emptyPage(); a.texts.push({ id: 'a' });
  const b = emptyPage(); b.texts.push({ id: 'b' });
  hist.push(a); hist.undo(); hist.push(b);
  assert.strictEqual(hist.canRedo(), false);
  assert.strictEqual(hist.current().texts[0].id, 'b');
});

check('typing coalesce: burst = one step, pause = new step', () => {
  const page = emptyPage();
  page.texts.push({ id: 't1', text: '' });
  const hist = new PH.PageHistory(PH.snapshotPage(page));
  const type = (text, now) => {
    page.texts[0].text = text;
    hist.push(PH.snapshotPage(page),
      { coalesceKey: 'text-type:t1', now });
  };
  type('h', 1000); type('he', 1100); type('hello', 1500);
  assert.strictEqual(hist.size, 2, 'burst merged');
  type('hello!', 1500 + PH.DEFAULT_COALESCE_MS + 1);
  assert.strictEqual(hist.size, 3, 'pause starts a new step');
  assert.strictEqual(hist.undo().texts[0].text, 'hello');
  assert.strictEqual(hist.undo().texts[0].text, '');
  assert.strictEqual(hist.redo().texts[0].text, 'hello');
});

check('coalesce delete-back cancels the step', () => {
  const page = emptyPage();
  page.texts.push({ id: 't1', text: 'keep' });
  const hist = new PH.PageHistory(PH.snapshotPage(page));
  page.texts[0].text = 'keepx';
  hist.push(PH.snapshotPage(page), { coalesceKey: 'text-type:t1', now: 0 });
  page.texts[0].text = 'keep';
  hist.push(PH.snapshotPage(page), { coalesceKey: 'text-type:t1', now: 100 });
  assert.strictEqual(hist.size, 1);
  assert.strictEqual(hist.canUndo(), false);
});

check('cap keeps newest steps', () => {
  const hist = new PH.PageHistory(emptyPage(), 5);
  for (let i = 1; i <= 10; i++) {
    const p = emptyPage(); p.texts.push({ id: 't' + i });
    hist.push(p);
  }
  assert.strictEqual(hist.size, 5);
  assert.strictEqual(hist.current().texts[0].id, 't10');
  let snap = null;
  while (hist.canUndo()) snap = hist.undo();
  assert.strictEqual(snap.texts[0].id, 't6');
});

check('export/import survives sheet recycle', () => {
  const page = emptyPage();
  const hist = new PH.PageHistory(PH.snapshotPage(page));
  page.strokes.push(clone(pen)); hist.push(PH.snapshotPage(page));
  page.texts.push({ id: 't1', text: 'x' }); hist.push(PH.snapshotPage(page));
  hist.undo();
  const revived = new PH.PageHistory(emptyPage());
  assert.strictEqual(revived.importState(hist.exportState()), true);
  assert.strictEqual(revived.canUndo(), true);
  assert.strictEqual(revived.canRedo(), true);
  assert.strictEqual(revived.redo().texts.length, 1);
  assert.strictEqual(revived.undo().texts.length, 0);
  assert.strictEqual(revived.undo().strokes.length, 0);
  assert.strictEqual(revived.importState(null), false);
  assert.strictEqual(revived.importState({ stack: [] }), false);
});

check('snapshot isolation: later edits never mutate history', () => {
  const page = emptyPage();
  page.texts.push({ id: 't1', text: 'a', x: 1 });
  const hist = new PH.PageHistory(PH.snapshotPage(page));
  page.texts[0].text = 'b'; page.texts[0].x = 99;
  hist.push(PH.snapshotPage(page));
  page.texts[0].text = 'c';
  assert.strictEqual(hist.undo().texts[0].text, 'a');
  const snap = hist.redo();
  snap.texts[0].text = 'mutated';
  assert.strictEqual(hist.current().texts[0].text, 'b');
});

check('amendCurrent: automatic fix is not a step', () => {
  const page = emptyPage();
  page.images.push({ id: 'i1', w: 320, h: 220 });
  const hist = new PH.PageHistory(PH.snapshotPage(page));
  page.images[0].h = 180; // aspect self-heal
  assert.strictEqual(hist.amendCurrent(PH.snapshotPage(page)), true);
  assert.strictEqual(hist.size, 1);
  assert.strictEqual(hist.current().images[0].h, 180);
});

/* Regression (1.5 reviewer blocker): a page with a 2MB image and a
   2MB custom sticker must not deep-clone both dataUrls into every
   one of the 60 snapshots — that was ~240MB of stack JSON and
   ~75-119ms per coalesced typing keystroke. Large dataUrl/content
   strings are interned in a side store (one copy per distinct
   string); stack snapshots hold only small tokens. */
check('interning: 2MB image+sticker, 60 pushes + typing stay small/fast',
  () => {
    const img = 'data:image/png;base64,' + 'A'.repeat(2 * 1024 * 1024);
    const stk = 'data:image/png;base64,' + 'B'.repeat(2 * 1024 * 1024);
    const page = emptyPage();
    page.texts.push({ id: 't1', text: '' });
    page.images.push({ id: 'i1', x: 80, y: 80, w: 320, h: 220, dataUrl: img });
    page.stickers.push({ id: 's1', kind: 'sticker', content: stk,
      x: 10, y: 10, w: 84, h: 84, rotation: 0 });
    const hist = new PH.PageHistory(PH.snapshotPage(page));
    const started = Date.now();
    for (let i = 1; i <= 60; i++) {
      page.texts[0].text = 'x'.repeat(i);
      assert.strictEqual(hist.push(PH.snapshotPage(page)), true);
    }
    // Coalesced typing burst on the same heavy page = one step.
    const sizeBeforeTyping = hist.size;
    for (let i = 1; i <= 50; i++) {
      page.texts[0].text = 'y'.repeat(i);
      hist.push(PH.snapshotPage(page),
        { coalesceKey: 'text-type:t1', now: 1000 + i * 10 });
    }
    const elapsed = Date.now() - started;
    assert.strictEqual(hist.size, sizeBeforeTyping,
      'typing burst coalesced at cap');
    assert(elapsed < 1500,
      '60 pushes + 50 keystrokes took ' + elapsed + 'ms (was ~7s)');
    // Tokenized stack is tiny; the side store holds one copy each.
    const stackJson = JSON.stringify(hist.stack);
    assert(stackJson.length < 100 * 1024,
      'tokenized stack JSON is ' + stackJson.length + ' bytes');
    assert(!stackJson.includes('AAAAAAAA'), 'dataUrl leaked into stack');
    const exported = hist.exportState();
    assert.strictEqual(Object.keys(exported.blobs).length, 2,
      'side store holds exactly the image + sticker');
    assert(JSON.stringify(exported).length <
      img.length + stk.length + 100 * 1024,
      'export carries each large string once, not per snapshot');
    // Exactness: restore, undo/redo and equality see real strings.
    assert.strictEqual(hist.current().images[0].dataUrl, img);
    assert.strictEqual(hist.current().stickers[0].content, stk);
    assert.strictEqual(
      PH.snapshotsEqual(PH.snapshotPage(page), hist.current()), true);
    const changed = PH.snapshotPage(page);
    changed.images[0].dataUrl = img + 'C';
    assert.strictEqual(PH.snapshotsEqual(changed, hist.current()), false);
    let snap = null;
    while (hist.canUndo()) snap = hist.undo();
    assert.strictEqual(snap.images[0].dataUrl, img, 'undo to oldest exact');
    assert.strictEqual(snap.stickers[0].content, stk);
    while (hist.canRedo()) snap = hist.redo();
    assert.strictEqual(snap.texts[0].text, 'y'.repeat(50));
    // No-op push on the heavy page: no step, redo tail preserved.
    hist.undo();
    const atUndo = hist.current();
    PH.applySnapshot(page, atUndo);
    assert.strictEqual(page.images[0].dataUrl, img, 'applySnapshot exact');
    assert.strictEqual(hist.push(PH.snapshotPage(page)), false);
    assert.strictEqual(hist.canRedo(), true);
    hist.redo();
    // A second image with an equal-but-distinct copy of the same
    // dataUrl dedupes to the same single stored copy.
    page.images.push({ id: 'i2', x: 0, y: 0, w: 10, h: 10,
      dataUrl: ['data:image/png;base64,', 'A'.repeat(2 * 1024 * 1024)].join('') });
    hist.push(PH.snapshotPage(page));
    assert.strictEqual(Object.keys(hist.exportState().blobs).length, 2,
      'equal dataUrl copy interned once');
    // Resetting to an empty page prunes the side store.
    hist.reset(emptyPage());
    assert.strictEqual(Object.keys(hist.exportState().blobs).length, 0,
      'unreferenced blobs pruned');
  });

check('interning: export/import round-trip + old plain format', () => {
  const img = 'data:image/png;base64,' + 'C'.repeat(64 * 1024);
  const page = emptyPage();
  page.images.push({ id: 'i1', x: 1, y: 2, w: 3, h: 4, dataUrl: img });
  const hist = new PH.PageHistory(PH.snapshotPage(page));
  page.images[0].x = 99;
  hist.push(PH.snapshotPage(page));
  hist.undo();
  // Through real JSON, as a persisted/recycled history would travel.
  const revived = new PH.PageHistory(emptyPage());
  const exported = JSON.parse(JSON.stringify(hist.exportState()));
  assert.strictEqual(revived.importState(exported), true);
  assert.strictEqual(revived.current().images[0].dataUrl, img);
  assert.strictEqual(revived.current().images[0].x, 1);
  assert.strictEqual(revived.redo().images[0].x, 99);
  assert.strictEqual(revived.redo(), null);
  // A tokenized stack entry restores via applySnapshot + blobs.
  const restored = emptyPage();
  PH.applySnapshot(restored, exported.stack[1], exported.blobs);
  assert.strictEqual(restored.images[0].dataUrl, img);
  assert.strictEqual(restored.images[0].x, 99);
  // Missing blob: import refuses and leaves the history untouched.
  const broken = JSON.parse(JSON.stringify(hist.exportState()));
  broken.blobs = {};
  assert.strictEqual(revived.importState(broken), false);
  assert.strictEqual(revived.current().images[0].dataUrl, img);
  // Old format (plain stack, dataUrl inline in every snapshot)
  // still imports, and dedupes to one stored copy.
  const oldStyle = { index: 1, stack: [
    Object.assign(emptyPage(),
      { images: [{ id: 'i1', x: 1, dataUrl: img }] }),
    Object.assign(emptyPage(),
      { images: [{ id: 'i1', x: 2, dataUrl: img }] }),
  ] };
  const fromOld = new PH.PageHistory(emptyPage());
  assert.strictEqual(fromOld.importState(oldStyle), true);
  assert.strictEqual(fromOld.current().images[0].x, 2);
  assert.strictEqual(fromOld.current().images[0].dataUrl, img);
  assert.strictEqual(fromOld.undo().images[0].x, 1);
  assert.strictEqual(Object.keys(fromOld.exportState().blobs).length, 1);
});

check('shortcut spelling: Cmd/Ctrl+Z, Shift redo, Ctrl+Y', () => {
  const k = PH.undoActionForKey;
  assert.strictEqual(k({ key: 'z', metaKey: true }), 'undo');
  assert.strictEqual(k({ key: 'Z', metaKey: true, shiftKey: true }), 'redo');
  assert.strictEqual(k({ key: 'z', ctrlKey: true }), 'undo');
  assert.strictEqual(k({ key: 'Z', ctrlKey: true, shiftKey: true }), 'redo');
  assert.strictEqual(k({ key: 'y', ctrlKey: true }), 'redo');
  assert.strictEqual(k({ key: 'z' }), null);
  assert.strictEqual(k({ key: 'z', metaKey: true, altKey: true }), null);
  assert.strictEqual(k({ key: 'y', metaKey: true }), null);
  assert.strictEqual(k({ key: 'x', ctrlKey: true }), null);
});

/* ---- DrawEngine onCommit: synchronous, once per finished gesture ---- */
function stubEngine(opts) {
  const ctx = {
    beginPath() {}, moveTo() {}, lineTo() {}, quadraticCurveTo() {},
    stroke() {}, clearRect() {}, setTransform() {}, save() {}, restore() {},
    closePath() {}, ellipse() {}, arc() {}, fill() {}, fillRect() {},
    drawImage() {}, measureText: () => ({ width: 10 }), fillText() {},
  };
  const handlers = {};
  const canvas = {
    style: {}, width: 0, height: 0,
    getContext: () => ctx,
    addEventListener(name, fn) { handlers[name] = fn; },
    setPointerCapture() {},
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 794, height: 1123 }),
  };
  return { engine: new DrawEngine(canvas, opts || {}), handlers };
}
const ev = (x, y) => ({ clientX: x, clientY: y, pressure: 0.5,
  pointerType: 'mouse', button: 0, buttons: 1, timeStamp: 0,
  preventDefault() {} });

check('engine onCommit: pen stroke + shape line + erase', () => {
  const commits = [];
  const { engine, handlers } = stubEngine({
    onCommit: (eng) => commits.push(clone(eng.getStrokes())),
  });
  engine.loadStrokes([]);
  assert.strictEqual(commits.length, 0, 'load is not a commit');
  engine.setTool('pen');
  handlers.pointerdown(ev(100, 100));
  handlers.pointermove(ev(160, 140));
  handlers.pointerup(ev(160, 140));
  assert.strictEqual(commits.length, 1, 'pen stroke commits once, at once');
  assert.strictEqual(commits[0].length, 1);
  engine.setTool('shape-line');
  handlers.pointerdown(ev(50, 300));
  handlers.pointermove(ev(250, 300));
  handlers.pointerup(ev(250, 300));
  assert.strictEqual(commits.length, 2, 'line commits');
  assert.strictEqual(commits[1][1].shape, 'line');
  engine.setTool('eraser');
  handlers.pointerdown(ev(130, 120));
  handlers.pointermove(ev(140, 125));
  handlers.pointerup(ev(140, 125));
  assert.strictEqual(commits.length, 3, 'erase drag commits once');
  // No-op erase over empty paper commits nothing.
  handlers.pointerdown(ev(700, 1000));
  handlers.pointerup(ev(700, 1000));
  assert.strictEqual(commits.length, 3, 'no-op erase pushes nothing');
  // Engine undo/redo do not fire onCommit (host drives unified undo).
  engine.undo(); engine.redo();
  assert.strictEqual(commits.length, 3);
});

check('engine onCommit: addStroke (zoom box) + clear', () => {
  let n = 0;
  const { engine } = stubEngine({ onCommit: () => { n++; } });
  engine.loadStrokes([]);
  engine.addStroke(clone(pen));
  assert.strictEqual(n, 1);
  engine.clear();
  assert.strictEqual(n, 2);
  engine.clear(); // already empty
  assert.strictEqual(n, 2);
});

/* ---- Issue 6: textbox no-scroll + frame only while editing ---- */
check('focusNoScroll: preventScroll + scroller offsets restored', () => {
  const stage = { scrollTop: 1234, scrollLeft: 56 };
  let seenOpts = null;
  const el = { focus(opts) {
    seenOpts = opts;
    stage.scrollTop = 0; stage.scrollLeft = 0; // browser scroll-into-view
  } };
  assert.strictEqual(TB.focusNoScroll(el, [stage]), true);
  assert.deepStrictEqual(seenOpts, { preventScroll: true });
  assert.strictEqual(stage.scrollTop, 1234, 'page did not jump');
  assert.strictEqual(stage.scrollLeft, 56);
  assert.strictEqual(TB.focusNoScroll(null, [stage]), false);
});

check('styles.css: hover no frame, frame/handles only .editing', () => {
  const css = fs.readFileSync(path.join(root, 'renderer', 'styles.css'), 'utf8');
  assert(!/\.text-box:hover/.test(css), 'text box hover rule remains');
  assert(/\.text-box\.selected\.editing \.text-content\{[^}]*box-shadow/.test(css),
    'editing frame rule missing');
  assert(!/\.text-box\.selected \.text-content/.test(css),
    'merely-selected frame rule remains');
  assert(/\.text-box\.selected\.editing \.text-drag/.test(css));
  assert(/\.text-box\.selected\.editing \.box-del/.test(css));
});

check('app.js wiring: unified undo + no-scroll text editing', () => {
  const app = fs.readFileSync(path.join(root, 'renderer', 'app.js'), 'utf8');
  const html = fs.readFileSync(path.join(root, 'renderer', 'index.html'), 'utf8');
  assert(html.includes('page-history.js'), 'page-history.js not loaded');
  assert(html.indexOf('page-history.js') < html.indexOf('app.js'));
  // Every object type commits to unified history.
  const commits = (app.match(/commitPageHistory\(/g) || []).length;
  assert(commits >= 25, 'expected >=25 commit sites, got ' + commits);
  assert(app.includes("coalesceKey: 'text-type:' + t.id"));
  assert(app.includes("coalesceKey: 'code-type:' + c.id"));
  assert(app.includes('onCommit: engineCommit'));
  assert(app.includes("pageUndoRedo('undo')"));
  assert(!app.includes('activeEngine().undo()'), 'engine-only undo remains');
  assert(!app.includes('historyByPageId'), 'old engine-history recycle remains');
  // Text click edit: editing flag, scroll capture/restore, blur hides.
  assert(app.includes('state.textEditing = true'));
  assert(app.includes('clickScroll'));
  assert(app.includes('focusEditorNoScroll(content)'));
  // New-box focus goes through insertTextBoxAt (1.7) with the same
  // no-scroll focus on the box content.
  assert(app.includes('function insertTextBoxAt'));
  assert(app.includes('if (content) focusEditorNoScroll(content);'));
  assert(!/content\.focus\(\)|box\.focus\(\)/.test(app),
    'plain text-box .focus() (scrolls page) remains');
  // Format bar gated on editing, not mere selection.
  assert(app.includes('const editing = !!sel && state.textEditing;'));
});

console.log('\n' + passed + '/' + (passed + failed) + ' checks passed');
process.exit(failed ? 1 : 0);
