// MacNotes — Electron main process.
// Window + native menu + IPC bridge. Storage logic lives in ./main/storage.js
// (written by a teammate); this file only delegates to it.
const { app, BrowserWindow, Menu, ipcMain, dialog, Notification } = require('electron');
const path = require('path');
const fs = require('fs/promises');
const fsSync = require('fs');
const Store = require('./main/storage.js');
const Ai = require('./main/ai.js');

let mainWindow = null;

function getBaseDir() {
  // Home = library root: ~/Library/Application Support/MacNotes on macOS.
  return app.getPath('userData');
}

// Organizer module (calendar / whiteboard / reminders) is written by a
// parallel worker; load lazily so a missing module fails with a clear
// IPC error instead of crashing the app at startup.
let Organizer = null;
function org() {
  if (!Organizer) {
    try { Organizer = require('./main/organizer.js'); }
    catch (e) { throw new Error('Organizer isn’t ready: ' + e.message); }
  }
  return Organizer;
}

/* ---- Reminder notifications ----
   For each not-done, not-yet-notified reminder with a future due time,
   arm a setTimeout (delay capped at 2^31-1 ms, re-arming past that);
   a 60s poll catches reminders that became due while timers were
   capped, the machine slept, or the app was closed at due time.
   Firing persists notifiedAt via the organizer so it never fires twice. */
let reminderTimers = [];
let reminderPollTimer = null;
const MAX_TIMEOUT_MS = 2147483647; // 2^31 - 1

function clearReminderTimers() {
  for (const t of reminderTimers) clearTimeout(t);
  reminderTimers = [];
}

function fireReminder(id) {
  try {
    if (!Notification.isSupported()) return;
    const baseDir = getBaseDir();
    const r = org().listReminders(baseDir).find((x) => x.id === id);
    if (!r || r.done || r.notifiedAt || !r.due) return;
    const dueMs = Date.parse(r.due);
    if (Number.isNaN(dueMs) || dueMs > Date.now() + 500) return; // not due yet
    new Notification({ title: 'MacNotes reminder', body: r.text }).show();
    org().markReminderNotified(baseDir, r.id);
  } catch (err) {
    console.error('Reminder notification failed:', err);
  }
}

function checkDueReminders() {
  try {
    if (!Notification.isSupported()) return;
    const now = Date.now();
    for (const r of org().listReminders(getBaseDir())) {
      if (r.done || r.notifiedAt || !r.due) continue;
      const dueMs = Date.parse(r.due);
      if (!Number.isNaN(dueMs) && dueMs <= now) fireReminder(r.id);
    }
  } catch (err) {
    console.error('Reminder poll failed:', err);
  }
}

function scheduleReminders() {
  clearReminderTimers();
  try {
    if (!Notification.isSupported()) return;
    const now = Date.now();
    for (const r of org().listReminders(getBaseDir())) {
      if (r.done || r.notifiedAt || !r.due) continue;
      const dueMs = Date.parse(r.due);
      if (Number.isNaN(dueMs)) continue;
      const delay = dueMs - now;
      if (delay <= 0) continue; // overdue: the poll/immediate check fires it
      if (delay > MAX_TIMEOUT_MS) {
        reminderTimers.push(setTimeout(scheduleReminders, MAX_TIMEOUT_MS));
      } else {
        const id = r.id;
        reminderTimers.push(setTimeout(() => fireReminder(id), delay));
      }
    }
  } catch (err) {
    console.error('Reminder scheduling failed:', err);
  }
  if (!reminderPollTimer) {
    reminderPollTimer = setInterval(checkDueReminders, 60 * 1000);
  }
  checkDueReminders(); // fire anything already overdue (e.g. app was closed)
}

/* ---- Library auto-backup ----
   If settings.autoBackup && settings.backupFolder: write
   macnotes-backup-<yyyy-mm-dd>.zip into backupFolder on app quit and
   once per day while running (checked on ready + hourly). Failures
   are logged, never crash the app. */
let autoBackupTimer = null;
let quitBackupDone = false;

function backupDateStr(d) {
  d = d || new Date();
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') +
    '-' + String(d.getDate()).padStart(2, '0');
}

