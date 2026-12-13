/* MacNotes — Google Drive auto-backup (main process, Node).
 *
 * The owner creates her own Google Cloud OAuth client (Desktop app
 * type; step-by-step in README "Google Drive backup") and pastes the
 * client ID/secret into Settings. Nothing is baked into the repo and
 * no account is needed until she sets it up.
 *
 * Flow: "Connect Google Drive" opens the system browser to Google's
 * consent screen (PKCE + state), Google redirects to a one-shot
 * loopback server on 127.0.0.1, and the code is exchanged for tokens.
 * Scope is drive.file only: MacNotes can see and touch just the
 * folder/files it creates itself, never the rest of her Drive.
 *
 * Files in userData, both chmod 0600 and excluded from library
 * backup zips (see storage.exportLibraryZip):
 *   drive-config.json  {clientId, clientSecret, folderName,
 *                       autoBackup, lastBackupAt, lastBackupName,
 *                       lastError}
 *   drive-tokens.json  {accessToken, refreshToken, expiresAt,
 *                       scope, accountEmail}
 * The client secret and tokens never cross into the renderer; the
 * status object only says whether they exist.
 *
 * Backups are the same whole-library zip as the manual export,
 * uploaded (resumable) into a Drive folder (default "MacNotes
 * Backups") as macnotes-backup-<yyyy-mm-dd>-<hhmmss>.zip. Restore
 * downloads a chosen zip, validates it, keeps a local safety copy of
 * the current library (before-restore-<timestamp>.zip, never itself
 * backed up), then swaps the library files in. Credentials and the
 * AI/updater secrets on this machine are left untouched by restore.
 *
 * Every network call goes through an injectable fetchImpl so the QA
 * harness can mock the whole Drive API layer — no real calls there.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');
const http = require('http');
const crypto = require('crypto');
const { execFileSync } = require('child_process');
const Store = require('./storage.js');

const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const REVOKE_URL = 'https://oauth2.googleapis.com/revoke';
const USERINFO_URL = 'https://www.googleapis.com/oauth2/v3/userinfo';
const DRIVE_API = 'https://www.googleapis.com/drive/v3';
const DRIVE_UPLOAD = 'https://www.googleapis.com/upload/drive/v3';
const SCOPE = 'https://www.googleapis.com/auth/drive.file openid email';
const DEFAULT_FOLDER = 'MacNotes Backups';
const FOLDER_MIME = 'application/vnd.google-apps.folder';

/* Top-level library entries a restore replaces. Anything else in
   userData (drive-config/tokens, ai-config, updater token, restore
   safety copies) is machine-local and survives a restore. */
const LIBRARY_ENTRIES = [
  'bookcases', 'calendar', 'whiteboard.json', 'reminders.json',
  'pinboard.json', 'settings.json', 'custom-papers.json',
];
const SECRET_FILES = [
  'drive-config.json', 'drive-tokens.json', 'ai-config.json',
  'updater-token.json', 'updater-pending.json',
];

class DriveError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

function configFile(baseDir) { return path.join(baseDir, 'drive-config.json'); }
function tokensFile(baseDir) { return path.join(baseDir, 'drive-tokens.json'); }

function readJson(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; }
}

/* Atomic write, owner-only: these files hold a client secret and
   OAuth tokens. */
