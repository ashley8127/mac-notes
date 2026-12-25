#!/usr/bin/env electron
/* CozyInk 1.5 Issues 3+5 headless test (Electron).
 *
 * Usage:
 *   xvfb-run -a electron --no-sandbox tools/test-thumbs-export.js [out.pdf]
 *
 * Loads the real renderer and checks, with a synthetic page carrying
 * ink + a 1600x800 inserted image shown at 200x100 + sticker + text
 * + code box:
 *   (3) the overview thumbnail paints the inserted image (and the
 *       sticker/text/code) at the right place — sampled pixels;
 *   (5) PNG export draws the inserted image at native resolution
 *       (fine checker survives, canvas scaled 8x) while the ink is
 *       the exact scale-1 render nearest-neighbour enlarged;
 *   (5) PDF export layers embed the original image data — the
 *       print root is built by the app's own builder and printToPDF'd
 *       to out.pdf; verify with: pdfimages -list out.pdf
 *       (an image XObject of 1600x800 must be listed).
 */
'use strict';
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');

const pdfArg = process.argv.slice(1).filter((a) => /\.pdf$/i.test(a)).pop();
const outPath = pdfArg
  ? path.resolve(pdfArg)
  : path.join(__dirname, 'test-thumbs-export-out.pdf');

function assert(cond, msg) {
  if (!cond) throw new Error('ASSERT: ' + msg);
}

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    show: false, width: 900, height: 700,
    webPreferences: { contextIsolation: false, nodeIntegration: false },
  });
  await win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
  await new Promise((r) => setTimeout(r, 600));

  const report = await win.webContents.executeJavaScript(`(async () => {
    const hooks = window.MacNotesApp;
    if (!hooks || !hooks._paintPageThumb) throw new Error('test hooks missing');
    const out = {};

    // 1600x800 inserted image: 8px red/blue checker (fine detail that
    // a 200px-wide flattening would average away).
    const src = document.createElement('canvas');
    src.width = 1600; src.height = 800;
    const sx = src.getContext('2d');
    sx.fillStyle = '#FF0000'; sx.fillRect(0, 0, 1600, 400);
    for (let y = 400; y < 800; y += 8) {
      for (let x = 0; x < 1600; x += 8) {
        sx.fillStyle = ((x + y) / 8) % 2 ? '#0000FF' : '#FF0000';
        sx.fillRect(x, y, 8, 8);
      }
    }
    const dataUrl = src.toDataURL('image/png');

    const page = {
      id: 'p1', kind: 'blank', template: 'plain',
      strokes: [{ tool: 'pen', color: '#00AA00', size: 6,
        points: [{ x: 60, y: 60, p: 0.5 }, { x: 300, y: 60, p: 0.5 }] }],
      images: [{ id: 'im1', x: 100, y: 200, w: 200, h: 100, dataUrl }],
      stickers: [{ id: 'st1', kind: 'washi', content: 'plain', pattern: 'plain',
        x: 500, y: 200, w: 160, h: 60, rotation: 0, color: '#FF00FF' }],
      texts: [{ id: 't1', x: 100, y: 400, w: 300, text: 'HELLO THUMB',
        fontSize: 40, color: '#111111', font: 'sans' }],
      codeBoxes: [{ id: 'c1', x: 100, y: 600, w: 360,
        code: 'const x = 1;', language: 'javascript', fontSize: 16 }],
    };
    const px = (cv, x, y) => {
      const d = cv.getContext('2d').getImageData(x, y, 1, 1).data;
      return [d[0], d[1], d[2], d[3]];
    };
    const near = (p, rgb, tol) =>
      Math.abs(p[0] - rgb[0]) <= tol && Math.abs(p[1] - rgb[1]) <= tol &&
      Math.abs(p[2] - rgb[2]) <= tol;

    // ---- Issue 3: thumbnail (overview size, big=true) ----
    const thumb = document.createElement('canvas');
    hooks._paintPageThumb(thumb, page, true, false);
    // Image loads async, then repaints: wait for red/blue at image centre.
    const ts = thumb.width / 794;
    let thumbPx = null;
    for (let i = 0; i < 50; i++) {
      await new Promise((r) => setTimeout(r, 100));
      thumbPx = px(thumb, Math.round(150 * ts), Math.round(225 * ts));
      if (near(thumbPx, [255, 0, 0], 60) || near(thumbPx, [0, 0, 255], 60)) break;
    }
    out.thumbSize = [thumb.width, thumb.height];
    out.thumbImagePx = thumbPx;
    out.thumbImageOk = near(thumbPx, [255, 0, 0], 60) || near(thumbPx, [0, 0, 255], 60);
    // Outside the image rect the paper must not be red/blue.
    const outside = px(thumb, Math.round(700 * ts), Math.round(225 * ts));
    out.thumbOutsidePx = outside;
    out.thumbOutsideOk = !near(outside, [255, 0, 0], 60) && !near(outside, [0, 0, 255], 60);
    // Washi sticker (magenta, alpha-blended over paper) at its rect.
    const washi = px(thumb, Math.round(580 * ts), Math.round(230 * ts));
    out.thumbWashiPx = washi;
    out.thumbWashiOk = washi[0] > 180 && washi[1] < 170 && washi[2] > 180;
    // Ink line at y=60.
    let inkOk = false;
    for (let x = 80; x < 280 && !inkOk; x += 10) {
      const p = px(thumb, Math.round(x * ts), Math.round(60 * ts));
      if (p[1] > 100 && p[0] < 120 && p[2] < 120) inkOk = true;
    }
    out.thumbInkOk = inkOk;
    // Text + code: count dark pixels in their rects.
    const darkIn = (cv, x0, y0, x1, y1, scale) => {
      const d = cv.getContext('2d').getImageData(
        Math.round(x0 * scale), Math.round(y0 * scale),
        Math.round((x1 - x0) * scale), Math.round((y1 - y0) * scale)).data;
      let n = 0;
      for (let i = 0; i < d.length; i += 4) {
        if (d[i] < 90 && d[i + 1] < 90 && d[i + 2] < 90) n++;
      }
      return n;
    };
    out.thumbTextDark = darkIn(thumb, 100, 400, 400, 470, ts);
    out.thumbCodeDark = darkIn(thumb, 100, 600, 460, 680, ts);

    // ---- Issue 5: PNG export ----
    const png = await hooks._exportPagePngCanvas(page, { footer: false });
    out.pngSize = [png.width, png.height];
    out.pngScale = png._exportScale;
    out.pngImages = png._exportImages;
    // Image rect in export px: (100..300, 200..300) * 8. Checker cells
    // are 8 natural px = 8 export px; centres must be pure red/blue.
    const cell = (cx, cy) => px(png, 100 * 8 + cx * 8 + 4, 250 * 8 + cy * 8 + 4);
    out.pngCell00 = cell(0, 0);
    out.pngCell10 = cell(1, 0);
    out.pngCheckerOk = near(out.pngCell00, [255, 0, 0], 30) &&
      near(out.pngCell10, [0, 0, 255], 30);
    // Ink unchanged: compare against the scale-1 composite enlarged
    // nearest-neighbour — sampled ink/paper pixels away from the
    // image must match exactly at block centres.
    const base = await hooks._compositePageCanvas(
      Object.assign({}, page, { images: [] }), { footer: false });
    out.baseSize = [base.width, base.height];
    let inkMatch = true, inkSamples = 0;
    for (const [bx, by] of [[60, 60], [150, 60], [250, 60], [60, 120], [700, 900], [580, 230]]) {
      const a = px(base, bx, by);
      const b = px(png, bx * 8 + 4, by * 8 + 4);
      inkSamples++;
      if (a[0] !== b[0] || a[1] !== b[1] || a[2] !== b[2]) inkMatch = false;
    }
    out.pngInkUnchanged = inkMatch;
    out.pngInkSamples = inkSamples;
    // No hi-res image -> export stays 794 wide (unchanged behaviour).
    const plain = await hooks._exportPagePngCanvas(
      Object.assign({}, page, { images: [] }), { footer: false });
    out.plainPngSize = [plain.width, plain.height];

    // ---- Issue 5: PDF layers (app's own print-root builder) ----
    const layers = await hooks._compositePageLayers(page, { footer: true, footerName: 'Test', scale: 1 });
    out.layerImages = layers.images.map((it) => ({
      naturalWidth: it.naturalWidth, naturalHeight: it.naturalHeight,
      srcPrefix: it.src.slice(0, 22), srcLen: it.src.length,
      sameData: it.src === dataUrl,
    }));
    const root = hooks._buildExportPrintRoot([{
      bottom: layers.bottom.toDataURL('image/png'),
      top: layers.top.toDataURL('image/png'),
      images: layers.images, pageH: layers.pageH,
    }]);
    document.body.classList.add('printing');
    document.body.appendChild(root);
    await Promise.all([...root.querySelectorAll('img')]
      .map((im) => im.decode().catch(() => {})));
    out.printImgCount = root.querySelectorAll('img').length;
    return out;
  })()`);

  console.log(JSON.stringify(report, null, 2));
  assert(report.thumbImageOk, 'thumbnail shows inserted image pixels');
  assert(report.thumbOutsideOk, 'thumbnail image confined to its rect');
  assert(report.thumbWashiOk, 'thumbnail shows sticker');
  assert(report.thumbInkOk, 'thumbnail shows ink');
  assert(report.thumbTextDark > 20, 'thumbnail shows text, dark=' + report.thumbTextDark);
  assert(report.thumbCodeDark > 200, 'thumbnail shows code box, dark=' + report.thumbCodeDark);
  assert(report.pngScale === 8, 'PNG export scale 8, got ' + report.pngScale);
  assert(report.pngSize[0] === 794 * 8, 'PNG width 6352, got ' + report.pngSize[0]);
  assert(report.pngCheckerOk, 'PNG inserted image at native resolution (checker pure)');
  assert(report.pngInkUnchanged, 'PNG ink/paper/sticker pixels unchanged vs scale-1');
  assert(report.plainPngSize[0] === 794, 'no-image PNG stays 794 wide');
  assert(report.layerImages.length === 1 &&
    report.layerImages[0].naturalWidth === 1600 &&
    report.layerImages[0].sameData, 'PDF layer carries original image data');
  assert(report.printImgCount === 3, 'print root has bottom+image+top');

  const pdf = await win.webContents.printToPDF({
    pageSize: 'A4', printBackground: true, margins: { marginType: 'none' },
  });
  fs.writeFileSync(outPath, pdf);
  console.log('PDF written: ' + outPath + ' (' + pdf.length + ' bytes)');
  console.log('ALL ASSERTIONS PASSED');
  app.exit(0);
}).catch((e) => {
  console.error(e && e.stack || e);
  app.exit(1);
});
