/* MacNotes scheduled backups with version rotation (main process).
   Versions are full-library zips (main/storage.js exportLibraryZip)
   named macnotes-backup-<yyyymmdd>-<hhmmss>[-pre-restore].zip in the
   backup folder (settings.backupFolder, or <userData>/backups).
   The old daily name macnotes-backup-<yyyy-mm-dd>.zip is still
   recognised so pre-existing backups list/restore/rotate too.
   Rotation keeps the newest `backupKeepRecent` versions (default 24,
   i.e. a day of hourly backups) plus the newest version of each of
   the next `backupKeepDaily` calendar days (default 7). Only files
   matching our own naming pattern are ever pruned or deleted, and
   the newest version is never pruned. */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const Store = require('./storage.js');

const NAME_RE = /^macnotes-backup-(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})(-pre-restore)?(?:-(\d+))?\.zip$/;
const LEGACY_RE = /^macnotes-backup-(\d{4})-(\d{2})-(\d{2})\.zip$/;
/* Local machine state / secrets: never restored over the live copies,
   matching exportLibraryZip's exclusions. */
const PRESERVE = new Set(['updater-token.json', 'updater-pending.json', 'ai-config.json', 'music-user']);

function pad(n) { return String(n).padStart(2, '0'); }

function stamp(d) {
  return d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()) +
    '-' + pad(d.getHours()) + pad(d.getMinutes()) + pad(d.getSeconds());
}

function parseBackupName(name) {
  let m = NAME_RE.exec(name);
  if (m) {
    const at = new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]);
    return { createdAt: at, kind: m[7] ? 'pre-restore' : 'auto', day: m[1]+'-'+m[2]+'-'+m[3] };
  }
  m = LEGACY_RE.exec(name);
  if (m) return { createdAt: new Date(+m[1], +m[2] - 1, +m[3]), kind: 'legacy', day: m[1]+'-'+m[2]+'-'+m[3] };
  return null;
}

function backupDir(baseDir, settings) {
  const s = settings || Store.getSettings(baseDir);
  return s.backupFolder ? path.resolve(s.backupFolder) : path.join(baseDir, 'backups');
}

function listBackups(baseDir) {
  const folder = backupDir(baseDir);
  const versions = [];
  if (fs.existsSync(folder)) {
    for (const name of fs.readdirSync(folder)) {
      const parsed = parseBackupName(name);
      if (!parsed) continue; // not ours: never list/prune/delete it
      const file = path.join(folder, name);
      let stat;
      try { stat = fs.statSync(file); } catch { continue; }
      if (!stat.isFile()) continue;
      versions.push({
        name, bytes: stat.size, kind: parsed.kind, day: parsed.day,
        createdAt: parsed.createdAt.toISOString(),
      });
    }
  }
  versions.sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.name.localeCompare(a.name));
  return {
    folder,
    versions,
    count: versions.length,
    totalBytes: versions.reduce((s, v) => s + v.bytes, 0),
  };
}

/* Which versions rotation would remove. Pure, so the harness can check
   the policy without touching disk. versions: newest-first list. */
function prunePlan(versions, keepRecent, keepDaily) {
  const recent = Math.max(1, Math.trunc(keepRecent) || 24);
  const daily = Math.max(0, Math.trunc(keepDaily) || 0);
  const keep = new Set(versions.slice(0, recent).map((v) => v.name));
  const keptDays = new Set();
  for (const v of versions.slice(recent)) {
    const day = v.day || v.createdAt.slice(0, 10);
    if (keptDays.has(day)) continue; // an older same-day version: prune
    if (keptDays.size >= daily) continue; // beyond the daily window: prune
    keptDays.add(day);
    keep.add(v.name); // newest version of that day survives
  }
  return versions.filter((v) => !keep.has(v.name)).map((v) => v.name);
}

function pruneBackups(baseDir) {
  const settings = Store.getSettings(baseDir);
  const { folder, versions } = listBackups(baseDir);
  const doomed = prunePlan(versions, settings.backupKeepRecent, settings.backupKeepDaily);
  let freedBytes = 0;
  for (const name of doomed) {
    if (!parseBackupName(name)) continue;
    const file = path.join(folder, name);
    try {
      freedBytes += fs.statSync(file).size;
      fs.rmSync(file, { force: true });
    } catch { /* already gone */ }
  }
  return { pruned: doomed, freedBytes, remaining: listBackups(baseDir) };
}

function uniqueName(folder, base) {
  let name = base + '.zip';
  for (let i = 2; fs.existsSync(path.join(folder, name)); i++) name = base + '-' + i + '.zip';
  return name;
}

