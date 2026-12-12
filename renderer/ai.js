/* MacNotes AI panel (renderer) — Gemini features.
   Handwriting recognition, summary, Q&A chat, flashcards/quiz and a
   study-path advisor chat for
   the open notebook. All network + key handling lives in the main
   process (main/ai.js); this file only renders UI and passes note
   text / a page image over IPC when the owner presses an AI button.
   The owner never has to enter an API key: Mie provisions
   ai-config.json on the Mac, and Settings only shows the status with
   an optional field to change it. */
(function () {
  'use strict';

  var deps = null; // injected by app.js: el/openModal/closeModal/toast/...
  var scope = 'notebook'; // 'page' | 'notebook' (summary + flashcards)
  var busy = false;
  var chatByNotebook = {}; // nbId -> [{role:'user'|'model', text}]
  var advisorByNotebook = {}; // nbId -> [{role:'user'|'model', text}]

  /* ---------------- bridge ---------------- */
  function bridge() {
    if (!window.macNotes || !window.macNotes.ai) {
      throw new Error('AI needs a newer version of MacNotes (AI bridge missing).');
    }
    return window.macNotes.ai;
  }
  /* main.js wraps IPC errors as {error: message}; unwrap to a throw. */
  async function callAi(method, arg) {
    var res = await bridge()[method](arg);
    if (res && typeof res === 'object' && res.error) throw new Error(res.error);
    return res;
  }

  /* ---------------- note text collection ----------------
     Text boxes + previously recognized handwriting (page.aiText).
     Recognized text that was also inserted as a text box is not
     counted twice. */
  function collectPageText(page) {
    if (!page) return '';
    var parts = [];
    (page.texts || []).forEach(function (t) {
      if (t && String(t.text || '').trim()) parts.push(String(t.text).trim());
    });
    var recognized = String(page.aiText || '').trim();
    if (recognized && !parts.some(function (p) { return p.indexOf(recognized) >= 0; })) {
      parts.push(recognized);
    }
    return parts.join('\n\n');
  }
  function collectNotebookText(nb) {
    if (!nb || !Array.isArray(nb.pages)) return '';
    var chunks = [];
    nb.pages.forEach(function (page, i) {
      var text = collectPageText(page);
      if (text) chunks.push('## Page ' + (i + 1) + '\n' + text);
    });
    return chunks.join('\n\n');
  }
  function collectScopeText(nb, pageIdx) {
    if (scope === 'page') return collectPageText(nb.pages[pageIdx]);
    return collectNotebookText(nb);
  }

  /* ---------------- small helpers ---------------- */
  function el(tag, cls, text) { return deps.el(tag, cls, text); }
  function notebook() { return deps.getNotebook(); }
  function notebookTitle(nb) { return (nb && nb.meta && nb.meta.title) || 'Notebook'; }

  async function copyText(text, label) {
    try {
      await navigator.clipboard.writeText(text);
      deps.toast((label || 'Text') + ' copied ✓');
    } catch (e) {
      var ta = document.createElement('textarea');
      ta.value = text; document.body.appendChild(ta);
      ta.select();
      try { document.execCommand('copy'); deps.toast((label || 'Text') + ' copied ✓'); }
      catch (e2) { deps.toast('Copy failed — select the text and press Cmd+C'); }
      ta.remove();
    }
  }

  /* Render AI plain text safely (no innerHTML): headings, "- " bullets
     and **bold** only, everything else is a text node. */
  function appendInline(parent, line) {
    var parts = String(line).split(/\*\*([^*]+)\*\*/g);
    parts.forEach(function (part, i) {
      if (!part) return;
      if (i % 2 === 1) parent.appendChild(el('b', null, part));
      else parent.appendChild(document.createTextNode(part));
    });
  }
  function renderRichText(container, text) {
    container.innerHTML = '';
    var list = null;
    String(text || '').split('\n').forEach(function (raw) {
      var line = raw.trim();
      if (!line) { list = null; return; }
      var heading = line.match(/^#{1,4}\s+(.*)$/);
      var bullet = line.match(/^[-*•]\s+(.*)$/);
      if (heading) {
        list = null;
        var h = el('h4', 'ai-heading'); appendInline(h, heading[1]);
        container.appendChild(h);
      } else if (bullet) {
        if (!list) { list = el('ul', 'ai-list'); container.appendChild(list); }
        var li = el('li'); appendInline(li, bullet[1]); list.appendChild(li);
      } else {
        list = null;
        var p = el('p', 'ai-para'); appendInline(p, line);
        container.appendChild(p);
      }
    });
  }

  function showLoading(result, label) {
    result.innerHTML = '';
    var box = el('div', 'ai-loading');
    box.appendChild(el('span', 'ai-spinner'));
    box.appendChild(el('span', null, label || 'Thinking…'));
    result.appendChild(box);
  }
  function showError(result, err, retry) {
    result.innerHTML = '';
    var box = el('div', 'ai-error');
    box.appendChild(el('p', null, '⚠️ ' + (err && err.message ? err.message : String(err))));
    if (retry) {
      var btn = el('button', 'pill-btn', 'Try again');
      btn.onclick = retry;
      box.appendChild(btn);
    }
    result.appendChild(box);
  }
  function setBusy(on, actionBtns) {
    busy = on;
    (actionBtns || []).forEach(function (b) { b.disabled = on; });
  }

  /* No text yet: offer to recognize the current page first, then
     continue with the original action. */
  function showNoText(result, actionBtns, retry) {
    result.innerHTML = '';
    var box = el('div', 'ai-empty');
    box.appendChild(el('p', null,
      'There is no text to work with yet — this ' +
      (scope === 'page' ? 'page' : 'notebook') +
      ' is handwriting so far. Recognize the current page first, then I can use it.'));
    var btn = el('button', 'pill-btn solid', '✍️ Recognize this page first');
    btn.onclick = async function () {
      var text = await runRecognize(result, actionBtns);
      if (text && retry) {
        var cont = el('button', 'pill-btn solid', 'Continue →');
        cont.onclick = retry;
        result.appendChild(cont);
      }
    };
    box.appendChild(btn);
    result.appendChild(box);
  }

  /* ---------------- a. recognize handwriting ---------------- */
  async function runRecognize(result, actionBtns) {
    var page = deps.getCurrentPage();
    if (!page) { deps.toast('Open a notebook page first'); return null; }
    deps.syncCurrentPage();
    var hasInk = (page.strokes || []).length > 0;
    var hasContent = hasInk || collectPageText(page) ||
      (page.images || []).length > 0 || page.kind === 'pdf';
    if (!hasContent) {
      result.innerHTML = '';
      result.appendChild(el('div', 'ai-empty',
        'This page looks empty — write something first, then recognize it. 🌸'));
      return null;
    }
    setBusy(true, actionBtns);
    showLoading(result, 'Reading your handwriting…');
    try {
      var canvas = await deps.compositePageCanvas(page);
      var imageBase64 = canvas.toDataURL('image/png').split(',')[1] || '';
      var out = await callAi('recognize', imageBase64);
      var text = String(out.text || '').trim();
      deps.onRecognized(text); // saved as page.aiText for summary/chat/cards
      result.innerHTML = '';
      result.appendChild(el('h4', 'ai-heading', '✍️ Recognized text'));
      result.appendChild(el('p', 'muted small',
        'Saved with this page, so Summarize, Ask and Flashcards can use it. You can edit it before copying or inserting.'));
      var area = el('textarea', 'ai-textarea');
      area.rows = 10; area.value = text;
      result.appendChild(area);
      var row = el('div', 'row-gap ai-actions');
      var copyBtn = el('button', 'pill-btn', '📋 Copy text');
      copyBtn.onclick = function () { copyText(area.value, 'Recognized text'); };
      var insertBtn = el('button', 'pill-btn solid', 'Insert as text box on page');
      insertBtn.onclick = function () {
        var edited = area.value.trim();
        if (!edited) { deps.toast('Nothing to insert — the text is empty'); return; }
        deps.onRecognized(edited);
        deps.insertTextBox(edited);
        deps.toast('Inserted as a text box ✓');
        deps.closeModal();
      };
      row.append(copyBtn, insertBtn);
      result.appendChild(row);
      return text;
    } catch (err) {
      showError(result, err, function () { runRecognize(result, actionBtns); });
      return null;
    } finally {
      setBusy(false, actionBtns);
    }
  }

  /* ---------------- b1. summarize ---------------- */
  async function runSummarize(result, actionBtns) {
    var nb = notebook(); if (!nb) return;
    deps.syncCurrentPage();
    var text = collectScopeText(nb, deps.getPageIndex());
    if (!text) { showNoText(result, actionBtns, function () { runSummarize(result, actionBtns); }); return; }
    setBusy(true, actionBtns);
    showLoading(result, 'Summarizing your ' + scope + '…');
    try {
      var out = await callAi('summarize', { scope: scope, title: notebookTitle(nb), text: text });
      result.innerHTML = '';
      result.appendChild(el('h4', 'ai-heading',
        '📝 Summary — ' + (scope === 'page' ? 'this page' : 'whole notebook')));
      var body = el('div', 'ai-rich');
      renderRichText(body, out.text);
      result.appendChild(body);
      var row = el('div', 'row-gap ai-actions');
      var copyBtn = el('button', 'pill-btn', '📋 Copy summary');
      copyBtn.onclick = function () { copyText(out.text, 'Summary'); };
      row.appendChild(copyBtn);
      result.appendChild(row);
    } catch (err) {
      showError(result, err, function () { runSummarize(result, actionBtns); });
    } finally {
      setBusy(false, actionBtns);
    }
  }

  /* ---------------- b2. Q&A chat ---------------- */
  function runChat(result, actionBtns) {
    var nb = notebook(); if (!nb) return;
    deps.syncCurrentPage();
    if (!collectNotebookText(nb)) {
      showNoText(result, actionBtns, function () { runChat(result, actionBtns); });
      return;
    }
    var nbId = nb.meta.id;
    if (!chatByNotebook[nbId]) chatByNotebook[nbId] = [];
    var history = chatByNotebook[nbId];

    result.innerHTML = '';
    result.appendChild(el('h4', 'ai-heading', '💬 Ask about “' + notebookTitle(nb) + '”'));
    var log = el('div', 'ai-chat-log');
    result.appendChild(log);
    var formRow = el('div', 'ai-chat-form');
    var input = el('input', 'ai-chat-input');
    input.type = 'text';
    input.placeholder = 'Ask anything about this notebook…';
    var sendBtn = el('button', 'pill-btn solid', 'Send');
    formRow.append(input, sendBtn);
    result.appendChild(formRow);

    function bubble(role, text) {
      var b = el('div', 'ai-bubble ' + role);
      if (role === 'model') renderRichText(b, text);
      else b.textContent = text;
      log.appendChild(b);
      log.scrollTop = log.scrollHeight;
      return b;
    }
    if (!history.length) {
      bubble('model', 'Hi! Ask me anything about this notebook — definitions, explanations, or a quick recap before your exam. 🌸');
    } else {
      history.forEach(function (h) { bubble(h.role, h.text); });
    }

    async function send(question) {
      var q = String(question || input.value || '').trim();
      if (!q || busy) return;
      input.value = '';
      bubble('user', q);
      var thinking = el('div', 'ai-bubble model ai-thinking');
      thinking.appendChild(el('span', 'ai-spinner'));
      thinking.appendChild(el('span', null, ' Thinking…'));
      log.appendChild(thinking);
      log.scrollTop = log.scrollHeight;
      setBusy(true, actionBtns.concat([sendBtn]));
      input.disabled = true;
      try {
        deps.syncCurrentPage();
        var out = await callAi('chat', {
          title: notebookTitle(nb),
          text: collectNotebookText(nb),
          history: history.slice(-10),
          question: q,
        });
        thinking.remove();
        history.push({ role: 'user', text: q }, { role: 'model', text: out.text });
        if (history.length > 40) history.splice(0, history.length - 40);
        bubble('model', out.text);
      } catch (err) {
        thinking.remove();
        var errBubble = bubble('model', '⚠️ ' + (err.message || String(err)));
        var retryBtn = el('button', 'pill-btn', 'Try again');
        retryBtn.onclick = function () { errBubble.remove(); send(q); };
        errBubble.appendChild(document.createElement('br'));
        errBubble.appendChild(retryBtn);
      } finally {
        setBusy(false, actionBtns.concat([sendBtn]));
        input.disabled = false;
        input.focus();
      }
    }
    sendBtn.onclick = function () { send(); };
    input.addEventListener('keydown', function (e) { if (e.key === 'Enter') send(); });
    input.focus();
  }

  /* ---------------- c. flashcards + quiz ---------------- */
  async function runFlashcards(result, actionBtns) {
    var nb = notebook(); if (!nb) return;
    deps.syncCurrentPage();
    var text = collectScopeText(nb, deps.getPageIndex());
    if (!text) { showNoText(result, actionBtns, function () { runFlashcards(result, actionBtns); }); return; }
    setBusy(true, actionBtns);
    showLoading(result, 'Making flashcards from your ' + scope + '…');
    try {
      var out = await callAi('flashcards', { scope: scope, title: notebookTitle(nb), text: text });
      renderStudy(result, out.cards || [], out.quiz || []);
    } catch (err) {
      showError(result, err, function () { runFlashcards(result, actionBtns); });
    } finally {
      setBusy(false, actionBtns);
    }
  }

  function renderStudy(result, cards, quiz) {
    var mode = cards.length ? 'cards' : 'quiz';
    var cardIdx = 0, flipped = false;
    var quizIdx = 0, score = 0, answered = false;

    result.innerHTML = '';
    var tabs = el('div', 'row-gap ai-actions');
    var cardsTab = el('button', 'choice', '🃏 Flashcards (' + cards.length + ')');
    var quizTab = el('button', 'choice', '🎯 Quiz (' + quiz.length + ')');
    cardsTab.disabled = !cards.length;
    quizTab.disabled = !quiz.length;
    tabs.append(cardsTab, quizTab);
    result.appendChild(tabs);
    var stage = el('div', 'ai-study');
    result.appendChild(stage);

    function render() {
      cardsTab.classList.toggle('selected', mode === 'cards');
      quizTab.classList.toggle('selected', mode === 'quiz');
      stage.innerHTML = '';
      if (mode === 'cards') renderCard();
      else renderQuiz();
    }
    cardsTab.onclick = function () { mode = 'cards'; render(); };
    quizTab.onclick = function () { mode = 'quiz'; render(); };

    function renderCard() {
      var card = cards[cardIdx];
      var flip = el('button', 'ai-flip' + (flipped ? ' flipped' : ''));
      flip.title = 'Click to flip';
      var inner = el('div', 'ai-flip-inner');
      var front = el('div', 'ai-flip-face ai-flip-front');
      front.appendChild(el('span', 'ai-flip-label', 'Question'));
      front.appendChild(el('p', null, card.front));
      front.appendChild(el('span', 'muted small', 'Click to flip ↻'));
      var back = el('div', 'ai-flip-face ai-flip-back');
      back.appendChild(el('span', 'ai-flip-label', 'Answer'));
      back.appendChild(el('p', null, card.back));
      inner.append(front, back);
      flip.appendChild(inner);
      flip.onclick = function () { flipped = !flipped; flip.classList.toggle('flipped', flipped); };
      stage.appendChild(flip);

      var nav = el('div', 'row-gap ai-actions ai-study-nav');
      var prev = el('button', 'pill-btn', '‹ Prev');
      prev.disabled = cardIdx === 0;
      prev.onclick = function () { cardIdx--; flipped = false; render(); };
      var counter = el('span', 'muted', (cardIdx + 1) + ' / ' + cards.length);
      var next = el('button', 'pill-btn', 'Next ›');
      next.disabled = cardIdx >= cards.length - 1;
      next.onclick = function () { cardIdx++; flipped = false; render(); };
      var shuffle = el('button', 'pill-btn', '🔀 Shuffle');
      shuffle.onclick = function () {
        for (var i = cards.length - 1; i > 0; i--) {
          var j = Math.floor(Math.random() * (i + 1));
          var tmp = cards[i]; cards[i] = cards[j]; cards[j] = tmp;
        }
        cardIdx = 0; flipped = false; render();
      };
      nav.append(prev, counter, next, shuffle);
      stage.appendChild(nav);
    }

    function renderQuiz() {
      if (quizIdx >= quiz.length) {
        var done = el('div', 'ai-quiz-done');
        done.appendChild(el('h4', 'ai-heading', '🎉 Quiz finished'));
        done.appendChild(el('p', 'ai-score', 'You scored ' + score + ' / ' + quiz.length));
        var again = el('button', 'pill-btn solid', 'Restart quiz');
        again.onclick = function () { quizIdx = 0; score = 0; answered = false; render(); };
        done.appendChild(again);
        stage.appendChild(done);
        return;
      }
      var q = quiz[quizIdx];
      stage.appendChild(el('p', 'muted small', 'Question ' + (quizIdx + 1) + ' / ' + quiz.length +
        ' · Score so far: ' + score));
      stage.appendChild(el('p', 'ai-quiz-question', q.question));
      var choices = el('div', 'ai-quiz-choices');
      var feedback = el('div', 'ai-quiz-feedback');
      q.choices.forEach(function (choice, i) {
        var btn = el('button', 'choice ai-quiz-choice', String.fromCharCode(65 + i) + '. ' + choice);
        btn.onclick = function () { answer(i); };
        choices.appendChild(btn);
      });
      stage.appendChild(choices);
      stage.appendChild(feedback);
      var row = el('div', 'row-gap ai-actions');
      var reveal = el('button', 'pill-btn', 'Show answer');
      reveal.onclick = function () { answer(-1); };
      row.appendChild(reveal);
      stage.appendChild(row);

      function answer(picked) {
        if (answered) return;
        answered = true;
        var correct = picked === q.answerIndex;
        if (correct) score++;
        Array.prototype.forEach.call(choices.children, function (btn, i) {
          btn.disabled = true;
          if (i === q.answerIndex) btn.classList.add('correct');
          else if (i === picked) btn.classList.add('wrong');
        });
        reveal.disabled = true;
        feedback.innerHTML = '';
        feedback.appendChild(el('p', correct ? 'ai-feedback-ok' : 'ai-feedback-bad',
          correct ? '✅ Correct!' : (picked < 0 ? '💡 Here is the answer.' : '❌ Not quite.')));
        if (q.explanation) feedback.appendChild(el('p', 'muted', q.explanation));
        var nextBtn = el('button', 'pill-btn solid',
          quizIdx >= quiz.length - 1 ? 'See my score' : 'Next question ›');
        nextBtn.onclick = function () { quizIdx++; answered = false; render(); };
        feedback.appendChild(nextBtn);
      }
    }
    render();
  }


  /* ---------------- d. study-path advisor ----------------
     Chat that suggests what to study / builds a revision plan from
     (a) notebook text (text boxes + recognized handwriting),
     (b) exam dates + countdown when the calendar / notebook metadata
         has them, and (c) flashcard due counts + weak areas when a
         saved flashcard store exists on the notebook. Every source is
     optional: missing context is reported to the model (and shown to
     the student) instead of being invented. */
  var EXAM_LIKE = /exam|final|midterm|quiz|test|deadline|\bthi\b|ki\u1ec3m tra/i;
  var ADVISOR_SUGGESTIONS = [
    'Make me a 7-day revision plan',
    'What should I study today?',
    'Which topics look weakest?',
    'Plan my revision until my exam',
  ];

  function todayKey(now) {
    var d = now || new Date();
    function pad(n) { return (n < 10 ? '0' : '') + n; }
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }
  function daysUntil(dateKey, fromKey) {
    var a = Date.parse(String(fromKey) + 'T00:00:00Z');
    var b = Date.parse(String(dateKey) + 'T00:00:00Z');
    if (!isFinite(a) || !isFinite(b)) return null;
    return Math.round((b - a) / 86400000);
  }
  function dateKeyOf(value) {
    var m = String(value || '').match(/^\d{4}-\d{2}-\d{2}/);
    return m ? m[0] : null;
  }

  /* Flashcard stores are not on main yet (cards are generated per
     session); read them opportunistically so a future saved deck
     (nb.flashcards / meta.flashcards / meta.study.flashcards) feeds
     the advisor with no further wiring. */
  function notebookFlashcards(nb) {
    if (!nb) return null;
    var candidates = [nb.flashcards, nb.meta && nb.meta.flashcards,
      nb.meta && nb.meta.study && nb.meta.study.flashcards];
    for (var i = 0; i < candidates.length; i++) {
      if (Array.isArray(candidates[i]) && candidates[i].length) return candidates[i];
    }
    return null;
  }
  function summarizeFlashcards(cards, today) {
    if (!Array.isArray(cards) || !cards.length) return null;
    var due = 0;
    var weakCounts = {};
    cards.forEach(function (card) {
      if (!card || typeof card !== 'object') return;
      var dueKey = dateKeyOf(card.dueAt || card.nextReview || card.due);
      if (!dueKey || daysUntil(dueKey, today) <= 0) due++;
      var ease = typeof card.ease === 'number' ? card.ease
        : (typeof card.easeFactor === 'number' ? card.easeFactor : null);
      var weak = (card.lapses || 0) >= 2 || (card.wrongCount || 0) >= 2 ||
        (ease != null && ease < 2.0) || card.weak === true;
      if (weak) {
        var topic = String(card.topic || (Array.isArray(card.tags) ? card.tags[0] : '') ||
          card.front || 'Untitled card').trim().slice(0, 60);
        if (topic) weakCounts[topic] = (weakCounts[topic] || 0) + 1;
      }
    });
    var weakAreas = Object.keys(weakCounts)
      .sort(function (a, b) { return weakCounts[b] - weakCounts[a]; })
      .slice(0, 5)
      .map(function (topic) {
        return topic + ' (' + weakCounts[topic] + ' weak card' +
          (weakCounts[topic] === 1 ? '' : 's') + ')';
      });
    return { total: cards.length, due: due, weakAreas: weakAreas };
  }

  function notebookExams(nb, today) {
    var out = [];
    var meta = (nb && nb.meta) || {};
    var raw = [];
    if (Array.isArray(meta.exams)) raw = raw.concat(meta.exams);
    if (meta.exam) raw.push(meta.exam);
    if (meta.examDate) raw.push({ title: notebookTitle(nb) + ' exam', date: meta.examDate });
    raw.forEach(function (e) {
      var date = e && dateKeyOf(e.date || e.examDate);
      if (!date || daysUntil(date, today) < 0) return;
      out.push({
        title: String(e.title || notebookTitle(nb) + ' exam').trim(),
        date: date, start: e.start || null, daysLeft: daysUntil(date, today),
      });
    });
    return out;
  }

  /* Pure context builder (harness-tested): organizerData is
     {events, dayNotes, reminders} as returned by window.Organizer. */
  function buildAdvisorContext(nb, organizerData, today) {
    today = today || todayKey();
    var org = organizerData || {};
    var exams = notebookExams(nb, today);
    var upcoming = [];
    function addDated(title, date, start) {
      var clean = String(title || '').trim();
      if (!clean || !date || daysUntil(date, today) < 0) return;
      var item = { title: clean, date: date, start: start || null, daysLeft: daysUntil(date, today) };
      if (EXAM_LIKE.test(clean)) exams.push(item); else upcoming.push(item);
    }
    (org.events || []).forEach(function (ev) {
      if (ev) addDated(ev.title, dateKeyOf(ev.date), ev.start);
    });
    (org.dayNotes || []).forEach(function (note) {
      if (note) addDated(note.text, dateKeyOf(note.date), null);
    });
    (org.reminders || []).forEach(function (r) {
      if (r && !r.done) addDated(r.text, dateKeyOf(r.due), null);
    });
    var seen = {};
    exams = exams.filter(function (e) {
      var key = e.date + '|' + e.title.toLowerCase();
      if (seen[key]) return false;
      seen[key] = true; return true;
    }).sort(function (a, b) { return a.date.localeCompare(b.date); }).slice(0, 8);
    upcoming = upcoming
      .sort(function (a, b) { return a.date.localeCompare(b.date); }).slice(0, 8);
    return {
      today: today, exams: exams, upcoming: upcoming,
      flashcards: summarizeFlashcards(notebookFlashcards(nb), today),
    };
  }

  /* Calendar lookahead: this month + the next two, so an exam a few
     weeks out still shows its countdown. Every source is optional. */
  async function fetchAdvisorContext(nb) {
    var today = todayKey();
    var org = { events: [], dayNotes: [], reminders: [] };
    var organizer = window.Organizer;
    if (organizer) {
      var base = new Date();
      for (var i = 0; i < 3; i++) {
        var d = new Date(base.getFullYear(), base.getMonth() + i, 1);
        var yyyyMm = d.getFullYear() + '-' + (d.getMonth() + 1 < 10 ? '0' : '') + (d.getMonth() + 1);
        try { org.events = org.events.concat(await organizer.listEvents(yyyyMm)); } catch (e) { /* optional */ }
        try { org.dayNotes = org.dayNotes.concat(await organizer.listMonthNotes(yyyyMm)); } catch (e) { /* optional */ }
      }
      try { org.reminders = await organizer.listReminders(); } catch (e) { /* optional */ }
    }
    return buildAdvisorContext(nb, org, today);
  }

  function advisorContextSummary(ctx) {
    var bits = [];
    if (ctx.exams.length) {
      var next = ctx.exams[0];
      bits.push('📅 Next exam: ' + next.title + ' on ' + next.date +
        ' (' + next.daysLeft + ' day' + (next.daysLeft === 1 ? '' : 's') + ' left)');
    } else {
      bits.push('📅 No exam date found in your calendar yet — add one there and I will count down to it');
    }
    if (ctx.flashcards) {
      bits.push('🃏 ' + ctx.flashcards.due + ' of ' + ctx.flashcards.total + ' flashcards due');
      if (ctx.flashcards.weakAreas.length) {
        bits.push('Weak areas: ' + ctx.flashcards.weakAreas.join('; '));
      }
    }
    return bits.join(' · ');
  }

  function runAdvisor(result, actionBtns) {
    var nb = notebook(); if (!nb) return;
    deps.syncCurrentPage();
    var nbId = nb.meta.id;
    if (!advisorByNotebook[nbId]) advisorByNotebook[nbId] = [];
    var history = advisorByNotebook[nbId];
    var context = null;

    result.innerHTML = '';
    result.appendChild(el('h4', 'ai-heading', '🧭 Study advisor — “' + notebookTitle(nb) + '”'));
    var contextLine = el('p', 'muted small ai-advisor-context', 'Checking your calendar and flashcards…');
    result.appendChild(contextLine);
    var suggestions = el('div', 'row-gap ai-actions ai-suggestions');
    result.appendChild(suggestions);
    var log = el('div', 'ai-chat-log');
    result.appendChild(log);
    var formRow = el('div', 'ai-chat-form');
    var input = el('input', 'ai-chat-input');
    input.type = 'text';
    input.placeholder = 'Ask for a revision plan, or what to study next…';
    var sendBtn = el('button', 'pill-btn solid', 'Send');
    formRow.append(input, sendBtn);
    result.appendChild(formRow);

    function planActions(text) {
      var row = el('div', 'row-gap ai-actions ai-plan-actions');
      var copyBtn = el('button', 'pill-btn', '📋 Copy');
      copyBtn.onclick = function () { copyText(text, 'Plan'); };
      var saveBtn = el('button', 'pill-btn', '💾 Save to this page');
      saveBtn.title = 'Insert this plan as a text box on the current page';
      saveBtn.onclick = function () {
        deps.insertTextBox(text);
        deps.toast('Saved as a text box on this page ✓');
      };
      row.append(copyBtn, saveBtn);
      if (window.Organizer && typeof window.Organizer.addPinNote === 'function') {
        var pinBtn = el('button', 'pill-btn', '📌 Pin to pinboard');
        pinBtn.onclick = async function () {
          pinBtn.disabled = true;
          try {
            var pinned = '🧭 Study plan — ' + notebookTitle(nb) + '\n' +
              (text.length > 700 ? text.slice(0, 700) + '…' : text);
            await window.Organizer.addPinNote(pinned, '#FFC9D6', 24, 24);
            deps.toast('Pinned to your pinboard 📌');
          } catch (err) {
            deps.toast('Could not pin: ' + (err.message || String(err)));
            pinBtn.disabled = false;
          }
        };
        row.appendChild(pinBtn);
      }
      return row;
    }
    function bubble(role, text) {
      var b = el('div', 'ai-bubble ' + role);
      if (role === 'model') {
        renderRichText(b, text);
        b.appendChild(planActions(text));
      } else b.textContent = text;
      log.appendChild(b);
      log.scrollTop = log.scrollHeight;
      return b;
    }
    if (!history.length) {
      bubble('model', 'Hi! I can build you a revision plan from this notebook, ' +
        'your exam dates and your flashcards. Tap a suggestion below or ask your own question. 🌸');
    } else {
      history.forEach(function (h) { bubble(h.role, h.text); });
    }
    ADVISOR_SUGGESTIONS.forEach(function (prompt) {
      var chip = el('button', 'choice ai-suggestion', prompt);
      chip.onclick = function () { send(prompt); };
      suggestions.appendChild(chip);
    });
    fetchAdvisorContext(nb).then(function (ctx) {
      context = ctx;
      contextLine.textContent = advisorContextSummary(ctx);
    }).catch(function () {
      context = buildAdvisorContext(nb, null, todayKey());
      contextLine.textContent = advisorContextSummary(context);
    });

    async function send(question) {
      var q = String(question || input.value || '').trim();
      if (!q || busy) return;
      input.value = '';
      bubble('user', q);
      var thinking = el('div', 'ai-bubble model ai-thinking');
      thinking.appendChild(el('span', 'ai-spinner'));
      thinking.appendChild(el('span', null, ' Planning…'));
      log.appendChild(thinking);
      log.scrollTop = log.scrollHeight;
      var chips = Array.prototype.slice.call(suggestions.children);
      setBusy(true, actionBtns.concat([sendBtn], chips));
      input.disabled = true;
      try {
        deps.syncCurrentPage();
        if (!context) context = await fetchAdvisorContext(nb);
        var out = await callAi('advisor', {
          title: notebookTitle(nb),
          text: collectNotebookText(nb),
          context: context,
          history: history.slice(-10),
          question: q,
        });
        thinking.remove();
        history.push({ role: 'user', text: q }, { role: 'model', text: out.text });
        if (history.length > 40) history.splice(0, history.length - 40);
        bubble('model', out.text);
      } catch (err) {
        thinking.remove();
        var errBubble = el('div', 'ai-bubble model');
        errBubble.appendChild(el('p', 'ai-para', '⚠️ ' + (err.message || String(err))));
        var retryBtn = el('button', 'pill-btn', 'Try again');
        retryBtn.onclick = function () { errBubble.remove(); send(q); };
        errBubble.appendChild(retryBtn);
        log.appendChild(errBubble);
        log.scrollTop = log.scrollHeight;
      } finally {
        setBusy(false, actionBtns.concat([sendBtn], chips));
        input.disabled = false;
        input.focus();
      }
    }
    sendBtn.onclick = function () { send(); };
    input.addEventListener('keydown', function (e) { if (e.key === 'Enter') send(); });
    input.focus();
  }

  /* ---------------- AI panel ---------------- */
  async function openPanel() {
    var nb = notebook();
    if (!nb) { deps.toast('Open a notebook first, then tap ✨ AI'); return; }
    var modal = deps.openModal('✨ AI tools',
      'Powered by Gemini. Your notes are sent to Google only when you press an AI button — nothing leaves this Mac in the background.', true);

    var banner = el('div', 'ai-banner muted small', 'Checking AI setup…');
    modal.body.appendChild(banner);

    var scopeRow = el('div', 'row-gap ai-actions');
    scopeRow.appendChild(el('b', null, 'Use:'));
    var pageChoice = el('button', 'choice', 'This page');
    var nbChoice = el('button', 'choice', 'Whole notebook');
    function paintScope() {
      pageChoice.classList.toggle('selected', scope === 'page');
      nbChoice.classList.toggle('selected', scope === 'notebook');
    }
    pageChoice.onclick = function () { scope = 'page'; paintScope(); };
    nbChoice.onclick = function () { scope = 'notebook'; paintScope(); };
    paintScope();
    scopeRow.append(pageChoice, nbChoice);
    modal.body.appendChild(scopeRow);

    var result = el('div', 'ai-result');
    result.setAttribute('aria-live', 'polite');
    var actionRow = el('div', 'row-gap ai-actions');
    var recognizeBtn = el('button', 'pill-btn solid', '✍️ Recognize handwriting');
    var summarizeBtn = el('button', 'pill-btn', '📝 Summarize');
    var chatBtn = el('button', 'pill-btn', '💬 Ask a question');
    var cardsBtn = el('button', 'pill-btn', '🃏 Flashcards & quiz');
    var advisorBtn = el('button', 'pill-btn', '🧭 Study advisor');
    var actionBtns = [recognizeBtn, summarizeBtn, chatBtn, cardsBtn, advisorBtn];
    recognizeBtn.title = 'Transcribe the handwriting on the current page';
    recognizeBtn.onclick = function () { if (!busy) runRecognize(result, actionBtns); };
    summarizeBtn.onclick = function () { if (!busy) runSummarize(result, actionBtns); };
    chatBtn.onclick = function () { if (!busy) runChat(result, actionBtns); };
    cardsBtn.onclick = function () { if (!busy) runFlashcards(result, actionBtns); };
    advisorBtn.title = 'Revision plan from your notes, exam dates and flashcards';
    advisorBtn.onclick = function () { if (!busy) runAdvisor(result, actionBtns); };
    actionRow.append(recognizeBtn, summarizeBtn, chatBtn, cardsBtn, advisorBtn);
    modal.body.appendChild(actionRow);
    result.appendChild(el('p', 'muted',
      'Pick a tool above. Recognize works on the current page; Summarize and Flashcards use the scope you picked; Ask and Study advisor use the whole notebook (the advisor also checks your calendar and flashcards).'));
    modal.body.appendChild(result);

    var close = el('button', 'pill-btn', 'Close');
    close.onclick = deps.closeModal;
    modal.actions.appendChild(close);

    try {
      var status = await callAi('status');
      if (status && status.configured) {
        banner.textContent = 'AI is ready ✓ (Gemini · ' + (status.model || 'flash') + ') — no setup needed.';
        banner.classList.add('ai-banner-ok');
      } else {
        banner.textContent = 'AI isn’t set up yet — ask Mie to set it up for you 🌸';
        banner.classList.add('ai-banner-warn');
        actionBtns.forEach(function (b) { b.disabled = true; });
        result.innerHTML = '';
        result.appendChild(el('p', 'muted',
          'Once Mie has set AI up on this Mac, these tools will work right away — you don’t need to enter anything yourself.'));
      }
    } catch (err) {
      banner.textContent = '⚠️ ' + (err.message || String(err));
      banner.classList.add('ai-banner-warn');
      actionBtns.forEach(function (b) { b.disabled = true; });
    }
  }

  /* ---------------- Settings section ----------------
     Status only, zero setup required from the owner; the key field is
     optional (for Mie, or if the owner ever wants to change it). */
  function renderSettingsSection(container) {
    var row = el('div', 'settings-row');
    var text = el('div', 'grow');
    text.appendChild(el('b', null, '✨ AI (Gemini)'));
    var statusLine = el('div', 'muted small', 'Checking AI setup…');
    text.appendChild(statusLine);
    text.appendChild(el('div', 'muted small',
      'Privacy: your notes are sent to Google only when you press an AI button. Nothing is sent in the background, and the key stays on this Mac.'));
    row.appendChild(text);
    container.appendChild(row);

    var keyRow = el('div', 'settings-row ai-key-row');
    var keyText = el('div', 'grow');
    keyText.appendChild(el('div', 'muted small',
      'Optional — only if you ever want to change the key yourself. Mie normally sets this up for you.'));
    var input = el('input', 'ai-key-input');
    input.type = 'password';
    input.placeholder = 'Paste a new Gemini API key…';
    input.autocomplete = 'off';
    keyText.appendChild(input);
    var saveBtn = el('button', 'pill-btn', 'Save key');
    var removeBtn = el('button', 'pill-btn danger hidden', 'Remove key');
    keyRow.append(keyText, saveBtn, removeBtn);
    container.appendChild(keyRow);

    function paint(status) {
      if (status && status.configured) {
        statusLine.textContent = 'AI is set up ✓ (Gemini · ' + (status.model || 'flash') +
          ') — you don’t need to do anything here.';
        removeBtn.classList.remove('hidden');
      } else {
        statusLine.textContent = 'AI isn’t set up yet — ask Mie to set it up for you 🌸';
        removeBtn.classList.add('hidden');
      }
    }
    callAi('status').then(paint).catch(function (err) {
      statusLine.textContent = '⚠️ ' + (err.message || String(err));
    });

    saveBtn.onclick = async function () {
      var key = input.value.trim();
      if (!key) { deps.toast('Paste a key first — or just leave AI as Mie set it up'); return; }
      saveBtn.disabled = true;
      try {
        var status = await callAi('setKey', key);
        input.value = '';
        paint(status);
        deps.toast('AI key saved ✓');
      } catch (err) {
        deps.toast(err.message || String(err));
      } finally {
        saveBtn.disabled = false;
      }
    };
    removeBtn.onclick = async function () {
      if (!window.confirm('Remove the AI key from this Mac? AI tools will stop working until Mie sets it up again.')) return;
      removeBtn.disabled = true;
      try {
        var status = await callAi('setKey', '');
        input.value = '';
        paint(status);
        deps.toast('AI key removed');
      } catch (err) {
        deps.toast(err.message || String(err));
      } finally {
        removeBtn.disabled = false;
      }
    };
  }

  function init(injected) {
    deps = injected;
    var btn = document.getElementById('btn-ai');
    if (btn) btn.onclick = openPanel;
  }

  window.MacNotesAI = {
    init: init,
    openPanel: openPanel,
    renderSettingsSection: renderSettingsSection,
    _internals: {
      collectPageText: collectPageText,
      collectNotebookText: collectNotebookText,
      buildAdvisorContext: buildAdvisorContext,
      summarizeFlashcards: summarizeFlashcards,
      advisorContextSummary: advisorContextSummary,
      ADVISOR_SUGGESTIONS: ADVISOR_SUGGESTIONS,
    },
  };
})();
