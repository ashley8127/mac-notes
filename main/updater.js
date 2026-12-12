// MacNotes — in-app updater (main process).
//
// The app is unsigned, so Squirrel/electron-updater cannot be used.
// Instead: check the GitHub Releases API for ashley8127/mac-notes,
// download the release .zip asset, verify it, swap the .app bundle
// (keeping a backup until the new version has launched once), strip
// the quarantine flag and relaunch. Every failure before the swap
// leaves the installed app untouched; a failure during/after the
// swap restores the backup.
//
// The repository is private: an unauthenticated API request returns
// 404. The owner can paste a GitHub token in Settings; it is stored
// only on this Mac (see createTokenStore) and is excluded from
// library backups. The token is never sent anywhere except
// api.github.com, and never returned to the renderer.
//
// Everything network/filesystem-shaped is injectable so the QA
// harness can exercise the logic with mocks and no real network.
'use strict';

const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');
const crypto = require('crypto');
const { execFile } = require('child_process');

const REPO = 'ashley8127/mac-notes';
const API_BASE = 'https://api.github.com';
const TOKEN_FILE = 'updater-token.json';
const PENDING_FILE = 'updater-pending.json';
const EXPECTED_BUNDLE_ID = 'com.ashley8127.macnotes';

class UpdateError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'UpdateError';
    this.code = code;
  }
}

/* ---------------- versions ---------------- */

// Accepts "0.4.5", "v0.4.5", "1.0.0-beta.2", "1.0.0+build".
// Returns null for anything that is not a dotted numeric version.
function parseVersion(input) {
  if (typeof input !== 'string') return null;
  const m = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/
    .exec(input.trim());
  if (!m) return null;
  return {
    major: Number(m[1]),
    minor: Number(m[2]),
    patch: Number(m[3]),
    prerelease: m[4] ? m[4].split('.') : [],
    normalized: m[1] + '.' + m[2] + '.' + m[3] + (m[4] ? '-' + m[4] : ''),
  };
}

// -1 / 0 / 1, or null when either side is unparseable.
// A prerelease sorts before the release it precedes (1.0.0-beta < 1.0.0).
function compareVersions(a, b) {
  const va = parseVersion(a);
  const vb = parseVersion(b);
  if (!va || !vb) return null;
  for (const key of ['major', 'minor', 'patch']) {
    if (va[key] !== vb[key]) return va[key] < vb[key] ? -1 : 1;
  }
  const pa = va.prerelease;
  const pb = vb.prerelease;
  if (pa.length === 0 && pb.length === 0) return 0;
  if (pa.length === 0) return 1;
  if (pb.length === 0) return -1;
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    if (i >= pa.length) return -1;
    if (i >= pb.length) return 1;
    const na = /^\d+$/.test(pa[i]) ? Number(pa[i]) : null;
    const nb = /^\d+$/.test(pb[i]) ? Number(pb[i]) : null;
    if (na !== null && nb !== null) {
      if (na !== nb) return na < nb ? -1 : 1;
    } else if (pa[i] !== pb[i]) {
      return pa[i] < pb[i] ? -1 : 1;
    }
  }
  return 0;
}

function isNewerVersion(candidate, current) {
  const cmp = compareVersions(candidate, current);
  return cmp !== null && cmp > 0;
}

/* ---------------- release interpretation ---------------- */

// Plain-text snippet of the release notes for the Settings dialog:
// light markdown stripping, capped, never interpreted as HTML.
function notesSnippet(body, maxLen) {
  const cap = maxLen || 600;
  let text = String(body || '')
    .replace(/\r\n/g, '\n')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  if (text.length > cap) text = text.slice(0, cap).trimEnd() + '…';
  return text;
}

