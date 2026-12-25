// CozyInk — user music links (main process).
//
// The player no longer ships a bundled soundtrack or a music pack.
// Discord-bot style: the owner types a song name (searched on
// YouTube via yt-dlp ytsearch) or pastes a link, and the audio
// streams straight away — yt-dlp resolves the direct bestaudio
// URL (-g) and the renderer plays it, nothing is downloaded.
// Downloading for offline play is still offered: the audio is
// saved once into <userData>/music-user/ and plays from that
// local file after that. Removing a track in the player deletes
// its downloaded file.
//
// YouTube: audio-only is downloaded with the yt-dlp bundled in
// the app (Contents/Resources/bin/yt-dlp, fetched pinned +
// hash-verified at build time by tools/fetch-ytdlp.js; a dev
// checkout uses build-resources/bin/yt-dlp, then a system yt-dlp).
// Direct links are fetched as-is and must answer with audio bytes.
'use strict';

const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');
const { spawn } = require('child_process');
const { pathToFileURL } = require('url');
const crypto = require('crypto');

const DIR_NAME = 'music-user';
// The old bundled soundtrack cache (<userData>/music). The packaged
// playlist is gone, so its files are removed on launch — exactly
// these names, nothing else in that folder is touched.
const OLD_PACK_DIR_NAME = 'music';
const OLD_PACK_FILES = [
  'fountain-of-belleau-disc1.opus',
  'where-roads-disc1-nordic-spring.opus',
  'snezhnaya-disc4-shifting-shadows.opus',
  'cantus-aeternus-disc3-balemoon.opus',
  'inazuma-disc3-battles.opus',
  'undertale-piano-rain.opus',
  'chinese-remix-cortis.opus',
  'calm-genshin-ost.opus',
];
const MAX_BYTES = 600 * 1024 * 1024; // generous cap for long mixes
const AUDIO_EXTS = ['mp3', 'ogg', 'oga', 'opus', 'm4a', 'aac', 'wav', 'flac', 'webm'];
// Formats the owner may import from files they already have.
const IMPORT_EXTS = ['mp3', 'm4a', 'wav', 'ogg', 'flac'];
const MIME_EXT = {
  'audio/mpeg': 'mp3', 'audio/mp3': 'mp3', 'audio/ogg': 'ogg',
  'audio/opus': 'opus', 'audio/mp4': 'm4a', 'audio/x-m4a': 'm4a',
  'audio/aac': 'aac', 'audio/wav': 'wav', 'audio/x-wav': 'wav',
  'audio/flac': 'flac', 'audio/x-flac': 'flac', 'audio/webm': 'webm',
};

function userMusicDir(userDataDir) {
  return path.join(userDataDir, DIR_NAME);
}

// Track ids come from the renderer; only a safe slug may ever name
// a file on disk.
function safeId(id) {
  return typeof id === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/.test(id)
    ? id : null;
}

function youtubeVideoId(rawUrl) {
  let parsed;
  try { parsed = new URL(String(rawUrl || '').trim()); } catch (e) { return null; }
  const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
  const isYt = host === 'youtube.com' || host === 'music.youtube.com' ||
    host.endsWith('.youtube.com');
  let id = null;
  if (host === 'youtu.be') {
    id = parsed.pathname.split('/').filter(Boolean)[0] || null;
  } else if (isYt) {
    if (parsed.pathname === '/watch') id = parsed.searchParams.get('v');
    else {
      const m = /^\/(shorts|live|embed|v)\/([^/?#]+)/.exec(parsed.pathname);
      if (m) id = m[2];
    }
  }
  return id && /^[A-Za-z0-9_-]{6,20}$/.test(id) ? id : null;
}

function isYoutubeUrl(rawUrl) {
  let parsed;
  try { parsed = new URL(String(rawUrl || '').trim()); } catch (e) { return false; }
  const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
  return host === 'youtu.be' || host === 'youtube.com' ||
    host === 'music.youtube.com' || host.endsWith('.youtube.com');
}

// What is already downloaded: { id: { file, size, url } }.
function downloadedTracks(userDataDir) {
  const dir = userMusicDir(userDataDir);
  const tracks = {};
  let names = [];
  try { names = fs.readdirSync(dir); } catch (e) { return tracks; }
  for (const name of names) {
    const m = /^([A-Za-z0-9][A-Za-z0-9_-]{0,79})\.([a-z0-9]+)$/.exec(name);
    if (!m || !AUDIO_EXTS.includes(m[2])) continue;
    const file = path.join(dir, name);
    let size = 0;
    try {
      const st = fs.statSync(file);
      if (!st.isFile() || st.size === 0) continue;
      size = st.size;
    } catch (e) { continue; }
    tracks[m[1]] = { file: name, size, url: pathToFileURL(file).href };
  }
  return tracks;
}

function state(userDataDir, downloading) {
  return { tracks: downloadedTracks(userDataDir), downloading: downloading || {} };
}

async function removeTrack(userDataDir, id) {
  const clean = safeId(id);
  if (!clean) return { removed: false };
  const dir = userMusicDir(userDataDir);
  let removed = false;
  for (const ext of AUDIO_EXTS) {
    try {
      await fsp.rm(path.join(dir, clean + '.' + ext));
      removed = true;
    } catch (e) { /* not there */ }
  }
  return { removed };
}

function titleFromFilename(filePath) {
  const base = path.basename(String(filePath || ''));
  const title = base.replace(/\.[^.]+$/, '').trim().slice(0, 200);
  return title || 'Imported track';
}

function hashFile(filePath) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const input = fs.createReadStream(filePath);
    input.on('error', reject);
    input.on('data', (chunk) => hash.update(chunk));
    input.on('end', () => resolve(hash.digest('hex')));
  });
}

