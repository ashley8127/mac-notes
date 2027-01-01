// CozyInk — Electron main process.
// Window + native menu + IPC bridge. Storage logic lives in ./main/storage.js
// (written by a teammate); this file only delegates to it.
const { app, BrowserWindow, Menu, ipcMain, dialog, Notification, safeStorage, shell, clipboard } = require('electron');
const path = require('path');
const fs = require('fs/promises');
const fsSync = require('fs');
const Store = require('./main/storage.js');
const Updater = require('./main/updater.js');
const UserMusic = require('./main/user-music.js');
const Ai = require('./main/ai.js');
const Drive = require('./main/drive.js');
const Cards = require('./main/cards.js');
const Share = require('./main/share.js');
const Wellness = require('./main/wellness.js');
const Backup = require('./main/backup.js');
const CodeRunner = require('./main/code-runner.js');

let mainWindow = null;

function getBaseDir() {
  // Home = library root: ~/Library/Application Support/mac-notes on
  // macOS (Electron userData follows the package.json name, not
  // build.productName — see the AI note at the ai:* handlers).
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
    new Notification({ title: 'CozyInk reminder', body: r.text }).show();
    org().markReminderNotified(baseDir, r.id);
  } catch (err) {
    console.error('Reminder notification failed:', err);
  }
}

/* Flashcard due reminder: at most once a day, never in quiet hours
   (main/cards.js owns the gate). Clicking opens the study modal. */
function checkCardsDue() {
  try {
    if (!Notification.isSupported()) return;
    const res = Cards.checkDueReminder(getBaseDir());
    if (!res.notify) return;
    const n = new Notification({
      title: 'CozyInk flashcards',
      body: res.due + (res.due === 1 ? ' card is' : ' cards are') + ' due for review 🃏',
    });
    n.on('click', () => {
      if (mainWindow) {
        if (mainWindow.isMinimized()) mainWindow.restore();
        mainWindow.focus();
        mainWindow.webContents.send('cards:open-study');
      }
    });
    n.show();
  } catch (err) {
    console.error('Flashcard due check failed:', err);
  }
}

function checkDueReminders() {
  checkCardsDue();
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
  driveDebouncer.cancel();
  if (driveWatcher) { try { driveWatcher.close(); } catch (e) { /* noop */ } driveWatcher = null; }
  if (driveRetryTimer) clearTimeout(driveRetryTimer);
  driveRetryTimer = null;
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

/* ---- Library auto-backup (versioned, main/backup.js) ----
   When settings.autoBackup is on, a new full-library zip version is
   written every settings.backupIntervalHours (default hourly) into
   settings.backupFolder or <userData>/backups, keeping the last 24
   versions + one per day for 7 days (rotation in backup.js). Checked
   on launch, every minute while running (so interval/settings changes
   apply without a restart), and once more on quit if a backup is due.
   Failures are logged, never crash the app. */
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
    if (!Backup.isDue(baseDir)) return;
    const result = Backup.createBackup(baseDir);
    console.log('Auto-backup (' + reason + '):', result.name, result.bytes,
      'bytes; pruned', result.pruned.length, 'old version(s)');
  } catch (err) {
    console.error('Auto-backup failed:', err);
  }
}

function scheduleAutoBackup() {
  runAutoBackup('launch');
  if (!autoBackupTimer) {
    autoBackupTimer = setInterval(() => runAutoBackup('scheduled'), 60 * 1000);
  }
}

/* ---- Google Drive auto-backup ----
   main/drive.js owns OAuth + the Drive API. Here: watch the library
   for changes, debounce (45s after the last change) into one upload,
   retry a few times on failure (offline, etc.), and broadcast status
   to the renderer. A change made just before quitting is caught on
   next launch by Drive.needsBackup (library newer than last upload).
   Nothing uploads unless the owner connected Drive AND turned on
   Drive auto-backup in Settings. */
const DRIVE_DEBOUNCE_MS = 45 * 1000;
const DRIVE_RETRY_MS = 5 * 60 * 1000;
let driveWatcher = null;
let driveRetryTimer = null;
let driveRetryCount = 0;
let driveBackupPromise = null;

function broadcastDriveState() {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('drive:state', Drive.getDriveStatus(getBaseDir()));
  }
}

function runDriveBackup(reason) {
  if (driveBackupPromise) return driveBackupPromise;
  driveBackupPromise = (async () => {
    try {
      const result = await Drive.backupNow(getBaseDir(), {});
      driveRetryCount = 0;
      console.log('Drive backup (' + reason + '):', result.name, result.size, 'bytes');
      return result;
    } catch (err) {
      console.error('Drive backup (' + reason + ') failed:', err.message);
      if (reason !== 'manual' && driveRetryCount < 3) {
        driveRetryCount += 1;
        clearTimeout(driveRetryTimer);
        driveRetryTimer = setTimeout(() => {
          if (Drive.needsBackup(getBaseDir())) runDriveBackup('retry');
        }, DRIVE_RETRY_MS);
        if (driveRetryTimer.unref) driveRetryTimer.unref();
      }
      throw err;
    } finally {
      driveBackupPromise = null;
      broadcastDriveState();
    }
  })();
  return driveBackupPromise;
}

