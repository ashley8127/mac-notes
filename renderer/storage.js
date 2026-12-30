/* CozyInk renderer-side storage client: thin wrappers over the preload bridge.
   Library hierarchy: Library > Bookcase > Notebook > Page.
   Round-2 methods (palettes, covers, paper, PDF books, search, calendar
   events, pin pictures) are forwarded when the bridge provides them; when a
   method is absent (older preload), wrappers reject with a clear message so
   the UI can fall back gracefully instead of crashing. */
(function () {
  function bridge() {
    if (!window.macNotes || !window.macNotes.storage) throw new Error('preload bridge missing');
    return window.macNotes.storage;
  }
  function orgBridge() {
    if (!window.macNotes || !window.macNotes.organizer) throw new Error('preload bridge missing (organizer)');
    return window.macNotes.organizer;
  }
  function opt(getBridge, name, args) {
    var b = getBridge();
    if (typeof b[name] !== 'function') {
      return Promise.reject(new Error('This feature needs a newer backend (' + name + ')'));
    }
    return b[name].apply(b, args);
  }
  window.Store = {
    listBookcases: () => bridge().listBookcases(),
    createBookcase: (title, opts) => bridge().createBookcase(title, opts),
    renameBookcase: (id, title) => bridge().renameBookcase(id, title),
    deleteBookcase: (id) => bridge().deleteBookcase(id),
    setBookcasePalette: (bcId, paletteId, palette) => opt(bridge, 'setBookcasePalette', [bcId, paletteId, palette]),
    listNotebooks: (bcId) => bridge().listNotebooks(bcId),
    createNotebook: (bcId, title, opts) => bridge().createNotebook(bcId, title, opts),
    renameNotebook: (bcId, id, title) => bridge().renameNotebook(bcId, id, title),
    deleteNotebook: (bcId, id) => bridge().deleteNotebook(bcId, id),
    setNotebookCover: (bcId, nbId, cover) => opt(bridge, 'setNotebookCover', [bcId, nbId, cover]),
    setNotebookPaper: (bcId, nbId, paper) => opt(bridge, 'setNotebookPaper', [bcId, nbId, paper]),
    importPdfBook: (bcId, title, dataBase64) => opt(bridge, 'importPdfBook', [bcId, title, dataBase64]),
    getBookPdf: (bcId, nbId) => opt(bridge, 'getBookPdf', [bcId, nbId]),
    search: (query) => opt(bridge, 'search', [query]),
    insertPage: (bcId, nbId, index, kind, pdfRef, opts) => opt(bridge, 'insertPage', [bcId, nbId, index, kind, pdfRef, opts]),
    setPageBookmark: (bcId, nbId, pageId, color) => opt(bridge, 'setPageBookmark', [bcId, nbId, pageId, color]),
    setPageTemplate: (bcId, nbId, pageId, template, custom, image) => opt(bridge, 'setPageTemplate', [bcId, nbId, pageId, template, custom, image]),
    applyPaperScope: (bcId, nbId, paper, scope, pageId) => opt(bridge, 'applyPaperScope', [bcId, nbId, paper, scope, pageId]),
    listImagePapers: () => opt(bridge, 'listImagePapers', []),
    importImagePaper: (input) => opt(bridge, 'importImagePaper', [input]),
    updateImagePaper: (spec) => opt(bridge, 'updateImagePaper', [spec]),
    deleteImagePaper: (id) => opt(bridge, 'deleteImagePaper', [id]),
    getImagePaperData: (id) => opt(bridge, 'getImagePaperData', [id]),
    listCustomPapers: () => opt(bridge, 'listCustomPapers', []),
    saveCustomPaper: (spec) => opt(bridge, 'saveCustomPaper', [spec]),
    deleteCustomPaper: (id) => opt(bridge, 'deleteCustomPaper', [id]),
    exportLibrary: () => opt(bridge, 'exportLibrary', []),
    leaderboard: (period) => opt(bridge, 'leaderboard', [period]),
    listBackups: () => opt(bridge, 'listBackups', []),
    createBackup: () => opt(bridge, 'createBackup', []),
    restoreBackup: (name) => opt(bridge, 'restoreBackup', [name]),
    deleteBackup: (name) => opt(bridge, 'deleteBackup', [name]),
    pruneBackups: () => opt(bridge, 'pruneBackups', []),
    getSettings: () => opt(bridge, 'getSettings', []),
    saveSettings: (settings) => opt(bridge, 'saveSettings', [settings]),
    listPageVersions: (bcId, nbId, pageId) => opt(bridge, 'listPageVersions', [bcId, nbId, pageId]),
    restorePageVersion: (bcId, nbId, pageId, versionId) => opt(bridge, 'restorePageVersion', [bcId, nbId, pageId, versionId]),
    setNotebookPassword: (bcId, nbId, password) => opt(bridge, 'setNotebookPassword', [bcId, nbId, password]),
    unlockNotebook: (bcId, nbId, password) => opt(bridge, 'unlockNotebook', [bcId, nbId, password]),
    lockNotebook: (bcId, nbId) => opt(bridge, 'lockNotebook', [bcId, nbId]),
    getNotebook: (bcId, id) => bridge().getNotebook(bcId, id),
    savePage: (bcId, notebookId, page) => bridge().savePage(bcId, notebookId, page),
    addPage: (bcId, notebookId, kind, pdfRef, opts) => bridge().addPage(bcId, notebookId, kind, pdfRef, opts),
    deletePage: (bcId, notebookId, pageId) => bridge().deletePage(bcId, notebookId, pageId),
    movePage: (bcId, notebookId, pageId, newIndex) => bridge().movePage(bcId, notebookId, pageId, newIndex),
    saveAsset: (bcId, notebookId, name, dataBase64) => bridge().saveAsset(bcId, notebookId, name, dataBase64),
    readAsset: (bcId, notebookId, relPath) => bridge().readAsset(bcId, notebookId, relPath),
  };
  window.Organizer = {
    getDayNote: (date) => orgBridge().getDayNote(date),
    saveDayNote: (date, text) => orgBridge().saveDayNote(date, text),
    listMonthNotes: (yyyyMm) => orgBridge().listMonthNotes(yyyyMm),
    listEvents: (yyyyMm) => opt(orgBridge, 'listEvents', [yyyyMm]),
    addEvent: (ev) => opt(orgBridge, 'addEvent', [ev]),
    updateEvent: (id, patch) => opt(orgBridge, 'updateEvent', [id, patch]),
    deleteEvent: (id) => opt(orgBridge, 'deleteEvent', [id]),
    getWhiteboard: () => orgBridge().getWhiteboard(),
    saveWhiteboard: (data) => orgBridge().saveWhiteboard(data),
    listReminders: () => orgBridge().listReminders(),
    addReminder: (text, due) => orgBridge().addReminder(text, due),
    toggleReminder: (id, done) => orgBridge().toggleReminder(id, done),
    deleteReminder: (id) => orgBridge().deleteReminder(id),
    getPinboard: () => orgBridge().getPinboard(),
    savePinboard: (data) => orgBridge().savePinboard(data),
    addPinNote: (text, color, x, y) => orgBridge().addPinNote(text, color, x, y),
    addPinPicture: (dataUrl, x, y) => opt(orgBridge, 'addPinPicture', [dataUrl, x, y]),
    updatePinNote: (id, patch) => orgBridge().updatePinNote(id, patch),
    deletePinNote: (id) => orgBridge().deletePinNote(id),
    listExams: () => opt(orgBridge, 'listExams', []),
    addExam: (exam) => opt(orgBridge, 'addExam', [exam]),
    deleteExam: (id) => opt(orgBridge, 'deleteExam', [id]),
    getStudyStats: () => opt(orgBridge, 'getStudyStats', []),
    logStudySession: (session) => opt(orgBridge, 'logStudySession', [session]),
    saveTimerState: (timer) => opt(orgBridge, 'saveTimerState', [timer]),
    getTimerState: () => opt(orgBridge, 'getTimerState', []),
    saveStudyPrefs: (prefs) => opt(orgBridge, 'saveStudyPrefs', [prefs]),
    renameStudyCategory: (oldName, newName) => opt(orgBridge, 'renameStudyCategory', [oldName, newName]),
    deleteStudyCategory: (name) => opt(orgBridge, 'deleteStudyCategory', [name]),
    updateStudySubject: (name, patch) => opt(orgBridge, 'updateStudySubject', [name, patch]),
    notify: (title, body) => opt(orgBridge, 'notify', [title, body]),
    listGoals: () => opt(orgBridge, 'listGoals', []),
    addGoal: (goal) => opt(orgBridge, 'addGoal', [goal]),
    updateGoal: (id, patch) => opt(orgBridge, 'updateGoal', [id, patch]),
    deleteGoal: (id) => opt(orgBridge, 'deleteGoal', [id]),
    getTimetable: () => opt(orgBridge, 'getTimetable', []),
    addTimetableBlock: (block) => opt(orgBridge, 'addTimetableBlock', [block]),
    updateTimetableBlock: (id, patch) => opt(orgBridge, 'updateTimetableBlock', [id, patch]),
    deleteTimetableBlock: (id) => opt(orgBridge, 'deleteTimetableBlock', [id]),
    listQuizSets: () => opt(orgBridge, 'listQuizSets', []),
    saveQuizSet: (set) => opt(orgBridge, 'saveQuizSet', [set]),
    deleteQuizSet: (id) => opt(orgBridge, 'deleteQuizSet', [id]),
    listExamAttempts: () => opt(orgBridge, 'listExamAttempts', []),
    saveExamAttempt: (attempt) => opt(orgBridge, 'saveExamAttempt', [attempt]),
  };
})();
