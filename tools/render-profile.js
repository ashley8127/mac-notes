#!/usr/bin/env node
/* Render + verify the Create Profile flow (real renderer/index.html +
   app.js + styles.css, mocked preload bridge with localStorage-backed
   settings so reloads keep state), headless Electron like
   render-updater-settings.js. Captures into docs/shots/:
     profile-create-dialog.png  first-launch prompt, filled in
     profile-settings.png       Settings with the profile section
     profile-pdf-footer.png     exported PDF page image with footer
   Also asserts: Later/delete dismissal survives reload (no nagging),
   chip + accent apply, every exported page carries footer pixels,
   and a no-profile export has none.
   Usage: node tools/render-profile.js [outDir] */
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
if (!electron) { console.error('No Electron binary found.'); process.exit(1); }

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'profile-demo-'));

// Mock bridge: settings persist in localStorage (shared with the page)
// so a reload behaves like relaunching the app. Export captures the
// print-root page images into a hidden DOM node for inspection.
fs.writeFileSync(path.join(tmp, 'preload.js'), `
const { contextBridge } = require('electron');
const bookcases = [
  { id: 'bc1', title: 'Study', palette: ['#102B53', '#50698D', '#CEB5D4', '#4E7AB1', '#7D9FC0'] },
  { id: 'bc2', title: 'My Bookshelf', palette: ['#C65D7B', '#EFA8BE', '#F9E8EE', '#F3C6D3', '#E88CA0'] },
];
const notebooks = {
  bc1: [{ id: 'n1', title: 'DSA', pageCount: 2 }, { id: 'n2', title: 'OOP', pageCount: 18 }],
  bc2: [{ id: 'n4', title: 'Sketches', pageCount: 9 }],
};
function loadSettings() {
  try { return JSON.parse(localStorage.getItem('demo-settings')) || {}; }
  catch (e) { return {}; }
}
const strokes = [];
for (let line = 0; line < 7; line++) {
  const y = 210 + line * 64, pts = [];
  for (let x = 0; x <= 560; x += 16) {
    pts.push({ x: 90 + x, y: y + Math.sin(x / 34 + line) * 7, p: 0.6 });
  }
  strokes.push({ tool: 'pen', color: '#2B2135', size: 3, points: pts });
}
const page = (id, title) => ({
  id, kind: 'blank', title, strokes,
  texts: [
    { id: id + '-t1', x: 80, y: 74, w: 620, text: 'Data structures — revision notes',
      fontSize: 27, color: '#A63D57' },
    { id: id + '-t2', x: 80, y: 122, w: 620, text: 'Sorting, searching, trees and hash tables',
      fontSize: 17, color: '#9A7386' },
  ],
  images: [], stickers: [{ id: id + '-s1', kind: 'sticker', content: '🌸',
    x: 660, y: 60, w: 64, h: 64, rotation: 0 }],
});
contextBridge.exposeInMainWorld('macNotes', {
  storage: {
    listBookcases: async () => bookcases,
    listNotebooks: async (bcId) => notebooks[bcId] || [],
    getNotebook: async () => ({
      meta: { id: 'n1', title: 'DSA', paper: { template: 'grid', pattern: null } },
      pages: [page('p1', 'Page 1'), page('p2', 'Page 2')],
    }),
    savePage: async () => ({}),
    getSettings: async () => Object.assign(
      { autoBackup: false, backupFolder: null, shortcuts: {},
        profile: null, profilePromptDismissed: false }, loadSettings()),
    saveSettings: async (patch) => {
      const next = Object.assign(loadSettings(), patch);
      localStorage.setItem('demo-settings', JSON.stringify(next));
      return Object.assign({ autoBackup: false, backupFolder: null, shortcuts: {} }, next);
    },
    search: async () => [{ bcId: 'bc1', bcTitle: 'Study', nbId: 'n1',
      nbTitle: 'DSA', pageId: null, snippet: 'DSA' }],
  },
  organizer: {
    listMonthNotes: async () => [],
    listEvents: async () => [],
    listReminders: async () => [],
    getPinboard: async () => ({ notes: [] }),
    getWhiteboard: async () => ({ strokes: [], texts: [], images: [] }),
  },
  dialog: { openImage: async () => ({ canceled: true }) },
  export: {
    savePng: async () => ({ canceled: false }),
    notebookPdf: async () => {
      const imgs = [...document.querySelectorAll('#print-root img')].map((i) => i.src);
      let holder = document.getElementById('demo-export');
      if (!holder) {
        holder = document.createElement('div');
        holder.id = 'demo-export'; holder.style.display = 'none';
        document.body.appendChild(holder);
      }
      holder.innerHTML = '';
      imgs.forEach((src) => {
        const im = document.createElement('img'); im.src = src; holder.appendChild(im);
      });
      return { canceled: false };
    },
  },
  updater: {
    getState: async () => ({ currentVersion: '0.5.0', hasToken: false, lastCheck: null }),
    check: async () => ({ status: 'error', message: 'Demo only' }),
    install: async () => ({ status: 'error', message: 'Demo only' }),
    setToken: async () => ({}),
    clearToken: async () => ({}),
    openTokenPage: async () => ({ ok: true }),
    onProgress: () => () => {},
    onState: () => () => {},
  },
});
`);