function writeSecretJson(file, obj) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + '.tmp-' + process.pid;
  fs.writeFileSync(tmp, JSON.stringify(obj, null, 2), { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(tmp, file);
  try { fs.chmodSync(file, 0o600); } catch { /* best effort */ }
}

function readConfig(baseDir) {
  const data = readJson(configFile(baseDir)) || {};
  return {
    clientId: typeof data.clientId === 'string' ? data.clientId : '',
    clientSecret: typeof data.clientSecret === 'string' ? data.clientSecret : '',
    folderName: typeof data.folderName === 'string' && data.folderName.trim()
      ? data.folderName.trim() : DEFAULT_FOLDER,
    autoBackup: !!data.autoBackup,
    lastBackupAt: typeof data.lastBackupAt === 'string' ? data.lastBackupAt : null,
    lastBackupName: typeof data.lastBackupName === 'string' ? data.lastBackupName : null,
    lastError: typeof data.lastError === 'string' ? data.lastError : null,
  };
}

function readTokens(baseDir) {
  const data = readJson(tokensFile(baseDir));
  if (!data || typeof data.accessToken !== 'string' || !data.accessToken) return null;
  return {
    accessToken: data.accessToken,
    refreshToken: typeof data.refreshToken === 'string' ? data.refreshToken : null,
    expiresAt: typeof data.expiresAt === 'number' ? data.expiresAt : 0,
    scope: typeof data.scope === 'string' ? data.scope : '',
    accountEmail: typeof data.accountEmail === 'string' ? data.accountEmail : null,
  };
}

/* Status for the renderer: no secret, no tokens, ever. */
function getDriveStatus(baseDir) {
  const cfg = readConfig(baseDir);
  const tokens = readTokens(baseDir);
  return {
    configured: !!(cfg.clientId && cfg.clientSecret),
    clientId: cfg.clientId,
    hasClientSecret: !!cfg.clientSecret,
    folderName: cfg.folderName,
    autoBackup: cfg.autoBackup,
    connected: !!tokens,
    accountEmail: tokens ? tokens.accountEmail : null,
    lastBackupAt: cfg.lastBackupAt,
    lastBackupName: cfg.lastBackupName,
    lastError: cfg.lastError,
  };
}

/* Patch config from Settings. An empty clientSecret means "keep the
   saved one" (the renderer never sees it, so it cannot send it back);
   pass clearClientSecret to remove it explicitly. */
function setDriveConfig(baseDir, patch) {
  patch = patch || {};
  const cfg = readConfig(baseDir);
  if ('clientId' in patch) {
    if (typeof patch.clientId !== 'string') throw new DriveError('bad-config', 'Client ID must be text.');
    cfg.clientId = patch.clientId.trim();
  }
  if (patch.clearClientSecret) cfg.clientSecret = '';
  else if (typeof patch.clientSecret === 'string' && patch.clientSecret.trim()) {
    cfg.clientSecret = patch.clientSecret.trim();
  }
  if ('folderName' in patch) {
    const name = typeof patch.folderName === 'string' ? patch.folderName.trim() : '';
    if (!name || name.length > 80 || /[/\\]/.test(name)) {
      throw new DriveError('bad-config', 'Drive folder name must be 1–80 characters with no slashes.');
    }
    cfg.folderName = name;
  }
  if ('autoBackup' in patch) cfg.autoBackup = !!patch.autoBackup;
  writeSecretJson(configFile(baseDir), cfg);
  return getDriveStatus(baseDir);
}

function saveConfigPatch(baseDir, patch) {
  const cfg = { ...readConfig(baseDir), ...patch };
  writeSecretJson(configFile(baseDir), cfg);
  return cfg;
}

/* ---------------- OAuth (system browser + loopback + PKCE) ---------------- */

function base64url(buf) {
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function buildAuthUrl({ clientId, redirectUri, state, codeChallenge }) {
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: SCOPE,
    access_type: 'offline',
    prompt: 'consent', // always return a refresh token
    state,
    code_challenge: codeChallenge,
    code_challenge_method: 'S256',
  });
  return AUTH_URL + '?' + params.toString();
}

async function tokenRequest(fetchImpl, form) {
  let res;
  try {
    res = await fetchImpl(TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(form).toString(),
    });
  } catch (err) {
    throw new DriveError('network',
      'Could not reach Google to finish connecting. Check your internet connection and try again.');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.access_token) {
    const detail = data.error_description || data.error || ('HTTP ' + res.status);
    throw new DriveError(data.error === 'invalid_grant' ? 'invalid-grant' : 'token-failed',
      'Google sign-in failed (' + detail + '). Check the client ID/secret in Settings and try again.');
  }
  return data;
}

