/* CozyInk focus-music player (renderer).
   Opened from the pixel room's vinyl record crate / gramophone.
   Discord-bot style: type a song name and CozyInk searches
   YouTube (yt-dlp ytsearch in main/user-music.js), or paste a
   YouTube / direct audio link — either way the audio streams
   straight away, no download: main resolves the direct bestaudio
   URL (yt-dlp -g) and this module plays it on one HTMLAudio
   element, refreshing the signed URL when it expires or errors.
   Search results and library tracks can be played now or added
   to the queue; the queue supports skip, pause, seek, loop
   (off/all/one), shuffle, add and remove. Downloading for
   offline play is still offered per track (audio saved once into
   the app-data folder, then played from that local file), as is
   importing audio files the owner already has (copied in, kind
   'imported', originals untouched). Other embed pages (Spotify,
   SoundCloud, ...) and playlist files cannot play: saved ones
   are badged "Unsupported" and clicking explains why.
   Playback keeps going while navigating the app; a mini player
   bar (body level, outside every view) shows the current track
   with play/pause, next and stop. The vinyl disc spins in the
   panel, the mini bar and the room while music plays. Library
   sources, volume, loop/shuffle and the last selected library
   track persist in app settings (settings.json via
   Store.saveSettings({ music })), with a localStorage mirror as
   fallback; the queue is for this session only. */
