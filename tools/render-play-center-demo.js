#!/usr/bin/env node
/* Play-icon optical-centre audit: the real music play button at 3x
 * with centre cross-hairs, old path vs current icons.js path, plus
 * pause for reference. Prints the measured ink bounding-box centre
 * offset from the button centre (in 24-grid units) for each.
 * Usage: node tools/render-play-center-demo.js [outDir] */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const repo = path.join(__dirname, '..');
const outDir = path.resolve(process.argv[2] || path.join(repo, 'docs', 'shots'));
fs.mkdirSync(outDir, { recursive: true });
const electron = [
  process.env.ELECTRON_PATH,
  path.join(repo, 'node_modules', 'electron', 'dist', 'electron'),
].filter(Boolean).find((c) => fs.existsSync(c));
if (!electron) { console.error('No Electron binary found.'); process.exit(1); }

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'play-center-'));
const out = path.join(outDir, 'play-center-demo.png');
const page = `<!doctype html><html lang="en" data-theme="light"><head><meta charset="utf-8">
<link rel="stylesheet" href="${path.join(repo, 'renderer', 'styles.css')}">
<style>
 body{margin:0;padding:28px;background:#fdf7f9;font-family:sans-serif}
 .row{display:flex;gap:44px;align-items:flex-start}
 .cell{text-align:center}
 .stage{position:relative;width:162px;height:162px;margin:0 auto}
 .stage .music-btn-play{width:162px;height:162px}
 .stage .music-btn-play .mn-ic-svg{width:72px;height:72px}
 .cross{position:absolute;inset:0;pointer-events:none}
 .cross::before{content:"";position:absolute;left:50%;top:-14px;bottom:-14px;
   border-left:1.5px dashed #c2185b}
 .cross::after{content:"";position:absolute;top:50%;left:-14px;right:-14px;
   border-top:1.5px dashed #c2185b}
 .cap{margin-top:22px;font-size:15px;color:#5b4350;max-width:220px}
 .cap b{color:#8e2450}
</style></head><body>
<div class="row" id="row"></div>
<script src="${path.join(repo, 'renderer', 'icons.js')}"></script>
<script>
  var OLD = '<svg class="mn-ic-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M8.8 5.5v13l11-6.5z"/></svg>';
  var cells = [
    ['old play', OLD],
    ['new play', window.MNIcon('play')],
    ['pause (reference)', window.MNIcon('pause')],
  ];
  var row = document.getElementById('row');
  window.__measure = [];
  cells.forEach(function (c) {
    var cell = document.createElement('div'); cell.className = 'cell';
    cell.innerHTML = '<div class="stage"><button class="music-btn music-btn-play">' +
      c[1] + '</button><div class="cross"></div></div>' +
      '<div class="cap"><b>' + c[0] + '</b><br><span></span></div>';
    row.appendChild(cell);
    var svg = cell.querySelector('svg');
    var bb = svg.getBBox();
    var sw = 2.15; // .music-btn stroke-width in the real button
    var inkCx = bb.x + bb.width / 2;
    var inkCy = bb.y + bb.height / 2;
    var msg = 'ink bbox x ' + bb.x.toFixed(2) + '..' + (bb.x + bb.width).toFixed(2) +
      ', centre offset ' + (inkCx - 12 >= 0 ? '+' : '') + (inkCx - 12).toFixed(2) +
      ' grid units (' + ((inkCx - 12) * 3).toFixed(1) + 'px at 3x, ' +
      (inkCx - 12).toFixed(2) + 'px at 1x); y offset ' + (inkCy - 12).toFixed(2);
    cell.querySelector('.cap span').textContent = msg;
    window.__measure.push(c[0] + ': ' + msg);
  });
</script></body></html>`;
fs.writeFileSync(path.join(tmp, 'page.html'), page);
fs.writeFileSync(path.join(tmp, 'main.js'), `
const { app, BrowserWindow } = require('electron');
const path = require('path');
app.disableHardwareAcceleration();
app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: 860, height: 420, show: false,
    webPreferences: { offscreen: true } });
  await win.loadFile(path.join(__dirname, 'page.html'));
  await new Promise((r) => setTimeout(r, 400));
  const measure = await win.webContents.executeJavaScript('window.__measure');
  measure.forEach((m) => console.log(m));
  const img = await win.webContents.capturePage();
  require('fs').writeFileSync(${JSON.stringify(out)}, img.toPNG());
  console.log('png', img.getSize().width + 'x' + img.getSize().height);
  app.quit();
});
`);
let cmd = electron;
let cmdArgs = ['--no-sandbox', path.join(tmp, 'main.js'), out];
if (process.platform === 'linux' && !process.env.DISPLAY) {
  try {
    execFileSync('which', ['xvfb-run'], { stdio: 'pipe' });
    cmdArgs = ['-a', electron, ...cmdArgs];
    cmd = 'xvfb-run';
  } catch (e) { /* Electron will report the missing display */ }
}
execFileSync(cmd, cmdArgs,
  { stdio: 'inherit', env: { ...process.env, ELECTRON_DISABLE_SANDBOX: '1' } });
console.log('wrote', out);
