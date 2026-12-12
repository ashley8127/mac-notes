/* MacNotes flashcard study + spaced repetition (renderer).
   Decks are persistent (main/cards.js): cards saved from AI flashcards
   or typed by hand, graded again/hard/good/easy (Know = good,
   Don't know = again) and scheduled SM-2-lite. Study session: 3D flip
   card, drag/swipe (right = Know, left = Don't know; on an already
   graded card swipe just browses prev/next), full keyboard control.
   Also: due counts, review-queue list, reminder + quiet-hours settings. */
(function () {
  'use strict';
  var deps = null;
  var el = null;

  function bridge() {
    if (!window.macNotes || !window.macNotes.cards) {
      throw new Error('Flashcards need a newer version of MacNotes (cards bridge missing).');
    }
    return window.macNotes.cards;
  }
  async function call(method) {
    var args = Array.prototype.slice.call(arguments, 1);
    var res = await bridge()[method].apply(null, args);
    if (res && typeof res === 'object' && res.error) throw new Error(res.error);
    return res;
  }

  function dueLabel(iso) {
    var t = Date.parse(iso);
    if (Number.isNaN(t)) return '';
    var diff = t - Date.now();
    if (diff <= 0) return 'due now';
    var mins = Math.round(diff / 60000);
    if (mins < 60) return 'in ' + mins + ' min';
    var hours = Math.round(mins / 60);
    if (hours < 24) return 'in ' + hours + ' h';
    var days = Math.round(hours / 24);
    return days === 1 ? 'tomorrow' : 'in ' + days + ' days';
  }

  /* Notebook-header Study button badge: "🃏 Study · 12 due". */
  async function refreshBadge() {
    var btn = document.getElementById('btn-study');
    if (!btn) return;
    try {
      var state = await call('getState');
      var due = state.summary.due;
      btn.textContent = due > 0 ? '🃏 Study · ' + due + ' due' : '🃏 Study';
      btn.classList.toggle('study-due', due > 0);
    } catch (e) { /* older backend: leave the plain label */ }
  }

  /* Called by ai.js: save a generated set into this notebook's deck. */
  async function saveAiCards(cards) {
    var ctx = deps.getContext();
    if (!ctx) throw new Error('Open a notebook first');
    var res = await call('addCards', {
      bcId: ctx.bcId, nbId: ctx.nbId, notebookTitle: ctx.title,
      source: 'ai', cards: cards,
    });
    refreshBadge();
    return res;
  }

  /* ---------------- study home modal ---------------- */
  async function openStudy() {
    var modal = deps.openModal('🃏 Flashcards & review',
      'Cards come back when they are due — grade honestly and the schedule does the rest.', true);
    var body = modal.body;
    body.appendChild(el('p', 'muted', 'Loading your decks…'));
    var close = el('button', 'pill-btn', 'Close');
    close.onclick = deps.closeModal;
    modal.actions.appendChild(close);
    try {
      var state = await call('getState');
      renderHome(modal, state);
    } catch (err) {
      body.innerHTML = '';
      body.appendChild(el('p', 'muted', '⚠️ ' + err.message));
    }
  }

  function statChip(label, value) {
    var chip = el('div', 'study-stat');
    chip.appendChild(el('b', null, String(value)));
    chip.appendChild(el('span', null, label));
    return chip;
  }

  function renderHome(modal, state) {
    var body = modal.body;
    body.innerHTML = '';
    var summary = state.summary;
    var ctx = deps.getContext();

    var stats = el('div', 'study-stats');
    stats.append(
      statChip('due now', summary.due),
      statChip('new cards', summary.fresh),
      statChip('total cards', summary.total),
      statChip('next due', summary.nextDueAt ? dueLabel(summary.nextDueAt) : '—'));
    body.appendChild(stats);

    var actions = el('div', 'row-gap ai-actions');
    var reviewBtn = el('button', 'pill-btn solid',
      summary.due > 0 ? '▶ Review ' + summary.due + ' due card' + (summary.due === 1 ? '' : 's') : '▶ Review due cards');
    reviewBtn.disabled = summary.due === 0;
    reviewBtn.onclick = function () { startSession(modal, state, null); };
    actions.appendChild(reviewBtn);
    if (ctx) {
      var deckCards = state.cards.filter(function (c) { return c.nbId === ctx.nbId; });
      var nbBtn = el('button', 'pill-btn', 'Study “' + ctx.title + '” (' + deckCards.length + ')');
      nbBtn.disabled = deckCards.length === 0;
      nbBtn.title = 'Study every card in this notebook, due or not';
      nbBtn.onclick = function () { startSession(modal, state, ctx.nbId, true); };
      actions.appendChild(nbBtn);
    }
    var addBtn = el('button', 'pill-btn', '＋ Add a card');
    addBtn.onclick = function () { renderAddCard(modal, state); };
    actions.appendChild(addBtn);
    body.appendChild(actions);

    if (!state.cards.length) {
      body.appendChild(el('div', 'ai-empty',
        'No flashcards yet. Open a notebook, tap ✨ AI → Flashcards & quiz, then “Save deck” — or add cards by hand with ＋ Add a card.'));
    }

    /* decks */
    if (summary.decks.length) {
      body.appendChild(el('h4', 'ai-heading', 'Decks'));
      var deckList = el('div', 'study-deck-list');
      summary.decks.forEach(function (deck) {
        var row = el('div', 'study-deck-row');
        var grow = el('div', 'grow');
        grow.appendChild(el('b', null, deck.notebookTitle));
        grow.appendChild(el('small', null,
          deck.total + ' cards · ' + deck.due + ' due'));
        var study = el('button', null, deck.due > 0 ? 'Review due' : 'Study all');
        study.onclick = function () { startSession(modal, state, deck.nbId, deck.due === 0); };
        var del = el('button', null, '🗑');
        del.title = 'Delete this deck';
        del.onclick = async function () {
          if (!window.confirm('Delete all ' + deck.total + ' cards in “' + deck.notebookTitle + '”?')) return;
          try {
            await call('deleteDeck', deck.nbId);
            refreshBadge();
            renderHome(modal, await call('getState'));
            deps.toast('Deck deleted');
          } catch (err) { deps.toast(err.message); }
        };
        row.append(grow, study, del);
        deckList.appendChild(row);
      });
      body.appendChild(deckList);
    }

    /* review queue */
    var dueCards = state.cards
      .filter(function (c) { return Date.parse(c.srs.dueAt) <= Date.now(); })
      .sort(function (a, b) { return Date.parse(a.srs.dueAt) - Date.parse(b.srs.dueAt); });
    if (dueCards.length) {
      body.appendChild(el('h4', 'ai-heading', 'Review queue (' + dueCards.length + ' due)'));
      var queue = el('div', 'study-queue');
      dueCards.slice(0, 50).forEach(function (card) {
        var row = el('div', 'study-queue-row');
        row.appendChild(el('span', 'study-queue-front', card.front));
        row.appendChild(el('span', 'muted small',
          card.notebookTitle + ' · ' + (card.srs.reviews === 0 ? 'new' : dueLabel(card.srs.dueAt))));
        queue.appendChild(row);
      });
      if (dueCards.length > 50) {
        queue.appendChild(el('p', 'muted small', '…and ' + (dueCards.length - 50) + ' more'));
      }
      body.appendChild(queue);
    }

    /* reminder + quiet hours */
    body.appendChild(el('h4', 'ai-heading', 'Due reminders'));
    var settingsRow = el('div', 'row-gap study-settings');
    var remindLabel = el('label', 'study-check');
    var remindCheck = el('input'); remindCheck.type = 'checkbox';
    remindCheck.checked = !!state.settings.remindersEnabled;
    remindLabel.append(remindCheck, document.createTextNode(' Notify me once a day when cards are due'));
    var quietStart = el('input'); quietStart.type = 'time'; quietStart.value = state.settings.quietStart;
    quietStart.setAttribute('aria-label', 'Quiet hours start');
    var quietEnd = el('input'); quietEnd.type = 'time'; quietEnd.value = state.settings.quietEnd;
    quietEnd.setAttribute('aria-label', 'Quiet hours end');
    var saveSettings = el('button', 'pill-btn', 'Save');
    saveSettings.onclick = async function () {
      try {
        await call('saveSettings', {
          remindersEnabled: remindCheck.checked,
          quietStart: quietStart.value || '22:00',
          quietEnd: quietEnd.value || '08:00',
        });
        deps.toast('Reminder settings saved 🔔');
      } catch (err) { deps.toast(err.message); }
    };
    settingsRow.append(remindLabel,
      el('span', 'muted small', 'Quiet from'), quietStart,
      el('span', 'muted small', 'to'), quietEnd, saveSettings);
    body.appendChild(settingsRow);
    body.appendChild(el('p', 'muted small',
      'No notifications during quiet hours — the reminder waits until morning.'));
  }

  function renderAddCard(modal, state) {
    var body = modal.body;
    body.innerHTML = '';
    var ctx = deps.getContext();
    body.appendChild(el('h4', 'ai-heading', '＋ Add a flashcard'));
    body.appendChild(el('p', 'muted small', ctx
      ? 'It joins the “' + ctx.title + '” deck and is due right away.'
      : 'No notebook is open, so it joins your loose cards and is due right away.'));
    var front = el('textarea', 'ai-textarea study-add-front');
    front.rows = 3; front.placeholder = 'Front — question or term';
    var back = el('textarea', 'ai-textarea study-add-back');
    back.rows = 3; back.placeholder = 'Back — answer or definition';
    body.append(front, back);
    var row = el('div', 'row-gap ai-actions');
    var backBtn = el('button', 'pill-btn', '‹ Back');
    backBtn.onclick = function () { renderHome(modal, state); };
    var save = el('button', 'pill-btn solid', 'Add card');
    save.onclick = async function () {
      if (!front.value.trim()) { deps.toast('Write the front of the card first'); front.focus(); return; }
      try {
        await call('addCards', {
          bcId: ctx ? ctx.bcId : null, nbId: ctx ? ctx.nbId : null,
          notebookTitle: ctx ? ctx.title : 'Loose cards', source: 'manual',
          cards: [{ front: front.value, back: back.value }],
        });
        refreshBadge();
        deps.toast('Card added 🃏');
        renderHome(modal, await call('getState'));
      } catch (err) { deps.toast(err.message); }
    };
    row.append(backBtn, save);
    body.appendChild(row);
    front.focus();
  }

  /* ---------------- study session ----------------
     queue: due cards (most overdue first); with includeUpcoming, every
     card of the deck. Grading persists immediately via IPC. */
  function startSession(modal, state, nbId, includeUpcoming) {
    var now = Date.now();
    var queue = state.cards
      .filter(function (c) { return !nbId || c.nbId === nbId; })
      .filter(function (c) { return includeUpcoming || Date.parse(c.srs.dueAt) <= now; })
      .sort(function (a, b) { return Date.parse(a.srs.dueAt) - Date.parse(b.srs.dueAt); })
      .slice(0, 100);
    if (!queue.length) { deps.toast('Nothing due — all caught up 🌿'); return; }

    var idx = 0, flipped = false;
    var graded = {}; // cardId -> grade label, this session
    var counts = { know: 0, again: 0 };
    var body = modal.body;
    body.innerHTML = '';

    var head = el('div', 'row-gap study-session-head');
    var backBtn = el('button', 'pill-btn', '‹ Decks');
    var counter = el('span', 'muted study-counter');
    var progress = el('div', 'study-progress');
    var progressBar = el('div', 'study-progress-bar');
    progress.appendChild(progressBar);
    head.append(backBtn, counter, progress);
    body.appendChild(head);
    var stage = el('div', 'study-stage');
    body.appendChild(stage);
    body.appendChild(el('p', 'muted small study-hint',
      'Click or Space to flip · drag / swipe → Know, ← Don’t know · ' +
      '←/→ browse · keys 1 Again · 2 Hard · 3 Know · 4 Easy'));

    var keyHandler = function (e) {
      if (!document.body.contains(stage)) { cleanup(); return; }
      if (e.target.closest('input,textarea,select,[contenteditable="true"]')) return;
      if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); flip(); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); go(1); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); go(-1); }
      else if (e.key === '1') grade('again');
      else if (e.key === '2') grade('hard');
      else if (e.key === '3' || e.key.toLowerCase() === 'k') grade('good');
      else if (e.key === '4') grade('easy');
    };
    function cleanup() { document.removeEventListener('keydown', keyHandler, true); }
    document.addEventListener('keydown', keyHandler, true);
    backBtn.onclick = async function () {
      cleanup();
      renderHome(modal, await call('getState'));
    };

    var flipEl = null;
    function flip() {
      flipped = !flipped;
      if (flipEl) flipEl.classList.toggle('flipped', flipped);
    }
    function go(delta) {
      var next = idx + delta;
      if (next < 0) return;
      if (next >= queue.length) { finish(); return; }
      idx = next; flipped = false; render();
    }
    async function grade(label) {
      var card = queue[idx];
      if (!card || graded[card.id]) { go(1); return; }
      graded[card.id] = label;
      if (label === 'again') counts.again++; else counts.know++;
      try {
        var res = await call('gradeCard', card.id, label);
        card.srs = res.card.srs;
      } catch (err) { deps.toast(err.message); }
      refreshBadge();
      go(1);
    }
    function finish() {
      cleanup();
      stage.innerHTML = '';
      counter.textContent = 'Done';
      progressBar.style.width = '100%';
      var done = el('div', 'ai-quiz-done');
      done.appendChild(el('h4', 'ai-heading', '🎉 Session complete'));
      done.appendChild(el('p', 'ai-score',
        counts.know + ' known · ' + counts.again + ' to relearn'));
      done.appendChild(el('p', 'muted',
        counts.again > 0
          ? 'The ones you missed come back in about 10 minutes. The rest are scheduled days ahead.'
          : 'Lovely — every card is scheduled ahead. See you at the next review 🌸'));
      var row = el('div', 'row-gap ai-actions ai-study-nav');
      var againBtn = el('button', 'pill-btn', 'Study again');
      againBtn.onclick = async function () {
        var fresh = await call('getState');
        startSession(modal, fresh, nbId, includeUpcoming);
      };
      var decksBtn = el('button', 'pill-btn solid', 'Back to decks');
      decksBtn.onclick = async function () { renderHome(modal, await call('getState')); };
      row.append(againBtn, decksBtn);
      done.appendChild(row);
      stage.appendChild(done);
    }

    function render() {
      var card = queue[idx];
      counter.textContent = 'Card ' + (idx + 1) + ' / ' + queue.length +
        ' · ' + card.notebookTitle +
        (graded[card.id] ? ' · graded: ' + graded[card.id] : '');
      progressBar.style.width = Math.round((idx / queue.length) * 100) + '%';
      stage.innerHTML = '';

      flipEl = el('div', 'ai-flip study-flip' + (flipped ? ' flipped' : ''));
      flipEl.setAttribute('role', 'button');
      flipEl.setAttribute('tabindex', '0');
      flipEl.title = 'Click to flip · drag to grade';
      var inner = el('div', 'ai-flip-inner');
      var front = el('div', 'ai-flip-face ai-flip-front');
      front.appendChild(el('span', 'ai-flip-label', 'Question'));
      front.appendChild(el('p', null, card.front));
      front.appendChild(el('span', 'muted small',
        card.srs.reviews === 0 ? 'New card · click to flip ↻' : 'Click to flip ↻'));
      var back = el('div', 'ai-flip-face ai-flip-back');
      back.appendChild(el('span', 'ai-flip-label', 'Answer'));
      back.appendChild(el('p', null, card.back || '(no answer written)'));
      inner.append(front, back);
      flipEl.appendChild(inner);
      var badgeKnow = el('span', 'study-swipe-badge know', 'KNOW ✓');
      var badgeAgain = el('span', 'study-swipe-badge again', 'DON’T KNOW');
      flipEl.append(badgeKnow, badgeAgain);
      stage.appendChild(flipEl);

      /* drag / swipe: follow the pointer, tilt, show the grade badge;
         release past the threshold grades (or browses if graded). */
      var drag = null;
      flipEl.addEventListener('pointerdown', function (e) {
        drag = { x: e.clientX, y: e.clientY, dx: 0, moved: false };
        flipEl.setPointerCapture(e.pointerId);
      });
      flipEl.addEventListener('pointermove', function (e) {
        if (!drag) return;
        drag.dx = e.clientX - drag.x;
        if (Math.abs(drag.dx) > 6) drag.moved = true;
        if (drag.moved) {
          flipEl.style.transform = 'translateX(' + drag.dx + 'px) rotate(' + (drag.dx / 28) + 'deg)';
          badgeKnow.style.opacity = drag.dx > 30 ? Math.min(1, drag.dx / 110) : 0;
          badgeAgain.style.opacity = drag.dx < -30 ? Math.min(1, -drag.dx / 110) : 0;
        }
      });
      var lastDragEnd = 0;
      function endDrag() {
        if (!drag) return;
        var dx = drag.dx, moved = drag.moved;
        drag = null;
        lastDragEnd = Date.now();
        flipEl.style.transform = '';
        badgeKnow.style.opacity = 0;
        badgeAgain.style.opacity = 0;
        if (!moved) { flip(); return; }
        if (dx >= 90) { if (graded[card.id]) go(1); else grade('good'); }
        else if (dx <= -90) { if (graded[card.id]) go(-1); else grade('again'); }
      }
      flipEl.addEventListener('pointerup', endDrag);
      flipEl.addEventListener('pointercancel', endDrag);
      // Plain click (assistive tech / synthetic) flips too; the guard
      // stops the click that follows a real pointerup double-flipping.
      flipEl.addEventListener('click', function () {
        if (Date.now() - lastDragEnd > 350) flip();
      });

      var grades = el('div', 'row-gap ai-actions ai-study-nav study-grades');
      [
        ['again', '✗ Don’t know', 'study-grade-again'],
        ['hard', 'Hard', ''],
        ['good', '✓ Know', 'study-grade-know'],
        ['easy', 'Easy', ''],
      ].forEach(function (spec) {
        var btn = el('button', 'pill-btn ' + spec[2], spec[1]);
        btn.disabled = !!graded[card.id];
        btn.onclick = function () { grade(spec[0]); };
        grades.appendChild(btn);
      });
      stage.appendChild(grades);

      var nav = el('div', 'row-gap ai-actions ai-study-nav');
      var prev = el('button', 'pill-btn', '‹ Prev');
      prev.disabled = idx === 0;
      prev.onclick = function () { go(-1); };
      var next = el('button', 'pill-btn', idx >= queue.length - 1 ? 'Finish ›' : 'Next ›');
      next.onclick = function () { go(1); };
      var edit = el('button', 'pill-btn', '✎ Edit');
      edit.onclick = function () { renderEditCard(stage, card, render); };
      var del = el('button', 'pill-btn danger', '🗑 Delete card');
      del.onclick = async function () {
        if (!window.confirm('Delete this card?')) return;
        try {
          await call('deleteCard', card.id);
          queue.splice(idx, 1);
          refreshBadge();
          if (!queue.length) finish();
          else { idx = Math.min(idx, queue.length - 1); flipped = false; render(); }
        } catch (err) { deps.toast(err.message); }
      };
      nav.append(prev, next, edit, del);
      stage.appendChild(nav);
    }
    render();
  }

  /* Edit in place inside the session stage so keyboard/drag wiring
     and the session head survive. */
  function renderEditCard(stage, card, render) {
    stage.innerHTML = '';
    stage.appendChild(el('h4', 'ai-heading', '✎ Edit card'));
    var front = el('textarea', 'ai-textarea'); front.rows = 3; front.value = card.front;
    front.setAttribute('aria-label', 'Card front');
    var back = el('textarea', 'ai-textarea'); back.rows = 3; back.value = card.back;
    back.setAttribute('aria-label', 'Card back');
    stage.append(front, back);
    var row = el('div', 'row-gap ai-actions');
    var cancel = el('button', 'pill-btn', 'Cancel');
    cancel.onclick = function () { render(); };
    var save = el('button', 'pill-btn solid', 'Save card');
    save.onclick = async function () {
      try {
        var res = await call('updateCard', card.id, { front: front.value, back: back.value });
        card.front = res.card.front; card.back = res.card.back;
        deps.toast('Card saved ✓');
        render();
      } catch (err) { deps.toast(err.message); }
    };
    row.append(cancel, save);
    stage.appendChild(row);
    front.focus();
  }

  /* Settings section (home access without opening a notebook). */
  function renderSettingsSection(container) {
    var row = el('div', 'settings-row');
    var text = el('div', 'grow');
    text.appendChild(el('b', null, 'Flashcards & review'));
    var line = el('div', 'muted small', 'Loading due counts…');
    text.appendChild(line);
    var btn = el('button', 'pill-btn', '🃏 Open study');
    btn.onclick = openStudy;
    row.append(text, btn);
    container.appendChild(row);
    call('getState').then(function (state) {
      line.textContent = state.summary.total + ' cards · ' + state.summary.due +
        ' due now' + (state.summary.nextDueAt ? ' · next ' + dueLabel(state.summary.nextDueAt) : '');
    }).catch(function () { line.textContent = 'Flashcard decks with spaced repetition.'; });
  }

  function init(injected) {
    deps = injected;
    el = deps.el;
    var btn = document.getElementById('btn-study');
    if (btn) btn.onclick = openStudy;
    if (window.macNotes && window.macNotes.cards && window.macNotes.cards.onOpenStudy) {
      window.macNotes.cards.onOpenStudy(function () { openStudy(); });
    }
    refreshBadge();
  }

  window.MacNotesStudy = {
    init: init,
    openStudy: openStudy,
    saveAiCards: saveAiCards,
    refreshBadge: refreshBadge,
    renderSettingsSection: renderSettingsSection,
    _internals: { dueLabel: dueLabel },
  };
})();