(function () {
 'use strict';

  /* ---------------- pure helpers (harness-tested) ---------------- */
  var EMBED_HOSTS = [
   'open.spotify.com', 'spotify.com', 'soundcloud.com',
   'music.apple.com', 'bandcamp.com', 'vimeo.com', 'twitch.tv',
  ];
  function youtubeVideoId(rawUrl) {
    var parsed;
    try { parsed = new URL(String(rawUrl || '').trim()); } catch (e) { return null; }
    var host = parsed.hostname.toLowerCase().replace(/^www\./, '');
    var isYt = host === 'youtube.com' || host === 'music.youtube.com' ||
      host.endsWith('.youtube.com');
    var id = null;
    if (host === 'youtu.be') {
      id = parsed.pathname.split('/').filter(Boolean)[0] || null;
    } else if (isYt) {
      if (parsed.pathname === '/watch') id = parsed.searchParams.get('v');
      else {
        var m = /^\/(shorts|live|embed|v)\/([^/?#]+)/.exec(parsed.pathname);
        if (m) id = m[2];
      }
    }
    return id && /^[A-Za-z0-9_-]{6,20}$/.test(id) ? id : null;
  }
  function classifySource(rawUrl) {
    var url = String(rawUrl || '').trim();
    if (/^file:\/\/.*\.(opus|mp3|ogg|m4a|wav|flac|aac|webm)$/i.test(url)) {
      return { kind: 'audio', message: '' }; // downloaded local file
    }
    var parsed;
    try { parsed = new URL(url); } catch (e) {
      return { kind: 'invalid', message: 'That does not look like a valid URL.' };
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return { kind: 'invalid', message: 'Music links need an http(s) URL.' };
    }
    var host = parsed.hostname.toLowerCase().replace(/^www\./, '');
    var isYoutube = host === 'youtube.com' || host === 'youtu.be' ||
      host === 'music.youtube.com' || host.endsWith('.youtube.com');
    if (isYoutube) {
      if (youtubeVideoId(url)) return { kind: 'youtube', message: '' };
      return { kind: 'youtube', message: 'Paste a link to a single YouTube ' +
       'video — a playlist or channel link cannot be played.' };
    }
    if (EMBED_HOSTS.some(function (h) { return host === h || host.endsWith('.' + h); })) {
      return { kind: 'embed', message: 'That site cannot be played inside ' +
       'CozyInk. Type a song name, or paste a YouTube link or a direct ' +
       'audio URL instead (mp3, ogg, m4a…).' };
    }
    var path = parsed.pathname.toLowerCase();
    if (/\.(m3u8|m3u|pls)$/.test(path)) {
      return { kind: 'playlist', message: 'Playlist files (.m3u, .m3u8, .pls) ' +
       'are not supported. Type a song name, or paste a YouTube link or ' +
       'the direct audio URL instead.' };
    }
    if (/\.(html?|php|aspx?)$/.test(path)) {
      return { kind: 'embed', message: 'That link is a web page, not audio. ' +
       'Type a song name, or paste a YouTube link or a direct audio URL ' +
       'instead (mp3, ogg, m4a…).' };
    }
    return { kind: 'audio', message: '' };
  }
  function isImported(source) { return !!(source && source.kind === 'imported'); }
  function isDownloadable(source) {
    if (isImported(source)) return true;
    var kind = classifySource(source && source.url);
    return !kind.message && (kind.kind === 'youtube' || kind.kind === 'audio');
  }
  function titleFromUrl(rawUrl) {
    if (youtubeVideoId(rawUrl)) return 'YouTube video';
    try {
      var parsed = new URL(String(rawUrl || '').trim());
      var last = parsed.pathname.split('/').filter(Boolean).pop() || '';
      var name = decodeURIComponent(last).replace(/\.[a-z0-9]{2,5}$/i, '')
        .replace(/[-_]+/g, ' ').trim();
      return name || parsed.hostname.replace(/^www\./, '');
    } catch (e) { return 'Music source'; }
  }
  function displayTitle(source) {
    if (source && source.title && source.title.trim()) return source.title.trim();
    return isImported(source) ? 'Imported track' : titleFromUrl(source && source.url);
  }
  function normalizeMusic(raw) {
    var music = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
    var sources = [];
    if (Array.isArray(music.sources)) {
      music.sources.slice(0, 100).forEach(function (s) {
        if (!s || typeof s !== 'object') return;
        var duration = typeof s.duration === 'number' && isFinite(s.duration) && s.duration > 0
          ? Math.round(s.duration) : null;
        var title = typeof s.title === 'string' ? s.title.trim() : '';
        if (s.kind === 'imported') {
          if (typeof s.id !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/.test(s.id)) return;
          sources.push({ id: s.id, title: title, url: '', kind: 'imported', duration: duration });
          return;
        }
        var url = typeof s.url === 'string' ? s.url.trim() : '';
        if (!/^https?:\/\//i.test(url)) return;
        sources.push({
          id: typeof s.id === 'string' && s.id ? s.id : 'src-' + (sources.length + 1),
          title: title,
          url: url,
          duration: duration,
          channel: typeof s.channel === 'string' ? s.channel.trim().slice(0, 200) : '',
        });
      });
    }
    var volume = typeof music.volume === 'number' && isFinite(music.volume)
      ? Math.min(1, Math.max(0, music.volume)) : 0.8;
    var lastTrackId = typeof music.lastTrackId === 'string' && music.lastTrackId
      ? music.lastTrackId.slice(0, 80) : null;
    var loop = ['off', 'all', 'one'].indexOf(music.loop) >= 0 ? music.loop : 'off';
    return { sources: sources, volume: volume, lastTrackId: lastTrackId,
             loop: loop, shuffle: !!music.shuffle };
  }
  function formatTime(seconds) {
    if (typeof seconds !== 'number' || !isFinite(seconds) || seconds < 0) return '--:--';
    var total = Math.floor(seconds);
    var m = Math.floor(total / 60), s = total % 60;
    return m + ':' + (s < 10 ? '0' : '') + s;
  }
  function formatBytes(n) {
    if (!n && n !== 0) return '';
    if (n < 1024 * 1024) return (n / 1024).toFixed(0) + ' KB';
    return (n / (1024 * 1024)).toFixed(1) + ' MB';
  }
  /* What the search box holds: a song name to search on YouTube,
     or a pasted link (scheme optional for YouTube hosts). Anything
     with spaces, or without a URL shape, is a song name. */
  function classifySearchInput(raw) {
    var text = String(raw || '').trim();
    if (!text) return { kind: 'empty', query: '', url: '', message: 'Type a song name or paste a link first.' };
    var url = text;
    if (/^(www\.|m\.|music\.)?(youtube\.com|youtu\.be)\//i.test(text)) {
      url = 'https://' + text.replace(/^www\./i, 'www.');
    }
    if (/^https?:\/\/\S+$/i.test(url)) {
      var kind = classifySource(url);
      return { kind: kind.kind, query: '', url: url, message: kind.message };
    }
    return { kind: 'search', query: text.slice(0, 300), url: '', message: '' };
  }
  /* A queueable copy of a search result / library source, or null.
     Imported tracks queue by id (their copy lives in the app). */
  function normalizeQueueTrack(raw) {
    if (!raw || typeof raw !== 'object') return null;
    var id = typeof raw.id === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/.test(raw.id)
      ? raw.id : null;
    if (!id) return null;
    var duration = typeof raw.duration === 'number' && isFinite(raw.duration) && raw.duration > 0
      ? Math.round(raw.duration) : null;
    var track = {
      id: id,
      title: typeof raw.title === 'string' ? raw.title.trim().slice(0, 300) : '',
      url: typeof raw.url === 'string' ? raw.url.trim() : '',
      duration: duration,
      channel: typeof raw.channel === 'string' ? raw.channel.trim().slice(0, 200) : '',
      live: !!raw.live,
    };
    if (raw.kind === 'imported') { track.kind = 'imported'; track.url = ''; return track; }
    if (!/^https?:\/\//i.test(track.url)) return null;
    return track;
  }
  /* Next queue/library index for skip, prev, shuffle and the
     natural end of a track. -1 means "finished" (auto-advance at
     the end with loop off); manual skips wrap around. */
  function queueNextIndex(length, index, dir, opts) {
    var o = opts || {};
    if (!length || length < 1) return -1;
    if (index < 0 || index >= length) return dir < 0 ? length - 1 : 0;
    if (o.shuffle && dir > 0 && length > 1) {
      var rand = typeof o.randomValue === 'number' ? o.randomValue : Math.random();
      var pick = Math.floor(rand * length) % length;
      if (pick === index) pick = (pick + 1) % length;
      return pick;
    }
    if (o.auto && dir > 0 && o.loop === 'off' && index >= length - 1) return -1;
    return (index + dir + length) % length;
  }
  /* Signed stream URLs expire; treat the last minute as expired
     so a resume/seek refreshes instead of erroring mid-song. */
  function isStreamExpired(expiresAt, now) {
    if (!expiresAt || typeof expiresAt !== 'number') return false;
    return expiresAt - (typeof now === 'number' ? now : Date.now()) < 60 * 1000;
  }

  /* ---------------- state ---------------- */
  var deps = null; // { toast, onPlayingChange, onOpenPanel }
  var settings = normalizeMusic(null);
  var audio = null;
  var currentId = null;   // selected track (may be paused/stopped)
  var loadedId = null;    // track whose URL is in the audio element
  var stopped = true;     // mini bar hidden until something plays
  var statusText = '';
  var saveTimer = null;
  var els = {};
  /* Downloaded files, from the main process:
     { tracks: { id: { file, size, url } }, downloading: { id: pct } }.
     Null until loaded / when the bridge is unavailable (demo,
     tests): tracks then show as not downloaded. */
  var downloads = null;
  var downloading = {};   // id -> percent (null = unknown total)
  /* The queue (session only): [{ queueId, track }] in play order.
     currentQueueId names the queue row now playing/selected, or
     null when playing straight from the library. currentTrack is
     the selected track itself (a queue copy or a library source),
     so search results play without joining the library first. */
  var queue = [];
  var queueSeq = 0;
  var currentQueueId = null;
  var currentTrack = null;
  var searchResults = [];
  var searching = false;
  var searchSeq = 0; // drops progressive results of a stale search
  /* Recent searches (10 min): repeating one shows results
     instantly, no yt-dlp round trip. Main caches too; this layer
     also skips the IPC. Key -> { results, at }, oldest first. */
  var searchCache = {};
  var searchCacheOrder = [];
  var prewarming = {}; // track id -> stream-resolve promise (hover/queue)
  /* Resolved stream URLs by track id: { streamUrl, expiresAt }.
     Refreshed through main when expired or when playback errors. */
  var streamCache = {};
  var playSeq = 0;        // cancels stale async stream resolves
  var resolvingId = null; // track whose stream URL is resolving
  var streamAttempts = 0; // refresh retries for the loaded stream
  var errorStreak = 0;    // consecutive failures (caps auto-skip)
  var lastKnownTime = 0;  // resume point for a stream refresh

  function bridge() {
    return (typeof window !== 'undefined' && window.macNotes && window.macNotes.music) || null;
  }
  function downloadedFile(source) {
    if (!downloads || !source) return null;
    return (downloads.tracks || {})[source.id] || null;
  }
  /* Immediately playable URL without resolving anything: the
     downloaded local file when it is on this computer, else a
     direct audio URL. A YouTube track needs its stream URL
     resolved through main first (streamYouTube below). */
  function resolveUrl(track) {
    var file = downloadedFile(track);
    if (file && file.url) return file.url;
    if (isImported(track)) return null;
    return classifySource(track.url).kind === 'audio' ? track.url : null;
  }
  function queueIndex() {
    return queue.findIndex(function (item) { return item.queueId === currentQueueId; });
  }
  function setCurrent(track, queueId) {
    currentTrack = track || null;
    currentId = track ? track.id : null;
    currentQueueId = queueId || null;
  }
  async function loadDownloads() {
    var b = bridge();
    if (!b) return;
    try {
      downloads = await b.getState();
      render();
    } catch (e) { /* older backend: sources still list */ }
  }

  function $(id) { return document.getElementById(id); }
  function allTracks() { return settings.sources; }
  function current() {
    if (currentTrack) return currentTrack;
    return allTracks().find(function (s) { return s.id === currentId; }) || null;
  }
  function playable() {
    return allTracks().filter(function (s) { return isDownloadable(s); });
  }
  function isPlaying() { return !!(audio && !audio.paused && !audio.ended); }

  /* ---------------- persistence ---------------- */
  function persist() {
    var inLibrary = allTracks().some(function (s) { return s.id === currentId; });
    if (inLibrary) settings.lastTrackId = currentId;
    var payload = {
      sources: settings.sources, volume: settings.volume,
      lastTrackId: settings.lastTrackId,
      loop: settings.loop, shuffle: settings.shuffle,
    };
    try { localStorage.setItem('macnotes-music', JSON.stringify(payload)); } catch (e) { /* noop */ }
    if (typeof window === 'undefined') return;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(function () {
      if (window.Store && window.Store.saveSettings) {
        window.Store.saveSettings({ music: payload }).catch(function () { /* mirror kept */ });
      }
    }, 250);
  }
  async function load() {
    var raw = null;
    try {
      var s = await window.Store.getSettings();
      if (s && s.music) raw = s.music;
    } catch (e) { /* older backend: fall through to the mirror */ }
    if (!raw || (!raw.sources || !raw.sources.length)) {
      try {
        var mirror = JSON.parse(localStorage.getItem('macnotes-music') || 'null');
        if (mirror && mirror.sources && mirror.sources.length) raw = mirror;
      } catch (e) { /* noop */ }
    }
    settings = normalizeMusic(raw);
    currentId = allTracks().some(function (s) { return s.id === settings.lastTrackId; })
      ? settings.lastTrackId
      : (allTracks().length ? allTracks()[0].id : null);
    if (!currentTrack) {
      currentTrack = allTracks().find(function (s) { return s.id === currentId; }) || null;
    }
    if (audio) audio.volume = settings.volume;
    render();
  }

  /* ---------------- downloading ---------------- */
  async function downloadSource(source, playAfter) {
    var b = bridge();
    if (!b || downloading[source.id] !== undefined) return false;
    downloading[source.id] = 0;
    setStatus('Downloading "' + displayTitle(source) + '"…');
    render();
    try {
      var res = await b.download({ id: source.id, url: source.url });
      if (!res || res.status === 'error') {
        throw new Error((res && res.message) || 'the download failed.');
      }
      if (!downloads) downloads = { tracks: {}, downloading: {} };
      downloads.tracks[source.id] = { file: res.file, size: res.size, url: res.url };
      if (res.title && !source.title) source.title = res.title;
      if (res.duration) source.duration = res.duration;
      if (currentTrack && currentTrack.id === source.id && !currentTrack.title) {
        currentTrack.title = source.title;
      }
      delete downloading[source.id];
      setStatus('');
      if (deps && deps.toast) deps.toast('Downloaded — plays offline now');
      persist(); render();
      if (playAfter && currentId === source.id) playTrackObject(source, currentQueueId);
      return true;
    } catch (e) {
      delete downloading[source.id];
      setStatus('Could not download "' + displayTitle(source) + '": ' + e.message +
        ' It can still stream — press play.');
      render();
      if (playAfter && currentId === source.id) playTrackObject(source, currentQueueId);
      return false;
    }
  }

  /* ---------------- playback ---------------- */
  function ensureAudio() {
    if (audio) return audio;
    if (typeof Audio === 'undefined') return null; // headless harness
    audio = new Audio();
    audio.preload = 'none';
    audio.volume = settings.volume;
    audio.addEventListener('play', render);
    audio.addEventListener('pause', render);
    audio.addEventListener('playing', function () {
      setStatus(''); streamAttempts = 0; errorStreak = 0; render();
    });
    audio.addEventListener('waiting', function () { setStatus('Buffering...'); });
    audio.addEventListener('timeupdate', function () {
      if (audio && isFinite(audio.currentTime)) lastKnownTime = audio.currentTime;
      renderProgress();
    });
    audio.addEventListener('durationchange', renderProgress);
    audio.addEventListener('loadedmetadata', renderProgress);
    audio.addEventListener('ended', function () {
      if (settings.loop === 'one' && currentTrack) {
        if (audio && loadedId === currentTrack.id && audio.src) {
          try { audio.currentTime = 0; } catch (e) { /* stream seek */ }
          lastKnownTime = 0;
          var again = audio.play();
          if (again && again.catch) again.catch(function () {
            playTrackObject(currentTrack, currentQueueId);
          });
        } else {
          playTrackObject(currentTrack, currentQueueId);
        }
        return;
      }
      step(1, true);
    });
    audio.addEventListener('error', function () {
      if (!loadedId || stopped) return;
      var track = current();
      /* A signed YouTube stream URL expires: resolve a fresh one
         and resume where playback left off, a couple of times,
         before giving up on the track. */
      if (track && classifySource(track.url).kind === 'youtube' &&
          !downloadedFile(track) && streamAttempts < 2) {
        streamAttempts++;
        setStatus('The stream link expired — refreshing "' + displayTitle(track) + '"...');
        streamYouTube(track, playSeq, { resumeAt: lastKnownTime, force: true });
        return;
      }
      setStatus('Could not play "' + (track ? displayTitle(track) : 'that source') +
       '". Check the link, or remove it and paste it again.');
      stopped = true;
      render();
      maybeSkipAfterError();
    });
    return audio;
  }
  function setStatus(msg) {
    statusText = msg || '';
    if (els.status) {
      els.status.textContent = statusText;
      els.status.classList.toggle('hidden', !statusText);
    }
  }
  /* After a track fails for good, a queue keeps moving (like a
     Discord bot) — capped so a dead connection cannot spin
     through the whole queue forever. */
  function maybeSkipAfterError() {
    if (queue.length < 2 || queueIndex() < 0) return;
    if (errorStreak >= queue.length) return;
    errorStreak++;
    step(1, true);
  }
  function playUrl(track, url, seq, resumeAt) {
    if (seq != null && seq !== playSeq) return;
    var a = ensureAudio();
    loadedId = track.id;
    stopped = false;
    resolvingId = null;
    if (!a) { render(); return; } // headless: state only
    if (a.src !== url) a.src = url;
    if (resumeAt && resumeAt > 0) {
      var seek = function () {
        try { a.currentTime = resumeAt; } catch (e) { /* not seekable yet */ }
      };
      if (a.readyState >= 1) seek();
      else a.addEventListener('loadedmetadata', seek, { once: true });
    }
    setStatus('Loading "' + displayTitle(track) + '"...');
    var promise = a.play();
    if (promise && promise.catch) {
      promise.catch(function (err) {
        if (seq != null && seq !== playSeq) return;
        if (err && err.name === 'AbortError') return; // src changed under us
        setStatus('Could not play "' + displayTitle(track) +
         '". Check the link, or remove it and paste it again.');
        render();
      });
    }
    persist(); render();
    /* Prewarm the next queue track shortly after this one starts,
       so skip / auto-advance plays without the resolve wait. */
    var qIdx = queueIndex();
    if (qIdx >= 0 && queue.length > 1) {
      var nextItem = queue[qIdx + 1] ||
        (settings.loop === 'all' ? queue[0] : null);
      if (nextItem && nextItem.track.id !== track.id) {
        var nextTrack = nextItem.track;
        setTimeout(function () {
          if (loadedId === track.id) prewarmStream(nextTrack);
        }, 1200);
      }
    }
  }
  function fetchStreamUrl(track, force) {
    var b = bridge();
    return b.streamUrl({ url: track.url, refresh: !!force }).then(function (res) {
      if (!res || res.status === 'error' || !res.streamUrl) {
        throw new Error((res && res.message) || 'YouTube did not give a stream for that video.');
      }
      streamCache[track.id] = { streamUrl: res.streamUrl, expiresAt: res.expiresAt || null };
      if (res.title && !track.title) track.title = res.title;
      return res;
    });
  }
  /* Resolve a track's stream URL ahead of the click (hovering a
     row, queueing it, or it being next up) so Play starts at once.
     Silent on failure — pressing Play retries and reports. Main
     dedupes a prewarm and the click into one yt-dlp process. */
  function prewarmStream(track) {
    if (!track || track.live || isImported(track) || downloadedFile(track)) return null;
    if (classifySource(track.url).kind !== 'youtube') return null;
    var cached = streamCache[track.id];
    if (cached && cached.streamUrl && !isStreamExpired(cached.expiresAt)) return null;
    if (prewarming[track.id]) return prewarming[track.id];
    var b = bridge();
    if (!b || typeof b.streamUrl !== 'function') return null;
    var promise = fetchStreamUrl(track, false)
      .catch(function () { return null; })
      .then(function (res) {
        if (prewarming[track.id] === promise) delete prewarming[track.id];
        return res;
      });
    prewarming[track.id] = promise;
    return promise;
  }
  /* Hover/focus intent (120 ms, so sweeping the mouse down the
     list does not spawn yt-dlp for every row) prewarms the row. */
  function attachPrewarm(row, track) {
    var timer = null;
    function arm() {
      if (timer) return;
      timer = setTimeout(function () { timer = null; prewarmStream(track); }, 120);
    }
    function disarm() {
      if (timer) { clearTimeout(timer); timer = null; }
    }
    row.addEventListener('mouseenter', arm);
    row.addEventListener('mouseleave', disarm);
    row.addEventListener('focusin', arm);
    row.addEventListener('focusout', disarm);
  }

  /* Resolve (or reuse) the YouTube stream URL, then play it.
     Cached URLs are reused until they expire; force asks main for
     a fresh signed URL. A hover prewarm already in flight is
     awaited instead of starting a second resolve. */
  async function streamYouTube(track, seq, opts) {
    var o = opts || {};
    var cached = streamCache[track.id];
    if (!o.force && cached && cached.streamUrl &&
        !isStreamExpired(cached.expiresAt)) {
      playUrl(track, cached.streamUrl, seq, o.resumeAt || 0);
      return;
    }
    var b = bridge();
    if (!b || typeof b.streamUrl !== 'function') {
      setStatus('Streaming YouTube needs the CozyInk app — or download the track for offline play.');
      stopped = true;
      persist(); render();
      return;
    }
    resolvingId = track.id;
    stopped = false;
    setStatus('Finding the stream for "' + displayTitle(track) + '"...');
    render();
    try {
      var res = null;
      if (!o.force && prewarming[track.id]) res = await prewarming[track.id];
      if (seq !== playSeq) return; // user skipped/stopped meanwhile
      if (!res) res = await fetchStreamUrl(track, !!o.force);
      if (seq !== playSeq) return;
      resolvingId = null;
      playUrl(track, res.streamUrl, seq, o.resumeAt || 0);
    } catch (e) {
      if (seq !== playSeq) return;
      resolvingId = null;
      stopped = true;
      setStatus('Could not stream "' + displayTitle(track) + '": ' + e.message);
      render();
      maybeSkipAfterError();
    }
  }
  /* Play any track object: a library source, a queue copy or a
     search result. Downloaded/imported files play offline; a
     YouTube track streams; a direct audio URL streams as itself. */
  function playTrackObject(track, queueId) {
    if (!track) return;
    var seq = ++playSeq;
    setCurrent(track, queueId || null);
    streamAttempts = 0;
    lastKnownTime = 0;
    resolvingId = null;
    if (isImported(track)) {
      var importedFile = downloadedFile(track);
      if (importedFile && importedFile.url) { playUrl(track, importedFile.url, seq); return; }
      if (bridge() && !downloads) { // state not loaded yet: fetch, then retry once
        persist(); render();
        loadDownloads().then(function () {
          if (seq === playSeq) playTrackObject(track, queueId);
        });
        return;
      }
      setStatus('The copy of "' + displayTitle(track) + '" inside CozyInk is ' +
       'missing. Remove it and import the file again — your original is untouched.');
      stopped = true;
      persist(); render();
      return;
    }
    var kind = classifySource(track.url);
    if (kind.message) {
      setStatus(kind.message);
      if (deps && deps.toast) deps.toast('That source cannot play inside CozyInk');
      stopped = true;
      persist(); render();
      return;
    }
    var file = downloadedFile(track);
    if (file && file.url) { playUrl(track, file.url, seq); return; }
    if (kind.kind === 'youtube') { streamYouTube(track, seq, {}); persist(); return; }
    playUrl(track, track.url, seq);
  }
  function playTrack(id) {
    var track = allTracks().find(function (s) { return s.id === id; });
    if (track) playTrackObject(track, null);
  }
  function playQueueItem(queueId) {
    var item = queue.find(function (x) { return x.queueId === queueId; });
    if (item) playTrackObject(item.track, item.queueId);
  }
  function togglePlay() {
    var track = current();
    if (isPlaying()) { audio.pause(); render(); return; }
    if (track && loadedId === track.id && !stopped && audio) {
      /* Resume in place — unless the stream URL expired while
         paused, in which case refresh and resume at the pause. */
      var cached = streamCache[track.id];
      if (classifySource(track.url).kind === 'youtube' && !downloadedFile(track) &&
          cached && isStreamExpired(cached.expiresAt)) {
        streamAttempts = 0;
        streamYouTube(track, ++playSeq,
          { resumeAt: audio.currentTime || lastKnownTime, force: true });
        return;
      }
      var promise = audio.play();
      if (promise && promise.catch) {
        promise.catch(function () { playTrackObject(track, currentQueueId); });
      }
      render();
      return;
    }
    if (track) { playTrackObject(track, currentQueueId); return; }
    if (queue.length) { playQueueItem(queue[0].queueId); return; }
    var list = playable();
    if (list.length) playTrack(list[0].id);
    else setStatus('Search a song above, paste a link, or drag in audio files you already have.');
  }
  /* Skip / previous / natural end. The queue wins when it is the
     playing context (or has anything waiting); otherwise the
     library plays in order, as before. */
  function step(dir, auto) {
    if (queue.length && (queueIndex() >= 0 || dir > 0)) {
      var qIdx = queueNextIndex(queue.length, queueIndex(), dir,
        { loop: settings.loop, shuffle: settings.shuffle, auto: !!auto });
      if (qIdx < 0) {
        stop();
        setStatus('Queue finished. Add more songs, or turn on loop.');
        return;
      }
      playQueueItem(queue[qIdx].queueId);
      return;
    }
    var list = playable();
    if (!list.length) { if (!auto) setStatus('No playable tracks yet — search a song above.'); return; }
    var idx = list.findIndex(function (s) { return s.id === currentId; });
    var next = queueNextIndex(list.length, idx, dir,
      { loop: settings.loop, shuffle: settings.shuffle, auto: !!auto });
    if (next < 0) { stop(); return; } // playlist finished, no loop
    playTrack(list[next].id);
  }
  function stop() {
    playSeq++; // cancel any stream resolve in flight
    resolvingId = null;
    loadedId = null;
    stopped = true;
    if (audio) {
      audio.pause();
      try { audio.currentTime = 0; } catch (e) { /* live stream */ }
      audio.removeAttribute('src');
      audio.load();
    }
    setStatus('');
    render();
  }

  /* ---------------- queue ---------------- */
  function enqueue(rawTrack, opts) {
    var o = opts || {};
    var track = normalizeQueueTrack(rawTrack);
    if (!track) { setStatus('That track cannot be queued.'); return null; }
    var item = {
      queueId: 'q' + (++queueSeq).toString(36) + '-' + Date.now().toString(36),
      track: track,
    };
    if (o.playNow) {
      var at = queueIndex();
      queue.splice(at >= 0 ? at + 1 : queue.length, 0, item);
      playQueueItem(item.queueId);
      return item;
    }
    queue.push(item);
    prewarmStream(track);
    if (!currentTrack) setCurrent(track, item.queueId);
    if (!o.silent) {
      setStatus('Added to queue: "' + displayTitle(track) + '" (' +
        queue.length + (queue.length === 1 ? ' song' : ' songs') + ' in queue).');
    }
    render();
    return item;
  }
  function removeFromQueue(queueId) {
    var idx = queue.findIndex(function (x) { return x.queueId === queueId; });
    if (idx < 0) return;
    var wasCurrent = queueId === currentQueueId;
    var removed = queue.splice(idx, 1)[0];
    if (wasCurrent) {
      if (queue[idx]) { playQueueItem(queue[idx].queueId); }
      else if (queue.length && settings.loop === 'all') { playQueueItem(queue[0].queueId); }
      else {
        stop();
        currentQueueId = null;
        if (!queue.length) {
          currentTrack = allTracks()[0] || null;
          currentId = currentTrack ? currentTrack.id : null;
        }
      }
    }
    setStatus('Removed from queue: "' + displayTitle(removed.track) + '".');
    render();
  }
  function clearQueue() {
    var idx = queueIndex();
    queue = idx >= 0 ? [queue[idx]] : [];
    setStatus(queue.length ? 'Queue cleared — the current song keeps playing.'
      : 'Queue cleared.');
    render();
  }

  /* ---------------- search ---------------- */
  async function runSearch() {
    if (!els.searchInput || searching) return;
    var input = classifySearchInput(els.searchInput.value);
    if (input.kind === 'empty') { setStatus(input.message); return; }
    if (input.message) { setStatus(input.message); searchResults = []; render(); return; }
    if (input.kind === 'audio') {
      searchResults = [{
        id: 'src-' + Date.now().toString(36),
        title: titleFromUrl(input.url), url: input.url,
        duration: null, channel: '', live: false,
      }];
      setStatus('Direct audio link — press Play to stream it, or add it to the queue.');
      render();
      return;
    }
    var cacheKey = input.kind === 'youtube'
      ? 'url:' + input.url
      : 'q:' + input.query.toLowerCase().replace(/\s+/g, ' ');
    var cachedSearch = searchCache[cacheKey];
    if (cachedSearch && Date.now() - cachedSearch.at < 10 * 60 * 1000) {
      searchResults = cachedSearch.results.slice();
      setStatus('Found ' + searchResults.length +
        (searchResults.length === 1 ? ' song' : ' songs') +
        ' — Play streams it now, + Queue lines it up.');
      render();
      return;
    }
    var b = bridge();
    if (!b || typeof b.search !== 'function') {
      setStatus('Searching YouTube needs the CozyInk app.');
      return;
    }
    searching = true;
    var seq = ++searchSeq;
    setStatus(input.kind === 'youtube' ? 'Loading that link...'
      : 'Searching YouTube for "' + input.query + '"...');
    render();
    try {
      /* Progressive: results appear as yt-dlp finds them (main
         pushes each partial list); the invoke resolves with the
         full set. An older bridge ignores the callback. */
      var res = await b.search(
        { query: input.kind === 'youtube' ? input.url : input.query, limit: 8 },
        function (partial) {
          if (seq !== searchSeq || !searching) return;
          var found = (partial || []).map(normalizeQueueTrack).filter(Boolean);
          if (!found.length) return;
          searchResults = found;
          if (input.kind !== 'youtube') {
            setStatus('Searching YouTube for "' + input.query + '"... found ' +
              found.length + ' so far');
          }
          render();
        });
      if (!res || res.status === 'error') {
        throw new Error((res && res.message) || 'the search failed.');
      }
      searchResults = (res.results || []).map(normalizeQueueTrack).filter(Boolean);
      if (searchResults.length) {
        if (!searchCache[cacheKey]) searchCacheOrder.push(cacheKey);
        searchCache[cacheKey] = { results: searchResults.slice(), at: Date.now() };
        while (searchCacheOrder.length > 20) {
          delete searchCache[searchCacheOrder.shift()];
        }
      }
      setStatus(searchResults.length
        ? 'Found ' + searchResults.length + (searchResults.length === 1 ? ' song' : ' songs') +
          ' — Play streams it now, + Queue lines it up.'
        : 'No songs found. Try another name.');
    } catch (e) {
      searchResults = [];
      setStatus('Could not search: ' + e.message);
    } finally {
      searching = false;
      render();
    }
  }
  /* Download a search result for offline play: it joins Your
     music (deduped by video) and downloads like a pasted link. */
  function downloadSearchResult(result) {
    if (result.live) {
      setStatus('Live streams cannot be downloaded or streamed in CozyInk yet — pick a regular video.');
      render();
      return;
    }
    var videoId = youtubeVideoId(result.url);
    var existing = allTracks().find(function (s) {
      return s.id === result.id ||
        (videoId && youtubeVideoId(s.url) === videoId);
    });
    if (existing) {
      if (downloadedFile(existing)) {
        setStatus('"' + displayTitle(existing) + '" is already downloaded — it plays offline.');
        render();
        return;
      }
      downloadSource(existing, false);
      return;
    }
    var source = {
      id: result.id, title: result.title || '', url: result.url,
      duration: result.duration || null, channel: result.channel || '',
    };
    settings.sources.push(source);
    if (!currentTrack) setCurrent(source, null);
    persist(); render();
    if (bridge()) downloadSource(source, false);
    else setStatus('Saved to Your music. Downloads happen inside the CozyInk app.');
  }

  /* ---------------- rendering ---------------- */
  function effectiveDuration() {
    var dur = audio ? audio.duration : NaN;
    if (typeof dur === 'number' && isFinite(dur) && dur > 0) return dur;
    var known = current() && current().duration;
    return known && known > 0 ? known : NaN;
  }
  function renderProgress() {
    if (!els.progress) return;
    var dur = effectiveDuration();
    var seekable = typeof dur === 'number' && isFinite(dur) && dur > 0 &&
      !(current() && current().live);
    els.progress.disabled = !seekable || !loadedId || !audio;
    els.progress.value = !seekable || !loadedId || !audio ? 0
      : String(Math.round((audio.currentTime / dur) * 1000));
    els.timeCurrent.textContent = loadedId && audio ? formatTime(audio.currentTime) : '0:00';
    els.timeTotal.textContent = !loadedId ? '--:--'
      : seekable ? formatTime(dur)
      : (current() && current().live ? 'Live' : '--:--');
  }
  function trackSubLine(track) {
    var parts = [];
    if (track.channel) parts.push(track.channel);
    if (track.live) parts.push('Live');
    else if (track.duration) parts.push(formatTime(track.duration));
    return parts.join(' · ');
  }
  function actionButton(label, title, onClick) {
    var btn = document.createElement('button');
    btn.className = 'music-action';
    btn.textContent = label;
    btn.title = title;
    btn.onclick = function (e) { e.stopPropagation(); onClick(); };
    return btn;
  }
  function renderSearchResults() {
    if (!els.searchResults) return;
    els.searchResults.innerHTML = '';
    els.searchResults.classList.toggle('hidden', !searchResults.length);
    if (els.searchBtn) {
      els.searchBtn.disabled = searching;
      els.searchBtn.textContent = searching ? 'Searching...' : 'Search';
    }
    searchResults.forEach(function (result) {
      var row = document.createElement('div');
      row.className = 'music-track music-result' +
        (result.id === currentId && loadedId === result.id ? ' active' : '');
      var grow = document.createElement('div');
      grow.className = 'grow';
      var title = document.createElement('b');
      title.textContent = displayTitle(result);
      var sub = document.createElement('small');
      sub.textContent = trackSubLine(result) || 'YouTube · streams, no download';
      grow.append(title, sub);
      row.appendChild(grow);
      row.appendChild(actionButton('Play', 'Stream this song now', function () {
        enqueue(result, { playNow: true });
      }));
      row.appendChild(actionButton('+ Queue', 'Add this song to the queue', function () {
        enqueue(result);
      }));
      var saved = allTracks().find(function (x) { return x.id === result.id; });
      var offline = saved && downloadedFile(saved);
      row.appendChild(actionButton(offline ? 'Offline ✓' : 'Download',
        offline ? 'Already downloaded — plays offline'
          : 'Download for offline play (adds it to Your music)',
        function () { downloadSearchResult(result); }));
      row.onclick = function () { enqueue(result, { playNow: true }); };
      attachPrewarm(row, result);
      els.searchResults.appendChild(row);
    });
  }
  function renderQueue() {
    if (!els.queueList) return;
    els.queueList.innerHTML = '';
    if (els.queueEmpty) els.queueEmpty.classList.toggle('hidden', queue.length > 0);
    if (els.queueClear) {
      els.queueClear.disabled = !queue.length ||
        (queue.length === 1 && queueIndex() === 0);
    }
    if (els.queueHead) {
      els.queueHead.textContent = queue.length
        ? 'Queue · ' + queue.length + (queue.length === 1 ? ' song' : ' songs')
        : 'Queue';
    }
    queue.forEach(function (item, i) {
      var isCurrent = item.queueId === currentQueueId;
      var row = document.createElement('div');
      row.className = 'music-track music-queue-row' + (isCurrent ? ' active' : '');
      var num = document.createElement('span');
      num.className = 'music-queue-num';
      num.textContent = isCurrent && isPlaying() ? '♪' : String(i + 1);
      var grow = document.createElement('div');
      grow.className = 'grow';
      var title = document.createElement('b');
      title.textContent = displayTitle(item.track);
      var sub = document.createElement('small');
      sub.textContent = (isCurrent
        ? (resolvingId === item.track.id ? 'Finding stream...'
          : isPlaying() ? 'Now playing' : loadedId === item.track.id && !stopped ? 'Paused' : 'Up next')
        : 'Up next') +
        (trackSubLine(item.track) ? ' · ' + trackSubLine(item.track) : '');
      grow.append(title, sub);
      var remove = document.createElement('button');
      remove.className = 'icon-btn music-remove';
      remove.title = 'Remove from queue';
      remove.textContent = '×';
      remove.onclick = function (e) {
        e.stopPropagation();
        removeFromQueue(item.queueId);
      };
      row.append(num, grow, remove);
      row.onclick = function () {
        if (isCurrent && loadedId === item.track.id && !stopped) togglePlay();
        else playQueueItem(item.queueId);
      };
      attachPrewarm(row, item.track);
      els.queueList.appendChild(row);
    });
  }
  function render() {
    if (!els.list) return;
    var playing = isPlaying();
    var track = current();
    // now playing + transport
    els.nowTitle.textContent = track ? displayTitle(track) : 'Nothing selected yet';
    var nowParts = [resolvingId ? 'Finding stream...'
      : playing ? 'Now playing'
      : loadedId && !stopped ? 'Paused' : 'Ready when you are'];
    if (track) {
      if (downloadedFile(track)) nowParts.push('offline');
      else if (classifySource(track.url).kind === 'youtube') nowParts.push('streaming from YouTube');
      else if (track.url) nowParts.push('streaming');
      if (track.channel) nowParts.push(track.channel);
      var qPos = queueIndex();
      if (qPos >= 0) nowParts.push('queue ' + (qPos + 1) + ' of ' + queue.length);
    }
    els.nowSub.textContent = nowParts.join(' · ');
    if (els.nowDisc) els.nowDisc.classList.toggle('spinning', playing);
    if (els.miniDisc) els.miniDisc.classList.toggle('spinning', playing);
    if (els.shuffleBtn) {
      els.shuffleBtn.classList.toggle('active', !!settings.shuffle);
      els.shuffleBtn.title = settings.shuffle ? 'Shuffle on' : 'Shuffle off';
    }
    if (els.loopBtn) {
      els.loopBtn.classList.toggle('active', settings.loop !== 'off');
      els.loopBtn.innerHTML = window.MNIcon(settings.loop === 'one' ? 'repeat1' : 'repeat');
      els.loopBtn.title = settings.loop === 'one' ? 'Loop this track'
        : settings.loop === 'all' ? 'Loop queue / playlist' : 'Loop off';
    }
    els.playBtn.innerHTML = window.MNIcon(playing ? 'pause' : 'play');
    els.playBtn.title = playing ? 'Pause' : 'Play';
    els.miniPlay.innerHTML = window.MNIcon(playing ? 'pause' : 'play');
    els.miniPlay.title = playing ? 'Pause' : 'Play';
    els.volume.value = String(Math.round(settings.volume * 100));
    els.volumeLabel.textContent = Math.round(settings.volume * 100) + '%';
    // track list
    els.list.innerHTML = '';
    els.empty.classList.toggle('hidden', allTracks().length > 0);
    allTracks().forEach(function (source) {
      var imported = isImported(source);
      var kind = imported ? { kind: 'imported', message: '' } : classifySource(source.url);
      var file = downloadedFile(source);
      var isDownloading = downloading[source.id] !== undefined;
      var row = document.createElement('div');
      row.className = 'music-track' +
        (source.id === currentId ? ' active' : '') +
        (kind.message ? ' unsupported' : '');
      var disc = document.createElement('span');
      disc.className = 'music-disc' + (source.id === currentId && playing ? ' spinning' : '');
      disc.innerHTML = window.MNIcon('disc');
      var grow = document.createElement('div');
      grow.className = 'grow';
      var title = document.createElement('b');
      title.textContent = displayTitle(source);
      var sub = document.createElement('small');
      if (kind.message) {
        sub.textContent = kind.kind + ' link - cannot play in app';
      } else if (isDownloading) {
        var pct = downloading[source.id];
        sub.textContent = 'Downloading…' + (pct != null ? ' ' + pct + '%' : '');
      } else if (file) {
        sub.textContent = (imported ? 'Imported' : 'Downloaded') + ' · offline · ' +
          formatBytes(file.size) +
          (source.duration ? ' · ' + formatTime(source.duration) : '');
      } else if (imported) {
        sub.textContent = 'Imported · copy missing — remove and import again';
      } else if (kind.kind === 'youtube') {
        sub.textContent = 'YouTube · streams instantly' +
          (source.channel ? ' · ' + source.channel : '') +
          (source.duration ? ' · ' + formatTime(source.duration) : '');
      } else {
        sub.textContent = 'Streams instantly · ' + source.url;
      }
      grow.append(title, sub);
      row.append(disc, grow);
      if (kind.message) {
        var badge = document.createElement('span');
        badge.className = 'music-badge';
        badge.textContent = 'Unsupported';
        row.appendChild(badge);
      } else if (isDownloading) {
        var dlBadge = document.createElement('span');
        dlBadge.className = 'music-badge';
        dlBadge.textContent = 'Downloading';
        row.appendChild(dlBadge);
      } else if (!file && imported) {
        var ndBadge = document.createElement('span');
        ndBadge.className = 'music-badge';
        ndBadge.textContent = 'Missing';
        row.appendChild(ndBadge);
      }
      if (!kind.message) {
        row.appendChild(actionButton('+ Queue', 'Add this track to the queue', function () {
          enqueue(source);
        }));
        if (!file && !imported && !isDownloading) {
          row.appendChild(actionButton('Download',
            'Download for offline play', function () {
              downloadSource(source, false);
            }));
        }
      }
      var remove = document.createElement('button');
      remove.className = 'icon-btn music-remove';
      remove.title = imported
        ? 'Remove this track and the copy inside CozyInk (your original file is kept)'
        : 'Remove this track and its downloaded file';
      remove.textContent = '×';
      remove.onclick = function (e) {
        e.stopPropagation();
        removeSource(source.id);
      };
      row.appendChild(remove);
      row.onclick = function () {
        if (source.id === currentId && loadedId === source.id && !stopped) togglePlay();
        else playTrack(source.id);
      };
      attachPrewarm(row, source);
      els.list.appendChild(row);
    });
    // mini bar: visible while a track is loaded (playing or paused),
    // on every view, until Stop is pressed
    var showMini = !!track && !!loadedId && !stopped;
    els.mini.classList.toggle('hidden', !showMini);
    els.miniTitle.textContent = track ? displayTitle(track) : '';
    els.miniSub.textContent = playing ? 'Focus music · playing' : 'Focus music · paused';
    renderSearchResults();
    renderQueue();
    renderProgress();
    if (deps && deps.onPlayingChange) deps.onPlayingChange(playing);
  }
  function removeSource(id) {
    var wasCurrent = id === currentId;
    settings.sources = settings.sources.filter(function (s) { return s.id !== id; });
    queue = queue.filter(function (item) { return item.track.id !== id; });
    if (queueIndex() < 0) currentQueueId = null;
    delete streamCache[id];
    if (downloads && downloads.tracks) delete downloads.tracks[id];
    delete downloading[id];
    var b = bridge();
    if (b && typeof b.remove === 'function') {
      b.remove(id).catch(function () { /* file already gone */ });
    }
    if (wasCurrent) {
      stop();
      currentTrack = allTracks()[0] || null;
      currentId = currentTrack ? currentTrack.id : null;
    }
    persist(); render();
  }
  function addSource(title, url) {
    var cleanUrl = String(url || '').trim();
    var kind = classifySource(cleanUrl);
    if (kind.kind === 'invalid') { setStatus(kind.message); return false; }
    var videoId = youtubeVideoId(cleanUrl);
    if (settings.sources.some(function (s) {
      return s.url === cleanUrl || (videoId && youtubeVideoId(s.url) === videoId);
    })) {
      setStatus('That link is already in Your music.');
      return false;
    }
    var source = {
      id: videoId ? 'yt-' + videoId
        : 'src-' + Date.now().toString(36) + '-' + Math.floor(Math.random() * 1e6).toString(36),
      title: String(title || '').trim(),
      url: cleanUrl,
      duration: null,
      channel: '',
    };
    settings.sources.push(source);
    if (!currentTrack) setCurrent(source, null);
    persist(); render();
    if (kind.message) {
      setStatus('Saved, but note: ' + kind.message);
    } else if (bridge()) {
      downloadSource(source, false);
    } else {
      setStatus('Saved. Downloads happen inside the CozyInk app.');
    }
    return true;
  }

  /* ---------------- importing local files ---------------- */
  var importing = false;
  function handleImportResult(res) {
    if (!res || res.canceled) return;
    if (res.status === 'error') {
      setStatus('Could not import: ' + (res.message || 'something went wrong.'));
      return;
    }
    var added = 0, duplicates = 0;
    (res.imported || []).forEach(function (track) {
      if (!track || !track.id) return;
      if (!downloads) downloads = { tracks: {}, downloading: {} };
      if (track.url) {
        downloads.tracks[track.id] = { file: track.file, size: track.size, url: track.url };
      }
      if (settings.sources.some(function (x) { return x.id === track.id; })) {
        duplicates++;
        return;
      }
      var importedSource = {
        id: track.id, title: track.title || '', url: '',
        kind: 'imported', duration: null,
      };
      settings.sources.push(importedSource);
      if (!currentTrack) setCurrent(importedSource, null);
      added++;
    });
    var parts = [];
    if (added) parts.push('Imported ' + added + (added === 1 ? ' track' : ' tracks') +
      ' — plays offline now.');
    if (duplicates) parts.push(duplicates + (duplicates === 1 ? ' file was' : ' files were') +
      ' already in your music.');
    (res.errors || []).forEach(function (err) {
      parts.push((err.name ? '"' + err.name + '": ' : '') + err.message);
    });
    setStatus(parts.join(' ') || 'Nothing was imported.');
    if (added && deps && deps.toast) deps.toast('Imported — plays offline now');
    persist(); render();
  }
  async function runImport(action) {
    var b = bridge();
    if (!b || typeof action !== 'function') {
      setStatus('Importing audio files needs the CozyInk app.');
      return;
    }
    if (importing) return;
    importing = true;
    if (els.importBtn) els.importBtn.disabled = true;
    setStatus('Importing…');
    try {
      handleImportResult(await action(b));
    } catch (e) {
      setStatus('Could not import: ' + (e && e.message ? e.message : 'something went wrong.'));
    } finally {
      importing = false;
      if (els.importBtn) els.importBtn.disabled = false;
    }
  }

  /* ---------------- wiring ---------------- */
  function init(injected) {
    deps = injected || {};
    els = {
      list: $('music-list'), empty: $('music-empty'), status: $('music-status'),
      nowTitle: $('music-now-title'), nowSub: $('music-now-sub'),
      nowDisc: $('music-now-disc'), miniDisc: $('music-mini-disc'),
      shuffleBtn: $('music-shuffle'), loopBtn: $('music-loop'),
      playBtn: $('music-play'), prevBtn: $('music-prev'), nextBtn: $('music-next'),
      stopBtn: $('music-stop'), progress: $('music-progress'),
      timeCurrent: $('music-time-current'), timeTotal: $('music-time-total'),
      volume: $('music-volume'), volumeLabel: $('music-volume-label'),
      addTitle: $('music-add-title'), addUrl: $('music-add-url'), addBtn: $('music-add-btn'),
      searchInput: $('music-search-input'), searchBtn: $('music-search-btn'),
      searchResults: $('music-search-results'),
      queueList: $('music-queue'), queueEmpty: $('music-queue-empty'),
      queueHead: $('music-queue-head'), queueClear: $('music-queue-clear'),
      drop: $('music-drop'), importBtn: $('music-import-btn'),
      mini: $('music-mini'), miniTitle: $('music-mini-title'), miniSub: $('music-mini-sub'),
      miniPlay: $('music-mini-play'), miniNext: $('music-mini-next'),
      miniStop: $('music-mini-stop'), miniOpen: $('music-mini-open'),
    };
    if (!els.list) return;
    var b = bridge();
    if (b) {
      if (typeof b.onState === 'function') {
        b.onState(function (state) { downloads = state; render(); });
      }
      if (typeof b.onProgress === 'function') {
        b.onProgress(function (p) {
          if (!p || !p.id) return;
          if (p.stage === 'downloading') {
            downloading[p.id] = p.percent;
            var source = allTracks().find(function (s) { return s.id === p.id; });
            setStatus('Downloading "' + (source ? displayTitle(source) : 'track') + '"…' +
              (p.percent != null ? ' ' + p.percent + '%' : '') +
              (p.total ? ' (' + formatBytes(p.received) + ' of ' + formatBytes(p.total) + ')' : ''));
          }
          render();
        });
      }
    }
    els.playBtn.onclick = togglePlay;
    if (els.shuffleBtn) els.shuffleBtn.onclick = function () {
      settings.shuffle = !settings.shuffle;
      persist(); render();
    };
    if (els.loopBtn) els.loopBtn.onclick = function () {
      settings.loop = settings.loop === 'off' ? 'all'
        : settings.loop === 'all' ? 'one' : 'off';
      persist(); render();
    };
    els.prevBtn.onclick = function () {
      if (audio && loadedId && audio.currentTime > 3) {
        try { audio.currentTime = 0; } catch (e) { /* live stream */ }
        lastKnownTime = 0;
        renderProgress();
        return;
      }
      step(-1);
    };
    els.nextBtn.onclick = function () { step(1); };
    els.stopBtn.onclick = stop;
    els.miniPlay.onclick = togglePlay;
    els.miniNext.onclick = function () { step(1); };
    els.miniStop.onclick = stop;
    els.miniOpen.onclick = function () { if (deps.onOpenPanel) deps.onOpenPanel(); };
    els.volume.oninput = function () {
      settings.volume = Math.min(1, Math.max(0, Number(els.volume.value) / 100));
      if (audio) audio.volume = settings.volume;
      els.volumeLabel.textContent = Math.round(settings.volume * 100) + '%';
      persist();
    };
    els.progress.oninput = function () {
      var dur = effectiveDuration();
      if (isFinite(dur) && dur > 0) {
        els.timeCurrent.textContent =
          formatTime((Number(els.progress.value) / 1000) * dur);
      }
    };
    els.progress.onchange = function () {
      var dur = effectiveDuration();
      if (!audio || !isFinite(dur) || dur <= 0) return;
      var target = (Number(els.progress.value) / 1000) * dur;
      var track = current();
      var cached = track && streamCache[track.id];
      if (track && classifySource(track.url).kind === 'youtube' &&
          !downloadedFile(track) && cached && isStreamExpired(cached.expiresAt)) {
        streamAttempts = 0;
        streamYouTube(track, ++playSeq, { resumeAt: target, force: true });
        return;
      }
      try { audio.currentTime = target; } catch (e) { /* not seekable yet */ }
      lastKnownTime = target;
    };
    els.addBtn.onclick = function () {
      if (addSource(els.addTitle.value, els.addUrl.value)) {
        els.addTitle.value = '';
        els.addUrl.value = '';
      }
    };
    if (els.searchBtn) els.searchBtn.onclick = runSearch;
    if (els.searchInput) {
      els.searchInput.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') runSearch();
      });
    }
    if (els.queueClear) els.queueClear.onclick = clearQueue;
    if (els.importBtn) els.importBtn.onclick = function () {
      runImport(function (b) { return b.importPick(); });
    };
    if (els.drop) {
      ['dragenter', 'dragover'].forEach(function (name) {
        els.drop.addEventListener(name, function (e) {
          e.preventDefault();
          els.drop.classList.add('drag-over');
        });
      });
      ['dragleave', 'drop'].forEach(function (name) {
        els.drop.addEventListener(name, function () {
          els.drop.classList.remove('drag-over');
        });
      });
      els.drop.addEventListener('drop', function (e) {
        e.preventDefault();
        var b = bridge();
        var files = e.dataTransfer ? Array.from(e.dataTransfer.files || []) : [];
        if (!files.length) return;
        if (!b || typeof b.getPathForFile !== 'function') {
          setStatus('Importing audio files needs the CozyInk app.');
          return;
        }
        var paths = [];
        files.forEach(function (file) {
          try {
            var filePath = b.getPathForFile(file);
            if (filePath) paths.push(filePath);
          } catch (err) { /* not a real file: reported below */ }
        });
        if (!paths.length) {
          setStatus('Those do not look like audio files on this computer. ' +
           'Drag mp3, m4a, wav, ogg or flac files from Finder.');
          return;
        }
        runImport(function (bridgeApi) { return bridgeApi.importPaths(paths); });
      });
    }
    [els.addTitle, els.addUrl].forEach(function (input) {
      input.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') els.addBtn.click();
      });
    });
    render();
    load();
    loadDownloads();
  }

  var api = {
    init: init,
    /* screenshot/demo hook: seed sources without touching settings */
    _seedDemo: function (raw, playingId, downloadedState) {
      settings = normalizeMusic(raw);
      queue = [];
      currentQueueId = null;
      searchResults = (raw && Array.isArray(raw.searchResults) ? raw.searchResults : [])
        .map(normalizeQueueTrack).filter(Boolean);
      (raw && Array.isArray(raw.queue) ? raw.queue : []).forEach(function (t) {
        var track = normalizeQueueTrack(t);
        if (track) queue.push({ queueId: 'q-seed-' + queue.length, track: track });
      });
      currentId = playingId || settings.lastTrackId ||
        (queue.length ? queue[0].track.id
          : settings.sources.length ? settings.sources[0].id : null);
      var qItem = queue.find(function (item) { return item.track.id === currentId; });
      if (qItem) { currentQueueId = qItem.queueId; currentTrack = qItem.track; }
      else {
        currentTrack = settings.sources.find(function (x) { return x.id === currentId; }) || null;
      }
      loadedId = playingId || null;
      stopped = !playingId;
      if (downloadedState) downloads = downloadedState;
      render();
    },
    _seedDownloads: function (state) { downloads = state; render(); },
    _resolveUrl: resolveUrl,
    _classifySource: classifySource,
    _youtubeVideoId: youtubeVideoId,
    _normalizeMusic: normalizeMusic,
    _isImported: isImported,
    _formatTime: formatTime,
    _titleFromUrl: titleFromUrl,
    _classifySearchInput: classifySearchInput,
    _normalizeQueueTrack: normalizeQueueTrack,
    _queueNextIndex: queueNextIndex,
    _isStreamExpired: isStreamExpired,
    /* headless queue logic (harness): same ops the buttons call */
    _enqueue: enqueue,
    _removeFromQueue: removeFromQueue,
    _clearQueue: clearQueue,
    _prewarmStream: prewarmStream,
    _searchCacheSize: function () { return searchCacheOrder.length; },
    _queueState: function () {
      return {
        queue: queue.map(function (item) {
          return { queueId: item.queueId, track: item.track };
        }),
        currentQueueId: currentQueueId,
        currentId: currentId,
        loadedId: loadedId,
        stopped: stopped,
      };
    },
  };
  if (typeof window !== 'undefined') window.MacNotesMusic = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