// Pick the downloadable macOS zip from a release's assets. Prefers an
// asset for this CPU arch whose name carries the version, then any
// arch zip, then any zip. Blockmaps and non-zip assets never qualify.
function selectAsset(assets, opts) {
  const { version, arch } = opts || {};
  if (!Array.isArray(assets)) return null;
  const zips = assets.filter((a) => a && typeof a.name === 'string' &&
    /\.zip$/i.test(a.name) && !/\.blockmap$/i.test(a.name) &&
    typeof a.size === 'number' && a.size > 0 &&
    /^https:\/\//.test(a.url || a.browser_download_url || ''));
  if (zips.length === 0) return null;
  const score = (a) => {
    const name = a.name.toLowerCase();
    let s = 0;
    if (arch && name.includes(String(arch).toLowerCase())) s += 8;
    if (version && name.includes(String(version).toLowerCase())) s += 4;
    if (name.startsWith('macnotes')) s += 2;
    if (name.includes('mac')) s += 1;
    // A zip for the other arch must not beat a generic one.
    if (arch === 'arm64' && (name.includes('x64') || name.includes('intel'))) s -= 16;
    if (arch === 'x64' && name.includes('arm64')) s -= 16;
    return s;
  };
  const best = zips.slice().sort((a, b) => score(b) - score(a))[0];
  return {
    id: best.id || null,
    name: best.name,
    size: best.size,
    url: best.url || best.browser_download_url,
    digest: typeof best.digest === 'string' ? best.digest : null,
  };
}

function interpretRelease(release, currentVersion, arch) {
  if (!release || typeof release !== 'object') {
    throw new UpdateError('bad-release', 'GitHub returned an unreadable release. Try again later.');
  }
  const parsed = parseVersion(release.tag_name || '');
  if (!parsed) {
    throw new UpdateError('bad-release',
      'The latest release tag (“' + String(release.tag_name || '?') +
      '”) is not a version MacNotes can compare.');
  }
  const latestVersion = parsed.normalized;
  const base = {
    currentVersion,
    latestVersion,
    releaseName: typeof release.name === 'string' && release.name ? release.name : 'MacNotes ' + latestVersion,
    notes: notesSnippet(release.body),
    publishedAt: release.published_at || null,
    checkedAt: new Date().toISOString(),
  };
  if (!isNewerVersion(latestVersion, currentVersion)) {
    return { ...base, status: 'up-to-date', asset: null };
  }
  return {
    ...base,
    status: 'update-available',
    asset: selectAsset(release.assets, { version: latestVersion, arch }),
  };
}

/* ---------------- GitHub API ---------------- */

function headerValue(headers, name) {
  if (!headers) return null;
  if (typeof headers.get === 'function') return headers.get(name);
  const lower = name.toLowerCase();
  for (const key of Object.keys(headers)) {
    if (key.toLowerCase() === lower) return headers[key];
  }
  return null;
}

function githubHeaders(token, accept, currentVersion) {
  const headers = {
    Accept: accept,
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': 'MacNotes/' + (currentVersion || 'unknown') + ' updater',
  };
  if (token) headers.Authorization = 'Bearer ' + token;
  return headers;
}

// Turn an HTTP failure into a message the owner can act on. The repo
// is private, so 404 almost always means "no token / token cannot
// see this repo" rather than "no releases".
function classifyHttpError(status, headers, hasToken) {
  if (status === 404 && !hasToken) {
    return new UpdateError('private-repo',
      'GitHub could not show the MacNotes releases. The repository is private, ' +
      'so update checks need a GitHub token — paste one below and check again.');
  }
  if (status === 404 && hasToken) {
    return new UpdateError('token-access',
      'GitHub could not find the MacNotes releases with the saved token. ' +
      'Check that the token can access the ashley8127/mac-notes repository ' +
      '(Contents: read-only), or paste a new token below.');
  }
  if (status === 401) {
    return new UpdateError('token-rejected',
      'GitHub rejected the saved token (it may have expired or been revoked). ' +
      'Create a new token and paste it below.');
  }
  if (status === 403 || status === 429) {
    const remaining = headerValue(headers, 'x-ratelimit-remaining');
    if (String(remaining) === '0' || status === 429) {
      return new UpdateError('rate-limited',
        'GitHub is rate-limiting update checks right now. Wait a few minutes and try again.');
    }
    return new UpdateError('forbidden',
      'GitHub refused the update check (403). The saved token may not have ' +
      'permission to read this repository’s releases.');
  }
  return new UpdateError('http-' + status,
    'GitHub answered the update check with an error (HTTP ' + status + '). Try again later.');
}

function networkError(err) {
  return new UpdateError('network',
    'Could not reach GitHub. Check your internet connection and try again.' +
    (err && err.message ? ' (' + err.message + ')' : ''));
}

// fetch with manual redirect handling: the Authorization header is
// only ever sent to api.github.com. Asset downloads redirect to a
// signed storage URL on another host; the token must not follow.
async function fetchFollowingRedirects(fetchImpl, url, options) {
  const opts = options || {};
  let current = url;
  for (let hop = 0; hop <= 5; hop++) {
    const headers = { ...(opts.headers || {}) };
    let host = null;
    try { host = new URL(current).host; } catch (e) { /* handled by fetch */ }
    if (host !== 'api.github.com') delete headers.Authorization;
    let res;
    try {
      res = await fetchImpl(current, {
        method: 'GET',
        headers,
        redirect: 'manual',
        signal: opts.signal,
      });
    } catch (err) {
      if (err && err.name === 'AbortError') {
        throw new UpdateError('timeout', 'The request to GitHub timed out. Try again.');
      }
      throw networkError(err);
    }
    if (res.status >= 300 && res.status < 400) {
      const location = headerValue(res.headers, 'location');
      if (!location) return res;
      current = new URL(location, current).toString();
      continue;
    }
    return res;
  }
  throw new UpdateError('redirects', 'GitHub redirected the request too many times. Try again later.');
}

async function checkForUpdates(opts) {
  const {
    fetchImpl = globalThis.fetch,
    token = null,
    currentVersion,
    arch = process.arch,
    repo = REPO,
    timeoutMs = 15000,
  } = opts || {};
  if (typeof fetchImpl !== 'function') {
    throw new UpdateError('network', 'This build of MacNotes cannot make network requests.');
  }
  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  try {
    const res = await fetchFollowingRedirects(
      fetchImpl,
      API_BASE + '/repos/' + repo + '/releases/latest',
      {
        headers: githubHeaders(token, 'application/vnd.github+json', currentVersion),
        signal: controller ? controller.signal : undefined,
      },
    );
    if (!res.ok) throw classifyHttpError(res.status, res.headers, !!token);
    let release;
    try {
      release = await res.json();
    } catch (e) {
      throw new UpdateError('bad-release', 'GitHub returned an unreadable release. Try again later.');
    }
    return interpretRelease(release, currentVersion, arch);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/* ---------------- download ---------------- */

// Stream the asset to destPath, reporting progress, then verify the
// byte count (and the SHA-256 digest when GitHub provides one).
// A partial or corrupt download is deleted, never installed.
async function downloadAsset(opts) {
  const {
    fetchImpl = globalThis.fetch,
    asset,
    token = null,
    destPath,
    currentVersion,
    onProgress = null,
    stallTimeoutMs = 60000,
    fsImpl = fsp,
  } = opts || {};
  if (!asset || !asset.url) {
    throw new UpdateError('no-asset', 'The latest release has no downloadable macOS zip.');
  }
  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  let stallTimer = null;
  const armStallTimer = () => {
    if (!controller) return;
    clearTimeout(stallTimer);
    stallTimer = setTimeout(() => controller.abort(), stallTimeoutMs);
  };
  try {
    armStallTimer();
    const res = await fetchFollowingRedirects(fetchImpl, asset.url, {
      headers: githubHeaders(token, 'application/octet-stream', currentVersion),
      signal: controller ? controller.signal : undefined,
    });
    if (!res.ok) throw classifyHttpError(res.status, res.headers, !!token);
    if (!res.body || typeof res.body.getReader !== 'function') {
      throw new UpdateError('network', 'The download from GitHub could not be read. Try again.');
    }
    const handle = await fsImpl.open(destPath, 'w');
    const hash = crypto.createHash('sha256');
    let received = 0;
    try {
      const reader = res.body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        armStallTimer();
        const chunk = Buffer.from(value);
        hash.update(chunk);
        await handle.write(chunk);
        received += chunk.length;
        if (onProgress) {
          onProgress({
            stage: 'downloading',
            received,
            total: asset.size || null,
            percent: asset.size ? Math.min(100, Math.round((received / asset.size) * 100)) : null,
          });
        }
      }
    } finally {
      await handle.close().catch(() => {});
    }
    if (asset.size && received !== asset.size) {
      throw new UpdateError('size-mismatch',
        'The download was incomplete (' + received + ' of ' + asset.size +
        ' bytes), so nothing was installed. Try again.');
    }
    const sha256 = hash.digest('hex');
    if (asset.digest && /^sha256:/i.test(asset.digest)) {
      const expected = asset.digest.slice('sha256:'.length).trim().toLowerCase();
      if (expected && expected !== sha256) {
        throw new UpdateError('digest-mismatch',
          'The downloaded file did not match GitHub’s checksum, so nothing was installed. Try again.');
      }
    }
    return { path: destPath, bytes: received, sha256 };
  } catch (err) {
    await fsImpl.rm(destPath, { force: true }).catch(() => {});
    if (err instanceof UpdateError) throw err;
    if (err && err.name === 'AbortError') {
      throw new UpdateError('timeout', 'The download stalled and was stopped. Nothing was installed; try again.');
    }
    throw networkError(err);
  } finally {
    clearTimeout(stallTimer);
  }
}

/* ---------------- bundle verification ---------------- */

function readPlistValue(xml, key) {
  const re = new RegExp('<key>' + key + '</key>\\s*<string>([^<]*)</string>');
  const m = re.exec(String(xml || ''));
  return m ? m[1].trim() : null;
}

// A downloaded bundle is only installed when its Info.plist version
// is exactly the release version, the bundle id matches MacNotes,
// and the executable it names really exists and is executable.
async function verifyAppBundle(appPath, opts) {
  const { expectedVersion, expectedBundleId = EXPECTED_BUNDLE_ID, fsImpl = fsp } = opts || {};
  const plistPath = path.join(appPath, 'Contents', 'Info.plist');
  let xml;
  try {
    xml = await fsImpl.readFile(plistPath, 'utf8');
  } catch (e) {
    throw new UpdateError('bad-bundle',
      'The downloaded update does not look like a MacNotes app (no Contents/Info.plist), so nothing was installed.');
  }
  const version = readPlistValue(xml, 'CFBundleShortVersionString');
  const bundleId = readPlistValue(xml, 'CFBundleIdentifier');
  const executable = readPlistValue(xml, 'CFBundleExecutable');
  if (!version || compareVersions(version, expectedVersion) !== 0) {
    throw new UpdateError('version-mismatch',
      'The downloaded app reports version ' + (version || '(unknown)') +
      ' but the release is ' + expectedVersion + ', so nothing was installed.');
  }
  if (expectedBundleId && bundleId && bundleId !== expectedBundleId) {
    throw new UpdateError('bad-bundle',
      'The downloaded app has an unexpected bundle identifier (' + bundleId +
      '), so nothing was installed.');
  }
  if (!executable || executable.includes('/') || executable.includes('..')) {
    throw new UpdateError('bad-bundle',
      'The downloaded app does not name a valid executable, so nothing was installed.');
  }
  const exePath = path.join(appPath, 'Contents', 'MacOS', executable);
  try {
    await fsImpl.access(exePath, fs.constants.X_OK);
  } catch (e) {
    throw new UpdateError('bad-bundle',
      'The downloaded app is missing its executable (' + executable + '), so nothing was installed.');
  }
  return { version, bundleId, executable };
}

// Find the .app inside an extracted zip (top level, or one folder in).
async function findAppBundle(dir, fsImpl) {
  const f = fsImpl || fsp;
  const entries = await f.readdir(dir, { withFileTypes: true });
  const apps = entries.filter((e) => e.isDirectory() && /\.app$/i.test(e.name));
  const pick = apps.find((e) => e.name === 'MacNotes.app') || apps[0];
  if (pick) return path.join(dir, pick.name);
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const sub = await f.readdir(path.join(dir, entry.name), { withFileTypes: true })
      .catch(() => []);
    const subApps = sub.filter((e) => e.isDirectory() && /\.app$/i.test(e.name));
    const subPick = subApps.find((e) => e.name === 'MacNotes.app') || subApps[0];
    if (subPick) return path.join(dir, entry.name, subPick.name);
  }
  return null;
}

function defaultExecFile(cmd, args) {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, (err, stdout, stderr) => {
      if (err) {
        err.stderr = stderr;
        reject(err);
      } else resolve({ stdout, stderr });
    });
  });
}

