// CozyInk — PDF layer (renderer/pdf.js)
//
// Plain script (no modules). PDF.js is loaded by index.html as an ES module
// before this script and exposed as window.pdfjsLib:
//
//   <script type="module">
//     import * as pdfjsLib from '../node_modules/pdfjs-dist/build/pdf.min.mjs';
//     pdfjsLib.GlobalWorkerOptions.workerSrc = '../node_modules/pdfjs-dist/build/pdf.worker.min.mjs';
//     window.pdfjsLib = pdfjsLib;
//   </script>
//
// Module scripts execute asynchronously, so window.pdfjsLib may not exist
// yet when this file runs. isReady() reports that state; load() polls for
// up to 5s before giving up. No console errors are produced when pdfjsLib
// is absent.
//
// Exposes window.PDF:
//   isReady()                                   -> boolean
//   load(data)                                  -> doc handle (opaque)
//   pageCount(doc)                              -> number
//   renderPage(doc, pageIndex, canvas, scale)   -> {width, height}
//   renderPageToDataUrl(doc, pageIndex, scale)  -> data URL string
//   getPageSize(doc, pageIndex)                 -> {width, height} (PDF points, scale 1)
//
// pageIndex is 0-based everywhere (PDF.js itself is 1-based internally).
// renderPage renders devicePixelRatio-aware: backing store is scaled by
// window.devicePixelRatio, and the returned width/height are CSS pixels
// (the rendered size at the requested scale, before DPR multiplication).

