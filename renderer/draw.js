/* CozyInk drawing engine — vanilla JS, no dependencies.
 *
 * Exposes window.DrawEngine. (In Node, module.exports = { DrawEngine, ...helpers }
 * so pure logic can be unit-tested; the browser path is unchanged.)
 *
 * Coordinate space: strokes are stored in page CSS pixels (A4: 794 x 1123),
 * never device pixels. The canvas backing store is scaled by zoom *
 * devicePixelRatio; pointer events are mapped back to page coords via
 * getBoundingClientRect().
 *
 * ------------------------------------------------------------------ tools
 * Tool names accepted by setTool() (also DrawEngine.TOOLS):
 *   'pen'            pressure pen (v1)
 *   'pencil'         graphite: thinner, translucent, grainy edge; pressure
 *                    modulates width and darkness
 *   'inkpen'         fountain pen: width varies strongly with pressure AND
 *                    velocity (slow = thick, fast = hairline), tapered ends
 *   'calligraphy'    calligraphy pen with a choice of nibs
 *                    (DrawEngine.CALLIGRAPHY_NIBS: flat / italic / brush /
 *                    chisel / pointed; engine.setCalligraphyNib(id)).
 *                    Flat-style nibs are directional: strokes across the
 *                    nib edge are broad, strokes along it are hairlines.
 *                    Pressure widens/deepens, and the ink colour shifts
 *                    along the stroke with writing speed — slow writing
 *                    lays deep, saturated ink; fast flicks go lighter
 *                    and hue-shifted (a gradient along the stroke).
 *   'highlighter'    wide translucent multiply marker (v1)
 *   'eraser'         normal area eraser: removes ink wherever its disc
 *                    passes, splitting strokes (pen/pencil/inkpen/
 *                    highlighter) into the pieces that remain — a stroke
 *                    is never deleted whole just for being touched. A
 *                    shape it touches becomes a pen polyline along its
 *                    outline, then splits the same way. Eraser diameter
 *                    follows setSize() (size + 8 page px, matching the
 *                    cursor ring). One drag = one undo step. Public API:
 *                    eraseAt(x, y[, radius]) one-shot, or
 *                    beginEraseGesture/eraseGestureTo/endEraseGesture
 *                    for hosts with their own pointer surface (zoom
 *                    box); DrawEngine.eraseFromStrokes(strokes, x1, y1,
 *                    x2, y2, radius) is the pure helper other surfaces
 *                    (whiteboard) share.
 *   'shape-line'     drag = straight line; hold still ~350ms = snap angle
 *                    to the nearest 15 degrees
 *   'shape-rect'     drag = rectangle; hold = snap to a square
 *   'shape-circle'   drag = ellipse; hold = snap to a true circle
 *   'shape-triangle' drag = triangle (apex top-centre of the drag box);
 *                    hold = snap to equilateral proportions
 *   'shape-arrow'    drag = arrow (tail -> tip, head at the tip)
 *   'shape-star'     drag = five-point star outline in the drag box
 *   'shape-heart'    drag = heart outline in the drag box
 * Shape recognition (opts.beautify / setBeautify(bool), default
 * OFF so handwriting like "o" and "i" is never auto-corrected): when
 * the user turns it on, a pen/pencil/inkpen stroke that recognisably
 * traces a circle,
 * rectangle, triangle, line, arrow, star or heart snaps to the clean
 * shape on release (template matching, see recognizeFreehandShape).
 * Undo once restores the rough freehand stroke, undo again removes it;
 * redo replays rough -> clean. Highlighter strokes never beautify.
 *   'lasso'          freehand loop selects strokes (>= half their points
 *                    inside the loop); drag inside the selection box to
 *                    move, Delete/Backspace deletes, Ctrl/Cmd+D duplicates
 *                    (offset +16,+16), Esc clears. Also callable directly:
 *                    deleteSelection() / duplicateSelection() /
 *                    clearSelection() / getSelection() / hasSelection().
 *                    Selection is transient, never saved. Undo/redo covers
 *                    move/delete/duplicate as single actions.
 *   'ruler'          drag to place/rotate a straight ruler overlay; on
 *                    release the engine returns to the previous pen-like
 *                    tool (opts.onToolChange(tool) fires so the toolbar can
 *                    follow) and the ruler stays on the page. While the
 *                    ruler is shown, a pen/pencil/inkpen/highlighter stroke
 *                    that STARTS within 80 page px of the ruler edge is
 *                    projected onto the edge line for its whole length
 *                    (perfect straight line at the ruler angle; the stored
 *                    points are already projected, so reload needs no
 *                    ruler). Strokes starting farther away draw freehand.
 *                    Esc hides the ruler; switching to eraser/lasso/shape
 *                    also hides it (it persists across pen-like tools,
 *                    which is the point of it). API: getRuler(),
 *                    setRuler({x,y,angle,length}|null), hideRuler(),
 *                    toggleRuler(). Ruler state is transient, never saved.
 * ('text' / 'image' are overlay tools owned by app.js, not this engine;
 *  app.js maps them to 'pen' + pointer-events:none, as in v1.)
 *
 * Pen input (XP-Pen Deco 640): a hovering pen (pointerType 'pen',
 * no tip button, pressure 0) only moves the cursor — it never starts
 * or continues a stroke, erases, or extends a shape/lasso/ruler drag.
 * Contact is the tip button (buttons & 1) OR any pressure > 0, so a
 * light touch whose pressure still reads 0 still draws, with a
 * pressure floor once in contact. Moves consume getCoalescedEvents()
 * (fallback [event]) and fast movement is interpolated so no samples
 * are missed between frames. Mouse/trackpad behaviour is unchanged.
 *
 * Pen settings (pen cup on the desk, and Pen sensitivity in Settings;
 * renderer/pen-settings.js persists them, engine.setPenSettings
 * applies them): smoothness 0..100 (stabilization of incoming points,
 * low default so ink keeps up with the hand), pressure 0..200
 * (% pen sensitivity: higher makes a lighter touch lay a fuller line;
 * the 0.5 midpoint is anchored, so a mouse is unaffected), minWidth /
 * maxWidth as % of the tool size. Defaults reproduce the original
 * widths exactly (pen 0.4..1.0 x size). Pressure is adjusted at
 * capture time and the min/max snapshot is stored on the stroke as
 * stroke.pen = {minWidth, maxWidth}, so changing settings never
 * re-renders old strokes differently. Applies to pen/pencil/inkpen,
 * not highlighter/eraser/shapes.
 *
 * Shape gesture details (CollaNote-style): while dragging, the preview is
 * your raw freehand trace; if the pointer stays still (~350ms within
 * 2.5px) before release, the preview snaps to the perfect shape and
 * further dragging resizes that perfect shape. Releasing without a hold
 * still stores a clean geometric shape from the drag (simple
 * drag-to-shape; a rough closed trace uses its bounding box).
 *
 * ------------------------------------------------------- stroke formats
 * Page shape is unchanged: { strokes, texts, images } (+ stickers, below).
 * All strokes live in page.strokes and are plain JSON:
 *   pen/highlighter/pencil: { tool, color, size, points: [{x, y, p}] }
 *     p = pointer pressure 0..1 (mouse fallback 0.5). Pencil grain is a
 *     deterministic function of point index + coordinates, so a reloaded
 *     pencil stroke re-renders pixel-identically with no extra data.
 *   calligraphy: { tool:'calligraphy', nib, color, size,
 *                  points: [{x, y, p, t, w, c}] }
 *     color = the chosen ink; w = baked width and c = baked ink colour
 *     of that point (speed gradient), so reload/export render the exact
 *     gradient with no timestamps needed. Missing w/c are recomputed
 *     deterministically from points + p + t + nib.
 *   inkpen: { tool:'inkpen', color, size, points: [{x, y, p, t, w}] }
 *     t = event timeStamp (ms), w = final rendered width of that point in
 *     page px (pressure + velocity + smoothing + end taper already baked
 *     in), so reload renders identically even without timestamps. If w is
 *     missing (hand-made stroke), width is recomputed deterministically
 *     from points + p + t (t defaults to 16ms steps).
 *   shape: { tool:'shape',
 *            shape:'line'|'rect'|'circle'|'triangle'|'arrow'|'star'|'heart',
 *            x1, y1, x2, y2, color, size [, rot] }
 *     (x1,y1)-(x2,y2) is the drag box / line endpoints / arrow tail->tip;
 *     circle = ellipse inscribed in the box (a true circle when
 *     |x2-x1| == |y2-y1|). rot (degrees, optional) rotates triangle /
 *     star / heart about the box centre (beautified shapes drawn
 *     pointing another way). Outline only, stroke width = size.
 * v1 pages (pen/highlighter points {x,y,p}) render exactly as before.
 *
 * ------------------------------------------------------------ stickers
 * page.stickers: [{ id, kind:'sticker'|'washi', content, x, y, w, h,
 *                   rotation, color }]
 *   x,y = top-left in page px, w,h = size, rotation = DEGREES clockwise
 *   about the centre, color = washi tape colour (sticker: optional disc
 *   behind a text glyph). content = emoji/text glyph, or an image data:
 *   URL (http/blob/relative image paths also attempted; data: is the
 *   reliable form in Electron — frontend should pass data URLs, not asset
 *   paths). Layer order, decided here: washi tape renders BELOW ink
 *   (tape on paper, you can write over it), stickers render ABOVE ink.
 *   Rendering happens on the draw canvas itself, so the existing export
 *   compositing in app.js (which draws the draw-canvas) includes them in
 *   PNG/PDF export with no app.js change. Frontend must call
 *   engine.setStickers(page.stickers) when a page opens (or pass stickers
 *   as loadStrokes(strokes, stickers)) and after sticker edits; drag /
 *   rotate / resize interaction stays in the frontend. Stickers are not
 *   erasable/lassoable (ink only); page-level undo in app.js covers
 *   them (this engine's own history is strokes only).
 *
 * ------------------------------------------------------------- zoom box
 * Magnified writing box (GoodNotes-style) hook for the frontend:
 *   engine.attachZoomBox(boxCanvasEl, rect, scale) -> detach()
 *   engine.setZoomBox(rect, scale)   // update region/scale (el kept)
 *   engine.clearZoomBox()            // detach + forget
 *   engine.getZoomBox()              // {rect, scale} | null
 *   engine.renderZoomBox(ctx, destW, destH) // draw magnified region
 * rect = {x,y,w,h} page-px region being magnified; scale = magnification
 * (box CSS px per page px; box element should be rect.w*scale x
 * rect.h*scale CSS px — pointer mapping uses the element's actual rect
 * ratio, so CSS transforms on the box are tolerated). Pointer events on
 * the box element are translated to page coords and fed through the exact
 * same tool pipeline (pressure included), drawing onto the main canvas.
 * opts.onPaint(engine) fires (coalesced to animation frames) after every
 * paint, so the frontend can refresh the magnified view with
 * renderZoomBox(). Existing setZoom()/resize() behaviour is untouched.
 *
 * Optional callbacks: opts.onChange (debounced, v1), opts.onPaint,
 * opts.onToolChange(tool), opts.onSelectionChange(count),
 * opts.onCommit(engine) — fired SYNCHRONOUSLY every time a finished
 * gesture becomes a history step (stroke/shape/erase/lasso move,
 * delete, duplicate, addStroke, clear), so a host running unified
 * page-level undo (app.js, 1.5) can snapshot the whole page at once
 * instead of waiting for the debounced onChange. Engine undo/redo
 * themselves do not fire it.
 */