async function unzipArchive(opts) {
  const { zipPath, destDir, execFileImpl = defaultExecFile, platform = process.platform } = opts || {};
  await fsp.mkdir(destDir, { recursive: true });
  try {
    if (platform === 'darwin') {
      // ditto preserves bundle structure, symlinks and permissions.
      await execFileImpl('/usr/bin/ditto', ['-x', '-k', zipPath, destDir]);
    } else {
      await execFileImpl('unzip', ['-q', '-o', zipPath, '-d', destDir]);
    }
  } catch (err) {
    throw new UpdateError('unzip-failed',
      'The downloaded update could not be unpacked, so nothing was installed.' +
      (err && err.message ? ' (' + err.message + ')' : ''));
  }
}

// Best-effort: a bundle created by this app normally carries no
// quarantine flag, but strip it when present so Gatekeeper does not
// block the relaunch of the unsigned build.
async function removeQuarantine(appPath, execFileImpl) {
  const run = execFileImpl || defaultExecFile;
  try {
    await run('/usr/bin/xattr', ['-dr', 'com.apple.quarantine', appPath]);
    return true;
  } catch (e) {
    return false; // attribute absent (the usual case) or xattr failed
  }
}

/* ---------------- swap with rollback ---------------- */

function timestampSuffix(now) {
  const d = now || new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()) + '-' +
    pad(d.getHours()) + pad(d.getMinutes()) + pad(d.getSeconds());
}

