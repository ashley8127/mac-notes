#!/usr/bin/env node
/* CozyInk 1.5 Issue 8 headless tests — plain Node, no deps.
 * Usage: node tools/test-mindmap-board.js
 * Mind map board (ex-whiteboard): node create/edit/move/delete,
 * branch connect (dup/self/missing rejected, follows nodes),
 * pan/zoom-to-cursor transforms, ink untouched, persistence via
 * the real Organizer whiteboard.json, and — critically — legacy
 * whiteboard data (strokes/texts/images/camera/unknown fields)
 * preserved verbatim through load + save. Plus static UI wiring. */
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const root = path.join(__dirname, '..');
const MM = require(path.join(root, 'renderer', 'mindmap-board.js'));
const org = require(path.join(root, 'main', 'organizer.js'));

let passed = 0, failed = 0;
function check(name, fn) {
  try { fn(); passed++; console.log('PASS ' + name); }
  catch (e) { failed++; console.log('FAIL ' + name + ' — ' + e.message); }
}
const clone = (v) => JSON.parse(JSON.stringify(v));

const legacy = {
  strokes: [{ tool: 'pen', color: '#111', size: 3,
    points: [{ x: 1, y: 2, p: 0.5 }, { x: 40, y: 60, p: 0.7 }] }],
  texts: [{ id: 't1', x: 5, y: 5, text: 'old note', color: '#222', fontSize: 24 }],
  images: [{ id: 'i1', x: 9, y: 9, w: 320, h: 220, dataUrl: 'data:image/png;base64,AA==' }],
  camera: { x: -120, y: 45, zoom: 1.6 },
  someFutureField: { keep: true },
};

check('legacy whiteboard migrates: ink/texts/images/camera/unknown kept, nodes+edges empty', () => {
  const b = MM.normalizeBoard(clone(legacy));
  assert.deepStrictEqual(b.strokes, legacy.strokes);
  assert.deepStrictEqual(b.texts, legacy.texts);
  assert.deepStrictEqual(b.images, legacy.images);
  assert.deepStrictEqual(b.camera, legacy.camera);
  assert.deepStrictEqual(b.someFutureField, { keep: true });
  assert.deepStrictEqual(b.nodes, []);
  assert.deepStrictEqual(b.edges, []);
});

check('malformed nodes/edges filtered, good ones kept', () => {
  const b = MM.normalizeBoard({
    nodes: [{ id: 'a', x: 0, y: 0, text: 'A' }, { x: 1 }, null, 'junk',
      { id: 'b', x: 'x', y: 10, text: 42 }],
    edges: [{ id: 'e1', from: 'a', to: 'b' }, { from: 'a', to: 'ghost' },
      { from: 'a', to: 'a' }, { from: 'b', to: 'a' }],
  });
  assert.strictEqual(b.nodes.length, 2);
  assert.strictEqual(b.nodes[1].x, 0);
  assert.strictEqual(b.nodes[1].text, '42');
  assert.deepStrictEqual(b.edges.map((e) => e.id), ['e1']);
});

check('node create centred, edit grows around centre, move, hit + handle test', () => {
  const b = MM.normalizeBoard({});
  const n = MM.addNode(b, MM.createNode(400, 300, 'Central idea', '#C65D7B', 'n1'));
  assert.strictEqual(n.x + n.w / 2, 400);
  assert.strictEqual(n.y + n.h / 2, 300);
  assert.strictEqual(MM.nodeAt(b, 400, 300), n);
  assert.strictEqual(MM.nodeAt(b, 0, 0), null);
  const h = MM.handleAt(b, n.x + n.w, 300, 13);
  assert(h && h.node === n && h.side === 'right', 'right handle not hit');
  const oldH = n.h;
  MM.setNodeText(b, 'n1', 'A much longer idea that wraps over several lines of the box');
  assert(n.h > oldH, 'node did not grow for longer text');
  assert.strictEqual(n.y + n.h / 2, 300, 'centre drifted on edit');
  MM.moveNode(b, 'n1', 1000, -500);
  assert.strictEqual(MM.nodeAt(b, 1000 + n.w / 2, -500 + n.h / 2), n);
});

check('connect: branch added once; self/duplicate/missing rejected without change', () => {
  const b = MM.normalizeBoard({});
  MM.addNode(b, MM.createNode(0, 0, 'A', null, 'a'));
  MM.addNode(b, MM.createNode(400, 0, 'B', null, 'b'));
  const e = MM.connect(b, 'a', 'b');
  assert(e && b.edges.length === 1);
  assert.strictEqual(MM.connect(b, 'b', 'a'), null, 'reverse duplicate accepted');
  assert.strictEqual(MM.connect(b, 'a', 'a'), null, 'self-loop accepted');
  assert.strictEqual(MM.connect(b, 'a', 'ghost'), null, 'missing endpoint accepted');
  assert.strictEqual(b.edges.length, 1);
});

check('branch curve endpoints follow nodes when dragged; edgeAt finds it', () => {
  const b = MM.normalizeBoard({});
  const a = MM.addNode(b, MM.createNode(0, 0, 'A', null, 'a'));
  const c = MM.addNode(b, MM.createNode(500, 200, 'B', null, 'b'));
  MM.connect(b, 'a', 'b');
  let curve = MM.edgeCurve(a, c);
  assert.strictEqual(curve.p0.x, a.x + a.w);
  assert.strictEqual(curve.p3.x, c.x);
  const mid = MM.curvePoint(curve, 0.5);
  assert(MM.edgeAt(b, mid.x, mid.y, 9), 'edge not hit at its midpoint');
  MM.moveNode(b, 'b', -900, -700); // drag B to the other side of A
  curve = MM.edgeCurve(a, c);
  assert.strictEqual(curve.p0.x, a.x, 'curve did not flip to left side');
  assert.strictEqual(curve.p3.x, c.x + c.w);
  assert.strictEqual(curve.p3.y, c.y + c.h / 2);
});

