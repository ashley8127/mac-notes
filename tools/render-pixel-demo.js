#!/usr/bin/env node
/* Render pixel-home demo screenshots without Electron: a tiny fillRect
   framebuffer shim runs the exact same scene code as the app, writes PPM,
   then PIL (if available) upscales with NEAREST to crisp PNGs.
   Usage: node tools/render-pixel-demo.js [outDir] [scale] */
'use strict';
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const outDir = process.argv[2] || path.join(__dirname, '..', 'docs', 'shots');
const scale = parseInt(process.argv[3] || '4', 10);
fs.mkdirSync(outDir, { recursive: true });

function parseColor(c) {
  if (typeof c !== 'string') return [255, 0, 255, 1];
  let m = /^#([0-9a-f]{6})$/i.exec(c);
  if (m) { const n = parseInt(m[1], 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255, 1]; }
  m = /^rgba?\(([^)]+)\)$/.exec(c);
  if (m) { const p = m[1].split(',').map(Number); return [p[0], p[1], p[2], p.length > 3 ? p[3] : 1]; }
  return [255, 0, 255, 1];
}
function makeCtx(w, h) {
  const buf = new Uint8Array(w * h * 3);
  const ctx = {
    fillStyle: '#000', globalAlpha: 1,
    fillRect(x, y, rw, rh) {
      const [r, g, b, a0] = parseColor(ctx.fillStyle);
      const a = a0 * ctx.globalAlpha;
      for (let yy = Math.max(0, y); yy < Math.min(h, y + rh); yy++)
        for (let xx = Math.max(0, x); xx < Math.min(w, x + rw); xx++) {
          const i = (yy * w + xx) * 3;
          buf[i] = Math.round(r * a + buf[i] * (1 - a));
          buf[i + 1] = Math.round(g * a + buf[i + 1] * (1 - a));
          buf[i + 2] = Math.round(b * a + buf[i + 2] * (1 - a));
        }
    },
    toPPM() {
      return Buffer.concat([Buffer.from(`P6\n${w} ${h}\n255\n`), Buffer.from(buf)]);
    },
  };
  return ctx;
}

const demoData = {
  bookcases: [
    { id: 'bc1', title: 'Study', palette: ['#102B53', '#50698D', '#CEB5D4', '#4E7AB1', '#7D9FC0'] },
    { id: 'bc2', title: 'Journal', palette: ['#C65D7B', '#EFA8BE', '#F9E8EE', '#F3C6D3', '#E88CA0'] },
    { id: 'bc3', title: 'Ideas', palette: ['#2E7D6B', '#7FC8B5', '#DFF5EE', '#A8DFCF', '#4FA98F'] },
  ],
  notebooksByBc: {
    bc1: [
      { id: 'n1', title: 'DSA', pageCount: 24 }, { id: 'n2', title: 'OOP', pageCount: 18 },
      { id: 'n3', title: 'Macro', pageCount: 31 }, { id: 'n4', title: 'English', pageCount: 12 },
      { id: 'n5', title: 'OS Notes', locked: true }, { id: 'n6', title: 'History', kind: 'book' },
    ],
    bc2: [],
    bc3: [
      { id: 'n7', title: 'Sketches', pageCount: 9 }, { id: 'n8', title: 'Recipes', pageCount: 14 },
      { id: 'n9', title: 'Travel', pageCount: 7 }, { id: 'n10', title: 'Poems', pageCount: 5 },
    ],
  },
  pinNotes: [
    { text: 'Exam Dec 20', color: '#FFE8A3' }, { text: 'Buy pens', color: '#FFC9D6' },
    { text: 'Call mum', color: '#C9E8D8' }, { text: 'FITCUP', color: '#C5DBF5' },
    { text: 'Read ch.4', color: '#E3D4F5' },
  ],
  remindCount: 3,
};

global.window = global;
const PixelHome = require(path.join(__dirname, '..', 'renderer', 'pixel-home.js'));

for (const themeName of ['light', 'dark']) {
  global.document = { documentElement: { dataset: { theme: themeName } } };
  const ctx = makeCtx(PixelHome.W, PixelHome.H);
  PixelHome._draw(ctx, {
    data: demoData,
    now: 140 * 37,
    date: new Date(2026, 11, 12, 11, 24),
    callbacks: { paletteOf: (bc) => bc.palette },
  });
  const ppm = path.join(outDir, `pixel-home-${themeName}.ppm`);
  fs.writeFileSync(ppm, ctx.toPPM());
  const png = path.join(outDir, `pixel-home-${themeName}.png`);
  try {
    execFileSync('python3', ['-c',
      `from PIL import Image; im=Image.open(${JSON.stringify(ppm)}); ` +
      `im.resize((im.width*${scale}, im.height*${scale}), Image.NEAREST).save(${JSON.stringify(png)})`]);
    fs.unlinkSync(ppm);
    console.log(png, `${PixelHome.W * scale}x${PixelHome.H * scale}`);
  } catch (e) {
    console.log(ppm, '(PIL unavailable, left as PPM)');
  }
}