// Stage the new bundle next to the installed one (same volume, so
// the final renames are atomic), then rename old -> backup and
// staged -> installed. Any failure restores the old bundle.
async function stageAndSwap(opts) {
  const {
    currentAppPath,
    newAppPath,
    copyImpl = null,
    renameImpl = null,
    rmImpl = null,
    now = null,
  } = opts || {};
  const rename = renameImpl || ((a, b) => fsp.rename(a, b));
  const rm = rmImpl || ((p) => fsp.rm(p, { recursive: true, force: true }));
  const copy = copyImpl || ((src, dest) => fsp.cp(src, dest, { recursive: true }));
  const parent = path.dirname(currentAppPath);
  const suffix = timestampSuffix(now);
  const stagedPath = path.join(parent, '.MacNotes-update-' + suffix + '.app');
  const backupPath = path.join(parent, '.MacNotes-backup-' + suffix + '.app');

  await rm(stagedPath).catch(() => {});
  await rm(backupPath).catch(() => {});
  try {
    await copy(newAppPath, stagedPath);
  } catch (err) {
    await rm(stagedPath).catch(() => {});
    throw new UpdateError('install-failed',
      'The new version could not be copied next to the current app, so nothing changed.' +
      (err && err.message ? ' (' + err.message + ')' : ''));
  }
  let backedUp = false;
  try {
    await rename(currentAppPath, backupPath);
    backedUp = true;
    await rename(stagedPath, currentAppPath);
  } catch (err) {
    // Roll back: put the old bundle back exactly where it was.
    let restored = !backedUp;
    if (backedUp) {
      await rm(currentAppPath).catch(() => {});
      try {
        await rename(backupPath, currentAppPath);
        restored = true;
      } catch (e) { /* reported below */ }
    }
    await rm(stagedPath).catch(() => {});
    throw new UpdateError('install-failed',
      restored
        ? 'Installing the update failed part-way, so the previous version was restored unchanged.' +
          (err && err.message ? ' (' + err.message + ')' : '')
        : 'Installing the update failed and the previous version could not be put back automatically. ' +
          'It is preserved at ' + backupPath + ' — rename it back to MacNotes.app in Finder.');
  }
  return { installedPath: currentAppPath, backupPath };
}