const driveDebouncer = Drive.createDebouncer(() => {
  driveRetryCount = 0;
  if (Drive.needsBackup(getBaseDir())) {
    runDriveBackup('auto').catch(() => { /* status carries lastError */ });
  }
}, DRIVE_DEBOUNCE_MS);

function scheduleDriveAutoBackup() {
  const status = Drive.getDriveStatus(getBaseDir());
  if (status.autoBackup && status.connected) driveDebouncer.schedule();
}

function startDriveWatcher() {
  const baseDir = getBaseDir();
  try { fsSync.mkdirSync(baseDir, { recursive: true }); } catch (e) { /* watcher will fail soft */ }
  try {
    driveWatcher = fsSync.watch(baseDir, { recursive: true }, (event, filename) => {
      if (Drive.isLibraryChange(filename)) scheduleDriveAutoBackup();
    });
    driveWatcher.on('error', (err) => console.error('Drive watcher error:', err.message));
  } catch (err) {
    // Recursive watch unsupported: launch-time needsBackup still
    // catches changes, and "Back up now" always works.
    console.error('Drive watcher unavailable:', err.message);
  }
  if (Drive.needsBackup(baseDir)) driveDebouncer.schedule();
}

/* ---- In-app updater ----
   Unsigned app, so no Squirrel: main/updater.js checks GitHub
   Releases, downloads + verifies the zip, swaps the .app bundle
   with a backup, strips quarantine and relaunches. The repo is
   public, so checks/downloads are unauthenticated — no GitHub
   token is needed or sent. A check runs shortly after launch: an
   available update shows an in-app banner (summary + Update now),
   a system notification and a dot on Settings; any failure (no
   network) stays silent. */
let lastUpdateCheck = null; // full result incl. asset URL (main only)
let updateCheckPromise = null;
let updateInstalling = false;
let updateNotifiedVersion = null;
function notifyUpdateAvailable(check) {
  if (!check || check.status !== 'update-available' ||
      updateNotifiedVersion === check.latestVersion ||
      !Notification.isSupported()) return;
  updateNotifiedVersion = check.latestVersion;
  const summary = String(check.notes || '').split('\n')
    .map((l) => l.replace(/[#>*`]/g, '').trim()).filter(Boolean)[0] || '';
  const n = new Notification({
    title: 'CozyInk ' + Updater.displayVersion(check.latestVersion) + ' is available',
    body: summary || 'Open CozyInk and press Update now.',
  });
  n.on('click', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show(); mainWindow.focus();
    }
  });
  n.show();
}

function publicUpdateCheck(check) {
  if (!check) return null;
  return {
    status: check.status,
    code: check.code || null,
    message: check.message || null,
    currentVersion: check.currentVersion,
    latestVersion: check.latestVersion || null,
    releaseName: check.releaseName || null,
    notes: check.notes || '',
    publishedAt: check.publishedAt || null,
    checkedAt: check.checkedAt || null,
    asset: check.asset
      ? { name: check.asset.name, size: check.asset.size, light: !!check.asset.light }
      : null,
    delta: check.delta
      ? { size: check.delta.delta.size, manifestSize: check.delta.manifest.size }
      : null,
  };
}

function updaterState() {
  return {
    currentVersion: app.getVersion(),
    packaged: app.isPackaged,
    platform: process.platform,
    installing: updateInstalling,
    lastCheck: publicUpdateCheck(lastUpdateCheck),
  };
}

function broadcastUpdaterState() {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('updater:state', updaterState());
  }
}

function sendUpdateProgress(payload) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('updater:progress', payload);
  }
}

// One check at a time; concurrent callers share the same promise.
// Manual checks surface a structured error state for the Settings
// dialog; the quiet launch check swallows every failure. A manual
// check that arrives while the quiet one is in flight waits for it,
// then runs again so its result (or error) is actually reported.
let updateCheckQuiet = false;
function runUpdateCheck(quiet) {
  if (updateCheckPromise) {
    if (quiet || !updateCheckQuiet) return updateCheckPromise;
    return updateCheckPromise.catch(() => null).then(() => runUpdateCheck(false));
  }
  updateCheckQuiet = !!quiet;
  updateCheckPromise = (async () => {
    try {
      const check = await Updater.checkForUpdates({
        token: null, currentVersion: app.getVersion(), arch: process.arch,
      });
      lastUpdateCheck = check;
      if (quiet) notifyUpdateAvailable(check);
    } catch (err) {
      if (quiet) return null; // no network: stay silent
      lastUpdateCheck = {
        status: 'error',
        code: err.code || 'error',
        message: err.message || String(err),
        currentVersion: app.getVersion(),
        checkedAt: new Date().toISOString(),
      };
    }
    broadcastUpdaterState();
    return publicUpdateCheck(lastUpdateCheck);
  })();
  const mine = updateCheckPromise;
  mine.finally(() => {
    if (updateCheckPromise === mine) updateCheckPromise = null;
  }).catch(() => { /* the caller handles the rejection */ });
  return mine;
}

