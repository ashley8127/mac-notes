/* MacNotes focus-music player (renderer).
   Opened from the pixel room's vinyl record crate. The core is a
   soundtrack (audio-only .opus, ~80kbps) that plays fully offline:
   bundled in the full build (renderer/music/*.opus), or downloaded
   once as the music pack into the userData cache on light installs
   (main/music-pack.js) so code updates never re-download it.
   Tracks resolve from the cache first, then the bundled copy. The owner can also add direct stream
   URLs (mp3/ogg/wav/m4a/aac/flac/opus, extensionless radio) as
   extra sources; YouTube / other embed pages and playlist files
   cannot play inside the app: they can still be saved, are badged
  "Unsupported", and clicking one explains why. Playback runs on
   one module-level HTMLAudio element, so it keeps going while
   navigating the app; a mini player bar (body level, outside every
   view) shows the current track with play/pause, next and stop.
   The vinyl disc spins in the panel, the mini bar and the room
   while music plays. User sources, volume, loop/shuffle and the
   last selected track persist in app settings (settings.json via
   Store.saveSettings({ music })), with a localStorage mirror as
   fallback when the bridge is unavailable. */
(function () {
 'use strict';

  /* ---------------- pure helpers (harness-tested) ---------------- */
  var EMBED_HOSTS = [
   'youtube.com', 'youtu.be', 'music.youtube.com',
   'open.spotify.com', 'spotify.com', 'soundcloud.com',
   'music.apple.com', 'bandcamp.com', 'vimeo.com', 'twitch.tv',
  ];
  /* Bundled soundtrack: audio-only opus files shipped in the app
     (renderer/music/), selected from the owner's links for variety
     within the size cap. Durations in seconds. */
  var BUNDLED_TRACKS = [
    { id: 'bundled-fountain', bundled: true, duration: 3709,
      title: 'Fountain of Belleau · Disc 1: Chanson of Justice and Impartiality',
      album: 'Genshin Impact · Fontaine OST',
      url: 'music/fountain-of-belleau-disc1.opus' },
    { id: 'bundled-nordic', bundled: true, duration: 2202,
      title: 'Where Roads Are Pledged to Cross · Disc 1: Nordic Spring',
      album: 'Genshin Impact OST',
      url: 'music/where-roads-disc1-nordic-spring.opus' },
    { id: 'bundled-snezhnaya', bundled: true, duration: 1785,
      title: 'Where Mercy Endures · Disc 4: Shifting Shadows, Wavering Minds',
      album: 'Genshin Impact · Snezhnaya OST',
      url: 'music/snezhnaya-disc4-shifting-shadows.opus' },
    { id: 'bundled-cantus', bundled: true, duration: 538,
      title: 'Cantus Aeternus · Disc 3: Balemoon Rising',
      album: 'Genshin Impact · Fontaine OST',
      url: 'music/cantus-aeternus-disc3-balemoon.opus' },
    { id: 'bundled-inazuma', bundled: true, duration: 1034,
      title: 'Realm of Tranquil Eternity · Disc 3: Battles of Inazuma',
      album: 'Genshin Impact · Inazuma OST',
      url: 'music/inazuma-disc3-battles.opus' },
    { id: 'bundled-undertale', bundled: true, duration: 4762,
      title: 'Cozy Undertale Piano Music with Relaxing Rain',
      album: 'Piano · for studying, work & sleep',
      url: 'music/undertale-piano-rain.opus' },
    { id: 'bundled-chinese-remix-cortis', bundled: true, duration: 4965,
      title: 'Playlist nhạc Trung remix x CORTIS',
      album: 'Chinese remix · CORTIS',
      url: 'music/chinese-remix-cortis.opus' },
    { id: 'bundled-calm-genshin', bundled: true, duration: 3785,
      title: '1+ hour calm Genshin impact music OST',
      album: 'Genshin Impact OST · calm compilation',
      url: 'music/calm-genshin-ost.opus' },
  ];
  function classifySource(rawUrl) {
    var url = String(rawUrl || '').trim();
    if (/^music\/[\w.-]+\.(opus|mp3|ogg|m4a|wav|flac)$/i.test(url)) {
      return { kind: 'audio', message: '' }; // bundled offline track
    }
    if (/^file:\/\/.*\.(opus|mp3|ogg|m4a|wav|flac)$/i.test(url)) {
      return { kind: 'audio', message: '' }; // cached music-pack track
    }
    var parsed;
    try { parsed = new URL(url); } catch (e) {
      return { kind: 'invalid', message: 'That does not look like a valid URL.' };
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return { kind: 'invalid', message: 'Music sources need an http(s) URL.' };
    }
    var host = parsed.hostname.toLowerCase().replace(/^www\./, '');
    var isYoutube = host === 'youtube.com' || host === 'youtu.be' ||
      host === 'music.youtube.com' || host.endsWith('.youtube.com');
    if (isYoutube) {
      return { kind: 'youtube', message: 'YouTube links cannot play inside MacNotes yet. ' +
       'Add a direct audio stream URL instead (mp3, ogg or a radio stream).' };
    }
    if (EMBED_HOSTS.some(function (h) { return host === h || host.endsWith('.' + h); })) {
      return { kind: 'embed', message: 'That site only offers an embed page, which cannot play ' +
       'inside MacNotes. Add a direct audio stream URL instead (mp3, ogg or a radio stream).' };
    }
    var path = parsed.pathname.toLowerCase();
    if (/\.(m3u8|m3u|pls)$/.test(path)) {
      return { kind: 'playlist', message: 'Playlist files (.m3u, .m3u8, .pls) are not supported. ' +
       'Open the playlist and add the direct stream URL inside it.' };
    }
    if (/\.(html?|php|aspx?)$/.test(path)) {
      return { kind: 'embed', message: 'That link is a web page, not an audio stream. ' +
       'Add a direct audio stream URL instead (mp3, ogg or a radio stream).' };
    }
    return { kind: 'audio', message: '' };
  }
  function titleFromUrl(rawUrl) {
    try {
      var parsed = new URL(String(rawUrl || '').trim());
      var last = parsed.pathname.split('/').filter(Boolean).pop() || '';
      var name = decodeURIComponent(last).replace(/\.[a-z0-9]{2,5}$/i, '')
        .replace(/[-_]+/g, ' ').trim();
      return name || parsed.hostname.replace(/^www\./, '');
    } catch (e) { return 'Music source'; }
  }
  function normalizeMusic(raw) {
    var music = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
    var sources = [];
    if (Array.isArray(music.sources)) {
      music.sources.slice(0, 100).forEach(function (s) {
        if (!s || typeof s !== 'object') return;
        var url = typeof s.url === 'string' ? s.url.trim() : '';
        if (!/^https?:\/\//i.test(url)) return;
        sources.push({
          id: typeof s.id === 'string' && s.id ? s.id : 'src-' + (sources.length + 1),
          title: typeof s.title === 'string' && s.title.trim() ? s.title.trim() : titleFromUrl(url),
          url: url,
        });
      });
    }
    var volume = typeof music.volume === 'number' && isFinite(music.volume)
      ? Math.min(1, Math.max(0, music.volume)) : 0.8;
    /* lastTrackId may name a bundled track, so it is not validated
       against the user source list here; the player falls back to
       the first track if the id is unknown. */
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
  /* Music-pack state from the main process: per bundled track,
     source is 'cache' (userData), 'bundled' (full build) or
     'missing' (light install, pack not downloaded yet). Null
     until loaded / when the bridge is unavailable (demo, tests):
     tracks then resolve to their bundled relative URL. */
  var pack = null;
  var packProgressText = '';

  function packBridge() {
    return (typeof window !== 'undefined' && window.macNotes && window.macNotes.music) || null;
  }
  function packTrack(track) {
    if (!pack || !track.bundled) return null;
    var file = track.url.split('/').pop();
    return (pack.tracks || []).find(function (t) { return t.file === file; }) || null;
  }
  /* Playable URL for a track, or null when a bundled track has not
     been downloaded yet. Cache wins over the bundled copy. */
  function resolveUrl(track) {
    var pt = packTrack(track);
    if (!pt) return track.url;
    if (pt.source === 'cache' && pt.url) return pt.url;
    if (pt.source === 'missing') return null;
    return track.url;
  }
  function formatBytes(n) {
    if (!n && n !== 0) return '';
    if (n < 1024 * 1024) return (n / 1024).toFixed(0) + ' KB';
    return (n / (1024 * 1024)).toFixed(0) + ' MB';
  }
  async function loadPack() {
    var bridge = packBridge();
    if (!bridge) return;
    try {
      pack = await bridge.getState();
      render();
    } catch (e) { /* older backend: bundled URLs still work */ }
  }
  async function downloadPack() {
    var bridge = packBridge();
    if (!bridge) return;
    packProgressText = 'Starting download...';
    render();
    try {
      var res = await bridge.downloadPack();
      if (res && res.status === 'error') {
        setStatus('Music pack download failed: ' + (res.message || 'try again.'));
      } else if (res) {
        pack = res;
        packProgressText = '';
        setStatus('');
        if (deps && deps.toast) deps.toast('Music pack ready - plays offline now');
      }
    } catch (e) {
      setStatus('Music pack download failed: ' + e.message);
    }
    packProgressText = '';
    loadPack();
  }

  function $(id) { return document.getElementById(id); }
  function allTracks() { return BUNDLED_TRACKS.concat(settings.sources); }
  function current() {
    return allTracks().find(function (s) { return s.id === currentId; }) || null;
  }
  function playable() {
    return allTracks().filter(function (s) {
      return classifySource(s.url).kind === 'audio' && resolveUrl(s);
    });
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
      ? settings.lastTrackId : BUNDLED_TRACKS[0].id;
    if (audio) audio.volume = settings.volume;
    render();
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
      setStatus('Could not play "' + (track ? track.title : 'that source') +
       '". Check the URL is a direct audio stream (mp3, ogg or radio).');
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
  function playTrack(id) {
    var track = allTracks().find(function (s) { return s.id === id; });
    if (!track) return;
    currentId = track.id;
    var kind = classifySource(track.url);
    if (kind.kind !== 'audio') {
      setStatus(kind.message);
      if (deps && deps.toast) deps.toast('That source cannot play inside MacNotes');
      persist(); render();
      return;
    }
    var url = resolveUrl(track);
    if (!url) {
      currentId = track.id;
      setStatus('That track is in the music pack, which is not downloaded yet. ' +
        'Downloading it once now - after that it plays offline.');
      persist(); render();
      downloadPack();
      return;
    }
    var a = ensureAudio();
    if (loadedId !== track.id) {
      a.src = url;
      loadedId = track.id;
    }
    stopped = false;
    setStatus('Loading "' + track.title + '"...');
    var promise = a.play();
    if (promise && promise.catch) {
      promise.catch(function () {
        setStatus('Could not play "' + track.title +
         '". Check the URL is a direct audio stream (mp3, ogg or radio).');
        render();
      });
    }
    persist(); render();
  }
  function togglePlay() {
    var track = current();
    if (!track) {
      var list = playable();
      if (list.length) playTrack(list[0].id);
      else setStatus('Add a music source first - paste a direct audio stream URL below.');
      return;
    }
    if (isPlaying()) { audio.pause(); render(); return; }
    playTrack(track.id);
  }
  function step(dir, auto) {
    var list = playable();
    if (!list.length) { if (!auto) setStatus('No playable sources yet.'); return; }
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
    els.nowTitle.textContent = track ? track.title : 'Nothing selected yet';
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
    if (els.pack) {
      var showPack = !!(pack && !pack.ready);
      els.pack.classList.toggle('hidden', !showPack);
      if (showPack && els.packText) {
        els.packText.textContent = 'This light install keeps the focus-music ' +
          'soundtrack separate so updates stay small. Download it once (' +
          formatBytes(pack.missingBytes || pack.totalBytes) +
          ') and it plays fully offline after that.';
      }
      if (els.packBtn) {
        els.packBtn.disabled = !!(pack && pack.downloading);
        els.packBtn.textContent = pack && pack.downloading
          ? 'Downloading...' : 'Download music pack';
      }
      if (els.packProgress) els.packProgress.textContent = packProgressText;
    }
    els.volume.value = String(Math.round(settings.volume * 100));
    els.volumeLabel.textContent = Math.round(settings.volume * 100) + '%';
    // track list
    els.list.innerHTML = '';
    els.empty.classList.add('hidden'); // bundled soundtrack is always there
    allTracks().forEach(function (source) {
      var kind = classifySource(source.url);
      var row = document.createElement('div');
      row.className = 'music-track' +
        (source.id === currentId ? ' active' : '') +
        (kind.kind !== 'audio' ? ' unsupported' : '');
      var disc = document.createElement('span');
      disc.className = 'music-disc' + (source.id === currentId && playing ? ' spinning' : '');
      disc.innerHTML = window.MNIcon('disc');
      var grow = document.createElement('div');
      grow.className = 'grow';
      var title = document.createElement('b');
      title.textContent = source.title;
      var sub = document.createElement('small');
      var pt = packTrack(source);
      sub.textContent = source.bundled
        ? source.album + (pt && pt.source === 'missing'
            ? ' · not downloaded yet · '
            : pt && pt.source === 'cache' ? ' · downloaded, offline · '
            : ' · bundled, offline · ') + formatTime(source.duration)
        : kind.kind === 'audio' ? source.url : kind.kind + ' link - cannot play in app';
      grow.append(title, sub);
      row.append(disc, grow);
      if (kind.kind !== 'audio') {
        var badge = document.createElement('span');
        badge.className = 'music-badge';
        badge.textContent = 'Unsupported';
        row.appendChild(badge);
      } else if (source.bundled && !resolveUrl(source)) {
        var dlBadge = document.createElement('span');
        dlBadge.className = 'music-badge';
        dlBadge.textContent = 'Not downloaded';
        row.appendChild(dlBadge);
      }
      if (!source.bundled) {
        var remove = document.createElement('button');
        remove.className = 'icon-btn music-remove';
        remove.title = 'Remove this source';
        remove.textContent = '×';
        remove.onclick = function (e) {
          e.stopPropagation();
          removeSource(source.id);
        };
        row.appendChild(remove);
      }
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
    els.miniTitle.textContent = track ? track.title : '';
    els.miniSub.textContent = playing ? 'Focus music · playing' : 'Focus music · paused';
    renderProgress();
    if (deps && deps.onPlayingChange) deps.onPlayingChange(playing);
  }
  function removeSource(id) {
    var wasCurrent = id === currentId;
    settings.sources = settings.sources.filter(function (s) { return s.id !== id; });
    if (wasCurrent) {
      stop();
      currentId = BUNDLED_TRACKS[0].id;
    }
    persist(); render();
  }
  function addSource(title, url) {
    var cleanUrl = String(url || '').trim();
    var kind = classifySource(cleanUrl);
    if (kind.kind === 'invalid') { setStatus(kind.message); return false; }
    if (settings.sources.some(function (s) { return s.url === cleanUrl; })) {
      setStatus('That source is already in the list.');
      return false;
    }
    var source = {
      id: 'src-' + Date.now().toString(36) + '-' + Math.floor(Math.random() * 1e6).toString(36),
      title: String(title || '').trim() || titleFromUrl(cleanUrl),
      url: cleanUrl,
    };
    settings.sources.push(source);
    if (!currentId) currentId = source.id;
    setStatus(kind.kind === 'audio' ? ''
      : 'Saved, but note: ' + kind.message);
    persist(); render();
    return true;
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
      pack: $('music-pack'), packText: $('music-pack-text'),
      packBtn: $('music-pack-btn'), packProgress: $('music-pack-progress'),
      mini: $('music-mini'), miniTitle: $('music-mini-title'), miniSub: $('music-mini-sub'),
      miniPlay: $('music-mini-play'), miniNext: $('music-mini-next'),
      miniStop: $('music-mini-stop'), miniOpen: $('music-mini-open'),
    };
    if (!els.list) return;
    if (els.packBtn) els.packBtn.onclick = downloadPack;
    var bridge = packBridge();
    if (bridge) {
      if (typeof bridge.onState === 'function') {
        bridge.onState(function (state) { pack = state; render(); });
      }
      if (typeof bridge.onProgress === 'function') {
        bridge.onProgress(function (p) {
          if (!p) return;
          if (p.stage === 'downloading') {
            packProgressText = 'Downloading... ' + (p.percent || 0) + '%' +
              (p.total ? ' (' + formatBytes(p.received) + ' of ' + formatBytes(p.total) + ')' : '');
          } else if (p.stage === 'installing-music') {
            packProgressText = 'Installing track ' + p.done + '/' + p.total + '...';
          } else if (p.message) {
            packProgressText = p.message;
          }
          if (els.packProgress) els.packProgress.textContent = packProgressText;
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
        if (deps.toast) deps.toast('Music source added ');
      }
    };
    [els.addTitle, els.addUrl].forEach(function (input) {
      input.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') els.addBtn.click();
      });
    });
    render();
    load();
    loadPack();
  }

  var api = {
    init: init,
    /* screenshot/demo hook: seed sources without touching settings */
    _seedDemo: function (raw, playingId) {
      settings = normalizeMusic(raw);
      currentId = playingId || settings.lastTrackId || BUNDLED_TRACKS[0].id;
      loadedId = playingId || null;
      stopped = !playingId;
      render();
    },
    _seedPack: function (state) { pack = state; render(); },
    _resolveUrl: resolveUrl,
    _bundledTracks: BUNDLED_TRACKS,
    _classifySource: classifySource,
    _normalizeMusic: normalizeMusic,
    _formatTime: formatTime,
    _titleFromUrl: titleFromUrl,
  };
  if (typeof window !== 'undefined') window.MacNotesMusic = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
