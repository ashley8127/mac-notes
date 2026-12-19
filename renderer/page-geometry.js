/* MacNotes page geometry + book-flip math — pure helpers, no DOM.
 *
 * Normal pages are A4 at 794x1123 CSS px. PDF pages keep their
 * original aspect ratio: width is normalised to 794 and the height
 * follows the PDF page ratio (landscape pages are short, long pages
 * are tall) instead of being stretched to A4. The PDF point size is
 * stored on page.pdf.width/height when the page is created; older
 * PDF pages have no stored size, so the size is derived from the
 * PDF itself on first open and their annotations (placed against
 * the old stretched A4 view) are rescaled vertically once so they
 * stay aligned with the PDF content — no data loss.
 *
 * Flip helpers drive the one-leaf book turn in app.js: progress
 * 0..1 maps to a rotateY angle around the spine, a moving shadow
 * strength, and a slight paper curl. Dragging a page corner maps
 * the pointer position to the same progress.
 *
 * Wheel helpers turn trackpad/mouse-wheel deltas over the page
 * stage into one-page-at-a-time turns (see createWheelPager);
 * in single-page view the wheel now scrolls the joined page
 * column natively and the pager only guards the deliberate
 * scroll-past-the-end that adds a new page. Spread view keeps
 * the one-spread-per-gesture flip.
 *
 * Column helpers lay every page out in one vertical column
 * (PDF-style continuous scroll, single-page view): each page
 * keeps its own height (PDF pages differ), scaled by zoom,
 * separated by a fixed screen-px gap. Pure math so the harness
 * can test boundary crossing, the page under the pen, the
 * scroll-centre page indicator and the end-of-column rule.
 *
 * Exposes window.PageGeometry. (In Node, module.exports so the QA
 * harness can unit-test the geometry/flip rules.)
 */