function storeTokens(baseDir, data, previous) {
  const tokens = {
    accessToken: data.access_token,
    // Refresh responses usually omit refresh_token: keep the old one.
    refreshToken: data.refresh_token || (previous && previous.refreshToken) || null,
    expiresAt: Date.now() + (Number(data.expires_in) || 3600) * 1000,
    scope: data.scope || (previous && previous.scope) || SCOPE,
    accountEmail: (previous && previous.accountEmail) || null,
  };
  writeSecretJson(tokensFile(baseDir), tokens);
  return tokens;
}

const CALLBACK_PAGE = (title, body) => '<!doctype html><html><head><meta charset="utf-8">' +
  '<title>MacNotes — Google Drive</title></head>' +
  '<body style="font-family:-apple-system,sans-serif;text-align:center;padding:64px 24px;color:#4a2b3a">' +
  '<h1 style="font-size:24px">' + title + '</h1><p>' + body + '</p></body></html>';

/* One connect attempt at a time, process-wide. */
let connectInFlight = null;

function connectDrive(baseDir, opts) {
  opts = opts || {};
  if (connectInFlight) return connectInFlight;
  connectInFlight = connectDriveInner(baseDir, opts)
    .finally(() => { connectInFlight = null; });
  return connectInFlight;
}

async function connectDriveInner(baseDir, { openExternal, fetchImpl, timeoutMs } = {}) {
  const cfg = readConfig(baseDir);
  if (!cfg.clientId || !cfg.clientSecret) {
    throw new DriveError('not-configured',
      'Add your Google OAuth client ID and secret in Settings first (see the README setup steps).');
  }
  if (typeof openExternal !== 'function') {
    throw new DriveError('no-browser', 'MacNotes could not open your browser for Google sign-in.');
  }
  const doFetch = fetchImpl || fetch;
  const state = base64url(crypto.randomBytes(24));
  const verifier = base64url(crypto.randomBytes(48));
  const challenge = base64url(crypto.createHash('sha256').update(verifier).digest());

  let redirectUri = null;
  const code = await new Promise((resolve, reject) => {
    let settled = false;
    const server = http.createServer((req, res) => {
      const url = new URL(req.url, 'http://127.0.0.1');
      if (url.pathname !== '/oauth2callback') {
        res.writeHead(404, { 'Content-Type': 'text/html' });
        res.end(CALLBACK_PAGE('Not found', 'This page is only for the MacNotes Google sign-in.'));
        return;
      }
      const done = (fn, page) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        res.writeHead(200, { 'Content-Type': 'text/html' });
        res.end(page);
        server.close();
        fn();
      };
      const err = url.searchParams.get('error');
      if (err) {
        done(() => reject(new DriveError('consent-denied',
          'Google sign-in was cancelled or denied (' + err + ').')),
          CALLBACK_PAGE('Sign-in cancelled', 'You can close this tab and try again from MacNotes Settings.'));
        return;
      }
      if (url.searchParams.get('state') !== state) {
        done(() => reject(new DriveError('bad-state',
          'Google sign-in returned an unexpected response. Please try connecting again.')),
          CALLBACK_PAGE('Something went wrong', 'Please close this tab and try again from MacNotes Settings.'));
        return;
      }
      const authCode = url.searchParams.get('code');
      if (!authCode) {
        done(() => reject(new DriveError('no-code',
          'Google sign-in did not return a code. Please try connecting again.')),
          CALLBACK_PAGE('Something went wrong', 'Please close this tab and try again from MacNotes Settings.'));
        return;
      }
      done(() => resolve(authCode),
        CALLBACK_PAGE('Connected 🌸', 'MacNotes is connected to Google Drive. You can close this tab.'));
    });
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      server.close();
      reject(new DriveError('timeout',
        'Google sign-in timed out. Press “Connect Google Drive” and finish signing in in your browser.'));
    }, timeoutMs || 5 * 60 * 1000);
    if (timer.unref) timer.unref();
    server.on('error', (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(new DriveError('loopback-failed',
        'MacNotes could not start its sign-in listener: ' + err.message));
    });
    server.listen(0, '127.0.0.1', async () => {
      redirectUri = 'http://127.0.0.1:' + server.address().port + '/oauth2callback';
      try {
        await openExternal(buildAuthUrl({
          clientId: cfg.clientId, redirectUri, state, codeChallenge: challenge,
        }));
      } catch (err) {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          server.close();
          reject(new DriveError('no-browser',
            'MacNotes could not open your browser for Google sign-in: ' + err.message));
        }
      }
    });
  });

  const data = await tokenRequest(doFetch, {
    code,
    client_id: cfg.clientId,
    client_secret: cfg.clientSecret,
    redirect_uri: redirectUri,
    grant_type: 'authorization_code',
    code_verifier: verifier,
  });
  let tokens = storeTokens(baseDir, data, null);
  // Best-effort account label for Settings; never blocks connecting.
  try {
    const res = await doFetch(USERINFO_URL, {
      headers: { Authorization: 'Bearer ' + tokens.accessToken },
    });
    if (res.ok) {
      const info = await res.json().catch(() => ({}));
      if (info && typeof info.email === 'string') {
        tokens = { ...tokens, accountEmail: info.email };
        writeSecretJson(tokensFile(baseDir), tokens);
      }
    }
  } catch { /* label only */ }
  saveConfigPatch(baseDir, { lastError: null });
  return getDriveStatus(baseDir);
}

