/* MacNotes renderer-side storage client: thin wrappers over the preload bridge. */
(function () {
  function bridge() {
    if (!window.macNotes || !window.macNotes.storage) throw new Error('preload bridge missing');
    return window.macNotes.storage;
  }
  window.Store = {
    listNotebooks: () => bridge().listNotebooks(),
    createNotebook: (title) => bridge().createNotebook(title),
    renameNotebook: (id, title) => bridge().renameNotebook(id, title),
    deleteNotebook: (id) => bridge().deleteNotebook(id),
    getNotebook: (id) => bridge().getNotebook(id),
    savePage: (notebookId, page) => bridge().savePage(notebookId, page),
    addPage: (notebookId, kind, pdfRef) => bridge().addPage(notebookId, kind, pdfRef),
    deletePage: (notebookId, pageId) => bridge().deletePage(notebookId, pageId),
    movePage: (notebookId, pageId, newIndex) => bridge().movePage(notebookId, pageId, newIndex),
    saveAsset: (notebookId, name, dataBase64) => bridge().saveAsset(notebookId, name, dataBase64),
    readAsset: (notebookId, relPath) => bridge().readAsset(notebookId, relPath),
  };
})();
