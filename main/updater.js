// CozyInk — in-app updater (main process).
//
// The app is unsigned, so Squirrel/electron-updater cannot be used.
// Instead: check the GitHub Releases API for ashley8127/mac-notes,
// download the release .zip asset, verify it, swap the .app bundle
// (keeping a backup until the new version has launched once), strip
// the quarantine flag and relaunch. Every failure before the swap
// leaves the installed app untouched; a failure during/after the
// swap restores the backup.
//
// The repository is public (owner order, 0.6.0): update checks and
// downloads are unauthenticated — no GitHub token is needed, asked
// for, or sent. The legacy token store below is kept only so an old
// saved token file stays excluded from library backups; main.js no
// longer passes any token to the check/download paths.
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

async function sha256File(file) {
  const hash = crypto.createHash('sha256');
  await new Promise((resolve, reject) => {
    const stream = fs.createReadStream(file);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', resolve);
    stream.on('error', reject);
  });
  return hash.digest('hex');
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

/* User-facing version: one number after the dot (1.1), even when the
   internal semver carries a folded-fix patch (1.1.1). */
function displayVersion(v) {
  return typeof v === 'string' ? v.replace(/^(\d+\.\d+)\.\d+.*$/, '$1') : v;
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

// Pick the downloadable macOS zip from a release's assets. A
// release carries the app zip plus a delta zip and manifest;
// delta zips (and the music-pack zip older releases shipped)
// never qualify as the app zip. Older releases also carried a
// "light" zip, which is still preferred when present.
function isAppZipName(name) {
  const n = String(name || '').toLowerCase();
  return /\.zip$/i.test(n) && !/\.blockmap$/i.test(n) &&
    !n.includes('music-pack') && !n.includes('delta');
}
function selectAsset(assets, opts) {
  const { version, arch, platform = process.platform } = opts || {};
  if (!Array.isArray(assets)) return null;
  if (platform === 'win32') {
    const exes = assets.filter((a) => a && typeof a.name === 'string' &&
      /\.exe$/i.test(a.name) && !/yt-dlp/i.test(a.name) &&
      typeof a.size === 'number' && a.size > 0 &&
      /^https:\/\//.test(a.url || a.browser_download_url || ''));
    if (!exes.length) return null;
    const scoreW = (a) => {
      const n = a.name.toLowerCase(); let s = 0;
      if (n.startsWith('cozyink')) s += 8;
      if (version && n.includes(String(version).toLowerCase())) s += 4;
      if (n.includes('win')) s += 2;
      if (arch && n.includes(String(arch).toLowerCase())) s += 2;
      return s;
    };
    const bestW = exes.slice().sort((a,b)=>scoreW(b)-scoreW(a))[0];
    return { id: bestW.id||null, name: bestW.name, size: bestW.size,
      url: bestW.url||bestW.browser_download_url,
      digest: typeof bestW.digest==='string'?bestW.digest:null, light:false, windows:true };
  }
  const zips = assets.filter((a) => a && typeof a.name === 'string' &&
    isAppZipName(a.name) && !/-win-/i.test(a.name) &&
    typeof a.size === 'number' && a.size > 0 &&
    /^https:\/\//.test(a.url || a.browser_download_url || ''));
  if (zips.length === 0) return null;
  const score = (a) => {
    const name = a.name.toLowerCase();
    let s = 0;
    if (arch && name.includes(String(arch).toLowerCase())) s += 8;
    if (version && name.includes(String(version).toLowerCase())) s += 4;
    if (name.startsWith('cozyink')) s += 4;
    if (name.startsWith('macnotes')) s += 2;
    if (name.includes('mac')) s += 1;
    // Legacy light zip (older releases) beats the full zip.
    if (name.includes('light')) s += 32;
    // A zip for the other arch must not beat a generic one, light
    // or not.
    if (arch === 'arm64' && (name.includes('x64') || name.includes('intel'))) s -= 64;
    if (arch === 'x64' && name.includes('arm64')) s -= 64;
    return s;
  };
  const best = zips.slice().sort((a, b) => score(b) - score(a))[0];
  return {
    id: best.id || null,
    name: best.name,
    size: best.size,
    url: best.url || best.browser_download_url,
    digest: typeof best.digest === 'string' ? best.digest : null,
    light: best.name.toLowerCase().includes('light'),
  };
}

// Delta assets for updating FROM a specific installed version:
// CozyInk-<new>-manifest.json (every bundle file + sha256) and
// CozyInk-<new>-delta-from-<current>.zip (only files that changed
// since that version). Both must exist for a delta update.
function selectDeltaAssets(assets, opts) {
  const { version, currentVersion } = opts || {};
  if (!Array.isArray(assets) || !version || !currentVersion) return null;
  const usable = (a) => a && typeof a.name === 'string' &&
    typeof a.size === 'number' && a.size > 0 &&
    /^https:\/\//.test(a.url || a.browser_download_url || '');
  const manifest = assets.find((a) => usable(a) &&
    a.name.toLowerCase() === ('cozyink-' + version + '-manifest.json').toLowerCase()) ||
    assets.find((a) => usable(a) &&
    a.name.toLowerCase() === ('macnotes-' + version + '-manifest.json').toLowerCase());
  const delta = assets.find((a) => usable(a) &&
    a.name.toLowerCase() ===
      ('cozyink-' + version + '-delta-from-' + currentVersion + '.zip').toLowerCase()) ||
    assets.find((a) => usable(a) &&
    a.name.toLowerCase() ===
      ('macnotes-' + version + '-delta-from-' + currentVersion + '.zip').toLowerCase());
  if (!manifest || !delta) return null;
  const shape = (a) => ({
    id: a.id || null, name: a.name, size: a.size,
    url: a.url || a.browser_download_url,
    digest: typeof a.digest === 'string' ? a.digest : null,
  });
  return { manifest: shape(manifest), delta: shape(delta) };
}

function interpretRelease(release, currentVersion, arch, platform) {
  if (!release || typeof release !== 'object') {
    throw new UpdateError('bad-release', 'GitHub returned an unreadable release. Try again later.');
  }
  const parsed = parseVersion(release.tag_name || '');
  if (!parsed) {
    throw new UpdateError('bad-release',
      'The latest release tag (“' + String(release.tag_name || '?') +
      '”) is not a version CozyInk can compare.');
  }
  const latestVersion = parsed.normalized;
  const base = {
    currentVersion,
    latestVersion,
    releaseName: typeof release.name === 'string' && release.name ? release.name : 'CozyInk ' + displayVersion(latestVersion),
    notes: notesSnippet(release.body),
    publishedAt: release.published_at || null,
    checkedAt: new Date().toISOString(),
  };
  if (!isNewerVersion(latestVersion, currentVersion)) {
    return { ...base, status: 'up-to-date', asset: null, delta: null };
  }
  return {
    ...base,
    status: 'update-available',
    asset: selectAsset(release.assets, { version: latestVersion, arch, platform }),
    delta: platform === 'win32' ? null :
      selectDeltaAssets(release.assets, { version: latestVersion, currentVersion }),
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
    'User-Agent': 'CozyInk/' + (currentVersion || 'unknown') + ' updater',
  };
  if (token) headers.Authorization = 'Bearer ' + token;
  return headers;
}

// Turn an HTTP failure into a message the owner can act on. The repo
// is public, so checks are unauthenticated and no token is involved.
function classifyHttpError(status, headers, hasToken) {
  if (status === 404) {
    return new UpdateError('not-found',
      'GitHub could not find the CozyInk releases (404). ' +
      'Check your internet connection and try again later.');
  }
  if (status === 401) {
    return new UpdateError('unauthorized',
      'GitHub refused the update check (401). Try again later.');
  }
  if (status === 403 || status === 429) {
    const remaining = headerValue(headers, 'x-ratelimit-remaining');
    if (String(remaining) === '0' || status === 429) {
      return new UpdateError('rate-limited',
        'GitHub is rate-limiting update checks right now. Wait a few minutes and try again.');
    }
    return new UpdateError('forbidden',
      'GitHub refused the update check (403). Wait a few minutes and try again.');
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
    platform = process.platform,
    repo = REPO,
    timeoutMs = 15000,
  } = opts || {};
  if (typeof fetchImpl !== 'function') {
    throw new UpdateError('network', 'This build of CozyInk cannot make network requests.');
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
    return interpretRelease(release, currentVersion, arch, platform);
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
// is exactly the release version, the bundle id matches CozyInk,
// and the executable it names really exists and is executable.
async function verifyAppBundle(appPath, opts) {
  const { expectedVersion, expectedBundleId = EXPECTED_BUNDLE_ID, fsImpl = fsp } = opts || {};
  const plistPath = path.join(appPath, 'Contents', 'Info.plist');
  let xml;
  try {
    xml = await fsImpl.readFile(plistPath, 'utf8');
  } catch (e) {
    throw new UpdateError('bad-bundle',
      'The downloaded update does not look like a CozyInk app (no Contents/Info.plist), so nothing was installed.');
  }
  const version = readPlistValue(xml, 'CFBundleShortVersionString');
  const bundleId = readPlistValue(xml, 'CFBundleIdentifier');
  const executable = readPlistValue(xml, 'CFBundleExecutable');
  if (!version || compareVersions(version, expectedVersion) !== 0) {
    throw new UpdateError('version-mismatch',
      'The downloaded app reports version ' + displayVersion(version || '(unknown)') +
      ' but the release is ' + displayVersion(expectedVersion) + ', so nothing was installed.');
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
  const pick = apps.find((e) => e.name === 'CozyInk.app') || apps.find((e) => e.name === 'MacNotes.app') || apps[0];
  if (pick) return path.join(dir, pick.name);
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const sub = await f.readdir(path.join(dir, entry.name), { withFileTypes: true })
      .catch(() => []);
    const subApps = sub.filter((e) => e.isDirectory() && /\.app$/i.test(e.name));
    const subPick = subApps.find((e) => e.name === 'CozyInk.app') || subApps.find((e) => e.name === 'MacNotes.app') || subApps[0];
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
          'It is preserved at ' + backupPath + ' — rename it back to CozyInk.app in Finder.');
  }
  return { installedPath: currentAppPath, backupPath };
}

/* ---------------- delta updates (per-file, hash-verified) ----------------
   Each release publishes CozyInk-<version>-manifest.json listing
   every file in CozyInk.app (path, size, sha256, mode; symlinks
   with their target) plus
   CozyInk-<version>-delta-from-<previous>.zip holding only the
   files whose hash changed since that previous release.
   The updater downloads the manifest, hashes the installed bundle,
   diffs, and — when the delta zip covers every differing file —
   downloads just that zip, verifies each file against the
   manifest, backs up the files it is about to touch, writes the
   new files (temp + rename), deletes removed files, and
   re-verifies. Any failure rolls back from the backup and the
   caller falls back to the zip swap. User-downloaded music lives
   in userData, outside the bundle, so updates never touch it. */

const MANIFEST_FORMAT = 1;

function isSafeBundlePath(p) {
  return typeof p === 'string' && p.length > 0 && p.length < 1024 &&
    !path.isAbsolute(p) && !p.includes('\\') && !p.includes('\0') &&
    p.split('/').every((seg) => seg && seg !== '.' && seg !== '..');
}

// Parse + validate a manifest. Anything malformed is rejected
// wholesale — a delta is only ever applied from a manifest whose
// every entry is a safe bundle-relative path with a real hash.
function parseManifest(raw, expectedVersion) {
  let data = raw;
  if (typeof raw === 'string' || Buffer.isBuffer(raw)) {
    try { data = JSON.parse(String(raw)); } catch (e) {
      throw new UpdateError('bad-manifest', 'The update manifest is unreadable, so the delta update was skipped.');
    }
  }
  if (!data || typeof data !== 'object' || data.format !== MANIFEST_FORMAT ||
      !Array.isArray(data.files) || data.files.length === 0) {
    throw new UpdateError('bad-manifest', 'The update manifest is not in a format CozyInk understands, so the delta update was skipped.');
  }
  if (expectedVersion && compareVersions(data.version, expectedVersion) !== 0) {
    throw new UpdateError('bad-manifest',
      'The update manifest is for version ' + displayVersion(data.version || '(unknown)') +
      ' but the release is ' + displayVersion(expectedVersion) + ', so the delta update was skipped.');
  }
  const seen = new Set();
  const files = data.files.map((f) => {
    if (!f || !isSafeBundlePath(f.path) || seen.has(f.path)) {
      throw new UpdateError('bad-manifest', 'The update manifest contains an unsafe or duplicate path, so the delta update was skipped.');
    }
    seen.add(f.path);
    if (f.type === 'symlink') {
      if (typeof f.target !== 'string' || !f.target || f.target.includes('\0')) {
        throw new UpdateError('bad-manifest', 'The update manifest contains a bad symlink, so the delta update was skipped.');
      }
      return { path: f.path, type: 'symlink', target: f.target, pack: f.pack || null };
    }
    if (typeof f.size !== 'number' || f.size < 0 ||
        typeof f.sha256 !== 'string' || !/^[0-9a-f]{64}$/i.test(f.sha256)) {
      throw new UpdateError('bad-manifest', 'The update manifest contains a file without a valid size/hash, so the delta update was skipped.');
    }
    return {
      path: f.path, type: 'file', size: f.size,
      sha256: f.sha256.toLowerCase(),
      mode: typeof f.mode === 'number' ? f.mode & 0o777 : 0o644,
      pack: f.pack || null,
    };
  });
  return { format: MANIFEST_FORMAT, version: data.version, files };
}

// Walk a bundle and hash every file (symlinks recorded, not
// followed). Returns a Map path -> {type,size,sha256,mode,target}.
async function hashBundleFiles(rootDir, opts) {
  const { onProgress = null, fsImpl = fsp } = opts || {};
  const out = new Map();
  async function walk(dir, rel) {
    const entries = await fsImpl.readdir(dir, { withFileTypes: true });
    for (const entry of entries) {
      const relPath = rel ? rel + '/' + entry.name : entry.name;
      const abs = path.join(dir, entry.name);
      if (entry.isSymbolicLink()) {
        out.set(relPath, { type: 'symlink', target: await fsImpl.readlink(abs) });
      } else if (entry.isDirectory()) {
        await walk(abs, relPath);
      } else if (entry.isFile()) {
        const st = await fsImpl.stat(abs);
        out.set(relPath, {
          type: 'file', size: st.size, mode: st.mode & 0o777,
          sha256: await sha256File(abs),
        });
        if (onProgress && out.size % 200 === 0) {
          onProgress({ stage: 'checking-files', message: 'Checking installed files… (' + out.size + ')' });
        }
      }
    }
  }
  await walk(rootDir, '');
  return out;
}

// Diff the installed bundle (hashBundleFiles map) against the new
// manifest. A stray .DS_Store never takes part: it must not fail
// or be deleted by an update. (Files the old bundled soundtrack
// left in the bundle are ordinary deletions now.)
function diffManifest(currentFiles, manifest) {
  const changed = [];   // in manifest, differs on disk (or missing)
  const deleted = [];   // on disk, no longer in manifest
  let unchanged = 0;
  const wanted = new Map();
  for (const f of manifest.files) {
    wanted.set(f.path, f);
    const cur = currentFiles.get(f.path);
    const same = cur && cur.type === f.type &&
      (f.type === 'symlink'
        ? cur.target === f.target
        : cur.size === f.size && cur.sha256 === f.sha256);
    if (same) unchanged++;
    else changed.push(f);
  }
  for (const p of currentFiles.keys()) {
    if (wanted.has(p)) continue;
    if (path.basename(p) === '.DS_Store') continue;
    deleted.push(p);
  }
  return {
    changed, deleted, unchanged,
    changedBytes: changed.reduce((n, f) => n + (f.size || 0), 0),
  };
}


// Restore a bundle from a delta backup dir (the marker written by
// applyDelta lists files the delta added; everything else in the
// backup mirrors its bundle-relative path).
async function rollbackDelta(opts) {
  const { currentAppPath, backupDir, fsImpl = fsp } = opts || {};
  let marker = { addedPaths: [] };
  try {
    marker = JSON.parse(await fsImpl.readFile(
      path.join(backupDir, '.macnotes-delta-backup.json'), 'utf8'));
  } catch (e) { /* no marker: restore what is there */ }
  const added = new Set(Array.isArray(marker.addedPaths) ? marker.addedPaths : []);
  for (const rel of added) {
    if (isSafeBundlePath(rel)) {
      await fsImpl.rm(path.join(currentAppPath, rel), { force: true }).catch(() => {});
    }
  }
  async function walk(dir, rel) {
    const entries = await fsImpl.readdir(dir, { withFileTypes: true }).catch(() => []);
    for (const entry of entries) {
      const relPath = rel ? rel + '/' + entry.name : entry.name;
      if (relPath === '.macnotes-delta-backup.json') continue;
      const backupPath = path.join(dir, entry.name);
      if (entry.isDirectory()) { await walk(backupPath, relPath); continue; }
      if (!isSafeBundlePath(relPath) || added.has(relPath)) continue;
      const abs = path.join(currentAppPath, relPath);
      await fsImpl.mkdir(path.dirname(abs), { recursive: true }).catch(() => {});
      await fsImpl.rm(abs, { force: true }).catch(() => {});
      if (entry.isSymbolicLink()) {
        await fsImpl.symlink(await fsImpl.readlink(backupPath), abs).catch(() => {});
      } else if (entry.isFile()) {
        await fsImpl.copyFile(backupPath, abs).catch(() => {});
        const st = await fsImpl.stat(backupPath).catch(() => null);
        if (st) await fsImpl.chmod(abs, st.mode & 0o777).catch(() => {});
      }
    }
  }
  await walk(backupDir, '');
}

// Apply a verified delta: deltaDir holds the extracted delta zip
// (bundle-relative paths). Every changed file must be present in
// deltaDir with the manifest hash BEFORE anything is touched;
// then originals are backed up to backupDir, new files written
// via temp+rename, removed files deleted, and the result
// re-verified. On any failure the backup is restored.
async function applyDelta(opts) {
  const {
    currentAppPath, manifest, diff, deltaDir, backupDir,
    onProgress = null, fsImpl = fsp,
  } = opts || {};
  const progress = (p) => { if (onProgress) onProgress(p); };

  // 1. Verify the delta payload covers the whole diff.
  for (const f of diff.changed) {
    if (f.type === 'symlink') continue; // recreated from the manifest
    const src = path.join(deltaDir, f.path);
    const st = await fsImpl.stat(src).catch(() => null);
    if (!st || !st.isFile() || st.size !== f.size ||
        (await sha256File(src)) !== f.sha256) {
      throw new UpdateError('delta-incomplete',
        'The delta package does not contain a verified copy of ' + f.path +
        ', so CozyInk will use the regular update package instead.');
    }
  }

  // 2. Back up everything about to change or disappear.
  await fsImpl.rm(backupDir, { recursive: true, force: true }).catch(() => {});
  await fsImpl.mkdir(backupDir, { recursive: true });
  const touched = [];
  for (const f of diff.changed) touched.push(f.path);
  for (const p of diff.deleted) touched.push(p);
  for (const rel of touched) {
    const abs = path.join(currentAppPath, rel);
    const lst = await fsImpl.lstat(abs).catch(() => null);
    if (!lst) continue;
    const backupPath = path.join(backupDir, rel);
    await fsImpl.mkdir(path.dirname(backupPath), { recursive: true });
    if (lst.isSymbolicLink()) {
      await fsImpl.symlink(await fsImpl.readlink(abs), backupPath);
    } else if (lst.isFile()) {
      await fsImpl.copyFile(abs, backupPath);
      await fsImpl.chmod(backupPath, lst.mode & 0o777).catch(() => {});
    }
  }
  // Record which touched paths did not exist before, so rollback
  // can remove files the delta added.
  const addedPaths = [];
  for (const f of diff.changed) {
    const lst = await fsImpl.lstat(path.join(currentAppPath, f.path)).catch(() => null);
    if (!lst) addedPaths.push(f.path);
  }
  await fsImpl.writeFile(path.join(backupDir, '.macnotes-delta-backup.json'),
    JSON.stringify({ addedPaths, deleted: diff.deleted }));

  const rollback = () => rollbackDelta({ currentAppPath, backupDir, fsImpl });

  // 3. Write new files, delete removed ones, re-verify.
  try {
    let done = 0;
    for (const f of diff.changed) {
      const abs = path.join(currentAppPath, f.path);
      await fsImpl.mkdir(path.dirname(abs), { recursive: true });
      if (f.type === 'symlink') {
        await fsImpl.rm(abs, { force: true });
        await fsImpl.symlink(f.target, abs);
      } else {
        const tmp = abs + '.macnotes-tmp-' + process.pid;
        await fsImpl.copyFile(path.join(deltaDir, f.path), tmp);
        await fsImpl.chmod(tmp, f.mode || 0o644).catch(() => {});
        await fsImpl.rename(tmp, abs);
      }
      done++;
      if (done % 25 === 0 || done === diff.changed.length) {
        progress({ stage: 'installing', message: 'Updating changed files… ' + done + '/' + diff.changed.length });
      }
    }
    for (const rel of diff.deleted) {
      await fsImpl.rm(path.join(currentAppPath, rel), { force: true });
    }
    progress({ stage: 'verifying', message: 'Verifying the updated files…' });
    for (const f of diff.changed) {
      const abs = path.join(currentAppPath, f.path);
      if (f.type === 'symlink') {
        if ((await fsImpl.readlink(abs).catch(() => null)) !== f.target) {
          throw new Error('symlink ' + f.path + ' did not verify');
        }
      } else {
        const st = await fsImpl.stat(abs).catch(() => null);
        if (!st || st.size !== f.size || (await sha256File(abs)) !== f.sha256) {
          throw new Error('file ' + f.path + ' did not verify after updating');
        }
      }
    }
    for (const rel of diff.deleted) {
      if (await fsImpl.lstat(path.join(currentAppPath, rel)).catch(() => null)) {
        throw new Error('removed file ' + rel + ' is still present');
      }
    }
  } catch (err) {
    await rollback();
    throw new UpdateError('delta-failed',
      'The delta update failed part-way (' + (err.message || String(err)) +
      '), so the previous files were restored and CozyInk will use the regular update package instead.');
  }
  return {
    changedFiles: diff.changed.length,
    deletedFiles: diff.deleted.length,
    unchangedFiles: diff.unchanged,
    changedBytes: diff.changedBytes,
    backupDir,
  };
}

// Full delta attempt: download manifest -> hash installed bundle ->
// diff -> download delta zip -> verify + apply. Throws UpdateError
// (delta-incomplete / bad-manifest / delta-failed / network …) for
// every failure; the caller then falls back to the zip swap, so a
// failed delta never leaves the app half-updated.
async function performDeltaUpdate(opts) {
  const {
    check, token = null, currentAppPath, userDataDir,
    fetchImpl = globalThis.fetch, tmpRoot, onProgress = null,
    execFileImpl = defaultExecFile, platform = process.platform,
    fsImpl = fsp,
  } = opts || {};
  if (!check || check.status !== 'update-available' || !check.delta) {
    throw new UpdateError('no-delta', 'This release has no delta package for the installed version.');
  }
  const progress = (p) => { if (onProgress) onProgress(p); };
  const workDir = await fsImpl.mkdtemp(path.join(tmpRoot, 'macnotes-delta-'));
  try {
    progress({ stage: 'checking-files', message: 'Checking which files changed…' });
    const manifestPath = path.join(workDir, 'manifest.json');
    await downloadAsset({
      fetchImpl, asset: check.delta.manifest, token, destPath: manifestPath,
      currentVersion: check.currentVersion, fsImpl,
    });
    const manifest = parseManifest(await fsImpl.readFile(manifestPath, 'utf8'), check.latestVersion);
    const currentFiles = await hashBundleFiles(currentAppPath, { onProgress: progress, fsImpl });
    const diff = diffManifest(currentFiles, manifest);
    if (diff.changed.length === 0 && diff.deleted.length === 0) {
      throw new UpdateError('delta-incomplete',
        'The installed files already match the new manifest, so CozyInk will use the regular update package instead.');
    }
    // A delta bigger than the light zip is pointless (e.g. an
    // Electron upgrade changed the whole framework).
    if (check.asset && check.delta.delta.size >= check.asset.size) {
      throw new UpdateError('delta-incomplete',
        'The delta package is not smaller than the regular update package, so CozyInk will use that instead.');
    }
    progress({ stage: 'downloading', received: 0, total: check.delta.delta.size, percent: 0 });
    const zipPath = path.join(workDir, path.basename(check.delta.delta.name));
    await downloadAsset({
      fetchImpl, asset: check.delta.delta, token, destPath: zipPath,
      currentVersion: check.currentVersion, onProgress: progress, fsImpl,
    });
    progress({ stage: 'extracting', message: 'Unpacking the changed files…' });
    const extractDir = path.join(workDir, 'extracted');
    await unzipArchive({ zipPath, destDir: extractDir, execFileImpl, platform });
    progress({ stage: 'installing', message: 'Installing CozyInk ' + displayVersion(check.latestVersion) + ' (changed files only)…' });
    const backupDir = path.join(userDataDir,
      '.update-backup-' + timestampSuffix() + '-' + check.latestVersion);
    const result = await applyDelta({
      currentAppPath, manifest, diff, deltaDir: extractDir, backupDir,
      onProgress: progress, fsImpl,
    });
    try {
      await verifyAppBundle(currentAppPath, { expectedVersion: check.latestVersion, fsImpl });
    } catch (verifyErr) {
      await rollbackDelta({ currentAppPath, backupDir, fsImpl });
      throw new UpdateError('delta-failed',
        'The delta-updated app did not verify (' + (verifyErr.message || String(verifyErr)) +
        '), so the previous files were restored and CozyInk will use the regular update package instead.');
    }
    if (platform === 'darwin') await removeQuarantine(currentAppPath, execFileImpl);
    progress({ stage: 'restarting', message: 'Update installed. Restarting CozyInk…' });
    return { version: check.latestVersion, installedPath: currentAppPath, delta: true, ...result };
  } finally {
    await fsImpl.rm(workDir, { recursive: true, force: true }).catch(() => {});
  }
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
    userDataDir = null,
  } = opts || {};
  if (!check || check.status !== 'update-available') {
    throw new UpdateError('no-update', 'There is no newer version to install.');
  }
  if (!check.asset) {
    throw new UpdateError('no-asset',
      'CozyInk ' + displayVersion(check.latestVersion) + ' is available, but that release has no ' +
      'downloadable macOS zip, so it cannot be installed from inside the app.');
  }
  const progress = (p) => { if (onProgress) onProgress(p); };
  const workDir = await fsImpl.mkdtemp(path.join(tmpRoot, 'macnotes-update-'));
  try {
    const zipPath = path.join(workDir, path.basename(check.asset.name || 'CozyInk-update.zip'));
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
        'The downloaded update contains no CozyInk.app, so nothing was installed.');
    }
    progress({ stage: 'verifying', message: 'Verifying the new version…' });
    await verifyAppBundle(newAppPath, { expectedVersion: check.latestVersion, fsImpl });

    // Downloaded user music lives in userData, outside the bundle,
    // so the swap never touches it.
    progress({ stage: 'installing', message: 'Installing CozyInk ' + displayVersion(check.latestVersion) + '…' });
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
          ' — rename it back to CozyInk.app in Finder.');
      }
      throw verifyErr;
    }
    if (platform === 'darwin') await removeQuarantine(installedPath, execFileImpl);
    progress({ stage: 'restarting', message: 'Update installed. Restarting CozyInk…' });
    return { version: check.latestVersion, installedPath, backupPath };
  } finally {
    await fsImpl.rm(workDir, { recursive: true, force: true }).catch(() => {});
  }
}


