#!/usr/bin/env node
/* Render the bookcase palette-picker dialog (real styles.css +
   palettes.js, same markup/classes as palettePicker() in app.js),
   scrolled to the newest palettes. Headless Electron.
   Usage: node tools/render-palette-picker.js [outPng] */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync, spawnSync } = require('child_process');

const repo = path.join(__dirname, '..');
const outPng = path.resolve(process.argv[2] || path.join(repo, 'docs', 'shots', 'palette-picker.png'));
fs.mkdirSync(path.dirname(outPng), { recursive: true });

function findElectron() {
  const candidates = [
    process.env.ELECTRON_PATH,
    path.join(repo, 'node_modules', 'electron', 'dist', 'electron'),
    path.join(repo, 'node_modules', 'electron', 'dist', 'Electron.app', 'Contents', 'MacOS', 'Electron'),
    path.join(os.homedir(), 'workspace', 'mac-notes', 'node_modules', 'electron', 'dist', 'electron'),
  ].filter(Boolean);
  return candidates.find((c) => fs.existsSync(c)) || null;
}
const electron = findElectron();
if (!electron) { console.error('No Electron binary found.'); process.exit(1); }

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'palette-picker-'));
const page = `<!doctype html><meta charset="utf-8">
<link rel="stylesheet" href="${path.join(repo, 'renderer', 'styles.css')}">
<body>
<div class="modal-backdrop"><div class="modal">
<h2>New bookcase</h2>
<p class="modal-sub">Pick a palette — the notebook spines on this shelf will follow it.</p>
<div class="modal-body">
<div class="field"><label>Bookcase name</label><input type="text" placeholder="Bookcase name…"></div>
<div class="field"><label>Palette</label><div class="palette-list" id="list"></div></div>
</div>
<div class="modal-actions"><button class="pill-btn">Cancel</button><button class="pill-btn primary">Create bookcase</button></div>
</div></div>
<script src="${path.join(repo, 'renderer', 'palettes.js')}"></script>
<script>
  var list = document.getElementById('list');
  window.MACNOTES_PALETTES.forEach(function (p) {
    var btn = document.createElement('button');
    btn.className = 'palette-option' + (p.id === 'peony-garden' ? ' selected' : '');
    var sw = document.createElement('span'); sw.className = 'swatches';
    p.colors.forEach(function (hex) { var i = document.createElement('i'); i.style.background = hex; sw.appendChild(i); });
    var b = document.createElement('b'); b.textContent = p.name;
    btn.append(sw, b); list.appendChild(btn);
  });
  list.scrollTop = list.scrollHeight;
  window.__count = window.MACNOTES_PALETTES.length;
</script>`;
fs.writeFileSync(path.join(tmp, 'page.html'), page);
fs.writeFileSync(path.join(tmp, 'main.js'), `
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
app.disableHardwareAcceleration();
app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: 900, height: 900, show: false, webPreferences: { offscreen: true } });
  await win.loadFile(${JSON.stringify(path.join(tmp, 'page.html'))});
  await new Promise((r) => setTimeout(r, 300));
  const count = await win.webContents.executeJavaScript('window.__count');
  const img = await win.webContents.capturePage();
  fs.writeFileSync(${JSON.stringify(outPng)}, img.toPNG());
  console.log(${JSON.stringify(outPng)}, img.getSize().width + 'x' + img.getSize().height, 'palettes=' + count);
  app.quit();
}).catch((e) => { console.error(e); app.exit(1); });
`);
let cmd = electron;
let args = ['--no-sandbox', path.join(tmp, 'main.js')];
if (process.platform === 'linux' && !process.env.DISPLAY) {
  try { execFileSync('which', ['xvfb-run'], { stdio: 'pipe' }); args = ['-a', electron, ...args]; cmd = 'xvfb-run'; } catch (e) {}
}
const res = spawnSync(cmd, args, { stdio: 'inherit', timeout: 120000 });
fs.rmSync(tmp, { recursive: true, force: true });
process.exit(res.status == null ? 1 : res.status);
