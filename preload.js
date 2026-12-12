// MacNotes — preload script.
// Exposes a minimal, typed-safe API to the renderer via contextBridge.
// No Node access leaks into the renderer (contextIsolation on, nodeIntegration off).
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('macNotes', {
  storage: {
    listBookcases: () => ipcRenderer.invoke('storage:list-bookcases'),
    createBookcase: (title) => ipcRenderer.invoke('storage:create-bookcase', title),
    renameBookcase: (id, title) => ipcRenderer.invoke('storage:rename-bookcase', id, title),
    deleteBookcase: (id) => ipcRenderer.invoke('storage:delete-bookcase', id),
    listNotebooks: (bcId) => ipcRenderer.invoke('storage:list-notebooks', bcId),
    createNotebook: (bcId, title) => ipcRenderer.invoke('storage:create-notebook', bcId, title),
    renameNotebook: (bcId, id, title) => ipcRenderer.invoke('storage:rename-notebook', bcId, id, title),
    deleteNotebook: (bcId, id) => ipcRenderer.invoke('storage:delete-notebook', bcId, id),
    getNotebook: (bcId, id) => ipcRenderer.invoke('storage:get-notebook', bcId, id),
    savePage: (bcId, notebookId, page) => ipcRenderer.invoke('storage:save-page', bcId, notebookId, page),
    addPage: (bcId, notebookId, kind, pdfRef) => ipcRenderer.invoke('storage:add-page', bcId, notebookId, kind, pdfRef),
    deletePage: (bcId, notebookId, pageId) => ipcRenderer.invoke('storage:delete-page', bcId, notebookId, pageId),
    movePage: (bcId, notebookId, pageId, newIndex) => ipcRenderer.invoke('storage:move-page', bcId, notebookId, pageId, newIndex),
    saveAsset: (bcId, notebookId, name, dataBase64) => ipcRenderer.invoke('storage:save-asset', bcId, notebookId, name, dataBase64),
    readAsset: (bcId, notebookId, relPath) => ipcRenderer.invoke('storage:read-asset', bcId, notebookId, relPath),
  },
  organizer: {
    getDayNote: (date) => ipcRenderer.invoke('organizer:get-day-note', date),
    saveDayNote: (date, text) => ipcRenderer.invoke('organizer:save-day-note', date, text),
    listMonthNotes: (yyyyMm) => ipcRenderer.invoke('organizer:list-month-notes', yyyyMm),
    getWhiteboard: () => ipcRenderer.invoke('organizer:get-whiteboard'),
    saveWhiteboard: (data) => ipcRenderer.invoke('organizer:save-whiteboard', data),
    listReminders: () => ipcRenderer.invoke('organizer:list-reminders'),
    addReminder: (text, due) => ipcRenderer.invoke('organizer:add-reminder', text, due),
    toggleReminder: (id, done) => ipcRenderer.invoke('organizer:toggle-reminder', id, done),
    deleteReminder: (id) => ipcRenderer.invoke('organizer:delete-reminder', id),
    getPinboard: () => ipcRenderer.invoke('organizer:get-pinboard'),
    savePinboard: (data) => ipcRenderer.invoke('organizer:save-pinboard', data),
    addPinNote: (text, color, x, y) => ipcRenderer.invoke('organizer:add-pin-note', text, color, x, y),
    updatePinNote: (id, patch) => ipcRenderer.invoke('organizer:update-pin-note', id, patch),
    deletePinNote: (id) => ipcRenderer.invoke('organizer:delete-pin-note', id),
  },
  dialog: {
    openPdf: () => ipcRenderer.invoke('dialog:open-pdf'),
    openImage: () => ipcRenderer.invoke('dialog:open-image'),
  },
  export: {
    savePng: (dataUrl, defaultName) => ipcRenderer.invoke('export:save-png', dataUrl, defaultName),
    notebookPdf: (defaultName) => ipcRenderer.invoke('export:notebook-pdf', defaultName),
  },
});
