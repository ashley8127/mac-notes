#!/usr/bin/env node
/* CozyInk release builder — app zip + delta updates.
 *
 * Usage:
 *   node tools/build-release.js [--prev-bundle <MacNotes.app>]
 *                               [--prev-version <x.y.z>]
 *                               [--skip-build]
 *
 * Produces in dist/:
 *   CozyInk-<v>-arm64-mac.zip           macOS app
 *   CozyInk-<v>-win-x64.exe             Windows NSIS installer
 *   MacNotes-<v>-arm64-mac.zip          legacy-named copy so the
 *                                       pre-rename (<=1.3.2) updater
 *                                       finds its fallback zip
 *   CozyInk-<v>-manifest.json / -delta-from-<prev>.zip
 *   MacNotes-<v>-manifest.json / -delta-... legacy copies (the old
 *                                       updater only looks for those
 *                                       exact names)
 *   (no bundled music:
 *                                       the player downloads the
 *                                       owner's pasted links)
 *   MacNotes-<v>-manifest.json          every bundle file + sha256
 *   MacNotes-<v>-delta-from-<prev>.zip  only files whose hash
 *                                       changed since <prev>
 *                                       (needs --prev-bundle)
 *
 * The bundle is built with asar disabled (package.json build.asar)
 * so delta updates can replace individual files in place; the
 * manifest/diff logic is shared with the updater
 * (main/updater.js hashBundleFiles/diffManifest).
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const Updater = require('../main/updater.js');

const repo = path.join(__dirname, '..');
const pkg = JSON.parse(fs.readFileSync(path.join(repo, 'package.json'), 'utf8'));
const version = pkg.version;
const dist = path.join(repo, 'dist');

const args = process.argv.slice(2);
function argValue(name) {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : null;
}
const prevBundle = argValue('--prev-bundle');
const prevVersion = argValue('--prev-version');
const skipBuild = args.includes('--skip-build');

function run(cmd, cmdArgs, opts) {
  console.log('+', cmd, cmdArgs.join(' '));
  execFileSync(cmd, cmdArgs, { cwd: repo, stdio: 'inherit', ...opts });
}
function mb(bytes) { return (bytes / (1024 * 1024)).toFixed(1) + ' MB'; }
function sizeOf(file) { return fs.statSync(file).size; }

async function buildBundles() {
  if (skipBuild) return;
  // Bundled yt-dlp (Contents/Resources/bin/yt-dlp via
  // extraResources): fetched pinned + SHA-256-verified, cached
  // in gitignored build-resources/ after the first download.
  run('node', ['tools/fetch-ytdlp.js', '--platform', 'all']);
  run('npx', ['electron-builder', '--mac', '--arm64', '--publish=never']);
  // Windows: electron-builder only packs win-unpacked here (its NSIS
  // target needs Wine on Linux); the installer itself is built with
  // the Linux makensis from tools/cozyink-installer.nsi.
  run('npx', ['electron-builder', '--win', '--x64', '--publish=never',
    '-c.win.target=dir']);
  // package.json keeps win.signAndEditExecutable=false because
  // electron-builder's exe editor (rcedit) needs Wine on Linux, which
  // left the stock Electron icon/version strings in CozyInk.exe (the
  // NSIS shortcuts use CozyInk.exe icon 0). Embed build/icon.ico +
  // version strings with the pure-JS resedit instead, before makensis
  // packs win-unpacked into the installer.
  run('node', ['tools/embed-win-icon.js',
    path.join(dist, 'win-unpacked', 'CozyInk.exe')]);
  run('makensis', ['-DVERSION=' + version,
    '-DAPPDIR=' + path.join(dist, 'win-unpacked'),
    '-DOUTFILE=' + path.join(dist, 'CozyInk-' + version + '-win-x64.exe'),
    path.join(repo, 'tools', 'cozyink-installer.nsi')]);
}

async function buildManifest(fullApp) {
  const files = await Updater.hashBundleFiles(fullApp);
  const entries = [...files.entries()].sort(([a], [b]) => a < b ? -1 : 1)
    .map(([p, f]) => {
      const entry = { path: p };
      if (f.type === 'symlink') {
        entry.type = 'symlink';
        entry.target = f.target;
      } else {
        entry.type = 'file';
        entry.size = f.size;
        entry.sha256 = f.sha256;
        entry.mode = f.mode;
      }
      return entry;
    });
  const manifest = {
    format: Updater.MANIFEST_FORMAT,
    version,
    generatedAt: new Date().toISOString(),
    files: entries,
  };
  const out = path.join(dist, 'CozyInk-' + version + '-manifest.json');
  fs.writeFileSync(out, JSON.stringify(manifest, null, 1) + '\n');
  return { manifest, out };
}

// Previous bundles (<= 0.7.3) keep app code inside app.asar. Expand
// its entries to the plain-file layout (Contents/Resources/app/…)
// using the hashes recorded in the asar header, so the delta diff
// compares file contents, not container formats. The 0.7.3 updater
// itself cannot apply a delta — it takes the light zip once — but
// the delta asset documents/measures exactly which files changed.
// (0.7.4 shipped the delta engine unwired, so 0.7.4 -> 0.7.5 also
// takes the light zip once; from 0.7.5 on the in-app updater
// applies deltas directly, with the light zip as fallback.)
function expandAsarEntries(asarPath, into) {
  const fd = fs.openSync(asarPath, 'r');
  try {
    const head = Buffer.alloc(16);
    fs.readSync(fd, head, 0, 16, 0);
    const headerPickleSize = head.readUInt32LE(4);
    const headerBuf = Buffer.alloc(headerPickleSize);
    fs.readSync(fd, headerBuf, 0, headerPickleSize, 8);
    const jsonLen = headerBuf.readUInt32LE(4);
    const header = JSON.parse(headerBuf.subarray(8, 8 + jsonLen).toString('utf8'));
    (function walk(node, prefix) {
      for (const [name, entry] of Object.entries(node.files || {})) {
        const rel = prefix ? prefix + '/' + name : name;
        if (entry.files) { walk(entry, rel); continue; }
        if (entry.unpacked) continue; // lived in app.asar.unpacked
        into.set('Contents/Resources/app/' + rel, {
          type: 'file', size: entry.size,
          sha256: entry.integrity && entry.integrity.hash,
          mode: entry.executable ? 0o755 : 0o644,
        });
      }
    })(header, '');
  } finally {
    fs.closeSync(fd);
  }
}

async function hashPreviousBundle(bundlePath) {
  const files = await Updater.hashBundleFiles(bundlePath);
  const asar = path.join(bundlePath, 'Contents', 'Resources', 'app.asar');
  if (fs.existsSync(asar) &&
      !fs.existsSync(path.join(bundlePath, 'Contents', 'Resources', 'app'))) {
    for (const p of [...files.keys()]) {
      if (p === 'Contents/Resources/app.asar' ||
          p.startsWith('Contents/Resources/app.asar.unpacked/')) files.delete(p);
    }
    expandAsarEntries(asar, files);
  }
  return files;
}

async function buildDelta(fullApp, manifest) {
  if (!prevBundle || !prevVersion) {
    console.log('no --prev-bundle/--prev-version: skipping delta zip');
    return null;
  }
  const prevFiles = await hashPreviousBundle(path.resolve(prevBundle));
  const diff = Updater.diffManifest(prevFiles,
    Updater.parseManifest(JSON.stringify(manifest), version));
  console.log('delta from ' + prevVersion + ': ' + diff.changed.length +
    ' changed/added files (' + mb(diff.changedBytes) + ' uncompressed), ' +
    diff.deleted.length + ' deleted, ' + diff.unchanged + ' unchanged');
  for (const f of diff.changed) console.log('  changed:', f.path);
  for (const p of diff.deleted) console.log('  deleted:', p);
  const out = path.join(dist,
    'CozyInk-' + version + '-delta-from-' + prevVersion + '.zip');
  fs.rmSync(out, { force: true });
  const filePaths = diff.changed.filter((f) => f.type === 'file').map((f) => f.path);
  if (filePaths.length) {
    // --symlinks keeps any symlink entries as links, not copies.
    run('zip', ['-9', '-q', '-X', '--symlinks', out, ...filePaths], { cwd: fullApp });
  } else {
    run('zip', ['-q', '-X', out, '-j', '/dev/null']);
  }
  return { out, diff };
}

async function main() {
  fs.mkdirSync(dist, { recursive: true });
  await buildBundles();
  // mac.executableName stays MacNotes for delta/relaunch continuity,
  // which also names the bundle folder MacNotes.app. Rename the
  // folder to CozyInk.app for fresh downloads and re-zip (bundle-
  // relative manifest/delta paths are unaffected).
  const builtApp = path.join(dist, 'mac-arm64', 'MacNotes.app');
  const fullApp = path.join(dist, 'mac-arm64', 'CozyInk.app');
  if (fs.existsSync(builtApp)) {
    fs.rmSync(fullApp, { recursive: true, force: true });
    fs.renameSync(builtApp, fullApp);
    const zipOut = path.join(dist, 'CozyInk-' + version + '-arm64-mac.zip');
    fs.rmSync(zipOut, { force: true });
    run('zip', ['-r', '-q', '-y', '-X', zipOut, 'CozyInk.app'],
      { cwd: path.join(dist, 'mac-arm64') });
  }
  const { manifest, out: manifestPath } = await buildManifest(fullApp);
  const delta = await buildDelta(fullApp, manifest);
  const fullZip = path.join(dist, 'CozyInk-' + version + '-arm64-mac.zip');
  const winExe = path.join(dist, 'CozyInk-' + version + '-win-x64.exe');
  // Legacy-named copies for the pre-rename updater (<= 1.3.2),
  // which only recognises MacNotes-<v>-manifest/delta names and
  // scores MacNotes-*.zip highest as its fallback.
  const legacy = [];
  const legacyCopy = (src, name) => {
    if (!src || !fs.existsSync(src)) return;
    const dest = path.join(dist, name);
    fs.copyFileSync(src, dest); legacy.push(dest);
  };
  legacyCopy(fullZip, 'MacNotes-' + version + '-arm64-mac.zip');
  legacyCopy(manifestPath, 'MacNotes-' + version + '-manifest.json');
  if (delta) legacyCopy(delta.out, 'MacNotes-' + version + '-delta-from-' + prevVersion + '.zip');
  console.log('\nrelease assets for v' + version + ':');
  for (const f of [fullZip, winExe, manifestPath, delta && delta.out, ...legacy]) {
    if (f && fs.existsSync(f)) {
      console.log('  ' + path.basename(f) + '  ' + sizeOf(f) + ' bytes (' + mb(sizeOf(f)) + ')');
    }
  }
  if (delta) {
    console.log('  delta update download: manifest + delta = ' +
      mb(sizeOf(manifestPath) + sizeOf(delta.out)) +
      ' vs full zip ' + mb(sizeOf(fullZip)));
  }
}

main().catch((err) => { console.error(err); process.exit(1); });