function scheduleQuietUpdateCheck() {
  const timer = setTimeout(() => {
    runUpdateCheck(true).catch(() => { /* quiet by design */ });
  }, 4000);
  if (timer.unref) timer.unref();
}

// If the previous version installed an update and this launch is
// that new version running, the backup bundle can go.
async function cleanupPendingUpdate() {
  try {
    const result = await Updater.cleanupPendingUpdate({
      dir: getBaseDir(),
      currentVersion: app.getVersion(),
      currentAppPath: Updater.currentAppBundlePath(app.getPath('exe')),
    });
    if (result.cleaned) console.log('Updater: cleaned up previous-version backup', result.backupPath || '');
  } catch (err) {
    console.error('Updater backup cleanup failed:', err);
  }
}

// Guard wrapper: the flag is claimed synchronously so two install
// calls can never race past the fresh check into a double swap.
async function installUpdate() {
  if (updateInstalling) {
    return { status: 'error', code: 'busy', message: 'An update is already being installed.' };
  }
  updateInstalling = true;
  broadcastUpdaterState();
  try {
    return await installUpdateInner();
  } finally {
    updateInstalling = false;
    broadcastUpdaterState();
  }
}

async function installUpdateInner() {
  if (!app.isPackaged || (process.platform !== 'darwin' && process.platform !== 'win32')) {
    return {
      status: 'error', code: 'not-packaged',
      message: 'In-app updating works in the packaged CozyInk app on macOS and Windows. ' +
        'This copy is running unpackaged, so download the new version from GitHub Releases instead.',
    };
  }
  if (process.platform === 'win32') {
    const freshWin = await runUpdateCheck(false);
    if (!freshWin || freshWin.status === 'error' || freshWin.status === 'up-to-date') return freshWin;
    if (!lastUpdateCheck || !lastUpdateCheck.asset) {
      return { status: 'error', code: 'no-asset',
        message: 'CozyInk ' + Updater.displayVersion(freshWin.latestVersion) +
          ' is available, but that release has no downloadable Windows installer.',
        latestVersion: freshWin.latestVersion };
    }
    try {
      const result = await Updater.performWindowsUpdate({
        check: lastUpdateCheck, tmpRoot: app.getPath('temp'),
        onProgress: sendUpdateProgress,
      });
      try { Updater.writePending(getBaseDir(), {
        newVersion: result.version, previousVersion: app.getVersion(),
        backupPath: null, deltaBackupDir: null,
        installedAt: new Date().toISOString() }); } catch (e) { /* marker only */ }
      sendUpdateProgress({ stage: 'restarting', message: 'Update installed. Restarting CozyInk…' });
      setTimeout(() => app.quit(), 900); // NSIS installer relaunches the app
      return { status: 'restarting', version: result.version };
    } catch (err) {
      sendUpdateProgress({ stage: 'error', message: err.message || String(err) });
      return { status: 'error', code: err.code || 'install-failed',
        message: err.message || String(err) };
    }
  }
  const currentAppPath = Updater.currentAppBundlePath(app.getPath('exe'));
  if (!currentAppPath) {
    return {
      status: 'error', code: 'no-bundle',
      message: 'CozyInk could not find its own app bundle, so it cannot update itself. ' +
        'Download the new version from GitHub Releases instead.',
    };
  }
  if (currentAppPath.includes('/AppTranslocation/')) {
    return {
      status: 'error', code: 'translocated',
      message: 'CozyInk is running from a temporary translocated location. ' +
        'Move the app into your Applications folder, launch it from there, then update.',
    };
  }
  try {
    await fs.access(path.dirname(currentAppPath), fsSync.constants.W_OK);
  } catch (e) {
    return {
      status: 'error', code: 'not-writable',
      message: 'CozyInk cannot write to the folder it lives in (' + path.dirname(currentAppPath) +
        '), so it cannot replace itself. Move CozyInk.app somewhere you own, like Applications, then try again.',
    };
  }

  // Always re-check here: the asset that gets downloaded comes from
  // this fresh API response in the main process, never from the
  // renderer.
  const fresh = await runUpdateCheck(false);
  if (!fresh || fresh.status === 'error') return fresh;
  if (fresh.status === 'up-to-date') return fresh;
  if (!lastUpdateCheck || (!lastUpdateCheck.asset && !lastUpdateCheck.delta)) {
    return {
      status: 'error', code: 'no-asset',
      message: 'CozyInk ' + Updater.displayVersion(fresh.latestVersion) + ' is available, but that release has no ' +
        'downloadable macOS zip, so it cannot be installed from inside the app.',
      latestVersion: fresh.latestVersion,
    };
  }

  try {
    // Delta first when this release publishes one for the installed
    // version: only changed files download (music never does). Any
    // delta failure has already rolled the bundle back inside
    // performDeltaUpdate, so fall through to the light/full zip.
    // (0.7.4 shipped the delta engine but never called it, so the
    // 0.7.4 -> 0.7.5 step itself still downloads the light zip once;
    // deltas apply from 0.7.5 on.)
    let result = null;
    if (lastUpdateCheck.delta) {
      try {
        result = await Updater.performDeltaUpdate({
          check: lastUpdateCheck,
          currentAppPath,
          userDataDir: getBaseDir(),
          tmpRoot: app.getPath('temp'),
          onProgress: sendUpdateProgress,
        });
      } catch (deltaErr) {
        console.error('Updater: delta update failed, falling back to the ' +
          'regular package:', deltaErr);
        sendUpdateProgress({
          stage: 'installing',
          message: 'The delta update could not be applied, so CozyInk is ' +
            'downloading the regular update package instead…',
        });
      }
    }
    if (!result) {
      result = await Updater.performUpdate({
        check: lastUpdateCheck,
        token: null, // public repo: unauthenticated download
        currentAppPath,
        userDataDir: getBaseDir(),
        tmpRoot: app.getPath('temp'),
        onProgress: sendUpdateProgress,
        // ditto copy preserves the bundle exactly (symlinks, xattrs).
        copyImpl: (src, dest) => new Promise((resolve, reject) => {
          require('child_process').execFile('/usr/bin/ditto', [src, dest],
            (err) => (err ? reject(err) : resolve()));
        }),
      });
    }
    try {
      Updater.writePending(getBaseDir(), {
        newVersion: result.version,
        previousVersion: app.getVersion(),
        backupPath: result.backupPath || null,
        deltaBackupDir: result.backupDir || null,
        installedAt: new Date().toISOString(),
      });
    } catch (pendingErr) {
      // The update is installed either way; a missing marker only
      // means the backup bundle is not auto-cleaned next launch.
      console.error('Updater: could not write pending marker:', pendingErr);
    }
    sendUpdateProgress({ stage: 'restarting', message: 'Update installed. Restarting CozyInk…' });
    // Give the renderer a moment to show the restarting state.
    setTimeout(() => {
      app.relaunch();
      app.quit();
    }, 900);
    return { status: 'restarting', version: result.version };
  } catch (err) {
    sendUpdateProgress({ stage: 'error', message: err.message || String(err) });
    return {
      status: 'error',
      code: err.code || 'install-failed',
      message: err.message || String(err),
    };
  }
}


