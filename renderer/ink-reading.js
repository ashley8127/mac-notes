/* MacNotes ink + reading helpers — pure logic, no DOM.
 *
 * Shared by app.js (clipboard paste, custom sticker library, reading
 * mode) and unit-tested directly in Node by the QA harness. The
 * calligraphy stroke maths itself lives in draw.js (the engine must
 * stay self-contained); this file owns the image/reading maths:
 *
 *   findTrimBounds(data, w, h[, opts])  content bounds of an RGBA
 *     buffer, ignoring transparent pixels and the near-uniform
 *     border colour sampled from the corners (whitespace / screenshot
 *     borders). Returns {x,y,w,h} or null when nothing is content.
 *   removeBackgroundEdges(data, w, h[, opts])  simple background
 *     removal: flood-fill from the image edges through pixels close
 *     to the border colour, clearing their alpha (with a feathered
 *     edge). Mutates and returns the RGBA buffer; interior regions
 *     that merely share the background colour are kept.
 *   fitWithin(srcW, srcH, maxW, maxH)   aspect-preserving fit size.
 *   insertedImageSize(srcW, srcH, pageW, pageH)  on-page size for an
 *     inserted/pasted image: natural size, fitted inside the page.
 *   resizedImageSize(ow, oh, targetW, maxW, maxH)  corner-drag size
 *     that keeps the ow:oh aspect ratio exactly.
 *   cropRectFromFractions(w, h, crop)   {left,top,right,bottom} 0..1
 *     fractions -> pixel rect (always at least 1x1, inside the image).
 *   normalizeCustomStickers(list)       validate/cap a saved sticker
 *     library ([{id,name,dataUrl,createdAt}]); junk entries dropped.
 *   swipeDirection(dx, dy[, opts])      -1 prev / +1 next / 0 none
 *     for a reading-mode swipe (horizontal, decisive, not a scroll).
 *   readingStep(index, delta, count)    clamped next page index.
 *   paperSoundPlan()                    envelope/filter keyframes for
 *     the synthesized page-turn sound (app.js renders it with
 *     WebAudio noise — no audio asset, fully local).
 */
