#!/usr/bin/env node
/* Render primary pill-button audit screenshots with headless Electron:
 * the real renderer/styles.css, showing every `.pill-btn.solid` (and the
 * pin-draw active pill, which shares the gradient) in its real container
 * shape — notebook header (Export PDF), modal footer (Create notebook /
 * Close), calendar + reminders panels, AI action row, settings rows and
 * the sticky-note draw tools — in light and dark, plus the notebook
 * header at the app's minimum window width (900px).
 * Usage: node tools/render-buttons-demo.js [prefix] [outDir]
 *   prefix defaults to "buttons"; writes <prefix>-light.png,
 *   <prefix>-dark.png and <prefix>-narrow.png into docs/shots/.
 * Electron is taken from $ELECTRON_PATH, this repo's node_modules, or
 * the main checkout's (~/workspace/mac-notes). */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync, spawnSync } = require('child_process');

const repo = path.join(__dirname, '..');
const prefix = process.argv[2] || 'buttons';
const outDir = path.resolve(process.argv[3] || path.join(repo, 'docs', 'shots'));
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

const header = `
<header class="nb-header">
  <button class="pill-btn">&larr; Library</button>
  <div class="titles"><h1>A very long notebook title that keeps going</h1>
    <span class="muted">Page 3 / 24</span></div>
  <button class="pill-btn">&lsaquo; Prev</button>
  <button class="pill-btn">Next &rsaquo;</button>
  <button class="pill-btn">&#8862; Overview</button>
  <span class="status">Saved</span>
  <button class="pill-btn">&#128274; Lock</button>
  <button class="pill-btn">&#10024; AI</button>
  <button class="pill-btn">Export PNG</button>
  <button class="pill-btn solid">Export PDF</button>
</header>`;

const page = `<!doctype html>
<html lang="en" data-theme="light"><head><meta charset="utf-8">
<link rel="stylesheet" href="${path.join(repo, 'renderer', 'styles.css')}">
<style>
  body{overflow:hidden}
  .audit{padding:6px 22px 18px;display:grid;grid-template-columns:1fr 1fr;gap:14px;align-items:start}
  .audit .card{padding:14px 16px}
  .audit h3{font-size:15px;color:var(--accent-strong);margin-bottom:10px}
  .audit .modal{width:100%;max-height:none}
  .audit .pin-draw{width:100%}
</style></head><body>
${header}
<div class="audit">
  <div class="modal">
    <h2>New notebook</h2><p class="modal-sub">Pick a cover, then create it.</p>
    <div class="modal-body"><div class="field"><label>Notebook name</label>
      <input type="text" value="DSA notes"></div></div>
    <div class="modal-actions">
      <button class="pill-btn">Cancel</button>
      <button class="pill-btn solid">Create notebook</button>
    </div>
  </div>
  <div class="card">
    <h3>Calendar / reminders panels</h3>
    <div class="row-gap">
      <button class="pill-btn solid">&#65291; Add event</button>
      <button class="pill-btn">&#128276; Remind me that day</button>
      <button class="pill-btn solid">&#65291; Add</button>
    </div>
    <h3 style="margin-top:16px">AI actions</h3>
    <div class="row-gap ai-actions">
      <button class="pill-btn solid">&#9997;&#65039; Recognize handwriting</button>
      <button class="pill-btn solid">Send</button>
      <button class="pill-btn solid">Continue &rarr;</button>
      <button class="pill-btn solid">Insert as text box on page</button>
    </div>
  </div>
  <div class="card">
    <h3>Settings</h3>
    <div class="row-gap">
      <button class="pill-btn">Check for updates</button>
      <button class="pill-btn solid">&#11014; Update</button>
      <button class="pill-btn solid">&#11015; Export zip</button>
      <button class="pill-btn solid">Close</button>
    </div>
    <h3 style="margin-top:16px">Sticky-note draw tools</h3>
    <div class="pin-draw"><div class="pin-draw-tools">
      <button class="pill-btn active">Pen</button>
      <button class="pill-btn">Highlighter</button>
      <button class="pill-btn">Eraser</button>
      <button class="pill-btn pin-draw-undo">&#8617; Undo</button>
    </div></div>
  </div>
  <div class="card">
    <h3>Long / wrapping labels</h3>
    <div class="modal-actions" style="border-top:none;padding-top:0;margin-top:0">
      <button class="pill-btn">Cancel</button>
      <button class="pill-btn solid">Create notebook with a very long name</button>
    </div>
  </div>
</div>
</body></html>`;

const narrowPage = `<!doctype html>
<html lang="en" data-theme="light"><head><meta charset="utf-8">
<link rel="stylesheet" href="${path.join(repo, 'renderer', 'styles.css')}">
<style>body{overflow:hidden}</style></head><body>
${header}
<p class="muted" style="padding:10px 22px">Notebook header at the 900px minimum window width,
with a long title and the Lock button visible.</p>
</body></html>`;

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'buttons-demo-'));
fs.writeFileSync(path.join(tmp, 'page.html'), page);
fs.writeFileSync(path.join(tmp, 'narrow.html'), narrowPage);
fs.writeFileSync(path.join(tmp, 'main.js'), `
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
app.disableHardwareAcceleration();
async function shot(file, w, h, theme, name) {
  const win = new BrowserWindow({ width: w, height: h, show: false,
    webPreferences: { offscreen: true } });
  await win.loadFile(path.join(__dirname, file));
  if (theme) {
    await win.webContents.executeJavaScript(
      'document.documentElement.dataset.theme = ' + JSON.stringify(theme));
  }
  await new Promise((r) => setTimeout(r, 300));
  const img = await win.webContents.capturePage();
  const png = path.join(${JSON.stringify(outDir)}, name);
  fs.writeFileSync(png, img.toPNG());
  console.log(png, img.getSize().width + 'x' + img.getSize().height);
  win.close();
}
app.whenReady().then(async () => {
  await shot('page.html', 1280, 760, 'light', ${JSON.stringify(prefix + '-light.png')});
  await shot('page.html', 1280, 760, 'dark', ${JSON.stringify(prefix + '-dark.png')});
  await shot('narrow.html', 900, 300, 'light', ${JSON.stringify(prefix + '-narrow.png')});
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