// Import audio files the owner already has: copy each into
// <userData>/music-user/ so it plays offline like a downloaded
// track. The original file is never modified or deleted. The
// track id is derived from the file contents, so importing the
// same audio again (even under another name) dedupes instead of
// copying twice. Per-file failures are reported, not thrown, so
// one bad file never blocks the rest of a batch.
async function importFiles(userDataDir, filePaths) {
  const imported = [];
  const errors = [];
  const paths = Array.isArray(filePaths) ? filePaths.slice(0, 50) : [];
  if (!paths.length) {
    return { imported, errors: [{ name: '', message: 'No audio files were given to import.' }] };
  }
  const dir = userMusicDir(userDataDir);
  for (const filePath of paths) {
    const name = typeof filePath === 'string' ? path.basename(filePath) : '';
    try {
      if (typeof filePath !== 'string' || !filePath) {
        throw new Error('That file could not be read.');
      }
      const ext = path.extname(filePath).slice(1).toLowerCase();
      if (!IMPORT_EXTS.includes(ext)) {
        throw new Error('Only mp3, m4a, wav, ogg or flac files can be imported.');
      }
      const st = await fsp.stat(filePath).catch(() => null);
      if (!st || !st.isFile()) throw new Error('That file could not be found.');
      if (st.size === 0) throw new Error('That file is empty.');
      if (st.size > MAX_BYTES) {
        throw new Error('That file is larger than 600 MB, so it was not imported.');
      }
      const id = 'imp-' + (await hashFile(filePath)).slice(0, 24);
      const title = titleFromFilename(filePath);
      const existing = downloadedTracks(userDataDir)[id];
      if (existing) {
        imported.push({ id, title, duplicate: true, ...existing });
        continue;
      }
      await fsp.mkdir(dir, { recursive: true });
      const file = id + '.' + ext;
      const tmp = path.join(dir, id + '.part-' + process.pid + '-' +
        Math.floor(Math.random() * 1e9).toString(36));
      try {
        await fsp.copyFile(filePath, tmp);
        const copied = await fsp.stat(tmp);
        if (copied.size !== st.size) throw new Error('The copy did not finish. Try again.');
        await fsp.rename(tmp, path.join(dir, file));
      } catch (err) {
        await fsp.rm(tmp, { force: true }).catch(() => {});
        throw err;
      }
      imported.push({
        id, title, duplicate: false, file, size: st.size,
        url: pathToFileURL(path.join(dir, file)).href,
      });
    } catch (err) {
      errors.push({ name, message: err.message || 'That file could not be imported.' });
    }
  }
  return { imported, errors };
}

// Remove the old packaged-soundtrack files: the userData cache
// copies, any partial downloads of them, and — when the installed
// bundle still carries them (a delta update from the last version
// that shipped them keeps them, since that updater excluded music
// from its diff) — the copies inside CozyInk.app itself. Only
// exactly the known file names, only inside a real .app bundle
// (never a dev checkout). Best-effort; returns what was removed.
async function cleanupOldPack(userDataDir, appBundlePath) {
  const dir = path.join(userDataDir, OLD_PACK_DIR_NAME);
  const removed = [];
  for (const file of OLD_PACK_FILES) {
    for (const name of [file]) {
      try {
        await fsp.rm(path.join(dir, name));
        removed.push(name);
      } catch (e) { /* already gone */ }
    }
    // Partial copies from the old installer: <file>.tmp-<pid>
    let names = [];
    try { names = await fsp.readdir(dir); } catch (e) { /* no dir */ }
    for (const name of names) {
      if (name.startsWith(file + '.tmp-')) {
        try { await fsp.rm(path.join(dir, name)); removed.push(name); } catch (e) { /* noop */ }
      }
    }
  }
  if (appBundlePath && appBundlePath.endsWith('.app')) {
    const bundleMusic = path.join(appBundlePath, 'Contents', 'Resources',
      'app', 'renderer', 'music');
    for (const file of OLD_PACK_FILES) {
      try {
        await fsp.rm(path.join(bundleMusic, file));
        removed.push('bundle/' + file);
      } catch (e) { /* not bundled / read-only: cache copy is gone anyway */ }
    }
    await fsp.rmdir(bundleMusic).catch(() => {});
  }
  return { removed };
}

