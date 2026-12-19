#!/usr/bin/env node
/* Fetch the pinned standalone yt-dlp (macOS + Windows) for bundling.
 *
 * MacNotes 0.9 bundles yt-dlp (Contents/Resources/bin/yt-dlp via
 * electron-builder extraResources) so pasting a YouTube link into
 * Focus music downloads audio-only for offline play, with nothing
 * for the owner to install. The binary itself is never committed:
 * this script downloads it at build time into the gitignored
 * build-resources/bin/yt-dlp and verifies it against the pinned
 * SHA-256 below (taken from the release's SHA2-256SUMS asset).
 * Re-running is cheap: an existing file with the right hash is
 * kept as-is. To bump yt-dlp, update VERSION + SHA256 together
 * from the new release's SHA2-256SUMS.
 *
 * Usage: node tools/fetch-ytdlp.js [--force]
 */
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const VERSION = '2026.12.12';
// Pinned from the release SHA2-256SUMS asset.
const TARGETS = {
  mac: { asset: 'yt-dlp_macos',
    sha256: '1f5896e8d8f6a29c97ce1b9831923284cbe852d086a52b9d7286065e5bbed619',
    dest: path.join(__dirname, '..', 'build-resources', 'bin-mac', 'yt-dlp') },
  win: { asset: 'yt-dlp.exe',
    sha256: '4ecf269cf8d492df9a1e5c8b52658a2b531bb18cb7739045229707fa3d8c76b6',
    dest: path.join(__dirname, '..', 'build-resources', 'bin-win', 'yt-dlp.exe') },
};

function sha256File(file) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const input = fs.createReadStream(file);
    input.on('error', reject);
    input.on('data', (chunk) => hash.update(chunk));
    input.on('end', () => resolve(hash.digest('hex')));
  });
}

async function fetchOne(target, force) {
  const { asset: ASSET, sha256: SHA256, dest } = target;
  const URL = 'https://github.com/yt-dlp/yt-dlp/releases/download/' + VERSION + '/' + ASSET;
  const destDir = path.dirname(dest);
  if (!force && fs.existsSync(dest) && (await sha256File(dest)) === SHA256) {
    fs.chmodSync(dest, 0o755);
    console.log('yt-dlp ' + VERSION + ' already fetched and verified: ' +
      path.relative(path.join(__dirname, '..'), dest));
    return;
  }
  console.log('fetching yt-dlp ' + VERSION + ' (' + ASSET + ') from GitHub releases…');
  const res = await fetch(URL, { redirect: 'follow' });
  if (!res.ok || !res.body) {
    throw new Error('yt-dlp download answered HTTP ' + res.status + ' for ' + URL);
  }
  fs.mkdirSync(destDir, { recursive: true });
  const tmp = dest + '.tmp-' + process.pid;
  const hash = crypto.createHash('sha256');
  let bytes = 0;
  const out = fs.createWriteStream(tmp);
  try {
    for await (const chunk of res.body) {
      hash.update(chunk);
      bytes += chunk.length;
      if (!out.write(chunk)) await new Promise((r) => out.once('drain', r));
    }
    await new Promise((resolve, reject) => {
      out.end((err) => (err ? reject(err) : resolve()));
    });
  } catch (err) {
    out.destroy();
    fs.rmSync(tmp, { force: true });
    throw err;
  }
  const got = hash.digest('hex');
  if (got !== SHA256) {
    fs.rmSync(tmp, { force: true });
    throw new Error('yt-dlp SHA-256 mismatch: expected ' + SHA256 +
      ', got ' + got + ' — refusing to bundle it.');
  }
  fs.chmodSync(tmp, 0o755);
  fs.renameSync(tmp, dest);
  console.log('yt-dlp ' + VERSION + ' verified (' + bytes + ' bytes, sha256 ' +
    SHA256.slice(0, 12) + '…) -> ' +
    path.relative(path.join(__dirname, '..'), dest));
}

async function main() {
  const force = process.argv.includes('--force');
  const i = process.argv.indexOf('--platform');
  const which = i >= 0 ? process.argv[i + 1] : 'all';
  const names = which === 'all' ? Object.keys(TARGETS) : [which];
  for (const name of names) {
    if (!TARGETS[name]) throw new Error('unknown --platform ' + name + ' (mac|win|all)');
    await fetchOne(TARGETS[name], force);
  }
}

if (require.main === module) {
  main().catch((err) => { console.error(err.message || err); process.exit(1); });
}

module.exports = { VERSION, TARGETS };
