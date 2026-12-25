#!/usr/bin/env node
/* AI tools panel regression test (1.5 Issue 1) — headless Electron,
 * real renderer/ai.js + styles.css, mocked AI bridge (no network).
 * Supersedes test-ai-dialog-tabs.js: the panel is now ONE six-tool
 * row + ONE scope row (This page / Whole notebook / Page range
 * From-to) + ONE bottom area (chat log for Ask / Study advisor with
 * the shared input + Send, result for the other tools).
 * Asserts: streamed answers paint progressively (chunked bridge),
 * no duplicated tools/tabs, range text actually reaches
 * Summarize/Flashcards/Mind map/Ask/Advisor, This-page text (and
 * only this page) reaches Ask/Advisor with a matching scope hint
 * and placeholder, multi-turn chat history, results survive tool
 * switches, range clamping. Chat history + greeting are partitioned
 * per scope: switching scope mid-chat sends no prior-scope Q&A, the
 * greeting matches the new scope, switching back restores that
 * scope's conversation, and whole-notebook Ask/advisor payloads
 * carry every page. Switching to a textless scope disables the
 * shared input + Send and drops the old send handler, so a typed
 * question is neither fired into the detached log nor lost.
 * Screenshot: docs/shots/ai-panel.png
 * Usage: node tools/test-ai-panel.js */