function createBackup(baseDir, opts) {
  opts = opts || {};
  const now = opts.now instanceof Date ? opts.now : new Date(opts.now || Date.now());
  const folder = backupDir(baseDir);
  fs.mkdirSync(folder, { recursive: true });
  const base = 'macnotes-backup-' + stamp(now) + (opts.kind === 'pre-restore' ? '-pre-restore' : '');
  const name = uniqueName(folder, base);
  const result = Store.exportLibraryZip(baseDir, path.join(folder, name));
  const pruned = opts.prune === false ? { pruned: [], freedBytes: 0 } : pruneBackups(baseDir);
  return {
    name, path: result.path, bytes: result.bytes,
    createdAt: now.toISOString(), kind: opts.kind || 'auto',
    pruned: pruned.pruned, freedBytes: pruned.freedBytes,
  };
}

/* Due when auto-backup is on and the newest version is at least the
   configured interval old (or there is none yet). */
function isDue(baseDir, now) {
  const settings = Store.getSettings(baseDir);
  if (!settings.autoBackup) return false;
  const when = (now instanceof Date ? now : new Date(now || Date.now())).getTime();
  const { versions } = listBackups(baseDir);
  if (!versions.length) return true;
  const newest = Date.parse(versions[0].createdAt);
  return when - newest >= settings.backupIntervalHours * 60 * 60 * 1000;
}

function requireVersion(baseDir, name) {
  if (typeof name !== 'string' || path.basename(name) !== name || !parseBackupName(name)) {
    throw new Error('Invalid backup version: ' + name);
  }
  const file = path.join(backupDir(baseDir), name);
  if (!fs.existsSync(file)) throw new Error('Backup version not found: ' + name);
  return file;
}

function deleteBackup(baseDir, name) {
  const file = requireVersion(baseDir, name);
  const { versions } = listBackups(baseDir);
  if (versions.length && versions[0].name === name) {
    throw new Error('That is your newest backup — make a newer one before deleting it');
  }
  fs.rmSync(file, { force: true });
  return { ok: true, remaining: listBackups(baseDir) };
}

function unzip(args, what) {
  try {
    return execFileSync('unzip', args, { stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (err) {
    if (err.code === 'ENOENT') throw new Error('Couldn’t find the unzip command on this machine — can’t ' + what);
    const detail = err.stderr ? String(err.stderr).trim() : err.message;
    throw new Error('Backup ' + what + ' failed: ' + detail);
  }
}

/* Restore a version over the live library. Safety order:
   1. validate the zip's entry list (no absolute/traversal paths),
   2. extract into a staging folder and sanity-check its shape,
   3. take a pre-restore safety backup of the current library,
   4. swap staging into place, preserving the backups folder itself
      and the local secret files (token / AI key). */
function restoreBackup(baseDir, name) {
  const file = requireVersion(baseDir, name);
  const entries = unzip(['-Z1', file], 'restore')
    .toString('utf8').split('\n').map((s) => s.trim()).filter(Boolean);
  for (const entry of entries) {
    if (path.isAbsolute(entry) || entry.split('/').includes('..')) {
      throw new Error('Backup contains an unsafe path (' + entry + ') — refusing to restore');
    }
  }
  const staging = path.join(baseDir, '.restore-staging-' + process.pid);
  fs.rmSync(staging, { recursive: true, force: true });
  fs.mkdirSync(staging, { recursive: true });
  try {
    unzip(['-q', '-o', file, '-d', staging], 'restore');
    const looksLikeLibrary = fs.existsSync(path.join(staging, 'bookcases')) ||
      fs.existsSync(path.join(staging, 'settings.json'));
    if (!looksLikeLibrary) {
      throw new Error('That zip does not look like a MacNotes library backup');
    }
    const safety = createBackup(baseDir, { kind: 'pre-restore', prune: false });

    // Top-level names that must survive the swap: the backups folder
    // (when it lives inside the library), secrets, and staging itself.
    const preserve = new Set(PRESERVE);
    preserve.add(path.basename(staging));
    const folder = backupDir(baseDir);
    const relFolder = path.relative(path.resolve(baseDir), folder);
    if (relFolder && !relFolder.startsWith('..') && !path.isAbsolute(relFolder)) {
      preserve.add(relFolder.split(path.sep)[0]);
    }
    for (const entry of fs.readdirSync(baseDir)) {
      if (preserve.has(entry) || entry.startsWith('.update-backup-')) continue;
      fs.rmSync(path.join(baseDir, entry), { recursive: true, force: true });
    }
    for (const entry of fs.readdirSync(staging)) {
      if (preserve.has(entry)) continue; // never overwrite secrets/backups
      fs.renameSync(path.join(staging, entry), path.join(baseDir, entry));
    }
    return { ok: true, restored: name, safetyBackup: safety.name };
  } finally {
    fs.rmSync(staging, { recursive: true, force: true });
  }
}

module.exports = {
  backupDir, listBackups, createBackup, pruneBackups, prunePlan,
  deleteBackup, restoreBackup, isDue, parseBackupName,
};