(function () {
  'use strict';

  var DEFAULT_PAGE_W = 794;
  var DEFAULT_PAGE_H = 1123;
  var HISTORY_CAP = 50;
  var CHANGE_DEBOUNCE_MS = 300;
  var SHAPE_HOLD_MS = 350;      // stillness that snaps a shape perfect
  var SHAPE_HOLD_SLOP = 2.5;    // page px of movement that resets the hold
  var RULER_GUIDE_DIST = 80;    // stroke must start this close to the edge
  var TOOLS = ['pen', 'pencil', 'inkpen', 'calligraphy', 'highlighter', 'eraser',
    'shape-line', 'shape-rect', 'shape-circle', 'shape-triangle',
    'shape-arrow', 'shape-star', 'shape-heart', 'lasso', 'ruler'];
  var PEN_LIKE = { pen: 1, pencil: 1, inkpen: 1, calligraphy: 1, highlighter: 1 };
  // Highlighter: strokes are painted OPAQUE onto a per-colour offscreen
  // layer and composited ONCE at this fixed alpha (multiply). Overlapping
  // strokes therefore never darken each other — perfectly even colour —
  // and the light alpha keeps text underneath readable. Export draws the
  // composited canvas, so PNG/PDF match the screen exactly.
  var HIGHLIGHT_ALPHA = 0.22;
  var SHAPE_TOOLS = {
    'shape-line': 'line', 'shape-rect': 'rect',
    'shape-circle': 'circle', 'shape-triangle': 'triangle',
    'shape-arrow': 'arrow', 'shape-star': 'star', 'shape-heart': 'heart'
  };
  var BEAUTIFY_TOOLS = { pen: 1, pencil: 1, inkpen: 1 };

  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

  function cloneStrokes(strokes) {
    return JSON.parse(JSON.stringify(strokes || []));
  }

  // Distance from point (px, py) to segment (x1,y1)-(x2,y2).
  function distToSegment(px, py, x1, y1, x2, y2) {
    var dx = x2 - x1;
    var dy = y2 - y1;
    var lenSq = dx * dx + dy * dy;
    var t = 0;
    if (lenSq > 0) {
      t = ((px - x1) * dx + (py - y1) * dy) / lenSq;
      t = Math.max(0, Math.min(1, t));
    }
    var cx = x1 + t * dx;
    var cy = y1 + t * dy;
    var ex = px - cx;
    var ey = py - cy;
    return Math.sqrt(ex * ex + ey * ey);
  }

  // ---------------------------------------------------------- pure helpers
  // (exported for tests; no DOM/canvas access in this section)

  // Ray-casting point-in-polygon. polygon = [{x,y}, ...] (implicitly closed).
  function pointInPolygon(px, py, polygon) {
    if (!polygon || polygon.length < 3) return false;
    var inside = false;
    for (var i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
      var xi = polygon[i].x, yi = polygon[i].y;
      var xj = polygon[j].x, yj = polygon[j].y;
      if (((yi > py) !== (yj > py)) &&
          (px < (xj - xi) * (py - yi) / (yj - yi) + xi)) {
        inside = !inside;
      }
    }
    return inside;
  }

  // Vertices of a shape stroke outline (closed shapes repeat the first
  // point at the end; circle is sampled). Single source of truth for
  // rendering, hit-testing, lasso, eraser conversion and thumbnails.
  function shapeVertices(s) {
    var x1 = s.x1, y1 = s.y1, x2 = s.x2, y2 = s.y2;
    var cx = (x1 + x2) / 2, cy = (y1 + y2) / 2;
    var w = Math.abs(x2 - x1), h = Math.abs(y2 - y1);
    var pts = [];
    var i, a;
    if (s.shape === 'line') {
      return [{ x: x1, y: y1 }, { x: x2, y: y2 }];
    }
    if (s.shape === 'arrow') {
      var dx = x2 - x1, dy = y2 - y1;
      var len = Math.hypot(dx, dy) || 1;
      var ux = dx / len, uy = dy / len;
      var head = Math.min(len * 0.38, Math.max(11, len * 0.2));
      var spread = 0.48; // barb offset perpendicular, as a fraction of head
      var bx = x2 - ux * head, by = y2 - uy * head;
      return [
        { x: x1, y: y1 }, { x: x2, y: y2 },
        { x: bx - uy * head * spread, y: by + ux * head * spread },
        { x: x2, y: y2 },
        { x: bx + uy * head * spread, y: by - ux * head * spread }
      ];
    }
    if (s.shape === 'rect') {
      pts = [{ x: x1, y: y1 }, { x: x2, y: y1 }, { x: x2, y: y2 },
        { x: x1, y: y2 }, { x: x1, y: y1 }];
    } else if (s.shape === 'triangle') {
      pts = [{ x: cx, y: Math.min(y1, y2) },
        { x: Math.min(x1, x2), y: Math.max(y1, y2) },
        { x: Math.max(x1, x2), y: Math.max(y1, y2) },
        { x: cx, y: Math.min(y1, y2) }];
    } else if (s.shape === 'star') {
      for (i = 0; i <= 10; i++) {
        var r = (i % 2 === 0) ? 0.5 : 0.22;
        a = -Math.PI / 2 + (i / 10) * Math.PI * 2;
        pts.push({ x: cx + Math.cos(a) * r * w, y: cy + Math.sin(a) * r * h });
      }
    } else if (s.shape === 'heart') {
      for (i = 0; i <= 56; i++) {
        var t = (i / 56) * Math.PI * 2;
        var hx = 16 * Math.pow(Math.sin(t), 3);
        var hy = 13 * Math.cos(t) - 5 * Math.cos(2 * t) -
          2 * Math.cos(3 * t) - Math.cos(4 * t);
        pts.push({ x: cx + (hx / 32) * w, y: cy - ((hy + 2.5) / 29) * h });
      }
    } else { // circle = ellipse inscribed in the box, sampled
      for (i = 0; i <= 56; i++) {
        a = (i / 56) * Math.PI * 2;
        pts.push({ x: cx + (w / 2) * Math.cos(a), y: cy + (h / 2) * Math.sin(a) });
      }
    }
    if (s.rot) {
      var rad = s.rot * Math.PI / 180;
      var cos = Math.cos(rad), sin = Math.sin(rad);
      pts = pts.map(function (q) {
        var ox = q.x - cx, oy = q.y - cy;
        return { x: cx + ox * cos - oy * sin, y: cy + ox * sin + oy * cos };
      });
    }
    return pts;
  }

  // Outline sample points of a shape stroke (for hit-testing / lasso).
  function shapeOutlinePoints(s) { return shapeVertices(s); }

  function strokeSamplePoints(stroke) {
    if (!stroke) return [];
    if (stroke.tool === 'shape') return shapeOutlinePoints(stroke);
    return stroke.points || [];
  }

  // Lasso rule: at least half the stroke's (sample) points inside the loop.
  function strokeInsidePolygon(stroke, polygon) {
    var pts = strokeSamplePoints(stroke);
    if (pts.length === 0 || !polygon || polygon.length < 3) return false;
    var inside = 0;
    for (var i = 0; i < pts.length; i++) {
      if (pointInPolygon(pts[i].x, pts[i].y, polygon)) inside++;
    }
    return inside * 2 >= pts.length;
  }

  /* Bounds cache (1.3.1 eraser lag): the eraser hit-tests every
   * stroke on every pointer sample, and rescanning all points of
   * every stroke per sample made dense pages lag. Cache per stroke
   * object, validated by a cheap fingerprint (point count + first/
   * last point + size / shape box), so moved or extended strokes
   * recompute. WeakMap: nothing is written onto the stroke, so the
   * saved model is unchanged. */
  var boundsCache = typeof WeakMap === 'function' ? new WeakMap() : null;
  function boundsFingerprint(stroke, pts) {
    var first = pts[0], last = pts[pts.length - 1];
    return { n: pts.length, fx: first.x, fy: first.y, lx: last.x, ly: last.y,
      size: stroke.size || 3, x1: stroke.x1, y1: stroke.y1,
      x2: stroke.x2, y2: stroke.y2, rot: stroke.rot };
  }
  function fingerprintMatches(a, b) {
    return a.n === b.n && a.fx === b.fx && a.fy === b.fy && a.lx === b.lx &&
      a.ly === b.ly && a.size === b.size && a.x1 === b.x1 && a.y1 === b.y1 &&
      a.x2 === b.x2 && a.y2 === b.y2 && a.rot === b.rot;
  }
  function strokeBounds(stroke) {
    var pts = strokeSamplePoints(stroke);
    if (pts.length === 0) return null;
    var fp = boundsCache ? boundsFingerprint(stroke, pts) : null;
    if (boundsCache) {
      var hit = boundsCache.get(stroke);
      if (hit && fingerprintMatches(hit.fp, fp)) return hit.bounds;
    }
    var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (var i = 0; i < pts.length; i++) {
      if (pts[i].x < minX) minX = pts[i].x;
      if (pts[i].y < minY) minY = pts[i].y;
      if (pts[i].x > maxX) maxX = pts[i].x;
      if (pts[i].y > maxY) maxY = pts[i].y;
    }
    var pad = (stroke.size || 3) / 2;
    var bounds = { x: minX - pad, y: minY - pad, w: (maxX - minX) + pad * 2, h: (maxY - minY) + pad * 2 };
    if (boundsCache) boundsCache.set(stroke, { fp: fp, bounds: bounds });
    return bounds;
  }

  function translateStroke(stroke, dx, dy) {
    if (stroke.tool === 'shape') {
      stroke.x1 += dx; stroke.x2 += dx; stroke.y1 += dy; stroke.y2 += dy;
    } else if (stroke.points) {
      for (var i = 0; i < stroke.points.length; i++) {
        stroke.points[i].x += dx;
        stroke.points[i].y += dy;
      }
    }
    return stroke;
  }

  // ---------------------------------------------------------- area eraser
  // The eraser is a normal area eraser: it removes ink wherever its disc
  // passes, splitting strokes into the pieces that remain (never deleting
  // a whole stroke just for touching it). Splitting — rather than a
  // destination-out mask — keeps the saved model plain strokes, so
  // persistence, thumbnails, whiteboard/pin previews and PNG/PDF export
  // (which draw the composited canvas / the same stroke list) all reflect
  // the erasure with no extra plumbing, undo snapshots keep working, and
  // new ink can be drawn over an erased spot. A shape touched by the
  // eraser is converted to a pen polyline along its outline, then split
  // the same way; untouched shapes stay shapes.

  // Half the rendered width of a stroke at a point (page px).
  function strokeHalfWidth(stroke, point) {
    var size = stroke.size || 3;
    var p = point && point.p != null ? point.p : 0.5;
    if (stroke.tool === 'highlighter') return size * 3 / 2;
    if (stroke.tool === 'pencil') return pencilWidth(size, p, stroke.pen) / 2;
    if (stroke.tool === 'inkpen') {
      return (point && point.w != null ? point.w : inkTargetWidth(size, p, 0.3, stroke.pen)) / 2;
    }
    if (stroke.tool === 'calligraphy') {
      return (point && point.w != null ? point.w
        : calligraphyWidth(size, p, 0.3, 0, stroke.nib)) / 2;
    }
    if (stroke.tool === 'shape') return size / 2;
    return penWidth(size, p, stroke.pen) / 2; // pen
  }

  function segmentsCross(ax, ay, bx, by, cx, cy, dx, dy) {
    function orient(px, py, qx, qy, rx, ry) {
      var v = (qy - py) * (rx - qx) - (qx - px) * (ry - qy);
      return v === 0 ? 0 : (v > 0 ? 1 : -1);
    }
    var o1 = orient(ax, ay, bx, by, cx, cy);
    var o2 = orient(ax, ay, bx, by, dx, dy);
    var o3 = orient(cx, cy, dx, dy, ax, ay);
    var o4 = orient(cx, cy, dx, dy, bx, by);
    return o1 !== o2 && o3 !== o4;
  }

  // Distance between segments (a-b) and (c-d); 0 when they cross.
  function distSegmentToSegment(ax, ay, bx, by, cx, cy, dx, dy) {
    if (segmentsCross(ax, ay, bx, by, cx, cy, dx, dy)) return 0;
    return Math.min(
      distToSegment(ax, ay, cx, cy, dx, dy),
      distToSegment(bx, by, cx, cy, dx, dy),
      distToSegment(cx, cy, ax, ay, bx, by),
      distToSegment(dx, dy, ax, ay, bx, by));
  }

  function clonePoint(q) {
    var out = { x: q.x, y: q.y };
    if (q.p != null) out.p = q.p;
    if (q.t != null) out.t = q.t;
    if (q.w != null) out.w = q.w;
    if (q.c != null) out.c = q.c;
    return out;
  }

  function lerpPoint(a, b, t) {
    var out = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
    if (a.c != null) out.c = a.c; else if (b.c != null) out.c = b.c;
    ['p', 't', 'w'].forEach(function (k) {
      if (a[k] != null && b[k] != null) out[k] = a[k] + (b[k] - a[k]) * t;
      else if (a[k] != null) out[k] = a[k];
      else if (b[k] != null) out[k] = b[k];
    });
    return out;
  }

  // Outline of a shape as a densified polyline (p = 1 so a pen stroke of
  // the same size renders at the shape's outline width). Closed shapes
  // repeat the first point at the end. Densified at ~5px so the pen
  // renderer's midpoint smoothing does not round the corners away.
  function shapeToPoints(s) {
    var verts = shapeVertices(s).map(function (q) {
      return { x: q.x, y: q.y, p: 1 };
    });
    if (verts.length < 2) return verts;
    var pts = [verts[0]];
    for (var j = 1; j < verts.length; j++) {
      var a2 = verts[j - 1], b2 = verts[j];
      var steps = Math.max(1, Math.ceil(Math.hypot(b2.x - a2.x, b2.y - a2.y) / 5));
      for (var k = 1; k <= steps; k++) pts.push(lerpPoint(a2, b2, k / steps));
    }
    return pts;
  }

  // Erase the capsule (x1,y1)-(x2,y2) of the given radius from one stroke.
  // Returns null when nothing was erased (stroke untouched), otherwise the
  // array of remaining pieces (possibly empty). Only segments near the
  // capsule are subdivided (~2px samples) so the cut follows the eraser
  // edge even on sparse strokes, without densifying the whole stroke.
  function eraseFromStroke(stroke, x1, y1, x2, y2, radius) {
    if (!stroke) return null;
    // Upper bound on half the rendered width, by tool (exact per-point
    // widths are used when classifying samples below).
    var size = stroke.size || 3;
    var maxHalf = stroke.tool === 'highlighter' ? size * 1.5
      : stroke.tool === 'calligraphy' ? size * 1.9
      : stroke.tool === 'inkpen' ? size
      : stroke.tool === 'pencil' ? size * 0.36
      : size / 2;
    var reach = radius + Math.min(maxHalf, 3);
    // Quick reject before touching points: stroke bounds vs capsule
    // bounds (keeps a drag over a dense page cheap).
    var b = strokeBounds(stroke);
    if (b) {
      var pad = reach + maxHalf;
      if (b.x - pad > Math.max(x1, x2) || b.x + b.w + pad < Math.min(x1, x2) ||
          b.y - pad > Math.max(y1, y2) || b.y + b.h + pad < Math.min(y1, y2)) {
        return null;
      }
    }
    var src = stroke.tool === 'shape' ? shapeToPoints(stroke) : (stroke.points || []);
    if (src.length === 0) return null;
    // Fast path: if no segment comes within reach of the capsule,
    // nothing can be erased — return before cloning any points.
    if (src.length > 1) {
      var anyNear = false;
      var preMinX = Math.min(x1, x2) - reach - 2, preMaxX = Math.max(x1, x2) + reach + 2;
      var preMinY = Math.min(y1, y2) - reach - 2, preMaxY = Math.max(y1, y2) + reach + 2;
      for (var qi = 1; qi < src.length; qi++) {
        var qa = src[qi - 1], qc = src[qi];
        if (Math.max(qa.x, qc.x) < preMinX || Math.min(qa.x, qc.x) > preMaxX ||
            Math.max(qa.y, qc.y) < preMinY || Math.min(qa.y, qc.y) > preMaxY) continue;
        if (distSegmentToSegment(qa.x, qa.y, qc.x, qc.y, x1, y1, x2, y2) <= reach + 2) {
          anyNear = true; break;
        }
      }
      if (!anyNear) return null;
    }
    // Sample the polyline: original points far from the capsule, ~2px
    // interpolated samples near it.
    var samples = [clonePoint(src[0])];
    if (src.length === 1) {
      // single dot: handled by the classification below
    } else {
      var capMinX = Math.min(x1, x2) - reach - 2, capMaxX = Math.max(x1, x2) + reach + 2;
      var capMinY = Math.min(y1, y2) - reach - 2, capMaxY = Math.max(y1, y2) + reach + 2;
      for (var i = 1; i < src.length; i++) {
        var a = src[i - 1], c = src[i];
        var near = !(Math.max(a.x, c.x) < capMinX || Math.min(a.x, c.x) > capMaxX ||
            Math.max(a.y, c.y) < capMinY || Math.min(a.y, c.y) > capMaxY) &&
          distSegmentToSegment(a.x, a.y, c.x, c.y, x1, y1, x2, y2) <= reach + 2;
        if (!near) {
          samples.push(clonePoint(c));
        } else {
          var steps = Math.max(1, Math.ceil(Math.hypot(c.x - a.x, c.y - a.y) / 2));
          for (var k = 1; k <= steps; k++) samples.push(lerpPoint(a, c, k / steps));
        }
      }
    }
    // A sample is erased when the eraser disc covers the ink there: the
    // centreline within radius + half the ink width (capped, so a small
    // eraser on a wide highlighter band does not clear far beyond its
    // cursor).
    var runs = [];
    var run = null;
    var erasedAny = false;
    for (var s2 = 0; s2 < samples.length; s2++) {
      var q = samples[s2];
      var eff = radius + Math.min(strokeHalfWidth(stroke, q), 3);
      if (distToSegment(q.x, q.y, x1, y1, x2, y2) <= eff) {
        erasedAny = true;
        run = null;
      } else {
        if (!run) { run = []; runs.push(run); }
        run.push(q);
      }
    }
    if (!erasedAny) return null;
    return runs.map(function (pts) {
      var piece = {};
      Object.keys(stroke).forEach(function (key) {
        if (key !== 'points' && key !== 'shape' &&
            key !== 'x1' && key !== 'y1' && key !== 'x2' && key !== 'y2' && key !== 'rot') {
          piece[key] = stroke[key];
        }
      });
      if (stroke.tool === 'shape') piece.tool = 'pen';
      piece.points = pts;
      if (boundsCache && pts.length) {
        var mnx = Infinity, mny = Infinity, mxx = -Infinity, mxy = -Infinity;
        for (var pi = 0; pi < pts.length; pi++) {
          if (pts[pi].x < mnx) mnx = pts[pi].x;
          if (pts[pi].y < mny) mny = pts[pi].y;
          if (pts[pi].x > mxx) mxx = pts[pi].x;
          if (pts[pi].y > mxy) mxy = pts[pi].y;
        }
        var ppad = (piece.size || 3) / 2;
        boundsCache.set(piece, {
          fp: boundsFingerprint(piece, pts),
          bounds: { x: mnx - ppad, y: mny - ppad,
            w: (mxx - mnx) + ppad * 2, h: (mxy - mny) + ppad * 2 }
        });
      }
      return piece;
    });
  }

  // Erase a capsule from a stroke list. Untouched strokes keep their
  // identity and order; affected strokes are replaced in place by their
  // remaining pieces, so layering is preserved.
  // -> { strokes, changed }
  function eraseFromStrokes(strokes, x1, y1, x2, y2, radius) {
    var out = [];
    var changed = false;
    (strokes || []).forEach(function (stroke) {
      var pieces = eraseFromStroke(stroke, x1, y1, x2, y2, radius);
      if (pieces === null) {
        out.push(stroke);
      } else {
        changed = true;
        pieces.forEach(function (p) { out.push(p); });
      }
    });
    return { strokes: changed ? out : (strokes || []), changed: changed };
  }

  // Snap a shape box to its "perfect" form (hold-to-snap):
  // line/arrow -> angle to nearest 15deg (length kept), rect/star/heart
  // -> square, circle -> equal axes, triangle -> equilateral height. Drag direction
  // (signs) is preserved; (x1,y1) stays the anchor corner.
  function snapShape(shape, x1, y1, x2, y2) {
    var dx = x2 - x1, dy = y2 - y1;
    if (shape === 'line' || shape === 'arrow') {
      var len = Math.sqrt(dx * dx + dy * dy);
      var step = Math.PI / 12; // 15 degrees
      var ang = Math.round(Math.atan2(dy, dx) / step) * step;
      return { x1: x1, y1: y1, x2: x1 + len * Math.cos(ang), y2: y1 + len * Math.sin(ang) };
    }
    var sx = dx < 0 ? -1 : 1, sy = dy < 0 ? -1 : 1;
    var w = Math.abs(dx), h = Math.abs(dy);
    if (shape === 'rect' || shape === 'circle' || shape === 'star' || shape === 'heart') {
      var side = Math.max(w, h);
      return { x1: x1, y1: y1, x2: x1 + sx * side, y2: y1 + sy * side };
    }
    // triangle: height = width * sqrt(3)/2 (equilateral)
    return { x1: x1, y1: y1, x2: x2, y2: y1 + sy * w * (Math.sqrt(3) / 2) };
  }

  // Candidate shape stroke from a drag trace. Simple diagonal drag uses
  // start->end; a rough closed trace (ends near where it started) uses
  // its bounding box. snapped=true applies snapShape().
  function shapeCandidate(shape, points, snapped, color, size) {
    if (!points || points.length === 0) return null;
    var first = points[0], last = points[points.length - 1];
    var x1, y1, x2, y2;
    if (shape === 'line' || shape === 'arrow') {
      x1 = first.x; y1 = first.y; x2 = last.x; y2 = last.y;
    } else {
      var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      for (var i = 0; i < points.length; i++) {
        minX = Math.min(minX, points[i].x); maxX = Math.max(maxX, points[i].x);
        minY = Math.min(minY, points[i].y); maxY = Math.max(maxY, points[i].y);
      }
      var diag = Math.sqrt((maxX - minX) * (maxX - minX) + (maxY - minY) * (maxY - minY));
      var closedGap = Math.sqrt((last.x - first.x) * (last.x - first.x) +
        (last.y - first.y) * (last.y - first.y));
      if (diag > 12 && closedGap < diag * 0.35) {
        x1 = minX; y1 = minY; x2 = maxX; y2 = maxY;
      } else {
        x1 = first.x; y1 = first.y; x2 = last.x; y2 = last.y;
      }
    }
    if (snapped) {
      var s = snapShape(shape, x1, y1, x2, y2);
      x1 = s.x1; y1 = s.y1; x2 = s.x2; y2 = s.y2;
    }
    return { tool: 'shape', shape: shape, x1: x1, y1: y1, x2: x2, y2: y2, color: color, size: size };
  }

  // ------------------------------------------------------- pen settings
  var DEFAULT_PEN_SETTINGS = {
    smoothness: 12,   // 0..100 stabilization strength (low = low lag)
    pressure: 100,    // 0..200 % pressure sensitivity
    minWidth: 40,     // % of tool size at zero pressure
    maxWidth: 100     // % of tool size at full pressure
  };
  var PEN_TOOLS = { pen: 1, pencil: 1, inkpen: 1 };
  function normalizePenSettings(s) {
    s = s || {};
    function num(v, fallback, lo, hi) {
      v = Number(v);
      return isFinite(v) ? clamp(v, lo, hi) : fallback;
    }
    var out = {
      smoothness: num(s.smoothness, DEFAULT_PEN_SETTINGS.smoothness, 0, 100),
      pressure: num(s.pressure, DEFAULT_PEN_SETTINGS.pressure, 0, 200),
      minWidth: num(s.minWidth, DEFAULT_PEN_SETTINGS.minWidth, 5, 95),
      maxWidth: num(s.maxWidth, DEFAULT_PEN_SETTINGS.maxWidth, 20, 220)
    };
    if (out.maxWidth <= out.minWidth) out.maxWidth = Math.min(220, out.minWidth + 10);
    if (out.maxWidth <= out.minWidth) out.minWidth = out.maxWidth - 10;
    return out;
  }
  /* ---- pen contact vs hover -------------------------------------
     Hover: pointerType 'pen' with no tip button pressed and no
     pressure — the pen is above the tablet, moving only the cursor.
     Contact: tip button (buttons & 1) OR pressure > 0. Either signal
     alone counts, so a light touch that registers the button before
     any pressure (or pressure before the button bit) still draws.
     Barrel/eraser buttons alone (buttons 2/32, pressure 0) are hover.
     Non-pen pointers are never "hover" here: mouse/trackpad/touch
     handling is unchanged. */
  var PEN_PRESSURE_FLOOR = 0.12; // lightest contact still lays ink
  function isPenHover(e) {
    return !!e && e.pointerType === 'pen' &&
      !((e.buttons || 0) & 1) &&
      !(typeof e.pressure === 'number' && e.pressure > 0);
  }
  /* A pointerdown is itself a contact signal, so only reject it as
     hover when it explicitly reports its buttons and none of them is
     the tip, with no pressure: barrel-button (buttons 2) or
     eraser-end (buttons 32) pressed while hovering is still hover,
     never a dot. Synthetic/legacy downs without a buttons field
     still start a stroke. Non-pen downs (mouse right-click) are
     untouched here and handled by their own button checks. */
  function isPenHoverDown(e) {
    return !!e && e.pointerType === 'pen' && e.buttons != null &&
      !(e.buttons & 1) &&
      !(typeof e.pressure === 'number' && e.pressure > 0);
  }
  /* Raw pressure for a contact event. Pen: floored once in contact,
     so the lightest touch draws instead of vanishing. Mouse/touch:
     unchanged (no pressure reads as the 0.5 midpoint). */
  function contactPressure(e) {
    var p = e && e.pressure;
    if (e && e.pointerType === 'pen') {
      if (typeof p !== 'number' || !(p > 0)) return PEN_PRESSURE_FLOOR;
      return clamp(Math.max(p, PEN_PRESSURE_FLOOR), 0, 1);
    }
    if (typeof p !== 'number' || p <= 0) return 0.5;
    return clamp(p, 0, 1);
  }
  /* Full-rate samples for a move: the tablet reports far faster than
     animation frames, and the browser coalesces them. Fallback is
     the event itself. */
  function coalescedEvents(e) {
    if (e && typeof e.getCoalescedEvents === 'function') {
      try {
        var list = e.getCoalescedEvents();
        if (list && list.length) return list;
      } catch (err) { /* fall through to [e] */ }
    }
    return [e];
  }
  /* Points between prev and point (prev excluded, point included),
     spaced at most maxStep apart, pressure/time lerped. Fast strokes
     get real intermediate samples instead of one long jump, so width,
     grain and beautify see the path the hand actually took. */
  function interpolatePoints(prev, point, maxStep) {
    if (!prev) return [point];
    var dist = Math.hypot(point.x - prev.x, point.y - prev.y);
    var step = maxStep > 0 ? maxStep : 8;
    var steps = Math.min(64, Math.max(1, Math.ceil(dist / step)));
    if (steps === 1) return [point];
    var out = [];
    for (var i = 1; i <= steps; i++) {
      var t = i / steps;
      var q = {
        x: prev.x + (point.x - prev.x) * t,
        y: prev.y + (point.y - prev.y) * t
      };
      if (point.p != null) {
        q.p = prev.p != null ? prev.p + (point.p - prev.p) * t : point.p;
      }
      if (point.t != null) {
        q.t = prev.t != null ? prev.t + (point.t - prev.t) * t : point.t;
      }
      out.push(q);
    }
    return out;
  }
  /* Pen sensitivity curve, anchored at 0 / 0.5 / 1 so a mouse (0.5)
     is unaffected at any setting. 100% already lifts light pressure
     (raw 0.12 -> ~0.20); higher sensitivity lifts an even lighter
     touch further and steepens heavy pressure too, lower
     sensitivity approaches the raw pressure. 0% pins every point to
     0.5 (uniform width). */
  function adjustPressure(p, settings) {
    var sens = normalizePenSettings(settings).pressure / 100;
    if (sens <= 0) return 0.5;
    p = clamp(p, 0, 1);
    // Asymmetric: below the midpoint a lower gamma lifts light
    // pressure; above it a higher gamma steepens heavy pressure.
    // Raising sensitivity therefore helps both ends.
    if (p < 0.5) {
      return 0.5 * Math.pow(p / 0.5, clamp(1.15 - 0.5 * sens, 0.3, 1.15));
    }
    return 1 - 0.5 * Math.pow((1 - p) / 0.5, clamp(0.65 + 0.5 * sens, 0.65, 1.65));
  }
  /* Stabilization: exponential smoothing of an incoming point toward
     the previous stored point. Strong for tiny jittery moves, weaker
     as the hand actually travels (distance-aware), so fast strokes
     still keep up. smoothness 0 returns the raw point unchanged. The
     default is low (12) and the pull is gentler than before, so ink
     no longer trails visibly behind the pen tip. */
  function stabilizePoint(prev, raw, settings) {
    var smooth = normalizePenSettings(settings).smoothness / 100;
    if (!prev || smooth <= 0) return { x: raw.x, y: raw.y, p: raw.p };
    var dist = Math.hypot(raw.x - prev.x, raw.y - prev.y);
    var alpha = clamp(1 - smooth * 0.7 * Math.exp(-dist / 24), 0.3, 1);
    var out = {
      x: prev.x + (raw.x - prev.x) * alpha,
      y: prev.y + (raw.y - prev.y) * alpha
    };
    if (raw.p != null && prev.p != null) {
      var pAlpha = clamp(1 - smooth * 0.35, 0.65, 1);
      out.p = prev.p + (raw.p - prev.p) * pAlpha;
    } else if (raw.p != null) out.p = raw.p;
    return out;
  }
  function penWidth(size, p, settings) {
    var s = normalizePenSettings(settings);
    var minF = s.minWidth / 100, maxF = s.maxWidth / 100;
    return Math.max(0.3, size * (minF + (maxF - minF) * clamp(p, 0, 1)));
  }

  // ------------------------------------------------- freehand beautify
  // Template-matching shape recognition for a single freehand stroke.
  // The trace is resampled to N points by arc length, centred and
  // scaled by its RMS radius (similarity normalisation, so size and
  // position do not matter), then compared with clean templates for
  // circle / rect / triangle / star / heart / arrow. Closed templates
  // are tried at every cyclic start offset and in both directions (you
  // may start a circle anywhere and go either way round); arrow and
  // triangle are also tried at rotations (an arrow may point anywhere,
  // a triangle may point sideways). A straight trace is a line by a
  // chord-deviation test instead (any direction). The best template
  // must beat a strict score threshold AND clearly beat the runner-up
  // kind, so handwriting and scribbles stay freehand. Pure + exported
  // for tests; the engine applies it on pen-up when beautify is on.

  var BEAUTIFY_N = 64;
  var BEAUTIFY_MAX_SCORE = 0.30;   // mean normalised distance ceiling
  var BEAUTIFY_MARGIN = 0.82;      // best must be <= 82% of runner-up

  function resamplePoints(points, n) {
    var pts = [];
    var total = 0;
    var i;
    for (i = 1; i < points.length; i++) {
      total += Math.hypot(points[i].x - points[i - 1].x,
        points[i].y - points[i - 1].y);
    }
    if (!(total > 0)) return null;
    var step = total / (n - 1);
    var acc = 0;
    var prev = points[0];
    pts.push({ x: prev.x, y: prev.y });
    for (i = 1; i < points.length && pts.length < n; i++) {
      var cur = points[i];
      var seg = Math.hypot(cur.x - prev.x, cur.y - prev.y);
      while (seg > 0 && acc + seg >= step && pts.length < n) {
        var t = (step - acc) / seg;
        var q = { x: prev.x + (cur.x - prev.x) * t, y: prev.y + (cur.y - prev.y) * t };
        pts.push(q);
        seg = Math.hypot(cur.x - q.x, cur.y - q.y);
        prev = q;
        acc = 0;
      }
      acc += seg;
      prev = cur;
    }
    while (pts.length < n) {
      var last = points[points.length - 1];
      pts.push({ x: last.x, y: last.y });
    }
    return pts;
  }

  // Centre on the centroid and scale so the RMS radius is 1.
  function normalizeTrace(pts) {
    var cx = 0, cy = 0, i;
    for (i = 0; i < pts.length; i++) { cx += pts[i].x; cy += pts[i].y; }
    cx /= pts.length; cy /= pts.length;
    var ss = 0;
    for (i = 0; i < pts.length; i++) {
      ss += (pts[i].x - cx) * (pts[i].x - cx) + (pts[i].y - cy) * (pts[i].y - cy);
    }
    var rms = Math.sqrt(ss / pts.length);
    if (!(rms > 0)) return null;
    return pts.map(function (q) {
      return { x: (q.x - cx) / rms, y: (q.y - cy) / rms };
    });
  }

  function templateTrace(kind) {
    // Clean template in a unit box, resampled + normalised exactly like
    // a user trace. Arrow points +x (tail left, tip right); the
    // pentagram variant is the one-stroke star people actually draw.
    var raw = [];
    var i, a;
    if (kind === 'circle') {
      for (i = 0; i <= 72; i++) {
        a = (i / 72) * Math.PI * 2;
        raw.push({ x: Math.cos(a) * 0.5, y: Math.sin(a) * 0.5 });
      }
    } else if (kind === 'rect') {
      raw = [{ x: -0.5, y: -0.5 }, { x: 0.5, y: -0.5 }, { x: 0.5, y: 0.5 },
        { x: -0.5, y: 0.5 }, { x: -0.5, y: -0.5 }];
    } else if (kind === 'triangle') {
      raw = [{ x: 0, y: -0.5 }, { x: -0.5, y: 0.5 }, { x: 0.5, y: 0.5 },
        { x: 0, y: -0.5 }];
    } else if (kind === 'star' || kind === 'pentagram') {
      var verts = [];
      for (i = 0; i < 5; i++) {
        a = -Math.PI / 2 + (i / 5) * Math.PI * 2;
        verts.push({ x: Math.cos(a) * 0.5, y: Math.sin(a) * 0.5 });
      }
      if (kind === 'pentagram') {
        [0, 2, 4, 1, 3, 0].forEach(function (idx) { raw.push(verts[idx]); });
      } else {
        for (i = 0; i <= 10; i++) {
          var r = (i % 2 === 0) ? 0.5 : 0.22;
          a = -Math.PI / 2 + (i / 10) * Math.PI * 2;
          raw.push({ x: Math.cos(a) * r, y: Math.sin(a) * r });
        }
      }
    } else if (kind === 'heart') {
      for (i = 0; i <= 72; i++) {
        var t = (i / 72) * Math.PI * 2;
        raw.push({
          x: (16 * Math.pow(Math.sin(t), 3)) / 32,
          y: -((13 * Math.cos(t) - 5 * Math.cos(2 * t) -
            2 * Math.cos(3 * t) - Math.cos(4 * t)) + 2.5) / 29
        });
      }
    } else if (kind.indexOf('arrow') === 0) {
      // arrow / arrow2 / arrow3: head-length variants, retraced barbs;
      // arrow4: barbs joined without retracing to the tip.
      var headX = kind === 'arrow2' ? 0.34 : kind === 'arrow3' ? 0.12 : 0.22;
      var spread = kind === 'arrow3' ? 0.3 : 0.24;
      raw = kind === 'arrow4'
        ? [{ x: -0.5, y: 0 }, { x: 0.5, y: 0 }, { x: 0.24, y: -0.24 },
            { x: 0.24, y: 0.24 }]
        : [{ x: -0.5, y: 0 }, { x: 0.5, y: 0 }, { x: headX, y: -spread },
            { x: 0.5, y: 0 }, { x: headX, y: spread }];
    }
    var sampled = resamplePoints(raw, BEAUTIFY_N);
    // Closed shapes are compared aspect-free (a wide rectangle is
    // still a rectangle; the output keeps the trace's own box), so
    // they are bbox-normalised; arrows keep true proportions.
    return kind.indexOf('arrow') === 0
      ? normalizeTrace(sampled) : normalizeBBox(sampled);
  }

  // Aspect-free normalisation for closed shapes: centre on the bbox
  // centre, scale each axis by the bbox size, then RMS-normalise.
  function normalizeBBox(pts) {
    var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    pts.forEach(function (q) {
      minX = Math.min(minX, q.x); maxX = Math.max(maxX, q.x);
      minY = Math.min(minY, q.y); maxY = Math.max(maxY, q.y);
    });
    var w = maxX - minX, h = maxY - minY;
    if (!(w > 0) || !(h > 0)) return null;
    var cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;
    return normalizeTrace(pts.map(function (q) {
      return { x: (q.x - cx) / w, y: (q.y - cy) / h };
    }));
  }

  var BEAUTIFY_TEMPLATES = {};
  ['circle', 'rect', 'triangle', 'star', 'pentagram', 'heart',
   'arrow', 'arrow2', 'arrow3', 'arrow4']
    .forEach(function (kind) { BEAUTIFY_TEMPLATES[kind] = templateTrace(kind); });

  function traceScore(trace, template, closed) {
    // Mean point distance; closed templates try every start offset.
    var n = trace.length;
    var best = Infinity;
    var shifts = closed ? n : 1;
    for (var shift = 0; shift < shifts; shift++) {
      var sum = 0;
      for (var i = 0; i < n; i++) {
        var q = template[(i + shift) % n];
        sum += Math.hypot(trace[i].x - q.x, trace[i].y - q.y);
        if (sum / n >= best) break; // early-out, cannot win
      }
      if (sum / n < best) best = sum / n;
    }
    return best;
  }

  function rotateTrace(trace, deg) {
    var rad = deg * Math.PI / 180;
    var cos = Math.cos(rad), sin = Math.sin(rad);
    return trace.map(function (q) {
      return { x: q.x * cos - q.y * sin, y: q.x * sin + q.y * cos };
    });
  }

  // Sharp-corner count of a resampled trace (direction change over a
  // +/-3 sample window). A circle/ellipse has ~0, a diamond/house
  // outline has 4-5 even though both can score like a circle under
  // template matching — the corner gate keeps those freehand.
  function countCorners(rawSampled, closed) {
    // Smooth first (moving average) so hand jitter on a flat ellipse
    // does not read as corners; true corners survive smoothing.
    var n0 = rawSampled.length;
    var sampled = rawSampled.map(function (q, i) {
      var sx = 0, sy = 0, cnt = 0;
      for (var k = -2; k <= 2; k++) {
        var idx = closed ? (i + k + n0) % n0 : i + k;
        if (idx >= 0 && idx < n0) { sx += rawSampled[idx].x; sy += rawSampled[idx].y; cnt++; }
      }
      return { x: sx / cnt, y: sy / cnt };
    });
    var n = sampled.length;
    var angles = [];
    for (var i = 0; i < n; i++) {
      var a = sampled[closed ? (i - 3 + n) % n : Math.max(0, i - 3)];
      var b = sampled[i];
      var c = sampled[closed ? (i + 3) % n : Math.min(n - 1, i + 3)];
      var v1x = b.x - a.x, v1y = b.y - a.y;
      var v2x = c.x - b.x, v2y = c.y - b.y;
      var m1 = Math.hypot(v1x, v1y), m2 = Math.hypot(v2x, v2y);
      if (!(m1 > 0) || !(m2 > 0)) { angles.push(0); continue; }
      var cos = (v1x * v2x + v1y * v2y) / (m1 * m2);
      angles.push(Math.acos(Math.max(-1, Math.min(1, cos))) * 180 / Math.PI);
    }
    var corners = 0;
    var lastCorner = -10;
    for (var j = 0; j < n; j++) {
      if (angles[j] < 52) continue;
      var isPeak = true;
      for (var k = -3; k <= 3; k++) {
        var idx = closed ? (j + k + n) % n : j + k;
        if (idx >= 0 && idx < n && angles[idx] > angles[j]) { isPeak = false; break; }
      }
      if (isPeak && j - lastCorner >= 5) { corners++; lastCorner = j; }
    }
    return corners;
  }

  // recognizeFreehandShape(points, color, size)
  //   -> { stroke, kind, score } | null
  // stroke is a clean shape stroke in the trace's own coordinates.
  function recognizeFreehandShape(points, color, size) {
    if (!points || points.length < 8) return null;
    var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    var pathLen = 0;
    var i;
    for (i = 0; i < points.length; i++) {
      minX = Math.min(minX, points[i].x); maxX = Math.max(maxX, points[i].x);
      minY = Math.min(minY, points[i].y); maxY = Math.max(maxY, points[i].y);
      if (i > 0) pathLen += Math.hypot(points[i].x - points[i - 1].x,
        points[i].y - points[i - 1].y);
    }
    var w = maxX - minX, h = maxY - minY;
    var diag = Math.hypot(w, h);
    if (diag < 22 || pathLen < 30) return null; // too small to judge
    var first = points[0], last = points[points.length - 1];
    var chord = Math.hypot(last.x - first.x, last.y - first.y);
    var closed = chord < diag * 0.38;

    // Straight line: long chord, tiny deviation from it. (An arrow's
    // barbs deviate far more, and its chord is much shorter than its
    // path, so arrows fall through to template matching.)
    if (!closed && chord > diag * 0.82 && pathLen < chord * 1.18) {
      var maxDev = 0;
      for (i = 0; i < points.length; i++) {
        maxDev = Math.max(maxDev, distToSegment(points[i].x, points[i].y,
          first.x, first.y, last.x, last.y));
      }
      if (maxDev < Math.max(3.5, chord * 0.045)) {
        return {
          kind: 'line', score: maxDev / chord,
          stroke: { tool: 'shape', shape: 'line',
            x1: first.x, y1: first.y, x2: last.x, y2: last.y,
            color: color, size: size }
        };
      }
    }

    var sampled = resamplePoints(points, BEAUTIFY_N);
    var trace = sampled && normalizeTrace(sampled);
    if (!trace) return null;
    var reversed = trace.slice().reverse();

    // Candidate kinds: closed traces match closed shapes (+ arrow drawn
    // back to its tail is rare); open traces match arrow only, unless
    // they nearly close. This stops open handwriting matching a circle.
    var candidates = [];
    function consider(kind, score, rot) {
      candidates.push({ kind: kind === 'pentagram' ? 'star' : kind,
        score: score, rot: rot || 0 });
    }
    function scoreKind(kind, rotations) {
      var isClosed = kind !== 'arrow';
      var templates = isClosed ? [BEAUTIFY_TEMPLATES[kind]]
        : ['arrow', 'arrow2', 'arrow3', 'arrow4'].map(function (k) {
            return BEAUTIFY_TEMPLATES[k];
          });
      var best = Infinity, bestRot = 0;
      rotations.forEach(function (deg) {
        var t1, t2;
        if (isClosed) {
          // Rotate the raw sampled trace first, then aspect-normalise,
          // so a sideways triangle matches the upright template.
          var rotPts = deg ? rotateTrace(sampled, deg) : sampled;
          t1 = normalizeBBox(rotPts);
          t2 = normalizeBBox(rotPts.slice().reverse());
        } else {
          t1 = deg ? rotateTrace(trace, deg) : trace;
          t2 = deg ? rotateTrace(reversed, deg) : reversed;
        }
        if (!t1 || !t2) return;
        templates.forEach(function (template) {
          var sc = Math.min(traceScore(t1, template, isClosed),
            traceScore(t2, template, isClosed));
          if (sc < best) { best = sc; bestRot = deg; }
        });
      });
      consider(kind, best, bestRot);
    }
    if (closed) {
      scoreKind('circle', [0]);
      scoreKind('rect', [0]);
      scoreKind('triangle', [0, 90, 180, 270]);
      scoreKind('star', [0]);
      scoreKind('pentagram', [0]);
      scoreKind('heart', [0]);
    }
    scoreKind('arrow', [0, 15, 30, 45, 60, 75, 90, 105, 120, 135, 150, 165,
      180, 195, 210, 225, 240, 255, 270, 285, 300, 315, 330, 345]);

    candidates.sort(function (a, b) { return a.score - b.score; });
    var best = candidates[0];
    // Runner-up of a DIFFERENT kind (star vs pentagram is one kind).
    var runner = null;
    for (i = 1; i < candidates.length; i++) {
      if (candidates[i].kind !== best.kind) { runner = candidates[i]; break; }
    }
    if (!best || best.score > BEAUTIFY_MAX_SCORE) return null;
    var corners = countCorners(sampled, closed);
    if (best.kind === 'circle' && corners >= 3) return null;
    if (best.kind === 'heart' && corners >= 5) return null;
    if (runner && best.score > runner.score * BEAUTIFY_MARGIN &&
        best.score > 0.13) return null; // ambiguous: leave it freehand

    var stroke;
    if (best.kind === 'arrow') {
      // Tail = trace start, tip = farthest point from the start.
      var tip = first, tipDist = -1;
      points.forEach(function (q) {
        var d = Math.hypot(q.x - first.x, q.y - first.y);
        if (d > tipDist) { tipDist = d; tip = q; }
      });
      if (tipDist < 24) return null;
      stroke = { tool: 'shape', shape: 'arrow',
        x1: first.x, y1: first.y, x2: tip.x, y2: tip.y,
        color: color, size: size };
    } else {
      stroke = { tool: 'shape', shape: best.kind,
        x1: minX, y1: minY, x2: maxX, y2: maxY,
        color: color, size: size };
      // Template was matched after rotating the TRACE by best.rot, so
      // the clean shape itself is rotated the opposite way. Triangle
      // rotations are quarter turns; normalise into (-180, 180].
      if (best.rot) {
        var rot = -best.rot;
        while (rot <= -180) rot += 360;
        while (rot > 180) rot -= 360;
        if (rot) stroke.rot = rot;
      }
    }
    return { kind: best.kind, score: best.score, stroke: stroke,
      corners: corners,
      runnerUp: runner ? { kind: runner.kind, score: runner.score } : null };
  }

  // Pencil: thinner than pen, pressure -> width + darkness.
  // Default settings give the original 0.22..0.72 x size range.
  function pencilWidth(size, p, settings) {
    var s = normalizePenSettings(settings);
    var lo = (s.minWidth / 100) * 0.55, hi = (s.maxWidth / 100) * 0.72;
    return Math.max(0.4, size * (lo + (hi - lo) * clamp(p, 0, 1)));
  }
  function pencilAlpha(p) { return 0.18 + 0.38 * p; } // per main pass

  // Deterministic 0..1 hash for pencil grain (same on every render).
  function grainRand(seed) {
    var x = Math.sin(seed * 127.1 + 311.7) * 43758.5453;
    return x - Math.floor(x);
  }

  // Ink pen target width: strong pressure curve, velocity thins the line.
  // velocity in page px per ms (slow handwriting ~0.1-0.5, fast flick ~2+).
  function inkTargetWidth(size, p, velocity, settings) {
    var s = normalizePenSettings(settings);
    var lo = (s.minWidth / 100) * 0.45, hi = (s.maxWidth / 100) * 1.53;
    var pressureFactor = lo + (hi - lo) * Math.pow(clamp(p, 0, 1), 1.4);
    var velocityFactor = clamp(1.3 - 0.38 * Math.max(0, velocity || 0), 0.45, 1.3);
    return Math.max(0.35, size * pressureFactor * velocityFactor);
  }

  // Full deterministic ink widths for a point list (used when w is absent,
  // and to finalise taper). Includes smoothing + start/end taper.
  function computeInkWidths(points, size, settings) {
    var widths = [];
    var cumLen = 0;
    var totalLen = 0;
    var i, dx, dy, dist, dt, vel, target;
    for (i = 1; i < points.length; i++) {
      totalLen += Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
    }
    for (i = 0; i < points.length; i++) {
      var p = points[i].p != null ? points[i].p : 0.5;
      if (i === 0) {
        widths.push(inkTargetWidth(size, p, 0, settings) * 0.3); // tapered entry
        continue;
      }
      dx = points[i].x - points[i - 1].x;
      dy = points[i].y - points[i - 1].y;
      dist = Math.hypot(dx, dy);
      cumLen += dist;
      dt = (points[i].t != null && points[i - 1].t != null)
        ? Math.max(1, points[i].t - points[i - 1].t) : 16;
      vel = dist / dt;
      target = inkTargetWidth(size, p, vel, settings);
      var smoothed = widths[i - 1] * 0.55 + target * 0.45;
      // start taper over the first ~18px, end taper over the last ~18px
      var taper = Math.min(clamp(cumLen / 18, 0.25, 1),
        clamp((totalLen - cumLen) / 18, 0.2, 1));
      widths.push(Math.max(0.3, smoothed * (i === points.length - 1 ? Math.min(taper, 0.45) : taper)));
    }
    if (points.length === 1) {
      widths[0] = inkTargetWidth(size, points[0].p != null ? points[0].p : 0.5, 0, settings) * 0.6;
    }
    return widths;
  }


  // ---------------------------------------------------------- calligraphy
  // Nib styles. angle = nib-edge angle (degrees from horizontal);
  // contrast = how directional the width is (1 = flat nib: broad
  // across the edge, hairline along it; 0 = round brush, direction
  // does not matter); pressureBase/Range/Exp shape the pressure
  // response; hueShift = degrees the ink hue travels from slow to
  // fast writing; cap = line cap that suits the nib.
  var CALLIGRAPHY_NIBS = [
    { id: 'flat', label: 'Flat nib', angle: 35, contrast: 0.88, widthScale: 2.7,
      pressureBase: 0.55, pressureRange: 0.75, pressureExp: 1.1, hueShift: 28, cap: 'butt' },
    { id: 'italic', label: 'Italic nib', angle: 15, contrast: 0.8, widthScale: 2.45,
      pressureBase: 0.6, pressureRange: 0.65, pressureExp: 1.0, hueShift: 24, cap: 'butt' },
    { id: 'brush', label: 'Brush pen', angle: 0, contrast: 0.12, widthScale: 3.3,
      pressureBase: 0.16, pressureRange: 1.5, pressureExp: 1.5, hueShift: 36, cap: 'round' },
    { id: 'chisel', label: 'Chisel marker', angle: 55, contrast: 0.94, widthScale: 3.1,
      pressureBase: 0.8, pressureRange: 0.4, pressureExp: 0.8, hueShift: 18, cap: 'butt' },
    { id: 'pointed', label: 'Pointed flex', angle: 45, contrast: 0.3, widthScale: 2.3,
      pressureBase: 0.1, pressureRange: 1.7, pressureExp: 1.8, hueShift: 42, cap: 'round' },
  ];
  function calligraphyNib(id) {
    for (var i = 0; i < CALLIGRAPHY_NIBS.length; i++) {
      if (CALLIGRAPHY_NIBS[i].id === id) return CALLIGRAPHY_NIBS[i];
    }
    return CALLIGRAPHY_NIBS[0];
  }

  function hexToHsl(hex) {
    var m = /^#?([0-9a-f]{6})$/i.exec(String(hex || ''));
    if (!m) return { h: 330, s: 0.45, l: 0.35 };
    var n = parseInt(m[1], 16);
    var r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
    var max = Math.max(r, g, b), min = Math.min(r, g, b);
    var l = (max + min) / 2;
    if (max === min) return { h: 0, s: 0, l: l };
    var d = max - min;
    var sat = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    var h;
    if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) * 60;
    else if (max === g) h = ((b - r) / d + 2) * 60;
    else h = ((r - g) / d + 4) * 60;
    return { h: h, s: sat, l: l };
  }
  function hslToHex(h, s, l) {
    h = ((h % 360) + 360) % 360;
    s = clamp(s, 0, 1); l = clamp(l, 0.02, 0.96);
    var c = (1 - Math.abs(2 * l - 1)) * s;
    var x = c * (1 - Math.abs(((h / 60) % 2) - 1));
    var m = l - c / 2;
    var rgb = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x]
      : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
    return '#' + rgb.map(function (v) {
      var hex = Math.round((v + m) * 255).toString(16);
      return hex.length === 1 ? '0' + hex : hex;
    }).join('').toUpperCase();
  }

  // Ink colour at a writing speed (page px per ms) and pressure:
  // slow + pressed = deep and saturated (ink pooling), fast = lighter
  // with the hue travelling by the nib's hueShift, so a stroke that
  // changes pace shows a visible gradient along its length.
  function calligraphyInkColor(baseColor, velocity, pressure, nibId) {
    var nib = calligraphyNib(nibId);
    var hsl = hexToHsl(baseColor);
    var speed = clamp((velocity || 0) / 0.85, 0, 1); // ~0.85 px/ms = fast flick (handwriting ~0.1-0.4)
    var p = clamp(pressure == null ? 0.5 : pressure, 0, 1);
    var hue = hsl.h + nib.hueShift * speed;
    var sat = clamp(hsl.s + 0.09 * (1 - speed) - 0.05 * speed, hsl.s * 0.8, 1);
    // Keep near-neutral inks (black/grey/white) from going pastel:
    // only shift lightness a little when there is little colour.
    var lightSwing = 0.02 + 0.1 * Math.min(1, hsl.s * 2.2);
    var light = hsl.l - lightSwing * (1 - speed) * 0.55
      + lightSwing * speed - 0.035 * p * Math.min(1, hsl.s * 2 + 0.3);
    return hslToHex(hue, sat, light);
  }

  // Width of a calligraphy stroke moving in direction `angleRad`
  // (segment direction) at the given pressure/velocity.
  function calligraphyWidth(size, pressure, velocity, angleRad, nibId) {
    var nib = calligraphyNib(nibId);
    var p = clamp(pressure == null ? 0.5 : pressure, 0, 1);
    var pressureFactor = nib.pressureBase +
      nib.pressureRange * Math.pow(p, nib.pressureExp);
    var diff = (angleRad || 0) - nib.angle * Math.PI / 180;
    var across = Math.abs(Math.sin(diff)); // 1 = across the nib edge
    var directional = (1 - nib.contrast) + nib.contrast * Math.pow(across, 0.85);
    var velocityFactor = clamp(1.12 - 0.22 * Math.max(0, velocity || 0), 0.6, 1.12);
    return Math.max(0.35, size * nib.widthScale * pressureFactor * directional * velocityFactor);
  }

  // Bake {w, c} for every point of a calligraphy stroke (deterministic;
  // used live, on pointer-up for the end taper, and to render strokes
  // that were stored without w/c). Velocity is EMA-smoothed so the
  // colour gradient flows instead of jittering per sample.
  function computeCalligraphyPoints(points, size, nibId, baseColor) {
    var out = [];
    var totalLen = 0, cumLen = 0, smoothVel = 0;
    var i, dx, dy, dist, dt, vel;
    for (i = 1; i < points.length; i++) {
      totalLen += Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
    }
    for (i = 0; i < points.length; i++) {
      var p = points[i].p != null ? points[i].p : 0.5;
      var angle = 0;
      if (i > 0) {
        dx = points[i].x - points[i - 1].x;
        dy = points[i].y - points[i - 1].y;
        dist = Math.hypot(dx, dy);
        cumLen += dist;
        dt = (points[i].t != null && points[i - 1].t != null)
          ? Math.max(1, points[i].t - points[i - 1].t) : 16;
        vel = dist / dt;
        smoothVel = i === 1 ? vel : smoothVel * 0.55 + vel * 0.45;
        angle = Math.atan2(dy, dx);
      } else if (points.length > 1) {
        angle = Math.atan2(points[1].y - points[0].y, points[1].x - points[0].x);
      }
      var target = calligraphyWidth(size, p, smoothVel, angle, nibId);
      var w = i === 0 ? target * 0.45 : out[i - 1].w * 0.5 + target * 0.5;
      var taper = Math.min(clamp(cumLen / 16, 0.3, 1),
        clamp((totalLen - cumLen) / 16, 0.25, 1));
      if (points.length > 1) w = Math.max(0.3, w * (i === points.length - 1 ? Math.min(taper, 0.5) : taper));
      out.push({
        w: w,
        c: calligraphyInkColor(baseColor, smoothVel, p, nibId),
        v: smoothVel,
      });
    }
    return out;
  }

  // Ruler: infinite edge line through (ruler.x, ruler.y) at ruler.angle.
  function projectOntoRuler(px, py, ruler) {
    var ux = Math.cos(ruler.angle), uy = Math.sin(ruler.angle);
    var t = (px - ruler.x) * ux + (py - ruler.y) * uy;
    return { x: ruler.x + t * ux, y: ruler.y + t * uy };
  }
  function distanceToRuler(px, py, ruler) {
    var q = projectOntoRuler(px, py, ruler);
    return Math.hypot(px - q.x, py - q.y);
  }

  // Zoom-box coordinate mapping (pure).
  function zoomBoxToPagePoint(rect, scale, pt) {
    return { x: rect.x + pt.x / scale, y: rect.y + pt.y / scale };
  }
  function pageToZoomBoxPoint(rect, scale, pt) {
    return { x: (pt.x - rect.x) * scale, y: (pt.y - rect.y) * scale };
  }

  // ---------------------------------------------------------------- engine

  function DrawEngine(canvas, opts) {
    if (!canvas) throw new Error('DrawEngine: canvas is required');
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.opts = opts || {};

    this.tool = 'pen';
    this.calligraphyNib = 'flat';
    this.color = '#111111';
    this.size = 3;
    this.penSettings = normalizePenSettings(this.opts.penSettings);
    this.zoom = 1;
    this.pageW = DEFAULT_PAGE_W;
    this.pageH = DEFAULT_PAGE_H;

    this.strokes = [];
    this.stickers = [];
    this._stickerImages = {}; // content -> HTMLImageElement (loading/loaded)
    this._history = [[]]; // snapshots of stroke arrays
    this._historyIndex = 0;

    this._drawing = false; // a pen-like stroke is in progress
    this._current = null; // stroke being drawn
    this._guidedByRuler = false;
    this._erasing = false; // an eraser gesture is in progress
    this._eraseChanged = false;
    this._eraseLast = null; // last eraser position (capsule sweep)
    this._eraseRadius = null; // gesture radius override (zoom box)

    this._shapeDrag = null; // {shape, points, snapped, holdTimer, anchorX, anchorY, lastMoveAt}
    this._lassoLoop = null; // points while looping
    this._selection = []; // selected stroke indices (transient)
    this._selectionMove = null; // {startX,startY,dx,dy,base,applied}
    this._ruler = null; // {x,y,angle,length,visible} (transient)
    this._rulerDrag = null;
    this._prevPenTool = 'pen';
    this._zoomBox = null; // {rect, scale, el, detach}
    this._beautify = this.opts.beautify === true; // shape recognition: opt-in only

    this._changeTimer = null;
    this._paintPending = false;
    this._eraserCursor = null;
    this._overlay = null; // preview canvas (shape/lasso/selection/ruler)

    canvas.style.touchAction = 'none';
    canvas.style.userSelect = 'none';
    canvas.style.webkitUserSelect = 'none';

    this._applyCanvasSize();

    var self = this;
    canvas.addEventListener('pointerdown', function (e) { self._onPointerDown(e); });
    canvas.addEventListener('pointermove', function (e) { self._onPointerMove(e); });
    canvas.addEventListener('pointerup', function (e) { self._onPointerUp(e); });
    canvas.addEventListener('pointercancel', function (e) { self._onPointerUp(e); });
    canvas.addEventListener('pointerleave', function (e) { self._onPointerLeave(e); });
    if (typeof document !== 'undefined' && document.addEventListener) {
      document.addEventListener('keydown', function (e) { self._onKeyDown(e); });
    }
  }

  // ---------------------------------------------------------------- config

  DrawEngine.prototype.setTool = function (tool) {
    if (TOOLS.indexOf(tool) === -1) return;
    if (PEN_LIKE[tool]) this._prevPenTool = tool;
    if (tool !== this.tool) {
      this._cancelGestures();
      if (tool !== 'lasso') this._setSelection([]);
      // Ruler persists across pen-like tools; other tools put it away.
      if (!PEN_LIKE[tool] && tool !== 'ruler') this.hideRuler();
    }
    this.tool = tool;
    this._updateEraserCursor();
    this._refreshOverlay();
  };

  DrawEngine.prototype.getTool = function () { return this.tool; };

  DrawEngine.prototype.setCalligraphyNib = function (id) {
    this.calligraphyNib = calligraphyNib(id).id;
    return this.calligraphyNib;
  };
  DrawEngine.prototype.getCalligraphyNib = function () { return this.calligraphyNib; };

  DrawEngine.prototype.setColor = function (cssColor) {
    if (typeof cssColor === 'string' && cssColor) this.color = cssColor;
  };

  DrawEngine.prototype.setSize = function (px) {
    px = Number(px);
    if (isFinite(px)) this.size = Math.max(1, Math.min(40, px));
    this._updateEraserCursor();
  };

  DrawEngine.prototype.setPenSettings = function (settings) {
    this.penSettings = normalizePenSettings(settings);
    return this.getPenSettings();
  };
  DrawEngine.prototype.getPenSettings = function () {
    return {
      smoothness: this.penSettings.smoothness,
      pressure: this.penSettings.pressure,
      minWidth: this.penSettings.minWidth,
      maxWidth: this.penSettings.maxWidth
    };
  };
  // Shape recognition toggle (pen/pencil/inkpen strokes that trace a
  // recognisable shape snap clean on release). Default OFF; hosts
  // persist the user's choice and call this on startup/change.
  DrawEngine.prototype.setBeautify = function (on) { this._beautify = !!on; };
  DrawEngine.prototype.isBeautify = function () { return !!this._beautify; };

  DrawEngine.prototype.setZoom = function (z) {
    z = Number(z);
    if (!isFinite(z) || z <= 0) return;
    this.zoom = Math.max(0.25, Math.min(4, z));
    this._applyCanvasSize();
    this.redraw();
  };

  DrawEngine.prototype.resize = function (pageW, pageH) {
    pageW = Number(pageW);
    pageH = Number(pageH);
    if (isFinite(pageW) && pageW > 0) this.pageW = pageW;
    if (isFinite(pageH) && pageH > 0) this.pageH = pageH;
    this._applyCanvasSize();
    this.redraw();
  };

  // ------------------------------------------------------------- strokes I/O

  // loadStrokes(strokes[, stickers]) — second arg optional (v1 compatible).
  DrawEngine.prototype.loadStrokes = function (strokes, stickers) {
    // A gesture left open by a lost pointerup must not leak into the
    // freshly loaded page: an erase ending after the load would push
    // a bogus history step, and a half-drawn stroke would land here.
    if (this._shapeDrag && this._shapeDrag.holdTimer) {
      clearTimeout(this._shapeDrag.holdTimer);
    }
    this._erasing = false;
    this._eraseChanged = false;
    this._eraseLast = null;
    this._eraseRadius = null;
    this._drawing = false;
    this._current = null;
    this._shapeDrag = null;
    this._lassoLoop = null;
    this._selectionMove = null;
    this._rulerDrag = null;
    this.strokes = cloneStrokes(strokes);
    if (stickers !== undefined) this.stickers = cloneStrokes(stickers);
    this._history = [cloneStrokes(this.strokes)];
    this._historyIndex = 0;
    this._setSelection([]);
    this.redraw();
    // Loading is not an edit: no onChange (hosts that pool sheets
    // mount pages while scrolling and must not dirty/save them),
    // and drop any pending change notice from the previous page.
    if (this._changeTimer) { clearTimeout(this._changeTimer); this._changeTimer = null; }
  };

  DrawEngine.prototype.getStrokes = function () {
    return cloneStrokes(this.strokes);
  };

  DrawEngine.prototype.setStickers = function (stickers) {
    this.stickers = cloneStrokes(stickers);
    this.redraw();
  };

  DrawEngine.prototype.getStickers = function () {
    return cloneStrokes(this.stickers);
  };

  /* Append one finished stroke as its own undo step, keeping the
     existing history (hosts that draw outside the engine's pointer
     handling — the zoom box — must use this, not loadStrokes, which
     resets history and would make earlier erases un-undoable). */
  DrawEngine.prototype.addStroke = function (stroke) {
    if (!stroke) return false;
    if (this._erasing) this.endEraseGesture();
    this.strokes.push(cloneStrokes([stroke])[0]);
    this._pushHistory();
    this.redraw();
    this._scheduleChange();
    return true;
  };

  DrawEngine.prototype.clear = function () {
    if (this._erasing) this.endEraseGesture();
    if (this.strokes.length === 0) return;
    this.strokes = [];
    this._setSelection([]);
    this._pushHistory();
    this.redraw();
    this._scheduleChange();
  };

  // ---------------------------------------------------------------- history

  DrawEngine.prototype._pushHistory = function () {
    // Drop any redo states ahead of the current index.
    this._history.length = this._historyIndex + 1;
    this._history.push(cloneStrokes(this.strokes));
    if (this._history.length > HISTORY_CAP) {
      this._history.shift();
    }
    this._historyIndex = this._history.length - 1;
    if (typeof this.opts.onCommit === 'function') {
      try { this.opts.onCommit(this); } catch (err) { /* host error */ }
    }
  };

  /* History export/import so a host that unmounts a page (the
     continuous-scroll column pools sheets) can restore its undo
     stack when the page is mounted again. Import only applies when
     the current strokes still match the snapshot at the index. */
  DrawEngine.prototype.exportHistory = function () {
    if (this._erasing) this.endEraseGesture();
    return {
      history: this._history.map(function (snap) { return cloneStrokes(snap); }),
      index: this._historyIndex,
    };
  };

  DrawEngine.prototype.importHistory = function (state) {
    if (!state || !Array.isArray(state.history) || !state.history.length) {
      return false;
    }
    var index = Math.max(0, Math.min(state.history.length - 1,
      Number(state.index) || 0));
    if (JSON.stringify(state.history[index]) !== JSON.stringify(this.strokes)) {
      return false;
    }
    this._history = state.history.map(function (snap) {
      return cloneStrokes(snap);
    });
    this._historyIndex = index;
    return true;
  };

  DrawEngine.prototype.undo = function () {
    // Undo pressed mid-erase (Cmd+Z with the pen still down, or a
    // gesture whose pointerup was lost): close the gesture first so
    // it becomes a history step, then undo exactly that step.
    if (this._erasing) this.endEraseGesture();
    if (!this.canUndo()) return;
    this._historyIndex--;
    this.strokes = cloneStrokes(this._history[this._historyIndex]);
    this._setSelection([]);
    this.redraw();
    this._scheduleChange();
  };

  DrawEngine.prototype.redo = function () {
    if (this._erasing) this.endEraseGesture();
    if (!this.canRedo()) return;
    this._historyIndex++;
    this.strokes = cloneStrokes(this._history[this._historyIndex]);
    this._setSelection([]);
    this.redraw();
    this._scheduleChange();
  };

  DrawEngine.prototype.canUndo = function () {
    return this._historyIndex > 0;
  };

  DrawEngine.prototype.canRedo = function () {
    return this._historyIndex < this._history.length - 1;
  };

  // ------------------------------------------------------------------ sizing

  DrawEngine.prototype._dpr = function () {
    if (typeof window !== 'undefined' && window.devicePixelRatio) {
      return window.devicePixelRatio;
    }
    return 1;
  };

  DrawEngine.prototype._applyCanvasSize = function () {
    var dpr = this._dpr();
    var scale = this.zoom * dpr;
    this.canvas.width = Math.max(1, Math.round(this.pageW * scale));
    this.canvas.height = Math.max(1, Math.round(this.pageH * scale));
    // The CSS size is ALWAYS the full page (pageW x pageH), at any
    // zoom: the host scales the whole sheet (transform on the page
    // wrap), and zoom only raises the backing-store resolution so
    // ink stays crisp. Sizing the canvas style by zoom as well
    // double-applied it — at the default 82% zoom the ink canvas
    // covered only the top-left 82% of the paper and strokes were
    // cut off before the right/bottom edges (and past 100% zoom
    // the far edges were unreachable entirely).
    this.canvas.style.width = this.pageW + 'px';
    this.canvas.style.height = this.pageH + 'px';
    this._syncOverlaySize();
  };

  DrawEngine.prototype._setTransform = function (ctx) {
    var scale = this.zoom * this._dpr();
    (ctx || this.ctx).setTransform(scale, 0, 0, scale, 0, 0);
  };

  // ------------------------------------------------------- preview overlay
  // A transparent canvas stacked exactly over the draw canvas, created by
  // the engine (like the eraser cursor div), so previews / selection /
  // ruler never touch the ink canvas and never appear in exports.

  DrawEngine.prototype._ensureOverlay = function () {
    if (this._overlay) return this._overlay;
    if (typeof document === 'undefined' || !document.createElement) return null;
    var parent = this.canvas.parentNode;
    if (!parent) return null;
    if (typeof window !== 'undefined' && window.getComputedStyle &&
        window.getComputedStyle(parent).position === 'static') {
      parent.style.position = 'relative';
    }
    var el = document.createElement('canvas');
    el.style.position = 'absolute';
    el.style.pointerEvents = 'none';
    el.style.zIndex = '6';
    el.style.touchAction = 'none';
    parent.appendChild(el);
    this._overlay = el;
    this._syncOverlaySize();
    return el;
  };

  DrawEngine.prototype._syncOverlaySize = function () {
    if (!this._overlay) return;
    this._overlay.width = this.canvas.width;
    this._overlay.height = this.canvas.height;
    this._overlay.style.width = this.canvas.style.width;
    this._overlay.style.height = this.canvas.style.height;
    this._overlay.style.left = (this.canvas.offsetLeft || 0) + 'px';
    this._overlay.style.top = (this.canvas.offsetTop || 0) + 'px';
  };

  // Repaint overlay: ruler (bottom) + selection box + optional transient
  // preview drawn by the callback. No-op without DOM (tests) or when
  // there is nothing to show and no overlay exists yet.
  DrawEngine.prototype._refreshOverlay = function (transient) {
    var hasContent = !!transient || this._selection.length > 0 ||
      (this._ruler && this._ruler.visible);
    if (!hasContent && !this._overlay) return;
    var el = this._ensureOverlay();
    if (!el) return;
    if (el.width !== this.canvas.width || el.height !== this.canvas.height ||
        el.style.left !== (this.canvas.offsetLeft || 0) + 'px' ||
        el.style.top !== (this.canvas.offsetTop || 0) + 'px') {
      this._syncOverlaySize();
    }
    var ctx = el.getContext('2d');
    this._setTransform(ctx);
    ctx.clearRect(0, 0, this.pageW, this.pageH);
    if (this._ruler && this._ruler.visible) this._drawRuler(ctx, this._ruler);
    if (this._selection.length > 0) {
      var mv = this._selectionMove;
      this._drawSelectionBox(ctx, mv ? mv.dx : 0, mv ? mv.dy : 0);
    }
    if (transient) transient(ctx);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    if (ctx.setLineDash) ctx.setLineDash([]);
  };

  // ------------------------------------------------------------------ drawing

  DrawEngine.prototype._strokeWidth = function (stroke, pressure) {
    if (stroke.tool === 'highlighter') {
      return stroke.size * 3;
    }
    if (stroke.tool === 'pencil') {
      return pencilWidth(stroke.size, pressure, stroke.pen);
    }
    return penWidth(stroke.size, pressure, stroke.pen);
  };

  DrawEngine.prototype._applyStrokeStyle = function (stroke, ctx) {
    ctx = ctx || this.ctx;
    if (stroke.tool === 'highlighter') {
      // Opaque on the highlight layer; alpha applied once at composite.
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
    } else if (stroke.tool === 'calligraphy') {
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
    } else if (stroke.tool === 'inkpen') {
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 0.96;
    } else {
      // pen, pencil (alpha set per segment), shape
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
    }
    ctx.strokeStyle = stroke.color;
    ctx.lineCap = stroke.tool === 'calligraphy'
      ? calligraphyNib(stroke.nib).cap : 'round';
    ctx.lineJoin = 'round';
  };

  // One quadratic segment (i-1 -> i through midpoints). Shared by full
  // redraw and incremental painting so both produce identical pixels.
  // inkWidths: precomputed widths for inkpen strokes without stored w.
  DrawEngine.prototype._drawSegment = function (stroke, i, ctx, inkWidths) {
    ctx = ctx || this.ctx;
    var pts = stroke.points;
    var prev = pts[i - 1];
    var cur = pts[i];
    var mx = (prev.x + cur.x) / 2;
    var my = (prev.y + cur.y) / 2;
    var pmx = i === 1 ? prev.x : (pts[i - 2].x + prev.x) / 2;
    var pmy = i === 1 ? prev.y : (pts[i - 2].y + prev.y) / 2;
    var p = cur.p != null ? cur.p : 0.5;

    if (stroke.tool === 'pencil') {
      // Graphite grain: main pass + two deterministically jittered side
      // passes at lower alpha + a couple of speckles. Seed depends only on
      // segment index and coordinates => reload renders identically.
      var seed = i * 1000 + Math.round(prev.x * 10) + Math.round(prev.y * 10) * 7 +
        Math.round(cur.x * 10) * 13 + Math.round(cur.y * 10) * 17;
      var baseAlpha = pencilAlpha(p);
      ctx.lineWidth = pencilWidth(stroke.size, p, stroke.pen);
      for (var pass = 0; pass < 3; pass++) {
        var ox = pass === 0 ? 0 : (grainRand(seed + pass * 31) - 0.5) * 1.6;
        var oy = pass === 0 ? 0 : (grainRand(seed + pass * 57) - 0.5) * 1.6;
        ctx.globalAlpha = pass === 0 ? baseAlpha : baseAlpha * 0.55;
        ctx.beginPath();
        ctx.moveTo(pmx + ox, pmy + oy);
        ctx.quadraticCurveTo(prev.x + ox, prev.y + oy, mx + ox, my + oy);
        ctx.stroke();
      }
      var segLen = Math.hypot(cur.x - prev.x, cur.y - prev.y);
      if (segLen > 3) {
        ctx.fillStyle = stroke.color;
        for (var k = 0; k < 2; k++) {
          var tt = grainRand(seed + 101 + k * 43);
          var sx = pmx + (mx - pmx) * tt + (grainRand(seed + 211 + k) - 0.5) * 2.2;
          var sy = pmy + (my - pmy) * tt + (grainRand(seed + 307 + k) - 0.5) * 2.2;
          ctx.globalAlpha = baseAlpha * 0.7;
          ctx.beginPath();
          ctx.moveTo(sx, sy);
          ctx.lineTo(sx + 0.6, sy);
          ctx.stroke();
        }
      }
      return;
    }

    if (stroke.tool === 'calligraphy') {
      // Filled ribbon quad (flat nib edge, no butt-cap ribbing) plus a
      // joint disc so direction changes leave no notch. Full redraw
      // uses shared per-point offsets and is perfectly continuous;
      // this live path matches it closely and pointer-up redraws.
      var baked = inkWidths && inkWidths[i];
      var bakedPrev = inkWidths && inkWidths[i - 1];
      var wCur = cur.w != null ? cur.w
        : (baked ? baked.w : calligraphyWidth(stroke.size, p, 0.3, 0, stroke.nib));
      var wPrev = prev.w != null ? prev.w : (bakedPrev ? bakedPrev.w : wCur);
      var segDx = cur.x - prev.x, segDy = cur.y - prev.y;
      var segLen = Math.hypot(segDx, segDy) || 1;
      var nx = -segDy / segLen, ny = segDx / segLen;
      ctx.fillStyle = cur.c || (baked && baked.c) || stroke.color;
      ctx.beginPath();
      ctx.moveTo(prev.x + nx * wPrev / 2, prev.y + ny * wPrev / 2);
      ctx.lineTo(cur.x + nx * wCur / 2, cur.y + ny * wCur / 2);
      ctx.lineTo(cur.x - nx * wCur / 2, cur.y - ny * wCur / 2);
      ctx.lineTo(prev.x - nx * wPrev / 2, prev.y - ny * wPrev / 2);
      ctx.closePath();
      ctx.fill();
      if (ctx.arc) {
        ctx.beginPath();
        ctx.arc(prev.x, prev.y, wPrev / 2, 0, Math.PI * 2);
        ctx.fill();
      }
      return;
    }
    if (stroke.tool === 'inkpen') {
      ctx.lineWidth = cur.w != null ? cur.w
        : (inkWidths ? inkWidths[i] : inkTargetWidth(stroke.size, p, 0.3, stroke.pen));
    } else {
      ctx.lineWidth = this._strokeWidth(stroke, p);
    }
    ctx.beginPath();
    ctx.moveTo(pmx, pmy);
    ctx.quadraticCurveTo(prev.x, prev.y, mx, my);
    ctx.stroke();
  };

  // Draw one stroke fully (used by redraw()).
  DrawEngine.prototype._drawStroke = function (stroke, ctx) {
    ctx = ctx || this.ctx;
    if (stroke.tool === 'shape') {
      this._drawShape(stroke, ctx);
      return;
    }
    var pts = stroke.points;
    if (!pts || pts.length === 0) return;
    this._applyStrokeStyle(stroke, ctx);
    var inkWidths = null;
    if (stroke.tool === 'inkpen' && pts.some(function (q) { return q.w == null; })) {
      inkWidths = computeInkWidths(pts, stroke.size, stroke.pen);
    }
    if (stroke.tool === 'calligraphy' &&
        pts.some(function (q) { return q.w == null || q.c == null; })) {
      inkWidths = computeCalligraphyPoints(pts, stroke.size, stroke.nib, stroke.color);
    }
    if (pts.length === 1) {
      var p0 = pts[0].p != null ? pts[0].p : 0.5;
      if (stroke.tool === 'pencil') ctx.globalAlpha = pencilAlpha(p0);
      if (stroke.tool === 'calligraphy') {
        ctx.fillStyle = pts[0].c || (inkWidths && inkWidths[0].c) || stroke.color;
        if (ctx.arc) {
          ctx.beginPath();
          ctx.arc(pts[0].x, pts[0].y,
            Math.max(0.4, (pts[0].w != null ? pts[0].w : inkWidths[0].w) / 2), 0, Math.PI * 2);
          ctx.fill();
          return;
        }
        ctx.strokeStyle = ctx.fillStyle;
        ctx.lineWidth = pts[0].w != null ? pts[0].w : inkWidths[0].w;
      } else {
        ctx.lineWidth = stroke.tool === 'inkpen'
          ? (pts[0].w != null ? pts[0].w : inkWidths[0])
          : this._strokeWidth(stroke, p0);
      }
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      ctx.lineTo(pts[0].x + 0.01, pts[0].y);
      ctx.stroke();
      return;
    }
    if (stroke.tool === 'calligraphy') {
      // Continuous ribbon: per-point offsets from the averaged
      // direction, one filled quad per segment in that point's ink
      // colour — flat edges, smooth joints, visible speed gradient.
      var widths = pts.map(function (q, idx) {
        return q.w != null ? q.w : inkWidths[idx].w;
      });
      var offsets = pts.map(function (q, idx) {
        var a = pts[Math.max(0, idx - 1)], b = pts[Math.min(pts.length - 1, idx + 1)];
        var dx = b.x - a.x, dy = b.y - a.y;
        var len = Math.hypot(dx, dy) || 1;
        return { x: -dy / len * widths[idx] / 2, y: dx / len * widths[idx] / 2 };
      });
      for (var sIdx = 1; sIdx < pts.length; sIdx++) {
        var pa = pts[sIdx - 1], pb = pts[sIdx];
        var oa = offsets[sIdx - 1], ob = offsets[sIdx];
        ctx.fillStyle = pb.c || (inkWidths && inkWidths[sIdx].c) || stroke.color;
        ctx.beginPath();
        ctx.moveTo(pa.x + oa.x, pa.y + oa.y);
        ctx.lineTo(pb.x + ob.x, pb.y + ob.y);
        ctx.lineTo(pb.x - ob.x, pb.y - ob.y);
        ctx.lineTo(pa.x - oa.x, pa.y - oa.y);
        ctx.closePath();
        ctx.fill();
        // Stroke the quad in its own colour: kills hairline
        // antialiasing seams between neighbouring quads.
        ctx.strokeStyle = ctx.fillStyle;
        ctx.lineWidth = 1;
        ctx.lineJoin = 'round';
        ctx.stroke();
      }
      return;
    }
    // Quadratic smoothing through midpoints; width follows pressure per
    // segment so the stroke tapers like a real pen.
    for (var i = 1; i < pts.length; i++) {
      this._drawSegment(stroke, i, ctx, inkWidths);
    }
    // Tail: last point to its exact end so fast strokes don't fall short.
    var last = pts[pts.length - 1];
    var secondLast = pts[pts.length - 2];
    var lp = last.p != null ? last.p : 0.5;
    if (stroke.tool === 'pencil') ctx.globalAlpha = pencilAlpha(lp);
    if (stroke.tool === 'calligraphy') {
      var tailBaked = inkWidths && inkWidths[pts.length - 1];
      ctx.strokeStyle = last.c || (tailBaked && tailBaked.c) || stroke.color;
      ctx.lineWidth = last.w != null ? last.w : tailBaked.w;
    } else {
      ctx.lineWidth = stroke.tool === 'inkpen'
        ? (last.w != null ? last.w : inkWidths[pts.length - 1])
        : this._strokeWidth(stroke, lp);
    }
    ctx.beginPath();
    ctx.moveTo((secondLast.x + last.x) / 2, (secondLast.y + last.y) / 2);
    ctx.lineTo(last.x, last.y);
    ctx.stroke();
  };

  DrawEngine.prototype._drawShape = function (s, ctx) {
    ctx = ctx || this.ctx;
    this._applyStrokeStyle(s, ctx);
    ctx.lineWidth = s.size;
    var pts = shapeVertices(s);
    if (pts.length < 2) return;
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (var i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
    ctx.stroke();
  };

  // ------------------------------------------------------------- stickers

  DrawEngine.prototype._stickerImage = function (content) {
    if (this._stickerImages[content]) return this._stickerImages[content];
    if (typeof Image === 'undefined') return null;
    var img = new Image();
    var self = this;
    img.onload = function () { self.redraw(); };
    img.onerror = function () { /* keep placeholder */ };
    img.src = content;
    this._stickerImages[content] = img;
    return img;
  };

  DrawEngine.prototype._drawStickerItem = function (item, ctx) {
    if (!item || !(item.w > 0) || !(item.h > 0)) return;
    if (!ctx.save || !ctx.translate) return; // minimal stub contexts
    var cx = item.x + item.w / 2;
    var cy = item.y + item.h / 2;
    ctx.save();
    ctx.translate(cx, cy);
    if (item.rotation) ctx.rotate(item.rotation * Math.PI / 180);
    ctx.translate(-item.w / 2, -item.h / 2);
    var content = item.content != null ? String(item.content) : '';
    var isImage = /^(data:image\/|https?:\/\/|blob:)/.test(content) ||
      /\.(png|jpe?g|webp|gif|svg)(\?.*)?$/i.test(content);
    if (item.kind === 'washi') {
      // Translucent tape: colour wash + diagonal stripes.
      ctx.globalAlpha = 0.55;
      ctx.fillStyle = item.color || '#ffd166';
      ctx.fillRect(0, 0, item.w, item.h);
      ctx.globalAlpha = 0.18;
      ctx.fillStyle = '#ffffff';
      var stripe = Math.max(6, item.h * 0.45);
      for (var sx = -item.h; sx < item.w; sx += stripe * 2) {
        ctx.beginPath();
        ctx.moveTo(sx, item.h);
        ctx.lineTo(sx + item.h * 0.6, 0);
        ctx.lineTo(sx + item.h * 0.6 + stripe, 0);
        ctx.lineTo(sx + stripe, item.h);
        ctx.closePath();
        ctx.fill();
      }
      ctx.globalAlpha = 1;
      if (content && !isImage && ctx.fillText) {
        ctx.fillStyle = 'rgba(0,0,0,0.55)';
        ctx.font = Math.max(9, item.h * 0.45) + 'px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(content, item.w / 2, item.h / 2);
      }
    } else if (isImage) {
      var img = this._stickerImage(content);
      if (img && img.complete && img.naturalWidth > 0 && ctx.drawImage) {
        ctx.drawImage(img, 0, 0, item.w, item.h);
      } else {
        ctx.globalAlpha = 0.25;
        ctx.fillStyle = item.color || '#cccccc';
        ctx.fillRect(0, 0, item.w, item.h);
        ctx.globalAlpha = 1;
      }
    } else {
      // Text / emoji sticker, optional colour disc behind the glyph.
      if (item.color && ctx.arc) {
        ctx.fillStyle = item.color;
        ctx.beginPath();
        ctx.arc(item.w / 2, item.h / 2, Math.min(item.w, item.h) / 2, 0, Math.PI * 2);
        ctx.fill();
      }
      if (content && ctx.fillText) {
        ctx.fillStyle = '#111111';
        ctx.font = Math.min(item.w, item.h) * 0.8 + 'px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(content, item.w / 2, item.h / 2);
      }
    }
    ctx.restore();
  };

  // Paint every highlighter stroke of each colour opaque onto its own
  // offscreen layer, then composite each layer ONCE at HIGHLIGHT_ALPHA
  // (multiply). Overlaps — within a stroke, between strokes, over the
  // in-progress stroke — stay perfectly even. Optional dx/dy offsets the
  // layer (selection move preview).
  DrawEngine.prototype._drawHighlightLayers = function (ctx, strokes, dx, dy) {
    var byColor = {};
    var order = [];
    strokes.forEach(function (st) {
      if (!st || st.tool !== 'highlighter') return;
      var c = st.color || '#FFE066';
      if (!byColor[c]) { byColor[c] = []; order.push(c); }
      byColor[c].push(st);
    });
    if (!order.length) return;
    var self = this;
    var canLayer = typeof document !== 'undefined' && document.createElement &&
      ctx.drawImage && this.canvas.width > 0;
    order.forEach(function (color) {
      if (!canLayer) {
        // No offscreen canvas (tests): single fixed-alpha multiply pass.
        ctx.globalCompositeOperation = 'multiply';
        ctx.globalAlpha = HIGHLIGHT_ALPHA;
        byColor[color].forEach(function (st) { self._drawStroke(st, ctx); });
        ctx.globalAlpha = 1;
        ctx.globalCompositeOperation = 'source-over';
        return;
      }
      var layer = document.createElement('canvas');
      layer.width = self.canvas.width;
      layer.height = self.canvas.height;
      var lctx = layer.getContext('2d');
      self._setTransform(lctx);
      if ((dx || dy) && lctx.translate) lctx.translate(dx || 0, dy || 0);
      byColor[color].forEach(function (st) { self._drawStroke(st, lctx); });
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalCompositeOperation = 'multiply';
      ctx.globalAlpha = HIGHLIGHT_ALPHA;
      ctx.drawImage(layer, 0, 0);
      ctx.restore();
      self._setTransform(ctx);
    });
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  };

  DrawEngine.prototype.redraw = function () {
    if (!this.ctx) return;
    var ctx = this.ctx;
    this._setTransform(ctx);
    ctx.clearRect(0, 0, this.pageW, this.pageH);
    var i;
    // Layer order: washi tape below ink, highlighter composited over ink
    // (multiply keeps text readable), stickers above all.
    for (i = 0; i < this.stickers.length; i++) {
      if (this.stickers[i].kind === 'washi') this._drawStickerItem(this.stickers[i], ctx);
    }
    for (i = 0; i < this.strokes.length; i++) {
      if (this.strokes[i].tool !== 'highlighter') this._drawStroke(this.strokes[i], ctx);
    }
    if (this._current && this._current.tool !== 'highlighter' &&
        this._current.points.length > 0) {
      this._drawStroke(this._current, ctx);
    }
    var hl = this.strokes.slice();
    if (this._current && this._current.tool === 'highlighter' &&
        this._current.points.length > 0) hl.push(this._current);
    this._drawHighlightLayers(ctx, hl);
    for (i = 0; i < this.stickers.length; i++) {
      if (this.stickers[i].kind !== 'washi') this._drawStickerItem(this.stickers[i], ctx);
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    this._refreshOverlay();
    this._notifyPaint();
  };

  // ------------------------------------------------------------ pointer input

  DrawEngine.prototype._toPageCoords = function (e) {
    if (e._pagePos) return e._pagePos; // zoom-box synthetic event
    var rect = this.canvas.getBoundingClientRect();
    var x = rect.width > 0 ? (e.clientX - rect.left) / rect.width * this.pageW : 0;
    var y = rect.height > 0 ? (e.clientY - rect.top) / rect.height * this.pageH : 0;
    return { x: x, y: y };
  };

  DrawEngine.prototype._pressure = function (e) {
    return contactPressure(e);
  };

  DrawEngine.prototype._maybeProject = function (pos) {
    if (this._guidedByRuler && this._ruler && this._ruler.visible) {
      return projectOntoRuler(pos.x, pos.y, this._ruler);
    }
    return pos;
  };

  DrawEngine.prototype._onPointerDown = function (e) {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    // Hovering pen: cursor only, never starts ink/erase/shape/lasso.
    if (isPenHoverDown(e)) return;
    // A fresh contact while a stroke is still open (its pointerup was
    // lost, e.g. the pen lifted out of range) finishes that stroke
    // first instead of discarding it or joining across the gap.
    if (this._drawing && this._current) {
      this._onPointerUp({ pointerType: e.pointerType, buttons: 0, pressure: 0 });
    }
    // Same for an erase gesture whose pointerup was lost: close it
    // (pushing its undo step) before this contact starts anything.
    // Without this, beginEraseGesture reset _eraseChanged and the
    // first erase never reached history — Undo then did nothing
    // for it (or undid an earlier stroke instead).
    if (this._erasing) this.endEraseGesture();
    if (typeof e.preventDefault === 'function') e.preventDefault();
    if (!e._fromZoomBox) {
      try { this.canvas.setPointerCapture(e.pointerId); } catch (err) { /* noop */ }
    }
    var pos = this._toPageCoords(e);

    if (this.tool === 'eraser') {
      this.beginEraseGesture(pos.x, pos.y);
      this._updateEraserCursor(pos.x, pos.y);
      return;
    }

    if (SHAPE_TOOLS[this.tool]) {
      var self = this;
      this._shapeDrag = {
        shape: SHAPE_TOOLS[this.tool],
        points: [{ x: pos.x, y: pos.y }],
        snapped: false,
        anchorX: pos.x, anchorY: pos.y,
        lastMoveAt: Date.now(),
        holdTimer: null
      };
      this._armShapeHold();
      this._drawShapePreview();
      return;
    }

    if (this.tool === 'lasso') {
      var box = this._selectionBounds();
      if (box && this._selection.length > 0 &&
          pos.x >= box.x - 6 && pos.x <= box.x + box.w + 6 &&
          pos.y >= box.y - 6 && pos.y <= box.y + box.h + 6) {
        this._beginSelectionMove(pos);
      } else {
        this._setSelection([]);
        this._lassoLoop = [{ x: pos.x, y: pos.y }];
        this._drawLassoPreview();
      }
      return;
    }

    if (this.tool === 'ruler') {
      this._rulerDrag = { x1: pos.x, y1: pos.y, x2: pos.x, y2: pos.y };
      this._drawRulerPreview();
      return;
    }

    // pen-like tools
    this._guidedByRuler = !!(this._ruler && this._ruler.visible &&
      distanceToRuler(pos.x, pos.y, this._ruler) <= RULER_GUIDE_DIST);
    pos = this._maybeProject(pos);
    this._drawing = true;
    var isPenTool = !!PEN_TOOLS[this.tool];
    var first = { x: pos.x, y: pos.y,
      p: isPenTool ? adjustPressure(this._pressure(e), this.penSettings)
                   : this._pressure(e) };
    if (this.tool === 'inkpen') {
      first.t = e.timeStamp || Date.now();
      first.w = inkTargetWidth(this.size, first.p, 0, this.penSettings) * 0.3;
    }
    if (this.tool === 'calligraphy') {
      first.t = e.timeStamp || Date.now();
      first.w = calligraphyWidth(this.size, first.p, 0, 0, this.calligraphyNib) * 0.45;
      first.c = calligraphyInkColor(this.color, 0, first.p, this.calligraphyNib);
    }
    this._current = {
      tool: this.tool,
      color: this.color,
      size: this.size,
      points: [first]
    };
    if (isPenTool) {
      // Snapshot min/max width on the stroke: later setting changes
      // must not re-render this stroke differently.
      this._current.pen = {
        minWidth: this.penSettings.minWidth,
        maxWidth: this.penSettings.maxWidth
      };
    }
    if (this.tool === 'calligraphy') this._current.nib = this.calligraphyNib;
    if (this.tool === 'highlighter') {
      this.redraw(); // dot through the highlight layer (even colour)
    } else if (this.tool !== 'pencil' && this.tool !== 'inkpen' &&
        this.tool !== 'calligraphy') {
      // v1 behaviour: paint the starting dot immediately. Pencil/inkpen
      // wait for the first segment so incremental paint matches redraw
      // exactly (a lone click still gets its dot on pointer-up redraw).
      this._setTransform();
      this._drawStroke(this._current);
      this._notifyPaint();
    }
  };

  DrawEngine.prototype._appendDrawPoint = function (e) {
    // Hover never continues a stroke (callers filter too; belt and
    // braces so no path can append a hover sample).
    if (isPenHover(e)) return;
    var pts = this._current.points;
    var isPenTool = !!PEN_TOOLS[this._current.tool];
    var raw = this._toPageCoords(e);
    raw.p = isPenTool ? adjustPressure(this._pressure(e), this.penSettings)
                      : this._pressure(e);
    // Stabilization smoothing (pen tools only), then ruler projection.
    var smoothed = isPenTool
      ? stabilizePoint(pts[pts.length - 1], raw, this.penSettings) : raw;
    var pos = this._maybeProject(smoothed);
    var target = { x: pos.x, y: pos.y, p: smoothed.p != null ? smoothed.p : raw.p,
      t: e.timeStamp || Date.now() };
    // Fast movement: fill the gap with interpolated samples (~8 page
    // px apart) instead of one long jump, so no ink is missed.
    var samples = interpolatePoints(pts[pts.length - 1], target, 8);
    for (var si = 0; si < samples.length; si++) this._pushDrawPoint(samples[si]);
  };

  DrawEngine.prototype._pushDrawPoint = function (point) {
    var pts = this._current.points;
    if (this._current.tool === 'inkpen') {
      var prev = pts[pts.length - 1];
      point.t = point.t || Date.now();
      var dist = Math.hypot(point.x - prev.x, point.y - prev.y);
      var dt = Math.max(1, point.t - (prev.t || point.t));
      var target = inkTargetWidth(this._current.size, point.p, dist / dt,
        this._current.pen);
      point.w = Math.max(0.3, (prev.w || target) * 0.55 + target * 0.45);
    }
    if (this._current.tool === 'calligraphy') {
      var cPrev = pts[pts.length - 1];
      point.t = point.t || Date.now();
      var cDist = Math.hypot(point.x - cPrev.x, point.y - cPrev.y);
      var cDt = Math.max(1, point.t - (cPrev.t || point.t));
      var cVel = cDist / cDt;
      // EMA velocity (stored on the stroke, not saved) so the colour
      // gradient flows; pointer-up rebakes the whole stroke anyway.
      this._current._smoothVel = this._current._smoothVel == null
        ? cVel : this._current._smoothVel * 0.55 + cVel * 0.45;
      var cTarget = calligraphyWidth(this._current.size, point.p,
        this._current._smoothVel,
        Math.atan2(point.y - cPrev.y, point.x - cPrev.x), this._current.nib);
      point.w = Math.max(0.3, (cPrev.w || cTarget) * 0.5 + cTarget * 0.5);
      point.c = calligraphyInkColor(this._current.color,
        this._current._smoothVel, point.p, this._current.nib);
    }
    if (this._current.tool !== 'inkpen' && this._current.tool !== 'calligraphy') {
      delete point.t; // saved pen/pencil/highlighter points stay {x,y,p}
    }
    pts.push(point);

    if (this._current.tool === 'highlighter') {
      // Repaint through the layer (rAF-throttled) so the live stroke is
      // already perfectly even where it crosses itself or old highlight.
      if (!this._hlRedrawQueued) {
        this._hlRedrawQueued = true;
        var self = this;
        var fire = function () { self._hlRedrawQueued = false; self.redraw(); };
        if (typeof requestAnimationFrame === 'function') requestAnimationFrame(fire);
        else setTimeout(fire, 16);
      }
      return;
    }

    // Incremental paint: only the newest segment, no full redraw.
    var n = pts.length;
    this._setTransform();
    if (n === 2 && this._current.tool !== 'pencil' && this._current.tool !== 'inkpen' &&
        this._current.tool !== 'calligraphy') {
      this._drawStroke(this._current); // v1 pen/highlighter path
    } else {
      this._applyStrokeStyle(this._current);
      this._drawSegment(this._current, n - 1, this.ctx, null);
    }
    this.ctx.globalAlpha = 1;
    this.ctx.globalCompositeOperation = 'source-over';
    this._notifyPaint();
  };

  DrawEngine.prototype._onPointerMove = function (e) {
    var pos = this._toPageCoords(e);

    // Hovering pen: cursor only. It never continues ink/erase/shape/
    // lasso/selection/ruler gestures, and the gesture is left open so
    // a momentary pressure/button dropout mid-touch does not kill the
    // stroke — the next contact sample simply resumes it, and a fresh
    // pointerdown (or pointerup/leave) finishes it cleanly.
    if (isPenHover(e)) {
      if (this.tool === 'eraser') this._updateEraserCursor(pos.x, pos.y);
      return;
    }

    if (this._erasing) {
      // Coalesced samples + capsule sweep between them: a fast drag
      // leaves no unerased gaps.
      var evts = coalescedEvents(e);
      for (var ei = 0; ei < evts.length; ei++) {
        if (isPenHover(evts[ei])) continue;
        var ep = this._toPageCoords(evts[ei]);
        this.eraseGestureTo(ep.x, ep.y);
      }
      this._updateEraserCursor(pos.x, pos.y);
      return;
    }
    if (this.tool === 'eraser') {
      this._updateEraserCursor(pos.x, pos.y);
      return;
    }

    if (this._shapeDrag) {
      var drag = this._shapeDrag;
      coalescedEvents(e).forEach(function (ce) {
        if (isPenHover(ce)) return;
        var cp = this._toPageCoords(ce);
        var lastPt = drag.points[drag.points.length - 1];
        if (Math.hypot(cp.x - lastPt.x, cp.y - lastPt.y) > 1.5) {
          drag.points.push({ x: cp.x, y: cp.y });
        }
      }, this);
      if (Math.hypot(pos.x - drag.anchorX, pos.y - drag.anchorY) > SHAPE_HOLD_SLOP) {
        drag.anchorX = pos.x;
        drag.anchorY = pos.y;
        drag.lastMoveAt = Date.now();
        this._armShapeHold();
      }
      this._drawShapePreview();
      return;
    }

    if (this._lassoLoop) {
      var lassoMoved = false;
      coalescedEvents(e).forEach(function (ce) {
        if (isPenHover(ce)) return;
        var cp = this._toPageCoords(ce);
        var lastLoop = this._lassoLoop[this._lassoLoop.length - 1];
        if (Math.hypot(cp.x - lastLoop.x, cp.y - lastLoop.y) > 2) {
          this._lassoLoop.push({ x: cp.x, y: cp.y });
          lassoMoved = true;
        }
      }, this);
      if (lassoMoved) this._drawLassoPreview();
      return;
    }

    if (this._selectionMove) {
      this._updateSelectionMove(pos);
      return;
    }

    if (this._rulerDrag) {
      this._rulerDrag.x2 = pos.x;
      this._rulerDrag.y2 = pos.y;
      this._drawRulerPreview();
      return;
    }

    if (!this._drawing || !this._current) return;
    // Coalesced events give the tablet's full sample rate for smooth
    // ink (fallback [event]); hover samples inside the batch are
    // dropped by _appendDrawPoint.
    var events = coalescedEvents(e);
    for (var i = 0; i < events.length; i++) this._appendDrawPoint(events[i]);
  };

  DrawEngine.prototype._onPointerUp = function (e) {
    if (this._erasing) {
      this.endEraseGesture();
      this._hideEraserCursor();
      return;
    }

    if (this._shapeDrag) {
      var drag = this._shapeDrag;
      this._shapeDrag = null;
      if (drag.holdTimer) clearTimeout(drag.holdTimer);
      // Hold that elapsed without the timer firing (throttled timers).
      if (!drag.snapped && Date.now() - drag.lastMoveAt >= SHAPE_HOLD_MS) {
        drag.snapped = true;
      }
      var cand = shapeCandidate(drag.shape, drag.points, drag.snapped, this.color, this.size);
      var extent = cand ? Math.hypot(cand.x2 - cand.x1, cand.y2 - cand.y1) : 0;
      if (cand && extent >= 4) {
        this.strokes.push(cand);
        this._pushHistory();
        this._scheduleChange();
      }
      this.redraw(); // clears preview, paints final shape
      return;
    }

    if (this._lassoLoop) {
      var loop = this._lassoLoop;
      this._lassoLoop = null;
      var selected = [];
      if (loop.length >= 3) {
        for (var i = 0; i < this.strokes.length; i++) {
          if (strokeInsidePolygon(this.strokes[i], loop)) selected.push(i);
        }
      }
      this._setSelection(selected);
      this._refreshOverlay();
      return;
    }

    if (this._selectionMove) {
      this._finishSelectionMove();
      return;
    }

    if (this._rulerDrag) {
      var rd = this._rulerDrag;
      this._rulerDrag = null;
      var len = Math.hypot(rd.x2 - rd.x1, rd.y2 - rd.y1);
      if (len < 10) {
        // Click: horizontal ruler through the click point.
        this._ruler = { x: rd.x1, y: rd.y1, angle: 0, length: 420, visible: true };
      } else {
        this._ruler = {
          x: (rd.x1 + rd.x2) / 2, y: (rd.y1 + rd.y2) / 2,
          angle: Math.atan2(rd.y2 - rd.y1, rd.x2 - rd.x1),
          length: Math.max(160, len), visible: true
        };
      }
      // Back to the pen tool the user was drawing with.
      this.tool = this._prevPenTool || 'pen';
      if (typeof this.opts.onToolChange === 'function') {
        try { this.opts.onToolChange(this.tool); } catch (err) { /* host error */ }
      }
      this._refreshOverlay();
      return;
    }

    if (!this._drawing || !this._current) return;
    this._drawing = false;
    var stroke = this._current;
    this._current = null;
    // Stabilization lags behind the hand; land the stroke exactly
    // where the pen lifted (raw final point, inside the page only).
    if (PEN_TOOLS[stroke.tool] && e && typeof e.clientX === 'number' &&
        !isPenHover(e)) {
      var endPos = this._maybeProject(this._toPageCoords(e));
      var lastPt = stroke.points[stroke.points.length - 1];
      if (lastPt && endPos.x >= -20 && endPos.y >= -20 &&
          endPos.x <= this.pageW + 20 && endPos.y <= this.pageH + 20 &&
          Math.hypot(endPos.x - lastPt.x, endPos.y - lastPt.y) > 1.5) {
        var endPoint = { x: endPos.x, y: endPos.y,
          p: adjustPressure(this._pressure(e), this.penSettings) };
        if (stroke.tool === 'inkpen') endPoint.t = e.timeStamp || Date.now();
        stroke.points.push(endPoint);
      }
    }
    this._guidedByRuler = false;
    if (stroke.points.length > 0) {
      if (stroke.tool === 'inkpen') {
        // Bake final widths incl. end taper (live widths had no end taper).
        var widths = computeInkWidths(stroke.points, stroke.size, stroke.pen);
        for (var j = 0; j < stroke.points.length; j++) stroke.points[j].w = widths[j];
      }
      if (stroke.tool === 'calligraphy') {
        // Bake final widths + speed-gradient colours incl. end taper.
        delete stroke._smoothVel;
        var bakedPts = computeCalligraphyPoints(stroke.points, stroke.size,
          stroke.nib, stroke.color);
        for (var k2 = 0; k2 < stroke.points.length; k2++) {
          stroke.points[k2].w = bakedPts[k2].w;
          stroke.points[k2].c = bakedPts[k2].c;
        }
      }
      this.strokes.push(stroke);
      this._pushHistory();
      this._scheduleChange();
      // Shape beautify: a recognisable freehand shape snaps clean.
      // The rough stroke stays as its own history step, so one undo
      // restores the rough trace and a second undo removes it.
      var beautified = null;
      if (this._beautify && BEAUTIFY_TOOLS[stroke.tool]) {
        var hit = recognizeFreehandShape(stroke.points, stroke.color, stroke.size);
        if (hit) beautified = hit.stroke;
      }
      if (beautified) {
        this.strokes[this.strokes.length - 1] = beautified;
        this._pushHistory();
        this.redraw();
      } else if (stroke.tool === 'pencil' || stroke.tool === 'inkpen' ||
          stroke.tool === 'calligraphy' || stroke.tool === 'highlighter') {
        this.redraw(); // final tail/taper / highlight layer composite
      }
      this._scheduleChange();
    }
  };

  DrawEngine.prototype._onPointerLeave = function (e) {
    // Pointer capture usually keeps events flowing; if capture is lost
    // mid-gesture, finish it rather than leaving it dangling.
    if (this._drawing || this._erasing || this._shapeDrag || this._lassoLoop ||
        this._selectionMove || this._rulerDrag) {
      this._onPointerUp(e);
    }
    if (this.tool === 'eraser') this._hideEraserCursor();
  };

  DrawEngine.prototype._cancelGestures = function () {
    if (this._shapeDrag && this._shapeDrag.holdTimer) {
      clearTimeout(this._shapeDrag.holdTimer);
    }
    this._shapeDrag = null;
    this._lassoLoop = null;
    this._rulerDrag = null;
    if (this._selectionMove) this._finishSelectionMove(true);
    this._drawing = false;
    this._current = null;
    this._guidedByRuler = false;
    if (this._erasing) this.endEraseGesture();
  };

  // ------------------------------------------------------------------- shapes

  DrawEngine.prototype._armShapeHold = function () {
    var drag = this._shapeDrag;
    if (!drag) return;
    if (drag.holdTimer) clearTimeout(drag.holdTimer);
    var self = this;
    drag.holdTimer = setTimeout(function () {
      if (self._shapeDrag === drag && !drag.snapped) {
        drag.snapped = true;
        self._drawShapePreview(); // snap visibly while still holding
      }
    }, SHAPE_HOLD_MS);
  };

  DrawEngine.prototype._drawShapePreview = function () {
    var drag = this._shapeDrag;
    if (!drag) return;
    var self = this;
    this._refreshOverlay(function (ctx) {
      if (drag.snapped) {
        var cand = shapeCandidate(drag.shape, drag.points, true, self.color, self.size);
        if (cand) self._drawShape(cand, ctx);
      } else {
        // Freehand-ish raw trace preview.
        ctx.globalAlpha = 0.85;
        ctx.strokeStyle = self.color;
        ctx.lineWidth = self.size;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.beginPath();
        ctx.moveTo(drag.points[0].x, drag.points[0].y);
        for (var i = 1; i < drag.points.length; i++) {
          ctx.lineTo(drag.points[i].x, drag.points[i].y);
        }
        ctx.stroke();
      }
    });
    this._notifyPaint();
  };

  // -------------------------------------------------------------------- lasso

  DrawEngine.prototype._setSelection = function (indices) {
    var changed = indices.length !== this._selection.length ||
      indices.some(function (v, i) { return v !== this._selection[i]; }, this);
    this._selection = indices.slice();
    if (changed && typeof this.opts.onSelectionChange === 'function') {
      try { this.opts.onSelectionChange(this._selection.length); } catch (err) { /* host */ }
    }
  };

  DrawEngine.prototype.getSelection = function () { return this._selection.slice(); };
  DrawEngine.prototype.hasSelection = function () { return this._selection.length > 0; };
  DrawEngine.prototype.clearSelection = function () {
    this._setSelection([]);
    this._refreshOverlay();
  };

  DrawEngine.prototype._selectionBounds = function () {
    if (this._selection.length === 0) return null;
    var box = null;
    for (var i = 0; i < this._selection.length; i++) {
      var b = strokeBounds(this.strokes[this._selection[i]]);
      if (!b) continue;
      if (!box) { box = { x: b.x, y: b.y, w: b.w, h: b.h }; continue; }
      var x2 = Math.max(box.x + box.w, b.x + b.w);
      var y2 = Math.max(box.y + box.h, b.y + b.h);
      box.x = Math.min(box.x, b.x);
      box.y = Math.min(box.y, b.y);
      box.w = x2 - box.x;
      box.h = y2 - box.y;
    }
    if (box) { box.x -= 8; box.y -= 8; box.w += 16; box.h += 16; }
    return box;
  };

  DrawEngine.prototype._drawSelectionBox = function (ctx, dx, dy) {
    var box = this._selectionBounds();
    if (!box) return;
    ctx.save && ctx.save();
    ctx.globalAlpha = 1;
    ctx.strokeStyle = '#3b82f6';
    ctx.lineWidth = 1.5 / this.zoom;
    if (ctx.setLineDash) ctx.setLineDash([6 / this.zoom, 4 / this.zoom]);
    ctx.beginPath();
    ctx.moveTo(box.x + dx, box.y + dy);
    ctx.lineTo(box.x + box.w + dx, box.y + dy);
    ctx.lineTo(box.x + box.w + dx, box.y + box.h + dy);
    ctx.lineTo(box.x + dx, box.y + box.h + dy);
    ctx.closePath();
    ctx.stroke();
    if (ctx.setLineDash) ctx.setLineDash([]);
    // Corner handles (visual only).
    ctx.fillStyle = '#3b82f6';
    var r = 3.5 / this.zoom;
    var corners = [[box.x, box.y], [box.x + box.w, box.y],
      [box.x, box.y + box.h], [box.x + box.w, box.y + box.h]];
    for (var i = 0; i < corners.length; i++) {
      ctx.beginPath();
      if (ctx.arc) ctx.arc(corners[i][0] + dx, corners[i][1] + dy, r, 0, Math.PI * 2);
      ctx.fill && ctx.fill();
    }
    ctx.restore && ctx.restore();
  };

  DrawEngine.prototype._drawLassoPreview = function () {
    var loop = this._lassoLoop;
    if (!loop || loop.length === 0) return;
    var self = this;
    this._refreshOverlay(function (ctx) {
      ctx.globalAlpha = 1;
      ctx.strokeStyle = '#3b82f6';
      ctx.lineWidth = 1.5 / self.zoom;
      if (ctx.setLineDash) ctx.setLineDash([6 / self.zoom, 4 / self.zoom]);
      ctx.beginPath();
      ctx.moveTo(loop[0].x, loop[0].y);
      for (var i = 1; i < loop.length; i++) ctx.lineTo(loop[i].x, loop[i].y);
      ctx.closePath();
      ctx.stroke();
      if (ctx.setLineDash) ctx.setLineDash([]);
    });
    this._notifyPaint();
  };

  DrawEngine.prototype._beginSelectionMove = function (pos) {
    var move = { startX: pos.x, startY: pos.y, dx: 0, dy: 0, base: null, applied: false };
    // Snapshot everything except the selected strokes once; each move then
    // composites base + offset selection instead of re-stroking the page.
    if (typeof document !== 'undefined' && document.createElement) {
      var base = document.createElement('canvas');
      base.width = this.canvas.width;
      base.height = this.canvas.height;
      var bctx = base.getContext('2d');
      this._setTransform(bctx);
      var i;
      for (i = 0; i < this.stickers.length; i++) {
        if (this.stickers[i].kind === 'washi') this._drawStickerItem(this.stickers[i], bctx);
      }
      var selected = {};
      this._selection.forEach(function (idx) { selected[idx] = true; });
      var baseHl = [];
      for (i = 0; i < this.strokes.length; i++) {
        if (selected[i]) continue;
        if (this.strokes[i].tool === 'highlighter') baseHl.push(this.strokes[i]);
        else this._drawStroke(this.strokes[i], bctx);
      }
      this._drawHighlightLayers(bctx, baseHl);
      for (i = 0; i < this.stickers.length; i++) {
        if (this.stickers[i].kind !== 'washi') this._drawStickerItem(this.stickers[i], bctx);
      }
      move.base = base;
    }
    this._selectionMove = move;
  };

  DrawEngine.prototype._updateSelectionMove = function (pos) {
    var move = this._selectionMove;
    move.dx = pos.x - move.startX;
    move.dy = pos.y - move.startY;
    var ctx = this.ctx;
    if (move.base && ctx.drawImage) {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
      ctx.drawImage(move.base, 0, 0);
      this._setTransform(ctx);
      var selHl = [];
      if (ctx.translate) ctx.translate(move.dx, move.dy);
      for (var i = 0; i < this._selection.length; i++) {
        var selStroke = this.strokes[this._selection[i]];
        if (selStroke.tool === 'highlighter') selHl.push(selStroke);
        else this._drawStroke(selStroke, ctx);
      }
      this._setTransform(ctx);
      this._drawHighlightLayers(ctx, selHl, move.dx, move.dy);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
    } else {
      // No offscreen canvas (tests): apply incrementally + full redraw.
      var stepX = move.dx - (move.appliedDx || 0);
      var stepY = move.dy - (move.appliedDy || 0);
      for (var j = 0; j < this._selection.length; j++) {
        translateStroke(this.strokes[this._selection[j]], stepX, stepY);
      }
      move.appliedDx = move.dx;
      move.appliedDy = move.dy;
      move.applied = true;
      this.redraw();
    }
    this._refreshOverlay();
    this._notifyPaint();
  };

  DrawEngine.prototype._finishSelectionMove = function (cancelled) {
    var move = this._selectionMove;
    if (!move) return;
    this._selectionMove = null;
    var moved = Math.hypot(move.dx, move.dy) > 0.5;
    if (moved && !move.applied) {
      for (var i = 0; i < this._selection.length; i++) {
        translateStroke(this.strokes[this._selection[i]], move.dx, move.dy);
      }
    }
    if (moved) {
      this._pushHistory();
      this._scheduleChange();
    }
    this.redraw();
  };

  DrawEngine.prototype.deleteSelection = function () {
    if (this._selection.length === 0) return false;
    var sorted = this._selection.slice().sort(function (a, b) { return b - a; });
    for (var i = 0; i < sorted.length; i++) this.strokes.splice(sorted[i], 1);
    this._setSelection([]);
    this._pushHistory();
    this.redraw();
    this._scheduleChange();
    return true;
  };

  DrawEngine.prototype.duplicateSelection = function () {
    if (this._selection.length === 0) return false;
    var copies = [];
    var newIndices = [];
    for (var i = 0; i < this._selection.length; i++) {
      var copy = JSON.parse(JSON.stringify(this.strokes[this._selection[i]]));
      translateStroke(copy, 16, 16);
      newIndices.push(this.strokes.length + copies.length);
      copies.push(copy);
    }
    this.strokes = this.strokes.concat(copies);
    this._setSelection(newIndices);
    this._pushHistory();
    this.redraw();
    this._scheduleChange();
    return true;
  };

  // -------------------------------------------------------------------- ruler

  DrawEngine.prototype.getRuler = function () {
    if (!this._ruler) return null;
    return {
      x: this._ruler.x, y: this._ruler.y, angle: this._ruler.angle,
      length: this._ruler.length, visible: !!this._ruler.visible
    };
  };

  DrawEngine.prototype.setRuler = function (ruler) {
    if (!ruler) { this.hideRuler(); return; }
    this._ruler = {
      x: Number(ruler.x) || this.pageW / 2,
      y: Number(ruler.y) || this.pageH / 2,
      angle: Number(ruler.angle) || 0,
      length: Math.max(80, Number(ruler.length) || 420),
      visible: ruler.visible !== false
    };
    this._refreshOverlay();
  };

  DrawEngine.prototype.hideRuler = function () {
    if (this._ruler && this._ruler.visible) {
      this._ruler.visible = false;
      this._refreshOverlay();
    }
  };

  DrawEngine.prototype.toggleRuler = function () {
    if (this._ruler && this._ruler.visible) {
      this.hideRuler();
    } else if (this._ruler) {
      this._ruler.visible = true;
      this._refreshOverlay();
    } else {
      this.setRuler({ x: this.pageW / 2, y: this.pageH / 2, angle: 0, length: 420 });
    }
    return !!(this._ruler && this._ruler.visible);
  };

  DrawEngine.prototype._drawRuler = function (ctx, ruler) {
    if (!ctx.save || !ctx.translate || !ctx.rotate) return;
    var half = ruler.length / 2;
    var band = 38; // ruler body sits above the edge line
    ctx.save();
    ctx.translate(ruler.x, ruler.y);
    ctx.rotate(ruler.angle);
    ctx.globalAlpha = 0.28;
    ctx.fillStyle = '#f59e0b';
    ctx.fillRect(-half, -band, ruler.length, band);
    ctx.globalAlpha = 0.9;
    ctx.strokeStyle = '#b45309';
    ctx.lineWidth = 1.5 / this.zoom;
    ctx.beginPath();
    ctx.moveTo(-half, 0);
    ctx.lineTo(half, 0);
    ctx.stroke();
    // Tick marks along the edge (10px small, 50px long).
    ctx.globalAlpha = 0.75;
    ctx.beginPath();
    for (var tx = -half; tx <= half; tx += 10) {
      var tick = (Math.round(tx) % 50 === 0) ? 12 : 6;
      ctx.moveTo(tx, 0);
      ctx.lineTo(tx, -tick);
    }
    ctx.stroke();
    if (ctx.fillText) {
      var deg = Math.round(ruler.angle * 180 / Math.PI);
      ctx.globalAlpha = 0.9;
      ctx.fillStyle = '#92400e';
      ctx.font = (11 / this.zoom) + 'px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(deg + '°', 0, -band / 2);
    }
    ctx.restore();
    ctx.globalAlpha = 1;
  };

  DrawEngine.prototype._drawRulerPreview = function () {
    var rd = this._rulerDrag;
    if (!rd) return;
    var len = Math.hypot(rd.x2 - rd.x1, rd.y2 - rd.y1);
    var preview = len < 10
      ? { x: rd.x1, y: rd.y1, angle: 0, length: 420, visible: true }
      : {
          x: (rd.x1 + rd.x2) / 2, y: (rd.y1 + rd.y2) / 2,
          angle: Math.atan2(rd.y2 - rd.y1, rd.x2 - rd.x1),
          length: Math.max(160, len), visible: true
        };
    var self = this;
    // Hide the placed ruler while repositioning (preview replaces it).
    var placed = this._ruler;
    this._ruler = null;
    this._refreshOverlay(function (ctx) { self._drawRuler(ctx, preview); });
    this._ruler = placed;
    this._notifyPaint();
  };

  // ----------------------------------------------------------------- zoom box

  DrawEngine.prototype.setZoomBox = function (rect, scale) {
    if (!rect || !(rect.w > 0) || !(rect.h > 0)) return;
    var el = this._zoomBox ? this._zoomBox.el : null;
    var detach = this._zoomBox ? this._zoomBox.detach : null;
    this._zoomBox = {
      rect: { x: rect.x, y: rect.y, w: rect.w, h: rect.h },
      scale: Number(scale) > 0 ? Number(scale) : 2,
      el: el, detach: detach
    };
  };

  DrawEngine.prototype.getZoomBox = function () {
    if (!this._zoomBox) return null;
    return {
      rect: { x: this._zoomBox.rect.x, y: this._zoomBox.rect.y, w: this._zoomBox.rect.w, h: this._zoomBox.rect.h },
      scale: this._zoomBox.scale
    };
  };

  DrawEngine.prototype.clearZoomBox = function () {
    if (this._zoomBox && this._zoomBox.detach) this._zoomBox.detach();
    this._zoomBox = null;
  };

  // Attach pointer input from a magnified box element. Returns detach().
  DrawEngine.prototype.attachZoomBox = function (el, rect, scale) {
    this.clearZoomBox();
    this.setZoomBox(rect, scale);
    var self = this;
    function toSynthetic(e) {
      var box = self._zoomBox;
      if (!box) return null;
      var r = el.getBoundingClientRect();
      var fx = r.width > 0 ? (e.clientX - r.left) / r.width : 0;
      var fy = r.height > 0 ? (e.clientY - r.top) / r.height : 0;
      var synth = {
        pointerId: e.pointerId, pointerType: e.pointerType, button: e.button,
        buttons: e.buttons,
        pressure: e.pressure, timeStamp: e.timeStamp,
        clientX: e.clientX, clientY: e.clientY,
        _fromZoomBox: true,
        _pagePos: { x: box.rect.x + fx * box.rect.w, y: box.rect.y + fy * box.rect.h },
        preventDefault: function () { if (e.preventDefault) e.preventDefault(); }
      };
      if (typeof e.getCoalescedEvents === 'function') {
        synth.getCoalescedEvents = function () {
          return e.getCoalescedEvents().map(function (ce) { return toSynthetic(ce); });
        };
      }
      return synth;
    }
    function down(e) {
      try { el.setPointerCapture(e.pointerId); } catch (err) { /* noop */ }
      var s = toSynthetic(e); if (s) self._onPointerDown(s);
    }
    function move(e) { var s = toSynthetic(e); if (s) self._onPointerMove(s); }
    function up(e) { var s = toSynthetic(e); if (s) self._onPointerUp(s); }
    el.addEventListener('pointerdown', down);
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    if (el.style) el.style.touchAction = 'none';
    var detach = function () {
      if (el.removeEventListener) {
        el.removeEventListener('pointerdown', down);
        el.removeEventListener('pointermove', move);
        el.removeEventListener('pointerup', up);
        el.removeEventListener('pointercancel', up);
      }
      if (self._zoomBox && self._zoomBox.el === el) self._zoomBox = null;
    };
    this._zoomBox.el = el;
    this._zoomBox.detach = detach;
    return detach;
  };

  // Draw the magnified region (ink + overlay) into a frontend canvas ctx.
  DrawEngine.prototype.renderZoomBox = function (destCtx, destW, destH) {
    if (!this._zoomBox || !destCtx || !destCtx.drawImage) return false;
    var rect = this._zoomBox.rect;
    var bs = this.canvas.width / this.pageW; // backing px per page px
    destCtx.drawImage(this.canvas,
      rect.x * bs, rect.y * bs, rect.w * bs, rect.h * bs, 0, 0, destW, destH);
    if (this._overlay) {
      destCtx.drawImage(this._overlay,
        rect.x * bs, rect.y * bs, rect.w * bs, rect.h * bs, 0, 0, destW, destH);
    }
    return true;
  };

  // ----------------------------------------------------------------- keyboard

  DrawEngine.prototype._onKeyDown = function (e) {
    var target = e.target;
    if (target && (target.isContentEditable ||
        target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' ||
        target.tagName === 'SELECT')) {
      return; // user is typing in a text box
    }
    if (e.key === 'Escape') {
      if (this._selection.length > 0) { this.clearSelection(); return; }
      if (this._ruler && this._ruler.visible) { this.hideRuler(); return; }
      if (this.tool === 'ruler') this.setTool(this._prevPenTool || 'pen');
      return;
    }
    if (this._selection.length === 0) return;
    if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      this.deleteSelection();
    } else if ((e.ctrlKey || e.metaKey) && (e.key === 'd' || e.key === 'D')) {
      e.preventDefault();
      this.duplicateSelection();
    }
  };

  // ------------------------------------------------------------------- eraser

  // Area eraser gesture: begin -> eraseGestureTo (capsule sweep from the
  // previous position) -> end. The whole drag is ONE undo step and one
  // onChange. Radius defaults to the cursor ring (size/2 + 4 page px, so
  // the Size control drives the eraser too); hosts may pass their own.
  DrawEngine.prototype.beginEraseGesture = function (x, y, radius) {
    // Re-entrant begin (lost pointerup, host re-touch): finish the
    // previous gesture first so each erase drag is exactly one
    // undo step and no changed flag is silently reset.
    if (this._erasing) this.endEraseGesture();
    this._erasing = true;
    this._eraseChanged = false;
    this._eraseRadius = (typeof radius === 'number' && radius > 0)
      ? radius : this.size / 2 + 4;
    this._eraseLast = { x: x, y: y };
    this._eraseSegment(x, y, x, y);
  };

  DrawEngine.prototype.eraseGestureTo = function (x, y) {
    if (!this._erasing) return;
    var last = this._eraseLast || { x: x, y: y };
    this._eraseSegment(last.x, last.y, x, y);
    this._eraseLast = { x: x, y: y };
  };

  DrawEngine.prototype.endEraseGesture = function () {
    if (!this._erasing) return false;
    this._erasing = false;
    this._eraseLast = null;
    this._eraseRadius = null;
    var changed = this._eraseChanged;
    this._eraseChanged = false;
    this._flushEraseRedraw();
    if (changed) {
      this._pushHistory();
      this._scheduleChange();
    }
    return changed;
  };

  // One-shot area erase at a point (single undo step). Returns changed.
  DrawEngine.prototype.eraseAt = function (x, y, radius) {
    this.beginEraseGesture(x, y, radius);
    return this.endEraseGesture();
  };

  DrawEngine.prototype._eraseSegment = function (x1, y1, x2, y2) {
    var radius = this._eraseRadius != null ? this._eraseRadius : this.size / 2 + 4;
    var result = eraseFromStrokes(this.strokes, x1, y1, x2, y2, radius);
    if (result.changed) {
      this.strokes = result.strokes;
      this._eraseChanged = true;
      if (this._selection && this._selection.length) this._setSelection([]);
      this._queueEraseRedraw();
    }
  };

  /* Eraser repaint coalescing (1.3.1 lag fix): a drag fires many
   * coalesced samples per frame and each used to repaint the whole
   * page. Paint at most once per animation frame instead; the model
   * updates immediately, only the repaint is batched, and gesture
   * end flushes synchronously so the final state is always shown. */
  DrawEngine.prototype._queueEraseRedraw = function () {
    if (this._eraseRedrawQueued) return;
    this._eraseRedrawQueued = true;
    var self = this;
    var fire = function () {
      if (!self._eraseRedrawQueued) return;
      self._eraseRedrawQueued = false;
      self.redraw();
    };
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(fire);
    else setTimeout(fire, 16);
  };

  DrawEngine.prototype._flushEraseRedraw = function () {
    if (!this._eraseRedrawQueued) return;
    this._eraseRedrawQueued = false;
    this.redraw();
  };

  // Optional circle cursor feedback for the eraser: a plain div ring that
  // follows the pointer, sized to the eraser diameter in page px
  // (the host's sheet transform applies zoom to the ring too).
  DrawEngine.prototype._updateEraserCursor = function (x, y) {
    if (this.tool !== 'eraser') {
      this._hideEraserCursor();
      return;
    }
    if (typeof document === 'undefined') return;
    if (!this._eraserCursor) {
      var el = document.createElement('div');
      el.style.position = 'absolute';
      el.style.pointerEvents = 'none';
      el.style.border = '1.5px solid rgba(0,0,0,0.55)';
      el.style.background = 'rgba(255,255,255,0.15)';
      el.style.borderRadius = '50%';
      el.style.zIndex = '5';
      el.style.display = 'none';
      var parent = this.canvas.parentNode;
      if (parent) {
        if (typeof window !== 'undefined' && window.getComputedStyle) {
          if (window.getComputedStyle(parent).position === 'static') {
            parent.style.position = 'relative';
          }
        }
        parent.appendChild(el);
      } else {
        return;
      }
      this._eraserCursor = el;
    }
    var d = this.size + 8; // diameter in page px
    var el2 = this._eraserCursor;
    el2.style.width = d + 'px';
    el2.style.height = d + 'px';
    if (typeof x === 'number' && typeof y === 'number') {
      el2.style.left = (x - d / 2) + 'px';
      el2.style.top = (y - d / 2) + 'px';
      el2.style.display = 'block';
    }
  };

  DrawEngine.prototype._hideEraserCursor = function () {
    if (this._eraserCursor) this._eraserCursor.style.display = 'none';
  };

  // ------------------------------------------------------------------ changes

  DrawEngine.prototype._scheduleChange = function () {
    var self = this;
    if (this._changeTimer) clearTimeout(this._changeTimer);
    this._changeTimer = setTimeout(function () {
      self._changeTimer = null;
      if (typeof self.opts.onChange === 'function') {
        try { self.opts.onChange(); } catch (err) { /* host error: ignore */ }
      }
    }, CHANGE_DEBOUNCE_MS);
  };

  // onPaint, coalesced to animation frames (zoom-box refresh hook).
  DrawEngine.prototype._notifyPaint = function () {
    if (typeof this.opts.onPaint !== 'function' || this._paintPending) return;
    this._paintPending = true;
    var self = this;
    var fire = function () {
      self._paintPending = false;
      try { self.opts.onPaint(self); } catch (err) { /* host error: ignore */ }
    };
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(fire);
    else setTimeout(fire, 16);
  };

  DrawEngine.TOOLS = TOOLS.slice();
  DrawEngine.MAX_SIZE = 40; // pen size ceiling (slider max, setSize clamp)
  DrawEngine.DEFAULT_PEN_SETTINGS = {
    smoothness: DEFAULT_PEN_SETTINGS.smoothness,
    pressure: DEFAULT_PEN_SETTINGS.pressure,
    minWidth: DEFAULT_PEN_SETTINGS.minWidth,
    maxWidth: DEFAULT_PEN_SETTINGS.maxWidth
  };
  DrawEngine.normalizePenSettings = normalizePenSettings;
  DrawEngine.adjustPressure = adjustPressure;
  DrawEngine.isPenHover = isPenHover;
  DrawEngine.isPenHoverDown = isPenHoverDown;
  DrawEngine.contactPressure = contactPressure;
  DrawEngine.coalescedEvents = coalescedEvents;
  DrawEngine.interpolatePoints = interpolatePoints;
  DrawEngine.PEN_PRESSURE_FLOOR = PEN_PRESSURE_FLOOR;
  DrawEngine.stabilizePoint = stabilizePoint;
  DrawEngine.penWidth = penWidth;
  DrawEngine.pencilWidth = pencilWidth;
  DrawEngine.CALLIGRAPHY_NIBS = CALLIGRAPHY_NIBS.slice();
  DrawEngine.calligraphyNib = calligraphyNib;
  DrawEngine.calligraphyWidth = calligraphyWidth;
  DrawEngine.calligraphyInkColor = calligraphyInkColor;
  DrawEngine.computeCalligraphyPoints = computeCalligraphyPoints;
  DrawEngine.eraseFromStrokes = eraseFromStrokes;
  DrawEngine.recognizeFreehandShape = recognizeFreehandShape;
  DrawEngine.shapeToPoints = shapeToPoints;
  DrawEngine.shapeVertices = shapeVertices;
  DrawEngine.SHAPE_HOLD_MS = SHAPE_HOLD_MS;
  DrawEngine.HIGHLIGHT_ALPHA = HIGHLIGHT_ALPHA;

  if (typeof window !== 'undefined') {
    window.DrawEngine = DrawEngine;
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
      DrawEngine: DrawEngine,
      TOOLS: TOOLS,
      SHAPE_HOLD_MS: SHAPE_HOLD_MS,
      HIGHLIGHT_ALPHA: HIGHLIGHT_ALPHA,
      pointInPolygon: pointInPolygon,
      strokeInsidePolygon: strokeInsidePolygon,
      strokeBounds: strokeBounds,
      translateStroke: translateStroke,
      shapeOutlinePoints: shapeOutlinePoints,
      snapShape: snapShape,
      shapeCandidate: shapeCandidate,
      pencilWidth: pencilWidth,
      penWidth: penWidth,
      normalizePenSettings: normalizePenSettings,
      adjustPressure: adjustPressure,
      isPenHover: isPenHover,
      isPenHoverDown: isPenHoverDown,
      contactPressure: contactPressure,
      coalescedEvents: coalescedEvents,
      interpolatePoints: interpolatePoints,
      PEN_PRESSURE_FLOOR: PEN_PRESSURE_FLOOR,
      stabilizePoint: stabilizePoint,
      DEFAULT_PEN_SETTINGS: DEFAULT_PEN_SETTINGS,
      pencilAlpha: pencilAlpha,
      inkTargetWidth: inkTargetWidth,
      computeInkWidths: computeInkWidths,
      CALLIGRAPHY_NIBS: CALLIGRAPHY_NIBS,
      calligraphyNib: calligraphyNib,
      calligraphyWidth: calligraphyWidth,
      calligraphyInkColor: calligraphyInkColor,
      computeCalligraphyPoints: computeCalligraphyPoints,
      hexToHsl: hexToHsl,
      hslToHex: hslToHex,
      projectOntoRuler: projectOntoRuler,
      distanceToRuler: distanceToRuler,
      zoomBoxToPagePoint: zoomBoxToPagePoint,
      pageToZoomBoxPoint: pageToZoomBoxPoint,
      distToSegment: distToSegment,
      eraseFromStrokes: eraseFromStrokes,
      eraseFromStroke: eraseFromStroke,
      recognizeFreehandShape: recognizeFreehandShape,
      shapeToPoints: shapeToPoints,
      shapeVertices: shapeVertices
    };
  }
})();
