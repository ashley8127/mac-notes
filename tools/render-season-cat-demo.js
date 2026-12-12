#!/usr/bin/env node
/* Render feat/season-cat screenshots with headless Electron:
 *   docs/shots/season-tet.png        Tet room, Mochi happy (pet bounce)
 *   docs/shots/season-christmas.png  Christmas room
 *   docs/shots/season-halloween.png  Halloween room
 *   docs/shots/shape-beautify.png     rough freehand (pale) -> snapped
 *                                    clean shape (ink) for all 7 kinds
 * Usage: node tools/render-season-cat-demo.js [outDir]
 * Electron is taken from $ELECTRON_PATH, this repo's node_modules, or
 * the main checkout's (~/workspace/mac-notes), like render-pixel-demo. */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync, spawnSync } = require('child_process');

const repo = path.join(__dirname, '..');
const outDir = path.resolve(process.argv[2] || path.join(repo, 'docs', 'shots'));
fs.mkdirSync(outDir, { recursive: true });

const demoData = {
  bookcases: [
    { id: 'bc1', title: 'Study', palette: ['#102B53', '#50698D', '#CEB5D4', '#4E7AB1', '#7D9FC0'] },
    { id: 'bc2', title: 'My Bookshelf', palette: ['#C65D7B', '#EFA8BE', '#F9E8EE', '#F3C6D3', '#E88CA0'] },
    { id: 'bc3', title: 'Ideas', palette: ['#2E7D6B', '#7FC8B5', '#DFF5EE', '#A8DFCF', '#4FA98F'] },
  ],
  notebooksByBc: {
    bc1: [
      { id: 'n1', title: 'DSA', pageCount: 24 }, { id: 'n2', title: 'OOP', pageCount: 18 },
      { id: 'n3', title: 'Macro', pageCount: 31 }, { id: 'n4', title: 'English', pageCount: 12 },
      { id: 'n5', title: 'OS Notes', locked: true }, { id: 'n6', title: 'History', kind: 'book' },
    ],
    bc2: [],
    bc3: [
      { id: 'n7', title: 'Sketches', pageCount: 9 }, { id: 'n8', title: 'Notes', pageCount: 14 },
      { id: 'n9', title: 'Travel', pageCount: 7 }, { id: 'n10', title: 'Poems', pageCount: 5 },
    ],
  },
  pinNotes: [
    { text: 'Exam Dec 20', color: '#FFE8A3' }, { text: 'Buy pens', color: '#FFC9D6' },
    { text: 'Call mum', color: '#C9E8D8' }, { text: 'FITCUP', color: '#C5DBF5' },
    { text: 'Read ch.4', color: '#E3D4F5' },
  ],
  remindCount: 3,
};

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

