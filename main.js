// MacNotes — Electron main process.
// Window + native menu + IPC bridge. Storage logic lives in ./main/storage.js
// (written by a teammate); this file only delegates to it.
const { app, BrowserWindow, Menu, ipcMain, dialog } = require('electron');
const path = require('path');
const fs = require('fs/promises');
const Store = require('./main/storage.js');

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
    catch (e) { throw new Error('Organizer chưa sẵn sàng: ' + e.message); }
  }
  return Organizer;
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
  ipcMain.handle('storage:create-bookcase', safe((e, title) => Store.createBookcase(baseDir, title)));
  ipcMain.handle('storage:rename-bookcase', safe((e, id, title) => Store.renameBookcase(baseDir, id, title)));
  ipcMain.handle('storage:delete-bookcase', safe((e, id) => Store.deleteBookcase(baseDir, id)));
  ipcMain.handle('storage:list-notebooks', safe((e, bcId) => Store.listNotebooks(baseDir, bcId)));
  ipcMain.handle('storage:create-notebook', safe((e, bcId, title) => Store.createNotebook(baseDir, bcId, title)));
  ipcMain.handle('storage:rename-notebook', safe((e, bcId, id, title) => Store.renameNotebook(baseDir, bcId, id, title)));
  ipcMain.handle('storage:delete-notebook', safe((e, bcId, id) => Store.deleteNotebook(baseDir, bcId, id)));
  ipcMain.handle('storage:get-notebook', safe((e, bcId, id) => Store.getNotebook(baseDir, bcId, id)));
  ipcMain.handle('storage:save-page', safe((e, bcId, notebookId, page) => Store.savePage(baseDir, bcId, notebookId, page)));
  ipcMain.handle('storage:add-page', safe((e, bcId, notebookId, kind, pdfRef) => Store.addPage(baseDir, bcId, notebookId, kind, pdfRef)));
  ipcMain.handle('storage:delete-page', safe((e, bcId, notebookId, pageId) => Store.deletePage(baseDir, bcId, notebookId, pageId)));
  ipcMain.handle('storage:move-page', safe((e, bcId, notebookId, pageId, newIndex) => Store.movePage(baseDir, bcId, notebookId, pageId, newIndex)));
  ipcMain.handle('storage:save-asset', safe((e, bcId, notebookId, name, dataBase64) => Store.saveAsset(baseDir, bcId, notebookId, name, dataBase64)));
  ipcMain.handle('storage:read-asset', safe((e, bcId, notebookId, relPath) => Store.readAsset(baseDir, bcId, notebookId, relPath)));

  ipcMain.handle('organizer:get-day-note', safe((e, date) => org().getDayNote(baseDir, date)));
  ipcMain.handle('organizer:save-day-note', safe((e, date, text) => org().saveDayNote(baseDir, date, text)));
  ipcMain.handle('organizer:list-month-notes', safe((e, yyyyMm) => org().listMonthNotes(baseDir, yyyyMm)));
  ipcMain.handle('organizer:get-whiteboard', safe(() => org().getWhiteboard(baseDir)));
  ipcMain.handle('organizer:save-whiteboard', safe((e, data) => org().saveWhiteboard(baseDir, data)));
  ipcMain.handle('organizer:list-reminders', safe(() => org().listReminders(baseDir)));
  ipcMain.handle('organizer:add-reminder', safe((e, text, due) => org().addReminder(baseDir, text, due)));
  ipcMain.handle('organizer:toggle-reminder', safe((e, id, done) => org().toggleReminder(baseDir, id, done)));
  ipcMain.handle('organizer:delete-reminder', safe((e, id) => org().deleteReminder(baseDir, id)));
  ipcMain.handle('organizer:get-pinboard', safe(() => org().getPinboard(baseDir)));
  ipcMain.handle('organizer:save-pinboard', safe((e, data) => org().savePinboard(baseDir, data)));
  ipcMain.handle('organizer:add-pin-note', safe((e, text, color, x, y) => org().addPinNote(baseDir, text, color, x, y)));
  ipcMain.handle('organizer:update-pin-note', safe((e, id, patch) => org().updatePinNote(baseDir, id, patch)));
  ipcMain.handle('organizer:delete-pin-note', safe((e, id) => org().deletePinNote(baseDir, id)));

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
    const pdfData = await win.webContents.printToPDF({ pageSize: 'A4', printBackground: true });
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
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
