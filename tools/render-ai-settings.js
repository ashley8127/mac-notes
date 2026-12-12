#!/usr/bin/env node
/* Render the Settings dialog scrolled to the AI section (real
   renderer/index.html + app.js + ai.js + styles.css, mocked preload
   bridge reporting a provisioned Gemini key — no network, no real
   key), in light and dark, plus the OpenAI-compatible provider
   selected, and Claude (Anthropic) selected + saved so the
   prominent Current model card names claude-sonnet-4-5.
   Headless Electron, like render-updater-settings.js.
   Usage: node tools/render-ai-settings.js [outDir]
   Writes docs/shots/ai-settings-{light,dark,openai,claude}.png */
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

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ai-settings-'));

// Mock bridge: just enough storage/organizer/updater for the home
// room + Settings to render, plus an AI status like main/ai.js
// returns for a provisioned Gemini key (hasKey only, never the key),
// with an OpenAI-compatible endpoint/model also saved.
fs.writeFileSync(path.join(tmp, 'preload.js'), `
const { contextBridge } = require('electron');
const bookcases = [
  { id: 'bc1', title: 'Study', palette: ['#102B53', '#50698D', '#CEB5D4', '#4E7AB1', '#7D9FC0'] },
];
let aiStatus = {
  configured: true, provider: 'gemini', providerLabel: 'Gemini',
  model: 'gemini-3.5-flash',
  endpoint: 'https://generativelanguage.googleapis.com/v1beta',
  hasKey: true, keyOptional: false, configFound: true, configProblem: null,
  configFile: 'ai-config.json',
  saved: {
    gemini: { endpoint: 'https://generativelanguage.googleapis.com/v1beta',
      model: 'gemini-3.5-flash', hasKey: true },
    claude: { endpoint: 'https://api.anthropic.com/v1',
      model: 'claude-sonnet-4-5', hasKey: true },
    openai: { endpoint: 'https://openrouter.ai/api/v1',
      model: 'meta-llama/llama-3.2-11b-vision-instruct', hasKey: true },
  },
  providers: {
    gemini: { label: 'Gemini',
      defaultEndpoint: 'https://generativelanguage.googleapis.com/v1beta',
      defaultModel: 'gemini-3.5-flash',
      modelOptions: ['gemini-3.5-flash', 'gemini-2.5-flash', 'gemini-2.5-pro', 'gemini-2.0-flash'] },
    claude: { label: 'Claude (Anthropic)',
      defaultEndpoint: 'https://api.anthropic.com/v1',
      defaultModel: 'claude-sonnet-4-5',
      modelOptions: ['claude-sonnet-4-5', 'claude-haiku-4-5', 'claude-opus-4-5', 'claude-sonnet-4-6'] },
    openai: { label: 'OpenAI-compatible',
      defaultEndpoint: 'https://api.openai.com/v1',
      defaultModel: 'gpt-4o-mini',
      modelOptions: ['gpt-4o-mini', 'gpt-4o', 'gpt-4.1-mini', 'gpt-4.1', 'o4-mini'] },
  },
};
contextBridge.exposeInMainWorld('macNotes', {
  storage: {
    listBookcases: async () => bookcases,
    listNotebooks: async () => [{ id: 'n1', title: 'DSA', pageCount: 24 }],
    getSettings: async () => ({ autoBackup: false, backupFolder: null, shortcuts: [], profilePromptDismissed: true }),
    saveSettings: async (s) => s,
    search: async () => [],
  },
  organizer: {
    listMonthNotes: async () => [],
    listEvents: async () => [],
    listReminders: async () => [],
    getPinboard: async () => ({ notes: [] }),
    getWhiteboard: async () => ({ strokes: [], texts: [], images: [] }),
  },
  dialog: {},
  export: {},
  ai: {
    status: async () => aiStatus,
    setKey: async () => aiStatus,
    setSettings: async (patch) => {
      const meta = aiStatus.providers[patch.provider];
      aiStatus = { ...aiStatus, configured: true, provider: patch.provider,
        providerLabel: meta.label, model: patch.model, endpoint: patch.endpoint,
        hasKey: true,
        saved: { ...aiStatus.saved,
          [patch.provider]: { endpoint: patch.endpoint, model: patch.model, hasKey: true } } };
      return aiStatus;
    },
    recognize: async () => ({ error: 'Demo only' }),
    summarize: async () => ({ error: 'Demo only' }),
    chat: async () => ({ error: 'Demo only' }),
    flashcards: async () => ({ error: 'Demo only' }),
  },
  updater: {
    getState: async () => ({ currentVersion: '0.5.0', hasToken: false, packaged: true,
      platform: 'darwin', installing: false, lastCheck: null }),
    check: async () => ({ status: 'up-to-date', currentVersion: '0.5.0' }),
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
    width: 1280, height: 1000, show: false,
    webPreferences: { offscreen: true, preload, contextIsolation: true, nodeIntegration: false },
  });
  async function openSettingsAtAi(theme) {
    await win.loadFile(path.join(repo, 'renderer', 'index.html'));
    await win.webContents.executeJavaScript(
      "localStorage.setItem('macnotes-theme', " + JSON.stringify(theme) + "); location.reload();");
    await sleep(900);
    await win.webContents.executeJavaScript("document.getElementById('btn-settings').click()");
    await sleep(600);
    await win.webContents.executeJavaScript(
      "document.querySelector('.ai-settings').scrollIntoView({block:'start'})");
    await sleep(350);
  }
  async function probe() {
    return win.webContents.executeJavaScript(\`(() => {
      const q = (s) => document.querySelector(s);
      const labels = [...document.querySelectorAll('.ai-setting-label')].map((e) => e.textContent);
      return {
        status: q('.ai-settings .settings-row .muted').textContent,
        labels,
        selectedProvider: (q('.ai-provider-row .choice.selected') || {}).textContent || '',
        endpoint: q('.ai-settings input[type=url]').value,
        model: q('.ai-settings select').value,
        customModel: q('.ai-custom-model').value,
        customVisible: !q('.ai-custom-model').classList.contains('hidden'),
        currentModel: (q('.ai-current-model-name') || {}).textContent || '',
        currentModelSub: (q('.ai-current-model .muted') || {}).textContent || '',
        keyValue: q('.ai-settings input[type=password]').value,
        keyPlaceholder: q('.ai-settings input[type=password]').placeholder,
      };
    })()\`);
  }
  async function shot(name) {
    const img = await win.webContents.capturePage();
    const out = path.join(outDir, name);
    fs.writeFileSync(out, img.toPNG());
    console.log(out, img.getSize().width + 'x' + img.getSize().height);
  }
  for (const theme of ['light', 'dark']) {
    await openSettingsAtAi(theme);
    const p = await probe();
    if (!/AI is set up/.test(p.status) || !/Gemini/.test(p.status)) {
      throw new Error(theme + ': AI status line wrong: ' + p.status);
    }
    if (p.selectedProvider !== 'Gemini') throw new Error(theme + ': provider = ' + p.selectedProvider);
    if (p.endpoint !== 'https://generativelanguage.googleapis.com/v1beta') {
      throw new Error(theme + ': endpoint = ' + p.endpoint);
    }
    if (p.model !== 'gemini-3.5-flash') throw new Error(theme + ': model = ' + p.model);
    if (!/Gemini · gemini-3\.5-flash/.test(p.currentModel) ||
        !/model AI tools use/.test(p.currentModelSub)) {
      throw new Error(theme + ': current-model card wrong: ' + p.currentModel + ' / ' + p.currentModelSub);
    }
    if (p.keyValue !== '' || !/key is saved/.test(p.keyPlaceholder)) {
      throw new Error(theme + ': key field must be blank with saved-key placeholder');
    }
    for (const label of ['Provider', 'API endpoint (base URL)', 'Model', 'API key']) {
      if (!p.labels.includes(label)) throw new Error(theme + ': missing field label ' + label);
    }
    await shot('ai-settings-' + theme + '.png');
    console.log(theme, 'gemini-defaults-ok');
  }
  // OpenAI-compatible selected: saved custom endpoint + custom model.
  await openSettingsAtAi('light');
  await win.webContents.executeJavaScript(
    "[...document.querySelectorAll('.ai-provider-row .choice')]" +
    ".find((b) => b.textContent === 'OpenAI-compatible').click()");
  await sleep(350);
  await win.webContents.executeJavaScript(
    "document.querySelector('.ai-settings').scrollIntoView({block:'start'})");
  await sleep(250);
  const p = await probe();
  if (p.selectedProvider !== 'OpenAI-compatible') throw new Error('openai: provider = ' + p.selectedProvider);
  if (p.endpoint !== 'https://openrouter.ai/api/v1') throw new Error('openai: endpoint = ' + p.endpoint);
  if (p.model !== '__custom__' || !p.customVisible ||
      p.customModel !== 'meta-llama/llama-3.2-11b-vision-instruct') {
    throw new Error('openai: custom model not shown: ' + JSON.stringify(p));
  }
  await shot('ai-settings-openai.png');
  console.log('openai custom-endpoint+model-ok');
  // Claude (Anthropic) selected, then saved: the Current model card
  // must prominently name claude-sonnet-4-5 as the model in use.
  await openSettingsAtAi('light');
  await win.webContents.executeJavaScript(
    "[...document.querySelectorAll('.ai-provider-row .choice')]" +
    ".find((b) => b.textContent === 'Claude (Anthropic)').click()");
  await sleep(350);
  let pc = await probe();
  if (pc.selectedProvider !== 'Claude (Anthropic)') throw new Error('claude: provider = ' + pc.selectedProvider);
  if (pc.endpoint !== 'https://api.anthropic.com/v1') throw new Error('claude: endpoint = ' + pc.endpoint);
  if (pc.model !== 'claude-sonnet-4-5') throw new Error('claude: model = ' + pc.model);
  if (!/Claude \\(Anthropic\\) · claude-sonnet-4-5/.test(pc.currentModel)) {
    throw new Error('claude: current-model card does not name the model: ' + pc.currentModel);
  }
  if (!/Not saved yet/.test(pc.currentModelSub) || !/gemini-3\.5-flash/.test(pc.currentModelSub)) {
    throw new Error('claude: unsaved-selection note wrong: ' + pc.currentModelSub);
  }
  await win.webContents.executeJavaScript(
    "[...document.querySelectorAll('.ai-settings-actions .pill-btn')]" +
    ".find((b) => b.textContent === 'Save AI settings').click()");
  await sleep(450);
  await win.webContents.executeJavaScript(
    "document.querySelector('.ai-settings').scrollIntoView({block:'start'})");
  await sleep(250);
  pc = await probe();
  if (!/Claude \\(Anthropic\\) · claude-sonnet-4-5/.test(pc.currentModel) ||
      !/model AI tools use/.test(pc.currentModelSub) ||
      !/API key saved/.test(pc.currentModelSub)) {
    throw new Error('claude: saved current-model card wrong: ' +
      pc.currentModel + ' / ' + pc.currentModelSub);
  }
  if (pc.keyValue !== '' || !/key is saved/.test(pc.keyPlaceholder)) {
    throw new Error('claude: key field must stay blank with saved-key placeholder');
  }
  await shot('ai-settings-claude.png');
  console.log('claude selected+saved, current-model card ok');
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
