#!/usr/bin/env node
/* Generate the MacNotes app icon: a cherry blossom (sakura) in thin
 * white line work on a deep-red rounded square (replacing the default
 * Electron atom the packaged app shipped with — there was no icon in
 * the repo, so electron-builder fell back to the Electron default).
 *
 * Writes:
 *   build/icon.png    1024x1024 (electron-builder source / fallback)
 *   build/icon.icns   macOS icon with 16..1024px PNG entries
 *   build/icon.svg    vector source of the same drawing
 *   docs/shots/app-icon-sakura.png   preview at several sizes
 *
 * Drawing happens on a headless-Electron canvas (same pattern as the
 * other tools/render-*.js); the .icns container is assembled here in
 * plain Node (icns = 'icns' + total length + typed PNG entries).
 * Usage: node tools/make-icon.js
 * Electron is taken from $ELECTRON_PATH, this repo's node_modules, or
 * the main checkout's (~/workspace/mac-notes). */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync, spawnSync } = require('child_process');

const repo = path.join(__dirname, '..');
const buildDir = path.join(repo, 'build');
const shotsDir = path.join(repo, 'docs', 'shots');
fs.mkdirSync(buildDir, { recursive: true });
fs.mkdirSync(shotsDir, { recursive: true });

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

/* The icon drawing, in a 1024x1024 space. Kept as a string so the
 * exact same code runs in the Electron page for every size; the SVG
 * below mirrors it. Deep-red rounded square (Apple icon grid: the
 * square is inset so macOS masking/shadow sit right), five notched
 * sakura petals in thin white line, stamens in the middle. */