fs.writeFileSync(path.join(tmp, 'main.js'), `
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const repo = ${JSON.stringify(repo)};
const outDir = ${JSON.stringify(outDir)};
const preload = ${JSON.stringify(path.join(tmp, 'preload.js'))};
app.disableHardwareAcceleration();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
app.whenReady().then(async () => {
  const win = new BrowserWindow({
    width: 1280, height: 900, show: false,
    webPreferences: { offscreen: true, preload, contextIsolation: true, nodeIntegration: false },
  });
  const js = (code) => win.webContents.executeJavaScript(code);
  const shot = async (name) => {
    const img = await win.webContents.capturePage();
    const out = path.join(outDir, name);
    fs.writeFileSync(out, img.toPNG());
    console.log(out, img.getSize().width + 'x' + img.getSize().height);
  };
  const footerPixels = () => js(\`(async () => {
    const imgs = [...document.querySelectorAll('#demo-export img')];
    const counts = [];
    for (const im of imgs) {
      await im.decode();
      const cv = document.createElement('canvas');
      cv.width = im.naturalWidth; cv.height = im.naturalHeight;
      const ctx = cv.getContext('2d');
      ctx.drawImage(im, 0, 0);
      // Footer band: bottom 40px, centre strip. Count plum-dark text px.
      const data = ctx.getImageData(197, cv.height - 40, 400, 40).data;
      let dark = 0;
      for (let i = 0; i < data.length; i += 4) {
        if (data[i] < 170 && data[i + 1] < 130 && data[i + 2] < 170) dark++;
      }
      counts.push(dark);
    }
    return counts;
  })()\`);

  // Fresh "first launch": clear demo settings, reload, prompt appears.
  await win.loadFile(path.join(repo, 'renderer', 'index.html'));
  await js("localStorage.removeItem('demo-settings'); localStorage.setItem('macnotes-theme','light'); location.reload();");
  await sleep(1100);
  const title = await js("document.querySelector('.modal h2')?.textContent || ''");
  if (title !== 'Create your profile') throw new Error('first-launch prompt missing, modal=' + title);
  await js(\`(() => {
    const input = document.querySelector('.profile-modal input[type=text]');
    input.value = 'Ngoc Anh';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    document.querySelector('.profile-modal .swatch[title="#9B5FA6"]').click();
  })()\`);
  await sleep(300);
  await shot('profile-create-dialog.png');

  // Create it: chip appears with the name, accent applies.
  await js("[...document.querySelectorAll('.modal-actions .pill-btn')]" +
    ".find((b) => b.textContent === 'Create profile').click()");
  await sleep(400);
  const chip = await js("document.getElementById('profile-chip').textContent.trim()");
  const accent = await js("document.documentElement.style.getPropertyValue('--accent')");
  if (!/Ngoc Anh/.test(chip)) throw new Error('profile chip missing name: ' + chip);
  if (accent.trim().toLowerCase() !== '#9b5fa6') throw new Error('accent not applied: ' + accent);
  console.log('chip=' + chip + ' accent=' + accent);

  // Settings shows the profile section at the top.
  await js("document.getElementById('btn-settings').click()");
  await sleep(500);
  const settingsText = await js("document.querySelector('.profile-settings-row').textContent");
  if (!/Ngoc Anh/.test(settingsText) || !/created by Ngoc Anh/.test(settingsText)) {
    throw new Error('settings profile section wrong: ' + settingsText);
  }
  await shot('profile-settings.png');
  await js("[...document.querySelectorAll('.modal-actions .pill-btn')]" +
    ".find((b) => b.textContent === 'Cancel').click()");
  await sleep(300);

  // Open the notebook via search and export the PDF.
  await js(\`(() => {
    const input = document.getElementById('search-input');
    input.value = 'DSA';
    input.dispatchEvent(new Event('input', { bubbles: true }));
  })()\`);
  await sleep(600);
  await js("document.querySelector('.search-item').click()");
  await sleep(700);
  await js("document.getElementById('btn-export-pdf').click()");
  await sleep(900);
  const counts = await footerPixels();
  console.log('footer dark pixels per exported page:', counts.join(', '));
  if (counts.length !== 2 || counts.some((c) => c < 80)) {
    throw new Error('footer missing on an exported page: ' + counts.join(','));
  }
  // Show the first exported page full-window for the screenshot.
  await js(\`(() => {
    const src = document.querySelector('#demo-export img').src;
    document.body.innerHTML = '';
    document.body.style.cssText = 'margin:0;background:#E8DCE2;display:flex;' +
      'align-items:center;justify-content:center;height:100vh';
    const im = document.createElement('img');
    im.src = src;
    im.style.cssText = 'height:884px;box-shadow:0 8px 32px rgba(74,43,58,.35)';
    document.body.appendChild(im);
  })()\`);
  await sleep(400);
  await shot('profile-pdf-footer.png');

  // Delete the profile, relaunch: no prompt (dismissal remembered),
  // Settings offers Create again, and exports carry no footer.
  await win.loadFile(path.join(repo, 'renderer', 'index.html'));
  await sleep(1000);
  await js("window.confirm = () => true; document.getElementById('btn-settings').click()");
  await sleep(500);
  await js("document.getElementById('profile-settings-btn').click()");
  await sleep(400);
  await js("[...document.querySelectorAll('.modal-actions .pill-btn')]" +
    ".find((b) => /Delete profile/.test(b.textContent)).click()");
  await sleep(600);
  const afterDelete = await js("document.querySelector('.profile-settings-row').textContent");
  if (!/No profile yet/.test(afterDelete)) throw new Error('delete failed: ' + afterDelete);
  await js("location.reload()");
  await sleep(1100);
  const modalAfter = await js("document.querySelector('.modal h2')?.textContent || ''");
  if (modalAfter) throw new Error('prompt nagged after delete: ' + modalAfter);
  console.log('delete + relaunch: no prompt, Settings keeps Create entry');
  await js(\`(() => {
    const input = document.getElementById('search-input');
    input.value = 'DSA';
    input.dispatchEvent(new Event('input', { bubbles: true }));
  })()\`);
  await sleep(600);
  await js("document.querySelector('.search-item').click()");
  await sleep(700);
  await js("document.getElementById('btn-export-pdf').click()");
  await sleep(900);
  const bare = await footerPixels();
  console.log('no-profile footer dark pixels per page:', bare.join(', '));
  if (bare.length !== 2 || bare.some((c) => c >= 80)) {
    throw new Error('footer drawn without a profile: ' + bare.join(','));
  }
  console.log('profile demo OK');
  app.quit();
}).catch((e) => { console.error(e); app.exit(1); });
`);

let cmd = electron;
let args = ['--no-sandbox', path.join(tmp, 'main.js')];
if (process.platform === 'linux' && !process.env.DISPLAY) {
  try { execFileSync('which', ['xvfb-run'], { stdio: 'pipe' }); args = ['-a', electron, ...args]; cmd = 'xvfb-run'; } catch (e) { /* try direct */ }
}
const res = spawnSync(cmd, args, { stdio: 'inherit', timeout: 120000 });
fs.rmSync(tmp, { recursive: true, force: true });
process.exit(res.status == null ? 1 : res.status);
