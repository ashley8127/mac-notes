// MacNotes — Electron main process.
// Window + native menu + IPC bridge. Storage logic lives in ./main/storage.js
// (written by a teammate); this file only delegates to it.
const { app, BrowserWindow, Menu, ipcMain, dialog } = require('electron');
const path = require('path');
const fs = require('fs/promises');
const Store = require('./main/storage.js');

let mainWindow = null;

function getBaseDir() {
  return path.join(app.getPath('userData'), 'notebooks');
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

  ipcMain.handle('storage:list-notebooks', safe(() => Store.listNotebooks(baseDir)));
  ipcMain.handle('storage:create-notebook', safe((e, title) => Store.createNotebook(baseDir, title)));
  ipcMain.handle('storage:rename-notebook', safe((e, id, title) => Store.renameNotebook(baseDir, id, title)));
  ipcMain.handle('storage:delete-notebook', safe((e, id) => Store.deleteNotebook(baseDir, id)));
  ipcMain.handle('storage:get-notebook', safe((e, id) => Store.getNotebook(baseDir, id)));
  ipcMain.handle('storage:save-page', safe((e, notebookId, page) => Store.savePage(baseDir, notebookId, page)));
  ipcMain.handle('storage:add-page', safe((e, notebookId, kind, pdfRef) => Store.addPage(baseDir, notebookId, kind, pdfRef)));
  ipcMain.handle('storage:delete-page', safe((e, notebookId, pageId) => Store.deletePage(baseDir, notebookId, pageId)));
  ipcMain.handle('storage:move-page', safe((e, notebookId, pageId, newIndex) => Store.movePage(baseDir, notebookId, pageId, newIndex)));
  ipcMain.handle('storage:save-asset', safe((e, notebookId, name, dataBase64) => Store.saveAsset(baseDir, notebookId, name, dataBase64)));
  ipcMain.handle('storage:read-asset', safe((e, notebookId, relPath) => Store.readAsset(baseDir, notebookId, relPath)));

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