const drawFn = `
function drawIcon(ctx, size) {
  var s = size / 1024;
  ctx.clearRect(0, 0, size, size);
  ctx.save();
  ctx.scale(s, s);
  // deep-red rounded square with a soft top-left light
  var inset = 96, r = 196, w = 1024 - inset * 2;
  var grad = ctx.createLinearGradient(inset, inset, inset + w, inset + w);
  grad.addColorStop(0, '#A62639');
  grad.addColorStop(0.55, '#8E1F30');
  grad.addColorStop(1, '#701627');
  ctx.beginPath();
  ctx.roundRect(inset, inset, w, w, r);
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.16)';
  ctx.lineWidth = 3;
  ctx.stroke();
  // sakura: five notched petals, thin white line
  var cx = 512, cy = 512;
  ctx.strokeStyle = '#FFF6F8';
  ctx.lineWidth = 17;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  function petal(angle) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(angle);
    ctx.translate(0, -64); // petal base sits just off the centre
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.bezierCurveTo(-96, -54, -114, -172, -58, -272);
    ctx.quadraticCurveTo(-34, -306, 0, -258);   // notch valley
    ctx.quadraticCurveTo(34, -306, 64, -272);
    ctx.bezierCurveTo(114, -172, 96, -54, 0, 0);
    ctx.fillStyle = 'rgba(255,246,248,0.07)';
    ctx.fill();
    ctx.stroke();
    // centre vein
    ctx.beginPath();
    ctx.moveTo(0, -26);
    ctx.quadraticCurveTo(4, -140, 0, -238);
    ctx.lineWidth = 9;
    ctx.strokeStyle = 'rgba(255,246,248,0.45)';
    ctx.stroke();
    ctx.restore();
    ctx.lineWidth = 17;
    ctx.strokeStyle = '#FFF6F8';
  }
  for (var i = 0; i < 5; i++) petal(-Math.PI / 2 + i * (Math.PI * 2 / 5) + Math.PI / 2);
  // stamens: thin lines with dot tips around a small centre ring
  ctx.lineWidth = 10;
  for (var j = 0; j < 9; j++) {
    var a = (j / 9) * Math.PI * 2 + 0.35;
    var x1 = cx + Math.cos(a) * 26, y1 = cy + Math.sin(a) * 26;
    var x2 = cx + Math.cos(a) * 68, y2 = cy + Math.sin(a) * 68;
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
    ctx.beginPath(); ctx.arc(x2, y2, 11, 0, Math.PI * 2);
    ctx.fillStyle = '#FFF6F8'; ctx.fill();
  }
  ctx.beginPath(); ctx.arc(cx, cy, 24, 0, Math.PI * 2);
  ctx.lineWidth = 12; ctx.stroke();
  ctx.restore();
}
`;

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'macnotes-icon-'));
fs.writeFileSync(path.join(tmp, 'main.js'), `
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
app.disableHardwareAcceleration();
${drawFn}
app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: 64, height: 64, show: false,
    webPreferences: { offscreen: true } });
  await win.loadURL('about:blank');
  const sizes = [16, 32, 64, 128, 256, 512, 1024];
  const out = {};
  for (const size of sizes) {
    out[size] = await win.webContents.executeJavaScript(\`
      (function () {
        var c = document.createElement('canvas');
        c.width = c.height = \${size};
        (\${drawIcon.toString()})(c.getContext('2d'), \${size});
        return c.toDataURL('image/png');
      })()\`);
  }
  // Preview sheet: the icon large plus dock-size renditions on the
  // app's pale-pink background.
  const preview = await win.webContents.executeJavaScript(\`
    (function () {
      var c = document.createElement('canvas');
      c.width = 1280; c.height = 640;
      var ctx = c.getContext('2d');
      var draw = \${drawIcon.toString()};
      ctx.fillStyle = '#F9E8EE'; ctx.fillRect(0, 0, 1280, 640);
      var big = document.createElement('canvas');
      big.width = big.height = 512;
      draw(big.getContext('2d'), 512);
      ctx.drawImage(big, 64, 64);
      var x = 640;
      [256, 128, 64, 32].forEach(function (size) {
        var t = document.createElement('canvas');
        t.width = t.height = size;
        draw(t.getContext('2d'), size);
        ctx.drawImage(t, x, 640 - 64 - size);
        x += size + 28;
      });
      ctx.fillStyle = '#4A2B3A';
      ctx.font = '600 30px -apple-system, Helvetica, Arial, sans-serif';
      ctx.fillText('MacNotes — sakura icon', 640, 120);
      ctx.font = '400 24px -apple-system, Helvetica, Arial, sans-serif';
      ctx.fillStyle = '#9A7386';
      ctx.fillText('512 · 256 · 128 · 64 · 32 px', 640, 164);
      return c.toDataURL('image/png');
    })()\`);
  fs.writeFileSync(path.join(__dirname, 'icons.json'),
    JSON.stringify({ sizes: out, preview: preview }));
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
if (res.status !== 0) {
  fs.rmSync(tmp, { recursive: true, force: true });
  process.exit(res.status == null ? 1 : res.status);
}

const data = JSON.parse(fs.readFileSync(path.join(tmp, 'icons.json'), 'utf8'));
fs.rmSync(tmp, { recursive: true, force: true });
const png = (size) => Buffer.from(data.sizes[size].split(',')[1], 'base64');

fs.writeFileSync(path.join(buildDir, 'icon.png'), png(1024));
fs.writeFileSync(path.join(shotsDir, 'app-icon-sakura.png'),
  Buffer.from(data.preview.split(',')[1], 'base64'));

/* .icns container: PNG entries keyed by OSType. ic10 = 1024 (512@2x),
 * ic09 = 512, ic14 = 512 (256@2x), ic08 = 256, ic13 = 256 (128@2x),
 * ic07 = 128, ic12 = 64 (32@2x), icp5 = 32, ic11 = 32 (16@2x),
 * icp4 = 16. */
const entries = [
  ['icp4', 16], ['icp5', 32], ['ic11', 32], ['ic12', 64],
  ['ic07', 128], ['ic13', 256], ['ic08', 256], ['ic14', 512],
  ['ic09', 512], ['ic10', 1024],
];
const chunks = entries.map(([type, size]) => {
  const body = png(size);
  const head = Buffer.alloc(8);
  head.write(type, 0, 'ascii');
  head.writeUInt32BE(body.length + 8, 4);
  return Buffer.concat([head, body]);
});
const total = 8 + chunks.reduce((n, c) => n + c.length, 0);
const header = Buffer.alloc(8);
header.write('icns', 0, 'ascii');
header.writeUInt32BE(total, 4);
fs.writeFileSync(path.join(buildDir, 'icon.icns'), Buffer.concat([header, ...chunks]));

/* Vector source mirroring the canvas drawing. */
const petalPath = 'M0 0 C-96 -54 -114 -172 -58 -272 Q-34 -306 0 -258 ' +
  'Q34 -306 58 -272 C114 -172 96 -54 0 0 Z';
const petals = [0, 72, 144, 216, 288].map((deg) =>
  `  <g transform="translate(512 512) rotate(${deg}) translate(0 -64)">\n` +
  `    <path d="${petalPath}" fill="rgba(255,246,248,0.07)" stroke="#FFF6F8" stroke-width="17" stroke-linejoin="round"/>\n` +
  '    <path d="M0 -26 Q4 -140 0 -238" fill="none" stroke="rgba(255,246,248,0.45)" stroke-width="9" stroke-linecap="round"/>\n' +
  '  </g>').join('\n');
const stamens = Array.from({ length: 9 }, (_, j) => {
  const a = (j / 9) * Math.PI * 2 + 0.35;
  const x1 = (512 + Math.cos(a) * 26).toFixed(1);
  const y1 = (512 + Math.sin(a) * 26).toFixed(1);
  const x2 = (512 + Math.cos(a) * 68).toFixed(1);
  const y2 = (512 + Math.sin(a) * 68).toFixed(1);
  return `  <line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#FFF6F8" stroke-width="10" stroke-linecap="round"/>\n` +
    `  <circle cx="${x2}" cy="${y2}" r="11" fill="#FFF6F8"/>`;
}).join('\n');
const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024">
  <!-- MacNotes app icon: sakura in thin white line on a deep-red
       rounded square. Regenerate PNG/ICNS with: node tools/make-icon.js -->
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#A62639"/>
      <stop offset="0.55" stop-color="#8E1F30"/>
      <stop offset="1" stop-color="#701627"/>
    </linearGradient>
  </defs>
  <rect x="96" y="96" width="832" height="832" rx="196" fill="url(#bg)"
        stroke="rgba(255,255,255,0.16)" stroke-width="3"/>
${petals}
${stamens}
  <circle cx="512" cy="512" r="24" fill="none" stroke="#FFF6F8" stroke-width="12"/>
</svg>
`;
fs.writeFileSync(path.join(buildDir, 'icon.svg'), svg);

console.log('build/icon.png', png(1024).length, 'bytes');
console.log('build/icon.icns', total, 'bytes');
console.log('build/icon.svg', svg.length, 'bytes');
console.log('docs/shots/app-icon-sakura.png');