/* ---- Focus music: search, stream, queue, download ----
   No bundled soundtrack: the owner types a song name or pastes a
   YouTube/direct audio link in the player and it streams right
   away (yt-dlp ytsearch + -g bestaudio in main/user-music.js,
   played by the renderer's audio element, queue in the renderer).
   Downloading for offline play is still offered: the audio is
   saved once into <userData>/music-user and plays offline from
   there. YouTube links download audio-only with the yt-dlp
   bundled at Contents/Resources/bin/yt-dlp (electron-builder
   extraResources; fetched pinned at build time). The old
   packaged soundtrack cache is removed on launch
   (cleanupOldPack). */
function bundledYtDlpPath() {
  return app.isPackaged
    ? path.join(process.resourcesPath, 'bin', process.platform === 'win32' ? 'yt-dlp.exe' : 'yt-dlp')
    : null; // dev: user-music falls back to build-resources/, then system
}
const musicDownloading = {}; // track id -> percent (null = unknown)

function musicState() {
  return UserMusic.state(getBaseDir(), { ...musicDownloading });
}

function broadcastMusicState() {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('music:state', musicState());
  }
}

function sendMusicProgress(payload) {
  if (payload && payload.id) musicDownloading[payload.id] = payload.percent;
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('music:progress', payload);
  }
}

async function downloadMusicTrack(input) {
  const id = input && input.id;
  if (id && musicDownloading[id] !== undefined) {
    return { status: 'error', message: 'That track is already downloading.' };
  }
  if (id) musicDownloading[id] = 0;
  broadcastMusicState();
  try {
    const res = await UserMusic.downloadTrack(getBaseDir(),
      { id, url: input && input.url },
      { onProgress: sendMusicProgress, ytDlpPath: bundledYtDlpPath() });
    return { status: 'ready', ...res };
  } catch (err) {
    return { status: 'error', message: err.message || String(err) };
  } finally {
    if (id) delete musicDownloading[id];
    broadcastMusicState();
  }
}

/* Per-call progress channel for streaming invokes (preload's
   invokeStreaming): returns a sender tagged with the call's
   streamId, or null when the renderer did not ask for progress. */
function progressSender(e, input, channel) {
  const streamId = input && typeof input.streamId === 'string' &&
    input.streamId.length <= 80 ? input.streamId : null;
  if (!streamId || !e || !e.sender) return null;
  return (payload) => {
    if (!e.sender.isDestroyed()) e.sender.send(channel, { streamId, ...payload });
  };
}

/* Ask / Study advisor / Summarize with token streaming: deltas go
   to the renderer on 'ai:chunk' as they arrive; the invoke still
   resolves with the full answer. streamId never reaches the
   provider prompt. */