'use strict';
const fs = require('fs'); const os = require('os'); const path = require('path');
const { spawnSync } = require('child_process');
const repo = path.join(__dirname, '..');
const electron = [process.env.ELECTRON_PATH,
  path.join(repo, 'node_modules', 'electron', 'dist', 'electron'),
  path.join(os.homedir(), 'workspace', 'mac-notes', 'node_modules', 'electron', 'dist', 'electron'),
].filter(Boolean).find((c) => fs.existsSync(c));
if (!electron) { console.error('No Electron binary found (set ELECTRON_PATH).'); process.exit(1); }
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ai-panel-'));
const page = `<!doctype html><html lang="en" data-theme="dark"><head><meta charset="utf-8">
<link rel="stylesheet" href="${path.join(repo, 'renderer', 'styles.css')}"></head>
<body><button id="btn-ai" class="pill-btn">AI</button><div id="modal-root"></div>
<script>
window.__calls = [];
window.__partial = [];
/* Chunked bridge: emit half the answer, record what the streaming
   bubble shows at that moment, then emit the rest. */
function streamify(name, full, onChunk) {
  return (async () => {
    if (onChunk) {
      var mid = Math.ceil(full.length / 2);
      onChunk(full.slice(0, mid));
      var live = document.querySelector('.ai-streaming');
      window.__partial.push({ name: name, dom: live ? live.textContent : '' });
      await new Promise(r => setTimeout(r, 30));
      onChunk(full.slice(mid));
    }
    return { text: full };
  })();
}
function rec(name, arg) { window.__calls.push({ name, arg: JSON.parse(JSON.stringify(arg == null ? null : arg)) }); }
window.macNotes = { ai: {
  status: async () => ({ configured: true, model: 'gemini-3.5-flash', providerLabel: 'Gemini' }),
  recognize: async (a) => { rec('recognize', typeof a); return { text: 'Recognized page text.' }; },
  summarize: async (a, onChunk) => { rec('summarize', a); return streamify('summarize', 'Summary body.\\n- **Key** point', onChunk); },
  chat: async (a, onChunk) => { rec('chat', a); return streamify('chat', 'Answer to: ' + a.question, onChunk); },
  flashcards: async (a) => { rec('flashcards', a); return { cards: [{ front: 'Q1', back: 'A1' }], quiz: [{ question: 'Pick', choices: ['x', 'y'], answerIndex: 0, explanation: 'x' }] }; },
  mindmap: async (a) => { rec('mindmap', a); return { map: { title: 'Topic', children: [{ label: 'Branch', children: [] }] } }; },
  advisor: async (a, onChunk) => { rec('advisor', a); return streamify('advisor', 'Plan: revise pages 3-8 today.', onChunk); },
} };
var pages = [];
for (var i = 1; i <= 8; i++) pages.push({ id: 'p' + i, strokes: [], texts: [{ text: 'Content of page ' + i }], aiText: '' });
var notebook = { meta: { id: 'nb1', title: 'DSA' }, pages: pages };
window.__notebook = notebook;
function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
function openModal(title, sub, wide) {
  var root = document.getElementById('modal-root'); root.innerHTML = '';
  var back = el('div', 'modal-backdrop'); var box = el('div', 'modal' + (wide ? ' wide' : ''));
  box.appendChild(el('h2', null, title));
  if (sub) box.appendChild(el('p', 'modal-sub', sub));
  var body = el('div', 'modal-body'); box.appendChild(body);
  var actions = el('div', 'modal-actions'); box.appendChild(actions);
  back.appendChild(box); root.appendChild(back);
  return { body: body, actions: actions, box: box, close: closeModal };
}
function closeModal() { document.getElementById('modal-root').innerHTML = ''; }
window.__deps = {
  el: el, openModal: openModal, closeModal: closeModal,
  toast: function (m) { window.__toast = m; },
  getNotebook: function () { return notebook; },
  getCurrentPage: function () { return notebook.pages[0]; },
  getPageIndex: function () { return 0; },
  compositePageCanvas: async function () { var c = document.createElement('canvas'); c.width = 10; c.height = 10; return c; },
  syncCurrentPage: function () {},
  onRecognized: function (t) { notebook.pages[0].aiText = t; },
  insertTextBox: function () {},
  onFlashcardSetsChanged: function () {},
};
</script>
<script src="${path.join(repo, 'renderer', 'ai.js')}"></script>
</body></html>`;
fs.writeFileSync(path.join(tmp, 'page.html'), page);
const main = `
const { app, BrowserWindow } = require('electron');
app.disableHardwareAcceleration();
app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: 980, height: 1250, show: true,
    webPreferences: { nodeIntegration: false, contextIsolation: false } });
  await win.loadFile(${JSON.stringify(path.join(tmp, 'page.html'))});
  const out = await win.webContents.executeJavaScript(\`(async () => {
    const sleep = (ms) => new Promise(r => setTimeout(r, ms));
    const R = {}; const fails = [];
    const ok = (name, cond, extra) => { R[name] = !!cond; if (!cond) fails.push(name + (extra ? ' :: ' + extra : '')); };
    window.MacNotesAI.init(window.__deps);
    document.getElementById('btn-ai').click();
    await sleep(120);
    const tools = [...document.querySelectorAll('.ai-tool')];
    ok('sixTools', tools.length === 6, tools.length);
    ok('toolLabels', tools.map(b => b.textContent).join('|') ===
      'Recognize handwriting|Summarize|Ask a question|Flashcards & quiz|Mind map|Study advisor',
      tools.map(b => b.textContent).join('|'));
    ok('noTabsNoDup', !document.querySelector('.ai-tab') && !document.querySelector('.ai-tabs'));
    ok('oneScopeRow', document.querySelectorAll('.ai-scope').length === 1);
    ok('threeScopes', document.querySelectorAll('[data-ai-scope]').length === 3);
    ok('oneBottomOneInputOneSend',
      document.querySelectorAll('.ai-bottom').length === 1 &&
      document.querySelectorAll('.ai-chat-input').length === 1 &&
      document.querySelectorAll('.ai-send').length === 1);
    ok('bannerModel', document.querySelector('.ai-banner').textContent.includes('gemini-3.5-flash'));
    const byTool = (id) => document.querySelector('[data-ai-tool="' + id + '"]');
    const byScope = (id) => document.querySelector('[data-ai-scope="' + id + '"]');
    const input = document.querySelector('.ai-chat-input');
    const send = document.querySelector('.ai-send');
    const resultOf = (id) => document.querySelector('[data-ai-result="' + id + '"]');
    ok('initialAskSelected', byTool('ask').classList.contains('selected'));
    ok('initialPlaceholder', input.placeholder === 'Ask about the whole notebook…', input.placeholder);
    ok('initialHint', document.querySelector('.ai-scope-hint').textContent ===
      'This chat uses the whole notebook.', document.querySelector('.ai-scope-hint').textContent);
    ok('greeting', resultOf('ask').textContent.includes('Ask me anything about the whole notebook'));
    // page range 3-8
    byScope('range').click();
    const [fromI, toI] = document.querySelectorAll('.ai-range-input');
    fromI.value = '3'; fromI.dispatchEvent(new Event('input', { bubbles: true }));
    fromI.dispatchEvent(new Event('change', { bubbles: true }));
    toI.value = '8'; toI.dispatchEvent(new Event('input', { bubbles: true }));
    toI.dispatchEvent(new Event('change', { bubbles: true }));
    await sleep(30);
    ok('rangePlaceholder', input.placeholder === 'Ask about pages 3–8…', input.placeholder);
    ok('rangeHint', document.querySelector('.ai-scope-hint').textContent ===
      'This chat uses pages 3–8 only.', document.querySelector('.ai-scope-hint').textContent);
    ok('rangeGreeting', resultOf('ask').textContent.includes('Ask me anything about pages 3–8') &&
      !resultOf('ask').textContent.includes('whole notebook'),
      resultOf('ask').textContent.slice(0, 80));
    // chat turn 1 + 2 (multi-turn history)
    input.value = 'What are the key ideas on pages 3-8?'; send.click(); await sleep(120);
    input.value = 'And the formulas?'; send.click(); await sleep(120);
    let chats = window.__calls.filter(c => c.name === 'chat');
    ok('chatCalls2', chats.length === 2, chats.length);
    ok('chatRangeText', chats[0].arg.text.includes('## Page 3') && chats[0].arg.text.includes('## Page 8') &&
      !chats[0].arg.text.includes('Content of page 2'), chats[0].arg.text.slice(0, 80));
    ok('chatHistory', chats[1].arg.history.length === 2, JSON.stringify(chats[1].arg.history));
    ok('chatBubbles', resultOf('ask').querySelectorAll('.ai-bubble.user').length === 2);
    const askBubbles = resultOf('ask').querySelectorAll('.ai-bubble').length;
    // summarize in range
    byTool('summarize').click(); await sleep(120);
    let sum = window.__calls.filter(c => c.name === 'summarize');
    ok('summarizeRange', sum.length === 1 && sum[0].arg.scope === 'range' &&
      sum[0].arg.text.includes('Content of page 5') && !sum[0].arg.text.includes('Content of page 1'));
    ok('summarizeHeading', resultOf('summarize').textContent.includes('Summary — pages 3–8'),
      resultOf('summarize').textContent.slice(0, 60));
    ok('inputDisabledForResultTool', input.disabled && send.disabled);
    ok('summarizeSelectedOnly', document.querySelectorAll('.ai-tool.selected').length === 1 &&
      byTool('summarize').classList.contains('selected'));
    // back to Ask: log preserved, no new call
    byTool('ask').click(); await sleep(60);
    ok('chatPreserved', resultOf('ask').querySelectorAll('.ai-bubble').length === askBubbles &&
      window.__calls.filter(c => c.name === 'chat').length === 2);
    ok('inputEnabledForChat', !input.disabled && !send.disabled);
    // mind map + flashcards in range
    byTool('mindmap').click(); await sleep(150);
    let mm = window.__calls.filter(c => c.name === 'mindmap');
    ok('mindmapRange', mm.length === 1 && mm[0].arg.scope === 'range');
    byTool('flashcards').click(); await sleep(150);
    let fc = window.__calls.filter(c => c.name === 'flashcards');
    ok('flashcardsRange', fc.length === 1 && fc[0].arg.scope === 'range' &&
      resultOf('flashcards').textContent.includes('Flashcards (1)'));
    // advisor chat in range
    byTool('advisor').click(); await sleep(150);
    ok('advisorSuggestions', resultOf('advisor').querySelectorAll('.ai-suggestion').length > 0);
    ok('advisorRangeGreeting', resultOf('advisor').textContent.includes('revision plan from pages 3–8'),
      resultOf('advisor').textContent.slice(0, 80));
    input.value = 'Make me a plan'; send.click(); await sleep(150);
    let adv = window.__calls.filter(c => c.name === 'advisor');
    ok('advisorRange', adv.length === 1 && adv[0].arg.text.includes('## Page 3') &&
      !adv[0].arg.text.includes('Content of page 2'));
    // this-page scope: Ask + advisor chat about the current page only
    byScope('page').click(); byTool('ask').click(); await sleep(30);
    ok('pageHint', document.querySelector('.ai-scope-hint').textContent ===
      'This chat uses this page only.', document.querySelector('.ai-scope-hint').textContent);
    ok('pagePlaceholder', input.placeholder === 'Ask about this page…', input.placeholder);
    ok('pageGreetingNoLeak', resultOf('ask').textContent.includes('Ask me anything about this page') &&
      !resultOf('ask').textContent.includes('key ideas') &&
      !resultOf('ask').textContent.includes('pages 3–8'),
      resultOf('ask').textContent.slice(0, 80));
    input.value = 'What is on this page?'; send.click(); await sleep(120);
    chats = window.__calls.filter(c => c.name === 'chat');
    ok('chatThisPageText', chats.length === 3 &&
      chats[2].arg.text.includes('Content of page 1') &&
      !chats[2].arg.text.includes('Content of page 2') &&
      !chats[2].arg.text.includes('## Page'), chats[2] && chats[2].arg.text);
    ok('chatPageHistoryNoLeak', chats[2].arg.history.length === 0 &&
      !JSON.stringify(chats[2].arg.history).includes('key ideas'),
      JSON.stringify(chats[2].arg.history));
    byTool('advisor').click(); await sleep(60);
    ok('advisorPageHint', document.querySelector('.ai-scope-hint').textContent ===
      'This chat uses this page only.', document.querySelector('.ai-scope-hint').textContent);
    ok('advisorPagePlaceholder', input.placeholder ===
      'Ask for a revision plan from this page, or what to study next…', input.placeholder);
    ok('advisorPageGreetingNoLeak',
      resultOf('advisor').textContent.includes('revision plan from this page') &&
      !resultOf('advisor').textContent.includes('Make me a plan'),
      resultOf('advisor').textContent.slice(0, 80));
    input.value = 'Plan from this page'; send.click(); await sleep(150);
    adv = window.__calls.filter(c => c.name === 'advisor');
    ok('advisorThisPageText', adv.length === 2 &&
      adv[1].arg.text.includes('Content of page 1') &&
      !adv[1].arg.text.includes('Content of page 2') &&
      !adv[1].arg.text.includes('## Page'), adv[1] && adv[1].arg.text);
    ok('advisorPageHistoryNoLeak', adv[1].arg.history.length === 0 &&
      !JSON.stringify(adv[1].arg.history).includes('Make me a plan'),
      JSON.stringify(adv[1].arg.history));
    // whole-notebook scope label again
    byScope('notebook').click(); byTool('ask').click(); await sleep(30);
    ok('notebookHint', document.querySelector('.ai-scope-hint').textContent ===
      'This chat uses the whole notebook.', document.querySelector('.ai-scope-hint').textContent);
    ok('notebookPlaceholder', input.placeholder === 'Ask about the whole notebook…', input.placeholder);
    ok('notebookGreetingNoLeak',
      resultOf('ask').textContent.includes('Ask me anything about the whole notebook') &&
      !resultOf('ask').textContent.includes('What is on this page?') &&
      !resultOf('ask').textContent.includes('key ideas'),
      resultOf('ask').textContent.slice(0, 80));
    input.value = 'Summarize everything briefly'; send.click(); await sleep(120);
    chats = window.__calls.filter(c => c.name === 'chat');
    ok('chatWholeNotebookText', chats.length === 4 &&
      chats[3].arg.text.includes('## Page 1') &&
      chats[3].arg.text.includes('Content of page 1') &&
      chats[3].arg.text.includes('## Page 8') &&
      chats[3].arg.text.includes('Content of page 8'),
      chats[3] && chats[3].arg.text.slice(0, 80));
    ok('chatNotebookHistoryNoLeak', chats[3].arg.history.length === 0,
      JSON.stringify(chats[3].arg.history));
    byTool('advisor').click(); await sleep(60);
    ok('advisorNotebookGreetingNoLeak',
      resultOf('advisor').textContent.includes('revision plan from the whole notebook') &&
      !resultOf('advisor').textContent.includes('Plan from this page') &&
      !resultOf('advisor').textContent.includes('Make me a plan'),
      resultOf('advisor').textContent.slice(0, 80));
    input.value = 'Plan for the whole notebook'; send.click(); await sleep(150);
    adv = window.__calls.filter(c => c.name === 'advisor');
    ok('advisorWholeNotebookText', adv.length === 3 &&
      adv[2].arg.text.includes('## Page 1') &&
      adv[2].arg.text.includes('Content of page 1') &&
      adv[2].arg.text.includes('## Page 8') &&
      adv[2].arg.text.includes('Content of page 8'),
      adv[2] && adv[2].arg.text.slice(0, 80));
    ok('advisorNotebookHistoryNoLeak', adv[2].arg.history.length === 0,
      JSON.stringify(adv[2].arg.history));
    // back to range 3-8: that scope's conversation is restored, and
    // its sent history holds only the range Q&A (multi-turn intact)
    byScope('range').click();
    fromI.value = '3'; fromI.dispatchEvent(new Event('change', { bubbles: true }));
    toI.value = '8'; toI.dispatchEvent(new Event('change', { bubbles: true }));
    byTool('ask').click(); await sleep(60);
    ok('rangeChatRestored', resultOf('ask').textContent.includes('key ideas') &&
      resultOf('ask').textContent.includes('And the formulas?') &&
      !resultOf('ask').textContent.includes('What is on this page?') &&
      !resultOf('ask').textContent.includes('Summarize everything'),
      resultOf('ask').textContent.slice(0, 120));
    input.value = 'One more range question'; send.click(); await sleep(120);
    chats = window.__calls.filter(c => c.name === 'chat');
    ok('chatRangeHistoryOnlyRange', chats.length === 5 &&
      chats[4].arg.history.length === 4 &&
      JSON.stringify(chats[4].arg.history).includes('key ideas') &&
      !JSON.stringify(chats[4].arg.history).includes('this page') &&
      !JSON.stringify(chats[4].arg.history).includes('everything'),
      JSON.stringify(chats[4] && chats[4].arg.history));
    byTool('advisor').click(); await sleep(60);
    ok('advisorRangeChatRestored', resultOf('advisor').textContent.includes('Make me a plan') &&
      !resultOf('advisor').textContent.includes('Plan from this page') &&
      !resultOf('advisor').textContent.includes('whole notebook'),
      resultOf('advisor').textContent.slice(0, 120));
    input.value = 'Extend the range plan'; send.click(); await sleep(150);
    adv = window.__calls.filter(c => c.name === 'advisor');
    ok('advisorRangeHistoryOnlyRange', adv.length === 4 &&
      adv[3].arg.history.length === 2 &&
      JSON.stringify(adv[3].arg.history).includes('Make me a plan') &&
      !JSON.stringify(adv[3].arg.history).includes('this page') &&
      !JSON.stringify(adv[3].arg.history).includes('whole notebook'),
      JSON.stringify(adv[3] && adv[3].arg.history));
    // recognize current page
    byTool('recognize').click(); await sleep(150);
    ok('recognizeRan', window.__calls.filter(c => c.name === 'recognize').length === 1 &&
      resultOf('recognize').textContent.includes('Recognized text'));
    // this-page scope summarize
    byScope('page').click(); byTool('summarize').click(); await sleep(120);
    sum = window.__calls.filter(c => c.name === 'summarize');
    ok('summarizeThisPage', sum.length === 2 && sum[1].arg.scope === 'page' &&
      sum[1].arg.text.includes('Content of page 1') && !sum[1].arg.text.includes('Content of page 5'));
    // whole notebook scope + range clamp (from 7 to 99 -> 7-8)
    byScope('range').click();
    fromI.value = '7'; fromI.dispatchEvent(new Event('change', { bubbles: true }));
    toI.value = '99'; toI.dispatchEvent(new Event('change', { bubbles: true }));
    await sleep(30);
    ok('rangeClamped', toI.value === '8', fromI.value + '-' + toI.value);
    // textless current page: whole-notebook Ask works, then switching
    // to This page cannot start a chat there. The shared input + Send
    // must disable and the old scope's send handler must be dropped,
    // so Send/Enter fire nothing and the typed question is not lost
    // into the detached whole-notebook log.
    window.__notebook.pages[0].texts = [];
    window.__notebook.pages[0].aiText = '';
    byScope('notebook').click(); byTool('ask').click(); await sleep(30);
    ok('textlessWholeStillChats', !input.disabled && !send.disabled &&
      document.querySelector('.ai-scope-hint').textContent ===
        'This chat uses the whole notebook.',
      resultOf('ask').textContent.slice(0, 80));
    input.value = 'Question typed before the scope switch';
    const chatsBeforeTextless = window.__calls.filter(c => c.name === 'chat').length;
    byScope('page').click(); await sleep(30);
    ok('textlessPageShowsNoText', resultOf('ask').textContent.includes('no text to work with yet'),
      resultOf('ask').textContent.slice(0, 120));
    ok('textlessPageDisablesChatChrome', input.disabled && send.disabled);
    ok('textlessPageKeepsQuestion', input.value === 'Question typed before the scope switch',
      input.value);
    send.click();
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await sleep(60);
    ok('textlessPageSendFiresNothing',
      window.__calls.filter(c => c.name === 'chat').length === chatsBeforeTextless &&
      input.value === 'Question typed before the scope switch' &&
      !resultOf('ask').textContent.includes('Question typed before the scope switch'),
      'chat calls=' + window.__calls.filter(c => c.name === 'chat').length +
        ' value=' + input.value);
    // switching back re-enables the chrome with the question intact,
    // and Send now fires exactly once for the whole notebook
    byScope('notebook').click(); await sleep(30);
    ok('textlessBackReenablesChatChrome', !input.disabled && !send.disabled &&
      input.value === 'Question typed before the scope switch', input.value);
    send.click(); await sleep(120);
    chats = window.__calls.filter(c => c.name === 'chat');
    ok('textlessBackSendFiresOnce', chats.length === chatsBeforeTextless + 1 &&
      chats[chats.length - 1].arg.question === 'Question typed before the scope switch' &&
      chats[chats.length - 1].arg.text.includes('Content of page 8') &&
      input.value === '',
      JSON.stringify(chats[chats.length - 1] && chats[chats.length - 1].arg.question));
    // streaming: the bubble showed a partial answer before the
    // bridge resolved, for Ask, Summarize and Study advisor; the
    // final bubbles/history above are the full text, no leftovers
    const partialOf = (name) => window.__partial.find(p => p.name === name);
    ok('streamChatPartial', !!partialOf('chat') &&
      partialOf('chat').dom.includes('Answer to:') &&
      !partialOf('chat').dom.includes('pages 3-8?'),
      JSON.stringify(window.__partial));
    ok('streamSummarizePartial', !!partialOf('summarize') &&
      partialOf('summarize').dom.includes('Summary body') &&
      !partialOf('summarize').dom.includes('Key'),
      JSON.stringify(window.__partial));
    ok('streamAdvisorPartial', !!partialOf('advisor') &&
      partialOf('advisor').dom.includes('Plan: revise') &&
      !partialOf('advisor').dom.includes('today'),
      JSON.stringify(window.__partial));
    ok('streamNoLeftoverBubble', !document.querySelector('.ai-streaming'));
    R.fails = fails;
    return R;
  })()\`);
  // screenshot in demo state: Ask + range 3-8
  const shotState = await win.webContents.executeJavaScript(\`(async () => {
    const sleep = (ms) => new Promise(r => setTimeout(r, ms));
    document.querySelector('[data-ai-scope="range"]').click();
    const [f, t] = document.querySelectorAll('.ai-range-input');
    f.value = '3'; f.dispatchEvent(new Event('change', { bubbles: true }));
    t.value = '8'; t.dispatchEvent(new Event('change', { bubbles: true }));
    document.querySelector('[data-ai-tool="ask"]').click();
    await sleep(80);
    return [...document.querySelectorAll('.ai-tool')].map(b=>b.dataset.aiTool+':'+b.className+':dis='+b.disabled).join(' ') + ' | hint=' + document.querySelector('.ai-scope-hint').textContent + ' | visible=' + [...document.querySelectorAll('.ai-tool-result')].filter(e=>!e.classList.contains('hidden')).map(e=>e.dataset.aiResult).join(',');
  })()\`);
  console.log('SHOTSTATE ' + shotState);
  await new Promise(r => setTimeout(r, 600));
  const img = await win.webContents.capturePage();
  fs.writeFileSync(${JSON.stringify(path.join(repo, 'docs', 'shots', 'ai-panel.png'))}, img.toPNG());
  console.log('RESULT ' + JSON.stringify(out));
  app.exit(out.fails && out.fails.length ? 1 : 0);
}).catch((e) => { console.error(e); app.exit(2); });
const fs = require('fs');
`;
fs.writeFileSync(path.join(tmp, 'main.js'), main);
const res = spawnSync('xvfb-run', ['-a', electron, '--no-sandbox', path.join(tmp, 'main.js')], { encoding: 'utf8', timeout: 90000 });
process.stdout.write(res.stdout || ''); process.stderr.write((res.stderr || '').slice(-2000));
process.exit(res.status == null ? 2 : res.status);
