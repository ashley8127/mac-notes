/* MacNotes — PIXEL ART library room home.
   The scene is laid out in 480x300 logical units but rendered onto a
   1920x1200 backing canvas (SS=4): every pixel-art rect is drawn SSxSS,
   so the art stays chunky, while text is real semibold (600) sans-serif
   rendered at backing resolution — crisp and fully readable, Vietnamese
   diacritics included (the old 3x5 bitmap font was neither).
   All furniture is placed like a real room: shelves on the back wall, a
   standing office whiteboard (metal frame, legs, caster wheels, marker
   tray, clean blank surface) on the left, clock/reminders board on clear
   wall (vertically centred on the window beside it), window + pinboard +
   desk on the right — the desk objects are separate zones: desk calendar
   = Calendar, book/card stack = Flashcard sets, pen cup = Pen settings —
   purple sofa with
   a sleeping cat in front. Zone caption pills were removed (owner
   0.4.4): zones identify themselves by hover tooltip only.
   Ambient animation is stepped (quantised time) for a pixel-faithful feel:
   lamp flicker, plant sway, mug steam, clock, cat breathing,
   drifting clouds / twinkling stars, floating "Z"s. The loop throttles
   and pauses when the home view is hidden. */
(function () {
 'use strict';
  var W = 480, H = 300;

  var SS = 4; // backing-store supersample: 480x300 scene -> 1920x1200 canvas
  var FONT_STACK = 'system-ui, -apple-system, "Segoe UI", "Helvetica Neue", Arial, "Noto Sans", sans-serif';
  var LABEL_WEIGHT = 600; // semibold room sign/nameplates (owner round 4)

  /* ---------- colour helpers ---------- */
  function hexRgb(hex) {
    var m = /^#?([0-9a-f]{6})$/i.exec(String(hex || ''));
    if (!m) return [200, 160, 180];
    var n = parseInt(m[1], 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  function shade(hex, amt) { // amt -1..1 (darken..lighten)
    var c = hexRgb(hex).map(function (v) {
      return Math.max(0, Math.min(255, Math.round(amt < 0 ? v * (1 + amt) : v + (255 - v) * amt)));
    });
    return 'rgb(' + c[0] + ',' + c[1] + ',' + c[2] + ')';
  }
  function luminance(hex) {
    var c = hexRgb(hex);
    return (0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2]) / 255;
  }
  function seedRand(seed) {
    var h = 2166136261, s = String(seed);
    for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return function () { h = Math.imul(h ^ (h >>> 15), 2246822519); h ^= h >>> 13; return ((h >>> 0) % 10000) / 10000; };
  }

  /* ---------- palettes: day room / evening room ---------- */
  var DAY = {
    wallA:'#F9E3EC', wallB:'#F4CFDE', stripe:'#FBEAF1', wainscot:'#EFB9CC', rail:'#E29DB6',
    floorA:'#DDA96E', floorB:'#CE9557', floorSeam:'#A9763F', baseboard:'#E8B7C9',
    wood:'#B07A45', woodDark:'#7E5732', woodLight:'#D9AC77', cavity:'#7A5230', cavityTop:'#654326',
    sofa:'#8B7BC0', sofaDark:'#6C5B9E', sofaLight:'#A99BD1', cushion:'#9B8AC9',
    skyA:'#9ED8F2', skyB:'#DFF4FD', hillA:'#9CC49A', hillB:'#7FAE86', curtain:'#EFA8BE', curtainDark:'#D97F9B',
    rugA:'#F6CBD8', rugB:'#EFA8BE', rugC:'#E39DB4', glow:0.35, outline:'#5A3A34'
  };
  var EVE = {
    wallA:'#35315C', wallB:'#2B2749', stripe:'#322E57', wainscot:'#2E2A52', rail:'#4A4276',
    floorA:'#7A5636', floorB:'#68482C', floorSeam:'#4E3520', baseboard:'#3D3560',
    wood:'#8A5F38', woodDark:'#5E4023', woodLight:'#A97C50', cavity:'#54381E', cavityTop:'#45301B',
    sofa:'#6E5CA6', sofaDark:'#554682', sofaLight:'#8B7BC0', cushion:'#7E6BB0',
    skyA:'#1B2347', skyB:'#33406E', hillA:'#2E3A5E', hillB:'#232C4C', curtain:'#8B6FA8', curtainDark:'#6C5589',
    rugA:'#4A3560', rugB:'#3D2C52', rugC:'#5A4276', glow:0.95, outline:'#241A2E'
  };
  var PIN_COLORS = ['#FFE8A3','#FFC9D6','#C9E8D8','#C5DBF5','#E3D4F5','#FFD9BE'];

  /* ---------- state ---------- */
  var canvas = null, ctx = null, cb = {};
  var data = { bookcases: [], notebooksByBc: {}, pinNotes: [], remindCount: 0,
    musicPlaying: false, flashcardCount: 0, exams: [], timerRunning: false,
    gramophoneVariant: 1 };
  var hover = null;          // hovered hit-zone
  var pop = null;            // {id, start} click bounce
  var sparkles = [];         // click sparkle particles
  var dropZone = null;       // zone highlighted during PDF drag
  var focusIdx = -1;         // keyboard-focused zone index
  var visible = true, rafId = 0, lastDraw = 0;
  var zones = [];            // hit zones, rebuilt each layout (priority order)
  var vaseSpot = null;       // the ONE lily vase spot, picked per frame
  var SOFA_DX = -16;         // sofa + coffee table + rug shifted left (owner 0.4.4); centre 224 = bookcase wall centre
  /* Wall geometry shared by drawing + hit zones. The reminders board
     (50x70 at y=34, centre 69) is vertically centred on the window
     beside it (78 tall at y=30, centre 69) — owner: it sat too low. */
  var WINDOW_RECT = { x: 396, y: 30, w: 74, h: 78 };
  var REMIND_RECT = { x: 340, y: 34, w: 50, h: 70 };
  /* Desk objects (desk top y=200, desk x=358): each is its OWN zone. */
  var DESK_CAL_RECT = { x: 366, y: 166, w: 30, h: 34 };   // desk calendar
  var DESK_STACK_RECT = { x: 406, y: 180, w: 30, h: 20 }; // books + card stack
  var DESK_CUP_RECT = { x: 462, y: 179, w: 10, h: 21 };   // pen cup + pens

  function theme() {
    try { return document.documentElement.dataset.theme === 'dark' ? EVE : DAY; }
    catch (e) { return DAY; }
  }
  function isDark() { return theme() === EVE; }

  /* ---------- pixel drawing primitives (fillRect only) ---------- */
  function R(x, y, w, h, color) {
    if (w <= 0 || h <= 0) return;
    ctx.fillStyle = color;
    ctx.fillRect(Math.round(x) * SS, Math.round(y) * SS,
                 Math.round(w) * SS, Math.round(h) * SS);
  }
  function outline(x, y, w, h, color) {
    R(x, y, w, 1, color); R(x, y + h - 1, w, 1, color);
    R(x, y, 1, h, color); R(x + w - 1, y, 1, h, color);
  }
  function px(x, y, color) { R(x, y, 1, 1, color); }
  // filled pixel ellipse (rows of rects)
  function ellipse(cx, cy, rx, ry, color) {
    for (var y = -ry; y <= ry; y++) {
      var t = ry === 0 ? 0 : y / ry;
      var half = Math.floor(rx * Math.sqrt(Math.max(0, 1 - t * t)));
      R(cx - half, cy + y, half * 2 + 1, 1, color);
    }
  }
  function circle(cx, cy, r, color) { ellipse(cx, cy, r, r, color); }
  // pixel line (Bresenham)
  function line(x0, y0, x1, y1, color, thick) {
    var dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0);
    var sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1, err = dx + dy;
    for (;;) {
      R(x0, y0, thick || 1, thick || 1, color);
      if (x0 === x1 && y0 === y1) break;
      var e2 = 2 * err;
      if (e2 >= dy) { err += dy; x0 += sx; }
      if (e2 <= dx) { err += dx; y0 += sy; }
    }
  }
  function dither(x, y, w, h, color, step) {
    ctx.fillStyle = color;
    for (var yy = y; yy < y + h; yy += 1)
      for (var xx = x + ((yy % 2) ? step : 0); xx < x + w; xx += step * 2)
        ctx.fillRect(xx * SS, yy * SS, SS, SS);
  }
  /* ---------- readable text (real sans, backing resolution) ---------- */
  function setFont(size, weight, spacing, italic) {
    ctx.font = (italic ? 'italic ' : '') + (weight || LABEL_WEIGHT) + ' ' +
      (size * SS) + 'px ' + FONT_STACK;
    try { ctx.letterSpacing = ((spacing || 0) * SS) + 'px'; } catch (e) {}
  }
  function measure(str, size, weight, spacing) {
    setFont(size, weight, spacing);
    return ctx.measureText(String(str)).width / SS;
  }
  /* Fit str into maxW: shrink the font a little first (down to minSize),
     then ellipsise. Returns {str, size, width} in logical units. */
  function fitText(str, maxW, size, weight, spacing, minSize) {
    var t = String(str == null ? '' : str);
    var sz = size, floor = minSize || Math.max(6, size - 2);
    var w = measure(t, sz, weight, spacing);
    while (w > maxW && sz > floor) { sz -= 0.25; w = measure(t, sz, weight, spacing); }
    if (w > maxW) {
      while (t.length > 1) {
        t = t.slice(0, -1).replace(/\s+$/, '');
        w = measure(t + '…', sz, weight, spacing);
        if (w <= maxW) { t += '…'; break; }
      }
    }
    return { str: t, size: sz, width: w };
  }
  /* Draw text centred on (cx, cy) unless align:'left' (x = left edge).
     opts: size, weight, spacing, maxW, minSize, italic, shadow (colour). */
  function drawText(str, cx, cy, color, opts) {
    opts = opts || {};
    var size = opts.size || 8.5;
    var fit = opts.maxW
      ? fitText(str, opts.maxW, size, opts.weight, opts.spacing, opts.minSize)
      : { str: String(str), size: size,
          width: measure(str, size, opts.weight, opts.spacing) };
    setFont(fit.size, opts.weight, opts.spacing, opts.italic);
    ctx.textAlign = opts.align === 'left' ? 'left' : 'center';
    ctx.textBaseline = 'middle';
    if (opts.shadow) {
      ctx.fillStyle = opts.shadow;
      ctx.fillText(fit.str, (cx + (opts.align === 'left' ? 0 : (opts.spacing || 0) / 2) + 0.7) * SS, (cy + 0.9) * SS);
    }
    ctx.fillStyle = color;
    /* letterSpacing adds space after the last glyph too, which would
       shift centred text half a step left — compensate so spaced
       labels (sign, calendar month) sit dead centre. */
    var tx = opts.align === 'left' ? cx : cx + (opts.spacing || 0) / 2;
    ctx.fillText(fit.str, tx * SS, cy * SS);
    try { ctx.letterSpacing = '0px'; } catch (e) {}
    return fit;
  }
  function roundedRect(x, y, w, h, r, fill, border) {
    var X = x * SS, Y = y * SS, Wd = w * SS, Hd = h * SS, Rd = Math.min(r, h / 2) * SS;
    ctx.beginPath();
    ctx.moveTo(X + Rd, Y);
    ctx.arcTo(X + Wd, Y, X + Wd, Y + Hd, Rd);
    ctx.arcTo(X + Wd, Y + Hd, X, Y + Hd, Rd);
    ctx.arcTo(X, Y + Hd, X, Y, Rd);
    ctx.arcTo(X, Y, X + Wd, Y, Rd);
    ctx.closePath();
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (border) { ctx.strokeStyle = border; ctx.lineWidth = SS * 0.9; ctx.stroke(); }
  }
  /* Pill / nameplate label centred on (cx, cy). opts: size, weight,
     spacing, maxW (text), padX, h, bg, border, shadow. */
  function pill(cx, cy, str, color, opts) {
    opts = opts || {};
    var size = opts.size || 8.5;
    var fit = fitText(str, opts.maxW || 400, size, opts.weight, opts.spacing, opts.minSize);
    var w = fit.width + (opts.padX == null ? 14 : opts.padX);
    var h = opts.h || 15;
    var r = opts.radius == null ? h / 2 : opts.radius;
    if (opts.shadow !== false)
      roundedRect(cx - w / 2, cy - h / 2 + 1.6, w, h, r, 'rgba(70,35,45,0.20)');
    roundedRect(cx - w / 2, cy - h / 2, w, h, r, opts.bg, opts.border);
    drawText(fit.str, cx, cy + 0.3, color,
      { size: fit.size, weight: opts.weight, spacing: opts.spacing });
    return { w: w, h: h };
  }
  /* Rotated spine text — now only for the '+N more' overflow count;
     notebook/book titles are NOT drawn on spines (tooltip only). */
  function spineText(str, cx, cy, maxLen, color) {
    var fit = fitText(str, maxLen, 7.5, LABEL_WEIGHT, 0.2, 6);
    ctx.save();
    ctx.translate(cx * SS, cy * SS);
    ctx.rotate(-Math.PI / 2);
    setFont(fit.size, LABEL_WEIGHT, 0.2);
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = color;
    ctx.fillText(fit.str, 0, 0);
    ctx.restore();
    try { ctx.letterSpacing = '0px'; } catch (e) {}
  }
  function star4(cx, cy, color) {
    px(cx, cy - 2, color); px(cx, cy + 2, color); px(cx - 2, cy, color); px(cx + 2, cy, color);
    px(cx, cy - 1, color); px(cx, cy + 1, color); px(cx - 1, cy, color); px(cx + 1, cy, color);
    px(cx, cy, '#FFFFFF');
  }

  /* Small centred "+" glyph (7x7, 3 thick) for add-notebook slots.
     (cx, cy) is the exact centre pixel — the old 11x11 glyph filled
     the whole dashed slot and looked oversized/off-centre. */
  function plusGlyph(cx, cy, color) {
    R(cx - 1, cy - 3, 3, 7, color);
    R(cx - 3, cy - 1, 7, 3, color);
  }

  /* ---------- layout geometry (shared by drawing + hit zones) ---------- */
  var BC_AREA = { x: 114, y: 44, w: 220, h: 168 };
  function bookcaseCells() {
    var list = data.bookcases || [];
    if (!list.length) return [{ empty: true, x: 150, y: 44, w: 184, h: 168 }];
    var shown = list.length > 8 ? list.slice(0, 7) : list;
    var cells = shown.length + (list.length > 8 ? 1 : 0);
    var cols = cells <= 4 ? cells : cells <= 6 ? 3 : 4;
    var rows = Math.ceil(cells / cols);
    var gap = 5;
    var unitW = cells === 1 ? 124 : Math.floor((BC_AREA.w - gap * (cols - 1)) / cols);
    var unitH = Math.floor((BC_AREA.h - gap * (rows - 1)) / rows);
    var startX = BC_AREA.x + Math.round((BC_AREA.w - (unitW * cols + gap * (cols - 1))) / 2);
    var out = shown.map(function (bc, i) {
      return { bc: bc, x: startX + (i % cols) * (unitW + gap),
               y: BC_AREA.y + Math.floor(i / cols) * (unitH + gap), w: unitW, h: unitH };
    });
    if (list.length > 8) {
      var i = shown.length;
      out.push({ overflow: list.slice(7), x: startX + (i % cols) * (unitW + gap),
                 y: BC_AREA.y + Math.floor(i / cols) * (unitH + gap), w: unitW, h: unitH });
    }
    return out;
  }
  function paletteOf(bc) {
    if (cb.paletteOf) return cb.paletteOf(bc);
    if (bc && bc.palette && bc.palette.length) return bc.palette;
    return ['#C65D7B', '#EFA8BE', '#F9E8EE', '#F3C6D3', '#E88CA0'];
  }
  /* Spine slots inside one bookcase cell. The "+" / "+N" slot always
     gets a real slot: when the shelves are completely full the last
     spine gives up its place to the overflow slot. */
  function spineLayout(cell) {
    var notebooks = (data.notebooksByBc && data.notebooksByBc[cell.bc.id]) || [];
    var inner = { x: cell.x + 5, y: cell.y + 19, w: cell.w - 10, h: cell.h - 28 };
    var rows = cell.h > 110 ? 2 : 1;
    var rowH = Math.floor(inner.h / rows);
    var cap = Math.max(3, Math.floor((inner.w - 2) / 13));
    var totalSlots = rows * cap;
    var full = notebooks.length >= totalSlots;
    var shown = full ? totalSlots - 1 : notebooks.length;
    var spines = [], plus = null, freeAreas = [];
    var rowEndX = [];
    for (var r = 0; r < rows; r++) {
      var baseline = inner.y + rowH * (r + 1) - 3;
      var cx = inner.x + 2;
      for (var i = r * cap; i < Math.min(shown, (r + 1) * cap); i++) {
        var h = Math.min(rowH - 7, Math.round((rowH - 7) * (0.88 + ((i * 37) % 13) / 100)));
        spines.push({ nb: notebooks[i], idx: i, x: cx, y: baseline - h, w: 11, h: h, baseline: baseline });
        cx += 13;
      }
      rowEndX.push(cx);
    }
    if (notebooks.length) {
      var slotRow = Math.floor(shown / cap), slotCol = shown % cap;
      var pBaseline = inner.y + rowH * (slotRow + 1) - 3;
      var ph = Math.min(rowH - 9, 52);
      plus = { kind: full ? 'overflow' : 'new',
               count: full ? notebooks.length - shown : 0,
               x: inner.x + 2 + slotCol * 13, y: pBaseline - ph, w: 11, h: ph, baseline: pBaseline };
      rowEndX[slotRow] = plus.x + 13;
    }
    /* Free shelf space after the real spines + "+" slot. It stays
       EMPTY (owner 0.4.4: no decorative fake spines/stacks — a spine
       exists only for a real notebook); the only thing that may sit
       in it is the room's single lily vase (see pickVaseSpot).
       Empty bookcases get no free areas: empty shelves + "+" only. */
    for (var d = 0; d < rows; d++) {
      var dBaseline = inner.y + rowH * (d + 1) - 3;
      if (notebooks.length && inner.x + inner.w - rowEndX[d] > 12)
        freeAreas.push({ row: d, x: rowEndX[d] + 1, baseline: dBaseline,
                         w: inner.x + inner.w - rowEndX[d] - 2, rowH: rowH });
    }
    return { notebooks: notebooks, inner: inner, rows: rows, rowH: rowH,
             spines: spines, plus: plus, freeAreas: freeAreas };
  }

  function buildZones() {
    zones = [];
    bookcaseCells().forEach(function (cell) {
      if (cell.empty) {
        zones.push({ id: 'create-first', x: cell.x + 32, y: cell.y + 96, w: cell.w - 64, h: 20,
          tip: 'Create your first bookcase', action: function () { cb.onNewBookcase && cb.onNewBookcase(); } });
        return;
      }
      if (cell.overflow) {
        zones.push({ id: 'bc-overflow', x: cell.x, y: cell.y, w: cell.w, h: cell.h,
          tip: cell.overflow.length + ' more bookcases — show all',
          action: function () { cb.onOverflow && cb.onOverflow(cell.overflow); } });
        return;
      }
      var bc = cell.bc, lay = spineLayout(cell);
      lay.spines.forEach(function (s) {
        zones.push({ id: 'spine:' + bc.id + ':' + s.nb.id, kind: 'spine', bc: bc, nb: s.nb,
          x: s.x - 1, y: s.y - 3, w: s.w + 2, h: s.h + 3,
          tip: 'Open “' + s.nb.title + '”' +
            (s.nb.locked ? ' · locked' : s.nb.kind === 'book' ? ' · PDF book'
              : s.nb.pageCount != null ? ' · ' + s.nb.pageCount + (s.nb.pageCount === 1 ? ' page' : ' pages') : '') +
           ' · right-click for options',
          action: function () { cb.onNotebook && cb.onNotebook(bc, s.nb); } });
      });
      if (!lay.notebooks.length) {
        var cxm = cell.x + Math.floor(cell.w / 2);
        zones.push({ id: 'plus:' + bc.id, kind: 'plus', bc: bc, x: cxm - 9, y: cell.y + Math.floor(cell.h / 2) - 16,
          w: 18, h: 34, tip: 'New notebook in “' + bc.title + '”',
          action: function () { cb.onNewNotebook && cb.onNewNotebook(bc); } });
      } else if (lay.plus) {
        var p = lay.plus;
        zones.push({ id: 'plus:' + bc.id, kind: 'plus', bc: bc, x: p.x - 1, y: p.y - 3, w: p.w + 2, h: p.h + 3,
          tip: p.kind === 'overflow'
            ? p.count + ' more notebooks in “' + bc.title + '” — see all'
            : 'New notebook in “' + bc.title + '”',
          action: p.kind === 'overflow'
            ? function () { cb.onBookcase && cb.onBookcase(bc); }
            : function () { cb.onNewNotebook && cb.onNewNotebook(bc); } });
      }
      zones.push({ id: 'bc:' + bc.id, kind: 'bookcase', bc: bc, x: cell.x, y: cell.y, w: cell.w, h: cell.h,
        tip: '“' + bc.title + '” — bookcase options',
        action: function () { cb.onBookcase && cb.onBookcase(bc); } });
    });
    zones.push({ id: 'whiteboard', x: 34, y: 52, w: 76, h: 168, tip: 'Whiteboard',
      action: function () { cb.onZone && cb.onZone('whiteboard'); } });
    zones.push({ id: 'vinyl', x: 4, y: 172, w: 122, h: 112, tip: 'Focus music',
      action: function () { cb.onZone && cb.onZone('vinyl'); } });
    zones.push({ id: 'reminds', x: REMIND_RECT.x - 2, y: REMIND_RECT.y - 2,
      w: REMIND_RECT.w + 4, h: REMIND_RECT.h + 4, tip: 'Reminders — tap the clock',
      action: function () { cb.onZone && cb.onZone('reminds'); } });
    zones.push({ id: 'pinboard', x: 394, y: 114, w: 78, h: 62, tip: 'Pinboard — sticky notes & pictures',
      action: function () { cb.onZone && cb.onZone('pinboard'); } });
    /* Desk objects are separate zones (owner): desk calendar opens
       Calendar, the stack Flashcard sets, the pen cup Pen settings,
       the coffee mug Study stats & timer; the desk body/drawers open
       nothing. Coffee + exam-badge zones come before Calendar so
       they win any overlap; coffee zone stops before the pen cup. */
    zones.push({ id: 'coffee', x: 441, y: 180, w: 20, h: 27,
      tip: data.timerRunning ? 'Coffee — study timer running' : 'Coffee — study stats & timer',
      action: function () { cb.onZone && cb.onZone('coffee'); } });
    var exam = nearestExam(new Date());
    if (exam) {
      zones.push({ id: 'exam-badge', x: 366, y: 220, w: 100, h: 22,
        tip: countdownLabel(exam) + ' — exam countdown',
        action: function () { cb.onZone && cb.onZone('calendar'); } });
    }
    zones.push({ id: 'calendar', x: DESK_CAL_RECT.x - 2, y: DESK_CAL_RECT.y - 2,
      w: DESK_CAL_RECT.w + 4, h: DESK_CAL_RECT.h + 4,
      tip: exam ? 'Calendar — desk calendar · ' + countdownLabel(exam) : 'Calendar — desk calendar',
      action: function () { cb.onZone && cb.onZone('calendar'); } });
    zones.push({ id: 'flashcards', x: DESK_STACK_RECT.x - 2, y: DESK_STACK_RECT.y - 2,
      w: DESK_STACK_RECT.w + 4, h: DESK_STACK_RECT.h + 4,
      tip: 'Flashcard sets — saved cards & quizzes' +
        (data.flashcardCount > 0 ? ' (' + data.flashcardCount + ')' : ''),
      action: function () { cb.onZone && cb.onZone('flashcards'); } });
    zones.push({ id: 'pen-settings', x: DESK_CUP_RECT.x - 1, y: DESK_CUP_RECT.y - 3,
      w: DESK_CUP_RECT.w + 3, h: DESK_CUP_RECT.h + 5,
      tip: 'Pen settings — smoothness & pressure',
      action: function () { cb.onZone && cb.onZone('pen-settings'); } });
    zones.push({ id: 'new-bookcase', x: 32, y: 24, w: 80, h: 21, tip: 'Add a new bookcase',
      action: function () { cb.onNewBookcase && cb.onNewBookcase(); } });
    return zones;
  }
  function zoneAt(x, y) {
    for (var i = 0; i < zones.length; i++) {
      var z = zones[i];
      if (x >= z.x && x < z.x + z.w && y >= z.y && y < z.y + z.h) return z;
    }
    return null;
  }
  /* Hover lift + click bounce offset for an object id. */
  function liftFor(id, now) {
    var dy = 0;
    if (hover && hover.id === id) dy -= 2;
    if (pop && pop.id === id) {
      var ph = Math.min(1, (now - pop.start) / 200);
      dy -= Math.round(4 * Math.sin(Math.PI * ph));
    }
    return dy;
  }

  /* ---------- exam countdown (desk calendar badge) ---------- */
  function daysUntilExam(dateKey, from) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateKey || ''));
    if (!m) return null;
    var f = from || new Date();
    var a = Date.UTC(f.getFullYear(), f.getMonth(), f.getDate());
    var b = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    return Math.round((b - a) / 86400000);
  }
  /* Nearest exam today-or-later, with daysLeft; null when none. The
     badge text is computed from the frame's date, so it rolls over
     at midnight with the room's normal redraw. */
  function nearestExam(from) {
    var best = null;
    (data.exams || []).forEach(function (e) {
      if (!e || !e.name) return;
      var days = daysUntilExam(e.date, from);
      if (days == null || days < 0) return;
      if (!best || days < best.daysLeft) best = { name: e.name, date: e.date, daysLeft: days };
    });
    return best;
  }
  function countdownLabel(exam) {
    if (!exam) return '';
    if (exam.daysLeft === 0) return exam.name + ' · today!';
    if (exam.daysLeft === 1) return exam.name + ' · tomorrow';
    return exam.name + ' · ' + exam.daysLeft + ' days';
  }

  /* ---------- room shell ---------- */
  function drawRoom(P, step) {
    // wall with soft vertical stripes
    R(0, 0, W, 208, P.wallB);
    for (var x = 0; x < W; x += 24) R(x, 0, 12, 208, P.stripe);
    R(0, 0, W, 26, P.wallA);
    // wainscot + rail + baseboard
    R(0, 186, W, 22, P.wainscot);
    R(0, 184, W, 3, P.rail);
    for (var wx = 8; wx < W; wx += 32) { R(wx, 190, 22, 1, P.rail); R(wx, 190, 1, 13, P.rail); R(wx + 22, 190, 1, 13, P.rail); }
    R(0, 204, W, 5, P.baseboard);
    // warm wood floor: horizontal planks with seams + staggered joints
    for (var fy = 209, row = 0; fy < H; fy += 13, row++) {
      R(0, fy, W, 13, row % 2 ? P.floorB : P.floorA);
      R(0, fy, W, 1, P.floorSeam);
      for (var jx = (row % 3) * 53 + 30; jx < W; jx += 118) R(jx, fy + 1, 1, 12, P.floorSeam);
      // grain flecks
      var rand = seedRand('floor' + row);
      for (var g = 0; g < 26; g++) R(Math.floor(rand() * W), fy + 3 + Math.floor(rand() * 8), 5, 1, P.floorSeam);
    }
    // window light pooling on the floor
    ctx.globalAlpha = isDark() ? 0.10 : 0.20;
    for (var ly = 0; ly < 44; ly++) R(392 - ly, 212 + ly, 74, 1, isDark() ? '#B9C8FF' : '#FFE3A8');
    ctx.globalAlpha = 1;
    // rug (concentric pixel ellipses), centred under the shifted sofa
    var rugCx = 240 + SOFA_DX;
    ellipse(rugCx, 284, 122, 16, P.rugC);
    ellipse(rugCx, 284, 108, 13, P.rugB);
    ellipse(rugCx, 284, 90, 10, P.rugA);
    for (var dx = -72; dx <= 72; dx += 24) { px(rugCx + dx, 284, P.rugC); px(rugCx + dx + 1, 284, P.rugC); }
  }

  function drawBunting(P, step) {
    var cols = ['#F3C6D3', '#CEB5D4', '#F5E2AC', '#A8DFCF', '#B7D4EE', '#F8CBA8'];
    var x0 = 118, x1 = 332;
    for (var x = x0; x <= x1; x++) {
      var t = (x - x0) / (x1 - x0);
      var y = Math.round(4 + Math.sin(t * Math.PI) * 10);
      px(x, y, isDark() ? '#8A7BA8' : '#C98CA3');
    }
    for (var i = 0; i < 9; i++) {
      var fx = x0 + 10 + i * 24;
      var ft = (fx - x0) / (x1 - x0);
      var fy = Math.round(4 + Math.sin(ft * Math.PI) * 10) + 1 + ((step + i) % 4 === 0 ? 1 : 0);
      for (var r = 0; r < 8; r++) R(fx + Math.floor(r / 2), fy + r, 11 - r, 1, cols[i % cols.length]);
    }
  }

  function drawWindow(P, step, now) {
    var x = WINDOW_RECT.x, y = WINDOW_RECT.y, w = WINDOW_RECT.w, h = WINDOW_RECT.h;
    R(x - 3, y - 3, w + 6, h + 6, P.woodDark);
    R(x, y, w, h, P.wood);
    // sky in bands
    for (var sy = 0; sy < h - 8; sy += 8) R(x + 4, y + 4 + sy, w - 8, 8, sy < 28 ? P.skyA : P.skyB);
    if (isDark()) {
      var rand = seedRand('stars');
      for (var i = 0; i < 22; i++) {
        var sx = x + 6 + Math.floor(rand() * (w - 12)), syy = y + 6 + Math.floor(rand() * 38);
        ctx.globalAlpha = ((step + i) % 4 < 2) ? 1 : 0.35;
        px(sx, syy, '#FFEFC4');
      }
      ctx.globalAlpha = 1;
      circle(x + 54, y + 20, 9, '#F7E7B8');
      circle(x + 59, y + 16, 8, P.skyA);
    } else {
      circle(x + 56, y + 19, 10, '#FFDF8E');
      circle(x + 56, y + 19, 7, '#FFEFAE');
      // drifting pixel clouds
      [0, 1].forEach(function (ci) {
        var cx = x + 8 + ((Math.floor(now / 900) + ci * 37) % 58);
        var cy = y + 13 + ci * 17;
        R(cx, cy, 18, 4, '#FFFFFF'); R(cx + 3, cy - 3, 11, 3, '#FFFFFF'); R(cx + 5, cy + 4, 9, 2, '#FFFFFF');
      });
    }
    // hills
    for (var hx = 0; hx < w - 8; hx++) {
      var h1 = 12 + Math.round(Math.sin(hx / 11) * 4);
      R(x + 4 + hx, y + h - 4 - h1, 1, h1, P.hillA);
      var h2 = 6 + Math.round(Math.cos(hx / 13) * 3);
      R(x + 4 + hx, y + h - 4 - h2, 1, h2, P.hillB);
    }
    // mullions
    R(x + Math.floor(w / 2) - 1, y + 4, 3, h - 8, P.woodDark);
    R(x + 4, y + Math.floor(h / 2), w - 8, 3, P.woodDark);
    // curtains with folds + tiebacks
    [x - 1, x + w - 10].forEach(function (cx) {
      R(cx, y - 2, 11, h - 6, P.curtain);
      R(cx + 2, y - 2, 2, h - 6, P.curtainDark);
      R(cx + 6, y - 2, 2, h - 6, P.curtainDark);
      R(cx, y + 42, 11, 4, P.curtainDark);
    });
    R(x - 5, y + h + 2, w + 10, 4, P.wood);
    R(x - 5, y + h + 2, w + 10, 1, P.woodLight);
    // little plant on the sill
    var sway = (step % 4 < 2) ? 0 : 1;
    R(x + 8, y + h - 6, 9, 7, '#CEB5D4');
    R(x + 8, y + h - 6, 9, 2, '#B79CC4');
    ellipse(x + 8 + sway, y + h - 12, 5, 3, '#7FB27E');
    ellipse(x + 15 + sway, y + h - 14, 5, 3, '#63996B');
    ellipse(x + 12 + sway, y + h - 17, 4, 3, '#8FC48E');
  }

  function drawSign(P, now) {
    var dy = liftFor('new-bookcase', now);
    var x = 32, y = 24 + dy, w = 80, h = 21; // lowered so the top bar never clips its top (owner 0.4.4)
    line(x + 8, 0, x + 14, y, P.woodDark); line(x + w - 8, 0, x + w - 14, y, P.woodDark);
    roundedRect(x, y, w, h, 5, '#FFF3E2', P.woodDark);
    R(x + 4, y + 2, w - 8, 2, P.woodLight);
    drawText('+ Bookcase', x + w / 2, y + h / 2 + 0.3, '#A63D57',
      { size: 9.5, weight: LABEL_WEIGHT, maxW: w - 26 });
    [x + 9, x + w - 9].forEach(function (dx) {
      px(dx, y + 8, '#E88CA0'); R(dx - 1, y + 9, 3, 3, '#E88CA0'); px(dx, y + 12, '#E88CA0');
    });
  }

  /* Standing office whiteboard: metal frame, clean blank surface,
     two side posts, foot bars with caster wheels, marker tray. */
  function drawWhiteboard(P, now) {
    var dy = liftFor('whiteboard', now);
    var x = 36, y = 54 + dy, w = 72, bh = 92; // board
    ellipse(x + w / 2, 220, 40, 4, 'rgba(90,45,30,0.25)');
    var metal = '#9AA3AD', metalDark = '#5A626C', metalLight = '#C7CED6';
    // foot bars + caster wheels
    [x + 4, x + w - 6].forEach(function (fx) {
      R(fx - 7, 212 + dy, 16, 4, metalDark);
      R(fx - 7, 212 + dy, 16, 1, metalLight);
      [fx - 4, fx + 6].forEach(function (wx) {
        circle(wx, 219 + dy, 3, '#33383F');
        px(wx, 219 + dy, metalLight);
        R(wx, 214 + dy, 1, 3, metalDark);
      });
    });
    // side posts + crossbar
    R(x + 2, y + bh, 4, 66, metal); outline(x + 2, y + bh, 4, 66, metalDark);
    R(x + w - 6, y + bh, 4, 66, metal); outline(x + w - 6, y + bh, 4, 66, metalDark);
    R(x + 6, 196 + dy, w - 12, 3, metal); R(x + 6, 196 + dy, w - 12, 1, metalLight);
    // board: metal frame, clean white surface, faint sheen
    R(x, y, w, bh, metal); outline(x, y, w, bh, metalDark);
    R(x, y, w, 2, metalLight);
    // clean blank white surface (owner 0.6.4: no grey sheen streak)
    R(x + 4, y + 4, w - 8, bh - 8, isDark() ? '#EFEAF6' : '#FDFDFA');
    // corner screws
    [[x + 2, y + 2], [x + w - 3, y + 2], [x + 2, y + bh - 3], [x + w - 3, y + bh - 3]]
      .forEach(function (p) { px(p[0], p[1], metalDark); });
    // marker tray with two markers + eraser
    var ty = y + bh + 1;
    R(x + 7, ty, w - 14, 3, metalDark);
    R(x + 7, ty, w - 14, 1, metalLight);
    R(x + 12, ty - 3, 13, 3, '#FFFFFF'); R(x + 12, ty - 3, 4, 3, '#D6455B'); outline(x + 12, ty - 3, 13, 3, '#8A8F98');
    R(x + 29, ty - 3, 13, 3, '#FFFFFF'); R(x + 29, ty - 3, 4, 3, '#1971C2'); outline(x + 29, ty - 3, 13, 3, '#8A8F98');
    R(x + w - 24, ty - 4, 11, 4, '#7E6BB0'); R(x + w - 24, ty - 4, 11, 2, '#9B8AC9');
  }

  /* One tulip head: cup with petal points, centred on (cx, cy). */
  function tulip(cx, cy, color, dark) {
    px(cx - 3, cy - 3, color); px(cx + 3, cy - 3, color); px(cx, cy - 2, color);
    R(cx - 3, cy - 2, 2, 2, color); R(cx + 2, cy - 2, 2, 2, color);
    R(cx - 3, cy, 7, 5, color);
    R(cx - 2, cy + 5, 5, 2, color);
    R(cx - 1, cy, 1, 6, dark);
    px(cx + 2, cy + 1, dark);
  }
  function drawPlant(P, step) {
    /* Owner 0.4.1: the floor plant is a pot of tulips. */
    var sway = (step % 6 < 3) ? 0 : 1;
    ellipse(17, 222, 16, 3, 'rgba(90,45,30,0.25)');
    // long tulip leaves
    line(15, 198, 5 + sway, 176, '#5B8A5E', 2); line(19, 198, 29 + sway, 178, '#63996B', 2);
    line(16, 198, 10 + sway, 184, '#7FB27E', 2); line(18, 198, 24 + sway, 186, '#5B8A5E', 2);
    // stems
    line(17, 198, 8 + sway, 170, '#4E7A52'); line(17, 198, 26 + sway, 168, '#4E7A52');
    line(17, 198, 17 + sway, 160, '#4E7A52'); line(17, 198, 4 + sway, 186, '#4E7A52');
    line(17, 198, 30 + sway, 188, '#4E7A52');
    // tulip heads
    tulip(8 + sway, 164, '#E88CA0', '#C65D7B');
    tulip(26 + sway, 162, '#D6455B', '#A63D57');
    tulip(17 + sway, 153, '#F5C86B', '#D9A441');
    tulip(4 + sway, 180, '#CEB5D4', '#A98BC0');
    tulip(30 + sway, 182, '#F2A7BC', '#D97F9B');
    // terracotta pot
    R(5, 196, 24, 5, '#CE7E90'); outline(5, 196, 24, 5, '#9E5568');
    for (var r = 0; r < 19; r++) R(7 + Math.floor(r / 6), 201 + r, 20 - Math.floor(r / 3), 1, r < 4 ? '#C06A7E' : '#B56576');
    R(12, 208, 10, 2, '#CE7E90');
  }

  /* Clock + sticky notes on a small cork board, mounted on clear wall
     between the shelves and the window — never overlapping either. */
  function drawReminders(P, now, date) {
    var dy = liftFor('reminds', now);
    var x = REMIND_RECT.x, y = REMIND_RECT.y + dy, w = REMIND_RECT.w, h = REMIND_RECT.h;
    R(x, y, w, h, P.wood); outline(x, y, w, h, P.woodDark);
    R(x + 3, y + 3, w - 6, h - 6, isDark() ? '#8A6544' : '#D9A86C');
    dither(x + 3, y + 3, w - 6, h - 6, 'rgba(120,80,40,0.35)', 3);
    // clock
    var cx = x + 25, cy = y + 24, r = 16;
    circle(cx, cy, r, P.woodDark);
    circle(cx, cy, r - 2, P.wood);
    circle(cx, cy, r - 4, '#FFF9F0');
    for (var i = 0; i < 12; i++) {
      var a = i * Math.PI / 6;
      px(cx + Math.round(Math.sin(a) * 10), cy - Math.round(Math.cos(a) * 10), '#B98A9E');
    }
    var ha = ((date.getHours() % 12) + date.getMinutes() / 60) * Math.PI / 6;
    var ma = (date.getMinutes() + date.getSeconds() / 60) * Math.PI / 30;
    line(cx, cy, cx + Math.round(Math.sin(ha) * 6), cy - Math.round(Math.cos(ha) * 6), '#4A2B3A', 2);
    line(cx, cy, cx + Math.round(Math.sin(ma) * 9), cy - Math.round(Math.cos(ma) * 9), '#4A2B3A', 1);
    circle(cx, cy, 2, '#C65D7B');
    // sticky notes under the clock, inside the board
    [[x + 6, y + 46, '#FFE8A3'], [x + 27, y + 48, '#FFC9D6']].forEach(function (n) {
      R(n[0], n[1], 17, 16, n[2]); outline(n[0], n[1], 17, 16, 'rgba(120,80,20,0.4)');
      circle(n[0] + 8, n[1] + 3, 2, '#D6455B');
      R(n[0] + 3, n[1] + 7, 11, 1, 'rgba(107,74,53,0.7)');
      R(n[0] + 3, n[1] + 10, 8, 1, 'rgba(107,74,53,0.7)');
    });
    // open-reminders badge
    if (data.remindCount > 0) {
      circle(x + w - 4, y + 2, 8, '#FFFFFF');
      circle(x + w - 4, y + 2, 7, '#D6455B');
      // +0.5: pixel circle spans [cx-r, cx+r+1), so its visual centre
      // is half a unit right/down of (cx, cy) — centre the digit there
      drawText(data.remindCount > 9 ? '9+' : String(data.remindCount),
        x + w - 3.5, y + 2.5, '#FFFFFF', { size: 8.5, weight: 800 });
    }
  }

  function drawPinboard(P, now) {
    var dy = liftFor('pinboard', now);
    var x = 396, y = 116 + dy, w = 74, h = 56;
    R(x, y, w, h, P.wood); outline(x, y, w, h, P.woodDark);
    R(x + 3, y + 3, w - 6, h - 6, isDark() ? '#8A6544' : '#D9A86C');
    dither(x + 3, y + 3, w - 6, h - 6, 'rgba(120,80,40,0.35)', 3);
    var notes = (data.pinNotes && data.pinNotes.length)
      ? data.pinNotes.slice(0, 6)
      : [{ text: 'Pin something lovely', color: '#FFE8A3' }, { text: '', color: '#FFC9D6' }, { text: '', color: '#C9E8D8' }];
    notes.forEach(function (note, i) {
      var col = i % 3, row = Math.floor(i / 3);
      var nx = x + 6 + col * 23, ny = y + 6 + row * 25;
      R(nx, ny, 20, 21, (note.image && note.image.dataUrl) ? '#FFFFFF' : (note.color || PIN_COLORS[i % PIN_COLORS.length]));
      outline(nx, ny, 20, 21, 'rgba(120,80,20,0.4)');
      R(nx, ny + 18, 20, 3, 'rgba(120,80,20,0.18)');
      circle(nx + 10, ny + 3, 2, '#D6455B'); px(nx + 9, ny + 2, '#FFD3DE');
      if (note.image && note.image.dataUrl) {
        circle(nx + 6, ny + 9, 2, '#E9C46A');
        for (var mx = 0; mx < 16; mx++) {
          var mh = 3 + Math.round(Math.abs(Math.sin(mx / 3.2)) * 5);
          R(nx + 2 + mx, ny + 19 - mh, 1, mh, '#7FAE86');
        }
      } else {
        var rand = seedRand('pin' + i + (note.text || ''));
        for (var ln = 0; ln < 3; ln++)
          R(nx + 3, ny + 8 + ln * 4, 8 + Math.floor(rand() * 7), 1, 'rgba(107,74,53,0.75)');
      }
    });
  }

  /* ---------- bookcases + notebook spines ---------- */
  /* The room's ONE glass lily vase (owner 0.4.4: exactly one, never
     two). Each frame it claims the widest free shelf area among
     non-empty bookcases, sitting at that shelf's right end so real
     spines keep growing left-to-right into the space before it.
     No free area wide enough (all shelves full / every bookcase
     empty) -> no vase that frame; it never invents a second one. */
  function pickVaseSpot(cells) {
    var best = null;
    cells.forEach(function (cell) {
      if (cell.empty || cell.overflow || !cell.bc) return;
      spineLayout(cell).freeAreas.forEach(function (area) {
        if (area.w >= 18 && (!best || area.w > best.w))
          best = { bcId: cell.bc.id, row: area.row, x: area.x,
                   baseline: area.baseline, w: area.w };
      });
    });
    return best;
  }
  function drawLilyVase(vx, vb) {
    line(vx, vb - 11, vx - 6, vb - 21, '#5B8A5E');
    line(vx, vb - 11, vx + 6, vb - 22, '#5B8A5E');
    line(vx, vb - 11, vx, vb - 24, '#63996B');
    line(vx - 1, vb - 12, vx - 8, vb - 16, '#7FB27E', 2);
    line(vx + 1, vb - 12, vx + 8, vb - 17, '#63996B', 2);
    // lily heads: open white/pink petals + yellow stamens
    [[vx - 7, vb - 22, '#FFF9F2'], [vx + 7, vb - 23, '#F9DCE6'], [vx, vb - 26, '#FFF9F2']]
      .forEach(function (f) {
        ellipse(f[0], f[1], 4, 2, f[2]);
        px(f[0] - 4, f[1] - 2, f[2]); px(f[0] + 4, f[1] - 2, f[2]); px(f[0], f[1] - 3, f[2]);
        px(f[0] - 1, f[1], '#E9C46A'); px(f[0] + 1, f[1], '#E9C46A'); px(f[0], f[1] + 1, '#D9A441');
      });
    // translucent glass vase + water line + highlight
    R(vx - 4, vb - 10, 8, 10, 'rgba(190,225,240,0.45)');
    R(vx - 3, vb - 6, 6, 5, 'rgba(140,200,230,0.45)');
    outline(vx - 4, vb - 10, 8, 10, 'rgba(140,190,215,0.95)');
    R(vx - 2, vb - 12, 5, 2, 'rgba(190,225,240,0.6)');
    R(vx - 3, vb - 9, 1, 7, 'rgba(255,255,255,0.85)');
  }

  function drawSpine(P, bc, s, now) {
    var palette = paletteOf(bc);
    var cover = s.nb.cover || {};
    var color = cover.color || palette[(s.idx + 1) % palette.length];
    var id = 'spine:' + bc.id + ':' + s.nb.id;
    var dy = (hover && hover.id === id) ? -3 : liftFor(id, now);
    var x = s.x, y = s.y + dy;
    R(x, y, s.w, s.h, color);
    outline(x, y, s.w, s.h, 'rgba(70,35,45,0.55)');
    R(x + 1, y + 1, 2, s.h - 2, 'rgba(0,0,0,0.20)');       // spine shade
    R(x + s.w - 2, y + 1, 1, s.h - 2, 'rgba(255,255,255,0.35)');
    R(x + 2, y + 4, s.w - 4, 1, 'rgba(255,255,255,0.8)');   // bands
    R(x + 2, y + 6, s.w - 4, 1, 'rgba(255,255,255,0.8)');
    R(x + 2, y + s.h - 7, s.w - 4, 1, 'rgba(255,255,255,0.8)');
    var ink = luminance(color) > 0.62 ? '#5A3A4A' : '#FFF9F2';
    /* Clean spine (owner): no title text, no heart motif, no lock /
       PDF badges — just a tiny diamond at mid-spine. Locked/PDF state
       still shows in the hover tooltip. */
    ctx.globalAlpha = 0.55;
    var dcx = x + Math.floor(s.w / 2), dcy = y + Math.floor(s.h / 2);
    px(dcx, dcy - 2, ink); R(dcx - 1, dcy - 1, 3, 3, ink); px(dcx, dcy + 2, ink);
    ctx.globalAlpha = 1;
    if (hover && hover.id === id) outline(x - 1, y - 1, s.w + 2, s.h + 2, '#FFFFFF');
  }

  function drawPlusSpine(P, bc, p, now) {
    var id = 'plus:' + bc.id;
    var dy = (hover && hover.id === id) ? -3 : liftFor(id, now);
    var x = p.x, y = p.y + dy;
    ctx.globalAlpha = 0.25; R(x, y, p.w, p.h, '#FFF3E2'); ctx.globalAlpha = 1;
    // dashed pixel outline
    for (var i = 0; i < p.w; i += 3) { px(x + i, y, '#FFE9D2'); px(x + i, y + p.h - 1, '#FFE9D2'); }
    for (var j = 0; j < p.h; j += 3) { px(x, y + j, '#FFE9D2'); px(x + p.w - 1, y + j, '#FFE9D2'); }
    if (p.kind === 'overflow') {
      spineText('+' + p.count + ' more', x + p.w / 2, y + p.h / 2, Math.max(12, p.h - 12), '#FFE9D2');
    } else {
      plusGlyph(x + Math.floor(p.w / 2), y + Math.floor(p.h / 2), '#FFE9D2');
    }
  }

  function drawBookcaseUnit(P, cell, now) {
    var bc = cell.bc, palette = paletteOf(bc);
    var dy = liftFor('bc:' + bc.id, now);
    var x = cell.x, y = cell.y + dy, w = cell.w, h = cell.h;
    ellipse(x + w / 2, cell.y + h + 3, Math.floor(w / 2), 3, 'rgba(90,45,30,0.22)');
    // frame + cornice + feet
    R(x - 2, y - 3, w + 4, 5, P.woodDark);
    R(x - 2, y - 3, w + 4, 2, P.woodLight);
    R(x, y, w, h, P.wood); outline(x, y, w, h, P.woodDark);
    R(x + 3, y + h - 1, 5, 4, P.woodDark); R(x + w - 8, y + h - 1, 5, 4, P.woodDark);
    // cavity
    R(x + 4, y + 17, w - 8, h - 24, P.cavity);
    R(x + 4, y + 17, w - 8, 4, P.cavityTop);
    R(x + 4, y + 17, 3, h - 24, 'rgba(0,0,0,0.25)');
    R(x + w - 7, y + 17, 3, h - 24, 'rgba(0,0,0,0.18)');
    // nameplate pill, perfectly centred; title keeps its own case and
    // diacritics, shrinking/ellipsising only if the cell is narrow
    pill(x + w / 2, y + 8.5, bc.title, '#6E4525',
      { size: 8, weight: LABEL_WEIGHT, maxW: w - 16, minSize: 6, padX: 9, h: 11, radius: 3,
        bg: '#FFF3E2', border: P.woodDark, shadow: false });
    // palette dots along the bottom frame
    palette.forEach(function (hex, i) {
      circle(x + Math.floor(w / 2) + (i - (palette.length - 1) / 2) * 6, y + h - 4, 1, hex);
    });

    var lay = spineLayout(cell);
    if (!lay.notebooks.length) {
      // Empty shelf: dashed "+" spine + hint share one centre line.
      // (owner 13/12: no "An empty shelf" label)
      var cxm = x + Math.floor(w / 2), cym = y + Math.floor(h / 2);
      var pid = 'plus:' + bc.id;
      var pdy = (hover && hover.id === pid) ? -3 : liftFor(pid, now);
      var bx = cxm - 7, by = cym - 28 + pdy;
      ctx.globalAlpha = 0.25; R(bx, by, 15, 30, '#FFF3E2'); ctx.globalAlpha = 1;
      for (var i = 0; i < 15; i += 3) { px(bx + i, by, '#FFE9D2'); px(bx + i, by + 29, '#FFE9D2'); }
      for (var j = 0; j < 30; j += 3) { px(bx, by + j, '#FFE9D2'); px(bx + 14, by + j, '#FFE9D2'); }
      plusGlyph(cxm, by + 15, '#FFE9D2');
      drawText('Tap + to add', cxm, cym + 23, '#FFE9D2',
        { size: 8.5, weight: LABEL_WEIGHT, maxW: w - 16, shadow: 'rgba(46,26,18,0.8)' });
      drawText('a notebook', cxm, cym + 34, '#FFE9D2',
        { size: 8.5, weight: LABEL_WEIGHT, maxW: w - 16, shadow: 'rgba(46,26,18,0.8)' });
    } else {
      if (vaseSpot && vaseSpot.bcId === bc.id) {
        // right end of the free area (flowers span vx-11..vx+11)
        var vx = vaseSpot.w >= 22 ? vaseSpot.x + vaseSpot.w - 11
                                  : vaseSpot.x + Math.floor(vaseSpot.w / 2);
        drawLilyVase(vx, vaseSpot.baseline + dy);
      }
      lay.spines.forEach(function (s) {
        drawSpine(P, bc, { nb: s.nb, idx: s.idx, x: s.x, y: s.y + dy, w: s.w, h: s.h }, now);
      });
      if (lay.plus) drawPlusSpine(P, bc, { kind: lay.plus.kind, count: lay.plus.count,
        x: lay.plus.x, y: lay.plus.y + dy, w: lay.plus.w, h: lay.plus.h }, now);
      // shelf planks over spine feet
      for (var r = 0; r < lay.rows; r++) {
        var baseline = lay.inner.y + lay.rowH * (r + 1) - 3 + dy;
        R(x + 3, baseline, w - 6, 4, P.woodDark);
        R(x + 3, baseline, w - 6, 1, P.woodLight);
      }
    }
    if (dropZone && dropZone.bc && dropZone.bc.id === bc.id) {
      for (var d = 0; d < w; d += 4) { R(x + d, y - 5, 3, 2, '#C65D7B'); R(x + d, y + h + 3, 3, 2, '#C65D7B'); }
      for (var e = 0; e < h; e += 4) { R(x - 4, y + e, 2, 3, '#C65D7B'); R(x + w + 2, y + e, 2, 3, '#C65D7B'); }
    }
  }

  function drawOverflowUnit(P, cell, now) {
    var dy = liftFor('bc-overflow', now);
    var x = cell.x, y = cell.y + dy, w = cell.w, h = cell.h;
    R(x - 2, y - 3, w + 4, 5, P.woodDark);
    R(x, y, w, h, P.wood); outline(x, y, w, h, P.woodDark);
    R(x + 4, y + 6, w - 8, h - 13, P.cavity);
    var rows = h > 110 ? 2 : 1, rowH = Math.floor((h - 13) / rows);
    for (var r = 0; r < rows; r++) {
      var baseline = y + 6 + rowH * (r + 1) - 3;
      R(x + 3, baseline, w - 6, 4, P.woodDark);
      R(x + 3, baseline, w - 6, 1, P.woodLight);
    }
    pill(x + w / 2, y + h / 2, '+' + cell.overflow.length + ' more', '#FFFFFF',
      { size: 10, weight: LABEL_WEIGHT, maxW: w - 12, minSize: 7, padX: 12, h: 18,
        bg: '#C65D7B', border: '#8A3A52' });
  }

  function drawEmptyLibrary(P, cell, now) {
    var x = cell.x, y = cell.y, w = cell.w, h = cell.h;
    ellipse(x + w / 2, y + h + 3, Math.floor(w / 2), 3, 'rgba(90,45,30,0.22)');
    R(x - 2, y - 3, w + 4, 5, P.woodDark); R(x - 2, y - 3, w + 4, 2, P.woodLight);
    R(x, y, w, h, P.wood); outline(x, y, w, h, P.woodDark);
    R(x + 4, y + 6, w - 8, h - 13, P.cavity);
    for (var r = 0; r < 3; r++) {
      var bl = y + 6 + Math.floor((h - 13) / 3) * (r + 1) - 3;
      R(x + 3, bl, w - 6, 4, P.woodDark); R(x + 3, bl, w - 6, 1, P.woodLight);
    }
    // centred sign panel (all lines share the same centre x)
    var cxm = x + Math.floor(w / 2), sy = y + 54;
    roundedRect(x + 20, sy, w - 40, 70, 7,
      isDark() ? '#322A4C' : '#FFF9FB', isDark() ? '#5A4C86' : '#E7B7C8');
    var ink = isDark() ? '#F3C6D3' : '#A63D57';
    drawText('Your library', cxm, sy + 16, ink, { size: 15, weight: LABEL_WEIGHT, maxW: w - 56 });
    drawText('is waiting', cxm, sy + 33, ink, { size: 15, weight: LABEL_WEIGHT, maxW: w - 56 });
    var dy = liftFor('create-first', now);
    pill(cxm, sy + 54 + dy, '+ Create a bookcase', '#FFFFFF',
      { size: 9.5, weight: LABEL_WEIGHT, maxW: w - 64, padX: 18, h: 18,
        bg: '#C65D7B', border: '#8A3A52' });
  }

  /* Vinyl record crate on the floor under the whiteboard, beside the
     tulip pot: colourful sleeves leaning in a low wooden crate, one
     black disc peeking out. Clicking it opens the focus-music player
     (renderer/music.js); while music plays, notes float up and the
     disc label marker spins. */
  function musicNote(x, y, color) {
    ellipse(x, y, 3, 2, color);
    R(x + 3, y - 8, 1, 8, color);
    R(x + 4, y - 8, 3, 2, color);
    R(x + 5, y - 6, 2, 2, color);
  }
  /* Gramophone corner, far left; record stack tight to its right.
     Three owner-choice variants (data.gramophoneVariant 1|2|3),
     all drawn in the room's pastel pixel style, horn facing RIGHT.
     Clicking opens the focus-music player; while playing the disc
     marker spins and music notes stream from the bell. */
  function gramoCommon(P, dy, step, dark, bellX, bellY, discX, discY) {
    if (!data.musicPlaying) return;
    var ang = (step % 12) * Math.PI / 6;
    px(Math.round(discX + Math.cos(ang) * 12), Math.round(discY + dy + Math.sin(ang) * 3), '#FFF3E2');
    px(Math.round(discX + Math.cos(ang + 2.4) * 8), Math.round(discY + dy + Math.sin(ang + 2.4) * 2), '#E8D9B0');
    [0, 1, 2].forEach(function (i) {
      var phase = (step + i * 4) % 12;
      ctx.globalAlpha = Math.max(0, 0.95 - phase * 0.08);
      musicNote(Math.round(bellX + 8 + phase * 3),
        Math.round(bellY + dy - 6 - phase * 2 + (i % 2 ? 7 : -3)),
        dark ? '#F3C6D3' : '#C65D7B');
    });
    ctx.globalAlpha = 1;
  }
  function recordStack(dy, cx) {
    var cols = ['#2B2135', '#3A2E47', '#2B2135', '#453254', '#2B2135'];
    var labels = ['#C65D7B', '#E8A13C', '#7FC8B5', '#CEB5D4', '#E88CA0'];
    for (var si = 0; si < 5; si++) {
      var sy = 279 - si * 4 + dy;
      ellipse(cx, sy, 15, 4, cols[si]);
      ellipse(cx, sy - 1, 15, 4, si % 2 ? '#4A3A5E' : '#3A2E47');
      ellipse(cx, sy - 1, 5, 2, labels[si]);
    }
    circle(cx + 13, 257 + dy, 11, '#2B2135');
    circle(cx + 13, 257 + dy, 7, '#3A2E47');
    circle(cx + 13, 257 + dy, 4, '#E8A13C');
    px(cx + 13, 257 + dy, '#FFF3E2');
  }
  function turntable(dy, cx, cy, label) {
    ellipse(cx, cy + 1 + dy, 18, 5, '#241A30');
    ellipse(cx, cy + dy, 17, 5, '#2B2135');
    ellipse(cx, cy - 1 + dy, 12, 3, '#453254');
    ellipse(cx, cy - 1 + dy, 5, 2, label);
    px(cx, cy - 1 + dy, '#FFF3E2');
  }

  /* Variant 1 — classic brass: big fluted bell, gooseneck tube,
     walnut cabinet with brass corners. */
  function gramoV1(P, step, now) {
    var dy = liftFor('vinyl', now), dark = isDark();
    var hi = dark ? '#E8B878' : '#FBE3B4', body = dark ? '#C98F4E' : '#F2C879',
        sh = dark ? '#9A6A34' : '#DE9E4E', deep = dark ? '#6E4A24' : '#B87A34',
        bellIn = dark ? '#5E2A3C' : '#A64A63', bellDeep = dark ? '#3E1C28' : '#7C3349',
        edge = dark ? '#3A2A20' : '#8A5A3B';
    ellipse(50, 286, 56, 4, 'rgba(90,45,30,0.25)');
    // gooseneck: curved tube from cabinet up to the bell throat
    for (var i = 0; i <= 20; i++) {
      var t = i / 20;
      var gx = Math.round(26 + 30 * t), gy = Math.round(232 - 36 * Math.sin(t * Math.PI * 0.62));
      circle(gx, gy + dy, 4, body);
      px(gx - 1, gy - 2 + dy, hi); px(gx + 2, gy + 2 + dy, sh);
    }
    // fluted cone: widening bands from throat to bell
    for (var hx = 36; hx <= 70; hx++) {
      var u = (hx - 36) / 34;
      var cy = Math.round(216 - 16 * u * u);
      var half = Math.round(4 + 21 * Math.pow(u, 1.35));
      var flute = Math.floor(hx / 3) % 2;
      R(hx, cy - half + dy, 1, half * 2, flute ? body : hi);
      R(hx, cy + Math.round(half * 0.35) + dy, 1, half - Math.round(half * 0.35), flute ? sh : body);
      R(hx, cy - half + dy, 1, 2, hi);
      px(hx, cy - half - 1 + dy, edge); px(hx, cy + half + dy, edge);
    }
    // bell: rim, inner rings, deep throat
    ellipse(72, 200 + dy, 12, 26, sh);
    ellipse(73, 200 + dy, 11, 25, body);
    ellipse(74, 200 + dy, 9, 22, bellIn);
    ellipse(75, 200 + dy, 6, 17, bellDeep);
    ellipse(76, 200 + dy, 3, 10, dark ? '#2A121C' : '#5E2438');
    ellipse(69, 186 + dy, 2, 7, hi);
    // cabinet
    R(12, 272 + dy, 5, 11, P.woodDark); R(50, 272 + dy, 5, 11, P.woodDark);
    R(8, 242 + dy, 56, 32, P.wood); outline(8, 242 + dy, 56, 32, P.woodDark);
    R(13, 248 + dy, 46, 20, shade(P.wood, -0.08)); outline(13, 248 + dy, 46, 20, P.woodDark);
    [[13, 248], [56, 248], [13, 265], [56, 265]].forEach(function (p) {
      R(p[0], p[1] + dy, 3, 3, body);
    });
    [[36, 253], [34, 255], [36, 255], [38, 255], [32, 257], [34, 257], [36, 257],
     [38, 257], [40, 257], [34, 259], [36, 259], [38, 259], [36, 261]].forEach(function (p) {
      px(p[0], p[1] + dy, dark ? '#E88CA0' : '#C65D7B');
    });
    line(64, 258 + dy, 70, 258 + dy, P.woodDark, 2);
    R(70, 252 + dy, 3, 7, P.woodDark); circle(71, 251 + dy, 2, dark ? '#E88CA0' : '#C65D7B');
    R(5, 236 + dy, 62, 7, P.woodLight); outline(5, 236 + dy, 62, 7, P.woodDark);
    R(5, 236 + dy, 62, 2, shade(P.woodLight, 0.25));
    turntable(dy, 30, 234, dark ? '#E88CA0' : '#C65D7B');
    line(56, 231 + dy, 41, 229 + dy, P.woodDark, 2);
    circle(56, 231 + dy, 3, sh); px(40, 229 + dy, edge);
    recordStack(dy, 88);
    gramoCommon(P, dy, step, dark, 82, 200, 30, 233);
  }

  /* Variant 2 — sakura: scalloped petal bell in blush pink, cream
     cabinet with pink trim, falling-petal details. */
  function gramoV2(P, step, now) {
    var dy = liftFor('vinyl', now), dark = isDark();
    var hi = dark ? '#F3C6D3' : '#FFF0F4', body = dark ? '#E88CA0' : '#F6B8C8',
        sh = dark ? '#C65D7B' : '#E88CA0', deep = dark ? '#8A3A52' : '#C65D7B',
        bellIn = dark ? '#7C3349' : '#EFA8BE', bellDeep = dark ? '#4E2130' : '#B8546E',
        edge = dark ? '#4A2A38' : '#A65A72',
        cream = dark ? '#5A4A5E' : '#FFF3E2', creamSh = dark ? '#453850' : '#F2DCC4';
    ellipse(50, 286, 56, 4, 'rgba(90,45,30,0.25)');
    // slender curved stem
    for (var i = 0; i <= 20; i++) {
      var t = i / 20;
      var gx = Math.round(28 + 26 * t), gy = Math.round(230 - 32 * Math.sin(t * Math.PI * 0.6));
      circle(gx, gy + dy, 3, sh);
      px(gx - 1, gy - 1 + dy, hi);
    }
    // petal cone with soft scallops
    for (var hx = 36; hx <= 68; hx++) {
      var u = (hx - 36) / 32;
      var cy = Math.round(214 - 14 * u * u);
      var half = Math.round(4 + 19 * Math.pow(u, 1.3)) + (Math.floor(hx / 4) % 2);
      R(hx, cy - half + dy, 1, half * 2, Math.floor(hx / 4) % 2 ? body : hi);
      R(hx, cy + Math.round(half * 0.4) + dy, 1, half - Math.round(half * 0.4), sh);
      px(hx, cy - half - 1 + dy, edge); px(hx, cy + half + dy, edge);
    }
    // scalloped bell rim: five petal bumps around the opening
    for (var a = 0; a < 10; a++) {
      var ang = a / 10 * Math.PI * 2;
      circle(Math.round(71 + Math.cos(ang) * 4), Math.round(200 + Math.sin(ang) * 22) + dy, 4, body);
    }
    ellipse(71, 200 + dy, 10, 23, sh);
    ellipse(72, 200 + dy, 9, 21, bellIn);
    ellipse(73, 200 + dy, 6, 16, bellDeep);
    ellipse(74, 200 + dy, 3, 9, deep);
    ellipse(68, 188 + dy, 2, 6, hi);
    // cream cabinet, pink trim, heart knob
    R(12, 272 + dy, 5, 11, edge); R(50, 272 + dy, 5, 11, edge);
    R(8, 242 + dy, 56, 32, cream); outline(8, 242 + dy, 56, 32, edge);
    R(13, 248 + dy, 46, 20, creamSh); outline(13, 248 + dy, 46, 20, sh);
    [[34, 254], [38, 254], [33, 256], [35, 256], [37, 256], [39, 256],
     [34, 258], [36, 258], [38, 258], [36, 260]].forEach(function (p) {
      px(p[0], p[1] + dy, deep);
    });
    line(64, 258 + dy, 70, 258 + dy, edge, 2);
    R(70, 252 + dy, 3, 7, edge); circle(71, 251 + dy, 2, sh);
    R(5, 236 + dy, 62, 7, body); outline(5, 236 + dy, 62, 7, edge);
    R(5, 236 + dy, 62, 2, hi);
    turntable(dy, 30, 234, sh);
    line(56, 231 + dy, 41, 229 + dy, edge, 2);
    circle(56, 231 + dy, 3, sh); px(40, 229 + dy, edge);
    recordStack(dy, 88);
    gramoCommon(P, dy, step, dark, 80, 200, 30, 233);
  }

  /* Variant 3 — mint retro: concentric-ring bell, teal cabinet,
     gold trim, records in a little crate. */
  function gramoV3(P, step, now) {
    var dy = liftFor('vinyl', now), dark = isDark();
    var hi = dark ? '#BFE3D8' : '#E4F5EE', body = dark ? '#7FC8B5' : '#A8DFCF',
        sh = dark ? '#4FA98F' : '#7FC8B5', deep = dark ? '#2E7D6B' : '#4FA98F',
        bellIn = dark ? '#1E4A42' : '#2E7D6B', bellDeep = dark ? '#12302B' : '#1E5A4E',
        gold = dark ? '#C98F4E' : '#E8A13C', edge = dark ? '#24382F' : '#3E6B5E',
        cab = dark ? '#3E6B5E' : '#7FB8A8', cabSh = dark ? '#2E5247' : '#5E9C8A';
    ellipse(50, 286, 56, 4, 'rgba(90,45,30,0.25)');
    // straight-ish brass arm
    line(30, 232 + dy, 48, 208 + dy, gold, 4);
    line(30, 230 + dy, 48, 206 + dy, dark ? '#E8B878' : '#F2C879', 1);
    circle(48, 207 + dy, 4, gold);
    // ringed cone
    for (var hx = 38; hx <= 68; hx++) {
      var u = (hx - 38) / 30;
      var cy = Math.round(210 - 10 * u);
      var half = Math.round(5 + 18 * Math.pow(u, 1.25));
      var ring = Math.floor(hx / 4) % 2;
      R(hx, cy - half + dy, 1, half * 2, ring ? body : hi);
      R(hx, cy + Math.round(half * 0.4) + dy, 1, half - Math.round(half * 0.4), ring ? sh : body);
      if (hx % 8 === 0) R(hx, cy - half + dy, 1, half * 2, gold);
      px(hx, cy - half - 1 + dy, edge); px(hx, cy + half + dy, edge);
    }
    ellipse(70, 200 + dy, 11, 24, gold);
    ellipse(71, 200 + dy, 10, 23, sh);
    ellipse(72, 200 + dy, 8, 20, bellIn);
    ellipse(73, 200 + dy, 5, 14, bellDeep);
    ellipse(67, 187 + dy, 2, 6, hi);
    // teal cabinet with speaker grille dots
    R(12, 272 + dy, 5, 11, edge); R(50, 272 + dy, 5, 11, edge);
    R(8, 242 + dy, 56, 32, cab); outline(8, 242 + dy, 56, 32, edge);
    R(13, 248 + dy, 30, 20, cabSh); outline(13, 248 + dy, 30, 20, edge);
    for (var gy2 = 251; gy2 < 266; gy2 += 3)
      for (var gx2 = 16; gx2 < 41; gx2 += 3) px(gx2, gy2 + dy, deep);
    circle(52, 254 + dy, 3, gold); circle(52, 262 + dy, 2, gold);
    line(64, 258 + dy, 70, 258 + dy, edge, 2);
    R(70, 252 + dy, 3, 7, edge); circle(71, 251 + dy, 2, gold);
    R(5, 236 + dy, 62, 7, hi); outline(5, 236 + dy, 62, 7, edge);
    R(5, 236 + dy, 62, 2, '#FFFFFF');
    turntable(dy, 30, 234, gold);
    line(56, 231 + dy, 41, 229 + dy, edge, 2);
    circle(56, 231 + dy, 3, gold); px(40, 229 + dy, edge);
    recordStack(dy, 88);
    gramoCommon(P, dy, step, dark, 80, 200, 30, 233);
  }

  function drawVinylShelf(P, step, now) {
    var v = data.gramophoneVariant || 1;
    if (v === 2) gramoV2(P, step, now);
    else if (v === 3) gramoV3(P, step, now);
    else gramoV1(P, step, now);
  }

  function drawLamp(P, step) {
    var cx = 346;
    // stepped flicker glow (stronger in the evening)
    var flicker = [0, 0.04, -0.02, 0.06, 0, -0.03][step % 6];
    var base = P.glow + flicker;
    [[52, 0.03], [44, 0.04], [36, 0.05], [28, 0.07], [20, 0.09], [13, 0.12]].forEach(function (g) {
      ctx.globalAlpha = Math.max(0, base * g[1] / 0.28 * 0.28);
      circle(cx, 164, g[0], '#FFDF9E');
    });
    ctx.globalAlpha = 1;
    ellipse(cx, 256, 15, 3, 'rgba(90,45,30,0.25)');
    R(cx - 1, 174, 3, 78, P.woodDark);
    ellipse(cx, 254, 11, 3, P.woodDark);
    ellipse(cx, 253, 11, 3, P.wood);
    // trapezoid shade
    for (var r = 0; r < 24; r++) {
      var half = 9 + Math.floor(r * 0.42);
      R(cx - half, 150 + r, half * 2, 1, r < 3 ? '#FFE9BE' : (isDark() ? '#FFCE85' : '#FFE0AC'));
    }
    R(cx - 19, 173, 38, 2, '#D99A4E');
    circle(cx, 177, 3, '#FFD98A');
  }

  function steam(x, y, step, phase, boost) {
    var wisps = boost ? 5 : 3; // timer running: fuller, taller steam
    for (var i = 0; i < wisps; i++) {
      var t = (step + phase + i * 2) % (boost ? 8 : 6);
      var yy = y - t * 3;
      var xx = x + ((t % 2) ? 1 : -1) + (i % 3) * 4;
      ctx.globalAlpha = Math.max(0.12, (boost ? 0.95 : 0.75) - t * 0.11);
      R(xx, yy, 2, 2, isDark() ? '#D8CBE8' : '#B98A9E');
    }
    ctx.globalAlpha = 1;
  }

  function drawDesk(P, now, date, step) {
    /* The desk itself is furniture (no zone); its three objects lift
       independently on hover/click, matching their own hit zones. */
    var x = 358, top = 200;
    ellipse(416, 262, 62, 4, 'rgba(90,45,30,0.25)');
    // legs + front + drawers
    R(x + 6, top + 44, 5, 14, P.woodDark); R(x + 105, top + 44, 5, 14, P.woodDark);
    R(x + 2, top + 6, 112, 42, shade(P.wood, -0.08)); outline(x + 2, top + 6, 112, 42, P.woodDark);
    [[x + 8, 46], [x + 60, 46]].forEach(function (d) {
      R(d[0], top + 12, d[1], 22, P.wood); outline(d[0], top + 12, d[1], 22, P.woodDark);
      circle(d[0] + Math.floor(d[1] / 2), top + 23, 2, P.woodDark);
    });
    // desktop slab
    R(x - 2, top, 120, 7, P.woodLight); outline(x - 2, top, 120, 7, P.woodDark);
    R(x - 2, top, 120, 2, shade(P.woodLight, 0.25));
    // desk calendar (Calendar zone): month abbrev + big day number
    var calDy = liftFor('calendar', now);
    var calX = DESK_CAL_RECT.x, calY = DESK_CAL_RECT.y + calDy;
    R(calX + 2, top - 2, 30, 3, 'rgba(90,45,30,0.3)');
    R(calX, calY, 30, 34, '#FFFDF8'); outline(calX, calY, 30, 34, '#D9B98F');
    R(calX, calY, 30, 11, '#C65D7B');
    var months = ['JAN','FEB','MAR','APR','MAY','JUN','JUL','AUG','SEP','OCT','NOV','DEC'];
    drawText(months[date.getMonth()], calX + 15, calY + 5.5, '#FFFFFF',
      { size: 8, weight: 800, spacing: 0.6 });
    drawText(String(date.getDate()), calX + 15, calY + 22.5, '#4A2B3A',
      { size: 16, weight: 800 });
    circle(calX + 7, calY - 1, 2, P.woodDark); circle(calX + 23, calY - 1, 2, P.woodDark);
    // book + flashcard stack (Flashcard sets zone)
    var stackDy = liftFor('flashcards', now);
    var bx = DESK_STACK_RECT.x, by = top + stackDy;
    R(bx, by - 6, 30, 6, '#CEB5D4'); outline(bx, by - 6, 30, 6, 'rgba(70,35,45,0.4)');
    R(bx + 3, by - 12, 26, 6, '#EFA8BE'); outline(bx + 3, by - 12, 26, 6, 'rgba(70,35,45,0.4)');
    R(bx + 6, by - 17, 21, 5, '#A8DFCF'); outline(bx + 6, by - 17, 21, 5, 'rgba(70,35,45,0.4)');
    // a white index card on top, with ruled lines — the flashcard cue
    R(bx + 8, by - 20, 17, 4, '#FFFDF8'); outline(bx + 8, by - 20, 17, 4, '#D9B98F');
    R(bx + 10, by - 18, 9, 1, 'rgba(198,93,123,0.75)');
    R(bx + 21, by - 18, 2, 1, 'rgba(78,122,177,0.8)');
    if (data.flashcardCount > 0) {
      circle(bx + 29, by - 19, 6, '#FFFFFF');
      circle(bx + 29, by - 19, 5, '#C65D7B');
      drawText(data.flashcardCount > 9 ? '9+' : String(data.flashcardCount),
        bx + 29.5, by - 18.5, '#FFFFFF', { size: 7, weight: 800 });
    }
    // exam countdown badge: a pill label on the desk front, nearest
    // exam only ("ESP · 12 days"); clicking it opens the calendar
    var exam = nearestExam(date);
    if (exam) {
      var bdy = liftFor('exam-badge', now);
      pill(x + 58, top + 31 + bdy, ' ' + countdownLabel(exam), '#FFFFFF',
        { size: 8.5, weight: 800, maxW: 96, minSize: 6.5, padX: 12, h: 16,
          bg: exam.daysLeft <= 1 ? '#D6455B' : '#C65D7B', border: '#8A3A52' });
    }
    // mug with steam (Coffee zone; fuller steam while the study timer runs)
    var mx = x + 88;
    steam(mx + 3, top - 14, step, 0, !!data.timerRunning);
    R(mx, top - 12, 12, 12, '#F3C6D3'); outline(mx, top - 12, 12, 12, '#C98CA3');
    R(mx, top - 12, 12, 3, '#8A5A3B');
    R(mx + 12, top - 9, 3, 2, '#C98CA3'); R(mx + 12, top - 4, 3, 2, '#C98CA3'); R(mx + 14, top - 9, 2, 7, '#C98CA3');
    px(mx + 6, top - 8, '#C65D7B'); R(mx + 5, top - 7, 3, 3, '#C65D7B'); px(mx + 6, top - 4, '#C65D7B');
    // pen cup (Pen settings zone)
    var cupDy = liftFor('pen-settings', now);
    var pxp = DESK_CUP_RECT.x, py = top + cupDy;
    line(pxp + 3, py - 8, pxp, py - 20, '#E9C46A', 2);
    line(pxp + 5, py - 8, pxp + 5, py - 21, '#C65D7B', 2);
    line(pxp + 7, py - 8, pxp + 9, py - 20, '#4E7AB1', 2);
    R(pxp, py - 9, 10, 9, '#B7D4EE'); outline(pxp, py - 9, 10, 9, '#7FA8C9');
    R(pxp, py - 9, 10, 2, '#8FB8DC');
  }

  function drawCat(step) {
    // sleeping cat curled on the sofa's right cushion
    var breathe = (step % 8 < 4) ? 0 : -1;
    var cx = 286, cy = 261 + breathe;
    var fur = '#F2B183', furDark = '#E89A63', cream = '#FDEBD8';
    // tail wrapping around, tip flicks
    var flick = (step % 10 === 0) ? -2 : 0;
    line(cx + 14, cy + 6, cx + 24, cy + 4 + flick, furDark, 3);
    circle(cx + 25, cy + 3 + flick, 2, furDark);
    // body + head
    ellipse(cx, cy + 3, 17, 8, fur);
    ellipse(cx + 2, cy + 6, 12, 5, cream);
    circle(cx - 14, cy - 2, 8, fur);
    // ears
    [[cx - 20, cy - 12], [cx - 9, cy - 13]].forEach(function (e) {
      R(e[0], e[1] + 4, 5, 2, fur); R(e[0] + 1, e[1] + 2, 3, 2, fur); px(e[0] + 2, e[1], fur);
      px(e[0] + 2, e[1] + 3, '#E88CA0');
    });
    // stripes
    [cx - 2, cx + 4, cx + 10].forEach(function (sx) { R(sx, cy - 4, 2, 5, furDark); });
    // closed eyes + nose + whiskers
    R(cx - 18, cy - 1, 4, 1, '#8A5A3B'); R(cx - 11, cy - 1, 4, 1, '#8A5A3B');
    px(cx - 14, cy + 2, '#C65D7B');
    line(cx - 21, cy + 2, cx - 25, cy + 1, '#D9B98F'); line(cx - 7, cy + 2, cx - 3, cy + 1, '#D9B98F');
    // paws
    ellipse(cx - 8, cy + 9, 5, 2, fur); ellipse(cx + 4, cy + 10, 5, 2, fur);
    // floating Zzz
    for (var i = 0; i < 2; i++) {
      var t = (step + i * 4) % 8;
      ctx.globalAlpha = 0.9 - t * 0.1;
      drawText('z', cx - 6 + t, cy - 18 - t * 2, isDark() ? '#C9BEE8' : '#7E5FA8',
        { size: i ? 11 : 8, weight: 800, italic: true });
    }
    ctx.globalAlpha = 1;
  }

  function drawSofa(P, step) {
    ellipse(240, 292, 92, 5, 'rgba(90,45,30,0.28)');
    R(168, 284, 6, 8, P.woodDark); R(306, 284, 6, 8, P.woodDark);
    // back with cut corners
    R(158, 232, 164, 44, P.sofa);
    R(158, 232, 164, 5, P.sofaLight);
    outline(158, 232, 164, 44, P.sofaDark);
    // back cushions + buttons
    R(172, 240, 62, 30, P.cushion); outline(172, 240, 62, 30, P.sofaDark);
    R(246, 240, 62, 30, P.cushion); outline(246, 240, 62, 30, P.sofaDark);
    [188, 203, 218, 262, 277, 292].forEach(function (bx) { px(bx, 254, P.sofaDark); px(bx + 1, 254, P.sofaDark); });
    // seat cushions
    R(170, 266, 66, 16, P.sofaLight); outline(170, 266, 66, 16, P.sofaDark);
    R(244, 266, 66, 16, P.sofaLight); outline(244, 266, 66, 16, P.sofaDark);
    R(158, 278, 164, 8, P.sofaDark);
    // arms
    R(150, 248, 24, 38, P.sofa); outline(150, 248, 24, 38, P.sofaDark);
    R(306, 248, 24, 38, P.sofa); outline(306, 248, 24, 38, P.sofaDark);
    ellipse(162, 250, 12, 5, P.sofaLight); ellipse(318, 250, 12, 5, P.sofaLight);
    // throw blanket over left arm
    R(176, 244, 26, 34, '#F6CBD8'); outline(176, 244, 26, 34, '#E39DB4');
    R(176, 254, 26, 3, '#FFF3F7'); R(176, 264, 26, 3, '#FFF3F7');
    for (var f = 0; f < 26; f += 4) R(177 + f, 278, 2, 3, '#E39DB4');
    // pillows
    R(208, 248, 24, 22, '#F3C6D3'); outline(208, 248, 24, 22, '#D97F9B');
    px(220, 255, '#C65D7B'); R(218, 257, 5, 2, '#C65D7B'); R(219, 259, 3, 2, '#C65D7B'); px(220, 261, '#C65D7B');
    R(240, 250, 22, 20, '#F7E7C8'); outline(240, 250, 22, 20, '#D9B45C');
    circle(251, 260, 5, '#E9C46A');
    // open book on the seat
    R(214, 270, 30, 9, '#FFF9F0'); outline(214, 270, 30, 9, '#D9B98F');
    R(228, 270, 2, 9, '#D9B98F');
    R(217, 273, 8, 1, '#C9A9B8'); R(217, 276, 8, 1, '#C9A9B8');
    R(233, 273, 8, 1, '#C9A9B8'); R(233, 276, 8, 1, '#C9A9B8');
    drawCat(step);
  }

  function drawTable(P, step) {
    R(208, 282, 4, 12, P.woodDark); R(268, 282, 4, 12, P.woodDark);
    ellipse(240, 282, 52, 9, P.woodDark);
    ellipse(240, 280, 52, 9, P.wood);
    ellipse(240, 279, 46, 7, P.woodLight);
    // book + mug + cookies
    R(202, 272, 26, 7, '#8B7BC0'); outline(202, 272, 26, 7, '#5A4A86');
    R(205, 274, 20, 3, '#FFF6EC');
    steam(256, 262, step, 3);
    R(252, 266, 11, 10, '#EFA8BE'); outline(252, 266, 11, 10, '#C98CA3');
    R(252, 266, 11, 3, '#8A5A3B');
    R(263, 269, 3, 2, '#C98CA3'); R(263, 273, 3, 2, '#C98CA3'); R(265, 269, 2, 6, '#C98CA3');
    ellipse(240, 276, 9, 3, '#FFF9FB');
    circle(237, 274, 3, '#E8B26B'); circle(244, 275, 3, '#D99A4E');
    px(236, 273, '#8A5A3B'); px(245, 274, '#8A5A3B');
  }


  function drawScene(now, date) {
    if (!ctx) return;
    now = now || 0; date = date || new Date();
    var P = theme();
    var step = Math.floor(now / 140); // stepped ambient animation
    buildZones();
    var cells = bookcaseCells();
    vaseSpot = pickVaseSpot(cells);
    drawRoom(P, step);
    drawWindow(P, step, now);
    drawBunting(P, step);
    drawSign(P, now);
    drawReminders(P, now, date);
    drawPinboard(P, now);
    cells.forEach(function (cell) {
      if (cell.empty) drawEmptyLibrary(P, cell, now);
      else if (cell.overflow) drawOverflowUnit(P, cell, now);
      else drawBookcaseUnit(P, cell, now);
    });
    drawWhiteboard(P, now);
    drawPlant(P, step);
    drawVinylShelf(P, step, now);
    drawLamp(P, step);
    drawDesk(P, now, date, step);
    // sofa + coffee table (incl. cat) shifted left as one group;
    // neither has a hit zone, so zone geometry is unaffected
    ctx.save();
    ctx.translate(SOFA_DX * SS, 0);
    drawSofa(P, step);
    drawTable(P, step);
    ctx.restore();
    // click sparkles
    sparkles = sparkles.filter(function (s) { return now - s.start < 520; });
    sparkles.forEach(function (s) {
      var t = (now - s.start) / 520;
      s.parts.forEach(function (p) {
        ctx.globalAlpha = 1 - t;
        star4(Math.round(s.x + p.dx * t), Math.round(s.y + p.dy * t - t * 8), p.c);
      });
      ctx.globalAlpha = 1;
    });
    // No zone caption pills (owner 0.4.4) — hover tooltips name the zones.
    // hover glow outline (spines draw their own)
    if (hover && hover.kind !== 'spine' && hover.kind !== 'plus') {
      ctx.globalAlpha = 0.9;
      outline(hover.x - 2, hover.y - 4, hover.w + 4, hover.h + 4, isDark() ? '#F3C6D3' : '#FFFFFF');
      ctx.globalAlpha = 1;
    }
    if (focusIdx >= 0 && zones[focusIdx]) {
      var z = zones[focusIdx];
      for (var d = 0; d < z.w; d += 4) { R(z.x + d, z.y - 3, 3, 2, '#C65D7B'); R(z.x + d, z.y + z.h + 1, 3, 2, '#C65D7B'); }
    }
  }

  /* ---------- interaction ---------- */
  function toScene(e) {
    var rect = canvas.getBoundingClientRect();
    return { x: (e.clientX - rect.left) / rect.width * W,
             y: (e.clientY - rect.top) / rect.height * H };
  }
  function fitCanvas() {
    if (!canvas || !canvas.parentElement) return;
    var stage = canvas.parentElement.getBoundingClientRect();
    var scale = Math.min(stage.width / W, stage.height / H);
    canvas.style.width = Math.floor(W * scale) + 'px';
    canvas.style.height = Math.floor(H * scale) + 'px';
  }
  function activate(zone, now) {
    if (!zone) return;
    pop = { id: zone.id, start: now };
    var cols = ['#F3C6D3', '#F5E2AC', '#A8DFCF', '#CEB5D4'];
    var parts = [];
    for (var i = 0; i < 7; i++) {
      var a = (i / 7) * Math.PI * 2;
      parts.push({ dx: Math.cos(a) * 22, dy: Math.sin(a) * 14, c: cols[i % cols.length] });
    }
    sparkles.push({ x: zone.x + zone.w / 2, y: zone.y + zone.h / 2, start: now, parts: parts });
    // bounce/pop first, then travel into the zone
    setTimeout(function () { zone.action(); }, 170);
  }
  function loop(now) {
    rafId = requestAnimationFrame(loop);
    if (!visible || (typeof document !== 'undefined' && document.hidden)) return;
    if (now - lastDraw < 70) return; // ~14fps stepped ambient, performant
    lastDraw = now;
    drawScene(now, new Date());
  }

  function init(canvasEl, callbacks, tooltipEl) {
    canvas = canvasEl;
    canvas.width = W * SS; canvas.height = H * SS;
    ctx = canvas.getContext('2d');
    cb = callbacks || {};
    fitCanvas();
    if (typeof ResizeObserver !== 'undefined' && canvas.parentElement)
      new ResizeObserver(fitCanvas).observe(canvas.parentElement);
    window.addEventListener('resize', fitCanvas);

    canvas.addEventListener('pointermove', function (e) {
      var p = toScene(e);
      hover = zoneAt(p.x, p.y);
      canvas.style.cursor = hover ? 'pointer' : 'default';
      if (tooltipEl) {
        if (hover) {
          var stage = canvas.parentElement.getBoundingClientRect();
          tooltipEl.textContent = hover.tip;
          tooltipEl.style.left = (e.clientX - stage.left) + 'px';
          tooltipEl.style.top = (e.clientY - stage.top) + 'px';
          tooltipEl.classList.remove('hidden');
        } else tooltipEl.classList.add('hidden');
      }
      drawScene(performance.now(), new Date());
    });
    canvas.addEventListener('pointerleave', function () {
      hover = null;
      if (tooltipEl) tooltipEl.classList.add('hidden');
      drawScene(performance.now(), new Date());
    });
    canvas.addEventListener('click', function (e) {
      var p = toScene(e);
      activate(zoneAt(p.x, p.y), performance.now());
    });
    canvas.addEventListener('contextmenu', function (e) {
      var p = toScene(e), z = zoneAt(p.x, p.y);
      if (z && z.bc) { e.preventDefault(); cb.onBookcase && cb.onBookcase(z.bc); }
    });
    // PDF drag & drop: onto a spine adds pages, onto a shelf adds a book
    canvas.addEventListener('dragover', function (e) {
      e.preventDefault();
      var p = toScene(e), z = zoneAt(p.x, p.y);
      dropZone = (z && z.bc) ? z : null;
      drawScene(performance.now(), new Date());
    });
    canvas.addEventListener('dragleave', function () {
      dropZone = null; drawScene(performance.now(), new Date());
    });
    canvas.addEventListener('drop', function (e) {
      e.preventDefault();
      var p = toScene(e), z = zoneAt(p.x, p.y);
      dropZone = null;
      var file = Array.prototype.slice.call(e.dataTransfer.files || [])
        .find(function (f) { return /\.pdf$/i.test(f.name); });
      if (file && z && z.bc) {
        if (z.kind === 'spine' && cb.onDropPdfOnNotebook) cb.onDropPdfOnNotebook(z.bc, z.nb, file);
        else if (cb.onDropPdf) cb.onDropPdf(z.bc, file);
      }
      drawScene(performance.now(), new Date());
    });
    // keyboard: Tab cycles zones while the canvas is focused, Enter opens
    canvas.addEventListener('keydown', function (e) {
      if (e.key === 'Tab') {
        e.preventDefault();
        focusIdx = (focusIdx + (e.shiftKey ? -1 : 1) + zones.length) % zones.length;
        hover = zones[focusIdx];
        drawScene(performance.now(), new Date());
      } else if ((e.key === 'Enter' || e.key === ' ') && focusIdx >= 0 && zones[focusIdx]) {
        e.preventDefault();
        activate(zones[focusIdx], performance.now());
      }
    });
    canvas.addEventListener('blur', function () { focusIdx = -1; hover = null; });
    cancelAnimationFrame(rafId);
    rafId = requestAnimationFrame(loop);
    drawScene(performance.now(), new Date());
  }

  var api = {
    init: init,
    setData: function (d) {
      if (!d) return;
      if (d.bookcases) data.bookcases = d.bookcases;
      if (d.notebooksByBc) data.notebooksByBc = d.notebooksByBc;
      if (d.pinNotes) data.pinNotes = d.pinNotes;
      if (typeof d.remindCount === 'number') data.remindCount = d.remindCount;
      if (typeof d.musicPlaying === 'boolean') data.musicPlaying = d.musicPlaying;
      if (typeof d.flashcardCount === 'number') data.flashcardCount = d.flashcardCount;
      if (d.exams) data.exams = d.exams;
      if (typeof d.timerRunning === 'boolean') data.timerRunning = d.timerRunning;
      if (d.gramophoneVariant) data.gramophoneVariant = d.gramophoneVariant;
      buildZones();
      if (ctx) drawScene(performance.now(), new Date());
    },
    setVisible: function (v) {
      visible = !!v;
      if (visible) { fitCanvas(); lastDraw = 0; }
    },
    refresh: function () { if (ctx) drawScene(performance.now(), new Date()); },
    /* demo / screenshot hook: draw one frame into a real canvas ctx
       sized W*SS x H*SS (see tools/render-pixel-demo.js) */
    _draw: function (c, opts) {
      var prevCtx = ctx, prevData = data, prevHover = hover;
      ctx = c;
      if (opts && opts.data) data = opts.data;
      hover = (opts && opts.hover) || null;
      if (opts && opts.callbacks) cb = opts.callbacks;
      drawScene((opts && opts.now) || 0, (opts && opts.date) || new Date());
      ctx = prevCtx; data = prevData; hover = prevHover;
    },
    _zones: function () { return buildZones(); },
    _geometry: { WINDOW_RECT: WINDOW_RECT, REMIND_RECT: REMIND_RECT,
      DESK_CAL_RECT: DESK_CAL_RECT, DESK_STACK_RECT: DESK_STACK_RECT,
      DESK_CUP_RECT: DESK_CUP_RECT },
    _countdown: function (exams, date) {
      var prev = data;
      data = { exams: exams || [] };
      var exam = nearestExam(date || new Date());
      data = prev;
      return exam ? { name: exam.name, date: exam.date, daysLeft: exam.daysLeft,
                      label: countdownLabel(exam) } : null;
    },
    W: W, H: H, SS: SS
  };
  if (typeof window !== 'undefined') window.PixelHome = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
