/* MacNotes — paper templates + decorative patterns (renderer/paper.js).
   window.Paper.draw(ctx, w, h, paper) paints the page background:
   paper = {template:'grid'|'line'|'dot'|'blank', pattern:<id>|null}.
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

  function normalize(paper) {
    paper = paper || {};
    var t = TEMPLATES.some(function (x) { return x.id === paper.template; }) ? paper.template : 'grid';
    var p = paper.pattern || null;
    if (!PATTERNS.some(function (x) { return x.id === p; })) p = null;
    return { template: t, pattern: p };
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
    ctx.fillStyle = '#fffdfb';
    ctx.fillRect(0, 0, w, h);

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

  window.Paper = { TEMPLATES: TEMPLATES, PATTERNS: PATTERNS, normalize: normalize, draw: draw };
})();