async function disconnectDrive(baseDir, { fetchImpl } = {}) {
  const tokens = readTokens(baseDir);
  fs.rmSync(tokensFile(baseDir), { force: true });
  if (tokens && (tokens.refreshToken || tokens.accessToken)) {
    try {
      await (fetchImpl || fetch)(REVOKE_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          token: tokens.refreshToken || tokens.accessToken,
        }).toString(),
      });
    } catch { /* local disconnect already done; revoke is best effort */ }
  }
  return getDriveStatus(baseDir);
}

/* Fresh access token, refreshing (and persisting) when needed. An
   invalid_grant means the grant is gone (revoked/expired): drop the
   tokens so Settings shows "not connected" instead of failing
   forever in the background. */
async function ensureAccessToken(baseDir, fetchImpl) {
  const cfg = readConfig(baseDir);
  const tokens = readTokens(baseDir);
  if (!tokens) {
    throw new DriveError('not-connected',
      'Google Drive is not connected. Connect it in Settings first.');
  }
  if (tokens.expiresAt > Date.now() + 60 * 1000) return tokens.accessToken;
  if (!tokens.refreshToken) {
    fs.rmSync(tokensFile(baseDir), { force: true });
    throw new DriveError('not-connected',
      'Your Google Drive sign-in expired. Connect again in Settings.');
  }
  let data;
  try {
    data = await tokenRequest(fetchImpl || fetch, {
      client_id: cfg.clientId,
      client_secret: cfg.clientSecret,
      refresh_token: tokens.refreshToken,
      grant_type: 'refresh_token',
    });
  } catch (err) {
    if (err.code === 'invalid-grant') {
      fs.rmSync(tokensFile(baseDir), { force: true });
      throw new DriveError('not-connected',
        'Google Drive access was revoked or expired. Connect again in Settings.');
    }
    throw err;
  }
  return storeTokens(baseDir, data, tokens).accessToken;
}

/* ---------------- Drive API ---------------- */

async function driveFetch(fetchImpl, url, opts, what) {
  let res;
  try {
    res = await (fetchImpl || fetch)(url, opts);
  } catch (err) {
    throw new DriveError('network',
      'Could not reach Google Drive (' + what + '). Check your internet connection; MacNotes will try again.');
  }
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    const detail = (data.error && data.error.message) || data.error_description ||
      data.error || ('HTTP ' + res.status);
    if (res.status === 401 || res.status === 403) {
      throw new DriveError('drive-denied',
        'Google Drive refused the request (' + detail + '). Try disconnecting and connecting again in Settings.');
    }
    throw new DriveError('drive-http-' + res.status,
      'Google Drive backup failed (' + what + ': ' + detail + ').');
  }
  return res;
}

