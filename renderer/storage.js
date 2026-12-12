/* MacNotes renderer-side storage client: thin wrappers over the preload bridge.
   Library hierarchy: Library > Bookcase > Notebook > Page. */
(function () {
  function bridge() {
    if (!window.macNotes || !window.macNotes.storage) throw new Error('preload bridge missing');
    return window.macNotes.storage;
  }
  function orgBridge() {
    if (!window.macNotes || !window.macNotes.organizer) throw new Error('preload bridge missing (organizer)');
    return window.macNotes.organizer;
  }
  window.Store = {
    listBookcases: () => bridge().listBookcases(),
    createBookcase: (title) => bridge().createBookcase(title),
    renameBookcase: (id, title) => bridge().renameBookcase(id, title),
    deleteBookcase: (id) => bridge().deleteBookcase(id),
    listNotebooks: (bcId) => bridge().listNotebooks(bcId),
    createNotebook: (bcId, title) => bridge().createNotebook(bcId, title),
    renameNotebook: (bcId, id, title) => bridge().renameNotebook(bcId, id, title),
    deleteNotebook: (bcId, id) => bridge().deleteNotebook(bcId, id),
    getNotebook: (bcId, id) => bridge().getNotebook(bcId, id),
    savePage: (bcId, notebookId, page) => bridge().savePage(bcId, notebookId, page),
    addPage: (bcId, notebookId, kind, pdfRef) => bridge().addPage(bcId, notebookId, kind, pdfRef),
    deletePage: (bcId, notebookId, pageId) => bridge().deletePage(bcId, notebookId, pageId),
    movePage: (bcId, notebookId, pageId, newIndex) => bridge().movePage(bcId, notebookId, pageId, newIndex),
    saveAsset: (bcId, notebookId, name, dataBase64) => bridge().saveAsset(bcId, notebookId, name, dataBase64),
    readAsset: (bcId, notebookId, relPath) => bridge().readAsset(bcId, notebookId, relPath),
  };
  window.Organizer = {
    getDayNote: (date) => orgBridge().getDayNote(date),
    saveDayNote: (date, text) => orgBridge().saveDayNote(date, text),
    listMonthNotes: (yyyyMm) => orgBridge().listMonthNotes(yyyyMm),
    getWhiteboard: () => orgBridge().getWhiteboard(),
    saveWhiteboard: (data) => orgBridge().saveWhiteboard(data),
    listReminders: () => orgBridge().listReminders(),
    addReminder: (text, due) => orgBridge().addReminder(text, due),
    toggleReminder: (id, done) => orgBridge().toggleReminder(id, done),
    deleteReminder: (id) => orgBridge().deleteReminder(id),
    getPinboard: () => orgBridge().getPinboard(),
    savePinboard: (data) => orgBridge().savePinboard(data),
    addPinNote: (text, color, x, y) => orgBridge().addPinNote(text, color, x, y),
    updatePinNote: (id, patch) => orgBridge().updatePinNote(id, patch),
    deletePinNote: (id) => orgBridge().deletePinNote(id),
  };
})();
