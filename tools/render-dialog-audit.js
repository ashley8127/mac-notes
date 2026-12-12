#!/usr/bin/env node
/* Dialog alignment audit + screenshots (real renderer, mocked bridge).
 *
 * Opens every dialog/modal/panel type in the app in headless Electron,
 * screenshots each state, and measures control geometry in the page:
 *   - controls clipped by / overflowing their dialog horizontally
 *   - buttons/inputs/selects sharing a row with unequal heights or
 *     tops/bottoms that do not line up
 *   - row-final controls whose right edge misses the dialog content
 *     right edge (and row-first / field controls missing the left edge)
 *   - checkbox right edge + vertical centring in its row
 *   - modal scrollbar gutter crowding the content / dialog edge
 *   - shortcut rows: label/select/key columns lining up across rows
 *   - grid cells (palette/cover/paper/sticker/overview) equal per row
 *
 * Usage: node tools/render-dialog-audit.js [outDir] [prefix]
 *   outDir defaults to docs/shots, prefix to "dialog-".
 * Exits non-zero when any measured misalignment is found.
 */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync, spawnSync } = require('child_process');

const repo = path.join(__dirname, '..');
const outDir = path.resolve(process.argv[2] || path.join(repo, 'docs', 'shots'));
const prefix = process.argv[3] || 'dialog-';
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

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dialog-audit-'));