function escapeQueryValue(value) {
  return String(value).replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

async function findFolder(fetchImpl, token, folderName) {
  const q = "name = '" + escapeQueryValue(folderName) + "' and mimeType = '" +
    FOLDER_MIME + "' and trashed = false";
  const url = DRIVE_API + '/files?q=' + encodeURIComponent(q) +
    '&spaces=drive&fields=' + encodeURIComponent('files(id,name)');
  const res = await driveFetch(fetchImpl, url, {
    headers: { Authorization: 'Bearer ' + token },
  }, 'finding the backup folder');
  const data = await res.json().catch(() => ({}));
  const files = Array.isArray(data.files) ? data.files : [];
  return files.length ? files[0] : null;
}

async function findOrCreateFolder(fetchImpl, token, folderName) {
  const existing = await findFolder(fetchImpl, token, folderName);
  if (existing) return existing;
  const res = await driveFetch(fetchImpl, DRIVE_API + '/files?fields=id,name', {
    method: 'POST',
    headers: {
      Authorization: 'Bearer ' + token,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ name: folderName, mimeType: FOLDER_MIME }),
  }, 'creating the backup folder');
  return res.json();
}

function backupFileName(date) {
  const d = date || new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return 'macnotes-backup-' + d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' +
    pad(d.getDate()) + '-' + pad(d.getHours()) + pad(d.getMinutes()) + pad(d.getSeconds()) + '.zip';
}

/* Resumable upload: session POST, then one PUT of the zip bytes.
   (Multipart upload caps out around 5 MB; a library with PDFs can
   pass that easily.) */
async function uploadZip(fetchImpl, token, folderId, name, bytes) {
  const session = await driveFetch(fetchImpl,
    DRIVE_UPLOAD + '/files?uploadType=resumable&fields=id,name,size,createdTime', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + token,
        'Content-Type': 'application/json',
        'X-Upload-Content-Type': 'application/zip',
        'X-Upload-Content-Length': String(bytes.length),
      },
      body: JSON.stringify({ name, parents: [folderId], mimeType: 'application/zip' }),
    }, 'starting the upload');
  const location = session.headers && typeof session.headers.get === 'function'
    ? session.headers.get('location') : null;
  if (!location) {
    throw new DriveError('upload-failed', 'Google Drive did not start the upload. Please try again.');
  }
  const res = await driveFetch(fetchImpl, location, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/zip', 'Content-Length': String(bytes.length) },
    body: bytes,
  }, 'uploading the backup');
  const data = await res.json().catch(() => ({}));
  return {
    id: data.id || null,
    name: data.name || name,
    size: data.size != null ? Number(data.size) : bytes.length,
    createdTime: data.createdTime || new Date().toISOString(),
  };
}

/* Zip the library (secrets excluded by storage) and upload it.
   createZip is injectable for the harness. Records lastBackupAt /
   lastError in the config either way; throws on failure so manual
   "Back up now" can show the message. */
async function backupNow(baseDir, { fetchImpl, createZip, now } = {}) {
  try {
    const token = await ensureAccessToken(baseDir, fetchImpl);
    const cfg = readConfig(baseDir);
    const folder = await findOrCreateFolder(fetchImpl, token, cfg.folderName);
    const name = backupFileName(now);
    let bytes;
    if (createZip) {
      bytes = await createZip(name);
    } else {
      const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'macnotes-drive-'));
      try {
        const zipPath = path.join(tmpDir, name);
        Store.exportLibraryZip(baseDir, zipPath);
        bytes = fs.readFileSync(zipPath);
      } finally {
        fs.rmSync(tmpDir, { recursive: true, force: true });
      }
    }
    const uploaded = await uploadZip(fetchImpl, token, folder.id, name, bytes);
    saveConfigPatch(baseDir, {
      lastBackupAt: new Date().toISOString(),
      lastBackupName: uploaded.name,
      lastError: null,
    });
    return { ...uploaded, folderName: cfg.folderName };
  } catch (err) {
    try { saveConfigPatch(baseDir, { lastError: err.message }); } catch { /* keep original */ }
    throw err;
  }
}