function extFor(url, contentType) {
  const mime = String(contentType || '').split(';')[0].trim().toLowerCase();
  if (MIME_EXT[mime]) return MIME_EXT[mime];
  try {
    const ext = path.extname(new URL(url).pathname).slice(1).toLowerCase();
    if (AUDIO_EXTS.includes(ext)) return ext;
  } catch (e) { /* fall through */ }
  return null;
}

// Write an async chunk source to a temp file with progress + size
// cap, then rename into place. Nothing half-downloaded ever looks
// ready in the track list.
async function saveChunks(userDataDir, id, ext, total, chunks, onProgress) {
  if (total > MAX_BYTES) {
    throw new Error('That audio file is larger than 600 MB, so it was not downloaded.');
  }
  const dir = userMusicDir(userDataDir);
  await fsp.mkdir(dir, { recursive: true });
  const tmp = path.join(dir, id + '.part-' + process.pid);
  let received = 0;
  const out = fs.createWriteStream(tmp);
  try {
    for await (const chunk of chunks) {
      received += chunk.length;
      if (received > MAX_BYTES) {
        throw new Error('That audio file is larger than 600 MB, so it was not downloaded.');
      }
      if (!out.write(chunk)) await new Promise((r) => out.once('drain', r));
      if (onProgress) {
        onProgress({
          id, stage: 'downloading', received, total,
          percent: total ? Math.min(100, Math.round((received / total) * 100)) : null,
        });
      }
    }
    await new Promise((resolve, reject) => {
      out.end((err) => (err ? reject(err) : resolve()));
    });
  } catch (err) {
    out.destroy();
    await fsp.rm(tmp, { force: true }).catch(() => {});
    throw err;
  }
  if (received === 0) {
    await fsp.rm(tmp, { force: true }).catch(() => {});
    throw new Error('The download came back empty.');
  }
  if (total && received !== total) {
    await fsp.rm(tmp, { force: true }).catch(() => {});
    throw new Error('The download stopped early (' + received + ' of ' + total +
      ' bytes). Try again.');
  }
  // Replace any older copy of this track (maybe another extension).
  await removeTrack(userDataDir, id);
  const file = id + '.' + ext;
  await fsp.rename(tmp, path.join(dir, file));
  return { file, size: received, url: pathToFileURL(path.join(dir, file)).href };
}

/* ---------------- YouTube via bundled yt-dlp ----------------
   The packaged app carries a pinned standalone yt-dlp at
   Contents/Resources/bin/yt-dlp (main.js passes that path in as
   opts.ytDlpPath). Dev checkouts fall back to the build-time copy
   in build-resources/bin/, then to a system yt-dlp. bestaudio is
   audio-only (opus/webm or m4a — both play natively in Electron),
   so no ffmpeg is bundled or needed. */

function ytDlpCandidates(opts) {
  const o = opts || {};
  const list = [];
  if (o.ytDlpPath) list.push(o.ytDlpPath);
  const exe = process.platform === 'win32' ? 'yt-dlp.exe' : 'yt-dlp';
  list.push(path.join(__dirname, '..', 'build-resources',
    process.platform === 'win32' ? 'bin-win' : 'bin-mac', exe));
  if (process.platform === 'win32') list.push('yt-dlp.exe', 'yt-dlp');
  else list.push('/opt/homebrew/bin/yt-dlp', '/usr/local/bin/yt-dlp', 'yt-dlp');
  return list;
}

function isExecutableFile(file, existsImpl) {
  if (existsImpl) return !!existsImpl(file);
  try {
    fs.accessSync(file, fs.constants.X_OK);
    return fs.statSync(file).isFile();
  } catch (e) { return false; }
}

// First usable yt-dlp, in candidate order; a bare name is searched
// on PATH. Returns the path to spawn, or null when none exists.
function resolveYtDlpPath(opts) {
  const o = opts || {};
  const candidates = Array.isArray(o.ytDlpCandidates)
    ? o.ytDlpCandidates : ytDlpCandidates(o);
  const pathDirs = String(o.pathEnv != null ? o.pathEnv : (process.env.PATH || ''))
    .split(path.delimiter).filter(Boolean);
  for (const candidate of candidates) {
    if (!candidate) continue;
    if (candidate.includes(path.sep)) {
      if (isExecutableFile(candidate, o.existsImpl)) return candidate;
    } else {
      for (const dir of pathDirs) {
        const full = path.join(dir, candidate);
        if (isExecutableFile(full, o.existsImpl)) return full;
      }
    }
  }
  return null;
}

function ytDlpArgs(dir, id, url) {
  return [
    '--no-playlist',
    '--no-simulate',
    '--newline',
    '--progress',
    '-f', 'bestaudio',
    '--max-filesize', Math.floor(MAX_BYTES / (1024 * 1024)) + 'M',
    '--progress-template',
    'download:MACNOTES_PROGRESS %(progress._percent_str)s ' +
      '%(progress.downloaded_bytes)s %(progress.total_bytes)s',
    '--print', 'before_dl:MACNOTES_TITLE %(title)j',
    '--print', 'before_dl:MACNOTES_DURATION %(duration)j',
    '--print', 'after_move:MACNOTES_FILE %(filepath)j',
    '-o', path.join(dir, id + '.%(ext)s'),
    '--', url,
  ];
}

