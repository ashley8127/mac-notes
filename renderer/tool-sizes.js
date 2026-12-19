/* MacNotes per-tool size memory (1.3; line tool added in 1.3.2).
   Pen, pencil, ink pen, highlighter, eraser and the line tool each
   remember their own Size-slider value: set the pen to 10, switch
   to a 20 line, switch back and the pen is 10 again. Sizes persist
   across restarts in localStorage['macnotes-tool-sizes'] (same
   pattern as the theme and pen settings). Pure logic only — app.js
   owns the slider, preview dot and DrawEngine wiring — so this is
   unit-testable in Node via the harness. Tools without their own
   memory (calligraphy, other shapes, lasso, ruler, text, ...) keep
   using whatever size is current, exactly as before. Stored maps
   from before the line tool existed simply gain its default via
   normalize(). */
(function () {
 'use strict';

  var STORAGE_KEY = 'macnotes-tool-sizes';
  var TOOLS = ['pen', 'pencil', 'inkpen', 'highlighter', 'eraser', 'shape-line'];
  /* All 3 = the old shared default, so first run after updating
     feels exactly like before until a tool's size is changed. */
  var DEFAULTS = { pen: 3, pencil: 3, inkpen: 3, highlighter: 3, eraser: 3,
    'shape-line': 3 };
  var MIN = 1, MAX = 40; // matches the notebook Size slider + DrawEngine.setSize clamp

  function isSizedTool(tool) { return TOOLS.indexOf(tool) !== -1; }

  function clampSize(value, fallback) {
    if (value == null || value === '' || typeof value === 'boolean') return fallback;
    var n = Number(value);
    if (!isFinite(n)) return fallback;
    return Math.max(MIN, Math.min(MAX, Math.round(n)));
  }

  function normalize(raw) {
    raw = (raw && typeof raw === 'object') ? raw : {};
    var out = {};
    TOOLS.forEach(function (tool) {
      out[tool] = clampSize(raw[tool], DEFAULTS[tool]);
    });
    return out;
  }

  function defaults() { return normalize(null); }

  function storage() {
    try {
      if (typeof localStorage !== 'undefined') return localStorage;
    } catch (e) { /* private mode */ }
    return null;
  }

  function load() {
    var store = storage();
    if (!store) return defaults();
    try {
      var raw = store.getItem(STORAGE_KEY);
      return raw ? normalize(JSON.parse(raw)) : defaults();
    } catch (e) {
      return defaults();
    }
  }

  function save(sizes) {
    var clean = normalize(sizes);
    var store = storage();
    if (store) {
      try { store.setItem(STORAGE_KEY, JSON.stringify(clean)); } catch (e) { /* full/blocked */ }
    }
    return clean;
  }

  /* The remembered size for a tool, or `fallback` (the current size)
     for tools that do not carry their own memory. */
  function sizeFor(sizes, tool, fallback) {
    if (!isSizedTool(tool)) return fallback;
    return normalize(sizes)[tool];
  }

  /* A copy of `sizes` with one tool's size updated (clamped);
     non-sized tools leave the map untouched. */
  function withSize(sizes, tool, size) {
    var out = normalize(sizes);
    if (isSizedTool(tool)) out[tool] = clampSize(size, out[tool]);
    return out;
  }

  var api = {
    STORAGE_KEY: STORAGE_KEY,
    TOOLS: TOOLS.slice(),
    DEFAULTS: defaults(),
    MIN: MIN,
    MAX: MAX,
    isSizedTool: isSizedTool,
    clampSize: clampSize,
    normalize: normalize,
    defaults: defaults,
    load: load,
    save: save,
    sizeFor: sizeFor,
    withSize: withSize,
  };

  if (typeof window !== 'undefined') window.ToolSizes = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