async function listBackups(baseDir, { fetchImpl } = {}) {
  const token = await ensureAccessToken(baseDir, fetchImpl);
  const cfg = readConfig(baseDir);
  const folder = await findFolder(fetchImpl, token, cfg.folderName);
  if (!folder) return [];
  const q = "'" + escapeQueryValue(folder.id) + "' in parents and trashed = false";
  const url = DRIVE_API + '/files?q=' + encodeURIComponent(q) +
    '&spaces=drive&orderBy=' + encodeURIComponent('createdTime desc') +
    '&pageSize=50&fields=' +
    encodeURIComponent('files(id,name,size,createdTime,modifiedTime)');
  const res = await driveFetch(fetchImpl, url, {
    headers: { Authorization: 'Bearer ' + token },
  }, 'listing backups');
  const data = await res.json().catch(() => ({}));
  return (Array.isArray(data.files) ? data.files : [])
    .filter((f) => /\.zip$/i.test(f.name || ''))
    .map((f) => ({
      id: f.id,
      name: f.name,
      size: f.size != null ? Number(f.size) : null,
      createdTime: f.createdTime || null,
      modifiedTime: f.modifiedTime || null,
    }));
}

async function downloadBackup(baseDir, fileId, { fetchImpl } = {}) {
  if (!/^[A-Za-z0-9_-]+$/.test(String(fileId || ''))) {
    throw new DriveError('bad-file', 'That backup could not be identified. Refresh the list and try again.');
  }
  const token = await ensureAccessToken(baseDir, fetchImpl);
  const res = await driveFetch(fetchImpl,
    DRIVE_API + '/files/' + encodeURIComponent(fileId) + '?alt=media', {
      headers: { Authorization: 'Bearer ' + token },
    }, 'downloading the backup');
  return Buffer.from(await res.arrayBuffer());
}

/* ---------------- Restore ---------------- */

function zipEntries(zipPath) {
  let out;
  try {
    out = execFileSync('unzip', ['-Z1', zipPath], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (err) {
    if (err.code === 'ENOENT') {
      throw new DriveError('no-unzip', 'Couldn’t find the unzip command on this machine — can’t restore.');
    }
    throw new DriveError('bad-zip', 'That backup file is not a readable zip. Pick another backup.');
  }
  return out.split('\n').map((x) => x.trim()).filter(Boolean);
}

function assertSafeEntries(entries) {
  for (const entry of entries) {
    const normalized = entry.replace(/\\/g, '/');
    if (normalized.startsWith('/') || /^[A-Za-z]:/.test(normalized) ||
        normalized.split('/').includes('..')) {
      throw new DriveError('bad-zip',
        'That backup contains an unsafe path (' + entry + '), so MacNotes will not restore it.');
    }
  }
  if (!entries.some((e) => e === 'bookcases/' || e.startsWith('bookcases/'))) {
    throw new DriveError('bad-zip',
      'That file does not look like a MacNotes library backup (no bookcases/ inside).');
  }
}

function assertNoSymlinks(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isSymbolicLink()) {
      throw new DriveError('bad-zip', 'That backup contains a symbolic link, so MacNotes will not restore it.');
    }
    if (entry.isDirectory()) assertNoSymlinks(full);
  }
}

/* Restore from zip bytes (downloaded, or injected by the harness).
   Keeps a safety zip of the current library first; only the known
   library entries are swapped, secrets stay put. */
