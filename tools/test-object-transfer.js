#!/usr/bin/env node
/* CozyInk 1.7 Issues 5-6 headless tests — plain Node, no deps.
 * Usage: node tools/test-object-transfer.js
 *
 * Issue 5: floating insert bar at the current view, Finder
 * drag-drop at the drop point, Cmd+V image paste at the visible
 * page/position, aspect ratio locked / fitted when huge.
 * Issue 6: drag image/text/code/sticker across pages with edge
 * autoscroll, Cmd+X cut + Cmd+V paste onto the current page,
 * undo/redo covering move/cut/paste on BOTH pages, persistence.
 *
 * The pure maths (renderer/object-transfer.js), the transaction
 * tags (renderer/page-history.js) and the image sizing
 * (renderer/ink-reading.js) are driven directly; app.js / index /
 * CSS wiring is asserted statically, like the other tool tests.
 */
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const OT = require(path.join(root, 'renderer', 'object-transfer.js'));
const PH = require(path.join(root, 'renderer', 'page-history.js'));
const Ink = require(path.join(root, 'renderer', 'ink-reading.js'));

let passed = 0, failed = 0;
function check(name, fn) {
  try { fn(); passed++; console.log('PASS ' + name); }
  catch (e) { failed++; console.log('FAIL ' + name + ' — ' + e.message); }
}
const clone = (v) => JSON.parse(JSON.stringify(v));
function emptyPage(id) {
  return { id, strokes: [], texts: [], codeBoxes: [], images: [],
    stickers: [] };
}
const HEIGHTS = [1123, 1123, 420]; // third page: short PDF page

/* ---- placement: insert / paste / drop aim ---- */

check('placement: centred on the visible/drop point, clamped on page', () => {
  const img = { id: 'i1', x: 0, y: 0, w: 200, h: 100 };
  let at = OT.centeredPlacement('image', img, 397, 700, 794, 1123);
  assert.deepStrictEqual(at, { x: 297, y: 650 });
  // Drop near the bottom-right corner: fully inside, not clipped.
  at = OT.centeredPlacement('image', img, 790, 1120, 794, 1123);
  assert.deepStrictEqual(at, { x: 594, y: 1023 });
  // Drop above/left of the page clamps to the corner.
  at = OT.centeredPlacement('image', img, -50, -50, 794, 1123);
  assert.deepStrictEqual(at, { x: 0, y: 0 });
  const text = { id: 't1', x: 0, y: 0, w: 300, text: 'hi', fontSize: 17 };
  at = OT.centeredPlacement('text', text, 397, 1123, 794, 1123);
  assert.strictEqual(at.x, 247);
  assert.ok(at.y < 1123 && at.y > 1000, 'text clamped above bottom: ' + at.y);
});

check('placement: huge image keeps aspect, fitted to page (insert/paste/drop)', () => {
  const size = Ink.insertedImageSize(4000, 2000, 794, 1123);
  assert.ok(Math.abs(size.w / size.h - 2) < 0.02,
    'aspect locked: ' + JSON.stringify(size));
  assert.ok(size.w <= 794 && size.h <= 1123, 'fits page');
  const tall = Ink.insertedImageSize(1000, 5000, 794, 1123);
  assert.ok(Math.abs(tall.w / tall.h - 0.2) < 0.01, 'tall aspect locked');
  assert.ok(tall.h <= 1123, 'tall fits page height');
  // An object larger than a short target page scales down, never squeezed.
  const img = { id: 'i2', x: 0, y: 0, w: 600, h: 600 };
  const at = OT.centeredPlacement('image', img, 397, 210, 794, 420);
  assert.strictEqual(img.w, 420);
  assert.strictEqual(img.h, 420);
  assert.deepStrictEqual(at, { x: 187, y: 0 });
  const sticker = { id: 's1', x: 0, y: 0, w: 900, h: 300 };
  OT.centeredPlacement('sticker', sticker, 397, 210, 794, 420);
  assert.ok(Math.abs(sticker.w / sticker.h - 3) < 0.02, 'sticker aspect');
  assert.ok(sticker.w <= 794 && sticker.h <= 420, 'sticker fits');
});