(function () {
  'use strict';

  var POLL_INTERVAL_MS = 100;
  var POLL_TIMEOUT_MS = 5000;

  // Per-doc render cache: key `${pageIndex}@${scale}` -> {width, height}.
  // Only the most recent render is kept, so a repeated identical request
  // is skipped. Cleared on every load().
  var renderCache = new WeakMap(); // doc -> Map(key -> {width, height})

  function isReady() {
    return typeof window !== 'undefined' &&
      typeof window.pdfjsLib !== 'undefined' &&
      window.pdfjsLib !== null;
  }

  // Wait until window.pdfjsLib exists, polling every 100ms up to 5s.
  // Resolves with the pdfjsLib object; rejects with a clear error on timeout.
  function waitForPdfjs() {
    if (isReady()) {
      return Promise.resolve(window.pdfjsLib);
    }
    return new Promise(function (resolve, reject) {
      var waited = 0;
      var timer = setInterval(function () {
        if (isReady()) {
          clearInterval(timer);
          resolve(window.pdfjsLib);
        } else {
          waited += POLL_INTERVAL_MS;
          if (waited >= POLL_TIMEOUT_MS) {
            clearInterval(timer);
            reject(new Error('PDF.js hasn’t finished loading'));
          }
        }
      }, POLL_INTERVAL_MS);
    });
  }

  function assertValidPageIndex(doc, pageIndex) {
    if (!Number.isInteger(pageIndex) || pageIndex < 0 || pageIndex >= doc.numPages) {
      throw new Error('Invalid PDF page: ' + pageIndex);
    }
  }

  function cacheKey(pageIndex, scale) {
    return pageIndex + '@' + scale;
  }

  function getCache(doc) {
    var cache = renderCache.get(doc);
    if (!cache) {
      cache = new Map();
      renderCache.set(doc, cache);
    }
    return cache;
  }

  // data: Uint8Array (decoded from base64 by the caller).
  // Returns an opaque doc handle (the PDF.js PDFDocumentProxy).
  // Throws Error('Couldn’t open PDF file: ...') on invalid data.
  async function load(data) {
    var pdfjsLib = await waitForPdfjs();
    if (!(data instanceof Uint8Array) || data.length === 0) {
      throw new Error('Couldn’t open PDF file: empty or invalid data.');
    }
    var doc;
    try {
      // workerSrc is already set by index.html; rely on it.
      // cMaps / standard fonts / wasm image decoders ship inside
      // pdfjs-dist; without these URLs scanned (JBIG2/JPEG2000) and
      // CID-font PDFs silently fail to load/render in the packaged app.
      var base = '../node_modules/pdfjs-dist/';
      var loadingTask = pdfjsLib.getDocument({
        data: data,
        cMapUrl: base + 'cmaps/', cMapPacked: true,
        standardFontDataUrl: base + 'standard_fonts/',
      });
      doc = await loadingTask.promise;
    } catch (err) {
      throw new Error('Couldn’t open PDF file: ' + (err && err.message ? err.message : err));
    }
    // Fresh doc -> fresh cache.
    renderCache.set(doc, new Map());
    return doc;
  }

  async function pageCount(doc) {
    if (!doc || typeof doc.numPages !== 'number') {
      throw new Error('Couldn’t open PDF file: document hasn’t been loaded.');
    }
    return doc.numPages;
  }

  // PDF points at scale 1 (before any scaling / DPR).
  async function getPageSize(doc, pageIndex) {
    assertValidPageIndex(doc, pageIndex);
    var page = await doc.getPage(pageIndex + 1); // PDF.js is 1-based
    var viewport = page.getViewport({ scale: 1, rotation: page.rotate });
    return { width: viewport.width, height: viewport.height };
  }

  // Render one page into a <canvas>.
  // scale: chosen by the caller so the page fills the A4 width
  // (794 CSS px): scale = 794 / viewportWidthAtScale1.
  // The canvas backing store is rendered at scale * devicePixelRatio and
  // canvas.width/height are set to those device pixels; the returned
  // {width, height} are CSS pixels at the requested scale. The caller sets
  // canvas.style.width/height (e.g. 794px wide) via CSS.
  // Every call renders into the passed canvas — no render skipping:
  // export compositing (app.js compositePageCanvas) renders the same
  // doc/page/scale into a fresh canvas, which a dims cache would leave blank.
  async function renderPage(doc, pageIndex, canvas, scale) {
    assertValidPageIndex(doc, pageIndex);
    if (!canvas || typeof canvas.getContext !== 'function') {
      throw new Error('renderPage: invalid canvas.');
    }
    if (typeof scale !== 'number' || !(scale > 0)) {
      throw new Error('renderPage: invalid scale: ' + scale);
    }

    var page = await doc.getPage(pageIndex + 1); // PDF.js is 1-based
    var viewport = page.getViewport({ scale: scale, rotation: page.rotate });

    var dpr = (typeof window !== 'undefined' && window.devicePixelRatio) || 1;
    var outputScale = scale * dpr;
    var outputViewport = page.getViewport({ scale: outputScale, rotation: page.rotate });

    var ctx = canvas.getContext('2d');

    // Clear first, then resize the backing store (resizing also clears,
    // but an explicit clear keeps the intent obvious and covers the case
    // where dimensions are unchanged).
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    canvas.width = Math.floor(outputViewport.width);
    canvas.height = Math.floor(outputViewport.height);

    var renderContext = {
      canvasContext: ctx,
      viewport: outputViewport
    };
    await page.render(renderContext).promise;

    return { width: viewport.width, height: viewport.height };
  }

  // Render one page off-screen and return a PNG data URL (for export
  // compositing). Same scale convention as renderPage.
  async function renderPageToDataUrl(doc, pageIndex, scale) {
    assertValidPageIndex(doc, pageIndex);
    if (typeof scale !== 'number' || !(scale > 0)) {
      throw new Error('renderPageToDataUrl: invalid scale: ' + scale);
    }
    var page = await doc.getPage(pageIndex + 1); // PDF.js is 1-based
    var viewport = page.getViewport({ scale: scale, rotation: page.rotate });

    var dpr = (typeof window !== 'undefined' && window.devicePixelRatio) || 1;
    var outputScale = scale * dpr;
    var outputViewport = page.getViewport({ scale: outputScale, rotation: page.rotate });

    var canvas = document.createElement('canvas');
    canvas.width = Math.floor(outputViewport.width);
    canvas.height = Math.floor(outputViewport.height);
    var ctx = canvas.getContext('2d');
    await page.render({ canvasContext: ctx, viewport: outputViewport }).promise;
    return canvas.toDataURL('image/png');
  }

  window.PDF = {
    isReady: isReady,
    load: load,
    pageCount: pageCount,
    renderPage: renderPage,
    renderPageToDataUrl: renderPageToDataUrl,
    getPageSize: getPageSize
  };
})();