const W = 480, H = 300;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'season-cat-demo-'));
const page = `<!doctype html><meta charset="utf-8">
<body style="margin:0;background:#FFF9FB">
<canvas id="c" width="${W * 4}" height="${H * 4}"
  style="width:${W * 4}px;height:${H * 4}px;display:block"></canvas>
<canvas id="shapes" width="1600" height="940" style="display:none"></canvas>
<script src="${path.join(repo, 'renderer', 'pixel-home.js')}"></script>
<script src="${path.join(repo, 'renderer', 'draw.js')}"></script>
<script>
  var demoData = ${JSON.stringify(demoData)};
  window.renderSeason = function (season) {
    document.documentElement.dataset.theme = 'light';
    document.getElementById('c').style.display = 'block';
    document.getElementById('shapes').style.display = 'none';
    PixelHome._draw(document.getElementById('c').getContext('2d'), {
      data: JSON.parse(JSON.stringify(demoData)),
      season: season,
      now: 140 * 37,
      date: new Date(2026, 11, 12, 11, 24),
      cat: { fullness: 82, happiness: 92, treats: 3 },
      catHappy: season === 'tet',
      catFeed: season === 'tet',
      callbacks: { paletteOf: function (bc) { return bc.palette; } },
    });
  };
  window.renderShapes = function () {
    document.getElementById('c').style.display = 'none';
    var cv = document.getElementById('shapes');
    cv.style.display = 'block';
    var ctx = cv.getContext('2d');
    ctx.fillStyle = '#FFF9FB'; ctx.fillRect(0, 0, 1600, 940);
    ctx.fillStyle = '#4A2B3A';
    ctx.font = '700 44px system-ui, sans-serif';
    ctx.fillText('Shape beautify — rough freehand snaps clean', 48, 70);
    ctx.font = '400 25px system-ui, sans-serif';
    ctx.fillStyle = '#9A7386';
    ctx.fillText('Pale trace = what you drew · ink = the snapped shape · undo once brings the rough stroke back', 48, 112);
    var seed = 42;
    var rnd = function () { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
    var jitter = function (pts, amt) {
      return pts.map(function (q) {
        return { x: q.x + (rnd() - 0.5) * 2 * (amt || 5),
                 y: q.y + (rnd() - 0.5) * 2 * (amt || 5), p: 0.5 };
      });
    };
    var densify = function (verts, per) {
      var out = [];
      for (var i = 1; i < verts.length; i++) {
        for (var k = 0; k < (per || 14); k++) {
          out.push({ x: verts[i - 1].x + (verts[i].x - verts[i - 1].x) * k / (per || 14),
                     y: verts[i - 1].y + (verts[i].y - verts[i - 1].y) * k / (per || 14) });
        }
      }
      out.push(verts[verts.length - 1]);
      return out;
    };
    // One rough trace per kind, centred on (0,0) in a ~300px box.
    var traces = {
      Circle: jitter(Array.from({ length: 70 }, function (_, i) {
        var a = i / 69 * Math.PI * 2 + 0.7;
        return { x: Math.cos(a) * 118, y: Math.sin(a) * 102 };
      })),
      Rectangle: jitter(densify([{ x: -140, y: -85 }, { x: 140, y: -90 },
        { x: 145, y: 88 }, { x: -138, y: 92 }, { x: -140, y: -84 }])),
      Triangle: jitter(densify([{ x: 0, y: -108 }, { x: -135, y: 98 },
        { x: 138, y: 94 }, { x: 2, y: -104 }])),
      Line: jitter(densify([{ x: -150, y: 80 }, { x: 150, y: -80 }], 40), 3),
      Arrow: jitter(densify([{ x: -150, y: 60 }, { x: 148, y: -52 },
        { x: 88, y: -72 }, { x: 148, y: -52 }, { x: 128, y: 12 }], 16), 4),
      Star: jitter(densify(Array.from({ length: 11 }, function (_, i) {
        var r = i % 2 ? 52 : 122;
        var a = -Math.PI / 2 + i / 10 * Math.PI * 2;
        return { x: Math.cos(a) * r, y: Math.sin(a) * r };
      }), 8), 4),
      Heart: jitter(Array.from({ length: 80 }, function (_, i) {
        var t = i / 79 * Math.PI * 2;
        return { x: 16 * Math.pow(Math.sin(t), 3) * 7.2,
          y: -((13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) -
            Math.cos(4 * t)) + 2.5) * 7.8 };
      }), 4),
    };
    var inks = ['#C65D7B', '#1971C2', '#2F9E44', '#7048E8', '#E8590C', '#D9A441', '#E03131'];
    Object.keys(traces).forEach(function (label, idx) {
      var col = idx % 4, row = Math.floor(idx / 4);
      var cx = 215 + col * 395, cy = 300 + row * 385;
      var pts = traces[label].map(function (q) { return { x: q.x + cx, y: q.y + cy, p: 0.5 }; });
      // rough trace, pale
      ctx.strokeStyle = 'rgba(154,115,134,0.45)';
      ctx.lineWidth = 4; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      ctx.beginPath();
      pts.forEach(function (q, i) { i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y); });
      ctx.stroke();
      // recognised clean shape, ink
      var hit = DrawEngine.recognizeFreehandShape(pts, inks[idx], 6);
      if (hit) {
        var verts = DrawEngine.shapeVertices(hit.stroke);
        ctx.strokeStyle = inks[idx];
        ctx.lineWidth = 6;
        ctx.beginPath();
        verts.forEach(function (q, i) { i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y); });
        ctx.stroke();
      }
      ctx.fillStyle = '#4A2B3A';
      ctx.font = '700 30px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(label + (hit ? ' ✓' : ' ✗'), cx, cy + 168);
      ctx.textAlign = 'left';
    });
    // eighth cell: a scribble that must stay freehand
    var cx2 = 215 + 3 * 395, cy2 = 300 + 385;
    var scribble = jitter(Array.from({ length: 90 }, function (_, i) {
      return { x: cx2 - 150 + i * 3.4, y: cy2 + Math.sin(i / 4.5) * 62 + Math.sin(i / 1.7) * 16 };
    }), 2.5);
    ctx.strokeStyle = '#4A2B3A'; ctx.lineWidth = 5;
    ctx.beginPath();
    scribble.forEach(function (q, i) { i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y); });
    ctx.stroke();
    var scribbleHit = DrawEngine.recognizeFreehandShape(scribble, '#4A2B3A', 5);
    ctx.fillStyle = '#4A2B3A';
    ctx.font = '700 30px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('Scribble stays freehand' + (scribbleHit ? ' ✗' : ' ✓'), cx2, cy2 + 168);
    ctx.textAlign = 'left';
  };
</script>`;
fs.writeFileSync(path.join(tmp, 'page.html'), page);
fs.writeFileSync(path.join(tmp, 'main.js'), `
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
app.disableHardwareAcceleration();
app.whenReady().then(async () => {
  const win = new BrowserWindow({
    width: ${W * 4}, height: ${H * 4}, show: false,
    webPreferences: { offscreen: true },
  });
  await win.loadFile(path.join(__dirname, 'page.html'));
  for (const season of ['tet', 'christmas', 'halloween']) {
    await win.setContentSize(${W * 4}, ${H * 4});
    await win.webContents.executeJavaScript('renderSeason(' + JSON.stringify(season) + ')');
    await new Promise((r) => setTimeout(r, 250));
    const img = await win.webContents.capturePage();
    const png = path.join(${JSON.stringify(outDir)}, 'season-' + season + '.png');
    fs.writeFileSync(png, img.toPNG());
    console.log(png, img.getSize().width + 'x' + img.getSize().height);
  }
  await win.setContentSize(1600, 940);
  await win.webContents.executeJavaScript('renderShapes()');
  await new Promise((r) => setTimeout(r, 250));
  const img = await win.webContents.capturePage();
  const png = path.join(${JSON.stringify(outDir)}, 'shape-beautify.png');
  fs.writeFileSync(png, img.toPNG());
  console.log(png, img.getSize().width + 'x' + img.getSize().height);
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