// One stdout line from yt-dlp -> a progress event, or null.
// Primary shape is our MACNOTES_PROGRESS template; the plain
// [download] percent line is accepted too, in case a future
// yt-dlp changes template handling.
function parseYtDlpProgressLine(line) {
  const text = String(line || '');
  let m = /^MACNOTES_PROGRESS\s+([\d.]+)%\s+(\d+)\s+(\d+|NA)\s*$/.exec(text.trim());
  if (m) {
    const total = m[3] === 'NA' ? 0 : Number(m[3]);
    return {
      percent: Math.min(100, Math.max(0, Math.round(Number(m[1])))),
      received: Number(m[2]),
      total,
    };
  }
  m = /^\[download\]\s+([\d.]+)%/.exec(text.trim());
  if (m) {
    return {
      percent: Math.min(100, Math.max(0, Math.round(Number(m[1])))),
      received: 0,
      total: 0,
    };
  }
  return null;
}

// MACNOTES_TITLE / MACNOTES_DURATION / MACNOTES_FILE lines carry a
// JSON-encoded value (%(field)j), so titles with quotes or
// newlines survive intact. Returns { key, value } or null.
function parseYtDlpMetaLine(line) {
  const m = /^MACNOTES_(TITLE|DURATION|FILE|CHANNEL)\s+(.+)$/.exec(String(line || '').trim());
  if (!m) return null;
  try {
    return { key: m[1].toLowerCase(), value: JSON.parse(m[2]) };
  } catch (e) { return null; }
}

// yt-dlp stderr is never shown raw: map the failures the owner can
// act on to one plain sentence each. `action` is 'download'
// (default), 'search' or 'stream' so the wording matches what the
// owner was doing.
function friendlyYtDlpError(stderr, action) {
  const text = String(stderr || '');
  const verb = action === 'search' ? 'search YouTube'
    : action === 'stream' ? 'stream that video' : 'download that video';
  if (/private video|unavailable|removed by the uploader|no longer available|does not exist/i.test(text)) {
    return action === 'search'
      ? 'YouTube search came back empty. Try another song name.'
      : 'That YouTube video is private or no longer available, so it cannot be ' +
        (action === 'stream' ? 'streamed.' : 'downloaded.');
  }
  if (/sign in to confirm|not a bot|age.restrict|confirm your age/i.test(text)) {
    return 'YouTube is asking for a sign-in check right now. ' +
      'Wait a few minutes and try again.';
  }
  if (/max-filesize|larger than/i.test(text)) {
    return 'That audio file is larger than 600 MB, so it was not downloaded.';
  }
  if (/urlopen error|timed out|timeout|network|connection|temporary failure|name or service not known|getaddrinfo/i.test(text)) {
    return 'CozyInk could not reach YouTube. Check the connection and try again.';
  }
  if (/unsupported url|not a valid url/i.test(text)) {
    return 'That link is not a YouTube video CozyInk can play. Paste a link to a single video.';
  }
  return 'YouTube would not let CozyInk ' + verb + '. ' +
    'Check the link, or try again in a few minutes.';
}

