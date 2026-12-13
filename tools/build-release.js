#!/usr/bin/env node
/* MacNotes release builder — light + delta updates.
 *
 * Usage:
 *   node tools/build-release.js [--prev-bundle <MacNotes.app>]
 *                               [--prev-version <x.y.z>]
 *                               [--skip-build]
 *
 * Produces in dist/:
 *   MacNotes-<v>-arm64-mac.zip          full app (music bundled,
 *                                       for fresh installs)
 *   MacNotes-<v>-arm64-mac-light.zip    app without renderer/music
 *                                       (in-app updater fallback;
 *                                       soundtrack stays in cache)
 *   MacNotes-music-pack-v<N>.zip        the soundtrack alone,
 *                                       downloaded once on light
 *                                       installs (hash-verified)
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
const MusicPack = require('../main/music-pack.js');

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
  // Full build (music bundled) -> dist/
  run('npx', ['electron-builder', '--mac', '--arm64', '--publish=never']);
  // Light build (no renderer/music) -> dist-light/, same config
  // otherwise. Generated config so package.json stays the source
  // of truth for everything else.
  const lightConfig = JSON.parse(JSON.stringify(pkg.build));
  lightConfig.files = [...pkg.build.files, '!renderer/music/**'];
  lightConfig.directories = { output: 'dist-light' };
  lightConfig.artifactName = 'MacNotes-${version}-${arch}-mac-light.${ext}';
  const lightConfigPath = path.join(repo, '.electron-builder-light.json');
  fs.writeFileSync(lightConfigPath, JSON.stringify(lightConfig, null, 2));
  try {
    run('npx', ['electron-builder', '--mac', '--arm64', '--publish=never',
      '--config', '.electron-builder-light.json']);
  } finally {
    fs.rmSync(lightConfigPath, { force: true });
  }
  const lightZip = path.join(repo, 'dist-light',
    'MacNotes-' + version + '-arm64-mac-light.zip');
  fs.copyFileSync(lightZip, path.join(dist, path.basename(lightZip)));
}

function verifyBundles(fullApp, lightApp) {
  const fullMusic = path.join(fullApp, 'Contents', 'Resources', 'app', 'renderer', 'music');
  const lightMusic = path.join(lightApp, 'Contents', 'Resources', 'app', 'renderer', 'music');
  for (const t of MusicPack.TRACKS) {
    if (!fs.existsSync(path.join(fullMusic, t.file))) {
      throw new Error('full bundle is missing music track ' + t.file);
    }
    if (fs.existsSync(path.join(lightMusic, t.file))) {
      throw new Error('light bundle still contains music track ' + t.file);
    }
  }
  console.log('verified: full bundle has all ' + MusicPack.TRACKS.length +
    ' tracks, light bundle has none');
}

function buildMusicPack() {
  const out = path.join(dist, MusicPack.MUSIC_PACK_ASSET);
  fs.rmSync(out, { force: true });
  // Stored (no compression): .opus is already compressed.
  run('zip', ['-0', '-q', '-X', '-r', out, 'music'],
    { cwd: path.join(repo, 'renderer') });
  return out;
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
      if (p.startsWith(Updater.MUSIC_BUNDLE_PREFIX)) entry.pack = 'music';
      return entry;
    });
  const manifest = {
    format: Updater.MANIFEST_FORMAT,
    version,
    generatedAt: new Date().toISOString(),
    files: entries,
  };
  const out = path.join(dist, 'MacNotes-' + version + '-manifest.json');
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
    'MacNotes-' + version + '-delta-from-' + prevVersion + '.zip');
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
  const fullApp = path.join(dist, 'mac-arm64', 'MacNotes.app');
  const lightApp = path.join(repo, 'dist-light', 'mac-arm64', 'MacNotes.app');
  if (fs.existsSync(lightApp)) verifyBundles(fullApp, lightApp);
  const musicPack = buildMusicPack();
  const { manifest, out: manifestPath } = await buildManifest(fullApp);
  const delta = await buildDelta(fullApp, manifest);
  const fullZip = path.join(dist, 'MacNotes-' + version + '-arm64-mac.zip');
  const lightZip = path.join(dist, 'MacNotes-' + version + '-arm64-mac-light.zip');
  console.log('\nrelease assets for v' + version + ':');
  for (const f of [fullZip, lightZip, musicPack, manifestPath, delta && delta.out]) {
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