/* ---- drag move across pages (all kinds) ---- */

check('move: image/text/code/sticker cross pages, identity + id kept', () => {
  const pages = [emptyPage('p1'), emptyPage('p2'), emptyPage('p3')];
  const objs = {
    text: { id: 't1', x: 60, y: 60, w: 300, text: 'hello', fontSize: 17 },
    code: { id: 'c1', x: 60, y: 200, w: 440, code: 'print(1)',
      language: 'python', fontSize: 13 },
    image: { id: 'i1', x: 80, y: 80, w: 320, h: 200, src: 'assets/a.png' },
    sticker: { id: 's1', kind: 'sticker', content: '🌸', x: 100, y: 100,
      w: 84, h: 84, rotation: 12 },
  };
  Object.entries(objs).forEach(([kind, obj]) =>
    OT.listOf(pages[0], kind).push(obj));
  Object.entries(objs).forEach(([kind, obj]) => {
    const res = OT.moveObject(pages, 0, 1, kind, obj.id, 120, 900,
      794, HEIGHTS);
    assert.ok(res && res.changed, kind + ' moved');
    assert.strictEqual(res.object, obj, kind + ' identity preserved');
    assert.strictEqual(OT.findObject(pages[0], kind, obj.id), null,
      kind + ' gone from source');
    assert.strictEqual(OT.findObject(pages[1], kind, obj.id), obj,
      kind + ' on target');
    assert.strictEqual(obj.x, 120, kind + ' drop x');
    assert.ok(obj.y <= 1123, kind + ' drop y on page');
  });
  // Persisted shape: both pages JSON round-trip with the move intact.
  const saved = clone(pages);
  assert.strictEqual(saved[0].texts.length, 0);
  assert.strictEqual(saved[1].texts[0].text, 'hello');
  assert.strictEqual(saved[1].codeBoxes[0].code, 'print(1)');
  assert.strictEqual(saved[1].images[0].src, 'assets/a.png');
  assert.strictEqual(saved[1].stickers[0].rotation, 12);
});

check('move: drop clamps onto short page; same-page + missing handled', () => {
  const pages = [emptyPage('p1'), emptyPage('p2'), emptyPage('p3')];
  const img = { id: 'i1', x: 10, y: 10, w: 200, h: 100 };
  pages[0].images.push(img);
  // Dragged to the very bottom of the short page: clamped inside.
  let res = OT.moveObject(pages, 0, 2, 'image', 'i1', 700, 9999, 794, HEIGHTS);
  assert.ok(res.changed);
  assert.deepStrictEqual({ x: img.x, y: img.y }, { x: 594, y: 320 });
  // Same-page reposition, and a no-op drop reports unchanged.
  res = OT.moveObject(pages, 2, 2, 'image', 'i1', 100, 100, 794, HEIGHTS);
  assert.ok(res.changed && img.x === 100 && img.y === 100);
  res = OT.moveObject(pages, 2, 2, 'image', 'i1', 100, 100, 794, HEIGHTS);
  assert.strictEqual(res.changed, false, 'no-op drag pushes no undo step');
  assert.strictEqual(
    OT.moveObject(pages, 0, 1, 'image', 'missing', 0, 0, 794, HEIGHTS), null);
  assert.strictEqual(
    OT.moveObject(pages, 0, 9, 'image', 'i1', 0, 0, 794, HEIGHTS), null);
});

check('autoscroll: still in the middle, ramps at both viewport edges', () => {
  const top = 100, bottom = 900;
  assert.strictEqual(OT.autoscrollVelocity(500, top, bottom), 0);
  assert.strictEqual(OT.autoscrollVelocity(top + 72, top, bottom), 0);
  const nearTop = OT.autoscrollVelocity(top + 40, top, bottom);
  const atTop = OT.autoscrollVelocity(top, top, bottom);
  const pastTop = OT.autoscrollVelocity(top - 40, top, bottom);
  assert.ok(nearTop < 0 && atTop < nearTop && pastTop <= atTop,
    'upward ramp: ' + [nearTop, atTop, pastTop]);
  const nearBottom = OT.autoscrollVelocity(bottom - 40, top, bottom);
  const atBottom = OT.autoscrollVelocity(bottom, top, bottom);
  assert.ok(nearBottom > 0 && atBottom > nearBottom,
    'downward ramp: ' + [nearBottom, atBottom]);
  assert.ok(Math.abs(pastTop) <= 30, 'speed bounded');
  assert.strictEqual(OT.autoscrollVelocityX(500, 0, 1000), 0);
  assert.ok(OT.autoscrollVelocityX(990, 0, 1000) > 0);
  assert.ok(OT.autoscrollVelocityX(10, 0, 1000) < 0);
});

