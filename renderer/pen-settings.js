/* MacNotes pen settings — opened from the pen cup on the desk.
   Smoothness (stabilization), pressure sensitivity and min/max width
   for the pen tools (pen / pencil / ink pen). Settings persist in
   localStorage['macnotes-pen-settings'] (same pattern as the theme)
   and are applied to every DrawEngine via setPenSettings; the pure
   maths lives in draw.js (normalizePenSettings / adjustPressure /
   stabilizePoint / penWidth) so it is unit-testable in Node.
   UI text is English; the dialog reuses the app modal style through
   deps injected by app.js ({el, openModal, closeModal, toast,
   onChange}). */
(function () {
 'use strict';

  var STORAGE_KEY = 'macnotes-pen-settings';
  var FALLBACK_DEFAULTS = { smoothness: 12, pressure: 100, minWidth: 40, maxWidth: 100 };

  function defaults() {
    var d = (typeof window !== 'undefined' && window.DrawEngine &&
      window.DrawEngine.DEFAULT_PEN_SETTINGS) || FALLBACK_DEFAULTS;
    return {
      smoothness: d.smoothness, pressure: d.pressure,
      minWidth: d.minWidth, maxWidth: d.maxWidth,
    };
  }
  function normalize(s) {
    if (typeof window !== 'undefined' && window.DrawEngine &&
        window.DrawEngine.normalizePenSettings) {
      return window.DrawEngine.normalizePenSettings(s);
    }
    s = s || {};
    var d = defaults();
    function num(v, fallback, lo, hi) {
      v = Number(v);
      return isFinite(v) ? Math.max(lo, Math.min(hi, v)) : fallback;
    }
    var out = {
      smoothness: num(s.smoothness, d.smoothness, 0, 100),
      pressure: num(s.pressure, d.pressure, 0, 200),
      minWidth: num(s.minWidth, d.minWidth, 5, 95),
      maxWidth: num(s.maxWidth, d.maxWidth, 20, 220),
    };
    if (out.maxWidth <= out.minWidth) out.maxWidth = Math.min(220, out.minWidth + 10);
    if (out.maxWidth <= out.minWidth) out.minWidth = out.maxWidth - 10;
    return out;
  }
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
  function save(settings) {
    var clean = normalize(settings);
    var store = storage();
    if (store) {
      try { store.setItem(STORAGE_KEY, JSON.stringify(clean)); } catch (e) { /* full/blocked */ }
    }
    return clean;
  }
  function applyToEngine(engine, settings) {
    if (engine && typeof engine.setPenSettings === 'function') {
      engine.setPenSettings(settings || load());
    }
  }

  /* ---------------- dialog ---------------- */
  var SLIDERS = [
    {
      key: 'smoothness', label: 'Smoothness (stabilization)',
      min: 0, max: 100, step: 1, unit: '',
      hint: 'Higher irons out shaky lines but trails behind the tip; lower follows your hand exactly with less lag.',
      ends: ['Raw', 'Very smooth'],
    },
    {
      key: 'pressure', label: 'Pen sensitivity',
      min: 0, max: 200, step: 5, unit: '%',
      hint: 'Higher makes a lighter touch lay a fuller line, so faint strokes are not missed. 0% = even width; a mouse is unaffected. Hovering never draws — only touching the tablet does.',
      ends: ['Less sensitive', 'Very sensitive'],
    },
    {
      key: 'minWidth', label: 'Minimum width',
      min: 5, max: 95, step: 5, unit: '%',
      hint: 'Line width at the lightest touch, as a share of the pen size.',
      ends: ['Hairline', 'Thick'],
    },
    {
      key: 'maxWidth', label: 'Maximum width',
      min: 20, max: 220, step: 5, unit: '%',
      hint: 'Line width at full pressure, as a share of the pen size.',
      ends: ['Fine', 'Bold'],
    },
  ];

  /* Preview: a wavy stroke whose width follows a pressure swell, drawn
     with the current settings, plus faint jitter dots showing what
     stabilization removes. Redrawn on every slider move. */
  function drawPreview(canvas, settings) {
    if (!canvas || !canvas.getContext) return;
    var ctx = canvas.getContext('2d');
    var w = canvas.width, h = canvas.height;
    var dark = typeof document !== 'undefined' &&
      document.documentElement.dataset.theme === 'dark';
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = dark ? '#232742' : '#FFFDF8';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = dark ? 'rgba(243,198,211,0.25)' : 'rgba(198,93,123,0.18)';
    ctx.lineWidth = 1;
    for (var gy = 18; gy < h; gy += 18) {
      ctx.beginPath(); ctx.moveTo(0, gy); ctx.lineTo(w, gy); ctx.stroke();
    }
    var DE = (typeof window !== 'undefined' && window.DrawEngine) || null;
    var raw = [];
    for (var i = 0; i <= 60; i++) {
      var t = i / 60;
      var jitter = Math.sin(i * 12.9898) * 43758.5453;
      jitter = (jitter - Math.floor(jitter) - 0.5) * 12;
      raw.push({
        x: 24 + t * (w - 48),
        y: h / 2 + Math.sin(t * Math.PI * 2.2) * (h * 0.26) + jitter,
        p: 0.12 + 0.88 * Math.sin(t * Math.PI),
      });
    }
    // faint raw (unstabilized) trace
    ctx.strokeStyle = dark ? 'rgba(184,163,196,0.65)' : 'rgba(154,115,134,0.55)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    raw.forEach(function (pt, j) {
      if (j === 0) ctx.moveTo(pt.x, pt.y); else ctx.lineTo(pt.x, pt.y);
    });
    ctx.stroke();
    // stabilized, pressure-shaped stroke
    var prev = null;
    ctx.strokeStyle = dark ? '#F3C6D3' : '#C65D7B';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    raw.forEach(function (pt) {
      var adj = DE ? DE.adjustPressure(pt.p, settings) : pt.p;
      var smoothed = prev && DE
        ? DE.stabilizePoint(prev, { x: pt.x, y: pt.y, p: adj }, settings)
        : { x: pt.x, y: pt.y, p: adj };
      if (prev) {
        ctx.lineWidth = DE ? DE.penWidth(9, smoothed.p, settings) : 4;
        ctx.beginPath();
        ctx.moveTo(prev.x, prev.y);
        ctx.lineTo(smoothed.x, smoothed.y);
        ctx.stroke();
      }
      prev = smoothed;
    });
  }

  function open(deps) {
    deps = deps || {};
    var el = deps.el;
    var settings = load();
    var modal = deps.openModal(' Pen settings',
     'For the pen, pencil and ink pen. Changes save automatically and apply to new strokes — old strokes keep the feel they were drawn with.');

    var previewWrap = el('div', 'pen-preview-wrap');
    var canvas = document.createElement('canvas');
    canvas.className = 'pen-preview';
    canvas.width = 560; canvas.height = 92;
    canvas.setAttribute('aria-label', 'Preview stroke with the current pen settings');
    previewWrap.appendChild(canvas);
    previewWrap.appendChild(el('div', 'muted small',
     'Preview — the faint line is your raw hand movement; the pink line is what gets drawn.'));
    modal.body.appendChild(previewWrap);

    var rows = {};
    function paint() {
      SLIDERS.forEach(function (spec) {
        rows[spec.key].input.value = settings[spec.key];
        rows[spec.key].value.textContent = Math.round(settings[spec.key]) + spec.unit;
      });
      drawPreview(canvas, settings);
    }
    function commit() {
      settings = save(settings);
      paint();
      if (typeof deps.onChange === 'function') deps.onChange(settings);
    }

    SLIDERS.forEach(function (spec) {
      var row = el('div', 'pen-setting');
      var head = el('div', 'pen-setting-head');
      var label = el('label', null, spec.label);
      label.htmlFor = 'pen-setting-' + spec.key;
      var value = el('span', 'pen-setting-value');
      head.append(label, value);
      var input = document.createElement('input');
      input.type = 'range';
      input.id = 'pen-setting-' + spec.key;
      input.min = spec.min; input.max = spec.max; input.step = spec.step;
      input.setAttribute('aria-label', spec.label);
      input.addEventListener('input', function () {
        settings[spec.key] = Number(input.value);
        commit();
      });
      var ends = el('div', 'pen-setting-ends muted small');
      ends.append(el('span', null, spec.ends[0]), el('span', null, spec.ends[1]));
      row.append(head, input, ends, el('div', 'muted small', spec.hint));
      modal.body.appendChild(row);
      rows[spec.key] = { input: input, value: value };
    });
    paint();

    var reset = el('button', 'pill-btn', 'Reset to defaults');
    reset.onclick = function () {
      settings = defaults();
      commit();
      if (deps.toast) deps.toast('Pen settings reset ');
    };
    var done = el('button', 'pill-btn solid', 'Done');
    done.onclick = deps.closeModal;
    modal.actions.append(reset, done);
    return modal;
  }

  var api = {
    STORAGE_KEY: STORAGE_KEY,
    defaults: defaults,
    normalize: normalize,
    load: load,
    save: save,
    applyToEngine: applyToEngine,
    open: open,
    _drawPreview: drawPreview,
  };
  if (typeof window !== 'undefined') window.PenSettings = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