function aiStreamCall(e, input, run) {
  const send = progressSender(e, input, 'ai:chunk');
  const clean = { ...(input || {}) };
  delete clean.streamId;
  return run(clean, send ? { onChunk: (delta) => send({ delta }) } : {});
}

async function searchMusic(input, onResults) {
  try {
    const results = await UserMusic.searchYouTube(
      { query: input && input.query, limit: input && input.limit },
      { ytDlpPath: bundledYtDlpPath(), onResults: onResults || null });
    return { status: 'ok', results };
  } catch (err) {
    return { status: 'error', message: err.message || String(err), results: [] };
  }
}

async function streamMusicUrl(input) {
  try {
    const res = await UserMusic.resolveStreamUrl(
      { url: input && input.url, refresh: !!(input && input.refresh) },
      { ytDlpPath: bundledYtDlpPath() });
    return { status: 'ok', ...res };
  } catch (err) {
    return { status: 'error', message: err.message || String(err) };
  }
}

function createWindow() {
  mainWindow = new BrowserWindow({
    title: 'CozyInk',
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
  ipcMain.handle('storage:set-page-template', safe((e, bcId, nbId, pageId, template, custom, image) => Store.setPageTemplate(baseDir, bcId, nbId, pageId, template, custom, image)));
  ipcMain.handle('storage:apply-paper-scope', safe((e, bcId, nbId, paper, scope, pageId) => Store.applyPaperScope(baseDir, bcId, nbId, paper, scope, pageId)));
  ipcMain.handle('storage:list-image-papers', safe(() => Store.listImagePapers(baseDir)));
  ipcMain.handle('storage:import-image-paper', safe((e, input) => Store.importImagePaper(baseDir, input)));
  ipcMain.handle('storage:update-image-paper', safe((e, spec) => Store.updateImagePaper(baseDir, spec)));
  ipcMain.handle('storage:delete-image-paper', safe((e, id) => Store.deleteImagePaper(baseDir, id)));
  ipcMain.handle('storage:get-image-paper-data', safe((e, id) => Store.getImagePaperData(baseDir, id)));
  ipcMain.handle('storage:list-custom-papers', safe(() => Store.listCustomPapers(baseDir)));
  ipcMain.handle('storage:save-custom-paper', safe((e, spec) => Store.saveCustomPaper(baseDir, spec)));
  ipcMain.handle('storage:delete-custom-paper', safe((e, id) => Store.deleteCustomPaper(baseDir, id)));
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

  /* Google Drive backup: credentials/tokens stay in main; the
     renderer only sees Drive.getDriveStatus (no secret material). */
  ipcMain.handle('drive:get-status', safe(() => Drive.getDriveStatus(baseDir)));
  ipcMain.handle('drive:set-config', safe((e, patch) => {
    const status = Drive.setDriveConfig(baseDir, patch);
    broadcastDriveState();
    if (Drive.needsBackup(baseDir)) driveDebouncer.schedule();
    return status;
  }));
  ipcMain.handle('drive:connect', safe(async () => {
    const status = await Drive.connectDrive(baseDir, {
      openExternal: (url) => shell.openExternal(url),
    });
    broadcastDriveState();
    if (Drive.needsBackup(baseDir)) driveDebouncer.schedule();
    return status;
  }));
  ipcMain.handle('drive:disconnect', safe(async () => {
    driveDebouncer.cancel();
    const status = await Drive.disconnectDrive(baseDir, {});
    broadcastDriveState();
    return status;
  }));
  ipcMain.handle('drive:backup-now', safe(() => runDriveBackup('manual')));
  ipcMain.handle('drive:list-backups', safe(() => Drive.listBackups(baseDir, {})));
  ipcMain.handle('drive:restore', safe(async (e, fileId) => {
    const result = await Drive.restoreBackup(baseDir, fileId, {});
    broadcastDriveState();
    return result;
  }));
  /* Subject leaderboard (by hand-picked subject; see organizer) */
  ipcMain.handle('storage:leaderboard', safe((e, period) => Store.getLeaderboard(baseDir, period)));
  /* Versioned backups (main/backup.js): list / back up now / restore /
     delete / prune. Restore swaps the library on disk; the renderer
     reloads itself afterwards. */
  ipcMain.handle('storage:list-backups', safe(() => Backup.listBackups(baseDir)));
  ipcMain.handle('storage:create-backup', safe(() => Backup.createBackup(baseDir)));
  ipcMain.handle('storage:restore-backup', safe((e, name) => Backup.restoreBackup(baseDir, name)));
  ipcMain.handle('storage:delete-backup', safe((e, name) => Backup.deleteBackup(baseDir, name)));
  ipcMain.handle('storage:prune-backups', safe(() => Backup.pruneBackups(baseDir)));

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
  ipcMain.handle('organizer:list-exams', safe(() => org().listExams(baseDir)));
  ipcMain.handle('organizer:add-exam', safe((e, exam) => org().addExam(baseDir, exam)));
  ipcMain.handle('organizer:delete-exam', safe((e, id) => org().deleteExam(baseDir, id)));
  ipcMain.handle('organizer:get-study-stats', safe(() => org().getStudyStats(baseDir)));
  ipcMain.handle('organizer:log-study-session', safe((e, session) => org().logStudySession(baseDir, session)));
  ipcMain.handle('organizer:save-timer-state', safe((e, timer) => org().saveTimerState(baseDir, timer)));
  ipcMain.handle('organizer:get-timer-state', safe(() => org().getTimerState(baseDir)));
  ipcMain.handle('organizer:save-study-prefs', safe((e, prefs) => org().saveStudyPrefs(baseDir, prefs)));
  ipcMain.handle('organizer:rename-study-category', safe((e, oldName, newName) =>
    org().renameStudyCategory(baseDir, oldName, newName)));
  ipcMain.handle('organizer:delete-study-category', safe((e, name) =>
    org().deleteStudyCategory(baseDir, name)));
  ipcMain.handle('organizer:update-study-subject', safe((e, name, patch) =>
    org().updateStudySubject(baseDir, name, patch)));
  ipcMain.handle('organizer:notify', safe((e, title, body) => {
    if (Notification.isSupported()) {
      new Notification({ title: String(title || 'CozyInk'), body: String(body || '') }).show();
    }
  }));
  ipcMain.handle('organizer:list-goals', safe(() => org().listGoals(baseDir)));
  ipcMain.handle('organizer:add-goal', safe((e, goal) => org().addGoal(baseDir, goal)));
  ipcMain.handle('organizer:update-goal', safe((e, id, patch) => org().updateGoal(baseDir, id, patch)));
  ipcMain.handle('organizer:delete-goal', safe((e, id) => org().deleteGoal(baseDir, id)));
  ipcMain.handle('organizer:get-timetable', safe(() => org().getTimetable(baseDir)));
  /* Timetable blocks sync reminder entries, so re-arm the scheduler. */
  ipcMain.handle('organizer:add-timetable-block', safe((e, block) => {
    const b = org().addTimetableBlock(baseDir, block);
    scheduleReminders();
    return b;
  }));
  ipcMain.handle('organizer:update-timetable-block', safe((e, id, patch) => {
    const b = org().updateTimetableBlock(baseDir, id, patch);
    scheduleReminders();
    return b;
  }));
  ipcMain.handle('organizer:delete-timetable-block', safe((e, id) => {
    const r = org().deleteTimetableBlock(baseDir, id);
    scheduleReminders();
    return r;
  }));
  ipcMain.handle('organizer:list-quiz-sets', safe(() => org().listQuizSets(baseDir)));
  ipcMain.handle('organizer:save-quiz-set', safe((e, set) => org().saveQuizSet(baseDir, set)));
  ipcMain.handle('organizer:delete-quiz-set', safe((e, id) => org().deleteQuizSet(baseDir, id)));
  ipcMain.handle('organizer:list-exam-attempts', safe(() => org().listExamAttempts(baseDir)));
  ipcMain.handle('organizer:save-exam-attempt', safe((e, attempt) => org().saveExamAttempt(baseDir, attempt)));

  ipcMain.handle('updater:get-state', safe(() => updaterState()));
  ipcMain.handle('updater:set-token', safe((e, token) => {
    getTokenStore().save(token); // validates; throws a clear message
    lastUpdateCheck = null;
    broadcastUpdaterState();
    return updaterState();
  }));
  ipcMain.handle('updater:clear-token', safe(() => {
    getTokenStore().clear();
    lastUpdateCheck = null;
    broadcastUpdaterState();
    return updaterState();
  }));
  ipcMain.handle('updater:check', safe(() => runUpdateCheck(false)));
  ipcMain.handle('updater:install', safe(() => installUpdate()));
  ipcMain.handle('music:get-state', safe(() => musicState()));
  ipcMain.handle('music:search', safe((e, input) => {
    const send = progressSender(e, input, 'music:search-results');
    return searchMusic(input, send ? (results) => send({ results }) : null);
  }));
  ipcMain.handle('music:stream-url', safe((e, input) => streamMusicUrl(input)));
  ipcMain.handle('music:download', safe((e, input) => downloadMusicTrack(input)));
  ipcMain.handle('music:remove', safe((e, id) => UserMusic.removeTrack(getBaseDir(), id)));
  // Import audio files the owner already has: pick via the native
  // dialog, or copy paths the renderer got from drag-drop. Either
  // way main copies into <userData>/music-user (originals untouched).
  ipcMain.handle('music:import-pick', safe(async () => {
    const picked = await dialog.showOpenDialog(mainWindow, {
      title: 'Choose audio files',
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: 'Audio', extensions: UserMusic.IMPORT_EXTS }],
    });
    if (picked.canceled || !picked.filePaths.length) {
      return { canceled: true, imported: [], errors: [] };
    }
    const res = await UserMusic.importFiles(getBaseDir(), picked.filePaths);
    broadcastMusicState();
    return res;
  }));
  ipcMain.handle('music:import-paths', safe(async (e, paths) => {
    const res = await UserMusic.importFiles(getBaseDir(),
      Array.isArray(paths) ? paths.filter((p) => typeof p === 'string') : []);
    broadcastMusicState();
    return res;
  }));
  ipcMain.handle('updater:open-token-page', safe(async () => {
    // Hardcoded destination only; the renderer cannot choose the URL.
    await shell.openExternal('https://github.com/settings/personal-access-tokens/new');
    return { ok: true };
  }));

  /* AI (Gemini / Claude / OpenAI-compatible): provider, endpoint, model and key
     live in ai-config.json (real userData dir, with a sibling-folder
     fallback for the provisioned key — see main/ai.js header). The key
     is never sent to the renderer. Content goes to the chosen provider
     only when the owner presses an AI button. NOTE: userData is
     ~/Library/Application Support/mac-notes (package.json name), not
     CozyInk — do not "fix" that by adding productName, it would move
     userData and orphan the library. */
  ipcMain.handle('ai:status', safe(() => Ai.getAiStatus(baseDir)));
  ipcMain.handle('ai:set-key', safe((e, key) => Ai.setAiKey(baseDir, key)));
  ipcMain.handle('ai:set-settings', safe((e, settings) => Ai.setAiSettings(baseDir, settings)));
  ipcMain.handle('ai:recognize', safe((e, imageBase64) => Ai.recognizeHandwriting(baseDir, imageBase64)));
  ipcMain.handle('ai:summarize', safe((e, input) => aiStreamCall(e, input, (clean, opts) => Ai.summarize(baseDir, clean, opts))));
  ipcMain.handle('ai:chat', safe((e, input) => aiStreamCall(e, input, (clean, opts) => Ai.chatAboutNotebook(baseDir, clean, opts))));
  ipcMain.handle('ai:flashcards', safe(async (e, input) => {
    const out = await Ai.makeFlashcards(baseDir, input);
    // Coffee-cup stats count flashcard sets made (decks are not stored).
    try {
      org().recordFlashcardSet(baseDir, {
        title: input && input.title, cards: out && out.cards ? out.cards.length : 0,
      });
    } catch (err) { /* stats must never break the AI result */ }
    return out;
  }));

  /* Flashcards + spaced repetition (main/cards.js). */
  ipcMain.handle('cards:get-state', safe(() => Cards.getState(baseDir)));
  ipcMain.handle('cards:add-cards', safe((e, input) => Cards.addCards(baseDir, input)));
  ipcMain.handle('cards:grade-card', safe((e, cardId, grade) => Cards.gradeCard(baseDir, cardId, grade)));
  ipcMain.handle('cards:update-card', safe((e, cardId, patch) => Cards.updateCard(baseDir, cardId, patch)));
  ipcMain.handle('cards:delete-card', safe((e, cardId) => Cards.deleteCard(baseDir, cardId)));
  ipcMain.handle('cards:delete-deck', safe((e, nbId) => Cards.deleteDeck(baseDir, nbId)));
  ipcMain.handle('cards:save-settings', safe((e, patch) => Cards.saveSettings(baseDir, patch)));

  /* Share notebook (main/share.js): prepare builds the .macnotes
     package once so the QR checksum matches the exported file. */
  let pendingShare = null; // {key, text, fileName, importInfo}
  function shareFileName(title) {
    return (String(title || 'notebook').replace(/[\\/:*?"<>|]/g, '_') || 'notebook') + '.macnotes';
  }
  function prepareShare(bcId, nbId) {
    const deck = Cards.getState(baseDir).cards
      .filter((c) => c.nbId === nbId)
      .map((c) => ({ front: c.front, back: c.back }));
    const pkg = Share.buildPackage(baseDir, bcId, nbId, deck);
    const text = Share.packageToText(pkg);
    const fileName = shareFileName(pkg.notebook.title);
    pendingShare = { key: bcId + '/' + nbId, text, fileName };
    return {
      title: pkg.notebook.title,
      pageCount: pkg.notebook.pages.length,
      cardCount: deck.length,
      fileName,
      bytes: Buffer.byteLength(text, 'utf8'),
      importInfo: Share.importInfoText(pkg, fileName),
    };
  }
  ipcMain.handle('share:prepare', safe((e, bcId, nbId) => prepareShare(bcId, nbId)));
  ipcMain.handle('share:export-notebook', safe(async (e, bcId, nbId) => {
    if (!pendingShare || pendingShare.key !== bcId + '/' + nbId) prepareShare(bcId, nbId);
    const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, {
      defaultPath: pendingShare.fileName,
      filters: [{ name: 'CozyInk shared notebook', extensions: ['macnotes'] }],
    });
    if (canceled || !filePath) return { canceled: true };
    await fs.writeFile(filePath, pendingShare.text, 'utf8');
    return { canceled: false, filePath };
  }));
  ipcMain.handle('share:import-notebook', safe(async (e, bcId) => {
    const { canceled, filePaths } = await dialog.showOpenDialog(mainWindow, {
      filters: [{ name: 'CozyInk shared notebook', extensions: ['macnotes', 'json'] }],
      properties: ['openFile'],
    });
    if (canceled || !filePaths.length) return { canceled: true };
    const text = await fs.readFile(filePaths[0], 'utf8');
    const res = Share.importPackage(baseDir, bcId, text);
    let cardCount = 0;
    if (res.flashcards.length) {
      const added = Cards.addCards(baseDir, {
        bcId: res.bcId, nbId: res.nbId, notebookTitle: res.title,
        source: 'shared', cards: res.flashcards,
      });
      cardCount = added.added.length;
    }
    return { canceled: false, title: res.title, pageCount: res.pageCount, cardCount };
  }));
  ipcMain.handle('share:reveal', safe((e, filePath) => {
    if (typeof filePath !== 'string' || !filePath) throw new Error('Nothing to reveal yet');
    shell.showItemInFolder(filePath);
    return { ok: true };
  }));
  ipcMain.handle('share:copy-text', safe((e, text) => {
    clipboard.writeText(String(text || ''));
    return { ok: true };
  }));
  ipcMain.handle('ai:mindmap', safe((e, input) => Ai.makeMindMap(baseDir, input)));

  /* Achievements + mood diary (main/wellness.js): local wellness.json. */
  ipcMain.handle('wellness:summary', safe(() => Wellness.getSummary(baseDir)));
  ipcMain.handle('wellness:record', safe((e, kind, value) => Wellness.recordActivity(baseDir, kind, value)));
  ipcMain.handle('wellness:set-mood', safe((e, date, score, note) => Wellness.setMood(baseDir, date, score, note)));
  ipcMain.handle('wellness:mood-month', safe((e, yyyyMm) => Wellness.getMoodMonth(baseDir, yyyyMm)));
  ipcMain.handle('wellness:dismiss-mood-prompt', safe(() => Wellness.dismissMoodPrompt(baseDir)));
  ipcMain.handle('wellness:mark-badge-seen', safe((e, badgeId) => Wellness.markBadgeSeen(baseDir, badgeId)));
  ipcMain.handle('wellness:set-decor-stored', safe((e, decorId, stored) => Wellness.setDecorStored(baseDir, decorId, stored)));
  ipcMain.handle('wellness:toggle-decor-glow', safe((e, decorId) => Wellness.toggleDecorGlow(baseDir, decorId)));
  ipcMain.handle('wellness:water-plant', safe((e, decorId) => Wellness.waterPlant(baseDir, decorId)));
  ipcMain.handle('wellness:set-wall-art', safe((e, dataUrl) => Wellness.setWallArt(baseDir, dataUrl)));
  ipcMain.handle('wellness:clear-wall-art', safe(() => Wellness.clearWallArt(baseDir)));
  ipcMain.handle('ai:advisor', safe((e, input) => aiStreamCall(e, input, (clean, opts) => Ai.adviseStudy(baseDir, clean, opts))));

  ipcMain.handle('code:run', safe((e, input) => CodeRunner.runCode(baseDir, input)));
  ipcMain.handle('code:start', safe((e, input) => CodeRunner.startSession(baseDir, input,
    (event) => { try { e.sender.send('code:event', { streamId: input && input.streamId, event }); } catch (err) { /* window gone */ } })));
  ipcMain.handle('code:input', safe((e, input) => CodeRunner.writeSession(input && input.sessionId, input && input.text)));
  ipcMain.handle('code:end-input', safe((e, input) => CodeRunner.endSessionInput(input && input.sessionId)));
  ipcMain.handle('code:stop', safe((e, input) => CodeRunner.stopSession(input && input.sessionId)));
  ipcMain.handle('dialog:open-pdf', safe(async () => {
    const { canceled, filePaths } = await dialog.showOpenDialog(mainWindow, {
      filters: [{ name: 'PDF', extensions: ['pdf'] }, { name: 'All Files', extensions: ['*'] }],
      properties: ['openFile'],
    });
    if (canceled || !filePaths.length) return { canceled: true };
    const buf = await fs.readFile(filePaths[0]);
    return { canceled: false, name: path.basename(filePaths[0]), dataBase64: buf.toString('base64') };
  }));

  ipcMain.handle('dialog:open-image', safe(async () => {
    const { canceled, filePaths } = await dialog.showOpenDialog(mainWindow, {
      filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif'] }],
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
  startDriveWatcher();
  // Remove the old packaged-soundtrack cache (the playlist is gone;
  // music now comes from links the owner pastes), then clean up
  // any pending-update backup bundle.
  UserMusic.cleanupOldPack(getBaseDir(),
      Updater.currentAppBundlePath(app.getPath('exe')))
    .catch((err) => console.error('Old music cleanup failed:', err))
    .then(() => cleanupPendingUpdate());
  createWindow();
  scheduleQuietUpdateCheck();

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
    runAutoBackup('quit'); // only if due; synchronous zip, failures only logged
  }
  clearReminderTimers();
  if (autoBackupTimer) clearInterval(autoBackupTimer);
  autoBackupTimer = null;
  if (reminderPollTimer) clearInterval(reminderPollTimer);
  reminderPollTimer = null;
});