check('delete node cascades its branches; delete edge alone works', () => {
  const b = MM.normalizeBoard({});
  ['a', 'b', 'c'].forEach((id, i) =>
    MM.addNode(b, MM.createNode(i * 400, 0, id, null, id)));
  MM.connect(b, 'a', 'b'); MM.connect(b, 'b', 'c');
  assert.strictEqual(MM.deleteNode(b, 'b'), true);
  assert.deepStrictEqual(b.edges, [], 'dangling edges left behind');
  assert.strictEqual(MM.deleteNode(b, 'b'), false);
  const e = MM.connect(b, 'a', 'c');
  assert.strictEqual(MM.deleteEdge(b, e.id), true);
  assert.deepStrictEqual(b.edges, []);
});

check('pan/zoom transforms: round-trip, zoom-to-cursor invariant, clamps', () => {
  let cam = { x: 30, y: -20, zoom: 1.5 };
  const w = MM.screenToWorld(cam, 640, 480);
  const s = MM.worldToScreen(cam, w.x, w.y);
  assert(Math.abs(s.x - 640) < 1e-9 && Math.abs(s.y - 480) < 1e-9);
  const zoomed = MM.zoomAt(cam, 640, 480, 1.1);
  const w2 = MM.screenToWorld(zoomed, 640, 480);
  assert(Math.abs(w2.x - w.x) < 1e-9 && Math.abs(w2.y - w.y) < 1e-9,
    'world point under cursor moved while zooming');
  assert.strictEqual(MM.zoomAt(cam, 0, 0, 100).zoom, MM.ZOOM_MAX);
  assert.strictEqual(MM.zoomAt(cam, 0, 0, 0.0001).zoom, MM.ZOOM_MIN);
  cam = MM.panBy(cam, -5000, 8000); // unbounded pan
  assert.strictEqual(cam.x, -4970);
  assert.strictEqual(cam.y, 7980);
});

check('organizer persistence: legacy board + new nodes/edges save/load round-trip', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cozyink-mm-'));
  try {
    // Pre-1.5 file on disk, exactly as the old whiteboard wrote it.
    fs.writeFileSync(path.join(dir, 'whiteboard.json'), JSON.stringify(legacy));
    const loaded = MM.normalizeBoard(org.getWhiteboard(dir));
    assert.deepStrictEqual(loaded.strokes, legacy.strokes, 'legacy ink lost on load');
    // User adds ideas + a branch and draws more ink, then saves.
    MM.addNode(loaded, MM.createNode(200, 200, 'Idea one', '#C65D7B', 'n1'));
    MM.addNode(loaded, MM.createNode(600, 320, 'Idea two', '#1971C2', 'n2'));
    MM.connect(loaded, 'n1', 'n2', 'e1');
    loaded.strokes.push({ tool: 'pen', color: '#333', size: 2,
      points: [{ x: 7, y: 8, p: 0.5 }] });
    org.saveWhiteboard(dir, loaded);
    const again = MM.normalizeBoard(org.getWhiteboard(dir));
    assert.strictEqual(again.nodes.length, 2);
    assert.deepStrictEqual(again.edges, [{ id: 'e1', from: 'n1', to: 'n2' }]);
    assert.strictEqual(again.nodes[0].text, 'Idea one');
    assert.strictEqual(again.strokes.length, 2, 'old + new ink not both kept');
    assert.deepStrictEqual(again.texts, legacy.texts);
    assert.deepStrictEqual(again.images, legacy.images);
    assert.deepStrictEqual(again.camera, legacy.camera);
    assert.deepStrictEqual(again.someFutureField, { keep: true });
    // A save from a build that knows nothing of nodes must not be
    // required for safety, but dangling edges are pruned in main too:
    const pruned = org.saveWhiteboard(dir, { ...again,
      edges: [{ id: 'bad', from: 'n1', to: 'ghost' }] });
    assert.deepStrictEqual(pruned.edges, []);
    assert.strictEqual(pruned.nodes.length, 2, 'pruning edges dropped nodes');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

check('UI wiring: label, tools, dblclick/add/delete/connect, script loaded', () => {
  const html = fs.readFileSync(path.join(root, 'renderer', 'index.html'), 'utf8');
  const app = fs.readFileSync(path.join(root, 'renderer', 'app.js'), 'utf8');
  const pixel = fs.readFileSync(path.join(root, 'renderer', 'pixel-home.js'), 'utf8');
  assert(html.includes('Mind map board'), 'header label missing');
  assert(!/> Whiteboard</.test(html), 'old Whiteboard header still present');
  assert(html.includes('data-wb-tool="select"'), 'Select tool missing');
  assert(html.includes('id="btn-wb-add-node"'), 'Add idea button missing');
  assert(html.includes('id="btn-wb-delete-node"'), 'Delete idea button missing');
  assert(html.includes('<script src="mindmap-board.js"></script>'), 'module not loaded');
  assert(html.indexOf('mindmap-board.js') < html.indexOf('app.js'),
    'mindmap-board.js must load before app.js');
  assert(pixel.includes("tip: 'Mind map board'"), 'room tooltip not renamed');
  for (const needle of ["addEventListener('dblclick'", 'wbAddNodeAt',
      'MM.handleAt', 'MM.connect(', 'MM.deleteNode', 'wbDeleteSelected',
      'MM.normalizeBoard(d)', 'nodes: wb.data.nodes, edges: wb.data.edges']) {
    assert(app.includes(needle), 'app.js wiring missing: ' + needle);
  }
});

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
