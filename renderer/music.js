/* CozyInk focus-music player (renderer).
   Opened from the pixel room's vinyl record crate / gramophone.
   There is no bundled soundtrack: the owner pastes a link — a
   YouTube video or a direct audio URL (mp3/ogg/wav/m4a/aac/flac/
   opus, extensionless radio) — and the app downloads the audio
   once into the app-data folder (main/user-music.js; YouTube via
   the yt-dlp bundled in the app, audio-only), then plays
   that local file fully offline. Removing a track deletes its
   downloaded file. Other embed pages (Spotify, SoundCloud, …)
   and playlist files cannot be downloaded: they can still be
   saved, are badged "Unsupported", and clicking one explains why.
   Audio files the owner already has can also be imported (drag-
   drop or the file picker): they are copied into the same folder
   and stored as sources with kind 'imported' and no URL; removing
   one deletes only the app copy, never the original.
   Playback runs on one module-level HTMLAudio element, so it
   keeps going while navigating the app; a mini player bar (body
   level, outside every view) shows the current track with
   play/pause, next and stop. The vinyl disc spins in the panel,
   the mini bar and the room while music plays. Sources, volume,
   loop/shuffle and the last selected track persist in app
   settings (settings.json via Store.saveSettings({ music })),
   with a localStorage mirror as fallback when the bridge is
   unavailable. */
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
       'video — a playlist or channel link cannot be downloaded.' };
    }
    if (EMBED_HOSTS.some(function (h) { return host === h || host.endsWith('.' + h); })) {
      return { kind: 'embed', message: 'That site cannot be downloaded inside ' +
       'CozyInk. Paste a YouTube link or a direct audio URL instead ' +
       '(mp3, ogg, m4a…).' };
    }
    var path = parsed.pathname.toLowerCase();
    if (/\.(m3u8|m3u|pls)$/.test(path)) {
      return { kind: 'playlist', message: 'Playlist files (.m3u, .m3u8, .pls) ' +
       'are not supported. Paste a YouTube link or the direct audio URL instead.' };
    }
    if (/\.(html?|php|aspx?)$/.test(path)) {
      return { kind: 'embed', message: 'That link is a web page, not audio. ' +
       'Paste a YouTube link or a direct audio URL instead (mp3, ogg, m4a…).' };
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

  function bridge() {
    return (typeof window !== 'undefined' && window.macNotes && window.macNotes.music) || null;
  }
  function downloadedFile(source) {
    if (!downloads || !source) return null;
    return (downloads.tracks || {})[source.id] || null;
  }
  /* Playable URL for a track: the downloaded local file when it is
     on this computer, else a direct audio URL streams as a fallback.
     A YouTube link has no playable URL until it is downloaded. */
  function resolveUrl(track) {
    var file = downloadedFile(track);
    if (file && file.url) return file.url;
    if (isImported(track)) return null;
    return classifySource(track.url).kind === 'audio' ? track.url : null;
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
    return allTracks().find(function (s) { return s.id === currentId; }) || null;
  }
  function playable() {
    return allTracks().filter(function (s) { return isDownloadable(s); });
  }
  function isPlaying() { return !!(audio && !audio.paused && !audio.ended); }

  /* ---------------- persistence ---------------- */
  function persist() {
    settings.lastTrackId = currentId;
    var payload = {
      sources: settings.sources, volume: settings.volume, lastTrackId: currentId,
      loop: settings.loop, shuffle: settings.shuffle,
    };
    try { localStorage.setItem('macnotes-music', JSON.stringify(payload)); } catch (e) { /* noop */ }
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
      delete downloading[source.id];
      setStatus('');
      if (deps && deps.toast) deps.toast('Downloaded — plays offline now');
      persist(); render();
      if (playAfter && currentId === source.id) playTrack(source.id);
      return true;
    } catch (e) {
      delete downloading[source.id];
      setStatus('Could not download "' + displayTitle(source) + '": ' + e.message +
        (/try again/i.test(e.message) ? '' : ' Tap the track to try again.'));
      render();
      /* A direct audio link can still stream while it is not
         downloaded; a YouTube link cannot. */
      if (playAfter && currentId === source.id &&
          classifySource(source.url).kind === 'audio') {
        playUrl(source, source.url);
      }
      return false;
    }
  }

  /* ---------------- playback ---------------- */
  function ensureAudio() {
    if (audio) return audio;
    audio = new Audio();
    audio.preload = 'none';
    audio.volume = settings.volume;
    audio.addEventListener('play', render);
    audio.addEventListener('pause', render);
    audio.addEventListener('playing', function () { setStatus(''); render(); });
    audio.addEventListener('waiting', function () { setStatus('Buffering...'); });
    audio.addEventListener('timeupdate', renderProgress);
    audio.addEventListener('durationchange', renderProgress);
    audio.addEventListener('loadedmetadata', renderProgress);
    audio.addEventListener('ended', function () {
      if (settings.loop === 'one' && currentId) { playTrack(currentId); return; }
      step(1, true);
    });
    audio.addEventListener('error', function () {
      if (!loadedId) return;
      var track = allTracks().find(function (s) { return s.id === loadedId; });
      setStatus('Could not play "' + (track ? displayTitle(track) : 'that source') +
       '". Check the link, or remove it and paste it again.');
      stopped = true;
      render();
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
  function playUrl(track, url) {
    var a = ensureAudio();
    if (loadedId !== track.id || a.src !== url) {
      a.src = url;
      loadedId = track.id;
    }
    stopped = false;
    setStatus('Loading "' + displayTitle(track) + '"...');
    var promise = a.play();
    if (promise && promise.catch) {
      promise.catch(function () {
        setStatus('Could not play "' + displayTitle(track) +
         '". Check the link, or remove it and paste it again.');
        render();
      });
    }
    persist(); render();
  }
  function playTrack(id) {
    var track = allTracks().find(function (s) { return s.id === id; });
    if (!track) return;
    currentId = track.id;
    if (isImported(track)) {
      var importedFile = downloadedFile(track);
      if (importedFile && importedFile.url) { playUrl(track, importedFile.url); return; }
      if (bridge() && !downloads) { // state not loaded yet: fetch, then retry once
        persist(); render();
        loadDownloads().then(function () { if (currentId === track.id) playTrack(track.id); });
        return;
      }
      setStatus('The copy of "' + displayTitle(track) + '" inside CozyInk is ' +
       'missing. Remove it and import the file again — your original is untouched.');
      persist(); render();
      return;
    }
    var kind = classifySource(track.url);
    if (kind.message) {
      setStatus(kind.message);
      if (deps && deps.toast) deps.toast('That source cannot play inside CozyInk');
      persist(); render();
      return;
    }
    var file = downloadedFile(track);
    if (file && file.url) { playUrl(track, file.url); return; }
    if (bridge()) {
      /* Not on this computer yet: download it first, then play the
         local file — after that it works offline. */
      persist(); render();
      downloadSource(track, true);
      return;
    }
    var url = resolveUrl(track);
    if (url) { playUrl(track, url); return; }
    setStatus('That track is not downloaded yet, and downloads need the CozyInk app.');
    persist(); render();
  }
  function togglePlay() {
    var track = current();
    if (!track) {
      var list = playable();
      if (list.length) playTrack(list[0].id);
      else setStatus('Add music first — paste a link below, or drag in audio files you already have.');
      return;
    }
    if (isPlaying()) { audio.pause(); render(); return; }
    playTrack(track.id);
  }
  function step(dir, auto) {
    var list = playable();
    if (!list.length) { if (!auto) setStatus('No playable tracks yet.'); return; }
    var idx = list.findIndex(function (s) { return s.id === currentId; });
    if (settings.shuffle && dir > 0 && list.length > 1) {
      var pick = idx;
      while (pick === idx) pick = Math.floor(Math.random() * list.length);
      playTrack(list[pick].id);
      return;
    }
    if (auto && settings.loop === 'off' && idx === list.length - 1) {
      stop(); // playlist finished, no loop
      return;
    }
    var next = list[(idx + dir + list.length) % list.length] || list[0];
    playTrack(next.id);
  }
  function stop() {
    if (audio) {
      audio.pause();
      try { audio.currentTime = 0; } catch (e) { /* live stream */ }
      audio.removeAttribute('src');
      audio.load();
    }
    loadedId = null;
    stopped = true;
    setStatus('');
    render();
  }

  /* ---------------- rendering ---------------- */
  function renderProgress() {
    if (!els.progress) return;
    var dur = audio ? audio.duration : NaN;
    var live = !(typeof dur === 'number' && isFinite(dur) && dur > 0);
    els.progress.disabled = live || !loadedId || !audio;
    els.progress.value = live || !loadedId || !audio ? 0
      : String(Math.round((audio.currentTime / dur) * 1000));
    els.timeCurrent.textContent = loadedId && audio ? formatTime(audio.currentTime) : '0:00';
    var known = current() && current().duration;
    els.timeTotal.textContent = !loadedId ? '--:--'
      : live ? (known ? formatTime(known) : 'Live') : formatTime(dur);
  }
  function render() {
    if (!els.list) return;
    var playing = isPlaying();
    var track = current();
    // now playing + transport
    els.nowTitle.textContent = track ? displayTitle(track) : 'Nothing selected yet';
    els.nowSub.textContent = playing ? 'Now playing'
      : loadedId && !stopped ? 'Paused' : 'Ready when you are';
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
        : settings.loop === 'all' ? 'Loop playlist' : 'Loop off';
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
        sub.textContent = 'YouTube · tap to download';
      } else {
        sub.textContent = source.url + ' · tap to download';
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
      } else if (!file) {
        var ndBadge = document.createElement('span');
        ndBadge.className = 'music-badge';
        ndBadge.textContent = imported ? 'Missing' : 'Not downloaded';
        row.appendChild(ndBadge);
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
      els.list.appendChild(row);
    });
    // mini bar: visible while a track is loaded (playing or paused),
    // on every view, until Stop is pressed
    var showMini = !!track && !!loadedId && !stopped;
    els.mini.classList.toggle('hidden', !showMini);
    els.miniTitle.textContent = track ? displayTitle(track) : '';
    els.miniSub.textContent = playing ? 'Focus music · playing' : 'Focus music · paused';
    renderProgress();
    if (deps && deps.onPlayingChange) deps.onPlayingChange(playing);
  }
  function removeSource(id) {
    var wasCurrent = id === currentId;
    settings.sources = settings.sources.filter(function (s) { return s.id !== id; });
    if (downloads && downloads.tracks) delete downloads.tracks[id];
    delete downloading[id];
    var b = bridge();
    if (b && typeof b.remove === 'function') {
      b.remove(id).catch(function () { /* file already gone */ });
    }
    if (wasCurrent) {
      stop();
      currentId = allTracks().length ? allTracks()[0].id : null;
    }
    persist(); render();
  }
  function addSource(title, url) {
    var cleanUrl = String(url || '').trim();
    var kind = classifySource(cleanUrl);
    if (kind.kind === 'invalid') { setStatus(kind.message); return false; }
    if (settings.sources.some(function (s) { return s.url === cleanUrl; })) {
      setStatus('That link is already in the list.');
      return false;
    }
    var source = {
      id: 'src-' + Date.now().toString(36) + '-' + Math.floor(Math.random() * 1e6).toString(36),
      title: String(title || '').trim(),
      url: cleanUrl,
      duration: null,
    };
    settings.sources.push(source);
    if (!currentId) currentId = source.id;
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
      settings.sources.push({
        id: track.id, title: track.title || '', url: '',
        kind: 'imported', duration: null,
      });
      if (!currentId) currentId = track.id;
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
    els.prevBtn.onclick = function () { step(-1); };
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
    els.progress.onchange = function () {
      if (!audio || !isFinite(audio.duration) || audio.duration <= 0) return;
      audio.currentTime = (Number(els.progress.value) / 1000) * audio.duration;
    };
    els.addBtn.onclick = function () {
      if (addSource(els.addTitle.value, els.addUrl.value)) {
        els.addTitle.value = '';
        els.addUrl.value = '';
      }
    };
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
      currentId = playingId || settings.lastTrackId ||
        (settings.sources.length ? settings.sources[0].id : null);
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
  };
  if (typeof window !== 'undefined') window.MacNotesMusic = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
