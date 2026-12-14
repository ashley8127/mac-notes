// MacNotes — user music links (main process).
//
// The player no longer ships a bundled soundtrack or a music pack.
// The owner pastes a link (a YouTube video or a direct audio URL);
// the app downloads the audio once into <userData>/music-user/ and
// plays that local file fully offline after that. Removing a track
// in the player deletes its downloaded file.
//
// YouTube: the audio stream is resolved through YouTube's own
// innertube player endpoint with an ANDROID_VR client context,
// which returns plain (unsigned) adaptive audio formats; the best
// bitrate audio format is downloaded. If that ever stops working,
// a system yt-dlp (when installed) is tried as a fallback. Direct
// links are fetched as-is and must answer with audio bytes.
'use strict';

const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');
const { execFile } = require('child_process');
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
// from its diff) — the copies inside MacNotes.app itself. Only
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

const RANGE_CHUNK = 1024 * 1024;

// googlevideo (and some CDNs) terminate one long GET part-way;
// bounded Range requests are served in full, so a download with a
// known total is fetched chunk by chunk.
async function* rangeChunks(url, headers, total, fetchImpl) {
  let start = 0;
  while (start < total) {
    const end = Math.min(total, start + RANGE_CHUNK) - 1;
    const res = await fetchImpl(url, {
      headers: { ...headers, Range: 'bytes=' + start + '-' + end },
      redirect: 'follow',
    });
    if ((res.status !== 206 && !(start === 0 && res.status === 200)) || !res.body) {
      throw new Error('The audio download answered HTTP ' + res.status + '.');
    }
    let got = 0;
    for await (const chunk of res.body) {
      got += chunk.length;
      yield chunk;
    }
    if (got === 0) throw new Error('The audio download stalled. Try again.');
    start += got;
    if (res.status === 200) break; // server ignored Range: whole body arrived
  }
}

async function downloadUrl(userDataDir, id, url, ext, headers, knownTotal, fetchImpl, onProgress) {
  if (knownTotal > 0) {
    return saveChunks(userDataDir, id, ext, knownTotal,
      rangeChunks(url, headers, knownTotal, fetchImpl), onProgress);
  }
  const res = await fetchImpl(url, { headers, redirect: 'follow' });
  if (!res.ok || !res.body) {
    throw new Error('The audio download answered HTTP ' + res.status + '.');
  }
  const total = Number(res.headers.get('content-length')) || 0;
  return saveChunks(userDataDir, id, ext, total, res.body, onProgress);
}

const YT_CLIENT = {
  context: {
    client: {
      clientName: 'ANDROID_VR', clientVersion: '1.60.19',
      deviceMake: 'Oculus', deviceModel: 'Quest 3',
      osName: 'Android', osVersion: '12L', androidSdkVersion: 32,
      hl: 'en', gl: 'US',
    },
  },
};
const YT_UA = 'com.google.android.apps.youtube.vr.oculus/1.60.19 ' +
  '(Linux; U; Android 12L; eureka-user Build/SQ3A.220605.009.A1) gzip';

// Resolve a YouTube video to { title, duration, audioUrl, ext }.
async function resolveYoutube(videoId, fetchImpl) {
  const res = await fetchImpl('https://www.youtube.com/youtubei/v1/player?prettyPrint=false', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'User-Agent': YT_UA,
      'X-YouTube-Client-Name': '28',
      'X-YouTube-Client-Version': YT_CLIENT.context.client.clientVersion,
    },
    body: JSON.stringify({
      ...YT_CLIENT, videoId,
      playbackContext: { contentPlaybackContext: { html5Preference: 'HTML5_PREF_WANTS' } },
      racyCheckOk: true, contentCheckOk: true,
    }),
  });
  if (!res.ok) throw new Error('YouTube answered HTTP ' + res.status + '.');
  const data = await res.json();
  const status = data && data.playabilityStatus && data.playabilityStatus.status;
  if (status && status !== 'OK') {
    const reason = (data.playabilityStatus && data.playabilityStatus.reason) || status;
    throw new Error('YouTube will not serve that video (' + reason + ').');
  }
  const formats = ((data.streamingData && data.streamingData.adaptiveFormats) || [])
    .filter((f) => f && typeof f.url === 'string' &&
      String(f.mimeType || '').startsWith('audio/'));
  if (!formats.length) {
    throw new Error('No downloadable audio stream was found for that YouTube video.');
  }
  formats.sort((a, b) => (b.bitrate || 0) - (a.bitrate || 0));
  const best = formats[0];
  const details = data.videoDetails || {};
  return {
    title: typeof details.title === 'string' ? details.title : '',
    duration: Number(details.lengthSeconds) || null,
    audioUrl: best.url,
    ext: extFor(best.url, best.mimeType) || 'm4a',
    total: Number(best.contentLength) || 0,
  };
}

// Fallback when innertube stops answering: a yt-dlp the owner
// already has installed. Never downloaded or bundled by MacNotes.
function findYtDlp(execFileImpl) {
  const candidates = ['yt-dlp', '/opt/homebrew/bin/yt-dlp', '/usr/local/bin/yt-dlp'];
  return new Promise((resolve) => {
    let i = 0;
    const tryNext = () => {
      if (i >= candidates.length) { resolve(null); return; }
      const bin = candidates[i++];
      execFileImpl(bin, ['--version'], { timeout: 10000 }, (err) => {
        if (err) tryNext();
        else resolve(bin);
      });
    };
    tryNext();
  });
}

async function downloadWithYtDlp(userDataDir, id, url, execFileImpl) {
  const bin = await findYtDlp(execFileImpl);
  if (!bin) return null;
  const dir = userMusicDir(userDataDir);
  await fsp.mkdir(dir, { recursive: true });
  const template = path.join(dir, id + '.%(ext)s');
  await new Promise((resolve, reject) => {
    execFileImpl(bin, [
      '--no-playlist', '-f', 'bestaudio', '--no-progress',
      '-o', template, url,
    ], { timeout: 30 * 60 * 1000, maxBuffer: 4 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) reject(new Error('yt-dlp could not download that link: ' +
        String(stderr || err.message).trim().split('\n').pop()));
      else resolve();
    });
  });
  const got = downloadedTracks(userDataDir)[id];
  if (!got) throw new Error('yt-dlp finished but no audio file appeared.');
  return got;
}

// Download one pasted link. Returns { id, title, duration, file,
// size, url } — url is the local file:// URL the player plays.
async function downloadTrack(userDataDir, input, opts) {
  const { onProgress = null, fetchImpl = fetch, execFileImpl = execFile } = opts || {};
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
    try {
      const resolved = await resolveYoutube(videoId, fetchImpl);
      if (onProgress) onProgress({ id, stage: 'downloading', received: 0, total: resolved.total, percent: 0 });
      const saved = await downloadUrl(userDataDir, id, resolved.audioUrl,
        resolved.ext, { 'User-Agent': YT_UA }, resolved.total, fetchImpl, onProgress);
      return { id, title: resolved.title, duration: resolved.duration, ...saved };
    } catch (err) {
      const viaYtDlp = await downloadWithYtDlp(userDataDir, id, url, execFileImpl)
        .catch(() => null);
      if (viaYtDlp) return { id, title: '', duration: null, ...viaYtDlp };
      throw new Error('Could not download that YouTube video: ' + err.message);
    }
  }

  // Direct audio link.
  const res = await fetchImpl(url, {
    headers: { 'User-Agent': 'MacNotes focus music' },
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
  resolveYoutube,
  downloadTrack,
  IMPORT_EXTS,
  titleFromFilename,
  importFiles,
};