// Mock bridge: rich enough for every dialog, worst-case Settings
// (update waiting, token saved, AI configured -> both Remove buttons
// visible, auto-backup on, some shortcuts assigned).
fs.writeFileSync(path.join(tmp, 'preload.js'), `
const { contextBridge } = require('electron');
const bookcases = [
  { id: 'bc1', title: 'Study', paletteId: null,
    palette: ['#102B53', '#50698D', '#CEB5D4', '#4E7AB1', '#7D9FC0'] },
  { id: 'bc2', title: 'My Bookshelf', paletteId: null,
    palette: ['#C65D7B', '#EFA8BE', '#F9E8EE', '#F3C6D3', '#E88CA0'] },
  { id: 'bc3', title: 'Sketches & ideas', paletteId: null,
    palette: ['#2F9E44', '#94D82D', '#E9FAC8', '#66A80F', '#B2F2BB'] },
  { id: 'bc4', title: 'Archive', paletteId: null,
    palette: ['#7048E8', '#9775FA', '#E5DBFF', '#5F3DC4', '#B197FC'] },
  { id: 'bc5', title: 'Recipes', paletteId: null,
    palette: ['#E8590C', '#FFA94D', '#FFF4E6', '#D9480F', '#FFD8A8'] },
  { id: 'bc6', title: 'Languages', paletteId: null,
    palette: ['#1971C2', '#74C0FC', '#E7F5FF', '#1864AB', '#A5D8FF'] },
  { id: 'bc7', title: 'Music', paletteId: null,
    palette: ['#A61E4D', '#F783AC', '#FFF0F6', '#862E9C', '#E599F7'] },
  { id: 'bc8', title: 'Travel', paletteId: null,
    palette: ['#0B7285', '#66D9E8', '#E3FAFC', '#1098AD', '#99E9F2'] },
  { id: 'bc9', title: 'Old notes', paletteId: null,
    palette: ['#5F3DC4', '#9775FA', '#F3F0FF', '#7048E8', '#B197FC'] },
];
const notebooks = {
  bc1: [
    { id: 'n1', title: 'DSA', pageCount: 24, cover: { style: 'classic', color: '#50698D' },
      paper: { template: 'grid', pattern: 'dots' } },
    { id: 'n2', title: 'OOP in C++', pageCount: 18, cover: { style: 'floral', color: '#CEB5D4' },
      paper: { template: 'lined', pattern: null } },
    { id: 'n3', title: 'Macroeconomics', pageCount: 31, cover: { style: 'stripes', color: '#4E7AB1' },
      paper: { template: 'blank', pattern: null } },
    { id: 'nlock', title: 'Private journal', pageCount: 7, locked: true,
      cover: { style: 'minimal', color: '#102B53' }, paper: { template: 'lined', pattern: null } },
  ],
  bc2: [{ id: 'n4', title: 'Poems', pageCount: 5, cover: { style: 'dots', color: '#EFA8BE' },
          paper: { template: 'blank', pattern: null } }],
  bc3: [], bc4: [], bc5: [], bc6: [], bc7: [], bc8: [], bc9: [],
};
const wavy = (y, x1, color) => ({ tool: 'pen', color: color || '#33526e', size: 3,
  points: Array.from({ length: 25 }, (_, k) => ({
    x: 72 + (x1 - 72) * k / 24, y: y + Math.sin(k / 2.4) * 4, p: 0.65 })) });
const pages = Array.from({ length: 8 }, (_, i) => ({
  id: 'p' + (i + 1), kind: 'blank', template: i % 2 ? 'lined' : 'grid', pattern: null,
  strokes: i === 0 ? [wavy(170, 640), wavy(215, 690), wavy(260, 560, '#8a4b6e'),
                      wavy(330, 660), wavy(375, 610), wavy(445, 680, '#2e7d6b')] : [],
  texts: i === 0 ? [{ x: 60, y: 60, w: 660, size: 22, color: '#2B2135',
      text: 'DSA revision — Big-O notation' },
    { x: 60, y: 105, w: 660, size: 16, color: '#5b4a63',
      text: 'How running time grows with input size: O(1), O(log n), O(n), O(n log n), O(n^2).' }] : [],
  images: [], stickers: [],
  bookmark: i === 1 ? '#FF6B6B' : null, title: null,
}));
const updaterState = {
  currentVersion: '0.5.0', packaged: true,
  platform: 'darwin', installing: false,
  lastCheck: {
    status: 'update-available', currentVersion: '0.5.0', latestVersion: '0.6.0',
    releaseName: 'MacNotes 0.6.0',
    notes: 'Room zones, vinyl music, AI tools, Drive backup and more. No GitHub token needed.',
    publishedAt: '2026-12-13T00:00:00Z', checkedAt: '2026-12-13T00:00:00Z',
    asset: { name: 'MacNotes-0.6.0-arm64-mac.zip', size: 264241152 },
  },
};
const today = new Date();
const ym = today.toISOString().slice(0, 7);
const dstr = (d) => ym + '-' + String(d).padStart(2, '0');
contextBridge.exposeInMainWorld('macNotes', {
  storage: {
    listBookcases: async () => bookcases,
    listNotebooks: async (bcId) => notebooks[bcId] || [],
    getNotebook: async (bcId, nbId) => {
      if (nbId === 'nlock') throw new Error('Notebook is locked');
      const nb = (notebooks[bcId] || []).find((n) => n.id === nbId) || notebooks.bc1[0];
      return { meta: { id: nb.id, title: nb.title, kind: 'notebook',
                       cover: nb.cover, paper: nb.paper, pageOrder: pages.map((p) => p.id) },
               pages: JSON.parse(JSON.stringify(pages)) };
    },
    savePage: async () => ({}),
    getSettings: async () => ({ autoBackup: true, backupFolder: null, profilePromptDismissed: true, shortcuts: [
      { key: 'Ctrl+Z', action: 'undo' }, { key: 'Ctrl+Shift+Z', action: 'redo' },
      { key: 'P', action: 'pen' },
    ] }),
    saveSettings: async (s) => s,
    exportLibrary: async () => ({ canceled: true }),
    search: async (q) => {
      const all = Object.entries(notebooks).flatMap(([bcId, list]) =>
        list.map((nb) => ({ bcId, nbId: nb.id, nbTitle: nb.title,
                            bcTitle: (bookcases.find((b) => b.id === bcId) || {}).title,
                            snippet: nb.title })));
      return all.filter((r) => r.nbTitle.toLowerCase().includes(String(q).toLowerCase()));
    },
    listPageVersions: async () => [
      { id: 'v2', createdAt: '2026-12-12T14:30:00Z' },
      { id: 'v1', createdAt: '2026-12-11T09:05:00Z' },
    ],
    restorePageVersion: async () => ({}),
    setNotebookPassword: async () => ({}),
    unlockNotebook: async () => false,
    createBookcase: async () => ({}), renameBookcase: async () => ({}),
    deleteBookcase: async () => ({}), setBookcasePalette: async () => ({}),
    createNotebook: async () => ({ id: 'nx' }), renameNotebook: async () => ({}),
    deleteNotebook: async () => ({}), setNotebookCover: async () => ({}),
    setNotebookPaper: async () => ({}), setPageTemplate: async () => ({}),
    setPageBookmark: async () => ({}), importPdfBook: async () => ({}),
    getBookPdf: async () => ({}), addPage: async () => ({}),
    deletePage: async () => ({}), movePage: async () => ({}),
    insertPage: async () => ({}), saveAsset: async () => 'assets/x',
    readAsset: async () => '',
  },
  organizer: {
    getDayNote: async () => ({ text: 'ESP final 09:00 — bring student card' }),
    saveDayNote: async () => ({}),
    listMonthNotes: async () => [{ date: dstr(13), text: 'ESP final' },
                                 { date: dstr(16), text: 'OOP final' }],
    listEvents: async () => [
      { id: 'e1', date: dstr(today.getDate()), time: '09:00', title: 'ESP final exam' },
      { id: 'e2', date: dstr(today.getDate()), time: '14:00', title: 'Revise OOP chapters 2-3' },
    ],
    addEvent: async () => ({}), updateEvent: async () => ({}), deleteEvent: async () => ({}),
    listReminders: async () => [
      { id: 'r1', text: 'Print OOP cheat sheet', due: '2026-12-15T20:00:00', done: false },
      { id: 'r2', text: 'Charge the Deco 640 pen', due: null, done: true },
      { id: 'r3', text: 'Back up the library before the OS exam', due: '2026-12-19T21:00:00', done: false },
    ],
    addReminder: async () => ({}), toggleReminder: async () => ({}), deleteReminder: async () => ({}),
    getPinboard: async () => ({ notes: [
      { id: 'pin1', text: 'Revise OOP: classes, inheritance, polymorphism', color: '#FFF3BF',
        x: 36, y: 30, strokes: [] },
      { id: 'pin2', text: 'OS exam Sun 20 Dec 09:00', color: '#D3F9D8', x: 250, y: 44, strokes: [] },
      { id: 'pin3', text: '', color: '#FFFFFF', x: 470, y: 34, strokes: [],
        image: { dataUrl: 'data:image/svg+xml;utf8,' + encodeURIComponent(
          '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="200">' +
          '<rect width="300" height="200" fill="#CEB5D4"/>' +
          '<circle cx="90" cy="70" r="34" fill="#FFF3BF"/>' +
          '<rect y="140" width="300" height="60" fill="#50698D"/></svg>') } },
    ] }),
    savePinboard: async () => ({}), addPinNote: async () => ({}),
    addPinPicture: async () => ({}), updatePinNote: async () => ({}),
    deletePinNote: async () => ({}),
    getWhiteboard: async () => ({
      strokes: [wavy(230, 760), wavy(285, 700, '#8a4b6e'), wavy(340, 800, '#2e7d6b'),
                wavy(430, 660), wavy(485, 720)],
      texts: [{ x: 72, y: 120, text: 'OOP revision plan', color: '#2B2135', fontSize: 34 },
              { x: 72, y: 168, text: 'Classes · inheritance · polymorphism · templates',
                color: '#5b4a63', fontSize: 22 }],
      images: [], camera: { x: 0, y: 0, zoom: 1 } }),
    saveWhiteboard: async () => ({}),
  },
  dialog: { openPdf: async () => ({ canceled: true }),
            openImage: async () => ({ canceled: true }) },
  export: { savePng: async () => ({}), notebookPdf: async () => ({}) },
  updater: {
    getState: async () => updaterState,
    check: async () => updaterState.lastCheck,
    install: async () => ({ status: 'error', message: 'Demo only' }),
    onProgress: () => () => {},
    onState: () => () => {},
  },
  ai: {
    status: async () => ({ configured: true, model: 'gemini-3.5-flash' }),
    setKey: async () => ({ configured: true, model: 'gemini-3.5-flash' }),
    recognize: async () => ({ text: 'demo' }),
    summarize: async () => ({ text: 'demo' }),
    chat: async () => ({ text: 'Big-O describes the upper bound of growth: O(1) constant, O(n) linear, O(n log n) typical sorting.' }),
    flashcards: async () => ({
      cards: [
        { front: 'What does Big-O notation describe?', back: 'The upper bound of how running time or memory grows as input size grows.' },
        { front: 'Average complexity of quicksort?', back: 'O(n log n)' },
      ],
      quiz: [{ question: 'Which is the fastest-growing complexity?',
               choices: ['O(log n)', 'O(n)', 'O(n log n)', 'O(n^2)'], answerIndex: 3,
               explanation: 'Quadratic growth outruns the others.' }],
    }),
  },
});
`);