/* ---- cut / copy / paste ---- */

check('clipboard: cut keeps id on first paste, copies get fresh ids', () => {
  const pages = [emptyPage('p1'), emptyPage('p2')];
  const text = { id: 't1', x: 60, y: 60, w: 300, text: 'move me',
    fontSize: 17, color: '#E03131' };
  pages[0].texts.push(text);
  const cut = OT.clipboardSnapshot('text', text, 'cut',
    { idx: 0, pageId: 'p1' });
  OT.removeObject(pages[0], 'text', 't1');
  // Later edits to the source object cannot change what pastes.
  text.text = 'edited after cut';
  const pasted = OT.pasteSnapshot(pages[1], cut, 397, 500,
    'fresh-1', 794, 1123);
  assert.strictEqual(pasted.id, 't1', 'cut paste keeps the object id');
  assert.strictEqual(pasted.text, 'move me', 'snapshot isolated');
  assert.strictEqual(pasted.x, 247, 'centred on the visible point');
  cut.pasteCount = 1;
  const again = OT.pasteSnapshot(pages[1], cut, 415, 518,
    'fresh-2', 794, 1123);
  assert.strictEqual(again.id, 'fresh-2', 'repeat paste is a copy');
  assert.strictEqual(pages[1].texts.length, 2);
  const copy = OT.clipboardSnapshot('image',
    { id: 'i1', x: 0, y: 0, w: 100, h: 50, dataUrl: 'data:image/png;base64,x' },
    'copy', { idx: 0, pageId: 'p1' });
  const imgCopy = OT.pasteSnapshot(pages[1], copy, 397, 200,
    'fresh-3', 794, 1123);
  assert.strictEqual(imgCopy.id, 'fresh-3', 'copy paste gets a fresh id');
});

/* ---- undo/redo across both pages (transaction meta) ---- */

function seededHistories(pages) {
  return pages.map((pg) => new PH.PageHistory(PH.snapshotPage(pg)));
}
function commitBoth(histories, pages, meta) {
  histories.forEach((hist, i) =>
    hist.push(PH.snapshotPage(pages[i]), { meta }));
}

check('undo/redo: drag-move restores BOTH pages from either side', () => {
  const pages = [emptyPage('p1'), emptyPage('p2')];
  pages[0].images.push({ id: 'i1', x: 80, y: 80, w: 200, h: 100 });
  const histories = seededHistories(pages);
  const meta = { txId: 'tx-move', phase: 'move', kind: 'image',
    objectId: 'i1', pageIds: ['p1', 'p2'],
    fromPageId: 'p1', toPageId: 'p2' };
  OT.moveObject(pages, 0, 1, 'image', 'i1', 300, 900, 794, HEIGHTS);
  commitBoth(histories, pages, meta);
  assert.strictEqual(histories[0].currentMeta().txId, 'tx-move');
  assert.strictEqual(histories[1].currentMeta().txId, 'tx-move');
  // Undo (as app.js does: both histories, both pages restored).
  histories.forEach((hist, i) =>
    PH.applySnapshot(pages[i], hist.undo()));
  assert.strictEqual(pages[0].images.length, 1, 'back on source');
  assert.deepStrictEqual(
    { x: pages[0].images[0].x, y: pages[0].images[0].y },
    { x: 80, y: 80 }, 'original position restored');
  assert.strictEqual(pages[1].images.length, 0, 'gone from target');
  assert.strictEqual(histories[0].nextMeta().txId, 'tx-move');
  assert.strictEqual(histories[1].nextMeta().txId, 'tx-move');
  histories.forEach((hist, i) =>
    PH.applySnapshot(pages[i], hist.redo()));
  assert.strictEqual(pages[0].images.length, 0);
  assert.strictEqual(pages[1].images.length, 1, 'redo re-moves');
  assert.strictEqual(pages[1].images[0].y, 900);
});

