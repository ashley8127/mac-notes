#!/usr/bin/env electron
/* CozyInk 1.5 Issue 9 headless test: import image as notebook paper.
 *
 * Usage:
 *   xvfb-run -a electron --no-sandbox tools/test-paper-template.js [out.pdf]
 *
 * Storage half (main process, temp userData): import wide (1600x400)
 * + tall (400x1600) templates, apply scopes (page / whole / new),
 * new-page inheritance, save/load round-trip, delete (referenced
 * template keeps applied pages working, unreferenced file removed),
 * share-file round-trip carrying the template bytes.
 *
 * Renderer half (real app): pixel checks that a wide image fits
 * 794x198.5 centred with paper bg above/below and a tall image fits
 * 280.75x1123 with bg left/right — ratio never distorted — plus
 * drag/scale placement math, ink painted over the template,
 * thumbnail + PNG export composite, and a printToPDF of the app's
 * own export print root (template in the bottom layer).
 */
'use strict';
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');
const Store = require('../main/storage.js');
const Share = require('../main/share.js');

const pdfArg = process.argv.slice(1).filter((a) => /\.pdf$/i.test(a)).pop();
const outPath = pdfArg
  ? path.resolve(pdfArg)
  : path.join(__dirname, 'test-paper-template-out.pdf');

