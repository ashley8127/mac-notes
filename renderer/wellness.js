/* MacNotes Journey panel (renderer) — achievement badges + mood diary.
 *
 * Badges unlock pixel-room decorations: this module asks the main
 * process (main/wellness.js) for the summary, hands the unlocked
 * decoration ids to PixelHome via deps.onDecorations. A new badge
 * never toasts: it puts a red dot on the Journey button and a NEW
 * label on the badge; clicking the badge goes to the room, pulses
 * its decoration, and only then clears dot/NEW (persisted main-side).
 * Activity hooks (record) are called from app.js
 * (notebook opened / page saved) and ai.js (flashcard reviewed); the
 * focus timer below feeds timer minutes. A future timer module can
 * call MacNotesWellness.record('timer', minutes) the same way.
 *
 * The mood diary is a daily smiley check-in with an optional note and
 * a month calendar. The home prompt is gentle and dismissible for the
 * rest of the day; nothing here ever nags twice. */
(function () {
  'use strict';

  var deps = null; // {el, toast, onDecorations, openJourney, onViewDecor, openModal, closeModal, onOpenRecentNotebook}
  var summary = null;
  var tab = 'badges'; // 'badges' | 'mood'
  var moodCursor = null; // Date at month start
  var moodSelected = null; // yyyy-mm-dd
  var moodMonth = null; // {entries, counts, average, moods}
  var timer = { totalSec: 25 * 60, leftSec: 25 * 60, running: false, interval: null, startedAt: null };

  var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December'];

  function bridge() {
    if (!window.macNotes || !window.macNotes.wellness) {
      throw new Error('Journey needs a newer version of MacNotes (wellness bridge missing).');
    }
    return window.macNotes.wellness;
  }
  async function call(method) {
    var args = Array.prototype.slice.call(arguments, 1);
    var res = await bridge()[method].apply(null, args);
    if (res && typeof res === 'object' && res.error) throw new Error(res.error);
    return res;
  }
  function el(tag, cls, text) { return deps.el(tag, cls, text); }
  function pad(n) { return String(n).padStart(2, '0'); }
  function dateKey(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function monthKey(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1); }

  function moodMeta(score) {
    var list = (summary && summary.moods) || (moodMonth && moodMonth.moods) || [];
    return list.find(function (m) { return m.score === score; }) || null;
  }

  /* Red dot on the Journey button only, while any badge is unseen. */
  function updateJourneyDot() {
    var btn = document.getElementById('btn-journey');
    if (!btn) return;
    var unseen = summary
      ? (summary.unseenBadges || (summary.badges || [])
          .filter(function (b) { return b.unseen; })
          .map(function (b) { return b.id; }))
      : [];
    var dot = btn.querySelector('.journey-dot');
    if (!dot) {
      dot = document.createElement('span');
      dot.className = 'journey-dot';
      dot.setAttribute('aria-hidden', 'true');
      btn.appendChild(dot);
    }
    dot.classList.toggle('hidden', !unseen.length);
    btn.classList.toggle('has-unseen-badge', !!unseen.length);
    if (unseen.length) btn.setAttribute('aria-label', 'Journey — new badge unlocked');
    else btn.removeAttribute('aria-label');
  }

  /* Clicking an unlocked badge: go to the room, pulse its decor,
     then mark just that badge seen (dot stays while others remain). */
  async function viewBadge(b) {
    if (deps && deps.onViewDecor) deps.onViewDecor(b.decor);
    else if (window.PixelHome && window.PixelHome.highlightDecor) {
      var panel = document.getElementById('zone-journey');
      if (panel) panel.classList.add('hidden');
      var backdrop = document.getElementById('panel-backdrop');
      if (backdrop) backdrop.classList.add('hidden');
      window.PixelHome.highlightDecor(b.decor);
    }
    if (!b.unseen) return;
    try { applySummary(await call('markBadgeSeen', b.id), true); }
    catch (e) { /* still unseen: dot + NEW stay for another try */ }
  }

  /* Apply a fresh summary: room decorations + Journey dot + prompt.
     No unlock toast, ever (owner 0.7.11). */
  function applySummary(next, quiet) {
    if (!next) return;
    summary = next;
    if (deps && deps.onDecorations) deps.onDecorations(next.decorations || [], next.decorState || null);
    updateJourneyDot();
    renderPrompt();
    var panel = document.getElementById('journey-body');
    if (panel && !document.getElementById('zone-journey').classList.contains('hidden')) {
      renderPanel();
    }
  }

  async function refresh(quiet) {
    try {
      var next = await call('summary');
      applySummary(next, quiet);
      return next;
    } catch (e) { return null; }
  }

  /* Fire-and-forget activity hook for app.js / ai.js. */
  function record(kind, value) {
    call('record', kind, value).then(function (next) { applySummary(next); })
      .catch(function () { /* achievements must never break studying */ });
  }

  /* ---------------- gentle mood prompt ---------------- */
  function renderPrompt() {
    var box = document.getElementById('mood-prompt');
    if (!box || !summary) return;
    var show = !summary.moodToday && !summary.moodPromptDismissed;
    box.classList.toggle('hidden', !show);
    if (!show || box.dataset.built) return;
    box.dataset.built = '1';
    box.innerHTML = '';
 box.appendChild(el('span','mood-prompt-text','How are you feeling today?'));
    var faces = el('span', 'mood-prompt-faces');
    (summary.moods || []).forEach(function (m) {
      var btn = el('button', 'mood-face-btn'); btn.innerHTML = window.MNIcon(m.face);
      btn.title = m.label;
      btn.setAttribute('aria-label', 'Mood: ' + m.label);
      btn.onclick = async function () {
        try {
          var next = await call('setMood', summary.today, m.score, '');
          applySummary(next);
          deps.toast('Mood saved — ' + m.label.toLowerCase() + ' day noted.');
        } catch (e) { deps.toast(e.message); }
      };
      faces.appendChild(btn);
    });
    box.appendChild(faces);
    var open = el('button', 'mood-prompt-open', 'Diary');
    open.title = 'Open the mood diary';
    open.onclick = function () { if (deps.openJourney) deps.openJourney('mood'); };
    box.appendChild(open);
    var dismiss = el('button', 'mood-prompt-dismiss', '×');
    dismiss.title = 'Not today';
    dismiss.setAttribute('aria-label', 'Dismiss mood prompt for today');
    dismiss.onclick = async function () {
      box.classList.add('hidden');
      try { await call('dismissMoodPrompt'); if (summary) summary.moodPromptDismissed = true; }
      catch (e) { /* the prompt is already hidden for this session */ }
    };
    box.appendChild(dismiss);
  }

  /* ---------------- focus timer ---------------- */
  function fmtClock(sec) {
    return pad(Math.floor(sec / 60)) + ':' + pad(sec % 60);
  }
  function paintTimer() {
    var label = document.getElementById('journey-timer-clock');
    if (label) label.textContent = fmtClock(Math.max(0, timer.leftSec));
    var btn = document.getElementById('journey-timer-toggle');
    if (btn) btn.textContent = timer.running ? 'Pause' : (timer.leftSec < timer.totalSec ? 'Resume' : 'Start focus');
  }
  function stopTimerInterval() {
    if (timer.interval) clearInterval(timer.interval);
    timer.interval = null;
    timer.running = false;
  }
  async function finishTimer(completed) {
    var elapsedMin = Math.round(((timer.totalSec - timer.leftSec) / 60) * 10) / 10;
    stopTimerInterval();
    timer.leftSec = timer.totalSec;
    paintTimer();
    if (elapsedMin >= 1) {
      try {
        var next = await call('record', 'timer', elapsedMin);
        applySummary(next);
        deps.toast(completed
 ?'Focus session done —'+ elapsedMin +'minutes logged.'
          : 'Focus time logged: ' + elapsedMin + ' minutes.');
      } catch (e) { deps.toast(e.message); }
    } else if (!completed) {
      deps.toast('Timer reset — sessions of a minute or more are logged.');
    }
  }
  function toggleTimer() {
    if (timer.running) { stopTimerInterval(); paintTimer(); return; }
    timer.running = true;
    timer.interval = setInterval(function () {
      timer.leftSec--;
      if (timer.leftSec <= 0) { timer.leftSec = 0; paintTimer(); finishTimer(true); return; }
      paintTimer();
    }, 1000);
    paintTimer();
  }

  /* ---------------- panel: badges ---------------- */
  function statChip(icon, value, label) {
    var chip = el('div', 'journey-stat');
    var ic = el('span', 'journey-stat-icon'); ic.innerHTML = window.MNIcon(icon); chip.appendChild(ic);
    var body = el('div');
    body.appendChild(el('b', null, String(value)));
    body.appendChild(el('small', null, label));
    chip.appendChild(body);
    return chip;
  }

  function renderBadges(body) {
    var stats = summary.stats;
    var chips = el('div', 'journey-stats');
    chips.append(
 statChip('flame', stats.currentStreak,'day streak'),
 statChip('calendar', stats.studyDays,'study days'),
 statChip('paper', stats.pages,'pages'),
 statChip('cards', stats.flashcards,'flashcards'),
      statChip('timer', stats.timerHours + 'h', 'focus time'),
 statChip('heart', stats.moodDays,'mood check-ins'),
    );
    body.appendChild(chips);
    body.appendChild(el('p', 'muted small',
      'Unlocked badges place a decoration in your library room — click the ' +
      'decoration there to use it, or Store it here to tuck it away ' +
      '(your badge stays). Keep studying — the room grows with you.'));

    var grid = el('div', 'badge-grid');
    summary.badges.forEach(function (b) {
      var card = el('div', 'badge-card' + (b.unlocked ? ' unlocked' : ' locked') +
        (b.unseen ? ' unseen' : ''));
 var bi = el('div','badge-icon'); bi.innerHTML = window.MNIcon(b.unlocked ? b.icon : 'lock'); card.appendChild(bi);
      var text = el('div', 'badge-text');
      var nameRow = el('span', 'badge-name-row');
      nameRow.appendChild(el('b', null, b.name));
      if (b.unseen) nameRow.appendChild(el('span', 'badge-new', 'NEW'));
      text.appendChild(nameRow);
      text.appendChild(el('small', 'muted',
        b.unlocked
          ? (b.stored
            ? 'Stored — ' + b.decorName + ' is tucked away. Your badge stays yours.'
            : 'In your room — ' + b.decorName + '. Click it there to use it.')
          : b.value + ' / ' + b.target + ' ' + b.unit + ' · unlocks ' + b.decorName));
      var track = el('div', 'badge-progress');
      var fill = el('div', 'badge-progress-fill');
      fill.style.width = Math.round(b.progress * 100) + '%';
      track.appendChild(fill);
      text.appendChild(track);
      card.appendChild(text);
      if (b.unlocked) {
        var placeBtn = el('button', 'pill-btn badge-place-btn', b.stored ? 'Place' : 'Store');
        placeBtn.title = b.stored ? 'Put it back in your room' : 'Tuck it away (badge kept)';
        placeBtn.onclick = async function (e) {
          e.stopPropagation();
          try {
            applySummary(await call('setDecorStored', b.decor, !b.stored), true);
            deps.toast(b.stored ? 'Placed back in your room' : 'Stored — badge kept');
          } catch (err) { deps.toast(err.message); }
        };
        card.appendChild(placeBtn);
        if (!b.stored) {
          card.classList.add('badge-clickable');
          card.title = 'See it in your room';
          card.setAttribute('role', 'button');
          card.tabIndex = 0;
          card.onclick = function () { viewBadge(b); };
          card.onkeydown = function (e) {
            if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); viewBadge(b); }
          };
        }
      }
      grid.appendChild(card);
    });
    body.appendChild(grid);

    /* focus timer */
    var timerBox = el('div', 'journey-timer');
    timerBox.appendChild(el('h3', null, 'Focus timer'));
    timerBox.appendChild(el('p', 'muted small',
      'Focus minutes count toward the timer badges (and their lamp shade, hanging plant and fairy lights).'));
    var row = el('div', 'row-gap journey-timer-row');
    [15, 25, 45].forEach(function (mins) {
      var preset = el('button', 'choice' + (timer.totalSec === mins * 60 ? ' selected' : ''), mins + ' min');
      preset.onclick = function () {
        stopTimerInterval();
        timer.totalSec = mins * 60;
        timer.leftSec = timer.totalSec;
        renderPanel();
      };
      row.appendChild(preset);
    });
    var clock = el('span', 'journey-timer-clock', fmtClock(timer.leftSec));
    clock.id = 'journey-timer-clock';
    row.appendChild(clock);
    var toggle = el('button', 'pill-btn solid', timer.running ? 'Pause' : 'Start focus');
    toggle.id = 'journey-timer-toggle';
    toggle.onclick = toggleTimer;
    row.appendChild(toggle);
    var done = el('button', 'pill-btn', 'Finish & log');
    done.onclick = function () { finishTimer(false); };
    row.appendChild(done);
    timerBox.appendChild(row);
    body.appendChild(timerBox);
  }

  /* ---------------- panel: mood diary ---------------- */
  async function loadMoodMonth() {
    try { moodMonth = await call('moodMonth', monthKey(moodCursor)); }
    catch (e) { moodMonth = { entries: [], counts: {}, average: null, moods: summary ? summary.moods : [] }; }
  }

  function renderMood(body) {
    var head = el('div', 'mood-head');
    var prev = el('button', 'icon-btn', '‹');
    prev.title = 'Previous month';
    prev.onclick = async function () { moodCursor.setMonth(moodCursor.getMonth() - 1); await loadMoodMonth(); renderPanel(); };
    var title = el('b', 'mood-title', MONTHS[moodCursor.getMonth()] + ' ' + moodCursor.getFullYear());
    var next = el('button', 'icon-btn', '›');
    next.title = 'Next month';
    next.onclick = async function () { moodCursor.setMonth(moodCursor.getMonth() + 1); await loadMoodMonth(); renderPanel(); };
    head.append(prev, title, next);
    if (moodMonth && moodMonth.average != null) {
      var avg = moodMeta(Math.round(moodMonth.average));
      head.appendChild(el('span', 'muted small',
        'average ' + moodMonth.average + ' / 5'));
    }
    body.appendChild(head);

    var byDate = {};
    (moodMonth ? moodMonth.entries : []).forEach(function (e) { byDate[e.date] = e; });
    var weekdays = el('div', 'cal-weekdays');
    ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].forEach(function (d) {
      weekdays.appendChild(el('span', null, d));
    });
    body.appendChild(weekdays);
    var grid = el('div', 'cal-grid mood-grid');
    var first = new Date(moodCursor.getFullYear(), moodCursor.getMonth(), 1);
    var startOffset = (first.getDay() + 6) % 7;
    var today = summary ? summary.today : dateKey(new Date());
    for (var i = 0; i < 42; i++) {
      var d = new Date(moodCursor.getFullYear(), moodCursor.getMonth(), 1 - startOffset + i);
      var key = dateKey(d);
      var entry = byDate[key];
      var meta = entry ? moodMeta(entry.score) : null;
      var btn = el('button', 'cal-day mood-day' +
        (d.getMonth() !== moodCursor.getMonth() ? ' other' : '') +
        (key === today ? ' today' : '') +
        (key === moodSelected ? ' selected' : ''));
      if (meta) btn.style.background = meta.color;
      btn.appendChild(el('span', 'mood-day-num', String(d.getDate())));
      if (meta) { var mf = el('span', 'mood-day-face'); mf.innerHTML = window.MNIcon(meta.face); btn.appendChild(mf); }
      if (entry && entry.note) btn.title = entry.note;
      (function (k) {
        btn.onclick = function () { moodSelected = k; renderPanel(); };
      })(key);
      grid.appendChild(btn);
    }
    body.appendChild(grid);

    /* check-in editor for the selected day */
    var editor = el('div', 'mood-editor');
    var selDate = new Date(moodSelected + 'T00:00:00');
    editor.appendChild(el('h3', null,
      (moodSelected === today ? 'Today' : selDate.getDate() + ' ' + MONTHS[selDate.getMonth()]) +
      ' — how was it?'));
    var current = byDate[moodSelected] || null;
    var picked = current ? current.score : null;
    var faces = el('div', 'mood-faces');
    var faceBtns = [];
    ((summary && summary.moods) || []).forEach(function (m) {
      var btn = el('button', 'mood-face-choice' + (picked === m.score ? ' selected' : ''));
      btn.style.background = m.color;
      var mfb = el('span', 'mood-face-big'); mfb.innerHTML = window.MNIcon(m.face); btn.appendChild(mfb);
      btn.appendChild(el('small', null, m.label));
      btn.onclick = function () {
        picked = m.score;
        faceBtns.forEach(function (b, idx) {
          b.classList.toggle('selected', summary.moods[idx].score === picked);
        });
      };
      faceBtns.push(btn);
      faces.appendChild(btn);
    });
    editor.appendChild(faces);
    var note = el('textarea', 'mood-note');
    note.rows = 2;
    note.placeholder = 'A little note for this day (optional)…';
    note.value = current ? current.note || '' : '';
    editor.appendChild(note);
    var actions = el('div', 'row-gap');
    var save = el('button', 'pill-btn solid', 'Save check-in');
    save.onclick = async function () {
 if (!picked) { deps.toast('Pick a face first'); return; }
      try {
        var nextSummary = await call('setMood', moodSelected, picked, note.value);
        await loadMoodMonth();
        applySummary(nextSummary);
 deps.toast('Mood saved');
      } catch (e) { deps.toast(e.message); }
    };
    actions.appendChild(save);
    if (current) {
      var clear = el('button', 'pill-btn danger', 'Clear this day');
      clear.onclick = async function () {
        try {
          var nextSummary = await call('setMood', moodSelected, 0, '');
          await loadMoodMonth();
          applySummary(nextSummary);
          deps.toast('Check-in cleared');
        } catch (e) { deps.toast(e.message); }
      };
      actions.appendChild(clear);
    }
    editor.appendChild(actions);
    body.appendChild(editor);
  }

  /* ---------------- decor clicks in the room (1.1) ---------------- */
  var GLOW_NAMES = { 'pink-lamp-shade': 'Lamp shade', 'fairy-lights': 'Fairy lights',
    'window-garland': 'Window garland', 'sun-catcher': 'Sun-catcher' };
  var PLANT_NAMES = { 'sprout': 'Sprout', 'monstera': 'Monstera',
    'hanging-plant': 'Hanging plant' };

  function mimeFromName(name) {
    var ext = String(name || '').split('.').pop().toLowerCase();
    return { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg',
      webp: 'image/webp', gif: 'image/gif' }[ext] || 'image/png';
  }

  function wallArtModal() {
    if (!deps.openModal) return;
    var modal = deps.openModal('Framed picture',
      'Your own photo can hang in the room frame.');
    var photo = summary && summary.decorState && summary.decorState.wallArt;
    var img = null;
    if (photo) {
      img = document.createElement('img');
      img.src = photo; img.alt = 'Your framed picture';
      img.className = 'wall-art-preview';
      modal.body.appendChild(img);
    } else {
      modal.body.appendChild(el('p', 'muted',
        'Right now the frame holds the painted hills. Choose a photo of ' +
        'your own and it will hang in your room instead.'));
    }
    var choose = el('button', 'pill-btn solid', photo ? 'Change photo' : 'Choose photo');
    choose.onclick = async function () {
      try {
        var res = await window.macNotes.dialog.openImage();
        if (!res || res.canceled) return;
        var dataUrl = 'data:' + mimeFromName(res.name) + ';base64,' + res.dataBase64;
        applySummary(await call('setWallArt', dataUrl), true);
        deps.toast('Photo hung in your room');
        wallArtModal();
      } catch (e) { deps.toast(e.message); }
    };
    modal.actions.appendChild(choose);
    if (img) {
      var zoom = el('button', 'pill-btn', 'Zoom');
      zoom.onclick = function () {
        var big = img.classList.toggle('zoomed');
        zoom.textContent = big ? 'Shrink' : 'Zoom';
      };
      modal.actions.appendChild(zoom);
      var remove = el('button', 'pill-btn', 'Remove photo');
      remove.onclick = async function () {
        try {
          applySummary(await call('clearWallArt'), true);
          deps.toast('Back to the painted hills');
          wallArtModal();
        } catch (e) { deps.toast(e.message); }
      };
      modal.actions.appendChild(remove);
    }
    var close = el('button', 'pill-btn', 'Close');
    close.onclick = function () { if (deps.closeModal) deps.closeModal(); };
    modal.actions.appendChild(close);
  }

  function trophyModal() {
    if (!deps.openModal || !summary) return;
    var stats = summary.stats;
    var unlocked = summary.badges.filter(function (b) { return b.unlocked; }).length;
    var modal = deps.openModal('Your trophy',
      'Everything you have earned so far — keep going.');
    var chips = el('div', 'journey-stats');
    chips.append(
      statChip('timer', stats.timerHours + 'h', 'focus time'),
      statChip('paper', stats.pages, 'pages'),
      statChip('trophy', unlocked + ' / ' + summary.badges.length, 'badges'),
      statChip('flame', stats.currentStreak, 'day streak'),
      statChip('calendar', stats.studyDays, 'study days'),
      statChip('cards', stats.flashcards, 'flashcards'));
    modal.body.appendChild(chips);
    var close = el('button', 'pill-btn solid', 'Close');
    close.onclick = function () { if (deps.closeModal) deps.closeModal(); };
    modal.actions.appendChild(close);
  }

  async function decorClicked(id) {
    try {
      if (PLANT_NAMES[id]) {
        var next = await call('waterPlant', id);
        applySummary(next, true);
        var w = next.watered || {};
        deps.toast(w.alreadyToday
          ? PLANT_NAMES[id] + ' is already watered today — growth stage ' + w.stage + ' of 3'
          : 'Watered the ' + PLANT_NAMES[id].toLowerCase() +
            ' — growth stage ' + w.stage + ' of 3');
      } else if (GLOW_NAMES[id]) {
        var glowNext = await call('toggleDecorGlow', id);
        applySummary(glowNext, true);
        deps.toast(GLOW_NAMES[id] + (glowNext.glowOn ? ' glow on' : ' glow off'));
      } else if (id === 'wall-art') {
        if (!summary) await refresh(true);
        wallArtModal();
      } else if (id === 'trophy') {
        if (!summary) await refresh(true);
        trophyModal();
      } else if (id === 'book-stack') {
        var title = deps.onOpenRecentNotebook ? deps.onOpenRecentNotebook() : null;
        if (!title) deps.toast('No notebooks yet — create one from a bookcase');
      } else if (id === 'cat-toy') {
        deps.toast('The cat pounces on the yarn');
      } else if (id === 'star-cushion' || id === 'star-rug') {
        deps.toast('The cat curls up for a nap — click again to send her back');
      }
    } catch (e) { deps.toast(e.message); }
  }

  /* ---------------- panel shell ---------------- */
  function renderPanel() {
    var body = document.getElementById('journey-body');
    if (!body) return;
    body.innerHTML = '';
    if (!summary) {
      body.appendChild(el('p', 'muted', 'Loading your journey…'));
      return;
    }
    var tabs = el('div', 'row-gap journey-tabs');
 [['badges','Badges'], ['mood','Mood diary']].forEach(function (pair) {
      var btn = el('button', 'choice' + (tab === pair[0] ? ' selected' : ''), pair[1]);
      btn.onclick = async function () {
        tab = pair[0];
        if (tab === 'mood') await loadMoodMonth();
        renderPanel();
      };
      tabs.appendChild(btn);
    });
    body.appendChild(tabs);
    if (tab === 'mood') renderMood(body);
    else renderBadges(body);
  }

  async function openPanel(which) {
    if (which === 'mood' || which === 'badges') tab = which;
    await refresh(true);
    if (tab === 'mood') await loadMoodMonth();
    renderPanel();
  }

  function init(injected) {
    deps = injected;
    var now = new Date();
    moodCursor = new Date(now.getFullYear(), now.getMonth(), 1);
    moodSelected = dateKey(now);
    refresh(true);
  }

  window.MacNotesWellness = {
    init: init,
    openPanel: openPanel,
    refresh: refresh,
    record: record,
    decorClicked: decorClicked,
    _internals: { dateKey: dateKey, monthKey: monthKey, fmtClock: fmtClock },
  };
})();
