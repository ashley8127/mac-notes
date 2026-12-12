#!/usr/bin/env node
/* Render ink + reading demo screenshots with headless Electron: the
 * real renderer/styles.css, renderer/draw.js (calligraphy strokes are
 * baked by the real engine maths) and renderer/ink-reading.js (the
 * sticker cut-out is produced by the real background removal).
 * Usage: node tools/render-ink-reading-demo.js [outDir]
 * Writes docs/shots/calligraphy.png, sticker-library.png and
 * reading-mode.png. Electron is taken from $ELECTRON_PATH, this
 * repo's node_modules, or the main checkout's (~/workspace/mac-notes). */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync, spawnSync } = require('child_process');

const repo = path.join(__dirname, '..');
const outDir = path.resolve(process.argv[2] || path.join(repo, 'docs', 'shots'));
fs.mkdirSync(outDir, { recursive: true });

function findElectron() {
  const candidates = [
    process.env.ELECTRON_PATH,
    path.join(repo, 'node_modules', 'electron', 'dist', 'electron'),
    path.join(repo, 'node_modules', 'electron', 'dist', 'Electron.app', 'Contents', 'MacOS', 'Electron'),
    path.join(os.homedir(), 'workspace', 'mac-notes', 'node_modules', 'electron', 'dist', 'electron'),
    path.join(os.homedir(), 'workspace', 'mac-notes', 'node_modules', 'electron', 'dist',
      'Electron.app', 'Contents', 'MacOS', 'Electron'),
  ].filter(Boolean);
  return candidates.find((c) => fs.existsSync(c)) || null;
}
const electron = findElectron();
if (!electron) {
  console.error('No Electron binary found (set ELECTRON_PATH or install deps in ~/workspace/mac-notes).');
  process.exit(1);
}