function runAutoBackup(reason) {
  try {
    const baseDir = getBaseDir();
    const settings = Store.getSettings(baseDir);
    if (!settings.autoBackup || !settings.backupFolder) return;
    const dest = path.join(settings.backupFolder, 'macnotes-backup-' + backupDateStr() + '.zip');
    if (reason === 'daily' && fsSync.existsSync(dest)) return; // already backed up today
    const result = Store.exportLibraryZip(baseDir, dest);
    console.log('Auto-backup (' + reason + '):', result.path, result.bytes, 'bytes');
  } catch (err) {
    console.error('Auto-backup failed:', err);
  }
}

function scheduleAutoBackup() {
  runAutoBackup('daily');
  if (!autoBackupTimer) {
    autoBackupTimer = setInterval(() => runAutoBackup('daily'), 60 * 60 * 1000);
  }
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 860,
    minWidth: 900,
    minHeight: 600,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });
  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  mainWindow.on('closed', () => { mainWindow = null; });
}

function buildMenu() {
  const isMac = process.platform === 'darwin';
  const template = [
    ...(isMac ? [{ role: 'appMenu' }] : []),
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' },
        { role: 'redo' },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'selectAll' },
      ],
    },
    {
      label: 'View',
      submenu: [
        { role: 'reload' },
        { role: 'forceReload' },
        { role: 'toggleDevTools' },
        { type: 'separator' },
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' },
      ],
    },
    {
      label: 'Window',
      submenu: [
        { role: 'minimize' },
        { role: 'zoom' },
        ...(isMac
          ? [{ type: 'separator' }, { role: 'front' }, { type: 'separator' }, { role: 'window' }]
          : [{ role: 'close' }]),
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

// Wrap a handler so errors come back as {error: ...} instead of throwing.
function safe(fn) {
  return async (...args) => {
    try {
      const result = await fn(...args);
      return result === undefined ? { ok: true } : result;
    } catch (err) {
      return { error: String(err && err.message ? err.message : err) };
    }
  };
}

function registerIpc() {
  const baseDir = getBaseDir();

  ipcMain.handle('storage:list-bookcases', safe(() => Store.listBookcases(baseDir)));
  ipcMain.handle('storage:create-bookcase', safe((e, title, opts) => Store.createBookcase(baseDir, title, opts)));
  ipcMain.handle('storage:rename-bookcase', safe((e, id, title) => Store.renameBookcase(baseDir, id, title)));
  ipcMain.handle('storage:delete-bookcase', safe((e, id) => Store.deleteBookcase(baseDir, id)));
  ipcMain.handle('storage:set-bookcase-palette', safe((e, bcId, paletteId, palette) => Store.setBookcasePalette(baseDir, bcId, paletteId, palette)));
  ipcMain.handle('storage:list-notebooks', safe((e, bcId) => Store.listNotebooks(baseDir, bcId)));
  ipcMain.handle('storage:create-notebook', safe((e, bcId, title, opts) => Store.createNotebook(baseDir, bcId, title, opts)));
  ipcMain.handle('storage:set-notebook-cover', safe((e, bcId, nbId, cover) => Store.setNotebookCover(baseDir, bcId, nbId, cover)));
  ipcMain.handle('storage:set-notebook-paper', safe((e, bcId, nbId, paper) => Store.setNotebookPaper(baseDir, bcId, nbId, paper)));
  ipcMain.handle('storage:import-pdf-book', safe((e, bcId, title, dataBase64) => Store.importPdfBook(baseDir, bcId, title, dataBase64)));
  ipcMain.handle('storage:get-book-pdf', safe((e, bcId, nbId) => Store.getBookPdf(baseDir, bcId, nbId)));
  ipcMain.handle('storage:search', safe((e, query) => Store.searchLibrary(baseDir, query)));
  ipcMain.handle('storage:rename-notebook', safe((e, bcId, id, title) => Store.renameNotebook(baseDir, bcId, id, title)));
  ipcMain.handle('storage:delete-notebook', safe((e, bcId, id) => Store.deleteNotebook(baseDir, bcId, id)));
  ipcMain.handle('storage:get-notebook', safe((e, bcId, id) => Store.getNotebook(baseDir, bcId, id)));
  ipcMain.handle('storage:save-page', safe((e, bcId, notebookId, page) => Store.savePage(baseDir, bcId, notebookId, page)));
  ipcMain.handle('storage:add-page', safe((e, bcId, notebookId, kind, pdfRef, opts) => Store.addPage(baseDir, bcId, notebookId, kind, pdfRef, opts)));
  ipcMain.handle('storage:delete-page', safe((e, bcId, notebookId, pageId) => Store.deletePage(baseDir, bcId, notebookId, pageId)));
  ipcMain.handle('storage:move-page', safe((e, bcId, notebookId, pageId, newIndex) => Store.movePage(baseDir, bcId, notebookId, pageId, newIndex)));
  ipcMain.handle('storage:save-asset', safe((e, bcId, notebookId, name, dataBase64) => Store.saveAsset(baseDir, bcId, notebookId, name, dataBase64)));
  ipcMain.handle('storage:read-asset', safe((e, bcId, notebookId, relPath) => Store.readAsset(baseDir, bcId, notebookId, relPath)));
  ipcMain.handle('storage:insert-page', safe((e, bcId, nbId, index, kind, pdfRef, opts) => Store.insertPage(baseDir, bcId, nbId, index, kind, pdfRef, opts)));
  ipcMain.handle('storage:set-page-bookmark', safe((e, bcId, nbId, pageId, color) => Store.setPageBookmark(baseDir, bcId, nbId, pageId, color)));
  ipcMain.handle('storage:set-page-template', safe((e, bcId, nbId, pageId, template) => Store.setPageTemplate(baseDir, bcId, nbId, pageId, template)));
  ipcMain.handle('storage:list-page-versions', safe((e, bcId, nbId, pageId) => Store.listPageVersions(baseDir, bcId, nbId, pageId)));
  ipcMain.handle('storage:restore-page-version', safe((e, bcId, nbId, pageId, date) => Store.restorePageVersion(baseDir, bcId, nbId, pageId, date)));
  ipcMain.handle('storage:set-notebook-password', safe((e, bcId, nbId, password) => Store.setNotebookPassword(baseDir, bcId, nbId, password)));
  ipcMain.handle('storage:unlock-notebook', safe((e, bcId, nbId, password) => Store.unlockNotebook(baseDir, bcId, nbId, password)));
  ipcMain.handle('storage:lock-notebook', safe((e, bcId, nbId) => Store.lockNotebook(baseDir, bcId, nbId)));
  ipcMain.handle('storage:get-settings', safe(() => Store.getSettings(baseDir)));
  ipcMain.handle('storage:save-settings', safe((e, patch) => Store.saveSettings(baseDir, patch)));
  ipcMain.handle('storage:export-library', safe(async () => {
    const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, {
      defaultPath: 'macnotes-backup-' + backupDateStr() + '.zip',
      filters: [{ name: 'ZIP backup', extensions: ['zip'] }],
    });
    if (canceled || !filePath) return { canceled: true };
    const result = Store.exportLibraryZip(baseDir, filePath);
    return { canceled: false, path: result.path, bytes: result.bytes };
  }));

  ipcMain.handle('organizer:get-day-note', safe((e, date) => org().getDayNote(baseDir, date)));
  ipcMain.handle('organizer:save-day-note', safe((e, date, text) => org().saveDayNote(baseDir, date, text)));
  ipcMain.handle('organizer:list-month-notes', safe((e, yyyyMm) => org().listMonthNotes(baseDir, yyyyMm)));
  ipcMain.handle('organizer:list-events', safe((e, yyyyMm) => org().listEvents(baseDir, yyyyMm)));
  ipcMain.handle('organizer:add-event', safe((e, event) => org().addEvent(baseDir, event)));
  ipcMain.handle('organizer:update-event', safe((e, id, patch) => org().updateEvent(baseDir, id, patch)));
  ipcMain.handle('organizer:delete-event', safe((e, id) => org().deleteEvent(baseDir, id)));
  ipcMain.handle('organizer:get-whiteboard', safe(() => org().getWhiteboard(baseDir)));
  ipcMain.handle('organizer:save-whiteboard', safe((e, data) => org().saveWhiteboard(baseDir, data)));
  ipcMain.handle('organizer:list-reminders', safe(() => org().listReminders(baseDir)));
  ipcMain.handle('organizer:add-reminder', safe((e, text, due) => {
    const r = org().addReminder(baseDir, text, due);
    scheduleReminders();
    return r;
  }));
  ipcMain.handle('organizer:toggle-reminder', safe((e, id, done) => {
    const r = org().toggleReminder(baseDir, id, done);
    scheduleReminders();
    return r;
  }));
  ipcMain.handle('organizer:delete-reminder', safe((e, id) => {
    const r = org().deleteReminder(baseDir, id);
    scheduleReminders();
    return r;
  }));
  ipcMain.handle('organizer:get-pinboard', safe(() => org().getPinboard(baseDir)));
  ipcMain.handle('organizer:save-pinboard', safe((e, data) => org().savePinboard(baseDir, data)));
  ipcMain.handle('organizer:add-pin-note', safe((e, text, color, x, y) => org().addPinNote(baseDir, text, color, x, y)));
  ipcMain.handle('organizer:add-pin-picture', safe((e, dataUrl, x, y) => org().addPinPicture(baseDir, dataUrl, x, y)));
  ipcMain.handle('organizer:update-pin-note', safe((e, id, patch) => org().updatePinNote(baseDir, id, patch)));
  ipcMain.handle('organizer:delete-pin-note', safe((e, id) => org().deletePinNote(baseDir, id)));

  /* AI (Gemini): the key lives in <userData>/ai-config.json, provisioned
     by Mie — it is never sent to the renderer. Content goes to Google
     only when the owner presses an AI button. */
  ipcMain.handle('ai:status', safe(() => Ai.getAiStatus(baseDir)));
  ipcMain.handle('ai:set-key', safe((e, key) => Ai.setAiKey(baseDir, key)));
  ipcMain.handle('ai:recognize', safe((e, imageBase64) => Ai.recognizeHandwriting(baseDir, imageBase64)));
  ipcMain.handle('ai:summarize', safe((e, input) => Ai.summarize(baseDir, input)));
  ipcMain.handle('ai:chat', safe((e, input) => Ai.chatAboutNotebook(baseDir, input)));
  ipcMain.handle('ai:flashcards', safe((e, input) => Ai.makeFlashcards(baseDir, input)));

  ipcMain.handle('dialog:open-pdf', safe(async () => {
    const { canceled, filePaths } = await dialog.showOpenDialog(mainWindow, {
      filters: [{ name: 'PDF', extensions: ['pdf'] }],
      properties: ['openFile'],
    });
    if (canceled || !filePaths.length) return { canceled: true };
    const buf = await fs.readFile(filePaths[0]);
    return { canceled: false, name: path.basename(filePaths[0]), dataBase64: buf.toString('base64') };
  }));

  ipcMain.handle('dialog:open-image', safe(async () => {
    const { canceled, filePaths } = await dialog.showOpenDialog(mainWindow, {
      filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp'] }],
      properties: ['openFile'],
    });
    if (canceled || !filePaths.length) return { canceled: true };
    const buf = await fs.readFile(filePaths[0]);
    return { canceled: false, name: path.basename(filePaths[0]), dataBase64: buf.toString('base64') };
  }));

  ipcMain.handle('export:save-png', safe(async (e, dataUrl, defaultName) => {
    const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, {
      defaultPath: defaultName || 'page.png',
      filters: [{ name: 'PNG image', extensions: ['png'] }],
    });
    if (canceled || !filePath) return { canceled: true };
    const base64 = String(dataUrl).replace(/^data:image\/png;base64,/, '');
    await fs.writeFile(filePath, Buffer.from(base64, 'base64'));
    return { canceled: false, filePath };
  }));

  ipcMain.handle('export:notebook-pdf', safe(async (e, defaultName) => {
    const win = BrowserWindow.getFocusedWindow() || mainWindow;
    if (!win) return { error: 'No window available' };
    // Full-bleed A4: each exported page image is exactly 794x1123 CSS px
    // (210x297mm at 96dpi), so margins must be none or Chromium's default
    // margins shrink/clip it and spill onto extra pages.
    const pdfData = await win.webContents.printToPDF({
      pageSize: 'A4', printBackground: true, margins: { marginType: 'none' },
    });
    const { canceled, filePath } = await dialog.showSaveDialog(win, {
      defaultPath: defaultName || 'notebook.pdf',
      filters: [{ name: 'PDF', extensions: ['pdf'] }],
    });
    if (canceled || !filePath) return { canceled: true };
    await fs.writeFile(filePath, pdfData);
    return { canceled: false, filePath };
  }));
}

app.whenReady().then(() => {
  buildMenu();
  registerIpc();
  scheduleReminders();
  scheduleAutoBackup();
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('before-quit', () => {
  if (!quitBackupDone) {
    quitBackupDone = true;
    runAutoBackup('quit'); // synchronous zip; failures only logged
  }
  clearReminderTimers();
  if (autoBackupTimer) clearInterval(autoBackupTimer);
  autoBackupTimer = null;
  if (reminderPollTimer) clearInterval(reminderPollTimer);
  reminderPollTimer = null;
});
