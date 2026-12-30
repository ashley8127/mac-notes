/* CozyInk — page-object transfer helpers (1.7 Issues 5-6).
 *
 * Pure logic for the four overlay object kinds that can be inserted
 * at the visible page, dragged across pages in the continuous
 * column, and cut/copied/pasted between pages: text boxes, code
 * boxes, images and stickers/washi. app.js owns the DOM (floating
 * insert bar, drag ghost, autoscroll loop, selection); everything
 * that decides *where an object lands* and *how it moves between
 * page arrays* lives here so the headless tests can drive it.
 *
 * Placement rule shared by insert / paste / drop / drag: an object
 * is clamped fully inside the target page when it fits, and images
 * and stickers are scaled down (aspect ratio locked) when they are
 * larger than the target page — never squeezed.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.ObjectTransfer = api;
})(typeof window !== 'undefined' ? window : null, function () {
  'use strict';

  const PAGE_W = 794;
  const PAGE_H = 1123;

  const KINDS = {
    text: { field: 'texts', label: 'Text box' },
    code: { field: 'codeBoxes', label: 'Code box' },
    image: { field: 'images', label: 'Image' },
    sticker: { field: 'stickers', label: 'Sticker' },
  };

  function clamp(v, lo, hi) {
    const n = Number(v);
    if (!isFinite(n)) return lo;
    return Math.max(lo, Math.min(hi, n));
  }

  /* Deep clone for plain-JSON page objects. Strings (including a
     multi-MB image dataUrl) are shared by reference — they are
     immutable, so a cut/paste snapshot costs no copy. */
  function cloneObject(value) {
    if (value === null || typeof value !== 'object') return value;
    if (Array.isArray(value)) return value.map(cloneObject);
    const out = {};
    Object.keys(value).forEach((k) => { out[k] = cloneObject(value[k]); });
    return out;
  }

  function fieldOf(kind) {
    const meta = KINDS[kind];
    return meta ? meta.field : null;
  }

  function listOf(page, kind) {
    const field = fieldOf(kind);
    if (!page || !field) return [];
    if (!Array.isArray(page[field])) page[field] = [];
    return page[field];
  }

  function findObject(page, kind, id) {
    return listOf(page, kind).find((o) => o && o.id === id) || null;
  }

  /* On-page size used for clamping. Text/code boxes have no stored
     height (they grow with content), so estimate from content: the
     estimate only decides how close to the page bottom a drop may
     land, mirroring the old drag clamp (pageH - 40). */
  function objectSize(kind, obj) {
    const o = obj || {};
    const w = Math.max(20, Number(o.w) || (kind === 'code' ? 440 : 300));
    let h = Number(o.h) || 0;
    if (!h && kind === 'text') {
      const fontSize = Number(o.fontSize) || 17;
      const charsPerLine = Math.max(4, Math.floor(w / (fontSize * 0.55)));
      const lines = String(o.text || '').split('\n').reduce(
        (sum, line) => sum + Math.max(1, Math.ceil(line.length / charsPerLine)), 0);
      h = Math.max(36, lines * fontSize *
        (Number(o.lineSpacing) || 1.45) + 10);
    } else if (!h && kind === 'code') {
      const lines = String(o.code || '').split('\n').length;
      const outputLines = o.outputKind && o.output
        ? String(o.output).split('\n').length + 2 : 0;
      h = Math.max(64, 34 + lines * (Number(o.fontSize) || 13) * 1.5 + 20 +
        outputLines * 18);
    } else if (!h) {
      h = w;
    }
    return { w, h };
  }

  /* Fit an image/sticker inside a page, aspect locked. Returns the
     (possibly unchanged) size; text/code widths clamp instead. */
  function fitObjectToPage(kind, obj, pageW, pageH) {
    const pw = pageW || PAGE_W;
    const ph = pageH || PAGE_H;
    const size = objectSize(kind, obj);
    if (kind === 'image' || kind === 'sticker') {
      const scale = Math.min(1, pw / size.w, ph / size.h);
      if (scale < 1) {
        obj.w = Math.max(20, Math.round(size.w * scale * 100) / 100);
        obj.h = Math.max(12, Math.round(size.h * scale * 100) / 100);
      }
    } else if (size.w > pw - 16) {
      obj.w = Math.max(60, pw - 16);
    }
    return objectSize(kind, obj);
  }

  /* Clamp a top-left placement so the object sits fully on the
     page when it fits (a taller-than-page text/code box keeps its
     top reachable instead of being pushed off the top). */
  function clampPlacement(kind, obj, x, y, pageW, pageH) {
    const pw = pageW || PAGE_W;
    const ph = pageH || PAGE_H;
    const size = fitObjectToPage(kind, obj, pw, ph);
    const maxX = Math.max(0, pw - size.w);
    const maxY = size.h <= ph ? Math.max(0, ph - size.h)
      : Math.max(0, ph - 40);
    return {
      x: Math.round(clamp(x, 0, maxX) * 100) / 100,
      y: Math.round(clamp(y, 0, maxY) * 100) / 100,
    };
  }

  /* Placement for an insert/paste/drop aimed at a point: the point
     is the object's centre (drop point / viewport centre), then
     clamped onto the page. */
  function centeredPlacement(kind, obj, cx, cy, pageW, pageH) {
    const size = fitObjectToPage(kind, obj, pageW, pageH);
    return clampPlacement(kind, obj,
      (Number(cx) || 0) - size.w / 2, (Number(cy) || 0) - size.h / 2,
      pageW, pageH);
  }

  function placeObject(kind, obj, x, y, pageW, pageH) {
    const at = clampPlacement(kind, obj, x, y, pageW, pageH);
    obj.x = at.x;
    obj.y = at.y;
    return obj;
  }

  function removeObject(page, kind, id) {
    const list = listOf(page, kind);
    const at = list.findIndex((o) => o && o.id === id);
    if (at < 0) return null;
    return list.splice(at, 1)[0];
  }

  function insertObject(page, kind, obj, x, y, pageW, pageH) {
    if (!page || !obj || !fieldOf(kind)) return null;
    placeObject(kind, obj, x, y, pageW, pageH);
    listOf(page, kind).push(obj);
    return obj;
  }

  /* Move one object from pages[fromIdx] to pages[toIdx] at the
     given top-left (page coordinates of the target). Same-page
     moves just reposition. Identity and id are preserved, so the
     object that lands is the object that was grabbed. Returns
     {object, fromIdx, toIdx, changed} or null when not found. */
  function moveObject(pages, fromIdx, toIdx, kind, id, x, y, pageW, pageHeights) {
    if (!Array.isArray(pages) || !fieldOf(kind)) return null;
    const from = pages[fromIdx];
    const to = pages[toIdx];
    if (!from || !to) return null;
    const obj = findObject(from, kind, id);
    if (!obj) return null;
    const heightOf = (idx) => (Array.isArray(pageHeights)
      ? pageHeights[idx] : pageHeights) || PAGE_H;
    const before = { x: obj.x, y: obj.y };
    if (fromIdx === toIdx) {
      // Probe the clamped landing on a clone first: a no-op drop
      // (click, or dragged back to the origin) must leave the
      // object completely untouched — no fit/shrink, no snap.
      if (x === before.x && y === before.y) {
        return { object: obj, fromIdx, toIdx, changed: false };
      }
      const probe = cloneObject(obj);
      const at = clampPlacement(kind, probe, x, y, pageW, heightOf(toIdx));
      if (at.x === before.x && at.y === before.y) {
        return { object: obj, fromIdx, toIdx, changed: false };
      }
      placeObject(kind, obj, x, y, pageW, heightOf(toIdx));
      return { object: obj, fromIdx, toIdx, changed: true };
    }
    removeObject(from, kind, id);
    insertObject(to, kind, obj, x, y, pageW, heightOf(toIdx));
    return { object: obj, fromIdx, toIdx, changed: true };
  }

  /* Snapshot for the internal object clipboard (cut/copy). The
     object is cloned so later edits to the source (or its removal)
     cannot change what pastes. */
  function clipboardSnapshot(kind, obj, mode, source) {
    if (!fieldOf(kind) || !obj) return null;
    return {
      kind,
      object: cloneObject(obj),
      mode: mode === 'cut' ? 'cut' : 'copy',
      sourceIdx: source && typeof source.idx === 'number' ? source.idx : -1,
      sourcePageId: (source && source.pageId) || null,
      pasteCount: 0,
    };
  }

  /* Paste a clipboard snapshot onto a page, centred on (cx, cy).
     The first paste of a cut keeps the original id (it is the same
     object arriving); copies and repeat pastes get the caller's
     fresh id so a page never holds two objects with one id. */
  function pasteSnapshot(page, snapshot, cx, cy, newId, pageW, pageH,
      existingPages) {
    if (!page || !snapshot || !fieldOf(snapshot.kind)) return null;
    const obj = cloneObject(snapshot.object);
    // Keep the cut id only while no object with that id exists
    // again (cut undone => the original is back; pasting with the
    // same id would duplicate it). Callers pass every page.
    const pages = Array.isArray(existingPages) && existingPages.length
      ? existingPages : [page];
    const idTaken = pages.some((pg) =>
      pg && findObject(pg, snapshot.kind, obj.id));
    const keepId = snapshot.mode === 'cut' && !snapshot.pasteCount &&
      !idTaken;
    if (!keepId && newId) obj.id = newId;
    const at = centeredPlacement(snapshot.kind, obj, cx, cy, pageW, pageH);
    insertObject(page, snapshot.kind, obj, at.x, at.y, pageW, pageH);
    return obj;
  }

  /* A press only becomes a drag past this many screen px; below
     it the gesture is a click (selection only, object untouched). */
  const DRAG_THRESHOLD_PX = 4;
  function isDragMoved(dx, dy, threshold) {
    const t = threshold == null ? DRAG_THRESHOLD_PX : threshold;
    return Math.hypot(Number(dx) || 0, Number(dy) || 0) > t;
  }

  /* Body-level drag ghost placement. The ghost keeps the object's
     own w/h (never its rotated bounding box) and transforms about
     its centre (scale(zoom) rotate(...), matching a sticker's
     transform-origin:center), so left/top place its centre at the
     pointer minus the grab offset from the object's centre:
       centre = pointer - (grab - size/2) * zoom
       left   = centre - size/2                                  */
  function ghostPlacement(w, h, clientX, clientY, grabDX, grabDY, zoom) {
    const z = Number(zoom) || 1;
    return {
      left: clientX - (grabDX - w / 2) * z - w / 2,
      top: clientY - (grabDY - h / 2) * z - h / 2,
    };
  }

  /* Autoscroll speed (px/frame) for a drag pointer near the top or
     bottom edge of the stage viewport: 0 outside the edge band,
     ramping up as the pointer approaches (and passes) the edge, so
     a far page is reachable in one held drag. */
  function autoscrollVelocity(clientY, rectTop, rectBottom, edgePx, maxPx) {
    const edge = edgePx == null ? 72 : Math.max(8, Number(edgePx) || 72);
    const max = maxPx == null ? 18 : Math.max(1, Number(maxPx) || 18);
    const y = Number(clientY);
    if (!isFinite(y)) return 0;
    if (y < rectTop + edge) {
      const depth = clamp((rectTop + edge - y) / edge, 0, 1.6);
      return -Math.round((2 + depth * (max - 2)) * 10) / 10;
    }
    if (y > rectBottom - edge) {
      const depth = clamp((y - (rectBottom - edge)) / edge, 0, 1.6);
      return Math.round((2 + depth * (max - 2)) * 10) / 10;
    }
    return 0;
  }

  /* Horizontal twin of autoscrollVelocity (wide zoom / spread). */
  function autoscrollVelocityX(clientX, rectLeft, rectRight, edgePx, maxPx) {
    return autoscrollVelocity(clientX, rectLeft, rectRight, edgePx, maxPx);
  }

  return {
    PAGE_W, PAGE_H, KINDS,
    cloneObject, fieldOf, listOf, findObject, objectSize,
    fitObjectToPage, clampPlacement, centeredPlacement, placeObject,
    removeObject, insertObject, moveObject,
    clipboardSnapshot, pasteSnapshot,
    DRAG_THRESHOLD_PX, isDragMoved, ghostPlacement,
    autoscrollVelocity, autoscrollVelocityX,
  };
});
