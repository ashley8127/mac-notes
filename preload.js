// CozyInk — preload script.
// Exposes a minimal, typed-safe API to the renderer via contextBridge.
// No Node access leaks into the renderer (contextIsolation on, nodeIntegration off).
const { contextBridge, ipcRenderer, webUtils } = require('electron');

/* Streaming bridge helper: when the renderer passes a callback,
   main pushes progress events on `eventChannel` tagged with a
   per-call id while the invoke runs (AI text deltas, music search
   results found so far); the invoke still resolves with the final
   result exactly as before. No callback = plain invoke. */
let streamSeq = 0;
function invokeStreaming(channel, eventChannel, input, onEvent) {
  if (typeof onEvent !== 'function') return ipcRenderer.invoke(channel, input);
  const streamId = 's' + (++streamSeq).toString(36) + '-' + Date.now().toString(36);
  const listener = (e, payload) => {
    if (payload && payload.streamId === streamId) onEvent(payload);
  };
  ipcRenderer.on(eventChannel, listener);
  return ipcRenderer.invoke(channel, { ...(input || {}), streamId })
    .finally(() => ipcRenderer.removeListener(eventChannel, listener));
}

contextBridge.exposeInMainWorld('macNotes', {
  platform: process.platform,
  storage: {
    listBookcases: () => ipcRenderer.invoke('storage:list-bookcases'),
    createBookcase: (title, opts) => ipcRenderer.invoke('storage:create-bookcase', title, opts),
    renameBookcase: (id, title) => ipcRenderer.invoke('storage:rename-bookcase', id, title),
    deleteBookcase: (id) => ipcRenderer.invoke('storage:delete-bookcase', id),
    setBookcasePalette: (bcId, paletteId, palette) => ipcRenderer.invoke('storage:set-bookcase-palette', bcId, paletteId, palette),
    listNotebooks: (bcId) => ipcRenderer.invoke('storage:list-notebooks', bcId),
    createNotebook: (bcId, title, opts) => ipcRenderer.invoke('storage:create-notebook', bcId, title, opts),
    setNotebookCover: (bcId, nbId, cover) => ipcRenderer.invoke('storage:set-notebook-cover', bcId, nbId, cover),
    setNotebookPaper: (bcId, nbId, paper) => ipcRenderer.invoke('storage:set-notebook-paper', bcId, nbId, paper),
    importPdfBook: (bcId, title, dataBase64) => ipcRenderer.invoke('storage:import-pdf-book', bcId, title, dataBase64),
    getBookPdf: (bcId, nbId) => ipcRenderer.invoke('storage:get-book-pdf', bcId, nbId),
    searchLibrary: (query) => ipcRenderer.invoke('storage:search', query),
    search: (query) => ipcRenderer.invoke('storage:search', query),
    renameNotebook: (bcId, id, title) => ipcRenderer.invoke('storage:rename-notebook', bcId, id, title),
    deleteNotebook: (bcId, id) => ipcRenderer.invoke('storage:delete-notebook', bcId, id),
    getNotebook: (bcId, id) => ipcRenderer.invoke('storage:get-notebook', bcId, id),
    savePage: (bcId, notebookId, page) => ipcRenderer.invoke('storage:save-page', bcId, notebookId, page),
    addPage: (bcId, notebookId, kind, pdfRef, opts) => ipcRenderer.invoke('storage:add-page', bcId, notebookId, kind, pdfRef, opts),
    insertPage: (bcId, nbId, index, kind, pdfRef, opts) => ipcRenderer.invoke('storage:insert-page', bcId, nbId, index, kind, pdfRef, opts),
    setPageBookmark: (bcId, nbId, pageId, color) => ipcRenderer.invoke('storage:set-page-bookmark', bcId, nbId, pageId, color),
    setPageTemplate: (bcId, nbId, pageId, template, custom, image) => ipcRenderer.invoke('storage:set-page-template', bcId, nbId, pageId, template, custom, image),
    applyPaperScope: (bcId, nbId, paper, scope, pageId) => ipcRenderer.invoke('storage:apply-paper-scope', bcId, nbId, paper, scope, pageId),
    listImagePapers: () => ipcRenderer.invoke('storage:list-image-papers'),
    importImagePaper: (input) => ipcRenderer.invoke('storage:import-image-paper', input),
    updateImagePaper: (spec) => ipcRenderer.invoke('storage:update-image-paper', spec),
    deleteImagePaper: (id) => ipcRenderer.invoke('storage:delete-image-paper', id),
    getImagePaperData: (id) => ipcRenderer.invoke('storage:get-image-paper-data', id),
    listCustomPapers: () => ipcRenderer.invoke('storage:list-custom-papers'),
    saveCustomPaper: (spec) => ipcRenderer.invoke('storage:save-custom-paper', spec),
    deleteCustomPaper: (id) => ipcRenderer.invoke('storage:delete-custom-paper', id),
    listPageVersions: (bcId, nbId, pageId) => ipcRenderer.invoke('storage:list-page-versions', bcId, nbId, pageId),
    restorePageVersion: (bcId, nbId, pageId, date) => ipcRenderer.invoke('storage:restore-page-version', bcId, nbId, pageId, date),
    setNotebookPassword: (bcId, nbId, password) => ipcRenderer.invoke('storage:set-notebook-password', bcId, nbId, password),
    unlockNotebook: (bcId, nbId, password) => ipcRenderer.invoke('storage:unlock-notebook', bcId, nbId, password),
    lockNotebook: (bcId, nbId) => ipcRenderer.invoke('storage:lock-notebook', bcId, nbId),
    exportLibrary: () => ipcRenderer.invoke('storage:export-library'),
    leaderboard: (period) => ipcRenderer.invoke('storage:leaderboard', period),
    listBackups: () => ipcRenderer.invoke('storage:list-backups'),
    createBackup: () => ipcRenderer.invoke('storage:create-backup'),
    restoreBackup: (name) => ipcRenderer.invoke('storage:restore-backup', name),
    deleteBackup: (name) => ipcRenderer.invoke('storage:delete-backup', name),
    pruneBackups: () => ipcRenderer.invoke('storage:prune-backups'),
    getSettings: () => ipcRenderer.invoke('storage:get-settings'),
    saveSettings: (patch) => ipcRenderer.invoke('storage:save-settings', patch),
    deletePage: (bcId, notebookId, pageId) => ipcRenderer.invoke('storage:delete-page', bcId, notebookId, pageId),
    movePage: (bcId, notebookId, pageId, newIndex) => ipcRenderer.invoke('storage:move-page', bcId, notebookId, pageId, newIndex),
    saveAsset: (bcId, notebookId, name, dataBase64) => ipcRenderer.invoke('storage:save-asset', bcId, notebookId, name, dataBase64),
    readAsset: (bcId, notebookId, relPath) => ipcRenderer.invoke('storage:read-asset', bcId, notebookId, relPath),
  },
  organizer: {
    getDayNote: (date) => ipcRenderer.invoke('organizer:get-day-note', date),
    saveDayNote: (date, text) => ipcRenderer.invoke('organizer:save-day-note', date, text),
    listMonthNotes: (yyyyMm) => ipcRenderer.invoke('organizer:list-month-notes', yyyyMm),
    listEvents: (yyyyMm) => ipcRenderer.invoke('organizer:list-events', yyyyMm),
    addEvent: (event) => ipcRenderer.invoke('organizer:add-event', event),
    updateEvent: (id, patch) => ipcRenderer.invoke('organizer:update-event', id, patch),
    deleteEvent: (id) => ipcRenderer.invoke('organizer:delete-event', id),
    getWhiteboard: () => ipcRenderer.invoke('organizer:get-whiteboard'),
    saveWhiteboard: (data) => ipcRenderer.invoke('organizer:save-whiteboard', data),
    listReminders: () => ipcRenderer.invoke('organizer:list-reminders'),
    addReminder: (text, due) => ipcRenderer.invoke('organizer:add-reminder', text, due),
    toggleReminder: (id, done) => ipcRenderer.invoke('organizer:toggle-reminder', id, done),
    deleteReminder: (id) => ipcRenderer.invoke('organizer:delete-reminder', id),
    getPinboard: () => ipcRenderer.invoke('organizer:get-pinboard'),
    savePinboard: (data) => ipcRenderer.invoke('organizer:save-pinboard', data),
    addPinNote: (text, color, x, y) => ipcRenderer.invoke('organizer:add-pin-note', text, color, x, y),
    addPinPicture: (dataUrl, x, y) => ipcRenderer.invoke('organizer:add-pin-picture', dataUrl, x, y),
    updatePinNote: (id, patch) => ipcRenderer.invoke('organizer:update-pin-note', id, patch),
    deletePinNote: (id) => ipcRenderer.invoke('organizer:delete-pin-note', id),
    listExams: () => ipcRenderer.invoke('organizer:list-exams'),
    addExam: (exam) => ipcRenderer.invoke('organizer:add-exam', exam),
    deleteExam: (id) => ipcRenderer.invoke('organizer:delete-exam', id),
    getStudyStats: () => ipcRenderer.invoke('organizer:get-study-stats'),
    logStudySession: (session) => ipcRenderer.invoke('organizer:log-study-session', session),
    saveTimerState: (timer) => ipcRenderer.invoke('organizer:save-timer-state', timer),
    getTimerState: () => ipcRenderer.invoke('organizer:get-timer-state'),
    saveStudyPrefs: (prefs) => ipcRenderer.invoke('organizer:save-study-prefs', prefs),
    renameStudyCategory: (oldName, newName) => ipcRenderer.invoke('organizer:rename-study-category', oldName, newName),
    deleteStudyCategory: (name) => ipcRenderer.invoke('organizer:delete-study-category', name),
    updateStudySubject: (name, patch) => ipcRenderer.invoke('organizer:update-study-subject', name, patch),
    notify: (title, body) => ipcRenderer.invoke('organizer:notify', title, body),
    listGoals: () => ipcRenderer.invoke('organizer:list-goals'),
    addGoal: (goal) => ipcRenderer.invoke('organizer:add-goal', goal),
    updateGoal: (id, patch) => ipcRenderer.invoke('organizer:update-goal', id, patch),
    deleteGoal: (id) => ipcRenderer.invoke('organizer:delete-goal', id),
    getTimetable: () => ipcRenderer.invoke('organizer:get-timetable'),
    addTimetableBlock: (block) => ipcRenderer.invoke('organizer:add-timetable-block', block),
    updateTimetableBlock: (id, patch) => ipcRenderer.invoke('organizer:update-timetable-block', id, patch),
    deleteTimetableBlock: (id) => ipcRenderer.invoke('organizer:delete-timetable-block', id),
    listQuizSets: () => ipcRenderer.invoke('organizer:list-quiz-sets'),
    saveQuizSet: (set) => ipcRenderer.invoke('organizer:save-quiz-set', set),
    deleteQuizSet: (id) => ipcRenderer.invoke('organizer:delete-quiz-set', id),
    listExamAttempts: () => ipcRenderer.invoke('organizer:list-exam-attempts'),
    saveExamAttempt: (attempt) => ipcRenderer.invoke('organizer:save-exam-attempt', attempt),
  },
  ai: {
    status: () => ipcRenderer.invoke('ai:status'),
    setKey: (key) => ipcRenderer.invoke('ai:set-key', key),
    setSettings: (settings) => ipcRenderer.invoke('ai:set-settings', settings),
    recognize: (imageBase64) => ipcRenderer.invoke('ai:recognize', imageBase64),
    // summarize/chat/advisor stream: onChunk(delta) fires per text
    // delta while the answer generates; the promise still resolves
    // with the full { text } (or { error }) as before.
    summarize: (input, onChunk) => invokeStreaming('ai:summarize', 'ai:chunk', input,
      typeof onChunk === 'function' ? (p) => onChunk(p.delta) : null),
    chat: (input, onChunk) => invokeStreaming('ai:chat', 'ai:chunk', input,
      typeof onChunk === 'function' ? (p) => onChunk(p.delta) : null),
    flashcards: (input) => ipcRenderer.invoke('ai:flashcards', input),
    mindmap: (input) => ipcRenderer.invoke('ai:mindmap', input),
    advisor: (input, onChunk) => invokeStreaming('ai:advisor', 'ai:chunk', input,
      typeof onChunk === 'function' ? (p) => onChunk(p.delta) : null),
  },
  wellness: {
    summary: () => ipcRenderer.invoke('wellness:summary'),
    record: (kind, value) => ipcRenderer.invoke('wellness:record', kind, value),
    setMood: (date, score, note) => ipcRenderer.invoke('wellness:set-mood', date, score, note),
    moodMonth: (yyyyMm) => ipcRenderer.invoke('wellness:mood-month', yyyyMm),
    dismissMoodPrompt: () => ipcRenderer.invoke('wellness:dismiss-mood-prompt'),
    markBadgeSeen: (badgeId) => ipcRenderer.invoke('wellness:mark-badge-seen', badgeId),
    setDecorStored: (decorId, stored) => ipcRenderer.invoke('wellness:set-decor-stored', decorId, stored),
    toggleDecorGlow: (decorId) => ipcRenderer.invoke('wellness:toggle-decor-glow', decorId),
    waterPlant: (decorId) => ipcRenderer.invoke('wellness:water-plant', decorId),
    setWallArt: (dataUrl) => ipcRenderer.invoke('wellness:set-wall-art', dataUrl),
    clearWallArt: () => ipcRenderer.invoke('wellness:clear-wall-art'),
  },
  drive: {
    getStatus: () => ipcRenderer.invoke('drive:get-status'),
    setConfig: (patch) => ipcRenderer.invoke('drive:set-config', patch),
    connect: () => ipcRenderer.invoke('drive:connect'),
    disconnect: () => ipcRenderer.invoke('drive:disconnect'),
    backupNow: () => ipcRenderer.invoke('drive:backup-now'),
    listBackups: () => ipcRenderer.invoke('drive:list-backups'),
    restore: (fileId) => ipcRenderer.invoke('drive:restore', fileId),
    onState: (cb) => {
      const listener = (e, payload) => cb(payload);
      ipcRenderer.on('drive:state', listener);
      return () => ipcRenderer.removeListener('drive:state', listener);
    },
  },
  cards: {
    getState: () => ipcRenderer.invoke('cards:get-state'),
    addCards: (input) => ipcRenderer.invoke('cards:add-cards', input),
    gradeCard: (cardId, grade) => ipcRenderer.invoke('cards:grade-card', cardId, grade),
    updateCard: (cardId, patch) => ipcRenderer.invoke('cards:update-card', cardId, patch),
    deleteCard: (cardId) => ipcRenderer.invoke('cards:delete-card', cardId),
    deleteDeck: (nbId) => ipcRenderer.invoke('cards:delete-deck', nbId),
    saveSettings: (patch) => ipcRenderer.invoke('cards:save-settings', patch),
    onOpenStudy: (cb) => {
      const listener = () => cb();
      ipcRenderer.on('cards:open-study', listener);
      return () => ipcRenderer.removeListener('cards:open-study', listener);
    },
  },
  share: {
    prepare: (bcId, nbId) => ipcRenderer.invoke('share:prepare', bcId, nbId),
    exportNotebook: (bcId, nbId) => ipcRenderer.invoke('share:export-notebook', bcId, nbId),
    importNotebook: (bcId) => ipcRenderer.invoke('share:import-notebook', bcId),
    reveal: (filePath) => ipcRenderer.invoke('share:reveal', filePath),
    copyText: (text) => ipcRenderer.invoke('share:copy-text', text),
  },
  code: {
    run: (input) => ipcRenderer.invoke('code:run', input),
    // Interactive session (1.7.1): start streams output events and
    // resolves once running; input writes a line to stdin.
    // NOTE: not invokeStreaming — that removes its listener when the
    // invoke resolves, but code:start resolves as soon as the program
    // is running, long before output/done events. Keep listening
    // until the done event (or a failed start).
    start: (input, onEvent) => {
      const streamId = 'code-' + (++streamSeq).toString(36) + '-' +
        Date.now().toString(36);
      const listener = (e, payload) => {
        if (!payload || payload.streamId !== streamId) return;
        if (typeof onEvent === 'function') onEvent(payload.event);
        if (payload.event && payload.event.type === 'done') {
          ipcRenderer.removeListener('code:event', listener);
        }
      };
      ipcRenderer.on('code:event', listener);
      return ipcRenderer.invoke('code:start', { ...(input || {}), streamId })
        .then((res) => {
          if (!res || !res.ok) ipcRenderer.removeListener('code:event', listener);
          return res;
        }, (err) => {
          ipcRenderer.removeListener('code:event', listener);
          throw err;
        });
    },
    input: (sessionId, text) => ipcRenderer.invoke('code:input', { sessionId, text }),
    endInput: (sessionId) => ipcRenderer.invoke('code:end-input', { sessionId }),
    stop: (sessionId) => ipcRenderer.invoke('code:stop', { sessionId }),
  },
  dialog: {
    openPdf: () => ipcRenderer.invoke('dialog:open-pdf'),
    openImage: () => ipcRenderer.invoke('dialog:open-image'),
  },
  export: {
    savePng: (dataUrl, defaultName) => ipcRenderer.invoke('export:save-png', dataUrl, defaultName),
    notebookPdf: (defaultName) => ipcRenderer.invoke('export:notebook-pdf', defaultName),
  },
  music: {
    getState: () => ipcRenderer.invoke('music:get-state'),
    // onResults(resultsSoFar) fires as yt-dlp finds each song, so
    // the list fills in progressively; resolves with the full set.
    search: (input, onResults) => invokeStreaming('music:search', 'music:search-results', input,
      typeof onResults === 'function' ? (p) => onResults(p.results) : null),
    streamUrl: (input) => ipcRenderer.invoke('music:stream-url', input),
    download: (track) => ipcRenderer.invoke('music:download', track),
    importPick: () => ipcRenderer.invoke('music:import-pick'),
    importPaths: (paths) => ipcRenderer.invoke('music:import-paths', paths),
    // Drag-dropped File -> real path (Electron 33 webUtils).
    getPathForFile: (file) => webUtils.getPathForFile(file),
    remove: (id) => ipcRenderer.invoke('music:remove', id),
    onProgress: (cb) => {
      const listener = (e, payload) => cb(payload);
      ipcRenderer.on('music:progress', listener);
      return () => ipcRenderer.removeListener('music:progress', listener);
    },
    onState: (cb) => {
      const listener = (e, payload) => cb(payload);
      ipcRenderer.on('music:state', listener);
      return () => ipcRenderer.removeListener('music:state', listener);
    },
  },
  updater: {
    getState: () => ipcRenderer.invoke('updater:get-state'),
    check: () => ipcRenderer.invoke('updater:check'),
    install: () => ipcRenderer.invoke('updater:install'),
    setToken: (token) => ipcRenderer.invoke('updater:set-token', token),
    clearToken: () => ipcRenderer.invoke('updater:clear-token'),
    openTokenPage: () => ipcRenderer.invoke('updater:open-token-page'),
    onProgress: (cb) => {
      const listener = (e, payload) => cb(payload);
      ipcRenderer.on('updater:progress', listener);
      return () => ipcRenderer.removeListener('updater:progress', listener);
    },
    onState: (cb) => {
      const listener = (e, payload) => cb(payload);
      ipcRenderer.on('updater:state', listener);
      return () => ipcRenderer.removeListener('updater:state', listener);
    },
  },
});