(function () {
  'use strict';

  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

  /* ------------------------------------------------------------ images */

  // Median-ish border colour: average the four corners (each a small
  // patch so one stray pixel cannot poison it). Transparent corners
  // contribute nothing; returns null when every corner is transparent.
  function borderColor(data, w, h) {
    var patch = Math.max(1, Math.min(6, Math.floor(Math.min(w, h) / 8) || 1));
    var corners = [[0, 0], [w - patch, 0], [0, h - patch], [w - patch, h - patch]];
    var r = 0, g = 0, b = 0, n = 0;
    corners.forEach(function (c) {
      for (var y = c[1]; y < c[1] + patch; y++) {
        for (var x = c[0]; x < c[0] + patch; x++) {
          var i = (y * w + x) * 4;
          if (data[i + 3] < 16) continue;
          r += data[i]; g += data[i + 1]; b += data[i + 2]; n++;
        }
      }
    });
    if (!n) return null;
    return { r: r / n, g: g / n, b: b / n };
  }

  function colorDistance(data, i, c) {
    var dr = data[i] - c.r, dg = data[i + 1] - c.g, db = data[i + 2] - c.b;
    return Math.sqrt(dr * dr + dg * dg + db * db);
  }

  // Content bounds. A pixel is background when it is (nearly)
  // transparent or within `tolerance` (RGB distance) of the border
  // colour. When the border colour is near-white the tolerance also
  // swallows off-white screenshot margins; a coloured border (e.g. a
  // photo with a solid frame) trims the same way. opts.pad grows the
  // result by that many px (clamped to the image). Returns null when
  // the whole image reads as background.
  function findTrimBounds(data, w, h, opts) {
    opts = opts || {};
    if (!data || !(w > 0) || !(h > 0) || data.length < w * h * 4) return null;
    var tolerance = opts.tolerance != null ? opts.tolerance : 28;
    var alphaMin = opts.alphaMin != null ? opts.alphaMin : 16;
    var bg = borderColor(data, w, h);
    var minX = w, minY = h, maxX = -1, maxY = -1;
    for (var y = 0; y < h; y++) {
      for (var x = 0; x < w; x++) {
        var i = (y * w + x) * 4;
        if (data[i + 3] < alphaMin) continue;
        if (bg && colorDistance(data, i, bg) <= tolerance) continue;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
    if (maxX < 0) return null;
    var pad = Math.max(0, Math.floor(opts.pad || 0));
    minX = Math.max(0, minX - pad); minY = Math.max(0, minY - pad);
    maxX = Math.min(w - 1, maxX + pad); maxY = Math.min(h - 1, maxY + pad);
    return { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 };
  }

  // Simple background removal: BFS flood-fill inward from every edge
  // pixel that is transparent or close to the border colour. Only
  // edge-connected background is cleared, so a white shirt in the
  // middle of a photo on a white backdrop survives. Pixels within
  // `feather` distance beyond the tolerance get partial alpha so the
  // cut edge is not a hard halo. Mutates `data`, returns
  // {data, removed} (removed = pixels made fully transparent).
  function removeBackgroundEdges(data, w, h, opts) {
    opts = opts || {};
    if (!data || !(w > 0) || !(h > 0) || data.length < w * h * 4) {
      return { data: data, removed: 0 };
    }
    var tolerance = opts.tolerance != null ? opts.tolerance : 42;
    var feather = opts.feather != null ? opts.feather : 30;
    var bg = borderColor(data, w, h);
    var seen = new Uint8Array(w * h);
    var queue = [];
    function trySeed(x, y) {
      var p = y * w + x;
      if (seen[p]) return;
      var i = p * 4;
      if (data[i + 3] < 16 || (bg && colorDistance(data, i, bg) <= tolerance + feather)) {
        seen[p] = 1; queue.push(p);
      }
    }
    for (var x = 0; x < w; x++) { trySeed(x, 0); trySeed(x, h - 1); }
    for (var y = 0; y < h; y++) { trySeed(0, y); trySeed(w - 1, y); }
    var removed = 0;
    while (queue.length) {
      var p = queue.pop();
      var px = p % w, py = (p - px) / w;
      var i = p * 4;
      var dist = bg ? colorDistance(data, i, bg) : 0;
      if (data[i + 3] < 16 || dist <= tolerance) {
        if (data[i + 3] !== 0) removed++;
        data[i + 3] = 0;
      } else if (feather > 0) {
        // Feather band: fade alpha with distance past the tolerance,
        // but do not flood further through a feathered pixel unless
        // it is still mostly background-coloured.
        var t = clamp((dist - tolerance) / feather, 0, 1);
        data[i + 3] = Math.round(data[i + 3] * t);
        if (t > 0.65) continue;
      }
      if (px > 0) trySeed(px - 1, py);
      if (px < w - 1) trySeed(px + 1, py);
      if (py > 0) trySeed(px, py - 1);
      if (py < h - 1) trySeed(px, py + 1);
    }
    return { data: data, removed: removed };
  }

  // Aspect-preserving size that fits inside maxW x maxH. Never
  // upscales past the source unless opts.upscale; never below 1px.
  function fitWithin(srcW, srcH, maxW, maxH, opts) {
    opts = opts || {};
    srcW = Math.max(1, srcW || 1); srcH = Math.max(1, srcH || 1);
    var scale = Math.min(maxW / srcW, maxH / srcH);
    if (!opts.upscale) scale = Math.min(1, scale);
    if (!(scale > 0) || !isFinite(scale)) scale = 1;
    return {
      w: Math.max(1, Math.round(srcW * scale)),
      h: Math.max(1, Math.round(srcH * scale)),
      scale: scale,
    };
  }

  // On-page size for an inserted (or pasted) image, from its natural
  // pixel size: keep the original aspect ratio and natural size,
  // fitted inside the page margins when the image is huge. Small
  // images (icons, snippets) are lifted to a usable 180px wide —
  // the same rule clipboard paste has always used — but never
  // stretched: h always follows w at the source ratio.
  function insertedImageSize(srcW, srcH, pageW, pageH) {
    srcW = Math.max(1, srcW || 1); srcH = Math.max(1, srcH || 1);
    var fit = fitWithin(srcW, srcH,
      Math.max(80, (pageW || 794) - 140),
      Math.max(200, (pageH || 1123) - 280), { upscale: true });
    var w = Math.min(fit.w, Math.max(srcW, 180));
    return { w: Math.max(1, Math.round(w)), h: Math.max(1, Math.round(fit.h * w / fit.w)) };
  }

  // Corner-drag resize: the new width is clamped to the page (and so
  // the derived height fits too), and h is always ow:oh at that
  // width — no independent height clamp that could stretch the
  // image. The 40px floor is on width only; a very wide image may
  // end up shorter than 40px tall, which is fine (its resize handle
  // sits outside the box).
  function resizedImageSize(ow, oh, targetW, maxW, maxH) {
    ow = Math.max(1, ow || 1); oh = Math.max(1, oh || 1);
    var hi = Math.max(40, maxW || Infinity);
    if (maxH > 0) hi = Math.min(hi, Math.max(40, maxH * ow / oh));
    var w = clamp(targetW || ow, Math.min(40, hi), hi);
    // Round to 2dp so float dust cannot push h a hair past maxH.
    return { w: Math.round(w * 100) / 100, h: Math.round(oh * w / ow * 100) / 100 };
  }

  // Centre a w x h box on a pageW x pageH page (paste placement),
  // nudged down a little so it does not sit under the page title.
  function centeredPlacement(w, h, pageW, pageH) {
    return {
      x: Math.round(clamp((pageW - w) / 2, 0, Math.max(0, pageW - w))),
      y: Math.round(clamp((pageH - h) / 2 - 40, 24, Math.max(24, pageH - h - 24))),
    };
  }

  // Crop fractions {left,top,right,bottom} (each 0..0.9, right/bottom
  // measured in from that edge) -> pixel rect inside w x h.
  function cropRectFromFractions(w, h, crop) {
    crop = crop || {};
    var left = clamp(Number(crop.left) || 0, 0, 0.9);
    var top = clamp(Number(crop.top) || 0, 0, 0.9);
    var right = clamp(Number(crop.right) || 0, 0, 0.9);
    var bottom = clamp(Number(crop.bottom) || 0, 0, 0.9);
    if (left + right > 0.95) { var s = 0.95 / (left + right); left *= s; right *= s; }
    if (top + bottom > 0.95) { var s2 = 0.95 / (top + bottom); top *= s2; bottom *= s2; }
    var x = Math.floor(left * w), y = Math.floor(top * h);
    var cw = Math.max(1, Math.round(w * (1 - left - right)));
    var ch = Math.max(1, Math.round(h * (1 - top - bottom)));
    if (x + cw > w) cw = w - x;
    if (y + ch > h) ch = h - y;
    return { x: x, y: y, w: Math.max(1, cw), h: Math.max(1, ch) };
  }

  /* ------------------------------------------------------ sticker library */

  var MAX_STICKERS = 80;
  var MAX_STICKER_DATA_URL = 1600000; // ~1.2MB of PNG per sticker

  function isImageDataUrl(s) {
    return typeof s === 'string' &&
      /^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(s) &&
      s.length <= MAX_STICKER_DATA_URL;
  }

  // Validate a persisted library: keep well-formed entries only,
  // newest first, capped. Names are trimmed to a sane length.
  function normalizeCustomStickers(list) {
    if (!Array.isArray(list)) return [];
    var out = [];
    for (var i = 0; i < list.length && out.length < MAX_STICKERS; i++) {
      var s = list[i];
      if (!s || typeof s !== 'object' || !isImageDataUrl(s.dataUrl)) continue;
      out.push({
        id: typeof s.id === 'string' && s.id ? s.id.slice(0, 80) : 'sticker-' + i,
        name: (typeof s.name === 'string' && s.name.trim() ? s.name.trim() : 'My sticker').slice(0, 60),
        dataUrl: s.dataUrl,
        createdAt: typeof s.createdAt === 'number' && isFinite(s.createdAt) ? s.createdAt : 0,
      });
    }
    return out;
  }

  /* ------------------------------------------------------------ reading */

  // A decisive horizontal swipe flips; a mostly-vertical drag (trying
  // to scroll) or a short nudge does not. Swipe left = next page.
  function swipeDirection(dx, dy, opts) {
    opts = opts || {};
    var min = opts.minDistance != null ? opts.minDistance : 48;
    if (!isFinite(dx) || !isFinite(dy)) return 0;
    if (Math.abs(dx) < min) return 0;
    if (Math.abs(dy) > Math.abs(dx) * 0.7) return 0;
    return dx < 0 ? 1 : -1;
  }

  function readingStep(index, delta, count) {
    if (!(count > 0)) return 0;
    return clamp((index || 0) + (delta || 0), 0, count - 1);
  }

  // Keyframes for the synthesized paper sound: filtered noise whose
  // band-pass sweeps up as the leaf lifts and settles as it lands,
  // with a soft gain envelope (no click at either end). app.js maps
  // these onto WebAudio ramps; keeping the numbers here makes the
  // shape testable without an AudioContext.
  function paperSoundPlan() {
    return {
      duration: 0.42,
      gain: [
        { t: 0, v: 0 }, { t: 0.07, v: 0.5 }, { t: 0.2, v: 0.85 },
        { t: 0.33, v: 0.45 }, { t: 0.42, v: 0 },
      ],
      filterHz: [
        { t: 0, v: 500 }, { t: 0.14, v: 1900 },
        { t: 0.28, v: 1200 }, { t: 0.42, v: 650 },
      ],
      filterQ: 0.9,
      peakGain: 0.16,
    };
  }

  var api = {
    borderColor: borderColor,
    findTrimBounds: findTrimBounds,
    removeBackgroundEdges: removeBackgroundEdges,
    fitWithin: fitWithin,
    insertedImageSize: insertedImageSize,
    resizedImageSize: resizedImageSize,
    centeredPlacement: centeredPlacement,
    cropRectFromFractions: cropRectFromFractions,
    isImageDataUrl: isImageDataUrl,
    normalizeCustomStickers: normalizeCustomStickers,
    MAX_STICKERS: MAX_STICKERS,
    MAX_STICKER_DATA_URL: MAX_STICKER_DATA_URL,
    swipeDirection: swipeDirection,
    readingStep: readingStep,
    paperSoundPlan: paperSoundPlan,
  };

  if (typeof window !== 'undefined') window.InkReading = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