async function downloadWithYtDlp(userDataDir, id, url, opts) {
  const o = opts || {};
  const onProgress = o.onProgress || null;
  const spawnImpl = o.spawnImpl || spawn;
  const bin = resolveYtDlpPath(o);
  if (!bin) {
    throw new Error('The built-in YouTube downloader is missing from this ' +
      'copy of CozyInk. Reinstalling the app will bring it back.');
  }
  const dir = userMusicDir(userDataDir);
  await fsp.mkdir(dir, { recursive: true });
  const timeoutMs = o.timeoutMs || 60 * 60 * 1000;
  const meta = { title: '', duration: null, file: null };
  let lastPercent = -1;
  await new Promise((resolve, reject) => {
    let child;
    try {
      child = spawnImpl(bin, ytDlpArgs(dir, id, url), {
        env: process.env,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
    } catch (err) {
      reject(new Error(friendlyYtDlpError(err && err.message)));
      return;
    }
    let stderr = '';
    let stdoutBuf = '';
    let settled = false;
    const timer = setTimeout(() => {
      try { child.kill('SIGTERM'); } catch (e) { /* already gone */ }
      finish(new Error('The download took too long and was stopped. ' +
        'Tap the track to try again — it resumes where it left off.'));
    }, timeoutMs);
    function finish(err) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (err) reject(err); else resolve();
    }
    function handleLine(line) {
      const progress = parseYtDlpProgressLine(line);
      if (progress) {
        // yt-dlp reports many times a second; the UI only needs
        // whole-percent steps.
        if (onProgress && progress.percent !== lastPercent) {
          lastPercent = progress.percent;
          onProgress({ id, stage: 'downloading', ...progress });
        }
        return;
      }
      const parsed = parseYtDlpMetaLine(line);
      if (parsed) meta[parsed.key] = parsed.value;
    }
    if (child.stdout) {
      child.stdout.setEncoding('utf8');
      child.stdout.on('data', (chunk) => {
        stdoutBuf += chunk;
        let nl;
        while ((nl = stdoutBuf.indexOf('\n')) >= 0) {
          handleLine(stdoutBuf.slice(0, nl));
          stdoutBuf = stdoutBuf.slice(nl + 1);
        }
      });
    }
    if (child.stderr) {
      child.stderr.setEncoding('utf8');
      child.stderr.on('data', (chunk) => {
        stderr = (stderr + chunk).slice(-8192);
      });
    }
    child.on('error', (err) => finish(new Error(friendlyYtDlpError(
      String(stderr || (err && err.message) || '')))));
    child.on('close', (code) => {
      if (stdoutBuf.trim()) handleLine(stdoutBuf);
      if (code === 0) finish(null);
      else finish(new Error(friendlyYtDlpError(stderr)));
    });
  });
  const got = downloadedTracks(userDataDir)[id];
  if (!got) {
    throw new Error('The download finished but no audio file appeared. ' +
      'Tap the track to try again.');
  }
  if (got.size > MAX_BYTES) {
    await removeTrack(userDataDir, id);
    throw new Error('That audio file is larger than 600 MB, so it was not downloaded.');
  }
  return {
    title: typeof meta.title === 'string' ? meta.title : '',
    duration: typeof meta.duration === 'number' && meta.duration > 0
      ? Math.round(meta.duration) : null,
    ...got,
  };
}


/* ---------------- Search + streaming via yt-dlp ----------------
   Discord-bot style playback: a typed song name is searched with
   yt-dlp's ytsearch (flat playlist JSON, no download), and playing
   a result resolves the direct bestaudio stream URL with
   `yt-dlp -g` for the renderer's <audio> element. Stream URLs are
   signed and expire (the googlevideo `expire` parameter, usually
   ~6 hours); they are cached until shortly before expiry and the
   renderer asks for a fresh one (refresh: true) when playback
   errors or the cached URL has expired. Nothing is written to
   disk for streaming — downloading stays the explicit offline
   option above. */

const SEARCH_LIMIT_DEFAULT = 8;
const SEARCH_LIMIT_MAX = 10;
const STREAM_CACHE_MARGIN_MS = 5 * 60 * 1000;

function clampSearchLimit(limit) {
  const n = Math.floor(Number(limit));
  if (!Number.isFinite(n) || n < 1) return SEARCH_LIMIT_DEFAULT;
  return Math.min(SEARCH_LIMIT_MAX, n);
}

function ytDlpSearchArgs(query, limit) {
  return [
    '--no-playlist',
    '--no-warnings',
    '--flat-playlist',
    '--dump-json',
    '--', 'ytsearch' + clampSearchLimit(limit) + ':' + String(query || ''),
  ];
}

// Metadata for one pasted YouTube link (title/duration/channel),
// without downloading or resolving formats beyond the page itself.
function ytDlpMetaArgs(url) {
  return [
    '--no-playlist',
    '--no-warnings',
    '--skip-download',
    '--print', 'MACNOTES_TITLE %(title)j',
    '--print', 'MACNOTES_DURATION %(duration)j',
    '--print', 'MACNOTES_CHANNEL %(channel)j',
    '--', url,
  ];
}

// The stream resolver: -g prints the direct bestaudio URL only.
function ytDlpStreamArgs(url) {
  return [
    '--no-playlist',
    '--no-warnings',
    '-f', 'bestaudio',
    '-g',
    '--', url,
  ];
}

// One ytsearch JSON entry -> the track shape the player queues.
// Entries without a usable video id are dropped, never guessed.
function searchResultFromEntry(entry) {
  if (!entry || typeof entry !== 'object') return null;
  const videoId = typeof entry.id === 'string' ? entry.id : '';
  if (!/^[A-Za-z0-9_-]{6,20}$/.test(videoId)) return null;
  const duration = typeof entry.duration === 'number' &&
    Number.isFinite(entry.duration) && entry.duration > 0
    ? Math.round(entry.duration) : null;
  const channel = typeof entry.channel === 'string' && entry.channel.trim()
    ? entry.channel.trim().slice(0, 200)
    : (typeof entry.uploader === 'string' ? entry.uploader.trim().slice(0, 200) : '');
  return {
    id: 'yt-' + videoId,
    videoId,
    title: typeof entry.title === 'string' && entry.title.trim()
      ? entry.title.trim().slice(0, 300) : 'YouTube video',
    duration,
    channel,
    url: 'https://www.youtube.com/watch?v=' + videoId,
    live: entry.live_status === 'is_live' || entry.is_live === true,
  };
}

// --dump-json prints one JSON object per line; junk lines and
// duplicate videos are skipped, order (relevance) is kept.
function parseYtDlpSearchOutput(text, limit) {
  const results = [];
  const seen = new Set();
  for (const line of String(text || '').split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    let entry = null;
    try { entry = JSON.parse(trimmed); } catch (e) { continue; }
    const result = searchResultFromEntry(entry);
    if (!result || seen.has(result.videoId)) continue;
    seen.add(result.videoId);
    results.push(result);
    if (results.length >= clampSearchLimit(limit)) break;
  }
  return results;
}

// -g prints the stream URL on its own line (first https line wins).
function parseStreamUrlOutput(text) {
  for (const line of String(text || '').split('\n')) {
    const trimmed = line.trim();
    if (/^https:\/\//i.test(trimmed)) return trimmed;
  }
  return null;
}

// Signed googlevideo URLs carry ?expire=<epoch seconds> (HLS
// manifests carry /expire/<epoch>/ in the path instead).
function streamExpiry(streamUrl) {
  try {
    const parsed = new URL(streamUrl);
    let expire = Number(parsed.searchParams.get('expire'));
    if (!expire) {
      const m = /\/expire\/(\d+)\//.exec(parsed.pathname);
      expire = m ? Number(m[1]) : 0;
    }
    return Number.isFinite(expire) && expire > 0 ? expire * 1000 : null;
  } catch (e) { return null; }
}

// Live videos only offer HLS (m3u8) audio, which Chromium's
// <audio> element cannot play and no ffmpeg is bundled to
// transcode it — say so plainly instead of failing in the player.
function isHlsStreamUrl(streamUrl) {
  try {
    const parsed = new URL(streamUrl);
    return /\.m3u8($|\?)/i.test(parsed.pathname) ||
      parsed.pathname.includes('/hls_playlist/');
  } catch (e) { return false; }
}

// Run yt-dlp to completion collecting stdout (search/meta/stream
// are all small outputs). Injectable spawn for the harness.
function runYtDlp(args, opts, action) {
  const o = opts || {};
  const spawnImpl = o.spawnImpl || spawn;
  const bin = resolveYtDlpPath(o);
  if (!bin) {
    throw new Error('The built-in YouTube player is missing from this ' +
      'copy of CozyInk. Reinstalling the app will bring it back.');
  }
  const timeoutMs = o.timeoutMs || 45 * 1000;
  return new Promise((resolve, reject) => {
    let child;
    try {
      child = spawnImpl(bin, args, { env: process.env, stdio: ['ignore', 'pipe', 'pipe'] });
    } catch (err) {
      reject(new Error(friendlyYtDlpError(err && err.message, action)));
      return;
    }
    let stdout = '';
    let stdoutLineBuf = '';
    let stderr = '';
    let settled = false;
    // Progressive stdout lines (search results as yt-dlp finds
    // them); the full stdout is still collected and returned.
    const emitLines = (flush) => {
      if (typeof o.onStdoutLine !== 'function') return;
      let nl;
      while ((nl = stdoutLineBuf.indexOf('\n')) >= 0) {
        const line = stdoutLineBuf.slice(0, nl);
        stdoutLineBuf = stdoutLineBuf.slice(nl + 1);
        try { o.onStdoutLine(line); } catch (e) { /* listener must not kill yt-dlp */ }
      }
      if (flush && stdoutLineBuf) {
        const line = stdoutLineBuf;
        stdoutLineBuf = '';
        try { o.onStdoutLine(line); } catch (e) { /* as above */ }
      }
    };
    const timer = setTimeout(() => {
      try { child.kill('SIGTERM'); } catch (e) { /* already gone */ }
      finish(new Error('YouTube took too long to answer. Check the connection and try again.'));
    }, timeoutMs);
    function finish(err, value) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (err) reject(err); else resolve(value);
    }
    if (child.stdout) {
      child.stdout.setEncoding('utf8');
      child.stdout.on('data', (chunk) => {
        stdout += chunk;
        stdoutLineBuf += chunk;
        emitLines(false);
        if (stdout.length > 4 * 1024 * 1024) {
          try { child.kill('SIGTERM'); } catch (e) { /* noop */ }
          finish(new Error(friendlyYtDlpError('', action)));
        }
      });
    }
    if (child.stderr) {
      child.stderr.setEncoding('utf8');
      child.stderr.on('data', (chunk) => { stderr = (stderr + chunk).slice(-8192); });
    }
    child.on('error', (err) => finish(new Error(friendlyYtDlpError(
      String(stderr || (err && err.message) || ''), action))));
    child.on('close', (code) => {
      emitLines(true);
      if (code === 0) finish(null, stdout);
      else finish(new Error(friendlyYtDlpError(stderr, action)));
    });
  });
}

// Recent searches are cached (10 minutes, LRU 30) so repeating a
// search — or pasting the same link again — answers instantly
// instead of respawning yt-dlp, and identical searches already in
// flight share one yt-dlp process. Only non-empty successes are
// cached; failures and "no matches" always retry for real.
const SEARCH_CACHE_TTL_MS = 10 * 60 * 1000;
const SEARCH_CACHE_MAX = 30;
const searchCache = new Map(); // key -> { results, at }
const searchInflight = new Map(); // key -> { promise, listeners }
function clearSearchCache() { searchCache.clear(); }
function searchCacheKey(query, limit) {
  const normalized = /^https?:\/\//i.test(query)
    ? query
    : query.toLowerCase().replace(/\s+/g, ' ');
  return limit + ':' + normalized;
}

async function searchYouTubeOnce(query, limit, opts, onResults) {
  if (/^https?:\/\//i.test(query)) {
    const videoId = youtubeVideoId(query);
    const out = await runYtDlp(ytDlpMetaArgs(query), opts, 'stream');
    const meta = { title: '', duration: null, channel: '' };
    for (const line of String(out || '').split('\n')) {
      const parsed = parseYtDlpMetaLine(line);
      if (parsed && parsed.key in meta) meta[parsed.key] = parsed.value;
    }
    const results = [searchResultFromEntry({
      id: videoId,
      title: typeof meta.title === 'string' ? meta.title : '',
      duration: typeof meta.duration === 'number' ? meta.duration : null,
      channel: typeof meta.channel === 'string' ? meta.channel : '',
    })].filter(Boolean);
    if (onResults && results.length) onResults(results.slice());
    return results;
  }
  // Progressive: yt-dlp prints one JSON entry per line as it finds
  // them, so forward the growing list; the final parse of the full
  // output stays authoritative (same dedupe/order/limit).
  const found = [];
  const seen = new Set();
  const out = await runYtDlp(ytDlpSearchArgs(query, limit), {
    ...(opts || {}),
    onStdoutLine: onResults ? (line) => {
      let entry = null;
      try { entry = JSON.parse(String(line || '').trim()); } catch (e) { return; }
      const result = searchResultFromEntry(entry);
      if (!result || seen.has(result.videoId) || found.length >= limit) return;
      seen.add(result.videoId);
      found.push(result);
      onResults(found.slice());
    } : null,
  }, 'search');
  return parseYtDlpSearchOutput(out, limit);
}

// Search YouTube by song name, or describe one pasted YouTube
// link. Returns track results (possibly empty for no matches);
// direct audio links are the renderer's job and are rejected here.
// opts.onResults(resultsSoFar) fires progressively as songs are
// found (and once, immediately, on a cache hit).
async function searchYouTube(input, opts) {
  const o = opts || {};
  const raw = typeof input === 'string' ? input
    : String((input && input.query) || '');
  const query = raw.trim().slice(0, 300);
  const limit = clampSearchLimit(input && typeof input === 'object' ? input.limit : null);
  if (!query) throw new Error('Type a song name or paste a link first.');
  if (/^https?:\/\//i.test(query)) {
    const videoId = youtubeVideoId(query);
    if (isYoutubeUrl(query) && !videoId) {
      throw new Error('Paste a link to a single YouTube video (a playlist link cannot be played).');
    }
    if (!videoId) {
      throw new Error('That link is not a YouTube video. Paste a YouTube link, a direct audio URL, or type a song name.');
    }
  }
  const key = searchCacheKey(query, limit);
  const now = typeof o.now === 'number' ? o.now : Date.now();
  const hit = searchCache.get(key);
  if (hit && now - hit.at < SEARCH_CACHE_TTL_MS) {
    searchCache.delete(key); // LRU touch
    searchCache.set(key, hit);
    if (typeof o.onResults === 'function') o.onResults(hit.results.slice());
    return hit.results.slice();
  }
  if (hit) searchCache.delete(key);
  const inflight = searchInflight.get(key);
  if (inflight) {
    if (typeof o.onResults === 'function') inflight.listeners.push(o.onResults);
    return (await inflight.promise).slice();
  }
  const entry = { listeners: [], promise: null };
  if (typeof o.onResults === 'function') entry.listeners.push(o.onResults);
  entry.promise = (async () => {
    const results = await searchYouTubeOnce(query, limit, o, (partial) => {
      for (const listener of entry.listeners) {
        try { listener(partial); } catch (e) { /* renderer gone */ }
      }
    });
    if (results.length) {
      searchCache.set(key, { results: results.slice(), at: now });
      while (searchCache.size > SEARCH_CACHE_MAX) {
        searchCache.delete(searchCache.keys().next().value);
      }
    }
    return results;
  })();
  searchInflight.set(key, entry);
  try {
    return (await entry.promise).slice();
  } finally {
    if (searchInflight.get(key) === entry) searchInflight.delete(key);
  }
}

const streamCache = new Map(); // videoId -> { streamUrl, expiresAt, resolvedAt }
// Resolves already running, so a hover prewarm and the click that
// follows it (or a double-click) share ONE yt-dlp process instead
// of spawning two and racing.
const streamInflight = new Map(); // videoId[:refresh] -> promise

function clearStreamCache() { streamCache.clear(); }

// Resolve the direct audio stream URL for one track. YouTube goes
// through yt-dlp -g bestaudio (cached until near expiry unless
// refresh is set); a direct audio URL streams as itself.
async function resolveStreamUrl(input, opts) {
  const o = opts || {};
  const url = String((input && input.url) || '').trim();
  let parsed;
  try { parsed = new URL(url); } catch (e) {
    throw new Error('That does not look like a valid URL.');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Music links need an http(s) URL.');
  }
  const videoId = youtubeVideoId(url);
  if (isYoutubeUrl(url) && !videoId) {
    throw new Error('Paste a link to a single YouTube video (a playlist link cannot be played).');
  }
  if (!videoId) {
    return { streamUrl: url, expiresAt: null, videoId: null, direct: true, cached: false };
  }
  const refresh = !!(input && input.refresh) || !!o.refresh;
  const now = typeof o.now === 'number' ? o.now : Date.now();
  if (!refresh) {
    const hit = streamCache.get(videoId);
    if (hit) {
      const freshUntil = hit.expiresAt
        ? hit.expiresAt - STREAM_CACHE_MARGIN_MS
        : hit.resolvedAt + 60 * 60 * 1000;
      if (now < freshUntil) return { ...hit, videoId, direct: false, cached: true };
      streamCache.delete(videoId);
    }
  }
  // Join a resolve already in flight for this video. A refresh
  // joins only a refresh (it needs a NEW signed URL); a plain
  // resolve may join either, the refresh result is fresher.
  const inflightKey = videoId + (refresh ? ':refresh' : '');
  const joinable = streamInflight.get(inflightKey) ||
    (!refresh ? streamInflight.get(videoId + ':refresh') : null);
  if (joinable) return { ...(await joinable) };
  const promise = (async () => {
    const out = await runYtDlp(ytDlpStreamArgs(url), o, 'stream');
    const streamUrl = parseStreamUrlOutput(out);
    if (!streamUrl) {
      throw new Error('YouTube did not give CozyInk a stream for that video. Try again in a few minutes.');
    }
    if (isHlsStreamUrl(streamUrl)) {
      throw new Error('That is a live stream, which CozyInk cannot stream yet. Pick a regular video instead.');
    }
    const entry = { streamUrl, expiresAt: streamExpiry(streamUrl), resolvedAt: now };
    streamCache.set(videoId, entry);
    return { ...entry, videoId, direct: false, cached: false };
  })();
  streamInflight.set(inflightKey, promise);
  try {
    return { ...(await promise) };
  } finally {
    if (streamInflight.get(inflightKey) === promise) streamInflight.delete(inflightKey);
  }
}

// Download one pasted link. Returns { id, title, duration, file,
// size, url } — url is the local file:// URL the player plays.
async function downloadTrack(userDataDir, input, opts) {
  const { onProgress = null, fetchImpl = fetch } = opts || {};
  const id = safeId(input && input.id);
  const url = String((input && input.url) || '').trim();
  if (!id) throw new Error('That track has no valid id.');
  let parsed;
  try { parsed = new URL(url); } catch (e) {
    throw new Error('That does not look like a valid URL.');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Music links need an http(s) URL.');
  }
  const existing = downloadedTracks(userDataDir)[id];
  if (existing) {
    return { id, title: '', duration: null, alreadyDownloaded: true, ...existing };
  }

  const videoId = youtubeVideoId(url);
  if (isYoutubeUrl(url) && !videoId) {
    throw new Error('Paste a link to a single YouTube video (a playlist link will not download).');
  }
  if (videoId) {
    if (onProgress) {
      onProgress({ id, stage: 'downloading', received: 0, total: 0, percent: 0 });
    }
    const saved = await downloadWithYtDlp(userDataDir, id, url, opts || {});
    return { id, ...saved };
  }

  // Direct audio link.
  const res = await fetchImpl(url, {
    headers: { 'User-Agent': 'CozyInk focus music' },
    redirect: 'follow',
  });
  if (!res.ok || !res.body) {
    throw new Error('That link answered HTTP ' + res.status + ', so nothing was downloaded.');
  }
  const contentType = res.headers.get('content-type') || '';
  const ext = extFor(url, contentType);
  const looksAudio = /^audio\//i.test(contentType) ||
    /octet-stream/i.test(contentType) || !!ext;
  if (!looksAudio || /text\/html/i.test(contentType)) {
    throw new Error('That link is not an audio file (it answered "' +
      (contentType.split(';')[0] || 'unknown') + '"). Paste a YouTube link or a direct audio URL (mp3, ogg, m4a…).');
  }
  const total = Number(res.headers.get('content-length')) || 0;
  const saved = await saveChunks(userDataDir, id, ext || 'mp3', total, res.body, onProgress);
  return { id, title: '', duration: null, ...saved };
}

module.exports = {
  DIR_NAME,
  OLD_PACK_FILES,
  MAX_BYTES,
  userMusicDir,
  safeId,
  youtubeVideoId,
  isYoutubeUrl,
  downloadedTracks,
  state,
  removeTrack,
  cleanupOldPack,
  ytDlpCandidates,
  resolveYtDlpPath,
  ytDlpArgs,
  parseYtDlpProgressLine,
  parseYtDlpMetaLine,
  friendlyYtDlpError,
  downloadWithYtDlp,
  downloadTrack,
  clampSearchLimit,
  ytDlpSearchArgs,
  ytDlpMetaArgs,
  ytDlpStreamArgs,
  searchResultFromEntry,
  parseYtDlpSearchOutput,
  parseStreamUrlOutput,
  streamExpiry,
  isHlsStreamUrl,
  runYtDlp,
  searchYouTube,
  resolveStreamUrl,
  clearStreamCache,
  clearSearchCache,
  IMPORT_EXTS,
  titleFromFilename,
  importFiles,
};