function assert(cond, msg) {
  if (!cond) throw new Error('ASSERT: ' + msg);
}
const nearRatio = (a, b) => Math.abs(a - b) < 0.01;

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    show: false, width: 900, height: 700,
    webPreferences: { contextIsolation: false, nodeIntegration: false },
  });
  await win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
  await new Promise((r) => setTimeout(r, 600));

  /* ---- synthetic template images (left red / right blue) ---- */
  const imgs = await win.webContents.executeJavaScript(`(() => {
    const mk = (w, h) => {
      const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
      const ctx = cv.getContext('2d');
      ctx.fillStyle = '#FF0000'; ctx.fillRect(0, 0, w / 2, h);
      ctx.fillStyle = '#0000FF'; ctx.fillRect(w / 2, 0, w / 2, h);
      return cv.toDataURL('image/png');
    };
    return { wide: mk(1600, 400), tall: mk(400, 1600) };
  })()`);

  /* ---- storage half ---- */
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cozyink-paper-'));
  const wide = Store.importImagePaper(tmp, {
    name: 'Wide', dataUrl: imgs.wide, width: 1600, height: 400, bg: '#112233',
  });
  const tall = Store.importImagePaper(tmp, {
    name: 'Tall', dataUrl: imgs.tall, width: 400, height: 1600, bg: '#445566',
  });
  // Default placement = fit-to-page, ratio locked.
  assert(wide.w === 794 && wide.x === 0 && nearRatio(wide.y, 462.25),
    'wide default fit 794 wide centred, got ' + JSON.stringify(wide));
  assert(Math.abs(tall.w-280.75)<0.1 && Math.abs(tall.x-256.625)<0.1 && tall.y === 0,
    'tall default fit 1123 tall centred, got ' + JSON.stringify(tall));
  assert(Store.listImagePapers(tmp).length === 2, 'both templates listed');
  assert(Store.getImagePaperData(tmp, wide.id).startsWith('data:image/png;base64,'),
    'template bytes readable from userData');
  assert(fs.existsSync(path.join(tmp, 'paper-templates', wide.id + '.png')),
    'template file lives in userData/paper-templates');

  const bc = Store.createBookcase(tmp, 'Shelf');
  const nb = Store.createNotebook(tmp, bc.id, 'Notes', {});
  Store.addPage(tmp, bc.id, nb.id, 'blank', null, {});
  Store.addPage(tmp, bc.id, nb.id, 'blank', null, {});
  let book = Store.getNotebook(tmp, bc.id, nb.id);
  assert(book.pages.length === 3, 'notebook has 3 pages');
  const [p1, p2, p3] = book.pages.map((p) => p.id);
  const widePaper = { template: 'image', pattern: null, custom: null, image: wide };
  const tallPaper = { template: 'image', pattern: null, custom: null, image: tall };

  // Scope: this page only.
  let r = Store.applyPaperScope(tmp, bc.id, nb.id, widePaper, 'page', p1);
  assert(r.changed === 1, 'page scope changed 1');
  book = Store.getNotebook(tmp, bc.id, nb.id);
  assert(book.pages[0].template === 'image' && book.pages[0].paperImage.id === wide.id,
    'page 1 got wide image paper');
  assert(book.pages[1].template !== 'image', 'page 2 untouched by page scope');
  assert(book.meta.paper.template !== 'image', 'notebook default untouched by page scope');

  // Scope: new pages only.
  r = Store.applyPaperScope(tmp, bc.id, nb.id, tallPaper, 'new', p1);
  assert(r.changed === 0, 'new scope changed 0 existing');
  book = Store.getNotebook(tmp, bc.id, nb.id);
  assert(book.meta.paper.template === 'image' && book.meta.paper.image.id === tall.id,
    'notebook default is tall image paper');
  assert(book.pages[1].template !== 'image', 'existing page untouched by new scope');
  const p4 = Store.addPage(tmp, bc.id, nb.id, 'blank', null, {});
  assert(p4.template === 'image' && p4.paperImage.id === tall.id,
    'new page inherits image paper default');

  // Scope: whole notebook (moved/scaled placement snapshot).
  const movedWide = { ...wide, x: 100, y: 200, w: 397 };
  r = Store.applyPaperScope(tmp, bc.id, nb.id,
    { ...widePaper, image: movedWide }, 'whole', p1);
  assert(r.changed === 4, 'whole scope changed all 4 pages, got ' + r.changed);
  book = Store.getNotebook(tmp, bc.id, nb.id);
  assert(book.pages.every((pg) => pg.template === 'image' &&
    pg.paperImage.id === wide.id && pg.paperImage.w === 397 && pg.paperImage.x === 100),
    'every page carries the moved placement snapshot');
  assert(book.meta.paper.image.w === 397, 'default carries placement too');
  // Save/load: write a page back through savePage, re-read.
  const pg = book.pages[0];
  pg.strokes = [{ tool: 'pen', color: '#00AA00', size: 6,
    points: [{ x: 10, y: 10, p: 0.5 }, { x: 200, y: 10, p: 0.5 }] }];
  Store.savePage(tmp, bc.id, nb.id, pg);
  book = Store.getNotebook(tmp, bc.id, nb.id);
  assert(book.pages[0].paperImage.id === wide.id && book.pages[0].strokes.length === 1,
    'save/load round-trip keeps image paper + ink');

  // Update library template: applied snapshots must not move.
  Store.updateImagePaper(tmp, { ...wide, name: 'Wide v2', x: 0, y: 0, w: 794 });
  book = Store.getNotebook(tmp, bc.id, nb.id);
  assert(book.pages[0].paperImage.w === 397, 'library edit does not move applied pages');

  // Delete referenced template: leaves picker, pages keep paper.
  let del = Store.deleteImagePaper(tmp, wide.id);
  assert(del.keptForPages === true, 'referenced template file kept for pages');
  assert(!Store.listImagePapers(tmp).some((x) => x.id === wide.id),
    'deleted template leaves the picker list');
  assert(Store.getImagePaperData(tmp, wide.id).length > 100,
    'applied pages can still load the deleted template image');
  // Delete unreferenced template: file removed. (Tall is only the
  // old default — whole-scope replaced it, and p4 was overwritten.)
  del = Store.deleteImagePaper(tmp, tall.id);
  assert(del.keptForPages === false, 'unreferenced template not kept');
  let gone = false;
  try { Store.getImagePaperData(tmp, tall.id); } catch (e) { gone = true; }
  assert(gone, 'unreferenced template file removed');

  // Share round-trip into a fresh library carries template bytes.
  const pkg = Share.buildPackage(tmp, bc.id, nb.id, []);
  assert(pkg.paperTemplates && pkg.paperTemplates[wide.id],
    'share package carries image template bytes');
  const tmp2 = fs.mkdtempSync(path.join(os.tmpdir(), 'cozyink-paper2-'));
  const bc2 = Store.createBookcase(tmp2, 'Shelf2');
  const imported = Share.importPackage(tmp2, bc2.id, Share.packageToText(pkg));
  const book2 = Store.getNotebook(tmp2, bc2.id, imported.nbId);
  assert(book2.pages.every((pg2) => pg2.template === 'image'),
    'imported notebook pages keep image paper');
  assert(Store.getImagePaperData(tmp2, wide.id).length > 100,
    'imported library can load the shared template image');
  console.log('STORAGE ASSERTIONS PASSED (tmp=' + tmp + ')');

  /* ---- renderer half: pixels ---- */
  const report = await win.webContents.executeJavaScript(`(async () => {
    const hooks = window.MacNotesApp;
    const Paper = window.Paper;
    if (!hooks || !Paper) throw new Error('hooks/Paper missing');
    const out = {};
    const px = (cv, x, y) => {
      const d = cv.getContext('2d').getImageData(x, y, 1, 1).data;
      return [d[0], d[1], d[2]];
    };
    const near = (p, rgb, tol) => Math.abs(p[0]-rgb[0])<=tol &&
      Math.abs(p[1]-rgb[1])<=tol && Math.abs(p[2]-rgb[2])<=tol;
    const BG = [0x11, 0x22, 0x33];

    const wideSpec = ${JSON.stringify({ ...wide, x: 0, y: 462.3, w: 794 })};
    const tallSpec = ${JSON.stringify(tall)};
    await Paper.registerImageData(wideSpec.id, ${JSON.stringify(imgs.wide)});
    await Paper.registerImageData(tallSpec.id, ${JSON.stringify(imgs.tall)});

    // Fit math: ratio locked both ways.
    out.wideFit = Paper.fitRect(1600, 400, 794, 1123);
    out.tallFit = Paper.fitRect(400, 1600, 794, 1123);
    out.wideRect = Paper.imageRect(wideSpec);
    out.tallRect = Paper.imageRect(tallSpec);

    // Wide on a page: image band y 462..661, bg above/below.
    const cv = document.createElement('canvas'); cv.width = 794; cv.height = 1123;
    Paper.draw(cv.getContext('2d'), 794, 1123,
      { template: 'image', pattern: null, image: wideSpec });
    out.wideTopBg = px(cv, 397, 100);
    out.wideBottomBg = px(cv, 397, 1000);
    out.wideLeft = px(cv, 100, 562);
    out.wideRight = px(cv, 700, 562);
    out.wideJustAbove = px(cv, 100, 455);
    out.wideJustInside = px(cv, 100, 475);
    out.wideOk = near(out.wideTopBg, BG, 4) && near(out.wideBottomBg, BG, 4) &&
      near(out.wideLeft, [255,0,0], 8) && near(out.wideRight, [0,0,255], 8) &&
      near(out.wideJustAbove, BG, 4) && near(out.wideJustInside, [255,0,0], 8);

    // Tall on a page: image column x 257..537, bg left/right.
    Paper.draw(cv.getContext('2d'), 794, 1123,
      { template: 'image', pattern: null, image: tallSpec });
    const TBG = [0x44, 0x55, 0x66];
    out.tallLeftBg = px(cv, 100, 562);
    out.tallRightBg = px(cv, 700, 562);
    out.tallLeft = px(cv, 320, 562);
    out.tallRight = px(cv, 470, 562);
    out.tallOk = near(out.tallLeftBg, TBG, 4) && near(out.tallRightBg, TBG, 4) &&
      near(out.tallLeft, [255,0,0], 8) && near(out.tallRight, [0,0,255], 8);

    // Moved + scaled placement: w=397 -> h=99.25 exactly (ratio).
    const moved = { ...wideSpec, x: 100, y: 200, w: 397 };
    out.movedRect = Paper.imageRect(moved);
    Paper.draw(cv.getContext('2d'), 794, 1123,
      { template: 'image', pattern: null, image: moved });
    out.movedInside = px(cv, 150, 250);
    out.movedBelow = px(cv, 150, 320); // below 200+99.25=299.25 -> bg
    out.movedOk = near(out.movedInside, [255,0,0], 8) && near(out.movedBelow, BG, 4) &&
      Math.abs(out.movedRect.h - 99.25) < 0.01;

    // Page with ink over the template: thumbnail + PNG export + PDF layers.
    const page = {
      id: 'px1', kind: 'blank', template: 'image', paperImage: wideSpec,
      strokes: [{ tool: 'pen', color: '#00AA00', size: 8,
        points: [{ x: 60, y: 562, p: 0.5 }, { x: 300, y: 562, p: 0.5 }] }],
      images: [], stickers: [], texts: [], codeBoxes: [],
    };
    const thumb = document.createElement('canvas');
    hooks._paintPageThumb(thumb, page, true, false);
    const ts = thumb.width / 794;
    out.thumbBand = px(thumb, Math.round(100*ts), Math.round(520*ts));
    out.thumbBg = px(thumb, Math.round(397*ts), Math.round(100*ts));
    out.thumbOk = near(out.thumbBand, [255,0,0], 40) && near(out.thumbBg, BG, 40);

    const png = await hooks._exportPagePngCanvas(page, { footer: false });
    out.pngSize = [png.width, png.height];
    out.pngBand = px(png, 100, 520);
    out.pngBg = px(png, 397, 100);
    out.pngInk = px(png, 180, 562); // green ink over red template
    out.pngOk = near(out.pngBand, [255,0,0], 8) && near(out.pngBg, BG, 4) &&
      out.pngInk[1] > 100 && out.pngInk[0] < 120;

    const layers = await hooks._compositePageLayers(page,
      { footer: false, scale: 1 });
    out.pdfBottomBand = px(layers.bottom, 700, 562);
    out.pdfBottomBg = px(layers.bottom, 397, 1000);
    out.pdfOk = near(out.pdfBottomBand, [0,0,255], 8) &&
      near(out.pdfBottomBg, BG, 4);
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
  assert(Math.abs(report.wideFit.h - 198.5) < 0.01 && report.wideFit.w === 794,
    'wide fit rect ratio');
  assert(Math.abs(report.tallFit.w - 280.75) < 0.01 && report.tallFit.h === 1123,
    'tall fit rect ratio');
  assert(report.wideOk, 'wide image fitted, bg leftover, not distorted');
  assert(report.tallOk, 'tall image fitted, bg leftover, not distorted');
  assert(report.movedOk, 'moved/scaled placement ratio locked');
  assert(report.thumbOk, 'thumbnail includes image template');
  assert(report.pngOk, 'PNG export includes template with ink on top');
  assert(report.pdfOk, 'PDF bottom layer includes template');
  assert(report.printImgCount === 2, 'print root bottom+top');

  const pdf = await win.webContents.printToPDF({
    pageSize: 'A4', printBackground: true, margins: { marginType: 'none' },
  });
  fs.writeFileSync(outPath, pdf);
  assert(pdf.length > 5000, 'PDF has content, bytes=' + pdf.length);
  console.log('PDF written: ' + outPath + ' (' + pdf.length + ' bytes)');
  console.log('ALL ASSERTIONS PASSED');
  app.exit(0);
}).catch((e) => {
  console.error(e && e.stack || e);
  app.exit(1);
});
