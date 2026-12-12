// MacNotes — focus-music pack (main process).
//
// The soundtrack (~227 MB of .opus) is NOT part of code updates:
//   * the full zip still bundles it (renderer/music/*.opus),
//   * the light zip and delta updates leave it out,
//   * the player resolves each track from the userData cache
//     (<userData>/music/) first, then the bundled copy.
// On a light install the pack is downloaded once from the GitHub
// release asset (MacNotes-music-pack-v<N>.zip), verified file by
// file against the hashes below, and extracted into the cache;
// after that playback is fully offline. When an update swaps a
// bundle that still contains the music for a light one, the tracks
// are copied into the cache first (migrateFromBundle) so existing
// users never re-download them.
//
// Bump MUSIC_PACK_VERSION (and the hashes) whenever a track file
// changes; the release tooling publishes the matching asset name.
'use strict';

const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');
const crypto = require('crypto');
const { pathToFileURL } = require('url');

const MUSIC_PACK_VERSION = 1;
const MUSIC_PACK_ASSET = 'MacNotes-music-pack-v' + MUSIC_PACK_VERSION + '.zip';
const CACHE_DIR_NAME = 'music';

// The soundtrack manifest: file name (as in renderer/music/ and in
// the pack zip under music/), exact size and SHA-256. Keep in sync
// with renderer/music.js BUNDLED_TRACKS (harness cross-checks).
const TRACKS = [
  { file: 'fountain-of-belleau-disc1.opus', size: 41708606,
    sha256: '8a6630db96bb5bb8dd5162c630390eba0bcf5a3f7c39b9f68c9af66fd3f3d667' },
  { file: 'where-roads-disc1-nordic-spring.opus', size: 24362917,
    sha256: '99a6a51d286d02ea578d12a32d8f5cfb5d364288946e6482ea803effb6668223' },
  { file: 'snezhnaya-disc4-shifting-shadows.opus', size: 18379152,
    sha256: '3f5be4da3ed34a72686de09dbd506c4ff6eb838f56b506b5d1316d29cff89dc1' },
  { file: 'cantus-aeternus-disc3-balemoon.opus', size: 5307578,
    sha256: 'bbaa0c51fb4a3770f781347359f81a6433029a450aeefbfaf6eac9156b21def2' },
  { file: 'inazuma-disc3-battles.opus', size: 11171270,
    sha256: '523693e7a9e7f6b5b32285d14df0d4826fae9eb555d2f515623781cec329a08d' },
  { file: 'undertale-piano-rain.opus', size: 44802745,
    sha256: '197893b8f1904402ca63bed361fac82b106f9a3cce0a3ec7bb60535907f4ee56' },
  { file: 'chinese-remix-cortis.opus', size: 49074637,
    sha256: '47a3e53d3135d8c1ff2ae53606b3205a57eb54e271783e872d454455fc439ad0' },
  { file: 'calm-genshin-ost.opus', size: 43196333,
    sha256: '27b6a588d335da56951ddcf59b2ddd2feda6df5a5c039906197200342b70df58' },
];
const TOTAL_BYTES = TRACKS.reduce((n, t) => n + t.size, 0);

function cacheDir(userDataDir) {
  return path.join(userDataDir, CACHE_DIR_NAME);
}

// Where the bundled tracks live for a given app location. Packaged
// (asar disabled since 0.7.4 so delta updates can replace files):
//   <MacNotes.app>/Contents/Resources/app/renderer/music
// Pre-0.7.4 bundles keep them inside app.asar; Electron's fs reads
// through .asar paths, so the same relative layout works there too.
// In dev, appRoot is the repo root.
function bundledMusicDirs(appRoot, appBundlePath) {
  const dirs = [];
  if (appBundlePath) {
    dirs.push(path.join(appBundlePath, 'Contents', 'Resources', 'app', 'renderer', 'music'));
    dirs.push(path.join(appBundlePath, 'Contents', 'Resources', 'app.asar', 'renderer', 'music'));
  }
  if (appRoot) dirs.push(path.join(appRoot, 'renderer', 'music'));
  return dirs;
}

function fileSize(file) {
  try {
    const st = fs.statSync(file);
    return st.isFile() ? st.size : null;
  } catch (e) {
    return null;
  }
}

// A track counts as present when a file of the exact expected size
// exists; full hash verification happens when the pack is installed
// or migrated (hashing 227 MB on every launch would be wasteful).
function trackState(userDataDir, appRoot, appBundlePath) {
  const cache = cacheDir(userDataDir);
  const bundledDirs = bundledMusicDirs(appRoot, appBundlePath);
  return TRACKS.map((t) => {
    const cachedPath = path.join(cache, t.file);
    if (fileSize(cachedPath) === t.size) {
      return { file: t.file, source: 'cache', url: pathToFileURL(cachedPath).href };
    }
    for (const dir of bundledDirs) {
      const p = path.join(dir, t.file);
      if (fileSize(p) === t.size) {
        // Bundled copy: the renderer plays it via its relative
        // music/<file> URL, so no file URL is needed here.
        return { file: t.file, source: 'bundled', url: null };
      }
    }
    return { file: t.file, source: 'missing', url: null };
  });
}

