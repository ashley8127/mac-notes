/* CozyInk — paper templates + decorative patterns (renderer/paper.js).
   window.Paper.draw(ctx, w, h, paper) paints the page background:
   paper = {template:'grid'|'line'|'dot'|'blank'|..., pattern:<id>|null},
   or a custom paper the owner designed:
   {template:'custom', pattern, custom:{name, bg, style:'line'|'grid'|
   'dot'|'blank', spacing, lineColor, marginLeft/Right/Top/Bottom}},
   or an imported image paper:
   {template:'image', pattern, image:{id, name, width, height, bg,
   x, y, w}} — the image bytes live in userData/paper-templates/
   (main/storage.js); only the placement snapshot travels with the
   notebook/page. Placement stores x/y/w ONLY: height is always
   derived as w * height/width, so the original aspect ratio can
   never be squeezed or distorted. Default placement is fit-to-page
   (whole image visible, centred, leftover = bg paper colour).
   Motifs are drawn with canvas paths, very subtle (low alpha pink/gray),
   spaced far apart so handwriting stays readable. The same draw() is used
   for the on-screen page, modal previews, thumbnails and PNG/PDF export
   compositing, so what you see is what exports. */
(function () {
  'use strict';

  var TEMPLATES = [
    { id: 'grid', name: 'Grid' },
    { id: 'line', name: 'Lined' },
    { id: 'dot', name: 'Dotted' },
    { id: 'blank', name: 'Blank' },
    { id: 'cornell', name: 'Cornell' },
    { id: 'timetable', name: 'Timetable' },
    { id: 'todo', name: 'To-do list' },
    { id: 'weekly', name: 'Weekly planner' },
  ];
  var PATTERNS = [
    { id: null, name: 'No pattern' },
    { id: 'stars', name: 'Tiny stars' },
    { id: 'hearts', name: 'Hearts' },
    { id: 'flowers', name: 'Tiny flowers' },
    { id: 'clouds', name: 'Clouds' },
    { id: 'cherries', name: 'Cherries' },
    { id: 'bows', name: 'Bows' },
  ];

  var CUSTOM_STYLES = ['line', 'grid', 'dot', 'blank'];
  function clampNum(v, lo, hi, fallback) {
    var n = Number(v);
    if (!isFinite(n)) return fallback;
    return Math.max(lo, Math.min(hi, Math.round(n)));
  }
  /* Sanitise a custom spec (mirrors main/storage.js validateCustomPaper,
     but never throws: junk reads as null so draw() can fall back). */
  function normalizeCustom(spec) {
    if (!spec || typeof spec !== 'object') return null;
    var hex = function (v, fallback) {
      return typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v) ? v : fallback;
    };
    return {
      id: typeof spec.id === 'string' ? spec.id : null,
      name: typeof spec.name === 'string' && spec.name.trim() ? spec.name.trim().slice(0, 40) : 'Custom paper',
      bg: hex(spec.bg, '#fffdfb'),
      style: CUSTOM_STYLES.indexOf(spec.style) !== -1 ? spec.style : 'line',
      spacing: clampNum(spec.spacing, 12, 80, 32),
      lineColor: hex(spec.lineColor, '#d696af'),
      marginLeft: clampNum(spec.marginLeft, 0, 240, 56),
      marginRight: clampNum(spec.marginRight, 0, 240, 40),
      marginTop: clampNum(spec.marginTop, 0, 240, 48),
      marginBottom: clampNum(spec.marginBottom, 0, 240, 40),
    };
  }


  /* ---- imported image paper ---- */
  var PAGE_W = 794, PAGE_H = 1123;
  function clampFloat(v, lo, hi, fallback) {
    var n = Number(v);
    if (!isFinite(n)) return fallback;
    return Math.max(lo, Math.min(hi, Math.round(n * 10) / 10));
  }
  /* Fit an iw x ih image inside a pageW x pageH page, ratio locked,
     centred. This is the default placement for a fresh import. */
  function fitRect(iw, ih, pageW, pageH) {
    iw = Number(iw); ih = Number(ih);
    pageW = Number(pageW) || PAGE_W; pageH = Number(pageH) || PAGE_H;
    if (!(iw > 0) || !(ih > 0)) return { x: 0, y: 0, w: pageW, h: pageH };
    var scale = Math.min(pageW / iw, pageH / ih);
    var w = iw * scale, h = ih * scale;
    return { x: (pageW - w) / 2, y: (pageH - h) / 2, w: w, h: h };
  }
  /* Sanitise an image-paper spec (mirrors main/storage.js
     validateImagePaper, never throws). Returns null for junk. */
  function normalizeImage(spec) {
    if (!spec || typeof spec !== 'object') return null;
    var width = Math.round(Number(spec.width));
    var height = Math.round(Number(spec.height));
    if (!(width > 0) || !(height > 0) || width > 20000 || height > 20000) return null;
    if (typeof spec.id !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/.test(spec.id)) return null;
    var fit = fitRect(width, height, PAGE_W, PAGE_H);
    return {
      id: spec.id,
      name: typeof spec.name === 'string' && spec.name.trim() ? spec.name.trim().slice(0, 60) : 'Image paper',
      width: width, height: height,
      bg: typeof spec.bg === 'string' && /^#[0-9a-fA-F]{6}$/.test(spec.bg) ? spec.bg : '#fffdfb',
      x: clampFloat(spec.x, -PAGE_W * 3, PAGE_W * 2, fit.x),
      y: clampFloat(spec.y, -PAGE_H * 3, PAGE_H * 2, fit.y),
      w: clampFloat(spec.w, 40, PAGE_W * 3, fit.w),
    };
  }
  /* On-page rect for a spec. h is DERIVED from w and the original
     ratio — there is no stored h anywhere, so distortion is
     impossible by construction. */
  function imageRect(spec) {
    var c = normalizeImage(spec);
    if (!c) return null;
    return { x: c.x, y: c.y, w: c.w, h: c.w * c.height / c.width };
  }

  /* Decoded-image cache, keyed by template id. draw() is synchronous
     (screen, thumbnails, export compositing all share it), so a miss
     paints the bg colour, kicks off the load through the loader the
     app registers (Store.getImagePaperData), and notifies listeners
     when the bitmap lands so they can repaint. ensureImage() is the
     awaitable form export uses before compositing. */
  var imageCache = {}; // id -> {img, ready, failed, promise}
  var imageLoader = null;
  var imageReadyListeners = [];
  function setImageLoader(fn) { imageLoader = typeof fn === 'function' ? fn : null; }
  function onImageReady(cb) { if (typeof cb === 'function') imageReadyListeners.push(cb); }
  function notifyImageReady(id) {
    imageReadyListeners.slice().forEach(function (cb) { try { cb(id); } catch (e) { /* listener */ } });
  }
  function startImageLoad(id, dataUrl) {
    var entry = imageCache[id];
    if (entry && (entry.ready || entry.promise)) return entry.promise;
    entry = imageCache[id] = { img: null, ready: false, failed: false, promise: null };
    entry.promise = new Promise(function (resolve) {
      var finish = function (ok) {
        entry.failed = !ok;
        entry.failedAt = ok ? 0 : Date.now();
        if (ok) { entry.ready = true; notifyImageReady(id); }
        resolve(ok);
      };
      var load = function (src) {
        if (!src || typeof Image === 'undefined') { finish(false); return; }
        var img = new Image();
        img.onload = function () { entry.img = img; finish(true); };
        img.onerror = function () { finish(false); };
        img.src = src;
      };
      if (dataUrl) load(dataUrl);
      else if (imageLoader) {
        Promise.resolve().then(function () { return imageLoader(id); })
          .then(load, function () { finish(false); });
      } else finish(false);
    });
    return entry.promise;
  }
  /* Register already-known bytes (fresh import) so previews paint
     instantly without an IPC round-trip. */
  function registerImageData(id, dataUrl) {
    if (!id || !dataUrl) return Promise.resolve(false);
    var entry = imageCache[id];
    if (entry && entry.ready) return Promise.resolve(true);
    if (entry) delete imageCache[id];
    return startImageLoad(id, dataUrl);
  }
  function ensureImage(spec) {
    var c = normalizeImage(spec);
    if (!c) return Promise.resolve(false);
    var entry = imageCache[c.id];
    if (entry && entry.ready) return Promise.resolve(true);
    // Retry a failed load at most every 5s (draw() calls this on
    // every repaint; a missing file must not spam IPC).
    if (entry && entry.failed && Date.now() - (entry.failedAt || 0) > 5000) {
      delete imageCache[c.id];
    } else if (entry && entry.failed) {
      return Promise.resolve(false);
    }
    return startImageLoad(c.id, spec && spec.dataUrl);
  }
  function isImageReady(spec) {
    var c = normalizeImage(spec);
    return !!(c && imageCache[c.id] && imageCache[c.id].ready);
  }
  function cachedImage(spec) {
    var c = normalizeImage(spec);
    var entry = c && imageCache[c.id];
    return entry && entry.ready ? entry.img : null;
  }
  /* Paint image paper over a w x h page: bg first (the leftover
     around a fitted image is paper, never stretched image), then
     the image at its placement rect, ratio locked. */
  function drawImagePaper(ctx, w, h, spec) {
    var c = normalizeImage(spec);
    if (!c) { ctx.fillStyle = '#fffdfb'; ctx.fillRect(0, 0, w, h); return; }
    ctx.fillStyle = c.bg;
    ctx.fillRect(0, 0, w, h);
    var img = cachedImage(c);
    if (img) {
      var r = imageRect(c);
      // Specs are in A4 page px; scale if the caller paints a
      // different-sized page (thumbnails scale the ctx instead, so
      // this is normally 1).
      // One uniform scale for both axes: ratio locked even if a
      // caller ever paints a non-A4 box.
      var s = w / PAGE_W;
      ctx.drawImage(img, r.x * s, r.y * s, r.w * s, r.h * s);
    } else {
      ensureImage(spec);
    }
  }

  function normalize(paper) {
    paper = paper || {};
    var custom = paper.template === 'custom' ? normalizeCustom(paper.custom) : null;
    var image = paper.template === 'image' ? normalizeImage(paper.image) : null;
    var t = custom ? 'custom' : image ? 'image'
      : TEMPLATES.some(function (x) { return x.id === paper.template; }) ? paper.template : 'grid';
    var p = paper.pattern || null;
    if (!PATTERNS.some(function (x) { return x.id === p; })) p = null;
    return { template: t, pattern: p, custom: custom, image: image };
  }

  /* Paint a custom paper over the whole w x h page. Lines/dots live
     inside the margin box; 'line' also gets a vertical margin rule.
     lw lets picker previews (drawn scaled down) keep lines visible. */
  function drawCustom(ctx, w, h, spec, lw) {
    var c = normalizeCustom(spec);
    if (!c) return;
    ctx.fillStyle = c.bg;
    ctx.fillRect(0, 0, w, h);
    var x0 = c.marginLeft, x1 = w - c.marginRight;
    var y0 = c.marginTop, y1 = h - c.marginBottom;
    if (x1 <= x0 || y1 <= y0 || c.style === 'blank') return;
    ctx.strokeStyle = c.lineColor;
    ctx.fillStyle = c.lineColor;
    ctx.lineWidth = lw || 1;
    if (c.style === 'line' || c.style === 'grid') {
      ctx.beginPath();
      for (var y = y0 + c.spacing; y < y1; y += c.spacing) {
        ctx.moveTo(x0, y + 0.5); ctx.lineTo(x1, y + 0.5);
      }
      if (c.style === 'grid') {
        for (var x = x0 + c.spacing; x < x1; x += c.spacing) {
          ctx.moveTo(x + 0.5, y0); ctx.lineTo(x + 0.5, y1);
        }
      }
      ctx.stroke();
      if (c.style === 'line' && c.marginLeft > 0) {
        ctx.save();
        ctx.globalAlpha = 0.85;
        ctx.lineWidth = (lw || 1) * 1.4;
        ctx.beginPath(); ctx.moveTo(x0 + 0.5, 0); ctx.lineTo(x0 + 0.5, h); ctx.stroke();
        ctx.restore();
      }
    } else if (c.style === 'dot') {
      var r = Math.max(1.4, (lw || 1) * 1.5);
      for (var dx = x0 + c.spacing; dx < x1; dx += c.spacing) {
        for (var dy = y0 + c.spacing; dy < y1; dy += c.spacing) {
          ctx.beginPath(); ctx.arc(dx, dy, r, 0, Math.PI * 2); ctx.fill();
        }
      }
    }
  }

  /* ---- tiny motif painters, centred at (x,y), ~s px across ---- */
  function star(ctx, x, y, s) {
    ctx.beginPath();
    for (var i = 0; i < 10; i++) {
      var r = i % 2 === 0 ? s / 2 : s / 4.4;
      var a = -Math.PI / 2 + i * Math.PI / 5;
      var px = x + Math.cos(a) * r, py = y + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.closePath(); ctx.fill();
  }
  function heart(ctx, x, y, s) {
    var t = s / 2;
    ctx.beginPath();
    ctx.moveTo(x, y + t * 0.85);
    ctx.bezierCurveTo(x - t * 1.25, y, x - t * 0.65, y - t, x, y - t * 0.3);
    ctx.bezierCurveTo(x + t * 0.65, y - t, x + t * 1.25, y, x, y + t * 0.85);
    ctx.fill();
  }
  function flower(ctx, x, y, s) {
    for (var i = 0; i < 5; i++) {
      var a = i * (Math.PI * 2 / 5) - Math.PI / 2;
      ctx.beginPath();
      ctx.arc(x + Math.cos(a) * s * 0.3, y + Math.sin(a) * s * 0.3, s * 0.26, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.beginPath(); ctx.arc(x, y, s * 0.16, 0, Math.PI * 2); ctx.fill();
  }
  function cloud(ctx, x, y, s) {
    ctx.beginPath();
    ctx.arc(x - s * 0.28, y + s * 0.1, s * 0.26, 0, Math.PI * 2);
    ctx.arc(x, y - s * 0.12, s * 0.34, 0, Math.PI * 2);
    ctx.arc(x + s * 0.3, y + s * 0.1, s * 0.24, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillRect(x - s * 0.5, y + s * 0.08, s, s * 0.26);
  }
  function cherries(ctx, x, y, s) {
    ctx.save();
    ctx.lineWidth = Math.max(1, s * 0.07);
    ctx.beginPath();
    ctx.moveTo(x + s * 0.32, y - s * 0.45);
    ctx.quadraticCurveTo(x, y - s * 0.1, x - s * 0.28, y + s * 0.18);
    ctx.moveTo(x + s * 0.32, y - s * 0.45);
    ctx.quadraticCurveTo(x + s * 0.34, y - s * 0.05, x + s * 0.26, y + s * 0.3);
    ctx.stroke();
    ctx.beginPath(); ctx.arc(x - s * 0.28, y + s * 0.3, s * 0.24, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(x + s * 0.26, y + s * 0.42, s * 0.24, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }
  function bow(ctx, x, y, s) {
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x - s * 0.55, y - s * 0.42, x - s * 0.52, y);
    ctx.quadraticCurveTo(x - s * 0.55, y + s * 0.42, x, y);
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x + s * 0.55, y - s * 0.42, x + s * 0.52, y);
    ctx.quadraticCurveTo(x + s * 0.55, y + s * 0.42, x, y);
    ctx.fill();
    ctx.beginPath(); ctx.arc(x, y, s * 0.14, 0, Math.PI * 2); ctx.fill();
  }
  var MOTIFS = { stars: star, hearts: heart, flowers: flower, clouds: cloud, cherries: cherries, bows: bow };

  function draw(ctx, w, h, paper) {
    var p = normalize(paper);
    ctx.save();
    if (p.template === 'custom') {
      drawCustom(ctx, w, h, p.custom, 1);
    } else if (p.template === 'image') {
      drawImagePaper(ctx, w, h, p.image);
    } else {
      ctx.fillStyle = '#fffdfb';
      ctx.fillRect(0, 0, w, h);
    }

    var step = 28;
    if (p.template === 'grid') {
      ctx.strokeStyle = 'rgba(214,150,175,0.35)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (var x = step; x < w; x += step) { ctx.moveTo(x + 0.5, 0); ctx.lineTo(x + 0.5, h); }
      for (var y = step; y < h; y += step) { ctx.moveTo(0, y + 0.5); ctx.lineTo(w, y + 0.5); }
      ctx.stroke();
    } else if (p.template === 'line') {
      ctx.strokeStyle = 'rgba(150,175,214,0.45)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (var ly = 44; ly < h; ly += 34) { ctx.moveTo(0, ly + 0.5); ctx.lineTo(w, ly + 0.5); }
      ctx.stroke();
      ctx.strokeStyle = 'rgba(232,140,160,0.55)';
      ctx.beginPath(); ctx.moveTo(64.5, 0); ctx.lineTo(64.5, h); ctx.stroke();
    } else if (p.template === 'dot') {
      ctx.fillStyle = 'rgba(190,150,175,0.55)';
      for (var dx = step; dx < w; dx += step) {
        for (var dy = step; dy < h; dy += step) {
          ctx.beginPath(); ctx.arc(dx, dy, 1.6, 0, Math.PI * 2); ctx.fill();
        }
      }
    }

    if (p.template === 'cornell') {
      ctx.strokeStyle = 'rgba(214,120,160,0.6)'; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(w * 0.3, 70); ctx.lineTo(w * 0.3, h - 190); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(36, h - 190); ctx.lineTo(w - 36, h - 190); ctx.stroke();
      ctx.strokeStyle = 'rgba(150,175,214,0.4)'; ctx.lineWidth = 1;
      ctx.beginPath();
      for (var cy = 104; cy < h - 200; cy += 34) { ctx.moveTo(36, cy); ctx.lineTo(w - 36, cy); }
      ctx.stroke();
      ctx.fillStyle = 'rgba(198,93,123,0.75)';
      ctx.font = '600 17px sans-serif';
      ctx.fillText('Keywords / questions', 44, 52);
      ctx.fillText('Notes', w * 0.3 + 22, 52);
      ctx.fillText('Summary', 44, h - 158);
    } else if (p.template === 'timetable') {
      var days = ['Mon','Tue','Wed','Thu','Fri','Sat','Sun'];
      var x0 = 76, y0 = 84, cw = (w - x0 - 36) / 7, ch = (h - y0 - 60) / 12;
      ctx.font = '600 16px sans-serif'; ctx.fillStyle = 'rgba(198,93,123,0.8)';
      ctx.fillText('Timetable', 44, 50);
      days.forEach(function (d, i) { ctx.fillText(d, x0 + i * cw + cw / 2 - 10, y0 - 14); });
      ctx.font = '13px sans-serif'; ctx.fillStyle = 'rgba(120,120,140,0.8)';
      for (var hr = 0; hr < 12; hr++) ctx.fillText(String(7 + hr) + ':00', 38, y0 + hr * ch + ch / 2 + 5);
      ctx.strokeStyle = 'rgba(214,150,175,0.5)'; ctx.lineWidth = 1; ctx.beginPath();
      for (var vx = 0; vx <= 7; vx++) { ctx.moveTo(x0 + vx * cw, y0); ctx.lineTo(x0 + vx * cw, y0 + 12 * ch); }
      for (var hy = 0; hy <= 12; hy++) { ctx.moveTo(x0, y0 + hy * ch); ctx.lineTo(x0 + 7 * cw, y0 + hy * ch); }
      ctx.stroke();
    } else if (p.template === 'todo') {
      ctx.fillStyle = 'rgba(198,93,123,0.8)'; ctx.font = '600 20px sans-serif';
      ctx.fillText('To-do list', 56, 62);
      ctx.strokeStyle = 'rgba(198,93,123,0.65)'; ctx.lineWidth = 1.6;
      ctx.beginPath();
      for (var ty = 108; ty < h - 70; ty += 52) ctx.rect(56, ty - 20, 24, 24);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(150,175,214,0.45)'; ctx.lineWidth = 1; ctx.beginPath();
      for (var tl = 108; tl < h - 70; tl += 52) { ctx.moveTo(100, tl + 6); ctx.lineTo(w - 56, tl + 6); }
      ctx.stroke();
    } else if (p.template === 'weekly') {
      var wdays = ['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'];
      ctx.fillStyle = 'rgba(198,93,123,0.85)'; ctx.font = '600 20px sans-serif';
      ctx.fillText('Weekly planner', 48, 54);
      var bx = 48, bw = w - 96, bh = (h - 130) / 7;
      wdays.forEach(function (d, i) {
        var by = 78 + i * bh;
        ctx.fillStyle = i % 2 ? 'rgba(243,198,211,0.18)' : 'rgba(206,181,212,0.16)';
        ctx.fillRect(bx, by, bw, bh - 10);
        ctx.strokeStyle = 'rgba(214,150,175,0.55)'; ctx.lineWidth = 1;
        ctx.strokeRect(bx, by, bw, bh - 10);
        ctx.fillStyle = 'rgba(160,70,100,0.85)'; ctx.font = '600 16px sans-serif';
        ctx.fillText(d, bx + 16, by + 26);
        ctx.strokeStyle = 'rgba(150,175,214,0.35)'; ctx.beginPath();
        for (var wl = by + 52; wl < by + bh - 18; wl += 28) { ctx.moveTo(bx + 16, wl); ctx.lineTo(bx + bw - 16, wl); }
        ctx.stroke();
      });
    }

    if (p.pattern && MOTIFS[p.pattern]) {
      var paint = MOTIFS[p.pattern];
      ctx.fillStyle = 'rgba(231,150,180,0.20)';
      ctx.strokeStyle = 'rgba(160,170,150,0.35)';
      var gap = 112, size = 17, row = 0;
      for (var my = gap * 0.6; my < h; my += gap, row++) {
        var offset = row % 2 === 0 ? gap * 0.55 : gap * 1.1;
        for (var mx = offset; mx < w; mx += gap) paint(ctx, mx, my, size);
      }
    }
    ctx.restore();
  }


  /* Crisp picker-tile preview. draw() paints a full A4 page; scaled to a
     ~110px tile its 1px, low-alpha lines vanish, so tiles get a schematic
     version: same layout, but line widths, spacing, labels and alpha are
     sized for the tile so every template reads at a glance. */
  function drawPreview(ctx, w, h, paper) {
    var p = normalize(paper);
    var u = w / 100; // 1 unit = 1% of tile width
    ctx.save();
    if (p.template === 'image') {
      // Exact placement, scaled from A4 page px (ratio locked).
      ctx.scale(w / PAGE_W, h / PAGE_H);
      drawImagePaper(ctx, PAGE_W, PAGE_H, p.image);
      ctx.restore();
      return;
    }
    if (p.template === 'custom') {
      // Exact geometry, scaled from A4 page px; thicker lines so the
      // ruling survives at tile size.
      ctx.scale(w / 794, h / 1123);
      drawCustom(ctx, 794, 1123, p.custom, 794 / w);
      ctx.restore();
      return;
    }
    ctx.fillStyle = '#fffdfb';
    ctx.fillRect(0, 0, w, h);
    ctx.lineCap = 'round';
    var pink = 'rgba(198,93,123,0.85)';
    var pinkLine = 'rgba(214,120,160,0.75)';
    var blueLine = 'rgba(110,150,205,0.75)';
    function lines(x0, x1, y0, y1, step, style, lw) {
      ctx.strokeStyle = style; ctx.lineWidth = lw; ctx.beginPath();
      for (var y = y0; y <= y1; y += step) { ctx.moveTo(x0, y); ctx.lineTo(x1, y); }
      ctx.stroke();
    }
    function label(text, x, y, size, style, align) {
      ctx.fillStyle = style || pink;
      ctx.font = '700 ' + size + 'px sans-serif';
      ctx.textAlign = align || 'left';
      ctx.fillText(text, x, y);
      ctx.textAlign = 'left';
    }

    if (p.template === 'grid') {
      var gs = w / 7;
      ctx.strokeStyle = 'rgba(205,130,165,0.65)'; ctx.lineWidth = Math.max(1, u * 0.9);
      ctx.beginPath();
      for (var gx = gs; gx < w; gx += gs) { ctx.moveTo(gx, 0); ctx.lineTo(gx, h); }
      for (var gy = gs; gy < h; gy += gs) { ctx.moveTo(0, gy); ctx.lineTo(w, gy); }
      ctx.stroke();
    } else if (p.template === 'line') {
      lines(0, w, h * 0.1, h * 0.96, h / 11, blueLine, Math.max(1, u * 0.9));
      ctx.strokeStyle = 'rgba(225,110,140,0.85)'; ctx.lineWidth = Math.max(1.2, u * 1.1);
      ctx.beginPath(); ctx.moveTo(w * 0.15, 0); ctx.lineTo(w * 0.15, h); ctx.stroke();
    } else if (p.template === 'dot') {
      ctx.fillStyle = 'rgba(175,115,155,0.85)';
      var ds = w / 6.5, dr = Math.max(1.4, u * 1.7);
      for (var dx = ds * 0.7; dx < w; dx += ds) {
        for (var dy = ds * 0.7; dy < h; dy += ds) {
          ctx.beginPath(); ctx.arc(dx, dy, dr, 0, Math.PI * 2); ctx.fill();
        }
      }
    } else if (p.template === 'cornell') {
      label('Keywords', w * 0.06, h * 0.075, u * 6.6);
      label('Notes', w * 0.4, h * 0.075, u * 6.6);
      ctx.strokeStyle = pinkLine; ctx.lineWidth = Math.max(1.4, u * 1.3);
      ctx.beginPath();
      ctx.moveTo(w * 0.32, h * 0.1); ctx.lineTo(w * 0.32, h * 0.8);
      ctx.moveTo(w * 0.06, h * 0.8); ctx.lineTo(w * 0.94, h * 0.8);
      ctx.stroke();
      lines(w * 0.38, w * 0.94, h * 0.17, h * 0.76, h / 13, blueLine, Math.max(1, u * 0.85));
      lines(w * 0.07, w * 0.27, h * 0.17, h * 0.76, h / 9, 'rgba(214,150,175,0.6)', Math.max(1, u * 0.85));
      label('Summary', w * 0.07, h * 0.87, u * 7.5);
      lines(w * 0.07, w * 0.94, h * 0.91, h * 0.97, h / 16, blueLine, Math.max(1, u * 0.85));
    } else if (p.template === 'timetable') {
      label('Timetable', w * 0.07, h * 0.07, u * 8.5);
      var days = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
      var x0 = w * 0.16, y0 = h * 0.15, cw = (w * 0.93 - x0) / 7, ch = (h * 0.95 - y0) / 8;
      days.forEach(function (d, i) { label(d, x0 + i * cw + cw / 2, y0 - h * 0.018, u * 7, pink, 'center'); });
      for (var hr = 0; hr < 8; hr++) {
        label(String(7 + hr), w * 0.13, y0 + hr * ch + ch * 0.68, u * 6.5, 'rgba(120,120,140,0.9)', 'right');
      }
      ctx.strokeStyle = 'rgba(205,130,165,0.7)'; ctx.lineWidth = Math.max(1, u * 0.9);
      ctx.beginPath();
      for (var vx = 0; vx <= 7; vx++) { ctx.moveTo(x0 + vx * cw, y0); ctx.lineTo(x0 + vx * cw, y0 + 8 * ch); }
      for (var hy = 0; hy <= 8; hy++) { ctx.moveTo(x0, y0 + hy * ch); ctx.lineTo(x0 + 7 * cw, y0 + hy * ch); }
      ctx.stroke();
      ctx.fillStyle = 'rgba(243,198,211,0.55)';
      ctx.fillRect(x0 + 1, y0 + 1, cw - 2, ch * 2 - 2);
      ctx.fillRect(x0 + cw * 3 + 1, y0 + ch * 3 + 1, cw - 2, ch * 2 - 2);
      ctx.fillStyle = 'rgba(168,223,207,0.55)';
      ctx.fillRect(x0 + cw * 5 + 1, y0 + ch + 1, cw - 2, ch * 3 - 2);
    } else if (p.template === 'todo') {
      label('To-do list', w * 0.09, h * 0.08, u * 9);
      var rows = 7, ry = h * 0.15, rh = (h * 0.94 - ry) / rows;
      for (var i = 0; i < rows; i++) {
        var cy = ry + i * rh;
        ctx.strokeStyle = pinkLine; ctx.lineWidth = Math.max(1.3, u * 1.2);
        ctx.strokeRect(w * 0.09, cy, w * 0.11, w * 0.11);
        if (i < 2) { // ticked boxes read instantly as a checklist
          ctx.strokeStyle = pink; ctx.beginPath();
          ctx.moveTo(w * 0.105, cy + w * 0.055);
          ctx.lineTo(w * 0.14, cy + w * 0.09);
          ctx.lineTo(w * 0.19, cy + w * 0.02);
          ctx.stroke();
        }
        ctx.strokeStyle = blueLine; ctx.lineWidth = Math.max(1, u * 0.9);
        ctx.beginPath(); ctx.moveTo(w * 0.27, cy + w * 0.085); ctx.lineTo(w * 0.92, cy + w * 0.085); ctx.stroke();
      }
    } else if (p.template === 'weekly') {
      label('Weekly planner', w * 0.07, h * 0.065, u * 8.5);
      var wdays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
      var by0 = h * 0.1, bh = (h * 0.96 - by0) / 7;
      wdays.forEach(function (d, i) {
        var by = by0 + i * bh;
        ctx.fillStyle = i % 2 ? 'rgba(243,198,211,0.4)' : 'rgba(206,181,212,0.38)';
        ctx.fillRect(w * 0.07, by, w * 0.86, bh * 0.86);
        ctx.strokeStyle = 'rgba(205,130,165,0.65)'; ctx.lineWidth = Math.max(1, u * 0.85);
        ctx.strokeRect(w * 0.07, by, w * 0.86, bh * 0.86);
        label(d, w * 0.11, by + bh * 0.42, u * 7);
        lines(w * 0.3, w * 0.89, by + bh * 0.36, by + bh * 0.72, bh * 0.36, blueLine, Math.max(1, u * 0.8));
      });
    }
    // 'blank' intentionally paints nothing — the contrast is the point.

    if (p.pattern && MOTIFS[p.pattern]) {
      var paint = MOTIFS[p.pattern];
      ctx.fillStyle = 'rgba(231,130,170,0.55)';
      ctx.strokeStyle = 'rgba(140,160,130,0.7)';
      var gap = w / 3.1, size = w * 0.17, row = 0;
      for (var my = gap * 0.55; my < h; my += gap, row++) {
        var offset = row % 2 === 0 ? gap * 0.55 : gap * 1.05;
        for (var mx = offset; mx < w; mx += gap) paint(ctx, mx, my, size);
      }
    }
    ctx.restore();
  }

  var Paper = { TEMPLATES: TEMPLATES, PATTERNS: PATTERNS, CUSTOM_STYLES: CUSTOM_STYLES,
    PAGE_W: PAGE_W, PAGE_H: PAGE_H,
    normalize: normalize, normalizeCustom: normalizeCustom, normalizeImage: normalizeImage,
    fitRect: fitRect, imageRect: imageRect,
    draw: draw, drawPreview: drawPreview, drawCustom: drawCustom, drawImagePaper: drawImagePaper,
    setImageLoader: setImageLoader, onImageReady: onImageReady,
    registerImageData: registerImageData, ensureImage: ensureImage, isImageReady: isImageReady };
  if (typeof window !== 'undefined') window.Paper = Paper;
  if (typeof module !== 'undefined' && module.exports) module.exports = Paper;
})();