// In-page geometry audit. Returns {title, issues:[...]} for the open
// modal (preferred) or zone panel.
const AUDIT_JS = `
(function () {
  var TOL = 1.6;
  var issues = [];
  var root = document.querySelector('.modal') ||
    document.querySelector('.zone-panel:not(.hidden)');
  if (!root) return { title: '(none)', issues: ['no modal/panel open'] };
  var rr = root.getBoundingClientRect();
  var titleEl = root.querySelector('h2');
  var title = titleEl ? titleEl.textContent.trim() : root.id;
  var contentLeft = titleEl ? titleEl.getBoundingClientRect().left : rr.left + 20;
  var padL = contentLeft - rr.left;
  var contentRight = rr.right - padL;
  function r2(n) { return Math.round(n * 10) / 10; }
  function name(el) {
    var t = (el.textContent || el.placeholder || el.value || el.title || '').trim()
      .replace(/\\s+/g, ' ').slice(0, 34);
    return el.tagName.toLowerCase() + (el.className && typeof el.className === 'string'
      ? '.' + el.className.trim().split(/\\s+/).join('.') : '') + (t ? ' "' + t + '"' : '');
  }
  function vis(el) {
    var r = el.getBoundingClientRect();
    var cs = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && cs.display !== 'none' &&
      cs.visibility !== 'hidden' && !el.classList.contains('hidden');
  }
  // Two-column field grids (Drive settings, custom-paper margins):
  // each field aligns to its column edges, not the full content width.
  function expectedEdges(el) {
    var grid = el.closest ? el.closest('.drive-grid, .margin-grid') : null;
    var field = el.classList && el.classList.contains('field') ? el
      : (el.closest ? el.closest('.field') : null);
    if (!grid || !field || field.parentElement !== grid) {
      return { left: contentLeft, right: contentRight };
    }
    var gr = grid.getBoundingClientRect();
    var gap = 12;
    var colW = (gr.width - gap) / 2;
    var idx = Array.prototype.indexOf.call(grid.children, field);
    var left = gr.left + (idx % 2) * (colW + gap);
    return { left: left, right: left + colW };
  }
  // Controls clipped by the dialog's horizontal edges.
  root.querySelectorAll('button, input, select, textarea').forEach(function (el) {
    if (!vis(el)) return;
    var r = el.getBoundingClientRect();
    if (r.left < rr.left + 4 || r.right > rr.right - 4) {
      issues.push('clipped/overflowing dialog edge: ' + name(el) +
        ' [' + r2(r.left) + '..' + r2(r.right) + '] vs dialog [' +
        r2(rr.left) + '..' + r2(rr.right) + ']');
    }
  });
  // Rows of controls: equal heights + shared top/bottom on one line,
  // right edge of the last control on the content right edge.
  var ROWS = '.settings-row, .shortcut-slot, .updater-token-row, .modal-actions, .row-gap,' +
    ' .bc-nb-row, .v-row, .event-form, .remind-form, .pin-draw-tools, .ai-chat-form';
  root.querySelectorAll(ROWS).forEach(function (row) {
    if (!vis(row)) return;
    var ctrls = Array.prototype.filter.call(
      row.querySelectorAll(':scope > button, :scope > input, :scope > select'),
      vis);
    if (!ctrls.length) return;
    var rects = ctrls.map(function (c) { return c.getBoundingClientRect(); });
    var sameLine = rects.every(function (r) { return Math.abs(r.top - rects[0].top) < 24; });
    if (sameLine && ctrls.length > 1) {
      var hs = rects.map(function (r) { return r.height; });
      var nonCheck = ctrls.filter(function (c) { return c.type !== 'checkbox'; });
      var nh = nonCheck.map(function (c) { return c.getBoundingClientRect().height; });
      if (nh.length > 1 && Math.max.apply(null, nh) - Math.min.apply(null, nh) > TOL) {
        issues.push('unequal control heights in ' + name(row) + ': ' +
          ctrls.map(function (c, i) { return name(c) + '=' + r2(rects[i].height) + 'px'; }).join(', '));
      }
      var tops = nonCheck.map(function (c) { return c.getBoundingClientRect().top; });
      var bots = nonCheck.map(function (c) { return c.getBoundingClientRect().bottom; });
      if (tops.length > 1 &&
          (Math.max.apply(null, tops) - Math.min.apply(null, tops) > TOL ||
           Math.max.apply(null, bots) - Math.min.apply(null, bots) > TOL)) {
        issues.push('control tops/bottoms misaligned in ' + name(row) + ': ' +
          ctrls.map(function (c, i) {
            return name(c) + ' top=' + r2(rects[i].top) + ' bottom=' + r2(rects[i].bottom);
          }).join(', '));
      }
    }
    if (sameLine && !row.classList.contains('remind-form') &&
        !row.classList.contains('event-form') &&
        !row.classList.contains('bc-nb-row') && !row.classList.contains('v-row') &&
        !row.classList.contains('row-gap')) {
      var last = rects[rects.length - 1];
      if (Math.abs(last.right - contentRight) > TOL) {
        issues.push('right edge off content edge in ' + name(row) + ': last control ' +
          name(ctrls[ctrls.length - 1]) + ' right=' + r2(last.right) +
          ', content right=' + r2(contentRight) + ' (delta ' + r2(last.right - contentRight) + ')');
      }
    }
    // Checkbox: right edge on content edge (or left edge on its
    // two-column field edge), centred in the row.
    ctrls.forEach(function (c, i) {
      if (c.type !== 'checkbox') return;
      var rowR = row.getBoundingClientRect();
      if (row.closest && row.closest('.drive-grid, .margin-grid')) {
        if (Math.abs(rects[i].left - rowR.left) > TOL) {
          issues.push('checkbox left edge off its field column: ' + r2(rects[i].left) +
            ' vs field left ' + r2(rowR.left));
        }
      } else if (Math.abs(rects[i].right - contentRight) > TOL) {
        issues.push('checkbox right edge off: ' + r2(rects[i].right) +
          ' vs content right ' + r2(contentRight));
      }
      var dc = Math.abs((rects[i].top + rects[i].bottom) / 2 - (rowR.top + rowR.bottom) / 2);
      if (dc > TOL) issues.push('checkbox not vertically centred in its row (off by ' + r2(dc) + 'px)');
    });
  });
  // Left edges: settings-row text, field labels/inputs, row-gap first
  // button, token row input, updater status/help boxes.
  root.querySelectorAll('.settings-row, .field, .updater-status, .updater-help,' +
      ' .ai-banner, .ai-result, .bc-nb-row, .v-row').forEach(function (el) {
    if (!vis(el)) return;
    var r = el.getBoundingClientRect();
    var exp = expectedEdges(el);
    if (Math.abs(r.left - exp.left) > TOL || Math.abs(r.right - exp.right) > TOL) {
      issues.push('block edges off content edges: ' + name(el) + ' [' + r2(r.left) +
        '..' + r2(r.right) + '] vs content [' + r2(exp.left) + '..' + r2(exp.right) + ']');
    }
  });
  root.querySelectorAll('.modal-body .row-gap, .cal-detail .row-gap').forEach(function (row) {
    if (!vis(row)) return;
    var first = row.firstElementChild;
    if (first && /^(BUTTON|INPUT|SELECT)$/.test(first.tagName) && vis(first) &&
        !row.classList.contains('ai-study-nav')) {
      var r = first.getBoundingClientRect();
      // A row-gap inside the calendar detail follows the panel padding;
      // inside a two-column field grid it follows its column edge.
      var expLeft = expectedEdges(row).left;
      if (Math.abs(r.left - expLeft) > TOL) {
        issues.push('row-gap first control left edge off: ' + name(first) +
          ' left=' + r2(r.left) + ' vs content left ' + r2(expLeft));
      }
    }
  });
  root.querySelectorAll('.field > input, .field > textarea').forEach(function (el) {
    if (!vis(el)) return;
    var r = el.getBoundingClientRect();
    var exp = expectedEdges(el);
    if (Math.abs(r.left - exp.left) > TOL || Math.abs(r.right - exp.right) > TOL) {
      issues.push('field input edges off: ' + name(el) + ' [' + r2(r.left) + '..' +
        r2(r.right) + '] vs content [' + r2(exp.left) + '..' + r2(exp.right) + ']');
    }
  });
  // AI key row: input (inside .grow) vs Save/Remove buttons.
  var keyRow = root.querySelector('.ai-key-row');
  if (keyRow && vis(keyRow)) {
    var input = keyRow.querySelector('input');
    var btns = Array.prototype.filter.call(keyRow.querySelectorAll(':scope > button'), vis);
    if (input && btns.length) {
      var ir = input.getBoundingClientRect();
      btns.forEach(function (b) {
        var br = b.getBoundingClientRect();
        if (Math.abs(br.height - ir.height) > TOL || Math.abs(br.bottom - ir.bottom) > TOL) {
          issues.push('AI key input vs ' + name(b) + ': input h=' + r2(ir.height) +
            ' bottom=' + r2(ir.bottom) + ', button h=' + r2(br.height) +
            ' bottom=' + r2(br.bottom));
        }
      });
      if (Math.abs(ir.left - contentLeft) > TOL) {
        issues.push('AI key input left edge off: ' + r2(ir.left) + ' vs ' + r2(contentLeft));
      }
    }
  }
  // Shortcut columns line up across all 8 rows.
  var slots = Array.prototype.filter.call(root.querySelectorAll('.shortcut-slot'), vis);
  if (slots.length > 1) {
    ['b', 'select', '.shortcut-key'].forEach(function (sel) {
      var lefts = slots.map(function (s) {
        var el = s.querySelector(sel); return el ? el.getBoundingClientRect().left : null;
      }).filter(function (v) { return v != null; });
      var rights = slots.map(function (s) {
        var el = s.querySelector(sel); return el ? el.getBoundingClientRect().right : null;
      }).filter(function (v) { return v != null; });
      if (Math.max.apply(null, lefts) - Math.min.apply(null, lefts) > TOL ||
          Math.max.apply(null, rights) - Math.min.apply(null, rights) > TOL) {
        issues.push('shortcut column "' + sel + '" edges vary across rows: lefts ' +
          lefts.map(r2).join(',') + ' rights ' + rights.map(r2).join(','));
      }
    });
  }
  // Scrollbar gutter: content must not crowd it, and it must not sit
  // flush against the dialog edge.
  var body = root.querySelector('.modal-body');
  if (body && body.scrollHeight > body.clientHeight + 1) {
    var gutter = body.offsetWidth - body.clientWidth;
    var br2 = body.getBoundingClientRect();
    if (gutter > 0) {
      var sbLeft = br2.right - gutter;
      if (sbLeft - contentRight < 6) {
        issues.push('scrollbar crowds content: scrollbar left=' + r2(sbLeft) +
          ', content right=' + r2(contentRight) + ' (gap ' + r2(sbLeft - contentRight) + 'px)');
      }
      if (rr.right - br2.right < 10) {
        issues.push('scrollbar flush with dialog edge: gap ' + r2(rr.right - br2.right) + 'px');
      }
    }
  }
  // Grids: equal cell widths/heights within each visual row.
  ['.palette-option', '.cover-choice', '.paper-choice', '.sticker-grid button',
   '.washi-choice', '.overview-cell'].forEach(function (sel) {
    var cells = Array.prototype.filter.call(root.querySelectorAll(sel), vis);
    if (cells.length < 2) return;
    var byTop = {};
    cells.forEach(function (c) {
      var r = c.getBoundingClientRect();
      var key = Math.round(r.top / 8);
      (byTop[key] = byTop[key] || []).push({ c: c, r: r });
    });
    Object.values(byTop).forEach(function (rowCells) {
      if (rowCells.length < 2) return;
      var ws = rowCells.map(function (x) { return x.r.width; });
      var hs = rowCells.map(function (x) { return x.r.height; });
      if (Math.max.apply(null, ws) - Math.min.apply(null, ws) > TOL ||
          Math.max.apply(null, hs) - Math.min.apply(null, hs) > TOL) {
        issues.push('grid ' + sel + ' row cells unequal: widths ' +
          ws.map(r2).join(',') + ' heights ' + hs.map(r2).join(','));
      }
    });
  });
  // Colour swatch row: dots + custom colour input same size/line.
  root.querySelectorAll('.color-row').forEach(function (row) {
    if (!vis(row)) return;
    var kids = Array.prototype.filter.call(row.children, vis);
    if (kids.length < 2) return;
    var rects = kids.map(function (c) { return c.getBoundingClientRect(); });
    var hs = rects.map(function (r) { return r.height; });
    var tops = rects.map(function (r) { return r.top; });
    if (Math.max.apply(null, hs) - Math.min.apply(null, hs) > TOL ||
        Math.max.apply(null, tops) - Math.min.apply(null, tops) > TOL) {
      issues.push('colour row items unequal/misaligned: heights ' + hs.map(r2).join(',') +
        ' tops ' + tops.map(r2).join(','));
    }
    if (Math.abs(rects[0].left - contentLeft) > TOL) {
      issues.push('colour row first swatch left edge off: ' + r2(rects[0].left) +
        ' vs content left ' + r2(contentLeft));
    }
  });
  // Pin-draw: canvas/tools/colours share edges with the footer buttons.
  var pin = root.querySelector('.pin-draw');
  if (pin && vis(pin)) {
    var pr = pin.getBoundingClientRect();
    if (Math.abs(pr.left - contentLeft) > TOL || Math.abs(pr.right - contentRight) > TOL) {
      issues.push('pin-draw edges off content edges: [' + r2(pr.left) + '..' + r2(pr.right) +
        '] vs [' + r2(contentLeft) + '..' + r2(contentRight) + ']');
    }
  }
  return { title: title, issues: issues };
})()
`;

