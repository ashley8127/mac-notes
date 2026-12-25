/* CozyInk — PIXEL ART library room home.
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
   and pauses when the home view is hidden.
   Seasonal decor (data.season: 'default' | 'tet' | 'christmas' |
   'halloween', manual picker in the header, persisted by app.js):
   Tet = lanterns, peach-blossom branches + falling petals, couplets,
   kumquat tree; Christmas = garland lights, wreath, stockings, pine
   tree, falling snow; Halloween = pumpkins, bats, cobweb, ghost.
   The cat on the sofa is decoration only (sleeping, breathing, Zzz)
   — no petting/feeding interaction. Shading follows the owner's
   reference demo: cast shadows on the wall/floor, wood grain,
   bevelled frames, deep shelf cavities and fabric folds, all in
   the same layout; the gramophone artwork is untouched. */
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
    wallA:'#F7DCE8', wallB:'#F0BFD4', stripe:'#FBE3EE', wainscot:'#E8A9C2', rail:'#D483A5',
    floorA:'#D69F5C', floorB:'#C48A48', floorSeam:'#8F5E2C', baseboard:'#E0A4BB',
    wood:'#A66E39', woodDark:'#6B4423', woodLight:'#D9AC77', cavity:'#5E3D20', cavityTop:'#452B14',
    sofa:'#7E6BB8', sofaDark:'#5C4C94', sofaLight:'#A99BD1', cushion:'#8D7AC2',
    skyA:'#9ED8F2', skyB:'#DFF4FD', hillA:'#9CC49A', hillB:'#7FAE86', curtain:'#EFA8BE', curtainDark:'#D97F9B',
    rugA:'#F6CBD8', rugB:'#EFA8BE', rugC:'#E39DB4', glow:0.35, outline:'#5A3A34'
  };
  var EVE = {
    wallA:'#35315C', wallB:'#2B2749', stripe:'#322E57', wainscot:'#2E2A52', rail:'#4A4276',
    floorA:'#7A5636', floorB:'#68482C', floorSeam:'#4E3520', baseboard:'#3D3560',
    wood:'#7E5530', woodDark:'#4E3419', woodLight:'#A97C50', cavity:'#402A13', cavityTop:'#2E1D0D',
    sofa:'#6E5CA6', sofaDark:'#554682', sofaLight:'#8B7BC0', cushion:'#7E6BB0',
    skyA:'#1B2347', skyB:'#33406E', hillA:'#2E3A5E', hillB:'#232C4C', curtain:'#8B6FA8', curtainDark:'#6C5589',
    rugA:'#4A3560', rugB:'#3D2C52', rugC:'#5A4276', glow:0.95, outline:'#241A2E'
  };
  var PIN_COLORS = ['#FFE8A3','#FFC9D6','#C9E8D8','#C5DBF5','#E3D4F5','#FFD9BE'];

  /* ---------- state ---------- */
  var canvas = null, ctx = null, cb = {};
  var data = { bookcases: [], notebooksByBc: {}, pinNotes: [], remindCount: 0,
    musicPlaying: false, flashcardCount: 0, exams: [], timerRunning: false,
    season: 'default', decorations: [], decorState: null, weather: null };
  var hover = null;          // hovered hit-zone
  var pop = null;            // {id, start} click bounce
  var sparkles = [];         // click sparkle particles
  var decorHighlight = null; // {id, start} temporary pulse round a badge decor
  var catMode = null;        // {kind:'play'|'nap-cushion'|'nap-rug', start} decor cat visit
  var waterFx = null;        // {id, start} droplet splash after watering a plant
  var wallArtImg = null, wallArtSrc = null; // owner's framed photo, decoded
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
  /* ---------- shading helpers (owner reference demo) ----------
     Light comes from the window on the right, so wall furniture
     casts a soft shadow to its left and below; frames are bevelled
     (light top/left, dark bottom/right) and wood carries grain. */
  function wallShadow(x, y, w, h) {
    // Reference demo: a wide, soft cast shadow falling left + below,
    // fading out in many faint steps (not hard stripes).
    var a = isDark() ? 0.42 : 0.34;
    for (var i = 11; i >= 1; i--) {
      var t = i / 11, alpha = a * Math.pow(1 - t, 1.4) + a * 0.05;
      R(x - i, y + 2 + Math.round((11 - i) * 0.6), 1, h - 1,
        'rgba(93,45,55,' + alpha.toFixed(3) + ')');
      R(x - i + 1, y + h + Math.round(i * 0.55), w + i - 1, 1,
        'rgba(93,45,55,' + (alpha * 0.85).toFixed(3) + ')');
    }
    R(x - 1, y + 3, 1, h, 'rgba(93,45,55,' + a + ')');
  }
  /* Cork board texture (reminders + pinboard), reference demo: warm
     tan base with fine, irregular dark/light speckles and short
     fibres — never a regular dot grid. */
  function corkTexture(x, y, w, h, seed) {
    R(x, y, w, h, isDark() ? '#7A5836' : '#C9975A');
    var rand = seedRand('cork' + seed);
    var count = Math.round(w * h * 0.50);
    for (var i = 0; i < count; i++) {
      var sx = x + Math.floor(rand() * w), sy = y + Math.floor(rand() * h);
      var kind = rand();
      var col = kind < 0.42 ? 'rgba(110,72,34,0.16)'
        : kind < 0.78 ? 'rgba(240,205,150,0.18)' : 'rgba(84,52,24,0.12)';
      R(sx, sy, 1, 1, col);
      if (rand() < 0.05) R(sx, sy + 1, 1, 1, col); // short fibre
    }
    R(x, y, w, 2, 'rgba(80,50,20,0.40)'); // inner frame shadow
    R(x, y, 2, h, 'rgba(80,50,20,0.30)');
    R(x, y + h - 1, w, 1, 'rgba(255,226,178,0.28)');
  }
  function bevel(x, y, w, h, light, dark) {
    R(x, y, w, 1, light); R(x, y, 1, h, light);
    R(x, y + h - 1, w, 1, dark); R(x + w - 1, y, 1, h, dark);
  }
  function woodGrain(x, y, w, h, seed, vertical) {
    // Reference demo: long, fine, gently wavy grain lines running the
    // full length of the board, closely spaced, dark + light pairs —
    // not short scattered dashes.
    if (w < 3 || h < 3) return;
    var rand = seedRand('grain' + seed);
    var span = vertical ? w : h, len = vertical ? h : w;
    for (var base = 1.5 + rand() * 2; base < span - 0.5; base += 3.6 + rand() * 3.0) {
      var phase = rand() * 6.28, amp = 0.5 + rand() * 0.9;
      var dark = rand() > 0.30;
      var col = dark ? 'rgba(74,44,18,0.22)' : 'rgba(255,224,178,0.26)';
      var fade = rand(); // some lines only run part of the board
      var start = fade < 0.25 ? Math.floor(rand() * len * 0.35) : 0;
      var end = fade > 0.8 ? len - Math.floor(rand() * len * 0.3) : len;
      for (var t = start; t < end; t++) {
        if (rand() < 0.015) continue; // occasional break in the line
        var off = Math.round(base + Math.sin(phase + t / 17) * amp);
        if (off < 0 || off >= span) continue;
        if (vertical) px(x + off, y + t, col); else px(x + t, y + off, col);
      }
      // companion light line beside dark grain, like the demo boards
      if (dark && base + 1 < span - 0.5) {
        for (var t2 = start; t2 < end; t2++) {
          var off2 = Math.round(base + 1 + Math.sin(phase + t2 / 17) * amp);
          if (off2 < 0 || off2 >= span) continue;
          if (vertical) px(x + off2, y + t2, 'rgba(255,224,178,0.14)');
          else px(x + t2, y + off2, 'rgba(255,224,178,0.14)');
        }
      }
    }
  }
  function contactShadow(cx, cy, rx) {
    ellipse(cx, cy, rx, 4, 'rgba(80,40,25,0.16)');
    ellipse(cx, cy, Math.floor(rx * 0.78), 3, 'rgba(80,40,25,0.22)');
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

  var DECOR_TIPS = {
    'sprout': 'Sprout — click to water', 'monstera': 'Monstera — click to water',
    'hanging-plant': 'Hanging plant — click to water',
    'wall-art': 'Framed picture — click to view or change the photo',
    'pink-lamp-shade': 'Lamp shade — click to toggle the glow',
    'fairy-lights': 'Fairy lights — click to toggle the glow',
    'window-garland': 'Window garland — click to toggle the glow',
    'sun-catcher': 'Sun-catcher — click to toggle the glow',
    'cat-toy': 'Yarn ball — click to play with the cat',
    'star-cushion': 'Star cushion — click and the cat naps here',
    'star-rug': 'Star rug — click and the cat naps here',
    'book-stack': 'Book stack — open your most recent notebook',
    'trophy': 'Trophy — your study stats'
  };
  /* Tight click rects per decor (smaller than the highlight rects):
     garland only its top/side strands, rug only its front strip, so
     the window weather, shelves and sofa keep their clicks. */
  var DECOR_HITS = {
    'cat-toy': [[320, 278, 28, 18]],
    'sun-catcher': [[421, 80, 25, 16]],
    'wall-art': [[365, 117, 26, 32]],
    'hanging-plant': [[1, 12, 20, 34]],
    'fairy-lights': [[118, 26, 216, 14]],
    'window-garland': [[388, 18, 92, 10], [387, 28, 7, 80], [473, 28, 7, 80]],
    'pink-lamp-shade': [[327, 148, 38, 30]],
    'sprout': [[109, 229, 20, 25]],
    'monstera': [[312, 238, 36, 54]],
    'book-stack': [[429, 257, 38, 35]],
    'trophy': [[197, 251, 22, 22]],
    'star-cushion': [[145, 241, 30, 30]],
    'star-rug': [[142, 284, 166, 13]]
  };
  function decorClicked(id) {
    var now = performance.now();
    if (id === 'cat-toy') catMode = { kind: 'play', start: now };
    else if (id === 'star-cushion' || id === 'star-rug') {
      var kind = id === 'star-cushion' ? 'nap-cushion' : 'nap-rug';
      catMode = (catMode && catMode.kind === kind) ? null : { kind: kind, start: now };
    } else if (id === 'sprout' || id === 'monstera' || id === 'hanging-plant') {
      waterFx = { id: id, start: now };
    }
    if (cb.onDecor) cb.onDecor(id);
    if (ctx) drawScene(now, new Date());
  }
  function buildZones() {
    zones = [];
    Object.keys(DECOR_HITS).forEach(function (id) {
      if (!hasItem(id)) return;
      DECOR_HITS[id].forEach(function (r) {
        zones.push({ id: 'decor:' + id, kind: 'decor', decor: id,
          x: r[0], y: r[1], w: r[2], h: r[3], tip: DECOR_TIPS[id] || 'Decoration',
          action: function () { decorClicked(id); } });
      });
    });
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
    zones.push({ id: 'whiteboard', x: 34, y: 52, w: 76, h: 168, tip: 'Mind map board',
      action: function () { cb.onZone && cb.onZone('whiteboard'); } });
    zones.push({ id: 'vinyl', x: 4, y: 172, w: 122, h: 112, tip: 'Focus music',
      action: function () { cb.onZone && cb.onZone('vinyl'); } });
    zones.push({ id: 'reminds', x: REMIND_RECT.x - 2, y: REMIND_RECT.y - 2,
      w: REMIND_RECT.w + 4, h: REMIND_RECT.h + 4, tip: 'Reminders — tap the clock',
      action: function () { cb.onZone && cb.onZone('reminds'); } });
    zones.push({ id: 'weather', x: WINDOW_RECT.x - 3, y: WINDOW_RECT.y - 3,
      w: WINDOW_RECT.w + 6, h: WINDOW_RECT.h + 6, tip: 'Weather',
      action: function () {
        if (cb.onZone) cb.onZone('weather');
        else if (typeof window !== 'undefined' && window.MacNotesWeather) window.MacNotesWeather.open();
      } });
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
    // wall with soft vertical stripes, each stripe edge-shaded so
    // the wallpaper reads as pleated bands (reference demo)
    R(0, 0, W, 208, P.wallB);
    for (var x = 0; x < W; x += 24) {
      R(x, 0, 12, 208, P.stripe);
      R(x + 11, 0, 1, 208, isDark() ? 'rgba(20,16,45,0.45)' : 'rgba(180,105,140,0.35)');
      R(x + 12, 0, 2, 208, isDark() ? 'rgba(20,16,45,0.25)' : 'rgba(180,105,140,0.16)');
      R(x, 0, 1, 208, isDark() ? 'rgba(200,190,240,0.10)' : 'rgba(255,255,255,0.45)');
    }
    R(0, 0, W, 26, P.wallA);
    R(0, 24, W, 2, 'rgba(180,105,140,0.28)'); // shadow line under the frieze
    // wainscot + rail + baseboard, panels bevelled in
    R(0, 186, W, 22, P.wainscot);
    R(0, 184, W, 3, P.rail);
    R(0, 184, W, 1, 'rgba(255,255,255,0.5)');
    R(0, 187, W, 2, 'rgba(150,70,100,0.30)');
    for (var wx = 8; wx < W; wx += 32) {
      R(wx, 190, 22, 13, 'rgba(255,255,255,0.14)');
      bevel(wx, 190, 23, 13, isDark() ? 'rgba(15,12,38,0.6)' : 'rgba(150,70,100,0.55)',
        isDark() ? 'rgba(200,190,240,0.18)' : 'rgba(255,255,255,0.55)');
    }
    R(0, 204, W, 5, P.baseboard);
    R(0, 204, W, 1, 'rgba(255,255,255,0.55)');
    R(0, 208, W, 1, 'rgba(120,60,85,0.45)');
    // warm wood floor: horizontal planks with seams + staggered joints
    for (var fy = 209, row = 0; fy < H; fy += 13, row++) {
      R(0, fy, W, 13, row % 2 ? P.floorB : P.floorA);
      R(0, fy, W, 1, P.floorSeam);
      R(0, fy + 1, W, 1, 'rgba(255,228,180,0.45)');   // plank top light
      R(0, fy + 11, W, 2, 'rgba(110,66,28,0.28)');    // plank bottom shade
      for (var jx = (row % 3) * 53 + 30; jx < W; jx += 118) {
        R(jx, fy + 1, 1, 12, P.floorSeam);
        R(jx + 1, fy + 1, 1, 12, 'rgba(255,228,180,0.35)');
      }
      // long grain streaks + the odd knot
      for (var seg = (row % 3) * 53 + 30 - 118; seg < W; seg += 118) {
        var segX = Math.max(0, seg + 1);
        woodGrain(segX, fy + 2, Math.min(seg + 118, W) - segX, 9, 'floor' + row + '-' + seg);
      }
      var rand = seedRand('floorknot' + row);
      for (var g = 0; g < 3; g++)
        ellipse(Math.floor(rand() * W), fy + 4 + Math.floor(rand() * 6), 2, 1, 'rgba(110,66,28,0.35)');
    }
    // ambient occlusion where floor meets wall
    R(0, 209, W, 3, 'rgba(90,45,30,0.30)');
    R(0, 212, W, 3, 'rgba(90,45,30,0.16)');
    R(0, 215, W, 3, 'rgba(90,45,30,0.07)');
    // window light pooling on the floor
    ctx.globalAlpha = isDark() ? 0.10 : 0.20;
    for (var ly = 0; ly < 44; ly++) R(392 - ly, 212 + ly, 74, 1, isDark() ? '#B9C8FF' : '#FFE3A8');
    ctx.globalAlpha = 1;
    // rug (concentric pixel ellipses), centred under the shifted sofa
    var rugCx = 240 + SOFA_DX;
    ellipse(rugCx, 286, 124, 16, 'rgba(90,45,30,0.20)'); // rug drop shadow
    ellipse(rugCx, 284, 122, 16, P.rugC);
    ellipse(rugCx, 284, 114, 14, shade(P.rugC, -0.12));
    ellipse(rugCx, 284, 108, 13, P.rugB);
    ellipse(rugCx, 284, 90, 10, P.rugA);
    // stitched border dashes + centre motifs
    for (var bx = -104; bx <= 104; bx += 8) {
      var byy = Math.round(13 * Math.sqrt(Math.max(0, 1 - (bx / 112) * (bx / 112))));
      R(rugCx + bx, 284 - byy, 3, 1, 'rgba(255,243,247,0.55)');
      R(rugCx + bx, 284 + byy, 3, 1, 'rgba(255,243,247,0.55)');
    }
    for (var dx = -72; dx <= 72; dx += 24) { px(rugCx + dx, 284, P.rugC); px(rugCx + dx + 1, 284, P.rugC); }
  }

  function drawBunting(P, step) {
    var cols = data.season === 'tet'
      ? ['#D6455B', '#E9C46A', '#F2A7BC', '#D6455B', '#E9C46A', '#F2A7BC']
      : data.season === 'christmas'
      ? ['#2E7D6B', '#D6455B', '#F5E2AC', '#2E7D6B', '#D6455B', '#F5E2AC']
      : data.season === 'halloween'
      ? ['#7048E8', '#F08C00', '#2B2135', '#7048E8', '#F08C00', '#2B2135']
      : ['#F3C6D3', '#CEB5D4', '#F5E2AC', '#A8DFCF', '#B7D4EE', '#F8CBA8'];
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
      var fc = cols[i % cols.length];
      for (var r = 0; r < 8; r++) {
        R(fx + 1 + Math.floor(r / 2), fy + r + 2, 11 - r, 1, 'rgba(150,80,110,0.22)'); // wall shadow
        R(fx + Math.floor(r / 2), fy + r, 11 - r, 1, fc);
        R(fx + Math.floor(r / 2), fy + r, 2, 1, shade(fc, 0.22));        // lit fold
        R(fx + 9 - Math.ceil(r / 2), fy + r, 2, 1, shade(fc, -0.20));     // shaded fold
      }
      R(fx, fy, 11, 1, shade(fc, -0.28));
    }
  }


  /* ---------- window weather scenery (issue 6) ----------
     data.weather = { code (WMO), isDay } from renderer/weather.js,
     or null when no area is chosen — then the window keeps its
     original theme day/night scene exactly. Weather is painted
     only inside the glass (clipped), behind mullions, curtains,
     wreath and sill, and animates on the room's stepped loop. */
  function weatherKind(code) {
    code = Number(code);
    if (code === 0) return 'clear';
    if (code === 1 || code === 2) return 'partly';
    if (code === 3) return 'cloudy';
    if (code === 45 || code === 48) return 'fog';
    if (code >= 51 && code <= 57) return 'drizzle';
    if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) return 'rain';
    if ((code >= 71 && code <= 77) || code === 85 || code === 86) return 'snow';
    if (code >= 95) return 'storm';
    return 'cloudy';
  }
  function skyColors(P) {
    if (!data.weather) return [P.skyA, P.skyB];
    var kind = weatherKind(data.weather.code), day = !!data.weather.isDay;
    if (kind === 'clear' || kind === 'partly')
      return day ? [DAY.skyA, DAY.skyB] : [EVE.skyA, EVE.skyB];
    if (kind === 'storm') return day ? ['#5E6B84', '#8B97AB'] : ['#141A30', '#2A3350'];
    if (kind === 'rain' || kind === 'drizzle')
      return day ? ['#7E97AD', '#B9C9D4'] : ['#1C2742', '#35456B'];
    if (kind === 'snow') return day ? ['#A9C4D8', '#E4EEF4'] : ['#232E4E', '#46557E'];
    return day ? ['#93A9BC', '#CBD9E2'] : ['#202A48', '#3A476E']; // cloudy/fog
  }
  function pixelCloud(cx, cy, wdt, color, shadeCol) {
    R(cx, cy, wdt, 4, color);
    R(cx + 3, cy - 3, Math.max(4, wdt - 7), 3, color);
    R(cx + 5, cy + 4, Math.max(3, wdt - 9), 2, color);
    R(cx + 2, cy + 3, wdt - 4, 1, shadeCol);
  }
  /* Sky contents inside the glass rect (gx,gy,gw,gh), already clipped. */
  function drawSkyContents(P, step, now, gx, gy, gw, gh) {
    var w = data.weather;
    var kind = w ? weatherKind(w.code) : 'clear';
    var day = w ? !!w.isDay : !isDark();
    var overcast = kind !== 'clear' && kind !== 'partly';
    if (!day && (kind === 'clear' || kind === 'partly')) {
      var rand = seedRand('stars');
      var stars = kind === 'partly' ? 9 : 22;
      for (var i = 0; i < 22; i++) {
        var sx = gx + 2 + Math.floor(rand() * (gw - 4)), syy = gy + 2 + Math.floor(rand() * 38);
        if (i >= stars) continue;
        ctx.globalAlpha = ((step + i) % 4 < 2) ? 1 : 0.35;
        px(sx, syy, '#FFEFC4');
      }
      ctx.globalAlpha = 1;
      circle(gx + 50, gy + 16, 9, '#F7E7B8');
      circle(gx + 55, gy + 12, 8, skyColors(P)[0]);
    } else if (day && (kind === 'clear' || kind === 'partly')) {
      circle(gx + 52, gy + 15, 10, '#FFDF8E');
      circle(gx + 52, gy + 15, 7, '#FFEFAE');
    }
    // drifting pixel clouds: a couple in fair weather, a low grey
    // deck when overcast/raining. They wrap through the glass.
    var cloudCount = !w ? 2 : kind === 'clear' ? 1 : kind === 'partly' ? 3
      : kind === 'fog' ? 2 : 4;
    for (var ci = 0; ci < cloudCount; ci++) {
      var cw = overcast ? 26 + (ci % 2) * 8 : 18;
      var span = gw + cw + 12;
      var cx = gx - cw - 6 + ((Math.floor(now / (overcast ? 700 : 900)) + ci * 37) % span);
      var cy = gy + 9 + ci * (overcast ? 9 : 17) + (ci % 2) * 3;
      var col = !day ? (overcast ? '#3D4A6E' : '#46557E')
        : overcast ? (kind === 'storm' ? '#6E7A8F' : '#D7DEE6') : '#FFFFFF';
      var shd = !day ? '#2E3A5E' : overcast ? '#A9B7C4' : '#DCEBF5';
      pixelCloud(cx, cy, cw, col, shd);
    }
    // hills (unchanged shapes), dulled under grey weather
    for (var hx = 0; hx < gw; hx++) {
      var h1 = 12 + Math.round(Math.sin(hx / 11) * 4);
      R(gx + hx, gy + gh - h1, 1, h1, P.hillA);
      var h2 = 6 + Math.round(Math.cos(hx / 13) * 3);
      R(gx + hx, gy + gh - h2, 1, h2, P.hillB);
    }
    if (w && overcast) R(gx, gy, gw, gh, day ? 'rgba(90,110,130,0.16)' : 'rgba(10,14,34,0.22)');
    if (!w) return;
    if (kind === 'rain' || kind === 'drizzle' || kind === 'storm') {
      var drops = kind === 'drizzle' ? 16 : kind === 'storm' ? 44 : 32;
      var rrand = seedRand('window-rain');
      for (var d = 0; d < drops; d++) {
        var rx = gx + Math.floor(rrand() * gw), ry0 = rrand() * (gh + 10);
        var ry = gy - 6 + ((ry0 + now * (kind === 'drizzle' ? 0.035 : 0.06)) % (gh + 10));
        line(Math.round(rx), Math.round(ry), Math.round(rx) - 2,
          Math.round(ry) + (kind === 'drizzle' ? 3 : 5),
          day ? 'rgba(70,120,170,0.75)' : 'rgba(160,195,235,0.8)');
      }
      if (kind === 'storm' && step % 30 < 2) { // lightning flash + bolt
        R(gx, gy, gw, gh, 'rgba(255,244,190,0.28)');
        var bx = gx + 38;
        line(bx, gy + 18, bx - 5, gy + 30, '#FFE45E', 2);
        line(bx - 5, gy + 30, bx + 1, gy + 30, '#FFE45E', 2);
        line(bx + 1, gy + 30, bx - 6, gy + 44, '#FFE45E', 2);
      }
    } else if (kind === 'snow') {
      var srand = seedRand('window-snow');
      for (var f = 0; f < 34; f++) {
        var fx0 = srand() * gw, fy0 = srand() * (gh + 8), ph = srand() * 6.28;
        var fy = gy - 4 + ((fy0 + now * 0.016) % (gh + 8));
        var fx = gx + fx0 + Math.sin(now / 600 + ph) * 3;
        R(Math.round(fx), Math.round(fy), 2, 2, day ? '#FFFFFF' : '#E8EEFA');
      }
    } else if (kind === 'fog') {
      for (var b = 0; b < 4; b++) {
        var off = Math.floor(now / 500 + b * 23) % 24;
        R(gx - 24 + off, gy + 14 + b * 13, gw + 24, 5,
          day ? 'rgba(240,245,248,0.55)' : 'rgba(190,200,225,0.35)');
      }
    }
  }

  function drawWindow(P, step, now) {
    var x = WINDOW_RECT.x, y = WINDOW_RECT.y, w = WINDOW_RECT.w, h = WINDOW_RECT.h;
    wallShadow(x - 3, y - 3, w + 6, h + 6);
    R(x - 3, y - 3, w + 6, h + 6, P.woodDark);
    R(x, y, w, h, P.wood);
    woodGrain(x, y, w, 4, 'win-top'); woodGrain(x, y + h - 4, w, 4, 'win-bot');
    bevel(x - 3, y - 3, w + 6, h + 6, P.woodLight, shade(P.woodDark, -0.35));
    // sky + weather, clipped to the glass only
    var gx = x + 4, gy = y + 4, gw = w - 8, gh = h - 8;
    ctx.save();
    if (ctx.rect && ctx.clip) { ctx.beginPath(); ctx.rect(gx * SS, gy * SS, gw * SS, gh * SS); ctx.clip(); }
    var sky = skyColors(P);
    for (var sy = 0; sy < gh; sy += 8) R(gx, gy + sy, gw, 8, sy < 28 ? sky[0] : sky[1]);
    drawSkyContents(P, step, now, gx, gy, gw, gh);
    // glass sheen: two soft diagonal light bands
    ctx.globalAlpha = isDark() ? 0.10 : 0.20;
    for (var sh = 0; sh < 26; sh++) {
      R(x + 12 + sh, y + 30 - Math.floor(sh * 0.7), 7, 1, '#FFFFFF');
      R(x + 34 + sh, y + 66 - Math.floor(sh * 0.7), 5, 1, '#FFFFFF');
    }
    ctx.globalAlpha = 1;
    ctx.restore();
    // inner frame shadow, then mullions with a lit edge
    R(x + 4, y + 4, w - 8, 2, 'rgba(70,40,20,0.35)');
    R(x + 4, y + 4, 2, h - 8, 'rgba(70,40,20,0.28)');
    R(x + Math.floor(w / 2) - 1, y + 4, 3, h - 8, P.woodDark);
    R(x + Math.floor(w / 2) - 1, y + 4, 1, h - 8, P.woodLight);
    R(x + 4, y + Math.floor(h / 2), w - 8, 3, P.woodDark);
    R(x + 4, y + Math.floor(h / 2), w - 8, 1, P.woodLight);
    // curtains with folds + tiebacks
    [x - 1, x + w - 10].forEach(function (cx) {
      R(cx - 2, y, 2, h - 8, 'rgba(150,80,110,0.25)'); // curtain wall shadow
      R(cx, y - 2, 11, h - 6, P.curtain);
      R(cx, y - 2, 2, h - 6, shade(P.curtain, 0.25));
      R(cx + 3, y - 2, 2, h - 6, P.curtainDark);
      R(cx + 6, y - 2, 1, h - 6, shade(P.curtain, 0.18));
      R(cx + 8, y - 2, 2, h - 6, P.curtainDark);
      R(cx, y + h - 12, 11, 4, 'rgba(150,70,100,0.30)'); // hem shade
      R(cx, y + 42, 11, 4, P.curtainDark);
      R(cx, y + 42, 11, 1, shade(P.curtain, 0.3));
    });
    R(x - 5, y + h + 2, w + 10, 4, P.wood);
    R(x - 5, y + h + 2, w + 10, 1, P.woodLight);
    R(x - 5, y + h + 5, w + 10, 1, P.woodDark);
    woodGrain(x - 5, y + h + 2, w + 10, 4, 'sill');
    R(x - 3, y + h + 6, w + 6, 3, 'rgba(150,80,110,0.22)'); // sill shadow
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
    roundedRect(x - 3, y + 3, w, h, 5, 'rgba(150,80,110,0.28)'); // cast shadow
    roundedRect(x, y, w, h, 5, '#FFF3E2', P.woodDark);
    R(x + 4, y + 2, w - 8, 2, P.woodLight);
    R(x + 4, y + h - 3, w - 8, 2, 'rgba(190,140,90,0.45)');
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
    // Cast shadow, same light as the rest of the room (window on
    // the right, so left + below) and the same shadow colour as
    // wallShadow — but this board stands in front of the wall on
    // legs, so its shadow is wider, softer and lighter than a
    // wall-mounted board's, and it must end at the board's own
    // bottom edge, not hang in the air: the old mauve band was
    // near-solid with a hard left edge (its fade stopped at ~40%
    // strength), had no shadow under the board at all, then
    // continued as two blocky strips behind the legs and one
    // contact blob centred under the empty space between the feet.
    // Now: a 9px left band fading to nothing, bottom rows under
    // the board/tray shifted left with the light, a thin soft
    // shadow beside each post, and a floor contact shadow under
    // each foot bar (fixed on the floor while the board lifts).
    (function () {
      var a = isDark() ? 0.34 : 0.26;
      for (var i = 9; i >= 1; i--) {
        var alpha = a * Math.pow(1 - (i - 1) / 9, 1.35);
        var top = y + 3 + Math.round((i - 1) * 0.5);
        R(x - i, top, 1, y + bh + 1 + Math.round((i - 1) * 0.5) - top,
          'rgba(93,45,55,' + alpha.toFixed(3) + ')');
      }
      for (var j = 0; j < 5; j++) {
        var ba = a * 0.85 * Math.pow(1 - j / 5, 1.35);
        R(x - 6 + j, y + bh + j, w - 2 - 2 * j, 1,
          'rgba(93,45,55,' + ba.toFixed(3) + ')');
      }
      // thin shadow left of each post, tray to foot bar
      [x + 2, x + w - 6].forEach(function (px0) {
        for (var k = 3; k >= 1; k--) {
          var la = a * 0.45 * Math.pow(1 - (k - 1) / 3, 1.2);
          R(px0 - k, y + bh + 5, 1, 212 + dy - (y + bh + 5),
            'rgba(93,45,55,' + la.toFixed(3) + ')');
        }
      });
      // floor contact under each foot bar, nudged left with the light
      [x + 4, x + w - 6].forEach(function (fx) {
        ellipse(fx - 3, 221, 13, 3, 'rgba(80,40,25,' + (isDark() ? 0.30 : 0.20) + ')');
        ellipse(fx - 3, 221, 9, 2, 'rgba(80,40,25,' + (isDark() ? 0.34 : 0.24) + ')');
      });
    })();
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
    R(x + 3, y + bh, 1, 66, metalLight); R(x + 5, y + bh, 1, 66, 'rgba(60,68,78,0.5)');
    R(x + w - 6, y + bh, 4, 66, metal); outline(x + w - 6, y + bh, 4, 66, metalDark);
    R(x + w - 5, y + bh, 1, 66, metalLight); R(x + w - 3, y + bh, 1, 66, 'rgba(60,68,78,0.5)');
    R(x + 6, 196 + dy, w - 12, 3, metal); R(x + 6, 196 + dy, w - 12, 1, metalLight);
    // board: metal frame, clean white surface, faint sheen
    R(x, y, w, bh, metal); outline(x, y, w, bh, metalDark);
    bevel(x, y, w, bh, metalLight, '#454D57');
    // clean blank white surface (owner 0.6.4: no grey sheen streak);
    // only a whisper of shade where the frame meets the surface
    R(x + 4, y + 4, w - 8, bh - 8, isDark() ? '#EFEAF6' : '#FDFDFA');
    R(x + 4, y + 4, w - 8, 2, 'rgba(120,130,145,0.28)');
    R(x + 4, y + 4, 2, bh - 8, 'rgba(120,130,145,0.20)');
    R(x + 4, y + bh - 6, w - 8, 2, 'rgba(120,130,145,0.16)');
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
    if (data.season === 'tet') { drawKumquat(step); return; }
    if (data.season === 'christmas') { drawPineTree(step); return; }
    /* Owner 0.4.1: the floor plant is a pot of tulips. */
    var sway = (step % 6 < 3) ? 0 : 1;
    contactShadow(17, 222, 16);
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
    R(5, 196, 24, 1, '#E8A9B8'); R(5, 200, 24, 1, 'rgba(120,55,75,0.45)');
    for (var r = 0; r < 19; r++) {
      var pw = 20 - Math.floor(r / 3), px0 = 7 + Math.floor(r / 6);
      R(px0, 201 + r, pw, 1, r < 4 ? '#C06A7E' : '#B56576');
      R(px0, 201 + r, 3, 1, 'rgba(255,205,215,0.5)');        // lit left
      R(px0 + pw - 4, 201 + r, 4, 1, 'rgba(110,45,65,0.45)'); // shaded right
    }
    R(12, 208, 10, 2, '#CE7E90');
  }

  /* Clock + sticky notes on a small cork board, mounted on clear wall
     between the shelves and the window — never overlapping either. */
  function drawReminders(P, now, date) {
    var dy = liftFor('reminds', now);
    var x = REMIND_RECT.x, y = REMIND_RECT.y + dy, w = REMIND_RECT.w, h = REMIND_RECT.h;
    // Cast shadow (light from the window on the right, so left +
    // below, same colour/strength as wallShadow) fitted to the clear
    // wall this board actually has: the bookcase wall ends at x=334
    // and is drawn after this board, so the generic 11px shadow was
    // cut off mid-fade behind the bookcases and its bottom rows
    // started under them — the visible strip looked detached from
    // the board. Here the left band is the 5px gap (x-5..x-1),
    // fading to almost nothing at the bookcase edge, its top stepped
    // down away from the board and its foot joining the bottom rows,
    // which run the board's full width and fade downwards.
    (function () {
      var a = isDark() ? 0.42 : 0.34;
      for (var i = 5; i >= 1; i--) {
        var alpha = a * Math.pow(1 - (i - 1) / 5, 1.35);
        var top = y + 2 + Math.round((i - 1) * 0.6);
        R(x - i, top, 1, y + h + 1 + Math.round((i - 1) * 0.6) - top,
          'rgba(93,45,55,' + alpha.toFixed(3) + ')');
      }
      for (var j = 0; j < 5; j++) {
        var ba = a * 0.85 * Math.pow(1 - j / 5, 1.35);
        R(x - 1 - j, y + h + j, w + 1 + j, 1,
          'rgba(93,45,55,' + ba.toFixed(3) + ')');
      }
    })();
    R(x, y, w, h, P.wood); outline(x, y, w, h, P.woodDark);
    woodGrain(x, y, w, 3, 'rem-top'); woodGrain(x, y + h - 3, w, 3, 'rem-bot');
    woodGrain(x, y, 3, h, 'rem-l', true); woodGrain(x + w - 3, y, 3, h, 'rem-r', true);
    bevel(x, y, w, h, P.woodLight, shade(P.woodDark, -0.35));
    corkTexture(x + 3, y + 3, w - 6, h - 6, 'reminders');
    // clock
    var cx = x + 25, cy = y + 24, r = 16;
    circle(cx - 1, cy + 2, r, 'rgba(80,50,20,0.35)'); // clock shadow on cork
    circle(cx, cy, r, P.woodDark);
    circle(cx, cy, r - 2, P.wood);
    circle(cx - 3, cy - 4, r - 6, P.woodLight);        // rim highlight
    circle(cx, cy, r - 4, '#FFF9F0');
    circle(cx + 3, cy + 4, r - 7, 'rgba(190,150,110,0.18)'); // face shade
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
      R(n[0] - 1, n[1] + 2, 17, 16, 'rgba(80,50,20,0.35)'); // note shadow
      R(n[0], n[1], 17, 16, n[2]); outline(n[0], n[1], 17, 16, 'rgba(120,80,20,0.4)');
      R(n[0], n[1], 17, 2, 'rgba(255,255,255,0.55)');
      R(n[0], n[1] + 13, 17, 3, 'rgba(120,80,20,0.20)');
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
    wallShadow(x, y, w, h);
    R(x, y, w, h, P.wood); outline(x, y, w, h, P.woodDark);
    woodGrain(x, y, w, 3, 'pin-top'); woodGrain(x, y + h - 3, w, 3, 'pin-bot');
    woodGrain(x, y, 3, h, 'pin-l', true); woodGrain(x + w - 3, y, 3, h, 'pin-r', true);
    bevel(x, y, w, h, P.woodLight, shade(P.woodDark, -0.35));
    corkTexture(x + 3, y + 3, w - 6, h - 6, 'pinboard');
    var notes = (data.pinNotes && data.pinNotes.length)
      ? data.pinNotes.slice(0, 6)
      : [{ text: 'Pin something lovely', color: '#FFE8A3' }, { text: '', color: '#FFC9D6' }, { text: '', color: '#C9E8D8' }];
    notes.forEach(function (note, i) {
      var col = i % 3, row = Math.floor(i / 3);
      var nx = x + 6 + col * 23, ny = y + 6 + row * 25;
      R(nx - 1, ny + 2, 20, 21, 'rgba(80,50,20,0.35)'); // note shadow
      R(nx, ny, 20, 21, (note.image && note.image.dataUrl) ? '#FFFFFF' : (note.color || PIN_COLORS[i % PIN_COLORS.length]));
      outline(nx, ny, 20, 21, 'rgba(120,80,20,0.4)');
      R(nx, ny, 20, 2, 'rgba(255,255,255,0.55)');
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
    R(x + 2, y + 2, s.w, s.h, 'rgba(30,16,8,0.35)');       // cast shadow in cavity
    R(x, y, s.w, s.h, color);
    outline(x, y, s.w, s.h, 'rgba(45,24,30,0.75)');
    R(x + 1, y + 1, 2, s.h - 2, 'rgba(0,0,0,0.28)');       // spine shade
    R(x + 3, y + 1, 2, s.h - 2, 'rgba(255,255,255,0.28)'); // glossy ridge
    R(x + s.w - 3, y + 1, 1, s.h - 2, 'rgba(0,0,0,0.18)');
    R(x + s.w - 2, y + 1, 1, s.h - 2, 'rgba(255,255,255,0.35)');
    R(x + 1, y + 1, s.w - 2, 2, 'rgba(255,255,255,0.35)'); // top light
    R(x + 1, y + s.h - 3, s.w - 2, 2, 'rgba(0,0,0,0.30)'); // foot shade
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

  /* Deep shelf cavity: back-panel planks, a dark top gradient and
     side walls that darken toward the back (reference demo). */
  function cavityDepth(P, x, y, w, h, seed) {
    R(x, y, w, h, P.cavity);
    for (var vx = x + 9; vx < x + w - 4; vx += 10)
      R(vx, y, 1, h, 'rgba(0,0,0,0.12)');                  // back planks
    R(x, y, w, 7, P.cavityTop);
    R(x, y + 7, w, 4, 'rgba(0,0,0,0.22)');
    R(x, y + 11, w, 4, 'rgba(0,0,0,0.12)');
    R(x, y + 15, w, 4, 'rgba(0,0,0,0.10)');
    R(x, y, 4, h, 'rgba(0,0,0,0.30)');                     // left wall
    R(x + 4, y, 3, h, 'rgba(0,0,0,0.22)');
    R(x + w - 4, y, 4, h, 'rgba(0,0,0,0.24)');             // right wall
    R(x + w - 7, y, 3, h, 'rgba(0,0,0,0.16)');
    R(x, y + h - 5, w, 5, 'rgba(0,0,0,0.28)');             // floor shade
  }
  function bookcaseFrame(P, x, y, w, h, seed) {
    wallShadow(x - 2, y - 3, w + 4, h + 3);
    R(x - 2, y - 3, w + 4, 5, P.woodDark);                  // cornice
    R(x - 2, y - 3, w + 4, 2, P.woodLight);
    woodGrain(x - 2, y - 3, w + 4, 5, seed + '-cornice');
    R(x - 2, y + 1, w + 4, 1, shade(P.woodDark, -0.3));
    R(x, y, w, h, P.wood); outline(x, y, w, h, P.woodDark);
    woodGrain(x, y, 4, h, seed + '-l', true);
    woodGrain(x + w - 4, y, 4, h, seed + '-r', true);
    woodGrain(x, y, w, 17, seed + '-top');
    woodGrain(x, y + h - 8, w, 8, seed + '-bot');
    bevel(x, y, w, h, P.woodLight, shade(P.woodDark, -0.35));
    R(x + 3, y + h - 1, 5, 4, P.woodDark); R(x + w - 8, y + h - 1, 5, 4, P.woodDark);
    R(x + 3, y + h - 1, 5, 1, P.woodLight); R(x + w - 8, y + h - 1, 5, 1, P.woodLight);
  }
  function drawBookcaseUnit(P, cell, now) {
    var bc = cell.bc, palette = paletteOf(bc);
    var dy = liftFor('bc:' + bc.id, now);
    var x = cell.x, y = cell.y + dy, w = cell.w, h = cell.h;
    contactShadow(x + w / 2, cell.y + h + 3, Math.floor(w / 2));
    bookcaseFrame(P, x, y, w, h, 'bc' + bc.id);
    cavityDepth(P, x + 4, y + 17, w - 8, h - 24, 'bc' + bc.id + '-cav');
    // nameplate pill, perfectly centred; title keeps its own case and
    // diacritics, shrinking/ellipsising only if the cell is narrow
    pill(x + w / 2, y + 8.5, bc.title, '#6E4525',
      { size: 8, weight: LABEL_WEIGHT, maxW: w - 16, minSize: 6, padX: 9, h: 11, radius: 3,
        bg: '#FFF3E2', border: P.woodDark });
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
        R(x + 3, baseline + 4, w - 6, 4, 'rgba(0,0,0,0.38)'); // underside shadow
        R(x + 3, baseline + 8, w - 6, 3, 'rgba(0,0,0,0.18)');
        R(x + 3, baseline, w - 6, 4, P.woodDark);
        R(x + 3, baseline, w - 6, 1, P.woodLight);
        woodGrain(x + 3, baseline, w - 6, 4, 'shelf' + bc.id + r);
        R(x + 3, baseline + 3, w - 6, 1, shade(P.woodDark, -0.35));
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
    contactShadow(x + w / 2, cell.y + h + 3, Math.floor(w / 2));
    bookcaseFrame(P, x, y, w, h, 'overflow');
    cavityDepth(P, x + 4, y + 6, w - 8, h - 13, 'overflow-cav');
    var rows = h > 110 ? 2 : 1, rowH = Math.floor((h - 13) / rows);
    for (var r = 0; r < rows; r++) {
      var baseline = y + 6 + rowH * (r + 1) - 3;
      R(x + 3, baseline + 4, w - 6, 4, 'rgba(0,0,0,0.38)');
      R(x + 3, baseline, w - 6, 4, P.woodDark);
      R(x + 3, baseline, w - 6, 1, P.woodLight);
      woodGrain(x + 3, baseline, w - 6, 4, 'ovshelf' + r);
    }
    pill(x + w / 2, y + h / 2, '+' + cell.overflow.length + ' more', '#FFFFFF',
      { size: 10, weight: LABEL_WEIGHT, maxW: w - 12, minSize: 7, padX: 12, h: 18,
        bg: '#C65D7B', border: '#8A3A52' });
  }

  function drawEmptyLibrary(P, cell, now) {
    var x = cell.x, y = cell.y, w = cell.w, h = cell.h;
    contactShadow(x + w / 2, y + h + 3, Math.floor(w / 2));
    bookcaseFrame(P, x, y, w, h, 'empty-lib');
    cavityDepth(P, x + 4, y + 6, w - 8, h - 13, 'empty-cav');
    for (var r = 0; r < 3; r++) {
      var bl = y + 6 + Math.floor((h - 13) / 3) * (r + 1) - 3;
      R(x + 3, bl + 4, w - 6, 4, 'rgba(0,0,0,0.38)');
      R(x + 3, bl, w - 6, 4, P.woodDark); R(x + 3, bl, w - 6, 1, P.woodLight);
      woodGrain(x + 3, bl, w - 6, 4, 'emptyshelf' + r);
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
     platter disc visibly spins. */
  function musicNote(x, y, color) {
    ellipse(x, y, 3, 2, color);
    R(x + 3, y - 8, 1, 8, color);
    R(x + 4, y - 8, 3, 2, color);
    R(x + 5, y - 6, 2, 2, color);
  }
  /* Gramophone corner, far left; record stack tight to its right.
     Clicking opens the focus-music player. While music plays the
     platter disc itself visibly rotates: the artwork's static disc
     (centre ~33,246 in scene units, measured off gramophone.png) is
     repainted with groove rings, a pink label and a bright shine
     segment + label dot that orbit with time. ONLY the platter disc
     spins — the leaning disc in the record stack stays still (owner
     feedback 13/12). Angle comes from `now` so rotation is smooth
     at the room's ~14fps (one revolution ≈ 2.8s). */
  function spinningPlatter(dy, now) {
    if (!data.musicPlaying) return;
    var cx = 33, cy = 246 + dy, ang = (now || 0) / 450;
    ellipse(cx, cy + 1, 18, 5, '#171021');
    ellipse(cx, cy, 18, 5, '#241A30');
    ellipse(cx, cy, 15, 4, '#342845');
    ellipse(cx, cy, 12, 3, '#241A30');
    ellipse(cx, cy, 9, 3, '#3A2E47');
    ellipse(cx, cy, 5, 2, '#C65D7B');
    // bright shine segment sweeping round the grooves
    for (var i = 0; i < 5; i++) {
      var a = ang + i * 0.16;
      R(Math.round(cx + Math.cos(a) * 14), Math.round(cy + Math.sin(a) * 4),
        2, 1, i === 0 ? '#FFF3E2' : '#D8CBE8');
    }
    // label dot + opposite groove dot, orbiting with the disc
    R(Math.round(cx + Math.cos(ang + 1.2) * 3.5),
      Math.round(cy + Math.sin(ang + 1.2) * 1.4), 2, 1, '#FFE9D2');
    R(Math.round(cx + Math.cos(ang + Math.PI) * 10),
      Math.round(cy + Math.sin(ang + Math.PI) * 3), 2, 1, '#E8A13C');
    px(cx, cy, '#FFF3E2');
    // tonearm back over the spinning disc
    line(17, 239 + dy, 27, 245 + dy, '#2B2135', 2);
    circle(16, 238 + dy, 3, '#2B2135');
    px(15, 237 + dy, '#8A7A9E');
  }
  function gramoCommon(P, dy, step, dark, bellX, bellY) {
    if (!data.musicPlaying) return;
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

  /* Owner-approved gramophone artwork (golden horn facing RIGHT),
     background removed, drawn as a pixel sprite far left; record
     stack tight to its right. While playing the platter disc spins
     (spinningPlatter) and music notes stream from the bell. */
  var gramoImg = null, gramoReady = false;
  try {
    gramoImg = new Image();
    gramoImg.onload = function () { gramoReady = true; if (ctx) drawScene(performance.now(), new Date()); };
    gramoImg.src = 'assets/gramophone.png';
  } catch (e) { gramoImg = null; }
  function drawVinylShelf(P, step, now) {
    var dy = liftFor('vinyl', now), dark = isDark();
    // Floor shadow under the cabinet + record stack (feet/base end
    // at y=284, stack base x=59..89): layered ellipses — a wide
    // soft cast nudged left, away from the window light, over a
    // darker contact patch under each base. The old single flat
    // ellipse sat mostly hidden under the cabinet and read as a
    // floor-plank shade, so the gramophone looked shadowless.
    // The shadow stays on the floor while the gramophone lifts.
    ellipse(44, 287, 48, 5, 'rgba(70,35,22,' + (dark ? 0.22 : 0.14) + ')');
    ellipse(46, 286, 42, 4, 'rgba(70,35,22,' + (dark ? 0.26 : 0.18) + ')');
    ellipse(30, 285, 30, 3, 'rgba(60,30,20,' + (dark ? 0.38 : 0.28) + ')');
    ellipse(72, 285, 17, 3, 'rgba(60,30,20,' + (dark ? 0.38 : 0.28) + ')');
    if (gramoReady && gramoImg) {
      ctx.save();
      ctx.imageSmoothingEnabled = false;
      if (dark) ctx.filter = 'brightness(0.82) saturate(0.9)';
      ctx.drawImage(gramoImg, 4 * SS, (188 + dy) * SS, 72 * SS, 96 * SS);
      ctx.restore();
    }
    spinningPlatter(dy, now);
    recordStack(dy, 74);
    gramoCommon(P, dy, step, dark, 76, 208);
  }

  function drawLamp(P, step) {
    var cx = 346;
    // stepped flicker glow (stronger in the evening)
    var flicker = [0, 0.04, -0.02, 0.06, 0, -0.03][step % 6];
    var base = P.glow + flicker;
    if (hasItem('pink-lamp-shade')) base *= glowOn('pink-lamp-shade') ? 1.25 : 0.2;
    [[52, 0.03], [44, 0.04], [36, 0.05], [28, 0.07], [20, 0.09], [13, 0.12]].forEach(function (g) {
      ctx.globalAlpha = Math.max(0, base * g[1] / 0.28 * 0.28);
      circle(cx, 164, g[0], '#FFDF9E');
    });
    ctx.globalAlpha = 1;
    contactShadow(cx, 256, 15);
    R(cx - 1, 174, 3, 78, P.woodDark);
    R(cx - 1, 174, 1, 78, P.woodLight);
    ellipse(cx, 254, 11, 3, P.woodDark);
    ellipse(cx, 253, 11, 3, P.wood);
    ellipse(cx - 3, 252, 6, 2, P.woodLight);
    // Trapezoid shade like the approved demo: cream pleated fabric
    // with a clean dark-brown outline down both slanted edges, a
    // thin top rim and a dark bottom rim — no flat orange bars.
    var outlineCol = isDark() ? '#4A2E18' : '#6B4423';
    for (var r = 0; r < 24; r++) {
      var half = 9 + Math.floor(r * 0.42);
      var base = r < 3 ? '#FFF3D6' : (isDark() ? '#FFD9A0' : '#F7E7C3');
      R(cx - half, 150 + r, half * 2, 1, base);
      // warm tan shading towards the edges (never grey)
      R(cx - half + 1, 150 + r, 2, 1, shade(base, -0.14));
      R(cx + half - 3, 150 + r, 2, 1, shade(base, -0.20));
      R(cx - 3, 150 + r, 6, 1, shade(base, 0.10)); // lit centre
      // pleat folds following the slant
      if (r > 2) {
        [-0.72, -0.38, 0.38, 0.72].forEach(function (f) {
          R(cx + Math.round(half * f), 150 + r, 1, 1, shade(base, -0.13));
        });
      }
      // dark outline pixels on both slanted edges
      px(cx - half, 150 + r, outlineCol);
      px(cx + half - 1, 150 + r, outlineCol);
    }
    // top rim: cream cap with dark outline, slightly inset
    R(cx - 9, 148, 18, 2, isDark() ? '#FFE3B0' : '#FBF0D2');
    R(cx - 9, 148, 18, 1, outlineCol);
    px(cx - 9, 149, outlineCol); px(cx + 8, 149, outlineCol);
    // bottom rim: one dark line, a touch wider than the shade
    R(cx - 20, 174, 40, 1, outlineCol);
    R(cx - 19, 173, 38, 1, shade('#F7E7C3', -0.25));
    // small brass socket under the shade (demo), no star bulb
    R(cx - 2, 175, 5, 4, '#C98F3D');
    R(cx - 2, 175, 5, 1, '#E8B968');
    px(cx - 3, 176, '#C98F3D'); px(cx + 3, 176, '#C98F3D');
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
    wallShadow(x, top, 116, 58);
    contactShadow(416, 262, 62);
    // legs + front + drawers
    R(x + 6, top + 44, 5, 14, P.woodDark); R(x + 105, top + 44, 5, 14, P.woodDark);
    R(x + 6, top + 44, 1, 14, P.woodLight); R(x + 105, top + 44, 1, 14, P.woodLight);
    R(x + 2, top + 6, 112, 42, shade(P.wood, -0.08)); outline(x + 2, top + 6, 112, 42, P.woodDark);
    woodGrain(x + 2, top + 6, 112, 42, 'desk-front');
    bevel(x + 2, top + 6, 112, 42, P.woodLight, shade(P.woodDark, -0.35));
    R(x + 2, top + 42, 112, 6, 'rgba(60,35,15,0.30)'); // plinth shade
    [[x + 8, 46], [x + 60, 46]].forEach(function (d) {
      R(d[0] - 1, top + 11, d[1] + 2, 24, 'rgba(60,35,15,0.40)'); // drawer recess
      R(d[0], top + 12, d[1], 22, P.wood); outline(d[0], top + 12, d[1], 22, P.woodDark);
      woodGrain(d[0], top + 12, d[1], 22, 'drawer' + d[0]);
      bevel(d[0], top + 12, d[1], 22, P.woodLight, shade(P.woodDark, -0.3));
      R(d[0] + 4, top + 15, d[1] - 8, 16, 'rgba(255,226,178,0.10)');
      bevel(d[0] + 4, top + 15, d[1] - 8, 16, 'rgba(60,35,15,0.45)', 'rgba(255,226,178,0.35)');
      circle(d[0] + Math.floor(d[1] / 2) + 1, top + 24, 2, 'rgba(60,35,15,0.5)');
      circle(d[0] + Math.floor(d[1] / 2), top + 23, 2, P.woodDark);
      px(d[0] + Math.floor(d[1] / 2) - 1, top + 22, P.woodLight);
    });
    // desktop slab with grain + front-edge shade
    R(x - 2, top, 120, 7, P.woodLight); outline(x - 2, top, 120, 7, P.woodDark);
    woodGrain(x - 2, top, 120, 7, 'desktop');
    R(x - 2, top, 120, 2, shade(P.woodLight, 0.25));
    R(x - 2, top + 5, 120, 2, 'rgba(110,66,28,0.45)');
    R(x, top + 7, 116, 3, 'rgba(60,35,15,0.35)'); // slab shadow on front
    // desk calendar (Calendar zone): month abbrev + big day number
    var calDy = liftFor('calendar', now);
    var calX = DESK_CAL_RECT.x, calY = DESK_CAL_RECT.y + calDy;
    R(calX - 2, top - 2, 34, 3, 'rgba(90,45,30,0.35)');
    R(calX, calY, 30, 34, '#FFFDF8'); outline(calX, calY, 30, 34, '#B98A5E');
    R(calX + 26, calY, 4, 34, 'rgba(190,150,110,0.25)'); // page-edge shade
    R(calX, calY + 30, 30, 4, 'rgba(190,150,110,0.20)');
    R(calX, calY, 30, 11, '#C65D7B');
    R(calX, calY, 30, 2, '#E88CA0'); R(calX, calY + 9, 30, 2, '#9E4462');
    var months = ['JAN','FEB','MAR','APR','MAY','JUN','JUL','AUG','SEP','OCT','NOV','DEC'];
    drawText(months[date.getMonth()], calX + 15, calY + 5.5, '#FFFFFF',
      { size: 8, weight: 800, spacing: 0.6 });
    drawText(String(date.getDate()), calX + 15, calY + 22.5, '#4A2B3A',
      { size: 16, weight: 800 });
    circle(calX + 7, calY - 1, 2, P.woodDark); circle(calX + 23, calY - 1, 2, P.woodDark);
    // book + flashcard stack (Flashcard sets zone)
    var stackDy = liftFor('flashcards', now);
    var bx = DESK_STACK_RECT.x, by = top + stackDy;
    R(bx - 2, top - 2, 34, 3, 'rgba(90,45,30,0.35)'); // stack shadow
    R(bx, by - 6, 30, 6, '#CEB5D4'); outline(bx, by - 6, 30, 6, 'rgba(70,35,45,0.55)');
    R(bx, by - 6, 30, 2, '#E6D8EE'); R(bx + 2, by - 3, 26, 1, '#FFF6EC'); R(bx, by - 2, 30, 2, 'rgba(90,60,110,0.35)');
    R(bx + 3, by - 12, 26, 6, '#EFA8BE'); outline(bx + 3, by - 12, 26, 6, 'rgba(70,35,45,0.55)');
    R(bx + 3, by - 12, 26, 2, '#FBDCE6'); R(bx + 5, by - 9, 22, 1, '#FFF6EC'); R(bx + 3, by - 8, 26, 2, 'rgba(150,70,100,0.35)');
    R(bx + 6, by - 17, 21, 5, '#A8DFCF'); outline(bx + 6, by - 17, 21, 5, 'rgba(70,35,45,0.55)');
    R(bx + 6, by - 17, 21, 2, '#DFF5EE'); R(bx + 6, by - 14, 21, 2, 'rgba(60,120,100,0.35)');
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
    R(mx - 2, top - 2, 17, 3, 'rgba(90,45,30,0.35)'); // mug shadow
    R(mx, top - 12, 12, 12, '#F3C6D3'); outline(mx, top - 12, 12, 12, '#B97A94');
    R(mx + 1, top - 11, 2, 10, 'rgba(255,255,255,0.55)');
    R(mx + 9, top - 11, 2, 10, 'rgba(170,95,125,0.40)');
    R(mx, top - 12, 12, 3, '#8A5A3B');
    R(mx + 1, top - 12, 10, 1, '#B9835A');
    R(mx + 12, top - 9, 3, 2, '#C98CA3'); R(mx + 12, top - 4, 3, 2, '#C98CA3'); R(mx + 14, top - 9, 2, 7, '#C98CA3');
    px(mx + 6, top - 8, '#C65D7B'); R(mx + 5, top - 7, 3, 3, '#C65D7B'); px(mx + 6, top - 4, '#C65D7B');
    // pen cup (Pen settings zone)
    var cupDy = liftFor('pen-settings', now);
    var pxp = DESK_CUP_RECT.x, py = top + cupDy;
    line(pxp + 3, py - 8, pxp, py - 20, '#E9C46A', 2);
    line(pxp + 5, py - 8, pxp + 5, py - 21, '#C65D7B', 2);
    line(pxp + 7, py - 8, pxp + 9, py - 20, '#4E7AB1', 2);
    R(pxp - 2, top - 2, 14, 3, 'rgba(90,45,30,0.35)'); // cup shadow
    R(pxp, py - 9, 10, 9, '#B7D4EE'); outline(pxp, py - 9, 10, 9, '#5E8AB0');
    R(pxp + 1, py - 8, 2, 7, 'rgba(255,255,255,0.55)');
    R(pxp + 7, py - 8, 2, 7, 'rgba(70,115,160,0.40)');
    R(pxp, py - 9, 10, 2, '#8FB8DC');
  }

  function drawCat(step, now, at) {
    // Normally curled asleep on the sofa's right cushion, breathing
    // gently with floating Zzz. Clicking the yarn/cushion/rug decor
    // sends her visiting instead (catMode): awake and batting the
    // yarn, or napping on the cushion/rug (at = {x, y, awake}).
    var breathe = (step % 8 < 4) ? 0 : -1;
    var cx = at ? at.x : 286, cy = (at ? at.y : 261) + breathe;
    var awake = !!(at && at.awake);
    var fur = '#F2B183', furDark = '#DE8F57', furDeep = '#C4743F', cream = '#FDEBD8';
    ellipse(cx + 2, cy + 11, 20, 3, 'rgba(60,40,90,0.35)'); // shadow on cushion
    // tail wrapping around, tip flicks now and then
    var flick = (step % 10 === 0) ? -2 : 0;
    line(cx + 14, cy + 6, cx + 24, cy + 4 + flick, furDark, 3);
    line(cx + 16, cy + 8, cx + 24, cy + 6 + flick, furDeep, 1);
    circle(cx + 25, cy + 3 + flick, 2, furDark);
    px(cx + 25, cy + 2 + flick, cream);
    // body + head, shaded underneath
    ellipse(cx, cy + 3, 17, 8, fur);
    ellipse(cx + 2, cy + 7, 14, 4, furDark);
    ellipse(cx + 2, cy + 6, 12, 5, cream);
    ellipse(cx - 3, cy - 1, 12, 4, shade(fur, 0.16));   // lit back
    circle(cx - 14, cy - 2, 8, fur);
    circle(cx - 17, cy - 5, 5, shade(fur, 0.16));       // lit crown
    ellipse(cx - 12, cy + 4, 6, 3, cream);              // muzzle/chin
    // ears
    [[cx - 20, cy - 12], [cx - 9, cy - 13]].forEach(function (e) {
      R(e[0], e[1] + 4, 5, 2, fur); R(e[0] + 1, e[1] + 2, 3, 2, fur); px(e[0] + 2, e[1], fur);
      R(e[0] + 3, e[1] + 2, 1, 4, furDeep);
      px(e[0] + 2, e[1] + 3, '#E88CA0');
    });
    // tabby stripes
    [cx - 2, cx + 4, cx + 10].forEach(function (sx) {
      R(sx, cy - 4, 2, 5, furDark); R(sx + 1, cy - 4, 1, 5, furDeep);
    });
    R(cx - 16, cy - 9, 1, 3, furDark); R(cx - 12, cy - 10, 1, 3, furDark);
    // eyes (closed asleep, open dots while playing) + nose + whiskers
    if (awake) { circle(cx - 16, cy - 1, 1, '#4A2E1B'); circle(cx - 9, cy - 1, 1, '#4A2E1B'); }
    else { R(cx - 18, cy - 1, 4, 1, '#8A5A3B'); R(cx - 11, cy - 1, 4, 1, '#8A5A3B'); }
    px(cx - 14, cy + 2, '#C65D7B');
    R(cx - 15, cy + 4, 3, 1, 'rgba(138,90,59,0.7)');
    ellipse(cx - 20, cy + 3, 3, 2, 'rgba(232,140,160,0.55)'); // soft blush
    line(cx - 21, cy + 2, cx - 25, cy + 1, '#D9B98F'); line(cx - 7, cy + 2, cx - 3, cy + 1, '#D9B98F');
    // tucked paws with toe lines
    ellipse(cx - 8, cy + 9, 5, 2, fur);
    ellipse(cx + 4, cy + 10, 5, 2, fur);
    px(cx - 9, cy + 9, furDeep); px(cx - 6, cy + 9, furDeep);
    px(cx + 3, cy + 10, furDeep); px(cx + 6, cy + 10, furDeep);
    if (awake) { // batting paw toward the yarn
      var bat = (step % 4 < 2) ? 0 : -3;
      line(cx + 16, cy + 8, cx + 27, cy + 10 + bat, fur, 3);
      circle(cx + 28, cy + 10 + bat, 2, cream);
    }
    // floating Zzz (not while playing)
    for (var z = 0; z < (awake ? 0 : 2); z++) {
      var zt = (step + z * 4) % 8;
      ctx.globalAlpha = 0.9 - zt * 0.1;
      drawText('z', cx - 6 + zt, cy - 18 - zt * 2, isDark() ? '#C9BEE8' : '#7E5FA8',
        { size: z ? 11 : 8, weight: 800, italic: true });
    }
    ctx.globalAlpha = 1;
  }

  function drawSofa(P, step, now) {
    contactShadow(240, 292, 92);
    R(168, 284, 6, 8, P.woodDark); R(306, 284, 6, 8, P.woodDark);
    R(168, 284, 1, 8, P.woodLight); R(306, 284, 1, 8, P.woodLight);
    // back with cut corners, fabric shaded toward the sides/base
    R(158, 232, 164, 44, P.sofa);
    R(158, 232, 164, 5, P.sofaLight);
    R(158, 232, 7, 44, 'rgba(50,35,95,0.28)');
    R(315, 232, 7, 44, 'rgba(50,35,95,0.34)');
    R(158, 268, 164, 8, 'rgba(50,35,95,0.30)');
    outline(158, 232, 164, 44, P.sofaDark);
    bevel(158, 232, 164, 44, shade(P.sofaLight, 0.2), shade(P.sofaDark, -0.3));
    // back cushions + buttons, inset with seam shadow
    [[172], [246]].forEach(function (c) {
      R(c[0] - 1, 239, 64, 32, 'rgba(50,35,95,0.40)');
      R(c[0], 240, 62, 30, P.cushion); outline(c[0], 240, 62, 30, P.sofaDark);
      R(c[0] + 2, 242, 58, 4, 'rgba(255,255,255,0.20)');
      R(c[0] + 2, 264, 58, 4, 'rgba(50,35,95,0.28)');
      R(c[0] + 2, 242, 3, 26, 'rgba(255,255,255,0.12)');
      R(c[0] + 57, 242, 3, 26, 'rgba(50,35,95,0.22)');
    });
    [188, 203, 218, 262, 277, 292].forEach(function (bx) {
      px(bx, 254, P.sofaDark); px(bx + 1, 254, P.sofaDark); px(bx, 255, 'rgba(255,255,255,0.25)');
    });
    // seat cushions with front shade
    [[170], [244]].forEach(function (c) {
      R(c[0], 266, 66, 16, P.sofaLight); outline(c[0], 266, 66, 16, P.sofaDark);
      R(c[0] + 2, 268, 62, 3, 'rgba(255,255,255,0.28)');
      R(c[0] + 2, 276, 62, 4, 'rgba(50,35,95,0.30)');
    });
    R(158, 278, 164, 8, P.sofaDark);
    R(158, 278, 164, 2, 'rgba(255,255,255,0.14)');
    // arms: lit top, shaded outer side
    R(150, 248, 24, 38, P.sofa); outline(150, 248, 24, 38, P.sofaDark);
    R(150, 248, 5, 38, 'rgba(50,35,95,0.30)'); R(169, 248, 5, 38, 'rgba(255,255,255,0.13)');
    R(306, 248, 24, 38, P.sofa); outline(306, 248, 24, 38, P.sofaDark);
    R(306, 248, 5, 38, 'rgba(255,255,255,0.13)'); R(325, 248, 5, 38, 'rgba(50,35,95,0.34)');
    ellipse(162, 250, 12, 5, P.sofaLight); ellipse(318, 250, 12, 5, P.sofaLight);
    ellipse(158, 248, 7, 3, shade(P.sofaLight, 0.25)); ellipse(314, 248, 7, 3, shade(P.sofaLight, 0.25));
    // throw blanket over left arm, fold-shaded
    R(174, 246, 26, 34, 'rgba(50,35,95,0.35)'); // blanket shadow on cushion
    R(176, 244, 26, 34, '#F6CBD8'); outline(176, 244, 26, 34, '#D483A5');
    R(176, 244, 4, 34, 'rgba(255,255,255,0.45)');
    R(188, 244, 3, 34, 'rgba(200,120,155,0.35)');
    R(198, 244, 4, 34, 'rgba(200,120,155,0.45)');
    R(176, 254, 26, 3, '#FFF3F7'); R(176, 264, 26, 3, '#FFF3F7');
    R(176, 257, 26, 1, 'rgba(200,120,155,0.4)'); R(176, 267, 26, 1, 'rgba(200,120,155,0.4)');
    for (var f = 0; f < 26; f += 4) R(177 + f, 278, 2, 3, '#E39DB4');
    // pillows with seam shade
    R(206, 250, 24, 22, 'rgba(50,35,95,0.35)');
    R(208, 248, 24, 22, '#F3C6D3'); outline(208, 248, 24, 22, '#D97F9B');
    R(210, 250, 20, 3, 'rgba(255,255,255,0.5)'); R(210, 265, 20, 3, 'rgba(200,120,155,0.4)');
    px(220, 255, '#C65D7B'); R(218, 257, 5, 2, '#C65D7B'); R(219, 259, 3, 2, '#C65D7B'); px(220, 261, '#C65D7B');
    R(238, 252, 22, 20, 'rgba(50,35,95,0.35)');
    R(240, 250, 22, 20, '#F7E7C8'); outline(240, 250, 22, 20, '#D9B45C');
    R(242, 252, 18, 3, 'rgba(255,255,255,0.55)'); R(242, 265, 18, 3, 'rgba(190,150,80,0.4)');
    circle(251, 260, 5, '#E9C46A'); px(249, 258, '#FFF3D6');
    // open book on the seat
    R(214, 270, 30, 9, '#FFF9F0'); outline(214, 270, 30, 9, '#D9B98F');
    R(228, 270, 2, 9, '#D9B98F');
    R(217, 273, 8, 1, '#C9A9B8'); R(217, 276, 8, 1, '#C9A9B8');
    R(233, 273, 8, 1, '#C9A9B8'); R(233, 276, 8, 1, '#C9A9B8');
    if (!catMode) drawCat(step, now);
  }

  /* The cat visiting a decor spot (yarn play / cushion & rug naps),
     drawn over the floor decor. Play lasts ~4.5s, then she returns
     to the sofa; naps stay until the spot is clicked again. */
  function drawVisitingCat(step, now) {
    if (!catMode) return;
    if (catMode.kind === 'play') {
      var age = now - catMode.start;
      if (age > 4500) { catMode = null; return; }
      var hop = -Math.round(Math.abs(Math.sin(age / 280)) * 5);
      drawCat(step, now, { x: 292, y: 272 + hop, awake: true });
      if (step % 4 < 2) { star4(318, 262, '#F5C86B'); star4(306, 254, '#F3C6D3'); }
    } else if (catMode.kind === 'nap-cushion' && hasItem('star-cushion')) {
      drawCat(step, now, { x: 160, y: 250 });
    } else if (catMode.kind === 'nap-rug' && hasItem('star-rug')) {
      drawCat(step, now, { x: 224, y: 278 });
    } else catMode = null;
  }

  function drawTable(P, step) {
    contactShadow(240, 295, 50);
    R(208, 282, 4, 12, P.woodDark); R(268, 282, 4, 12, P.woodDark);
    R(208, 282, 1, 12, P.woodLight); R(268, 282, 1, 12, P.woodLight);
    ellipse(240, 282, 52, 9, P.woodDark);
    ellipse(240, 280, 52, 9, P.wood);
    ellipse(240, 279, 46, 7, P.woodLight);
    ellipse(240, 278, 38, 5, shade(P.woodLight, 0.18)); // polished centre
    // grain arcs following the oval top
    [[44, 6], [34, 5], [24, 3]].forEach(function (g) {
      for (var a = 0; a <= 20; a++) {
        var t = a / 20 * Math.PI;
        px(240 + Math.round(Math.cos(t) * g[0]), 280 + Math.round(Math.sin(t) * g[1]),
          'rgba(110,66,28,0.20)');
      }
    });
    // book + mug + cookies
    R(200, 274, 26, 6, 'rgba(90,45,30,0.30)');
    R(202, 272, 26, 7, '#8B7BC0'); outline(202, 272, 26, 7, '#5A4A86');
    R(202, 272, 26, 2, '#A99BD1');
    R(205, 274, 20, 3, '#FFF6EC');
    steam(256, 262, step, 3);
    R(252, 266, 11, 10, '#EFA8BE'); outline(252, 266, 11, 10, '#C98CA3');
    R(252, 266, 11, 3, '#8A5A3B');
    R(263, 269, 3, 2, '#C98CA3'); R(263, 273, 3, 2, '#C98CA3'); R(265, 269, 2, 6, '#C98CA3');
    ellipse(240, 276, 9, 3, '#FFF9FB');
    circle(237, 274, 3, '#E8B26B'); circle(244, 275, 3, '#D99A4E');
    px(236, 273, '#8A5A3B'); px(245, 274, '#8A5A3B');
  }



  /* ---------- seasonal decor (manual theme picker) ---------- */
  function lantern(cx, topY, step) {
    var sway = (step % 6 < 3) ? 0 : 1;
    var x = cx + sway, y = topY + 8;
    line(cx, 0, x, y - 4, '#8A5A3B');
    R(x - 4, y - 4, 9, 3, '#E9C46A'); outline(x - 4, y - 4, 9, 3, '#B8860B');
    ellipse(x, y + 6, 11, 9, '#D6455B');
    ellipse(x, y + 6, 8, 9, '#E03131');
    ellipse(x, y + 6, 4, 9, '#F08C8C');
    R(x - 4, y + 14, 9, 3, '#E9C46A'); outline(x - 4, y + 14, 9, 3, '#B8860B');
    // gold character-ish strokes + tassel
    R(x - 1, y + 2, 3, 1, '#FFE9A8'); R(x, y + 4, 1, 5, '#FFE9A8');
    R(x - 2, y + 7, 5, 1, '#FFE9A8');
    line(x, y + 17, x, y + 24, '#E9C46A');
    R(x - 2, y + 24, 5, 6, '#D6455B');
    ctx.globalAlpha = isDark() ? 0.22 : 0.12;
    circle(x, y + 6, 17, '#FFDF9E');
    ctx.globalAlpha = 1;
  }
  function peachBlossom(cx, cy, r) {
    var cols = ['#F8CBA8', '#F2A7BC', '#E88CA0', '#FBDCE6'];
    for (var i = 0; i < 5; i++) {
      var a = (i / 5) * Math.PI * 2 - Math.PI / 2;
      circle(cx + Math.round(Math.cos(a) * r), cy + Math.round(Math.sin(a) * r),
        Math.max(2, r - 1), cols[i % cols.length]);
    }
    circle(cx, cy, 2, '#FFF3F7');
    px(cx, cy, '#E9C46A');
  }
  function peachBranch(x0, y0, dir, step) {
    var sway = (step % 8 < 4) ? 0 : 1;
    line(x0, y0, x0 + dir * 52, y0 + 16 + sway, '#6E4525', 3);
    line(x0 + dir * 20, y0 + 6, x0 + dir * 44, y0 - 6 + sway, '#6E4525', 2);
    line(x0 + dir * 34, y0 + 11, x0 + dir * 62, y0 + 22 + sway, '#6E4525', 2);
    [[8, 2, 4], [22, -4, 5], [36, 8, 4], [48, 16, 5], [58, 24, 4], [30, 16, 3]]
      .forEach(function (b) {
        peachBlossom(x0 + dir * b[0], y0 + b[1] + sway, b[2]);
      });
    // buds
    [[14, 8], [42, 2], [64, 18]].forEach(function (b) {
      circle(x0 + dir * b[0], y0 + b[1] + sway, 2, '#E88CA0');
    });
  }
  function couplet(x, y) {
    R(x, y, 13, 54, '#C92A42'); outline(x, y, 13, 54, '#8A1F30');
    R(x, y, 13, 3, '#E9C46A'); R(x, y + 51, 13, 3, '#E9C46A');
    // gold calligraphy-ish stroke clusters (decorative, not text)
    [8, 22, 36].forEach(function (dy, idx) {
      // asymmetric calligraphy-ish clusters (never a plain cross)
      R(x + 2, y + dy, 9, 2, '#FFE9A8');
      R(x + 3 + idx, y + dy + 2, 2, 7, '#FFE9A8');
      R(x + 3, y + dy + 5, 6, 2, '#FFE9A8');
      line(x + 8, y + dy + 3, x + 10, y + dy + 8, '#FFE9A8', 2);
      px(x + 10, y + dy - 2, '#FFE9A8');
    });
  }
  /* Owner-picked design 2 (13/12): tall, airy kumquat — visible
     branching trunk, sparse leaf clusters, shaded oranges along the
     branches, red patterned pot. */
  function drawKumquat(step) {
    var sway = (step % 6 < 3) ? 0 : 1;
    var dark = isDark();
    var bark = dark ? '#5A3A22' : '#7A4A28', barkHi = dark ? '#7A5636' : '#9C6B3F';
    var leafD = dark ? '#1F5C3A' : '#277A49', leaf = dark ? '#2E7D4F' : '#35965F';
    var leafL = dark ? '#3FA866' : '#57B877';
    contactShadow(17, 222, 16);
    // branching trunk, drawn back-to-front
    line(17, 202, 17, 112, bark, 3);
    line(16, 202, 16, 118, barkHi, 1);
    var branches = [
      [17, 188, 4, 176], [17, 182, 30, 168], [17, 170, 5, 156],
      [17, 162, 29, 148], [17, 150, 8, 136], [17, 142, 27, 128],
      [17, 130, 11, 118], [17, 122, 24, 110]
    ];
    branches.forEach(function (b) {
      line(b[0], b[1], b[2] + sway, b[3], bark, 2);
      line(b[0], b[1] - 1, b[2] + sway, b[3] - 1, barkHi, 1);
    });
    // sparse leaf clusters at branch ends + along the leader
    function cluster(cx, cy, r) {
      // small oval leaves fanned along the branch, not one flat blob
      [[-3,1],[0,-2],[3,1],[-2,-3],[2,-3],[0,2]].forEach(function (o, i) {
        ellipse(cx + o[0], cy + o[1], 3, 2, i % 3 === 0 ? leafL : (i % 2 ? leaf : leafD));
      });
      px(cx - 4, cy - 1, leafD); px(cx + 4, cy - 1, leaf);
    }
    [[7,174,5],[28,166,5],[8,154,5],[27,146,5],[10,134,4],[26,126,4],
     [12,116,4],[23,108,4],[17,104,4],[12,160,4],[23,178,4],[13,142,4]
    ].forEach(function (c) { cluster(c[0] + sway, c[1], c[2]); });
    // shaded oranges hanging along the branches (design 2)
    function orange(cx, cy) {
      circle(cx, cy, 3, dark ? '#C96A00' : '#E67700');
      circle(cx, cy, 2, '#F08C00');
      px(cx - 1, cy - 1, '#F59F00'); px(cx - 1, cy - 2, '#FFE8CC');
      px(cx + 2, cy + 2, '#D96C00');
      px(cx, cy - 3, leafD); px(cx + 1, cy - 3, leaf);
    }
    [[8,182],[25,176],[10,164],[24,156],[12,146],[23,138],[14,126],
     [21,118],[17,110],[7,192],[28,188],[15,172],[20,160]
    ].forEach(function (o) { orange(o[0] + sway, o[1]); });
    // red terracotta pot, flared rim + gold pattern band (design 2)
    R(3, 196, 28, 6, dark ? '#A63D57' : '#C92A42');
    outline(3, 196, 28, 6, '#8A1F30');
    R(3, 196, 28, 1, '#E88CA0'); R(4, 201, 26, 1, 'rgba(90,20,35,0.45)');
    for (var r = 0; r < 18; r++) {
      var pw = 26 - Math.floor(r * 0.55), x0 = 4 + Math.floor(r * 0.28);
      R(x0, 202 + r, pw, 1, r < 3 ? '#B02338' : (dark ? '#8A1F30' : '#A61E35'));
      R(x0, 202 + r, 3, 1, 'rgba(255,205,215,0.35)');
      R(x0 + pw - 4, 202 + r, 4, 1, 'rgba(70,12,25,0.45)');
    }
    // gold fret pattern + centre motif
    R(6, 205, 22, 1, '#E9C46A'); R(6, 210, 22, 1, '#E9C46A');
    for (var gx = 7; gx < 26; gx += 4) {
      R(gx, 206, 1, 4, '#E9C46A'); R(gx, 208, 3, 1, '#FFE9A8');
    }
    px(17, 212, '#FFE9A8'); R(15, 213, 5, 2, '#E9C46A'); px(17, 216, '#FFE9A8');
    R(9, 219, 16, 2, '#8A1F30');
  }
  /* Owner-picked design 2 (13/12): full conical pine, blue garland
     swags with red bows, gold bells, candy canes, snowflakes, gold
     star, red patterned pot with gifts at the base. */
  function drawPineTree(step) {
    var dark = isDark();
    var pineD = dark ? '#1F5C3A' : '#277A49', pine = dark ? '#2E7D4F' : '#2E8B57';
    var pineL = dark ? '#3FA866' : '#57B877';
    contactShadow(17, 222, 17);
    R(15, 192, 5, 12, '#6E4525'); R(15, 192, 2, 12, '#8A5A33');
    // layered conical foliage with scalloped tier edges + shading
    var tiers = [[114, 7], [130, 11], [148, 14], [166, 16], [184, 17]];
    tiers.forEach(function (tier, ti) {
      var top = tier[0], maxHalf = tier[1], rows = 20;
      for (var r = 0; r < rows; r++) {
        var half = Math.max(2, Math.round(maxHalf * (0.38 + 0.62 * r / (rows - 1))));
        var y = top + r;
        R(17 - half, y, half * 2 + 1, 1, r % 6 === 5 ? pineD : pine);
        R(17 - half, y, Math.max(1, Math.floor(half / 2)), 1, pineL); // lit left
        R(17 + half - 2, y, 3, 1, pineD);                              // shaded right
      }
      // scalloped skirt at the tier base
      for (var sx = 17 - maxHalf; sx <= 17 + maxHalf; sx += 4) {
        ellipse(sx, top + rows - 1, 3, 2, ti % 2 ? pine : pineD);
        px(sx - 1, top + rows - 2, pineL);
      }
    });
    // needle sparkle
    var rand = seedRand('pine2');
    for (var i = 0; i < 26; i++) {
      var ny = 118 + Math.floor(rand() * 78);
      var spread = 3 + (ny - 112) / 6;
      px(17 + Math.floor((rand() * 2 - 1) * spread), ny,
        rand() > 0.5 ? pineL : pineD);
    }
    // blue garland swags (design 2)
    [[126, 5], [148, 8], [170, 11], [190, 13]].forEach(function (g) {
      for (var gx = -g[1]; gx <= g[1]; gx++) {
        var gy = g[0] + Math.round(8 * (1 - (gx / g[1]) * (gx / g[1])));
        R(17 + gx, gy, 1, 3, '#2F5E9E');
        R(17 + gx, gy, 1, 1, '#7FB2E5');
        px(17 + gx, gy + 2, '#1F4470');
      }
    });
    function bow(cx, cy) {
      ellipse(cx - 2, cy, 2, 2, '#D6455B'); ellipse(cx + 2, cy, 2, 2, '#D6455B');
      px(cx - 3, cy - 1, '#F2A7BC'); px(cx + 3, cy - 1, '#F2A7BC');
      circle(cx, cy, 1, '#A61E35'); px(cx, cy, '#FFE9A8');
      line(cx - 1, cy + 2, cx - 2, cy + 5, '#C92A42', 1);
      line(cx + 1, cy + 2, cx + 2, cy + 5, '#C92A42', 1);
    }
    bow(17, 134); bow(17, 156); bow(17, 178); bow(7, 196); bow(27, 196);
    function bell(cx, cy) {
      R(cx - 1, cy - 4, 3, 1, '#8A5A00'); px(cx, cy - 5, '#B8860B');
      ellipse(cx, cy, 3, 3, '#B8860B');
      ellipse(cx, cy - 1, 3, 3, '#E9C46A');
      ellipse(cx - 1, cy - 2, 2, 2, '#F5C86B');
      R(cx - 3, cy + 2, 7, 2, '#D9A441');
      outline(cx - 3, cy + 2, 7, 2, '#8A5A00');
      px(cx - 2, cy - 2, '#FFF3D6'); circle(cx, cy + 5, 1, '#8A5A00');
    }
    bell(10, 140); bell(11, 162); bell(12, 184);
    function cane(cx, cy) {
      // hooked candy cane, red/white stripes
      line(cx, cy, cx, cy + 10, '#FFF9F0', 2);
      line(cx, cy, cx + 3, cy - 2, '#FFF9F0', 2);
      line(cx + 3, cy - 2, cx + 4, cy + 1, '#FFF9F0', 2);
      [1, 4, 7, 10].forEach(function (dy) { R(cx, cy + dy, 2, 1, '#D6455B'); });
      px(cx + 2, cy - 2, '#D6455B'); px(cx + 4, cy, '#D6455B');
    }
    cane(24, 138); cane(26, 160); cane(24, 182);
    // snowflakes
    [[17, 142], [8, 172], [27, 150], [17, 186], [29, 178]].forEach(function (f) {
      px(f[0], f[1], '#FFFFFF'); px(f[0] - 2, f[1], '#DFF4FD');
      px(f[0] + 2, f[1], '#DFF4FD'); px(f[0], f[1] - 2, '#DFF4FD');
      px(f[0], f[1] + 2, '#DFF4FD'); px(f[0] - 1, f[1] - 1, '#B7D4EE');
      px(f[0] + 1, f[1] + 1, '#B7D4EE');
    });
    // twinkling warm lights
    var lrand = seedRand('pine-lights');
    for (var li = 0; li < 12; li++) {
      var ly = 122 + Math.floor(lrand() * 72);
      var lspread = 3 + (ly - 112) / 6;
      ctx.globalAlpha = ((step + li) % 4 < 2) ? 1 : 0.4;
      px(17 + Math.floor((lrand() * 2 - 1) * lspread), ly, '#FFE9A8');
    }
    ctx.globalAlpha = 1;
    // gold star with sparkle (design 2)
    // five-point gold star
    px(17, 101, '#E9C46A'); R(16, 102, 3, 3, '#F5C86B');
    R(12, 105, 11, 2, '#E9C46A'); R(13, 107, 9, 2, '#F5C86B');
    line(14, 109, 12, 113, '#E9C46A', 2); line(20, 109, 22, 113, '#E9C46A', 2);
    px(17, 104, '#FFF3D6'); px(15, 106, '#FFF3D6');
    px(10, 101, '#E9C46A'); px(24, 101, '#E9C46A');
    // red patterned pot (design 2)
    R(4, 200, 26, 5, dark ? '#A63D57' : '#C92A42');
    outline(4, 200, 26, 5, '#8A1F30');
    R(4, 200, 26, 1, '#E88CA0'); R(5, 204, 24, 1, 'rgba(90,20,35,0.45)');
    for (var pr = 0; pr < 15; pr++) {
      var ppw = 24 - Math.floor(pr * 0.5), px0 = 5 + Math.floor(pr * 0.25);
      R(px0, 205 + pr, ppw, 1, pr < 3 ? '#B02338' : (dark ? '#8A1F30' : '#A61E35'));
      R(px0, 205 + pr, 3, 1, 'rgba(255,205,215,0.35)');
      R(px0 + ppw - 4, 205 + pr, 4, 1, 'rgba(70,12,25,0.45)');
    }
    R(7, 208, 20, 1, '#E9C46A'); R(7, 213, 20, 1, '#E9C46A');
    for (var fx = 8; fx < 26; fx += 4) {
      R(fx, 209, 1, 4, '#E9C46A'); R(fx, 211, 3, 1, '#FFE9A8');
    }
    px(17, 214, '#FFE9A8'); R(15, 215, 5, 2, '#E9C46A');
    R(10, 219, 14, 2, '#8A1F30');
    // little gifts tucked at the pot base
    R(1, 209, 7, 10, '#4E7AB1'); outline(1, 209, 7, 10, '#2F4E73');
    R(4, 209, 1, 10, '#FFE9A8'); R(1, 212, 7, 1, '#FFE9A8');
    bow(4, 207);
    R(27, 199, 7, 9, '#E9C46A'); outline(27, 199, 7, 9, '#B8860B');
    R(30, 199, 1, 9, '#D6455B'); R(27, 202, 7, 1, '#D6455B');
    bow(30, 197);
  }
  function pumpkin(cx, cy, r) {
    ellipse(cx, cy, r, Math.round(r * 0.82), '#F08C00');
    ellipse(cx, cy, Math.round(r * 0.62), Math.round(r * 0.8), '#E67700');
    ellipse(cx, cy, Math.round(r * 0.3), Math.round(r * 0.78), '#F59F00');
    R(cx - 2, cy - r - 3, 4, 5, '#2E7D4F');
    // carved grin
    var ey = cy - Math.round(r * 0.25);
    R(cx - Math.round(r * 0.55), ey, 4, 3, '#5C2E00');
    R(cx + Math.round(r * 0.35), ey, 4, 3, '#5C2E00');
    for (var i = -2; i <= 2; i++) {
      R(cx + i * Math.round(r * 0.28) - 1,
        cy + Math.round(r * 0.3) - Math.abs(i), 3, 3, '#5C2E00');
    }
    ctx.globalAlpha = isDark() ? 0.3 : 0.12;
    circle(cx, cy, r + 5, '#FFDF9E');
    ctx.globalAlpha = 1;
  }
  function bat(cx, cy, step, phase) {
    var flap = ((step + phase) % 4 < 2) ? 0 : 3;
    ellipse(cx, cy, 3, 3, '#2B2135');
    line(cx - 2, cy, cx - 10, cy - 4 + flap, '#2B2135', 2);
    line(cx - 10, cy - 4 + flap, cx - 13, cy + 1 + flap, '#2B2135', 2);
    line(cx + 2, cy, cx + 10, cy - 4 + flap, '#2B2135', 2);
    line(cx + 10, cy - 4 + flap, cx + 13, cy + 1 + flap, '#2B2135', 2);
    px(cx - 1, cy - 1, '#F08C00'); px(cx + 1, cy - 1, '#F08C00');
  }
  function drawSeasonBack(P, step, now) {
    if (data.season === 'tet') {
      peachBranch(-2, 30, 1, step);
      peachBranch(482, 26, -1, step);
      lantern(128, 4, step);
      lantern(408, 2, step + 3);
      couplet(114, 222);
      couplet(322, 222);
      // red envelopes + gold coins on the coffee table edge
      R(196, 268, 12, 7, '#C92A42'); outline(196, 268, 12, 7, '#8A1F30');
      px(202, 271, '#FFE9A8');
      circle(292, 274, 3, '#E9C46A'); circle(299, 276, 3, '#F5C86B');
      px(292, 274, '#B8860B'); px(299, 276, '#B8860B');
    } else if (data.season === 'christmas') {
      // garland lights along the bunting line
      var cols = ['#D6455B', '#E9C46A', '#2E7D6B', '#4E7AB1', '#F2A7BC'];
      for (var i = 0; i <= 16; i++) {
        var t = i / 16;
        var gx = Math.round(118 + t * 214);
        var gy = Math.round(6 + Math.sin(t * Math.PI) * 10) + 10;
        ctx.globalAlpha = ((step + i) % 4 < 2) ? 1 : 0.4;
        circle(gx, gy, 2, cols[i % cols.length]);
        ctx.globalAlpha = 0.25;
        circle(gx, gy, 4, cols[i % cols.length]);
      }
      ctx.globalAlpha = 1;
      // wreath on the window
      var wx = 433, wy = 52;
      circle(wx, wy, 13, '#2E7D4F');
      circle(wx, wy, 8, skyColors(P)[0]); // hole shows the real sky
      var rand = seedRand('wreath');
      for (var k = 0; k < 10; k++) {
        var a = rand() * Math.PI * 2;
        circle(wx + Math.round(Math.cos(a) * 11), wy + Math.round(Math.sin(a) * 11),
          2, k % 2 ? '#D6455B' : '#E9C46A');
      }
      R(wx - 4, wy + 11, 8, 4, '#D6455B');
      px(wx, wy + 13, '#FFE9A8');
      // stockings on the desk front
      [386, 404, 422].forEach(function (sx, idx) {
        var col = ['#D6455B', '#2E7D6B', '#E9C46A'][idx];
        R(sx, 208, 9, 4, '#FFF9F0');
        R(sx + 1, 212, 7, 11, col);
        R(sx + 1, 220, 11, 5, col);
        outline(sx + 1, 212, 7, 13, 'rgba(70,35,45,0.35)');
      });
      // gift boxes by the sofa
      R(118, 272, 20, 16, '#2E7D6B'); outline(118, 272, 20, 16, '#1F5C3A');
      R(126, 272, 4, 16, '#FFE9A8'); R(118, 278, 20, 3, '#FFE9A8');
      R(124, 258, 14, 12, '#D6455B'); outline(124, 258, 14, 12, '#8A1F30');
      R(129, 258, 3, 12, '#FFF9F0');
    } else if (data.season === 'halloween') {
      // cobweb top-left corner
      var web = isDark() ? 'rgba(230,225,245,0.8)' : 'rgba(120,110,140,0.7)';
      [[44, 4], [34, 22], [16, 36], [2, 44]].forEach(function (pt) {
        line(2, 2, pt[0], pt[1], web);
      });
      [12, 24, 36].forEach(function (r) {
        line(2 + r, 4, 2 + Math.round(r * 0.72), 2 + Math.round(r * 0.72), web);
        line(2 + Math.round(r * 0.72), 2 + Math.round(r * 0.72), 4, 2 + r, web);
      });
      circle(30, 34, 3, '#2B2135');
      line(30, 24, 30, 31, web);
      bat(150 + ((step * 2) % 24), 30, step, 0);
      bat(330 - ((step * 2) % 20), 24, step, 2);
      bat(366, 130 + (step % 4 < 2 ? 0 : 2), step, 1);
      // little ghost by the window
      var gy2 = 84 + (step % 6 < 3 ? 0 : -2);
      ellipse(416, gy2, 9, 8, 'rgba(255,255,255,0.92)');
      R(407, gy2, 19, 12, 'rgba(255,255,255,0.92)');
      [409, 415, 421].forEach(function (fx) { px(fx, gy2 + 13, 'rgba(255,255,255,0.92)'); });
      px(412, gy2 - 1, '#2B2135'); px(419, gy2 - 1, '#2B2135');
      ellipse(416, gy2 + 4, 2, 3, '#2B2135');
      // pumpkins: floor by the plant + one on the desk
      pumpkin(52, 262, 15);
      pumpkin(80, 272, 10);
      pumpkin(462, 190, 9);
    }
  }
  /* Falling foreground particles: Tet peach-blossom petals, Christmas
     snow, Halloween drifting leaves. Deterministic per particle so
     frames are stable; positions advance with `now`. */
  function drawSeasonFall(step, now) {
    var kind = data.season;
    if (kind !== 'tet' && kind !== 'christmas' && kind !== 'halloween') return;
    var count = kind === 'tet' ? 30 : kind === 'christmas' ? 42 : 14;
    var rand = seedRand('fall-' + kind);
    for (var i = 0; i < count; i++) {
      var seedX = rand(), seedY = rand(), seedS = rand();
      var speed = kind === 'christmas' ? 0.011 : 0.017;
      var y = ((seedY * 320 + now * speed * (0.55 + seedS)) % 320) - 10;
      var x = seedX * 480 + Math.sin(now / 700 + i * 1.7) * (kind === 'tet' ? 9 : 5);
      if (kind === 'tet') {
        var cols = ['#FBDCE6', '#F2A7BC', '#F8CBA8', '#E88CA0'];
        ctx.globalAlpha = 0.75 + seedS * 0.25;
        var flip = ((step + i) % 4 < 2);
        if (flip) { R(x, y, 4, 2, cols[i % 4]); px(x + 1, y + 2, cols[i % 4]); }
        else { R(x, y, 2, 4, cols[i % 4]); px(x + 2, y + 1, cols[i % 4]); }
      } else if (kind === 'christmas') {
        ctx.globalAlpha = 0.55 + seedS * 0.45;
        R(x, y, seedS > 0.6 ? 3 : 2, seedS > 0.6 ? 3 : 2, '#FFFFFF');
      } else {
        ctx.globalAlpha = 0.8;
        R(x, y, 4, 2, i % 2 ? '#F08C00' : '#7048E8');
        px(x + 2, y + 2, i % 2 ? '#E67700' : '#5F3DC4');
      }
    }
    ctx.globalAlpha = 1;
  }

  /* ---------- achievement decorations (badges, wellness.js) ----------
     Each unlocked badge places ONE pixel item in the room. Ids arrive
     via setData({decorations:[...]}); unknown ids are ignored so an
     older room build never breaks on a newer badge. */
  function hasItem(id) {
    return Array.isArray(data.decorations) && data.decorations.indexOf(id) >= 0;
  }
  function glowOn(id) {
    var g = data.decorState && data.decorState.glow;
    if (g && typeof g[id] === 'boolean') return g[id];
    return id === 'fairy-lights' || id === 'pink-lamp-shade';
  }
  /* Growth stage 0..3 from distinct watering days (main/wellness). */
  function plantStage(id) {
    var pl = data.decorState && data.decorState.plants &&
      data.decorState.plants[id];
    return Math.min(3, Math.max(0, (pl && pl.growth) || 0));
  }
  function drawWaterFx(now) {
    if (!waterFx) return;
    var age = now - waterFx.start, rect = DECOR_RECTS[waterFx.id];
    if (!rect || age > 1300) { waterFx = null; return; }
    var cx = rect[0] + rect[2] / 2;
    for (var i = 0; i < 7; i++) {
      var t = ((age / 1300) + i / 7) % 1;
      var dx = ((i * 37) % 17) - 8;
      ctx.globalAlpha = 1 - t;
      R(cx + dx, rect[1] - 6 + t * (rect[3] * 0.55), 2, 3, '#7FB8E8');
    }
    ctx.globalAlpha = 1;
  }
  /* Known room rect per badge decor (mirrors the draw code below), so
     a NEW badge click can pulse exactly where its item sits. */
  var DECOR_RECTS = {
    'sprout': [108, 228, 22, 26], 'star-rug': [134, 272, 186, 24],
    'monstera': [310, 236, 38, 58], 'window-garland': [388, 20, 92, 92],
    'wall-art': [364, 116, 28, 34], 'book-stack': [428, 256, 40, 36],
    'trophy': [196, 250, 24, 24], 'cat-toy': [320, 278, 28, 18],
    'star-cushion': [144, 240, 32, 32], 'pink-lamp-shade': [325, 146, 42, 34],
    'hanging-plant': [1, 12, 20, 34], 'fairy-lights': [116, 28, 220, 16],
    'sun-catcher': [420, 68, 27, 28]
  };
  function drawHighlightRing(now) {
    if (!decorHighlight) return;
    var age = now - decorHighlight.start;
    var rect = DECOR_RECTS[decorHighlight.id];
    if (!rect || age > 2800) { decorHighlight = null; return; }
    var pulse = Math.floor(age / 280) % 2; // stepped outline breathing
    var pad = 3 + pulse * 2;
    ctx.globalAlpha = age > 2200 ? Math.max(0, (2800 - age) / 600) : 1;
    outline(rect[0] - pad, rect[1] - pad, rect[2] + pad * 2, rect[3] + pad * 2, '#E03131');
    outline(rect[0] - pad - 1, rect[1] - pad - 1,
      rect[2] + (pad + 1) * 2, rect[3] + (pad + 1) * 2, '#FFFFFF');
    ctx.globalAlpha = 1;
  }
  function drawUnlockedWall(P, step) {
    if (hasItem('fairy-lights')) {
      var cols = ['#F3C6D3', '#F5E2AC', '#A8DFCF', '#CEB5D4', '#B7D4EE'];
      for (var x = 118; x <= 330; x += 4) {
        var t = (x - 118) / 212;
        var y = Math.round(34 + Math.sin(t * Math.PI * 3) * 3);
        px(x, y, isDark() ? '#8A7BA8' : '#C98CA3');
        if ((x - 118) % 16 === 0) {
          var lit = glowOn('fairy-lights');
          var tw = lit && ((step + x) % 4 < 2);
          circle(x, y + 3, tw ? 2 : 1,
            lit ? cols[((x - 118) / 16) % cols.length] : '#B9A8B4');
          if (lit && tw) { ctx.globalAlpha = isDark() ? 0.3 : 0.18; circle(x, y + 3, 4, '#FFE9BE'); ctx.globalAlpha = 1; }
        }
      }
    }
    if (hasItem('window-garland')) {
      var gcols = ['#E88CA0', '#F5C86B', '#A8DFCF', '#CEB5D4'];
      var garlandLit = glowOn('window-garland');
      for (var gx = 392; gx <= 474; gx += 6) {
        var gy = 24 + Math.round(Math.sin((gx - 392) / 82 * Math.PI) * 5);
        if (garlandLit && (step + gx) % 4 < 2) {
          ctx.globalAlpha = 0.28; circle(gx, gy, 4, '#FFE9BE'); ctx.globalAlpha = 1;
        }
        circle(gx, gy, 2, gcols[((gx - 392) / 6) % gcols.length]);
        px(gx, gy + 3, '#63996B');
      }
      [390, 476].forEach(function (sx) {
        for (var sy = 28; sy <= 104; sy += 8) {
          if (garlandLit && (step + sy) % 4 < 2) {
            ctx.globalAlpha = 0.28; circle(sx, sy, 4, '#FFE9BE'); ctx.globalAlpha = 1;
          }
          circle(sx, sy, 2, gcols[(sy / 8) % gcols.length]);
        }
      });
    }
    if (hasItem('sun-catcher')) {
      var rainbow = ['#E88CA0', '#F5C86B', '#A8DFCF', '#B7D4EE', '#CEB5D4'];
      line(433, 70, 433, 80, P.woodDark);
      rainbow.forEach(function (c, i) {
        for (var a = 0; a <= 12; a++) {
          var ang = Math.PI * a / 12;
          px(433 + Math.round(Math.cos(ang) * (11 - i * 2)),
             92 - Math.round(Math.sin(ang) * (11 - i * 2)), c);
        }
      });
      R(421, 92, 25, 2, '#FFF3E2');
      if (glowOn('sun-catcher')) {
        ctx.globalAlpha = 0.22; circle(433, 90, 15, '#FFE9BE'); ctx.globalAlpha = 1;
        if (step % 4 < 2) { star4(420, 82, '#F5C86B'); star4(447, 86, '#F3C6D3'); }
        else { star4(446, 78, '#A8DFCF'); star4(422, 94, '#B7D4EE'); }
      }
    }
    if (hasItem('wall-art')) {
      var x = 366, y = 118;
      R(x, y, 24, 30, P.woodDark); R(x + 2, y + 2, 20, 26, '#FFF9F0');
      if (wallArtImg && wallArtImg.complete && wallArtImg.naturalWidth) {
        // owner's own photo, centre-cropped into the frame
        var iw = wallArtImg.naturalWidth, ih = wallArtImg.naturalHeight;
        var scale = Math.max(20 / iw, 26 / ih);
        var sw = 20 / scale, sh = 26 / scale;
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(wallArtImg, (iw - sw) / 2, (ih - sh) / 2, sw, sh,
          (x + 2) * SS, (y + 2) * SS, 20 * SS, 26 * SS);
        ctx.imageSmoothingEnabled = true;
      } else {
      circle(x + 16, y + 9, 3, '#F5C86B');
      for (var hx = 0; hx < 20; hx++) {
        var hh = 5 + Math.round(Math.abs(Math.sin(hx / 4.5)) * 6);
        R(x + 2 + hx, y + 28 - hh, 1, hh, hx % 2 ? '#7FAE86' : '#9CC49A');
      }
      px(x + 6, y + 8, '#E88CA0'); R(x + 5, y + 9, 3, 3, '#E88CA0');
      }
    }
    if (hasItem('hanging-plant')) {
      line(10, 0, 6, 18, P.woodDark); line(10, 0, 14, 18, P.woodDark);
      R(3, 18, 15, 4, '#CEB5D4'); outline(3, 18, 15, 4, '#A98BC0');
      for (var r = 0; r < 8; r++) R(4 + Math.floor(r / 4), 22 + r, 13 - Math.floor(r / 2), 1, '#B79CC4');
      var sway = (step % 6 < 3) ? 0 : 1;
      var hStage = plantStage('hanging-plant');
      [[4, 34], [8, 40], [13, 36], [16, 31]].forEach(function (v, i) {
        var vy = v[1] + hStage * 3;
        line(10, 20, v[0] + sway, vy, '#63996B');
        ellipse(v[0] + sway, vy + 2, 3, 2, i % 2 ? '#7FB27E' : '#8FC48E');
        if (hStage >= 2) ellipse(v[0] + sway, Math.round((20 + vy) / 2), 2, 2, '#8FC48E');
      });
      ellipse(10, 15 - hStage, 6 + hStage, 4, '#7FB27E'); ellipse(6, 17, 4, 3, '#63996B');
      if (hStage >= 1) ellipse(14, 14 - hStage, 4, 3, '#8FC48E');
      if (hStage >= 3) { px(7, 10, '#F3C6D3'); px(13, 9, '#F5C86B'); }
    }
  }
  function drawUnlockedFloor(P, step) {
    if (hasItem('star-rug')) {
      var rugCx = 240 + SOFA_DX;
      [[-84, 280], [-48, 290], [-12, 278], [28, 291], [64, 280], [92, 288]].forEach(function (pos) {
        star4(rugCx + pos[0], pos[1], isDark() ? '#F5E2AC' : '#FFF3F7');
      });
    }
    if (hasItem('sprout')) {
      ellipse(118, 252, 9, 2, 'rgba(90,45,30,0.25)');
      R(112, 242, 13, 4, '#CE7E90'); outline(112, 242, 13, 4, '#9E5568');
      R(114, 246, 9, 6, '#B56576');
      var sway2 = (step % 6 < 3) ? 0 : 1;
      var sStage = plantStage('sprout');
      var topY = 234 - sStage * 4;
      line(118, 242, 118 + sway2, topY, '#4E7A52', 2);
      ellipse(114 + sway2, topY - 1, 4 + sStage, 2, '#7FB27E');
      ellipse(122 + sway2, topY - 3, 4 + sStage, 2, '#8FC48E');
      if (sStage >= 1) ellipse(113 + sway2, topY + 5, 3, 2, '#63996B');
      if (sStage >= 2) ellipse(123 + sway2, topY + 4, 3, 2, '#7FB27E');
      if (sStage >= 3) { circle(118 + sway2, topY - 6, 3, '#F3C6D3'); px(118 + sway2, topY - 6, '#F5C86B'); }
    }
    if (hasItem('monstera')) {
      ellipse(329, 292, 17, 3, 'rgba(90,45,30,0.28)');
      R(318, 272, 23, 5, '#8B7BC0'); outline(318, 272, 23, 5, '#6C5B9E');
      for (var r2 = 0; r2 < 15; r2++) R(319 + Math.floor(r2 / 5), 277 + r2, 21 - Math.floor(r2 / 3), 1, '#7E6BB0');
      var sway3 = (step % 8 < 4) ? 0 : 1;
      var mStage = plantStage('monstera');
      var leaves = [[317, 252], [325, 242], [335, 246], [341, 258], [329, 256]];
      if (mStage >= 1) leaves.push([320, 240]);
      if (mStage >= 2) leaves.push([338, 238]);
      if (mStage >= 3) leaves.push([329, 232]);
      leaves.forEach(function (leaf, i) {
        var ly = leaf[1] - mStage;
        line(329, 274, leaf[0] + sway3, ly + 6, '#4E7A52');
        ellipse(leaf[0] + sway3, ly, 7 + mStage, 5, i % 2 ? '#63996B' : '#5B8A5E');
        px(leaf[0] - 3 + sway3, ly, '#F9E3EC'); px(leaf[0] + 3 + sway3, ly - 2, '#F9E3EC');
      });
    }
    if (hasItem('pink-lamp-shade')) {
      var cx = 346;
      var lampLit = glowOn('pink-lamp-shade');
      if (lampLit) {
        ctx.globalAlpha = isDark() ? 0.3 : 0.16;
        circle(cx, 164, 30, '#FFD9E4'); ctx.globalAlpha = 1;
      }
      for (var r3 = 0; r3 < 24; r3++) {
        var half = 9 + Math.floor(r3 * 0.42);
        R(cx - half, 150 + r3, half * 2, 1,
          lampLit
            ? (r3 < 3 ? '#FBDCE6' : (r3 % 6 === 5 ? '#E88CA0' : '#F3C6D3'))
            : (r3 < 3 ? '#E3D5DA' : (r3 % 6 === 5 ? '#B79CA6' : '#CDB9C2')));
      }
      R(cx - 19, 173, 38, 2, lampLit ? '#C65D7B' : '#9E7E8A');
      circle(cx, 177, 3, lampLit ? '#F3C6D3' : '#CDB9C2');
    }
    if (hasItem('book-stack')) {
      ellipse(448, 290, 24, 3, 'rgba(90,45,30,0.25)');
      R(430, 282, 36, 8, '#8B7BC0'); outline(430, 282, 36, 8, '#5A4A86');
      R(433, 274, 31, 8, '#EFA8BE'); outline(433, 274, 31, 8, 'rgba(70,35,45,0.4)');
      R(436, 267, 26, 7, '#A8DFCF'); outline(436, 267, 26, 7, 'rgba(70,35,45,0.4)');
      R(440, 261, 20, 6, '#F5E2AC'); outline(440, 261, 20, 6, 'rgba(70,35,45,0.4)');
      px(450, 258, '#C65D7B'); R(449, 259, 3, 2, '#C65D7B');
    }
    if (hasItem('cat-toy')) {
      var playing = catMode && catMode.kind === 'play';
      var bounce = playing ? -Math.abs((step % 4) - 1) : ((step % 8 < 4) ? 0 : -1);
      var roll = playing ? ((step % 6 < 3) ? 3 : -2) : 0;
      circle(328 + roll, 286 + bounce, 6, '#E88CA0');
      line(323 + roll, 283 + bounce, 333 + roll, 289 + bounce, '#C65D7B');
      line(333 + roll, 283 + bounce, 323 + roll, 289 + bounce, '#C65D7B');
      line(334 + roll, 290, 344, 293, '#C65D7B'); px(345, 293, '#E88CA0');
    }
    if (hasItem('star-cushion')) {
      var scx = 176 + SOFA_DX, scy = 256;
      [[0, -13], [4, -5], [12, -4], [6, 2], [9, 11], [0, 6], [-9, 11], [-6, 2], [-12, -4], [-4, -5]]
        .forEach(function (pt) { circle(scx + pt[0], scy + pt[1], 4, '#F5C86B'); });
      circle(scx, scy, 8, '#F7E7C8');
      px(scx - 2, scy - 1, '#8A5A3B'); px(scx + 2, scy - 1, '#8A5A3B');
      R(scx - 2, scy + 2, 5, 1, '#C65D7B');
    }
    if (hasItem('trophy')) {
      var tx = 208, ty = 254;
      R(tx - 6, ty, 13, 3, '#F5C86B'); outline(tx - 6, ty, 13, 3, '#D9A441');
      for (var r4 = 0; r4 < 7; r4++) R(tx - 5 + Math.floor(r4 / 3), ty + 3 + r4, 11 - Math.floor(r4 / 2), 1, '#E9C46A');
      circle(tx - 8, ty + 3, 3, '#E9C46A'); circle(tx + 8, ty + 3, 3, '#E9C46A');
      R(tx - 1, ty + 10, 3, 4, '#D9A441');
      R(tx - 5, ty + 14, 11, 3, '#8A6D4B');
      star4(tx, ty + 5, '#FFF3F7');
    }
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
    drawUnlockedWall(P, step);
    drawPlant(P, step);
    drawVinylShelf(P, step, now);
    drawLamp(P, step);
    drawDesk(P, now, date, step);
    drawSeasonBack(P, step, now);
    // sofa + coffee table (incl. cat) shifted left as one group;
    // neither has a hit zone, so zone geometry is unaffected
    ctx.save();
    ctx.translate(SOFA_DX * SS, 0);
    drawSofa(P, step, now);
    drawTable(P, step);
    ctx.restore();
    drawSeasonFall(step, now);
    drawUnlockedFloor(P, step);
    drawVisitingCat(step, now);
    drawWaterFx(now);
    drawHighlightRing(now);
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
        .find(function (f) { return /\.pdf$/i.test(f.name) || f.type === 'application/pdf'; });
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
      if (d.season) data.season = d.season;
      if (Array.isArray(d.decorations)) data.decorations = d.decorations;
      if ('decorState' in d) {
        data.decorState = d.decorState || null;
        var src = data.decorState && data.decorState.wallArt;
        if (src !== wallArtSrc) {
          wallArtSrc = src || null; wallArtImg = null;
          if (src && typeof Image !== 'undefined') {
            wallArtImg = new Image();
            wallArtImg.onload = function () { if (ctx) drawScene(performance.now(), new Date()); };
            wallArtImg.src = src;
          }
        }
      }
      if ('weather' in d) data.weather = d.weather || null;
      buildZones();
      if (ctx) drawScene(performance.now(), new Date());
    },
    setVisible: function (v) {
      visible = !!v;
      if (visible) { fitCanvas(); lastDraw = 0; }
    },
    refresh: function () { if (ctx) drawScene(performance.now(), new Date()); },
    /* Pulse an outline round one badge decoration for ~2.8s. */
    highlightDecor: function (id) {
      if (!DECOR_RECTS[id]) return false;
      decorHighlight = { id: id, start: performance.now() };
      if (ctx) drawScene(performance.now(), new Date());
      return true;
    },
    setSeason: function (season) {
      data.season = season || 'default';
      if (ctx) drawScene(performance.now(), new Date());
    },
    getSeason: function () { return data.season; },
    /* demo / screenshot hook: draw one frame into a real canvas ctx
       sized W*SS x H*SS (see tools/render-pixel-demo.js) */
    _draw: function (c, opts) {
      var prevCtx = ctx, prevData = data, prevHover = hover;
      ctx = c;
      if (opts && opts.data) data = opts.data;
      if (opts && opts.season) data.season = opts.season;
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