check('undo/redo: cut+paste links into one transaction', () => {
  const pages = [emptyPage('p1'), emptyPage('p2')];
  const code = { id: 'c1', x: 60, y: 60, w: 440, code: 'x = 1',
    language: 'python', fontSize: 13 };
  pages[0].codeBoxes.push(code);
  const histories = seededHistories(pages);
  // Cut on page 1 (tagged, single-page for now).
  const cutMeta = { txId: 'tx-cut', phase: 'cut', kind: 'code',
    objectId: 'c1', pageIds: ['p1'], fromPageId: 'p1', toPageId: 'p1' };
  const clip = OT.clipboardSnapshot('code', code, 'cut',
    { idx: 0, pageId: 'p1' });
  OT.removeObject(pages[0], 'code', 'c1');
  histories[0].push(PH.snapshotPage(pages[0]), { meta: cutMeta });
  // Paste on page 2: link both histories under the cut transaction.
  const pasteMeta = Object.assign({}, cutMeta, { phase: 'cut-paste',
    pageIds: ['p1', 'p2'], toPageId: 'p2' });
  OT.pasteSnapshot(pages[1], clip, 397, 400, 'fresh', 794, 1123);
  histories[1].push(PH.snapshotPage(pages[1]), { meta: pasteMeta });
  histories[0].setCurrentMeta(pasteMeta);
  assert.strictEqual(histories[0].currentMeta().phase, 'cut-paste');
  assert.strictEqual(histories[1].currentMeta().txId, 'tx-cut');
  histories.forEach((hist, i) =>
    PH.applySnapshot(pages[i], hist.undo()));
  assert.strictEqual(pages[0].codeBoxes.length, 1, 'undo restores source');
  assert.strictEqual(pages[0].codeBoxes[0].code, 'x = 1');
  assert.strictEqual(pages[1].codeBoxes.length, 0, 'undo clears target');
  histories.forEach((hist, i) =>
    PH.applySnapshot(pages[i], hist.redo()));
  assert.strictEqual(pages[0].codeBoxes.length, 0);
  assert.strictEqual(pages[1].codeBoxes.length, 1, 'redo re-pastes');
  assert.strictEqual(pages[1].codeBoxes[0].id, 'c1');
});

check('undo guard: a newer edit on the other page breaks alignment', () => {
  const pages = [emptyPage('p1'), emptyPage('p2')];
  pages[0].stickers.push({ id: 's1', kind: 'sticker', content: '🌸',
    x: 10, y: 10, w: 84, h: 84 });
  const histories = seededHistories(pages);
  const meta = { txId: 'tx-1', phase: 'move', kind: 'sticker',
    objectId: 's1', pageIds: ['p1', 'p2'],
    fromPageId: 'p1', toPageId: 'p2' };
  OT.moveObject(pages, 0, 1, 'sticker', 's1', 200, 200, 794, HEIGHTS);
  commitBoth(histories, pages, meta);
  // A newer, unrelated edit lands on page 2.
  pages[1].texts.push({ id: 't9', x: 0, y: 0, w: 200, text: 'newer' });
  histories[1].push(PH.snapshotPage(pages[1]));
  const aligned = histories.every((hist) => {
    const m = hist.currentMeta();
    return m && m.txId === 'tx-1';
  });
  assert.strictEqual(aligned, false,
    'app.js must ask for the newer edit to be undone first');
  // Undoing the newer edit realigns the pair.
  PH.applySnapshot(pages[1], histories[1].undo());
  assert.ok(histories.every((hist) =>
    hist.currentMeta() && hist.currentMeta().txId === 'tx-1'));
});