(function () {
  'use strict';

  var PAGE_W = 794;
  var PAGE_H = 1123; // A4
  var MIN_H = 200;   // extreme landscape / banner PDFs stay usable
  var MAX_H = 3400;  // extreme long-scroll PDFs stay bounded

  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

  /* Height in page px for a PDF page of the given point size. */
  function heightForPdfSize(w, h) {
    w = Number(w); h = Number(h);
    if (!isFinite(w) || !isFinite(h) || w <= 0 || h <= 0) return PAGE_H;
    return Math.round(clamp(PAGE_W * h / w, MIN_H, MAX_H));
  }

  function hasStoredSize(page) {
    return !!(page && page.pdf &&
      Number(page.pdf.width) > 0 && Number(page.pdf.height) > 0);
  }

  /* Display height of a page. PDF pages without a stored size
   * (created before ratio support) report A4 until their size is
   * derived on open — see migrateLegacyPdfPage. */
  function pageHeight(page) {
    if (page && page.kind === 'pdf' && hasStoredSize(page)) {
      return heightForPdfSize(page.pdf.width, page.pdf.height);
    }
    return PAGE_H;
  }

  function isLegacyPdfPage(page) {
    return !!(page && page.kind === 'pdf' && page.pdf && !hasStoredSize(page));
  }

  /* One-time migration for a legacy PDF page once its true point
   * size is known: record the size and rescale every annotation's
   * vertical geometry from the old stretched A4 space into the
   * true-ratio space, preserving relative alignment with the PDF
   * content. Returns the new page height, or null if not legacy. */
  function migrateLegacyPdfPage(page, size) {
    if (!isLegacyPdfPage(page) || !size) return null;
    var newH = heightForPdfSize(size.width, size.height);
    var s = newH / PAGE_H;
    page.pdf.width = Number(size.width);
    page.pdf.height = Number(size.height);
    if (Math.abs(s - 1) > 0.001) {
      (page.strokes || []).forEach(function (st) {
        (st.points || []).forEach(function (pt) { pt.y = pt.y * s; });
      });
      ['texts', 'images', 'stickers', 'codeBoxes'].forEach(function (key) {
        (page[key] || []).forEach(function (o) {
          if (typeof o.y === 'number') o.y = o.y * s;
          if (typeof o.h === 'number') o.h = Math.max(12, o.h * s);
          if (key === 'texts' && typeof o.fontSize === 'number') {
            o.fontSize = Math.max(8, Math.round(o.fontSize * s));
          }
        });
      });
    }
    return newH;
  }

  /* ---- book flip ---- */

  var FLIP_MS = 450;

  /* Ease for a leaf turn: gentle lift-off, swift middle, soft land. */
  function flipEase(t) {
    t = clamp(Number(t) || 0, 0, 1);
    return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  }

  /* rotateY degrees for the turning leaf. dir +1 = turning forward
   * (leaf starts on the right, rotates around the spine to the
   * left: 0 -> -180). dir -1 mirrors it. */
  function flipAngle(progress, dir) {
    var p = clamp(Number(progress) || 0, 0, 1);
    return (dir < 0 ? 180 : -180) * p;
  }

  /* Shadow cast by the leaf onto the page beneath: strongest when
   * the leaf is upright (progress 0.5), gone flat at both ends. */
  function flipShadow(progress) {
    var p = clamp(Number(progress) || 0, 0, 1);
    return Math.sin(p * Math.PI);
  }

  /* Slight paper curl: the free edge lags the spine, faked with a
   * small skewY + scaleX dip peaking mid-turn. Returns CSS-ready
   * numbers; sign follows the turn direction. */
  function flipCurl(progress, dir) {
    var k = flipShadow(progress);
    return { skewY: (dir < 0 ? 1 : -1) * 2.2 * k, scaleX: 1 - 0.035 * k };
  }

  /* Map a corner drag to flip progress. spineX/freeX are the leaf's
   * spine and free-edge x in client px at rest; pointerX is the
   * current pointer. Progress 0 = leaf flat at rest, 1 = fully
   * turned (pointer at the mirrored free edge). */
  function dragProgress(pointerX, spineX, freeX) {
    var w = Math.abs(freeX - spineX);
    if (!w) return 0;
    var travelled = (freeX - pointerX) * Math.sign(freeX - spineX);
    return clamp(travelled / (2 * w), 0, 1);
  }

  /* Release decision: past halfway (or a clear flick) completes
   * the turn; otherwise the leaf falls back. velocity is progress
   * per second, positive toward completing. */
  function shouldComplete(progress, velocity) {
    if (progress >= 0.5) return true;
    return progress > 0.18 && velocity > 1.6;
  }

  /* ---- wheel / trackpad page turning ---- */

  /* Accumulated wheel px needed to turn one page. Deliberately high
   * (1.3.1: 90px felt too sensitive on a trackpad): one mouse notch
   * (~100-120px) no longer turns a page by itself — it takes a
   * deliberate scroll of about two notches / a firm trackpad swipe,
   * and small incidental scrolls never add up to a turn. */
  var WHEEL_FLIP_THRESHOLD = 200;
  /* After a turn triggers, wheel input is ignored for this long so
   * momentum cannot skip pages. Momentum-tail events arriving during
   * the cooldown extend the ignore window (capped, see feed), so the
   * next turn needs a fresh deliberate gesture. The host also holds
   * the pager while the flip animation / page creation runs. */
  var WHEEL_COOLDOWN_MS = 900;
  var WHEEL_TAIL_EXTEND_CAP_MS = 600;
  /* A pause longer than this between wheel events resets the
   * accumulator, so slow incidental drift never adds up to a turn. */
  var WHEEL_GAP_MS = 280;

  /* WheelEvent deltaY in CSS px: deltaMode 1 = lines, 2 = pages.
   * Clamped so one huge event cannot bank credit for later turns. */
  function normalizeWheelDelta(deltaY, deltaMode) {
    var d = Number(deltaY) || 0;
    if (deltaMode === 1) d *= 33;
    else if (deltaMode === 2) d *= 400;
    return clamp(d, -240, 240);
  }

  /* Stateful accumulator: feed(deltaY, deltaMode, nowMs) returns
   * +1 (turn forward), -1 (turn back) or 0 (keep accumulating /
   * cooling down). Reversing direction resets the accumulator.
   * hold(nowMs, ms) extends the ignore window (flip in progress);
   * reset() clears everything (notebook/page context changed). */
  function createWheelPager() {
    var acc = 0;
    var lastAt = null;
    var cooldownUntil = 0;
    var cooldownCap = 0;
    return {
      feed: function (deltaY, deltaMode, now) {
        now = Number(now) || 0;
        if (now < cooldownUntil) {
          // Momentum tail of the gesture that just turned: push the
          // ignore window out a little (capped) and bank nothing.
          cooldownUntil = Math.min(cooldownCap, Math.max(cooldownUntil, now + WHEEL_GAP_MS));
          acc = 0;
          lastAt = null;
          return 0;
        }
        var d = normalizeWheelDelta(deltaY, deltaMode);
        if (!d) return 0;
        if (lastAt == null || now - lastAt > WHEEL_GAP_MS) acc = 0;
        if (acc && Math.sign(d) !== Math.sign(acc)) acc = 0;
        lastAt = now;
        acc += d;
        if (Math.abs(acc) < WHEEL_FLIP_THRESHOLD) return 0;
        var dir = acc > 0 ? 1 : -1;
        acc = 0;
        lastAt = null;
        cooldownUntil = now + WHEEL_COOLDOWN_MS;
        cooldownCap = cooldownUntil + WHEEL_TAIL_EXTEND_CAP_MS;
        return dir;
      },
      hold: function (now, ms) {
        cooldownUntil = Math.max(cooldownUntil, (Number(now) || 0) + (Number(ms) || 0));
        cooldownCap = Math.max(cooldownCap, cooldownUntil + WHEEL_TAIL_EXTEND_CAP_MS);
        acc = 0;
        lastAt = null;
      },
      reset: function () {
        acc = 0;
        lastAt = null;
        cooldownUntil = 0;
        cooldownCap = 0;
      },
    };
  }

  /* ---- continuous-scroll column (single-page view) ---- */

  /* Screen-px gap between joined pages in the column. */
  var COLUMN_GAP = 18;

  /* Lay out pages of the given page-px heights at a zoom.
   * Returns {offsets, heightsPx, total, zoom, gap} where offsets[i]
   * is page i's top in column px and heightsPx[i] its scaled
   * height; total is the full column height (no trailing gap). */
  function columnLayout(heights, zoom, gap) {
    var z = Number(zoom) > 0 ? Number(zoom) : 1;
    var g = gap == null ? COLUMN_GAP : Math.max(0, Number(gap) || 0);
    var offsets = [];
    var heightsPx = [];
    var y = 0;
    (heights || []).forEach(function (h, i) {
      var hp = Math.max(1, (Number(h) || PAGE_H)) * z;
      offsets.push(y);
      heightsPx.push(hp);
      y += hp + (i < heights.length - 1 ? g : 0);
    });
    return { offsets: offsets, heightsPx: heightsPx, total: y, zoom: z, gap: g };
  }

  /* Page containing column-y (the scroll-centre indicator): a y in
   * the gap between two pages belongs to whichever page edge it is
   * nearer, so the indicator flips at the gap midpoint. Clamped to
   * the first/last page outside the column. -1 when empty. */
  function pageAtOffset(layout, y) {
    if (!layout || !layout.offsets.length) return -1;
    var n = layout.offsets.length;
    if (y <= 0) return 0;
    if (y >= layout.total) return n - 1;
    for (var i = 0; i < n; i++) {
      var top = layout.offsets[i];
      var bottom = top + layout.heightsPx[i];
      if (y < bottom) return i;
      if (i < n - 1 && y < layout.offsets[i + 1]) {
        return y < (bottom + layout.offsets[i + 1]) / 2 ? i : i + 1;
      }
    }
    return n - 1;
  }

  /* Inclusive {start, end} of pages intersecting the viewport
   * [scrollTop, scrollTop + viewportH] widened by marginPx on both
   * sides (in column coordinates: scrollTop already has the
   * column's own offset within the scroll content subtracted).
   * Always at least the page at the viewport centre. */
  function visibleRange(layout, scrollTop, viewportH, marginPx) {
    if (!layout || !layout.offsets.length) return { start: 0, end: -1 };
    var margin = Math.max(0, Number(marginPx) || 0);
    var lo = scrollTop - margin;
    var hi = scrollTop + Math.max(0, Number(viewportH) || 0) + margin;
    var start = -1;
    var end = -1;
    for (var i = 0; i < layout.offsets.length; i++) {
      var top = layout.offsets[i];
      var bottom = top + layout.heightsPx[i];
      if (bottom > lo && top < hi) {
        if (start === -1) start = i;
        end = i;
      }
    }
    if (start === -1) {
      var centre = pageAtOffset(layout, scrollTop + (Number(viewportH) || 0) / 2);
      return { start: centre, end: centre };
    }
    return { start: start, end: end };
  }

  /* Map a column-y to the page under the pen and the y inside that
   * page in page px. y in a gap clamps to the nearer page edge, so
   * ink starting in the gap still lands on a real page. */
  function pageUnderPoint(layout, y) {
    var idx = pageAtOffset(layout, y);
    if (idx < 0) return null;
    var pageY = (y - layout.offsets[idx]) / layout.zoom;
    var maxY = layout.heightsPx[idx] / layout.zoom;
    return { idx: idx, pageY: clamp(pageY, 0, maxY) };
  }

  /* ScrollTop (column coordinates) that puts page idx's top at the
   * viewport top, minus a small breathing margin. */
  function scrollTopForPage(layout, idx, marginPx) {
    if (!layout || !layout.offsets.length) return 0;
    var i = clamp(Math.round(Number(idx) || 0), 0, layout.offsets.length - 1);
    return Math.max(0, layout.offsets[i] - (Number(marginPx) || 0));
  }

  /* True when the viewport bottom has reached the column end
   * (within epsilonPx): only then may a deliberate extra scroll
   * add a new page. */
  function atColumnEnd(layout, scrollTop, viewportH, epsilonPx) {
    if (!layout) return false;
    var eps = epsilonPx == null ? 2 : Number(epsilonPx) || 0;
    return scrollTop + Math.max(0, Number(viewportH) || 0) >= layout.total - eps;
  }

  /* Anchor for zoom changes: the page + fraction through it at the
   * viewport centre, and the scrollTop that restores that anchor
   * under a new layout. */
  function columnAnchor(layout, scrollTop, viewportH) {
    var centreY = scrollTop + Math.max(0, Number(viewportH) || 0) / 2;
    var idx = pageAtOffset(layout, centreY);
    if (idx < 0) return null;
    var frac = layout.heightsPx[idx] > 0
      ? clamp((centreY - layout.offsets[idx]) / layout.heightsPx[idx], 0, 1)
      : 0;
    return { idx: idx, fraction: frac };
  }

  function scrollTopForAnchor(layout, anchor, viewportH) {
    if (!layout || !anchor || !layout.offsets.length) return 0;
    var i = clamp(Math.round(Number(anchor.idx) || 0), 0,
      layout.offsets.length - 1);
    var centreY = layout.offsets[i] +
      clamp(Number(anchor.fraction) || 0, 0, 1) * layout.heightsPx[i];
    return Math.max(0, centreY - Math.max(0, Number(viewportH) || 0) / 2);
  }

  /* Deliberate scroll-past-the-end gate (single view auto-add).
   * A flick's momentum tail can stay alive for well over a second
   * at the column end, feeding 15-95px/frame — any fixed arm delay
   * eventually lets it accumulate enough to add a page the user
   * never asked for. So: a fresh gesture may only arm after a
   * quiet period with NO wheel events at all (like the spread
   * pager's cooldown + tail extension, every tail event pushes
   * the quiet window out). Once armed by a post-rest push, deltas
   * accumulate over a generous window so spaced mouse notches
   * (~120px, ~550ms apart) still count. Triggering disarms, so
   * one deliberate gesture adds exactly one page and its own tail
   * is discarded until the next quiet period.
   * feed(deltaY, deltaMode, nowMs, atEnd) -> true = add one page.
   * The host feeds every wheel event (atEnd=false off the end /
   * scrolling up resets), so the gate knows the true last-event
   * time, and calls notePosition(nowMs, atEnd) on scroll so the
   * quiet period must be spent AT the end: arriving there (flick
   * or jump) starts the clock, resting there satisfies it. */
  var END_ADD_QUIET_MS = 900;
  var END_ADD_ACCUM_GAP_MS = 1000;
  var END_ADD_THRESHOLD = 200;
  function createColumnEndGate() {
    var lastAt = null;
    var armed = false;
    var acc = 0;
    var atEndSince = null;
    return {
      notePosition: function (now, atEnd) {
        now = Number(now) || 0;
        if (atEnd) {
          if (atEndSince == null) atEndSince = now;
        } else {
          atEndSince = null;
          armed = false;
          acc = 0;
        }
      },
      feed: function (deltaY, deltaMode, now, atEnd) {
        now = Number(now) || 0;
        var d = normalizeWheelDelta(deltaY, deltaMode);
        var gap = lastAt == null ? Infinity : now - lastAt;
        lastAt = now;
        if (!atEnd) { armed = false; acc = 0; atEndSince = null; return false; }
        if (atEndSince == null) atEndSince = now;
        if (d <= 0) { armed = false; acc = 0; return false; }
        if (!armed) {
          // Momentum tail (events still arriving) or just arrived
          // at the end: either way the quiet period is not met.
          if (gap < END_ADD_QUIET_MS ||
              now - atEndSince < END_ADD_QUIET_MS) return false;
          armed = true;
          acc = d;
        } else if (gap > END_ADD_ACCUM_GAP_MS) {
          acc = d; // stale partial gesture: start over
        } else {
          acc += d;
        }
        if (acc >= END_ADD_THRESHOLD) {
          armed = false;
          acc = 0;
          return true;
        }
        return false;
      },
      reset: function () {
        lastAt = null; armed = false; acc = 0; atEndSince = null;
      },
    };
  }

  var PageGeometry = {
    PAGE_W: PAGE_W,
    PAGE_H: PAGE_H,
    MIN_H: MIN_H,
    MAX_H: MAX_H,
    FLIP_MS: FLIP_MS,
    heightForPdfSize: heightForPdfSize,
    hasStoredSize: hasStoredSize,
    pageHeight: pageHeight,
    isLegacyPdfPage: isLegacyPdfPage,
    migrateLegacyPdfPage: migrateLegacyPdfPage,
    flipEase: flipEase,
    flipAngle: flipAngle,
    flipShadow: flipShadow,
    flipCurl: flipCurl,
    dragProgress: dragProgress,
    shouldComplete: shouldComplete,
    WHEEL_FLIP_THRESHOLD: WHEEL_FLIP_THRESHOLD,
    WHEEL_COOLDOWN_MS: WHEEL_COOLDOWN_MS,
    WHEEL_GAP_MS: WHEEL_GAP_MS,
    normalizeWheelDelta: normalizeWheelDelta,
    createWheelPager: createWheelPager,
    COLUMN_GAP: COLUMN_GAP,
    columnLayout: columnLayout,
    pageAtOffset: pageAtOffset,
    visibleRange: visibleRange,
    pageUnderPoint: pageUnderPoint,
    scrollTopForPage: scrollTopForPage,
    atColumnEnd: atColumnEnd,
    columnAnchor: columnAnchor,
    scrollTopForAnchor: scrollTopForAnchor,
    END_ADD_QUIET_MS: END_ADD_QUIET_MS,
    END_ADD_ACCUM_GAP_MS: END_ADD_ACCUM_GAP_MS,
    END_ADD_THRESHOLD: END_ADD_THRESHOLD,
    createColumnEndGate: createColumnEndGate,
  };

  if (typeof window !== 'undefined') window.PageGeometry = PageGeometry;
  if (typeof module !== 'undefined' && module.exports) module.exports = PageGeometry;
})();