function packState(userDataDir, appRoot, appBundlePath) {
  const tracks = trackState(userDataDir, appRoot, appBundlePath);
  const missing = tracks.filter((t) => t.source === 'missing');
  return {
    packVersion: MUSIC_PACK_VERSION,
    totalBytes: TOTAL_BYTES,
    ready: missing.length === 0,
    missing: missing.map((t) => t.file),
    missingBytes: TRACKS.filter((t) => missing.some((m) => m.file === t.file))
      .reduce((n, t) => n + t.size, 0),
    tracks,
  };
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

async function verifyTrackFile(file, track) {
  const st = await fsp.stat(file).catch(() => null);
  if (!st || !st.isFile() || st.size !== track.size) return false;
  return (await sha256File(file)) === track.sha256;
}

// Copy one verified track into the cache atomically (temp + rename),
// so a crash mid-copy never leaves a half track that looks present.
async function installTrack(srcPath, userDataDir, track) {
  const cache = cacheDir(userDataDir);
  await fsp.mkdir(cache, { recursive: true });
  const dest = path.join(cache, track.file);
  if (fileSize(dest) === track.size) return 'already-cached';
  const tmp = dest + '.tmp-' + process.pid;
  await fsp.copyFile(srcPath, tmp);
  if (!(await verifyTrackFile(tmp, track))) {
    await fsp.rm(tmp, { force: true }).catch(() => {});
    throw new Error('Music track ' + track.file + ' did not verify after copying.');
  }
  await fsp.rename(tmp, dest);
  return 'installed';
}

// Copy any missing tracks from a bundle (current app, or the
// pre-update backup bundle) into the cache. Best-effort per track:
// returns what happened instead of throwing, so an update is never
// blocked by music migration — the pack download is the fallback.
async function migrateFromBundle(userDataDir, appBundlePath, appRoot) {
  const result = { copied: [], alreadyCached: [], missing: [], errors: [] };
  const dirs = bundledMusicDirs(appRoot, appBundlePath);
  for (const track of TRACKS) {
    if (fileSize(path.join(cacheDir(userDataDir), track.file)) === track.size) {
      result.alreadyCached.push(track.file);
      continue;
    }
    const src = dirs.map((d) => path.join(d, track.file))
      .find((p) => fileSize(p) === track.size);
    if (!src) {
      result.missing.push(track.file);
      continue;
    }
    try {
      await installTrack(src, userDataDir, track);
      result.copied.push(track.file);
    } catch (err) {
      result.errors.push(track.file + ': ' + (err.message || String(err)));
    }
  }
  return result;
}

// Install an extracted music pack (the zip contains music/*.opus;
// a flat layout is also accepted). Every track is hash-verified
// before it lands in the cache; a bad pack changes nothing that
// was already cached.
async function installExtractedPack(extractDir, userDataDir, onProgress) {
  const candidates = [path.join(extractDir, 'music'), extractDir];
  const installed = [];
  for (const track of TRACKS) {
    if (fileSize(path.join(cacheDir(userDataDir), track.file)) === track.size) {
      installed.push(track.file);
      continue;
    }
    const src = candidates.map((d) => path.join(d, track.file))
      .find((p) => fileSize(p) === track.size);
    if (!src || !(await verifyTrackFile(src, track))) {
      throw new Error('The downloaded music pack is missing or has a corrupt ' +
        track.file + ', so it was not installed. Try downloading again.');
    }
    await installTrack(src, userDataDir, track);
    installed.push(track.file);
    if (onProgress) {
      onProgress({ stage: 'installing-music', file: track.file,
        done: installed.length, total: TRACKS.length });
    }
  }
  return { installed };
}

// Pick the music-pack asset from a release's assets (exact pack
// version preferred, then any music-pack zip).
function selectMusicPackAsset(assets) {
  if (!Array.isArray(assets)) return null;
  const packs = assets.filter((a) => a && typeof a.name === 'string' &&
    /music-pack/i.test(a.name) && /\.zip$/i.test(a.name) &&
    typeof a.size === 'number' && a.size > 0 &&
    /^https:\/\//.test(a.url || a.browser_download_url || ''));
  if (!packs.length) return null;
  const exact = packs.find((a) => a.name === MUSIC_PACK_ASSET);
  const best = exact || packs.slice().sort((a, b) => b.size - a.size)[0];
  return {
    id: best.id || null,
    name: best.name,
    size: best.size,
    url: best.url || best.browser_download_url,
    digest: typeof best.digest === 'string' ? best.digest : null,
  };
}

module.exports = {
  MUSIC_PACK_VERSION,
  MUSIC_PACK_ASSET,
  CACHE_DIR_NAME,
  TRACKS,
  TOTAL_BYTES,
  cacheDir,
  bundledMusicDirs,
  trackState,
  packState,
  sha256File,
  verifyTrackFile,
  installTrack,
  migrateFromBundle,
  installExtractedPack,
  selectMusicPackAsset,
};