check('page-history meta: export/import, amend and cap keep alignment', () => {
  const page = emptyPage('p1');
  const hist = new PH.PageHistory(PH.snapshotPage(page), 3);
  page.images.push({ id: 'i1', x: 0, y: 0, w: 10, h: 10 });
  hist.push(PH.snapshotPage(page), { meta: { txId: 'a' } });
  page.images[0].x = 5;
  hist.amendCurrent(PH.snapshotPage(page)); // auto-fix, not a step
  assert.strictEqual(hist.currentMeta().txId, 'a', 'amend keeps the tag');
  assert.strictEqual(hist.size, 2);
  const restored = new PH.PageHistory(PH.snapshotPage(emptyPage('p1')), 3);
  assert.strictEqual(restored.importState(hist.exportState()), true);
  assert.strictEqual(restored.currentMeta().txId, 'a',
    'meta survives export/import');
  // Old-format import (no metas) still works and reads as untagged.
  const legacy = new PH.PageHistory(PH.snapshotPage(emptyPage('p1')));
  assert.strictEqual(legacy.importState(
    { stack: [PH.snapshotPage(page)], index: 0 }), true);
  assert.strictEqual(legacy.currentMeta(), null);
  // Cap shifts drop metas with their snapshots.
  for (let i = 0; i < 5; i++) {
    page.images[0].x = 10 + i;
    hist.push(PH.snapshotPage(page), { meta: { txId: 'tx-' + i } });
  }
  assert.strictEqual(hist.size, 3);
  assert.strictEqual(hist.currentMeta().txId, 'tx-4');
  hist.undo();
  assert.strictEqual(hist.currentMeta().txId, 'tx-3');
  assert.strictEqual(hist.nextMeta().txId, 'tx-4');
});

/* ---- wiring (static, like the other tool tests) ---- */

check('wiring: floating bar, drop/paste targets, drag, cut/paste', () => {
  const html = fs.readFileSync(path.join(root, 'renderer', 'index.html'), 'utf8');
  const app = fs.readFileSync(path.join(root, 'renderer', 'app.js'), 'utf8');
  const css = fs.readFileSync(path.join(root, 'renderer', 'styles.css'), 'utf8');
  for (const needle of ['id="floating-insert"', 'id="float-insert-text"',
      'id="float-insert-code"', 'id="float-insert-image"',
      'id="float-insert-sticker"', 'Insert at the current view',
      'object-transfer.js']) {
    assert.ok(html.includes(needle), 'index.html missing: ' + needle);
  }
  assert.ok(html.indexOf('src="object-transfer.js"') < html.indexOf('src="app.js"'),
    'object-transfer.js must load before app.js');
  for (const needle of [
      'syncFloatingInsertBar', 'wireFloatingInsert',
      'visibleInsertTarget', 'targetFromClientPoint',
      'insertTextBoxAt(visibleInsertTarget())',
      'insertCodeBoxAt(visibleInsertTarget())',
      'stickerModal(visibleInsertTarget())',
      'insertPastedImage(blob, visibleInsertTarget())',
      'targetFromClientPoint(e.clientX, e.clientY)',
      'Image inserted at the drop point',
      'startObjectDrag', 'autoscrollVelocity',
      'object-drag-ghost', 'object-drop-target',
      'copyOrCutSelectedObject', 'pasteObjectClipboard',
      'CozyInk object:', 'markerClaimed',
      'commitCrossPageHistory', 'crossPageMeta',
      'focusInEditableText(e)',
      "startObjectDrag(e, 'text'", "startObjectDrag(e, 'code'",
      "kind, slot, 'image'", "kind, slot, 'sticker'"]) {
    // The makeDraggable kind arguments are positional, not `kind,`.
    const found = app.includes(needle) ||
      app.includes(needle.replace('kind, slot', 'page, slot'));
    assert.ok(found, 'app.js missing: ' + needle);
  }
  for (const needle of ['.floating-insert{position:absolute',
      '.object-drag-ghost', '.object-drop-target',
      '.img-box.selected', '.sticker-box.selected']) {
    assert.ok(css.includes(needle), 'styles.css missing: ' + needle);
  }
  return 'floating insert + visible/drop targets + cross-page drag + ' +
    'cut/paste + linked undo wired';
});

console.log('\n' + passed + '/' + (passed + failed) + ' checks passed' +
  (failed ? ' — ' + failed + ' FAILED' : ''));
if (failed) process.exitCode = 1;