const W = 1280, H = 900;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ink-demo-'));
const page = `<!doctype html>
<html lang="en" data-theme="light"><head><meta charset="utf-8">
<link rel="stylesheet" href="${path.join(repo, 'renderer', 'styles.css')}">
<style>
  body{overflow:hidden}
  .demo-sheet{width:820px;height:640px;margin:4px auto;background:#FFFDFB;border-radius:10px;
    box-shadow:var(--shadow);position:relative;overflow:hidden}
  .demo-label{position:absolute;left:36px;font-size:12.5px;font-weight:800;color:var(--muted);
    letter-spacing:.04em;text-transform:uppercase}
  #demo-canvas{position:absolute;inset:0}
  .demo-note{position:absolute;right:30px;bottom:16px;font-size:13px;font-weight:700;color:var(--accent-strong)}
</style></head><body>
<div id="demo-notebook">
  <header class="nb-header">
    <button class="pill-btn">&larr; Library</button>
    <div class="titles"><h1>Calligraphy practice</h1><span class="muted">Page 1 / 6</span></div>
    <button class="pill-btn">&#8249; Prev</button>
    <button class="pill-btn">Next &#8250;</button>
    <button class="pill-btn">&#9638; Overview</button>
    <button class="pill-btn">&#128214; Read</button>
    <button class="pill-btn solid">Export PDF</button>
  </header>
  <div class="toolbar">
    <div class="tool-group">
      <button class="tool-btn">&#9998;&#65038;<span>Pen</span></button>
      <button class="tool-btn">&#9999;&#65038;<span>Pencil</span></button>
      <button class="tool-btn">&#128395;&#65038;<span>Ink</span></button>
      <button class="tool-btn active">&#128396;&#65038;<span>Calligraphy</span></button>
      <button class="tool-btn">&#128421;&#65038;<span>Highlight</span></button>
      <button class="tool-btn">&#129533;<span>Eraser</span></button>
    </div>
    <div class="tool-group nib-group">
      <label class="size-label">Nib</label>
      <select id="demo-nib"><option>Flat nib</option></select>
      <span class="nib-hint">slow = deep &middot; fast = light</span>
    </div>
    <div class="tool-group" id="demo-swatches"></div>
  </div>
  <div class="demo-sheet" id="demo-sheet"><canvas id="demo-canvas" width="820" height="640"></canvas>
    <span class="demo-note">one stroke, slow &rarr; fast: the ink lightens and shifts hue</span>
  </div>
</div>

<div id="reading-mode" class="reading-mode hidden">
  <div class="reading-top">
    <span class="reading-title">Calligraphy practice</span>
    <span class="reading-page-label">Page 3 of 6</span>
    <span class="reading-spacer"></span>
    <button class="pill-btn">&#128266; Sound on</button>
    <button class="pill-btn solid">&#10005; Exit reading</button>
  </div>
  <div class="reading-stage">
    <button class="reading-nav">&#8249;</button>
    <div class="reading-book" id="reading-book">
      <img id="reading-page-img" class="reading-page-img" alt="">
      <div id="reading-leaf" class="reading-leaf next">
        <div class="reading-leaf-face reading-leaf-front"><img id="reading-leaf-img" alt=""></div>
        <div class="reading-leaf-face reading-leaf-back"></div>
      </div>
      <div class="reading-spine"></div>
    </div>
    <button class="reading-nav">&#8250;</button>
  </div>
  <p class="reading-hint">&larr; &rarr; or Space to turn &middot; swipe or click a page edge &middot; Esc to exit</p>
</div>
<div id="modal-root"></div>

<script src="${path.join(repo, 'renderer', 'ink-reading.js')}"></script>
<script src="${path.join(repo, 'renderer', 'draw.js')}"></script>
<script>
  var sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
  // A cursive-ish wave whose timestamps go slow -> fast, so the baked
  // ink gradient runs deep (left) to light/hue-shifted (right).
  function waveStroke(nib, color, yBase, size, phase) {
    var pts = [];
    var t = 0;
    for (var i = 0; i <= 110; i++) {
      var f = i / 110;
      var x = 70 + f * 680;
      var y = yBase + Math.sin(f * Math.PI * 7 + phase) * 26 * (0.55 + 0.45 * Math.sin(f * Math.PI))
        - Math.sin(f * Math.PI * 2 + phase) * 10;
      t += 62 - 54 * f; // 62ms/sample (slow) -> 8ms/sample (fast flick)
      pts.push({ x: x, y: y, p: 0.35 + 0.55 * Math.abs(Math.sin(f * Math.PI * 3.5 + phase)), t: t });
    }
    var baked = DrawEngine.computeCalligraphyPoints(pts, size, nib, color);
    pts.forEach(function (q, i) { q.w = baked[i].w; q.c = baked[i].c; });
    return { tool: 'calligraphy', nib: nib, color: color, size: size, points: pts };
  }
  function drawCalligraphy() {
    var sheet = document.getElementById('demo-sheet');
    var rows = [
      ['flat', '#7048E8', 'Flat nib'], ['italic', '#1971C2', 'Italic nib'],
      ['brush', '#C65D7B', 'Brush pen'], ['chisel', '#2F9E44', 'Chisel marker'],
      ['pointed', '#A63D57', 'Pointed flex'],
    ];
    var strokes = [];
    rows.forEach(function (row, i) {
      var y = 86 + i * 112;
      var label = document.createElement('span');
      label.className = 'demo-label'; label.style.top = (y - 58) + 'px';
      label.textContent = row[2];
      sheet.appendChild(label);
      strokes.push(waveStroke(row[0], row[1], y, 3.4, i * 1.3));
    });
    var canvas = document.getElementById('demo-canvas');
    var engine = new DrawEngine(canvas, {});
    engine.resize(820, 640);
    engine.loadStrokes(strokes);
    var sw = document.getElementById('demo-swatches');
    ['#2B2135', '#C65D7B', '#7048E8', '#1971C2', '#2F9E44'].forEach(function (hex, i) {
      var b = document.createElement('button');
      b.className = 'swatch' + (i === 2 ? ' active' : '');
      b.style.setProperty('--sw', hex);
      sw.appendChild(b);
    });
  }
  // A "photo" on a white backdrop -> real background removal + trim.
  function makeStickerCutout(drawShape) {
    var src = document.createElement('canvas'); src.width = 240; src.height = 240;
    var ctx = src.getContext('2d');
    ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, 240, 240);
    drawShape(ctx);
    var data = ctx.getImageData(0, 0, 240, 240);
    InkReading.removeBackgroundEdges(data.data, 240, 240, { tolerance: 42 });
    ctx.putImageData(data, 0, 0);
    var bounds = InkReading.findTrimBounds(data.data, 240, 240, { pad: 4 });
    var out = document.createElement('canvas');
    out.width = bounds.w; out.height = bounds.h;
    out.getContext('2d').drawImage(src, bounds.x, bounds.y, bounds.w, bounds.h, 0, 0, bounds.w, bounds.h);
    return out.toDataURL('image/png');
  }
  function stickerData() {
    return [
      ['sleepy cat', function (ctx) {
        ctx.fillStyle = '#F3C6D3';
        ctx.beginPath(); ctx.moveTo(70, 92); ctx.lineTo(58, 38); ctx.lineTo(104, 66); ctx.closePath(); ctx.fill();
        ctx.beginPath(); ctx.moveTo(170, 92); ctx.lineTo(182, 38); ctx.lineTo(136, 66); ctx.closePath(); ctx.fill();
        ctx.beginPath(); ctx.arc(120, 130, 66, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = '#4A2B3A'; ctx.lineWidth = 6; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.arc(94, 124, 13, Math.PI * 0.15, Math.PI * 0.85); ctx.stroke();
        ctx.beginPath(); ctx.arc(146, 124, 13, Math.PI * 0.15, Math.PI * 0.85); ctx.stroke();
        ctx.fillStyle = '#C65D7B';
        ctx.beginPath(); ctx.arc(76, 152, 12, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.arc(164, 152, 12, 0, Math.PI * 2); ctx.fill();
      }],
      ['star', function (ctx) {
        ctx.fillStyle = '#E9C46A'; ctx.strokeStyle = '#B8860B'; ctx.lineWidth = 5;
        ctx.beginPath();
        for (var i = 0; i < 10; i++) {
          var r = i % 2 ? 38 : 84, a = -Math.PI / 2 + i * Math.PI / 5;
          var x = 120 + r * Math.cos(a), y = 122 + r * Math.sin(a);
          if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        }
        ctx.closePath(); ctx.fill(); ctx.stroke();
      }],
      ['heart', function (ctx) {
        ctx.fillStyle = '#E03131';
        ctx.beginPath();
        ctx.moveTo(120, 196);
        ctx.bezierCurveTo(28, 128, 44, 44, 96, 44);
        ctx.bezierCurveTo(112, 44, 120, 58, 120, 70);
        ctx.bezierCurveTo(120, 58, 128, 44, 144, 44);
        ctx.bezierCurveTo(196, 44, 212, 128, 120, 196);
        ctx.fill();
      }],
      ['leaf', function (ctx) {
        ctx.fillStyle = '#2F9E44';
        ctx.beginPath();
        ctx.moveTo(56, 188);
        ctx.bezierCurveTo(52, 92, 116, 44, 196, 48);
        ctx.bezierCurveTo(192, 132, 140, 192, 56, 188);
        ctx.fill();
        ctx.strokeStyle = '#1E6B2E'; ctx.lineWidth = 6; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(62, 182); ctx.quadraticCurveTo(122, 118, 188, 56); ctx.stroke();
      }],
    ].map(function (pair) { return { name: pair[0], dataUrl: makeStickerCutout(pair[1]) }; });
  }
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  window.demoCalligraphy = async function () { drawCalligraphy(); await sleep(250); };
  window.demoStickers = async function () {
    var root = document.getElementById('modal-root');
    var back = el('div', 'modal-backdrop');
    var box = el('div', 'modal wide');
    box.appendChild(el('h2', null, 'Stickers & washi tape'));
    box.appendChild(el('p', 'modal-sub', 'Click to stick one on the page — drag to move, \\u21bb to rotate, \\u2921 to resize.'));
    var body = el('div', 'modal-body');
    var emojiGrid = el('div', 'sticker-grid');
    ['\\uD83C\\uDF38', '\\uD83C\\uDF37', '\\uD83C\\uDF3B', '\\uD83C\\uDF52', '\\uD83E\\uDDF8', '\\uD83D\\uDC30', '\\u2B50', '\\uD83C\\uDF80']
      .forEach(function (e) { emojiGrid.appendChild(el('button', null, e)); });
    var f1 = el('div', 'field'); f1.appendChild(el('label', null, 'Stickers')); f1.appendChild(emojiGrid);
    body.appendChild(f1);
    var head = el('div', 'row-gap');
    head.appendChild(el('button', 'pill-btn solid', '\\uFF0B Create sticker from a picture'));
    var f2 = el('div', 'field'); f2.appendChild(el('label', null, 'My stickers')); f2.appendChild(head);
    body.appendChild(f2);
    body.appendChild(el('p', 'muted small',
      'Made from your own pictures — cropped, background removed, saved in the library for every notebook.'));
    var grid = el('div', 'custom-sticker-grid');
    stickerData().forEach(function (sticker) {
      var b = el('button', 'custom-sticker');
      var img = document.createElement('img'); img.src = sticker.dataUrl; img.alt = sticker.name;
      b.appendChild(img);
      b.appendChild(el('span', 'cs-name', sticker.name));
      grid.appendChild(b);
    });
    body.appendChild(grid);
    box.appendChild(body);
    var actions = el('div', 'modal-actions');
    actions.appendChild(el('button', 'pill-btn', 'Close'));
    box.appendChild(actions);
    back.appendChild(box);
    root.appendChild(back);
    await sleep(350);
  };
  function readingPage(title, lines, nib, color) {
    var cv = document.createElement('canvas'); cv.width = 794; cv.height = 1123;
    var ctx = cv.getContext('2d');
    ctx.fillStyle = '#FFFDFB'; ctx.fillRect(0, 0, 794, 1123);
    ctx.strokeStyle = 'rgba(198,93,123,.16)'; ctx.lineWidth = 1;
    for (var y = 150; y < 1080; y += 42) { ctx.beginPath(); ctx.moveTo(56, y); ctx.lineTo(738, y); ctx.stroke(); }
    ctx.fillStyle = '#A63D57'; ctx.font = '700 44px Georgia, serif';
    ctx.fillText(title, 56, 104);
    ctx.fillStyle = '#2B2135'; ctx.font = '25px Georgia, serif';
    lines.forEach(function (line, i) { ctx.fillText(line, 56, 196 + i * 42); });
    var stroke = waveStroke(nib, color, 560, 3.6, 0.7);
    stroke.points.forEach(function (q) { q.x = 56 + (q.x - 70) * 0.96; });
    var tmp = document.createElement('canvas');
    var engine = new DrawEngine(tmp, {});
    engine.resize(794, 1123);
    engine.loadStrokes([stroke, waveStroke(nib, color, 700, 3.6, 2.4)]);
    ctx.drawImage(tmp, 0, 0, 794, 1123);
    return cv.toDataURL('image/png');
  }
  window.demoReading = async function () {
    document.getElementById('modal-root').innerHTML = '';
    document.getElementById('demo-notebook').classList.add('hidden');
    document.getElementById('reading-mode').classList.remove('hidden');
    document.getElementById('reading-page-img').src = readingPage('Downstrokes',
      ['Press on the way down,', 'lift on the way up.', '', 'Slow ink pools deep;', 'fast ink flies light.'],
      'brush', '#7048E8');
    document.getElementById('reading-leaf-img').src = readingPage('Warm-up drills',
      ['Ovals, loops and lines,', 'five minutes a day.', '', 'Keep the nib angle steady', 'and let the arm move.'],
      'flat', '#C65D7B');
    var leaf = document.getElementById('reading-leaf');
    leaf.style.animation = 'none';
    leaf.style.transform = 'rotateY(-54deg)';
    await sleep(350);
    return document.getElementById('reading-mode').className + ' modal=' + document.getElementById('modal-root').innerHTML.length;
  };
</script>
</body></html>`;
fs.writeFileSync(path.join(tmp, 'page.html'), page);
fs.writeFileSync(path.join(tmp, 'main.js'), `
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
app.disableHardwareAcceleration();
app.whenReady().then(async () => {
  const win = new BrowserWindow({
    width: ${W}, height: ${H}, show: false,
    webPreferences: { offscreen: true },
  });
  await win.loadFile(path.join(__dirname, 'page.html'));
  const shots = [
    ['demoCalligraphy()', 'calligraphy.png'],
    ['demoStickers()', 'sticker-library.png'],
    ['demoReading()', 'reading-mode.png'],
  ];
  for (const [step, name] of shots) {
    await win.webContents.executeJavaScript(step);
    await new Promise((r) => setTimeout(r, 750)); // let offscreen repaint settle
    const img = await win.webContents.capturePage();
    const png = path.join(${JSON.stringify(outDir)}, name);
    fs.writeFileSync(png, img.toPNG());
    console.log(png, img.getSize().width + 'x' + img.getSize().height);
  }
  app.quit();
}).catch((e) => { console.error(e); app.exit(1); });
`);

let cmd = electron;
let args = ['--no-sandbox', path.join(tmp, 'main.js')];
if (process.platform === 'linux' && !process.env.DISPLAY) {
  try {
    execFileSync('which', ['xvfb-run'], { stdio: 'pipe' });
    args = ['-a', electron, ...args];
    cmd = 'xvfb-run';
  } catch (e) { /* fall through: Electron will report the missing display */ }
}
const res = spawnSync(cmd, args, { stdio: 'inherit', timeout: 120000 });
fs.rmSync(tmp, { recursive: true, force: true });
process.exit(res.status == null ? 1 : res.status);
