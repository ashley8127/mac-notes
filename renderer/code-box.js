/* CozyInk — notebook code boxes (1.1): language catalogue, per-box
   defaults/normalisation, a lightweight own syntax tokenizer (no
   bundled highlighting library), editor key helpers (Tab indent,
   auto-close brackets, auto-indent), sandboxed JavaScript running
   and canvas rendering shared by the page overlay (app.js) and
   PNG/PDF/presentation export, so what is typed is what exports.

   Pure helpers only (Worker/vm used opportunistically for JS runs),
   so the QA harness can require() this file in Node. */
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.MacNotesCodeBox = api;
})(typeof window !== 'undefined' ? window : null, function () {
  'use strict';

  const PAGE_W = 794;
  const PAGE_H = 1123;
  const PAD_X = 10;
  const PAD_Y = 10;
  const GUTTER_W = 38;
  const SIZE_MIN = 10, SIZE_MAX = 24;
  const WIDTH_MIN = 220;
  const LINE_HEIGHT = 1.5;
  const FONT = "ui-monospace,SFMono-Regular,Menlo,Consolas,'Liberation Mono',monospace";
  const BG = '#2B2135';
  const COLORS = {
    plain: '#F3EAF2', keyword: '#F2A7C3', string: '#A8DFCF',
    comment: '#9A8AA6', number: '#F5C97B', type: '#B7D4EE',
    func: '#CEB5D4', tag: '#F2A7C3', attr: '#F5C97B',
    property: '#B7D4EE', preproc: '#E9A13B', gutter: '#8D7F9A',
  };

  const LANGUAGES = [
    { id: 'cpp', label: 'C++' },
    { id: 'python', label: 'Python' },
    { id: 'java', label: 'Java' },
    { id: 'javascript', label: 'JavaScript' },
    { id: 'html', label: 'HTML' },
    { id: 'css', label: 'CSS' },
    { id: 'sql', label: 'SQL' },
  ];
  const LANG_IDS = LANGUAGES.map((l) => l.id);
  function languageOf(id) {
    return LANGUAGES.find((l) => l.id === id) || LANGUAGES[0];
  }

  function clamp(v, lo, hi, fallback) {
    const n = Number(v);
    if (!isFinite(n)) return fallback;
    return Math.max(lo, Math.min(hi, n));
  }

  /* Fill defaults and clamp every field. Mutates and returns the box
     so normalised values persist on save (page.codeBoxes[]). */
  function normalize(c, pageH) {
    c = c || {};
    c.language = languageOf(c.language).id;
    c.fontSize = Math.round(clamp(c.fontSize, SIZE_MIN, SIZE_MAX, 13));
    c.w = Math.round(clamp(c.w, WIDTH_MIN, PAGE_W, 440));
    c.x = clamp(c.x, 0, PAGE_W - 30, 60);
    c.y = clamp(c.y, 0, (pageH || PAGE_H) - 30, 60);
    if (typeof c.code !== 'string') c.code = c.code == null ? '' : String(c.code);
    if (typeof c.output !== 'string') c.output = '';
    if (c.outputKind === 'running') c.outputKind = 'ok'; // live state is not persisted
    if (!['', 'ok', 'error', 'running', 'preview-html', 'preview-css'].includes(c.outputKind)) {
      c.outputKind = c.output ? 'ok' : '';
    }
    return c;
  }
  function defaults(x, y, pageH) {
    return normalize({ x, y, w: 440, code: '', language: 'cpp',
      fontSize: 13, output: '', outputKind: '' }, pageH);
  }
  function lineCount(code) {
    return Math.max(1, String(code == null ? '' : code).split('\n').length);
  }
  function boxHeight(c) {
    const n = normalize(Object.assign({}, c));
    return Math.round(lineCount(n.code) * n.fontSize * LINE_HEIGHT + PAD_Y * 2);
  }

  /* ---------------- syntax tokenizer ---------------- */
  const KEYWORDS = {
    cpp: 'alignas alignof asm auto bool break case catch char char16_t char32_t class concept const constexpr consteval constinit continue co_await co_return co_yield decltype default delete do double else enum explicit export extern false float for friend goto if inline int long mutable namespace new noexcept nullptr operator private protected public register requires return short signed sizeof static static_assert static_cast dynamic_cast reinterpret_cast const_cast struct switch template this throw true try typedef typeid typename union unsigned using virtual void volatile wchar_t while override final',
    java: 'abstract assert boolean break byte case catch char class const continue default do double else enum extends final finally float for goto if implements import instanceof int interface long native new package private protected public return short static strictfp super switch synchronized this throw throws transient try void volatile while true false null var record sealed permits yield',
    javascript: 'async await break case catch class const continue debugger default delete do else export extends false finally for function if import in instanceof let new null of return static super switch this throw true try typeof undefined var void while yield get set from',
    python: 'and as assert async await break class continue def del elif else except False finally for from global if import in is lambda None nonlocal not or pass raise return True try while with yield print len range str int float list dict set tuple bool type isinstance enumerate zip map filter sum min max abs sorted reversed input open self',
    sql: 'select from where insert into values update set delete create table primary key foreign references not null and or order by group having limit offset join left right inner outer on as distinct count sum avg min max case when then else end union all between like in is exists alter drop index view',
    css: 'important media keyframes and only screen print',
    html: '',
  };
  const TYPES = {
    cpp: 'string vector map set unordered_map unordered_set pair queue stack deque list array size_t int64_t uint32_t uint64_t int32_t',
    java: 'String System Math Integer Double Boolean Character Object List ArrayList Map HashMap Set HashSet Scanner Arrays Collections',
    javascript: 'console Math JSON Promise Array Object String Number Boolean Set Map Symbol Error Date RegExp',
    python: '',
    sql: 'int integer varchar text boolean date timestamp serial float double char',
    css: '', html: '',
  };
  const wordSet = (s) => new Set(String(s || '').split(/\s+/).filter(Boolean));

  /* Tokenize into [{text,type}] whose texts concatenate back to the
     exact source. Types: plain keyword string comment number type
     func tag attr property preproc. */
  function tokenize(code, language) {
    const lang = languageOf(language).id;
    const src = String(code == null ? '' : code);
    const keywords = wordSet(KEYWORDS[lang]);
    const types = wordSet(TYPES[lang]);
    const out = [];
    const push = (text, type) => { if (text) out.push({ text, type: type || 'plain' }); };
    let i = 0;
    const rest = () => src.slice(i);
    while (i < src.length) {
      const s = rest();
      let m;
      // Comments.
      if (lang === 'html' && s.startsWith('<!--')) {
        const end = src.indexOf('-->', i + 4);
        const stop = end < 0 ? src.length : end + 3;
        push(src.slice(i, stop), 'comment'); i = stop; continue;
      }
      if ((lang === 'cpp' || lang === 'java' || lang === 'javascript' ||
           lang === 'css' || lang === 'sql') && s.startsWith('/*')) {
        const end = src.indexOf('*/', i + 2);
        const stop = end < 0 ? src.length : end + 2;
        push(src.slice(i, stop), 'comment'); i = stop; continue;
      }
      if ((lang === 'cpp' || lang === 'java' || lang === 'javascript') &&
          s.startsWith('//')) {
        const end = src.indexOf('\n', i);
        const stop = end < 0 ? src.length : end;
        push(src.slice(i, stop), 'comment'); i = stop; continue;
      }
      if (lang === 'python' && s[0] === '#') {
        const end = src.indexOf('\n', i);
        const stop = end < 0 ? src.length : end;
        push(src.slice(i, stop), 'comment'); i = stop; continue;
      }
      if (lang === 'sql' && s.startsWith('--')) {
        const end = src.indexOf('\n', i);
        const stop = end < 0 ? src.length : end;
        push(src.slice(i, stop), 'comment'); i = stop; continue;
      }
      // C++ preprocessor line.
      if (lang === 'cpp' && s[0] === '#' &&
          (i === 0 || src[i - 1] === '\n')) {
        const end = src.indexOf('\n', i);
        const stop = end < 0 ? src.length : end;
        push(src.slice(i, stop), 'preproc'); i = stop; continue;
      }
      // Strings (Python triple-quoted first).
      if (lang === 'python' && (s.startsWith('"""') || s.startsWith("'''"))) {
        const q = s.slice(0, 3);
        const end = src.indexOf(q, i + 3);
        const stop = end < 0 ? src.length : end + 3;
        push(src.slice(i, stop), 'string'); i = stop; continue;
      }
      if ('"\'`'.includes(s[0]) && !(lang === 'html' && false)) {
        const q = s[0];
        let j = i + 1;
        while (j < src.length) {
          if (src[j] === '\\' && lang !== 'sql') { j += 2; continue; }
          if (src[j] === q) {
            if (lang === 'sql' && q === "'" && src[j + 1] === "'") { j += 2; continue; }
            j++; break;
          }
          if (src[j] === '\n' && q !== '`') break;
          j++;
        }
        push(src.slice(i, j), 'string'); i = j; continue;
      }
      // HTML tags: <name attr="v"> with attr names coloured.
      if (lang === 'html' && s[0] === '<' && /[A-Za-z/!]/.test(s[1] || '')) {
        m = /^<\/?[A-Za-z][\w-]*/.exec(s) || /^<![A-Za-z]+/.exec(s);
        if (m) { push(m[0], 'tag'); i += m[0].length; continue; }
      }
      if (lang === 'html' && (m = /^\/?>/.exec(s))) {
        push(m[0], 'tag'); i += m[0].length; continue;
      }
      // Numbers.
      if ((m = /^(?:0[xX][0-9a-fA-F]+|\d[\d_]*(?:\.\d+)?(?:[eE][+-]?\d+)?[fFuUlL]*)/.exec(s)) &&
          !/[A-Za-z_$]/.test(src[i - 1] || '')) {
        push(m[0], 'number'); i += m[0].length; continue;
      }
      // Identifiers / keywords.
      if ((m = /^[A-Za-z_$][\w$]*/.exec(s))) {
        const word = m[0];
        const after = src.slice(i + word.length);
        let type = 'plain';
        const kw = lang === 'sql' ? word.toLowerCase() : word;
        if (keywords.has(kw)) type = 'keyword';
        else if (types.has(word) || types.has(kw)) type = 'type';
        else if (lang === 'css' && /^\s*:/.test(after) &&
                 !/^\s*::/.test(after)) type = 'property';
        else if (lang === 'html' && /^\s*=/.test(after)) type = 'attr';
        else if (/^\s*\(/.test(after)) type = 'func';
        else if (/^[A-Z]/.test(word) && lang !== 'css' && lang !== 'html') type = 'type';
        push(word, type); i += word.length; continue;
      }
      // CSS hex colours / selectors.
      if (lang === 'css' && (m = /^#[0-9a-fA-F]{3,8}\b/.exec(s))) {
        push(m[0], 'number'); i += m[0].length; continue;
      }
      if (lang === 'css' && (m = /^[.#][A-Za-z][\w-]*/.exec(s))) {
        push(m[0], 'type'); i += m[0].length; continue;
      }
      // Whitespace run, then any single char.
      if ((m = /^\s+/.exec(s))) { push(m[0]); i += m[0].length; continue; }
      push(s[0]); i++;
    }
    return out;
  }
  function escapeHtml(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function highlightHtml(code, language) {
    // Trailing newline keeps the <pre> height in step with textarea.
    return tokenize(code, language).map((t) => t.type === 'plain'
      ? escapeHtml(t.text)
      : '<span class="tok-' + t.type + '">' + escapeHtml(t.text) + '</span>'
    ).join('') + '\n';
  }

  /* ---------------- editor key helpers ----------------
     Each takes (value, start, end) and returns {value,start,end}
     or null when the key should keep its default behaviour. */
  const PAIRS = { '(': ')', '[': ']', '{': '}', '"': '"', "'": "'", '`': '`' };
  const CLOSERS = { ')': '(', ']': '[', '}': '{' };
  function editTab(value, start, end, shift) {
    const lineStart = value.lastIndexOf('\n', start - 1) + 1;
    if (!shift && start === end) {
      return { value: value.slice(0, start) + '  ' + value.slice(end),
        start: start + 2, end: start + 2 };
    }
    const block = value.slice(lineStart, end);
    const lines = block.split('\n');
    let firstDelta = 0, totalDelta = 0;
    const changed = lines.map((line, idx) => {
      if (shift) {
        const cut = line.startsWith('  ') ? 2 : (line.startsWith(' ') || line.startsWith('\t') ? 1 : 0);
        if (idx === 0) firstDelta = -cut;
        totalDelta -= cut;
        return line.slice(cut);
      }
      if (idx === 0) firstDelta = 2;
      totalDelta += 2;
      return '  ' + line;
    }).join('\n');
    return { value: value.slice(0, lineStart) + changed + value.slice(end),
      start: Math.max(lineStart, start + firstDelta),
      end: Math.max(lineStart, end + totalDelta) };
  }
  function editEnter(value, start, end) {
    const lineStart = value.lastIndexOf('\n', start - 1) + 1;
    const before = value.slice(lineStart, start);
    const indent = (/^[ \t]*/.exec(before) || [''])[0];
    const prev = value[start - 1] || '';
    const next = value[end] || '';
    if ((prev === '{' || prev === '(' || prev === '[') &&
        CLOSERS[next] === prev) {
      const inner = '\n' + indent + '  ';
      const outer = '\n' + indent;
      return { value: value.slice(0, start) + inner + outer + value.slice(end),
        start: start + inner.length, end: start + inner.length };
    }
    const extra = (prev === '{' || prev === '(' || prev === '[' ||
      /:\s*$/.test(before)) ? '  ' : '';
    const insert = '\n' + indent + extra;
    return { value: value.slice(0, start) + insert + value.slice(end),
      start: start + insert.length, end: start + insert.length };
  }
  function editAutoClose(value, start, end, ch) {
    if (CLOSERS[ch] && start === end && value[start] === ch) {
      // Typing the closer over the auto-inserted one just steps over.
      return { value, start: start + 1, end: start + 1 };
    }
    if (!PAIRS[ch]) return null;
    if ((ch === '"' || ch === "'" || ch === '`') && start === end &&
        value[start] === ch) {
      return { value, start: start + 1, end: start + 1 };
    }
    // Don't auto-close an apostrophe inside a word (don't -> don''t).
    if (ch === "'" && /[A-Za-z]/.test(value[start - 1] || '')) return null;
    const selected = value.slice(start, end);
    return { value: value.slice(0, start) + ch + selected + PAIRS[ch] +
        value.slice(end),
      start: start + 1, end: end + 1 };
  }
  function editBackspace(value, start, end) {
    if (start !== end || start === 0) return null;
    const prev = value[start - 1], next = value[start] || '';
    if (PAIRS[prev] && PAIRS[prev] === next) {
      return { value: value.slice(0, start - 1) + value.slice(start + 1),
        start: start - 1, end: start - 1 };
    }
    return null;
  }

  /* ---------------- JavaScript runner (sandboxed) ---------------- */
  function formatValue(v) {
    if (typeof v === 'string') return v;
    if (v === undefined) return 'undefined';
    if (v === null) return 'null';
    if (typeof v === 'object') {
      try { return JSON.stringify(v, null, 2); } catch (e) { return String(v); }
    }
    return String(v);
  }
  const WORKER_SRC = [
    'self.fetch = undefined; self.XMLHttpRequest = undefined;',
    'self.importScripts = undefined; self.WebSocket = undefined;',
    'const fmt = ' + formatValue.toString() + ';',
    'self.onmessage = async (e) => {',
    '  const lines = [];',
    '  const cap = (n) => { if (lines.join("\\n").length < 65536) lines.push(n); };',
    '  const console2 = {',
    '    log: (...a) => cap(a.map(fmt).join(" ")),',
    '    info: (...a) => cap(a.map(fmt).join(" ")),',
    '    warn: (...a) => cap(a.map(fmt).join(" ")),',
    '    error: (...a) => cap(a.map(fmt).join(" ")),',
    '  };',
    '  try {',
    '    const fn = new Function("console",',
    '      "\\"use strict\\"; return (async () => {\\n" + e.data + "\\n})();");',
    '    const result = await fn(console2);',
    '    if (result !== undefined) cap(fmt(result));',
    '    self.postMessage({ ok: true, output: lines.join("\\n") });',
    '  } catch (err) {',
    '    self.postMessage({ ok: false, output: lines.join("\\n"),',
    '      error: "JavaScript error: " + String((err && err.message) || err) +',
    '        "\\nCheck the code, fix it, then press Run again." });',
    '  }',
    '};',
  ].join('\n');

  /* Run JS with console capture and a hard timeout. In the app this
     is a throwaway Worker (terminated on timeout, no DOM); in Node
     (harness) it is a vm context with a script timeout. Resolves
     {ok, output, error?, timedOut?} — never rejects. */
  function runJavaScript(code, timeoutMs) {
    const timeout = timeoutMs || 3000;
    const src = String(code == null ? '' : code);
    if (typeof Worker !== 'undefined' && typeof Blob !== 'undefined' &&
        typeof URL !== 'undefined' && URL.createObjectURL) {
      return new Promise((resolve) => {
        let worker;
        try {
          worker = new Worker(URL.createObjectURL(
            new Blob([WORKER_SRC], { type: 'text/javascript' })));
        } catch (e) {
          resolve({ ok: false, output: '', error: 'Could not start the JavaScript sandbox: ' + e.message });
          return;
        }
        const timer = setTimeout(() => {
          try { worker.terminate(); } catch (e) { /* noop */ }
          resolve({ ok: false, output: '', timedOut: true,
            error: 'Timed out after ' + Math.max(1, Math.round(timeout / 1000)) +
              's — check for an endless loop.' });
        }, timeout);
        worker.onmessage = (e) => {
          clearTimeout(timer);
          try { worker.terminate(); } catch (err) { /* noop */ }
          resolve(e.data);
        };
        worker.onerror = (e) => {
          clearTimeout(timer);
          try { worker.terminate(); } catch (err) { /* noop */ }
          resolve({ ok: false, output: '', error: String(e.message || 'JavaScript error') });
        };
        worker.postMessage(src);
      });
    }
    // Node path (QA harness).
    return (async () => {
      let vm;
      try { vm = require('vm'); } catch (e) {
        return { ok: false, output: '', error: 'JavaScript runner unavailable here.' };
      }
      const lines = [];
      const cap = (s) => { if (lines.join('\n').length < 65536) lines.push(s); };
      const console2 = {
        log: (...a) => cap(a.map(formatValue).join(' ')),
        info: (...a) => cap(a.map(formatValue).join(' ')),
        warn: (...a) => cap(a.map(formatValue).join(' ')),
        error: (...a) => cap(a.map(formatValue).join(' ')),
      };
      const sandbox = { console: console2, setTimeout, clearTimeout };
      try {
        const script = new vm.Script(
          '"use strict"; (async () => {\n' + src + '\n})()',
          { filename: 'code-box.js' });
        const result = script.runInNewContext(sandbox, { timeout });
        const value = await Promise.race([
          result,
          new Promise((_, rej) => setTimeout(
            () => rej(new Error('__timeout__')), timeout)),
        ]);
        if (value !== undefined) cap(formatValue(value));
        return { ok: true, output: lines.join('\n') };
      } catch (err) {
        const timedOut = err && (err.code === 'ERR_SCRIPT_EXECUTION_TIMEOUT' ||
          err.message === '__timeout__');
        return { ok: false, output: lines.join('\n'), timedOut: !!timedOut,
          error: timedOut
            ? 'Timed out after ' + Math.max(1, Math.round(timeout / 1000)) +
              's — check for an endless loop.'
            : 'JavaScript error: ' + String((err && err.message) || err) +
              '\nCheck the code, fix it, then press Run again.' };
      }
    })();
  }

  /* ---------------- canvas rendering (export) ---------------- */
  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }
  /* Draw one code box at page coordinates: dark card, line-number
     gutter, highlighted tokens (clipped to the box, no wrapping —
     exactly like the overlay editor). */
  function drawCodeBox(ctx, raw) {
    const c = normalize(Object.assign({}, raw));
    const h = boxHeight(c);
    ctx.save();
    roundRect(ctx, c.x, c.y, c.w, h, 12);
    ctx.fillStyle = BG;
    ctx.fill();
    ctx.clip();
    ctx.font = c.fontSize + 'px ' + FONT;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    const lineH = c.fontSize * LINE_HEIGHT;
    const lines = c.code.split('\n');
    // Tokenize once, then walk tokens line by line.
    const tokens = tokenize(c.code, c.language);
    const perLine = [[]];
    tokens.forEach((t) => {
      const parts = t.text.split('\n');
      parts.forEach((part, idx) => {
        if (idx > 0) perLine.push([]);
        if (part) perLine[perLine.length - 1].push({ text: part, type: t.type });
      });
    });
    const charW = ctx.measureText('M').width || c.fontSize * 0.6;
    lines.forEach((line, idx) => {
      const baseline = c.y + PAD_Y + idx * lineH + c.fontSize * 0.85;
      ctx.fillStyle = COLORS.gutter;
      ctx.textAlign = 'right';
      ctx.fillText(String(idx + 1), c.x + GUTTER_W - 8, baseline);
      ctx.textAlign = 'left';
      let x = c.x + GUTTER_W + PAD_X;
      const maxX = c.x + c.w - PAD_X;
      (perLine[idx] || []).forEach((t) => {
        if (x >= maxX) return;
        ctx.fillStyle = COLORS[t.type] || COLORS.plain;
        // Clip an over-long token by character (monospace advance).
        let text = t.text;
        const room = Math.floor((maxX - x) / charW);
        if (text.length > room) text = text.slice(0, Math.max(0, room));
        if (text) ctx.fillText(text, x, baseline);
        x += t.text.length * charW;
      });
    });
    ctx.restore();
    return h;
  }

  return { LANGUAGES, LANG_IDS, languageOf, normalize, defaults,
    lineCount, boxHeight, tokenize, highlightHtml, escapeHtml,
    editTab, editEnter, editAutoClose, editBackspace,
    runJavaScript, formatValue, drawCodeBox,
    SIZE_MIN, SIZE_MAX, WIDTH_MIN, PAD_X, PAD_Y, GUTTER_W,
    LINE_HEIGHT, FONT, BG, COLORS };
});