function restoreFromZipBytes(baseDir, bytes, { now } = {}) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'macnotes-restore-'));
  try {
    const zipPath = path.join(tmpDir, 'backup.zip');
    fs.writeFileSync(zipPath, bytes);
    assertSafeEntries(zipEntries(zipPath));
    const staging = path.join(tmpDir, 'staging');
    fs.mkdirSync(staging, { recursive: true });
    try {
      execFileSync('unzip', ['-q', '-o', zipPath, '-d', staging],
        { stdio: ['ignore', 'pipe', 'pipe'] });
    } catch (err) {
      throw new DriveError('bad-zip', 'That backup could not be unpacked. Pick another backup.');
    }
    assertNoSymlinks(staging);

    fs.mkdirSync(baseDir, { recursive: true });
    const stamp = backupFileName(now).replace('macnotes-backup-', '').replace('.zip', '');
    const safetyName = 'before-restore-' + stamp + '.zip';
    Store.exportLibraryZip(baseDir, path.join(baseDir, safetyName));

    for (const entry of LIBRARY_ENTRIES) {
      const from = path.join(staging, entry);
      const to = path.join(baseDir, entry);
      fs.rmSync(to, { recursive: true, force: true });
      if (fs.existsSync(from)) fs.cpSync(from, to, { recursive: true });
    }
    // A hand-made zip could carry secret files; they were never
    // copied (not in LIBRARY_ENTRIES), so nothing to clean here.
    // The restored library is exactly what a Drive backup holds, so
    // auto-backup does not immediately re-upload it.
    saveConfigPatch(baseDir, { lastBackupAt: new Date().toISOString(), lastError: null });
    return { ok: true, safetyBackup: safetyName };
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

async function restoreBackup(baseDir, fileId, { fetchImpl } = {}) {
  const bytes = await downloadBackup(baseDir, fileId, { fetchImpl });
  return restoreFromZipBytes(baseDir, bytes);
}

/* ---------------- Auto-backup scheduling helpers ---------------- */

/* Debounce: collapse a burst of library changes into one backup
   `delayMs` after the last change. Timers injectable for tests. */
function createDebouncer(fn, delayMs, timers) {
  const setT = (timers && timers.setTimeout) || setTimeout;
  const clearT = (timers && timers.clearTimeout) || clearTimeout;
  let timer = null;
  return {
    schedule() {
      if (timer) clearT(timer);
      timer = setT(() => { timer = null; fn(); }, delayMs);
      if (timer && timer.unref) timer.unref();
    },
    cancel() {
      if (timer) clearT(timer);
      timer = null;
    },
    pending() { return !!timer; },
  };
}

/* Watcher filter: our own credential/status writes and safety copies
   must not retrigger a backup (that would loop forever). Machine-local
   folders that never enter the backup zip (local scheduled backups,
   the music cache, update/restore staging — the same excludes as
   storage.exportLibraryZip) are not library changes either: an hourly
   local backup must not by itself trigger a Drive upload. */
function isLibraryChange(relPath) {
  if (!relPath) return true;
  const name = String(relPath).split(path.sep).join('/');
  const top = name.split('/')[0];
  if (top === 'backups' || top === 'music' || top === 'music-user' ||
      top.startsWith('.update-backup-') ||
      top.startsWith('.restore-staging-')) return false;
  const base = name.split('/').pop();
  if (SECRET_FILES.includes(base)) return false;
  if (/^before-restore-.*\.zip$/.test(base)) return false;
  if (base.includes('.tmp-')) return false;
  return true;
}

/* Newest library mtime, to decide on launch whether anything changed
   since the last Drive backup (e.g. edits from a previous session
   that never got uploaded). */
function latestLibraryMtime(baseDir) {
  let latest = 0;
  const walk = (dir) => {
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      const rel = path.relative(baseDir, full);
      if (!isLibraryChange(rel)) continue;
      try {
        if (entry.isDirectory()) walk(full);
        else latest = Math.max(latest, fs.statSync(full).mtimeMs);
      } catch { /* vanished mid-walk */ }
    }
  };
  walk(baseDir);
  return latest;
}

function needsBackup(baseDir) {
  const cfg = readConfig(baseDir);
  if (!cfg.autoBackup || !readTokens(baseDir)) return false;
  if (!cfg.lastBackupAt) return true;
  return latestLibraryMtime(baseDir) > Date.parse(cfg.lastBackupAt);
}

module.exports = {
  DriveError,
  getDriveStatus, setDriveConfig, connectDrive, disconnectDrive,
  backupNow, listBackups, downloadBackup, restoreBackup,
  restoreFromZipBytes, ensureAccessToken, buildAuthUrl, backupFileName,
  createDebouncer, isLibraryChange, latestLibraryMtime, needsBackup,
  readConfig, readTokens, DEFAULT_FOLDER, LIBRARY_ENTRIES,
};