fs.writeFileSync(path.join(tmp, 'main.js'), `
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const repo = ${JSON.stringify(repo)};
const outDir = ${JSON.stringify(outDir)};
const prefix = ${JSON.stringify(prefix)};
const preload = ${JSON.stringify(path.join(tmp, 'preload.js'))};
const AUDIT_JS = ${JSON.stringify(AUDIT_JS)};
app.disableHardwareAcceleration();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
let win;
async function js(code) { return win.webContents.executeJavaScript(code); }
async function shot(name) {
  await sleep(320);
  const audit = await js(AUDIT_JS);
  const img = await win.webContents.capturePage();
  const out = path.join(outDir, prefix + name + '.png');
  fs.writeFileSync(out, img.toPNG());
  console.log('SHOT ' + name + ' "' + audit.title + '" ' +
    img.getSize().width + 'x' + img.getSize().height +
    (audit.issues.length ? ' ISSUES ' + audit.issues.length : ' ok'));
  audit.issues.forEach((i) => { console.log('  ! ' + i); failures++; });
}
async function shotPlain(name) {
  await sleep(420);
  const img = await win.webContents.capturePage();
  const out = path.join(outDir, prefix + name + '.png');
  fs.writeFileSync(out, img.toPNG());
  console.log('SHOT ' + name + ' (inside view) ' +
    img.getSize().width + 'x' + img.getSize().height + ' ok');
}
async function clickText(text, scope) {
  const ok = await js(\`(function () {
    var root = document.querySelector(\${JSON.stringify(scope || '.modal')}) || document;
    var btns = Array.prototype.slice.call(root.querySelectorAll('button'));
    var b = btns.find(function (x) { return x.textContent.trim() === \${JSON.stringify(text)}; }) ||
      btns.find(function (x) { return x.textContent.includes(\${JSON.stringify(text)}); });
    if (!b) return false; b.click(); return true;
  })()\`);
  if (!ok) throw new Error('button not found: ' + text);
  await sleep(420);
}
async function clickZone(id) {
  const ok = await js(\`(function () {
    var zones = window.PixelHome._zones();
    var z = zones.find(function (x) { return x.id === \${JSON.stringify(id)}; }) ||
      zones.find(function (x) { return x.id.indexOf(\${JSON.stringify(id)}) === 0; });
    if (!z) return 'no zone ' + \${JSON.stringify(id)} + ' in ' +
      zones.map(function (x) { return x.id; }).join(',');
    var canvas = document.getElementById('pixel-canvas');
    var r = canvas.getBoundingClientRect();
    var cx = r.left + (z.x + Math.min(5, z.w / 2)) / window.PixelHome.W * r.width;
    var cy = r.top + (z.y + Math.min(5, z.h / 2)) / window.PixelHome.H * r.height;
    canvas.dispatchEvent(new MouseEvent('click',
      { clientX: cx, clientY: cy, bubbles: true }));
    return 'ok';
  })()\`);
  if (ok !== 'ok') throw new Error('clickZone ' + id + ': ' + ok);
  await sleep(480);
}
async function scrollModal(frac) {
  await js(\`(function () {
    var b = document.querySelector('.modal-body');
    if (b) b.scrollTop = (b.scrollHeight - b.clientHeight) * \${frac};
  })()\`);
  await sleep(260);
}
async function closeModal() {
  await js("document.getElementById('modal-root').innerHTML = ''");
  await sleep(200);
}
async function load(theme) {
  await win.loadFile(path.join(repo, 'renderer', 'index.html'));
  await js("localStorage.setItem('macnotes-theme', " + JSON.stringify(theme) + "); location.reload();");
  await sleep(1100);
}
async function searchOpen(q) {
  await js(\`(function () {
    var input = document.getElementById('search-input');
    input.value = \${JSON.stringify(q)};
    input.dispatchEvent(new Event('input', { bubbles: true }));
  })()\`);
  await sleep(650);
  const ok = await js(\`(function () {
    var item = document.querySelector('.search-item');
    if (!item) return false; item.click(); return true;
  })()\`);
  if (!ok) throw new Error('search result not found for ' + q);
  await sleep(700);
}
app.whenReady().then(async () => {
  win = new BrowserWindow({
    width: 1280, height: 900, show: false,
    webPreferences: { offscreen: true, preload, contextIsolation: true, nodeIntegration: false },
  });

  win.webContents.on('console-message', (e, level, message) => {
    if (level >= 2) console.log('RENDERER: ' + message);
  });
  // ---- light: Settings top / middle / bottom
  await load('light');
  await js("document.getElementById('btn-settings').click()");
  await sleep(600);
  await shot('settings-light-top');
  await scrollModal(0.45);
  await shot('settings-light-mid');
  await scrollModal(1);
  await shot('settings-light-bottom');
  await clickText('Cancel');

  // ---- light: bookcase options + its child dialogs
  await clickZone('bc:bc1');
  await shot('bookcase-options-light');
  await clickText('✎ Edit');
  await shot('edit-notebook-light-top');
  await scrollModal(1);
  await shot('edit-notebook-light-bottom');
  await clickText('Cancel');
  await clickZone('bc:bc1');
  await clickText('＋ New notebook');
  await shot('new-notebook-light');
  await clickText('Cancel');
  await clickZone('bc:bc1');
  await clickText('🔒 Lock');
  await shot('lock-notebook-light');
  await clickText('Cancel');
  await clickZone('bc:bc1');
  await clickText('✎ Rename & palette');
  await shot('edit-bookcase-light');
  await clickText('Cancel');
  await clickZone('new-bookcase');
  await shot('new-bookcase-light');
  await clickText('Cancel');
  // overflow cell (5 bookcases -> last cell is overflow) if present
  const hasOverflow = await js(
    "window.PixelHome._zones().some(function (z) { return z.id === 'bc-overflow'; })");
  if (hasOverflow) {
    await clickZone('bc-overflow');
    await shot('all-bookcases-light');
    await clickText('Close');
  } else {
    console.log('SKIP all-bookcases (no overflow zone with mock data)');
  }

  // ---- light: zone panels + sticky draw dialog
  await clickZone('calendar');
  await shot('calendar-panel-light');
  await clickText('← Back to room', '#zone-calendar');
  await clickZone('reminds');
  await shot('reminders-panel-light');
  await clickText('← Back to room', '#zone-reminds');
  await clickZone('pinboard');
  await shot('pinboard-panel-light');
  await js("document.querySelector('.pin-note .pin-actions button').click()");
  await sleep(500);
  await shot('sticky-draw-light');
  await clickText('Cancel');
  await clickText('← Back to room', '#zone-pinboard');
  await clickZone('whiteboard');
  await shotPlain('whiteboard-light');
  await js("document.getElementById('btn-wb-back').click()");
  await sleep(500);

  // ---- light: notebook view + dialogs
  await searchOpen('DSA');
  await shotPlain('notebook-view-light');
  await js("document.getElementById('btn-overview').click()");
  await sleep(500);
  await shot('page-overview-light');
  await clickText('Close');
  await js("document.getElementById('btn-sticker').click()");
  await sleep(500);
  await shot('stickers-light');
  await clickText('Close');
  await js("document.getElementById('btn-page-template').click()");
  await sleep(500);
  await shot('page-paper-light');
  await clickText('Cancel');
  await js("document.getElementById('btn-versions').click()");
  await sleep(600);
  await shot('version-history-light');
  await clickText('Close');
  await js("document.getElementById('btn-ai').click()");
  await sleep(700);
  await shot('ai-tools-light');
  await clickText('💬 Ask a question');
  await js(\`(function () {
    var input = document.querySelector('.ai-chat-input');
    input.value = 'Explain Big-O simply';
    document.querySelector('.ai-chat-form .pill-btn').click();
  })()\`);
  await sleep(700);
  await shot('ai-chat-light');
  await clickText('🃏 Flashcards & quiz');
  await clickText('🃏 Make flashcards & quiz');
  await sleep(700);
  await shot('ai-flashcards-light');
  await clickText('🎯 Quiz');
  await shot('ai-quiz-light');
  await clickText('Close');
  await js("document.getElementById('btn-back-library').click()");
  await sleep(600);
  await searchOpen('Private journal');
  await shot('unlock-notebook-light');
  await clickText('Cancel');

  // ---- dark: Settings + representative dialogs
  await load('dark');
  await js("document.getElementById('btn-settings').click()");
  await sleep(600);
  await shot('settings-dark-top');
  await scrollModal(0.45);
  await shot('settings-dark-mid');
  await scrollModal(1);
  await shot('settings-dark-bottom');
  await clickText('Cancel');
  await clickZone('bc:bc1');
  await shot('bookcase-options-dark');
  await clickText('✎ Edit');
  await shot('edit-notebook-dark');
  await clickText('Cancel');
  await clickZone('calendar');
  await shot('calendar-panel-dark');
  await clickText('← Back to room', '#zone-calendar');

  // ---- narrow window: wrapping behaviour
  win.setSize(760, 720);
  await sleep(500);
  await load('light');
  await js("document.getElementById('btn-settings').click()");
  await sleep(600);
  await shot('settings-narrow-top');
  await scrollModal(1);
  await shot('settings-narrow-bottom');
  await clickText('Cancel');
  await clickZone('bc:bc1');
  await shot('bookcase-options-narrow');
  await clickText('✎ Edit');
  await shot('edit-notebook-narrow');
  await scrollModal(1);
  await shot('edit-notebook-narrow-bottom');
  await clickText('Cancel');

  console.log(failures ? 'AUDIT FAILURES: ' + failures : 'AUDIT CLEAN');
  app.exit(failures ? 2 : 0);
}).catch((e) => { console.error(e); app.exit(1); });
`);

let cmd = electron;
let args = ['--no-sandbox', path.join(tmp, 'main.js')];
if (process.platform === 'linux' && !process.env.DISPLAY) {
  try { execFileSync('which', ['xvfb-run'], { stdio: 'pipe' }); args = ['-a', electron, ...args]; cmd = 'xvfb-run'; } catch (e) { /* try direct */ }
}
const res = spawnSync(cmd, args, { stdio: 'inherit', timeout: 240000 });
fs.rmSync(tmp, { recursive: true, force: true });
process.exit(res.status == null ? 1 : res.status);
