/* MacNotes drawing engine — vanilla JS, no dependencies.
 *
 * Exposes window.DrawEngine.
 *
 * Coordinate space: strokes are stored in page CSS pixels (A4: 794 x 1123),
 * never device pixels. The canvas backing store is scaled by zoom *
 * devicePixelRatio; pointer events are mapped back to page coords via
 * getBoundingClientRect().
 */
(function () {
  'use strict';

  var DEFAULT_PAGE_W = 794;
  var DEFAULT_PAGE_H = 1123;
  var HISTORY_CAP = 50;
  var CHANGE_DEBOUNCE_MS = 300;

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

  function DrawEngine(canvas, opts) {
    if (!canvas) throw new Error('DrawEngine: canvas is required');
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.opts = opts || {};

    this.tool = 'pen';
    this.color = '#111111';
    this.size = 3;
    this.zoom = 1;
    this.pageW = DEFAULT_PAGE_W;
    this.pageH = DEFAULT_PAGE_H;

    this.strokes = [];
    this._history = [[]]; // snapshots of stroke arrays
    this._historyIndex = 0;

    this._drawing = false; // a pen/highlighter stroke is in progress
    this._current = null; // stroke being drawn
    this._erasing = false; // an eraser gesture is in progress
    this._eraseChanged = false;
    this._eraseSnapshot = null;

    this._changeTimer = null;
    this._eraserCursor = null;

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
  }

  // ---------------------------------------------------------------- config

  DrawEngine.prototype.setTool = function (tool) {
    if (tool === 'pen' || tool === 'highlighter' || tool === 'eraser') {
      this.tool = tool;
      this._updateEraserCursor();
    }
  };

  DrawEngine.prototype.setColor = function (cssColor) {
    if (typeof cssColor === 'string' && cssColor) this.color = cssColor;
  };

  DrawEngine.prototype.setSize = function (px) {
    px = Number(px);
    if (isFinite(px)) this.size = Math.max(1, Math.min(20, px));
    this._updateEraserCursor();
  };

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

  DrawEngine.prototype.loadStrokes = function (strokes) {
    this.strokes = cloneStrokes(strokes);
    this._history = [cloneStrokes(this.strokes)];
    this._historyIndex = 0;
    this.redraw();
    this._scheduleChange();
  };

  DrawEngine.prototype.getStrokes = function () {
    return cloneStrokes(this.strokes);
  };

  DrawEngine.prototype.clear = function () {
    if (this.strokes.length === 0) return;
    this.strokes = [];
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
  };

  DrawEngine.prototype.undo = function () {
    if (!this.canUndo()) return;
    this._historyIndex--;
    this.strokes = cloneStrokes(this._history[this._historyIndex]);
    this.redraw();
    this._scheduleChange();
  };

  DrawEngine.prototype.redo = function () {
    if (!this.canRedo()) return;
    this._historyIndex++;
    this.strokes = cloneStrokes(this._history[this._historyIndex]);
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
    this.canvas.style.width = this.pageW * this.zoom + 'px';
    this.canvas.style.height = this.pageH * this.zoom + 'px';
  };

  DrawEngine.prototype._setTransform = function () {
    var scale = this.zoom * this._dpr();
    this.ctx.setTransform(scale, 0, 0, scale, 0, 0);
  };

  // ------------------------------------------------------------------ drawing

  DrawEngine.prototype._strokeWidth = function (stroke, pressure) {
    if (stroke.tool === 'highlighter') {
      return stroke.size * 3;
    }
    return stroke.size * (0.4 + 0.6 * pressure);
  };

  DrawEngine.prototype._applyStrokeStyle = function (stroke) {
    var ctx = this.ctx;
    if (stroke.tool === 'highlighter') {
      ctx.globalCompositeOperation = 'multiply';
      ctx.globalAlpha = 0.35;
    } else {
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
    }
    ctx.strokeStyle = stroke.color;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
  };

  // Draw one stroke fully (used by redraw()).
  DrawEngine.prototype._drawStroke = function (stroke) {
    var pts = stroke.points;
    if (!pts || pts.length === 0) return;
    var ctx = this.ctx;
    this._applyStrokeStyle(stroke);
    if (pts.length === 1) {
      var p0 = pts[0].p != null ? pts[0].p : 0.5;
      ctx.lineWidth = this._strokeWidth(stroke, p0);
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      ctx.lineTo(pts[0].x + 0.01, pts[0].y);
      ctx.stroke();
      return;
    }
    // Quadratic smoothing through midpoints; width follows pressure per
    // segment so the stroke tapers like a real pen.
    for (var i = 1; i < pts.length; i++) {
      var prev = pts[i - 1];
      var cur = pts[i];
      var mx = (prev.x + cur.x) / 2;
      var my = (prev.y + cur.y) / 2;
      var pmx = i === 1 ? prev.x : (pts[i - 2].x + prev.x) / 2;
      var pmy = i === 1 ? prev.y : (pts[i - 2].y + prev.y) / 2;
      var p = cur.p != null ? cur.p : 0.5;
      ctx.lineWidth = this._strokeWidth(stroke, p);
      ctx.beginPath();
      ctx.moveTo(pmx, pmy);
      ctx.quadraticCurveTo(prev.x, prev.y, mx, my);
      ctx.stroke();
    }
    // Tail: last point to its exact end so fast strokes don't fall short.
    var last = pts[pts.length - 1];
    var secondLast = pts[pts.length - 2];
    var lp = last.p != null ? last.p : 0.5;
    ctx.lineWidth = this._strokeWidth(stroke, lp);
    ctx.beginPath();
    ctx.moveTo((secondLast.x + last.x) / 2, (secondLast.y + last.y) / 2);
    ctx.lineTo(last.x, last.y);
    ctx.stroke();
  };

  DrawEngine.prototype.redraw = function () {
    if (!this.ctx) return;
    this._setTransform();
    this.ctx.clearRect(0, 0, this.pageW, this.pageH);
    for (var i = 0; i < this.strokes.length; i++) {
      this._drawStroke(this.strokes[i]);
    }
    // Keep the in-progress stroke visible after a redraw (e.g. zoom change
    // mid-stroke is rare, but cheap to preserve).
    if (this._current && this._current.points.length > 0) {
      this._drawStroke(this._current);
    }
    this.ctx.globalAlpha = 1;
    this.ctx.globalCompositeOperation = 'source-over';
  };

  // ------------------------------------------------------------ pointer input

  DrawEngine.prototype._toPageCoords = function (e) {
    var rect = this.canvas.getBoundingClientRect();
    var x = rect.width > 0 ? (e.clientX - rect.left) / rect.width * this.pageW : 0;
    var y = rect.height > 0 ? (e.clientY - rect.top) / rect.height * this.pageH : 0;
    return { x: x, y: y };
  };

  DrawEngine.prototype._pressure = function (e) {
    var p = e.pressure;
    if (typeof p !== 'number' || p <= 0) return 0.5;
    return Math.max(0, Math.min(1, p));
  };

  DrawEngine.prototype._onPointerDown = function (e) {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (typeof e.preventDefault === 'function') e.preventDefault();
    try { this.canvas.setPointerCapture(e.pointerId); } catch (err) { /* noop */ }
    var pos = this._toPageCoords(e);

    if (this.tool === 'eraser') {
      this._erasing = true;
      this._eraseChanged = false;
      this._eraseSnapshot = cloneStrokes(this.strokes);
      this._eraseAt(pos.x, pos.y);
      this._updateEraserCursor(pos.x, pos.y);
      return;
    }

    this._drawing = true;
    this._current = {
      tool: this.tool,
      color: this.color,
      size: this.size,
      points: [{ x: pos.x, y: pos.y, p: this._pressure(e) }]
    };
    this._setTransform();
    this._drawStroke(this._current);
  };

  DrawEngine.prototype._onPointerMove = function (e) {
    var pos = this._toPageCoords(e);

    if (this._erasing) {
      this._eraseAt(pos.x, pos.y);
      this._updateEraserCursor(pos.x, pos.y);
      return;
    }
    if (this.tool === 'eraser') {
      this._updateEraserCursor(pos.x, pos.y);
      return;
    }

    if (!this._drawing || !this._current) return;
    this._current.points.push({ x: pos.x, y: pos.y, p: this._pressure(e) });

    // Incremental paint: only the newest segment, no full redraw.
    var pts = this._current.points;
    var n = pts.length;
    if (n === 2) {
      this._setTransform();
      this._drawStroke(this._current);
      return;
    }
    var ctx = this.ctx;
    this._setTransform();
    this._applyStrokeStyle(this._current);
    var prev = pts[n - 2];
    var cur = pts[n - 1];
    var prevMidX = (pts[n - 3].x + prev.x) / 2;
    var prevMidY = (pts[n - 3].y + prev.y) / 2;
    var midX = (prev.x + cur.x) / 2;
    var midY = (prev.y + cur.y) / 2;
    var p = cur.p != null ? cur.p : 0.5;
    ctx.lineWidth = this._strokeWidth(this._current, p);
    ctx.beginPath();
    ctx.moveTo(prevMidX, prevMidY);
    ctx.quadraticCurveTo(prev.x, prev.y, midX, midY);
    ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  };

  DrawEngine.prototype._onPointerUp = function (e) {
    if (this._erasing) {
      this._erasing = false;
      if (this._eraseChanged) {
        // One undoable action for the whole eraser gesture.
        this._history.length = this._historyIndex + 1;
        this._history.push(cloneStrokes(this.strokes));
        if (this._history.length > HISTORY_CAP) this._history.shift();
        this._historyIndex = this._history.length - 1;
        this._scheduleChange();
      }
      this._eraseSnapshot = null;
      this._hideEraserCursor();
      return;
    }
    if (!this._drawing || !this._current) return;
    this._drawing = false;
    if (this._current.points.length > 0) {
      this.strokes.push(this._current);
      this._pushHistory();
      this._scheduleChange();
    }
    this._current = null;
  };

  DrawEngine.prototype._onPointerLeave = function (e) {
    // Pointer capture usually keeps events flowing; if capture is lost
    // mid-stroke, finish the stroke rather than leaving it dangling.
    if (this._drawing) this._onPointerUp(e);
    if (this.tool === 'eraser') this._hideEraserCursor();
  };

  // ------------------------------------------------------------------- eraser

  DrawEngine.prototype._eraseAt = function (x, y) {
    var radius = this.size / 2 + 4;
    var removed = false;
    for (var i = this.strokes.length - 1; i >= 0; i--) {
      if (this._strokeHit(this.strokes[i], x, y, radius)) {
        this.strokes.splice(i, 1);
        removed = true;
      }
    }
    if (removed) {
      this._eraseChanged = true;
      this.redraw();
    }
  };

  DrawEngine.prototype._strokeHit = function (stroke, x, y, radius) {
    var pts = stroke.points;
    if (!pts || pts.length === 0) return false;
    if (pts.length === 1) {
      var dx = pts[0].x - x;
      var dy = pts[0].y - y;
      return Math.sqrt(dx * dx + dy * dy) <= radius;
    }
    for (var i = 1; i < pts.length; i++) {
      if (distToSegment(x, y, pts[i - 1].x, pts[i - 1].y, pts[i].x, pts[i].y) <= radius) {
        return true;
      }
    }
    return false;
  };

  // Optional circle cursor feedback for the eraser: a plain div ring that
  // follows the pointer, sized to the eraser diameter (page px * zoom).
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
    var d = (this.size + 8) * this.zoom; // diameter in screen px
    var el2 = this._eraserCursor;
    el2.style.width = d + 'px';
    el2.style.height = d + 'px';
    if (typeof x === 'number' && typeof y === 'number') {
      el2.style.left = (x * this.zoom - d / 2) + 'px';
      el2.style.top = (y * this.zoom - d / 2) + 'px';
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

  window.DrawEngine = DrawEngine;
})();
