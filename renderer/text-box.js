/* CozyInk — notebook text boxes (1.0): font catalogue, per-box
   defaults/normalisation, line wrapping and canvas rendering shared
   by the page overlay (app.js) and PNG/PDF/presentation export, so
   what is typed on the page is what exports.

   Bundled handwriting/calligraphy fonts live in assets/fonts/
   (SIL OFL 1.1, licence beside each family) and are declared with
   @font-face in styles.css — fully offline, all with Vietnamese
   glyphs. Sans/Serif/Rounded/Mono are system stacks.

   Pure helpers only (no DOM except ensureFontsLoaded), so the QA
   harness can require() this file in Node. */
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.MacNotesTextBox = api;
})(typeof window !== 'undefined' ? window : null, function () {
  'use strict';

  const PAGE_W = 794;
  const PAGE_H = 1123;
  const PAD_X = 7;   // .text-content horizontal padding (styles.css)
  const PAD_Y = 5;   // .text-content vertical padding
  const SIZE_MIN = 10, SIZE_MAX = 72;
  const LINE_MIN = 1.0, LINE_MAX = 2.2;
  const LETTER_MIN = -1, LETTER_MAX = 8;
  const WIDTH_MIN = 60;

  const FONTS = [
    { id: 'sans', label: 'Sans',
      family: "-apple-system,BlinkMacSystemFont,'Segoe UI','Be Vietnam Pro',Helvetica,Arial,sans-serif" },
    { id: 'serif', label: 'Serif',
      family: "Georgia,'Times New Roman',serif" },
    { id: 'rounded', label: 'Rounded',
      family: "ui-rounded,'SF Pro Rounded',-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif" },
    { id: 'mono', label: 'Mono',
      family: "ui-monospace,SFMono-Regular,Menlo,Consolas,monospace" },
    { id: 'patrick-hand', label: 'Patrick Hand', bundled: 'Patrick Hand',
      family: "'Patrick Hand',-apple-system,BlinkMacSystemFont,sans-serif" },
    { id: 'mali', label: 'Mali', bundled: 'Mali',
      family: "'Mali',-apple-system,BlinkMacSystemFont,sans-serif" },
    { id: 'itim', label: 'Itim', bundled: 'Itim',
      family: "'Itim',-apple-system,BlinkMacSystemFont,sans-serif" },
    { id: 'fuzzy-bubbles', label: 'Fuzzy Bubbles', bundled: 'Fuzzy Bubbles',
      family: "'Fuzzy Bubbles',-apple-system,BlinkMacSystemFont,sans-serif" },
    { id: 'great-vibes', label: 'Great Vibes', bundled: 'Great Vibes',
      family: "'Great Vibes',Georgia,serif" },
    { id: 'dancing-script', label: 'Dancing Script', bundled: 'Dancing Script',
      family: "'Dancing Script',Georgia,serif" },
  ];
  const FONT_BY_ID = {};
  FONTS.forEach((f) => { FONT_BY_ID[f.id] = f; });

  function clamp(v, lo, hi, fallback) {
    const n = Number(v);
    if (!isFinite(n)) return fallback;
    return Math.max(lo, Math.min(hi, n));
  }
  function fontOf(id) { return FONT_BY_ID[id] || FONT_BY_ID.sans; }

  /* Fill in defaults for boxes saved before 1.0 (only x/y/w/text/
     fontSize/color) and clamp every field to its UI range. Mutates
     and returns the box so the normalised values persist on save. */
  function normalize(t, pageH) {
    t = t || {};
    t.font = fontOf(t.font).id;
    t.fontSize = Math.round(clamp(t.fontSize, SIZE_MIN, SIZE_MAX, 17));
    t.align = ['left', 'center', 'right'].includes(t.align) ? t.align : 'left';
    t.lineSpacing = Math.round(clamp(t.lineSpacing, LINE_MIN, LINE_MAX, 1.45) * 100) / 100;
    t.letterSpacing = Math.round(clamp(t.letterSpacing, LETTER_MIN, LETTER_MAX, 0) * 10) / 10;
    t.w = Math.round(clamp(t.w, WIDTH_MIN, PAGE_W, 300));
    t.x = clamp(t.x, 0, PAGE_W - 30, 60);
    t.y = clamp(t.y, 0, (pageH || PAGE_H) - 30, 60);
    if (typeof t.text !== 'string') t.text = t.text == null ? '' : String(t.text);
    if (typeof t.color !== 'string' || !t.color) t.color = '#2B2135';
    return t;
  }
  /* Clone a box for Duplicate / paste: every field (text, font,
     size, colour, alignment, line/letter spacing, width) is kept,
     the copy gets the caller's new id and is offset by dx/dy
     (default +16/+16), clamped so it stays on the page. The source
     is never mutated. */
  function duplicateBox(src, id, dx, dy, pageH) {
    const t = normalize(Object.assign({}, src), pageH);
    t.id = id;
    t.x = Math.max(0, Math.min(PAGE_W - t.w, t.x + (dx == null ? 16 : dx)));
    t.y = Math.max(0, Math.min((pageH || PAGE_H) - 40, t.y + (dy == null ? 16 : dy)));
    return normalize(t, pageH);
  }
  function defaults(x, y, color, pageH) {
    return normalize({ x, y, w: 300, text: '', fontSize: 17, color,
      font: 'sans', align: 'left', lineSpacing: 1.45, letterSpacing: 0 }, pageH);
  }
  function fontCss(t) {
    return normalize(Object.assign({}, t)).fontSize + 'px ' + fontOf(t.font).family;
  }

  /* Width of a string including letter-spacing between characters
     (measure() must measure WITHOUT letter-spacing applied). */
  function lineWidth(measure, str, letterSpacing) {
    if (!str) return 0;
    return measure(str) + (letterSpacing || 0) * Math.max(0, str.length - 1);
  }

  /* Wrap text to maxWidth exactly like the overlay: explicit \n
     lines, greedy word wrap, over-long words broken by character
     (overflow-wrap:anywhere). Returns visual lines (no trailing
     spaces). */
  function wrapLines(measure, text, maxWidth, letterSpacing) {
    const ls = letterSpacing || 0;
    const width = (s) => lineWidth(measure, s, ls);
    const out = [];
    String(text == null ? '' : text).split('\n').forEach((para) => {
      if (para === '') { out.push(''); return; }
      const tokens = para.split(/(\s+)/).filter((s) => s !== '');
      let line = '';
      const push = () => { out.push(line.replace(/\s+$/, '')); line = ''; };
      tokens.forEach((tok) => {
        if (/^\s+$/.test(tok)) {
          if (line && width(line + tok) <= maxWidth) line += tok;
          return;
        }
        if (line && width(line + tok) > maxWidth) push();
        while (width(tok) > maxWidth && tok.length > 1) {
          // Break an over-long word by character.
          let lo = 1, hi = tok.length;
          while (lo < hi) {
            const mid = Math.ceil((lo + hi) / 2);
            if (width(tok.slice(0, mid)) <= maxWidth) lo = mid; else hi = mid - 1;
          }
          out.push(tok.slice(0, lo));
          tok = tok.slice(lo);
        }
        line += tok;
      });
      push();
    });
    return out;
  }

  /* Draw one text box on a 2d context at page coordinates, matching
     the overlay (padding, wrap, alignment, spacing). Letter-spacing
     uses native ctx.letterSpacing when available (keeps script
     fonts joined up); otherwise characters are placed manually so
     spacing is never silently dropped. */
  function drawTextBox(ctx, raw) {
    const t = normalize(Object.assign({}, raw));
    const innerW = Math.max(10, t.w - PAD_X * 2);
    ctx.save();
    ctx.font = t.fontSize + 'px ' + fontOf(t.font).family;
    ctx.fillStyle = t.color;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    const nativeLs = 'letterSpacing' in ctx;
    if (nativeLs) ctx.letterSpacing = '0px';
    const measure = (s) => ctx.measureText(s).width;
    const lines = wrapLines(measure, t.text, innerW, t.letterSpacing);
    const lineH = t.fontSize * t.lineSpacing;
    // First baseline: top padding + half the extra leading + ascent,
    // mirroring the contentEditable line box.
    let baseline = t.y + PAD_Y + (lineH - t.fontSize) / 2 + t.fontSize * 0.8;
    lines.forEach((line) => {
      if (line) {
        const w = lineWidth(measure, line, t.letterSpacing);
        let x = t.x + PAD_X;
        if (t.align === 'center') x += Math.max(0, (innerW - w) / 2);
        else if (t.align === 'right') x += Math.max(0, innerW - w);
        if (!t.letterSpacing) {
          ctx.fillText(line, x, baseline);
        } else if (nativeLs) {
          ctx.letterSpacing = t.letterSpacing + 'px';
          ctx.fillText(line, x, baseline);
          ctx.letterSpacing = '0px';
        } else {
          let cx = x;
          for (const ch of line) {
            ctx.fillText(ch, cx, baseline);
            cx += measure(ch) + t.letterSpacing;
          }
        }
      }
      baseline += lineH;
    });
    ctx.restore();
    return lines;
  }

  /* Wait for the bundled fonts used by these boxes before canvas
     drawing (export), so a first export never falls back. */
  async function ensureFontsLoaded(texts) {
    if (typeof document === 'undefined' || !document.fonts) return;
    const jobs = [];
    const seen = new Set();
    (texts || []).forEach((raw) => {
      const t = normalize(Object.assign({}, raw));
      const f = fontOf(t.font);
      if (!f.bundled || seen.has(f.id)) return;
      seen.add(f.id);
      jobs.push(document.fonts.load(t.fontSize + 'px "' + f.bundled + '"',
        t.text || 'Aa').catch(() => {}));
    });
    if (jobs.length) await Promise.all(jobs);
    try { await document.fonts.ready; } catch (e) { /* noop */ }
  }

  /* Focus an editor WITHOUT scrolling the page to it (1.5 Issue 6:
     clicking a text box used to jump/scroll the joined column,
     because a plain .focus() scrolls the focused element into view
     inside the transformed sheet). preventScroll stops the browser
     doing it; restoring the scrollers' offsets afterwards covers
     engines that ignore the option. scrollers = elements whose
     scrollTop/scrollLeft must survive the focus (stage, window
     scrolling element…). Returns true when focus was called. */
  function focusNoScroll(el, scrollers) {
    if (!el || typeof el.focus !== 'function') return false;
    const saved = (scrollers || []).filter(Boolean).map((sc) => ({
      sc, top: sc.scrollTop, left: sc.scrollLeft,
    }));
    try { el.focus({ preventScroll: true }); }
    catch (e) { el.focus(); }
    saved.forEach(({ sc, top, left }) => {
      if (sc.scrollTop !== top) sc.scrollTop = top;
      if (sc.scrollLeft !== left) sc.scrollLeft = left;
    });
    return true;
  }

  return { FONTS, fontOf, normalize, defaults, duplicateBox, fontCss, lineWidth,
    wrapLines, drawTextBox, ensureFontsLoaded, focusNoScroll,
    SIZE_MIN, SIZE_MAX, LINE_MIN, LINE_MAX, LETTER_MIN, LETTER_MAX,
    WIDTH_MIN, PAD_X, PAD_Y };
});