/* ---------------- Windows update ----------------
   NSIS one-click per-user installer: download the .exe (size +
   GitHub digest verified, progress reported), then hand off to it
   silently; it replaces the install in place (same appId) and
   relaunches. User data lives in %APPDATA%\mac-notes, outside the
   install dir, and deleteAppDataOnUninstall is off, so the library
   survives. Full installer each time (no delta on Windows yet). */
async function performWindowsUpdate(opts) {
  const { check, token = null, fetchImpl = globalThis.fetch, tmpRoot,
    onProgress = null, fsImpl = fsp, spawnImpl = null } = opts || {};
  if (!check || check.status !== 'update-available') {
    throw new UpdateError('no-update', 'There is no newer version to install.');
  }
  if (!check.asset || !/\.exe$/i.test(check.asset.name || '')) {
    throw new UpdateError('no-asset',
      'CozyInk ' + displayVersion(check.latestVersion) + ' is available, but that release has no ' +
      'downloadable Windows installer, so it cannot be installed from inside the app.');
  }
  const progress = (p) => { if (onProgress) onProgress(p); };
  const workDir = await fsImpl.mkdtemp(path.join(tmpRoot, 'cozyink-update-'));
  const exePath = path.join(workDir, path.basename(check.asset.name));
  progress({ stage: 'downloading', received: 0, total: check.asset.size, percent: 0 });
  await downloadAsset({ fetchImpl, asset: check.asset, token, destPath: exePath,
    currentVersion: check.currentVersion, onProgress: progress, fsImpl });
  progress({ stage: 'installing', message: 'Installing CozyInk ' + displayVersion(check.latestVersion) + '…' });
  const spawn = spawnImpl || require('child_process').spawn;
  const child = spawn(exePath, ['/S', '--updated', '--force-run'],
    { detached: true, stdio: 'ignore', windowsHide: false });
  await new Promise((resolve, reject) => {
    let settled = false;
    const ok = () => { if (!settled) { settled = true; resolve(); } };
    if (child && typeof child.once === 'function') {
      child.once('spawn', ok);
      child.once('error', (err) => {
        if (!settled) { settled = true;
          reject(new UpdateError('install-failed',
            'The Windows installer could not start (' + err.message +
            '), so nothing was installed. Download the installer from GitHub Releases instead.')); }
      });
      setTimeout(ok, 1500); // spawn event unsupported in mocks/old Node
    } else ok();
  });
  if (child && typeof child.unref === 'function') child.unref();
  progress({ stage: 'restarting', message: 'Update installed. Restarting CozyInk…' });
  return { version: check.latestVersion, installerPath: exePath, windows: true };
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
  const looksLikeBackup = /^\.(?:MacNotes|CozyInk)-backup-[\w-]+\.app$/.test(path.basename(backupPath));
  const siblingOfApp = currentAppPath &&
    path.dirname(path.resolve(backupPath)) === path.dirname(path.resolve(currentAppPath));
  if (looksLikeBackup && siblingOfApp) {
    await fsImpl.rm(backupPath, { recursive: true, force: true }).catch(() => {});
  }
  // Delta updates back up touched files under userData instead of
  // a whole backup bundle; same deal, deleted once the new
  // version has launched. Only our own naming pattern inside the
  // userData dir is honoured.
  const deltaBackupDir = typeof pending.deltaBackupDir === 'string' ? pending.deltaBackupDir : '';
  const deltaLooksOurs = /^\.update-backup-[\w.-]+$/.test(path.basename(deltaBackupDir)) &&
    path.dirname(path.resolve(deltaBackupDir)) === path.resolve(dir);
  if (deltaLooksOurs) {
    await fsImpl.rm(deltaBackupDir, { recursive: true, force: true }).catch(() => {});
  }
  await fsImpl.rm(path.join(dir, PENDING_FILE), { force: true }).catch(() => {});
  return {
    cleaned: true,
    backupPath: looksLikeBackup && siblingOfApp ? backupPath : null,
    deltaBackupDir: deltaLooksOurs ? deltaBackupDir : null,
  };
}

/* ---------------- app bundle location ---------------- */

// .../CozyInk.app/Contents/MacOS/CozyInk -> .../CozyInk.app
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
  displayVersion,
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
  performWindowsUpdate,
  MANIFEST_FORMAT,
  isSafeBundlePath,
  selectDeltaAssets,
  parseManifest,
  hashBundleFiles,
  diffManifest,
  applyDelta,
  rollbackDelta,
  performDeltaUpdate,
  validateTokenInput,
  createTokenStore,
  writePending,
  readPending,
  cleanupPendingUpdate,
  currentAppBundlePath,
};