/* ---------------- full update ---------------- */

// Download -> verify size/digest -> unpack -> verify bundle ->
// swap (with backup) -> verify installed bundle -> strip quarantine.
// The caller relaunches; the backup is removed by the new version
// on its first successful launch (cleanupPendingUpdate), so a build
// that crashes on launch never strands the owner without the old app.
async function performUpdate(opts) {
  const {
    check,
    token = null,
    currentAppPath,
    fetchImpl = globalThis.fetch,
    tmpRoot,
    onProgress = null,
    execFileImpl = defaultExecFile,
    platform = process.platform,
    copyImpl = null,
    fsImpl = fsp,
  } = opts || {};
  if (!check || check.status !== 'update-available') {
    throw new UpdateError('no-update', 'There is no newer version to install.');
  }
  if (!check.asset) {
    throw new UpdateError('no-asset',
      'MacNotes ' + check.latestVersion + ' is available, but that release has no ' +
      'downloadable macOS zip, so it cannot be installed from inside the app.');
  }
  const progress = (p) => { if (onProgress) onProgress(p); };
  const workDir = await fsImpl.mkdtemp(path.join(tmpRoot, 'macnotes-update-'));
  try {
    const zipPath = path.join(workDir, path.basename(check.asset.name || 'MacNotes-update.zip'));
    progress({ stage: 'downloading', received: 0, total: check.asset.size, percent: 0 });
    await downloadAsset({
      fetchImpl, asset: check.asset, token, destPath: zipPath,
      currentVersion: check.currentVersion, onProgress: progress, fsImpl,
    });
    progress({ stage: 'extracting', message: 'Unpacking the update…' });
    const extractDir = path.join(workDir, 'extracted');
    await unzipArchive({ zipPath, destDir: extractDir, execFileImpl, platform });
    const newAppPath = await findAppBundle(extractDir, fsImpl);
    if (!newAppPath) {
      throw new UpdateError('bad-bundle',
        'The downloaded update contains no MacNotes.app, so nothing was installed.');
    }
    progress({ stage: 'verifying', message: 'Verifying the new version…' });
    await verifyAppBundle(newAppPath, { expectedVersion: check.latestVersion, fsImpl });

    progress({ stage: 'installing', message: 'Installing MacNotes ' + check.latestVersion + '…' });
    const { installedPath, backupPath } = await stageAndSwap({
      currentAppPath, newAppPath, copyImpl,
    });
    try {
      await verifyAppBundle(installedPath, { expectedVersion: check.latestVersion, fsImpl });
    } catch (verifyErr) {
      // The swapped-in bundle does not verify: restore the backup.
      await fsImpl.rm(installedPath, { recursive: true, force: true }).catch(() => {});
      try {
        await fsImpl.rename(backupPath, installedPath);
      } catch (e) {
        throw new UpdateError('install-failed',
          'The installed update did not verify and the previous version could not be ' +
          'put back automatically. It is preserved at ' + backupPath +
          ' — rename it back to MacNotes.app in Finder.');
      }
      throw verifyErr;
    }
    if (platform === 'darwin') await removeQuarantine(installedPath, execFileImpl);
    progress({ stage: 'restarting', message: 'Update installed. Restarting MacNotes…' });
    return { version: check.latestVersion, installedPath, backupPath };
  } finally {
    await fsImpl.rm(workDir, { recursive: true, force: true }).catch(() => {});
  }
}

