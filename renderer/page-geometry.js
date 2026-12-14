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
  };

  if (typeof window !== 'undefined') window.PageGeometry = PageGeometry;
  if (typeof module !== 'undefined' && module.exports) module.exports = PageGeometry;
})();
