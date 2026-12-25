/* CozyInk 1.5 Issue 8 — Mind map board (the old whiteboard, repurposed).
 * Pure model helpers (no DOM) so the QA harness / Node tests can
 * require() this file. The board keeps living in whiteboard.json via
 * the existing Organizer IPC: legacy strokes/texts/images/camera are
 * carried through untouched (old ink stays ink on the board), and
 * idea nodes + branch edges ride alongside as {nodes, edges}.
 *   node: {id, x, y, w, h, text, color}   (x,y = top-left, world units)
 *   edge: {id, from, to}                  (node ids, undirected branch)
 */
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.MindMapBoard = api;
})(typeof window !== 'undefined' ? window : null, function () {
  'use strict';

  const NODE_W = 190;
  const NODE_MIN_H = 56;
  const HANDLE_R = 9;          // world units; hit test scales by zoom in app
  const ZOOM_MIN = 0.15;
  const ZOOM_MAX = 4;

  function num(v, fallback) {
    const n = Number(v);
    return isFinite(n) ? n : fallback;
  }
  function clampZoom(z) {
    return Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, num(z, 1) || 1));
  }

  /* Wrap estimate for node height: ~24 chars/line at NODE_W, explicit
     newlines honoured. Canvas drawing wraps for real; this only sizes
     the box so text is not clipped. */
  function nodeHeight(text) {
    let lines = 0;
    String(text || '').split('\n').forEach((part) => {
      lines += Math.max(1, Math.ceil(part.length / 24));
    });
    return Math.max(NODE_MIN_H, 30 + lines * 21);
  }

  function normalizeNode(raw) {
    if (!raw || typeof raw !== 'object' || !raw.id) return null;
    const text = String(raw.text == null ? '' : raw.text);
    return {
      id: String(raw.id),
      x: num(raw.x, 0), y: num(raw.y, 0),
      w: Math.max(90, num(raw.w, NODE_W)),
      h: Math.max(NODE_MIN_H, num(raw.h, nodeHeight(text))),
      text,
      color: typeof raw.color === 'string' && raw.color ? raw.color : '#C65D7B',
    };
  }

  function normalizeCamera(camera) {
    const c = camera && typeof camera === 'object' ? camera : {};
    return { x: num(c.x, 0), y: num(c.y, 0), zoom: clampZoom(c.zoom) };
  }

  /* Migration entry point. Anything already on the old whiteboard —
     strokes, texts, images, camera, plus any unknown top-level fields
     a future/older build stored — is preserved verbatim; only the
     new nodes/edges are validated (malformed nodes dropped, edges
     pointing at missing nodes / self-loops / duplicates dropped).
     Nothing the user drew is deleted by upgrading. */
  function normalizeBoard(raw) {
    const src = raw && typeof raw === 'object' ? raw : {};
    const nodes = (Array.isArray(src.nodes) ? src.nodes : [])
      .map(normalizeNode).filter(Boolean);
    const ids = new Set(nodes.map((n) => n.id));
    const seen = new Set();
    const edges = [];
    (Array.isArray(src.edges) ? src.edges : []).forEach((e) => {
      if (!e || !ids.has(String(e.from)) || !ids.has(String(e.to))) return;
      const from = String(e.from), to = String(e.to);
      if (from === to) return;
      const key = [from, to].sort().join('|');
      if (seen.has(key)) return;
      seen.add(key);
      edges.push({ id: e.id ? String(e.id) : 'edge-' + key, from, to });
    });
    return Object.assign({}, src, {
      strokes: Array.isArray(src.strokes) ? src.strokes : [],
      texts: Array.isArray(src.texts) ? src.texts : [],
      images: Array.isArray(src.images) ? src.images : [],
      nodes, edges,
      camera: normalizeCamera(src.camera),
    });
  }

  let seq = 0;
  function makeId(prefix) {
    seq++;
    return prefix + '-' + Date.now().toString(36) + '-' + seq.toString(36) +
      '-' + Math.floor(Math.random() * 1e6).toString(36);
  }

  /* Create a node centred on (cx, cy) in world units. */
  function createNode(cx, cy, text, color, id) {
    const t = String(text == null ? 'New idea' : text);
    const h = nodeHeight(t);
    return {
      id: id || makeId('node'),
      x: num(cx, 0) - NODE_W / 2, y: num(cy, 0) - h / 2,
      w: NODE_W, h, text: t,
      color: color || '#C65D7B',
    };
  }

  function addNode(board, node) {
    board.nodes.push(node);
    return node;
  }
  function findNode(board, id) {
    return board.nodes.find((n) => n.id === id) || null;
  }
  function moveNode(board, id, x, y) {
    const n = findNode(board, id);
    if (!n) return null;
    n.x = num(x, n.x); n.y = num(y, n.y);
    return n;
  }
  function setNodeText(board, id, text) {
    const n = findNode(board, id);
    if (!n) return null;
    const cy = n.y + n.h / 2;
    n.text = String(text == null ? '' : text);
    n.h = nodeHeight(n.text);
    n.y = cy - n.h / 2; // grow/shrink around the centre, branches stay put
    return n;
  }
  /* Deleting a node removes its branches too (no dangling edges). */
  function deleteNode(board, id) {
    const before = board.nodes.length;
    board.nodes = board.nodes.filter((n) => n.id !== id);
    if (board.nodes.length === before) return false;
    board.edges = board.edges.filter((e) => e.from !== id && e.to !== id);
    return true;
  }

  /* Connect two nodes with a branch. Returns the edge, or null for a
     self-loop / duplicate / missing endpoint (no state change). */
  function connect(board, fromId, toId, id) {
    if (!fromId || !toId || fromId === toId) return null;
    if (!findNode(board, fromId) || !findNode(board, toId)) return null;
    const dup = board.edges.some((e) =>
      (e.from === fromId && e.to === toId) ||
      (e.from === toId && e.to === fromId));
    if (dup) return null;
    const edge = { id: id || makeId('edge'), from: fromId, to: toId };
    board.edges.push(edge);
    return edge;
  }
  function deleteEdge(board, id) {
    const before = board.edges.length;
    board.edges = board.edges.filter((e) => e.id !== id);
    return board.edges.length !== before;
  }

  /* Topmost node containing a world point (later nodes draw on top). */
  function nodeAt(board, x, y) {
    for (let i = board.nodes.length - 1; i >= 0; i--) {
      const n = board.nodes[i];
      if (x >= n.x && x <= n.x + n.w && y >= n.y && y <= n.y + n.h) return n;
    }
    return null;
  }

  /* Connect handles: dots on the left/right edge centres. */
  function handlesOf(node) {
    const cy = node.y + node.h / 2;
    return [
      { side: 'left', x: node.x, y: cy },
      { side: 'right', x: node.x + node.w, y: cy },
    ];
  }
  function handleAt(board, x, y, radius) {
    const r = Math.max(4, num(radius, HANDLE_R));
    for (let i = board.nodes.length - 1; i >= 0; i--) {
      const n = board.nodes[i];
      for (const h of handlesOf(n)) {
        if (Math.hypot(x - h.x, y - h.y) <= r) {
          return { node: n, side: h.side, x: h.x, y: h.y };
        }
      }
    }
    return null;
  }

  /* Branch curve between two nodes: leaves the facing side of each
     box, cubic Bézier with horizontal control handles, so it follows
     naturally whichever way the nodes are dragged. */
  function edgeCurve(a, b) {
    const aCx = a.x + a.w / 2, bCx = b.x + b.w / 2;
    const aRight = bCx >= aCx;
    const p0 = { x: aRight ? a.x + a.w : a.x, y: a.y + a.h / 2 };
    const p3 = { x: aRight ? b.x : b.x + b.w, y: b.y + b.h / 2 };
    const bend = Math.max(40, Math.abs(p3.x - p0.x) / 2);
    const dir = aRight ? 1 : -1;
    return {
      p0, p3,
      p1: { x: p0.x + bend * dir, y: p0.y },
      p2: { x: p3.x - bend * dir, y: p3.y },
    };
  }
  function curvePoint(c, t) {
    const u = 1 - t;
    return {
      x: u * u * u * c.p0.x + 3 * u * u * t * c.p1.x +
         3 * u * t * t * c.p2.x + t * t * t * c.p3.x,
      y: u * u * u * c.p0.y + 3 * u * u * t * c.p1.y +
         3 * u * t * t * c.p2.y + t * t * t * c.p3.y,
    };
  }
  /* Nearest branch within `radius` world units of a point (sampled). */
  function edgeAt(board, x, y, radius) {
    const r = Math.max(3, num(radius, 8));
    let best = null, bestD = r;
    board.edges.forEach((e) => {
      const a = findNode(board, e.from), b = findNode(board, e.to);
      if (!a || !b) return;
      const c = edgeCurve(a, b);
      for (let i = 0; i <= 24; i++) {
        const p = curvePoint(c, i / 24);
        const d = Math.hypot(x - p.x, y - p.y);
        if (d <= bestD) { bestD = d; best = e; }
      }
    });
    return best;
  }

  /* Camera transforms. Camera: screen = world * zoom + (x, y). */
  function worldToScreen(cam, x, y) {
    return { x: x * cam.zoom + cam.x, y: y * cam.zoom + cam.y };
  }
  function screenToWorld(cam, x, y) {
    return { x: (x - cam.x) / cam.zoom, y: (y - cam.y) / cam.zoom };
  }
  /* Zoom keeping the world point under screen (mx, my) fixed there. */
  function zoomAt(cam, mx, my, factor) {
    const before = screenToWorld(cam, mx, my);
    const zoom = clampZoom(cam.zoom * num(factor, 1));
    return { zoom, x: mx - before.x * zoom, y: my - before.y * zoom };
  }
  function panBy(cam, dx, dy) {
    return { x: cam.x + num(dx, 0), y: cam.y + num(dy, 0), zoom: cam.zoom };
  }

  return {
    NODE_W, NODE_MIN_H, HANDLE_R, ZOOM_MIN, ZOOM_MAX,
    nodeHeight, normalizeBoard, normalizeNode, normalizeCamera,
    createNode, addNode, findNode, moveNode, setNodeText, deleteNode,
    connect, deleteEdge, nodeAt, handlesOf, handleAt,
    edgeCurve, curvePoint, edgeAt,
    worldToScreen, screenToWorld, zoomAt, panBy, clampZoom,
  };
});
