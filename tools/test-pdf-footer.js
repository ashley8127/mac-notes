#!/usr/bin/env electron
/* Real PDF-export footer test (Electron, headless-friendly).
 *
 * Usage:
 *   electron tools/test-pdf-footer.js [out.pdf]
 *   xvfb-run -a electron --no-sandbox tools/test-pdf-footer.js /tmp/footer.pdf
 *
 * Loads the real renderer, stubs Store.getSettings with a saved
 * profile, then runs the app's own resolveExportProfileName +
 * drawExportFooter over two A4 page canvases, builds the print root
 * exactly like exportNotebookPdf (210x297mm images, decode awaited)
 * and printToPDFs it. Asserts: the resolved name is the saved
 * profile name (never "you"), the footer text carries it, combo
 * capture helpers name real combos, and the PDF has 2 pages.
 * Visual/pixel check of the footer on each page:
 *   pdftoppm -png -r 72 out.pdf page   # footer pill at bottom centre
 */
'use strict';
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');

/* Electron's argv layout varies (app path may or may not be present),
   so take the last argument that looks like a PDF path. */
const pdfArg = process.argv.slice(1).filter((a) => /\.pdf$/i.test(a)).pop();
const outPath = pdfArg
  ? path.resolve(pdfArg)
  : path.join(__dirname, 'test-pdf-footer-out.pdf');
const PROFILE_NAME = 'Ngoc Anh Test';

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
    const out = {};
    const hooks = window.MacNotesApp;
    if (!hooks) throw new Error('MacNotesApp test hooks missing');
    // Saved profile in settings.json, as Settings would display it.
    window.Store = {
      getSettings: async () => ({
        profile: { name: ${JSON.stringify(PROFILE_NAME)},
                   avatarDataUrl: null, accent: '#C65D7B' },
        profilePromptDismissed: true,
      }),
    };
    out.resolvedName = await hooks._resolveExportProfileName();
    out.footerText = hooks._exportFooterText(out.resolvedName);
    out.emptyFooterText = hooks._exportFooterText('');
    // Deco combo helpers: modifier-first, real key second.
    out.comboShiftOnly = hooks._comboOf(
      { key: 'Shift', code: 'ShiftLeft', shiftKey: true });
    out.comboCmdShiftZ = hooks._comboOf(
      { key: 'Z', code: 'KeyZ', metaKey: true, shiftKey: true });
    out.comboShiftDigit = hooks._comboOf(
      { key: '!', code: 'Digit1', shiftKey: true });
    out.comboAltB = hooks._comboOf(
      { key: '∫', code: 'KeyB', altKey: true });
    out.comboSpace = hooks._comboOf(
      { key: ' ', code: 'Space', ctrlKey: true });
    out.canonLegacy = hooks._canonicalCombo('shift+!');
    out.canonBroken = hooks._canonicalCombo('Shift');
    out.canonCommand = hooks._canonicalCombo('Command+z');
    // Two exported pages with the footer, print root as in the app.
    const imgs = [];
    for (let i = 0; i < 2; i++) {
      const c = document.createElement('canvas');
      c.width = 794; c.height = 1123;
      const x = c.getContext('2d');
      x.fillStyle = '#ffffff'; x.fillRect(0, 0, 794, 1123);
      x.fillStyle = '#333333'; x.font = '28px sans-serif';
      x.fillText('Page ' + (i + 1), 60, 80);
      out['footerDrawn' + i] = hooks._drawExportFooter(x, out.resolvedName);
      imgs.push(c.toDataURL('image/png'));
    }
    const root = document.createElement('div');
    root.id = 'print-root';
    imgs.forEach((src, i) => {
      const im = document.createElement('img');
      im.style.cssText = 'width:210mm;height:297mm;display:block;' +
        (i < imgs.length - 1 ? 'page-break-after:always;' : '');
      im.src = src;
      root.appendChild(im);
    });
    document.body.classList.add('printing');
    document.body.appendChild(root);
    await Promise.all([...root.querySelectorAll('img')]
      .map((im) => im.decode().catch(() => {})));
    return out;
  })()`);

  assert(report.resolvedName === PROFILE_NAME,
    'resolved name ' + JSON.stringify(report.resolvedName));
  assert(report.footerText ===
    'This notebook was created by ' + PROFILE_NAME + '!',
    'footer text ' + JSON.stringify(report.footerText));
  assert(report.emptyFooterText === '', 'empty name must give no footer');
  assert(report.footerDrawn0 && report.footerDrawn1, 'footer not drawn');
  assert(report.comboShiftOnly === '', 'modifier-only must not be a combo');
  assert(report.comboCmdShiftZ === 'Cmd+Shift+Z', report.comboCmdShiftZ);
  assert(report.comboShiftDigit === 'Shift+1', report.comboShiftDigit);
  assert(report.comboAltB === 'Alt+B', report.comboAltB);
  assert(report.comboSpace === 'Ctrl+Space', report.comboSpace);
  assert(report.canonLegacy === 'Shift+1', report.canonLegacy);
  assert(report.canonBroken === '', 'broken legacy Shift slot must be inert');
  assert(report.canonCommand === 'Cmd+Z', report.canonCommand);

  const pdf = await win.webContents.printToPDF({
    pageSize: 'A4', printBackground: true, margins: { marginType: 'none' },
  });
  fs.writeFileSync(outPath, pdf);
  const count = /\/Count (\d+)/.exec(pdf.toString('latin1'));
  assert(count && Number(count[1]) === 2,
    'PDF page count ' + (count && count[1]) + ', expected 2');
  console.log('PASS pdf-footer: name="' + report.resolvedName +
    '" footer="' + report.footerText + '" pages=2 -> ' + outPath);
  app.quit();
}).catch((e) => {
  console.error('FAIL pdf-footer:', e && e.message ? e.message : e);
  app.exit(1);
});