/* ---------------- token store ---------------- */

function validateTokenInput(token) {
  const trimmed = typeof token === 'string' ? token.trim() : '';
  if (!trimmed) throw new UpdateError('bad-token', 'Paste a GitHub token first.');
  if (/\s/.test(trimmed) || trimmed.length < 20 || trimmed.length > 512) {
    throw new UpdateError('bad-token',
      'That does not look like a GitHub token. Copy the whole token and paste it again.');
  }
  return trimmed;
}

// The token lives in its own file in userData — never in
// settings.json, never in library backups (storage.js excludes it),
// mode 0600, encrypted with the OS keychain via Electron safeStorage
// when available. state() exposes only whether a token exists.
function createTokenStore(opts) {
  const { dir, encrypt = null, decrypt = null } = opts || {};
  const file = path.join(dir, TOKEN_FILE);
  const store = {
    file,
    lastError: null,
    hasToken() {
      try { return fs.existsSync(file); } catch (e) { return false; }
    },
    state() {
      return { hasToken: store.hasToken() };
    },
    load() {
      store.lastError = null;
      let raw;
      try {
        raw = fs.readFileSync(file, 'utf8');
      } catch (e) {
        return null; // no token saved
      }
      try {
        const data = JSON.parse(raw);
        if (data.encrypted) {
          if (!decrypt) throw new Error('keychain decryption unavailable');
          return decrypt(Buffer.from(data.data, 'base64')) || null;
        }
        return typeof data.data === 'string' && data.data ? data.data : null;
      } catch (e) {
        store.lastError = e;
        return null;
      }
    },
    save(token) {
      const clean = validateTokenInput(token);
      fs.mkdirSync(dir, { recursive: true });
      let payload;
      const encrypted = encrypt ? encrypt(clean) : null;
      if (encrypted) {
        payload = { v: 1, encrypted: true, data: Buffer.from(encrypted).toString('base64') };
      } else {
        payload = { v: 1, encrypted: false, data: clean };
      }
      fs.writeFileSync(file, JSON.stringify(payload), { mode: 0o600 });
      try { fs.chmodSync(file, 0o600); } catch (e) { /* best effort */ }
      return store.state();
    },
    clear() {
      try { fs.rmSync(file, { force: true }); } catch (e) { /* already gone */ }
      return store.state();
    },
  };
  return store;
}

