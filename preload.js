// MacNotes — preload script.
// Exposes a minimal, typed-safe API to the renderer via contextBridge.
// No Node access leaks into the renderer (contextIsolation on, nodeIntegration off).
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('macNotes', {
  storage: {
    listNotebooks: () => ipcRenderer.invoke('storage:list-notebooks'),
    createNotebook: (title) => ipcRenderer.invoke('storage:create-notebook', title),
    renameNotebook: (id, title) => ipcRenderer.invoke('storage:rename-notebook', id, title),
    deleteNotebook: (id) => ipcRenderer.invoke('storage:delete-notebook', id),
    getNotebook: (id) => ipcRenderer.invoke('storage:get-notebook', id),
    savePage: (notebookId, page) => ipcRenderer.invoke('storage:save-page', notebookId, page),
    addPage: (notebookId, kind, pdfRef) => ipcRenderer.invoke('storage:add-page', notebookId, kind, pdfRef),
    deletePage: (notebookId, pageId) => ipcRenderer.invoke('storage:delete-page', notebookId, pageId),
    movePage: (notebookId, pageId, newIndex) => ipcRenderer.invoke('storage:move-page', notebookId, pageId, newIndex),
    saveAsset: (notebookId, name, dataBase64) => ipcRenderer.invoke('storage:save-asset', notebookId, name, dataBase64),
    readAsset: (notebookId, relPath) => ipcRenderer.invoke('storage:read-asset', notebookId, relPath),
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