/* ---------------- pending-update cleanup ---------------- */

function writePending(dir, info) {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, PENDING_FILE), JSON.stringify(info), { mode: 0o600 });
}

function readPending(dir) {
  try {
    return JSON.parse(fs.readFileSync(path.join(dir, PENDING_FILE), 'utf8'));
  } catch (e) {
    return null;
  }
}

// Called on launch. When the running version is the one that was
// just installed, the update demonstrably works: delete the backup
// bundle and the marker. The backup path is only honoured when it
// matches the updater's own naming pattern next to the current app,
// so a tampered marker cannot delete arbitrary folders.
async function cleanupPendingUpdate(opts) {
  const { dir, currentVersion, currentAppPath, fsImpl = fsp } = opts || {};
  const pending = readPending(dir);
  if (!pending) return { cleaned: false, reason: 'no-pending' };
  if (compareVersions(currentVersion, pending.newVersion) !== 0) {
    return { cleaned: false, reason: 'version-mismatch', pending };
  }
  const backupPath = typeof pending.backupPath === 'string' ? pending.backupPath : '';
  const looksLikeBackup = /^\.MacNotes-backup-[\w-]+\.app$/.test(path.basename(backupPath));
  const siblingOfApp = currentAppPath &&
    path.dirname(path.resolve(backupPath)) === path.dirname(path.resolve(currentAppPath));
  if (looksLikeBackup && siblingOfApp) {
    await fsImpl.rm(backupPath, { recursive: true, force: true }).catch(() => {});
  }
  await fsImpl.rm(path.join(dir, PENDING_FILE), { force: true }).catch(() => {});
  return { cleaned: true, backupPath: looksLikeBackup && siblingOfApp ? backupPath : null };
}

/* ---------------- app bundle location ---------------- */

// .../MacNotes.app/Contents/MacOS/MacNotes -> .../MacNotes.app
function currentAppBundlePath(exePath) {
  if (typeof exePath !== 'string') return null;
  const m = /^(.*\.app)\/Contents\/MacOS\/[^/]+$/.exec(exePath);
  return m ? m[1] : null;
}

module.exports = {
  REPO,
  TOKEN_FILE,
  PENDING_FILE,
  EXPECTED_BUNDLE_ID,
  UpdateError,
  parseVersion,
  compareVersions,
  isNewerVersion,
  notesSnippet,
  selectAsset,
  interpretRelease,
  classifyHttpError,
  githubHeaders,
  fetchFollowingRedirects,
  checkForUpdates,
  downloadAsset,
  readPlistValue,
  verifyAppBundle,
  findAppBundle,
  unzipArchive,
  removeQuarantine,
  stageAndSwap,
  performUpdate,
  validateTokenInput,
  createTokenStore,
  writePending,
  readPending,
  cleanupPendingUpdate,
  currentAppBundlePath,
};
